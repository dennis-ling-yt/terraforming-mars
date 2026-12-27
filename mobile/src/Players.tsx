import React, {useState} from 'react';
import {ScrollView, StyleSheet, Text, useWindowDimensions, View, type GestureResponderEvent} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {guardNextPress} from './turnDraft';
import {seatNumber, type PlayerView, type PublicPlayer, type Units} from './game';
import {Button} from './UI';
import {GlassControl} from './Glass';
import {FilterSheet} from './FilterSheet';
import {BoardIcon} from './GameIcon';
import {useDetailFocus, useSheet} from './CardRow';
import {SeatMark} from './PlayerComparison';
export {PlayerComparison, PlayerSwitcher} from './PlayerComparison';
import {tags, resources, c, display, uiEmphasis, type, layout, size} from './design';
import {categories, finalRanking, playerState, sources, tiebreaks, visiblePoints, waitingTitle} from './standings';
import {balances} from './inventory';

type SelectPlayer = (player: PublicPlayer) => void;

export {Seats} from './CardSeats';

export function useRowFocus(viewport: number, paged = false, onReveal?: (x: number) => void) {
  const row = React.useRef<React.ComponentRef<typeof ScrollView>>(null);
  const focus: React.ComponentProps<typeof View>['onFocus'] = event => {
    const node = row.current;
    const inner = node?.getInnerViewRef?.();
    if (!node || !inner || typeof event.currentTarget === 'number') return;
    event.currentTarget.measureLayout(inner, (x, _, w) => {
      const left = paged ? Math.floor((x + w / 2) / viewport) * viewport : x - Math.max(0, (viewport - w) / 2);
      const offset = Math.max(0, left);
      onReveal?.(offset);
      node.scrollTo({x: offset, animated: false});
    });
  };
  return {row, focus};
}

function balanceMargins(widths: number[], viewport: number, gap: number) {
  let remaining = viewport;
  let split = -1;
  let previous = -1;
  const margins = widths.map((width, i) => {
    remaining -= width;
    if (i === widths.length - 1) return remaining;
    remaining -= gap;
    if (widths[i + 1] <= remaining) return 0;
    previous = split;
    split = i;
    const spare = remaining;
    remaining = viewport;
    return spare;
  });

  // The last stop can overlap the preceding page. Align both edges between complete balances.
  let first = split + 1;
  while (first > 1 && widths[first - 1] + gap <= remaining) {
    remaining -= widths[--first] + gap;
  }
  let leading = 0;
  if (first <= split) {
    // Put unused room at the outer edges, never between two visible balances.
    const spare = Math.max(0, margins[split]);
    if (previous < 0) leading = spare;
    else margins[previous] += spare;
    margins[split] -= spare;
    margins[widths.length - 1] = remaining;
  }
  return {leading, margins};
}

