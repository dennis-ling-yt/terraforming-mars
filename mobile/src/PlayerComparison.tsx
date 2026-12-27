import React, {useState} from 'react';
import {Text, View} from './Phone';
import {type LayoutChangeEvent, Platform, ScrollView, StyleSheet, useWindowDimensions} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {c, display, layout, phoneScale, resources, size, tags, type} from './design';
import {boardKey, boardSeat, seatNumber, viewerSeat, type PlayerView, type PublicPlayer, type Units} from './game';
import {BoardIcon} from './GameIcon';
import {Control} from './UI';
import {FilterSheet} from './FilterSheet';
import {guardNextPress} from './turnDraft';
import {useDetailFocus, useSheet} from './CardRow';
import {cardInfo} from './cards';
import {playerState} from './standings';
import {keepTouch, usePressVisit} from './gameSwipes';
import {balances} from './inventory';
import {Covered} from './navigation';
import {opponentName, productionColor, rosterPoints, SeatMark, seatName} from './Players';

type Cell = {
  key: string;
  label: string;
  spoken: string;
  amount?: number;
  production?: string;
  hidden?: boolean;
};

function metrics(view: PlayerView, player: PublicPlayer) {
  const cells: Cell[] = [];
  const visibility = view.game.gameOptions.showVP;
  const all = view.game.phase === 'end' || visibility === 'all';
  if (all || visibility === 'yours') {
    cells.push({key: 'vp', label: 'VP', spoken: 'Victory points', amount: rosterPoints(view, player)?.total,
      hidden: !all && !viewerSeat(view, player)});
  }
  cells.push({key: 'tr', label: 'TR', spoken: 'Terraform rating', amount: player.terraformRating},
    {key: 'cards', label: 'In hand', spoken: 'Cards in hand', amount: player.cardsInHandNbr});
  for (const balance of balances(player)) {
    const label = resources[balance.key].label;
    cells.push({...balance, label, spoken: balance.key === 'megacredits' ? 'Megacredits' : label});
  }
  return cells;
}

