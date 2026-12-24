import React from 'react';
import {ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions} from 'react-native';
import {c, display, layout, size} from './design';
import type {PlayerView} from './game';
import {BoardIcon} from './GameIcon';
import Ionicons from '@expo/vector-icons/Ionicons';
import {limits, marsComplete} from './turnGuide';
import {Tool} from './UI';
import {visiblePoints} from './standings';
import {Inventory} from './Players';
import {Glass} from './Glass';

type Props = {title: string; view: PlayerView; onBack: () => void; onActivity: () => void; retry?: () => void; busy: boolean};

export function GameHeader({title, view, onBack, onActivity, retry, busy}: Props) {
  const {game, thisPlayer: player} = view;
  const {width, fontScale} = useWindowDimensions();
  const compact = width / fontScale < 411;
  const tight = width / fontScale < 330 || (!!retry && compact);
  const [overflow,setOverflow] = React.useState(false);
  const viewport = Math.min(width,layout.maxWidth) - 2 * layout.tap - 12;
  const vp = visiblePoints(view, player)?.total;
  const identity = <>
    <Text testID="game.phase" accessibilityLabel={title + ', Generation ' + game.generation} style={s.value}>
      {compact ? 'G' : 'Gen '}{game.generation}
    </Text>
    <View style={[s.line,tight && s.tight]}>
      <View testID="game.tr" accessible accessibilityLabel={'Terraform rating ' + player.terraformRating} style={s.pair}>
        <BoardIcon name="tr" size={tight ? 13 : 16} />
        <Text style={s.value}>{player.terraformRating}{!compact && " TR"}</Text>
      </View>
      {vp !== undefined && <Text testID="game.vp" accessibilityLabel={vp + ' victory points'}
        style={[s.value, {color: c.gold}]}>{vp} VP</Text>}
    </View>
  </>;
  const complete = marsComplete(game);
  return (
    <>
      <View style={s.toolbar}>
        <Tool label="Back to games" icon="chevron-back" onPress={onBack} disabled={busy} />
        <ScrollView horizontal key={retry ? 'delayed' : 'stats'} style={{flex:1}}
          onContentSizeChange={w => setOverflow(w > viewport + 1)}
          contentContainerStyle={s.stats}>
          <View style={[s.stats,tight && {gap:2}, !!retry && viewport < 480 && {minWidth:viewport - 16}]}>
          {retry && <Pressable onPress={retry} accessibilityRole="button" accessibilityLabel="Updates delayed. Retry"
              style={{minHeight:44,flexDirection:'row',alignItems:'center',gap:4}}>
            {!compact && <Ionicons name="cloud-offline-outline" size={16} color={c.warning}/>}
            <Text accessibilityLiveRegion="polite" style={{color:c.warning,fontSize:size.small}}>Updates delayed</Text>
            <Ionicons name="refresh" size={17} color={c.warning}/>
          </Pressable>}
          {!retry && identity}
          <View style={[s.line,tight && s.tight, complete && s.complete]} testID="game.globals">
            <View accessible accessibilityLabel={game.temperature + ' degrees Celsius'} style={s.pair}>
              <BoardIcon name="temperature" size={tight ? 12 : 15} />
              <Text style={s.value}>{game.temperature}°</Text>
            </View>
            <View accessible accessibilityLabel={game.oxygenLevel + ' percent oxygen'} style={s.pair}>
              <BoardIcon name="oxygen" size={tight ? 12 : 15} />
              <Text style={s.value}>{game.oxygenLevel}%</Text>
            </View>
            <View accessible accessibilityLiveRegion="polite"
              accessibilityLabel={game.oceans + ' of ' + limits.oceans + ' oceans' + (complete ? ' · Mars terraformed' : '')} style={s.pair}>
              <BoardIcon name="oceans" size={tight ? 12 : 15} />
              <Text style={s.value}>{game.oceans}/{limits.oceans}</Text>
              {complete && <View style={s.check} testID="game.terraformed" accessible={false}>
                <Ionicons name="checkmark-circle" color={c.mint} size={16} />
              </View>}
            </View>
          </View>
          </View>
          {!!retry && identity}
        </ScrollView>
        {overflow && <Ionicons name="swap-horizontal" color={c.muted} size={14} accessible={false}/>}
        {busy ? <ActivityIndicator color={c.hot} style={s.busy} accessibilityLabel="Updating game" />
          : <Tool label="Game activity" icon="time-outline" onPress={onActivity} />}
      </View>
      <Glass testID="game.stock" style={s.stock}><Inventory player={player} rates /></Glass>
    </>
  );
}

const s = StyleSheet.create({
  toolbar: {paddingHorizontal: 4, paddingVertical: 4, flexDirection:'row', alignItems:'center', gap:2},
  stats: {flexGrow:1, flexDirection:'row', justifyContent:'space-evenly', alignItems:'center', gap:4},
  busy: {width:44,height:44},
  line: {flexDirection:'row', alignItems:'center', gap:5, backgroundColor:c.raised,
    paddingHorizontal:8, paddingVertical:6, borderRadius:18},
  tight: {gap:2,paddingHorizontal:6},
  pair: {flexDirection:'row',gap:2,alignItems:'center'},
  value: {...display,fontSize:size.small,fontVariant:['tabular-nums']},
  complete: {backgroundColor:c.selected},
  check: {width:16,height:16},
  stock: {marginHorizontal:10, marginVertical:4, paddingVertical:6},
});