export function Inventory({player, rival, owner}: {player: PublicPlayer; rival: boolean; owner?: string}) {
  const {width, height, fontScale} = useWindowDimensions();
  const compact = width < 411;
  const iconSize = (compact ? 18 : 22) * Math.max(1, fontScale);
  const [available, setAvailable] = useState(0);
  const [content, setContent] = useState(0);
  const items = balances(player);
  const [widths, setWidths] = useState(() => items.map(() => 0));
  const measured = widths.every(w => w > 0);
  const gap = s.inventory.gap;
  const units = widths.reduce((sum, w) => sum + w);
  const gaps = items.length - 1;
  const narrow = width < 360;
  const spacing = narrow || (compact && fontScale > 1 && units + gaps * gap > available) ? 3 : gap;
  const natural = measured ? units + gaps * spacing : content;
  const overflow = available > 0 && natural > available;
  const viewport = available - (overflow ? size.head : 0);
  const paged = overflow && measured && widths.every(w => w <= viewport);

  const pages = paged && balanceMargins(widths, viewport, spacing);
  const end = pages ? natural + pages.leading + pages.margins.reduce((sum, margin) => sum + margin, 0) - viewport : 0;
  const atEnd = React.useRef(false);
  const rememberOffset = (x: number) => {atEnd.current = end > 0 && x >= end - 1;};
  const {row, focus} = useRowFocus(viewport, paged, rememberOffset);
  const remember: React.ComponentProps<typeof ScrollView>['onScroll'] = ({nativeEvent}) => {
    rememberOffset(nativeEvent.contentOffset.x);
  };

  // An updated balance can change which neighbors fit beside Heat.
  React.useLayoutEffect(() => {
    if (!end) atEnd.current = false;
    if (atEnd.current) row.current?.scrollTo({x: end, animated: false});
  }, [end, row]);
  const strip = React.useRef<React.ComponentRef<typeof View>>(null);
  React.useLayoutEffect(() => {
    const size = strip.current?.getBoundingClientRect?.().width;
    if (size) setAvailable(size);
    const cells = row.current?.getInnerViewRef?.()?.children;
    if (!cells?.length) return;
    const sizes = Array.from(cells, cell => cell.getBoundingClientRect().width);
    if (sizes.length === items.length && sizes.every(Boolean)) setWidths(sizes);
  }, [width, fontScale, row, items.length]);
  return (
    <>
      {rival && <ScrollView scrollsToTop={false} style={{maxHeight: height * 0.2, marginBottom: 5}}>
        <View accessible accessibilityRole="text" style={[s.row, {paddingHorizontal: layout.gutter}]}
          accessibilityLabel={player.name + ', Seat ' + seatNumber(player.color) + ', Resources'}>
          <SeatMark color={player.color} />
          <Text style={s.ownerName}>{player.name} <Text style={type.small}>Resources</Text></Text>
        </View>
      </ScrollView>}
      <View ref={strip} style={s.strip} onLayout={event => setAvailable(event.nativeEvent.layout.width)}>
        <ScrollView ref={row} horizontal scrollsToTop={false} scrollEnabled={overflow} pagingEnabled={paged}
          onScrollBeginDrag={() => {atEnd.current = false;}} onScrollEndDrag={remember} onMomentumScrollEnd={remember}
          showsHorizontalScrollIndicator={false}
          onContentSizeChange={measured ? undefined : setContent} contentContainerStyle={{...s.inventory, gap: spacing}}>
          {items.map(({key, amount, production}, i) => {
            const {label, icon} = resources[key];
            const resource = key === 'megacredits' ? 'Megacredits' : label;
            const metal = key === 'steel' || key === 'titanium';
            const value = metal ? player[`${key}Value`] : undefined;
            const worth = Number.isFinite(value) ? value : undefined;
            let description = resource + ', stock ' + (amount ?? 'unavailable') + ', production ' + (production ?? 'unavailable');
            if (metal) description += worth === undefined ? ', worth unavailable' : ', worth ' + worth + ' megacredits each';
            const color = production === undefined ? c.muted : production === '+0' ? c.white :
              production.startsWith('-') ? c.hot : c.mint;
            return <View key={key} testID={'stock.' + key} style={[s.unit, pages && {marginLeft: i === 0 ? pages.leading : 0, marginRight: pages.margins[i]}]}
              onLayout={event => {
                const w = event.nativeEvent.layout.width;
                setWidths(previous => previous[i] === w ? previous : previous.map((width, index) => index === i ? w : width));
              }}
              accessible accessibilityRole="text" focusable tabIndex={0} onFocus={focus}
              accessibilityLabel={owner ? owner + ', ' + description : description}>
              <View style={s.symbol}>
                <BoardIcon name={icon} size={iconSize} />
                {metal && <Text style={[s.rate, {minWidth: iconSize, marginTop: -iconSize / 3}]}>×{worth ?? '?'}</Text>}
              </View>
              {narrow ? <View style={s.stacked}>
                <Text style={[display, {fontSize: size.small}]}>{amount ?? '?'}</Text>
                <Text style={[display, {fontSize: size.caption, color}]}>{production ?? '?'}</Text>
              </View> : <>
                <Text style={[display, {fontSize: compact ? size.small : size.head}]}>{amount ?? '?'}</Text>
                <Text style={[display, {fontSize: compact ? size.caption : size.small, color}]}>{production ?? '?'}</Text>
              </>}
            </View>;
          })}
        </ScrollView>
        {overflow && <Ionicons aria-hidden accessible={false} allowFontScaling={false} name="swap-horizontal" color={c.muted}
          size={size.head} style={{width: size.head}} />}
      </View>
    </>
  );
}

type Points = PublicPlayer['victoryPointsBreakdown'];

