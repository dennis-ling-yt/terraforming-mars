import React, {useState} from 'react';
import {Text, View} from './Phone';
import {StyleSheet, useWindowDimensions, type Pressable} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {c, layout, phoneScale, resources, size, tags, type} from './design';
import {boardKey, boardSeat, seatNumber, viewerSeat, type PlayerView, type PublicPlayer, type Units} from './game';
import {BoardIcon} from './GameIcon';
import {Control} from './UI';
import {Dropdown, type Anchor} from './FilterSheet';
import {guardNextPress} from './turnDraft';
import {useDetailFocus, useSheet} from './CardRow';
import {cardInfo} from './cards';
import {playerState} from './standings';
import {keepTouch, usePressVisit} from './gameSwipes';
import {balances, stockLabel} from './inventory';
import {ResourceCell, resourceCellWidth} from './ResourceCell';
import {shortName} from './shortName';
import {Covered} from './navigation';
import {opponentName, orderDiameter, rosterPoints, SeatMark, seatName, stripSpacing} from './Players';

function seatLabel(view: PlayerView, seat: PublicPlayer) {
  const number = seatNumber(seat.color);
  const name = viewerSeat(view, seat) ? seatName(seat) + ' (you)' : opponentName(seat);
  return number ? name + ', Seat ' + number : name;
}

export function PlayerSwitcher({view, player, select}: {
  view: PlayerView; player?: PublicPlayer; select: (player?: PublicPlayer) => void;
}) {
  const {width, fontScale} = useWindowDimensions();
  const covered = React.useContext(Covered);
  const visit = usePressVisit(view, covered);
  const name = (p: PublicPlayer) => viewerSeat(view, p) ? 'You' : opponentName(p);

  // Reserve the All button and gaps before measuring the player labels.
  const room = Math.min(layout.maxWidth, width) - 2 * layout.gutter - layout.tap - view.players.length;
  const available = room / Math.max(1, view.players.length);
  const [widths, setWidths] = useState<Record<string, number>>({});
  const key = (seat: PublicPlayer) => width + ':' + fontScale + ':' + name(seat);
  const scale = phoneScale(width);
  const label = [all.label, {fontSize: size.body}];
  const paddingVertical = stripSpacing(width, fontScale).inset;

  const textScale = scale * fontScale;
  const identityWidth = orderDiameter * textScale + 4;
  const fits = (p: PublicPlayer) => {
    const textWidth = widths[key(p)] ?? name(p).length * size.body * textScale * 0.55;
    return available >= Math.max(layout.tap, identityWidth + Math.ceil(textWidth));
  };

  // Up to four players share the strip with shortened names while a few letters of each still show.
  const chars = (available - identityWidth) / (size.body * textScale * 0.62);
  const shorten = view.players.length <= 4 && chars >= 4;

  // Below 375 pt the resource arrow leaves less than 44 pt clear on a crowded player button.
  const menu = (width < 375 && view.players.length >= 4) || (!shorten && !view.players.every(fits));

  // A resize moves the menu button, so it closes a list placed below the old position.
  const [open, show] = useSheet(width + ':' + (player ? boardKey(player) : ''));
  const [anchor, setAnchor] = useState<Anchor>({x: 0, y: 0, width: 0, height: 0});
  const trigger = useDetailFocus(open);
  const first = React.useRef<React.ComponentRef<typeof Pressable>>(null);
  const openMenu = () => trigger.current?.measureInWindow((x, y, width, height) => {
    setAnchor({x, y, width, height});
    show(true);
  });
  const position = (seat: PublicPlayer) => view.players.indexOf(seat);
  const passed = (seat: PublicPlayer) => view.game.phase !== 'end' && view.game.passedPlayers &&
    playerState(view, seat) === 'Passed';
  const describe = (seat: PublicPlayer) => [seatLabel(view, seat), 'Position ' + (position(seat) + 1) + ' of ' + view.players.length,
    passed(seat) && 'Passed'].filter(Boolean).join(', ');
  function identity(seat: PublicPlayer, picker = false) {
    const done = passed(seat);
    const title = menu || fits(seat) ? name(seat) : shortName(view, seat, chars);
    return <>
      <SeatMark seat={seat} passed={done} index={position(seat)} scale={textScale}
        testID={(picker ? 'picker.ring.' : 'players.ring.') + seat.color} />
      <View style={picker ? all.pickerName : all.tabName}>
        <Text numberOfLines={menu ? undefined : 1} ellipsizeMode="middle"
          style={[picker ? [all.name, {fontSize: size.body}] : label, !picker && seat === player && all.current, done && {opacity: 0.76}]}>
          {picker && viewerSeat(view, seat) ? seatName(seat) + ' (you)' : title}
        </Text>
      </View>
    </>;
  }
  function tab(seat?: PublicPlayer, index?: number) {
    const active = seat === player;
    const unique = !seat || boardSeat(view, boardKey(seat));
    return (
      <Control key={seat ? unique ? boardKey(seat) : index : 'all'} disabled={covered || !unique} testID={seat ? 'players.switch.' + seat.color : 'players.all'}
        accessibilityRole="tab" accessibilityLabel={seat ? describe(seat) : 'All players'}
        accessibilityState={{selected: active}} onPress={guardNextPress(() => select(seat), visit)}
        style={[all.tab, {paddingVertical}, !seat && all.allButton]}>
        {seat ? identity(seat) : <Text style={[label, active && all.current]}>All</Text>}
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
          accessibilityState={{expanded: open}} onPress={guardNextPress(openMenu, visit)}
          accessibilityLabel={player ? 'Choose a player, ' + describe(player) : 'Choose a player'}
          style={[all.tab, all.menu, {paddingVertical}]}>
          {player ? identity(player) : <Text style={[label, all.pickerName]}>Choose a player</Text>}
          <Ionicons name="chevron-down" size={size.body} color={c.muted} />
        </Control>
      )}
      {open && <Dropdown label="player list" anchor={anchor} heading={first} onClose={() => show(false)}>
        {close => view.players.map((p, i) => (
          <Control key={boardKey(p) + i} ref={p === (player ?? view.players[0]) ? first : undefined} disabled={!boardSeat(view, boardKey(p))} testID={'players.switch.' + p.color} accessibilityRole="button"
            accessibilityLabel={describe(p) + ', ' + p.terraformRating + ' TR'}
            accessibilityState={{selected: player === p}}
            onPress={event => close(event, () => {if (visit.live) select(p);})} style={all.person}>
            {identity(p, true)}
            <Text style={type.body}>{p.terraformRating} TR</Text>
            <Ionicons name={player === p ? 'checkmark' : 'chevron-forward'} size={size.head} color={c.muted} />
          </Control>
        ))}
      </Dropdown>}
    </View>
  );
}

