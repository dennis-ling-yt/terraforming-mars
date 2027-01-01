import React, {useRef, useState} from 'react';
import {Text, View} from './Phone';
import {AccessibilityInfo, Modal, Platform, ScrollView, StyleSheet, useWindowDimensions} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import {c, display, layout, phoneScale, playerColors, size, type} from './design';
import {contentWidth} from './presentation';
import {BoardIcon} from './GameIcon';
import {keepTouch} from './gameSwipes';
import {Control, Backdrop, Tool} from './UI';
import {categories} from './standings';
import {useRowFocus} from './Players';
import {review, type Review} from './gameReview';
import type {PlayerView} from './game';
import {nameParts, nameWidth} from './shortName';
import {Pace} from './ReviewPace';
import {focusOn} from './FilterSheet';
import {guardNextPress, pressGuard} from './turnDraft';
import {copyWords, useCopyGame} from './copyGame';
import {LoadGame} from './navigation';

const scoreLabels = [...Object.values(categories), 'Total VP'];
const namePadding = 3;
const totalIndex = scoreLabels.length - 1;
const art = ['tr', 'flag', 'trophy', 'greenery', 'city', 'cards'];
const unavailable = {value: '?', spoken: 'Unavailable'};

function Scores({data}: {data: Review}) {
  const {rows, moments, n, notes} = data;
  const showResponses = rows.some(r => r.responseValues);
  const labels = showResponses ? [...scoreLabels, 'Time to respond', 'Responses'] : scoreLabels;
  const {width, fontScale} = useWindowDimensions();
  const scale = Math.max(1, fontScale);
  const labelWidth = 136 * scale;
  const viewport = contentWidth(width) - labelWidth;
  const minimum = Math.max(68, ...rows.map(row => 10 + 8 * Math.min(10, row.name.length)),
    ...rows.flatMap(row => row.responseValues?.map(v => 4 + 11 * v.value.length) ?? [])) * scale;
  const stacked = scale >= 1.5 || viewport < minimum ||
    (Platform.OS === 'web' && !globalThis.CSS?.supports?.('grid-template-rows', 'subgrid'));

  const missing = stacked ? [] : rows.filter(r => !r.scores).map(r => r.name);
  const visible = Math.max(1, Math.min(rows.length, Math.floor(viewport / minimum)));
  const column = viewport / visible;
  const overflow = visible < rows.length;

  // A name part too long for its column is set up to a sixth smaller, and only then breaks. A short one only gets smaller.
  const room = stacked ? Infinity : (column - 2 * namePadding) / (type.strong.fontSize * scale * phoneScale(width));
  const parts = rows.map(row => nameParts(row.name, room * 6 / 5));
  const nameSize = type.strong.fontSize * Math.min(1, room / Math.max(...parts.flat().map(nameWidth)));

  // Browser text can wrap independently of fontScale. Share each row through both scroll wrappers.
  const grid = Platform.OS === 'web' && !stacked ? {
    display: 'grid', gridTemplateColumns: `${labelWidth}px minmax(0, 1fr)`,

    // Let an inset scrollbar take its own space below the final divider.
    gridTemplateRows: `repeat(${labels.length + 1}, max-content)${overflow ? ' auto' : ''}`,
  } as object : undefined;
  const sharedRows = grid && {display: 'grid', gridTemplateRows: 'subgrid', gridRow: '1 / -1'} as object;
  const playerGrid = grid && {...sharedRows, gridTemplateColumns: `repeat(${rows.length}, ${column}px)`} as object;

  const {row, focus} = useRowFocus(viewport);
  const winners = rows.filter(r => r.rank === 1);
  const margin = rows[0].total !== undefined && rows[1].total !== undefined ? rows[0].total - rows[1].total : 0;
  const title = !winners.length ? 'Ranking unavailable' : winners.map(r => r.name).join(', ') +
    (winners.length > 1 ? ' tie for first' : ' wins' + (margin > 0 ? ' by ' + margin + ' VP' : ''));
  const cell = (i: number) => [s.cell, {minHeight: 40 * scale}, i === totalIndex && s.total];
  function label(i: number) {
    const icon = art[i];
    return <View style={[s.row, {paddingLeft: 8, gap: 4}, stacked && {flex: 1, minWidth: 136}]} aria-hidden={!stacked}>
      {icon === 'flag' || icon === 'trophy' ? <Ionicons name={icon} size={16} color={c.gold} /> :
        icon && <BoardIcon name={icon} size={17} />}
      <Text style={[i === totalIndex ? type.strong : s.metric, {flexShrink: 1}]}>{labels[i]}</Text>
    </View>;
  }
  const columns = rows.map(({rowKey, name, color, rank, shared, scores, total, computer, responseValues}, index) => {
    const rankLabel = rank === undefined ? undefined : (shared ? 'Tied #' : '#') + rank;
    const reveal = !stacked && overflow ? focus : undefined;
    function reading(i: number) {
      if (i > totalIndex) {
        if (computer) return {value: 'N/A', spoken: 'Not tracked for computers'};
        return responseValues?.[i - scoreLabels.length] ?? unavailable;
      }
      const value = i === totalIndex ? total : scores?.[i];
      return value == null ? unavailable : {value, spoken: value + (i === totalIndex ? '' : ' VP')};
    }
    return <View key={rowKey} testID={'review.' + color} style={stacked ? s.panel : {...sharedRows, width: column}}>
      <View style={s.person} accessible accessibilityRole="header" accessibilityLabel={[name, rankLabel].filter(Boolean).join(', ')}
        focusable tabIndex={0} onFocus={reveal}>
        <Text style={[type.strong, {fontSize: nameSize, textAlign: 'center', maxWidth: '100%'}]}>
          {parts[index].join('\u200b')}
        </Text>
        <View style={s.row}>
          <View style={[s.mark, {backgroundColor: playerColors[color]}]} />
          {rankLabel && <Text style={type.small}>{rankLabel}</Text>}
        </View>
      </View>
      {labels.map((metric, i) => {
        const final = i === totalIndex;
        const response = i > totalIndex;
        if (stacked && response && !responseValues) return null;
        if (stacked && !scores && i < totalIndex) return i === 0 ?
          <Text key={metric} style={[type.body, {paddingHorizontal: layout.gap}]}>Breakdown unavailable</Text> : null;
        const {value, spoken} = reading(i);
        return <View key={metric} style={[...cell(i), stacked && s.stacked]} accessible accessibilityRole="text"
          accessibilityLabel={name + ', ' + metric + ', ' + spoken}
          focusable tabIndex={0} onFocus={reveal}>
          {stacked && label(i)}
          <Text numberOfLines={response ? 1 : undefined} adjustsFontSizeToFit={response}
            style={[s.number, stacked && {textAlign: 'right', marginLeft: 'auto'}, final && type.heading, final && rank === 1 && {color: c.mint}]}>{value}</Text>
        </View>;
      })}
    </View>;
  });
  return <View testID="review.scores" style={s.stack}>
    <View style={s.row}>
      <View style={{flex: 1}}>
        {!!n && <Text style={type.label}>{n} {n === 1 ? 'generation' : 'generations'}</Text>}
        <Text style={type.title} numberOfLines={winners.length ? undefined : 2} adjustsFontSizeToFit={!winners.length}>{title}</Text>
      </View>
      {!!winners.length && <Ionicons name="trophy" size={32 * phoneScale(width)} color={c.gold} aria-hidden accessible={false} />}
    </View>
    {notes.map(note => <Text style={type.body} key={note}>{note}</Text>)}
    {stacked ? columns : <View style={[s.panel, grid ?? {flexDirection: 'row'}]}>
      <View testID="review.labels" style={{...sharedRows, width: labelWidth}}>
        <View style={[s.person, {alignItems: 'flex-start', paddingLeft: 8}, !overflow && {justifyContent: 'center'}]}>
          <Text style={type.strong}>Final VP</Text>
          {overflow && <View style={s.row}>
            <Text style={type.small}>{rows.length} players</Text>
            <Ionicons name="swap-horizontal" aria-hidden accessible={false} color={c.muted} size={15} />
          </View>}
        </View>
        {labels.map((key, i) => <View key={key} style={[...cell(i), {alignItems: 'flex-start'}]}>{label(i)}</View>)}
      </View>
      <ScrollView horizontal ref={row} testID="review.columns" scrollsToTop={false} scrollEnabled={overflow}
        style={sharedRows} contentContainerStyle={playerGrid}
        showsHorizontalScrollIndicator={overflow} indicatorStyle="white">
        {columns}
      </ScrollView>
    </View>}
    {missing.length > 0 && <Text style={type.body}>{missing.length === 1 ? missing[0] + ' · Breakdown unavailable' :
      'Breakdown unavailable for ' + missing.slice(0, -1).join(', ') + ' and ' + missing[missing.length - 1]}</Text>}
    {showResponses && <Text style={type.body}>Time away counts. Times overlap when players choose together. Responses count accepted answers.</Text>}
    {!!moments.length && <Text style={type.heading} accessibilityRole="header">Key moments</Text>}
    {moments.map((moment, i) => <View key={i} style={[s.row, {alignItems: 'flex-start', flexWrap: 'wrap'}]}>
      <Text style={[type.head, {color: c.mint}]}>Gen {moment.generation}</Text>
      <Text style={[type.body, {flexGrow: 1, flexBasis: 180}]}>{moment.text}</Text>
    </View>)}
  </View>;
}

