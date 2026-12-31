import React, {useRef, useState} from 'react';
import * as RN from 'react-native';
import type {ViewStyle} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {LinearGradient} from 'expo-linear-gradient';
import {c, layout, phoneScale, size} from './design';
import {GameSwipes, keepTouch} from './gameSwipes';
import {preference} from './navigation';
import {Text, View} from './Phone';
import {stockInert} from './StockTable';
import {Control} from './UI';

const {AccessibilityInfo, Platform, StyleSheet, useWindowDimensions} = RN;

export const tabs = [
  [0, 'Turn', 'flash'],
  [1, 'Mars', 'planet-outline'],
  [2, 'Cards', 'albums-outline'],
  [4, 'Players', 'people-outline'],
  [3, 'History', 'time-outline'],
] as const;

// Space between the bar and its selection on every side, so both curves share a center.
const inset = 4;
const spring = {stiffness: 420, damping: 34, mass: 1, useNativeDriver: true};

function useTabMotion(index: number, step: number) {
  const swipes = React.useContext(GameSwipes);
  const [motion, setMotion] = useState(false);
  React.useEffect(() => {
    const api = RN.Animated;
    if (!api?.View || typeof api.Value !== 'function' || typeof api.spring !== 'function' ||
        typeof api.Value.prototype?.interpolate !== 'function') return;
    return preference('reduceMotionChanged', AccessibilityInfo?.isReduceMotionEnabled, value => setMotion(value === false));
  }, []);
  const x = index * step;
  const values = React.useMemo(() => motion && step > 0 ? {
    position: new RN.Animated.Value(0),

    // Closes the gap between the selected tab and a finger that lands on another one.
    catchUp: new RN.Animated.Value(0),
    held: new RN.Animated.Value(0),
  } : undefined, [motion, step]);
  const target = useRef<{values: typeof values; x: number}>(undefined);
  React.useLayoutEffect(() => {
    if (!values) return;
    const {position, catchUp, held} = values;
    let slide: RN.Animated.CompositeAnimation | undefined;
    let drag: {from?: number; distance: number; last?: number} | undefined;
    let sliding = false;
    const settle = () => {
      const next = RN.Animated.spring(position, {...spring, toValue: x});
      slide = next;
      next.start(() => {
        if (slide === next) slide = undefined;
      });
    };
    const release = () => {
      if (!sliding) return;
      sliding = false;
      RN.Animated.spring(held, {...spring, toValue: 0}).start();
    };
    const follow = () => {
      if (drag?.from === undefined) return;
      const left = Math.min(drag.from, Math.max(0, x - step));
      const right = Math.max(drag.from, Math.min((tabs.length - 1) * step, x + step));
      const next = Math.max(left, Math.min(right, drag.from + drag.distance));
      if (next === (drag.last ?? drag.from)) return;
      drag.last = next;
      position.setValue(next);
    };
    if (target.current?.values !== values) position.setValue(x);
    else if (target.current.x !== x) settle();
    target.current = {values, x};
    if (swipes) swipes.motion = {
      move(distance) {
        if (drag) {
          drag.distance = distance;
        } else {
          const running = slide;
          running?.stop();
          slide = undefined;
          if (running && typeof position.stopAnimation === 'function') {
            const pending = {distance};
            drag = pending;

            // A native frame can arrive after release or during a different drag.
            position.stopAnimation(from => {
              if (drag !== pending) return;
              drag.from = from;
              follow();
            });
            return;
          }
          drag = {from: x, distance};
        }
        follow();
      },
      follow(finger) {
        if (!sliding) {
          sliding = true;
          slide?.stop();
          slide = undefined;
          catchUp.setValue(x - finger);
          RN.Animated.spring(catchUp, {...spring, toValue: 0}).start();
          RN.Animated.spring(held, {...spring, toValue: 1}).start();
        }
        position.setValue(finger);
      },
      finish(changing) {
        if (!drag && !sliding) return;
        drag = undefined;
        release();
        if (!changing) settle();
      },
      snap() {
        if (sliding) {
          sliding = false;
          catchUp.setValue(0);
          held.setValue(0);
        } else if (!drag && !slide) return;
        drag = undefined;
        slide?.stop();
        slide = undefined;
        position.setValue(x);
      },
    };
    return () => {
      drag = undefined;
      release();
      slide?.stop();
      if (swipes) swipes.motion = undefined;
    };
  }, [values, x, step, swipes]);
  return React.useMemo(() => {
    const position = values?.position;
    const between = (most: number) => position?.interpolate({
      inputRange: Array.from({length: 2 * tabs.length - 1}, (_, i) => i * step / 2),
      outputRange: Array.from({length: 2 * tabs.length - 1}, (_, i) => i % 2 ? most : 1), extrapolate: 'clamp',
    }) ?? 1;
    const grow = (most: number) => values?.held.interpolate({inputRange: [0, 1], outputRange: [1, most], extrapolate: 'clamp'}) ?? 1;
    return {
      lift: tabs.map((_, i) => position?.interpolate({
        inputRange: [(i - 1) * step, (i - 0.25) * step, i * step, (i + 0.25) * step, (i + 1) * step],
        outputRange: [0, -2, 0, -2, 0], extrapolate: 'clamp',
      }) ?? 0),
      bar: [{scale: grow(1.02)}],

      // The selection stretches between tabs and swells past the bar under a finger.
      pill: [{translateX: position ?? x}, ...(values ? [{translateX: values.catchUp}] : []),
        {scaleX: between(1.12)}, {scaleY: between(0.94)}, {scale: grow(1.16)}],
    };
  }, [values, step, values ? 0 : x]);
}

