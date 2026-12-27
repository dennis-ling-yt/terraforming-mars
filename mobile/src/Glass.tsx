import React, {useSyncExternalStore} from 'react';
import * as RN from 'react-native';
import type {ViewProps} from 'react-native';
import {GameSwipes, useTap} from './gameSwipes';
import {c, layout} from './design';

const {AccessibilityInfo, Platform, Pressable, StyleSheet, View} = RN;

// Old iOS builds can load the JS before the native glass module ships.
function material() {
  if (Platform.OS !== 'ios' || !(Number.parseInt(String(Platform.Version), 10) >= 26)) return;
  const expo = require('expo') as typeof import('expo');
  if (!expo.requireOptionalNativeModule?.('ExpoGlassEffect')) return;
  const glass = require('expo-glass-effect') as typeof import('expo-glass-effect');
  if (glass.isGlassEffectAPIAvailable?.() && glass.isLiquidGlassAvailable?.()) return glass.GlassView;
}

const Native = material();
const listeners = new Set<() => void>();
let allowed = false;
let disconnect: (() => void) | undefined;

export function preference(event: 'screenReaderChanged' | 'reduceTransparencyChanged' | 'darkerSystemColorsChanged' | 'reduceMotionChanged',
  read: () => Promise<boolean>, update: (value: boolean) => void) {
  if (typeof read !== 'function') return;
  let active = true;
  let pending = true;
  function apply(value: boolean) {
    if (!active) return;
    pending = false;
    update(value);
  }
  let handle;
  try {
    handle = AccessibilityInfo?.addEventListener?.(event, apply);
  } catch {
    return;
  }
  if (!handle) return;

  // A change received during the initial read is newer than the answer.
  void Promise.resolve().then(read).catch(() => true).then(value => {
    if (pending) apply(value);
  });
  return () => {
    active = false;
    handle.remove();
  };
}

function observe() {
  let reduce = true;
  let contrast = true;
  function refresh() {
    const next = reduce === false && contrast === false;
    if (allowed === next) return;
    allowed = next;
    listeners.forEach(notify => notify());
  }
  const transparency = preference('reduceTransparencyChanged', AccessibilityInfo?.isReduceTransparencyEnabled, value => {
    reduce = value;
    refresh();
  });
  const colors = preference('darkerSystemColorsChanged', AccessibilityInfo?.isDarkerSystemColorsEnabled, value => {
    contrast = value;
    refresh();
  });
  return () => {
    allowed = false;
    transparency?.();
    colors?.();
  };
}

function subscribe(notify: () => void) {
  listeners.add(notify);
  if (listeners.size === 1) disconnect = observe();
  return () => {
    listeners.delete(notify);
    if (!listeners.size) {
      disconnect?.();
      disconnect = undefined;
    }
  };
}

const ignore = () => () => {};
const snapshot = () => allowed;
const opaque = () => false;

export function useTransparency(available: boolean) {
  return useSyncExternalStore(available ? subscribe : ignore, available ? snapshot : opaque, opaque);
}

// A native effect created under a transparent parent can remain clear after the tab opens.
export const GlassVisible = React.createContext(true);

function useMaterial(style: ViewProps['style'], color: string, clear = false, vertical = 0) {
  const visible = React.useContext(GlassVisible);
  const enabled = useTransparency(!!Native && visible);
  if (!enabled || !Native) return;
  const layer = {position: 'absolute' as const, left: 0, right: 0, top: vertical, bottom: vertical,
    borderRadius: StyleSheet.flatten(style)?.borderRadius ?? layout.tap / 2};
  return <>
    <Native
      accessible={false}
      pointerEvents="none"
      colorScheme="dark"
      glassEffectStyle={clear ? 'clear' : 'regular'}
      tintColor={clear ? c.clearGlassTint : color === c.panel ? c.glassTint : color + 'cc'}
      style={layer}
    />
    {/* Light card faces scroll behind the clear tabs. */}
    {clear && <View pointerEvents="none" style={[layer, {backgroundColor: c.clearGlassShade}]} />}
  </>;
}

export function Glass({style, children, clear, ...props}: ViewProps & {clear?: boolean}) {
  const material = useMaterial(style, c.panel, clear);
  const layer = !props['aria-hidden'] && material;
  return (
    <View {...props} style={[{
      borderRadius: layout.tap / 2,
      borderWidth: 1,
      borderColor: layer && !clear ? 'transparent' : c.glassEdge,
      overflow: clear ? 'visible' : 'hidden',
    }, style, {backgroundColor: layer ? 'transparent' : c.panel}]}>
      {layer}
      {children}
    </View>
  );
}

