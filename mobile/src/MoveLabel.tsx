import React, {useState} from 'react';
import {Text, View} from './Phone';
import {Platform} from 'react-native';
import {c, display, size} from './design';

export const naturalWidth = Platform.OS === 'web' ? {width: 'max-content'} as object : undefined;

export type Bounds = {width: number; height: number};

/** Whether a measured `box` fits inside a measured `gap`. */
export function fits(gap?: Bounds, box?: Bounds) {
  return gap && box && box.width > 0 && box.height > 0 && box.width <= gap.width && box.height <= gap.height;
}

export function MoveLabel({text, expiresAt, left, right, hand}: {
  text: string; expiresAt: number; left: number; right: number; hand?: boolean;
}) {
  const [gap, setGap] = useState<Bounds>();
  const [label, setLabel] = useState<Bounds>();
  const show = fits(gap, label) && expiresAt > Date.now();

  // Measure at natural size without reserving space or wrapping into a second row.
  return <View testID={hand ? 'move.hand' : 'move.mars'} pointerEvents="none" aria-hidden accessible={false}
    onLayout={e => setGap(e.nativeEvent.layout)}
    style={{position: 'absolute', left, right, top: 0, bottom: 0, flexDirection: 'row', alignItems: 'center',
      justifyContent: hand ? 'center' : 'flex-start', overflow: 'hidden'}}>
    <Text accessible={false} onLayout={e => setLabel(e.nativeEvent.layout)}
      style={[display, naturalWidth, {position: 'absolute', opacity: show ? 1 : 0, color: c.gold, fontSize: size.feedback},
        hand && {color: c.ink, backgroundColor: c.gold, borderRadius: 4, paddingHorizontal: 5, paddingVertical: 3,
          overflow: 'hidden', fontSize: size.caption}]}>{text}</Text>
  </View>;
}
