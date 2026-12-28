import React, {useState} from 'react';
import {Text, View} from './Phone';
import ActivityLine from './ActivityLine';
import {actionRows, verifiedParts} from './activityGroups';
import {ActionActor, ActionResults, actionCard, describedAction} from './ActionResults';
import {Covered} from './navigation';
import {guardNextPress} from './turnDraft';
import {Control} from './UI';
import {c, layout, type} from './design';
import {playerByColor, viewerSeat, type ActionEffect, type PlayerView, type TurnEntry} from './game';
import {activityPlacement} from './presentation';
import type {RecapState} from './PlaySession';

function actorLine(entry: TurnEntry, actor?: string): TurnEntry {
  if (!actor || !entry.history?.action || entry.private || !entry.text.startsWith(actor + ' ')) return entry;
  const address = (text: string) => text.slice(actor.length + 1).replace(/^./, first => first.toUpperCase());
  const first = entry.parts?.[0];
  if (first && (first.card || first.icon || !first.text.startsWith(actor + ' '))) return entry;
  return {...entry, text: address(entry.text), parts: entry.parts?.map((p, i) => (i ? p : {...p, text: address(p.text)}))};
}

function visibleLine(entry: TurnEntry, actor: string | undefined, viewer: string | undefined) {
  if (entry.private) return entry;
  const line = actor ? actorLine(entry, actor) : entry;
  const source = viewer && ' from ' + viewer;
  const address = (text: string) => source && text.endsWith(source) ? text.slice(0, -source.length) + ' from you' : text;
  const checked = verifiedParts(line);
  if (!checked) {
    return source ? {...line, text: address(line.text)} : line;
  }
  const standard = entry.kind === 'standard' && checked.length === 3 && checked[1].card &&
    checked[2].text === ' standard project';
  const parts = checked.map((part, i, all) => {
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

export function RecapHeading({count, expanded, toggle, ungrouped}: {
  count: number; expanded: boolean; toggle: () => void; ungrouped?: boolean;
}) {
  const covered = React.useContext(Covered);
  const total = ungrouped ? count === 1 ? '1 entry' : count + ' entries' :
    count === 1 ? '1 action' : count + ' actions';
  const verb = expanded ? 'Hide' : 'Show';
  return <Control testID="recap.toggle" disabled={covered} accessibilityRole="button" accessibilityState={{expanded}}
    accessibilityLabel={verb + ' Recap, ' + total} onPress={guardNextPress(toggle)}
    style={{minHeight: layout.tap, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: layout.gap}}>
    <Text style={[type.head, {flexShrink: 1}]}>Recap{!expanded && ' · ' + total}</Text>
    <Text style={[type.strong, {color: c.mint}]}>{verb}</Text>
  </Control>;
}

// Older cash plays record the price and each public change separately.
function cashRows(entries: (TurnEntry & {actor: string})[], verified: (actor: string) => PlayerView['thisPlayer'] | undefined,
  spaces: PlayerView['game']['spaces'], locate: RecapState['locate']) {
  const rows: typeof entries = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const h = entry.history;
    const card = h?.cost === undefined ? undefined : actionCard(entry);
    if (h?.role !== 'action' || !h.action || !h.turn || h.actor !== entry.actor || h.effects || h.paid ||
        h.cost === undefined || !Number.isSafeInteger(h.cost) || h.cost <= 0 || !verified(entry.actor) || !card) {
      rows.push(entry);
      continue;
    }
    const effects: ActionEffect[] = [{kind: 'payment', player: entry.actor, unit: 'megacredits', amount: -h.cost}];
    while (i + 1 < entries.length) {
      const next = entries[i + 1];
      const change = next.change;
      if (next.kind !== 'change' || !change || change.from || next.actor !== entry.actor ||
          next.generation !== entry.generation || next.ordinal !== entries[i].ordinal + 1 ||
          next.history?.actor !== entry.actor || next.history.action !== h.action || next.history.turn !== h.turn ||
          next.history.effects || next.history.tile) break;
      if (next.text.includes(' because of ') || next.parts?.some(part => part.card)) {
        const sources = verifiedParts(next)?.filter(part => part.card);
        if (!sources?.length || sources.some(part => part.card !== card.name || part.text !== card.name)) break;
      }
      effects.push({kind: change.production ? 'production' : 'stock', player: entry.actor, unit: change.unit, amount: change.amount});
      i++;
    }
    const placement = activityPlacement(entry, spaces, entry.actor, locate);
    if (placement && h.tile) effects.push({kind: 'tile', player: entry.actor, tileType: placement.tile, space: h.tile.id});
    rows.push({...entry, history: {...h, effects}});
  }
  return rows;
}

type Props = RecapState & {view: PlayerView; hidden?: boolean};

export default function TurnRecap({view, closed, toggle, locate, hidden}: Props) {
  // A refresh must not move a pending choice, but it can revoke a seat or a placement.
  const [initial] = useState(view.waitingFor ? view : undefined);
  const {players, turnWindow, color} = initial ?? view;
  const spaces = view.game.spaces;
  const verified = React.useCallback((key: string) => {
    const p = playerByColor(players, key);
    return p && playerByColor(view.players, key)?.name === p.name ? p : undefined;
  }, [players, view.players]);
  const {rows: lines, links} = React.useMemo(() => {
    const entries = turnWindow?.entries.filter((e): e is TurnEntry & {actor: string} => !e.private && !!e.actor && e.actor !== color &&
      e.kind !== 'pass' && e.kind !== 'end' && (!e.history?.actor || e.history.actor === e.actor)) ?? [];
    const {rows, links} = actionRows(entries);
    return {rows: cashRows(rows, verified, spaces, locate), links};
  }, [turnWindow?.entries, color, verified, spaces, locate]);
  if (!turnWindow) return null;
  const names = Object.fromEntries(players.map(p => [p.color, verified(p.color)?.name ?? p.color]));
  if (!lines.length && !turnWindow.incomplete) return null;
  const count = new Set(lines.filter(e => e.history?.action || e.kind === 'card' || e.kind === 'standard' || e.kind === 'action')
    .map(e => e.actor + ':' + (e.history?.action || e.generation + '.' + e.ordinal))).size;
  const start = lines[0]?.generation;
  const end = lines.at(-1)?.generation;
  const generation = start && start < view.game.generation ? 'Generation ' + start +
    (end && start < end ? ' to Generation ' + end : '') : '';
  const self = viewerSeat(view) && verified(color);
  const labels = self ? {...names, [color]: 'You'} : names;
  return <View testID="recap.panel" style={{display: hidden ? 'none' : 'flex', width: '100%'}}>
    <RecapHeading count={count || lines.length} ungrouped={!count} expanded={!closed} toggle={toggle} />
    {!closed && <>
      {turnWindow.scope === 'history' && !turnWindow.incomplete && <Text style={type.small}>Visible history</Text>}
      {!!generation && <Text style={type.small}>{generation}</Text>}
      {turnWindow.incomplete && <Text style={[type.small, {color: c.warning, marginBottom: 6}]}>Some earlier actions are missing from History</Text>}
      {lines.map((entry, i) => {
        const actor = entry.actor;
        const seat = verified(actor);
        const first = actor !== lines[i - 1]?.actor;
        const last = actor !== lines[i + 1]?.actor;
        return <Line key={entry.generation + ':' + entry.ordinal} entry={entry} actor={actor} seat={seat}
          viewer={entry.change?.from === color && self ? self.name : undefined}
          first={first} last={last} names={labels} spaces={spaces} locate={locate} tiles={links(entry)} />;
      })}
    </>}
  </View>;
}

type LineProps = {
  entry: TurnEntry; actor: string; seat?: PlayerView['thisPlayer']; viewer?: string; first: boolean; last: boolean;
} & Omit<React.ComponentProps<typeof ActionResults>, 'entry' | 'compact'>;

const Line = React.memo(function Line({entry, actor, seat, viewer, first, last, ...targets}: LineProps) {
  const covered = React.useContext(Covered);
  const described = describedAction(entry) && !!seat;
  const line = visibleLine(entry, entry.history?.actor === actor && !entry.history.tile ? seat?.name : undefined, viewer);
  const placement = activityPlacement(entry, targets.spaces, seat?.name, targets.locate);
  return <View testID="recap.entry" style={[
    {paddingTop: first ? 8 : 0, marginTop: first || entry.kind === 'change' ? 0 : 2},
    last && {borderBottomColor: c.line, borderBottomWidth: 1, paddingBottom: 2},
  ]}>
    {first && <View style={{marginBottom: 6}}><ActionActor actor={actor} name={targets.names[actor] ?? actor} /></View>}
    {described ? <ActionResults compact entry={entry} {...targets} /> :
      <ActivityLine recap entry={line} visible={!covered} placement={placement} />}
  </View>;
}, (a, b) => a.first === b.first && a.last === b.last && a.seat?.name === b.seat?.name && a.viewer === b.viewer &&
  a.locate === b.locate && (a.entry === b.entry || JSON.stringify(a.entry) === JSON.stringify(b.entry)) &&
  (!a.entry.history?.effects || JSON.stringify(a.names) === JSON.stringify(b.names)) &&
  (!a.tiles.length && !b.tiles.length && !a.entry.history?.effects || a.spaces === b.spaces && a.tiles === b.tiles));
