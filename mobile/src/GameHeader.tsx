import React from 'react';
import {ActivityIndicator, StyleSheet, Text, View} from 'react-native';
import {c, display, layout, size} from './design';
import type {PlayerView} from './game';
import {GameIcon} from './GameIcon';
import {limits} from './turnGuide';
import {Tool} from './UI';
import {visiblePoints} from './standings';
import {Inventory} from './Players';

type Props = {view: PlayerView; onBack: () => void; onMenu: () => void; busy: boolean};

export function GameHeader({view, onBack, onMenu, busy}: Props) {
  const {game, thisPlayer: player} = view;
  const vp = visiblePoints(view, player)?.total;
  return (
    <>
      <View style={s.toolbar}>
        <Tool label="Back to games" icon="chevron-back" onPress={onBack} disabled={busy} />
        <View style={s.stats}>
          <View style={s.line}>
            <Text testID="game.phase" accessibilityLabel={'Generation ' + game.generation} style={s.value}>
              Gen {game.generation}
            </Text>
            <View testID="game.tr" accessible accessibilityLabel={'Terraform rating ' + player.terraformRating} style={s.pair}>
              <GameIcon name="tr" size={24} color={c.hot} />
              <Text style={s.value}>{player.terraformRating} TR</Text>
            </View>
            {vp !== undefined && <Text testID="game.vp" accessibilityLabel={vp + ' victory points'}
              style={[s.value, {color: c.gold}]}>{vp} VP</Text>}
          </View>
          <View style={s.line} testID="game.globals">
            <View accessible accessibilityLabel={game.temperature + ' degrees Celsius'} style={s.pair}>
              <GameIcon name="temperature" size={17} color={c.hot} />
              <Text style={s.global}>{game.temperature}°C</Text>
            </View>
            <View accessible accessibilityLabel={game.oxygenLevel + ' percent oxygen'} style={s.pair}>
              <GameIcon name="oxygen" size={19} color={c.muted} />
              <Text style={s.global}>{game.oxygenLevel}%</Text>
            </View>
            <View accessible accessibilityLabel={game.oceans + ' of ' + limits.oceans + ' oceans'} style={s.pair}>
              <GameIcon name="oceans" size={19} color={c.muted} />
              <Text style={s.global}>{game.oceans} / {limits.oceans}</Text>
            </View>
          </View>
        </View>
        {busy ? <ActivityIndicator color={c.hot} style={s.busy} accessibilityLabel="Updating game" />
          : <Tool label="Game menu" icon="ellipsis-horizontal" onPress={onMenu} />}
      </View>
      <View testID="game.stock" style={s.stock}><Inventory player={player} /></View>
    </>
  );
}

const s = StyleSheet.create({
  toolbar: {paddingHorizontal: 8, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 4},
  stats: {flex: 1, gap: 4},
  busy: {width: 44, height: 44},
  line: {flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-evenly', gap: 5},
  pair: {flexDirection: 'row', gap: 3, alignItems: 'center'},
  value: {...display, fontSize: size.body, color: c.white, fontVariant: ['tabular-nums']},
  global: {...display, fontSize: size.small, color: c.body, fontVariant: ['tabular-nums']},
  stock: {paddingHorizontal: layout.gap, paddingBottom: 4},
});
