import React, {useState} from 'react';
import * as RN from 'react-native';
import {Text, View} from './Phone';
import {Platform, type LayoutChangeEvent, PixelRatio, ScrollView, StyleSheet, View as MeasuredRow, type ViewStyle, useWindowDimensions} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {c, display, layout, phoneScale, size} from './design';
import {boardKey, viewerSeat, type PlayerView, type PublicPlayer} from './game';
import {BoardIcon} from './GameIcon';
import {draftPrompt, limits} from './turnGuide';
import {Control, type Off, Tool} from './UI';
import {balances, stockLabel} from './inventory';
import {Inventory, rowPages, Seats, useStockDisclosure, stripSpacing, useRowStops} from './Players';
import {guardNextPress, PressGuard, pressGuard, pressContact, pressStart, pressTime} from './turnDraft';
import {keepTouch} from './gameSwipes';
import type {StepBack} from './navigation';
import {same} from './same';
import {offstage} from './StockTable';
import type {TimedFeedback} from './moveFeedback';

type Props = {
  title: string; view: PlayerView; player: PublicPlayer; select?: (seat: PublicPlayer) => void;
  onBack: () => void; retry?: () => void; busy: Off; updating?: Off;

  // True while a sheet above the header has its own way out. Nothing else stops a player from leaving the game.
  sheet?: boolean;
  stepBack?: StepBack;
  draftRoster?: boolean;
  roster?: boolean;
  actionMenu?: boolean;
  // Keeps its place and sizes out of sight, so it returns without being laid out again.
  hidden?: boolean;
  onMars?: () => void;
  // The height of the header, and how much of it is empty below the resource line.
  onStockLayout?: (bottom: number, spare: number) => void;
  navigationKey?: string;
  lastStep?: PressGuard;
  changes?: Pick<TimedFeedback, 'resources' | 'expiresAt'>;
};

const gamesWidth = 58;
const barTop = 4;

// The circle that turns around Home or Back during a check. The phone's own spinner has no room for a symbol inside.
function CheckRing({size, left}: {size: number; left: number}) {
  const [turn] = useState(() => typeof RN.Animated?.loop === 'function' ? new RN.Animated.Value(0) : undefined);
  React.useEffect(() => {
    if (!turn) return;
    const spin = RN.Animated.loop(RN.Animated.timing(turn, {toValue: 1, duration: 900, easing: RN.Easing.linear,
      useNativeDriver: Platform.OS !== 'web', isInteraction: false}));
    spin.start();
    return () => spin.stop();
  }, [turn]);
  const Ring = turn ? RN.Animated.View : View;
  return <Ring accessible accessibilityRole="progressbar" accessibilityLabel="Updating game" style={[s.ring, {
    width: size, height: size, left: left + (layout.tap - size) / 2, top: barTop + (layout.tap - size) / 2,
    transform: turn && [{rotate: turn.interpolate({inputRange: [0, 1], outputRange: ['0deg', '360deg']})}],
  }]} />;
}