function Heading({focus, copyable, close}: {focus: React.RefObject<React.ComponentRef<typeof View> | null>;
  copyable?: boolean; close: () => void}) {
  const {fontScale} = useWindowDimensions();
  const load = React.use(LoadGame);
  const {state, copy} = useCopyGame(load);
  const failed = state === 'failed';
  function retry() {
    void copy();
    requestAnimationFrame(() => focusOn(focus.current));
  }
  return <View style={[s.row, {justifyContent: 'space-between'}]}>
    <View style={{flex: 1, minHeight: layout.tap, justifyContent: 'center'}}>
      <View accessible accessibilityRole="header" ref={focus} aria-hidden={failed} style={failed && {opacity: 0}}>
        <Text numberOfLines={1} adjustsFontSizeToFit style={fontScale >= 1.5 ? s.fittedTitle : type.title}>Game review</Text>
      </View>
      {failed && <Control testID="review.retry" accessibilityRole="button" accessibilityLabel={copyWords.failed} onPress={retry}
        style={[StyleSheet.absoluteFill, {justifyContent: 'center'}]}>
        <Text numberOfLines={1} adjustsFontSizeToFit style={s.fittedBody}>{copyWords.failed}</Text>
      </Control>}
      {Platform.OS === 'web' && <Text testID="review.spoken" accessibilityLiveRegion="polite" style={s.spoken}>
        {state && copyWords[state]}
      </Text>}
    </View>
    {copyable && load && <Tool testID="review.copy" label={state === 'copied' ? copyWords.copied : 'Copy game'}
      icon={state === 'copied' ? 'checkmark-sharp' : 'copy-outline'} small={state !== 'copied'} busy={state === 'loading'} onPress={copy} />}
    <Tool testID="review.close" label="Close game review" icon="close" onPress={guardNextPress(close)} />
  </View>;
}

