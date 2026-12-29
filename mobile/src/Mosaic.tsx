import React, {Activity, useId, useLayoutEffect, useRef, useState} from 'react';
import {Platform, useWindowDimensions, View, type LayoutChangeEvent, type ScrollView} from 'react-native';
import {cardGrid, firstCells, gridSize, placements} from './presentation';
import {CardArt} from './GameIcon';
import {useAdviceChecked} from './CardRow';
import {same} from './same';

export const GridPending = React.createContext<((pending: boolean) => void) | undefined>(undefined);
export type GridAnchor = {
  offset: number;

  // Counts the scroll steps, so a list that returns to where it was still counts as moved.
  moves?: number;

  // True while a finger drags the list, also when it rests.
  held?: boolean;

  // Where the grid starts in the scrolled content. The cards are measured from the same point.
  top?: number;
  cards?: Array<{key: React.ReactElement['key']; top: number; bottom: number}>;
};
// React Native's types leave out the lengths that only a browser can calculate.
export type ListHeight = number | `${number}%`;
export type GridScroll = {
  ref: React.RefObject<React.ComponentRef<typeof ScrollView> | null>; anchor: GridAnchor;
  clearance?: number; noticeHeight?: number; setSearchHeight?: (height: ListHeight) => void;
};

export function useCardGrid(visible: number, pairedPayment = false, onHeight?: (height: number) => void, hidden = 0) {
  const {width, fontScale} = useWindowDimensions();
  const [available, setAvailable] = useState<number>();
  const grid = cardGrid(width, fontScale, visible, available);

  // Hidden cards wait at the size they have once the filters are cleared.
  const parked = cardGrid(width, fontScale, visible + hidden, available);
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
  return {...grid, parked, fontScale, paymentGroup, visit, resize, onLayout: (event: LayoutChangeEvent) => resize(event.nativeEvent.layout.width, event.nativeEvent.layout.height)};
}

// A short card with its hint line, and the header above every list. Enough cards are drawn first to fill the screen.
const shortCard = 140;
const above = 260;

// `display` hides a parked card from screen readers in a browser too, and WebKit is slow to show one marked as hidden.
const hiddenToReaders = Platform.OS === 'web' ? undefined : true;

// Until every card is drawn, the ones still to come count as an average card.
function estimated(sizes: Array<number>) {
  const known = sizes.filter(Boolean);
  const average = Math.ceil(known.reduce((sum, size) => sum + size, 0) / Math.max(1, known.length));
  return known.length === sizes.length ? sizes : sizes.map(size => size || average);
}

function webRect(node?: Pick<Element, 'getBoundingClientRect'> | null) {
  return Platform.OS === 'web' ? node?.getBoundingClientRect?.() : undefined;
}

// How far the card at the top edge of the screen moves when the cards are placed again.
function moved({offset, cards}: GridAnchor, next: NonNullable<GridAnchor['cards']>) {
  const prior = cards?.find(card => card.top <= offset && card.bottom > offset && next.some(({key}) => key === card.key));
  const card = prior && next.find(({key}) => key === prior.key);
  return prior && card ? card.top - prior.top : 0;
}

type Props = {
  grid: ReturnType<typeof useCardGrid>;
  children: React.ReactElement<{selected?: boolean}>[];

  // Cards the filters hide. One that was on screen stays drawn, so clearing a filter shows it at once.
  parked?: Array<React.ReactElement>;
  downColumns?: boolean;
  scroll?: GridScroll;

  // True when the screen around a list without `scroll` is scrolled down.
  scrolled?: boolean;
};

type Measurements = {key: string; order: string; sizes: Array<number>; initial?: Array<number>; loading?: boolean; expired?: boolean};

