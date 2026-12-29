import React from 'react';
import {StyleSheet, useWindowDimensions} from 'react-native';
import {Text, View} from './Phone';
import {c, phoneScale, size} from './design';
import type {PublicPlayer, Units} from './game';
import {balances, productionRates} from './inventory';
import {productionColor, type StockColumn} from './Players';

type Resource = keyof Units;

export function resourceWidths(players: PublicPlayer[], resource: Resource, scale: number) {
  const digits = (n: number) => Number.isFinite(n) ? String(n).length : 1;
  const amounts = Math.max(1, ...players.map(p => digits(p[resource])));
  const rates = Math.max(1, ...players.map(p => digits(Math.abs(productionRates(p)[resource]))));
  const amount = Math.ceil(10 * amounts * scale);
  const rate = Math.ceil((8.5 * rates + 11) * scale);
  return {amount, rate, minWidth: amount + rate + 4};
}

export function resourceCellWidth(players: PublicPlayer[], resource: Resource, scale: number) {
  return resourceWidths(players, resource, scale).minWidth;
}

export function ResourceCell({player, players, resource, testID, heading, shrink = 1}: {
  player: PublicPlayer; players: PublicPlayer[]; resource: Resource; testID?: string; heading?: StockColumn; shrink?: number;
}) {
  const {width, fontScale} = useWindowDimensions();
  const scale = phoneScale(width) * shrink;
  const space = resourceWidths(players, resource, scale * fontScale);
  const start = heading ? heading.width - heading.rate - s.pair.gap * scale - space.amount : 0;
  const {amount, production} = balances(player).find(item => item.key === resource)!;
  return <View testID={testID} style={[s.pair, heading && {width: heading.width, justifyContent: 'flex-start'}]}>
    <Text style={[s.amount, {width: space.amount, marginLeft: start}]}>{amount ?? '?'}</Text>
    <Text style={[s.rate, {color: productionColor(production)}, heading ? {textAlign: 'left'} : {width: space.rate}]}>{production ?? '?'}</Text>
  </View>;
}

const s = StyleSheet.create({
  pair: {flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', gap: 2},
  amount: {fontVariant: ['tabular-nums'], fontWeight: '600', color: c.white, fontSize: size.body, textAlign: 'right'},
  rate: {textAlign: 'right', fontVariant: ['tabular-nums'], fontWeight: '600', fontSize: size.small},
});
