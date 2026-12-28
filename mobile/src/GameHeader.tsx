import React, {useState} from 'react';
import {Text, View} from './Phone';
import {ActivityIndicator, Platform, type LayoutChangeEvent, ScrollView, StyleSheet, View as MeasuredRow, useWindowDimensions} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {c, display, layout, phoneScale, size} from './design';
import {boardKey, viewerSeat, type PlayerView, type PublicPlayer} from './game';
import {BoardIcon} from './GameIcon';
import {draftPrompt, limits} from './turnGuide';
import {Control, Tool} from './UI';
import {balances, stockLabel} from './inventory';
import {visiblePoints} from './standings';
import {Inventory, rowPages, seatScoresFit, Seats, StockDisclosure, useRowStops} from './Players';
import {guardNextPress, PressGuard, pressGuard, pressContact, pressStart, pressTime} from './turnDraft';
import {keepTouch} from './gameSwipes';
import type {StepBack} from './navigation';
import type {TimedFeedback} from './moveFeedback';

type Props = {
  title: string; view: PlayerView; player: PublicPlayer; select?: (seat: PublicPlayer) => void;
  onBack: () => void; retry?: () => void; busy: boolean; updating?: boolean;
  stepBack?: StepBack;
  draftRoster?: boolean;
  roster?: boolean;
  actionMenu?: boolean;
  onMars?: () => void;
  onStockLayout?: (bottom: number) => void;
  navigationKey?: string;
  lastStep?: PressGuard;
  changes?: Pick<TimedFeedback, 'resources' | 'expiresAt'>;
};

const gamesWidth = 58;

