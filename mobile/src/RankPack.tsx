import React, {useEffect, useRef, useState} from 'react';
import {AccessibilityInfo, LayoutAnimation, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View} from 'react-native';
import {CardHintLine} from './CardHintLine';
import {CardDetails, InspectCard, ProjectAdvice, useDetailFocus, useSheet} from './CardRow';
import {CardFace} from './CardFace';
import {boardResult} from './cardAdvice';
import {cardInfo} from './cards';
import {cardEffect} from './effects';
import {c, layout, largeCard, size, type} from './design';
import type {Card, InputResponse, Prompt} from './game';
import {guardNextPress, pressGuard, pressTime, validRanking} from './turnDraft';
import {Button} from './UI';

function RankCard({card, rank, swap, width, busy, pick}: {
  card: Card; rank: number; swap: boolean; width: number; busy: boolean; pick: () => void;
}) {
  const [open, setOpen] = useSheet(card.name);
  const trigger = useDetailFocus(open);
  const info = cardInfo(card.name);
  const effect = cardEffect(card.name);
  const result = boardResult(card, !!React.useContext(ProjectAdvice));
  const label = [card.name, rank && 'Rank ' + rank, info.cost !== undefined && info.cost + ' megacredits',
    ...info.tags, effect, result?.compact].filter(Boolean).join(', ');
  return (
    <View style={[s.tile, {width}, !!rank && s.ranked, swap && s.swap]}>
      <Pressable testID={'rank.' + card.name} accessibilityRole="button" accessibilityLabel={label}
        accessibilityState={{selected: !!rank, disabled: busy}} disabled={busy} onPress={guardNextPress(pick)}
        style={({pressed}) => [s.face, pressed && {opacity:0.75}]}>
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <CardFace info={info} name={card.name} cost={info.cost} form="full" width={width - 4} measurements={largeCard} />
          <View style={s.caption}><Text style={s.effect}>{effect}</Text></View>
          <CardHintLine width={width} picker result={card.facts?.result} preview={result} />
        </View>
        {!!rank && <Text allowFontScaling={false} style={[s.badge, swap && {backgroundColor:c.warning}]}>{rank}</Text>}
      </Pressable>
      <InspectCard card={card} trigger={trigger} show={() => setOpen(true)} />
      {open && <CardDetails card={card} onClose={() => setOpen(false)} />}
    </View>
  );
}

