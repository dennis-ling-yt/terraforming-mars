import React, {useState} from 'react';
import {Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View} from 'react-native';
import {Tool} from './UI';
import type {Draft} from './decisions';
import {CardRow} from './CardRow';
import {Tableau} from './Tableau';
import {actionStatus, cardWidths, cardShortcut, nextCards, orderCards, projectCheck, type CardOrder, type CardSection} from './cardGuide';
import {cardInfo} from './cards';
import {c, display, largeCard, layout, size, tags, type} from './design';
import type {Card, PlayerView, Prompt} from './game';

type Props = {view: PlayerView; cards: Card[]} & (
  | {mode: CardSection; draft: Draft; onChoose?: (draft: Draft) => void}
  | {mode: 'picker'; prompt: Prompt; selected: string[]; onChange: (cards: string[]) => void;
    warnings: (card: Card) => React.ReactNode; payment?: React.ReactNode}
);

export function CardList(props: Props) {
  const {view, cards, mode} = props;
  if (!cards.length && mode !== 'picker') return null;
  return <List key={JSON.stringify([view.requestId, mode, cards.map(c => c.name)])} {...props} />;
}

function List(props: Props) {
  const {view, cards, mode} = props;
  const picker = props.mode === 'picker' ? props : undefined;
  const prompt = picker?.prompt;
  const max = prompt?.max ?? 1;
  const projects = mode === 'hand' || (prompt?.type === 'projectCard' && prompt.title === 'Play project card');
  const title = mode === 'hand' ? 'Hand' : 'Played';
  const [filter, setFilter] = useState<'all' | 'ready' | 'actions' | 'used'>('all');
  const [order, setOrder] = useState<CardOrder>('original');
  const [sorting, setSorting] = useState(false);
  const [searching, setSearching] = useState(false);
  const [search, setSearch] = useState('');
  const [tag, setTag] = useState('');
  const [expanded, setExpanded] = useState(false);
  const items = cards.map(card => {
    const info = cardInfo(card.name);
    const check = projects ? projectCheck(view, card.name) : undefined;
    const status = info.hasAction && (mode === 'played' || prompt?.selectBlueCardAction)
      ? actionStatus(view, card.name) : undefined;
    const ready = mode === 'played' ? status === 'Action ready' : !!check?.playable;
    return {card, info, check, status, ready, cost: card.calculatedCost ?? info.cost};
  });
  const showStatus = projects && items.length > 0 && items.every(item => item.check);
  const showReady = showStatus || (mode === 'played' && items.some(item => item.ready));
  const query = search.trim().toLowerCase();
  const matches = items.filter(({info, card}) =>
    (!tag || info.tags.includes(tag)) && card.name.toLowerCase().includes(query));
  const available = matches.filter(item => item.ready);
  const visible = filter === 'ready' && showReady ? available
    : filter === 'actions' ? matches.filter(item => item.info.hasAction)
    : filter === 'used' ? matches.filter(item => item.status === 'Used this generation')
    : matches;
  const sort = order === 'ready' && !showReady ? 'original' : order;
  const orderNames = {
    original: mode === 'hand' ? 'Hand order' : 'Play order',
    ready: mode === 'hand' ? 'Playable first' : 'Ready first',
    name: 'Name A–Z',
    cost: 'Lowest cost first',
  };
  const filtered = !!query || !!tag || filter !== 'all';
  const rows = picker ? items.filter(item => visible.includes(item) || picker.selected.includes(item.card.name))
    : orderCards(visible, sort);
  function clear() {
    setTag('');
    setSearch('');
    setFilter('all');
    setExpanded(false);
    setSearching(false);
  }
  const choices = [...new Set(items.flatMap(item => item.info.tags))];
  function chip(label: string, selected: boolean, onPress: () => void, key = label) {
    return (
      <Pressable key={key} accessibilityRole="button" accessibilityState={{selected}} onPress={onPress}
        style={[s.chip, selected && s.active]}>
        <Text style={[s.chipLabel, selected && s.chosen]}>{label}</Text>
      </Pressable>
    );
  }
  function sortChip(key: CardOrder) {
    return chip(orderNames[key], sort === key, () => {
      setOrder(key);
      setSorting(false);
    });
  }
  function shortcut(name: string) {
    if (props.mode === 'picker' || !props.onChoose) return;
    const choice = cardShortcut(view, props.mode, name, props.draft);
    if (choice) return {label: choice.label, onPress: () => props.onChoose?.(choice.draft)};
  }
  return (
    <View style={s.stack} testID={'cards.' + mode}>
      {max === 0 && prompt?.purchaseCost === undefined && (
        <Text style={type.body} accessibilityLiveRegion="polite">You can select 0 cards. Tap a card to inspect it.</Text>
      )}
      {(mode !== 'picker' || (projects && (showStatus || choices.length > 0)) || filtered) && (
        <View style={s.chips}>
          {showStatus && chip('All · ' + matches.length, filter === 'all', () => setFilter('all'))}
          {showStatus && chip('Playable · ' + available.length, filter === 'ready', () => setFilter('ready'))}
          {mode === 'played' && items.some(item => item.info.hasAction) && (
            <>
              {showReady && chip('Ready', filter === 'ready', () => setFilter(filter === 'ready' ? 'all' : 'ready'))}
              {chip('Actions', filter === 'actions', () => setFilter(filter === 'actions' ? 'all' : 'actions'))}
              {chip('Used', filter === 'used', () => setFilter(filter === 'used' ? 'all' : 'used'))}
            </>
          )}
          {!!choices.length && chip((tags[tag]?.label ?? tag) || 'Tags', expanded || !!tag, () => setExpanded(!expanded))}
          {filtered && chip('Clear', false, clear)}
          {mode !== 'picker' && <View style={s.tools}>
            <Tool label={'Search ' + title} icon="search" onPress={() => {
              setSearching(!searching);
              setSearch('');
            }} />
            <Tool label={'Sort ' + title} icon="swap-vertical" onPress={() => setSorting(!sorting)} />
          </View>}
        </View>
      )}
      {expanded && <View style={s.chips}>
        {choices.map(t => chip(tags[t]?.label ?? t, t === tag, () => {
          setTag(tag === t ? '' : t);
          setExpanded(false);
        }, 'tag.' + t))}
      </View>}
      {mode !== 'picker' && (
        <>
          {sort !== 'original' && <Text style={type.small}>{orderNames[sort]}</Text>}
          {sorting && <View style={s.chips}>
            {sortChip('original')}
            {showReady && sortChip('ready')}
            {mode === 'hand' && sortChip('cost')}
            {sortChip('name')}
          </View>}
          {searching && <TextInput accessibilityLabel={'Search ' + title + ' by name'} autoFocus
            value={search} onChangeText={setSearch} style={s.search} placeholder="Find a card"
            autoCapitalize="none" autoCorrect={false} placeholderTextColor={c.muted} returnKeyType="done" />}
        </>
      )}
      {visible.length === 0 && cards.length > 0 && <Text style={type.body}>No matching cards.</Text>}
      {mode === 'played' ? (
        <Tableau player={view.thisPlayer} cards={rows} grouped={sort === 'original'} filtered={filtered} shortcut={shortcut} />
      ) : (
        <CardRows payment={picker?.payment} rows={rows.map(({card, check, status}) => {
          const checked = !!picker?.selected.includes(card.name);
          const owner = prompt?.showOwner
            ? view.players.find(p => p.tableau.some(c => c.name === card.name)) : undefined;
          return {
            card, check, actionStatus: status, selected: checked,
            owner: !prompt?.showOwner ? undefined : !owner ? 'Owner unknown'
              : owner.color === view.color ? 'Your card' : 'Owned by ' + owner.name,
            shortcut: shortcut(card.name),
            useAction: prompt?.selectBlueCardAction,
            limit: !!picker && !checked && max > 1 && picker.selected.length >= max,
            warnings: picker?.warnings(card),
            onPress: picker && max > 0 ? () => picker.onChange(nextCards(picker.selected, card, max)) : undefined,
          };
        })} />
      )}
    </View>
  );
}

