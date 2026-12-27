import React, {useState} from 'react';
import {Text, View} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import ActivityLine from './ActivityLine';
import {CardDetails, Covered, useDetailFocus, useSheet} from './CardRow';
import {guardNextPress} from './turnDraft';
import {GlassControl} from './Glass';
import {styles} from './UI';
import {shortLine} from './activityGroups';
import {cardInfo} from './cards';
import {openingTypes} from './cardGuide';
import {c, layout, type} from './design';
import type {Card, PlayerView, TurnEntry} from './game';
import {placementTarget, type PlacementLink} from './presentation';

type Mode = 'summary' | 'all' | 'closed';

export function useRecap(view: PlayerView, locate: (target: PlacementLink) => void) {
  const {generation} = view.game;
  const boundary = view.turnWindow?.boundary ?? view.turnWindow?.scope;
  const [prior, remember] = useState({generation, boundary, reset: 0});
  const [mode, setMode] = useState<Mode>('summary');
  if (boundary !== prior.boundary || generation < prior.generation) {
    remember({generation, boundary, reset: prior.reset + 1});
    setMode('summary');
  } else if (generation !== prior.generation) {
    remember({...prior, generation});
  }
  return {reset: prior.reset, mode, setMode, locate};
}

function PlayedCard({card}: {card: Card}) {
  const corporation = cardInfo(card.name).type === 'corporation';
  const label = corporation ? 'Your corporation' : 'Prelude';
  const [open, show] = useSheet(card.name);
  const trigger = useDetailFocus(open);
  return <>
    <GlassControl glassInset={6} ref={trigger} accessibilityRole="link" accessibilityLabel={card.name} accessibilityHint={label} onPress={guardNextPress(() => show(true))}
      style={{justifyContent: 'center', flexShrink: 1, maxWidth: '100%', paddingHorizontal: layout.small * 2}}>
      <Text style={[type.small, {marginTop: 5}]}>{label}</Text>
      <Text style={[type.strong, {marginBottom: 5, color: corporation ? c.gold : c.revision, textDecorationLine: 'underline'}]}>{card.name}</Text>
    </GlassControl>
    {open && <CardDetails played card={card} onClose={() => show(false)} />}
  </>;
}

function count(n: number, unit: string) {
  return n + ' ' + unit + (n === 1 ? '' : 's');
}

const Summary = React.memo(function Summary({entries, names, color}: {entries: TurnEntry[]; names: Map<string, string>; color: string}) {
  const covered = React.useContext(Covered);
  let cards = 0;
  let standards = 0;
  const changes = new Map<string, {seat: string; verb: string; amount: number; unit: string; production?: boolean; source?: string}>();
  const passes = new Set<string>();
  for (const entry of entries) {
    if (entry.private || !entry.actor) continue;
    if (entry.kind === 'card') cards++;
    if (entry.kind === 'standard') standards++;
    if (entry.kind === 'pass') passes.add(entry.text);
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
      return <ActivityLine key={i} visible={!covered} entry={{parts: runs, text: runs.map(p => p.text).join(''), timestamp: 0, private: false}} />;
    })}
    {!!passes.size && <Text style={type.body}>{Array.from(passes).join(' · ')}</Text>}
    <Text style={type.small}>Generation {first}{first !== last && ' to Generation ' + last}</Text>
  </>;
});

type LineProps = {
  entry: TurnEntry; actor?: string; compact: boolean; tile?: number; locate: (target: PlacementLink) => void;
};

const Line = React.memo(function Line({entry, actor, compact, tile, locate}: LineProps) {
  const covered = React.useContext(Covered);
  const target = entry.history?.tile;
  const placement = target && tile !== undefined ? {
    tile, actor: actor && !entry.parts && entry.text.startsWith(actor + ' ') ? actor : undefined,
    open: () => locate(target),
  } : undefined;
  return <View testID="recap.entry">
    {entry.private && <Text style={[type.small, {color: c.mint}]}>Only you</Text>}
    <ActivityLine entry={compact ? shortLine(entry, actor) : entry} visible={!covered} placement={placement} />
  </View>;
}, (a, b) => a.compact === b.compact && a.tile === b.tile && a.actor === b.actor && a.locate === b.locate &&
  (a.entry === b.entry || JSON.stringify(a.entry) === JSON.stringify(b.entry)));

type Props = ReturnType<typeof useRecap> & {
  view: PlayerView; hand: number; hidden?: boolean; onActivity?: () => void;
};

