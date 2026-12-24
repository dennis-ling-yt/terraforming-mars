import React, {useContext, useRef, useState} from 'react';
import {StyleSheet, Text, useWindowDimensions, View} from 'react-native';
import {CardDetails, CardRow, Covered} from './CardRow';
import {Mosaic, type GridScroll} from './Mosaic';
import {cardGrid} from './presentation';
import {byType, type BoardCard} from './cardGuide';
import {cardInfo} from './cards';
import {BoardIcon} from './GameIcon';
import {size, smallCard, tags, type} from './design';
import type {PublicPlayer} from './game';

function opening(kind: string) {
  return kind === 'corporation' || kind === 'prelude';
}

type Props = {
  player: PublicPlayer;
  cards: Array<BoardCard>;
  grouped: boolean;
  own?: boolean;
  controls?: React.ReactNode;
  scroll?: GridScroll;
  memory?: {reader?: string};
  shortcut?: (name: string) => React.ComponentProps<typeof CardRow>['shortcut'];
};

export function Tableau({player, cards, grouped, own, controls, shortcut, scroll, memory}: Props) {
  const {width, fontScale} = useWindowDimensions();
  const grid = cardGrid(width, fontScale);
  const [open, setOpen] = useState<{name: string; color: string} | undefined>(() =>
    memory?.reader ? {name: memory.reader, color: player.color} : undefined);
  const shown = open?.color === player.color ? cards.find(({card}) => card.name === open?.name) : undefined;
  const left = useRef(false);
  if ((useContext(Covered) || !shown) && open) setOpen(undefined);
  React.useLayoutEffect(() => {
    if (memory) memory.reader = shown?.card.name;
  }, [memory, shown?.card.name]);
  if (!player.tableau.length) return;
  const ordered = grouped ? [...cards.filter(item => opening(item.info.type)),
    ...byType(cards.filter(item => !opening(item.info.type)))] : cards;
  const total = player.tableau.filter(card => !opening(cardInfo(card.name).type)).length;
  const discounts = player.tableau.flatMap(card => card.savings ?? [])
    .filter(effect => ['Earth Catapult', 'Research Outpost', 'Anti-Gravity Technology'].includes(effect.name));
  const sources = [...new Map(discounts.map(effect => [effect.name,effect])).values()];
  const counts = Object.entries(player.tags).filter(([name, count]) => count > 0 && (!own || name !== 'event'));
  function draw({card, info, status}: BoardCard) {
    return <CardRow key={card.name} card={card} played actionStatus={status} width={grid.width}
      measurements={smallCard} form={opening(info.type) ? 'full' : 'column'}
      detail={{open: card === shown?.card, show: () => setOpen({name: card.name, color: player.color}), left}} />;
  }
  return (
    <View style={s.board}>
      {!!sources.length && <Text style={type.small}>All projects · {sources.map(effect =>
        effect.name + ' −' + effect.amount + ' M€').join(' · ')}. See each card for its total.</Text>}
      {(!!counts.length || !!controls) && <View testID="board.tags" style={s.tags}>
        {counts.map(([name, count]) => (
          <View key={name} accessible accessibilityLabel={(tags[name]?.label ?? (name === 'event' ? 'Event' : name)) + ' ×' + count} style={s.tag}>
            <BoardIcon name={'tag-' + name} size={size.heading} />
            <Text style={type.strong}>{count}</Text>
          </View>
        ))}
        {controls}
      </View>}
      {!own && total > 0 && <Text accessibilityRole="header" style={s.heading}>Played · {total}</Text>}
      {!!ordered.length && <Mosaic grid={grid} scroll={scroll}>{ordered.map(draw)}</Mosaic>}
      {shown && <CardDetails card={shown.card} played actionStatus={shown.status} shortcut={shortcut?.(shown.card.name)}
        left={left} onClose={() => setOpen(undefined)} />}
    </View>
  );
}

const s = StyleSheet.create({
  board: {gap: 4},
  tags: {flexDirection: 'row', flexWrap: 'wrap', columnGap: 5, rowGap: 2, alignItems: 'center'},
  tag: {flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 24},
  heading: {...type.head, lineHeight: 26},
});
