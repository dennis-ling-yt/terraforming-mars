import React, {useState} from 'react';
import {View} from 'react-native';
import {layout} from './design';
import {placements, type gridSize} from './presentation';

export function Mosaic({grid, children}: {grid: ReturnType<typeof gridSize>; children: React.ReactElement[]}) {
  const [heights, setHeights] = useState<Record<string, number>>({});
  const {count, width, gap} = grid;
  const keys = count === 1 ? [] : children.map(child => width + ':' + child.key);
  const sizes = keys.map(key => heights[key]);
  const position = count > 1 && sizes.every(Boolean) ? placements(sizes, count, width, gap) : undefined;
  return (
    <View
      style={{
        marginHorizontal: -layout.gap,
        height: position?.height,
        gap,
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'flex-start',
      }}
    >
      {children.map((child, i) => (
        <View
          key={child.key}
          style={[{width}, position && {position: 'absolute', ...position.positions[i]}]}
          onLayout={
            count === 1
              ? undefined
              : e => {
                  const height = Math.ceil(e.nativeEvent.layout.height);
                  if (height)
                    setHeights(previous =>
                      previous[keys[i]] === height ? previous : {...previous, [keys[i]]: height}
                    );
                }
          }
        >
          {child}
        </View>
      ))}
    </View>
  );
}
