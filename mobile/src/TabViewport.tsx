import React from 'react';
import {View} from 'react-native';

export const tabGap = 12;

// Clip scrolling content above the tabs without changing list measurements or return offsets.
export function TabViewport({clearance, children}: {clearance: number; children: React.ReactNode}) {
  const inset = Math.max(0, clearance - tabGap);
  return <View pointerEvents="box-none" style={{flex: 1, overflow: 'hidden', marginBottom: inset}}>
    <View pointerEvents="box-none" style={{flex: 1, marginBottom: -inset}}>{children}</View>
  </View>;
}
