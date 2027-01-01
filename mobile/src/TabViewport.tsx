import React from 'react';
import {Platform, View, type ViewStyle} from 'react-native';

export const tabGap = 12;

// Clip scrolling content above the tabs without changing list measurements or return offsets.
// Set `under` to let it continue beneath them.
export function TabViewport({clearance, children, finding, under}: {
  clearance: number; children: React.ReactNode; finding?: boolean; under?: boolean;
}) {
  const [bounds, setBounds] = React.useState<{maxHeight: number; marginTop: number}>();
  React.useLayoutEffect(() => {
    if (!finding || Platform.OS !== 'web' || !window.visualViewport) return;
    const viewport = window.visualViewport;

    // Safari resizes the visual viewport for the keyboard but leaves the page at full height.
    const fit = () => setBounds(viewport.scale === 1 ? {maxHeight: viewport.height, marginTop: viewport.offsetTop} : undefined);
    fit();
    viewport.addEventListener('resize', fit);
    viewport.addEventListener('scroll', fit);
    return () => {
      viewport.removeEventListener('resize', fit);
      viewport.removeEventListener('scroll', fit);
    };
  }, [finding]);
  const inset = !under && clearance > tabGap ? clearance - tabGap + 4 : 0;

  // A hidden Web overflow area can scroll itself when Safari focuses a descendant.
  const overflow = Platform.OS === 'web' ? 'clip' as ViewStyle['overflow'] : 'hidden';
  return <View pointerEvents="box-none" style={{flex: 1, overflow, marginBottom: inset,
    paddingTop: finding ? 8 : 0, ...(finding && bounds)}}>
    <View pointerEvents="box-none" style={{flex: 1, marginBottom: -inset}}>{children}</View>
  </View>;
}
