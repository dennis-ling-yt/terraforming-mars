import React from 'react';
import {type LayoutChangeEvent, Platform, ScrollView, StyleSheet, Text, useWindowDimensions, View} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {c, display, layout, resources, size, type} from './design';
import {boardKey, seatNumber, viewerSeat, type PlayerView, type PublicPlayer} from './game';
import {BoardIcon} from './GameIcon';
import {keepTouch} from './gameSwipes';
import {balances} from './inventory';
import {productionColor, rosterPoints, SeatMark, seatName} from './Players';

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
        <Text style={[s.player, Platform.OS === 'web' && {minWidth: 0}]}>{name}</Text>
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
