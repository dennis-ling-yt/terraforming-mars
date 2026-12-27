import React from 'react';
import {StyleSheet, useWindowDimensions} from 'react-native';
import {Text, View} from './Phone';
import {c, phoneScale, resources, size} from './design';
import type {PublicPlayer, Units} from './game';
import {balances, productionRates} from './inventory';
import {productionColor} from './Players';

type Resource = keyof Units;

function widths(players: PublicPlayer[], resource: Resource, scale: number) {
  const digits = (n: number) => Number.isFinite(n) ? String(n).length : 1;
  const amounts = Math.max(1, ...players.map(p => digits(p[resource])));
  const rates = Math.max(1, ...players.map(p => digits(Math.abs(productionRates(p)[resource]))));
  return {amount: Math.ceil(10 * amounts * scale), rate: Math.ceil((8.5 * rates + 11) * scale)};
}

export function resourceCellWidth(players: PublicPlayer[], resource: Resource, scale: number) {
  const {amount, rate} = widths(players, resource, scale);
  return amount + rate + 4;
}

export function ResourceCell({player, players, resource, testID}: {
  player: PublicPlayer; players: PublicPlayer[]; resource: Resource; testID?: string;
}) {
  const {width, fontScale} = useWindowDimensions();
  const space = widths(players, resource, phoneScale(width) * fontScale);
  const {amount, production} = balances(player).find(item => item.key === resource)!;
  return <View testID={testID} style={s.pair}>
    <Text style={[s.amount, {width: space.amount}]}>{amount ?? '?'}</Text>
    <Text style={[s.rate, {width: space.rate, color: productionColor(production)}]}>{production ?? '?'}</Text>
  </View>;
}

const s = StyleSheet.create({
  pair: {flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', gap: 2},
  amount: {fontVariant: ['tabular-nums'], fontWeight: '600', color: c.white, fontSize: size.body, textAlign: 'right'},
  rate: {fontVariant: ['tabular-nums'], fontWeight: '600', fontSize: size.small},
});

export function stockLabel(player: PublicPlayer, {key, amount, production}: ReturnType<typeof balances>[number]) {
  const name = key === 'megacredits' ? 'Megacredits' : resources[key].label;
  const label = name + ', stock ' + (amount ?? 'unavailable') + ', production ' + (production ?? 'unavailable');
  if (key !== 'steel' && key !== 'titanium') return label;
  const value = player[`${key}Value`];
  return label + (Number.isFinite(value) ? ', worth ' + value + ' megacredits each' : ', worth unavailable');
}