// Dims content as it scrolls beneath the floating tabs.
export function TabFade({height}: {height: number}) {
  return <LinearGradient testID="game.fade" pointerEvents="none" colors={[c.bg + '00', c.bg + 'e6']} locations={[0, 0.6]}
    style={{position: 'absolute', left: 0, right: 0, bottom: 0, height}} />;
}

function useSolid() {
  const [solid, setSolid] = useState(false);
  React.useEffect(() => preference('reduceTransparencyChanged', AccessibilityInfo?.isReduceTransparencyEnabled, setSolid), []);
  return solid;
}

export function TabBar({tab, bottom, height, visit, hidden, inert, busy, pending, onHeight, onPress}: {
  tab: number; bottom: number; height: number; visit: {live: boolean};
  hidden: boolean; inert: boolean; busy: boolean;
  // True when a decision has arrived since Turn was last open.
  pending: boolean;
  onHeight: (height: number) => void; onPress: (tab: number) => void;
}) {
  const swipes = React.useContext(GameSwipes);
  const {width, fontScale} = useWindowDimensions();
  const [measured, setMeasured] = useState(0);
  const [hovered, setHovered] = useState<number>();
  React.useLayoutEffect(() => {
    if (!swipes) return;
    swipes.hover = setHovered;
    return () => {swipes.hover = undefined;};
  }, [swipes]);
  const index = tabs.findIndex(([id]) => id === tab);
  const motion = useTabMotion(index, hidden ? 0 : measured);
  const solid = useSolid();
  const Moving = RN.Animated?.View ?? View;
  const step = measured || (Math.min(width, layout.maxWidth) - 2 * (layout.gutter + inset)) / tabs.length;
  const room = step - 16;

  // Web ignores adjustsFontSizeToFit. Let the wider of Players and History size the row.
  const [playersWidth, setPlayersWidth] = useState(0);
  const [historyWidth, setHistoryWidth] = useState(0);
  const labelWidth = Math.max(playersWidth, historyWidth);
  const fit = labelWidth > room ? {transform: [{scale: room / labelWidth}]} : undefined;

  const caption = Math.min(size.small * fontScale, size.body, room / (3.6 * phoneScale(width)));
  return <Moving ref={stockInert(inert)} testID="game.tabs" pointerEvents={hidden ? 'none' : 'auto'} aria-hidden={hidden || inert}
    style={[s.bar, solid ? s.solid : s.glass, {bottom, transform: motion.bar}, hidden && {opacity: 0}]} onLayout={event => {
      const {width, height} = event.nativeEvent.layout;
      swipes?.interrupt();
      setMeasured((width - 2 * inset) / tabs.length);
      onHeight(height);
    }} onTouchStart={swipes && (event => {
      keepTouch(event);
      swipes.begin(event, swipes.page, undefined, {left: layout.gutter + inset, step});
    })}>
    <Moving testID="game.pill" pointerEvents="none" aria-hidden
      style={[s.pill, {width: step, transform: hidden ? [{translateX: index * step}] : motion.pill}]} />
    {tabs.map(([i, name, icon], index) => {
      const selected = !hidden && tab === i;
      const disabled = hidden || (i === 3 && busy);
      const color = !hidden && (hovered === undefined ? selected : hovered === index) ? c.cyan : c.muted;
      const waiting = i === 0 && pending;
      return <Control key={name} testID={`tab.${i}`} accessibilityRole="tab" visit={visit}
        accessibilityLabel={waiting ? 'Your turn' : name}
        accessibilityState={{selected}} disabled={disabled}
        onPress={() => onPress(i)}
        style={[s.tab, {minHeight: height}, disabled && {opacity: 0.55}]}>
        <Moving pointerEvents="none" style={[s.content, {transform: [{translateY: motion.lift[index]}]}]}>
          <Ionicons name={icon} size={24} color={color} />
          <Text numberOfLines={1} adjustsFontSizeToFit allowFontScaling={false}
            onLayout={Platform.OS === 'web' && (i === 4 || i === 3) ? event => {
              const update = i === 4 ? setPlayersWidth : setHistoryWidth;
              update(event.nativeEvent.layout.width);
            } : undefined}
            style={[{color, fontSize: caption, fontWeight: '600'}, fit]}>{name}</Text>
          {waiting && <View style={s.pending} />}
        </Moving>
      </Control>;
    })}
  </Moving>;
}

const s = StyleSheet.create({
  bar: {position: 'absolute', left: layout.gutter, right: layout.gutter, flexDirection: 'row', paddingHorizontal: inset,
    borderRadius: 50, boxShadow: c.glassRim + ', ' + c.glassShadow},
  solid: {backgroundColor: c.panel},

  // iOS and Android cannot blur what is behind a view here, so their bar lets less of it through.
  glass: Platform.OS === 'web' ? {backgroundColor: c.blurredGlass, backdropFilter: 'blur(20px) saturate(180%)'} as ViewStyle :
    {backgroundColor: c.glass},
  pill: {position: 'absolute', top: inset, bottom: inset, left: inset, borderRadius: 50, backgroundColor: c.lens, boxShadow: c.glassRim},
  tab: {flex: 1, justifyContent: 'center'},
  content: {alignItems: 'center', gap: 1, marginHorizontal: Platform.OS === 'web' ? -4 : 0},
  pending: {position: 'absolute', top: 0, right: '24%', width: 8, height: 8, borderRadius: 4, backgroundColor: c.hot},
});