function ScoreRow({points, category}: {points: Points; category: keyof typeof categories}) {
  const [expanded, setExpanded] = useState(false);
  const label = categories[category];
  const details = sources(points, category);
  return (
    <View>
      <View style={s.row}>
        <Text style={[s.body, s.grow]}>{label}</Text>
        {!!details.length && (
          <GlassControl
            testID={'score.' + category}
            accessibilityRole="button"
            aria-expanded={expanded} accessibilityState={{expanded}}
            accessibilityLabel={label + ' point sources'}
            onPress={() => setExpanded(!expanded)}
            style={s.expand}
          >
            <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={18} color={c.mint} />
          </GlassControl>
        )}
        <Text style={s.strong}>{points[category]} VP</Text>
      </View>
      {expanded && details.map(({label, vp}, i) => (
        <View key={i} style={[s.row, s.source]}>
          <Text style={[type.small, s.grow]}>{label}</Text>
          <Text style={[type.body, vp < 0 && s.penalty]}>{vp} VP</Text>
        </View>
      ))}
    </View>
  );
}

export function BoardSummary({view, player, select, roster = false}: {
  view: PlayerView; player: PublicPlayer; select: SelectPlayer; roster?: boolean;
}) {
  const points = visiblePoints(view, player);
  const [expanded, setExpanded] = useState(false);
  const [comparing, compare] = useSheet();
  const trigger = useDetailFocus(comparing);
  const ended = view.game.phase === 'end';
  const keys = Object.keys(categories) as Array<keyof typeof categories>;
  const summary = points && keys.filter(key => points[key]).map(key =>
    (key === 'terraformRating' ? 'Rating' : categories[key]) + ' ' + points[key]).join(' · ');
  const state = !ended && playerState(view, player);
  const title = player.color === view.color ? (roster ? 'You' : 'My board') : player.name;
  const {width, fontScale} = useWindowDimensions();
  const large = player.color !== view.color && fontScale > 1.2;
  const counts = roster ? Object.entries(player.tags).filter(([, count]) => count > 0) : [];
  const wrapTags = counts.length > 4 || fontScale > 1 || !!points;
  const tagCounts = counts.length > 0 && (
    <View testID="board.counts" style={[s.counts, !wrapTags && s.inlineCounts]}>
      {counts.map(([name, count]) => (
        <View key={name} accessible accessibilityLabel={(tags[name]?.label ?? (name === 'event' ? 'Event' : name)) + ' ×' + count}
          style={s.tagCount}>
          <BoardIcon name={'tag-' + name} size={18 * Math.max(1, fontScale)} />
          <Text style={type.strong}>{count}</Text>
        </View>
      ))}
    </View>
  );
  const rating = <View accessible accessibilityLabel={title + ', ' + player.terraformRating + ' TR'}
    style={[s.row, roster && s.rating]}>
    <BoardIcon name="tr" size={20} />
    <Text style={type.strong}>{player.terraformRating} TR</Text>
  </View>;
  const compactScore = !!points && fontScale <= 1;
  const hand = <Text style={[type.small, s.inHand, compactScore && s.withScore]}>
    {[state, player.cardsInHandNbr + ' in hand'].filter(Boolean).join(compactScore && width < layout.compact ? '\n' : ' · ')}
  </Text>;
  const score = points && !ended ? (
    <GlassControl testID="score.summary" glassInset={3} accessibilityRole="button" aria-expanded={expanded}
      accessibilityLabel={title + ', ' + points.total + ' victory points, score breakdown'}
      accessibilityState={{expanded}} onPress={() => setExpanded(!expanded)} style={[s.row, s.summary, roster && s.rosterScore]}>
      <Text style={s.points}>{points.total} VP</Text>
      <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={size.head} color={c.gold} />
    </GlassControl>
  ) : (points || !roster) && <Text style={[s.points, {marginLeft: 'auto'}]}>{points ? points.total + ' VP' : 'VP hidden'}</Text>;
  return (
    <View>
      {roster ? (
        <View testID="board.summary" style={s.boardStock}>
          <View style={s.metrics}>
            <View style={[s.row, s.metricRow]}>
              {rating}
              {!wrapTags && tagCounts}
              {fontScale <= 1 && hand}
              {score}
            </View>
            {fontScale > 1 && hand}
            {wrapTags && tagCounts}
          </View>
          {player.color !== view.color && <>
            <View style={s.rule} />
            <View testID={'board.stock.' + player.color}>
              <Inventory player={player} rival={false} owner={title} />
            </View>
          </>}
        </View>
      ) : <>
        <View style={large ? {alignItems: 'flex-start', gap: 8} : s.row}>
          <Text accessibilityRole="header" style={[type.heading, !large && s.grow]}>{title}</Text>
          <GlassControl ref={trigger} testID="board.compare" glassInset={3} accessibilityRole="button" accessibilityLabel="Compare players"
            onPress={guardNextPress(() => compare(true))} style={[s.row, s.compare]}>
            <Ionicons name="stats-chart-outline" size={17} color={c.revision} />
            <Text style={[type.strong, {color: c.revision, flexShrink: 1}]}>Compare</Text>
          </GlassControl>
        </View>
        <View style={[s.row, {flexWrap: 'wrap'}]}>
          {rating}
          <Text style={type.strong}>{player.cardsInHandNbr} in hand</Text>
          {score}
        </View>
        {!ended && (state || summary) ? <Text style={type.small}>{[summary, state].filter(Boolean).join(' · ')}</Text> : null}
      </>}
      {points && (ended || expanded) && <View style={s.panel}>
        <Text style={type.strong}>Score breakdown</Text>
        {keys.map(category => <ScoreRow key={category} points={points} category={category} />)}
      </View>}
      {!roster && comparing && <FilterSheet title="Compare players" onClose={() => compare(false)}>
        {close => <Players view={view} select={(next, event) => close(event, () => select(next))} />}
      </FilterSheet>}
    </View>
  );
}

