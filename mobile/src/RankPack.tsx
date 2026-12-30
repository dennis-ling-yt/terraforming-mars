import React, {useRef, useState} from 'react';
import {Text, View} from './Phone';
import {AccessibilityInfo, LayoutAnimation, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions} from 'react-native';
import {LinearGradient} from 'expo-linear-gradient';
import {CardHintLine} from './CardHintLine';
import {CardDetails, InspectCard, ProjectAdvice, cardPrice, credits, useDetailFocus, useSheet} from './CardRow';
import {CardFace} from './CardFace';
import {boardResult} from './cardAdvice';
import {cardEffect} from './effects';
import {c, faceLayout, layout, phoneScale, plate, size, type} from './design';
import type {Card, InputResponse, Prompt} from './game';
import {keepTouch, usePressVisit, useTap, useTurnPress} from './gameSwipes';
import {Covered, preference} from './navigation';
import {cardGrid} from './presentation';
import {guardNextPress, pressGuard, pressTime, validRanking} from './turnDraft';
import {Button, Revision} from './UI';

function RankCard({card, rank, swap, grid, busy, pick, visit}: {
  visit: ReturnType<typeof usePressVisit>;
  card: Card; rank: number; swap: boolean; grid: ReturnType<typeof cardGrid>; busy: boolean; pick: () => void;
}) {
  const [open, setOpen] = useSheet(card.name);
  const trigger = useDetailFocus(open);
  const choose = useTap(guardNextPress(pick, visit));
  const scale = phoneScale(useWindowDimensions().width);
  const {width, measurements} = grid;
  const {info, printed, quote} = cardPrice(card, card.comparison ?? card.calculatedCost);
  const price = quote ?? printed;
  const reduced = quote !== undefined && printed !== undefined && quote < printed;
  const effect = cardEffect(card.name);
  const result = boardResult(card, !!React.useContext(ProjectAdvice));
  const label = [card.name, rank && 'Rank ' + rank, price !== undefined && credits(price),
    reduced && 'Reduced from ' + credits(printed), ...info.tags, info.requirements, effect, result?.compact].filter(Boolean).join(', ');
  const badge = 30 * scale;
  return (
    <View style={{width}}>
      <LinearGradient colors={plate.body} style={[s.tile, !!rank && {borderColor: c.selectedCard}, swap && {borderColor: c.warning}]}>
        <Pressable testID={'rank.' + card.name} accessibilityRole="button" accessibilityLabel={label}
          accessibilityState={{selected: !!rank, disabled: busy}} disabled={busy} onPress={choose}
          style={({pressed}) => pressed && {opacity: 0.75}}>
          <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <CardFace info={info} name={card.name} cost={price} reduced={reduced} effect={effect} form="column" width={width} measurements={measurements} />
            <CardHintLine width={width} picker result={card.facts?.result} preview={result} />
          </View>
        </Pressable>
        <InspectCard card={card} trigger={trigger} show={() => setOpen(true)} />
      </LinearGradient>
      {!!rank && <View pointerEvents="none" style={[s.badge, {top: -badge * 0.7, width: badge, height: badge, borderRadius: badge / 2},
        swap && {backgroundColor: c.warning}]}>
        <Text allowFontScaling={false} style={[type.strong, {color: c.bg, fontSize: size.amount}]}>{rank}</Text>
      </View>}
      {open && <CardDetails card={card} onClose={() => setOpen(false)} />}
    </View>
  );
}

