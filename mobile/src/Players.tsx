import React, {useState} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {seatNumber, type PlayerView, type PublicPlayer} from './game';
import {Button} from './UI';
import {GameIcon} from './GameIcon';
import {CardRow} from './CardRow';
import {playerColor} from './PlayMap';
import {resources, c, type, layout} from './design';
import {categories, finalRanking, playerState, sources, tiebreaks, visiblePoints, waitingTitle} from './standings';
import {balances} from './inventory';

export function Inventory({player}: {player: PublicPlayer}) {
  return (
    <View style={s.inventory}>
      {balances(player).map(({key, production}) => {
        const {label, icon, color} = resources[key];
        return (
          <View
            key={key}
            style={s.unit}
            accessible
            accessibilityLabel={
              label + ', ' + player[key] + ' in stock, production ' + production
            }
          >
            <View style={[s.row, {gap: 4}]}>
              <GameIcon name={icon} size={15} color={color} />
              <Text style={[s.unitName, {color}]}>{label}</Text>
            </View>
            <View style={s.row}>
              <Text style={s.strong}>{player[key]}</Text>
              <Text style={s.small}>{production}</Text>
            </View>
          </View>
        );
      })}
    </View>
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
  const tags = Object.entries(player.tags)
    .filter(([, count]) => count > 0)
    .map(([name, count]) => name + ' ×' + count);
  return (
    <>
      {points && (
        <View style={s.panel}>
          <Text style={s.strong}>
            {view.game.phase === 'end' ? 'Score breakdown' :
              (player.color === view.color ? 'Current score' : player.name + '’s score') + ' · ' + points.total + ' VP'}
          </Text>
          {(Object.keys(categories) as (keyof typeof categories)[]).map(category => (
            <ScoreRow key={category} points={points} category={category} />
          ))}
        </View>
      )}
      <Inventory player={player} />
      {!!tags.length && <Text style={s.body}>{tags.join('  ·  ')}</Text>}
      {!!player.tableau.length && (
        <>
          <Text style={type.heading}>Played · {player.tableau.length}</Text>
          {player.tableau.map((card, i) => <CardRow key={card.name + ':' + i} card={card} />)}
        </>
      )}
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

function metricValue(metric: Metric, view: PlayerView, player: PublicPlayer) {
  return metric === 'vp' ? visiblePoints(view, player)?.total : player[metric];
}

function Compare({metric, setMetric, showVP}: {metric?: Metric; setMetric: (value?: Metric) => void; showVP: boolean}) {
  const [open, setOpen] = useState(false);
  const label = metric ? 'Compare · ' + metrics[metric] : 'Compare';
  return (
    <>
      <View style={s.row}>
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
          <Pressable accessibilityRole="button" style={s.menu} onPress={() => {setMetric(); setOpen(false);}}>
            <Text style={s.mint}>Turn order</Text>
          </Pressable>
        )}
      </View>
      {open && (
        <View style={s.options}>
          {(Object.keys(metrics) as Metric[]).filter(key => key !== 'vp' || showVP).map(key => (
            <Pressable
              key={key}
              testID={'compare.' + key}
              accessibilityRole="button"
              accessibilityState={{selected: metric === key}}
              style={[s.option, metric === key && s.chosen]}
              onPress={() => {setMetric(key); setOpen(false);}}
            >
              <Text style={s.body}>{metrics[key]}</Text>
            </Pressable>
          ))}
        </View>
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
              style={[s.panel, !full && s.compact, open && s.chosen]}
              onPress={() => setExpanded(open ? undefined : player.color)}
            >
              <View style={s.row}>
                <View style={[s.dot, {backgroundColor: playerColor(player.color), width: 19, height: 19, alignItems: 'center', justifyContent: 'center'}]}>
                  <Text allowFontScaling={false} style={{color: player.color === 'black' ? c.white : c.bg, fontSize: 12, fontWeight: '700'}}>{seatNumber(player.color)}</Text>
                </View>
                <Text style={[s.grow, s.strong]}>{place}{title}</Text>
                <Text style={[s.mint, s.value]}>{value}</Text>
                <Ionicons color={c.muted} size={18} name={open ? 'chevron-up' : 'chevron-down'} />
              </View>
              {full && (
                <View style={s.row}>
                  <GameIcon name="terraform-rating" color={c.hot} size={23} />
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
      <Button soft icon="albums-outline" label="Hand" onPress={onCards} />
      <Button soft icon="planet-outline" label="Mars" onPress={onMars} />
      <Button soft icon="time-outline" label="Recent activity" onPress={onActivity} />
    </View>
  );
}

const s = StyleSheet.create({
  grow: {flex: 1},
  row: {flexDirection: 'row', alignItems: 'center', gap: 8},
  panel: {padding: 14, borderRadius: layout.radius, gap: 8, backgroundColor: c.panel},
  compact: {paddingVertical: 8, minHeight: 48, justifyContent: 'center'},
  section: {gap: 12},
  stack: {gap: 8},
  dot: {width: 11, height: 11, borderRadius: 6, borderWidth: 1, borderColor: '#dbeafa'},
  value: {maxWidth: '42%', textAlign: 'right'},
  menu: {backgroundColor: c.raised, borderRadius: layout.small, minHeight: layout.tap,
    paddingHorizontal: 12, paddingVertical: 8, justifyContent: 'center'},
  options: {flexDirection: 'row', flexWrap: 'wrap', gap: 6},
  option: {minHeight: layout.tap, padding: 10, backgroundColor: c.panel, borderRadius: layout.small, maxWidth: '100%'},
  chosen: {backgroundColor: c.selected},
  expand: {minHeight: layout.tap, minWidth: layout.tap, justifyContent: 'center', alignItems: 'center'},
  source: {paddingHorizontal: 9, paddingVertical: 6, backgroundColor: c.raised},
  penalty: {color: c.warning},
  inventory: {
    flexDirection: 'row', flexWrap: 'wrap', paddingVertical: 6,
    borderRadius: 14, backgroundColor: c.panel,
  },
  unit: {width: '33.33%', paddingVertical: 7, alignItems: 'center', gap: 3},
  unitName: {fontSize: 13, fontWeight: '600'},
  strong: type.strong,
  small: type.small,
  body: type.body,
  mint: {fontSize: 14, color: c.mint, fontWeight: '600'},
});
