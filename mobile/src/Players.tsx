import {playerName} from './computers.ts';
import React, {useState} from 'react';
import {PhoneScale, Text, View} from './Phone';
import {Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, type GestureResponderEvent, type ViewStyle} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {guardNextPress} from './turnDraft';
import {boardKey, boardSeat, seatNumber, viewerSeat, type PlayerView, type PublicPlayer} from './game';
import {GameSwipes, keepTouch, useTap} from './gameSwipes';
import {Cover, useCover} from './cover';
import {SheetVisibility} from './navigation';
import {Control, Button} from './UI';
import {BoardIcon} from './GameIcon';
import {useDetailFocus, useSheet} from './CardRow';
import {playerColor} from './PlayMap';
import {tags, resources, c, display, type, layout, phoneScale, size} from './design';
import {contentWidth} from './presentation';
import {categories, finalRanking, playerState, scoreBreakdown, scoreKeys, sources, tiebreaks, visiblePoints, waitingTitle} from './standings';
import {balances, stockLabel} from './inventory';
import {same} from './same';
import {fitNames, nameWidth} from './shortName';
import type {TimedFeedback} from './moveFeedback';

const ReviewSheet = React.lazy(() => import('./ReviewSheet'));

type SelectPlayer = (player: PublicPlayer) => void;

function scoresPublic({game}: PlayerView) {
  return game.phase === 'end' || game.gameOptions.showVP === 'all';
}

export function seatName(player: PublicPlayer) {
  return playerName(player.name);
}

// A reassigned color no longer identifies the owner of the private score.
export function rosterPoints(view: PlayerView, player: PublicPlayer) {
  if (view.game.phase === 'end' || player.color !== view.color || viewerSeat(view, player)) return visiblePoints(view, player);
  if (scoresPublic(view)) return player.victoryPointsBreakdown;
}

export function productionColor(rate?: string) {
  if (rate === undefined) return c.muted;
  return rate === '+0' ? c.white : rate.startsWith('-') ? c.hot : c.mint;
}

export const orderDiameter = 20;

export function stripSpacing(width: number, fontScale: number) {
  const scale = phoneScale(width);
  const circle = orderDiameter * scale * fontScale;
  const inset = Math.max(12 * scale * Math.min(1.6, Math.max(1, fontScale)), (layout.tap - circle - 1) / 2);

  // A one-line seat can use the empty space above the resource icons for its tap target.
  const reserve = Math.max(0, layout.tap - circle - inset);
  return {inset, reserve};
}

export function SeatMark({seat, index, scale = 1, passed, draft, testID}: {
  seat: PublicPlayer; index?: number; scale?: number; passed?: boolean; draft?: boolean; testID?: string;
}) {
  const {color} = seat;
  const ring = (draft ? ringSize : orderDiameter) * scale;
  if (!passed && index === undefined) {
    return <View style={{width: ring, height: ring, alignItems: 'center', justifyContent: 'center'}}>
      <View style={[s.dot, {backgroundColor: playerColor(color)}, color === 'black' && {borderWidth: 1}]} />
    </View>;
  }
  return <View testID={testID}
    style={{width: ring, height: ring, borderRadius: ring / 2, borderColor: draftColor(seat), borderWidth: 2 * scale,
      alignItems: 'center', justifyContent: 'center'}}>
    {passed ? <View testID="seat.check" accessible={false} style={{
      width: ring * 0.5, height: ring * 0.29, borderColor: c.white, borderLeftWidth: ring * 0.11,
      borderBottomWidth: ring * 0.11, transform: [{translateY: -ring * 0.05}, {rotate: '-45deg'}],
    }} /> :
      index !== undefined && <Text style={[s.name, {fontWeight: '800', fontSize: draft ? size.body : size.caption}]}>{index + 1}</Text>}
  </View>;
}

export function opponentName(player: PublicPlayer) {
  const name = seatName(player);
  return name.trim().toLowerCase() === 'you' ? `Player “${name}”` : name;
}

export function draftColor({color}: PublicPlayer) {
  return color === 'black' ? c.white : playerColor(color);
}

function passDirection(from: number, to: number, count: number) {
  if (to < 0 || from < 0) return;
  const delta = to - from;
  if (Math.abs(delta) === 1) return delta;
  if (Math.abs(delta) === count - 1) return -Math.sign(delta);
}

const ringSize = 27;
const arrowWidth = 30;
const arrowThickness = 1.5;
const overflowSize = 16;

function Arrow({testID, scale = 1, direction, color, style}: {
  testID?: string; scale?: number; direction: number; color: string; style: ViewStyle;
}) {
  const stroke = {backgroundColor: color, height: arrowThickness * scale};
  const head = Math.hypot(6, 5) * scale;
  const angle = Math.atan2(5, 6);
  return (
    <View testID={testID} aria-hidden pointerEvents="none"
      style={[stroke, style, {transform: [{scaleX: direction}]}]}>
      {[-1, 1].map(side => <View key={side} style={[stroke, {position: 'absolute', width: head,
        right: 3 * scale - head / 2, top: side * 2.5 * scale, transform: [{rotate: -side * angle + 'rad'}]}]} />)}
    </View>
  );
}

export type StockColumn = {width: number; rate: number};
export const StockDisclosure = React.createContext<{
  state: Cover; tab: number; visit: {live: boolean}; toggle: (event?: GestureResponderEvent) => void;
  onColumns: (columns?: Array<StockColumn>) => void;
} | undefined>(undefined);

const closed = new Cover();
export function useStockDisclosure() {
  const table = React.useContext(StockDisclosure);
  const open = useCover(table?.state ?? closed);
  if (!table) return;
  const {state, visit} = table;

  // A control that only closes the table must not run its usual action once the table is open.
  return {...table, open, unchanged: {get live() {return visit.live && state.covered === open;}}};
}

