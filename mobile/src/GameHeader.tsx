import React, {useState} from 'react';
import {ActivityIndicator, type LayoutChangeEvent, ScrollView, StyleSheet, Text, View, useWindowDimensions} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {c, display, layout, size} from './design';
import type {PlayerView, PublicPlayer} from './game';
import {BoardIcon} from './GameIcon';
import {limits, marsComplete} from './turnGuide';
import {Tool} from './UI';
import {visiblePoints} from './standings';
import {Inventory, useRowFocus} from './Players';
import {Glass, GlassControl} from './Glass';
import {PressGuard, pressGuard, pressContact, pressStart, pressTime} from './turnDraft';
import {keepTouch} from './gameSwipes';
import type {StepBack} from './navigation';

type Props = {
  title: string; view: PlayerView; player: PublicPlayer; onBack: () => void; retry?: () => void; busy: boolean; updating?: boolean;
  stepBack?: StepBack;
  navigationKey?: string;
  lastStep?: PressGuard;
};

const gamesWidth = 58;

export function GameHeader({title, view, player, onBack, stepBack, navigationKey, lastStep, retry, busy, updating}: Props) {
  const {game, thisPlayer} = view;
  const [guard] = useState(() => lastStep ?? new PressGuard());
  const key = [navigationKey, stepBack?.label, stepBack?.path, busy, updating].join('/');

  // Releases from a previous step must never reach either of the new controls.
  const contact = React.useMemo<{live: boolean; start?: ReturnType<typeof pressContact>}>(() => ({live: false}), [key]);
  React.useLayoutEffect(() => {
    contact.live = !busy && !updating;
    return () => {contact.live = false;};
  }, [contact, busy, updating]);
  const {width, fontScale} = useWindowDimensions();
  const normal = useState<Record<string, number>>({});
  const delayed = useState<Record<string, number>>({});
  const [widths, measure] = retry ? delayed : normal;
  const stats = React.useRef<Record<string, React.ComponentRef<typeof View> | null>>({});
  const [content, setContent] = useState(0);
  const [retryContent, setRetryContent] = useState(0);
  const nested = stepBack && !updating;
  const viewport = Math.min(width, layout.maxWidth) - 2 * layout.gutter - layout.tap - layout.gap -
    (nested ? gamesWidth + layout.gap : 0);
  const {row, focus} = useRowFocus(viewport);
  const vp = visiblePoints(view, thisPlayer)?.total;
  const compact = width / fontScale < 411;
  const tight = width / fontScale < 330 || (compact && game.generation >= 10) || !!retry;
  const paddingHorizontal = tight ? 6 : compact ? 8 : 10;
  const keys = ['phase', 'tr', 'temperature', 'oxygen', 'oceans'];
  if (vp !== undefined) keys.push('vp');

  // Measure the groups without their gaps so a spacing change never feeds back into the next measurement.
  const room = viewport - 4 * paddingHorizontal - keys.reduce((sum, key) => sum + (widths[key] ?? 0), 0);
  const measured = keys.every(key => widths[key]);
  const gap = retry || !measured ? 4 : Math.max(4, Math.min(16, Math.floor(room / (keys.length - 1))));
  const pill = [s.line, {paddingHorizontal, gap}];
  const indicator = 14;
  const fits = measured && widths.retry + keys.length * gap <= room;
  const overflow = retry ? !fits : content > viewport + 1;
  const page = fits ? 0 : viewport - layout.gap - indicator;
  const end = retryContent - page;
  const twoPages = retry && page > 0 && end > 0 && end <= page && room >= viewport - page + (keys.length - 1) * gap;

  // If the two groups cannot fit together, reveal the whole pill on the next swipe.
  const separate = page > 0 && widths.retry + gap + widths.globals > page;
  // A new pack remounts the header. Read the natural sizes before its first frame.
  React.useLayoutEffect(() => {
    if (measured) return;
    const sizes: Record<string, number> = {};
    for (const key of retry ? [...keys, 'retry', 'globals'] : keys) {
      const width = stats.current[key]?.getBoundingClientRect?.().width;
      if (!width) return;
      sizes[key] = width;
    }
    measure(sizes);
  });
  const remember = (key: string) => ({
    ref: (node: React.ComponentRef<typeof View> | null) => {stats.current[key] = node;},
    onLayout: (event: LayoutChangeEvent) => {
      const width = event.nativeEvent.layout.width;
      measure(prev => prev[key] === width ? prev : {...prev, [key]: width});
    },
  });
  function stat(key: string, value: string, label: string, icon?: string, complete?: boolean) {
    return (
      <View testID={'game.' + key} accessible focusable tabIndex={0} onFocus={focus}
        accessibilityLabel={label + (complete ? ', complete' : '')} style={s.pair}
        {...remember(key)}>
        {icon && <BoardIcon name={icon} size={tight ? 12 : 15} />}
        <Text style={[s.value, key === 'vp' && {color: c.gold}]}>{value}</Text>
        {complete && <Ionicons accessible={false} name="checkmark-circle" color={c.mint} size={tight ? 10 : 12} />}
      </View>
    );
  }
  function track(key: keyof typeof limits, suffix: string, unit: string) {
    const value = game[key];
    const icon = key === 'oxygenLevel' ? 'oxygen' : key;
    if (!Number.isFinite(value)) return stat(icon, '?', icon + ' unavailable', icon);
    return stat(icon, value + suffix, value + unit, icon, value >= limits[key]);
  }
  const tr = thisPlayer.terraformRating;
  const identity = <>
    {stat('phase', (compact ? 'G' : 'Gen ') + game.generation, title + ', Generation ' + game.generation)}
    <View style={pill}>
      {stat('tr', tr + (compact ? '' : ' TR'), 'Your terraform rating ' + tr, 'tr')}
      {vp !== undefined && stat('vp', vp + ' VP', 'Your score, ' + vp + ' victory points')}
    </View>
  </>;
  return (
    <>
      <View style={s.toolbar} onTouchStart={keepTouch}>
        {updating ? <ActivityIndicator style={{width: layout.tap, height: layout.tap}} color={c.hot} accessibilityLabel="Updating game" />
          : <Tool key={'arrow/' + key} label={stepBack?.label ?? 'Back to games'} icon="chevron-back" disabled={busy}
            onPressIn={event => {contact.start = pressContact(event);}}
            onPress={event => {
              const time = pressTime(event);
              const blocked = guard.recent(pressStart(event, contact.start));
              contact.start = undefined;
              if (!contact.live || blocked) return;
              if (!stepBack) return onBack();
              guard.record(time);
              pressGuard.record(time, event.nativeEvent, 'action');
              stepBack.back();
            }} />}
        <ScrollView testID="game.stats" ref={row} horizontal scrollsToTop={false} key={retry ? 'delayed' : 'stats'}
          style={{flex: 1}} onContentSizeChange={retry ? setRetryContent : setContent}
          snapToOffsets={twoPages ? [0, end] : undefined} contentContainerStyle={[s.stats, {gap}]}>
          {!retry && identity}
          <View style={[s.stats, {gap}, retry && {minWidth: page, justifyContent: 'space-between'}]}>
            {retry && <GlassControl onPress={retry} disabled={busy} accessibilityRole="button" accessibilityLabel="Updates delayed. Retry"
              {...remember('retry')} style={[s.retry, {marginRight: separate ? Math.max(0, page - widths.retry) : 0}]}>
              <Text accessibilityLiveRegion="polite" style={{color:c.warning,fontSize:size.small}}>Updates delayed</Text>
              <Ionicons name="refresh" size={17} color={c.warning}/>
            </GlassControl>}
            <View style={[pill, marsComplete(game) && s.complete]} testID="game.globals"
              {...retry && remember('globals')}>
              {track('temperature', '°', ' degrees Celsius')}
              {track('oxygenLevel', '%', ' percent oxygen')}
              {track('oceans', '/' + limits.oceans, ' of ' + limits.oceans + ' oceans')}
            </View>
          </View>
          {!!retry && identity}
        </ScrollView>
        {overflow && <View testID="game.overflow" aria-hidden accessible={false}>
          <Ionicons name="swap-horizontal" color={c.muted} size={indicator} />
        </View>}
        {nested && <GlassControl key={'games/' + key} accessibilityRole="button" accessibilityLabel="Back to games"
          disabled={busy} onPress={() => {if (contact.live) onBack();}} style={s.games}>
          <Text style={s.value} numberOfLines={1} adjustsFontSizeToFit>Games</Text>
        </GlassControl>}
      </View>
      <Glass onTouchStart={keepTouch} testID="game.stock" style={s.stock}>
        <Inventory key={player.color} player={player} rival={player.color !== view.color} />
      </Glass>
    </>
  );
}

const s = StyleSheet.create({
  games: {width: gamesWidth, height: layout.tap, alignItems: 'center', justifyContent: 'center'},
  toolbar: {paddingHorizontal: layout.gutter, paddingVertical: 4, flexDirection: 'row', alignItems: 'center', gap: layout.gap},
  stats: {flexDirection: 'row', alignItems: 'center'},
  retry: {paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 4},
  line: {flexDirection: 'row', alignItems: 'center', backgroundColor: c.raised, paddingVertical: 6, borderRadius: 18},
  pair: {flexDirection: 'row', gap: 2, alignItems: 'center'},
  value: {...display, fontSize: size.small, fontVariant: ['tabular-nums']},
  complete: {backgroundColor: c.selected},
  stock: {marginHorizontal: layout.gutter, marginVertical: 6, paddingVertical: 6},
});
