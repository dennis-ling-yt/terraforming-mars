import React, {useContext, useRef, useState} from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {CardDetails, CardRow} from './CardRow';
import {Covered} from './navigation';
import {Mosaic, useCardGrid, type GridScroll} from './Mosaic';
import {byType, openingTypes, type BoardCard} from './cardGuide';
import {cardInfo} from './cards';
import {BoardIcon} from './GameIcon';
import {size, tags, type} from './design';
import type {PublicPlayer} from './game';

type Props = {
  player: PublicPlayer;
  cards: Array<BoardCard>;
  grouped: boolean;
  separateOpening?: boolean;
  own?: boolean;
  controls?: (totals: React.ReactNode) => React.ReactNode;
  scroll?: GridScroll;
  memory?: {reader?: string};
  shortcut?: (name: string) => React.ComponentProps<typeof CardRow>['shortcut'];
};

export function Tableau({player, cards, grouped, separateOpening, own, controls, shortcut, scroll, memory}: Props) {
  const ordered = grouped ? byType(cards) : separateOpening ? byType(cards, openingTypes) : cards;
  const start = separateOpening ? ordered.filter(item => openingTypes.includes(item.info.type)) : [];
  const played = start.length ? ordered.slice(start.length) : ordered;
  const summary = useCardGrid(start.length);
  const grid = useCardGrid(played.length);
  const [open, setOpen] = useState<{name: string; color: string} | undefined>(() =>
    memory?.reader ? {name: memory.reader, color: player.color} : undefined);
  const shown = open?.color === player.color ? cards.find(({card}) => card.name === open?.name) : undefined;
  const left = useRef(false);
  if ((useContext(Covered) || !shown) && open) setOpen(undefined);
  React.useLayoutEffect(() => {
    if (memory) memory.reader = shown?.card.name;
  }, [memory, shown?.card.name]);
  if (!player.tableau.length) return;
  const total = player.tableau.filter(card => !openingTypes.includes(cardInfo(card.name).type)).length;
  const discounts = player.tableau.flatMap(card => card.savings ?? [])
    .filter(effect => ['Earth Catapult', 'Research Outpost', 'Anti-Gravity Technology'].includes(effect.name));
  const sources = [...new Map(discounts.map(effect => [effect.name,effect])).values()];
  const counts = Object.entries(player.tags).filter(([name, count]) => count > 0 && (!own || name !== 'event'));
  const totals = counts.map(([name, count]) => (
    <View key={name} accessible accessibilityLabel={(tags[name]?.label ?? (name === 'event' ? 'Event' : name)) + ' ×' + count} style={s.tag}>
      <BoardIcon name={'tag-' + name} size={size.heading} />
      <Text style={type.strong}>{count}</Text>
    </View>
  ));
  function draw({card, status}: BoardCard, {width, measurements}: typeof grid) {
    return <CardRow key={card.name} card={card} played actionStatus={status} width={width} measurements={measurements}
      detail={{open: card === shown?.card, show: () => setOpen({name: card.name, color: player.color}), left}} />;
  }
  return (
    <View style={s.board}>
      {!!sources.length && <Text style={type.small}>All projects · {sources.map(effect =>
        effect.name + ' −' + effect.amount + ' M€').join(' · ')}. See each card for its total.</Text>}
      {controls ? controls(totals) : <View style={s.tags}>{totals}</View>}
      {!!start.length && <Mosaic grid={summary} scroll={played.length ? undefined : scroll}>
        {start.map(item => draw(item, summary))}
      </Mosaic>}
      {separateOpening && !!played.length && <Text accessibilityRole="header" style={s.heading}>
        Played · {played.length === total ? total : played.length + ' of ' + total}
      </Text>}
      {!!played.length && <Mosaic grid={grid} scroll={scroll}>{played.map(item => draw(item, grid))}</Mosaic>}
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