export const Seats = React.memo(function Seats({view, player, select: onSelect, draft}: {
  view: PlayerView; player?: PublicPlayer; select?: SelectPlayer;
  draft?: {ordered: boolean; recipient?: PublicPlayer};
}) {
  const table = useStockDisclosure();
  const select = table?.toggle ?? onSelect;
  const swipes = React.useContext(GameSwipes);
  const {width, fontScale} = useWindowDimensions();
  const row = React.useRef<React.ComponentRef<typeof ScrollView>>(null);
  const focused = React.useRef<string | undefined>(undefined);
  const active = React.useRef(select);
  React.useLayoutEffect(() => {
    active.current = select;
    return () => {active.current = undefined;};
  }, [select]);

  const {game, players} = view;
  const paired = scoresPublic(view);
  const count = players.length;
  const seats = players.map(seat => {
    const own = !!player && viewerSeat(view, seat);
    const points = paired && rosterPoints(view, seat);
    const tr = Number.isFinite(seat.terraformRating) ? String(seat.terraformRating) : '?';
    const vp = points && Number.isFinite(points.total) ? String(points.total) : '?';
    return {seat, own, tr, vp: paired ? vp : undefined};
  });
  const keyWidth = paired ? 46 * fontScale : 0;
  const available = contentWidth(width) - keyWidth;

  const scoreWidth = Math.max(0, ...seats.map(({tr, vp}) =>
    (paired ? 15 : 23) + (tr.length + (vp?.length ?? 0)) * 8.5));
  const largeScore = scoreWidth * size.body / size.small;
  const ratio = phoneScale(width);
  const wide = (largeScore * ratio * fontScale + 2) * count <= available + 2;
  const ordered = draft?.ordered;
  const scale = ratio * fontScale;
  const numbered = ordered || (!draft && count > 1 &&
    new Set(players.map(seat => seat.color)).size === count && players.every(seat => !!seat.color));
  const ring = (ordered ? ringSize : orderDiameter) * scale;
  const rating = ordered ? type.head :
    {...display, fontSize: wide ? size.body : size.small};
  const index = player ? players.findIndex(p => p.color === player.color && p.name === player.name) : -1;
  const target = ordered && draft.recipient ? players.indexOf(draft.recipient) : -1;
  const direction = passDirection(index, target, count);
  const arrow = direction ? arrowWidth * scale : 0;
  const score = scoreWidth * rating.fontSize / size.small * scale;

  // Look-alike names need four or five letters. The strip scrolls before it squeezes them to “A…v” or “Aav”.
  const full = React.useMemo(() => fitNames(view, Infinity), [view]);
  const least = ((available + 2) / count - ring - 7) / (size.small * scale);
  const shortest = React.useMemo(() => fitNames(view, least), [view, least]);
  const squeezed = !ordered && shortest.some((name, i) => name.length < 4 && !full[i].startsWith(name.replace('…', '')));
  const cell = Math.max(layout.tap, score, ordered ? ring + 12 : 4 + 54 * scale, squeezed ? ring + 5 + 2.9 * size.small * scale : 0);
  const overflow = ordered ? Math.max(cell, ring + arrow + 12) * count > available : (cell + 2) * count > available + 2;

  // Keep arrows between whole cells at each scroll stop.
  const gap = !ordered ? 2 : overflow && direction ? arrow + 4 : 0;
  const minimum = cell + gap;
  const room = available + gap - (overflow ? overflowSize : 0);
  const visible = Math.max(1, Math.min(count, Math.floor(room / minimum)));
  const stride = Math.max(minimum, room / visible);
  const excess = Math.max(0, stride - room);

  const inline = !draft && !overflow && seats.every(({seat, own}) => {
    const name = own ? 'You' : opponentName(seat);
    const identity = ring + (3 + nameWidth(name) * size.small) * scale;
    return identity + score + 10 + layout.gap <= stride - gap;
  });

  const nameRoom = ordered ? (stride - gap - 4) / (size.body * scale) :
    (stride - gap - ring - 5 - (inline ? score + layout.gap : 0)) / (size.small * scale);
  const titles = React.useMemo(() => fitNames(view, nameRoom), [view, nameRoom]);

  const {inset, reserve} = stripSpacing(width, fontScale);
  const below = draft ? 0 : inset + (player ? reserve : 0);
  const paddingBottom = inline ? below : Math.max(0, below - 2 * scale);

  // Let a long opponent name use space beside You when the browser enlarges text.
  const flexible = Platform.OS === 'web' && !ordered && !overflow && !inline && count === 2;
  const seatSize = flexible ? {minWidth: Math.max(cell, (stride - gap) * 0.75), flexGrow: 1, flexShrink: 1} : {width: stride - gap};
  const reveal = (i: number) => {
    const start = Math.max(0, Math.min(i - Math.floor(visible / 2), count - visible));
    if (overflow) row.current?.scrollTo?.({x: start * stride + excess / 2, animated: false});
  };
  const Cell = select ? Pressable : View;
  const roster = JSON.stringify(players.map(boardKey));
  React.useLayoutEffect(() => {
    focused.current = undefined;
  }, [player?.color, player?.name, Cell, table?.tab]);
  React.useLayoutEffect(() => {
    const focus = players.findIndex(p => boardKey(p) === focused.current);
    if (focus < 0) focused.current = undefined;
    reveal(focus >= 0 ? focus : index);
  }, [roster, index, stride, excess, visible, overflow, Cell, table?.tab]);
  if (!count) return null;
  function button(i: number) {
    const {seat, own, tr, vp} = seats[i];
    const key = boardKey(seat);
    const unique = boardSeat(view, key);
    const number = seatNumber(seat.color);
    const name = ordered && !own ? opponentName(seat) : seatName(seat);
    const position = numbered && `Position ${i + 1} of ${count}`;
    const emphasis = ordered && own && {color: c.cyan};

    const status = game.phase !== 'end' && game.passedPlayers && playerState(view, seat);
    const passed = status === 'Passed';
    const order = <SeatMark seat={seat} index={numbered ? i : undefined} scale={scale} draft={ordered} passed={passed}
      testID={(ordered ? 'draft.ring.' : 'order.ring.') + seat.color} />;
    const title = titles[i];
    const muted = passed && {opacity: 0.76};
    const label = [own ? name + ' (you)' : name, !ordered && number && 'Seat ' + number, position, ordered && i === 0 && 'starts', status, tr === '?' ? 'TR unavailable' : tr + ' TR',
      vp && (vp === '?' ? 'victory points unavailable' : vp + ' victory points')];
    return <Cell testID={'seat.' + seat.color} key={!unique || draft && !ordered ? i : key} accessible focusable tabIndex={0}
      accessibilityRole={select ? 'button' : 'text'} accessibilityLabel={label.filter(Boolean).join(', ')}
      accessibilityHint={table && (table.open ? 'Close resource table' : 'Open resource table')}
      onFocus={() => {focused.current = boardKey(seat); reveal(i);}} onBlur={() => {focused.current = undefined;}}
      {...select && {disabled: !unique, accessibilityState: {expanded: table?.open, disabled: !unique}, onPress: (event: GestureResponderEvent) => {
        if (unique && active.current === select && !swipes?.dragged(event)) {
          if (!table) guardNextPress(() => onSelect?.(seat))(event);
          else table.toggle(event);
        }
      }}}
      style={[ordered ? s.draftSeat : s.seat, seatSize, !draft && {paddingBottom}, inline && {flexDirection: 'row', gap: layout.gap}]}>
      {ordered ? <>
        {order}
        {direction && i < count - 1 && <Arrow testID={'draft.arrow.' + i} scale={scale} direction={direction}
          style={{position: 'absolute', width: arrow, right: -(arrow + gap) / 2, top: (ring - arrowThickness * scale) / 2}}
          color={Math.abs(target - index) === 1 && i === Math.min(index, target) ? c.cyan : c.passArrow} />}
        <Text style={[s.name, {fontSize: size.body, lineHeight: 19, marginTop: 9 * scale}, emphasis]} numberOfLines={1} ellipsizeMode="middle">
          {title}
        </Text>
      </> : <>
        {i > 0 && <View style={[s.divider, draft ? {top: 4, bottom: 4} : {bottom: below}]} />}
        <View style={[s.identity, inline ? {flexShrink: 1} : {alignSelf: 'stretch', marginHorizontal: -4}]}>
          {order}
          <Text style={[s.name, own && s.current, muted]} numberOfLines={1} ellipsizeMode="middle">
            {title}
          </Text>
        </View>
      </>}
      <Text style={[rating, !ordered && !inline && s.scores, emphasis, muted]}>
        {paired ? <>{tr} / <Text style={s.gold}>{vp}</Text></> : tr + ' TR'}
      </Text>
    </Cell>;
  }
  return (
    <View style={[s.seats, draft && {marginHorizontal: 0}]} onTouchStart={keepTouch}>
      {paired && <Text testID="game.scoreKey" aria-hidden style={[s.key, {width: keyWidth, marginBottom: draft ? 7 : below, alignSelf: inline ? 'center' : 'flex-end'}]}>
        TR / <Text style={s.gold}>VP</Text>
      </Text>}
      <ScrollView testID="cards.seats" ref={row} horizontal scrollsToTop={false} showsHorizontalScrollIndicator={false} style={s.grow}
        snapToInterval={overflow && !excess ? stride : undefined} decelerationRate="fast"
        contentContainerStyle={flexible ? {gap, width: '100%'} : {gap}} keyboardShouldPersistTaps="handled">
        {seats.map((_, i) => button(i))}
      </ScrollView>
      {overflow && <View testID="cards.overflow" aria-hidden style={{width: overflowSize, marginBottom: below}}>
        <Ionicons name="swap-horizontal" color={c.muted} size={overflowSize} allowFontScaling={false} />
      </View>}
    </View>
  );
}, same);

