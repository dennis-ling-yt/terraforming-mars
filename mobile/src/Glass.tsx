import React, {useSyncExternalStore} from 'react';
import {AccessibilityInfo, Platform, Pressable, StyleSheet, View, type ViewProps} from 'react-native';
import {c, layout} from './design';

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

function observe() {
  let reduce = true;
  let contrast = true;
  let active = true;
  function preference(event: 'reduceTransparencyChanged' | 'darkerSystemColorsChanged',
    read: () => Promise<boolean>, update: (value: boolean) => void) {
    if (!read) return;
    let pending = true;
    function apply(value: boolean) {
      if (!active) return;
      pending = false;
      update(value);
      const next = reduce === false && contrast === false;
      if (allowed === next) return;
      allowed = next;
      listeners.forEach(notify => notify());
    }
    let handle;
    try {
      handle = AccessibilityInfo.addEventListener?.(event, apply);
    } catch {
      return;
    }

    // A change received during the initial read is newer than the answer.
    if (handle) void Promise.resolve().then(read).catch(() => true).then(value => {
      if (pending) apply(value);
    });
    return handle;
  }
  const transparency = preference('reduceTransparencyChanged', AccessibilityInfo.isReduceTransparencyEnabled, value => reduce = value);
  const colors = preference('darkerSystemColorsChanged', AccessibilityInfo.isDarkerSystemColorsEnabled, value => contrast = value);
  return () => {
    active = false;
    allowed = false;
    transparency?.remove();
    colors?.remove();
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

function useMaterial(style: ViewProps['style'], color: string, clear = false) {
  const visible = useTransparency(!!Native);
  if (!visible || !Native) return;
  const layer = {position: 'absolute' as const, inset: 0, borderRadius: StyleSheet.flatten(style)?.borderRadius ?? layout.tap / 2};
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
  const layer = useMaterial(style, c.panel, clear);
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

type ControlProps = Omit<React.ComponentProps<typeof Pressable>, 'children' | 'style'> &
  Pick<ViewProps, 'children' | 'style'> & {surface?: string};

export function GlassControl({style, children, surface = c.panel, disabled = false, accessibilityState, ...props}: ControlProps) {
  const selected = accessibilityState?.selected || accessibilityState?.checked === true || props['aria-checked'] === true;
  const color = disabled ? c.raised : selected ? c.revisionSurface : surface;
  const layer = useMaterial(style, color);
  return (
    <Pressable {...props} disabled={disabled} accessibilityState={{...accessibilityState, disabled}}
      style={({pressed}) => [
        {minWidth: layout.tap, minHeight: layout.tap, borderWidth: 1, borderRadius: layout.tap / 2,
          borderColor: layer ? c.glassEdge : c.controlEdge},
        style,
        {backgroundColor: layer ? 'transparent' : color},
        selected && {borderColor: c.revision},
        pressed && !disabled && {borderColor: c.white},
      ]}>
      {layer}
      {children}
    </Pressable>
  );
}
