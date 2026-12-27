import React, {useState} from 'react';
import {AccessibilityInfo, Image, type LayoutChangeEvent, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {guardNextPress} from './turnDraft';
import {namedPlayerByColor, seatNumber, type PlayerView, type Space} from './game';

import {GameSwipes, keepTouch, usePressVisit, useSwipePair} from './gameSwipes';
import {BottomSheet} from './FilterSheet';
import {BoardIcon, GameIcon} from './GameIcon';
import {CardDetails, useDetailFocus, useSheet} from './CardRow';
import {boardArt} from './boardArt';
import {cardInfo} from './cards';
import {standardDescriptions} from './effects';
import {Control, Button} from './UI';
import {MoveLabel} from './MoveLabel';
import type {TimedFeedback} from './moveFeedback';
import {signed} from './turnGuide';
import {scoreName} from './goalRules';
import type {placementSelection} from './placementPreview';
import {placementTarget, tileNames} from './presentation';
import {boardIcons, c, layout, playerColors, resources, size as textSize, type, type GameGlyph} from './design';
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
export function placementCaption(space: Space) {
  return terrain(space) + ' at ' + location(space);
}

export function describe(space: Space, view: PlayerView, printedOnly = false) {
  const name = terrain(space);
  const type = space.tileType;
  const owner = namedPlayerByColor(view, space.color)?.name ?? space.color;
  const bonus = type === undefined ? [...new Set(space.bonus)].map((b) => {
    const count = space.bonus.filter((item) => item === b).length;
    const name = bonuses[b] ?? 'Bonus';
    if (name === 'Card' && !printedOnly) return count === 1 ? 'Draw 1 card' : `Draw ${count} cards`;
    if (count === 1 && !printedOnly) return name;
    const plural = count > 1 && (name === 'Plant' || name === 'Card');
    return count + ' ' + name.toLowerCase() + (plural ? 's' : '');
  }).join(' + ') : '';
  return [location(space), name, owner, printedOnly && bonus ? bonus + ' printed' : bonus].filter(Boolean).join(' · ');
}

export function PlacementResult({view, selection, active}: {
  active: boolean;
  view: PlayerView; selection: NonNullable<ReturnType<typeof placementSelection>>;
}) {
  const {space, preview} = selection;
  const {fontScale, height} = useWindowDimensions();
  const size = Math.round(16 * fontScale);
  function sites(ids: string[]) {
    return ids.map(id => view.game.spaces.find(item => item.id === id)).filter(item => !!item);
  }
  function neighbor(item: Space) {
    const owner = item.color === view.color ? 'your ' : item.color ? scoreName(view, item.color) + '’s ' : '';
    const tile = item.tileType === 2 || item.tileType === 0 ? terrain(item).toLowerCase() : terrain(item);
    return owner + tile + ' ' + location(item);
  }
  const oceans = (count: number) => count === 1 ? 'ocean ' : 'oceans ';
  const where = preview ? location(space) + ' · ' + terrain(space) : describe(space, view);
  const income = preview?.income;
  const gains = income?.printed.map(({amount, unit}) => ({
    icon: unit,
    text: unit === 'cards' ? 'Draw ' + amount : '+' + amount,
    speech: unit === 'cards' ? 'Draw ' + amount + (amount === 1 ? ' card' : ' cards') :
      '+' + amount + ' ' + (unit === 'plants' && amount === 1 ? 'plant' : unit),
  })) ?? [];
  const oceanSites = income && sites(income.oceans).map(location).join(', ');
  const cash = income && oceanSites ? signed(income.megacredits) + ' M€ from ' : '';
  const now = income && (gains.length || cash) ?
    (income.color === view.color ? 'Now' : 'Now for ' + scoreName(view, income.color)) + ', before costs' :
    preview && !income ? 'No placement income' : '';
  const showOwner = view.game.gameOptions.showVP === 'all' || (income && income.color !== view.color);
  const scores = preview?.scores.map(({color, category, sources}, i) => {
    const first = preview.scores[i - 1]?.color !== color;
    const owner = color !== view.color ? scoreName(view, color) + ' ' : showOwner && first ? 'You ' : '';
    const points = owner + signed(sources.length) + ' VP ' + category;
    if (category === 'greenery') return points;
    const neighbors = sites(sources);
    if (category === 'Capital' && preview.tileType === 3) {
      return points + ' from ' + oceans(neighbors.length) + neighbors.map(location).join(', ');
    }
    if ((category === 'city' && preview.tileType !== 0) || (category === 'Commercial District' && preview.tileType === 4)) {
      return points + ' from ' + neighbors.map(neighbor).join(', ');
    }
    return points + ' ' + neighbors.map(item => location(item) +
      (category === 'city' && item.tileType === 3 ? ' (Capital)' : '')).join(', ');
  }).join(' · ');
  const placed = ['Your greenery', 'This ocean', 'Your city', 'Your Capital'];
  const relations = preview ? sites(preview.affected).flatMap((item, _, affected) => {
    const cities = item.tileType === 2 ? affected.filter(site => site.tileType === 2 && site.color === item.color) : [item];
    if (cities[0] !== item) return [];
    const description = cities.length > 1 && item.color
      ? scoreName(view, item.color) + '’s cities ' + cities.slice(0, -1).map(location).join(', ') + ' and ' + location(cities[cities.length - 1])
      : neighbor(item);
    return [{item, text: placed[preview.tileType] + ' borders ' + description}];
  }) : [];
  const label = [where, now, ...gains.map(gain => gain.speech),
    cash && income && cash + oceans(income.oceans.length) + oceanSites,
    scores && 'At scoring ' + scores, ...relations.map(row => row.text)].filter(Boolean).join('. ');
  const spoken = React.useRef<string>(undefined);
  React.useEffect(() => {
    if (active && Platform.OS === 'ios' && spoken.current !== label) {
      spoken.current = label;
      AccessibilityInfo.announceForAccessibility?.(label);
    }
  }, [active, label]);

  // Resizing the footer during an iOS refresh interrupts the bounce.
  const reserved = React.useRef(0);
  const measure = (event: LayoutChangeEvent) => {
    reserved.current = event.nativeEvent.layout.height;
  };
  if (!active) return <View style={{height: reserved.current}} />;
  if (!preview) {
    return <Text onLayout={measure} style={[type.small, {color: c.mint, fontWeight: '600'}]} accessibilityLiveRegion="polite">{where}</Text>;
  }

  // Keep complete lines above the action when the compact picker wraps.
  const compact = height < 700 && fontScale > 1.2;
  const result = compact ? {...s.result, lineHeight: 18} : s.result;
  const wrap = compact ? {...s.wrap, rowGap: 2} : s.wrap;
  const gap = wrap.rowGap;
  const pitch = result.lineHeight * fontScale + gap;
  const limit = height * 0.2;
  const maxHeight = fontScale > 1.2 ? Math.max(1, Math.floor((limit + gap) / pitch)) * pitch - gap : limit;
  return (
    <ResultScroll key={label} label={label} measure={measure} compact={compact} maxHeight={maxHeight} gap={gap}>
      <View style={[wrap, {justifyContent: 'space-between'}]}>
        <Text style={[result, {color: c.minimum}]}>{where}</Text>
        {!!now && <View style={wrap}>
          <Text style={[result, {color: c.mint}]}>{now}</Text>
          {gains.map(gain => <View key={gain.icon} style={s.gain}>
            <GameIcon name={gain.icon} size={size} color={c.white} />
            <Text style={result}>{gain.text}</Text>
          </View>)}
          {!!cash && <View style={s.gain}>
            <GameIcon name={boardIcons.ocean} size={size} color={c.white} />
            <Text style={result}>{cash}{oceanSites}</Text>
          </View>}
        </View>}
      </View>
      {!!scores && <Text style={result}><Text style={{color: c.gold}}>At scoring  </Text>{scores}</Text>}
      {relations.map(({item, text}) => <View key={item.id} style={s.gain}>
        {item.tileType !== undefined && tileIcon(item.tileType, size)}
        <Text style={[result, {color: c.revision}]}>{text}</Text>
      </View>)}
    </ResultScroll>
  );
}

function ResultScroll({label, measure, compact, maxHeight, gap, children}: React.PropsWithChildren<{
  label: string; measure: (event: LayoutChangeEvent) => void; compact: boolean; maxHeight: number; gap: number;
}>) {
  const [content, setContent] = useState(0);

  // Five pixels of the preceding ocean icon remain at the compact scroll end on a 2x display.
  const paddingBottom = compact && content > Math.ceil(maxHeight) ? 2.5 : 0;
  return (
    <ScrollView onLayout={measure} testID="placement.result" accessible accessibilityLabel={label} accessibilityLiveRegion="polite"
      scrollsToTop={false} nestedScrollEnabled style={{maxHeight, flexGrow: 0}} contentContainerStyle={{gap, paddingBottom}}
      onContentSizeChange={compact ? (_, height) => setContent(height - paddingBottom) : undefined}>
      {children}
    </ScrollView>
  );
}

function tileIcon(tile: number, size: number, top = 0) {
  const special = specialTiles[tile];
  if (special) return <Image source={special} accessible={false} style={{width: size, height: size, top}} />;
  const icon = ['greenery', 'oceans', 'city'][tile];
  return icon ? <BoardIcon name={icon} size={size} /> : <Ionicons name="star" size={17} color="white" />;
}

function marker(space: Space, size: number, pickerSize?: number) {
  if (space.tileType !== undefined) {
    const icon = Math.round(size * (specialTiles[space.tileType] ? 0.47 : 0.91));
    if (pickerSize && space.color && specialTiles[space.tileType] && pickerSize < 56) {
      const height = Math.ceil(pickerSize * 0.866);
      if (space.tileType === 3) {
        const half = height / 2;

        // The Capital base extends 3/8 of its height below center. Leave a point above the 13 pt seat.
        const top = Math.floor(half - 14 - icon * 3 / 8);
        return tileIcon(space.tileType, icon, Math.max(icon / 2 - half, Math.min(0, top)));
      }

      // Fit the full print above the seat with two points for the sloping roof.
      const side = pickerSize >= 32 && pickerSize <= 34 ? Math.min(icon, height - 15) : icon;
      return tileIcon(space.tileType, side, Math.min(0, (height - side) / 2 - 13));
    }
    return tileIcon(space.tileType, icon);
  }
  const terrain = space.spaceType === 'ocean' ? boardIcons.ocean : space.highlight === 'volcanic' ? boardIcons.volcanic : space.highlight === 'noctis' ? 'N' : '';
  if (!terrain && !space.bonus.length) return null;

  // Claims and checks leave the upper left and lower right free for printed artwork.
  const volcanic = pickerSize && space.color && terrain === boardIcons.volcanic ? pickerSize : 0;
  const single = !terrain && space.bonus.length === 1;
  const narrow = pickerSize !== undefined && pickerSize < 38;
  let print = single ? 15 : 10;
  let offset;
  if (volcanic || (pickerSize !== undefined && pickerSize < 44 && !terrain && space.bonus.length === 2)) {
    print = narrow ? 8 : 10;
    offset = space.color ? {left: narrow ? -5 : -4, top: narrow ? -4 : -2.5} : {top: narrow ? 5 : 3.5};
  } else if (single && pickerSize !== undefined && pickerSize < 48) {
    if (space.color) {
      print = narrow ? 10 : 13;
      offset = {left: -4, top: narrow ? -6 : -4};
    } else if (pickerSize < 41) {
      offset = {left: pickerSize / 2 - 20.5};
    }
  }
  return (
    <View style={volcanic ? s.center : {alignItems: 'center'}}>
      {volcanic ? <View style={{position: 'absolute', left: volcanic / 4 + 10,
        top: Math.ceil(volcanic * 0.866) / 2 + (narrow ? 1 : 3.5)}}>
        <GameIcon name={boardIcons.volcanic} size={Math.floor(volcanic * 0.28)} color={c.white} />
      </View> : terrain === 'N' ? <Text allowFontScaling={false} style={s.reserve}>N</Text> :
        terrain ? <GameIcon name={terrain} size={space.bonus.length ? 15 : 18} color={c.white} /> : null}
      <View style={[s.line, offset]}>
        {space.bonus.map((b, i) => (
          <GameIcon key={i} name={symbols[b] ?? 'add'} size={print} color={c.mapMark} />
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
  return (
    <View pointerEvents="none" style={s.center}>
      <Image source={require('./art/hex.png')} accessible={false} resizeMode="stretch"
        style={{width, height: 2 * width / Math.sqrt(3), tintColor: color}} />
    </View>
  );
}

function Tile({space, view, source, close}: {space: Space; view: PlayerView; source?: string; close: () => void}) {
  const [reader, setReader] = useSheet(source);
  const sourceTrigger = useDetailFocus(reader);
  const heading = React.useRef<React.ComponentRef<typeof View>>(null);
  const standard = source && Object.hasOwn(standardDescriptions,source);
  const link = source && (standard || cardInfo(source).type);
  const name = source?.replace(/:SP$/, '');
  const actor = space.color;
  const owner = namedPlayerByColor(view, actor);
  const title = terrain(space);
  return <BottomSheet label="tile" heading={heading} onClose={close}
    header={<View ref={heading} accessible accessibilityRole="header" style={{flex:1}}>
      <Text style={type.strong}>{view.game.gameOptions.boardName} · {location(space)}</Text>
    </View>}
    footer={dismiss => <Button label="Back to Mars" onPress={dismiss}/>}>
    <ScrollView style={{flexShrink: 1}} contentContainerStyle={{gap:14,paddingBottom:16}} keyboardShouldPersistTaps="handled">
      <View style={[s.line,{gap:12}]}>
        <View style={[s.line,{width:74,height:80}]}><Hex size={70} color={tone(space)}/>{marker(space,70)}</View>
        <View style={{flex:1}}>
          <Text accessibilityRole="header" style={type.title}>{title}</Text>
          {!!actor && <Text style={type.body}>{owner ? owner.name + ' · Seat ' + seatNumber(owner.color) : actor}</Text>}
        </View>
      </View>
      <View style={[s.space, {backgroundColor: c.raised, borderWidth: 1, borderColor: c.line, gap: 8}]}>
        <View style={s.line}>
          <Text style={[type.body,{flex:1}]}>Printed space bonus</Text>
          <Text style={type.strong}>{space.bonus.map(b => bonuses[b]).join(' + ') || 'None'}</Text>
        </View>
        {space.tileType !== undefined && (link ?
          <Control ref={sourceTrigger} accessibilityRole="button"
            accessibilityLabel={'Placed by ' + name + (standard ? ', Standard project' : '')}
            onPress={guardNextPress(() => setReader(true))} style={[s.line, {padding: 8, gap: 6}]}>
            <Text style={type.body}>Placed by</Text>
            <Text style={[type.strong, {flex: 1, textAlign: 'right', color: c.revision}]}>
              {name}{standard && ' · Standard project'}
            </Text>
            <Ionicons name="chevron-forward" color={c.revision} size={16}/>
          </Control> :
          <View style={[s.line, {gap: 6}]}>
            <Text style={type.body}>Placed by</Text>
            <Text style={[type.strong, {flex: 1, textAlign: 'right', color: c.muted}]}>{source || 'Source not recorded'}</Text>
          </View>
        )}
      </View>
      {space.spaceType === 'colony' ? <Text style={type.body}>This city is off Mars. It has no adjacent spaces.</Text>
        : space.tileType === 2 && <Text style={type.body}>Each adjacent greenery scores 1 VP for the city owner, regardless of who owns the greenery.</Text>}
    </ScrollView>
    {reader && source && <CardDetails card={{name:source}} onClose={() => setReader(false)}/>}
  </BottomSheet>;
}

type Props = {
  feedback?: TimedFeedback;
  highlight?: string;
  viewport?: {ref: React.RefObject<React.ComponentRef<typeof ScrollView> | null>; height: number; top?: React.RefObject<number>; anchor?: {offset: number}};
  dismiss?: () => void;
  view: PlayerView;
  allowed?: readonly string[];
  selected?: string;
  contributors?: string[];
  printedOnly?: (id: string) => boolean;
  pinned?: boolean;
  mode?: MapModeProps;
  onPick?: (id: string) => void;
};

// The turn screen owns the mode, and may show the switch above its scrolling area.
export type MapModeProps = {list: boolean; onChange: (list: boolean) => void; fixed?: boolean};

export function MapMode({list, onChange}: MapModeProps) {
  const pair = useSwipePair(list, onChange);
  return (
    <View style={[s.line, {gap: 8}]} {...pair}>
      {['Map', 'List'].map((label, i) => (
        <Control key={label} testID={i ? 'map.list' : 'map.show'} accessibilityRole="tab" accessibilityLabel={label}
          accessibilityState={{selected: list === !!i}} onPress={() => onChange(!!i)}
          style={s.mode}>
          <Ionicons name={i ? 'list' : 'map-outline'} size={17} color={list === !!i ? c.cyan : c.muted} />
          <Text style={[s.link, {color: list === !!i ? c.cyan : c.muted}]}>{label}</Text>
        </Control>
      ))}
    </View>
  );
}

export default function PlayMap({view, feedback, highlight, viewport, dismiss, allowed, selected, contributors, printedOnly, onPick, pinned, mode}: Props) {
  const swipes = React.useContext(GameSwipes);
  const window = useWindowDimensions();
  const [width, setWidth] = useState(viewport ? window.width - 2 * layout.gutter : 0);
  const [mapTop, setMapTop] = useState(0);
  const [ownList, setOwnList] = useState(false);
  const {list, onChange, fixed} = mode ?? {list: ownList, onChange: setOwnList};
  const [zoom, setZoom] = useState(false);
  // Leave room for a wrapped placement hint above the last row without shrinking the hexes.
  const compact = onPick && !list && window.height < 700 && window.fontScale > 1.2;
  const [open,setOpen] = useSheet();
  const trigger = useDetailFocus(open);
  const [inspecting, setInspecting] = useState<{id: string; tileType?: number; event?: string}>();
  const {spaces} = view.game;
  const placed = !highlight && !onPick && !allowed && !selected && !open && feedback && feedback.expiresAt > Date.now()
    ? feedback.placements?.map(link => spaces.find(space => space.id === link.id && space.placement?.event === link.event))
      .filter((space): space is Space => space?.tileType !== undefined) : undefined;
  const caption = placed?.map(placementCaption).join(' · ');
  const order = new Map(allowed?.map((id, i) => [id, i]));
  const enabled = (space: Space) => allowed ? order.has(space.id) : !onPick;
  const legal = allowed || onPick ? spaces.filter(enabled) : spaces;
  if (allowed && list) legal.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  const focus = legal.find(space => space.id === (onPick ? selected : inspecting?.id));
  function placement(space: Space) {
    const record = space.placement;
    if (record && placementTarget(spaces, {id: space.id, event: record.event})) return record;
  }
  const record = open && focus ? placement(focus) : undefined;
  if (open && (!focus || focus.tileType !== inspecting?.tileType || record?.event !== inspecting?.event)) setOpen(false);
  const inspection = usePressVisit(view);
  const inspect = (space: Space) => {
    if (onPick) return onPick(space.id);
    if (!inspection.live) return;
    setInspecting({id: space.id, tileType: space.tileType, event: placement(space)?.event});
    setOpen(true);
  };
  React.useEffect(() => {
    if (highlight) {setOwnList(false); setZoom(false);}
  },[highlight]);
  const land = spaces.filter((space) => space.spaceType !== 'colony');
  const orbit = spaces.filter((space) => space.spaceType === 'colony');
  const size = zoom ? 56 : Math.min(56, Math.floor(width / 9));
  const target = React.useRef<React.ComponentRef<typeof Pressable>>(null);
  const horizontal = React.useRef<React.ComponentRef<typeof ScrollView>>(null);
  const pan = React.useRef(0);
  React.useLayoutEffect(() => { pan.current = 0; }, [zoom, list]);
  const reveal = onPick ? focus?.id : highlight;
  const previous = React.useRef({reveal, size, width, list, zoom, height: 0});
  const spaceRef = (space: Space) => (node: React.ComponentRef<typeof Pressable> | null) => {
    if (reveal === space.id) target.current = node;
    if (inspecting?.id === space.id) trigger.current = node;
  };
  React.useEffect(() => {
    if (!reveal || !viewport || viewport.height <= 0) return;
    const scroll = viewport.ref.current;
    const content = scroll?.getInnerViewRef?.();
    if (!scroll || !content) return;
    let current = true;
    const offset = viewport.anchor?.offset;
    target.current?.measureLayout(content, (_, y, _width, h) => {
      if (!current || offset !== viewport.anchor?.offset) return;
      if (offset !== undefined) {
        const before = previous.current;
        previous.current = {reveal, size, width, list, zoom, height: viewport.height};

        // A refresh notice can change the room while the player is comparing other spaces.
        if (before.height && before.reveal === reveal && before.size === size && before.width === width &&
            before.list === list && before.zoom === zoom &&
            (offset < 0 || before.height <= viewport.height || y >= offset + before.height || y + h <= offset)) return;
        if (y < offset || y + h > offset + viewport.height) {
          scroll.scrollTo({y: Math.max(0, y - (viewport.height - h) / 2), animated: false});
        }
        return;
      }

      // Keep the wrapped toolbar above the highlighted hex when both fit.
      const fits = !zoom && !list && y + h <= mapTop + viewport.height;
      scroll.scrollTo({y: fits ? mapTop : Math.max(mapTop, y - (viewport.height - h) / 2), animated: false});
    });
    return () => { current = false; };
  }, [reveal, size, width, mapTop, zoom, list, viewport?.height, viewport?.ref, viewport?.anchor]);
  React.useEffect(() => {
    if (!reveal || !viewport || !zoom || list) return;
    const row = horizontal.current;
    const board = row?.getInnerViewRef?.();
    let current = true;
    if (row && board) target.current?.measureLayout(board, (x, _, w) => {
      if (current && (highlight || x < pan.current || x + w > pan.current + width)) {
        row.scrollTo({x: Math.max(0, x - (width - w) / 2), animated: false});
      }
    });
    return () => { current = false; };
  }, [reveal, highlight, width, zoom, list, viewport?.ref]);
  function spaceLabel(space: Space) {
    return describe(space, view, !!space.bonus.length && enabled(space) && printedOnly?.(space.id));
  }
  function cell(space: Space) {
    const active = reveal === space.id;
    const fresh = placed?.includes(space);
    const contributes = onPick && !active && contributors?.includes(space.id);
    const seat = seatNumber(namedPlayerByColor(view, space.color)?.color);
    const disabled = !enabled(space);
    const press = guardNextPress(() => inspect(space));
    return (
      <Pressable
        key={space.id}
        ref={spaceRef(space)}
        disabled={disabled}
        accessibilityRole="button"
        testID={`map.${space.id}`}
        aria-pressed={active}
        accessibilityLabel={(seat ? 'Seat ' + seat + ', ' : '') + spaceLabel(space) + (fresh ? ', Just placed' : contributes ? ', Contributes' : '')}
        accessibilityState={{selected: active, disabled}}
        onPress={event => {if (!swipes?.dragged(event)) press(event);}}
        style={({pressed}) => [
          s.hex,
          {width: size, height: Math.ceil(size * 0.866), opacity: pressed ? 0.6 : disabled && !contributes ? 0.35 : 1},
        ]}
      >
        {(active || fresh) && <Hex size={size+2} color={active ? c.minimum : c.gold} />}
        {contributes && <Hex size={size+2} color={space.tileType === 1 ? c.mint : c.revision} />}
        <Hex size={active || contributes ? size - 5 : fresh ? size - 3 : size} color={tone(space)} />
        {marker(space, active || contributes ? size-7 : size, onPick ? size : undefined)}
        {active && !!onPick && <View style={s.check}><Ionicons name="checkmark" size={12} color={c.bg} /></View>}
        {/* The next row paints its upper tip over the lower left corner. */}
        {!!space.color && <View style={[s.dot, onPick && {left: size / 4 - 4}, {backgroundColor: playerColor(space.color)}]}>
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
    <View testID="map.board" onTouchStart={keepTouch} style={[s.block, compact && {gap: 4}]} onLayout={({nativeEvent: {layout}}) => {
      setWidth(layout.width);
      if (viewport?.top) viewport.top.current = layout.y ?? 0;
      setMapTop(layout.y ?? 0);
    }}>
      {open && focus && <Tile space={focus} view={view} source={record?.source} close={() => {
        setOpen(false);
        if (focus.id === highlight) dismiss?.();
      }} />}
      {onPick && !fixed && <MapMode list={list} onChange={onChange} />}
      {list ? (
        <>
          {!onPick && <Control style={s.zoom} accessibilityRole="button" onPress={() => setOwnList(false)}><Text style={s.link}>Back to map</Text></Control>}
          <Text style={s.body}>{onPick ? legal.length + ' available · Choose a space' : 'Inspect a space'}</Text>
          {legal.map((space) => {
            const active = reveal === space.id;
            const fresh = placed?.includes(space);
            const label = spaceLabel(space);
            return (
              <Control key={space.id} accessibilityRole={onPick ? 'radio' : 'button'} accessibilityState={onPick ? {checked: active} : {selected: active}}
                ref={spaceRef(space)} testID={`list.${space.id}`} accessibilityLabel={fresh ? label + ', Just placed' : label} onPress={guardNextPress(() => inspect(space))}
                style={[s.space, s.line, {gap: 10, minHeight: 52, borderWidth: 1, borderColor: fresh ? c.gold : 'transparent'},
                  onPick && {borderRadius: 0}, fresh && {borderBottomColor: c.gold}]}>
                <Text style={[s.body, {flex: 1, color: c.white}]}>{label}</Text>
                <Ionicons aria-hidden name={!onPick ? 'chevron-forward' : active ? 'checkmark-circle' : 'ellipse-outline'} size={22}
                  color={active ? c.hot : c.muted} />
              </Control>
            );
          })}
        </>
      ) : (
        <>
          <View style={[s.line, {columnGap: 8, flexWrap: 'wrap'}, highlight && {justifyContent: 'flex-end'}]}>
            {/* Keep the board name mounted when the Mars caption expires. */}
            {viewport && !onPick ? <View style={{flex: 1, minWidth: 60, flexDirection: 'row'}}>
              <Text style={[s.body, {flexShrink: 1}]} accessibilityLiveRegion="polite">{view.game.gameOptions.boardName}</Text>
              <View style={{flex: 1}}>
                {!!caption && feedback && <MoveLabel key={[caption, window.width, window.fontScale, feedback.expiresAt].join('/')}
                  expiresAt={feedback.expiresAt} text={caption} left={layout.gap} right={0} />}
              </View>
            </View> : <Text style={[s.body, {flex: 1, minWidth: 60}, compact && {lineHeight: 16}]} accessibilityLiveRegion="polite">
              {onPick && focus && !pinned
                ? spaceLabel(focus)
                : onPick ? `${legal.length} available · Tap to select a space` : view.game.gameOptions.boardName}
            </Text>}
            {highlight && <Control style={s.zoom} accessibilityRole="button" accessibilityLabel="Clear highlight" onPress={dismiss}>
              <Text style={s.link}>Clear highlight</Text>
            </Control>}
            {!onPick && <Control accessibilityRole="button" accessibilityLabel="List" onPress={() => setOwnList(true)} style={s.zoom}>
              <Ionicons name="list" size={17} color={c.mint} /><Text style={s.link}>List</Text>
            </Control>}
            <Control accessibilityRole="button" accessibilityLabel={zoom ? 'Fit' : 'Zoom'} onPress={() => setZoom(!zoom)} style={s.zoom}>
              <Ionicons name={zoom ? 'contract' : 'expand'} size={17} color={c.mint} />
              <Text style={s.link}>{zoom ? 'Fit' : 'Zoom'}</Text>
            </Control>
          </View>
          {size > 3 && (
            <ScrollView key={String(zoom)} ref={horizontal} horizontal scrollsToTop={false} scrollEnabled={zoom}
              onScroll={zoom && onPick ? e => {pan.current = e.nativeEvent.contentOffset.x;} : undefined} scrollEventThrottle={16}
              contentContainerStyle={[s.map, compact && !zoom && {paddingVertical: 6}]}>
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
  wrap: {flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 6, rowGap: 3, maxWidth: '100%'},
  gain: {flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: '100%'},
  result: {fontSize: textSize.metric, lineHeight: 20, fontWeight: '600', color: c.white, flexShrink: 1},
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
  check: {position: 'absolute', right: 0, top: 2, width: 12, height: 12, borderRadius: layout.small,
    backgroundColor: c.hot, alignItems: 'center', justifyContent: 'center'},
  seat: {fontSize: textSize.fine, lineHeight: 11, fontWeight: '800', color: c.bg},
  code: {fontSize: textSize.caption, fontWeight: '800', color: c.mapMark},
  body: {fontSize: textSize.small, lineHeight: 20, color: c.muted},
  reserve: {fontSize: textSize.small, lineHeight: 15, fontWeight: '800', color: c.white},
  mode: {flex: 1, padding: 12, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center'},
  link: {fontSize: textSize.small, fontWeight: '700', color: c.mint},
  zoom: {flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 3},
  space: {padding: 12, borderRadius: layout.radius},
});
