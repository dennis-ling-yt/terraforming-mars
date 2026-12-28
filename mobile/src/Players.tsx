import React, {useState} from 'react';
import {Text, View} from './Phone';
import {Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, type GestureResponderEvent, type ViewStyle} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {guardNextPress} from './turnDraft';
import {boardKey, boardSeat, seatNumber, viewerSeat, type PlayerView, type PublicPlayer, type Units} from './game';
import {GameSwipes, keepTouch, useTap} from './gameSwipes';
import {SheetVisibility} from './navigation';
import {Control, Button} from './UI';
import {FilterSheet} from './FilterSheet';
import {BoardIcon} from './GameIcon';
import {useDetailFocus, useSheet} from './CardRow';
import {playerColor} from './PlayMap';
import {tags, resources, c, display, type, layout, phoneScale, size} from './design';
import {categories, finalRanking, playerState, scoreBreakdown, scoreKeys, sources, tiebreaks, visiblePoints, waitingTitle} from './standings';
import {balances, stockLabel} from './inventory';
import {shortName} from './shortName';
import type {TimedFeedback} from './moveFeedback';

const ReviewSheet = React.lazy(() => import('./ReviewSheet'));

type SelectPlayer = (player: PublicPlayer) => void;

function scoresPublic({game}: PlayerView) {
  return game.phase === 'end' || game.gameOptions.showVP === 'all';
}