export function useRowFocus(viewport: number, paged = false, onReveal?: (x: number) => void) {
  const row = React.useRef<React.ComponentRef<typeof ScrollView>>(null);
  function reveal(target: React.ComponentRef<typeof View>) {
    const node = row.current;
    const inner = node?.getInnerViewRef?.();
    if (!node || !inner) return;
    target.measureLayout(inner, (x, _, w) => {
      const left = paged ? Math.floor((x + w / 2) / viewport) * viewport : x - Math.max(0, (viewport - w) / 2);
      const offset = Math.max(0, left);
      onReveal?.(offset);
      node.scrollTo({x: offset, animated: false});
    });
  }
  const focus: React.ComponentProps<typeof View>['onFocus'] = event => {
    if (typeof event.currentTarget !== 'number') reveal(event.currentTarget);
  };
  return {row, focus, reveal};
}

function pageMargins(widths: number[], viewport: number, gap: number, keepGap = false) {
  let remaining = viewport;
  let split = -1;
  let previous = -1;
  const margins = widths.map((width, i) => {
    remaining -= width;
    if (i === widths.length - 1) return remaining;
    remaining -= gap;
    if (widths[i + 1] <= remaining) return 0;
    previous = split;
    split = i;
    const spare = remaining;
    remaining = viewport;
    return spare;
  });

  // The last stop can overlap the preceding page. Align both edges between complete items.
  let first = split + 1;
  while (first > 1 && widths[first - 1] + gap <= remaining) {
    remaining -= widths[--first] + gap;
  }
  let leading = 0;
  if (first <= split) {
    // Preserve the final stop when the first page starts at the gutter.
    const spare = Math.max(0, margins[split]);
    if (keepGap) margins[0] += spare;
    else if (previous < 0) leading = spare;
    else margins[previous] += spare;
    margins[split] = keepGap ? 0 : margins[split] - spare;
    margins[widths.length - 1] = remaining;
  }
  return {leading, margins, first};
}

export function rowPages(keys: string[], widths: Record<string, number>, viewport: number, gap: number, start = 0, inset = 0) {
  if (!viewport || !keys.length || !keys.every(key => widths[key] > 0 && widths[key] <= viewport)) return;
  const sizes = keys.map(key => widths[key]);
  const {leading, margins, first} = pageMargins(sizes, viewport, gap);

  // Distribute spare space before the shared track without moving the last scroll stop.
  const spread = !leading || !inset ? 0 : Math.min(leading / first, (leading + inset - gap) / (first + 1));
  for (let i = 0; i < first; i++) margins[i] += spread;
  const startGap = leading - first * spread;
  const styles: Record<string, ViewStyle> = {};
  const targets: Record<string, number> = {};
  const stops = start ? [0, start] : [0];
  let x = startGap;
  for (const [i, key] of keys.entries()) {
    const stop = start + Math.floor((x + sizes[i] / 2) / viewport) * viewport;
    if (stop > stops[stops.length - 1]) stops.push(stop);
    targets[key] = stop;
    styles[key] = {marginLeft: i === 0 ? startGap : 0, marginRight: margins[i]};
    x += sizes[i] + margins[i] + gap;
  }

  // The final page can share items with its neighbor. Native scrolling clamps to this limit.
  const end = start + x - gap - viewport;
  stops[stops.length - 1] = end;
  for (const key of keys) targets[key] = Math.min(targets[key], end);
  return {styles, stops, targets, widths};
}

type RowPage = {from: number; to: number; room: number};

