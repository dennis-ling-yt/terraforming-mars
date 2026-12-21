import React, {useState} from 'react';
import {Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import type {PlayerView, Space} from './game';

import {GameIcon} from './GameIcon';
import {c, resources, tags, type GameGlyph} from './design';
const colors: Record<string, string> = {
  red: '#ff7475',
  green: '#96e891',
  yellow: '#ffde70',
  blue: '#6eafff',
  black: '#08090c',
  purple: '#cc94ff',
  orange: c.hot,
  pink: '#ffaadb',
  turquoise: '#60ebdf',
  clear: '#ffffff',
  neutral: '#acbac3',
  bronze: '#cc9966',
};
export function playerColor(color: string) {
  return colors[color] ?? c.muted;
}

// Numeric IDs match the server's TileType and SpaceBonus enums.
const tiles = [
  'Greenery',
  'Ocean',
  'City',
  'Capital',
  'Commercial District',
  'Ecological Zone',
  'Industrial Center',
  'Lava Flows',
  'Mining Area',
  'Mining Rights',
  'Mohole Area',
  'Natural Preserve',
  'Nuclear Zone',
  'Restricted Area',
];
const bonuses = [
  'Titanium',
  'Steel',
  'Plant',
  'Card',
  'Heat',
  'Ocean',
  'M€',
  'Animal',
  'Microbe',
  'Energy',
];
const symbols: GameGlyph[] = [
  resources.titanium.icon,
  resources.steel.icon,
  resources.plants.icon,
  'albums',
  resources.heat.icon,
  'water',
  resources.megacredits.icon,
  tags.animal.icon,
  tags.microbe.icon,
  resources.energy.icon,
];
const colonies: Record<string, string> = {c01: 'Ganymede Colony', c02: 'Phobos Space Haven'};

function location(space: Space) {
  return colonies[space.id] ?? space.a9 ?? space.id;
}
export function describe(space: Space, view: PlayerView) {
  const type = space.tileType;
  const name =
    type !== undefined
      ? (tiles[type] ?? 'Special tile')
      : space.highlight === 'noctis'
        ? 'Noctis City reserve'
        : space.highlight === 'volcanic'
          ? 'Volcanic land'
          : space.spaceType === 'ocean'
            ? 'Ocean reserve'
            : space.spaceType === 'colony'
              ? 'Off Mars'
              : 'Land';
  const owner = view.players.find((p) => p.color === space.color)?.name;
  const bonus = type === undefined ? [...new Set(space.bonus)].map((b) => {
    const count = space.bonus.filter((item) => item === b).length;
    const name = bonuses[b] ?? 'Bonus';
    if (name === 'Card') return count === 1 ? 'Draw 1 card' : `Draw ${count} cards`;
    if (count === 1) return name;
    return `${count} ${name === 'Plant' ? 'plants' : name.toLowerCase()}`;
  }).join(' + ') : '';
  return [location(space), name, owner, bonus].filter(Boolean).join(' · ');
}

function marker(space: Space) {
  if (space.tileType !== undefined) {
    const icon =
      space.tileType === 0
        ? 'leaf'
        : space.tileType === 1
          ? 'water'
          : space.tileType === 2
            ? 'business'
            : 'star';
    return <Ionicons name={icon} size={17} color="white" />;
  }
  const terrain = space.spaceType === 'ocean' ? '≋' : space.highlight === 'volcanic' ? '△' :
    space.highlight === 'noctis' ? 'N' : '';
  if (!terrain && !space.bonus.length) return <Text style={s.code}>·</Text>;
  return (
    <View style={{alignItems: 'center'}}>
      {!!terrain && <Text allowFontScaling={false} style={s.reserve}>{terrain}</Text>}
      <View style={s.line}>
        {space.bonus.map((b, i) => (
          <GameIcon key={i} name={symbols[b] ?? 'add'} size={space.bonus.length === 1 && !terrain ? 15 : 10}
            color="#ffeedf" />
        ))}
      </View>
    </View>
  );
}

function tone(space: Space) {
  switch (space.tileType) {
    case 0:
      return '#397d56';
    case 1:
      return '#1c79b8';
    case 2:
      return '#747780';
    case undefined:
      return space.spaceType === 'ocean'
        ? '#1f4863'
        : space.highlight === 'volcanic'
          ? '#994830'
          : '#643c35';
    default:
      return '#95507d';
  }
}

// The hit area is rectangular so neighboring rows have no overlapping taps.
// The upper and lower tips are decorative and extend outside the hit area.
function Hex({size, color}: {size: number; color: string}) {
  const width = size - 3;
  const tip = width / Math.sqrt(12);
  const edge = {borderLeftWidth: width / 2, borderRightWidth: width / 2, borderColor: 'transparent'};
  return (
    <View pointerEvents="none" style={s.center}>
      <View style={[edge, {borderBottomWidth: tip, borderBottomColor: color}]} />
      <View style={{width, height: 2 * tip, backgroundColor: color}} />
      <View style={[edge, {borderTopWidth: tip, borderTopColor: color}]} />
    </View>
  );
}

type Props = {
  view: PlayerView;
  allowed?: readonly string[];
  selected?: string;
  pinned?: boolean;
  onPick?: (id: string) => void;
};

export default function PlayMap({view, allowed, selected, onPick, pinned}: Props) {
  const [width, setWidth] = useState(0);
  const [list, setList] = useState(false);
  const [zoom, setZoom] = useState(false);
  const [inspecting, setInspecting] = useState<string>();
  const focus = view.game.spaces.find((space) =>
    space.id === (onPick ? selected : inspecting) && (!allowed || allowed.includes(space.id)));
  const legal = onPick && allowed ? view.game.spaces.filter((space) => allowed.includes(space.id)) : undefined;
  const land = view.game.spaces.filter((space) => space.spaceType !== 'colony');
  const orbit = view.game.spaces.filter((space) => space.spaceType === 'colony');
  const size = zoom ? 56 : Math.min(56, Math.floor(width / 9));
  function cell(space: Space) {
    const active = focus?.id === space.id;
    const enabled = !allowed || allowed.includes(space.id);
    return (
      <Pressable
        key={space.id}
        disabled={!enabled}
        accessibilityRole="button"
        testID={`map.${space.id}`}
        aria-pressed={active}
        accessibilityLabel={describe(space, view)}
        accessibilityState={{selected: active, disabled: !enabled}}
        onPress={() => (onPick ? onPick(space.id) : setInspecting(space.id))}
        style={({pressed}) => [
          s.hex,
          {width: size, height: Math.ceil(size * 0.866), opacity: pressed ? 0.6 : enabled ? 1 : 0.35},
        ]}
      >
        <Hex size={size} color={active ? c.hot : tone(space)} />
        {active ? <Ionicons name="checkmark" size={19} color={c.bg} /> : marker(space)}
        {space.color && <View style={[s.dot, {backgroundColor: playerColor(space.color)}]} />}
      </Pressable>
    );
  }
  // The Tharsis board is serialized north to south, west to east.
  const rows: Space[][] = [];
  for (let i = 0; i < land.length;) {
    const count = land.length === 61 ? 9 - Math.abs(rows.length - 4) : 9;
    rows.push(land.slice(i, i + count));
    i += count;
  }
  return (
    <View style={s.block} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      {legal && (
        <View style={[s.line, {gap: 8}]}>
          {['Map', 'List'].map((label, i) => (
            <Pressable key={label} testID={i ? 'map.list' : 'map.show'} accessibilityRole="tab"
              accessibilityState={{selected: list === !!i}} onPress={() => setList(!!i)}
              style={[s.space, s.mode, list === !!i && s.focus]}>
              <Ionicons name={i ? 'list' : 'map-outline'} size={17} color={list === !!i ? c.hot : c.muted} />
              <Text style={[s.link, {color: list === !!i ? c.hot : c.muted}]}>{label}</Text>
            </Pressable>
          ))}
        </View>
      )}
      {list && legal ? (
        <>
          <Text style={s.body}>{legal.length} available · Choose a space</Text>
          {legal.map((space) => {
            const active = focus?.id === space.id;
            return (
              <Pressable key={space.id} accessibilityRole="radio" accessibilityState={{checked: active}}
                testID={`list.${space.id}`} onPress={() => onPick?.(space.id)}
                style={[s.space, s.line, {gap: 10, minHeight: 52}, active && s.focus]}>
                <Text style={[s.body, {flex: 1, color: c.white}]}>{describe(space, view)}</Text>
                <Ionicons name={active ? 'checkmark-circle' : 'ellipse-outline'} size={22}
                  color={active ? c.hot : c.muted} />
              </Pressable>
            );
          })}
        </>
      ) : (
        <>
          <View style={s.line}>
            <Text style={[s.body, {flex: 1}]} accessibilityLiveRegion="polite">
              {focus && !pinned
                ? describe(focus, view)
                : allowed ? `${allowed.length} available · Tap a space` : 'Tap a space to inspect it'}
            </Text>
            <Pressable accessibilityRole="button" onPress={() => setZoom(!zoom)} style={s.zoom}>
              <Ionicons name={zoom ? 'contract' : 'expand'} size={17} color={c.mint} />
              <Text style={s.link}>{zoom ? 'Fit' : 'Zoom'}</Text>
            </Pressable>
          </View>
          {size > 3 && (
            <ScrollView key={String(zoom)} horizontal scrollEnabled={zoom} contentContainerStyle={s.map}>
              {rows.map((row, i) => (
                <View key={i} style={s.line}>
                  {row.map(cell)}
                </View>
              ))}
            </ScrollView>
          )}
          <View style={[s.line, {gap: 10, flexWrap: 'wrap'}]}>
            {[2, 1, 0, 3].map((b) => (
              <View style={[s.line, {gap: 3}]} key={b}>
                <GameIcon name={symbols[b]} size={14} color={c.muted} />
                <Text style={s.body}>{bonuses[b]}</Text>
              </View>
            ))}
            <Text style={s.body}>≋ Ocean reserve</Text>
            <Text style={s.body}>△ Volcanic</Text>
            <Text style={s.body}>N · Noctis</Text>
          </View>
          {orbit.map((space) => {
            const enabled = !allowed || allowed.includes(space.id);
            if (!enabled && space.tileType === undefined) return null;
            return (
              <Pressable
                key={space.id}
                accessibilityRole="button"
                disabled={!enabled}
                aria-pressed={focus?.id === space.id}
                accessibilityState={{selected: focus?.id === space.id, disabled: !enabled}}
                onPress={() => (onPick ? onPick(space.id) : setInspecting(space.id))}
                style={[s.space, focus?.id === space.id && s.focus]}
              >
                <Text style={s.body}>{describe(space, view)}</Text>
              </Pressable>
            );
          })}
        </>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  block: {gap: 8},
  line: {flexDirection: 'row', alignItems: 'center', justifyContent: 'center'},
  center: {...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center'},
  map: {flexDirection: 'column', flexGrow: 1, alignItems: 'center', paddingVertical: 10},
  hex: {alignItems: 'center', justifyContent: 'center'},
  dot: {
    position: 'absolute',
    bottom: 0,
    width: 10,
    height: 10,
    borderRadius: 3,
    borderColor: 'white',
    borderWidth: 1,
  },
  code: {fontSize: 12, fontWeight: '800', color: '#ffe7d7'},
  body: {fontSize: 14, lineHeight: 20, color: c.muted},
  reserve: {fontSize: 14, lineHeight: 15, fontWeight: '800', color: c.white},
  mode: {flex: 1, minHeight: 44, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center'},
  link: {fontSize: 14, fontWeight: '700', color: c.mint},
  zoom: {flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 44, minWidth: 62},
  space: {
    backgroundColor: c.panel,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#283c4b',
  },
  focus: {borderColor: c.hot},
});