export default function ReviewSheet({view, close}: {view: PlayerView; close: () => void}) {
  const data = React.useMemo(() => review(view), [view]);
  const [tab, select] = useState('scores');
  const [selected, set] = useState<number>();
  const title = useRef<React.ComponentRef<typeof View>>(null);
  const {top, bottom} = useSafeAreaInsets();
  if (!data) return null;
  const current = Math.min(selected ?? data.n, data.n);
  function jump(n: number) {
    set(n);
    AccessibilityInfo.announceForAccessibility?.('Generation ' + n);
  }
  return <Modal visible animationType="none" onRequestClose={close} onShow={() => focusOn(title.current)}>
    <View accessibilityViewIsModal onTouchStart={keepTouch} onAccessibilityEscape={close} onStartShouldSetResponderCapture={pressGuard.captureRepeat}
      style={[s.sheet, {paddingTop: top}]}>
      <Backdrop />
      <Heading focus={title} copyable={view.copy} close={close} />
      <View style={s.row}>
        {['Scores', 'Pace'].map(label => {
          const key = label.toLowerCase();
          const color = tab === key ? c.cyan : c.muted;
          return <Control key={key} testID={'review.tab.' + key} accessibilityRole="tab" accessibilityLabel={label}
            accessibilityState={{selected: tab === key}} onPress={() => select(key)}
            style={[s.row, {flex: 1, justifyContent: 'center'}]}>
            <Ionicons name={key === 'scores' ? 'bar-chart-outline' : 'trending-up'} color={color} size={18} />
            <Text style={[type.head, {color, flexShrink: 1}]}>{label}</Text>
          </Control>;
        })}
      </View>
      <ScrollView key={tab} contentContainerStyle={{paddingBottom: bottom + layout.gutter}}>
        {tab === 'scores' ? <Scores data={data} /> : <Pace data={data} current={current} jump={jump} />}
      </ScrollView>
    </View>
  </Modal>;
}

const s = StyleSheet.create({
  sheet: {flex: 1, backgroundColor: c.bg, paddingHorizontal: layout.gutter, gap: 12, width: '100%',
    maxWidth: layout.maxWidth, alignSelf: 'center'},
  // No line height: with one, iOS shrinks a fitted line far too much at large text sizes.
  fittedTitle: {...display, fontSize: size.title},
  fittedBody: {fontSize: size.body, color: c.body},

  // A browser speaks only what changes in a place that was there before.
  spoken: {position: 'absolute', opacity: 0, pointerEvents: 'none'},
  stack: {gap: 14, paddingTop: 4},
  panel: {backgroundColor: c.panel, borderRadius: layout.radius, overflow: 'hidden'},
  row: {flexDirection: 'row', gap: 6, alignItems: 'center'},
  person: {flexGrow: 1, gap: 3, alignItems: 'center', justifyContent: 'flex-end', backgroundColor: c.raised, paddingVertical: 5, paddingHorizontal: namePadding},
  mark: {width: 10, height: 10, borderRadius: 5, borderWidth: 1, borderColor: c.body},
  metric: {fontSize: size.metric, color: c.body},
  number: {...display, fontSize: size.amount, fontVariant: ['tabular-nums']},
  cell: {alignItems: 'center', justifyContent: 'center', borderBottomWidth: 1, borderColor: c.line},
  total: {backgroundColor: c.revisionSurface},
  stacked: {flexDirection: 'row', columnGap: layout.gap, flexWrap: 'wrap', alignContent: 'center', justifyContent: 'space-between',
    minHeight: layout.tap, paddingVertical: layout.gap, paddingRight: 10},
});