export function PlayerComparison({view}: {view: PlayerView}) {
  const {width, fontScale} = useWindowDimensions();
  const scale = Math.max(1, fontScale);
  const compact = width < 411;
  const seats = [...view.players].sort((a, b) => seatNumber(a.color) - seatNumber(b.color))
    .map(player => ({player, name: seatName(player), cells: metrics(view, player)}));
  const labels = Math.max(120, 10 + 100 * scale);
  const [measured, setMeasured] = React.useState(0);
  const available = measured || Math.min(width, layout.maxWidth) - 2 * layout.gutter;
  const viewport = available - labels;

  // Leave room for a name beside the seat mark and for the widest stock and signed rate.
  const words = seats.flatMap(({name}) => name.split(/\s+/));
  const nameWidth = 24 + 9 * Math.min(12, Math.max(...words.map(word => word.length)));
  const valueWidth = scale * Math.max(72, ...seats.flatMap(({cells}) => cells.map(({amount, production}) =>
    12 * String(amount ?? '?').length + 10 * (production?.length ?? 0) + 12)));
  const minimum = Math.max(scale * nameWidth, valueWidth);
  const stacked = fontScale >= 1.5 || viewport < minimum;
  const visible = Math.max(1, Math.min(seats.length, Math.floor(viewport / minimum)));
  const column = viewport / visible;
  const overflow = !stacked && visible < seats.length;
  const [heights, setHeights] = React.useState<Record<string, number>>({});
  const row = React.useRef<React.ComponentRef<typeof ScrollView>>(null);
  const focused = React.useRef(0);
  const reveal = () => {
    if (!overflow) return;
    const start = Math.max(0, Math.min(focused.current - Math.floor(visible / 2), seats.length - visible));
    row.current?.scrollTo?.({x: start * column, animated: false});
  };
  React.useLayoutEffect(reveal, [column, visible, seats.length, overflow]);
  if (!seats.length) return <View />;
  const heading = [s.heading, {minHeight: (compact ? 34 : 39) * scale}];
  const generation = <Text style={type.small} accessibilityLabel={'Current generation ' + view.game.generation}>
    Gen {view.game.generation}
  </Text>;

  // Web text can grow independently of fontScale. Measure the content so rows can also shrink.
  const align = Platform.OS === 'web' && !stacked;
  function measure(key: string, column: number) {
    if (!align) return;
    const id = key + column;
    return (event: LayoutChangeEvent) => {
      const target = Reflect.get(event.nativeEvent, 'target');
      const height = Math.ceil(target?.getBoundingClientRect?.().height ?? event.nativeEvent.layout.height);
      setHeights(previous => previous[id] === height ? previous : {...previous, [id]: height});
    };
  }
  const rowStyle = (cell: Cell, index: number) => {
    const divider = cell.key === 'cards';
    const natural = align ? Math.max(heights[cell.key + '0'] ?? 0,
      ...seats.map((_, i) => heights[cell.key + (i + 1)] ?? 0)) : 0;
    const minHeight = Math.max((compact ? 27 : 31) * scale, natural + (divider ? StyleSheet.hairlineWidth : 0));
    return [s.row, {minHeight}, index % 2 === 0 && s.stripe, divider && s.divider];
  };
  const metric = (cell: Cell) => <View style={[s.metric, stacked && {width: labels}]} aria-hidden onLayout={measure(cell.key, 0)}>
    {cell.key !== 'vp' && <BoardIcon name={cell.key} size={17 * scale} />}
    <Text style={s.label}>{cell.label}</Text>
  </View>;
  const columns = seats.map(({player, name, cells}, i) => {
    const seat = seatNumber(player.color);
    const id = 'comparison.' + player.color;
    const focus = () => {
      focused.current = i;
      reveal();
    };
    return <View key={boardKey(player) + ':' + i} testID={id} style={stacked ? s.panel : {width: column}}>
      <View testID={id + '.name'} style={[heading, s.name]} accessible accessibilityRole="header"
        accessibilityLabel={seat ? name + ', Seat ' + seat : name}
        focusable tabIndex={0} onFocus={focus}>
        <SeatMark color={player.color} />
        <Text numberOfLines={1} style={[s.player, Platform.OS === 'web' && {minWidth: 0}]}>{name}</Text>
      </View>
      {cells.map((cell, index) => {
        const {amount, production, key, hidden} = cell;
        const resource = 'production' in cell;
        const value = hidden ? 'Hidden' : Number.isFinite(amount) ? amount : undefined;
        const description = resource ? 'stock ' + (value ?? 'unavailable') + ', production ' + (production ?? 'unavailable') :
          value ?? 'unavailable';
        const color = productionColor(production);
        return <View key={key} testID={id + '.' + key} style={[...rowStyle(cell, index), stacked && s.stacked]}
          accessible accessibilityRole="text" accessibilityLabel={[name, cell.spoken, description].join(', ')}
          focusable tabIndex={0} onFocus={focus}>
          {stacked && metric(cell)}
          <View onLayout={measure(key, i + 1)} style={[s.pair, stacked && {flexBasis: valueWidth, flexGrow: 1, justifyContent: 'center'}]}>
            <Text style={hidden ? type.small : [s.amount, key === 'vp' && {color: c.gold}]}>{value ?? '?'}</Text>
            {resource && <Text style={[s.production, {color}]}>{production ?? '?'}</Text>}
          </View>
        </View>;
      })}
    </View>;
  });
  return <View testID="comparison.table" onTouchStart={keepTouch} style={{gap: layout.gap}}
    onLayout={event => setMeasured(event.nativeEvent.layout.width)}>
    <View style={s.title}>
      <Text accessibilityRole="header" style={type.heading}>Players</Text>
      <Text style={type.small}>Stock and production</Text>
    </View>
    {stacked ? <>{generation}{columns}</> : <View style={[s.panel, {flexDirection: 'row'}]}>
      <View testID="comparison.labels" style={{width: labels}}>
        <View style={[heading, s.generation]}>
          {generation}
          {overflow && <Ionicons aria-hidden accessible={false} allowFontScaling={false}
            name="swap-horizontal" color={c.muted} size={size.head} />}
        </View>
        {seats[0].cells.map((cell, index) =>
          <View key={cell.key} style={[...rowStyle(cell, index), s.pinned]}>{metric(cell)}</View>)}
      </View>
      <ScrollView ref={row} testID="comparison.scroll" horizontal scrollsToTop={false} scrollEnabled={overflow}
        snapToInterval={overflow ? column : undefined} decelerationRate="fast"
        showsHorizontalScrollIndicator={false} style={{flexGrow: 0}}>
        {columns}
      </ScrollView>
    </View>}
  </View>;
}

