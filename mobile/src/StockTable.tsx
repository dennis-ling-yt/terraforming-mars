import React from 'react';
import {Platform, ScrollView, StyleSheet, useWindowDimensions, type ViewStyle} from 'react-native';
import {PhoneScale, Text, View} from './Phone';
import {c, layout, phoneScale, size} from './design';
import {contentWidth} from './presentation';
import {boardKey, boardSeat, seatNumber, viewerSeat, type PlayerView, type PublicPlayer} from './game';
import {Control} from './UI';
import {focusOn} from './FilterSheet';
import {guardNextPress} from './turnDraft';
import {keepTouch, usePressVisit} from './gameSwipes';
import {balances, stockLabel} from './inventory';
import {opponentName, SeatMark, StockIcon, stripSpacing, type StockColumn} from './Players';
import {Cover, Covered, LeftGame, useCover, useLatest} from './cover';
import {ResourceCell, resourceWidths} from './ResourceCell';
import {same} from './same';
import {afterScreen} from './afterScreen';
import {playerState} from './standings';
import {shortName} from './shortName';

// Whether the resource table is open, and where the header puts it.
// A tap changes this alone, so the game under the table does not render.
export class StockState extends Cover {
  // `spare` is the empty space the header leaves above the table.
  place: {top: number; spare: number; heading?: Array<StockColumn>} = {top: 0, spare: 0};

  // Covers the table itself while it is closed.
  readonly closed = new Cover(true);

  set(on: boolean) {
    super.set(on);
    this.closed.set(!on);
  }

