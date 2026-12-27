import React from 'react';
import {Platform, StyleSheet, Text, useWindowDimensions, View} from 'react-native';
import {boardIcons, c, layout, resources, size, type} from './design';
import type {Game} from './game';
import {GameIcon} from './GameIcon';
import {useTransparency} from './Glass.tsx';
import {globalScales, limits, marsComplete, type GlobalScale} from './turnGuide';

type Cell = GlobalScale['cells'][number];

// Every color keeps white numbers readable at full strength.
const gradients = {
  temperature: [[28, 110, 170], [112, 72, 168], [205, 50, 46]],
  oxygen: [[84, 98, 120], [52, 114, 150]],
};
function shade(stops: number[][], position: number) {
  const at = position * (stops.length - 1);
  const from = stops[Math.floor(at)];
  const to = stops[Math.ceil(at)];
  return 'rgb(' + from.map((channel, i) => Math.round(channel + (to[i] - channel) * (at % 1))).join(',') + ')';
}

function Token({reward}: {reward: NonNullable<Cell['reward']>}) {
  return (
    <View style={[s.tokenArea, reward.state !== 'ahead' && s.dim]}>
      <View style={s.token}>
        {reward.bonus === 'temperature' ? <>
            <Text allowFontScaling={false} style={[type.label,{color:c.white}]}>+2°</Text>
            <GameIcon name="temperature" size={15} color={c.white} />
          </>
          : reward.bonus === 'heatproduction' ? <GameIcon name={resources.heat.icon} size={14} color={resources.heat.color} />
          : reward.bonus === 'ocean' ? <GameIcon name={boardIcons.ocean} size={15} color={c.white} />
          : <GameIcon name="star" size={13} color={c.gold} />}
      </View>

    </View>
  );
}

function Track({track, cells}: {track: keyof typeof gradients; cells: Cell[]}) {
  const last = cells.length - 1;
  // Where an equal share is too narrow, the current cell and the last temperature cell get a set width.
  // A minWidth would not do: native layout adds it to the share, where a browser takes the larger of the two.
  const {width} = useWindowDimensions();
  const share = (Math.min(width, layout.maxWidth) - 2 * (layout.gutter + inset)) / cells.length;
  return (
    <View style={s.track}>
      {cells.map((cell, i) => {
        const bulb = track === 'temperature' && i === 0;
        return (
          // A number can spill over its neighbors, so draw its cell last.
          <View key={cell.step} style={[s.cell, share < lastWidth && track === 'temperature' && i === last && s.lastCell,
            share < currentWidth && cell.current && s.currentCell, bulb && s.bulbCell,
            !!cell.number && s.front, cell.current && s.top]}>
            {bulb && <View style={s.stem} />}
            {cell.reward && <Token reward={cell.reward} />}
            <View style={[s.bar, bulb ? s.bulb : i === 0 && s.start, i === last && s.end,
              {backgroundColor: shade(gradients[track], last ? i / last : 0)}, !cell.taken && s.left]} />
            {cell.current && <View style={[s.outline, bulb ? s.bulbOutline : i === 0 && s.start, i === last && s.end]} />}
            {cell.number && <View style={s.numberArea}>
              <Text allowFontScaling={false} numberOfLines={1} style={s.number}>{cell.number}</Text>
            </View>}
          </View>
        );
      })}
    </View>
  );
}

function Oceans({cells}: {cells: Cell[]}) {
  return (
    <View style={s.oceans}>
      {cells.map(({step, taken}) => (
        <View key={step} style={[s.ocean, taken && s.placed]}>
          <View style={!taken && s.dim}><GameIcon name={boardIcons.ocean} size={15} color={c.white} /></View>
        </View>
      ))}
    </View>
  );
}

function Completion() {
  const [Blur] = React.useState(() => {
    if (Platform.OS !== 'ios') return;
    const expo = require('expo') as typeof import('expo');
    if (!expo.requireOptionalNativeModule?.('ExpoBlur')) return;
    return (require('expo-blur') as typeof import('expo-blur')).BlurView;
  });
  const visible = useTransparency(!!Blur);
  const message = 'Mars is terraformed!';
  return (
    <View testID="tracks.complete" pointerEvents="none" accessible accessibilityLabel={message}
      style={[s.complete, !visible && s.opaque]}>
      {visible && Blur && <Blur style={StyleSheet.absoluteFill} tint="systemUltraThinMaterialDark" intensity={85} />}
      <GameIcon name="checkmark-circle" size={24} color={c.mint} />
      <Text style={s.message}>{message}</Text>
    </View>
  );
}

