import React from 'react';
import {StyleSheet, Text, useWindowDimensions, View} from 'react-native';
import {CardRow} from './CardRow';
import {byType, cardHeight, cardWidths, splitColumns, type BoardCard} from './cardGuide';
import {cardInfo} from './cards';
import {boardArt} from './boardArt';
import {GameIcon} from './GameIcon';
import {c, layout, size, smallCard, tags, type} from './design';
import type {PublicPlayer} from './game';

function opening(kind: string) {
  return kind === 'corporation' || kind === 'prelude';
}

type Props = {
  player: PublicPlayer;
  cards: Array<BoardCard>;
  grouped: boolean;
  filtered?: boolean;
  shortcut?: (name: string) => React.ComponentProps<typeof CardRow>['shortcut'];
};

export function Tableau({player, cards, grouped, filtered, shortcut}: Props) {
  const {width, fontScale} = useWindowDimensions();
  const {board, columns} = cardWidths(width, fontScale);
  if (!player.tableau.length) return;
  const first = cards.filter(item => opening(item.info.type));
  const played = cards.filter(item => !opening(item.info.type));
  const total = filtered ? player.tableau.filter(card => !opening(cardInfo(card.name).type)).length : played.length;
  const runs = splitColumns(grouped ? byType(played) : played, item => cardHeight(item, board, fontScale), columns);
  const counts = Object.entries(player.tags).filter(([, count]) => count > 0);
  function draw({card, info, status}: BoardCard, index: number) {
    return <CardRow key={card.name + ':' + index} card={card} played actionStatus={status} width={board}
      measurements={smallCard} form={opening(info.type) ? 'full' : 'column'} shortcut={shortcut?.(card.name)} />;
  }
  return (
    <View style={s.board}>
      {!!counts.length && <View style={s.tags}>
        {counts.map(([name, count]) => (
          <View key={name} accessible accessibilityLabel={(tags[name]?.label ?? name) + ' ×' + count} style={s.tag}>
            {Object.hasOwn(boardArt, 'tag-' + name)
              ? <GameIcon name={`tag-${name}`} color={c.white} size={size.heading} />
              : <Text style={type.small}>{name}</Text>}
            <Text style={type.strong}>{count}</Text>
          </View>
        ))}
      </View>}
      {!!first.length && <View style={{gap: smallCard.gap}}>
        {Array.from({length: Math.ceil(first.length / columns)}, (_, i) => (
          <View key={i} style={s.columns}>{first.slice(i * columns, (i + 1) * columns).map(draw)}</View>
        ))}
      </View>}
      {total > 0 && (
        <>
          <Text accessibilityRole="header" style={s.heading}>Played · {filtered ? played.length + ' of ' : ''}{total}</Text>
          <View style={s.columns}>
            {runs.map((run, i) => <View key={i} style={{width: board, gap: smallCard.gap}}>{run.map(draw)}</View>)}
          </View>
        </>
      )}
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
