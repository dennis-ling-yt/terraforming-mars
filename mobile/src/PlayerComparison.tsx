import React, {useState} from 'react';
import {Text, View} from './Phone';
import {StyleSheet, useWindowDimensions, type LayoutRectangle, type Pressable} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {c, layout, phoneScale, resources, size, tags, type} from './design';
import {contentWidth} from './presentation';
import {boardKey, boardSeat, turnPosition, viewerSeat, type PlayerView, type PublicPlayer, type Units} from './game';
import {BoardIcon} from './GameIcon';
import {Control} from './UI';
import {Dropdown} from './FilterSheet';
import {guardNextPress} from './turnDraft';
import {useDetailFocus, useSheet} from './CardRow';
import {cardInfo} from './cards';
import {playerState} from './standings';
import {duration} from './gameReview';
import {serviceClock} from './serviceClock.ts';
import {keepTouch, usePressVisit} from './gameSwipes';
import {balances, stockLabel} from './inventory';
import {ResourceCell, resourceCellWidth} from './ResourceCell';
import {fitNames} from './shortName';
import {opponentName, orderDiameter, rosterPoints, SeatMark, seatName, stripSpacing} from './Players';

function seatLabel(view: PlayerView, seat: PublicPlayer) {
  return viewerSeat(view, seat) ? seatName(seat) + ' (you)' : opponentName(seat);
}

export function PlayerSwitcher({view, player, select}: {
  view: PlayerView; player?: PublicPlayer; select: (player?: PublicPlayer) => void;
}) {
  const {width, fontScale} = useWindowDimensions();
  const visit = usePressVisit(view);
  const count = view.players.length;
  const scale = phoneScale(width);
  const label = [all.label, {fontSize: size.body}];
  const paddingVertical = stripSpacing(width, fontScale).inset;

  // Leave room for the All button, the gaps, and the number beside each name.
  const textScale = scale * fontScale;
  const available = (contentWidth(width) - layout.tap - count) / Math.max(1, count);
  const room = (available - orderDiameter * textScale - 4) / (size.body * textScale);
  const full = fitNames(view, Infinity);
  const names = fitNames(view, room);

  // Up to four players share the strip with shortened names while a few letters of each still show.
  // Below 375 pt the resource arrow leaves less than 44 pt clear on a crowded player button.
  const menu = available < layout.tap || (width < 375 && count >= 4) || names.some((name, i) => name !== full[i] &&
    (count > 4 || Array.from(name.replace('…', '')).length < 4));

  // A resize or another text size moves the menu button, so it closes a list placed below the old position.
  const [open, show] = useSheet(width + ':' + fontScale + ':' + (player ? boardKey(player) : ''));
  const [anchor, setAnchor] = useState<LayoutRectangle>({x: 0, y: 0, width: 0, height: 0});
  const trigger = useDetailFocus(open);
  const first = React.useRef<React.ComponentRef<typeof Pressable>>(null);
  const openMenu = () => trigger.current?.measureInWindow((x, y, width, height) => {
    setAnchor({x, y, width, height});
    show(true);
  });
  const position = (seat: PublicPlayer) => view.players.indexOf(seat);
  const passed = (seat: PublicPlayer) => view.game.phase !== 'end' && view.game.passedPlayers &&
    playerState(view, seat) === 'Passed';
  const describe = (seat: PublicPlayer) => [seatLabel(view, seat), 'Position ' + (position(seat) + 1) + ' of ' + view.players.length,
    passed(seat) && 'Passed'].filter(Boolean).join(', ');
  function identity(seat: PublicPlayer, picker = false) {
    const done = passed(seat);
    return <>
      <SeatMark seat={seat} passed={done} index={position(seat)} scale={textScale}
        testID={(picker ? 'picker.ring.' : 'players.ring.') + seat.color} />
      <View style={picker ? all.pickerName : all.tabName}>
        <Text numberOfLines={menu ? undefined : 1}
          style={[picker ? [all.name, {fontSize: size.body}] : label, !picker && seat === player && all.current, done && {opacity: 0.76}]}>
          {picker && viewerSeat(view, seat) ? seatName(seat) + ' (you)' : (menu ? full : names)[position(seat)]}
        </Text>
      </View>
    </>;
  }
  function tab(seat?: PublicPlayer, index?: number) {
    const active = seat === player;
    const unique = !seat || boardSeat(view, boardKey(seat));
    return (
      <Control key={seat ? unique ? boardKey(seat) : index : 'all'} disabled={!unique} testID={seat ? 'players.switch.' + seat.color : 'players.all'}
        accessibilityRole="tab" accessibilityLabel={seat ? describe(seat) : 'All players'}
        accessibilityState={{selected: active}} onPress={guardNextPress(() => select(seat), visit)}
        style={[all.tab, !seat && (menu ? {flexGrow: 0} : all.allButton), {paddingVertical}]}>
        {seat ? identity(seat) : <Text style={[label, active && all.current]}>All</Text>}
      </Control>
    );
  }
  return (
    <View style={all.rail} testID="players.switcher" onTouchStart={keepTouch}>
      {tab()}
      {!menu ? view.players.map(tab) : (
        <Control testID="players.menu" ref={trigger} accessibilityRole="button"
          accessibilityState={{expanded: open}} onPress={guardNextPress(openMenu, visit)}
          accessibilityLabel={player ? 'Choose a player, ' + describe(player) : 'Choose a player'}
          style={[all.tab, all.menu, {paddingVertical}]}>
          {player ? identity(player) : <Text style={[label, all.pickerName]}>Choose a player</Text>}
          <Ionicons name="chevron-down" size={size.body} color={c.muted} />
        </Control>
      )}
      {open && <Dropdown label="player list" anchor={anchor} heading={first} onClose={() => show(false)}>
        {close => view.players.map((p, i) => (
          <Control key={boardKey(p) + i} ref={p === (player ?? view.players[0]) ? first : undefined} disabled={!boardSeat(view, boardKey(p))} testID={'players.switch.' + p.color} accessibilityRole="button"
            accessibilityLabel={describe(p) + ', ' + p.terraformRating + ' TR'}
            accessibilityState={{selected: player === p}}
            onPress={event => close(event, () => {if (visit.live) select(p);})} style={all.person}>
            {identity(p, true)}
            <Text style={type.body}>{p.terraformRating} TR</Text>
            <Ionicons name={player === p ? 'checkmark' : 'chevron-forward'} size={size.head} color={c.muted} />
          </Control>
        ))}
      </Dropdown>}
    </View>
  );
}

