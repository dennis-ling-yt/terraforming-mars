import React, {useState} from 'react';
import {Text, View} from './Phone';
import ActivityLine from './ActivityLine';
import {actionRows, actorLine, newestFirst, verifiedParts} from './activityGroups';
import {NamedPlayer} from './NamedPlayer';
import {ActionResults, actionCard, describedAction, recordedResults, Tile} from './ActionResults';
import {Covered} from './navigation';
import {guardNextPress} from './turnDraft';
import {Control} from './UI';
import {c, layout, type} from './design';
import {playerByColor, viewerSeat, type ActionEffect, type PlayerView, type TurnEntry} from './game';
import {activityPlacement} from './presentation';
import type {RecapState} from './PlaySession';

function visibleLine(entry: TurnEntry, actor: string | undefined, viewer: string | undefined) {
  if (entry.private) return entry;
  const line = actor ? actorLine(entry, actor) : entry;
  const source = viewer && ' from ' + viewer;
  const address = (text: string) => source && text.endsWith(source) ? text.slice(0, -source.length) + ' from you' : text;
  const checked = verifiedParts(line);
  if (!checked) {
    return source ? {...line, text: address(line.text)} : line;
  }
  const parts = checked.map((part, i, all) => {
    if (part.card || part.icon) return part;
    if (part.player) return viewer === part.text ? {...part, text: 'you'} : part;
    if (source && i === all.length - 1) return {...part, text: address(part.text)};
    if (actor && entry.kind === 'card' && i === 0 && part.text === 'Played ' && all[1]?.card) return {...part, text: ''};
    if (actor && entry.change && i === 0 && all[1]?.icon && part.text === 'Gained ' + entry.change.amount + ' ') {
      return {...part, text: '+' + entry.change.amount + ' '};
    }
    if (entry.change && part.text === ' because of ' && all[i + 1]?.card) return {...part, text: ' from '};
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

// Older plays record the price and each public change separately.
function paidRows(entries: (TurnEntry & {actor: string})[], verified: (actor: string) => PlayerView['thisPlayer'] | undefined,
  spaces: PlayerView['game']['spaces'], locate: RecapState['locate']) {
  const roots = new Map<string, number>();
  for (const {history} of entries) {
    if (history?.role === 'action' && history.action) roots.set(history.action, (roots.get(history.action) ?? 0) + 1);
  }
  const rows: typeof entries = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const h = entry.history;
    const card = h?.role === 'action' && !h.effects ? actionCard(entry) : undefined;
    if (!card || !h?.action || !h.turn || h.actor !== entry.actor || !(h.paid || h.cost) ||
        !describedAction(entry, card) || !verified(entry.actor)) {
      rows.push(entry);
      continue;
    }
    const gains: ActionEffect[] = [];
    while (i + 1 < entries.length) {
      const next = entries[i + 1];
      const change = next.change;
      if (next.actor !== entry.actor ||
          next.generation !== entry.generation || next.ordinal !== entries[i].ordinal + 1 ||
          next.history?.actor !== entry.actor || next.history.action !== h.action || next.history.turn !== h.turn ||
          next.history.effects) break;
      if (next.history.tile) {
        const placement = activityPlacement(next, spaces, entry.actor, locate);
        if (!placement || next.history.role !== 'result' || next.parts || h.tile?.id === next.history.tile.id) break;
        gains.push({kind: 'tile', player: entry.actor, tileType: placement.tile, space: next.history.tile.id});
        i++;
        continue;
      }
      if (next.kind !== 'change' || !change || change.from || roots.get(h.action) !== 1) break;
      if (next.text.includes(' because of ') || next.parts?.some(part => part.card)) {
        const sources = verifiedParts(next)?.filter(part => part.card);
        if (!sources?.length || sources.some(part => part.card !== card.name || part.text !== card.name)) break;
      }
      gains.push({kind: change.production ? 'production' : 'stock', player: entry.actor, unit: change.unit, amount: change.amount});
      i++;
    }
    rows.push(gains.length ? {...entry, history: {...h, effects: recordedResults(entry, {spaces, locate}, gains)}} : entry);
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
  const {lines, start, end, links} = React.useMemo(() => {
    const entries = turnWindow?.entries.filter((e): e is TurnEntry & {actor: string} => !e.private && !!e.actor && e.actor !== color &&
      e.kind !== 'pass' && e.kind !== 'end' && (!e.history?.actor || e.history.actor === e.actor)) ?? [];
    const {rows, links} = actionRows(entries);
    return {lines: newestFirst(paidRows(rows, verified, spaces, locate)), links,
      start: rows[0]?.generation, end: rows.at(-1)?.generation};
  }, [turnWindow?.entries, color, verified, spaces, locate]);
  if (!turnWindow) return null;
  const names = Object.fromEntries(players.map(p => [p.color, verified(p.color)?.name ?? p.color]));
  if (!lines.length && !turnWindow.incomplete) return null;
  const count = new Set(lines.filter(e => e.history?.action || e.kind === 'card' || e.kind === 'standard' || e.kind === 'action')
    .map(e => e.actor + ':' + (e.history?.action || e.generation + '.' + e.ordinal))).size;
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
  const placed = seat && entry.text.startsWith(seat.name + ' placed ');
  const line = visibleLine(entry, entry.history?.actor === actor || placed ? seat?.name : undefined, viewer);
  const placement = activityPlacement(entry, targets.spaces, seat?.name, targets.locate);
  const tile = placed && placement && !entry.parts && entry.history?.tile;
  const body = tile ? <Tile {...targets} justifyContent="flex-end"
    effect={{kind: 'tile', player: actor, tileType: placement.tile, space: tile.id}} /> :
    <ActivityLine recap entry={line} visible={!covered} placement={placement} />;
  return <View testID="recap.entry" style={[
    {paddingTop: first ? 10 : 0, marginTop: first || entry.kind === 'change' ? 0 : 2},
    last && {borderBottomColor: c.line, borderBottomWidth: 1, paddingBottom: 2},
  ]}>
    {first && <NamedPlayer color={actor} name={targets.names[actor] ?? actor} />}
    {described ? <ActionResults compact entry={entry} {...targets} /> :
      <View style={entry.kind === 'change' || tile ? {alignItems: 'flex-end'} : {minHeight: layout.tap, justifyContent: 'center'}}>
        {body}
      </View>}
  </View>;
}, (a, b) => a.first === b.first && a.last === b.last && a.seat?.name === b.seat?.name && a.viewer === b.viewer &&
  a.locate === b.locate && (a.entry === b.entry || JSON.stringify(a.entry) === JSON.stringify(b.entry)) &&
  (!a.entry.history?.effects || JSON.stringify(a.names) === JSON.stringify(b.names)) &&
  (!a.tiles.length && !b.tiles.length && !a.entry.history?.effects || a.spaces === b.spaces && a.tiles === b.tiles));
