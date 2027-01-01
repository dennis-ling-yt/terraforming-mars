import React, {useState} from 'react';
import {Platform, useWindowDimensions} from 'react-native';
import {Text, View} from './Phone';
import {opponents, presentRows, type DisplayEntry} from './activitySummary';
import ActivityLine from './ActivityLine';
import {addressed} from './computers.ts';
import {actorLine, newestFirst, verifiedParts} from './activityGroups';
import {NamedPlayer} from './NamedPlayer';
import {ActionResults, describedAction, Tile} from './ActionResults';
import {Cover, Covered} from './cover';
import {guardNextPress} from './turnDraft';
import {Control} from './UI';
import {focusOn} from './FilterSheet';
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

function counted(count: number, ungrouped?: boolean) {
  if (ungrouped) return count === 1 ? '1 entry' : count + ' entries';
  return count === 1 ? '1 action' : count + ' actions';
}

const ofRecap = (verb: string) => verb + (verb.includes(' ') ? ' of Recap, ' : ' Recap, ');

// `short` shows the newest actions, `line` only the heading. `all` fits without a button.
type Mode = 'full' | 'short' | 'line' | 'all';

// The heading stops growing here, so that it is as high as it was when Recap measured it.
const headingScale = 2;

export function RecapHeading({count, toggle, ungrouped, mode, less = 'Hide', hiding = 0, ref}: {
  count: number; toggle: () => void; ungrouped?: boolean;
  mode: Mode; less?: 'Hide' | 'Show less'; hiding?: number; ref?: React.Ref<React.ComponentRef<typeof View>>;
}) {
  const total = counted(count, ungrouped);
  const row = {minHeight: layout.tap, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: layout.gap} as const;
  if (mode === 'all') {
    return <View ref={ref} collapsable={false} style={row}>
      <Text maxFontSizeMultiplier={headingScale} accessibilityRole="header" accessibilityLabel={'Recap, ' + total}
        style={[type.head, {flexShrink: 1}]}>Recap</Text>
    </View>;
  }
  const verb = mode === 'short' ? hiding ? 'Show ' + hiding + ' more' : 'Show all' : mode === 'line' ? 'Show' : less;
  const spoken = ofRecap(verb) + (mode === 'short' && hiding < count ? count - hiding + ' of ' + total + ' shown' : total);
  return <Control ref={ref} testID="recap.toggle" accessibilityRole="button" accessibilityState={{expanded: mode === 'full'}}
    accessibilityLabel={spoken} onPress={guardNextPress(toggle)} style={row}>
    <Text maxFontSizeMultiplier={headingScale} style={[type.head, {flexShrink: 1}]}>Recap{mode === 'line' && ' · ' + total}</Text>
    <Text maxFontSizeMultiplier={headingScale} style={[type.strong, {color: c.mint}]}>{verb}</Text>
  </Control>;
}

type Box = React.RefObject<React.ComponentRef<typeof View> | null>;

// `area` is the part of Turn above the tab bar. `page` holds Recap and everything that has to stay in that part with it.
export type RecapRoom = {area: Box; page: Box; check?: (active: boolean) => void};

export function heightOf(node: unknown) {
  return (node as Partial<Element> | null)?.getBoundingClientRect?.().height ?? 0;
}

// Space between the last action and the turn buttons when Recap does not end in a button.
const lastGap = 10;

// Out of sight until the first frame. A clipped list would not do, since iOS reports no height for what it cuts off.
const unmeasured = {position: 'absolute', width: '100%', ...Platform.OS === 'web' ? {visibility: 'hidden'} as object : {opacity: 0}} as const;

/* Finds the newest actions that fit above the turn buttons. `fit` is undefined until they are measured, before the first frame.
   With `held`, the last answer stays. */
