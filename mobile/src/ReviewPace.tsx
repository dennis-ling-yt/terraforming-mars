import React, {useState} from 'react';
import {Text, View} from './Phone';
import {StyleSheet, useWindowDimensions} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {c, layout, playerColors, size, type} from './design';
import {Control, Tool} from './UI';
import {BoardIcon} from './GameIcon';
import {focusOn} from './FilterSheet';
import type {Review, Series} from './gameReview';

type Goal = Review['globals'][number]['key'];
type Line = Series & {key: string; rowKey?: string; color: string; shape: number; low: number; high: number; goal?: Goal};
const marks = ['ellipse', 'square', 'triangle', 'diamond', 'star'] as const;
const colors = {temperature: c.hot, oxygen: c.revision, oceans: playerColors.blue};

// Each dash and the space after it. Lines that run together show through one another, drawn in this order.
const dashes: Partial<Record<Goal, [number, number]>> = {oxygen: [6, 5], oceans: [2, 4]};

const iconSize = 16;

// The sample in which a requirement reached its goal, or -1. After a gap it may have been reached earlier.
function reached({goal, values, high}: Line) {
  const i = goal ? values.indexOf(high) : -1;
  return i > 0 && values[i - 1] === undefined ? -1 : i;
}

function Point({line, selected}: {line: Line; selected?: boolean}) {
  const diameter = selected ? 13 : 10;
  const shape = marks[line.shape];
  const triangle = shape === 'triangle' && line.key === 'black';
  return <View style={{alignItems: 'center', justifyContent: 'center', width: 15, height: 15}}>
    <View aria-hidden testID={'review.outline.' + line.key} style={triangle ? s.outline :
      {position: 'absolute', transform: [{scale: (diameter + 3) / diameter}]}}>
      {triangle ? [[-1, 0], [1, 0], [0, -1], [0, 1]].map(([translateX, translateY], i) =>
        <Ionicons key={i} name={shape} size={diameter} color={c.white} allowFontScaling={false} accessible={false}
          style={{position: 'absolute', transform: [{translateX}, {translateY}]}} />) :
        <Ionicons name={shape} size={diameter} color={line.key === 'black' ? c.white : c.ink} allowFontScaling={false} />}
    </View>
    <Ionicons name={shape} size={diameter} color={line.color} allowFontScaling={false} />
  </View>;
}

