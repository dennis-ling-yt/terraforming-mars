import React, {useState} from 'react';
import {StyleSheet, Text, useWindowDimensions, View} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import type {CardResult} from './game';
import type {boardResult, CardAdvice, CardHint} from './cardAdvice';
import {BoardIcon} from './GameIcon';
import {ProductionPlate} from './CardFace';
import {faceScale} from './cardGuide';
import {fitBlockers} from './presentation';
import {c, faceLayout, layout, resources, size, type} from './design';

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

type Preview = NonNullable<ReturnType<typeof boardResult>>;

// boardResult checks freshness and the payout evidence. Only decorate amounts
// that have a resource symbol. Keep recorded and non-resource labels intact.
function ResultStamp({result, preview, warning}: {result: CardResult; preview: Preview; warning: boolean}) {
  const {when, amount, unit, production, limit} = result;
  const icon = unit === 'TR' ? 'tr' : Object.hasOwn(resources, unit) ? unit : undefined;
  const timing = when === 'copy' ? 'Copy' : when === 'action' ? 'Action' : undefined;
  return (
    <View testID="card.result" style={s.stamp}>
      {warning && <Triangle />}
      {icon && when !== 'played' ? <>
        {timing && <Text allowFontScaling={false} style={s.qualifier}>{timing}</Text>}
        {limit && <Text allowFontScaling={false} style={s.qualifier}>Up to</Text>}
        <View style={s.pair}>
          <Text allowFontScaling={false} style={s.amount}>{amount >= 0 ? '+' : ''}{amount}</Text>
          <BoardIcon name={icon} size={13} />
        </View>
        {production && <Text allowFontScaling={false} style={s.qualifier}>prod.</Text>}
      </> : <Text allowFontScaling={false} style={s.qualifier}>{preview.compact}</Text>}
    </View>
  );
}

type Props = {
  width: number; picker: boolean; locked?: boolean; advice?: CardAdvice; conditions?: CardHint[];
  result?: CardResult; preview?: Preview;
};

export function CardHintLine({width, picker, locked, advice, conditions, result, preview}: Props) {
  const {fontScale} = useWindowDimensions();
  const consequence = advice?.consequence;
  const warning = consequence?.kind === 'warning';
  const reasons = advice?.blockers ?? conditions ?? [];
  const blocked = advice?.playable === false || !!reasons.length;
  const hint = !preview?.explained && (warning || consequence?.kind === 'gain');
  // Never move a picker under a finger when a refresh expires its evidence.
  const [height, setHeight] = useState(0);
  if (!blocked && !preview && !hint && !locked && !height) return null;
  const margin = picker ? 1 : 2;
  const available = width - 2 * (faceLayout.edge + margin);
  const scale = Math.min(faceScale(fontScale), Math.max(size.compact / size.caption, available / 84));
  const fontSize = size.caption * scale;
  return (
    <View testID={preview?.explained ? 'card.hint' : undefined} style={{marginHorizontal: margin, minHeight: height}}
      onLayout={picker ? event => setHeight(event.nativeEvent.layout.height) : undefined}>
      {result && preview && <ResultStamp result={result} preview={preview} warning={preview.explained && warning} />}
      {blocked ? (
        <View style={s.ruled}>
          <Blockers key={JSON.stringify(reasons)} reasons={reasons} width={available} opening={!advice} scale={scale} />
        </View>
      ) : hint ? (
        <View style={[s.line, s.ruled, {gap: 4}]} testID="card.hint">
          {warning && <Triangle />}
          <Text allowFontScaling={false} style={[s.text, {fontSize, color: warning ? c.caution : c.ink}]}>{consequence.text}</Text>
          <HintIcons hint={consequence} width={14 * scale} />
        </View>
      ) : locked ? (
        <View style={s.ruled}>
          <Text allowFontScaling={false} style={[s.text, {fontSize, color: c.blocker, textAlign: 'center'}]}>Locked</Text>
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  stamp: {alignSelf:'flex-start', maxWidth:'100%', flexDirection:'row', flexWrap:'wrap', gap:2,
    alignItems:'center', marginLeft:3, marginBottom:5, padding:3, backgroundColor:c.payoutSurface,
    borderWidth:1, borderColor:c.payoutBorder, borderRadius:5},
  amount: {fontSize:size.small, fontWeight:'800', color:c.payoutText, fontVariant:['tabular-nums']},
  qualifier: {fontSize:size.caption, fontWeight:'600', color:c.payoutText, flexShrink:1},
  explanation: {flexDirection: 'row', gap: 8, alignItems: 'center'},
  line: {flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 2},
  pair: {flexDirection: 'row', alignItems: 'center', gap: 1},
  ruled: {borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.cardLine, minHeight: 28, justifyContent: 'center'},
  text: {fontSize: size.caption, fontWeight: '700', color: c.ink, fontVariant: ['tabular-nums']},
  production: {padding: 2, borderRadius: faceLayout.radius, overflow: 'hidden', backgroundColor: c.production},
  divider: {width: divider, height: 13, backgroundColor: c.cardLine, marginHorizontal: gap - 2},
  measure: {position: 'absolute', opacity: 0},
});