const modes = {overview: 'Overview', resources: 'Resources', tags: 'Tags'};
type Mode = keyof typeof modes;
export type ComparisonState = {mode: Mode; sort?: {key: string; production: boolean}};
const tagOrder = ['science', 'plant', 'space', 'jovian', 'building', 'earth',
  'animal', 'microbe', 'power', 'city', 'wild', 'event'];
type Column = {key: string; label: string; text?: string; icon?: string; resource?: keyof Units; locked?: boolean};

function columns(mode: Mode, production: boolean, publicScores: boolean): Column[] {
  if (mode === 'overview') {
    return [
      {key: 'tr', text: 'TR', label: 'Terraform rating'},
      {key: 'hand', text: 'Hand', label: 'Cards in hand'},
      {key: 'played', text: 'Played', label: 'Projects played'},
      {key: 'megacredits', text: 'M€', label: 'Megacredits'},
      {key: 'vp', text: 'VP', label: 'Victory points', locked: !publicScores},
    ];
  }
  if (mode === 'tags') return tagOrder.map(key => ({
    key, icon: 'tag-' + key, label: key === 'event' ? 'Events played' : tags[key].label,
  }));
  return (Object.keys(resources) as (keyof Units)[]).map(key => ({
    key, resource: key, icon: resources[key].icon,
    label: (key === 'megacredits' ? 'M€' : resources[key].label) + (production ? ' production' : ' stock'),
  }));
}

function values(view: PlayerView, player: PublicPlayer, mode: Mode, publicScores: boolean): Record<string, number | 'Hidden' | undefined> {
  if (mode === 'overview') {
    const played = (player.tableau ?? []).filter(card => {
      const kind = cardInfo(card.name).type;
      return kind !== 'corporation' && kind !== 'prelude';
    }).length;
    const hidden = !publicScores && !(view.game.gameOptions.showVP === 'yours' && viewerSeat(view, player));
    const total = rosterPoints(view, player)?.total;
    const number = (n: number) => Number.isFinite(n) ? n : undefined;
    return {tr: number(player.terraformRating), hand: number(player.cardsInHandNbr), played, megacredits: number(player.megacredits),
      vp: hidden ? 'Hidden' : Number.isSafeInteger(total) ? total : undefined};
  }
  if (mode === 'tags') return Object.fromEntries(tagOrder.map(key => [key, player.tags?.[key] ?? 0]));
  return {};
}

