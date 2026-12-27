import React, {useState} from 'react';
import {ScrollView, StyleSheet, Text, useWindowDimensions, View} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {seatNumber, type PlayerView, type PublicPlayer} from './game';
import {guardNextPress} from './turnDraft';
import {playerState} from './standings';
import {SeatMark} from './PlayerComparison';
import {GlassControl} from './Glass';
import {c, layout, size} from './design';

type Props = {view: PlayerView; player: PublicPlayer; select: (seat: PublicPlayer) => void};
const gap = 2;
const height = 46;
const line = 16;
// Two borders, horizontal padding, seat mark and gap before the text.
const inset = 2 + 10 + 8 + 2;
const tightInset = 2 + 6 + 8 + 2;

function wrapName(name: string) {
  const letters = Array.from(name);
  if (letters.length < 6) return name;
  const middle = Math.ceil(letters.length / 2);
  // Prefer a nearby separator, keeping the suffix intact for similar names.
  const boundary = [middle, middle - 1, middle + 1, middle - 2, middle + 2]
    .find(i => letters[i - 1] === '_' || letters[i - 1] === '-');
  letters.splice(boundary ?? middle, 0, '\n');
  return letters.join('');
}

// Give short labels equal shares of the remaining space after reserving wide ones.
function distribute(minimums: number[], room: number) {
  const widths = [...minimums];
  const order = widths.map((_, i) => i).sort((a, b) => widths[b] - widths[a]);
  order.forEach((i, rank) => {
    widths[i] = Math.max(widths[i], Math.floor(room / (widths.length - rank)));
    room -= widths[i];
  });
  return widths;
}

export function Seats(props: Props) {
  const {width, fontScale} = useWindowDimensions();
  const {view, player} = props;
  const key = JSON.stringify([fontScale, view.color, player.color, view.players.map(p => [p.color, p.name])]);
  return <MeasuredSeats {...props} key={key} available={Math.min(width, layout.maxWidth) - 2 * layout.gutter}
    fontScale={fontScale} />;
}