export function CardRows({rows, payment}: {
  rows: Array<React.ComponentProps<typeof CardRow>>;
  payment?: React.ReactNode;
}) {
  const {width, fontScale} = useWindowDimensions();
  const {across, hand} = cardWidths(width, fontScale);
  const cards = rows.map(props => <CardRow key={props.card.name} {...props} width={hand} />);
  const chosen = rows.findIndex(item => item.selected);

  // Payment goes under the row holding the chosen card. One flat list keeps each card mounted when others leave.
  if (chosen >= 0 && payment) {
    cards.splice((Math.floor(chosen / across) + 1) * across, 0, <View key="payment" style={s.payment}>{payment}</View>);
  }
  return (
    <View style={[s.cards, {width: across * hand + (across - 1) * largeCard.gap}]}>
      {cards}
    </View>
  );
}

const s = StyleSheet.create({
  stack: {gap: layout.gap},
  cards: {flexDirection: 'row', flexWrap: 'wrap', gap: largeCard.gap, marginHorizontal: -layout.gap},
  payment: {width: '100%', paddingHorizontal: layout.gap},
  tools: {flexDirection: 'row', gap: layout.gap, marginLeft: 'auto'},
  search: {...type.body, marginHorizontal: -layout.gap, paddingHorizontal: 12, minHeight: layout.tap, borderWidth: 1,
    borderColor: c.line, borderRadius: layout.small, backgroundColor: c.panel},
  chips: {flexDirection: 'row', flexWrap: 'wrap', gap: layout.gap, marginHorizontal: -layout.gap},
  chip: {
    backgroundColor: c.panel, borderRadius: layout.small, maxWidth: '100%',
    minHeight: layout.tap, justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 4,
  },
  chipLabel: {...display, fontSize: size.small, color: c.body},
  active: {backgroundColor: c.ready},
  chosen: {color: c.white},
});
