import {activityText, playerName} from './computers.ts';
import React, {useState} from 'react';
import {ScrollView, useWindowDimensions} from 'react-native';
import {Text, View} from './Phone';
import Ionicons from '@expo/vector-icons/Ionicons';
import ActivityLine from './ActivityLine';
import {CardRow} from './CardRow';
import {keepTouch} from './gameSwipes';
import {Covered} from './navigation';
import {guardNextPress} from './turnDraft';
import {Control, styles} from './UI';
import {cardInfo} from './cards';
import {faceScale, openingTypes} from './cardGuide';
import {c, layout, size, smallCard, type} from './design';
import {playerByColor, type Card, type PlayerView, type TurnEntry} from './game';
import {activityPlacement} from './presentation';
import type {RecapState} from './PlaySession';

function OpeningCards({cards}: {cards: Card[]}) {
  const {width, fontScale} = useWindowDimensions();
  const [height, setHeight] = useState<number>();
  const available = Math.min(width, layout.maxWidth) - 2 * (layout.gutter + 12);
  const scroll = cards.length > 3;
  const slot = Math.floor((available - 2 * layout.small) / (scroll ? 2.7 : 3));

  // Lay out the normal printed face first so larger type does not wrap into a tall stack.
  const print = Math.max(slot, Math.round(124 * faceScale(fontScale)));
  const scale = slot / print;
  const gap = layout.small;
  const row = <View style={{width: (slot + gap) * cards.length - gap, height: height && Math.ceil(height * scale)}}>
    <View testID="recap.print" onLayout={event => setHeight(event.nativeEvent.layout.height)}
      style={{flexDirection: 'row', alignSelf: 'flex-start', flexShrink: 0, columnGap: gap / scale,
        transformOrigin: 'top left', transform: [{scale}]}}>
      {cards.map(card => <CardRow key={card.name} card={card} played recap width={print} measurements={smallCard} />)}
    </View>
  </View>;
  if (!scroll) return row;
  return <View onTouchStart={keepTouch}>
    <ScrollView horizontal showsHorizontalScrollIndicator={false}>{row}</ScrollView>
  </View>;
}

function count(n: number, unit: string) {
  return n + ' ' + unit + (n === 1 ? '' : 's');
}

const Summary = React.memo(function Summary({entries, names, color, generation}: {
  entries: TurnEntry[]; names: Map<string, string>; color: string; generation: number;
}) {
  const covered = React.useContext(Covered);
  let cards = 0;
  let standards = 0;
  const changes = new Map<string, {seat: string; verb: string; amount: number; unit: string; production?: boolean; source?: string}>();
  const passes = new Set<string>();
  for (const entry of entries) {
    if (entry.private || !entry.actor) continue;
    if (entry.kind === 'card') cards++;
    if (entry.kind === 'standard') standards++;
    if (entry.kind === 'pass') passes.add(activityText(entry.text));
    if (!entry.change) continue;
    const {unit, amount, production, from} = entry.change;
    const seat = from ?? entry.actor;
    if (!names.has(seat)) continue;
    const verb = from || amount < 0 ? 'lost' : 'gained';
    const parts = entry.parts?.map(p => p.text).join('') === entry.text ? entry.parts : undefined;
    const sources = parts?.filter(part => part.card && part.card === part.text);
    const source = sources?.length === 1 ? sources[0].card : undefined;
    const key = JSON.stringify([seat, verb, unit, production, source]);
    const total = changes.get(key);
    if (total) total.amount += Math.abs(amount);
    else changes.set(key, {seat, verb, amount: Math.abs(amount), unit, production, source});
  }
  const types = [cards && count(cards, 'card'), standards && count(standards, 'standard project')].filter(Boolean);
  const first = entries[0].generation;
  const last = entries[entries.length - 1].generation;
  const highlights = Array.from(changes.values()).sort((a, b) => Number(b.seat === color) - Number(a.seat === color));
  return <>
    {!!types.length && <Text style={type.body}>{types.join(' · ')}</Text>}
    {highlights.slice(0, 2).map(({seat, verb, amount, unit, production, source}, i) => {
      const lead = names.get(seat) + ' ' + verb + ' ' + amount + ' ';
      const resource = (unit === 'megacredits' ? 'M€' : unit) + (production ? ' production' : '');
      const parts = [{text: lead}, {text: resource, icon: unit}];
      const runs = source ? [...parts, {text: ' from '}, {text: source, card: source}] : parts;
      return <ActivityLine recap key={i} visible={!covered} entry={{parts: runs, text: runs.map(p => p.text).join(''), timestamp: 0, private: false}} />;
    })}
    {!!passes.size && <Text style={type.body}>{Array.from(passes).join(' · ')}</Text>}
    {(first !== generation || last !== first) &&
      <Text style={type.small}>Generation {first}{first !== last && ' to Generation ' + last}</Text>}
  </>;
});

