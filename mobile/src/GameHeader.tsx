import React, {useRef, useState} from 'react';
import {ActivityIndicator, type LayoutChangeEvent, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {c, display, layout, size} from './design';
import type {PlayerView, PublicPlayer} from './game';
import {BoardIcon} from './GameIcon';
import {limits, marsComplete} from './turnGuide';
import {Tool} from './UI';
import {visiblePoints} from './standings';
import {Inventory} from './Players';
import {Glass} from './Glass';

type Props = {
  title: string; view: PlayerView; player: PublicPlayer; onBack: () => void; retry?: () => void; busy: boolean;
};

export function GameHeader({title, view, player, onBack, retry, busy}: Props) {
  const {game, thisPlayer} = view;
  const {width, height, fontScale} = useWindowDimensions();
  const row = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [widths, measure] = useState<Record<string, number>>({});
  const [content, setContent] = useState(0);
  const viewport = Math.min(width, layout.maxWidth) - 2 * layout.gutter - layout.tap - layout.gap - (busy ? 24 : 0);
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
  const overflow = content > viewport + 1;
  const indicator = 14;
  const fits = measured && widths.retry + keys.length * gap <= room;
  const page = fits ? 0 : viewport - layout.gap - indicator;

  // If the two groups cannot fit together, reveal the whole pill on the next swipe.
  const separate = page > 0 && widths.retry + gap + widths.globals > page;
  const remember = (key: string) => (event: LayoutChangeEvent) => {
    const width = event.nativeEvent.layout.width;
    measure(prev => prev[key] === width ? prev : {...prev, [key]: width});
  };
  const focus: React.ComponentProps<typeof View>['onFocus'] = event => {
    const node = row.current;
    const inner = node?.getInnerViewRef?.();
    if (!node || !inner || typeof event.currentTarget === 'number') return;
    event.currentTarget.measureLayout(inner, (x, _, w) => {
      node.scrollTo({x: Math.max(0, x - (viewport - w) / 2), animated: false});
    });
  };
  function stat(key: string, value: string, label: string, icon?: string, complete?: boolean) {
    return (
      <View testID={'game.' + key} accessible focusable tabIndex={0} onFocus={focus}
        accessibilityLabel={label + (complete ? ', complete' : '')} style={s.pair}
        onLayout={remember(key)}>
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
      <View style={s.toolbar}>
        <Tool label="Back to games" icon="chevron-back" onPress={onBack} disabled={busy} />
        <ScrollView testID="game.stats" ref={row} horizontal scrollsToTop={false} key={retry ? 'delayed' : 'stats'}
          style={{flex: 1}} onContentSizeChange={setContent} contentContainerStyle={[s.stats, {gap}]}>
          {!retry && identity}
          <View style={[s.stats, {gap}, retry && {minWidth: page, justifyContent: 'space-between'}]}>
            {retry && <Pressable onPress={retry} accessibilityRole="button" accessibilityLabel="Updates delayed. Retry"
              onLayout={remember('retry')} style={[s.retry, {marginRight: separate ? Math.max(0, page - widths.retry) : 0}]}>
              <Text accessibilityLiveRegion="polite" style={{color:c.warning,fontSize:size.small}}>Updates delayed</Text>
              <Ionicons name="refresh" size={17} color={c.warning}/>
            </Pressable>}
            <View style={[pill, marsComplete(game) && s.complete]} testID="game.globals"
              onLayout={retry ? remember('globals') : undefined}>
              {track('temperature', '°', ' degrees Celsius')}
              {track('oxygenLevel', '%', ' percent oxygen')}
              {track('oceans', '/' + limits.oceans, ' of ' + limits.oceans + ' oceans')}
            </View>
          </View>
          {!!retry && identity}
        </ScrollView>
        {overflow && <View testID="game.overflow" accessible={false}>
          <Ionicons name="swap-horizontal" color={c.muted} size={indicator} />
        </View>}
        {busy && <ActivityIndicator color={c.hot} size="small" accessibilityLabel="Updating game" />}
      </View>
      <Glass testID="game.stock" style={s.stock}>
        <ScrollView key={player.color} scrollsToTop={false} style={{maxHeight: height * 0.32}}>
          <Inventory player={player} rival={player.color !== view.color} />
        </ScrollView>
      </Glass>
    </>
  );
}

const s = StyleSheet.create({
  toolbar: {paddingHorizontal: layout.gutter, paddingVertical: 4, flexDirection: 'row', alignItems: 'center', gap: layout.gap},
  stats: {flexDirection: 'row', alignItems: 'center'},
  retry: {minHeight: layout.tap, flexDirection: 'row', alignItems: 'center', gap: 4},
  line: {flexDirection: 'row', alignItems: 'center', backgroundColor: c.raised, paddingVertical: 6, borderRadius: 18},
  pair: {flexDirection: 'row', gap: 2, alignItems: 'center'},
  value: {...display, fontSize: size.small, fontVariant: ['tabular-nums']},
  complete: {backgroundColor: c.selected},
  stock: {marginHorizontal: layout.gutter, marginVertical: 6, paddingVertical: 6},
});
