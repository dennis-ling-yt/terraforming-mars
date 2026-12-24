import React, {useEffect, useState} from 'react';
import {AccessibilityInfo, Platform, StyleSheet, View, type ViewProps} from 'react-native';
import {c} from './design';

// Old iOS builds can load the JS before the native glass module ships.
function material() {
  if (Platform.OS !== 'ios' || !(Number.parseInt(String(Platform.Version), 10) >= 26)) return;
  const expo = require('expo') as typeof import('expo');
  if (!expo.requireOptionalNativeModule('ExpoGlassEffect')) return;
  const glass = require('expo-glass-effect') as typeof import('expo-glass-effect');
  if (glass.isGlassEffectAPIAvailable() && glass.isLiquidGlassAvailable()) return glass.GlassView;
}

export function useTransparency(available: boolean) {
  const [reduce, setReduce] = useState(true);
  const [contrast, setContrast] = useState(true);
  useEffect(() => {
    if (!available) return;
    function preference(event: 'reduceTransparencyChanged' | 'darkerSystemColorsChanged', initial: Promise<boolean>,
      update: (value: boolean) => void) {
      let pending = true;
      void initial.catch(() => true).then(value => {
        if (pending) update(value);
      });
      const handle = AccessibilityInfo.addEventListener(event, value => {
        pending = false;
        update(value);
      });
      return () => {
        pending = false;
        handle.remove();
      };
    }
    const transparency = preference('reduceTransparencyChanged', AccessibilityInfo.isReduceTransparencyEnabled(), setReduce);
    const colors = preference('darkerSystemColorsChanged', AccessibilityInfo.isDarkerSystemColorsEnabled(), setContrast);
    return () => {
      transparency();
      colors();
    };
  }, [available]);
  return available && !reduce && !contrast;
}

const Native = material();
export function Glass({style, children, clear, ...props}: ViewProps & {clear?: boolean}) {
  const visible = useTransparency(!!Native);
  const layer = visible ? {position: 'absolute' as const, inset: 0, borderRadius: StyleSheet.flatten(style)?.borderRadius ?? 22} : undefined;
  const web =
    !clear && Platform.OS === 'web' &&
    typeof window !== 'undefined' &&
    !window.matchMedia?.('(prefers-reduced-transparency: reduce)').matches;
  return (
    <View
      {...props}
      style={[
        {
          backgroundColor: visible ? 'transparent' : c.panel,
          borderRadius: 22,
          borderWidth: 1,
          borderColor: visible && !clear ? 'transparent' : c.glassEdge,
          overflow: clear ? 'visible' : 'hidden',
        },
        web &&
          ({
            backdropFilter: 'blur(24px) saturate(170%)',
            backgroundColor: c.glassWeb,
            boxShadow: c.glassShadow,
          } as object),
        style,
      ]}
    >
      {visible && Native && (
        <Native
          colorScheme="dark"
          glassEffectStyle={clear ? 'clear' : 'regular'}
          tintColor={clear ? c.clearGlassTint : c.glassTint}
          pointerEvents="none"
          style={layer}
        />
      )}
      {/* Light card faces scroll behind the clear tabs. */}
      {visible && clear && <View pointerEvents="none" style={[layer, {backgroundColor: c.clearGlassShade}]} />}
      {children}
    </View>
  );
}
