import React, {useState} from 'react';
import {StyleSheet, Text, useWindowDimensions, View} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import type {CardAdvice, CardHint} from './cardAdvice';
import {BoardIcon} from './GameIcon';
import {ProductionPlate} from './CardFace';
import {faceScale} from './cardGuide';
import {fitBlockers} from './presentation';
import {c, faceLayout, layout, size, type} from './design';

type Result = NonNullable<CardAdvice['consequence']>;

function Triangle() {
  return (
    <View testID="card.triangle" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Ionicons allowFontScaling={false} name="warning" size={17} color={c.minimum} />
      <Ionicons allowFontScaling={false} name="warning-outline" size={17} color={c.caution} style={StyleSheet.absoluteFill} />
    </View>
  );
}

export function Consequence({result}: {result: Result}) {
  const warning = result.kind === 'warning';
  if (result.payout) return (
    <View style={[s.explanation, {flexWrap: 'wrap', justifyContent: 'space-between'}]}>
      <Text style={type.small}>{result.payout[0]} </Text>
      <Text style={[type.strong, {color: c.mint, marginLeft: 'auto', textAlign: 'right'}]}>{result.payout[1]}</Text>
    </View>
  );
  return (
    <View style={s.explanation} accessible accessibilityLabel={(warning ? 'Warning. ' : '') + (result.speech ?? result.detail)}>
      {warning && <Triangle />}
      <Text style={[type.body, {flex: 1}]}>{result.detail}</Text>
    </View>
  );
}

export function HintIcons({hint, width}: {hint: CardHint; width: number}) {
  const icons = hint.icons.map(name => <BoardIcon key={name} name={name} size={width} />);
  return hint.production ? <ProductionPlate style={s.production}>{icons}</ProductionPlate> : <>{icons}</>;
}

const gap = 5;
const divider = StyleSheet.hairlineWidth;

// Measure the actual glyphs and every possible remainder in the same font as the visible line.
function Blockers({reasons, width, opening, scale}: {reasons: CardHint[]; width: number; opening: boolean; scale: number}) {
  const [widths, setWidths] = useState<number[]>([]);
  const fontSize = size.caption * scale;
  const total = reasons.length;
  const textHint = opening && reasons.some(hint => !hint.icons.length);
  const inset = textHint ? layout.gap : 0;
  const {count, more} = fitBlockers(width - inset, reasons.map((_, i) => widths[i] ?? Infinity),
    n => widths[total + n - 1] ?? Infinity, textHint ? 2 : 2 * gap + divider);
  const parts = reasons.map(hint => (
    <>
      <Text allowFontScaling={false} style={[s.text, {fontSize, color: hint.production && hint.icons[0] === 'megacredits' ? c.ink : c.blocker}]}>
        {hint.text}
      </Text>
      <HintIcons hint={hint} width={12 * scale} />
    </>
  ));
  for (let i = 1; i < total; i++) parts.push(<Text allowFontScaling={false} style={[s.text, {fontSize}]}>+{i}</Text>);
  return (
    <View style={[s.line, {paddingRight: inset}]} testID="card.hint">
      {parts.map((part, i) => {
        const visible = i < count || (more > 0 && i === total + more - 1);
        return <React.Fragment key={i}>
          {visible && !textHint && i > 0 && <View style={s.divider} />}
          <View style={[s.pair, !visible && s.measure]} testID="card.measure" onLayout={event => {
            const value = event.nativeEvent.layout.width;
            setWidths(prev => {
              if (prev[i] === value) return prev;
              const next = prev.slice();
              next[i] = value;
              return next;
            });
          }}>{part}</View>
        </React.Fragment>;
      })}
      {!count && <Text allowFontScaling={false} style={[s.text, {fontSize, color: c.blocker}]}>{opening ? 'See rules' : 'Blocked'}</Text>}
    </View>
  );
}

type Props = {width: number; picker: boolean; selected?: boolean; locked?: boolean; advice?: CardAdvice; conditions?: CardHint[]};

export function CardHintLine({width, picker, selected, locked, advice, conditions}: Props) {
  const {fontScale} = useWindowDimensions();
  const result = advice?.consequence;
  const warning = result?.kind === 'warning';
  const gain = result?.kind === 'gain';
  const reasons = advice?.blockers ?? conditions ?? [];
  const blocked = advice?.playable === false || !!reasons.length;
  if (!picker && !blocked && !warning && !gain) return null;
  const margin = picker ? 1 : 2;
  const inner = width - 2 * (faceLayout.edge + margin);
  const paddingRight = picker ? layout.tap : 0;

  // The printed line can use the clear space inside the lens target, up to the glyph.
  const lens = picker ? 18 : 0;
  const available = inner - lens;
  const scale = Math.min(faceScale(fontScale), Math.max(size.compact / size.caption, available / 84));
  const height = 28;
  const fontSize = size.caption * scale;
  const line = selected ? (
    <View style={s.line}>
      <Ionicons allowFontScaling={false} name="checkmark-circle" size={12 * scale} color={c.cardCheck} />
      <Text allowFontScaling={false} style={[s.text, {fontSize, color: c.selectedText}]}>Selected</Text>
    </View>
  ) : blocked ? (
    <Blockers key={JSON.stringify(reasons)} reasons={reasons} width={available} opening={!advice} scale={scale} />
  ) : warning || gain ? (
    <View style={s.line} testID="card.hint">
      {warning && <Triangle />}
      <Text allowFontScaling={false} style={[s.text, {fontSize, color: warning ? c.caution : c.ink}]}>{result.text}</Text>
      <HintIcons hint={result} width={14 * scale} />
    </View>
  ) : locked ? (
    <Text allowFontScaling={false} style={[s.text, {fontSize, color: c.blocker, textAlign: 'center'}]}>Locked</Text>
  ) : null;
  return (
    <View testID={picker ? 'card.picker' : undefined} style={{height, marginHorizontal: margin}}>
      {line && <View style={{width: inner, height, paddingRight, justifyContent: 'center'}}>
        <View style={s.rule} />
        <View style={{marginRight: lens - paddingRight}}>{line}</View>
      </View>}
    </View>
  );
}

const s = StyleSheet.create({
  explanation: {flexDirection: 'row', gap: 8, alignItems: 'center'},
  line: {flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 2},
  pair: {flexDirection: 'row', alignItems: 'center', gap: 1},
  rule: {position: 'absolute', top: 0, left: 3, right: 3, height: divider, backgroundColor: c.cardLine},
  text: {fontWeight: '700', color: c.ink, fontVariant: ['tabular-nums']},
  production: {padding: 2, borderRadius: faceLayout.radius, overflow: 'hidden', backgroundColor: c.production},
  divider: {width: divider, height: 13, backgroundColor: c.cardLine, marginHorizontal: gap - 2},
  measure: {position: 'absolute', opacity: 0},
});