export const GameHeader = React.memo(function GameHeader({hidden, title, view, onMars, onStockLayout, select, draftRoster, roster, actionMenu, onBack, stepBack, navigationKey, lastStep, retry, busy, updating, sheet, changes}: Props) {
  const {game, thisPlayer} = view;
  const [guard] = useState(() => lastStep ?? new PressGuard());
  const table = useStockDisclosure();
  const closeLabel = Platform.OS === 'web' && table?.open ? 'Close resource table' : undefined;
  const key = [table?.open, navigationKey, stepBack?.label, stepBack?.path, sheet].join('/');

  // Releases from a previous step must never reach either of the new controls.
  const contact = React.useMemo<{live: boolean; steps?: boolean; start?: ReturnType<typeof pressContact>}>(() => ({live: false}), [key]);
  React.useLayoutEffect(() => {
    contact.live = !sheet;
    contact.steps = !busy && !updating;
    return () => {contact.live = false;};
  }, [contact, busy, updating, sheet]);
  const stock = viewerSeat(view) ? thisPlayer : undefined;
  const deltas = changes && changes.expiresAt > Date.now() ? changes.resources : undefined;
  const nested = !!stepBack;
  const {width, height, fontScale} = useWindowDimensions();
  const normal = useState<Record<string, number>>({});
  const delayed = useState<Record<string, number>>({});
  const [widths, measure] = retry ? delayed : normal;
  const stats = React.useRef<Record<string, React.ComponentRef<typeof View> | null>>({});
  const [content, setContent] = useState(0);
  const [retryContent, setRetryContent] = useState(0);
  const container = React.useRef<React.ComponentRef<typeof View>>(null);
  const scale = phoneScale(width);
  const {inset: strip, reserve} = stripSpacing(width, fontScale);
  const seats = !draftRoster && !roster;
  const lift = seats ? -reserve : 0;
  const below = roster ? 0 : layout.small;

  // The resource line's tap area can reach past the line drawn under it.
  const drawn = React.useRef({header: 0, lines: 0}).current;
  const place = (next: Partial<typeof drawn>) => {
    Object.assign(drawn, next);
    const line = lift + drawn.lines;
    onStockLayout?.(drawn.header, drawn.lines && Math.max(layout.tap, line + below) - line);
  };
  const drafting = draftRoster || !!draftPrompt(view);
  // The 44 pt targets extend beyond the visible Home, Back and Games edges.
  const gamesInset = nested && !retry ? Math.max(4, (gamesWidth - 39 * scale * fontScale) / 2) : 0;
  const total = game.phase !== 'end' && game.gameOptions.showVP === 'yours' ? stock?.victoryPointsBreakdown?.total : undefined;
  const vp = Number.isFinite(total) ? total : undefined;
  const largeScore = vp !== undefined && fontScale > 1.5 && !retry;
  const leading = retry ? drafting || (actionMenu && height / fontScale < 250) ? 4 : layout.gutter : nested ? 0 : 4;
  const trailing = layout.gutter - gamesInset;
  const edgeGap = !retry && (nested ? Platform.OS === 'web' && fontScale > 1.5 : largeScore) ? 0 : layout.gap;
  const fullWidth = Math.min(width, layout.maxWidth) - leading - trailing - layout.tap - edgeGap;
  const expected = fullWidth - (nested ? gamesWidth + edgeGap : 0);
  const frame = React.useMemo(() => ({expected}), [expected]);
  const [available, setAvailable] = useState({frame, width: expected});
  const viewport = available.frame === frame ? available.width : expected;
  const tight = viewport / fontScale < 260 || !!retry;
  const fullSize = [viewport, scale, fontScale, vp, game.generation, game.temperature, game.oxygenLevel, game.oceans].join('/');
  const [reduced, setReduced] = useState('');
  const shrunk = reduced === fullSize;
  const compact = tight || drafting || shrunk || (vp !== undefined && game.generation >= 10);
  const wide = viewport >= 276 * scale && !tight && !drafting && !shrunk;
  const draft = drafting && !tight && !shrunk;
  const valueStyle = [s.value, wide && s.large, draft && {fontSize: size.head}];
  const sizing = React.useMemo(() => ({tight, wide, draft, vp, scale, fontScale, delayed: !!retry}),
    [tight, wide, draft, vp, scale, fontScale, !!retry]);
  const currentSizing = React.useRef(sizing);
  const tracks = ['temperature', 'oxygen', 'oceans'];
  const details = vp === undefined ? ['phase'] : ['phase', 'ownScore'];
  const keys = retry ? [...tracks, ...details] : [...details, ...tracks];

  // Measure the entire strip before reserving space for the overflow arrow.
  const room = viewport - keys.reduce((sum, key) => sum + (widths[key] ?? 0), 0);
  const measured = keys.every(key => widths[key]);

  const iconScale = scale * Math.min(1.6, Math.max(1, fontScale));

  // The narrow thermometer has transparent space on the left of its square.
  const inset = (draft ? 6 : tight ? 4 : 5) * iconScale;
  const trim = measured && !retry && room > (largeScore ? inset : 8) * (keys.length - 1) ? inset : 0;
  const left = edgeGap + layout.tap / 2 - (nested ? 5 : 11) * scale;
  const right = nested ? edgeGap + gamesInset : 0;
  const spaces = keys.length - 1;
  const free = room + trim;
  const shared = (free + left + right) / (spaces + (nested ? 2 : 1));
  const spacing = nested ? shared : Math.min(free / spaces, shared);
  const enlarged = fontScale > 2.5 || (fontScale > 1 && measured && (nested ? shared < 6 : room < spaces * 4));
  const minimumGap = !retry && enlarged ? 12 : 4;
  const gap = retry || !measured ? minimumGap : Math.max(minimumGap, Math.floor(spacing * 2) / 2);
  const retryGap = retry && drafting ? 12 : gap;
  const indicator = 14;
  const retryStats = widths.globals + gap + widths.phase + (vp === undefined ? 0 : gap + widths.ownScore);
  const fits = measured && widths.retry + retryGap + retryStats <= viewport;
  const overflow = retry ? !fits : measured ? gap > spacing : content > viewport;
  const paddingLeft = overflow ? 0 : Math.max(0, gap - left);

  // Back and Games are narrower than their tap areas. The values may start under those edges to keep every gap equal.
  const under = nested && measured && !retry && !overflow ?
    {marginLeft: Math.min(0, gap - left), marginRight: Math.min(0, gap - right)} : undefined;
  const page = overflow ? Math.max(0, viewport - layout.gap - indicator) : 0;

  // Keep the compact size for these values even after the smaller measurements fit.
  React.useLayoutEffect(() => {
    if ((draft || wide) && measured && overflow && currentSizing.current === sizing) setReduced(fullSize);
  }, [draft, wide, measured, overflow, sizing, fullSize, widths]);

  // Retry shares a page only with a complete set of tracks.
  const separate = page > 0 && widths.retry + retryGap + widths.globals > page;
  const end = retryContent - page;
  const together = retry && page > 0 && retryStats <= page;
  const paddingRight = together ? page - retryStats : 0;
  const pagedKeys = retry && !separate ? details : keys;
  const start = retry ? page + (separate ? retryGap : gap) : 0;
  const pages = together ? {
    widths, styles: {}, stops: end > 0 && end <= page + retryGap + 1 ? [0, end] : [],
    targets: Object.fromEntries(keys.map(key => [key, separate || details.includes(key) ? end : 0])),
  } : rowPages(pagedKeys, widths, page, gap, start, !retry && (nested || fontScale >= 1.5) ? left : 0);
  const {scroll, focus, blur, reset} = useRowStops(page || viewport, pages, retry ? retryContent : content);
  const webStops = Platform.OS === 'web' ? scroll.snapToOffsets : undefined;
  React.useLayoutEffect(() => reset, [!!retry]);

  // A new pack remounts the header. Read the natural sizes before its first frame.
  React.useLayoutEffect(() => {
    const space = container.current?.getBoundingClientRect?.().width;
    const width = space || frame.expected;
    setAvailable(prev => prev.frame === frame && prev.width === width ? prev : {frame, width});
  }, [frame]);
  React.useLayoutEffect(() => {
    currentSizing.current = sizing;
    const sizes: Record<string, number> = {};
    for (const key of retry ? [...keys, 'retry', 'globals'] : keys) {
      const width = stats.current[key]?.getBoundingClientRect?.().width;
      if (!width) return;
      sizes[key] = width;
    }
    measure(sizes);
  }, [sizing]);
  const remember = (key: string) => ({
    ref: (node: React.ComponentRef<typeof View> | null) => {stats.current[key] = node;},
    ...key !== 'globals' && {
      onFocus: () => focus(key, stats.current[key]),
      onBlur: blur,
    },
    onLayout: (event: LayoutChangeEvent) => {
      if (currentSizing.current !== sizing) return;
      const width = event.nativeEvent.layout.width;

      // Native layout rounds both edges to the pixel grid, so moving a stat can change its width by one pixel.
      // Storing that change would move the stats again, and the row could alternate between two gaps forever.
      const pixel = 1 / PixelRatio.get() + 0.01;
      measure(prev => Math.abs(prev[key] - width) <= pixel ? prev : {...prev, [key]: width});
    },
  });
  function stat(key: string, value: string, label: string, target?: string, complete?: boolean) {
    return (
      <View testID={'game.' + key} accessible focusable tabIndex={0}
        accessibilityLabel={label + (complete ? ', complete' : '')}
        style={[s.pair, draft && {gap: 3}, largeScore && tight && {gap: 1}, pages?.styles[key]]}
        {...remember(key)}>
        {target && <BoardIcon name={key} size={(draft ? 18 : tight ? 12 : 15) * iconScale} />}
        <Text style={key === 'ownScore' ? [valueStyle, {color: c.gold}] : valueStyle}>{value}</Text>
        {target && <Text style={[s.target, wide && {fontSize: size.small}, draft && {fontSize: size.body},
          largeScore && tight && {fontSize: size.compact}, complete && {color: c.mint}]}>/{target}</Text>}
        {complete && <Ionicons accessible={false} name="checkmark-circle" color={c.mint} size={(draft ? 15 : tight ? 10 : 12) * iconScale} />}
      </View>
    );
  }
  function track(key: keyof typeof limits, suffix: string, unit: string) {
    const value = game[key];
    const icon = key === 'oxygenLevel' ? 'oxygen' : key;
    const target = limits[key];
    const known = Number.isFinite(value);
    const label = known ? (key === 'oceans' ? value + ' of ' + target + unit : value + unit + ', target ' + target + unit) :
      icon + ' unavailable, target ' + target + unit;
    return stat(icon, known ? value + suffix : '?', label, target + suffix, known && value >= target);
  }
  const generation = Number.isFinite(game.generation) ? game.generation : undefined;
  const identity = <>
    {stat('phase', (compact ? 'G' : 'Gen ') + (generation ?? '?'), title + ', Generation ' + (generation ?? 'unavailable'))}
    {vp !== undefined && stat('ownScore', vp + ' VP', 'Your score, ' + vp + ' victory points')}
  </>;

  // The stock can move without resizing when another tab adds or removes the seats.
  // On Players the chevron overlaps the switcher or open table and needs to receive taps above both.
  // It is in front on every tab, because iOS takes the whole screen apart to change the order.
  return (
    <View testID="game.header" collapsable={false} pointerEvents={hidden ? 'none' : 'auto'} aria-hidden={hidden}
      style={[{zIndex: 1}, hidden && [{position: 'absolute', left: 0, right: 0}, offstage]]} onLayout={event => place({header: event.nativeEvent.layout.height})}>
      <MeasuredRow collapsable={false} aria-hidden={Platform.OS !== 'web' && table?.open} style={[s.toolbar, {gap: edgeGap, paddingLeft: leading, paddingRight: trailing,
        paddingTop: barTop, paddingBottom: Math.max(0, strip + 11 * scale - layout.tap / 2)}]} onTouchStart={keepTouch}>
        <Tool key={'arrow/' + key} label={closeLabel ?? stepBack?.label ?? 'Back to games'} icon={stepBack ? 'chevron-back' : 'home-outline'} disabled={sheet || nested && !table?.open && (busy || updating)} style={{zIndex: 1}}
          onPressIn={event => {contact.start = pressContact(event);}}
          onPress={event => {
            const time = pressTime(event);
            const blocked = guard.recent(pressStart(event, contact.start));
            contact.start = undefined;
            if (!contact.live || blocked) return;
            if (table?.open) return table.toggle();
            if (!stepBack) return onBack();
            if (!contact.steps) return;
            guard.record(time);
            pressGuard.record(time, event.nativeEvent, 'action');
            stepBack.back();
          }} />
        {updating === true && <CheckRing size={Math.min(layout.tap, 36 * scale)} left={leading} />}
        <MeasuredRow ref={container} style={s.viewport} onLayout={event => {
          const width = event.nativeEvent.layout.width;

          // Games can change width at the same screen size.
          if (currentSizing.current.fontScale !== fontScale) return;
          setAvailable(prev => prev.frame === frame && width > 0 && prev.width !== width ? {frame, width} : prev);
        }}>
          <ScrollView testID="game.stats" {...scroll} horizontal scrollsToTop={false} key={retry ? 'delayed' : 'stats'}
            style={[{flex: 1}, under, webStops && {scrollSnapType: 'x mandatory'} as ViewStyle]} onContentSizeChange={retry ? setRetryContent : setContent}
            contentContainerStyle={[s.stats, {gap, paddingLeft, paddingRight}]}>
            {!retry && identity}
            <MeasuredRow style={[s.stats, {gap: retryGap}, retry && {minWidth: page, justifyContent: 'space-between'}]}>
              {retry && <Control visit={table?.unchanged} onPress={table?.open ? table.toggle : retry} disabled={busy}
                accessibilityRole="button" accessibilityLabel={closeLabel ?? 'Updates delayed. Retry'}
                {...remember('retry')} style={[s.retry, {maxWidth: page || undefined, marginRight: separate ? Math.max(0, page - widths.retry) : 0}]}>
                <Text accessibilityLiveRegion="polite" style={{color: c.warning, fontSize: size.small, flexShrink: 1}}>Updates delayed</Text>
                <Ionicons name="refresh" size={17} color={c.warning}/>
              </Control>}
              <MeasuredRow style={[s.stats, {gap, minHeight: layout.tap, marginLeft: page ? 0 : -trim}]} testID="game.globals"
                {...retry && remember('globals')}>
                {track('temperature', '°', ' degrees Celsius')}
                {track('oxygenLevel', '%', ' percent oxygen')}
                {track('oceans', '', ' oceans')}
                {onMars && <Control testID="game.scales" visit={table?.unchanged} accessibilityRole="button" accessibilityLabel={closeLabel ?? 'Show scales on Mars'}
                  onPress={table?.open ? table.toggle : guardNextPress(onMars)} style={StyleSheet.absoluteFill} />}
              </MeasuredRow>
            </MeasuredRow>
            {!!retry && identity}
            {webStops?.map(left => <MeasuredRow key={left} aria-hidden pointerEvents="none"
              style={{position: 'absolute', left, width: 1, height: 1, scrollSnapAlign: 'start'} as ViewStyle} />)}
          </ScrollView>
          {overflow && <View testID="game.overflow" aria-hidden accessible={false}
            style={largeScore && nested && !edgeGap && {marginLeft: -4, marginRight: 4}}>
            <Ionicons name="swap-horizontal" color={c.muted} size={indicator} allowFontScaling={false} />
          </View>}
          {table?.open && <Control accessible={false} tabIndex={Platform.OS === 'web' ? -1 : undefined} onPress={table.toggle} style={StyleSheet.absoluteFill} />}
        </MeasuredRow>
        {nested && <Control key={'games/' + key} accessibilityRole="button" accessibilityLabel={closeLabel ?? 'Back to games'}
          disabled={sheet} onPress={event => {
            if (!contact.live) return;
            if (table?.open) return table.toggle();

            // A second tap would land on Settings.
            pressGuard.record(pressTime(event), event.nativeEvent);
            onBack();
          }}
          style={[s.games, {maxWidth: Math.max(gamesWidth, width / 4)}]}>
          <Text style={s.value} numberOfLines={1} adjustsFontSizeToFit>Games</Text>
        </Control>}
      </MeasuredRow>
      {seats && <Seats view={view} player={stock} select={stock && select} />}
      {stock && <Control onTouchStart={keepTouch} testID="game.stock" accessibilityRole="button" focusOffset={0}
        accessibilityLabel={(table?.open ? 'Close' : 'Open') + ' resource table. Your resources'}
        accessibilityValue={{text: balances(stock).map(item => stockLabel(stock, item, deltas?.[item.key])).join('. ')}}
        accessibilityState={{expanded: !!table?.open}} visit={table?.visit}
        onPress={table?.toggle}
        style={s.stock}>
        <View testID="game.stockLines" pointerEvents="box-none" onLayout={event => place({lines: event.nativeEvent.layout.height})}
          style={[s.lines, {marginTop: lift, marginBottom: below,
          paddingVertical: strip}]}>
          <Inventory onColumns={table?.onColumns} key={boardKey(stock)} player={stock} rival={false} changes={changes} />
          {table && <View style={s.cut} />}
          {table && <View testID="game.disclosure" pointerEvents={roster ? 'box-none' : 'none'} aria-hidden style={[s.disclosure, roster && {backgroundColor: c.bg}]}>
            <Ionicons name={table.open ? 'chevron-up' : 'chevron-down'} color={c.cyan} size={15} allowFontScaling={false} accessible={false} />
          </View>}
        </View>
      </Control>}
    </View>
  );
}, same);