export default function TurnRecap({view, hand, mode, setMode, locate, onActivity, hidden}: Props) {
  // A refreshed board can invalidate a link even while the choices stay put.
  const [initial] = useState(view.waitingFor ? {view, hand} : undefined);
  const snapshot = initial ?? {view, hand};
  const {turnWindow, thisPlayer, color, players, game} = snapshot.view;
  const names = React.useMemo(() => new Map(players.map(p => [p.color, p.color === color ? 'You' : p.name])), [players, color]);
  if (!turnWindow) return null;
  const {entries, scope, incomplete, actions} = turnWindow;
  const actors = Object.keys(actions).filter(actor => names.has(actor));
  const total = entries.length === 1 ? '1 entry' : entries.length + ' entries';
  const title = actors.map(actor => names.get(actor) + ' · ' + count(actions[actor], 'action')).join(' · ') ||
    (entries.length ? total : '');
  const label = scope === 'start' ? 'From the start' : scope === 'history' ? 'Visible history' : '';
  const tiles = game.spaces.filter(space => space.color === color && space.tileType !== undefined).length;
  const played = openingTypes.flatMap(kind => thisPlayer.tableau.filter(card => cardInfo(card.name).type === kind));
  const long = entries.length > 4 || entries.length > 1 && entries.reduce((n, e) => n + e.text.length, 0) > 260;
  const open = mode !== 'closed';
  const all = mode === 'all';
  const toggle = all ? 'Show summary' : 'Show all ' + total;
  return <View testID="recap.panel" style={{display: hidden ? 'none' : 'flex',
    backgroundColor: c.panel, borderRadius: layout.radius, paddingHorizontal: 12, paddingBottom: 10}}>
    <GlassControl testID="recap.toggle" accessibilityRole="button" accessibilityState={{expanded: open}}
      onPress={guardNextPress(() => setMode(open ? 'closed' : 'summary'))}
      style={[styles.controlRow, {paddingHorizontal: 0, borderWidth: 0}]}>
      <Text style={type.heading}>Recap</Text>
      <Text style={[type.strong, {flex: 1, textAlign: 'right', color: c.mint}]}>{[label, title].filter(Boolean).join(' · ')}</Text>
      <Ionicons name={open ? 'chevron-up' : 'chevron-down'} color={c.mint} size={18} />
    </GlassControl>
    <View style={{flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 4}}>
      {played.map(card => <PlayedCard key={card.name} card={card} />)}
    </View>
    <Text style={[type.small, {marginTop: 4}]}>{snapshot.hand} in hand · {thisPlayer.tableau.length} on board · {count(tiles, 'tile')}</Text>
    {open && <View style={{marginTop: 8, borderTopWidth: 1, borderTopColor: c.line, paddingTop: 6, gap: 6}}>
      {incomplete && <Text style={[type.body, {color: c.warning}]}>History is incomplete</Text>}
      {!entries.length && !incomplete && <Text style={type.body}>No changes</Text>}
      {long && !all ? <Summary entries={entries} names={names} color={color} /> : entries.map(entry => {
        const target = !entry.private && entry.history?.tile;
        const id = target && placementTarget(view.game.spaces, target);
        const tile = id ? view.game.spaces.find(space => space.id === id)?.tileType : undefined;
        const actor = entry.actor && entry.history?.actor === entry.actor ? players.find(p => p.color === entry.actor)?.name : undefined;
        const compact = !long && actors.length === 1 && actors[0] === entry.actor && !!entry.kind && !!entry.history?.turn;
        return <Line key={entry.generation + ':' + entry.ordinal} entry={entry} actor={actor} compact={compact} tile={tile} locate={locate} />;
      })}
      {long && <GlassControl testID="recap.expand" accessibilityRole="button" accessibilityLabel={toggle}
        accessibilityState={{expanded: all}} onPress={guardNextPress(() => setMode(all ? 'summary' : 'all'))} style={styles.controlRow}>
        <Text style={[type.strong, {color: c.mint, flex: 1}]}>{toggle}</Text>
        <Ionicons name={all ? 'chevron-up' : 'chevron-down'} color={c.mint} size={18} />
      </GlassControl>}
      {onActivity && <GlassControl testID="recap.all" accessibilityRole="button" accessibilityLabel="View all activity"
        onPress={guardNextPress(onActivity)} style={styles.controlRow}>
        <Text style={[type.strong, {color: c.mint, flex: 1}]}>View all activity</Text>
        <Ionicons name="arrow-forward" color={c.mint} size={18} />
      </GlassControl>}
    </View>}
  </View>;
}
