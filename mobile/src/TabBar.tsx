import React, {useRef, useState} from 'react';
import * as RN from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {c, layout, phoneScale, size} from './design';
import {GameSwipes, keepTouch} from './gameSwipes';
import {preference} from './navigation';
import {Text, View} from './Phone';
import {contentWidth} from './presentation';
import {type StockState, UnderStock} from './StockTable';
import {Control, type Off} from './UI';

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
type Grip = {finger: number; held?: boolean};
const pace = {duration: 220, useNativeDriver: true};

function useTabMotion(index: number, step: number) {
  const swipes = React.useContext(GameSwipes);
  const [motion, setMotion] = useState(false);
  React.useEffect(() => {
    const api = RN.Animated;
    if (!api?.View || typeof api.Value !== 'function' || typeof api.timing !== 'function' ||
        typeof api.Value.prototype?.interpolate !== 'function') return;
    return preference('reduceMotionChanged', AccessibilityInfo?.isReduceMotionEnabled, value => setMotion(value === false));
  }, []);
  const x = index * step;
  const values = React.useMemo(() => motion && step > 0 ? {
    position: new RN.Animated.Value(0),

    // Closes the gap between the selected tab and a finger that lands on another one.
    catchUp: new RN.Animated.Value(0),
  } : undefined, [motion, step]);
  const target = useRef<{values: typeof values; x: number}>(undefined);
  React.useLayoutEffect(() => {
    if (!values) return;
    const {position, catchUp} = values;
    const running: {slide?: RN.Animated.CompositeAnimation; chase?: RN.Animated.CompositeAnimation} = {};
    let grip: Grip | undefined;
    let drag: {from?: number; distance: number; last?: number} | undefined;
    const glide = (key: keyof typeof running, value: RN.Animated.Value, toValue: number) => {
      const next = running[key] = RN.Animated.timing(value, {...pace, toValue});
      next.start(() => {
        if (running[key] === next) running[key] = undefined;
      });
    };
    const settle = () => glide('slide', position, x);
    const close = () => glide('chase', catchUp, 0);
    const stop = (key: keyof typeof running) => {
      running[key]?.stop();
      running[key] = undefined;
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
          const sliding = running.slide;
          stop('slide');
          if (sliding) {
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
        if (grip) {
          grip.finger = finger;
          if (grip.held) position.setValue(finger);
          return;
        }
        const taken: Grip = {finger};
        grip = taken;
        const hold = (from: number) => {
          if (grip !== taken) return;
          taken.held = true;
          catchUp.setValue(from - taken.finger);
          close();
          position.setValue(taken.finger);
        };
        if (!running.slide && !running.chase) return hold(x);

        // Take the bubble from where it is now, which can be between two tabs.
        stop('slide');
        stop('chase');
        catchUp.stopAnimation(gap => {
          if (grip === taken) position.stopAnimation(at => hold(at + gap));
        });
      },
      finish(changing) {
        if (!drag && !grip) return;
        if (grip && !grip.held) close();
        drag = grip = undefined;
        if (!changing) settle();
      },
      snap() {
        if (!drag && !running.slide && !grip && !running.chase) return;
        drag = grip = undefined;
        stop('chase');
        catchUp.setValue(0);
        stop('slide');
        position.setValue(x);
      },
    };
    return () => {
      drag = grip = undefined;
      stop('slide');
      if (swipes) swipes.motion = undefined;
    };
  }, [values, x, step, swipes]);
  return React.useMemo(() => values && {
    lift: tabs.map((_, i) => values.position.interpolate({
      inputRange: [(i - 1) * step, (i - 0.25) * step, i * step, (i + 0.25) * step, (i + 1) * step],
      outputRange: [0, -2, 0, -2, 0], extrapolate: 'clamp',
    })),
    pill: [{translateX: values.position}, {translateX: values.catchUp}],
  }, [values, step]);
}

export const tabBarHeight = (width: number, fontScale: number) => Math.max(52, Math.round(56 * phoneScale(width)), 26 + 13.5 * fontScale);

