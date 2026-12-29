import React, {useRef, useState} from 'react';
import {Text, View} from './Phone';
import {StyleSheet} from 'react-native';
import {CardDetails, CardRow} from './CardRow';
import {useCloseCovered} from './cover';
import {Mosaic, useCardGrid, type GridScroll} from './Mosaic';
import {byType, openingTypes, type BoardCard} from './cardGuide';
import {cardInfo} from './cards';
import {Control} from './UI';
import {guardNextPress} from './turnDraft';
import Ionicons from '@expo/vector-icons/Ionicons';
import {BoardIcon} from './GameIcon';
import {c, layout, size, tags, type, display} from './design';
import type {PublicPlayer} from './game';

type Props = {
  player: PublicPlayer;
  cards: Array<BoardCard>;

  // The cards the filters hide.
  hidden?: Array<BoardCard>;
  grouped: boolean;
  separateOpening?: boolean;
  own?: boolean;
  roster?: boolean;
  filtered?: boolean;
  controls?: (heading?: React.ReactNode) => React.ReactNode;
  scroll?: GridScroll;
  memory?: {reader?: string; openingCollapsed?: boolean};
  onTag?: (tag: string) => void;
};

function openingLabel(player: PublicPlayer) {
  const parts: string[] = [];
  let preludes = 0;
  for (const card of player.tableau) {
    const kind = cardInfo(card.name).type;
    if (kind === 'corporation') parts.push(card.name);
    if (kind === 'prelude') preludes++;
  }
  if (preludes) parts.push(preludes === 1 ? '1 Prelude' : preludes + ' Preludes');
  return parts.join(' · ');
}

export function Tableau({player, cards, hidden = [], grouped, separateOpening, own, controls, onTag, scroll, memory, roster, filtered}: Props) {
  const [collapsed, setCollapsed] = useState(memory?.openingCollapsed ?? false);
  // A filtered result should never disappear behind a previous collapse.
  const expanded = !roster || filtered || !collapsed;
  function toggleOpening() {
    if (memory) memory.openingCollapsed = !collapsed;
    setCollapsed(!collapsed);
  }
  const ordered = grouped ? byType(cards) : separateOpening ? byType(cards, openingTypes) : cards;
  const start = separateOpening ? ordered.filter(item => openingTypes.includes(item.info.type)) : [];
  const played = start.length ? ordered.slice(start.length) : ordered;
  const parked = separateOpening ? hidden.filter(item => !openingTypes.includes(item.info.type)) : hidden;
  const summary = useCardGrid(start.length);
  const grid = useCardGrid(played.length, false, undefined, parked.length);
  const [open, setOpen] = useState<{name: string; color: string} | undefined>(() =>
    memory?.reader && (!own || roster) ? {name: memory.reader, color: player.color} : undefined);
  const shown = open?.color === player.color ? cards.find(({card}) => card.name === open?.name) : undefined;
  const left = useRef(false);
  const show = React.useCallback((name: string) => setOpen({name, color: player.color}), [player.color]);
  if (!shown && open) setOpen(undefined);
  useCloseCovered(!!shown, () => setOpen(undefined));
  React.useLayoutEffect(() => {
    if (memory) memory.reader = !own || roster ? shown?.card.name : undefined;
  }, [memory, own, roster, shown?.card.name]);
  if (!player.tableau.length) return;
  const total = player.tableau.filter(card => !openingTypes.includes(cardInfo(card.name).type)).length;
  const discounts = player.tableau.flatMap(card => card.savings ?? [])
    .filter(effect => ['Earth Catapult', 'Research Outpost', 'Anti-Gravity Technology'].includes(effect.name));
  const sources = [...new Map(discounts.map(effect => [effect.name,effect])).values()];
  const counts = controls || roster ? [] : Object.entries(player.tags).filter(([name, count]) => count > 0 && (!own || name !== 'event'));
  const totals = counts.map(([name, count]) => (
    <View key={name} accessible accessibilityLabel={(tags[name]?.label ?? (name === 'event' ? 'Event' : name)) + ' ×' + count} style={s.tag}>
      <BoardIcon name={'tag-' + name} size={size.heading} />
      <Text style={type.strong}>{count}</Text>
    </View>
  ));
  function draw({card, status}: BoardCard, {width, measurements}: typeof grid.parked) {
    return <CardRow key={card.name} card={card} played onTag={onTag} actionStatus={status} width={width} measurements={measurements}
      detail={{open: card === shown?.card, show, left}} />;
  }
  const heading = <Text accessibilityRole="header" style={s.heading}>
    Played · {played.length === total ? total : played.length + ' of ' + total}
  </Text>;
  const beforeTools = roster && !filtered;
  const toolLabel = filtered ? <Text style={s.heading}>Board</Text> : heading;
  const label = roster && start.length ? openingLabel(player) : '';
  const opening = !!start.length && <>
    {roster && (filtered ? <Text accessibilityRole="header" style={s.heading}>{label}</Text> : (
      <Control testID="board.opening" accessibilityRole="button" accessibilityState={{expanded}}
        accessibilityLabel={label + (expanded ? ', hide cards' : ', show cards')}
        style={s.opening} onPress={guardNextPress(toggleOpening)}>
        <Text style={s.label}>{label}</Text>
        <View style={s.disclosure}>
          <Text style={[s.label, {color: c.mint}]}>{expanded ? 'Hide cards' : 'Show cards'}</Text>
          <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={size.small} color={c.mint} />
        </View>
      </Control>
    ))}
    {expanded && <Mosaic grid={summary} scroll={played.length ? undefined : scroll}>
      {start.map(item => draw(item, summary))}
    </Mosaic>}
  </>;
  return (
    <View style={[s.board, roster && s.roster]}>
      {!!sources.length && <Text style={type.small}>All projects · {sources.map(effect =>
        effect.name + ' −' + effect.amount + ' M€').join(' · ')}. See each card for its total.</Text>}
      {beforeTools && opening}
      {controls ? controls(roster ? toolLabel : undefined) :
        <View style={s.tags}>{totals}</View>}
      {!beforeTools && opening}
      {!beforeTools && separateOpening && !!played.length && heading}
      {played.length + parked.length > 0 && <Mosaic grid={grid} scroll={played.length ? scroll : undefined} parked={parked.map(item => draw(item, grid.parked))}>
        {played.map(item => draw(item, grid))}
      </Mosaic>}
      {shown && <CardDetails card={shown.card} played actionStatus={shown.status}
        left={left} onClose={() => setOpen(undefined)} />}
    </View>
  );
}

const s = StyleSheet.create({
  board: {gap: 4},
  roster: {gap: layout.gap},
  opening: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap',
    alignContent: 'center', gap: layout.gap, paddingVertical: 5},
  label: {...display, fontSize: size.small, flexShrink: 1},
  disclosure: {flexDirection: 'row', alignItems: 'center', gap: 4},
  tags: {flexDirection: 'row', flexWrap: 'wrap', columnGap: 5, rowGap: 2, alignItems: 'center'},
  tag: {flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 24},
  heading: {...type.head, lineHeight: 26},
});