// The actor comes from the visible event, never from parsing a player's name.
function actorLine(entry: TurnEntry, actor?: string, own = false): TurnEntry {
  if (!actor || !entry.history?.action || entry.private || !entry.text.startsWith(actor + ' ')) return entry;
  const address = (text: string) => own ? 'You' + text.slice(actor.length) : text.slice(actor.length + 1).replace(/^./, first => first.toUpperCase());
  const first = entry.parts?.[0];
  if (first && (first.card || first.icon || !first.text.startsWith(actor + ' '))) return entry;
  return {...entry, text: address(entry.text), parts: entry.parts?.map((p, i) => (i ? p : {...p, text: address(p.text)}))};
}

function visibleLine(entry: TurnEntry, actor: string | undefined, viewer: string | undefined) {
  if (entry.private) return entry;
  const line = actor ? actorLine(entry, actor) : entry;
  const source = viewer && ' from ' + viewer;
  const address = (text: string) => source && text.endsWith(source) ? text.slice(0, -source.length) + ' from you' : text;
  if (!line.parts || line.parts.map(p => p.text).join('') !== line.text) {
    return source ? {...line, text: address(line.text)} : line;
  }
  const standard = entry.kind === 'standard' && line.parts.length === 3 && line.parts[1].card &&
    line.parts[2].text === ' standard project';
  const parts = line.parts.map((part, i, all) => {
    if (part.card || part.icon) return part;
    if (source && i === all.length - 1) return {...part, text: address(part.text)};
    if (actor && entry.kind === 'card' && i === 0 && part.text === 'Played ' && all[1]?.card) return {...part, text: ''};
    if (actor && entry.change && i === 0 && all[1]?.icon && part.text === 'Gained ' + entry.change.amount + ' ') {
      return {...part, text: '+' + entry.change.amount + ' '};
    }
    if (entry.change && part.text === ' because of ' && all[i + 1]?.card) return {...part, text: ' from '};
    if (standard) return {...part, text: i === 0 ? part.text + 'standard project ' : ''};
    return part;
  }).filter(p => p.text);
  return {...line, parts, text: parts.map(p => p.text).join('')};
}

type LineProps = {
  entry: TurnEntry; actor?: string; viewer?: string; compact: boolean; separate: boolean;
  placement?: ReturnType<typeof activityPlacement>;
};

const Line = React.memo(function Line({entry, actor, viewer, compact, separate, placement}: LineProps) {
  const covered = React.useContext(Covered);
  return <View testID="recap.entry" style={separate && {marginTop: 4}}>
    {entry.private && <Text style={[type.small, {color: c.mint}]}>Only you</Text>}
    <ActivityLine recap entry={visibleLine(entry, compact ? actor : undefined, viewer)} visible={!covered} placement={placement} />
  </View>;
}, (a, b) => a.separate === b.separate && a.viewer === b.viewer && a.compact === b.compact && a.actor === b.actor &&
  a.placement?.tile === b.placement?.tile && a.placement?.locate === b.placement?.locate &&
  (a.entry === b.entry || JSON.stringify(a.entry) === JSON.stringify(b.entry)));