/* Splits a row into pages of whole items, at most `most` on each. The last page starts early enough to be full too. */
function wholePages(sizes: number[], viewport: number, gap: number, most: number) {
  const pages: RowPage[] = [];
  for (let from = 0; from < sizes.length; from = pages[pages.length - 1].to + 1) {
    const page = {from, to: from, room: viewport - sizes[from]};
    while (page.to < sizes.length - 1 && page.to - from + 1 < most && sizes[page.to + 1] + gap <= page.room) {
      page.room -= sizes[++page.to] + gap;
    }
    pages.push(page);
  }
  const end = pages[pages.length - 1];
  while (end.from > 0 && end.to - end.from + 1 < most && sizes[end.from - 1] + gap <= end.room) {
    end.room -= sizes[--end.from] + gap;
  }
  return pages;
}

/* Shares the free space of every page between the gaps, and tells how much wider than the others the widest gap is. */
function evenGaps(pages: RowPage[], gap: number) {
  const end = pages[pages.length - 1];
  const shared = pages.filter(({from, to}) => to > from);
  const even = shared.length ? Math.min(...shared.map(({from, to, room}) => room / (to - from))) : 0;
  const margins = Array.from({length: end.to + 1}, () => even);
  for (const [i, {from, to, room}] of pages.entries()) {
    const excess = room - (to - from) * even - even - gap;
    if (excess <= 0) continue;

    // Part of the next item would show. Only gaps that no other page shows can grow to push it out.
    const first = i && to === end.to ? Math.max(from, pages[i - 1].to) : from;
    const until = to === end.to ? to : Math.min(to, end.from);
    if (first < until) for (let j = first; j < until; j++) margins[j] += excess / (until - first);
    else {
      const beside = to === end.to ? from - 1 : to;
      margins[beside] = Math.max(margins[beside], even + excess);
    }
  }
  return {pages, margins, uneven: Math.max(...margins) - even};
}

/*
 * Lays out a row that does not fit with the same gap between all its items.
 *
 * Every stop shows whole items only.
 */
export function evenPages(keys: string[], widths: Record<string, number>, viewport: number, gap: number) {
  if (!viewport || !keys.length || !keys.every(key => widths[key] > 0 && widths[key] <= viewport)) return;
  const sizes = keys.map(key => widths[key]);
  let best = evenGaps(wholePages(sizes, viewport, gap, sizes.length), gap);

  // Fewer items on a page can make the gaps equal, but wide gaps cost more than a small difference.
  const cost = ({margins, uneven}: typeof best) => uneven + Math.max(...margins) / 4;
  for (let most = Math.max(...best.pages.map(({from, to}) => to - from)); best.uneven > gap && most > 1; most--) {
    const next = evenGaps(wholePages(sizes, viewport, gap, most), gap);
    if (cost(next) < cost(best)) best = next;
  }
  const {pages, margins} = best;
  margins[margins.length - 1] = 0;
  let x = 0;
  const starts = sizes.map((width, i) => {
    const start = x;
    x += width + margins[i] + gap;
    return start;
  });
  const stops = pages.map(({from}, i) => i === pages.length - 1 ? x - gap - viewport : starts[from]);
  return {
    stops, widths,
    styles: Object.fromEntries(keys.map((key, i) => [key, {marginLeft: 0, marginRight: margins[i]}])) as Record<string, ViewStyle>,
    targets: Object.fromEntries(keys.map((key, i) => [key, stops[pages.findIndex(({from, to}) => i >= from && i <= to)]])),
  };
}

export function useRowStops(viewport: number, pages: ReturnType<typeof rowPages> | null, content?: number) {
  const {row, reveal} = useRowFocus(viewport);
  const offset = React.useRef(0);
  const focused = React.useRef<{key: string; node?: React.ComponentRef<typeof View> | null} | undefined>(undefined);
  const stops = pages?.stops;
  const end = stops?.[stops.length - 1];
  const ready = end && (content === undefined || Math.abs(content - viewport - end) <= 1);
  function move(x: number) {
    offset.current = x;
    row.current?.scrollTo?.({x, animated: false});
  }
  function focus(key: string, node?: React.ComponentRef<typeof View> | null) {
    // Moving a pointer target between mouse down and click can cancel the press.
    if (Platform.OS === 'web' && node instanceof window.HTMLElement && !node.matches(':focus-visible')) return;
    focused.current = {key, node};

    // Until native layout includes the page margins, reveal the current frame.
    if (ready) move(pages?.targets[key] ?? 0);
    else if (node) reveal(node);
  }
  function nearest(stops: number[], x: number) {
    return stops.reduce((a, b) => Math.abs(a - x) <= Math.abs(b - x) ? a : b);
  }
  const previousEnd = React.useRef(end);
  const coastingFrom = React.useRef<typeof pages>(undefined);
  const target = focused.current && pages?.targets[focused.current.key];
  React.useLayoutEffect(() => {
    // A new item is still being measured. Keep the old offset until the stops settle.
    if (pages === null) return;
    if (focused.current) focus(focused.current.key, focused.current.node);
    else if (stops && end && offset.current) {
      const x = offset.current;
      const last = previousEnd.current;
      const next = last && x >= last - 1 ? end : nearest(stops, x);

      // A shrinking cell can clamp the scroll position before its margins catch up.
      if (next !== x || next === end) move(next);
    } else if (!end) offset.current = 0;
    previousEnd.current = end;
  }, [viewport, end, ready, target, pages?.widths]);
  const remember: React.ComponentProps<typeof ScrollView>['onScroll'] = event => {
    const x = event.nativeEvent.contentOffset.x;

    // A wheel scroll can leave keyboard focus on a different page.
    if (Platform.OS === 'web' && Math.abs(x - offset.current) > 1) focused.current = undefined;
    offset.current = x;
  };
  const blur = () => {focused.current = undefined;};
  const reset = () => {
    blur();
    coastingFrom.current = undefined;
    offset.current = 0;
  };
  return {focus, blur, reset, move, scroll: {
    ref: row, snapToOffsets: stops?.length ? stops : undefined,
    onScroll: Platform.OS === 'web' ? remember : undefined,

    // Native snapping owns the row until the finger lifts or momentum finishes.
    onScrollBeginDrag: reset, onScrollEndDrag: remember,
    onMomentumScrollBegin: () => {reset(); coastingFrom.current = pages;},
    onMomentumScrollEnd: (event: Parameters<typeof remember>[0]) => {
      remember(event);
      const previous = coastingFrom.current;
      const last = previous?.stops.at(-1);
      coastingFrom.current = undefined;
      if (!last || !end || !stops || (last === end && previous?.widths === pages?.widths)) return;
      const x = offset.current;
      const next = x >= last - 1 ? end : nearest(stops, x);
      if (Math.abs(next - x) > 1) move(next);
    },
  }};
}