  measure(place: Partial<StockState['place']>) {
    const next = {...this.place, ...place};
    if (same(next, this.place)) return;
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
  return <View ref={inert} collapsable={false} pointerEvents={hidden || open ? 'none' : 'auto'} aria-hidden={hidden || open} {...props} />;
}

type Props = {
  select: (player: PublicPlayer) => void; closed: () => void;
  view: PlayerView; table: StockState; clearance: number; close: () => void;
};

// Waits out of sight while closed, so a tap only has to show it.
//
// It is prepared a moment after the game appears. An open table always has the current game.
export function StockTable({view: current, table: state, clearance, close: dismiss, closed, select: choose}: Props) {
  const open = useCover(state);
  const place = React.useSyncExternalStore(state.subscribe, () => state.place);
  const settled = React.useDeferredValue(place);
  const [ready, setReady] = React.useState(false);
  const left = React.useContext(LeftGame);
  React.useEffect(() => afterScreen(() => {if (!left.covered) setReady(true);}), []);
  const behind = React.useDeferredValue(current);
  const view = open ? current : behind;
  const select = useLatest(choose);
  const close = useLatest(dismiss);
  const web = Platform.OS === 'web';
  const table = React.useRef<React.ComponentRef<typeof View>>(null);
  const list = React.useRef<React.ComponentRef<typeof ScrollView>>(null);
  const columns = React.useRef<React.ComponentRef<typeof ScrollView>>(null);
  React.useLayoutEffect(() => {
    if (!open) return;
    if (web) focusOn(table.current);
    return () => {
      list.current?.scrollTo?.({y: 0, animated: false});
      columns.current?.scrollTo?.({x: 0, animated: false});
      closed();
    };
  }, [open, web, closed]);
  React.useEffect(() => {
    if (!web || !open) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      close();
    };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [close, open, web]);
  if (!open && !ready) return;
  return <View ref={table} collapsable={false} testID={open ? 'stock.table' : 'stock.closed'} onTouchStart={keepTouch} onAccessibilityEscape={close}
    role={web ? 'group' : undefined} accessibilityLabel={web ? 'Resource table' : undefined} tabIndex={web ? -1 : undefined}
    pointerEvents={open ? 'auto' : 'none'} aria-hidden={!open}
    style={[{position: 'absolute', top: place.top, left: 0, right: 0, bottom: 0, outlineWidth: web ? 0 : undefined}, !open && offstage]}>
    <Covered value={false} by={state.closed}>
      <StockRows view={view} heading={(open ? place : settled).heading} spare={(open ? place : settled).spare} clearance={clearance} close={close} select={select} list={list} columns={columns} />
    </Covered>
  </View>;
}

const StockRows = React.memo(function StockRows({view, heading, spare, clearance, close, select, list, columns: sideways}: Omit<Props, 'closed' | 'table'> & {
  heading?: Array<StockColumn>; spare: number;
  columns: React.RefObject<React.ComponentRef<typeof ScrollView> | null>;
  list: React.RefObject<React.ComponentRef<typeof ScrollView> | null>;
}) {
  const {width, fontScale} = useWindowDimensions();
  const visit = usePressVisit(view);
  const ratio = phoneScale(width);
  const scale = ratio * fontScale;
  const room = contentWidth(width);
  const others = view.players.filter(player => !viewerSeat(view, player));
  const resources = balances(view.thisPlayer).map(({key}) => key);

  // Text the player enlarged gives way before a column does.
  const natural = resources.map(key => resourceWidths(view.players, key, scale).minWidth).reduce((sum, w) => sum + w, 0);
  const shrink = Math.max(1 / Math.max(1, fontScale), Math.min(1, (room - layout.gap * (resources.length - 1) - resources.length) / natural));
  const columns = resources.map(key => ({key, ...resourceWidths(view.players, key, scale * shrink)}));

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

  // Letters and digits start below the top of their line, and digits end above the bottom of theirs.
  const {inset: margin} = stripSpacing(width, fontScale);
  const text = size.body * scale;
  const paddingTop = Math.round(margin - 0.25 * text);
  const first = paddingTop - spare;
  const paddingBottom = Math.round(margin - (inline ? 0 : 0.18 * text * shrink));
  return <>
    <Control testID="stock.dismiss" accessibilityRole="button" accessibilityLabel="Close resource table"
      visit={visit} onPress={guardNextPress(close, visit)} style={[StyleSheet.absoluteFill, {backgroundColor: c.shade}]} />
    <ScrollView ref={list} scrollsToTop={false} keyboardShouldPersistTaps="handled"
      contentContainerStyle={{paddingBottom: layout.gap}} style={{flexGrow: 0, marginTop: Math.min(0, first), marginBottom: clearance, backgroundColor: c.bg}}>
      <ScrollView ref={sideways} horizontal scrollEnabled={overflow} scrollsToTop={false} contentContainerStyle={s.content}>
        <View style={{flexGrow: 1}}>
          {others.map((player, index) => {
            const key = boardKey(player);
            const unique = boardSeat(view, key);
            const passed = !!view.game.passedPlayers && playerState(view, player) === 'Passed';
            return <Control key={unique ? key : index} testID={'stock.row.' + player.color} accessibilityRole="button"
              disabled={!unique} accessibilityHint="Open player board"
              visit={visit} onPress={guardNextPress(() => select(player), visit)}
              accessibilityLabel={[opponentName(player), passed && 'Passed', seatNumber(player.color) && 'Seat ' + seatNumber(player.color),
                ...balances(player).map(item => stockLabel(player, item))].filter(Boolean).join('. ')} style={[s.row, {paddingTop: index ? paddingTop : Math.max(0, first), paddingBottom}]}>
              <View style={s.identity}>
                <SeatMark seat={player} passed={passed} scale={scale} />
                <Text style={[s.name, passed && {opacity: 0.76}]}>{shortName(view, player, (room - 20) / (size.body * scale * 0.7))}</Text>
              </View>
              <PhoneScale value={ratio * shrink}><View style={{flexDirection: 'row', justifyContent: 'space-between', gap}}>
                {columns.map(({key, amount, rate, minWidth}, i) => (
                  <View key={key} style={[{alignItems: 'center', justifyContent: 'center'},
                    aligned ? {width: aligned[i].width} : {flex: 1, minWidth}]}>
                    <View style={inline && aligned ? {position: 'absolute', left: aligned[i].width - aligned[i].rate - columns[i].amount - inset - iconSize} :
                      {minHeight: iconSize + 7 * scale, left: aligned && aligned[i].width / 2 - aligned[i].rate + (rate - amount) / 2 - ratio}}>
                      <StockIcon player={player} resource={key} iconSize={iconSize} />
                    </View>
                    <ResourceCell player={player} players={view.players} resource={key} heading={aligned?.[i]} shrink={shrink} />
                  </View>
                ))}
              </View></PhoneScale>
            </Control>;
          })}
        </View>
      </ScrollView>
    </ScrollView>
  </>;
}, same);

// Keeps its size out of sight, so nothing is laid out again when it returns.
export const offstage: ViewStyle = Platform.OS === 'web' ? {visibility: 'hidden'} as object : {transform: [{translateX: '100%'}]};

const s = StyleSheet.create({
  content: {flexGrow: 1, paddingHorizontal: layout.gutter},
  row: {borderBottomColor: c.line, borderBottomWidth: 1},
  identity: {flexDirection: 'row', alignItems: 'center', gap: 6, paddingBottom: 4},
  name: {fontSize: size.body, fontWeight: '600', color: c.white},
});