function SlidingTab({index, count, step, style, children}: Pick<ViewProps, 'style' | 'children'> & {
  index: number; count: number; step: number;
}) {
  const swipes = React.useContext(GameSwipes);
  const x = index * step;
  const [position] = React.useState(() => new RN.Animated.Value(x));
  const target = React.useRef(x);
  React.useLayoutEffect(() => {
    let slide: RN.Animated.CompositeAnimation | undefined;
    let drag: {from?: number; distance: number; last?: number} | undefined;
    function settle() {
      const next = RN.Animated.timing(position, {toValue: x, duration: 220, useNativeDriver: true});
      slide = next;
      next.start(() => {
        if (slide === next) slide = undefined;
      });
    }
    function follow() {
      if (drag?.from === undefined) return;
      const left = Math.min(drag.from, Math.max(0, x - step));
      const right = Math.max(drag.from, Math.min((count - 1) * step, x + step));
      const next = Math.max(left, Math.min(right, drag.from + drag.distance));
      if (next === (drag.last ?? drag.from)) return;
      drag.last = next;
      position.setValue(next);
    }
    if (target.current !== x) {
      target.current = x;
      settle();
    }
    if (swipes) swipes.glass = {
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
      finish(changing) {
        if (!drag) return;
        drag = undefined;
        if (!changing) settle();
      },
      snap() {
        if (!drag && !slide) return;
        drag = undefined;
        slide?.stop();
        slide = undefined;
        position.setValue(x);
      },
    };
    return () => {
      drag = undefined;
      slide?.stop();
      if (swipes) swipes.glass = undefined;
    };
  }, [position, x, step, count, swipes]);
  return <RN.Animated.View style={[style, {transform: [{translateX: position}]}]}>{children}</RN.Animated.View>;
}

export function TabSelector({index, count, inset}: {index: number; count: number; inset: number}) {
  const swipes = React.useContext(GameSwipes);
  const [width, setWidth] = React.useState(0);
  const [motion, setMotion] = React.useState(false);
  React.useEffect(() => {
    const api = RN.Animated;
    if (!Native || !api?.View || typeof api.Value !== 'function' || typeof api.timing !== 'function') return;
    return preference('reduceMotionChanged', RN.AccessibilityInfo?.isReduceMotionEnabled, value => setMotion(value === false));
  }, []);
  const slot = {position: 'absolute', top: 0, bottom: 0, width: `${100 / count}%`, borderRadius: 30} as const;
  const layer = useMaterial(slot, c.revisionSurface);
  return (
    <View pointerEvents="none" aria-hidden style={{position: 'absolute', inset}}
      onLayout={event => {
        const next = event.nativeEvent.layout.width;
        if (next !== width) swipes?.interrupt();
        setWidth(next);
      }}>
      {layer && motion && width > 0 ?
        <SlidingTab key={width} index={index} count={count} step={width / count} style={slot}>{layer}</SlidingTab> :
        <View style={[slot, {left: `${100 * index / count}%`, backgroundColor: layer ? 'transparent' : c.revisionSurface}]}>
          {layer}
        </View>}
    </View>
  );
}

type ControlProps = Omit<React.ComponentProps<typeof Pressable>, 'children' | 'style'> &
  Pick<ViewProps, 'children' | 'style'> & {surface?: string; glassInset?: number};

export function GlassControl({style, children, glassInset = 0, surface = c.panel, disabled = false, accessibilityState, onPress, ...props}: ControlProps) {
  const press = useTap(onPress);
  const selected = accessibilityState?.selected || accessibilityState?.checked === true || props['aria-checked'] === true;
  const color = disabled ? c.raised : selected ? c.revisionSurface : accessibilityState?.expanded ? c.raised : surface;
  const [highlight, setHighlight] = React.useState(false);
  const layer = useMaterial(style, color, false, glassInset);
  const surfaceStyle = {backgroundColor: layer ? 'transparent' : color, borderColor: layer ? c.glassEdge : c.controlEdge};
  return (
    <Pressable {...props} onPress={press} disabled={disabled} accessibilityState={{...accessibilityState, disabled}}
      onPressIn={glassInset ? event => {
        setHighlight(true);
        props.onPressIn?.(event);
      } : props.onPressIn}
      onPressOut={event => {
        setHighlight(false);
        props.onPressOut?.(event);
      }}
      style={({pressed}) => [
        {minWidth: layout.tap, minHeight: layout.tap, borderWidth: 1, borderRadius: layout.tap / 2,
          borderColor: surfaceStyle.borderColor},
        style,
        glassInset ? {paddingVertical: glassInset, borderColor: 'transparent', backgroundColor: 'transparent'} :
          {backgroundColor: surfaceStyle.backgroundColor},
        selected && !glassInset && {borderColor: c.revision},
        pressed && !disabled && !glassInset && {borderColor: c.white},
      ]}>
      {layer}
      {!!glassInset && (
        <View pointerEvents="none" style={[surfaceStyle, {position: 'absolute', left: 0, right: 0,
          top: glassInset, bottom: glassInset, borderRadius: layout.tap / 2, borderWidth: 1},
          selected && {borderColor: c.revision}, highlight && !disabled && {borderColor: c.white}]} />
      )}
      {children}
    </Pressable>
  );
}