function discounts(player: PublicPlayer) {
  const amounts: Record<string, number> = {all: player.cardDiscount ?? 0};
  for (const card of player.tableau ?? []) {
    for (const {tag = 'all', amount} of card.discount ?? []) {
      amounts[tag] = (amounts[tag] ?? 0) + amount;
    }
  }
  return amounts;
}

export function AllPlayers({view, select, browsing}: {
  view: PlayerView; select: (player: PublicPlayer) => void; browsing?: {comparison?: ComparisonState};
}) {
  const covered = React.useContext(Covered);
  const [mode, setMode] = useState<Mode>(browsing?.comparison?.mode ?? 'overview');
  const [sort, setSort] = useState(browsing?.comparison?.sort);
  React.useLayoutEffect(() => {
    if (browsing) browsing.comparison = {mode, sort};
  }, [browsing, mode, sort]);
  const production = !!sort?.production;
  const {width, height, fontScale} = useWindowDimensions();
  const visit = usePressVisit(view, covered);
  const seated = viewerSeat(view);
  const publicScores = view.game.phase === 'end' || view.game.gameOptions.showVP === 'all';
  const fields = columns(mode, production, publicScores);
  const active = fields.find(field => field.key === sort?.key && !field.locked);
  const rows = view.players.map(player => {
    const cells = values(view, player, mode, publicScores);
    const stock = mode === 'resources' ? balances(player) : [];
    const item = stock.find(item => item.key === sort?.key);
    const value = item ? production ? item.production : item.amount : active && cells[active.key];
    return {player, cells, stock, value, off: mode === 'tags' ? discounts(player) : undefined};
  });

  // Sort both tag sections together. Ties preserve generation order.
  if (active) rows.sort((a, b) => {
    const x = a.value, y = b.value;
    if (x === undefined || y === undefined) return Number(x === undefined) - Number(y === undefined);
    return Number(y) - Number(x);
  });

  const overview = mode === 'overview';
  const usableWidth = Math.min(width, layout.maxWidth) - 2 * layout.gutter;
  const room = usableWidth / fontScale;
  const scale = phoneScale(width);

  // Keep each signed rate beside its stock and split wide rows before squeezing the names.
  const textScale = scale * fontScale;
  const minimum = (field: Column) => field.resource ? resourceCellWidth(view.players, field.resource, textScale) + 4 :
    mode === 'tags' ? Math.ceil(textScale * Math.max(36, ...rows.map(({cells, off}) => {
      const amount = off?.[field.key];
      return amount ? 10 * String(cells[field.key]).length + 2 * (12 + 8 * String(amount).length) : 0;
    }))) :
    field.key === 'vp' || field.key === 'played' ? Math.ceil(54 * textScale) : Math.ceil(36 * textScale);
  const nameSpace = Math.max(72, 66 * textScale);

  // A discount in one section must reserve the same column width in every section.
  const tagWidths = mode === 'tags' ? fields.map(minimum) : undefined;
  function columnWidth(field: Column, index: number, across: number) {
    if (!tagWidths) return Math.max(layout.tap, minimum(field));
    return Math.max(layout.tap, ...tagWidths.filter((_, i) => i % across === index));
  }
  const across = [6, 3, 2, 1].find(n => {
    if (n > 3 && room < 280 || n > 2 && room < 210) return false;
    for (let i = 0; i < fields.length; i += n) {
      const needed = fields.slice(i, i + n).reduce((sum, field, j) => sum + columnWidth(field, j, n), nameSpace);
      if (needed > usableWidth) return false;
    }
    return true;
  }) ?? 1;
  const groups: Column[][] = [];
  for (let i = 0; i < fields.length; i += across) groups.push(fields.slice(i, i + across));
  const ratio = across === 6 ? (overview ? 0.14 : mode === 'resources' ? 0.13 : 0.12) : across === 3 ? 0.20 : 0.29;
  const heading = {fontSize: size.small};
  const paddingVertical = stripSpacing(width, fontScale).inset;
  return (
    <View testID="comparison">
      <View style={all.segments}>
        {(Object.keys(modes) as Mode[]).map(key => (
          <Control key={key} disabled={covered} testID={'comparison.' + key} accessibilityRole="tab"
            accessibilityLabel={modes[key]}
            accessibilityState={{selected: key === mode}} onPress={() => {
              if (!visit.live) return;
              setMode(key);
              setSort(undefined);
            }}
            style={[all.segment, {paddingVertical}]}>
            <Text style={[all.label, heading, key === mode && all.current]}>{modes[key]}</Text>
          </Control>
        ))}
      </View>
      {mode === 'resources' && <View style={all.sortBy}>
        <Text style={type.small}>Sort by</Text>
        {['Stock', 'Production'].map(label => {
          const rate = label === 'Production';
          const selected = !!active && production === rate;
          return <Control key={label} disabled={covered} testID={'comparison.by.' + label.toLowerCase()} accessibilityRole="radio"
            accessibilityLabel={'Sort by ' + label.toLowerCase()} accessibilityState={{checked: selected}}
            onPress={() => {
              if (visit.live) setSort({key: active?.key ?? 'megacredits', production: rate});
            }} style={all.header}>
            <Text style={[all.label, selected && all.current]}>{label}</Text>
          </Control>;
        })}
      </View>}
      {groups.map((group, index) => {
        const widths = group.map((field, j) => columnWidth(field, j, across));
        const spare = Math.max(0, (usableWidth - nameSpace - widths.reduce((a, b) => a + b, 0)) / widths.length);
        const sizes = widths.map(w => ({width: Math.floor(Math.max(w, Math.min(w + spare, usableWidth * ratio))), minWidth: layout.tap}));
        const chars = (usableWidth - sizes.reduce((sum, cell) => sum + cell.width, 0) - orderDiameter * textScale - 6) / (size.body * textScale * 0.62);
        const suffix = index ? '.' + index : '';
        return <View key={index}>
          <View style={all.row}>
            <Control testID={'comparison.reset' + suffix} accessibilityRole="button" disabled={covered || !active}
              accessibilityLabel={active ? 'Restore turn order' : 'Player'} onPress={() => {if (visit.live) setSort(undefined);}}
              style={[all.header, all.playerColumn, {alignItems: 'flex-start'}]}>
              <Text style={[type.small, heading]}>{active ? 'Reset' : 'Player'}</Text>
            </Control>
            {group.map(({key, label, icon, text, locked}, j) => (
              <Control key={key} disabled={covered || locked} testID={'comparison.sort.' + key} accessibilityRole="button"
                accessibilityLabel={locked ? label : active?.key === key ? label + ', descending. Restore turn order' : 'Sort by ' + label}
                accessibilityState={{selected: active?.key === key}} onPress={() => {
                  if (visit.live && !locked) setSort(active?.key === key ? undefined : {key, production});
                }}
                style={[all.header, sizes[j], active?.key === key && all.sorted]}>
                {icon ? <BoardIcon name={icon} size={20 * scale} /> : <Text style={[type.small, heading]}>{text}</Text>}
              </Control>
            ))}
          </View>
          {rows.map(({player, cells, stock, off}, i) => {
            const general = index === 0 && off?.all;
            const unique = boardSeat(view, boardKey(player));
            const state = view.game.phase !== 'end' && view.game.passedPlayers && playerState(view, player);
            const passed = state === 'Passed';
            const status = (overview || passed) && state;
            return (
              <Control key={unique ? boardKey(player) : i} disabled={covered || !unique || !seated} testID={'comparison.row.' + player.color + suffix} accessibilityRole="button"
                accessibilityLabel={[seatLabel(view, player), status, general && 'All cards, ' + general + ' megacredits off',
                  ...group.map(f => f.resource ?
                  stockLabel(player, stock.find(item => item.key === f.resource)!) : f.label + ' ' + (cells[f.key] ?? 'unavailable') +
                    (off?.[f.key] ? ', ' + off[f.key] + ' megacredits off' : ''))]
                  .filter(Boolean).join(', ')} accessibilityHint={seated && unique ? 'Open board' : undefined}
                onPress={guardNextPress(() => {if (seated && unique) select(player);}, visit)}
                style={[all.row, {minHeight: height <= 650 ? layout.tap : 55 * scale}]}>
                <View style={[all.identity, all.playerColumn]}>
                  <SeatMark seat={player} passed={passed} scale={textScale} />
                  <View style={all.grow}>
                    <Text testID={'comparison.' + player.color + '.name' + suffix} numberOfLines={1} adjustsFontSizeToFit
                      style={[all.name, {fontSize: size.body}, passed && {opacity: 0.76}]}>{shortName(view, player, chars)}</Text>
                    {!!general && <Text style={all.discount}>All −{general} M€</Text>}
                    {!!status && !passed && <Text style={[all.status, heading]}>{status}</Text>}
                  </View>
                </View>
                {group.map(({key, resource}, j) => {
                  const id = 'comparison.' + player.color + '.' + key;
                  return <View key={key} testID={resource ? undefined : id} style={[all.cell, sizes[j], active?.key === key && all.focused]}>
                    {off?.[key] ? <View style={all.pair}>
                      <View style={all.grow} />
                      <Text style={[all.name, all.value, {fontSize: size.body}]}>{cells[key]}</Text>
                      <Text style={[all.grow, all.discount]}>−{off[key]}</Text>
                    </View> : resource ? <ResourceCell testID={id} player={player} players={view.players} resource={resource} /> :
                      <Text style={cells[key] === 'Hidden' ? type.small : [all.name, all.value, {fontSize: size.body}]}>{cells[key] ?? '?'}</Text>}
                  </View>;
                })}
              </Control>
            );
          })}
        </View>;
      })}
      <Text style={[type.small, all.note]} accessibilityLiveRegion="polite">
        {active ? 'Sorted by ' + active.label + ' · Tap Reset for turn order.' :
          seated ? 'Tap a column to sort or a player to open their board.' : 'Tap a column to sort.'}
      </Text>
      {mode === 'resources' && <Text style={type.small}>M€ production excludes TR.</Text>}
    </View>
  );
}