const s = StyleSheet.create({
  ring: {position: 'absolute', borderWidth: 2, borderRadius: 99, borderColor: c.hot + '33', borderTopColor: c.hot, pointerEvents: 'none'},
  games: {minWidth: gamesWidth, height: layout.tap, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center'},
  toolbar: {flexDirection: 'row', alignItems: 'center'},
  stats: {flexDirection: 'row', alignItems: 'center'},
  retry: {paddingHorizontal: Platform.OS === 'web' ? 3 : 8, flexDirection: 'row', alignItems: 'center', gap: 4},
  viewport: {flex: 1, flexDirection: 'row', alignItems: 'center', gap: layout.gap},
  pair: {flexDirection: 'row', gap: 2, alignItems: 'center'},
  value: {...display, fontSize: size.small, fontVariant: ['tabular-nums']},
  large: {fontSize: size.body},
  target: {...display, fontSize: size.caption, color: c.muted, fontVariant: ['tabular-nums']},
  disclosure: {
    position: 'absolute', left: '50%', width: 24, marginLeft: -12, height: 14, bottom: -7,
    alignItems: 'center', justifyContent: 'center',
  },

  // Cuts the rule for the chevron without covering the changes a move shows just below it.
  cut: {position: 'absolute', left: '50%', width: 24, marginLeft: -12, height: 4, bottom: -2, backgroundColor: c.bg},
  stock: {zIndex: 1, marginHorizontal: layout.gutter},
  lines: {borderColor: c.line, borderTopWidth: 1, borderBottomWidth: 1},
});
