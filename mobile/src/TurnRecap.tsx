import React, {useState} from 'react';
import {Text, View} from './Phone';
import {opponents, presentRows, type DisplayEntry} from './activitySummary';
import ActivityLine from './ActivityLine';
import {otherName} from './computers.ts';
import {actorLine, newestFirst, verifiedParts} from './activityGroups';
import {NamedPlayer} from './NamedPlayer';
import {ActionResults, describedAction, Tile} from './ActionResults';
import {guardNextPress} from './turnDraft';
import {Control} from './UI';
import {c, layout, type} from './design';
import {playerByColor, viewerSeat, type PlayerView, type TurnEntry} from './game';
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
  const total = ungrouped ? count === 1 ? '1 entry' : count + ' entries' :
    count === 1 ? '1 action' : count + ' actions';
  const verb = expanded ? 'Hide' : 'Show';
  return <Control testID="recap.toggle" accessibilityRole="button" accessibilityState={{expanded}}
    accessibilityLabel={verb + ' Recap, ' + total} onPress={guardNextPress(toggle)}
    style={{minHeight: layout.tap, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: layout.gap}}>
    <Text style={[type.head, {flexShrink: 1}]}>Recap{!expanded && ' · ' + total}</Text>
    <Text style={[type.strong, {color: c.mint}]}>{verb}</Text>
  </Control>;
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
  const names = React.useMemo(() => Object.fromEntries(players.filter(p => verified(p.color)).map(p => [p.color, p.name])), [players, verified]);
  const self = viewerSeat(view) && verified(color);
  const viewer = self ? color : undefined;
  const labels = React.useMemo(() => Object.fromEntries(Object.entries(names)
    .map(([key, name]) => [key, key === viewer ? 'You' : otherName(name)])), [names, viewer]);
  const {lines, start, end, links} = React.useMemo(() => {
    const entries = opponents(initial ?? view);
    const {rows, links} = presentRows(entries, names, entry => activityPlacement(entry, spaces, entry.actor, locate)?.tile, viewer);
    return {lines: newestFirst(rows), links, start: rows[0]?.generation, end: rows.at(-1)?.generation};
  }, [initial, view, names, spaces, locate, viewer]);
  if (!turnWindow) return null;
  if (!lines.length && !turnWindow.incomplete) return null;
  const count = new Set(lines.filter(e => e.display?.play || e.history?.action || e.kind === 'card' || e.kind === 'standard' || e.kind === 'action')
    .map(e => e.actor + ':' + (e.history?.action || e.generation + '.' + e.ordinal))).size;
  const generation = turnWindow.scope !== 'history' && start && start < view.game.generation ? 'Generation ' + start +
    (end && start < end ? ' to Generation ' + end : '') : '';
  return <View testID="recap.panel" style={{display: hidden ? 'none' : 'flex', width: '100%'}}>
    <RecapHeading count={count || lines.length} ungrouped={!count} expanded={!closed} toggle={toggle} />
    {!closed && <>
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

/* The space around a line under its player's name, with a rule after the player's last one. */
export const groupedLine = (first: boolean, last: boolean) => [
  {paddingTop: first ? 10 : 0, marginTop: first ? 0 : 2},
  last && {borderBottomColor: c.line, borderBottomWidth: 1, paddingBottom: 2},
];

type LineProps = {
  entry: TurnEntry & DisplayEntry; actor: string; seat?: PlayerView['thisPlayer']; viewer?: string; first: boolean; last: boolean;
} & Omit<React.ComponentProps<typeof ActionResults>, 'entry' | 'compact'>;

const Line = React.memo(function Line({entry, actor, seat, viewer, first, last, ...targets}: LineProps) {
  const described = (entry.display || describedAction(entry)) && !!seat;
  const placed = seat && entry.text.startsWith(seat.name + ' placed ');
  const line = described ? entry : visibleLine(entry, entry.parts && !verifiedParts(entry) ? undefined : seat?.name, viewer);
  const placement = activityPlacement(entry, targets.spaces, seat?.name, targets.locate);
  const tile = placed && placement && !entry.parts && entry.history?.tile;
  const body = tile ? <Tile {...targets} justifyContent="flex-end"
    effect={{kind: 'tile', player: actor, tileType: placement.tile, space: tile.id}} /> :
    <ActivityLine recap flat entry={line} placement={placement} />;
  return <View testID="recap.entry" style={groupedLine(first, last)}>
    {first && <NamedPlayer color={actor} name={targets.names[actor] ?? actor} />}
    {described ? <ActionResults compact entry={entry} {...targets} /> :
      <View style={entry.kind === 'change' || tile ? {alignItems: 'flex-end'} : {minHeight: layout.tap, justifyContent: 'center'}}>
        {body}
      </View>}
  </View>;
}, (a, b) => a.first === b.first && a.last === b.last && a.seat?.name === b.seat?.name && a.viewer === b.viewer &&
  a.locate === b.locate && (a.entry === b.entry || JSON.stringify(a.entry) === JSON.stringify(b.entry)) &&
  (a.names === b.names || !a.entry.history?.effects || JSON.stringify(a.names) === JSON.stringify(b.names)) &&
  (!a.tiles.length && !b.tiles.length && !a.entry.history?.effects || a.spaces === b.spaces && JSON.stringify(a.tiles) === JSON.stringify(b.tiles)));
