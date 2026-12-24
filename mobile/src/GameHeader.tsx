import React from 'react';
import {ActivityIndicator, StyleSheet, Text, View} from 'react-native';
import {c, display, layout, size} from './design';
import type {PlayerView} from './game';
import {BoardIcon} from './GameIcon';
import Ionicons from '@expo/vector-icons/Ionicons';
import {limits, marsComplete} from './turnGuide';
import {Tool} from './UI';
import {visiblePoints} from './standings';
import {Inventory} from './Players';

type Props = {view: PlayerView; onBack: () => void; onMenu: () => void; busy: boolean};

export function GameHeader({view, onBack, onMenu, busy}: Props) {
  const {game, thisPlayer: player} = view;
  const complete = marsComplete(game);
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
              <BoardIcon name="tr" size={24} />
              <Text style={s.value}>{player.terraformRating} TR</Text>
            </View>
            {vp !== undefined && <Text testID="game.vp" accessibilityLabel={vp + ' victory points'}
              style={[s.value, {color: c.gold}]}>{vp} VP</Text>}
          </View>
          <View style={[s.line, complete && s.complete]} testID="game.globals">
            <View accessible accessibilityLabel={game.temperature + ' degrees Celsius'} style={s.pair}>
              <BoardIcon name="temperature" size={17} />
              <Text style={s.global}>{game.temperature}°C</Text>
            </View>
            <View accessible accessibilityLabel={game.oxygenLevel + ' percent oxygen'} style={s.pair}>
              <BoardIcon name="oxygen" size={19} />
              <Text style={s.global}>{game.oxygenLevel}%</Text>
            </View>
            <View accessible accessibilityLiveRegion="polite"
              accessibilityLabel={game.oceans + ' of ' + limits.oceans + ' oceans' + (complete ? ' · Mars terraformed' : '')} style={s.pair}>
              <BoardIcon name="oceans" size={19} />
              <Text style={s.global}>{game.oceans} / {limits.oceans}</Text>
              {complete && <View style={s.check} testID="game.terraformed" accessible={false}>
                <Ionicons name="checkmark-circle" color={c.mint} size={16} />
              </View>}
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
  complete: {backgroundColor: c.selected, borderRadius: layout.small},
  check: {position: 'absolute', right: -17, width: 16, height: 16, alignSelf: 'center'},
  stock: {paddingHorizontal: layout.gap, paddingBottom: 4},
});