const modes = {overview: 'Overview', resources: 'Resources', tags: 'Tags'};
type Mode = keyof typeof modes;
export type ComparisonState = {mode: Mode; sort?: {key: string; production: boolean}};

// Renders again after `wait` milliseconds, while that is known, and when the clock is corrected. Long waits are split, as a timer cannot hold them.
function useClock(wait: (now: number) => number) {
  const [, tick] = React.useReducer((n: number) => n + 1, 0);
  React.useSyncExternalStore(serviceClock.subscribe, serviceClock.correction);
  const now = serviceClock.now();
  const ms = wait(now);
  React.useEffect(() => {
    if (ms === Infinity) return;
    const timer = setTimeout(tick, Math.min(ms, 3600000));
    return () => clearTimeout(timer);
  });
  return now;
}

// A running time shows seconds only during its first minute. One that ended reads as in the review.
const shownTime = (ms: number, running: boolean) => duration(running && ms >= 60000 ? ms - ms % 60000 : ms);
const untilNext = (ms: number) => ms < 60000 ? 1000 - ms % 1000 : 60000 - ms % 60000;
const elapsed = (since: number, now: number) => Math.max(0, now - since);

// A clock that is behind shows no change until it reaches the start.
const untilStart = (since: number, now: number) => Math.max(0, since - now);

// From 100 days on, the hours have no room beside the days. A computer or an invited player has no time to show.
const cellTime = (value = '') => value.length > 7 ? value.split(' ')[0] : value;

function timeTaken({responseSummary, timeTaken: taken}: PlayerView['players'][number], now: number) {
  return responseSummary ? responseSummary.elapsedMs : taken && taken.total + (taken.since === undefined ? 0 : elapsed(taken.since, now));
}

// Only what shows a running time renders with the clock, never the whole table.
function Clock({since, total = 0, children}: {since?: number; total?: number; children: (now: number) => React.ReactNode}) {
  return children(useClock(now => since === undefined ? Infinity :
    untilStart(since, now) + untilNext(total + elapsed(since, now))));
}