export function FoldedRecap({count, expand}: {count: number; expand: () => void}) {
  const covered = React.useContext(Covered);
  const inline = useWindowDimensions().fontScale > 2.5;
  const total = count === 1 ? '1 entry' : count + ' entries';
  return <Control testID="recap.toggle" disabled={covered} accessibilityRole="button" accessibilityState={{expanded: false}}
    accessibilityLabel={'Recap, ' + total} onPress={guardNextPress(expand)}
    style={[styles.controlRow, {borderRadius: layout.radius, backgroundColor: c.panel}]}>
    <Text style={[type.small, {color: c.white}, inline ? {fontSize: size.caption} : {flex: 1}]}>Recap</Text>
    {!inline && <Text style={[type.small, {color: c.mint}]}>{total}</Text>}
    <Ionicons name="chevron-down" color={c.mint} size={18} />
  </Control>;
}

type Props = RecapState & {
  compact?: boolean;
  view: PlayerView; hand: number; hidden?: boolean; onActivity?: () => void;
};

export default function TurnRecap({view, hand, compact, mode = compact ? 'closed' : 'summary', setMode, cardsOpen, setCardsOpen, locate, onActivity, hidden}: Props) {
  // A refreshed board can invalidate a link even while the choices stay put.
  const [initial] = useState(view.waitingFor ? {view, hand} : undefined);
  const snapshot = initial ?? {view, hand};
  const {turnWindow, thisPlayer, color, players, game} = snapshot.view;
  // The events stay frozen for this choice, but the live roster can disprove an attribution.
  const actorsByColor = React.useMemo(() => new Map(players.map(p => {
    const actor = playerByColor(players, p.color);
    return [p.color, actor && playerByColor(view.players, p.color)?.name === actor.name ? actor.name : undefined];
  })), [players, view.players]);
  const names = React.useMemo(() => new Map(Array.from(actorsByColor, ([seat, name]) =>
    [seat, !name ? seat : seat === color && name === thisPlayer.name ? 'You' : playerName(name)])), [actorsByColor, color, thisPlayer.name]);
  const open = mode !== 'closed';
  const covered = React.useContext(Covered);
  if (!turnWindow) return null;
  const {entries, scope, incomplete, actions} = turnWindow;
  if (compact && !open && !hidden) return <FoldedRecap count={entries.length} expand={() => setMode('summary')} />;
  const actors = Object.keys(actions).filter(actor => names.has(actor));
  const total = entries.length === 1 ? '1 entry' : entries.length + ' entries';
  const title = actors.map(actor => names.get(actor) + ' · ' + count(actions[actor], 'action')).join(' · ') ||
    (entries.length ? total : '');
  const label = scope === 'start' ? 'From the start' : scope === 'history' ? 'Visible history' : '';
  const identified = actorsByColor.get(color) === thisPlayer.name;
  const tiles = identified ? game.spaces.filter(space => space.color === color && space.tileType !== undefined).length : undefined;
  const played = openingTypes.flatMap(kind => thisPlayer.tableau.filter(card => cardInfo(card.name).type === kind));
  const namesLine = 'You · ' + played.map(card => card.name).join(' · ');
  const counts = snapshot.hand + ' in hand · ' + thisPlayer.tableau.length + ' on board' + (tiles === undefined ? '' : ' · ' + count(tiles, 'tile'));
  const long = entries.length > 4 || entries.length > 1 && entries.reduce((n, e) => n + e.text.length, 0) > 260;
  const all = mode === 'all';
  const heading = long && mode === 'summary' && label && title === total ? label : [label, title].filter(Boolean).join(' · ');
  const toggle = all ? 'Show summary' : 'Show all ' + total;
  return <View testID="recap.panel" style={{display: hidden ? 'none' : 'flex', width: '100%',
    backgroundColor: c.panel, borderRadius: layout.radius, paddingHorizontal: 12, paddingBottom: long || !entries.length ? 8 : 4}}>
    <View style={styles.row}>
      <Control disabled={covered} testID="recap.toggle" accessibilityRole="button" accessibilityState={{expanded: open}}
        accessibilityLabel={['Recap', label, title].filter(Boolean).join(', ')}
        onPress={guardNextPress(() => setMode(open ? 'closed' : 'summary'))}
        style={[styles.row, {flex: 1}]}>
        <Text style={compact ? [type.small, {color: c.white}] : type.heading}>Recap</Text>
        {!compact && <Text style={[type.strong, {flex: 1, textAlign: 'right', color: c.mint}]}>{heading}</Text>}
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} color={c.mint} size={18} />
      </Control>
      {onActivity && <Control disabled={covered} testID="recap.all" accessibilityRole="link" accessibilityLabel="History, view all activity"
        onPress={guardNextPress(onActivity)} style={styles.icon}>
        <Text style={[compact ? type.small : type.strong, {color: c.mint, textDecorationLine: 'underline'}]}>History</Text>
      </Control>}
    </View>
    {compact && !!heading && <Text style={[type.small, {color: c.mint}]}>{heading}</Text>}
    {open && played.length ? <>
      {cardsOpen && <OpeningCards cards={played} />}
      <Control testID="recap.cards" disabled={covered} accessibilityRole="button" accessibilityState={{expanded: cardsOpen}}
        accessibilityLabel={(cardsOpen ? 'Hide cards' : 'Show cards, ' + namesLine) + ', ' + counts}
        onPress={guardNextPress(() => setCardsOpen(!cardsOpen))} style={styles.row}>
        <View style={{flex: 1}}>
          {!cardsOpen && <Text style={type.strong}>{namesLine}</Text>}
          <Text style={type.small}>{counts}</Text>
        </View>
        {cardsOpen && <Text style={[type.small, {color: c.mint}]}>Hide cards</Text>}
        <Ionicons name={cardsOpen ? 'chevron-up' : 'chevron-down'} color={c.mint} size={16} />
      </Control>
    </> : <>
      {!!played.length && <Text style={type.strong}>{namesLine}</Text>}
      <Text style={type.small}>{counts}</Text>
    </>}
    {open && <View style={{marginTop: long ? 6 : 2, borderTopWidth: 1, borderTopColor: c.line,
      paddingTop: long || !entries.length || incomplete ? 8 : 0, gap: long ? 6 : 0}}>
      {incomplete && <Text style={[type.body, {color: c.warning}]}>History is incomplete</Text>}
      {!entries.length && !incomplete && <Text style={type.body}>No changes</Text>}
      {long && !all ? <Summary entries={entries} names={names} color={color} generation={game.generation} /> : entries.map((entry, i) => {
        const actor = entry.actor && entry.history?.actor === entry.actor ? actorsByColor.get(entry.actor) : undefined;
        const compact = !long && actors.length === 1 && actors[0] === entry.actor && !!entry.kind && !!entry.history?.turn;
        const separate = !long && i > 0 && (entry.kind === 'card' || entry.kind === 'standard' || entry.kind === 'action');
        const line = !compact && identified && entry.actor === color ? actorLine(entry, actor, true) : entry;
        return <Line key={entry.generation + ':' + entry.ordinal} entry={line} actor={actor} compact={compact}
          viewer={entry.change?.from === color && identified ? thisPlayer.name : undefined} separate={separate}
          placement={activityPlacement(line, view.game.spaces, line === entry ? actor : 'You', locate)} />;
      })}
      {long && <Control disabled={covered} testID="recap.expand" accessibilityRole="button" accessibilityLabel={toggle}
        accessibilityState={{expanded: all}} onPress={guardNextPress(() => setMode(all ? 'summary' : 'all'))} style={styles.row}>
        <Text style={[type.strong, {color: c.mint, flex: 1}]}>{toggle}</Text>
        <Ionicons name={all ? 'chevron-up' : 'chevron-down'} color={c.mint} size={18} />
      </Control>}
    </View>}
  </View>;
}