export function StockIcon({player, resource, iconSize}: {player: PublicPlayer; resource: keyof typeof resources; iconSize: number}) {
  const metal = resource === 'steel' || resource === 'titanium';
  const value = metal ? player[`${resource}Value`] : undefined;
  return <View style={s.symbol}>
    <BoardIcon name={resources[resource].icon} size={iconSize} />
    {metal && <Text style={[s.rate, {minWidth: iconSize, marginTop: -iconSize * 0.46}]}>
      ×{Number.isFinite(value) ? value : '?'}
    </Text>}
  </View>;
}

// The largest scale, up to 1, at which every balance fits in one row. Text the player enlarged gives way before a balance does.
function inventoryFit(items: ReturnType<typeof balances>, room: number, scale: number, fontScale: number) {
  const width = (text: string, fontSize: number) => Array.from(text).reduce((sum, digit) => sum + (digit === '1' ? 0.25 : 0.63) * fontSize, 0);
  const natural = items.reduce((sum, {amount, production}) =>
    sum + 26 + width(String(amount ?? '?'), size.stock) + width(String(production ?? '?'), size.metric), 0);
  const large = Math.max(1, fontScale);
  return Math.max(0.9 / large, Math.min(1, room / (natural * scale * large)));
}

export const Inventory = React.memo(function Inventory({player, rival, owner, changes, onColumns}: {
  player: PublicPlayer; rival: boolean; owner?: string; changes?: Pick<TimedFeedback, 'resources' | 'expiresAt'>;
  onColumns?: (columns?: Array<StockColumn>) => void;
}) {
  const {width, height, fontScale} = useWindowDimensions();
  const compact = width < 411;
  const scale = phoneScale(width);
  const textScale = React.useContext(PhoneScale);
  const number = {...display, lineHeight: 22};
  const [available, setAvailable] = useState(0);
  const [content, setContent] = useState(0);
  const items = balances(player);
  const deltas = !rival && changes && changes.expiresAt > Date.now() ? changes.resources : undefined;
  const [widths, setWidths] = useState(() => items.map(() => 0));
  const measured = widths.every(w => w > 0);
  const gap = s.inventory.gap;
  const units = widths.reduce((sum, w) => sum + w);
  const gaps = items.length - 1;

  // Keep the last production clear of the next icon during a swipe between pages.
  const edge = owner && fontScale > 1 ? layout.gap : 0;
  const fit = inventoryFit(items, (available || contentWidth(width)) - gaps * Math.max(3, edge) - 2, scale, fontScale);
  const iconSize = 22 * scale * fit * Math.max(1, fontScale);
  const crowded = fit < 1 || compact && fontScale > 1 && units + gaps * gap > available;
  const room = available - size.head - edge - (units - widths[gaps]);
  const web = Platform.OS === 'web';
  const minimum = Math.max(2, edge);
  const base = Math.max(minimum, crowded ? 3 : gap);

  // Spread the first page from the gutter without displacing a sixth balance that fits.
  const pack = measured && (web || fontScale > 1) && units + gaps * base > available;
  const count = room >= 4 * minimum ? 5 : room + widths[4] >= 3 * minimum ? 4 : 3;
  const spare = room + (count < 5 ? widths[4] : 0) + (count < 4 ? widths[3] : 0);
  const trailing = available - size.head - widths.slice(-count).reduce((sum, width) => sum + width, 0);
  const shared = trailing >= minimum * (count - 1) ? Math.min(spare, trailing) : spare;
  const even = Math.floor(shared / (count - 1));
  const spread = pack && even >= minimum && (even !== base || spare > count * base);
  const spacing = spread ? even : base;
  const natural = measured ? units + gaps * spacing : content;
  const overflow = available > 0 && natural > available;
  const [rates, setRates] = useState(() => items.map(() => 0));
  React.useLayoutEffect(() => {
    const fits = measured && available > 0 && !overflow && rates.every(w => w > 0);
    onColumns?.(fits ? widths.map((width, i) => ({width, rate: rates[i]})) : undefined);
  }, [onColumns, measured, available, overflow, widths, rates]);
  const disclosure = React.useContext(StockDisclosure);
  const tap = useTap(disclosure && onColumns && !web && overflow ? disclosure.toggle : undefined);
  const touching = React.useRef(false);
  const viewport = available - (overflow ? size.head : 0);
  const paged = overflow && measured && widths.every(w => w <= viewport);

  const pages = paged && pageMargins(widths, viewport, spacing, spread);
  const end = pages ? natural + pages.leading + pages.margins.reduce((sum, margin) => sum + margin, 0) - viewport : 0;

  // WebKit scrolls to a whole CSS pixel even when the first visible item starts between pixels.
  if (web && pages && pages.margins[gaps] >= end % 1) {
    pages.margins[gaps] -= end % 1;
  }
  const limit = pages ? end : Math.max(0, natural - viewport);
  const trackChange = overflow && measured && deltas && Object.keys(deltas).length === 1;
  const [offset, setOffset] = useState(0);
  const latest = React.useRef(0);
  const atEnd = React.useRef(false);
  const trackOffset = (x: number) => {
    latest.current = Math.max(0, Math.min(x, limit));
    if (trackChange) setOffset(latest.current);
  };
  const rememberOffset = (x: number, stop = end) => {
    atEnd.current = stop > 0 && x >= stop - 1;
    trackOffset(x);
  };
  const {row, focus} = useRowFocus(viewport, paged, rememberOffset);
  const remember: React.ComponentProps<typeof ScrollView>['onScroll'] = ({nativeEvent}) => {
    rememberOffset(nativeEvent.contentOffset.x);
  };

  const scroll: React.ComponentProps<typeof ScrollView>['onScroll'] = ({nativeEvent}) => {
    const {contentOffset, contentSize, layoutMeasurement} = nativeEvent;

    // Web reports wheel movement without a drag end. Native layout can clamp between measurements.
    if (Platform.OS === 'web') rememberOffset(contentOffset.x, contentSize.width - layoutMeasurement.width);
    else trackOffset(contentOffset.x);
  };

  // An updated balance can change which neighbors fit beside Heat.
  React.useLayoutEffect(() => {
    if (!end) atEnd.current = false;
    if (atEnd.current) row.current?.scrollTo({x: end, animated: false});
    latest.current = atEnd.current ? end : Math.min(latest.current, limit);
  }, [end, limit, row, widths]);
  React.useLayoutEffect(() => {
    if (trackChange) setOffset(latest.current);
  }, [trackChange, end, limit]);
  let cue: 1 | -1 | undefined;
  if (trackChange) {
    let left = pages ? pages.leading : 0;
    for (const [i, {key}] of items.entries()) {
      if (deltas[key]) {
        if (left >= offset + viewport) cue = 1;
        if (left + widths[i] <= offset) cue = -1;
        break;
      }
      left += widths[i] + spacing + (pages ? pages.margins[i] : 0);
    }
  }
  const strip = React.useRef<React.ComponentRef<typeof View>>(null);
  React.useLayoutEffect(() => {
    const size = strip.current?.getBoundingClientRect?.().width;
    if (size) setAvailable(size);
    const cells = row.current?.getInnerViewRef?.()?.children;
    if (!cells?.length) return;
    const sizes = Array.from(cells).slice(0, items.length).map(cell =>
      (web && paged ? cell.firstElementChild ?? cell : cell).getBoundingClientRect().width);
    if (sizes.length === items.length && sizes.every(Boolean)) setWidths(sizes);
  }, [width, fontScale, row, items.length]);
  return (
    <>
      {rival && <ScrollView scrollsToTop={false} style={{maxHeight: height * 0.2, marginBottom: 5}}>
        <View accessible accessibilityRole="text" style={[s.row, {paddingHorizontal: layout.gutter}]}
          accessibilityLabel={seatName(player) + ', Seat ' + seatNumber(player.color) + ', Resources'}>
          <SeatMark seat={player} />
          <Text style={s.ownerName}>{seatName(player)} <Text style={type.small}>Resources</Text></Text>
        </View>
      </ScrollView>}
      <View ref={strip} style={[s.strip, !owner && !rival && {minHeight: 0}]} onLayout={event => setAvailable(event.nativeEvent.layout.width)}>
        {/* Around the row, not inside it: on the web a paged row lays out its direct children. */}
        <PhoneScale value={textScale * fit}>
          <ScrollView ref={row} horizontal scrollsToTop={false} scrollEnabled={overflow} pagingEnabled={paged}
            onScroll={scroll} scrollEventThrottle={32}
            onScrollBeginDrag={() => {atEnd.current = false; touching.current = false;}} onScrollEndDrag={remember} onMomentumScrollEnd={remember}
            showsHorizontalScrollIndicator={false}
            onContentSizeChange={measured ? undefined : setContent} contentContainerStyle={{...s.inventory, gap: spacing}}>
            {items.map(({key, amount, production}, i) => {
              const change = deltas?.[key];
              const description = stockLabel(player, items[i], change);
              const color = productionColor(production);
              const clearance = spread && i === count - 1 ? spare - (count - 1) * spacing :
                (i < gaps ? spacing : 0) + (pages ? pages.margins[i] : 0);
              return <View key={key} testID={'stock.' + key} style={[s.unit, pages && {marginLeft: i === 0 ? pages.leading : 0, marginRight: pages.margins[i]}]}
                onLayout={event => {
                  const target = web && Reflect.get(event.nativeEvent, 'target');
                  const w = target?.getBoundingClientRect?.().width || event.nativeEvent.layout.width;
                  setWidths(previous => previous[i] === w ? previous : previous.map((width, index) => index === i ? w : width));
                }}
                accessible accessibilityRole="text" focusable tabIndex={0} onFocus={focus}
                accessibilityLabel={owner ? owner + ', ' + description : description}>
                {change && <View testID="stock.highlight" aria-hidden pointerEvents="none"
                  style={[s.changed, {right: -Math.min(2, Math.max(0, clearance))}]} />}
                <StockIcon player={player} resource={key} iconSize={iconSize} />
                <Text style={[number, {fontSize: size.stock}]}>{amount ?? '?'}</Text>
                <Text style={[number, {fontSize: size.metric, color}]} onLayout={onColumns && (event => {
                  const w = event.nativeEvent.layout.width;
                  setRates(previous => previous[i] === w ? previous : previous.map((rate, index) => index === i ? w : rate));
                })}>{production ?? '?'}</Text>
              </View>;
            })}

            {/* An ancestor responder prevents native scrolling. Let the strip give a drag to its own scroll view. */}
            {tap && <View testID="game.stockTouch" style={StyleSheet.absoluteFill} accessible={false}
              onStartShouldSetResponder={() => true}
              onResponderGrant={() => {touching.current = true;}}
              onResponderTerminate={() => {touching.current = false;}}
              onResponderRelease={event => {
                if (!touching.current) return;
                touching.current = false;
                tap(event);
              }} />}
          </ScrollView>
        </PhoneScale>
        {overflow && (cue ?
          <View aria-hidden pointerEvents="none" style={{width: size.head, height: size.head, alignItems: 'center', justifyContent: 'center'}}>
            <Arrow direction={cue} color={c.gold} style={{width: size.head - 2}} />
          </View> :
          <Ionicons aria-hidden accessible={false} allowFontScaling={false} name="swap-horizontal" color={c.muted}
            size={size.head} style={{width: size.head}} />)}
      </View>
    </>
  );
}, same);