export function seatName(player: PublicPlayer) {
  return player.name?.trim() ? player.name : 'Unknown player';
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

export function SeatMark({color}: {color: string}) {
  return <View style={[s.dot, {backgroundColor: playerColor(color)}, color === 'black' && {borderWidth: 1}]} />;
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
  open: boolean; tab: number; visit: {live: boolean}; toggle: () => void; onColumns: (columns?: StockColumn[]) => void;
} | undefined>(undefined);

export function Seats({view, player, select: onSelect, crowded, draft}: {
  view: PlayerView; player?: PublicPlayer; select?: SelectPlayer; crowded?: boolean;
  draft?: {ordered: boolean; recipient?: PublicPlayer};
}) {
  const table = React.useContext(StockDisclosure);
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
    const show = paired || (own && !crowded && game.gameOptions.showVP === 'yours');
    const points = show && rosterPoints(view, seat);
    const tr = Number.isFinite(seat.terraformRating) ? String(seat.terraformRating) : '?';
    const vp = points && Number.isFinite(points.total) ? String(points.total) : '?';
    return {seat, own, tr, vp: show ? vp : undefined};
  });
  const keyWidth = paired ? 46 * fontScale : 0;
  const available = Math.min(width, layout.maxWidth) - 2 * layout.gutter - keyWidth;

  // Reserve both units and the gap when only the owner's seat includes VP.
  const scoreWidth = Math.max(0, ...seats.map(({tr, vp}) => {
    const labels = paired ? 15 : vp ? 46 : 23;
    return labels + (tr.length + (vp?.length ?? 0)) * 8.5;
  }));
  const largeScore = scoreWidth * size.body / size.small;
  const ratio = phoneScale(width);
  const wide = (largeScore * ratio * fontScale + 2) * count <= available + 2;
  const ordered = draft?.ordered;
  const scale = ratio * fontScale;
  const numbered = ordered || (!draft && count > 1 &&
    new Set(players.map(seat => seat.color)).size === count && players.every(seat => !!seat.color));
  const ring = (ordered ? ringSize : 20) * scale;
  const rating = ordered ? type.head :
    {...display, fontSize: wide ? size.body : size.small};
  const index = player ? players.findIndex(p => p.color === player.color && p.name === player.name) : -1;
  const target = ordered && draft.recipient ? players.indexOf(draft.recipient) : -1;
  const direction = passDirection(index, target, count);
  const arrow = direction ? arrowWidth * scale : 0;
  const score = scoreWidth * rating.fontSize / size.small * scale;
  const cell = Math.max(layout.tap, score, ordered ? ring + 12 : 4 + 54 * scale);
  const overflow = ordered ? Math.max(cell, ring + arrow + 12) * count > available : (cell + 2) * count > available + 2;

  // Keep arrows between whole cells at each scroll stop.
  const gap = !ordered ? 2 : overflow && direction ? arrow + 4 : 0;
  const minimum = cell + gap;
  const room = available + gap - (overflow ? 16 : 0);
  const visible = Math.max(1, Math.min(count, Math.floor(room / minimum)));
  const stride = Math.max(minimum, room / visible);
  const excess = Math.max(0, stride - room);

  const scoreGap = stride - minimum >= 12 ? 16 : 4;
  const inline = !draft && !overflow && seats.every(({seat, own, vp}) => {
    const name = own ? 'You' : opponentName(seat);
    const identity = ring + (3 + Array.from(name).length * size.small * 0.5) * scale;
    return identity + score + (vp && !paired ? scoreGap * ratio : 0) + 10 + layout.gap <= stride - gap;
  });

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

    const order = numbered ? <View testID={(ordered ? 'draft.ring.' : 'order.ring.') + seat.color}
      style={{width: ring, height: ring, borderRadius: ring / 2, borderColor: draftColor(seat), borderWidth: 2 * scale,
        alignItems: 'center', justifyContent: 'center'}}>
      <Text style={[s.name, {fontWeight: '800', fontSize: ordered ? size.body : size.caption}]}>{i + 1}</Text>
    </View> : <SeatMark color={seat.color} />;
    const capacity = (stride - gap - (ordered ? 0 : numbered ? ring + 6 : 16)) / (scale * (ordered ? size.body * 0.71 : size.small * 0.5));
    const title = shortName(view, seat, capacity);
    const status = game.phase !== 'end' && game.passedPlayers && playerState(view, seat);
    const label = [own ? name + ' (you)' : name, !ordered && number && 'Seat ' + number, position, ordered && i === 0 && 'starts', status, tr === '?' ? 'TR unavailable' : tr + ' TR',
      vp && (vp === '?' ? 'victory points unavailable' : vp + ' victory points')];
    return <Cell testID={'seat.' + seat.color} key={!unique || draft && !ordered ? i : key} accessible focusable tabIndex={0}
      accessibilityRole={select ? 'button' : 'text'} accessibilityLabel={label.filter(Boolean).join(', ')}
      accessibilityHint={table && (table.open ? 'Close resource table' : 'Open resource table')}
      onFocus={() => {focused.current = boardKey(seat); reveal(i);}} onBlur={() => {focused.current = undefined;}}
      {...select && {disabled: !unique, accessibilityState: {expanded: table?.open, disabled: !unique}, onPress: (event: GestureResponderEvent) => {
        if (unique && active.current === select && !swipes?.dragged(event)) guardNextPress(() => select(seat), table?.visit)(event);
      }}}
      style={[ordered ? s.draftSeat : s.seat, seatSize, inline && {flexDirection: 'row', gap: layout.gap}]}>
      {ordered ? <>
        {order}
        {direction && i < count - 1 && <Arrow testID={'draft.arrow.' + i} scale={scale} direction={direction}
          style={{position: 'absolute', width: arrow, right: -(arrow + gap) / 2, top: (ring - arrowThickness * scale) / 2}}
          color={Math.abs(target - index) === 1 && i === Math.min(index, target) ? c.cyan : c.passArrow} />}
        <Text style={[s.name, {fontSize: size.body, lineHeight: 19, marginTop: 9 * scale}, emphasis]} numberOfLines={1} ellipsizeMode="middle">
          {title}
        </Text>
      </> : <>
        {i > 0 && <View style={s.divider} />}
        <View style={[s.identity, inline ? {flexShrink: 1} : {alignSelf: 'stretch', marginHorizontal: -3}]}>
          {order}
          <Text style={[s.name, own && s.current]} numberOfLines={1} ellipsizeMode="middle">
            {title}
          </Text>
        </View>
      </>}
      {paired ? <Text style={[rating, !ordered && !inline && s.scores, emphasis]}>{tr} / <Text style={s.gold}>{vp}</Text></Text> :
        <View style={[s.row, !ordered && !inline && s.scores, {gap: vp ? scoreGap : 4}]}>
          <Text style={[rating, emphasis]}>{tr} TR</Text>
          {vp && <Text style={[rating, s.gold]}>{vp} VP</Text>}
        </View>}
    </Cell>;
  }
  return (
    <View style={[s.seats, draft && {marginHorizontal: 0}]} onTouchStart={keepTouch}>
      {paired && <Text testID="game.scoreKey" aria-hidden style={[s.key, {width: keyWidth}]}>
        TR / <Text style={s.gold}>VP</Text>
      </Text>}
      <ScrollView testID="cards.seats" ref={row} horizontal scrollsToTop={false} showsHorizontalScrollIndicator={false} style={s.grow}
        snapToInterval={overflow && !excess ? stride : undefined} decelerationRate="fast"
        contentContainerStyle={flexible ? {gap, width: '100%'} : {gap}} keyboardShouldPersistTaps="handled">
        {seats.map((_, i) => button(i))}
      </ScrollView>
      {overflow && <View testID="cards.overflow" aria-hidden>
        <Ionicons name="swap-horizontal" color={c.muted} size={16} allowFontScaling={false} />
      </View>}
    </View>
  );
}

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
  return {leading, margins};
}