// Keep hidden scores out of the menu, row labels, and sorting.
const metrics = {
  terraformRating: 'Terraform rating',
  vp: 'Victory points',
  cardsInHandNbr: 'Cards in hand',
  megacredits: 'M€',
  steel: 'Steel',
  titanium: 'Titanium',
  plants: 'Plants',
  energy: 'Energy',
  heat: 'Heat',
  megacreditProduction: 'M€ production',
  steelProduction: 'Steel production',
  titaniumProduction: 'Titanium production',
  plantProduction: 'Plant production',
  energyProduction: 'Energy production',
  heatProduction: 'Heat production',
};
type Metric = keyof typeof metrics;
const productionKeys = {
  megacredits: 'megacreditProduction', steel: 'steelProduction', titanium: 'titaniumProduction',
  plants: 'plantProduction', energy: 'energyProduction', heat: 'heatProduction',
} as const satisfies Record<keyof Units, Metric>;
const resourceKeys = Object.keys(resources) as (keyof Units)[];

function metricValue(metric: Metric, view: PlayerView, player: PublicPlayer) {
  return metric === 'vp' ? visiblePoints(view, player)?.total : player[metric];
}

type SelectRow = (player: PublicPlayer, event: GestureResponderEvent) => void;
export function Players({view, select}: {view: PlayerView; select?: SelectRow}) {
  const [selected, setMetric] = useState<Metric>();
  const showVP = view.game.phase === 'end' || view.game.gameOptions.showVP === 'all';
  const metric = selected === 'vp' && !showVP ? undefined : selected;
  const rows = view.players.map(player => ({player}));
  if (metric) rows.sort((a, b) => (metricValue(metric, view, b.player) ?? 0) - (metricValue(metric, view, a.player) ?? 0));
  const [open, setOpen] = useState(false);
  const label = metric ? 'Compare · ' + metrics[metric] : 'Compare';
  const {width, fontScale} = useWindowDimensions();
  const room = Math.min(width, layout.maxWidth) / fontScale;
  const columns = room >= layout.compact ? 3 : room >= 280 ? 2 : 1;

  function option(key: Metric, resource?: keyof Units) {
    const selected = metric === key;
    return (
      <GlassControl key={key} testID={'compare.' + key} accessibilityRole="radio"
        accessibilityLabel={metrics[key]} accessibilityState={{checked: selected}}
        aria-checked={selected} style={[s.grow, s.option]}
        onPress={() => {setMetric(key); setOpen(false);}}>
        {resource && <BoardIcon name={resources[resource].icon} size={size.heading} />}
        <Text style={s.optionLabel}>{resource ? resources[resource].label : metrics[key]}</Text>
        {selected && <Ionicons name="checkmark" size={size.head} color={c.mint} />}
      </GlassControl>
    );
  }

  function group(title: string, choices: React.ReactNode[], across = columns) {
    const rows = [];
    for (let i = 0; i < choices.length; i += across) {
      rows.push(<View key={i} style={s.options}>{choices.slice(i, i + across)}</View>);
    }
    return (
      <View style={s.stack}>
        <Text accessibilityRole="header" style={type.label}>{title}</Text>
        {rows}
      </View>
    );
  }

  return (
    <>
      <View style={s.row}>
        <GlassControl
          testID="players.compare"
          accessibilityLabel={label}
          accessibilityRole="button"
          aria-expanded={open} accessibilityState={{expanded: open}}
          style={[s.grow, s.menu, s.row]}
          onPress={() => setOpen(!open)}
        >
          <Text style={[s.grow, s.mint]}>{label}</Text>
          <Ionicons color={c.mint} size={17} name={open ? 'chevron-up' : 'chevron-down'} />
        </GlassControl>
        {!!metric && (
          <GlassControl testID="compare.reset" accessibilityRole="button" style={s.menu} onPress={() => {setMetric(undefined); setOpen(false);}}>
            <Text style={s.mint}>Turn order</Text>
          </GlassControl>
        )}
      </View>
      {open && (
        <View accessibilityRole="radiogroup" accessibilityLabel="Compare players" style={s.groups}>
          {group('General', [option('terraformRating'), option('cardsInHandNbr'), ...(showVP ? [option('vp')] : [])],
            Math.min(columns, 2))}
          {group('Stock', resourceKeys.map(key => option(key, key)))}
          {group('Production', resourceKeys.map(key => option(productionKeys[key], key)))}
        </View>
      )}
      {!metric && <Text style={type.label}>Turn order</Text>}
      <PlayerRows view={view} rows={rows} metric={metric} select={select} />
    </>
  );
}