type Points = PublicPlayer['victoryPointsBreakdown'];

function ScoreRow({points, category}: {points: Points; category: keyof typeof categories}) {
  const [expanded, setExpanded] = useState(false);
  const label = categories[category];
  const details = sources(points, category);
  return (
    <View>
      <View style={[s.row, {minHeight: layout.tap}]}>
        <Text style={[s.body, s.grow]}>{label}</Text>
        {!!details.length && (
          <Control
            testID={'score.' + category}
            accessibilityRole="button"
            accessibilityState={{expanded}}
            accessibilityLabel={label + ' point sources'}
            onPress={() => setExpanded(!expanded)}
            style={s.expand}
          >
            <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={18} color={c.mint} />
          </Control>
        )}
        <Text style={s.strong}>{points[category]} VP</Text>
      </View>
      {expanded && details.map(({label, vp}, i) => (
        <View key={i} style={[s.row, s.source]}>
          <Text style={[type.small, s.grow]}>{label}</Text>
          <Text style={[type.body, vp < 0 && s.penalty]}>{vp} VP</Text>
        </View>
      ))}
    </View>
  );
}

export function BoardSummary({view, player, roster = false, hidden, showTotals = true}: {
  view: PlayerView; player: PublicPlayer; roster?: boolean; hidden?: boolean; showTotals?: boolean;
}) {
  const seated = viewerSeat(view);
  const own = viewerSeat(view, player);
  const ended = view.game.phase === 'end';
  const publicSeat = boardSeat(view, boardKey(player));
  const points = seated && publicSeat ? rosterPoints(view, ended ? publicSeat : player) : undefined;
  const [expanded, setExpanded] = useState(false);
  const title = own ? (roster ? 'You' : 'My board') : opponentName(player);
  const {fontScale} = useWindowDimensions();
  const counts = roster && showTotals ? Object.entries(player.tags ?? {}).filter(([, count]) => count > 0) : [];
  const wrapTags = counts.length > 4 || fontScale > 1 || !!points;
  const tagCounts = counts.length > 0 && (
    <View testID="board.counts" style={[s.counts, !wrapTags && s.inlineCounts]}>
      {counts.map(([name, count]) => (
        <View key={name} accessible accessibilityLabel={(tags[name]?.label ?? (name === 'event' ? 'Event' : name)) + ' ×' + count}
          style={s.tagCount}>
          <BoardIcon name={'tag-' + name} size={18 * Math.max(1, fontScale)} />
          <Text style={type.strong}>{count}</Text>
        </View>
      ))}
    </View>
  );
  const rating = <View accessible accessibilityLabel={title + ', ' + player.terraformRating + ' TR'}
    style={[s.row, roster && s.rating]}>
    <BoardIcon name="tr" size={20} />
    <Text style={type.strong}>{player.terraformRating} TR</Text>
  </View>;
  const score = points && !ended ? (
    <Control testID="score.summary" accessibilityRole="button"
      accessibilityLabel={title + ', ' + points.total + ' victory points, score breakdown'}
      accessibilityState={{expanded}} onPress={() => setExpanded(!expanded)} style={[s.row, s.summary, roster && s.rosterScore]}>
      <Text style={s.points}>{points.total} VP</Text>
      <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={size.head} color={c.gold} />
    </Control>
  ) : (points || !roster || ended) && <Text style={[s.points, {marginLeft: 'auto'}]}>{points ? points.total + ' VP' : ended ? 'VP unavailable' : 'VP hidden'}</Text>;
  return (
    <View onTouchStart={keepTouch} style={hidden && {display: 'none'}}>
      {roster ? (
        <View testID="board.summary" style={s.boardStock}>
          <View style={s.metrics}>
            <View style={[s.row, s.metricRow]}>
              {rating}
              {!wrapTags && tagCounts}
              <Text style={[type.small, s.inHand, !!points && fontScale <= 1 && s.withScore]}>{player.cardsInHandNbr} in hand</Text>
              {score}
            </View>
            {wrapTags && tagCounts}
          </View>
          {!own && <>
            <View style={s.rule} />
            <View testID={'board.stock.' + player.color} onTouchStart={keepTouch} style={{paddingHorizontal: layout.gap}}>
              <Inventory player={player} rival={false} owner={title} />
            </View>
          </>}
        </View>
      ) : <>
        <Text accessibilityRole="header" style={type.heading}>{title}</Text>
        <View style={[s.row, {flexWrap: 'wrap'}]}>
          {rating}
          <Text style={type.strong}>{player.cardsInHandNbr} in hand</Text>
          {score}
        </View>
      </>}
      {points && ended && !scoreBreakdown(points) ? <Text style={s.body}>Breakdown unavailable</Text> :
        points && (ended || expanded) && <View style={s.panel}>
          <Text style={type.strong}>Score breakdown</Text>
          <View>{scoreKeys.map(category => <ScoreRow key={category} points={points} category={category} />)}</View>
        </View>}
    </View>
  );
}

