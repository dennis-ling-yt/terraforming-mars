import React, {useState} from 'react';
import {Text, View} from 'react-native';
import {c, display, size} from './design';

type Bounds = {width: number; height: number};

export function MoveLabel({text, expiresAt, left, right, hand}: {
  text: string; expiresAt: number; left: number; right: number; hand?: boolean;
}) {
  const [gap, setGap] = useState<Bounds>();
  const [label, setLabel] = useState<Bounds>();
  const fits = gap && label && label.width > 0 && label.height > 0 &&
    label.width <= gap.width && label.height <= gap.height && expiresAt > Date.now();

  // Measure at natural size without reserving space or wrapping into a second row.
  return <View testID={hand ? 'move.hand' : 'move.mars'} pointerEvents="none" aria-hidden accessible={false}
    onLayout={e => setGap(e.nativeEvent.layout)}
    style={{position: 'absolute', left, right, top: 0, bottom: 0, flexDirection: 'row', alignItems: 'center',
      justifyContent: hand ? 'center' : 'flex-start', overflow: 'hidden'}}>
    <Text accessible={false} numberOfLines={1} onLayout={e => setLabel(e.nativeEvent.layout)}
      style={[display, {position: 'absolute', flexShrink: 0, opacity: fits ? 1 : 0, color: c.gold, fontSize: 14},
        hand && {color: c.ink, backgroundColor: c.gold, borderRadius: 4, paddingHorizontal: 5, paddingVertical: 3,
          overflow: 'hidden', fontSize: size.caption}]}>{text}</Text>
  </View>;
}