type Row = {player: PublicPlayer; rank?: number; shared?: boolean};

function PlayerRows({view, rows, metric, select}: {
  view: PlayerView; rows: Row[]; metric?: Metric; select?: SelectRow;
}) {
  return (
    <>
      {rows.map(({player, rank, shared}) => {
        const title = player.name + (player.color === view.color ? ' (you)' : '');
        const place = rank ? (shared ? 'Tied ' : '') + '#' + rank + '  ' : '';
        const state = playerState(view, player);
        const vp = visiblePoints(view, player)?.total;
        const value = metric ? String(metricValue(metric, view, player) ?? '?') : view.game.phase !== 'end' &&
          view.game.gameOptions.showVP === 'all' && vp !== undefined ? [state, vp + ' VP'].filter(Boolean).join(' · ') : state;
        return (
          <GlassControl key={player.color} testID={'player.' + player.color} accessibilityRole="button"
            accessibilityLabel={[place + title, 'Seat ' + seatNumber(player.color), player.terraformRating + ' TR',
              metric ? metrics[metric] + ' ' + value : value].filter(Boolean).join(', ')}
            disabled={!select} accessibilityHint={select && "Open board"} style={[s.row, s.compact]} onPress={event => select?.(player, event)}>
            <SeatMark color={player.color} />
            <Text style={[s.grow, s.strong]}>{place}{title}</Text>
            {metric !== 'terraformRating' && <Text style={type.small}>{player.terraformRating} TR</Text>}
            {metric && metric in resources && <BoardIcon name={resources[metric as keyof Units].icon} size={20} />}
            {!!value && <Text style={[s.mint, s.value]}>{value}</Text>}
            {select && <Ionicons name="chevron-forward" color={c.muted} size={16} />}
          </GlassControl>
        );
      })}
    </>
  );
}

function Results({view, onPlayers, onRematch}: {view: PlayerView; onPlayers: (player?: PublicPlayer) => void; onRematch: () => void}) {
  const rows = finalRanking(view);
  const winners = rows.filter(row => row.rank === 1);
  const mine = rows.find(row => row.player.color === view.color);
  if (!mine) return null;
  const title = winners.map(row => row.player.name).join(', ') + (winners.length > 1 ? ' tie for first' : ' wins');
  return (
    <View style={s.section}>
      <View style={s.stack}>
        <Text style={type.label} testID="scores.final">Final scores</Text>
        <Text style={type.heading}>{title} · {winners[0].player.victoryPointsBreakdown.total} VP</Text>
        <Text style={s.mint}>{mine.shared ? 'You tied for #' : 'You finished #'}{mine.rank} of {rows.length}</Text>
      </View>
      {tiebreaks(rows).map(note => <Text key={note} style={type.body}>{note}</Text>)}
      <PlayerRows view={view} rows={rows} select={(player, event) => guardNextPress(() => onPlayers(player))(event)} />
      <Button icon="repeat-outline" label="Rematch" onPress={onRematch} />
      <Button soft icon="people-outline" label="View players" onPress={guardNextPress(() => onPlayers())} />
    </View>
  );
}