type SelectRow = (player: PublicPlayer, event: GestureResponderEvent) => void;
type Row = {player: PublicPlayer; rank?: number; shared?: boolean};

function PlayerRows({view, rows, select}: {
  view: PlayerView; rows: Row[]; select?: SelectRow;
}) {
  const {fontScale} = useWindowDimensions();
  const stacked = fontScale > 1.2;
  if (!rows.length) return null;
  const seated = viewerSeat(view);
  return (
    <>
      {rows.map(({player, rank, shared}, index) => {
        const key = boardKey(player);
        const unique = boardSeat(view, key);
        const open = seated && unique ? select : undefined;
        const title = seatName(player) + (viewerSeat(view, player) ? ' (you)' : '');
        const place = rank ? (shared ? 'Tied ' : '') + '#' + rank + '  ' : '';
        const value = playerState(view, player);
        const scores = <>
          <Text style={type.small}>{player.terraformRating} TR</Text>
          {!!value && value !== 'Passed' && <Text style={[s.mint, !stacked && s.value]}>{value}</Text>}
        </>;
        return (
          <Control onTouchStart={keepTouch} key={unique ? key : index} testID={'player.' + player.color} accessibilityRole="button"
            accessibilityLabel={[place + title, 'Seat ' + seatNumber(player.color), player.terraformRating + ' TR', value].filter(Boolean).join(', ')}
            disabled={!open} accessibilityHint={open && "Open board"} style={[s.row, s.compact]} onPress={event => open?.(player, event)}>
            <SeatMark seat={player} passed={value === 'Passed'} scale={fontScale} />
            {stacked ? <View style={[s.grow, s.stack]}>
              <Text style={s.strong}>{place}{title}</Text>
              <View style={[s.row, {flexWrap: 'wrap'}]}>{scores}</View>
            </View> : <>
              <Text style={[s.grow, s.strong]}>{place}{title}</Text>
              {scores}
            </>}
            {open && <Ionicons name="chevron-forward" color={c.muted} size={16} />}
          </Control>
        );
      })}
    </>
  );
}

