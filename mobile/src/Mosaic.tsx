import React, {useId, useLayoutEffect, useRef, useState} from 'react';
import {Platform, useWindowDimensions, View, type LayoutChangeEvent, type ScrollView} from 'react-native';
import {cardGrid, gridSize, placements} from './presentation';
import {CardArt} from './GameIcon';

export const GridPending = React.createContext<((pending: boolean) => void) | undefined>(undefined);
export type GridAnchor = {offset: number; cards?: Array<{key: React.ReactElement['key']; top: number; bottom: number}>};
export type GridScroll = {
  ref: React.RefObject<React.ComponentRef<typeof ScrollView> | null>; anchor: GridAnchor;
  clearance?: number; noticeHeight?: number; setSearchHeight?: (height: number) => void;
};

export function useCardGrid(visible: number, pairedPayment = false, onHeight?: (height: number) => void) {
  const {width, fontScale} = useWindowDimensions();
  const [available, setAvailable] = useState<number>();
  const grid = cardGrid(width, fontScale, visible, available);
  const paymentGroup = pairedPayment ? gridSize(width, fontScale, true, available).count : grid.count;
  const visit = React.useMemo(() => ({live: false}), [onHeight]);
  useLayoutEffect(() => {
    visit.live = true;
    return () => {visit.live = false;};
  }, [visit]);
  function resize(width: number, height: number) {
    if (!visit.live) return;
    onHeight?.(height);
    if (width > 0) setAvailable(width);
  }
  return {...grid, fontScale, paymentGroup, visit, resize, onLayout: (event: LayoutChangeEvent) => resize(event.nativeEvent.layout.width, event.nativeEvent.layout.height)};
}

type Props = {
  grid: ReturnType<typeof useCardGrid>;
  children: React.ReactElement[];
  downColumns?: boolean;
  scroll?: GridScroll;
};

type Measurements = {key: string; sizes: number[]; initial?: number[]; loading?: boolean; expired?: boolean};

export function Mosaic({grid, children, downColumns, scroll}: Props) {
  const list = useRef<React.ComponentRef<typeof View>>(null);
  const restored = useRef(false);
  const prefix = useId();
  const order = children.map(child => prefix + child.key);
  const {count, width, gap} = grid;
  const key = JSON.stringify([width, grid.fontScale, count, downColumns, order]);
  const [layout, setLayout] = useState<Measurements>({key: '', sizes: []});
  const [pending] = useState(() => new Set<string>());
  const multipleRows = children.length > count;
  const track = React.useCallback<NonNullable<React.ContextType<typeof CardArt>>>((id, event) => {
    if (event === 'mount') {
      pending.add(id);
    } else if (event === 'start') {
      setLayout(previous => previous.loading || previous.initial ? previous : {...previous, loading: true});
    } else if (pending.delete(id) && !pending.size) {
      setLayout(previous => previous.loading ? {...previous, loading: false} : previous);
    }
  }, [pending]);
  const {sizes, initial} = layout;
  const position = layout.key === key && initial ? placements(sizes, count, width, gap, downColumns, initial) : undefined;

  function readHeights() {
    const cells = list.current?.children;
    return children.map((_, i) => Math.ceil(cells?.[i]?.getBoundingClientRect?.().height ?? 0));
  }

  // Retained cells with unchanged bounds need not send another layout event after sorting.
  useLayoutEffect(() => {
    const sizes = readHeights();

    // A single row already has its final positions. Only an actual image load can delay it.
    setLayout({key, sizes, initial: sizes.every(Boolean) ? sizes : undefined, loading: multipleRows && pending.size > 0});
  }, [key, pending, multipleRows]);

  function measure(i: number, height: number) {
    if (!(height > 0)) return;
    const value = Math.ceil(height);
    setLayout(previous => {
      if (previous.key !== key || previous.sizes[i] === value) return previous;
      const sizes = previous.sizes.slice();
      sizes[i] = value;
      return {...previous, sizes, initial: previous.initial ?? (sizes.every(Boolean) ? sizes : undefined)};
    });
  }

  const waiting = children.length > 1 && (layout.key !== key ||
    (!layout.expired && (layout.loading || (!position && multipleRows))));

  const report = React.useContext(GridPending);
  const measureGrid = useRef<typeof onLayout | undefined>(undefined);

  // Web can deliver a queued measurement after the grid has finished loading.
  useLayoutEffect(() => {
    measureGrid.current = onLayout;
    return () => {measureGrid.current = undefined;};
  });

  function onLayout(event: LayoutChangeEvent) {
    const live = Platform.OS === 'web' ? list.current?.getBoundingClientRect?.().width : undefined;
    const available = live && live > 0 && Number.isFinite(live) ? live : event.nativeEvent.layout.width;
    if (report && children.length > 1 && available > 0) {
      // Two size events can cancel each other before the next layout effect.
      const next = cardGrid(available, grid.fontScale, children.length, available);
      report(waiting || next.width !== width || next.count !== count);
    }
    grid.resize(available, event.nativeEvent.layout.height);
  }
  useLayoutEffect(() => {
    if (!report) return;
    report(waiting);
    return () => report(false);
  }, [waiting, report]);

  // A lost native callback must never leave the cards inaccessible.
  React.useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => {
      readHeights().forEach((height, i) => measure(i, height));
      pending.clear();
      setLayout(previous => previous.key === key ? {...previous, expired: true} : previous);
    }, 400);
    return () => clearTimeout(timer);
  }, [waiting, key, pending]);

  // The scroll view only sees the whole mosaic. Keep the same card at its top edge after reflow.
  useLayoutEffect(() => {
    const node = scroll?.ref.current;
    const content = node?.getInnerViewRef?.();
    if (!position || !scroll || !content || !node) return;
    const {anchor} = scroll;
    let current = true;
    list.current?.measureLayout(content, (_, y) => {
      if (!current) return;
      const cards = position.positions.map(({top}, i) => ({
        key: children[i].key, top: y + top, bottom: y + top + sizes[i],
      }));
      const prior = anchor.cards?.find(card => card.top <= anchor.offset && card.bottom > anchor.offset &&
        cards.some(next => next.key === card.key));
      const next = prior && cards.find(card => card.key === prior.key);
      const shift = prior && next ? next.top - prior.top : 0;
      if (shift || (!restored.current && anchor.offset > 0)) {
        anchor.offset = Math.max(0, anchor.offset + shift);
        node.scrollTo({y: anchor.offset, animated: false});
      }
      restored.current = true;
      anchor.cards = cards;
    });
    return () => { current = false; };
  });

  return (
    <CardArt value={track}>
      <View ref={list} collapsable={false} experimental_accessibilityOrder={order} onLayout={event => grid.visit.live && measureGrid.current?.(event)}
        pointerEvents={waiting ? 'none' : 'auto'} aria-hidden={waiting}
        style={{height: position?.height, gap, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', opacity: waiting ? 0 : 1}}>
        {children.map((child, i) => (
          <View key={child.key} nativeID={order[i]} onLayout={e => measure(i, e.nativeEvent.layout.height)}
            style={[{width}, position && {position: 'absolute', ...position.positions[i]}]}>
            {child}
          </View>
        ))}
      </View>
    </CardArt>
  );
}