const s = StyleSheet.create({
  title: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 4},
  panel: {backgroundColor: c.panel, borderRadius: layout.radius, overflow: 'hidden'},
  heading: {flexGrow: 1, flexDirection: 'row', alignItems: 'center', paddingVertical: 5, gap: 5,
    borderBottomWidth: 1, borderBottomColor: c.line},
  generation: {paddingLeft: 10, gap: 8},
  name: {justifyContent: 'center', paddingHorizontal: 4},
  player: {fontSize: size.body, fontWeight: '700', color: c.white, textAlign: 'center', flexShrink: 1},
  row: {flexDirection: 'row', alignItems: 'center', justifyContent: 'center'},
  pinned: {justifyContent: 'flex-start', paddingLeft: 10},
  stacked: {justifyContent: 'space-between', flexWrap: 'wrap', paddingHorizontal: 10, gap: 4},
  stripe: {backgroundColor: c.stripe},
  divider: {borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.line},
  metric: {flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '100%'},
  label: {color: c.body, fontSize: size.metric, flexShrink: 1},
  pair: {flexDirection: 'row', alignItems: 'center', gap: 3},
  amount: {...display, fontSize: size.amount},
  production: {...display, fontSize: size.small},
});

function seatLabel(view: PlayerView, seat: PublicPlayer) {
  return (viewerSeat(view, seat) ? seatName(seat) + ' (you)' : opponentName(seat)) + ', Seat ' + seatNumber(seat.color);
}

