import React, {useState} from 'react';
import {Pressable, StyleSheet, Text, useWindowDimensions, View} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {seatNumber, type PlayerView, type PublicPlayer, type Units} from './game';
import {Button} from './UI';
import {FilterSheet} from './FilterSheet';
import {BoardIcon} from './GameIcon';
import {LinearGradient} from 'expo-linear-gradient';
import {Coin, ProductionPlate} from './CardFace';
import {actionStatus} from './cardGuide';
import {cardInfo} from './cards';
import {Tableau} from './Tableau';
import {playerColor} from './PlayMap';
import {resources, c, display, type, layout, plate, size} from './design';
import {categories, finalRanking, playerState, sources, tiebreaks, visiblePoints, waitingTitle} from './standings';
import {balances} from './inventory';

export function Inventory({player, rates}: {player: PublicPlayer; rates?: boolean}) {
  const largest = useWindowDimensions().width < layout.compact ? 1 : 1.25;
  return (
    <LinearGradient colors={plate.inventory} style={s.inventory}>
      {balances(player).map(({key, amount, production}) => {
        const {label, icon, gradient} = resources[key];
        const value = !rates ? undefined : key === 'steel' ? player.steelValue : key === 'titanium' ? player.titaniumValue : undefined;
        return (
          <View
            key={key}
            style={s.unit}
            accessible
            accessibilityLabel={label + ', stock ' + amount + ', production ' + production}
            accessibilityValue={value === undefined ? undefined : {text: 'Worth ' + value + ' M€ each'}}
          >
            <LinearGradient colors={gradient} style={s.stock}>
              <BoardIcon name={icon} size={size.heading} />
              <Text maxFontSizeMultiplier={largest} style={[display, key === 'megacredits' && {color: c.ink},
                {fontSize: String(amount).length >= 3 ? size.small : size.head}]}>{amount}</Text>
            </LinearGradient>
            <ProductionPlate style={s.production}>
              <Text maxFontSizeMultiplier={largest} style={[display,
                {fontSize: production.length >= 3 ? size.small : size.body}]}>{production}</Text>
            </ProductionPlate>
            {value !== undefined && <View style={s.rate}>
              <Text allowFontScaling={false} style={[display, {fontSize: size.caption}]}>1 =</Text>
              <Coin amount={value} width={size.head} />
            </View>}
          </View>
        );
      })}
    </LinearGradient>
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
          <Pressable
            testID={'score.' + category}
            accessibilityRole="button"
            aria-expanded={expanded} accessibilityState={{expanded}}
            accessibilityLabel={label + ' point sources'}
            onPress={() => setExpanded(!expanded)}
            style={s.expand}
          >
            <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={18} color={c.mint} />
          </Pressable>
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

function PlayerDetails({view, player}: {view: PlayerView; player: PublicPlayer}) {
  const points = visiblePoints(view, player);
  const [expanded, setExpanded] = useState(false);
  const ended = view.game.phase === 'end';
  const keys = Object.keys(categories) as Array<keyof typeof categories>;
  const summary = points && keys.filter(key => points[key]).map(key =>
    (key === 'terraformRating' ? 'rating' : categories[key].toLowerCase()) + ' ' + points[key]).join(' · ');
  const cards = player.tableau.map(card => {
    const info = cardInfo(card.name);
    const status = player.color === view.color && info.hasAction ? actionStatus(view, card.name) : undefined;
    return {card, info, status};
  });
  return (
    <>
      <View style={s.wide}><Inventory player={player} rates /></View>
      {points && (
        <View style={[ended ? s.panel : s.score, s.wide]}>
          {ended ? <Text style={s.strong}>Score breakdown</Text> : (
            <Pressable testID="score.summary" accessibilityRole="button" aria-expanded={expanded}
              accessibilityState={{expanded}} onPress={() => setExpanded(!expanded)} style={[s.row, s.summary]}>
              <Text style={[s.grow, s.scoreText]}>Score {points.total}{summary && ': ' + summary}</Text>
              <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={size.head} color={c.body} />
            </Pressable>
          )}
          {(ended || expanded) && keys.map(category => (
            <ScoreRow key={category} points={points} category={category} />
          ))}
        </View>
      )}
      <Tableau player={player} cards={cards} grouped />
    </>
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

function Compare({metric, setMetric, showVP}: {metric?: Metric; setMetric: (value?: Metric) => void; showVP: boolean}) {
  const [open, setOpen] = useState(false);
  const label = metric ? 'Compare · ' + metrics[metric] : 'Compare';
  const {width, fontScale} = useWindowDimensions();
  const room = Math.min(width, layout.maxWidth) / fontScale;
  const columns = room >= layout.compact ? 3 : room >= 280 ? 2 : 1;

  function option(key: Metric, resource?: keyof Units) {
    const selected = metric === key;
    return (
      <Pressable key={key} testID={'compare.' + key} accessibilityRole="radio"
        accessibilityLabel={metrics[key]} accessibilityState={{checked: selected}}
        aria-checked={selected} style={[s.grow, s.option, selected && s.chosen]}
        onPress={() => {setMetric(key); setOpen(false);}}>
        {resource && <BoardIcon name={resources[resource].icon} size={size.heading} />}
        <Text style={s.optionLabel}>{resource ? resources[resource].label : metrics[key]}</Text>
        {selected && <Ionicons name="checkmark" size={size.head} color={c.mint} />}
      </Pressable>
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
      <View style={[s.row, s.wide]}>
        <Pressable
          testID="players.compare"
          accessibilityLabel={label}
          accessibilityRole="button"
          aria-expanded={open} accessibilityState={{expanded: open}}
          style={[s.grow, s.menu, s.row]}
          onPress={() => setOpen(!open)}
        >
          <Text style={[s.grow, s.mint]}>{label}</Text>
          <Ionicons color={c.mint} size={17} name={open ? 'chevron-up' : 'chevron-down'} />
        </Pressable>
        {!!metric && (
          <Pressable testID="compare.reset" accessibilityRole="button" style={s.menu} onPress={() => {setMetric(); setOpen(false);}}>
            <Text style={s.mint}>Turn order</Text>
          </Pressable>
        )}
      </View>
      {open && (
        <FilterSheet title="Compare players" onClose={() => setOpen(false)}>
          <View accessibilityRole="radiogroup" accessibilityLabel="Compare players" style={s.groups}>
            {group('General', [option('terraformRating'), option('cardsInHandNbr'), ...(showVP ? [option('vp')] : [])],
              Math.min(columns, 2))}
            {group('Stock', resourceKeys.map(key => option(key, key)))}
            {group('Production', resourceKeys.map(key => option(productionKeys[key], key)))}
          </View>
        </FilterSheet>
      )}
    </>
  );
}

type Row = {player: PublicPlayer; rank?: number; shared?: boolean};

function PlayerRows({view, rows, metric, compact}: {
  view: PlayerView; rows: Row[]; metric?: Metric; compact?: boolean;
}) {
  const [expanded, setExpanded] = useState<string>();
  return (
    <>
      {rows.map(({player, rank, shared}) => {
        const open = expanded === player.color;
        const title = player.name + (player.color === view.color ? ' (you)' : '');
        const place = rank ? (shared ? 'Tied ' : '') + '#' + rank + '  ' : '';
        const vp = visiblePoints(view, player)?.total;
        const state = playerState(view, player);
        const value = metric ? String(metricValue(metric, view, player)) : view.game.phase !== 'end' &&
          view.game.gameOptions.showVP === 'all' && vp !== undefined ? [state, vp + ' VP'].filter(Boolean).join(' · ') : state;
        const detail = player.terraformRating + ' TR · ' + player.megacredits + ' M€ · ' + player.cardsInHandNbr + ' in hand';
        const full = !metric && !compact;
        return (
          <View key={player.color} style={s.stack}>
            <Pressable
              testID={'player.' + player.color}
              accessibilityRole="button"
              aria-expanded={open} accessibilityState={{expanded: open}}
              accessibilityLabel={[place + title, 'Seat ' + seatNumber(player.color), metric ? metrics[metric] + ' ' + value : value, full && detail]
                .filter(Boolean).join(', ')}
              style={[s.panel, s.wide, !full && s.compact, open && s.open]}
              onPress={() => setExpanded(open ? undefined : player.color)}
            >
              <View style={s.row}>
                <View style={[s.dot, {backgroundColor: playerColor(player.color), width: 19, height: 19, alignItems: 'center', justifyContent: 'center'}]}>
                  <Text allowFontScaling={false} style={{color: player.color === 'black' ? c.white : c.bg, fontSize: size.caption, fontWeight: '700'}}>{seatNumber(player.color)}</Text>
                </View>
                <Text style={[s.grow, s.strong]}>{place}{title}</Text>
                <Text style={[s.mint, s.value]}>{value}</Text>
                <Ionicons color={c.muted} size={18} name={open ? 'chevron-up' : 'chevron-down'} />
              </View>
              {full && (
                <View style={s.row}>
                  <BoardIcon name="tr" size={23} />
                  <Text style={[s.grow, s.body]}>{detail}</Text>
                </View>
              )}
            </Pressable>
            {open && <PlayerDetails view={view} player={player} />}
          </View>
        );
      })}
    </>
  );
}

export function Players({view}: {view: PlayerView}) {
  const [selected, setMetric] = useState<Metric>();
  const showVP = view.game.gameOptions.showVP === 'all';
  const metric = selected === 'vp' && !showVP ? undefined : selected;
  const ended = view.game.phase === 'end';
  const rows = ended ? finalRanking(view) : view.players.map(player => ({player}));
  if (metric && !ended) rows.sort((a, b) => (metricValue(metric, view, b.player) ?? 0) - (metricValue(metric, view, a.player) ?? 0));
  return (
    <View style={s.section}>
      <Text testID={ended ? 'scores.final' : 'players.order'} style={type.heading}>
        {ended ? 'Final scores' : metric ? 'Players' : 'Turn order'}
      </Text>
      {!ended && <Compare showVP={showVP} metric={metric} setMetric={setMetric} />}
      <PlayerRows view={view} rows={rows} metric={ended ? undefined : metric} />
    </View>
  );
}

function Results({view, onPlayers}: {view: PlayerView; onPlayers: () => void}) {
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
      <PlayerRows view={view} rows={rows} compact />
      <Button soft icon="people-outline" label="View players" onPress={onPlayers} />
    </View>
  );
}

export function Waiting({view, onCards, onMars, onActivity, onPlayers}: {
  view: PlayerView; onCards: () => void; onMars: () => void; onActivity: () => void; onPlayers: () => void;
}) {
  if (view.game.phase === 'end') return <Results view={view} onPlayers={onPlayers} />;
  return (
    <View style={s.section}>
      <View style={s.panel}>
        <Ionicons name="time-outline" color={c.mint} size={30} />
        <Text style={type.heading}>{waitingTitle(view)}</Text>
      </View>
      <Button soft icon="albums-outline" label="Cards" onPress={onCards} />
      <Button soft icon="planet-outline" label="Mars" onPress={onMars} />
      <Button soft icon="time-outline" label="Recent activity" onPress={onActivity} />
    </View>
  );
}

const s = StyleSheet.create({
  grow: {flex: 1},
  row: {flexDirection: 'row', alignItems: 'center', gap: 8},
  panel: {padding: 14, borderWidth: 1, borderColor: c.panel, borderRadius: layout.radius, gap: 8, backgroundColor: c.panel},
  compact: {paddingVertical: 8, minHeight: 48, justifyContent: 'center'},
  section: {gap: 12},
  stack: {gap: 8},
  dot: {width: 11, height: 11, borderRadius: layout.small, borderWidth: 1, borderColor: c.body},
  value: {maxWidth: '42%', textAlign: 'right'},
  menu: {backgroundColor: c.raised, borderRadius: layout.small, minHeight: layout.tap,
    paddingHorizontal: 12, paddingVertical: 8, justifyContent: 'center'},
  groups: {gap: layout.gutter},
  options: {flexDirection: 'row', gap: 6},
  option: {minHeight: layout.tap, paddingHorizontal: 6, paddingVertical: 8, flexDirection: 'row', gap: 4,
    alignItems: 'center', justifyContent: 'center', backgroundColor: c.raised, borderRadius: layout.small},
  optionLabel: {...display, fontSize: size.small, flexShrink: 1, textAlign: 'center'},
  chosen: {backgroundColor: c.selected},
  open: {borderColor: c.switchOn},
  wide: {marginHorizontal: -layout.gap},
  expand: {minHeight: layout.tap, minWidth: layout.tap, justifyContent: 'center', alignItems: 'center'},
  source: {paddingHorizontal: 9, paddingVertical: 6, backgroundColor: c.raised},
  penalty: {color: c.warning},
  score: {backgroundColor: c.panel, borderRadius: layout.radius, paddingHorizontal: 12},
  summary: {minHeight: layout.tap, paddingVertical: 4},
  scoreText: {...display, color: c.body, fontSize: size.small},
  inventory: {flexDirection: 'row', padding: 4, gap: 3, borderRadius: layout.radius},
  unit: {flex: 1, borderRadius: layout.small, overflow: 'hidden', backgroundColor: c.panel},
  stock: {flexDirection: 'row', alignItems: 'center', alignContent: 'center', justifyContent: 'center', minHeight: 32, gap: 3},
  production: {alignItems: 'center', justifyContent: 'center', minHeight: 22},
  rate: {flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 2, minHeight: 18},
  strong: type.strong,
  body: type.body,
  mint: {...display, fontSize: size.small, color: c.mint},
});