export function Mosaic({grid, children, parked = [], downColumns, scroll, scrolled}: Props) {
  const list = useRef<React.ComponentRef<typeof View>>(null);
  const restored = useRef(false);
  const prefix = useId();
  const order = children.map(child => prefix + child.key);
  const {count, width, gap} = grid;

  const arrangement = JSON.stringify([width, grid.fontScale, count, downColumns, order]);
  const [layout, setLayout] = useState<Measurements>({key: '', order: '', sizes: []});

  // Every card that was ever on, and those that are on now.
  const [shown] = useState(() => new Set<React.Key | null>());
  const [drawn] = useState(() => new Set<React.Key | null>());

  // A card that returns with the same content still has the height it had at this width. A resized screen starts over.
  const heights = React.useMemo(() => new Map<string, {height: number; content: unknown}>(), [grid.parked.width, grid.fontScale]);
  const checked = useAdviceChecked();
  const sizeKey = (i: number) => width + ' ' + children[i].key;
  const content = (i: number) => [checked, children[i].props];
  const recalled = children.map((child, i) => {
    const last = heights.get(sizeKey(i));
    return last && (drawn.has(child.key) || same(last.content, content(i))) ? last.height : 0;
  });
  const placed = recalled.every(Boolean) ? placements(recalled, count, width, gap, downColumns) : undefined;

  // Draw the cards in view first and the rest right after. A scrolled list needs every height to tell which those are.
  // Cards that are on already stay on.
  const window = useWindowDimensions();
  const every = scroll && placed ? false : scrolled || !!scroll && scroll.anchor.offset > 0 || children.some(child => child.props.selected);
  const ready = layout.order === arrangement && (layout.expired || layout.initial && !layout.loading);
  const [started, setStarted] = useState('');
  const whole = every || started === arrangement;
  React.useEffect(() => {
    if (!ready || started === arrangement) return;

    // A browser can start on the rest before it shows the first cards, so wait for its next frame.
    const frame = requestAnimationFrame(() => React.startTransition(() => setStarted(arrangement)));
    return () => cancelAnimationFrame(frame);
  }, [ready, started, arrangement]);
  const cells = whole ? children.map((_, i) => i) :
    scroll && placed ? inView(scroll.anchor, placed) :
      firstCells(children.length, count, Math.ceil((window.height - above) / shortCard), downColumns);
  const key = arrangement + cells.length;
  useLayoutEffect(() => {
    drawn.clear();
    for (const i of cells) {
      drawn.add(children[i].key);
      shown.add(children[i].key);
      const last = heights.get(sizeKey(i));
      if (last) last.content = content(i);
    }
  });
  const waitingCells = [...parked, ...children.filter((_, i) => !cells.includes(i))].filter(child => shown.has(child.key));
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
  if (placed && layout.key !== key) {
    setLayout({key, order: arrangement, sizes: recalled, initial: recalled, loading: layout.order === arrangement && layout.loading});
  }
  const {sizes, initial} = layout;
  const position = layout.key === key && initial ? placements(estimated(sizes), count, width, gap, downColumns, estimated(initial)) : undefined;

  function cardsAt(y: number, {positions}: ReturnType<typeof placements>, sizes: Array<number>) {
    return positions.map(({top}, i) => ({key: children[i].key, top: y + top, bottom: y + top + sizes[i]}));
  }

  function inView(anchor: GridAnchor, placed: ReturnType<typeof placements>) {
    const y = anchor.top ?? above;
    const offset = anchor.offset + moved(anchor, cardsAt(y, placed, recalled));
    const top = Math.min(offset - y, placed.height - window.height);
    return placed.positions.flatMap((card, i) => drawn.has(children[i].key) ||
      card.top + recalled[i] > top - above && card.top < top + window.height ? [i] : []);
  }

  function readHeights() {
    const nodes = list.current?.children;
    const sizes = recalled.slice();
    cells.forEach((i, at) => {
      const height = Math.ceil(nodes?.[at]?.getBoundingClientRect?.().height ?? 0);
      if (height) heights.set(sizeKey(i), {height, content: content(i)});
      sizes[i] = height;
    });
    return sizes;
  }

  const measuredOrder = useRef('');

  // Retained cells with unchanged bounds need not send another layout event after sorting.
  useLayoutEffect(() => {
    const sizes = readHeights();
    const fresh = measuredOrder.current !== arrangement;
    measuredOrder.current = arrangement;

    // Without a height to go by, the cards in view cannot be told apart.
    if (!sizes.some(Boolean)) setStarted(arrangement);

    // A single row already has its final positions. Only an actual image load can delay it.
    // Cards that join below the ones in view never hide them.
    setLayout(previous => {
      const loading = multipleRows && pending.size > 0 && (fresh || previous.loading);
      if (previous.key === key && !loading && !previous.loading && same(sizes, previous.sizes)) return previous;
      return {key, order: arrangement, sizes, initial: measured(sizes) ? sizes : undefined, loading};
    });
  }, [key, pending, multipleRows]);

  function measured(sizes: Array<number>) {
    return cells.every(i => sizes[i]);
  }

  function measure(i: number, height: number) {
    if (!(height > 0)) return;
    const value = Math.ceil(height);
    heights.set(sizeKey(i), {height: value, content: content(i)});
    setLayout(previous => {
      if (previous.key !== key || previous.sizes[i] === value) return previous;
      const sizes = previous.sizes.slice();
      sizes[i] = value;
      return {...previous, sizes, initial: previous.initial ?? (measured(sizes) ? sizes : undefined)};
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
    const live = webRect(list.current)?.width;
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
      setLayout(previous => previous.key === key ? {...previous, loading: false, expired: true} : previous);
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
    const settle = (y: number) => {
      if (!current) return;
      const cards = cardsAt(y, position, sizes);
      const shift = moved(anchor, cards);
      if (shift || (!restored.current && anchor.offset > 0)) {
        anchor.offset = Math.max(0, anchor.offset + shift);
        node.scrollTo({y: anchor.offset, animated: false});
      }
      restored.current = true;
      anchor.cards = cards;
      anchor.top = y;

      // What is above the list can change with the filters and bring other cards into view.
      if (!whole && placed && inView(anchor, placed).length > cells.length) setStarted(arrangement);
    };

    // `measureLayout` answers later in a browser, which could show the old position first.
    const [box, start] = [webRect(list.current), webRect(content)];
    if (box && start) settle(box.top - start.top);
    else list.current?.measureLayout(content, (_, y) => settle(y));
    return () => { current = false; };
  });

  return (
    <CardArt value={track}>
      <View ref={list} collapsable={false} experimental_accessibilityOrder={order} onLayout={event => grid.visit.live && measureGrid.current?.(event)}
        pointerEvents={waiting ? 'none' : 'auto'} aria-hidden={waiting}
        style={{height: position?.height, gap, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', opacity: waiting ? 0 : 1,
          display: children.length ? 'flex' : 'none'}}>
        {[...cells.map(i => (
          <View key={children[i].key} nativeID={order[i]} onLayout={e => measure(i, e.nativeEvent.layout.height)}
            style={[{width}, position && {position: 'absolute', ...position.positions[i]}]}>
            <Activity mode="visible">{children[i]}</Activity>
          </View>
        )), ...waitingCells.map(child => (
          <View key={child.key} testID="card.parked" aria-hidden={hiddenToReaders} style={{width, display: 'none'}}>
            <Activity mode="hidden">{child}</Activity>
          </View>
        ))]}
      </View>
    </CardArt>
  );
}