export function PlayerSwitcher({view, player, select}: {
  view: PlayerView; player?: PublicPlayer; select: (player?: PublicPlayer) => void;
}) {
  const {width, fontScale} = useWindowDimensions();
  const covered = React.useContext(Covered);
  const visit = usePressVisit(view, covered);
  const name = (p: PublicPlayer) => viewerSeat(view, p) ? 'You' : opponentName(p);

  // Reserve the All button and gaps before measuring the player labels.
  const room = Math.min(layout.maxWidth, width) - 2 * layout.gutter - 56 - view.players.length;
  const available = room / Math.max(1, view.players.length);
  const [widths, setWidths] = useState<Record<string, number>>({});
  const key = (seat: PublicPlayer) => width + ':' + fontScale + ':' + name(seat);
  const scale = phoneScale(width);
  const label = [all.label, {fontSize: size.body}];
  const menu = view.players.some(p => {
    const textWidth = widths[key(p)] ?? name(p).length * size.body * scale * fontScale * 0.62;
    return available < Math.max(layout.tap, 16 + Math.ceil(textWidth));
  });
  const [open, show] = useSheet(player && boardKey(player));
  const trigger = useDetailFocus(open);
  function tab(seat?: PublicPlayer, index?: number) {
    const active = seat === player;
    const unique = !seat || boardSeat(view, boardKey(seat));
    return (
      <Control key={seat ? unique ? boardKey(seat) : index : 'all'} disabled={covered || !unique} testID={seat ? 'players.switch.' + seat.color : 'players.all'}
        accessibilityRole="tab" accessibilityLabel={seat ? seatLabel(view, seat) : 'All players'}
        accessibilityState={{selected: active}} onPress={guardNextPress(() => select(seat), visit)}
        style={[all.tab, !seat && all.allButton, active && all.active]}>
        {seat && <SeatMark color={seat.color} />}
        <Text style={[label, active && all.current]}>{seat ? name(seat) : 'All'}</Text>
      </Control>
    );
  }
  return (
    <View style={all.rail} testID="players.switcher" onTouchStart={keepTouch}>
      <View pointerEvents="none" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
        style={all.measure}>
        {view.players.map((p, i) => (
          <Text key={key(p) + i} testID={'players.measure.' + p.name} numberOfLines={1} style={[label, {flexShrink: 0}]}
            onLayout={e => {
              const measured = e.nativeEvent.layout.width;
              if (measured > 0) setWidths(old => old[key(p)] === measured ? old : {...old, [key(p)]: measured});
            }}>{name(p)}</Text>
        ))}
      </View>
      {tab()}
      {!menu ? view.players.map(tab) : (
        <Control testID="players.menu" disabled={covered} ref={trigger} accessibilityRole="button"
          accessibilityState={{expanded: open}} onPress={guardNextPress(() => show(true), visit)}
          accessibilityLabel={player ? 'Choose a player, ' + seatLabel(view, player) : 'Choose a player'}
          style={[all.tab, all.menu, player && all.active]}>
          {player && <SeatMark color={player.color} />}
          <Text style={[label, all.pickerName, player && all.current]}>{player ? name(player) : 'Choose a player'}</Text>
          <Ionicons name="chevron-down" size={size.body} color={c.muted} />
        </Control>
      )}
      {open && <FilterSheet title="Choose a player" onClose={() => show(false)}>
        {close => view.players.map((p, i) => (
          <Control key={boardKey(p) + i} disabled={!boardSeat(view, boardKey(p))} testID={'players.switch.' + p.color} accessibilityRole="button"
            accessibilityLabel={seatLabel(view, p) + ', ' + p.terraformRating + ' TR'}
            accessibilityState={{selected: player === p}}
            onPress={event => close(event, () => {if (visit.live) select(p);})} style={all.person}>
            <SeatMark color={p.color} />
            <Text style={[type.strong, all.pickerName]}>{viewerSeat(view, p) ? seatName(p) + ' (you)' : opponentName(p)}</Text>
            <Text style={type.body}>{p.terraformRating} TR</Text>
            <Ionicons name={player === p ? 'checkmark' : 'chevron-forward'} size={size.head} color={c.muted} />
          </Control>
        ))}
      </FilterSheet>}
    </View>
  );
}

const modes = {overview: 'Overview', stock: 'Stock', production: 'Prod.', tags: 'Tags'};
type Mode = keyof typeof modes;
const tagOrder = ['science', 'plant', 'space', 'jovian', 'building', 'earth',
  'animal', 'microbe', 'power', 'city', 'wild', 'event'];
type Column = {key: string; label: string; text?: string; icon?: string};

function columns(view: PlayerView, mode: Mode): Column[] {
  if (mode === 'overview') {
    const result = [
      {key: 'tr', text: 'TR', label: 'Terraform rating'},
      {key: 'hand', text: 'Hand', label: 'Cards in hand'},
      {key: 'played', text: 'Played', label: 'Projects played'},
      {key: 'megacredits', text: 'M€', label: 'Megacredits'},
    ];
    if (view.game.phase === 'end' || view.game.gameOptions.showVP === 'all') {
      result.push({key: 'vp', text: 'VP', label: 'Victory points'});
    }
    return result;
  }
  if (mode === 'tags') return tagOrder.map(key => ({
    key, icon: 'tag-' + key, label: key === 'event' ? 'Events played' : tags[key].label,
  }));
  return (Object.keys(resources) as (keyof Units)[]).map(key => ({
    key, icon: resources[key].icon,
    label: (key === 'megacredits' ? 'M€' : resources[key].label) + (mode === 'production' ? ' production' : ''),
  }));
}