function GameLength({startedAt, endedAt}: {startedAt: number; endedAt?: number}) {
  const running = endedAt === undefined;
  return <Clock since={running ? startedAt : undefined}>{now => {
    const {value, spoken} = shownTime(elapsed(startedAt, endedAt ?? now), running);
    return <Text testID="comparison.length" accessibilityLabel={'Game length ' + spoken} style={[type.small, all.length]}>
      Game length <Text style={[all.name, all.value]}>{value}</Text>
    </Text>;
  }}</Clock>;
}

const tagOrder = ['science', 'plant', 'space', 'jovian', 'building', 'earth',
  'animal', 'microbe', 'power', 'city', 'wild', 'event'];
type Column = {key: string; label: string; text?: string; icon?: string; resource?: keyof Units};

function columns(mode: Mode, production: boolean, publicScores: boolean, timed: boolean): Column[] {
  if (mode === 'overview') {
    return [
      {key: 'tr', text: 'TR', label: 'Terraform rating'},
      {key: 'hand', text: 'Hand', label: 'Cards in hand'},
      {key: 'played', text: 'Played', label: 'Projects played'},
      {key: 'megacredits', text: 'M€', label: 'Megacredits'},
      // Your own private score already stands in the top bar.
      ...publicScores ? [{key: 'vp', text: 'VP', label: 'Victory points'}] : [],
      ...timed ? [{key: 'time', text: 'Time', label: 'Time taken'}] : [],
    ];
  }
  if (mode === 'tags') return tagOrder.map(key => ({
    key, icon: 'tag-' + key, label: key === 'event' ? 'Events played' : tags[key].label,
  }));
  return (Object.keys(resources) as (keyof Units)[]).map(key => ({
    key, resource: key, icon: resources[key].icon,
    label: (key === 'megacredits' ? 'M€' : resources[key].label) + (production ? ' production' : ' stock'),
  }));
}

function values(view: PlayerView, player: PublicPlayer, mode: Mode): Record<string, number | undefined> {
  if (mode === 'overview') {
    const played = (player.tableau ?? []).filter(card => {
      const kind = cardInfo(card.name).type;
      return kind !== 'corporation' && kind !== 'prelude';
    }).length;
    const total = rosterPoints(view, player)?.total;
    const number = (n: number) => Number.isFinite(n) ? n : undefined;
    return {tr: number(player.terraformRating), hand: number(player.cardsInHandNbr), played, megacredits: number(player.megacredits),
      vp: Number.isSafeInteger(total) ? total : undefined};
  }
  if (mode === 'tags') return Object.fromEntries(tagOrder.map(key => [key, player.tags?.[key] ?? 0]));
  return {};
}

function discounts(player: PublicPlayer) {
  const amounts: Record<string, number> = {all: player.cardDiscount ?? 0};
  for (const card of player.tableau ?? []) {
    for (const {tag = 'all', amount} of card.discount ?? []) {
      amounts[tag] = (amounts[tag] ?? 0) + amount;
    }
  }
  return amounts;
}