function MeasuredSeats({view, player, select, available, fontScale}: Props & {available: number; fontScale: number}) {
  const row = React.useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [measured, setMeasured] = useState<Record<string, number>>({});
  const seats = view.players;
  const own = seats.findIndex(p => p.color === view.color);
  const index = seats.findIndex(p => p.color === player.color);
  const rivals = seats.map((_, i) => i).filter(i => i !== own);
  const labels = seats.map((p, i) => i === own ? 'You' : p.name);
  const wrapped = labels.map(wrapName);
  const count = seats.length;
  const ready = labels.every((_, i) => measured[i] && measured['wrap' + i]);
  const compact = labels.map((_, i) => ready ? Math.min(measured[i], measured['wrap' + i]) : 0);
  const minimums = compact.map(n => Math.max(height, n + inset));
  const room = available - (count - 1) * gap;
  const fits = ready && minimums.reduce((sum, n) => sum + n, 0) <= room;
  const columns = rivals.length > 2 ? 2 : 1;
  const widest = Math.max(...rivals.map(i => compact[i]));
  const spaceForYou = available - columns * (widest + inset + gap);
  const ownWidth = Math.max(height + gap, (measured[own] ?? 0) + inset, Math.min(available < 300 ? 48 : 74, spaceForYou));
  const column = Math.floor((available - ownWidth) / columns) - gap;
  // Only the most crowded grid needs the narrower inset from the 320-point layout.
  const tight = column < widest + inset;
  const grid = ready && !fits && own >= 0 && rivals.length >= 2 && rivals.length <= 4 &&
    2 * line * fontScale <= height - 3 && column >= Math.max(height, widest + (tight ? tightInset : inset));
  // Keep a single scrollable row for accessibility sizes that cannot fit the grid.
  // Use the original equal-width row until both text measurements are available.
  const minimum = Math.max(64 * fontScale, height, ...(ready ? minimums : []));
  const overflow = !fits && !grid && count * minimum > available + gap;
  const viewport = available + gap - (overflow ? 16 : 0);
  const visible = Math.max(1, Math.min(count, Math.floor(viewport / minimum)));
  const stride = viewport / visible;
  const widths = fits ? distribute(minimums, room) : seats.map(() => stride - gap);
  const reveal = (i: number) => {
    const start = Math.max(0, Math.min(i - Math.floor(visible / 2), count - visible));
    if (overflow) row.current?.scrollTo?.({x: start * stride, animated: false});
  };
  React.useLayoutEffect(() => reveal(index), [index, stride, count, visible, overflow]);

  function button(i: number, width: number) {
    const seat = seats[i];
    const selected = index === i;
    const name = seat.name + (i === own ? ' (you)' : '');
    const status = playerState(view, seat);
    const space = width - (grid && tight ? tightInset : inset);
    const label = ready && measured[i] > space && measured['wrap' + i] < measured[i] ? wrapped[i] : labels[i];
    return <GlassControl testID={'seat.' + seat.color} key={seat.color} accessibilityRole="tab"
      accessibilityLabel={[name, 'Seat ' + seatNumber(seat.color), status].filter(Boolean).join(', ')}
      accessibilityHint={i === own ? undefined : 'Open board in Players'}
      accessibilityState={{selected}} onFocus={() => reveal(i)} onPress={guardNextPress(() => {reveal(i); select(seat);})}
      style={[s.seat, {width}, grid && tight && s.tight, selected && s.selected]}>
      <SeatMark color={seat.color} />
      <Text numberOfLines={ready ? undefined : 1} style={[s.name, selected && s.current]}>{label}</Text>
    </GlassControl>;
  }

  function measure(label: string, i: number, key: string) {
    return <Text key={key} testID={'cards.measure.' + key} style={[s.name, i === index && s.current, s.natural]}
      onLayout={e => {
        const width = Math.ceil(e.nativeEvent.layout.width);
        if (width > 0) setMeasured(old => old[key] === width ? old : {...old, [key]: width});
      }}>{label}</Text>;
  }
  return <View style={s.seats}>
    <View pointerEvents="none" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={s.measure}>
      {labels.map((label, i) => measure(label, i, String(i)))}
      {wrapped.map((label, i) => measure(label, i, 'wrap' + i))}
    </View>
    {grid ? <View testID="cards.seats" style={s.row}>
      {button(own, ownWidth)}
      <View testID="cards.rivals" style={s.rivals}>
        {[rivals.slice(0, columns), rivals.slice(columns)].map((group, j) =>
          <View key={j} style={s.row}>
            {group.map(i => button(i, group.length === 1 ? available - ownWidth - gap : column))}
          </View>)}
      </View>
    </View> : <ScrollView testID="cards.seats" ref={row} horizontal scrollsToTop={false}
      snapToInterval={overflow ? stride : undefined} decelerationRate="fast"
      contentContainerStyle={{gap}} keyboardShouldPersistTaps="handled">
      {widths.map((width, i) => button(i, width))}
    </ScrollView>}
    {overflow && <View testID="cards.overflow" aria-hidden>
      <Ionicons name="swap-horizontal" color={c.muted} size={16} />
    </View>}
  </View>;
}

const s = StyleSheet.create({
  seats: {marginHorizontal: layout.gutter, flexDirection: 'row', alignItems: 'center'},
  row: {flexDirection: 'row', gap},
  rivals: {gap},
  measure: {position: 'absolute', top: 0, left: 0, right: 0, height: 1, opacity: 0, overflow: 'hidden', flexDirection: 'row'},
  natural: {flexShrink: 0},
  seat: {flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 2, minHeight: height, paddingHorizontal: 5,
    borderRadius: layout.small, borderBottomWidth: 2},
  tight: {paddingHorizontal: 3},
  selected: {borderBottomColor: c.warning},
  name: {color: c.body, fontSize: size.small, lineHeight: line, flexShrink: 1, textAlign: 'center'},
  current: {color: c.warning, fontWeight: '700'},
});
