import React, {useState} from 'react';
import {Image, Modal, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {seatNumber, type PlayerView, type Space} from './game';

import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {BoardIcon, GameIcon} from './GameIcon';
import {CardDetails, focusOn, useDetailFocus, useSheet} from './CardRow';
import {boardArt} from './boardArt';
import {cardInfo} from './cards';
import {standardDescriptions} from './effects';
import {Button, Tool} from './UI';
import {GlassControl} from './Glass';
import {type} from './design';
import {tileNames} from './presentation';
import {boardIcons, c, layout, playerColors, resources, size as textSize, type GameGlyph} from './design';
export function playerColor(color: string) {
  return playerColors[color] ?? c.muted;
}

const specialTiles: Record<number, number> = {
  3: require('./art/tile-capital.png'),
  4: require('./art/tile-commercial.png'),
  5: require('./art/tile-ecological.png'),
  6: require('./art/tile-industrial.png'),
  7: require('./art/tile-lava.png'),
  8: require('./art/tile-mine.png'),
  9: require('./art/tile-rights.png'),
  10: require('./art/tile-mohole.png'),
  11: require('./art/tile-preserve.png'),
  12: require('./art/tile-nuclear.png'),
  13: require('./art/tile-restricted.png'),
};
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
  boardIcons.card,
  resources.heat.icon,
  boardIcons.ocean,
  resources.megacredits.icon,
  'res-animal',
  'res-microbe',
  resources.energy.icon,
];
const colonies: Record<string, string> = {c01: 'Ganymede Colony', c02: 'Phobos Space Haven'};

