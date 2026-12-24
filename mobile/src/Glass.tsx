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

const Native = material();
export function Glass({style, children, ...props}: ViewProps) {
  const [reduce, setReduce] = useState(true);
  useEffect(() => {
    if (!Native) return;
    let live = true;
    void AccessibilityInfo.isReduceTransparencyEnabled().then(value => {
      if (live) setReduce(value);
    });
    const handle = AccessibilityInfo.addEventListener('reduceTransparencyChanged', setReduce);
    return () => {
      live = false;
      handle.remove();
    };
  }, []);
  const web =
    Platform.OS === 'web' &&
    typeof window !== 'undefined' &&
    !window.matchMedia?.('(prefers-reduced-transparency: reduce)').matches;
  return (
    <View
      {...props}
      style={[
        {
          backgroundColor: Native && !reduce ? 'transparent' : c.panel,
          borderRadius: 22,
          borderWidth: 1,
          borderColor: Native && !reduce ? 'transparent' : c.glassEdge,
          overflow: 'hidden',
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
      {Native && !reduce && (
        <Native
          colorScheme="dark"
          glassEffectStyle="regular"
          tintColor={c.glassTint}
          pointerEvents="none"
          style={{position: 'absolute', inset: 0, borderRadius: StyleSheet.flatten(style)?.borderRadius ?? 22}}
        />
      )}
      {children}
    </View>
  );
}
