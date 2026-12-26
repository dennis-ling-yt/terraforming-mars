import React, {useSyncExternalStore} from 'react';
import * as RN from 'react-native';
import type {ViewProps} from 'react-native';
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

function preference(event: 'reduceTransparencyChanged' | 'darkerSystemColorsChanged' | 'reduceMotionChanged',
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

function SlidingTab({x, style, children}: Pick<ViewProps, 'style' | 'children'> & {x: number}) {
  const [position] = React.useState(() => new RN.Animated.Value(x));
  const target = React.useRef(x);
  React.useLayoutEffect(() => {
    if (target.current === x) return;
    target.current = x;

    // Reuse the native value so an interrupted slide starts at its last frame.
    const slide = RN.Animated.timing(position, {toValue: x, duration: 220, useNativeDriver: true});
    slide.start();
    return () => slide.stop();
  }, [position, x]);
  return <RN.Animated.View style={[style, {transform: [{translateX: position}]}]}>{children}</RN.Animated.View>;
}

export function TabSelector({index, count, inset}: {index: number; count: number; inset: number}) {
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
      onLayout={event => setWidth(event.nativeEvent.layout.width)}>
      {layer && motion && width > 0 ?
        <SlidingTab key={width} x={width * index / count} style={slot}>{layer}</SlidingTab> :
        <View style={[slot, {left: `${100 * index / count}%`, backgroundColor: layer ? 'transparent' : c.revisionSurface}]}>
          {layer}
        </View>}
    </View>
  );
}

type ControlProps = Omit<React.ComponentProps<typeof Pressable>, 'children' | 'style'> &
  Pick<ViewProps, 'children' | 'style'> & {surface?: string; glassInset?: number};

export function GlassControl({style, children, glassInset = 0, surface = c.panel, disabled = false, accessibilityState, ...props}: ControlProps) {
  const selected = accessibilityState?.selected || accessibilityState?.checked === true || props['aria-checked'] === true;
  const color = disabled ? c.raised : selected ? c.revisionSurface : accessibilityState?.expanded ? c.raised : surface;
  const [highlight, setHighlight] = React.useState(false);
  const layer = useMaterial(style, color, false, glassInset);
  const surfaceStyle = {backgroundColor: layer ? 'transparent' : color, borderColor: layer ? c.glassEdge : c.controlEdge};
  return (
    <Pressable {...props} disabled={disabled} accessibilityState={{...accessibilityState, disabled}}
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