function useFit(room: RecapRoom | undefined, hidden: boolean | undefined, actions: ReadonlyArray<Action>, end: number, held: boolean | undefined) {
  const {width, height, fontScale} = useWindowDimensions();
  const panel = React.useRef<React.ComponentRef<typeof View>>(null);
  const heading = React.useRef<React.ComponentRef<typeof View>>(null);
  const dates = React.useRef<React.ComponentRef<typeof View>>(null);
  const list = React.useRef<React.ComponentRef<typeof View>>(null);
  const [resized, resize] = useState(0);
  const key = React.useMemo(() => ({}), [actions, width, height, fontScale, end, resized]);
  const [fit, setFit] = useState<{key: object; shown: ReadonlySet<string>; all: boolean; dated: boolean}>();
  const measured = React.useRef<number>(undefined);
  const space = () => {
    const area = heightOf(room?.area.current);
    const page = heightOf(room?.page.current);
    return area && page ? area - layout.gutter - page + heightOf(panel.current) : undefined;
  };
  const known = !!fit && (held || fit.key === key);
  React.useLayoutEffect(() => {
    // The actions that did not fit have no height to measure again.
    if (known) return;
    const left = hidden ? undefined : space();
    measured.current = left;
    if (left === undefined) return;
    const sizes = Array.from(list.current?.children ?? [], heightOf);

    // What stands above the first action comes with it.
    const intro = sizes.splice(0, sizes.length - actions.length);
    let used = intro.reduce((sum, size) => sum + size, heightOf(heading.current) + end);
    const whole = sizes.reduce((sum, size) => sum + size, used);

    // The generations of a Recap never take the room of an action.
    const all = whole <= left;
    const dated = whole + heightOf(dates.current) <= left;
    const shown = new Set<string>();
    for (const action of [...actions].sort((a, b) => b.at - a.at)) {
      used += sizes[actions.indexOf(action)];
      if (!all && used > left) break;
      shown.add(action.key);
    }
    setFit({key, all, dated, shown});
  }, [key, hidden, room, known]);
  React.useLayoutEffect(() => {
    if (!room || hidden) return;

    // A size that is only known after the first layout, such as that of the tab bar, can change the room.
    room.check = active => {
      // Behind another tab nobody sees the room change, and the return checks it.
      if (!active && measured.current !== undefined) return;
      const left = space();
      if (left !== undefined && (measured.current === undefined || Math.abs(left - measured.current) > 0.5)) resize(n => n + 1);
    };
    return () => {room.check = undefined;};
  }, [room, hidden]);
  return {panel, heading, dates, list, fit: known ? fit : undefined};
}

/* The lines from `from` up to `to` that tell one whole action. A larger `at` is newer, and `key` stays when the game is read again. */
type Action = {key: string; id?: string; from: number; to: number; counted: boolean; at: number};

/* The actions of a Recap, grouped by player with the newest first, and how many there are. Without a known action every line stands alone. */
function wholeActions(lines: ReadonlyArray<TurnEntry & DisplayEntry>) {
  const seen = new Set<string>();
  const actions: Array<Action> = [];
  const ids = lines.map(e => e.display?.play || e.history?.action || e.kind === 'card' || e.kind === 'standard' || e.kind === 'action' ?
    e.actor + ':' + (e.history?.action || e.generation + '.' + e.ordinal) : undefined);
  const known = ids.some(Boolean);
  ids.forEach((id, i) => {
    const prior = actions.at(-1);

    // A change that names no action belongs to the one it follows.
    if (known && prior && lines[i].actor === lines[i - 1].actor && (!id || id === prior.id)) {
      prior.to = i + 1;
      return;
    }
    actions.push({key: lines[i].generation + ':' + lines[i].ordinal, id, from: i, to: i + 1, counted: known ? !!id && !seen.has(id) : true, at: 0});
    if (id) seen.add(id);
  });

  // The log numbers the entries of a generation in order. The first action of a player carries the name, so no other action
  // of that player counts as newer. The top of the list is who acted last.
  for (let i = actions.length - 1; i >= 0; i--) {
    const {generation, ordinal, actor} = lines[actions[i].from];
    const next = actions[i + 1];
    actions[i].at = i ? Math.max(generation * 1e6 + ordinal, next && lines[next.from].actor === actor ? next.at : 0) : Infinity;
  }
  return {actions, count: seen.size};
}