export function RankPack({prompt, order: saved, change, submit, busy, sending, clearance, refresh, active, notice, resultLine, recap}: {
  prompt: Prompt; order: string[]; change: (cards: string[]) => void;
  submit: (input: InputResponse, title: string) => void; busy: boolean; sending?: boolean; clearance: number;
  refresh?: Partial<React.ComponentProps<typeof ScrollView>>;
  active: boolean; notice?: React.ReactNode; resultLine?: React.ReactNode; recap?: React.ReactNode;
}) {
  const window = useWindowDimensions();
  const scale = phoneScale(window.width);
  const {generation, index = 0, total, cards = []} = prompt;
  const grid = cardGrid(window.width, window.fontScale, cards.length);
  const [swap, setSwap] = useState<string>();
  const [undo, setUndo] = useState<string[][]>([]);
  const motion = useRef(false);
  React.useEffect(() => preference('reduceMotionChanged', AccessibilityInfo?.isReduceMotionEnabled, reduced => {
    motion.current = reduced === false;
  }), []);
  const heading = useRef<React.ComponentRef<typeof Text>>(null);
  const announced = useRef(false);

  // Locking a pack replaces every card, so VoiceOver starts again at the instruction.
  React.useEffect(() => {
    if (Platform.OS !== 'ios' || !active || announced.current) return;
    const frame = requestAnimationFrame(() => {
      announced.current = true;
      if (heading.current) AccessibilityInfo.sendAccessibilityEvent(heading.current, 'focus');
    });
    return () => cancelAnimationFrame(frame);
  }, [active]);
  const order = validRanking(prompt, saved) ? saved : [];
  const full = cards.length > 0 && order.length === cards.length;
  const position = (name: string) => order.includes(name) ? order.indexOf(name) : order.length;
  const sorted = [...cards].sort((a, b) => position(a.name) - position(b.name));
  function update(next: string[]) {
    if (motion.current && Platform.OS === 'ios') LayoutAnimation.configureNext({duration: 190, update: {type: 'easeInEaseOut'}});
    setSwap(undefined);
    change(next);
  }
  const inactive = React.useContext(Covered) || busy || !active;
  const visit = usePressVisit(JSON.stringify([order, swap]), inactive);
  function pick(name: string) {
    if (!visit.live) return;
    if (full && (!swap || name === swap)) {
      setSwap(swap ? undefined : name);
      return;
    }
    setUndo(prev => [...prev.slice(-15), order]);
    if (swap) update(order.map(c => c === name ? swap : c === swap ? name : c));
    else update(order.includes(name) ? order.filter(c => c !== name) : [...order, name]);
  }
  const correction = swap ? 'Cancel swap' : !undo.length && order.length ? 'Unrank last' : 'Undo';
  const lock = 'Lock pack ' + (index + 1);
  const blocked = !full || !!swap || inactive;
  const press = useTurnPress((event, began) => {
    if (blocked || !pressGuard.accept(pressTime(event), event.nativeEvent, began)) return;
    submit({type: 'rankPack', generation, index, cards: order}, lock);
  }, saved, blocked);
  const badge = 30 * scale;
  return (
    <View style={{flex: 1, paddingBottom: clearance}}>
      <ScrollView key={index} testID="ranking.scroll" style={{flex: 1}} {...refresh} contentContainerStyle={s.scroll}>
        {resultLine}
        {recap}
        <Text ref={heading} style={type.heading} accessibilityRole="header">{swap ? 'Swap ' + swap : full ? 'Check your order'
          : !order.length ? 'Rank your top pick first' : 'Pick your ' + ['first', 'second', 'third', 'fourth'][order.length] + ' choice'}</Text>
        <Text style={type.small}>{swap ? 'Tap another card to swap, or the same card to cancel.'
          : full ? 'Tap two cards to swap them, or lock this pack.' : 'Tap each card to rank it. Your picks move into order.'}</Text>
        <View style={[s.grid, {columnGap: grid.gap, rowGap: badge, paddingTop: badge * 0.8}]} testID="ranking.grid">
          {sorted.map(card => <RankCard key={card.name} card={card} grid={grid} rank={order.indexOf(card.name) + 1}
            visit={visit} swap={card.name === swap} busy={inactive} pick={() => pick(card.name)} />)}
        </View>
      </ScrollView>
      <ScrollView testID="ranking.controls" onTouchStart={keepTouch} scrollsToTop={false} keyboardShouldPersistTaps="handled" style={s.dock} contentContainerStyle={s.controls}>
        {notice}
        <View style={s.row}>
          <View testID="ranking.progress" accessibilityLiveRegion="polite" style={{flexShrink: 1}}>
            <Text style={type.strong}>Pack {index + 1} of {total}</Text>
            <Text style={type.small}>{order.length} of {cards.length} ranked</Text>
          </View>
          <Revision visit={visit} testID="ranking.undo" label={correction} disabled={inactive || (!swap && !undo.length && !order.length)}
            onPress={() => {
              if (swap) return setSwap(undefined);
              update(undo.at(-1) ?? order.slice(0, -1));
              setUndo(undo.slice(0, -1));
            }} />
        </View>
      </ScrollView>
      <View onTouchStart={keepTouch} style={{paddingHorizontal: layout.gutter, paddingTop: layout.gap}}>
        <Button move testID="ranking.lock" label={lock} busy={sending} disabled={blocked} {...press} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  scroll: {padding: layout.gutter, gap: 4},
  grid: {flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start'},
  tile: {borderWidth: faceLayout.edge, borderColor: c.metal, borderRadius: layout.small, backgroundColor: c.metal, overflow: 'hidden'},
  badge: {position: 'absolute', alignSelf: 'center', alignItems: 'center', justifyContent: 'center', backgroundColor: c.selectedCard},
  dock: {flexGrow: 0, flexShrink: 0, maxHeight: '50%'},
  controls: {paddingHorizontal: layout.gutter, paddingTop: 4, gap: layout.gap},
  row: {flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', columnGap: layout.gap},
});
