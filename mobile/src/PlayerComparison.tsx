import React, {useState} from 'react';
import {Pressable, StyleSheet, Text, useWindowDimensions, View} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {FilterSheet} from './FilterSheet';
import {GlassControl} from './Glass';
import {guardNextPress} from './turnDraft';
import {useDetailFocus, useSheet} from './CardRow';
import {BoardIcon} from './GameIcon';
import {cardInfo} from './cards';
import {c, layout, resources, size, tags, type} from './design';
import {seatNumber, type PlayerView, type PublicPlayer, type Units} from './game';
import {balances} from './inventory';
import {playerColor} from './PlayMap';
import {playerState, visiblePoints} from './standings';

export function SeatMark({color}: {color: string}) {
  return <View style={[s.dot, {backgroundColor: playerColor(color)}, color === 'black' && {borderWidth: 1}]} />;
}

function seatLabel(view: PlayerView, seat: PublicPlayer) {
  return seat.name + (seat.color === view.color ? ' (you)' : '') + ', Seat ' + seatNumber(seat.color);
}

export function PlayerSwitcher({view, player, select}: {
  view: PlayerView; player?: PublicPlayer; select: (player?: PublicPlayer) => void;
}) {
  const {width, fontScale} = useWindowDimensions();
  const rivals = view.players.filter(p => p.color !== view.color);
  // Budget the All button, gaps, border, seat mark and label separately.
  // The hidden labels measure the natural width even while the menu is open.
  const room = Math.min(layout.maxWidth, width) - 2 * layout.gutter - 56 - rivals.length;
  const available = room / Math.max(1, rivals.length);
  const [widths, setWidths] = useState<Record<string, number>>({});
  const key = (name: string) => fontScale + ':' + name;
  const menu = player?.color === view.color || rivals.some(p => {
    const textWidth = widths[key(p.name)] ?? p.name.length * size.small * fontScale * 0.62;
    return available < Math.max(layout.tap, 16 + Math.ceil(textWidth));
  });
  const [open, show] = useSheet(player?.color);
  const trigger = useDetailFocus(open);
  function tab(seat?: PublicPlayer) {
    const active = seat?.color === player?.color;
    return (
      <GlassControl key={seat?.color ?? 'all'} testID={seat ? 'players.switch.' + seat.color : 'players.all'}
        accessibilityRole="tab" accessibilityLabel={seat ? seatLabel(view, seat) : 'All players'}
        accessibilityState={{selected: active}} onPress={guardNextPress(() => select(seat))}
        style={[s.tab, !seat && s.all, active && s.active]}>
        {seat && <SeatMark color={seat.color} />}
        <Text style={[s.label, active && s.current]}>{seat?.name ?? 'All'}</Text>
      </GlassControl>
    );
  }
  return (
    <View style={s.rail} testID="players.switcher">
      <View pointerEvents="none" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
        style={s.measure}>
        {rivals.map(({name}) => (
          <Text key={key(name)} testID={'players.measure.' + name} numberOfLines={1} style={[s.label, {flexShrink: 0}]}
            onLayout={e => {
              const measured = e.nativeEvent.layout.width;
              if (measured > 0) setWidths(old => old[key(name)] === measured ? old : {...old, [key(name)]: measured});
            }}>{name}</Text>
        ))}
      </View>
      {tab()}
      {!menu ? rivals.map(tab) : (
        <GlassControl testID="players.menu" ref={trigger} accessibilityRole="button"
          accessibilityState={{expanded: open}} onPress={guardNextPress(() => show(true))}
          accessibilityLabel={player ? 'Choose a player, ' + seatLabel(view, player) : 'Choose a player'}
          style={[s.tab, s.menu, player && s.active]}>
          {player && <SeatMark color={player.color} />}
          <Text style={[s.label, s.pickerName, player && s.current]}>{player ? player.color === view.color ? 'You' : player.name : 'Choose a player'}</Text>
          <Ionicons name="chevron-down" size={size.body} color={c.muted} />
        </GlassControl>
      )}
      {open && <FilterSheet title="Choose a player" onClose={() => show(false)}>
        {close => view.players.map(p => (
          <GlassControl key={p.color} testID={'players.switch.' + p.color} accessibilityRole="button"
            accessibilityLabel={seatLabel(view, p) + ', ' + p.terraformRating + ' TR'}
            accessibilityState={{selected: player?.color === p.color}}
            onPress={event => close(event, () => select(p))} style={s.person}>
            <SeatMark color={p.color} />
            <Text style={[type.strong, s.pickerName]}>{p.name}{p.color === view.color ? ' (you)' : ''}</Text>
            <Text style={type.body}>{p.terraformRating} TR</Text>
            <Ionicons name={player?.color === p.color ? 'checkmark' : 'chevron-forward'} size={size.head} color={c.muted} />
          </GlassControl>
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
    const played = player.tableau.filter(card => {
      const kind = cardInfo(card.name).type;
      return kind !== 'corporation' && kind !== 'prelude';
    }).length;
    return {tr: player.terraformRating, hand: player.cardsInHandNbr, played, megacredits: Number.isFinite(player.megacredits) ? player.megacredits : undefined,
      vp: visiblePoints(view, player)?.total};
  }
  if (mode === 'tags') return Object.fromEntries(tagOrder.map(key => [key, player.tags[key] ?? 0]));
  return Object.fromEntries(balances(player).map(item => [item.key, mode === 'production' ? item.production : item.amount]));
}

export function PlayerComparison({view, select}: {view: PlayerView; select: (player: PublicPlayer) => void}) {
  const [mode, setMode] = useState<Mode>('overview');
  const [sort, setSort] = useState<string>();
  const {width, height, fontScale} = useWindowDimensions();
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
  const compact = width < layout.compact;
  // At larger text sizes split wide tables instead of clipping counts or names.
  const across = room >= 280 && usableWidth >= Math.min(6, fields.length) * layout.tap + 72 ? 6 : room >= 210 ? 3 : 2;
  const groups: Column[][] = [];
  for (let i = 0; i < fields.length; i += across) groups.push(fields.slice(i, i + across));
  // Yoga reserves each minimum width before sharing free space between flex items.
  // Size the numeric columns first so the player gets the entire remainder.
  const ratio = across === 6 ? (overview ? 0.14 : 0.12) : across === 3 ? 0.20 : 0.29;
  const cell = {width: Math.max(layout.tap, Math.floor(usableWidth * ratio)), minWidth: layout.tap};
  const heading = {fontSize: compact ? size.caption : size.small};
  return (
    <View testID="comparison">
      <View style={s.segments}>
        {(Object.keys(modes) as Mode[]).map(key => (
          <GlassControl key={key} testID={'comparison.' + key} accessibilityRole="tab"
            accessibilityLabel={key === 'production' ? 'Production' : modes[key]}
            accessibilityState={{selected: key === mode}} onPress={() => {setMode(key); setSort(undefined);}}
            style={[s.segment, {flexBasis: room < 280 ? '48%' : '23%'}]}>
            <Text style={[s.label, key === mode && s.current]}>{modes[key]}</Text>
          </GlassControl>
        ))}
      </View>
      {groups.map((group, index) => {
        const suffix = index ? '.' + index : '';
        return <View key={index}>
          <View style={s.row}>
            <Pressable testID={'comparison.reset' + suffix} accessibilityRole="button" disabled={!active}
              accessibilityLabel={active ? 'Restore turn order' : 'Player'} onPress={() => setSort(undefined)}
              style={({pressed}) => [s.header, s.playerColumn, {alignItems: 'flex-start'}, pressed && s.pressed]}>
              <Text style={[type.small, heading]}>{active ? 'Reset' : 'Player'}</Text>
            </Pressable>
            {group.map(({key, label, icon, text}) => (
              <Pressable key={key} testID={'comparison.sort.' + key} accessibilityRole="button"
                accessibilityLabel={active?.key === key ? label + ', descending. Restore turn order' : 'Sort by ' + label}
                accessibilityState={{selected: active?.key === key}} onPress={() => setSort(active?.key === key ? undefined : key)}
                style={({pressed}) => [s.header, cell, active?.key === key && s.sorted, pressed && s.pressed]}>
                {icon ? <BoardIcon name={icon} size={18} /> : <Text style={[type.small, heading]}>{text}</Text>}
              </Pressable>
            ))}
          </View>
          {rows.map(({player, cells}) => {
            const status = overview && view.game.phase !== 'end' && playerState(view, player);
            return (
              <Pressable key={player.color} testID={'comparison.row.' + player.color + suffix} accessibilityRole="button"
                accessibilityLabel={[seatLabel(view, player), status, ...group.map(f => f.label + ' ' + (cells[f.key] ?? 'unavailable'))]
                  .filter(Boolean).join(', ')} accessibilityHint="Open board" onPress={guardNextPress(() => select(player))}
                style={({pressed}) => [s.row, {minHeight: height <= 650 ? layout.tap : 55}, pressed && s.pressed]}>
                <View style={[s.identity, s.playerColumn]}>
                  <SeatMark color={player.color} />
                  <View style={s.grow}>
                    <Text style={s.name}>{player.color === view.color ? 'You' : player.name}</Text>
                    {!!status && <Text style={s.status}>{status}</Text>}
                  </View>
                </View>
                {group.map(({key}) => (
                  <View key={key} style={[s.cell, cell, active?.key === key && s.focused]}>
                    <Text style={[s.name, s.value]}>{cells[key] ?? '?'}</Text>
                  </View>
                ))}
              </Pressable>
            );
          })}
        </View>;
      })}
      <Text style={[type.small, s.note]} accessibilityLiveRegion="polite">
        {active ? 'Sorted by ' + active.label + ' · Tap Reset for turn order.' : 'Tap a column to sort or a player to open their board.'}
      </Text>
      {mode === 'production' && <Text style={type.small}>M€ production excludes TR.</Text>}
    </View>
  );
}

const s = StyleSheet.create({
  grow: {flex: 1},
  pickerName: {flex: 1, minWidth: 0},
  pressed: {backgroundColor: c.lens},
  dot: {width: 8, height: 8, borderRadius: 4, borderColor: c.body},
  measure: {position: 'absolute', left: 0, right: 0, top: 0, flexDirection: 'row', overflow: 'hidden',
    opacity: 0, height: 1},
  rail: {flexDirection: 'row', marginHorizontal: layout.gutter, gap: 1, marginBottom: 2},
  tab: {flex: 1, minHeight: layout.tap, alignItems: 'center', justifyContent: 'center', gap: 4,
    flexDirection: 'row', borderBottomWidth: 2, borderRadius: layout.small, borderColor: c.line},
  all: {maxWidth: 56},
  active: {borderBottomColor: c.warning},
  label: {fontSize: size.small, fontWeight: '600', color: c.muted, textAlign: 'center', flexShrink: 1},
  current: {color: c.white},
  menu: {justifyContent: 'space-between', paddingHorizontal: 10, borderBottomWidth: 1},
  person: {gap: layout.gap, flexDirection: 'row', alignItems: 'center', minHeight: 54, paddingHorizontal: layout.gap, borderRadius: layout.radius},
  segments: {flexDirection: 'row', flexWrap: 'wrap', gap: 2, padding: 2, backgroundColor: c.panel, borderRadius: 12},
  segment: {flexGrow: 1, minHeight: layout.tap, justifyContent: 'center', alignItems: 'center', borderRadius: layout.radius},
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