function values(view: PlayerView, player: PublicPlayer, mode: Mode): Record<string, number | string | undefined> {
  if (mode === 'overview') {
    const played = (player.tableau ?? []).filter(card => {
      const kind = cardInfo(card.name).type;
      return kind !== 'corporation' && kind !== 'prelude';
    }).length;
    return {tr: player.terraformRating, hand: player.cardsInHandNbr, played, megacredits: Number.isFinite(player.megacredits) ? player.megacredits : undefined,
      vp: rosterPoints(view, player)?.total};
  }
  if (mode === 'tags') return Object.fromEntries(tagOrder.map(key => [key, player.tags?.[key] ?? 0]));
  return Object.fromEntries(balances(player).map(item => [item.key, mode === 'production' ? item.production : item.amount]));
}

export function AllPlayers({view, select}: {view: PlayerView; select: (player: PublicPlayer) => void}) {
  const covered = React.useContext(Covered);
  const [mode, setMode] = useState<Mode>('overview');
  const [sort, setSort] = useState<string>();
  const {width, height, fontScale} = useWindowDimensions();
  const visit = usePressVisit(view, covered);
  const seated = viewerSeat(view);
  const fields = columns(view, mode);
  const active = fields.find(field => field.key === sort);
  const rows = view.players.map(player => ({player, cells: values(view, player, mode)}));

  // Sort both tag sections together. Ties preserve generation order.
  if (active) rows.sort((a, b) => {
    const x = a.cells[active.key], y = b.cells[active.key];
    if (x === undefined || y === undefined) return Number(x === undefined) - Number(y === undefined);
    return Number(y) - Number(x);
  });

  const overview = mode === 'overview';
  const usableWidth = Math.min(width, layout.maxWidth) - 2 * layout.gutter;
  const room = usableWidth / fontScale;
  const scale = phoneScale(width);

  // At larger text sizes split wide tables instead of clipping counts or names.
  const across = room >= 280 && usableWidth >= Math.min(6, fields.length) * layout.tap + 72 ? 6 : room >= 210 ? 3 : 2;
  const groups: Column[][] = [];
  for (let i = 0; i < fields.length; i += across) groups.push(fields.slice(i, i + across));

  // Size numeric columns first so names can use the remaining width.
  const ratio = across === 6 ? (overview ? 0.14 : 0.12) : across === 3 ? 0.20 : 0.29;
  const cell = {width: Math.max(layout.tap, Math.floor(usableWidth * ratio)), minWidth: layout.tap};
  const heading = {fontSize: size.small};
  return (
    <View testID="comparison">
      <View style={all.segments}>
        {(Object.keys(modes) as Mode[]).map(key => (
          <Control key={key} disabled={covered} testID={'comparison.' + key} accessibilityRole="tab"
            accessibilityLabel={key === 'production' ? 'Production' : modes[key]}
            accessibilityState={{selected: key === mode}} onPress={() => {
              if (!visit.live) return;
              setMode(key);
              setSort(undefined);
            }}
            style={[all.segment, {flexBasis: room < 280 ? '48%' : '23%'}]}>
            <Text style={[all.label, heading, key === mode && all.current]}>{modes[key]}</Text>
          </Control>
        ))}
      </View>
      {groups.map((group, index) => {
        const suffix = index ? '.' + index : '';
        return <View key={index}>
          <View style={all.row}>
            <Control testID={'comparison.reset' + suffix} accessibilityRole="button" disabled={covered || !active}
              accessibilityLabel={active ? 'Restore turn order' : 'Player'} onPress={() => {if (visit.live) setSort(undefined);}}
              style={[all.header, all.playerColumn, {alignItems: 'flex-start'}]}>
              <Text style={[type.small, heading]}>{active ? 'Reset' : 'Player'}</Text>
            </Control>
            {group.map(({key, label, icon, text}) => (
              <Control key={key} disabled={covered} testID={'comparison.sort.' + key} accessibilityRole="button"
                accessibilityLabel={active?.key === key ? label + ', descending. Restore turn order' : 'Sort by ' + label}
                accessibilityState={{selected: active?.key === key}} onPress={() => {if (visit.live) setSort(active?.key === key ? undefined : key);}}
                style={[all.header, cell, active?.key === key && all.sorted]}>
                {icon ? <BoardIcon name={icon} size={20 * scale} /> : <Text style={[type.small, heading]}>{text}</Text>}
              </Control>
            ))}
          </View>
          {rows.map(({player, cells}, i) => {
            const unique = boardSeat(view, boardKey(player));
            const status = overview && view.game.phase !== 'end' && view.game.passedPlayers && playerState(view, player);
            return (
              <Control key={unique ? boardKey(player) : i} disabled={covered || !unique || !seated} testID={'comparison.row.' + player.color + suffix} accessibilityRole="button"
                accessibilityLabel={[seatLabel(view, player), status, ...group.map(f => f.label + ' ' + (cells[f.key] ?? 'unavailable'))]
                  .filter(Boolean).join(', ')} accessibilityHint={seated && unique ? 'Open board' : undefined}
                onPress={guardNextPress(() => {if (seated && unique) select(player);}, visit)}
                style={[all.row, {minHeight: height <= 650 ? layout.tap : 55 * scale}]}>
                <View style={[all.identity, all.playerColumn]}>
                  <SeatMark color={player.color} />
                  <View style={all.grow}>
                    <Text numberOfLines={1} style={[all.name, {fontSize: size.body}]}>{viewerSeat(view, player) ? 'You' : opponentName(player)}</Text>
                    {!!status && <Text style={[all.status, heading]}>{status}</Text>}
                  </View>
                </View>
                {group.map(({key}) => (
                  <View key={key} style={[all.cell, cell, active?.key === key && all.focused]}>
                    <Text style={[all.name, all.value, {fontSize: size.body}]}>{cells[key] ?? '?'}</Text>
                  </View>
                ))}
              </Control>
            );
          })}
        </View>;
      })}
      <Text style={[type.small, all.note]} accessibilityLiveRegion="polite">
        {active ? 'Sorted by ' + active.label + ' · Tap Reset for turn order.' :
          seated ? 'Tap a column to sort or a player to open their board.' : 'Tap a column to sort.'}
      </Text>
      {mode === 'production' && <Text style={type.small}>M€ production excludes TR.</Text>}
    </View>
  );
}