export function rowPages(keys: string[], widths: Record<string, number>, viewport: number, gap: number, start = 0) {
  if (!viewport || !keys.length || !keys.every(key => widths[key] > 0 && widths[key] <= viewport)) return;
  const sizes = keys.map(key => widths[key]);
  const {leading, margins} = pageMargins(sizes, viewport, gap);
  const styles: Record<string, ViewStyle> = {};
  const targets: Record<string, number> = {};
  const stops = start ? [0, start] : [0];
  let x = leading;
  for (const [i, key] of keys.entries()) {
    const stop = start + Math.floor((x + sizes[i] / 2) / viewport) * viewport;
    if (stop > stops[stops.length - 1]) stops.push(stop);
    targets[key] = stop;
    styles[key] = {marginLeft: i === 0 ? leading : 0, marginRight: margins[i]};
    x += sizes[i] + margins[i] + gap;
  }

  // The final page can share items with its neighbor. Native scrolling clamps to this limit.
  const end = start + x - gap - viewport;
  stops[stops.length - 1] = end;
  for (const key of keys) targets[key] = Math.min(targets[key], end);
  return {styles, stops, targets, widths};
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
  return {focus, blur, reset, scroll: {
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

export function Inventory({player, rival, owner, changes, onColumns}: {
  player: PublicPlayer; rival: boolean; owner?: string; changes?: Pick<TimedFeedback, 'resources' | 'expiresAt'>;
  onColumns?: (columns?: StockColumn[]) => void;
}) {
  const {width, height, fontScale} = useWindowDimensions();
  const compact = width < 411;
  const scale = phoneScale(width);
  const iconSize = 22 * scale * Math.max(1, fontScale);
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
  const crowded = compact && fontScale > 1 && units + gaps * gap > available;
  const room = available - size.head - (units - widths[gaps]);
  const web = Platform.OS === 'web';
  const base = crowded ? 3 : gap;

  // Spread the first page from the gutter without displacing a sixth balance that fits.
  const pack = measured && (web || fontScale > 1) && units + gaps * base > available;
  const count = room >= 8 ? 5 : room + widths[4] >= 6 ? 4 : 3;
  const spare = room + (count < 5 ? widths[4] : 0) + (count < 4 ? widths[3] : 0);
  const trailing = available - size.head - widths.slice(-count).reduce((sum, width) => sum + width, 0);
  const shared = trailing >= 2 * (count - 1) ? Math.min(spare, trailing) : spare;
  const even = Math.floor(shared / (count - 1));
  const spread = pack && even >= 2 && (even !== base || spare > count * base);
  const spacing = spread ? even : base;
  const natural = measured ? units + gaps * spacing : content;
  const overflow = available > 0 && natural > available;
  const [rates, setRates] = useState(() => items.map(() => 0));
  React.useLayoutEffect(() => {
    const fits = measured && available > 0 && !overflow && rates.every(w => w > 0);
    onColumns?.(fits ? widths.map((width, i) => ({width, rate: rates[i]})) : undefined);
  }, [onColumns, measured, available, overflow, widths, rates]);
  const disclosure = React.useContext(StockDisclosure);
  const tap = useTap(disclosure && onColumns && !web && overflow ? guardNextPress(disclosure.toggle, disclosure.visit) : undefined);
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
          accessibilityLabel={player.name + ', Seat ' + seatNumber(player.color) + ', Resources'}>
          <SeatMark color={player.color} />
          <Text style={s.ownerName}>{player.name} <Text style={type.small}>Resources</Text></Text>
        </View>
      </ScrollView>}
      <View ref={strip} style={s.strip} onLayout={event => setAvailable(event.nativeEvent.layout.width)}>
        <ScrollView ref={row} horizontal scrollsToTop={false} scrollEnabled={overflow} pagingEnabled={paged}
          onScroll={scroll} scrollEventThrottle={32}
          onScrollBeginDrag={() => {atEnd.current = false; touching.current = false;}} onScrollEndDrag={remember} onMomentumScrollEnd={remember}
          showsHorizontalScrollIndicator={false}
          onContentSizeChange={measured ? undefined : setContent} contentContainerStyle={{...s.inventory, gap: spacing}}>
          {items.map(({key, amount, production}, i) => {
            const {icon} = resources[key];
            const metal = key === 'steel' || key === 'titanium';
            const value = metal ? player[`${key}Value`] : undefined;
            const worth = Number.isFinite(value) ? value : undefined;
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
              <View style={s.symbol}>
                <BoardIcon name={icon} size={iconSize} />
                {metal && <Text style={[s.rate, {minWidth: iconSize, fontSize: size.metalRate, lineHeight: 13}]}>×{worth ?? '?'}</Text>}
              </View>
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
        {overflow && (cue ?
          <View aria-hidden pointerEvents="none" style={{width: size.head, height: size.head, alignItems: 'center', justifyContent: 'center'}}>
            <Arrow direction={cue} color={c.gold} style={{width: size.head - 2}} />
          </View> :
          <Ionicons aria-hidden accessible={false} allowFontScaling={false} name="swap-horizontal" color={c.muted}
            size={size.head} style={{width: size.head}} />)}
      </View>
    </>
  );
}

type Points = PublicPlayer['victoryPointsBreakdown'];

function ScoreRow({points, category}: {points: Points; category: keyof typeof categories}) {
  const [expanded, setExpanded] = useState(false);
  const label = categories[category];
  const details = sources(points, category);
  return (
    <View>
      <View style={s.row}>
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

export function BoardSummary({view, player, select, roster = false}: {
  view: PlayerView; player: PublicPlayer; select: SelectPlayer; roster?: boolean;
}) {
  const seated = viewerSeat(view);
  const own = viewerSeat(view, player);
  const ended = view.game.phase === 'end';
  const publicSeat = boardSeat(view, boardKey(player));
  const points = seated && publicSeat ? rosterPoints(view, ended ? publicSeat : player) : undefined;
  const [expanded, setExpanded] = useState(false);
  const [comparing, compare] = useSheet();
  const trigger = useDetailFocus(comparing);
  const summary = !ended && points && scoreKeys.filter(key => points[key]).map(key =>
    (key === 'terraformRating' ? 'Rating' : categories[key]) + ' ' + points[key]).join(' · ');
  const state = !ended && playerState(view, player);
  const title = own ? (roster ? 'You' : 'My board') : opponentName(player);
  const {width, fontScale} = useWindowDimensions();
  const large = !own && fontScale > 1.2;
  const counts = roster ? Object.entries(player.tags ?? {}).filter(([, count]) => count > 0) : [];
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
  const compactScore = !!points && fontScale <= 1;
  const hand = <Text style={[type.small, s.inHand, compactScore && s.withScore]}>
    {[state, player.cardsInHandNbr + ' in hand'].filter(Boolean).join(compactScore && width < layout.compact ? '\n' : ' · ')}
  </Text>;
  const score = points && !ended ? (
    <Control testID="score.summary" accessibilityRole="button"
      accessibilityLabel={title + ', ' + points.total + ' victory points, score breakdown'}
      accessibilityState={{expanded}} onPress={() => setExpanded(!expanded)} style={[s.row, s.summary, roster && s.rosterScore]}>
      <Text style={s.points}>{points.total} VP</Text>
      <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={size.head} color={c.gold} />
    </Control>
  ) : (points || !roster || ended) && <Text style={[s.points, {marginLeft: 'auto'}]}>{points ? points.total + ' VP' : ended ? 'VP unavailable' : 'VP hidden'}</Text>;
  return (
    <View onTouchStart={keepTouch}>
      {roster ? (
        <View testID="board.summary" style={s.boardStock}>
          <View style={s.metrics}>
            <View style={[s.row, s.metricRow]}>
              {rating}
              {!wrapTags && tagCounts}
              {fontScale <= 1 && hand}
              {score}
            </View>
            {fontScale > 1 && hand}
            {wrapTags && tagCounts}
          </View>
          {!own && <>
            <View style={s.rule} />
            <View testID={'board.stock.' + player.color} onTouchStart={keepTouch}>
              <Inventory player={player} rival={false} owner={title} />
            </View>
          </>}
        </View>
      ) : <>
        <View style={large ? {alignItems: 'flex-start', gap: 8} : s.row}>
          <Text accessibilityRole="header" style={[type.heading, !large && s.grow]}>{title}</Text>
          <Control ref={trigger} testID="board.compare" accessibilityRole="button" accessibilityLabel="Compare players"
            onPress={guardNextPress(() => compare(true))} style={[s.row, s.compare]}>
            <Ionicons name="stats-chart-outline" size={17} color={c.revision} />
            <Text style={[type.strong, {color: c.revision, flexShrink: 1}]}>Compare</Text>
          </Control>
        </View>
        <View style={[s.row, {flexWrap: 'wrap'}]}>
          {rating}
          <Text style={type.strong}>{player.cardsInHandNbr} in hand</Text>
          {score}
        </View>
        {!ended && (state || summary) ? <Text style={type.small}>{[summary, state].filter(Boolean).join(' · ')}</Text> : null}
      </>}
      {points && ended && !scoreBreakdown(points) ? <Text style={s.body}>Breakdown unavailable</Text> :
        points && (ended || expanded) && <View style={s.panel}>
          <Text style={type.strong}>Score breakdown</Text>
          {scoreKeys.map(category => <ScoreRow key={category} points={points} category={category} />)}
        </View>}
      {!roster && comparing && <FilterSheet title="Compare players" onClose={() => compare(false)}>
        {close => <Players view={view} select={(next, event) => close(event, () => select(next))} />}
      </FilterSheet>}
    </View>
  );
}

// Keep hidden scores out of the menu, row labels, and sorting.
const metrics = {
  terraformRating: 'Terraform rating',
  vp: 'Victory points',
  cardsInHandNbr: 'Cards in hand',
  megacredits: 'M€',
  steel: 'Steel',
  titanium: 'Titanium',
  plants: 'Plants',
  energy: 'Energy',
  heat: 'Heat',
  megacreditProduction: 'M€ production',
  steelProduction: 'Steel production',
  titaniumProduction: 'Titanium production',
  plantProduction: 'Plant production',
  energyProduction: 'Energy production',
  heatProduction: 'Heat production',
};
type Metric = keyof typeof metrics;
const productionKeys = {
  megacredits: 'megacreditProduction', steel: 'steelProduction', titanium: 'titaniumProduction',
  plants: 'plantProduction', energy: 'energyProduction', heat: 'heatProduction',
} as const satisfies Record<keyof Units, Metric>;
const resourceKeys = Object.keys(resources) as (keyof Units)[];

function metricValue(metric: Metric, view: PlayerView, player: PublicPlayer) {
  return metric === 'vp' ? rosterPoints(view, player)?.total : player[metric];
}

type SelectRow = (player: PublicPlayer, event: GestureResponderEvent) => void;
export function Players({view, select}: {view: PlayerView; select?: SelectRow}) {
  const [selected, setMetric] = useState<Metric>();
  const showVP = scoresPublic(view);
  const metric = selected === 'vp' && !showVP ? undefined : selected;
  const rows = view.players.map(player => ({player}));
  if (metric) rows.sort((a, b) => (metricValue(metric, view, b.player) ?? 0) - (metricValue(metric, view, a.player) ?? 0));
  const [open, setOpen] = useState(false);
  const label = metric ? 'Compare · ' + metrics[metric] : 'Compare';
  const {width, fontScale} = useWindowDimensions();
  const room = Math.min(width, layout.maxWidth) / fontScale;
  const columns = room >= layout.compact ? 3 : room >= 280 ? 2 : 1;

  function option(key: Metric, resource?: keyof Units) {
    const selected = metric === key;
    return (
      <Control key={key} testID={'compare.' + key} accessibilityRole="radio"
        accessibilityLabel={metrics[key]} accessibilityState={{checked: selected}}
        style={[s.grow, s.option]}
        onPress={() => {setMetric(key); setOpen(false);}}>
        {resource && <BoardIcon name={resources[resource].icon} size={size.heading} />}
        <Text style={s.optionLabel}>{resource ? resources[resource].label : metrics[key]}</Text>
        {selected && <Ionicons name="checkmark" size={size.head} color={c.mint} />}
      </Control>
    );
  }

  function group(title: string, choices: React.ReactNode[], across = columns) {
    const rows = [];
    for (let i = 0; i < choices.length; i += across) {
      rows.push(<View key={i} style={s.options}>{choices.slice(i, i + across)}</View>);
    }
    return (
      <View style={s.stack}>
        <Text accessibilityRole="header" style={type.label}>{title}</Text>
        {rows}
      </View>
    );
  }

  return (
    <>
      <View style={s.row}>
        <Control
          testID="players.compare"
          accessibilityLabel={label}
          accessibilityRole="button"
          accessibilityState={{expanded: open}}
          style={[s.grow, s.menu, s.row]}
          onPress={() => setOpen(!open)}
        >
          <Text style={[s.grow, s.mint]}>{label}</Text>
          <Ionicons color={c.mint} size={17} name={open ? 'chevron-up' : 'chevron-down'} />
        </Control>
        {!!metric && (
          <Control testID="compare.reset" accessibilityRole="button" style={s.menu} onPress={() => {setMetric(undefined); setOpen(false);}}>
            <Text style={s.mint}>Turn order</Text>
          </Control>
        )}
      </View>
      {open && (
        <View accessibilityRole="radiogroup" accessibilityLabel="Compare players" style={s.groups}>
          {group('General', [option('terraformRating'), option('cardsInHandNbr'), ...(showVP ? [option('vp')] : [])],
            Math.min(columns, 2))}
          {group('Stock', resourceKeys.map(key => option(key, key)))}
          {group('Production', resourceKeys.map(key => option(productionKeys[key], key)))}
        </View>
      )}
      {!metric && <Text style={type.label}>Turn order</Text>}
      <PlayerRows view={view} rows={rows} metric={metric} select={select} />
    </>
  );
}

type Row = {player: PublicPlayer; rank?: number; shared?: boolean};

function PlayerRows({view, rows, metric, select}: {
  view: PlayerView; rows: Row[]; metric?: Metric; select?: SelectRow;
}) {
  const {fontScale} = useWindowDimensions();
  const stacked = view.game.phase === 'end' && !metric && fontScale > 1.2;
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
        const state = playerState(view, player);
        const vp = rosterPoints(view, player)?.total;
        const value = metric ? String(metricValue(metric, view, player) ?? '?') : view.game.phase !== 'end' &&
          view.game.gameOptions.showVP === 'all' && vp !== undefined ? [state, vp + ' VP'].filter(Boolean).join(' · ') : state;
        const scores = <>
          {metric !== 'terraformRating' && <Text style={type.small}>{player.terraformRating} TR</Text>}
          {metric && metric in resources && <BoardIcon name={resources[metric as keyof Units].icon} size={20} />}
          {!!value && <Text style={[s.mint, !stacked && s.value]}>{value}</Text>}
        </>;
        return (
          <Control onTouchStart={keepTouch} key={unique ? key : index} testID={'player.' + player.color} accessibilityRole="button"
            accessibilityLabel={[place + title, 'Seat ' + seatNumber(player.color), player.terraformRating + ' TR',
              metric ? metrics[metric] + ' ' + value : value].filter(Boolean).join(', ')}
            disabled={!open} accessibilityHint={open && "Open board"} style={[s.row, s.compact]} onPress={event => open?.(player, event)}>
            <SeatMark color={player.color} />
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
  const title = winners.map(row => row.player.name).join(', ') + (winners.length > 1 ? ' tie for first' : ' wins');
  return (
    <View style={s.section}>
      <View style={s.stack}>
        <View style={[s.row, {justifyContent: 'space-between', flexWrap: 'wrap'}]}>
          <Text style={type.label} testID="scores.final">Final scores</Text>
          {canReview && <Control ref={trigger} testID="review.open" accessibilityRole="button"
            accessibilityLabel="Game review" onPress={guardNextPress(() => showReview(true))} style={[s.row, s.compare]}>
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

export function Waiting({view, onCards, onMars, onActivity, onPlayers, onRematch, children}: {
  children?: React.ReactNode;
  onRematch: () => void;
  view: PlayerView; onCards: () => void; onMars: () => void; onActivity: () => void; onPlayers: (player?: PublicPlayer) => void;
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
      <Button scaled soft icon="albums-outline" label="Cards" onPress={guardNextPress(onCards)} />
      <Button scaled soft icon="planet-outline" label="Mars" onPress={guardNextPress(onMars)} />
      <Button scaled soft icon="time-outline" label="Recent activity" onPress={guardNextPress(onActivity)} />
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
  divider: {position: 'absolute', left: -1, top: 4, bottom: 4, width: StyleSheet.hairlineWidth, backgroundColor: c.line},
  identity: {flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3},
  key: {...display, fontSize: size.caption, color: c.body, alignSelf: 'flex-end', marginBottom: 7},
  scores: {marginHorizontal: -5},
  gold: {color: c.gold},
  name: {color: c.white, fontSize: size.small, fontWeight: '600', flexShrink: 1, textAlign: 'center'},
  current: {color: c.cyan, fontWeight: '700'},
  ownerName: {fontSize: size.small, fontWeight: '600', color: c.white, flexShrink: 1},
  compare: {paddingVertical: 3, paddingHorizontal: 10, flexShrink: 1},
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
  menu: {paddingHorizontal: 12, paddingVertical: 8, justifyContent: 'center'},
  groups: {gap: layout.gutter},
  options: {flexDirection: 'row', gap: 6},
  option: {paddingHorizontal: 6, paddingVertical: 8, flexDirection: 'row', gap: 4,
    alignItems: 'center', justifyContent: 'center'},
  optionLabel: {...display, fontSize: size.small, flexShrink: 1, textAlign: 'center'},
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
  rate: {color: c.white, textAlign: 'center', fontWeight: '700'},
});