// `held` keeps the actions in view while a sheet, which can belong to one of them, is open.
type Props = RecapState & {view: PlayerView; hidden?: boolean; held?: boolean; room?: RecapRoom; tight?: boolean; onFold?: (fromEnd: boolean) => void};

export default function TurnRecap({view, full, toggle, locate, hidden, held, room, tight, onFold}: Props) {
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
  const labels = React.useMemo(() => addressed(names, viewer), [names, viewer]);
  const {lines, actions, count, start, end, links} = React.useMemo(() => {
    const entries = opponents(initial ?? view);
    const {rows, links} = presentRows(entries, names, entry => activityPlacement(entry, spaces, entry.actor, locate)?.tile, viewer);
    const lines = newestFirst(rows);
    return {...wholeActions(lines), lines, links, start: rows[0]?.generation, end: rows.at(-1)?.generation};
  }, [initial, view, names, spaces, locate, viewer]);
  const {panel, heading, dates, list, fit} = useFit(room, hidden, actions, tight ? lastGap : 0, held);

  // The button at the end leaves with the press. An iPhone returns to the title of the turn instead.
  const fromEnd = React.useRef(false);
  React.useLayoutEffect(() => {
    if (fromEnd.current && Platform.OS !== 'ios') focusOn(heading.current);
    fromEnd.current = false;
  }, [full, heading]);
  if (!turnWindow) return null;
  if (!lines.length && !turnWindow.incomplete) return null;
  const generation = turnWindow.scope !== 'history' && start && start < view.game.generation ? 'Generation ' + start +
    (end && start < end ? ' to Generation ' + end : '') : '';
  const mode: Mode = fit?.all ? 'all' : full ? 'full' : !room || fit && !fit.shown.size ? 'line' : 'short';
  const measuring = mode === 'short' && !fit;
  const shown = mode === 'short' ? fit?.shown : undefined;
  const hiding = shown ? actions.filter(action => action.counted && !shown.has(action.key)).length : 0;
  const less = !room || fit?.shown.size === 0 ? 'Hide' : 'Show less';
  const total = count || lines.length;
  const press = (atEnd: boolean) => () => {
    fromEnd.current = atEnd;
    if (full) onFold?.(atEnd);
    toggle();
  };
  return <View testID="recap.panel" ref={panel} collapsable={false}
    style={{display: hidden ? 'none' : 'flex', width: '100%', paddingBottom: (mode === 'all' || mode === 'short') && tight ? lastGap : 0}}>
    <RecapHeading ref={heading} count={total} ungrouped={!count} mode={mode} less={less} hiding={hiding}
      toggle={press(false)} />
    {!!generation && mode !== 'line' && (mode === 'full' || !fit || fit.dated) && <View testID="recap.dates" ref={dates} collapsable={false}
      aria-hidden={measuring} style={measuring && unmeasured}>
      <Text style={type.small}>{generation}</Text>
    </View>}
    {mode !== 'line' && <View ref={list} collapsable={false} aria-hidden={measuring} pointerEvents={measuring ? 'none' : 'auto'} style={measuring && unmeasured}>
      {turnWindow.incomplete && <View collapsable={false}>
        <Text style={[type.small, {color: c.warning, marginBottom: 6}]}>Some earlier actions are missing from History</Text>
      </View>}
      {actions.map(action => <ActionLines key={action.key} measuring={measuring} hidden={!!shown && !shown.has(action.key)}>
        {lines.slice(action.from, action.to).map((entry, j) => {
          const i = action.from + j;
          const actor = entry.actor;
          const seat = verified(actor);
          const first = actor !== lines[i - 1]?.actor;
          return <Line key={entry.generation + ':' + entry.ordinal} entry={entry} actor={actor} seat={seat}
            viewer={entry.change?.from === color && self ? self.name : undefined}
            first={first} ruled={first && i > 0} last={i === lines.length - 1} names={labels} spaces={spaces} locate={locate} tiles={links(entry)} />;
        })}
      </ActionLines>)}
    </View>}
    {mode === 'full' && !!view.waitingFor && <Control testID="recap.fold" accessibilityRole="button" accessibilityState={{expanded: true}}
      accessibilityLabel={ofRecap(less) + counted(total, !count)} onPress={guardNextPress(press(true))} style={{justifyContent: 'center'}}>
      <Text style={[type.strong, {color: c.mint}]}>{less}</Text>
    </Control>}
  </View>;
}

