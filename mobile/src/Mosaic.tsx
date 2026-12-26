import React, {useId, useLayoutEffect, useRef, useState} from 'react';
import {useWindowDimensions, View, type LayoutChangeEvent, type ScrollView} from 'react-native';
import {cardGrid, gridSize, placements} from './presentation';

export type GridAnchor = {offset: number; cards?: Array<{key: React.ReactElement['key']; top: number; bottom: number}>};
export type GridScroll = {ref: React.RefObject<React.ComponentRef<typeof ScrollView> | null>; anchor: GridAnchor; clearance?: number; noticeHeight?: number};

export function useCardGrid(visible: number, pairedPayment = false) {
  const {width, fontScale} = useWindowDimensions();
  const [available, setAvailable] = useState<number>();
  const grid = cardGrid(width, fontScale, visible, available);
  const paymentGroup = pairedPayment ? gridSize(width, fontScale, true, available).count : grid.count;
  function onLayout({nativeEvent}: LayoutChangeEvent) {
    if (nativeEvent.layout.width > 0) setAvailable(nativeEvent.layout.width);
  }
  return {...grid, paymentGroup, onLayout};
}

type Props = {
  grid: ReturnType<typeof useCardGrid>;
  children: React.ReactElement[];
  downColumns?: boolean;
  scroll?: GridScroll;
};

export function Mosaic({grid, children, downColumns, scroll}: Props) {
  const [heights, setHeights] = useState<Record<string, number>>({});
  const list = useRef<React.ComponentRef<typeof View>>(null);
  const restored = useRef(false);
  const prefix = useId();
  const order = children.map(child => prefix + child.key);
  const {count, width, gap} = grid;
  const keys = children.map(child => width + ':' + child.key);
  const sizes = keys.map(key => heights[key]);
  const position = sizes.every(Boolean) ? placements(sizes, count, width, gap, downColumns) : undefined;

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
    <View ref={list} collapsable={false} experimental_accessibilityOrder={order} onLayout={grid.onLayout}
      style={{height: position?.height, gap, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start'}}>
      {children.map((child, i) => (
        <View
          key={child.key}
          nativeID={order[i]}
          style={[{width}, position && {position: 'absolute', ...position.positions[i]}]}
          onLayout={e => {
            const height = Math.ceil(e.nativeEvent.layout.height);
            if (height) setHeights(previous =>
              previous[keys[i]] === height ? previous : {...previous, [keys[i]]: height}
            );
          }}
        >
          {child}
        </View>
      ))}
    </View>
  );
}