export function RankPack({prompt, order: saved, change, submit, busy, clearance, refresh, active, notice}: {
  prompt: Prompt; order: string[]; change: (cards: string[]) => void;
  submit: (input: InputResponse, title: string) => void; busy: boolean; clearance: number;
  refresh?: Pick<React.ComponentProps<typeof ScrollView>, 'refreshControl' | 'scrollsToTop' | 'onScroll' |
    'onScrollBeginDrag' | 'onScrollEndDrag' | 'scrollEventThrottle'>;
  active: boolean; notice?: React.ReactNode;
}) {
  const {width, fontScale} = useWindowDimensions();
  const available = Math.min(layout.maxWidth, width) - layout.gutter * 2;
  const across = available / fontScale >= 245 ? 2 : 1;
  const cardWidth = Math.floor((available - (across - 1) * layout.gap) / across);
  const [swap, setSwap] = useState<string>();
  const [undo, setUndo] = useState<string[][]>([]);
  const motion = useRef(false);
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    let current = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(reduce => {if (current) motion.current = !reduce;}, () => {});
    const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', reduce => {
      current = false;
      motion.current = !reduce;
    });
    return () => {current = false; listener.remove();};
  }, []);
  const {generation, index, total, cards = []} = prompt;
  const order = validRanking(prompt, saved) ? saved : [];
  const full = cards.length > 0 && order.length === cards.length;
  const number = (index ?? 0) + 1;
  const grid = [...cards].sort((a, b) => {
    const position = (name: string) => order.includes(name) ? order.indexOf(name) : order.length;
    return position(a.name) - position(b.name);
  });
  function update(next: string[]) {
    if (motion.current) LayoutAnimation.configureNext({duration:190, update:{type:'easeInEaseOut'}});
    setSwap(undefined);
    change(next);
  }
  function pick(name: string) {
    if (busy || !active) return;
    if (full && (!swap || name === swap)) {
      setSwap(swap ? undefined : name);
      return;
    }
    setUndo(prev => [...prev.slice(-15), order]);
    if (swap) update(order.map(c => c === name ? swap : c === swap ? name : c));
    else update(order.includes(name) ? order.filter(c => c !== name) : [...order, name]);
  }
  const correction = swap ? 'Cancel swap' : !undo.length && order.length ? 'Unrank last' : 'Undo';
  const lock = 'Lock pack ' + number;
  return (
    <View style={{flex:1, paddingBottom:clearance}}>
      <ScrollView key={index} testID="ranking.scroll" {...refresh}
        contentContainerStyle={s.scroll}>
        <Text style={type.head} accessibilityRole="header">{swap ? 'Swap ' + swap : full ? 'Check your order' :
          !order.length ? 'Rank your top pick first' : 'Pick your ' + ['first','second','third','fourth'][order.length] + ' choice'}</Text>
        <Text style={type.small}>{swap ? 'Tap another card to swap, or the same card to cancel.' :
          full ? 'Tap two cards to swap them, or lock this pack.' : 'Tap each card to rank it. Your picks move into order.'}</Text>
        <View style={s.grid} testID="ranking.grid">
          {grid.map(card => <RankCard key={card.name} card={card} width={cardWidth} rank={order.indexOf(card.name) + 1}
            swap={card.name === swap} busy={busy} pick={() => pick(card.name)} />)}
        </View>
      </ScrollView>
      <View testID="ranking.progress" accessibilityLiveRegion="polite" style={s.progress}>
        <Text style={type.strong}>Pack {number} of {total}</Text>
        <Text style={type.small}>{order.length} of {cards.length} ranked</Text>
      </View>
      <View style={s.actions}>
        <View style={{flex:1}}>
          <Button testID="ranking.undo" label={correction} soft
            disabled={!active || busy || (!swap && !undo.length && !order.length)}
            onPress={guardNextPress(() => {
              if (swap) return setSwap(undefined);
              update(undo.at(-1) ?? order.slice(0,-1));
              setUndo(undo.slice(0,-1));
            })} />
        </View>
        <View style={{flex:1}}>
          <Button testID="ranking.lock" label={lock} disabled={!full || !!swap || busy || !active}
            onPress={event => {
              if (!full || swap || busy || !active || !pressGuard.accept(pressTime(event), event.nativeEvent)) return;
              submit({type:'rankPack', generation, index, cards:order}, lock);
            }} />
        </View>
      </View>
      {notice}
    </View>
  );
}

const s = StyleSheet.create({
  scroll:{padding:layout.gutter, gap:5},
  grid:{flexDirection:'row', flexWrap:'wrap', alignItems:'flex-start', columnGap:layout.gap, rowGap:30, paddingTop:24},
  tile:{borderWidth:2, borderColor:c.metal, borderRadius:layout.radius, backgroundColor:c.metal},
  face:{backgroundColor:c.metal, borderRadius:layout.small},
  ranked:{borderColor:c.mint}, swap:{borderColor:c.warning},
  badge:{position:'absolute', top:-22, alignSelf:'center', width:36, textAlign:'center', lineHeight:29,
    borderRadius:15, overflow:'hidden', backgroundColor:c.mint, color:c.bg, fontWeight:'800', fontSize:size.head},
  caption:{padding:6},
  effect:{fontSize:size.small, lineHeight:18, color:c.ink},
  progress:{flexDirection:'row', flexWrap:'wrap', justifyContent:'space-between', alignItems:'center',
    columnGap:layout.gap, paddingHorizontal:layout.gutter, paddingTop:6},
  actions:{flexDirection:'row', gap:layout.gap, paddingHorizontal:layout.gutter, paddingVertical:6},
});