// The bar draws again only for its own tab, size and turn mark.
export const TabBar = React.memo(function TabBar({table, tab, bottom, searching, busy, pending, visit, select, onHeight}: {
  table: StockState; tab: number; bottom: number; searching: boolean; busy: Off; pending: boolean;
  visit: React.ComponentProps<typeof Control>['visit']; select: (tab: number) => void; onHeight: (height: number) => void;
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
  const motion = useTabMotion(index, searching ? 0 : measured);
  const TabContent = RN.Animated?.View ?? View;
  const scale = phoneScale(width);
  const step = measured || (contentWidth(width) - 2 * inset) / tabs.length;
  const room = step - 16;

  // Web ignores adjustsFontSizeToFit. Let the wider of Players and History size the row.
  const [playersWidth, setPlayersWidth] = useState(0);
  const [historyWidth, setHistoryWidth] = useState(0);
  const labelWidth = Math.max(playersWidth, historyWidth);
  const fit = labelWidth > room ? {transform: [{scale: room / labelWidth}]} : undefined;
  const caption = Math.min(size.compact * fontScale, 15, step / (5.2 * scale));
  const tabHeight = tabBarHeight(width, fontScale);
  return <UnderStock table={table} hidden={searching} testID="game.tabs" pointerEvents={searching ? 'none' : 'auto'}
    style={[s.bar, {bottom}, searching && {opacity: 0}]} onLayout={event => {
      const {width, height} = event.nativeEvent.layout;
      swipes?.interrupt();
      setMeasured((width - 2 * inset) / tabs.length);
      onHeight(height);
    }} onTouchStart={swipes && (event => {
      keepTouch(event);
      const page = swipes.page && {...swipes.page, select: (i: number) => select(tabs[i][0])};
      swipes.begin(event, page, undefined, {left: (width - tabs.length * step) / 2, step});
    })}>
    <TabContent testID="game.pill" pointerEvents="none" aria-hidden
      style={[s.pill, {width: step, transform: motion?.pill ?? [{translateX: index * step}]}]} />
    {tabs.map(([i, name, icon], index) => {
      const selected = !searching && tab === i;
      const disabled = searching || i === 3 && busy;
      const color = !searching && (hovered === undefined ? selected : hovered === index) ? c.cyan : c.muted;
      const waiting = i === 0 && pending;
      return <Control key={name} testID={`tab.${i}`} accessibilityRole="tab" visit={visit}
        accessibilityLabel={waiting ? 'Your turn' : name}
        accessibilityState={{selected}} disabled={disabled}
        onPress={() => select(i)}
        style={[s.tab, {minHeight: tabHeight}, disabled === true && {opacity: 0.55}]}>
        <TabContent pointerEvents="none" style={[s.content, {transform: [{translateY: motion?.lift[index] ?? 0}]}]}>
          <Ionicons name={icon} size={Math.round(20 * scale)} color={color} />
          <Text numberOfLines={1} adjustsFontSizeToFit allowFontScaling={false}
            onLayout={Platform.OS === 'web' && (i === 4 || i === 3) ? event => {
              const update = i === 4 ? setPlayersWidth : setHistoryWidth;
              update(event.nativeEvent.layout.width);
            } : undefined}
            style={[{color, fontSize: caption, fontWeight: '500'}, fit]}>{name}</Text>
          {waiting && <View style={s.pending} />}
        </TabContent>
      </Control>;
    })}
  </UnderStock>;
});

const s = StyleSheet.create({
  bar: {position: 'absolute', left: layout.gutter, right: layout.gutter, flexDirection: 'row', paddingHorizontal: inset,
    borderRadius: 50, backgroundColor: c.panel},
  pill: {position: 'absolute', top: inset, bottom: inset, left: inset, borderRadius: 50, backgroundColor: c.revisionSurface},
  tab: {flex: 1, justifyContent: 'center'},
  content: {alignItems: 'center', gap: 2, marginHorizontal: Platform.OS === 'web' ? -4 : 0},
  pending: {position: 'absolute', top: 6, right: '24%', width: 8, height: 8, borderRadius: 4, backgroundColor: c.hot},
});