function Chart({lines, levels, n, current}: {
  lines: Line[]; levels: {at: number; label: string | number}[]; n: number; current: number;
}) {
  const {fontScale} = useWindowDimensions();
  const [width, setWidth] = useState(0);
  const height = 114 * Math.max(1, fontScale);
  const ends = lines.map(reached);
  const step = n === 1 ? 0 : width / (n - 1);

  // The icons of requirements completed in the same generation, or too close to it, stand on top of one another.
  const rows: number[] = [];
  ends.forEach((end, i) => {
    const near = (row: number) => ends.some((other, j) => j < i && rows[j] === row &&
      (other === end || width > 0 && Math.abs(other - end) * step < iconSize + 2));
    let row = end < 0 ? -1 : 0;
    while (row >= 0 && near(row)) row++;
    rows.push(row);
  });
  const room = 19 * (Math.max(...rows) + 1);
  const x = (i: number) => n === 1 ? width / 2 : step * i;
  const y = ({low, high}: Line, value: number) => height * (high - value) / (high - low);
  const interval = Math.max(1, Math.ceil(30 * fontScale / step));
  return <View aria-hidden style={{marginTop: 10 + room, paddingLeft: 38 * fontScale, paddingRight: 14 * fontScale,
    marginBottom: 30 * fontScale}}>
    <View testID={'review.chart.' + lines[0].key} style={{height}} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
      {levels.map(({at, label}) => <View key={at} style={[s.rule, {top: height * (1 - at)}]}>
        <Text style={[s.tick, {top: -8 * fontScale, right: '100%', marginRight: 7}]}>{label}</Text>
      </View>)}
      {width > 0 && <>
        <View testID={'review.highlight.' + lines[0].key} style={[s.highlight, {left: x(current - 1) - 8}]} />
        {lines.map((line, place) => <React.Fragment key={line.rowKey ?? line.key}>
          {line.values.map((value, i) => {
            if (value === undefined) return null;
            const previous = line.values[i - 1];
            const color = line.key === 'black' ? c.metal : line.color;
            const dash = line.goal && dashes[line.goal];

            // A completed requirement needs no more marks, which would cover the other lines at the goal.
            const marked = ends[place] < 0 || i <= ends[place] || previous === undefined;
            const dy = previous === undefined ? 0 : y(line, value) - y(line, previous);
            const length = Math.hypot(step, dy);
            return <React.Fragment key={i}>
              {previous !== undefined && <View testID={'review.line.' + line.key + '.' + i} style={{
                position: 'absolute', backgroundColor: dash ? undefined : color, height: 2, width: length,
                left: x(i) - (step + length) / 2, top: y(line, value) - dy / 2 - 1,
                transform: [{rotate: Math.atan2(dy, step) + 'rad'}], flexDirection: 'row', justifyContent: 'space-around',
              }}>
                {dash && Array.from({length: Math.max(1, Math.round(length / (dash[0] + dash[1])))}, (_, j) =>
                  <View key={j} style={{width: dash[0], height: 2, backgroundColor: color}} />)}
              </View>}
              {marked && <View testID={'review.point.' + line.key + '.' + i}
                style={[s.point, {left: x(i) - 7, top: y(line, value) - 7}]}>
                <Point line={line} selected={i === current - 1} />
              </View>}
            </React.Fragment>;
          })}
        </React.Fragment>)}
        {lines.map((line, i) => line.goal && ends[i] >= 0 && <View key={line.key} testID={'review.goal.' + line.key}
          style={{position: 'absolute', left: x(ends[i]) - iconSize / 2, top: -27 - 19 * rows[i]}}>
          <BoardIcon name={line.goal} size={iconSize} />
        </View>)}
        {Array.from({length: n}, (_, i) => {
          if (i !== 0 && i !== n - 1 && (i % interval || n - 1 - i < interval)) return null;
          return <Text key={i} testID={'review.tick.' + (i + 1)} style={[s.tick, {left: x(i) - 15 * fontScale, width: 30 * fontScale, top: height + 9,
            textAlign: 'center', color: i === current - 1 ? c.white : c.muted}]}>{i + 1}</Text>;
        })}
      </>}
    </View>
  </View>;
}