export const AllPlayers = React.memo(function AllPlayers({view, select, browsing}: {
  view: PlayerView; select: (player: PublicPlayer) => void; browsing?: {comparison?: ComparisonState};
}) {
  const [mode, setMode] = useState<Mode>(browsing?.comparison?.mode ?? 'overview');
  const [sort, setSort] = useState(browsing?.comparison?.sort);
  React.useLayoutEffect(() => {
    if (browsing) browsing.comparison = {mode, sort};
  }, [browsing, mode, sort]);
  const production = !!sort?.production;
  const {width, height, fontScale} = useWindowDimensions();
  const visit = usePressVisit(view);
  const seated = viewerSeat(view);
  const publicScores = view.game.phase === 'end' || view.game.gameOptions.showVP === 'all';
  const {startedAt, endedAt} = view.game;
  const timed = startedAt !== undefined && view.players.some(player => timeTaken(player, 0) !== undefined);
  const fields = columns(mode, production, publicScores, timed);
  const active = fields.find(field => field.key === sort?.key);

  // Sorted by time, a player who takes their turn can pass one who does not.
  const now = useClock(time => {
    if (mode !== 'overview' || active?.key !== 'time') return Infinity;
    const times = view.players.map(player => ({value: timeTaken(player, time) ?? 0, since: player.timeTaken?.since}));
    return Math.min(...times.flatMap(({value, since}) => since === undefined ? [] :
      times.filter(other => other.since === undefined && other.value >= value).map(other => untilStart(since, time) + other.value - value + 1)));
  });
  const rows = view.players.map(player => {
    const cells = values(view, player, mode);
    if (timed && mode === 'overview') cells.time = timeTaken(player, now);
    const stock = mode === 'resources' ? balances(player) : [];
    const item = stock.find(item => item.key === sort?.key);
    const value = item ? production ? item.production : item.amount : active && cells[active.key];
    return {player, cells, stock, value, off: mode === 'tags' ? discounts(player) : undefined};
  });

  // Sort both tag sections together. Ties preserve generation order.
  if (active) rows.sort((a, b) => {
    const x = a.value, y = b.value;
    if (x === undefined || y === undefined) return Number(x === undefined) - Number(y === undefined);
    return Number(y) - Number(x);
  });

  const overview = mode === 'overview';
  const usableWidth = contentWidth(width);
  const room = usableWidth / fontScale;
  const scale = phoneScale(width);

  // Keep each signed rate beside its stock and split wide rows before squeezing the names.
  const textScale = scale * fontScale;
  const minimum = (field: Column) => field.resource ? resourceCellWidth(view.players, field.resource, textScale) + 4 :
    mode === 'tags' ? Math.ceil(textScale * Math.max(36, ...rows.map(({cells, off}) => {
      const amount = off?.[field.key];
      return amount ? 10 * String(cells[field.key]).length + 2 * (12 + 8 * String(amount).length) : 0;
    }))) :
    field.key === 'time' ? Math.ceil(59 * textScale) :
    field.key === 'vp' || field.key === 'played' ? Math.ceil((timed ? 50 : 54) * textScale) : Math.ceil(36 * textScale);
  const nameSpace = Math.max(72, 66 * textScale);

  // A private score gives its width to the names, so one table must leave them more of it.
  const roomy = overview && !publicScores;

  // A discount in one section must reserve the same column width in every section.
  const tagWidths = mode === 'tags' ? fields.map(minimum) : undefined;
  function columnWidth(field: Column, index: number, across: number) {
    if (!tagWidths) return Math.max(layout.tap, minimum(field));
    return Math.max(layout.tap, ...tagWidths.filter((_, i) => i % across === index));
  }
  const across = (fields.length === 4 ? [6, 2, 1] : [6, 3, 2, 1]).find(n => {
    if (n > 3 && !roomy && room < 280 || n === 3 && room < 210) return false;
    for (let i = 0; i < fields.length; i += n) {
      const needed = fields.slice(i, i + n).reduce((sum, field, j) => sum + columnWidth(field, j, n), n > 3 && roomy ? 110 * textScale : nameSpace);
      if (needed > usableWidth) return false;
    }
    return true;
  }) ?? 1;
  const groups: Column[][] = [];
  for (let i = 0; i < fields.length; i += across) groups.push(fields.slice(i, i + across));

  // With the times beside them the numbers keep to their least width, so that the names get the rest.
  const ratio = across === 6 ? (timed && overview ? 0 : overview ? 0.14 : mode === 'resources' ? 0.13 : 0.12) : across === 3 ? 0.20 : 0.29;
  const heading = {fontSize: size.small};
  const paddingVertical = stripSpacing(width, fontScale).inset;
  return (
    <View testID="comparison">
      <View style={all.segments}>
        {(Object.keys(modes) as Mode[]).map(key => (
          <Control key={key} testID={'comparison.' + key} accessibilityRole="tab"
            accessibilityLabel={modes[key]}
            accessibilityState={{selected: key === mode}} onPress={() => {
              if (!visit.live) return;
              setMode(key);
              setSort(undefined);
            }}
            style={[all.segment, {paddingVertical}]}>
            <Text numberOfLines={1} maxFontSizeMultiplier={1.6} style={[all.label, heading, key === mode && all.current]}>{modes[key]}</Text>
          </Control>
        ))}
      </View>
      {mode === 'resources' && <View style={all.sortBy}>
        <Text style={type.small}>Sort by</Text>
        {['Stock', 'Production'].map(label => {
          const rate = label === 'Production';
          const selected = !!active && production === rate;
          return <Control key={label} testID={'comparison.by.' + label.toLowerCase()} accessibilityRole="radio"
            accessibilityLabel={'Sort by ' + label.toLowerCase()} accessibilityState={{checked: selected}}
            onPress={() => {
              if (visit.live) setSort({key: active?.key ?? 'megacredits', production: rate});
            }} style={all.header}>
            <Text style={[all.label, selected && all.current]}>{label}</Text>
          </Control>;
        })}
      </View>}
      {overview && startedAt !== undefined && <GameLength startedAt={startedAt} endedAt={endedAt} />}
      {groups.map((group, index) => {
        const widths = group.map((field, j) => columnWidth(field, j, across));
        const spare = Math.max(0, (usableWidth - nameSpace - widths.reduce((a, b) => a + b, 0)) / widths.length);
        const sizes = widths.map(w => ({width: Math.floor(Math.max(w, Math.min(w + spare, usableWidth * ratio))), minWidth: layout.tap}));
        const names = fitNames(view, (usableWidth - sizes.reduce((sum, cell) => sum + cell.width, 0) - orderDiameter * textScale - 6) / (size.body * textScale));
        const suffix = index ? '.' + index : '';
        return <View key={index}>
          <View style={all.row}>
            <Control testID={'comparison.reset' + suffix} accessibilityRole="button" disabled={!active}
              accessibilityLabel={active ? 'Restore turn order' : 'Player'} onPress={() => {if (visit.live) setSort(undefined);}}
              style={[all.header, all.playerColumn, {alignItems: 'flex-start'}]}>
              <Text style={[type.small, heading]}>{active ? 'Reset' : 'Player'}</Text>
            </Control>
            {group.map(({key, label, icon, text}, j) => (
              <Control key={key} testID={'comparison.sort.' + key} accessibilityRole="button"
                accessibilityLabel={active?.key === key ? label + ', descending. Restore turn order' : 'Sort by ' + label}
                accessibilityState={{selected: active?.key === key}} onPress={() => {
                  if (visit.live) setSort(active?.key === key ? undefined : {key, production});
                }}
                style={[all.header, all.sortable, sizes[j], active?.key === key && all.sorted]}>
                {icon ? <BoardIcon name={icon} size={20 * scale} /> : <Text style={[type.small, heading]}>{text}</Text>}
              </Control>
            ))}
          </View>
          {rows.map(({player, cells, stock, off}, i) => {
            const general = index === 0 && off?.all;
            const unique = boardSeat(view, boardKey(player));
            const state = view.game.phase !== 'end' && view.game.passedPlayers && playerState(view, player);
            const passed = state === 'Passed';
            const status = (overview || passed) && state;
            const clocked = group.some(field => field.key === 'time');
            return (
              <Clock key={unique ? boardKey(player) : i} since={clocked ? player.timeTaken?.since : undefined} total={player.timeTaken?.total}>{now => {
                const ms = clocked ? timeTaken(player, now) : undefined;
                const time = ms === undefined ? undefined : shownTime(ms, endedAt === undefined);
                return <Control disabled={!unique || !seated} testID={'comparison.row.' + player.color + suffix} accessibilityRole="button"
                  accessibilityLabel={[seatLabel(view, player), turnPosition(view, player), status, general && 'All cards, ' + general + ' megacredits off',
                    ...group.map(f => f.resource ?
                    stockLabel(player, stock.find(item => item.key === f.resource)!) : f.label + ' ' + ((f.key === 'time' ? time?.spoken : cells[f.key]) ?? 'unavailable') +
                      (off?.[f.key] ? ', ' + off[f.key] + ' megacredits off' : ''))]
                    .filter(Boolean).join(', ')} accessibilityHint={seated && unique ? 'Open board' : undefined}
                  onPress={guardNextPress(() => {if (seated && unique) select(player);}, visit)}
                  style={[all.row, {minHeight: height <= 650 ? layout.tap : 55 * scale}]}>
                  <View style={[all.identity, all.playerColumn]}>
                    <SeatMark seat={player} passed={passed} scale={textScale} />
                    <View style={all.grow}>
                      <Text testID={'comparison.' + player.color + '.name' + suffix} numberOfLines={1} adjustsFontSizeToFit
                        style={[all.name, {fontSize: size.body}, passed && {opacity: 0.76}]}>{names[view.players.indexOf(player)]}</Text>
                      {!!general && <Text style={all.discount}>All −{general} M€</Text>}
                      {!!status && !passed && <Text numberOfLines={1} adjustsFontSizeToFit style={[all.status, heading]}>{status}</Text>}
                    </View>
                  </View>
                  {group.map(({key, resource}, j) => {
                    const id = 'comparison.' + player.color + '.' + key;
                    return <View key={key} testID={resource ? undefined : id} style={[all.cell, sizes[j], active?.key === key && all.focused]}>
                      {off?.[key] ? <View style={all.pair}>
                        <View style={all.grow} />
                        <Text style={[all.name, all.value, {fontSize: size.body}]}>{cells[key]}</Text>
                        <Text style={[all.grow, all.discount]}>−{off[key]}</Text>
                      </View> : resource ? <ResourceCell testID={id} player={player} players={view.players} resource={resource} /> :
                        key === 'time' ? <Text numberOfLines={1} adjustsFontSizeToFit style={[all.name, all.value, {fontSize: size.small}]}>{cellTime(time?.value)}</Text> :
                        <Text style={[all.name, all.value, {fontSize: size.body}]}>{cells[key] ?? '?'}</Text>}
                    </View>;
                  })}
                </Control>;
              }}</Clock>
            );
          })}
        </View>;
      })}
      {(active || seated) && <Text style={[type.small, all.note]} accessibilityLiveRegion="polite">
        {active ? 'Sorted by ' + active.label + ' · Tap Reset for turn order.' : 'Tap a player to open their board.'}
      </Text>}
      {mode === 'resources' && <Text style={type.small}>M€ production excludes TR.</Text>}
    </View>
  );
});