function Results({view, onPlayers, onRematch}: {view: PlayerView; onPlayers: (player?: PublicPlayer) => void; onRematch: () => void}) {
  const [reviewing, showReview] = useSheet();
  const trigger = useDetailFocus(reviewing);
  const rows = finalRanking(view);
  const winners = rows.filter(row => row.rank === 1);
  const mine = rows.find(row => viewerSeat(view, row.player));
  const canReview = rows.length > 1 && !!mine;
  const visibility = React.useContext(SheetVisibility);
  React.useLayoutEffect(() => {
    if (!canReview || !reviewing || !visibility) return;
    visibility(true);
    return () => visibility(false);
  }, [canReview, reviewing, visibility]);
  if (!rows.length) return null;
  const title = winners.map(row => seatName(row.player)).join(', ') + (winners.length > 1 ? ' tie for first' : ' wins');
  return (
    <View style={s.section}>
      <View style={s.stack}>
        <View style={[s.row, {justifyContent: 'space-between', flexWrap: 'wrap'}]}>
          <Text style={type.label} testID="scores.final">Final scores</Text>
          {canReview && <Control ref={trigger} testID="review.open" accessibilityRole="button"
            accessibilityLabel="Game review" onPress={guardNextPress(() => showReview(true))} style={[s.row, s.review]}>
            <Ionicons name="stats-chart-outline" size={17} color={c.revision} />
            <Text style={[type.strong, {color: c.revision}]}>Game review</Text>
          </Control>}
        </View>
        {canReview && reviewing && <React.Suspense fallback={null}>
          <ReviewSheet view={view} close={() => showReview(false)} />
        </React.Suspense>}
        <Text style={type.heading}>{winners.length ? title + ' · ' + winners[0].player.victoryPointsBreakdown.total + '\u00a0VP' :
          'Ranking unavailable'}</Text>
        {mine && mine.rank !== undefined && <Text style={s.mint}>{mine.shared ? 'You tied for #' : 'You finished #'}{mine.rank} of {rows.length}</Text>}
      </View>
      {tiebreaks(rows).map(note => <Text key={note} style={type.body}>{note}</Text>)}
      <PlayerRows view={view} rows={rows} select={mine ? (player, event) => guardNextPress(() => onPlayers(player))(event) : undefined} />
      <Button icon="repeat-outline" label="Rematch" onPress={onRematch} />
      <Button scaled soft icon="people-outline" label="View players" disabled={!mine} onPress={guardNextPress(() => mine && onPlayers())} />
    </View>
  );
}

export function Waiting({view, onPlayers, onRematch, children}: {
  children?: React.ReactNode;
  onRematch: () => void;
  view: PlayerView; onPlayers: (player?: PublicPlayer) => void;
}) {
  const scale = phoneScale(useWindowDimensions().width);
  if (view.game.phase === 'end') return <Results view={view} onPlayers={onPlayers} onRematch={onRematch} />;
  return (
    <View style={{gap: 12}}>
      <View style={[s.panel, {padding: 14 * scale, gap: 8}]}>
        <Ionicons name="time-outline" color={c.mint} size={30 * scale} />
        <Text style={type.heading}>{waitingTitle(view)}</Text>
      </View>
      {children}
    </View>
  );
}

const s = StyleSheet.create({
  grow: {flex: 1},
  row: {flexDirection: 'row', alignItems: 'center', gap: 8},
  panel: {padding: 14, borderWidth: 1, borderColor: c.panel, borderRadius: layout.radius, gap: 8, backgroundColor: c.panel},
  compact: {padding: 8, minHeight: 48},
  draftSeat: {alignItems: 'center', minHeight: layout.tap},
  seats: {marginHorizontal: layout.gutter, flexDirection: 'row', alignItems: 'center'},
  seat: {alignItems: 'center', justifyContent: 'center', gap: 3, minHeight: layout.tap, paddingHorizontal: 5,
    paddingBottom: 2},
  divider: {position: 'absolute', left: -1, top: 0, width: StyleSheet.hairlineWidth, backgroundColor: c.line},
  identity: {flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3},
  key: {...display, fontSize: size.caption, color: c.body},
  scores: {marginHorizontal: -5},
  gold: {color: c.gold},
  name: {color: c.white, fontSize: size.small, fontWeight: '600', flexShrink: 1, textAlign: 'center'},
  current: {color: c.cyan, fontWeight: '700'},
  ownerName: {fontSize: size.small, fontWeight: '600', color: c.white, flexShrink: 1},
  review: {paddingVertical: 3, paddingHorizontal: 10, flexShrink: 1},
  section: {gap: 12},
  stack: {gap: 8},
  dot: {width: 8, height: 8, borderRadius: 4, borderColor: c.body},
  boardStock: {paddingVertical: 6, gap: 4, borderRadius: layout.radius, backgroundColor: c.panel},
  metrics: {paddingHorizontal: layout.gap, gap: 4},
  metricRow: {flexWrap: 'wrap', rowGap: 4},
  rating: {gap: 4},
  counts: {flexDirection: 'row', flexWrap: 'wrap', columnGap: 7, rowGap: 4, maxWidth: '100%'},
  inlineCounts: {borderLeftWidth: 1, borderColor: c.line, paddingLeft: layout.gap},
  tagCount: {flexDirection: 'row', alignItems: 'center', gap: 2},
  inHand: {marginLeft: 'auto', color: c.body},
  withScore: {flex: 1, textAlign: 'center'},
  rosterScore: {paddingHorizontal: 5, gap: 3},
  rule: {marginHorizontal: layout.gap, borderTopWidth: 1, borderColor: c.line},
  value: {maxWidth: '42%', textAlign: 'right'},
  expand: {justifyContent: 'center', alignItems: 'center'},
  source: {paddingHorizontal: 9, paddingVertical: 6, backgroundColor: c.raised},
  penalty: {color: c.warning},
  summary: {paddingVertical: 3, paddingHorizontal: 10, marginLeft: 'auto'},
  points: {...type.strong, color: c.gold},
  strong: type.strong,
  body: type.body,
  mint: {...display, fontSize: size.small, color: c.mint},
  strip: {flexDirection: 'row', alignItems: 'center', minHeight: 27},
  inventory: {flexDirection: 'row', flexGrow: 1, justifyContent: 'space-between', gap: 4},
  changed: {position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: c.gold + '33', borderRadius: 3},
  unit: {flexDirection: 'row', gap: 2, alignItems: 'flex-start'},
  symbol: {alignItems: 'center'},
  rate: {backgroundColor: c.multiplier, color: c.white, textAlign: 'center', fontSize: size.fine, lineHeight: 11,
    fontWeight: '700', borderRadius: 3, overflow: 'hidden'},
});
