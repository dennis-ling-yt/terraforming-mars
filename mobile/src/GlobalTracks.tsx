import React, {useState} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {c, layout, type} from './design';
import type {Game} from './game';
import {limits, trackBonuses} from './turnGuide';

export function GlobalTracks({game}: {game: Game}) {
  const [open, setOpen] = useState(false);
  const bonuses = trackBonuses(game);
  const next = bonuses.filter(b => b.steps > 0 && !b.blocked)
    .filter((b, i, list) => list.findIndex(first => first.track === b.track) === i);
  return (
    <View style={s.panel}>
      <View style={s.stats}>
        {[
          ['Temperature', game.temperature + ' / ' + limits.temperature + '°C'],
          ['Oxygen', game.oxygenLevel + ' / ' + limits.oxygenLevel + '%'],
          ['Oceans', game.oceans + ' / ' + limits.oceans],
        ].map(([title, value]) => (
          <View key={title} style={s.stat}>
            <Text style={type.small}>{title}</Text>
            <Text style={type.strong}>{value}</Text>
          </View>
        ))}
      </View>
      {game.gameOptions.boardName === 'Tharsis' && (
        <View style={s.bonuses}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{expanded: open}}
            testID="tracks.toggle"
            onPress={() => setOpen(!open)}
            style={({pressed}) => [s.toggle, pressed && {opacity: 0.7}]}
          >
            <Ionicons name="sparkles" size={16} color={c.gold} />
            <Text style={[type.strong, s.grow]}>
              {open ? 'Global bonuses' : next.length ? 'Upcoming bonuses' : 'No more global bonuses'}
            </Text>
            <Text style={s.link}>{open ? 'Show less' : 'Show all'}</Text>
            <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={c.mint} />
          </Pressable>
          {open && <Text style={s.explain}>
            Reach or pass a threshold to earn its bonus. Each step adds 2°C or 1% oxygen.
          </Text>}
          {(open ? bonuses : next).map(b => {
            const status = !b.steps ? 'Already reached' : b.blocked
              ? b.track === 'temperature' ? 'All 9 oceans placed' : 'Temperature at max'
              : b.steps === 1 ? '1 step away' : b.steps + ' steps away';
            return (
              <View key={b.label} style={s.row} accessible accessibilityLabel={b.label + ', ' + b.reward + ', ' + status}>
                <Text style={[s.threshold, (!b.steps || b.blocked) && s.dim]}>{b.label}</Text>
                <Text style={[s.reward, (!b.steps || b.blocked) && s.dim]}>{b.reward}</Text>
                <Text style={[s.distance, b.steps === 1 && !b.blocked && s.imminent]}>{status}</Text>
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  panel: {backgroundColor: c.panel, borderRadius: layout.radius, paddingHorizontal: 13},
  stats: {flexDirection: 'row', flexWrap: 'wrap', columnGap: 8, rowGap: 6, paddingVertical: 12},
  stat: {flexGrow: 1, flexBasis: '28%', gap: 3},
  bonuses: {borderTopWidth: 1, borderTopColor: c.line, paddingBottom: 7},
  toggle: {flexDirection: 'row', alignItems: 'center', minHeight: layout.tap, gap: 7, paddingVertical: 5},
  grow: {flex: 1},
  link: {...type.small, color: c.mint, fontWeight: '600', flexShrink: 1},
  explain: {...type.small, marginBottom: 8},
  row: {flexDirection: 'row', alignItems: 'center', gap: 8, paddingBottom: 6, flexWrap: 'wrap'},
  threshold: {...type.small, color: c.gold, fontWeight: '700', minWidth: 51},
  reward: {...type.small, color: c.white, flexGrow: 1, flexBasis: 110},
  distance: {...type.small, fontVariant: ['tabular-nums']},
  imminent: {color: c.mint, fontWeight: '700'},
  dim: {color: c.muted},
});