const all = StyleSheet.create({
  grow: {flex: 1, minWidth: 0},
  pickerName: {flex: 1, minWidth: 0},
  rail: {flexDirection: 'row', marginHorizontal: layout.gutter, gap: 1},

  // Each button takes the width of its name, so the gaps between them are even. `flex: 1` would make them equally wide.
  tab: {flexGrow: 1, flexShrink: 1, minWidth: layout.tap, minHeight: layout.tap, alignItems: 'center', justifyContent: 'center', gap: 4,
    flexDirection: 'row'},

  // The short word reaches its minimum width over the edge of the screen and the space before the next button, so its own gap stays even.
  allButton: {zIndex: 1, paddingLeft: layout.gutter, marginLeft: -layout.gutter, paddingRight: 10, marginRight: -10},
  tabName: {flexShrink: 1, alignItems: 'center'},
  label: {fontSize: size.small, fontWeight: '600', color: c.muted, textAlign: 'center', flexShrink: 1},
  current: {color: c.cyan},
  menu: {justifyContent: 'space-between', paddingHorizontal: 10},
  person: {gap: layout.gap, flexDirection: 'row', alignItems: 'center', minHeight: 54, paddingHorizontal: layout.gap},
  segments: {flexDirection: 'row', flexWrap: 'wrap', gap: 2, paddingHorizontal: 2},
  sortBy: {flexDirection: 'row', flexWrap: 'wrap', gap: 16, alignItems: 'center'},
  segment: {flex: 1, minHeight: layout.tap, justifyContent: 'center', alignItems: 'center'},
  row: {flexDirection: 'row', borderBottomWidth: 1, borderColor: c.line},
  header: {justifyContent: 'center', alignItems: 'center', minHeight: layout.tap},
  sortable: {borderBottomWidth: 2, borderColor: 'transparent'},
  sorted: {borderColor: c.cyan, backgroundColor: c.revisionSurface},
  playerColumn: {flex: 1, minWidth: 0},
  identity: {flexDirection: 'row', gap: 6, paddingVertical: 4, alignItems: 'center'},
  name: {color: c.white, fontSize: size.small, fontWeight: '600'},
  status: {fontSize: size.caption, color: c.muted},
  pair: {width: '100%', flexDirection: 'row', alignItems: 'baseline', gap: 2},
  discount: {color: c.mint, fontSize: size.small, fontVariant: ['tabular-nums'], fontWeight: '600'},
  cell: {justifyContent: 'center', alignItems: 'center'},
  focused: {backgroundColor: c.revisionSurface},
  value: {fontVariant: ['tabular-nums'], textAlign: 'center'},
  note: {marginTop: 12},
  length: {paddingVertical: 4},
});