function location(space: Space) {
  return colonies[space.id] ?? space.a9 ?? space.id;
}
function terrain(space: Space) {
  const type = space.tileType;
  return (
    type !== undefined
      ? (tileNames[type] ?? 'Special tile')
      : space.highlight === 'noctis'
        ? 'Noctis City reserve'
        : space.highlight === 'volcanic'
          ? 'Volcanic land'
          : space.spaceType === 'ocean'
            ? 'Ocean reserve'
            : space.spaceType === 'colony'
              ? 'Off Mars'
              : 'Land');
}
export function describe(space: Space, view: PlayerView) {
  const name = terrain(space);
  const type = space.tileType;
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

function marker(space: Space, size: number) {
  if (space.tileType !== undefined) {
    const special = specialTiles[space.tileType];
    if (special) {
      const width = Math.round(size * 0.47);
      return <Image source={special} accessible={false} style={{width, height: width}} />;
    }
    const icon = ['greenery','oceans','city'][space.tileType];
    return icon ? <BoardIcon name={icon} size={Math.round(size * 0.91)} /> : <Ionicons name="star" size={17} color="white" />;
  }
  const terrain = space.spaceType === 'ocean' ? boardIcons.ocean : space.highlight === 'volcanic' ? boardIcons.volcanic : space.highlight === 'noctis' ? 'N' : '';
  if (!terrain && !space.bonus.length) return null;
  return (
    <View style={{alignItems: 'center'}}>
      {terrain === 'N' ? <Text allowFontScaling={false} style={s.reserve}>N</Text> :
        terrain ? <GameIcon name={terrain} size={space.bonus.length ? 15 : 18} color={c.white} /> : null}
      <View style={s.line}>
        {space.bonus.map((b, i) => (
          <GameIcon key={i} name={symbols[b] ?? 'add'} size={space.bonus.length === 1 && !terrain ? 15 : 10}
            color={c.mapMark} />
        ))}
      </View>
    </View>
  );
}

function tone(space: Space) {
  switch (space.tileType) {
    case 0:
      return c.greenery;
    case 1:
      return c.ocean;
    case 2:
      return c.city;
    case 3: return c.capital;
    case 5: return c.ecologicalZone;
    case 7: return c.lava;
    case undefined:
      return space.spaceType === 'ocean'
        ? c.oceanReserve
        : space.highlight === 'volcanic'
          ? c.volcanicLand
          : space.spaceType === 'colony' ? c.raised : c.land;
    default:
      return c.specialTile;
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

function Tile({space,view,close}: {space:Space;view:PlayerView;close:()=>void}) {
  const [reader, setReader] = useState(false);
  const sourceTrigger = useDetailFocus(reader);
  const heading = React.useRef<React.ComponentRef<typeof View>>(null);
  const {top,bottom} = useSafeAreaInsets();
  const source = space.placement?.source;
  const standard = source && Object.hasOwn(standardDescriptions,source);
  const link = source && (standard || cardInfo(source).type);
  const actor = space.color;
  const owner = view.players.find(p => p.color === actor);
  const title = terrain(space);
  return <Modal transparent visible onShow={() => focusOn(heading.current)} onRequestClose={close}>
    <View style={{flex:1,justifyContent:'flex-end',paddingTop:top+16,backgroundColor:c.shade}} accessibilityViewIsModal onAccessibilityEscape={close}>
      <Pressable style={StyleSheet.absoluteFill} onPress={close} accessible={false}/>
      <View style={[s.sheet,{paddingBottom:Math.max(bottom,16)}]}>
        <View style={s.line}>
          <View ref={heading} accessible accessibilityRole="header" style={{flex:1}}>
            <Text style={type.strong}>{view.game.gameOptions.boardName} · {location(space)}</Text>
          </View>
          <Tool label="Close tile" icon="close" onPress={close} />
        </View>
        <ScrollView contentContainerStyle={{gap:14,paddingBottom:16}}>
          <View style={[s.line,{gap:12}]}>
            <View style={[s.line,{width:74,height:80}]}><Hex size={70} color={tone(space)}/>{marker(space,70)}</View>
            <View style={{flex:1}}>
              <Text accessibilityRole="header" style={type.title}>{title}</Text>
              {owner && <Text style={type.body}>{owner.name} · Seat {seatNumber(owner.color)}</Text>}
            </View>
          </View>
          <View style={[s.space,{backgroundColor:c.raised,gap:8}]}>
            <View style={s.line}>
              <Text style={[type.body,{flex:1}]}>Printed space bonus</Text>
              <Text style={type.strong}>{space.bonus.map(b => bonuses[b]).join(' + ') || 'None'}</Text>
            </View>
            {space.tileType !== undefined && <Pressable ref={sourceTrigger} accessibilityRole={link ? 'button' : undefined}
              onPress={() => setReader(true)} disabled={!link} style={[s.line,{minHeight:44}]}>
              <Text style={[type.body,{flex:1}]}>Placed by</Text>
              <Text style={[type.strong,{flexShrink:1,color:link ? c.revision : c.muted}]}>
                {source ? source.replace(/:SP$/, '') + (standard ? ' · Standard project' : '') : 'Source not recorded'}
              </Text>
              {!!link && <Ionicons name="chevron-forward" color={c.muted} size={16}/>}
            </Pressable>}
          </View>
          {space.spaceType === 'colony' ? <Text style={type.body}>This city is off Mars. It has no adjacent spaces.</Text>
            : space.tileType === 2 && <Text style={type.body}>Each adjacent greenery scores 1 VP for the city owner, regardless of who owns the greenery.</Text>}
        </ScrollView>
        <Button label="Back to Mars" onPress={close}/>
        {reader && source && <CardDetails card={{name:source}} onClose={() => setReader(false)}/>}
      </View>
    </View>
  </Modal>;
}

type Props = {
  highlight?: string;
  viewport?: {ref: React.RefObject<React.ComponentRef<typeof ScrollView> | null>; height: number};
  dismiss?: () => void;
  view: PlayerView;
  allowed?: readonly string[];
  selected?: string;
  pinned?: boolean;
  mode?: MapModeProps;
  onPick?: (id: string) => void;
};

// The turn screen owns the mode, and may show the switch above its scrolling area.
export type MapModeProps = {list: boolean; onChange: (list: boolean) => void; fixed?: boolean};

export function MapMode({list, onChange}: MapModeProps) {
  return (
    <View style={[s.line, {gap: 8}]}>
      {['Map', 'List'].map((label, i) => (
        <GlassControl key={label} testID={i ? 'map.list' : 'map.show'} accessibilityRole="tab"
          accessibilityState={{selected: list === !!i}} onPress={() => onChange(!!i)}
          style={s.mode}>
          <Ionicons name={i ? 'list' : 'map-outline'} size={17} color={list === !!i ? c.hot : c.muted} />
          <Text style={[s.link, {color: list === !!i ? c.hot : c.muted}]}>{label}</Text>
        </GlassControl>
      ))}
    </View>
  );
}

export default function PlayMap({view, highlight, viewport, dismiss, allowed, selected, onPick, pinned, mode}: Props) {
  const [width, setWidth] = useState(0);
  const [ownList, setOwnList] = useState(false);
  const {list, onChange, fixed} = mode ?? {list: ownList, onChange: setOwnList};
  const [zoom, setZoom] = useState(false);
  const [open,setOpen] = useSheet();
  const trigger = useDetailFocus(open);
  const [inspecting, setInspecting] = useState<Pick<Space, 'id' | 'placement'>>();
  const focus = view.game.spaces.find((space) =>
    space.id === (onPick ? selected : inspecting?.id) && (!allowed || allowed.includes(space.id)) &&
    (onPick || space.placement?.event === inspecting?.placement?.event));
  if (open && !focus) setOpen(false);
  const legal = allowed ? view.game.spaces.filter((space) => allowed.includes(space.id)) : view.game.spaces;
  const inspect = (space:Space) => {
    if (onPick) return onPick(space.id);
    setInspecting(space);
    setOpen(true);
  };
  React.useEffect(() => {
    if (highlight) {setOwnList(false); setZoom(false);}
  },[highlight]);
  const land = view.game.spaces.filter((space) => space.spaceType !== 'colony');
  const orbit = view.game.spaces.filter((space) => space.spaceType === 'colony');
  const size = zoom ? 56 : Math.min(56, Math.floor(width / 9));
  const target = React.useRef<React.ComponentRef<typeof Pressable>>(null);
  React.useEffect(() => {
    if (!highlight || zoom || list || !viewport || viewport.height <= 0) return;
    const scroll = viewport.ref.current;
    const content = scroll?.getInnerViewRef?.();
    if (!scroll || !content) return;
    let current = true;
    target.current?.measureLayout(content, (_, y, _width, h) => {
      if (current) scroll.scrollTo({y: Math.max(0, y - (viewport.height - h) / 2), animated: false});
    });
    return () => { current = false; };
  }, [highlight, size, zoom, list, viewport?.height, viewport?.ref]);
  function cell(space: Space) {
    const active = onPick ? focus?.id === space.id : highlight === space.id;
    const seat = seatNumber(space.color);
    const enabled = !allowed || allowed.includes(space.id);
    return (
      <Pressable
        key={space.id}
        ref={node => {
          if (highlight === space.id) target.current = node;
          if (inspecting?.id === space.id) trigger.current = node;
        }}
        disabled={!enabled}
        accessibilityRole="button"
        testID={`map.${space.id}`}
        aria-pressed={active}
        accessibilityLabel={(seat ? 'Seat ' + seat + ', ' : '') + describe(space, view)}
        accessibilityState={{selected: active, disabled: !enabled}}
        onPress={() => inspect(space)}
        style={({pressed}) => [
          s.hex,
          {width: size, height: Math.ceil(size * 0.866), opacity: pressed ? 0.6 : enabled ? 1 : 0.35},
        ]}
      >
        {active && <Hex size={size+2} color={c.minimum} />}
        <Hex size={active ? size - 5 : size} color={tone(space)} />
        {marker(space, active ? size-7 : size)}
        {active && !!onPick && <View style={s.check}><Ionicons name="checkmark" size={12} color={c.bg} /></View>}
        {!!space.color && <View style={[s.dot, {backgroundColor: playerColor(space.color)}]}>
          {seat > 0 && <Text allowFontScaling={false} style={[s.seat, space.color === 'black' && {color: c.white}]}>{seat}</Text>}
        </View>}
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
    <View testID="map.board" style={s.block} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      {open && focus && <Tile space={focus} view={view} close={() => {
        setOpen(false);
        if (focus.id === highlight) dismiss?.();
      }} />}
      {onPick && !fixed && <MapMode list={list} onChange={onChange} />}
      {list && legal ? (
        <>
          {!onPick && <Pressable style={s.zoom} accessibilityRole="button" onPress={() => setOwnList(false)}><Text style={s.link}>Back to map</Text></Pressable>}
          <Text style={s.body}>{onPick ? legal.length + ' available · Choose a space' : 'Inspect a space'}</Text>
          {legal.map((space) => {
            const active = onPick ? focus?.id === space.id : highlight === space.id;
            return (
              <Pressable key={space.id} accessibilityRole={onPick ? "radio" : "button"} accessibilityState={onPick ? {checked: active} : undefined}
                ref={inspecting?.id === space.id ? trigger : undefined} testID={`list.${space.id}`} onPress={() => inspect(space)}
                style={[s.space, s.line, {gap: 10, minHeight: 52}, active && s.focus]}>
                <Text style={[s.body, {flex: 1, color: c.white}]}>{describe(space, view)}</Text>
                <Ionicons name={!onPick ? 'chevron-forward' : active ? 'checkmark-circle' : 'ellipse-outline'} size={22}
                  color={active ? c.hot : c.muted} />
              </Pressable>
            );
          })}
        </>
      ) : (
        <>
          <View style={[s.line,{columnGap:8,flexWrap:'wrap'}]}>
            <Text style={[s.body, {flex: 1,minWidth:60}]} accessibilityLiveRegion="polite">
              {onPick && focus && !pinned
                ? describe(focus, view)
                : allowed ? `${allowed.length} available · Tap to select a space` : view.game.gameOptions.boardName}
            </Text>
            {highlight && <Pressable style={s.zoom} accessibilityRole="button" accessibilityLabel="Clear highlight" onPress={dismiss}>
              <Text style={s.link}>Clear highlight</Text>
            </Pressable>}
            {!onPick && <Pressable accessibilityRole="button" onPress={() => setOwnList(true)} style={s.zoom}>
              <Ionicons name="list" size={17} color={c.mint} /><Text style={s.link}>List</Text>
            </Pressable>}
            <Pressable accessibilityRole="button" onPress={() => setZoom(!zoom)} style={s.zoom}>
              <Ionicons name={zoom ? 'contract' : 'expand'} size={17} color={c.mint} />
              <Text style={s.link}>{zoom ? 'Fit' : 'Zoom'}</Text>
            </Pressable>
          </View>
          {size > 3 && (
            <ScrollView key={String(zoom)} horizontal scrollsToTop={false} scrollEnabled={zoom} contentContainerStyle={s.map}>
              <View style={{width:9*size,alignItems:'center',justifyContent:'center'}}>
                <View pointerEvents="none" style={[s.planet,{width:size*8.12,height:size*8.12,borderRadius:size*5}]}>
                  <Image source={boardArt.mars} resizeMode="stretch" accessible={false}
                    style={{width:'139%',height:'135%',top:'-1%'}}/>
                </View>
                {rows.map((row,i) => <View key={i} style={s.line}>{row.map(cell)}</View>)}
                {orbit.filter(space => colonies[space.id]).map(space => (
                  <View key={space.id} style={[s.orbit, space.id === 'c01' ? {left:0} : {right:0}]}>
                    {cell(space)}
                    <Text allowFontScaling={false} style={s.code}>{space.id === 'c01' ? 'Ganymede' : 'Phobos'}</Text>
                  </View>
                ))}
              </View>
            </ScrollView>
          )}
        </>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  block: {gap: 8},
  sheet: {padding:16, backgroundColor:c.panel, borderTopLeftRadius:28,borderTopRightRadius:28,maxHeight:'100%'},
  planet: {position:'absolute', overflow:'hidden', alignItems:'center', justifyContent:'center',opacity:0.82},
  orbit: {position:'absolute', bottom:-5, alignItems:'center',gap:7},
  line: {flexDirection: 'row', alignItems: 'center', justifyContent: 'center'},
  center: {...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center'},
  map: {flexDirection: 'column', flexGrow: 1, alignItems: 'center', paddingVertical: 10},
  hex: {alignItems: 'center', justifyContent: 'center'},
  dot: {
    position: 'absolute',
    bottom: 0, left: 2, alignItems: 'center', justifyContent: 'center',
    width: 13, height: 13, borderRadius: layout.small,
    borderColor: 'white',
    borderWidth: 1,
  },
  check: {position: 'absolute', right: 0, top: -2, width: 14, height: 14, borderRadius: layout.small,
    backgroundColor: c.hot, alignItems: 'center', justifyContent: 'center'},
  seat: {fontSize: textSize.fine, lineHeight: 11, fontWeight: '800', color: c.bg},
  code: {fontSize: textSize.caption, fontWeight: '800', color: c.mapMark},
  body: {fontSize: textSize.small, lineHeight: 20, color: c.muted},
  reserve: {fontSize: textSize.small, lineHeight: 15, fontWeight: '800', color: c.white},
  mode: {flex: 1, padding: 12, borderRadius: layout.radius, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center'},
  link: {fontSize: textSize.small, fontWeight: '700', color: c.mint},
  zoom: {flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 44, minWidth: 62},
  space: {
    backgroundColor: c.panel,
    padding: 12,
    borderRadius: layout.radius,
    borderWidth: 1,
    borderColor: c.line,
  },
  focus: {borderColor: c.hot},
});