const all = StyleSheet.create({
  grow: {flex: 1, minWidth: 0},
  pickerName: {flex: 1, minWidth: 0},
  measure: {position: 'absolute', left: 0, right: 0, top: 0, flexDirection: 'row', overflow: 'hidden',
    opacity: 0, height: 1},
  rail: {flexDirection: 'row', marginHorizontal: layout.gutter, gap: 1},
  tab: {flex: 1, minHeight: layout.tap, alignItems: 'center', justifyContent: 'center', gap: 4,
    flexDirection: 'row'},
  allButton: {maxWidth: layout.tap},
  tabName: {flexShrink: 1, alignItems: 'center'},
  label: {fontSize: size.small, fontWeight: '600', color: c.muted, textAlign: 'center', flexShrink: 1},
  current: {color: c.cyan},
  menu: {justifyContent: 'space-between', paddingHorizontal: 10},
  person: {gap: layout.gap, flexDirection: 'row', alignItems: 'center', minHeight: 54, paddingHorizontal: layout.gap},
  segments: {flexDirection: 'row', flexWrap: 'wrap', gap: 2, paddingHorizontal: 2},
  sortBy: {flexDirection: 'row', flexWrap: 'wrap', gap: 16, alignItems: 'center'},
  segment: {flex: 1, minHeight: layout.tap, justifyContent: 'center', alignItems: 'center'},
  row: {flexDirection: 'row', borderBottomWidth: 1, borderColor: c.line},
  header: {justifyContent: 'center', alignItems: 'center', minHeight: layout.tap},
  sorted: {borderBottomWidth: 2, borderColor: c.mint, backgroundColor: c.revisionSurface},
  playerColumn: {flex: 1, minWidth: 0},
  identity: {flexDirection: 'row', gap: 6, paddingVertical: 4, alignItems: 'center'},
  name: {color: c.white, fontSize: size.small, fontWeight: '600'},
  status: {fontSize: size.caption, color: c.muted},
  pair: {width: '100%', flexDirection: 'row', alignItems: 'baseline', gap: 2},
  discount: {color: c.mint, fontSize: size.small, fontVariant: ['tabular-nums'], fontWeight: '600'},
  cell: {justifyContent: 'center', alignItems: 'center'},
  focused: {backgroundColor: c.revisionSurface},
  value: {fontVariant: ['tabular-nums'], textAlign: 'center'},
  note: {marginTop: 12},
});