export function GlobalTracks({game}: {game: Game}) {
  const scales = globalScales(game);
  if (!scales) {
    return (
      <View testID="tracks" style={[s.panel, s.stats]}>
        {[
          ['Temperature', game.temperature, limits.temperature + '°C'],
          ['Oxygen', game.oxygenLevel, limits.oxygenLevel + '%'],
          ['Oceans', game.oceans, limits.oceans],
        ].map(([title, value, max]) => (
          <View key={title} style={s.stat}>
            <Text style={type.small}>{title}</Text>
            <Text style={type.strong}>{Number.isFinite(value) ? value : '?'} / {max}</Text>
          </View>
        ))}
      </View>
    );
  }
  const rows = scales.map(({key, ...scale}) => (
    <View key={key} testID={'track.' + key} style={key === 'temperature' && s.bulbRoom}
      accessible accessibilityRole="image"
      accessibilityLabel={Platform.OS === 'ios' ? scale.label.replace('+2°C', 'plus 2 degrees Celsius') : scale.label}>
      <View style={s.heading}>
        <Text style={s.status}>{scale.title} <Text style={s.value}>{scale.value}</Text>{!scale.next && key !== 'oceans' && ' · ' + scale.status}</Text>
        {scale.next && <Text style={s.next}>{scale.next}</Text>}
        {key === 'oceans' && <Oceans cells={scale.cells} />}
      </View>
      {key !== 'oceans' && <Track track={key} cells={scale.cells} />}
    </View>
  ));
  if (marsComplete(game)) rows.push(<Completion key="complete" />);
  return <View testID="tracks" style={[s.panel, s.scales]}>{rows}</View>;
}

// The whole map must stay on screen below this panel on a 440pt wide iPhone,
// which leaves about 186pt for the panel.
const barHeight = 16;
const bulbSize = 22;
const inset = 10;
// These hold the widest number, with the outline for the current cell.
const lastWidth = 20;
const currentWidth = 27;
// The bulb is taller than the bar and shares its center line.
const bulbDrop = (bulbSize - barHeight) / 2;
const s = StyleSheet.create({
  panel: {backgroundColor: c.panel, borderRadius: layout.radius},
  stats: {flexDirection: 'row', flexWrap: 'wrap', columnGap: 8, rowGap: 6, paddingHorizontal: 13, paddingVertical: 12},
  stat: {flexGrow: 1, flexBasis: '28%', gap: 3},
  scales: {paddingHorizontal: inset, paddingVertical: 9, gap: 7, overflow: 'hidden'},
  complete: {position: 'absolute', inset: 0, zIndex: 3, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: inset, gap: layout.gap},
  opaque: {backgroundColor: c.panel},
  message: {...type.heading, fontSize: size.completion, flexShrink: 1, textAlign: 'center'},
  heading: {flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', columnGap: 6, rowGap: 2},
  status: {...type.small, letterSpacing: -0.2, color: c.body},
  value: {fontSize: type.body.fontSize, fontWeight: '700', color: c.white, fontVariant: ['tabular-nums']},
  next: {...type.small, letterSpacing: -0.2, color: c.gold, fontWeight: '600'},
  track: {flexDirection: 'row', marginTop:4, marginBottom:18},
  bulbRoom: {paddingBottom: bulbDrop},
  cell: {flex: 1, height: barHeight},
  lastCell: {flex: 0, flexBasis: lastWidth},
  currentCell: {flex: 0, flexBasis: currentWidth},
  bulbCell: {flex: 0, flexBasis: bulbSize},
  stem: {position: 'absolute', left: bulbSize / 2, right: 0, height: barHeight, backgroundColor: shade(gradients.temperature, 0)},
  front: {zIndex: 1},
  top: {zIndex: 2},
  bar: {...StyleSheet.absoluteFill, borderRightWidth: 1, borderColor: c.panel},
  start: {borderTopLeftRadius: barHeight / 2, borderBottomLeftRadius: barHeight / 2},
  end: {borderTopRightRadius: barHeight / 2, borderBottomRightRadius: barHeight / 2},
  bulb: {top: -bulbDrop, bottom: -bulbDrop, borderRadius: bulbSize / 2, borderRightWidth: 0},
  left: {opacity: 0.32},
  outline: {position: 'absolute', top: -2, bottom: -2, left: 0, right: 0, borderWidth: 2, borderRadius: 5, borderColor: c.white},
  bulbOutline: {top: -bulbDrop, bottom: -bulbDrop, borderRadius: bulbSize / 2},
  // Wider than the cell so that native text layout never wraps or clips a number.
  numberArea: {position: 'absolute', top: 0, bottom: 0, left: -20, right: -20, alignItems: 'center', justifyContent: 'center'},
  number: {fontSize: type.label.fontSize, lineHeight: 13, fontWeight: '700', letterSpacing: -0.3, color: c.white, fontVariant: ['tabular-nums']},
  tokenArea: {position: 'absolute', top:barHeight+1, left: -20, right: -20, alignItems: 'center'},
  token: {
    flexDirection:'row',height: 16, minWidth: 16, alignItems: 'center', justifyContent: 'center',
  },
  dim: {opacity: 0.7},
  // Wraps below the heading when the places would get too small.
  oceans: {flexDirection: 'row', gap: 4, flexGrow: 1, flexBasis: 195, marginVertical: 1},
  ocean: {flex: 1, height: 18, borderRadius: 5, borderWidth: 1.5, borderColor: c.ocean, alignItems: 'center', justifyContent: 'center'},
  placed: {backgroundColor: c.ocean},
});