export function Pace({data, current, jump}: {data: Review; current: number; jump: (value: number) => void}) {
  const {fontScale} = useWindowDimensions();
  const [picking, toggle] = useState(false);
  const trigger = React.useRef<React.ComponentRef<typeof View>>(null);
  const {n, globals, rows, hasHistory} = data;
  if (!hasHistory) return <Text testID="review.pace" style={type.body}>Generation history is unavailable for this game.</Text>;
  const points = rows.flatMap(row => row.values.filter(v => v !== undefined));
  const low = Math.floor(Math.min(...points) / 10) * 10;
  const high = Math.max(low + 10, Math.ceil(Math.max(...points) / 10) * 10);
  const lines = rows.map((row, shape) => ({...row, shape, key: row.color, color: playerColors[row.color], low, high}));
  const goals = globals.map((g, shape) => ({...g, shape, color: colors[g.key], goal: g.key}));
  const plotted = goals.filter(g => g.values.some(v => v !== undefined));
  const final = current === n;
  function reading(series: Series, unit = '') {
    const sample = series.values[current - 1];
    if (sample !== undefined) return sample + unit;
    return final && Number.isSafeInteger(series.total) ? 'Final ' + series.total + unit : 'Unavailable';
  }
  function pick(value: number, fromMenu = false) {
    toggle(false);
    jump(value);
    if (fromMenu) requestAnimationFrame(() => focusOn(trigger.current));
  }
  return <View style={{gap: 12}} testID="review.pace">
    <View style={s.row}>
      <Tool testID="review.previous" label="Previous generation" icon="chevron-back" disabled={current <= 1}
        onPress={() => pick(current - 1)} />
      <Control ref={trigger} testID="review.generation" accessibilityLabel={'Generation ' + current} accessibilityRole="button"
        accessibilityState={{expanded: picking}} onPress={() => toggle(!picking)} style={[s.row, {flexShrink: 1, paddingHorizontal: 10}]}>
        <Text numberOfLines={1} adjustsFontSizeToFit style={[type.heading, {flexShrink: 1}]}>
          {fontScale >= 1.5 ? 'Gen' : 'Generation'} {current}
        </Text>
        <Ionicons name={picking ? 'chevron-up' : 'chevron-down'} color={c.mint} size={16} />
      </Control>
      <Tool testID="review.next" label="Next generation" icon="chevron-forward" disabled={final}
        onPress={() => pick(current + 1)} />
    </View>
    {picking && <View style={[s.row, {flexWrap: 'wrap', justifyContent: 'flex-start'}]}>
      {Array.from({length: n}, (_, i) => <Control key={i} accessibilityRole="button"
        accessibilityLabel={'Go to generation ' + (i + 1)} accessibilityState={{selected: i + 1 === current}}
        style={{minWidth: layout.tap, alignItems: 'center', justifyContent: 'center'}} onPress={() => pick(i + 1, true)}>
        <Text style={[type.head, {color: i + 1 === current ? c.cyan : c.muted}]}>{i + 1}</Text>
      </Control>)}
    </View>}
    <View style={s.panel}>
      <View style={[s.row, {flexWrap: 'wrap'}]}>
        <Text style={type.heading} accessibilityRole="header">Victory points</Text>
        <Text style={type.label}>{final ? 'Final' : 'End of gen ' + current}</Text>
      </View>
      <View style={[s.row, {flexWrap: 'wrap'}]}>
        {lines.map(line => <View key={line.rowKey} accessible accessibilityLabel={line.name + ', ' + reading(line, ' VP')}
          style={[s.row, {flexShrink: 1}]}>
          <Point line={line} />
          <Text style={[type.body, {flexShrink: 1}]}>{line.name} <Text style={type.head}>{reading(line)}</Text></Text>
        </View>)}
      </View>
      {!!points.length && <Chart lines={lines} n={n} current={current}
        levels={[{at: 1, label: high}, {at: 0.5, label: Math.round((high + low) / 2)}, {at: 0, label: low}]} />}
    </View>
    <View style={s.panel}>
      <View style={[s.row, {flexWrap: 'wrap'}]}>
        {goals.map(g => <View key={g.key} style={s.row} accessible accessibilityLabel={g.label + ', ' + reading(g, g.unit)}>
          <Point line={g} />
          <BoardIcon name={g.key} size={20} />
          <Text style={type.head}>{reading(g, g.unit)}</Text>
        </View>)}
      </View>
      {!!plotted.length && <Chart lines={plotted} n={n} current={current}
        levels={[{at: 1, label: 'Goal'}, {at: 0, label: 'Start'}]} />}
    </View>
    <Text style={type.small}>Earlier scores include any projected awards at the end of each generation. Final scores include final greenery.</Text>
  </View>;
}

const s = StyleSheet.create({
  row: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6},
  panel: {padding: 14, backgroundColor: c.panel, borderRadius: layout.radius, gap: 10},
  rule: {position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: c.line},
  tick: {position: 'absolute', fontSize: size.caption, color: c.muted, fontVariant: ['tabular-nums']},
  outline: {...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center'},
  point: {position: 'absolute', width: 14, height: 14, alignItems: 'center', justifyContent: 'center', zIndex: 1},
  highlight: {position: 'absolute', top: -6, bottom: -6, backgroundColor: c.lens, width: 16, borderRadius: 6},
});