/* The lines of one action. Out of sight, also before they are measured, they open nothing. */
function ActionLines({hidden, measuring, children}: {hidden: boolean; measuring: boolean; children: React.ReactNode}) {
  const [fold] = useState(() => new Cover());
  React.useLayoutEffect(() => fold.set(hidden || measuring));
  return <View testID="recap.action" collapsable={false} style={hidden && {display: 'none'}}>
    <Covered value={false} by={fold}>{children}</Covered>
  </View>;
}

/* The space around a line under its player's name, with a rule after the player's last one. */
export const groupedLine = (first: boolean, last: boolean) => [
  {paddingTop: first ? 10 : 0, marginTop: first ? 0 : 2},
  last && {borderBottomColor: c.line, borderBottomWidth: 1, paddingBottom: 2},
];

type LineProps = {
  entry: TurnEntry & DisplayEntry; actor: string; seat?: PlayerView['thisPlayer']; viewer?: string; first: boolean; ruled: boolean; last: boolean;
} & Omit<React.ComponentProps<typeof ActionResults>, 'entry' | 'compact'>;

const Line = React.memo(function Line({entry, actor, seat, viewer, first, ruled, last, ...targets}: LineProps) {
  const described = (entry.display || describedAction(entry)) && !!seat;
  const placed = seat && entry.text.startsWith(seat.name + ' placed ');
  const line = described ? entry : visibleLine(entry, entry.parts && !verifiedParts(entry) ? undefined : seat?.name, viewer);
  const placement = activityPlacement(entry, targets.spaces, seat?.name, targets.locate);
  const tile = placed && placement && !entry.parts && entry.history?.tile;
  const body = tile ? <Tile {...targets} justifyContent="flex-end"
    effect={{kind: 'tile', player: actor, tileType: placement.tile, space: tile.id}} /> :
    <ActivityLine recap flat entry={line} placement={placement} />;

  // The rule between two players belongs to the lower one, whose first action can follow a hidden one.
  return <View testID="recap.entry" style={[groupedLine(first, last), ruled && {marginTop: 2, borderTopColor: c.line, borderTopWidth: 1}]}>
    {first && <NamedPlayer color={actor} name={targets.names[actor] ?? actor} />}
    {described ? <ActionResults compact entry={entry} {...targets} /> :
      <View style={entry.kind === 'change' || tile ? {alignItems: 'flex-end'} : {minHeight: layout.tap, justifyContent: 'center'}}>
        {body}
      </View>}
  </View>;
}, (a, b) => a.first === b.first && a.ruled === b.ruled && a.last === b.last && a.seat?.name === b.seat?.name && a.viewer === b.viewer &&
  a.locate === b.locate && (a.entry === b.entry || JSON.stringify(a.entry) === JSON.stringify(b.entry)) &&
  (a.names === b.names || !a.entry.history?.effects || JSON.stringify(a.names) === JSON.stringify(b.names)) &&
  (!a.tiles.length && !b.tiles.length && !a.entry.history?.effects || a.spaces === b.spaces && JSON.stringify(a.tiles) === JSON.stringify(b.tiles)));
