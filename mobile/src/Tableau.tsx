import React, {useContext, useRef, useState} from 'react';
import {StyleSheet, Text, useWindowDimensions, View} from 'react-native';
import {CardDetails, CardRow, Covered} from './CardRow';
import {Mosaic} from './Mosaic';
import {gridSize} from './presentation';
import {byType, type BoardCard, type CardOrder} from './cardGuide';
import {cardInfo} from './cards';
import {BoardIcon} from './GameIcon';
import {layout, size, smallCard, tags, type} from './design';
import type {PublicPlayer} from './game';

function opening(kind: string) {
  return kind === 'corporation' || kind === 'prelude';
}

type Props = {
  player: PublicPlayer;
  cards: Array<BoardCard>;
  grouped: boolean;
  ownOrder?: CardOrder;
  shortcut?: (name: string) => React.ComponentProps<typeof CardRow>['shortcut'];
};

export function Tableau({player, cards, grouped, ownOrder, shortcut}: Props) {
  const {width, fontScale} = useWindowDimensions();
  const grid = gridSize(width,fontScale);
  const {width:board,count:columns} = grid;
  const [open, setOpen] = useState<{name: string; color: string}>();
  const shown = open?.color === player.color ? cards.find(({card}) => card.name === open?.name) : undefined;
  const left = useRef(false);
  if ((useContext(Covered) || !shown) && open) setOpen(undefined);
  if (!player.tableau.length) return;
  // Keep the existing Players tab grouped. On My board the selected
  // order applies across the full list, including opening cards.
  const splitOpening = !ownOrder || ownOrder === 'original';
  const first = !splitOpening ? [] : cards.filter(item => opening(item.info.type));
  const played = !splitOpening ? cards : cards.filter(item => !opening(item.info.type));
  const total = player.tableau.filter(card => !opening(cardInfo(card.name).type)).length;
  const discounts = player.tableau.flatMap(card => card.savings ?? [])
    .filter(effect => effect.name === 'Earth Catapult' || effect.name === 'Research Outpost');
  const sources = [...new Map(discounts.map(effect => [effect.name,effect])).values()];
  const counts = Object.entries(player.tags).filter(([name, count]) => count > 0 && (!ownOrder || name !== 'event'));
  function draw({card, info, status}: BoardCard) {
    return <CardRow key={card.name} card={card} played actionStatus={status} width={board}
      measurements={smallCard} form={opening(info.type) ? 'full' : 'column'}
      detail={{open: card === shown?.card, show: () => setOpen({name: card.name, color: player.color}), left}} />;
  }
  return (
    <View style={s.board}>
      {!!sources.length && <Text style={type.small}>All projects · {sources.map(effect =>
        effect.name + ' −' + effect.amount + ' M€').join(' · ')}. See each card for its total.</Text>}
      {!!counts.length && <View style={s.tags}>
        {ownOrder && <Text style={type.small}>Your tags · full board</Text>}
        {counts.map(([name, count]) => (
          <View key={name} accessible accessibilityLabel={(tags[name]?.label ?? (name === 'event' ? 'Event' : name)) + ' ×' + count} style={s.tag}>
            <BoardIcon name={'tag-' + name} size={size.heading} />
            <Text style={type.strong}>{count}</Text>
          </View>
        ))}
      </View>}
      {!!first.length && <View style={{gap: smallCard.gap}}>
        {Array.from({length: Math.ceil(first.length / columns)}, (_, i) => (
          <View key={i} style={[s.columns,{gap:grid.gap}]}>{first.slice(i * columns, (i + 1) * columns).map(draw)}</View>
        ))}
      </View>}
      {played.length > 0 && (
        <>
          {!ownOrder && <Text accessibilityRole="header" style={s.heading}>Played · {total}</Text>}
          {ownOrder && !!first.length && <Text accessibilityRole="header" style={type.strong}>Projects</Text>}
          <Mosaic grid={grid}>{(grouped ? byType(played) : played).map(draw)}</Mosaic>
        </>
      )}
      {shown && <CardDetails card={shown.card} played actionStatus={shown.status} shortcut={shortcut?.(shown.card.name)}
        left={left} onClose={() => setOpen(undefined)} />}
    </View>
  );
}

const s = StyleSheet.create({
  board: {gap: layout.gap},
  tags: {flexDirection: 'row', flexWrap: 'wrap', columnGap: 5, rowGap: 2, marginHorizontal: -4},
  tag: {flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 24},
  heading: {...type.head, lineHeight: 26},
  columns: {flexDirection: 'row', gap: smallCard.gap, marginHorizontal: -layout.gap},
});
