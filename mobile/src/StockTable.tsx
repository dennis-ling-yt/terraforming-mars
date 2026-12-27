import React from 'react';
import {ScrollView, StyleSheet, useWindowDimensions} from 'react-native';
import {Text, View} from './Phone';
import {c, layout, phoneScale, resources, size} from './design';
import {seatNumber, viewerSeat, type PlayerView} from './game';
import {BoardIcon} from './GameIcon';
import {Control} from './UI';
import {guardNextPress} from './turnDraft';
import {keepTouch} from './gameSwipes';
import {balances, stockLabel} from './inventory';
import {opponentName, SeatMark, type StockColumn} from './Players';
import {ResourceCell, resourceCellWidth} from './ResourceCell';
import {shortName} from './shortName';

export function StockTable({view, top, clearance, close, heading}: {
  heading?: StockColumn[];
  view: PlayerView; top: number; clearance: number; close: () => void;
}) {
  const {width, fontScale} = useWindowDimensions();
  const scale = phoneScale(width) * fontScale;
  const room = Math.min(width, layout.maxWidth) - 2 * layout.gutter;
  const others = view.players.filter(player => !viewerSeat(view, player));
  const columns = balances(view.thisPlayer).map(({key}) => ({
    key, minWidth: resourceCellWidth(view.players, key, scale),
  }));
  const overflow = !heading && columns.reduce((sum, col) => sum + col.minWidth, 0) > room;
  return <View testID="stock.table" onTouchStart={keepTouch} onAccessibilityEscape={close}
    style={{position: 'absolute', top, left: 0, right: 0, bottom: 0}}>
    <Control testID="stock.dismiss" accessibilityRole="button" accessibilityLabel="Close resource table"
      onPress={guardNextPress(close)} style={[StyleSheet.absoluteFill, {backgroundColor: c.shade}]} />
    <ScrollView scrollsToTop={false} keyboardShouldPersistTaps="handled"
      contentContainerStyle={{paddingBottom: layout.gap}} style={{flexGrow: 0, marginBottom: clearance, backgroundColor: c.bg}}>
      <ScrollView horizontal scrollEnabled={overflow} scrollsToTop={false} contentContainerStyle={s.content}>
        <View style={{flexGrow: 1}}>
          {others.map((player, index) => (
            <View key={index} testID={'stock.row.' + player.color} accessible accessibilityRole="text"
              accessibilityLabel={[opponentName(player), 'Seat ' + seatNumber(player.color),
                ...balances(player).map(item => stockLabel(player, item))].join('. ')} style={s.row}>
              <View style={s.identity}>
                <SeatMark color={player.color} />
                <Text style={s.name}>{shortName(view, player, (room - 20) / (size.body * scale * 0.7))}</Text>
              </View>
              <View style={{flexDirection: 'row', justifyContent: 'space-between'}}>
                {columns.map(({key, minWidth}, i) => heading ?
                  <ResourceCell key={key} player={player} players={view.players} resource={key} heading={heading[i]} /> : (
                  <View key={key} style={{flex: 1, minWidth, alignItems: 'center'}}>
                    <BoardIcon name={resources[key].icon} size={17 * scale} />
                    <ResourceCell player={player} players={view.players} resource={key} />
                  </View>
                ))}
              </View>
            </View>
          ))}
        </View>
      </ScrollView>
    </ScrollView>
  </View>;
}

const s = StyleSheet.create({
  content: {flexGrow: 1, paddingHorizontal: layout.gutter},
  row: {borderBottomColor: c.line, borderBottomWidth: 1, paddingVertical: layout.gap},
  identity: {flexDirection: 'row', alignItems: 'center', gap: 6, paddingBottom: 4},
  name: {fontSize: size.body, fontWeight: '600', color: c.white},
});
