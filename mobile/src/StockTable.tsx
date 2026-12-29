import React from 'react';
import {Platform, ScrollView, StyleSheet, useWindowDimensions} from 'react-native';
import {Text, View} from './Phone';
import {c, layout, phoneScale, size} from './design';
import {boardKey, boardSeat, seatNumber, viewerSeat, type PlayerView, type PublicPlayer} from './game';
import {Control} from './UI';
import {focusOn} from './FilterSheet';
import {guardNextPress} from './turnDraft';
import {keepTouch, usePressVisit} from './gameSwipes';
import {balances, stockLabel} from './inventory';
import {opponentName, SeatMark, StockIcon, type StockColumn} from './Players';
import {Cover, useCover} from './cover';
import {ResourceCell, resourceWidths} from './ResourceCell';
import {playerState} from './standings';
import {shortName} from './shortName';

// Whether the resource table is open, and where the header puts it.
// A tap changes this alone, so the game under the table does not render.
export class StockState extends Cover {
  place: {top: number; heading?: StockColumn[]} = {top: 0};

  measure(place: Partial<StockState['place']>) {
    const next = {...this.place, ...place};
    if (next.top === this.place.top && next.heading === this.place.heading) return;
    this.place = next;
    this.notify();
  }
}

// Shows its children only while the table is open, or only while it is closed.
export function WhileStock({table, open, children}: {table: StockState; open: boolean; children: React.ReactNode}) {
  return useCover(table) === open ? children : undefined;
}

// Keeps readers, focus and touches off the screen behind the open table.
export function UnderStock({table, hidden, ...props}: React.ComponentProps<typeof View> & {table: StockState; hidden: boolean}) {
  const open = useCover(table);
  const inert = Platform.OS === 'web' ? (node: unknown) => {
    if (node instanceof window.HTMLElement) node.inert = open;
  } : undefined;
  return <View ref={inert} pointerEvents={hidden || open ? 'none' : 'auto'} aria-hidden={hidden || open} {...props} />;
}