export function Waiting({view, onCards, onMars, onActivity, onPlayers, onRematch}: {
  onRematch: () => void;
  view: PlayerView; onCards: () => void; onMars: () => void; onActivity: () => void; onPlayers: (player?: PublicPlayer) => void;
}) {
  if (view.game.phase === 'end') return <Results view={view} onPlayers={onPlayers} onRematch={onRematch} />;
  return (
    <View style={s.section}>
      <View style={s.panel}>
        <Ionicons name="time-outline" color={c.mint} size={30} />
        <Text style={type.heading}>{waitingTitle(view)}</Text>
      </View>
      <Button soft icon="albums-outline" label="Cards" onPress={guardNextPress(onCards)} />
      <Button soft icon="planet-outline" label="Mars" onPress={guardNextPress(onMars)} />
      <Button soft icon="time-outline" label="Recent activity" onPress={guardNextPress(onActivity)} />
    </View>
  );
}

const s = StyleSheet.create({
  grow: {flex: 1},
  row: {flexDirection: 'row', alignItems: 'center', gap: 8},
  panel: {padding: 14, borderWidth: 1, borderColor: c.panel, borderRadius: layout.radius, gap: 8, backgroundColor: c.panel},
  compact: {padding: 8, minHeight: 48, borderRadius: layout.radius},
  ownerName: {fontSize: size.small, fontWeight: '600', color: c.white, flexShrink: 1},
  compare: {paddingHorizontal: 10, flexShrink: 1},
  section: {gap: 12},
  stack: {gap: 8},
  boardStock: {paddingVertical: 6, gap: 4, borderRadius: layout.radius, backgroundColor: c.panel},
  metrics: {paddingHorizontal: layout.gap, gap: 4},
  metricRow: {flexWrap: 'wrap', rowGap: 4},
  rating: {gap: 4},
  counts: {flexDirection: 'row', flexWrap: 'wrap', columnGap: 7, rowGap: 4, maxWidth: '100%'},
  inlineCounts: {borderLeftWidth: 1, borderColor: c.backBorder, paddingLeft: layout.gap},
  tagCount: {flexDirection: 'row', alignItems: 'center', gap: 2},
  inHand: {marginLeft: 'auto', color: c.body},
  withScore: {flex: 1, textAlign: 'center'},
  rosterScore: {paddingHorizontal: 5, gap: 3},
  rule: {marginHorizontal: layout.gap, borderTopWidth: 1, borderColor: c.line},
  stacked: {alignItems: 'center'},
  value: {maxWidth: '42%', textAlign: 'right'},
  menu: {borderRadius: layout.small,
    paddingHorizontal: 12, paddingVertical: 8, justifyContent: 'center'},
  groups: {gap: layout.gutter},
  options: {flexDirection: 'row', gap: 6},
  option: {paddingHorizontal: 6, paddingVertical: 8, flexDirection: 'row', gap: 4,
    alignItems: 'center', justifyContent: 'center', borderRadius: layout.small},
  optionLabel: {...uiEmphasis, fontSize: size.small, flexShrink: 1, textAlign: 'center'},
  expand: {justifyContent: 'center', alignItems: 'center'},
  source: {paddingHorizontal: 9, paddingVertical: 6, backgroundColor: c.raised},
  penalty: {color: c.warning},
  summary: {paddingHorizontal: 10, marginLeft: 'auto'},
  points: {...type.strong, color: c.gold},
  strong: type.strong,
  body: type.body,
  mint: {...uiEmphasis, fontSize: size.small, color: c.mint},
  strip: {flexDirection: 'row', alignItems: 'center', marginHorizontal: layout.gap, minHeight: 27},
  inventory: {flexDirection: 'row', flexGrow: 1, justifyContent: 'space-between', gap: 4},
  unit: {flexDirection: 'row', gap: 2, alignItems: 'center'},
  symbol: {alignSelf: 'stretch', alignItems: 'center'},
  rate: {backgroundColor: c.multiplier, color: c.white, textAlign: 'center', fontSize: size.fine,
    fontWeight: '700', borderRadius: 3, overflow: 'hidden'},
});