export function GameHeader({title, view, onMars, onStockLayout, select, draftRoster, roster, actionMenu, onBack, stepBack, navigationKey, lastStep, retry, busy, updating, changes}: Props) {
  const {game, thisPlayer} = view;
  const [guard] = useState(() => lastStep ?? new PressGuard());
  const table = React.useContext(StockDisclosure);
  const closeLabel = Platform.OS === 'web' && table?.open ? 'Close resource table' : undefined;
  const key = [table?.open, navigationKey, stepBack?.label, stepBack?.path, busy, updating].join('/');

  // Releases from a previous step must never reach either of the new controls.
  const contact = React.useMemo<{live: boolean; start?: ReturnType<typeof pressContact>}>(() => ({live: false}), [key]);
  React.useLayoutEffect(() => {
    contact.live = !busy && !updating;
    return () => {contact.live = false;};
  }, [contact, busy, updating]);
  const stock = viewerSeat(view) ? thisPlayer : undefined;
  const deltas = changes && changes.expiresAt > Date.now() ? changes.resources : undefined;
  const nested = stepBack && !updating;
  const {width, height, fontScale} = useWindowDimensions();
  const normal = useState<Record<string, number>>({});
  const delayed = useState<Record<string, number>>({});
  const [widths, measure] = retry ? delayed : normal;
  const stats = React.useRef<Record<string, React.ComponentRef<typeof View> | null>>({});
  const [content, setContent] = useState(0);
  const [retryContent, setRetryContent] = useState(0);
  const container = React.useRef<React.ComponentRef<typeof View>>(null);
  const scale = phoneScale(width);
  const own = stock && game.phase !== 'end' && game.gameOptions.showVP === 'yours' ? visiblePoints(view, thisPlayer) : undefined;
  const vp = own && Number.isFinite(own.total) ? own.total : '?';
  const seatWidth = (Math.min(width, layout.maxWidth) - 2 * layout.gutter) / Math.max(1, view.players.length);
  const drafting = draftRoster || !!draftPrompt(view);
  const crowded = !!own && !seatScoresFit(width, fontScale) && (roster || drafting || seatWidth < (52 + 9 * (String(thisPlayer.terraformRating).length + String(vp).length)) * fontScale);

  // A second score line would push the first action below the fold on short phones.
  const inlineScore = crowded && actionMenu && height / fontScale < 250;
  // The 44 pt targets extend beyond the visible Home, Back and Games edges.
  const gamesInset = nested && !retry ? Math.max(4, (gamesWidth - 39 * scale * fontScale) / 2) : 0;
  const leading = retry ? drafting || inlineScore ? 4 : layout.gutter : nested ? 0 : 4;
  const trailing = layout.gutter - gamesInset;
  const fullWidth = Math.min(width, layout.maxWidth) - leading - trailing - layout.tap - layout.gap;
  const expected = fullWidth - (nested ? gamesWidth + layout.gap : 0);
  const frame = React.useMemo(() => ({expected}), [expected]);
  const [available, setAvailable] = useState({frame, width: expected});
  const viewport = available.frame === frame ? available.width : expected;
  const tight = viewport / fontScale < 260 || !!retry;
  const compact = tight || crowded || drafting;
  const wide = viewport >= 276 * scale && !compact;
  const draftSize = [viewport, scale, fontScale, crowded, vp, game.generation, game.temperature, game.oxygenLevel, game.oceans].join('/');
  const [reduced, setReduced] = useState('');
  const draft = drafting && !tight && reduced !== draftSize;
  const valueStyle = [s.value, wide && s.large, draft && {fontSize: size.head}];
  const sizing = React.useMemo(() => ({tight, crowded, wide, draft, inlineScore, scale, fontScale, delayed: !!retry}),
    [tight, crowded, wide, draft, inlineScore, scale, fontScale, !!retry]);
  const currentSizing = React.useRef(sizing);
  const tracks = ['temperature', 'oxygen', 'oceans'];
  const score = crowded ? ['phase', 'ownScore'] : ['phase'];
  const keys = retry ? [...tracks, ...score] : [...score, ...tracks];

  // Measure the entire strip before reserving space for the overflow arrow.
  const room = viewport - keys.reduce((sum, key) => sum + (widths[key] ?? 0), 0);
  const measured = keys.every(key => widths[key]);

  const iconScale = scale * Math.min(1.6, Math.max(1, fontScale));

  // The narrow thermometer has transparent space on the left of its square.
  const trim = measured && !retry && room > 8 * (keys.length - 1) ? (draft ? 6 : tight ? 4 : 5) * iconScale : 0;
  const left = layout.gap + layout.tap / 2 - (nested ? 5 : 11) * scale;
  const right = nested ? layout.gap + gamesInset : 0;
  const spaces = keys.length - 1;
  const free = room + trim;
  const spacing = Math.min(free / spaces, nested ? (free + right) / (spaces + 1) : Infinity,
    (free + left + right) / (spaces + (nested ? 2 : 1)));
  const enlarged = fontScale > 2.5 || (fontScale > 1 && measured && room < spaces * (fontScale >= 1.5 ? 8 : 4));
  const minimumGap = crowded && !retry && enlarged ? 12 : 4;
  const gap = retry || !measured ? minimumGap : Math.max(minimumGap, Math.floor(spacing * 2) / 2);
  const paddingLeft = Math.max(0, gap - left);
  const retryGap = retry && drafting ? 12 : gap;
  const indicator = 14;
  const retryStats = widths.globals + gap + widths.phase + (crowded ? gap + widths.ownScore : 0);
  const fits = measured && widths.retry + retryGap + retryStats <= viewport;
  const overflow = retry ? !fits : measured ? free < spaces * gap : content > viewport;
  const page = overflow ? Math.max(0, viewport - layout.gap - indicator) : 0;

  // Keep the compact size for these values even after the smaller measurements fit.
  React.useLayoutEffect(() => {
    if (draft && measured && overflow && currentSizing.current === sizing) setReduced(draftSize);
  }, [draft, measured, overflow, sizing, draftSize, widths]);

  // Retry shares a page only with a complete set of tracks.
  const separate = page > 0 && widths.retry + retryGap + widths.globals > page;
  const end = retryContent - page;
  const together = retry && page > 0 && retryStats <= page;
  const paddingRight = together ? page - retryStats : 0;
  const pagedKeys = retry && !separate ? score : keys;
  const start = retry ? page + (separate ? retryGap : gap) : 0;
  const pages = together ? {
    widths, styles: {}, stops: end > 0 && end <= page + retryGap + 1 ? [0, end] : [],
    targets: Object.fromEntries(keys.map(key => [key, separate || score.includes(key) ? end : 0])),
  } : rowPages(pagedKeys, widths, page, gap, start, !retry && fontScale >= 1.5 ? left : 0);
  const {scroll, focus, blur, reset} = useRowStops(page || viewport, pages, retry ? retryContent : content);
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
      measure(prev => prev[key] === width ? prev : {...prev, [key]: width});
    },
  });
  function stat(key: string, value: string, label: string, target?: string, complete?: boolean) {
    return (
      <View testID={'game.' + key} accessible focusable tabIndex={0}
        accessibilityLabel={label + (complete ? ', complete' : '')} style={[s.pair, draft && {gap: 3}, pages?.styles[key]]}
        {...remember(key)}>
        {target && <BoardIcon name={key} size={(draft ? 18 : tight ? 12 : 15) * iconScale} />}
        <Text style={valueStyle}>{value}</Text>
        {target && <Text style={[s.target, wide && {fontSize: size.small}, draft && {fontSize: size.body},
          complete && {color: c.mint}]}>/{target}</Text>}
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
  const scoreRule = measured && gap < 8 && !pages?.styles.phase?.marginRight;
  const identity = <>
    {stat('phase', (compact ? 'G' : 'Gen ') + (generation ?? '?'), title + ', Generation ' + (generation ?? 'unavailable'))}
    {crowded && <View testID="game.ownScore" accessible focusable tabIndex={0}
      accessibilityLabel={'Your score, ' + (vp === '?' ? 'victory points unavailable' : vp + ' victory points')}
      style={[pages?.styles.ownScore, {alignItems: 'center', justifyContent: 'center'}, inlineScore && {flexDirection: 'row', gap: layout.gap}]} {...remember('ownScore')}>
      {scoreRule && <View testID="game.scoreRule" aria-hidden accessible={false} pointerEvents="none"
        style={[s.rule, {left: -(gap + s.rule.width) / 2}]} />}
      <Text style={valueStyle}>You</Text>
      <Text style={[valueStyle, {color: c.gold}]}>{vp} VP</Text>
    </View>}
  </>;
  // The stock can move without resizing when another tab adds or removes the seats.
  return (
    <View testID="game.header" onLayout={event => onStockLayout?.(event.nativeEvent.layout.height)}>
      <MeasuredRow aria-hidden={Platform.OS !== 'web' && table?.open} style={[s.toolbar, {paddingLeft: leading, paddingRight: trailing}, drafting && {paddingVertical: 0}]} onTouchStart={keepTouch}>
        {updating ? <ActivityIndicator style={{width: layout.tap, height: layout.tap}} color={c.hot} accessibilityLabel="Updating game" />
          : <Tool key={'arrow/' + key} label={closeLabel ?? stepBack?.label ?? 'Back to games'} icon={stepBack ? 'chevron-back' : 'home-outline'} disabled={busy}
            onPressIn={event => {contact.start = pressContact(event);}}
            onPress={event => {
              const time = pressTime(event);
              const blocked = guard.recent(pressStart(event, contact.start));
              contact.start = undefined;
              if (!contact.live || blocked) return;
              if (table?.open) return table.toggle();
              if (!stepBack) return onBack();
              guard.record(time);
              pressGuard.record(time, event.nativeEvent, 'action');
              stepBack.back();
            }} />}
        <MeasuredRow ref={container} style={s.viewport} onLayout={event => {
          const width = event.nativeEvent.layout.width;

          // Games can change width at the same screen size.
          if (currentSizing.current.fontScale !== fontScale) return;
          setAvailable(prev => prev.frame === frame && width > 0 && prev.width !== width ? {frame, width} : prev);
        }}>
          <ScrollView testID="game.stats" {...scroll} horizontal scrollsToTop={false} key={retry ? 'delayed' : 'stats'}
            style={{flex: 1}} onContentSizeChange={retry ? setRetryContent : setContent}
            contentContainerStyle={[s.stats, {gap, paddingLeft, paddingRight}]}>
            {!retry && identity}
            <MeasuredRow style={[s.stats, {gap: retryGap}, retry && {minWidth: page, justifyContent: 'space-between'}]}>
              {retry && <Control visit={table?.visit} onPress={table?.open ? table.toggle : retry} disabled={busy}
                accessibilityRole="button" accessibilityLabel={closeLabel ?? 'Updates delayed. Retry'}
                {...remember('retry')} style={[s.retry, {maxWidth: page || undefined, marginRight: separate ? Math.max(0, page - widths.retry) : 0}]}>
                <Text accessibilityLiveRegion="polite" style={{color: c.warning, fontSize: size.small, flexShrink: 1}}>Updates delayed</Text>
                <Ionicons name="refresh" size={17} color={c.warning}/>
              </Control>}
              <MeasuredRow style={[s.stats, {gap, minHeight: layout.tap, marginLeft: -trim}]} testID="game.globals"
                {...retry && remember('globals')}>
                {track('temperature', '°', ' degrees Celsius')}
                {track('oxygenLevel', '%', ' percent oxygen')}
                {track('oceans', '', ' oceans')}
                {onMars && <Control testID="game.scales" visit={table?.visit} accessibilityRole="button" accessibilityLabel={closeLabel ?? 'Show scales on Mars'}
                  onPress={table?.open ? table.toggle : guardNextPress(onMars)} style={StyleSheet.absoluteFill} />}
              </MeasuredRow>
            </MeasuredRow>
            {!!retry && identity}
          </ScrollView>
          {overflow && <View testID="game.overflow" aria-hidden accessible={false}>
            <Ionicons name="swap-horizontal" color={c.muted} size={indicator} allowFontScaling={false} />
          </View>}
          {table?.open && <Control accessible={false} tabIndex={Platform.OS === 'web' ? -1 : undefined} onPress={table.toggle} style={StyleSheet.absoluteFill} />}
        </MeasuredRow>
        {nested && <Control key={'games/' + key} accessibilityRole="button" accessibilityLabel={closeLabel ?? 'Back to games'}
          disabled={busy} onPress={() => {if (contact.live) (table?.open ? table.toggle : onBack)();}}
          style={[s.games, {maxWidth: Math.max(gamesWidth, width / 4)}]}>
          <Text style={s.value} numberOfLines={1} adjustsFontSizeToFit>Games</Text>
        </Control>}
      </MeasuredRow>
      {!draftRoster && !roster && <Seats view={view} player={stock} select={stock && select} crowded={crowded} />}
      {stock && <Control onTouchStart={keepTouch} testID="game.stock" accessibilityRole="button"
        accessibilityLabel={(table?.open ? 'Close' : 'Open') + ' resource table. Your resources'}
        accessibilityValue={{text: balances(stock).map(item => stockLabel(stock, item, deltas?.[item.key])).join('. ')}}
        accessibilityState={{expanded: !!table?.open}} visit={table?.visit}
        onPress={table && (event => guardNextPress(() => table.toggle(event))(event))}
        style={[s.stock, {paddingTop: 13 * scale, paddingBottom: 7 * scale}]}>
        <Inventory onColumns={table?.onColumns} key={boardKey(stock)} player={stock} rival={false} changes={changes} />
        {table && <View testID="game.disclosure" pointerEvents="none" aria-hidden style={s.disclosure}>
          <Ionicons name={table.open ? 'chevron-up' : 'chevron-down'} color={c.cyan} size={15} allowFontScaling={false} accessible={false} />
        </View>}
      </Control>}
    </View>
  );
}

const s = StyleSheet.create({
  games: {minWidth: gamesWidth, height: layout.tap, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center'},
  toolbar: {paddingVertical: 4, flexDirection: 'row', alignItems: 'center', gap: layout.gap},
  stats: {flexDirection: 'row', alignItems: 'center'},
  retry: {paddingHorizontal: Platform.OS === 'web' ? 3 : 8, flexDirection: 'row', alignItems: 'center', gap: 4},
  viewport: {flex: 1, flexDirection: 'row', alignItems: 'center', gap: layout.gap},
  pair: {flexDirection: 'row', gap: 2, alignItems: 'center'},
  rule: {position: 'absolute', width: 0.7, height: 32, maxHeight: '100%', backgroundColor: c.line},
  value: {...display, fontSize: size.small, fontVariant: ['tabular-nums']},
  large: {fontSize: size.body},
  target: {...display, fontSize: size.caption, color: c.muted, fontVariant: ['tabular-nums']},
  disclosure: {
    position: 'absolute', left: '50%', width: 24, marginLeft: -12, height: 14, bottom: -7,
    backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center',
  },
  stock: {zIndex: 1, marginHorizontal: layout.gutter, marginVertical: 6, borderColor: c.line, borderTopWidth: 1, borderBottomWidth: 1},
});