export function StockTable({view, table: state, clearance, close, closed, select}: {
  select: (player: PublicPlayer) => void; closed: () => void;
  view: PlayerView; table: StockState; clearance: number; close: () => void;
}) {
  const {top, heading} = React.useSyncExternalStore(state.subscribe, () => state.place);
  const {width, fontScale} = useWindowDimensions();
  const visit = usePressVisit(view);
  const web = Platform.OS === 'web';
  const table = React.useRef<React.ComponentRef<typeof View>>(null);
  React.useLayoutEffect(() => {
    if (web) focusOn(table.current);
    return closed;
  }, [web, closed]);
  React.useEffect(() => {
    if (!web) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      close();
    };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [close, web]);
  const ratio = phoneScale(width);
  const scale = ratio * fontScale;
  const room = Math.min(width, layout.maxWidth) - 2 * layout.gutter;
  const others = view.players.filter(player => !viewerSeat(view, player));
  const columns = balances(view.thisPlayer).map(({key}) => ({key, ...resourceWidths(view.players, key, scale)}));

  // Keep the signs under the heading unless a wider rate needs the gutter or its neighbor's space.
  let aligned = heading?.slice();
  if (aligned) {
    const gap = (room - aligned.reduce((sum, cell) => sum + cell.width, 0)) / (aligned.length - 1);
    let spare = 0;
    for (let i = aligned.length - 1; i >= 0; i--) {
      const {width, rate} = aligned[i];
      const reserved = Math.max(rate, columns[i].rate - spare);
      aligned[i] = {width, rate: reserved};
      const leading = width - reserved - columns[i].amount - 2 * ratio;
      if (i === 0 && leading < 0) {
        aligned = undefined;
        break;
      }
      spare = leading + gap - 4;
    }
  }
  let iconSize = 18 * scale;
  const inset = 5 * ratio;
  const space = room - layout.gap * (columns.length - 1);
  let inline = aligned && aligned.reduce((sum, col) => sum + col.width, 0) <= space &&
    aligned.every(({width, rate}, i) => width - rate - columns[i].amount >= iconSize + inset && rate >= columns[i].rate);

  // Keep the amount next to its icon. Wider groups can borrow unused space from narrow ones.
  if (!inline) {
    const numbers = columns.map(({amount, rate}) => amount + rate + inset);
    const fit = (space - numbers.reduce((sum, width) => sum + width, 0)) / columns.length;
    if (fit >= 14 * scale) {
      iconSize = Math.min(iconSize, fit);
      const equal = space / columns.length;
      const even = Math.max(...numbers) + iconSize <= equal;
      aligned = columns.map(({amount}, i) => {
        const width = even ? equal : numbers[i] + iconSize;
        return {width, rate: width - amount - inset - iconSize};
      });
      inline = true;
    }
  }
  const gap = aligned ? 0 : layout.gap;
  const overflow = !aligned && columns.reduce((sum, col) => sum + col.minWidth, 0) + gap * (columns.length - 1) > room;
  return <View ref={table} testID="stock.table" onTouchStart={keepTouch} onAccessibilityEscape={close}
    role={web ? 'group' : undefined} accessibilityLabel={web ? 'Resource table' : undefined} tabIndex={web ? -1 : undefined}
    style={{position: 'absolute', top, left: 0, right: 0, bottom: 0, outlineWidth: web ? 0 : undefined}}>
    <Control testID="stock.dismiss" accessibilityRole="button" accessibilityLabel="Close resource table"
      onPress={guardNextPress(close, visit)} style={[StyleSheet.absoluteFill, {backgroundColor: c.shade}]} />
    <ScrollView scrollsToTop={false} keyboardShouldPersistTaps="handled"
      contentContainerStyle={{paddingBottom: layout.gap}} style={{flexGrow: 0, marginBottom: clearance, backgroundColor: c.bg}}>
      <ScrollView horizontal scrollEnabled={overflow} scrollsToTop={false} contentContainerStyle={s.content}>
        <View style={{flexGrow: 1}}>
          {others.map((player, index) => {
            const key = boardKey(player);
            const unique = boardSeat(view, key);
            const passed = !!view.game.passedPlayers && playerState(view, player) === 'Passed';
            return <Control key={unique ? key : index} testID={'stock.row.' + player.color} accessibilityRole="button"
              disabled={!unique} accessibilityHint="Open player board"
              onPress={guardNextPress(() => select(player), visit)}
              accessibilityLabel={[opponentName(player), passed && 'Passed', seatNumber(player.color) && 'Seat ' + seatNumber(player.color),
                ...balances(player).map(item => stockLabel(player, item))].filter(Boolean).join('. ')} style={s.row}>
              <View style={s.identity}>
                <SeatMark seat={player} passed={passed} scale={scale} />
                <Text style={[s.name, passed && {opacity: 0.76}]}>{shortName(view, player, (room - 20) / (size.body * scale * 0.7))}</Text>
              </View>
              <View style={{flexDirection: 'row', justifyContent: 'space-between', gap}}>
                {columns.map(({key, minWidth}, i) => (
                  <View key={key} style={[{alignItems: 'center', justifyContent: 'center'},
                    aligned ? {width: aligned[i].width} : {flex: 1, minWidth}]}>
                    <View style={inline && aligned ? {position: 'absolute', left: aligned[i].width - aligned[i].rate - columns[i].amount - inset - iconSize} : {minHeight: iconSize + 7 * scale}}>
                      <StockIcon player={player} resource={key} iconSize={iconSize} />
                    </View>
                    <ResourceCell player={player} players={view.players} resource={key} heading={aligned?.[i]} />
                  </View>
                ))}
              </View>
            </Control>;
          })}
        </View>
      </ScrollView>
    </ScrollView>
  </View>;
}

const s = StyleSheet.create({
  content: {flexGrow: 1, paddingHorizontal: layout.gutter},
  row: {borderBottomColor: c.line, borderBottomWidth: 1, paddingVertical: layout.gap},
  identity: {flexDirection: 'row', alignItems: 'center', gap: 6, paddingBottom: 4},
  name: {fontSize: size.body, fontWeight: '600', color: c.white},
});