const all = StyleSheet.create({
  grow: {flex: 1},
  pickerName: {flex: 1, minWidth: 0},
  measure: {position: 'absolute', left: 0, right: 0, top: 0, flexDirection: 'row', overflow: 'hidden',
    opacity: 0, height: 1},
  rail: {flexDirection: 'row', marginHorizontal: layout.gutter, gap: 1, marginBottom: 2},
  tab: {flex: 1, minHeight: layout.tap, alignItems: 'center', justifyContent: 'center', gap: 4,
    flexDirection: 'row', borderBottomWidth: 2, borderColor: c.line},
  allButton: {maxWidth: 56},
  active: {borderBottomColor: c.cyan},
  label: {fontSize: size.small, fontWeight: '600', color: c.muted, textAlign: 'center', flexShrink: 1},
  current: {color: c.cyan},
  menu: {justifyContent: 'space-between', paddingHorizontal: 10, borderBottomWidth: 1},
  person: {gap: layout.gap, flexDirection: 'row', alignItems: 'center', minHeight: 54, paddingHorizontal: layout.gap},
  segments: {flexDirection: 'row', flexWrap: 'wrap', gap: 2, padding: 2},
  segment: {flexGrow: 1, minHeight: layout.tap, justifyContent: 'center', alignItems: 'center'},
  row: {flexDirection: 'row', borderBottomWidth: 1, borderColor: c.line},
  header: {justifyContent: 'center', alignItems: 'center', minHeight: layout.tap},
  sorted: {borderBottomWidth: 2, borderColor: c.mint, backgroundColor: c.revisionSurface},
  playerColumn: {flex: 1, minWidth: 0},
  identity: {flexDirection: 'row', gap: 6, paddingVertical: 4, alignItems: 'center'},
  name: {color: c.white, fontSize: size.small, fontWeight: '600'},
  status: {fontSize: size.caption, color: c.muted},
  cell: {justifyContent: 'center', alignItems: 'center'},
  focused: {backgroundColor: c.revisionSurface},
  value: {fontVariant: ['tabular-nums'], textAlign: 'center'},
  note: {marginTop: 12},
});
