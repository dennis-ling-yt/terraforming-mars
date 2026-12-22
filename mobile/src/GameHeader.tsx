import React from 'react';
import {ActivityIndicator, StyleSheet, Text, useWindowDimensions, View} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {c, resources} from './design';
import type {PlayerView} from './game';
import {GameIcon} from './GameIcon';
import {limits} from './turnGuide';
import {Tool} from './UI';
import {visiblePoints} from './standings';
import {balances} from './inventory';

type Props = {view: PlayerView; onBack: () => void; onMenu: () => void; busy: boolean};

export function GameHeader({view, onBack, onMenu, busy}: Props) {
  const {game, thisPlayer: player} = view;
  const vp = visiblePoints(view, player)?.total;
  const {width, fontScale} = useWindowDimensions();
  const compact = width / fontScale < 365;
  const stock = balances(player);
  const stacked = compact && stock.some(({amount}) => amount >= 100);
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
              <GameIcon name="terraform-rating" size={24} color={c.hot} />
              <Text style={s.value}>{player.terraformRating} TR</Text>
            </View>
            {vp !== undefined && <Text testID="game.vp" accessibilityLabel={vp + ' victory points'}
              style={[s.value, {color: c.gold}]}>{vp} VP</Text>}
          </View>
          <View style={s.line} testID="game.globals">
            <View accessible accessibilityLabel={game.temperature + ' degrees Celsius'} style={s.pair}>
              <Ionicons name="thermometer-outline" size={17} color={c.hot} />
              <Text style={s.global}>{game.temperature}°C</Text>
            </View>
            <Text accessibilityLabel={game.oxygenLevel + ' percent oxygen'} style={s.global}>{game.oxygenLevel}% O₂</Text>
            <View accessible accessibilityLabel={game.oceans + ' of ' + limits.oceans + ' oceans'} style={s.pair}>
              <GameIcon name="ocean-wave" size={19} color={c.muted} />
              <Text style={s.global}>{game.oceans} / {limits.oceans}</Text>
            </View>
          </View>
        </View>
        {busy ? <ActivityIndicator color={c.hot} style={s.busy} accessibilityLabel="Updating game" />
          : <Tool label="Game menu" icon="ellipsis-horizontal" onPress={onMenu} />}
      </View>
      <View testID="game.stock" style={[s.inventory, compact && {marginHorizontal: 6}]}>
        {stock.map(({key, amount, production}) => {
          const {icon, color, label} = resources[key];
          return (
            <View key={key} accessible accessibilityLabel={label + ', stock ' + amount + ', production ' + production} style={s.cell}>
              <View style={[s.pair, stacked && {flexDirection: 'column'}]}>
                <GameIcon name={icon} size={compact ? 16 : 19} color={color} />
                <Text maxFontSizeMultiplier={1.25} style={[s.value, compact && {fontSize: 13}]}>{amount}</Text>
              </View>
              <Text maxFontSizeMultiplier={1.25} style={[s.production, production.startsWith('-') && {color: c.warning}]}>
                {production}
              </Text>
            </View>
          );
        })}
      </View>
    </>
  );
}

const s = StyleSheet.create({
  toolbar: {paddingHorizontal: 8, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 4},
  stats: {flex: 1, gap: 4},
  busy: {width: 44, height: 44},
  line: {flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-evenly', gap: 5},
  pair: {flexDirection: 'row', gap: 3, alignItems: 'center'},
  value: {fontSize: 15, color: c.white, fontWeight: '700', fontVariant: ['tabular-nums']},
  global: {fontSize: 14, color: c.body, fontWeight: '600', fontVariant: ['tabular-nums']},
  inventory: {
    marginHorizontal: 12, marginTop: 3, marginBottom: 5, paddingVertical: 10,
    borderRadius: 13, borderColor: c.line, borderWidth: 1, backgroundColor: c.panel, flexDirection: 'row',
  },
  cell: {flex: 1, alignItems: 'center', justifyContent: 'center', gap: 5},
  production: {fontSize: 13, fontWeight: '600', color: c.mint, fontVariant: ['tabular-nums']},
});
