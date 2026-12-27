import React, {useState} from 'react';
import {AccessibilityInfo, Platform, useWindowDimensions, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import {cardInfo} from './cards';
import {boardResult, deficiencies, visibleCardNotes, type CardAdvice, type CardHint} from './cardAdvice';
import {CardHintLine, Consequence, HintIcons} from './CardHintLine';
import {cardEffect, standardProjects, standardDescriptions} from './effects';
import {LinearGradient} from 'expo-linear-gradient';
import {CardFace} from './CardFace';
import type {Card, PlayCheck} from './game';
import {actionRules} from './actionRules';
import {guardNextPress} from './turnDraft';
import {BottomSheet, focusOn} from './FilterSheet';
import {playLabels, pointsLabel, storedAmount, type ActionStatus} from './cardGuide';
import {cardGrid} from './presentation';
import type {GridScroll} from './Mosaic';
import {c, layout, type, resources, faceLayout, largeCard, plate, readerSize, size, type CardSize} from './design';
import {Button, Revision} from './UI';
export const ProjectAdvice = React.createContext<ReadonlyMap<Card, CardAdvice> | undefined>(new Map());

type Props = {
  card: Card;
  width?: number;
  measurements?: CardSize;
  played?: boolean;
  selected?: boolean;
  owner?: string;
  onPress?: () => void;
  limit?: boolean;
  inspectOnly?: boolean;
  warnings?: React.ReactNode;
  check?: PlayCheck;
  advice?: CardAdvice;
  conditions?: CardHint[];
  openingPrice?: number;
  purchaseCost?: number;
  reference?: boolean;
  actionStatus?: ActionStatus;
  useAction?: boolean;
  shortcut?: {label: string; onPress: () => void};

  // Set when the parent draws the open card's details, so they survive the row moving.
  detail?: {open: boolean; show: () => void; left: React.RefObject<boolean>};
};

function credits(amount: number) {
  return amount + (amount === 1 ? ' megacredit' : ' megacredits');
}

function knownAdjustment({name, amount}: {name: string; amount: number}) {
  return !!name && Number.isSafeInteger(amount) && amount > 0;
}

function useDescription({card, owner, check, advice, openingPrice, purchaseCost, reference, actionStatus, useAction, onPress, limit, inspectOnly, played}: Props) {
  const name = card.name.replace(/:SP$/, '');
  const info = cardInfo(card.name);
  const rules = actionRules(card.name);
  const effect = (useAction && rules?.action) || cardEffect(card.name);
  const standard = Object.hasOwn(standardDescriptions, card.name) ? standardDescriptions[card.name] : undefined;
  const kind = info.type || (standard ? 'Standard project' : 'Card');
  const locked = !!inspectOnly || (!!card.isDisabled && !!onPress);
  const unavailable = locked || !!limit;
  const status = advice?.label ?? playLabels(check)?.label ?? actionStatus;
  const printed = info.cost ?? standardProjects.find(c => c.name === card.name)?.calculatedCost;
  const cost = card.comparison ?? (played ? undefined : card.calculatedCost);
  const quote = cost === undefined || !Number.isSafeInteger(cost) || cost < 0 || card.facts?.opening ||
    openingPrice !== undefined || kind === 'corporation' || kind === 'prelude' ||
    (reference && (printed === undefined || cost >= printed)) ? undefined : cost;
  const price =
    kind === 'corporation'
      ? info.startingMegaCredits
      : kind === 'prelude'
        ? undefined
        : quote ?? printed;
  const reduced = quote !== undefined && printed !== undefined && quote < printed;

  // The generated rules include the "steal" caption shared by both options.
  const description = card.name === 'Hired Raiders'
    ? info.description.replace(/ steal$/, '')
    : info.description || standard;
  const condition = info.requirements;
  const quantity = card.resources ? storedAmount(card.resources, info.resourceType) : undefined;
  const production = card.bonusResource?.map((key) => resources[key]?.label ?? key).join(' + ');
  const extra = production && production + ' production';
  const stale = !React.useContext(ProjectAdvice);
  const preview = boardResult(card, !stale, advice);
  const notes = (stale && !played && card.facts?.result?.when !== 'played' ? [] : visibleCardNotes(card, advice))
    .filter(note => note.tone !== 'result' || preview);
  if (preview?.detail) notes.push({text:preview.compact, detail:preview.detail, tone:'result'});
  const priceLabel = reference ? 'ThorGate preview' : played ? 'Current comparison' : 'Play price';
  const label = [
    name, owner, extra, kind,
    price !== undefined && (kind === 'corporation' ? 'Starts with ' : quote !== undefined ? priceLabel + ' ' : 'Printed price ') +
      credits(price),
    reduced && 'Reduced from ' + credits(printed),
    openingPrice !== undefined && 'Opening purchase ' + credits(openingPrice),
    purchaseCost !== undefined && 'Keep for ' + credits(purchaseCost),
    status,
    locked ? 'Cannot select' : limit ? 'Selection full' : undefined,
    ...info.tags,
    effect,
    !effect?.includes('VP') && pointsLabel(info.face?.vp),
    ...condition.split(' · ').filter(rule => !notes.some(note => note.condition === rule) &&
      !advice?.blockers.some(hint => hint.condition === rule)),
    card.facts?.owner && 'Current board · ' + card.facts.owner,
    ...notes.map(note => note.speech ?? note.detail),
    quantity,
  ].filter(Boolean).join(', ').replace(/\., /g, '. ');
  return {name, info, price, effect, kind, locked, unavailable, description, printed, reduced,
    condition, extra, label, quantity, notes, quote, priceLabel, preview};
}

// Moves focus once a closing sheet has dismissed, since iOS would take it back before then.
// The latest call wins: a pick made in a sheet can open the payment, which asks after the card does.
let moving: ReturnType<typeof setTimeout> | undefined;
export function moveFocus(move: () => void) {
  clearTimeout(moving);
  const timer = moving = setTimeout(move, Platform.OS === 'ios' ? 600 : 16);
  return () => clearTimeout(timer);
}

// True inside a screen that something else covers. Card sheets there close, and nothing takes focus.
export const Covered = React.createContext(false);
export const FilterFocus = React.createContext<React.RefObject<React.ComponentRef<typeof View> | null> | undefined>(undefined);

export function useSheet(identity = '') {
  const covered = React.useContext(Covered);
  const [shown, setShown] = useState<string>();
  const open = !covered && shown === identity;
  if (!open && shown !== undefined) setShown(undefined);
  return [open, (show: boolean) => setShown(show ? identity : undefined)] as const;
}

// After a modal closes, return focus to the same control if its row still exists.
// `left` is true when closing it also opened another screen.
export function useDetailFocus(open: boolean, left?: React.RefObject<boolean>) {
  const trigger = React.useRef<React.ComponentRef<typeof Pressable>>(null);
  const previous = React.useRef(false);
  const covered = React.useContext(Covered);
  const fallback = React.useContext(FilterFocus);
  React.useEffect(() => {
    const closed = previous.current && !open;
    previous.current = open;
    if (open) {
      clearTimeout(moving);

      // A refresh can remove the inspected row while the list is still visible.
      return () => {
        if (!trigger.current && fallback?.current && !left?.current) moveFocus(() => focusOn(fallback.current));
      };
    }
    if (!closed) return;
    const moved = left?.current;
    if (left) left.current = false;
    if (covered || moved) return;
    const cancel = moveFocus(() => focusOn(trigger.current ?? fallback?.current ?? null));
    return () => {
      if (trigger.current || !fallback?.current) cancel();
    };
  }, [open, left, covered, fallback]);
  return trigger;
}

// Marks where the chosen card is, so the turn screen can keep all of it in sight.
export const ChosenCard = React.createContext<{
  ref: React.RefObject<React.ComponentRef<typeof View> | null>; pick?: string;
} | undefined>(undefined);

export function useChosenCard({ref, anchor, clearance = 0}: GridScroll, active: boolean, selection?: string | string[]) {
  // A restored draft can list picks in a different order from the grid.
  const latest = Array.isArray(selection) ? selection.at(-1) : undefined;
  const pick = typeof selection === 'string' ? selection : latest;
  const chosen = React.useRef<React.ComponentRef<typeof View>>(null);
  const [viewport, setViewport] = useState(0);
  const room = Math.max(0, viewport - clearance);
  const previous = React.useRef({room, pick});
  React.useLayoutEffect(() => {
    const before = previous.current;
    previous.current = {room, pick};
    const card = chosen.current;
    const list = ref.current;
    if (!active || !card || !list || room <= 0) return;
    if (room >= before.room && !(pick && (pick !== before.pick || !before.room))) return;
    const content = list.getInnerViewRef?.();
    if (!content) return;
    let current = true;
    card.measureLayout(content, (_, top, _width, height) => {
      if (!current || chosen.current !== card || ref.current !== list) return;
      const bottom = top + height;

      // A pull temporarily moves the list below its resting edge.
      const offset = Math.max(0, anchor.offset);
      const seen = top < offset + (before.room || room) && bottom > offset;
      if ((!seen && (before.room || !pick)) || bottom + layout.gap <= offset + room) return;
      const y = Math.max(0, Math.min(top - layout.gap, bottom + layout.gap - room));
      const reveal = (reduced: boolean) => {
        if (current && chosen.current === card && ref.current === list && anchor.offset === offset) list.scrollTo({y, animated: reduced === false});
      };
      const read = AccessibilityInfo?.isReduceMotionEnabled;
      if ((pick || clearance) && typeof read === 'function') {
        void Promise.resolve().then(read).then(reveal, () => reveal(true));
      } else {
        list.scrollTo({y, animated: false});
      }
    });
    return () => { current = false; };
  }, [active, anchor, ref, room, pick, clearance]);
  const target = React.useMemo(() => ({ref: chosen, pick: latest}), [latest]);
  return {chosen: target, setViewport};
}

// The divider belongs to the inspection target. The card face never
// receives taps from the strip, including when a selection is at its limit.
export function InspectCard({card, trigger, show}: {
  card: Card; trigger: React.RefObject<React.ComponentRef<typeof Pressable> | null>; show: () => void;
}) {
  return (
    <Pressable accessibilityRole="button" ref={trigger} testID={'details.' + card.name}
      accessibilityLabel={'Inspect ' + card.name.replace(/:SP$/, '')} onPress={guardNextPress(show)}
      style={({pressed}) => [s.inspect, pressed && {backgroundColor: c.inspectPressed}]}>
      <View testID="card.picker" style={s.divider}>
        <Ionicons allowFontScaling={false} name="information-circle-outline" size={17} color={c.inspectIcon} />
      </View>
    </Pressable>
  );
}

export function CardRow(props: Props) {
  const [shown, setShown] = useSheet(props.card.name);
  const {open, show} = props.detail ?? {open: shown, show: () => setShown(true)};
  const own = React.useRef(false);
  const left = props.detail?.left ?? own;
  const trigger = useDetailFocus(open, left);
  const target = React.useContext(ChosenCard);
  const {card, onPress, selected, warnings, check, owner, played} = props;
  const chosen = target?.pick && target.pick !== card.name ? undefined : target?.ref;
  const marker = React.useRef<React.ComponentRef<typeof View>>(null);
  React.useLayoutEffect(() => {
    const node = marker.current;
    if (!selected || !chosen || !node) return;
    chosen.current = node;
    return () => { if (chosen.current === node) chosen.current = null; };
  }, [chosen, selected]);
  const window = useWindowDimensions();
  const {width, measurements} = props.width === undefined ? cardGrid(window.width, window.fontScale) :
    {width: props.width, measurements: props.measurements ?? largeCard};
  const {name, info, price, effect, locked, unavailable, label, reduced, preview} = useDescription(props);
  const control = React.useId();
  const choose = !!onPress && !unavailable;
  const read = guardNextPress(show);
  const activate = choose ? guardNextPress(onPress) : read;
  const hint = choose ? selected ? 'Undo selection' : 'Select this card' : 'Open card details';
  const action = choose ? label.replace(/\.$/, '') + '. ' + hint : label;
  const face = (
    <Pressable
      accessibilityRole={choose ? 'checkbox' : 'button'}
      ref={onPress ? undefined : trigger}
      testID={onPress ? `select.${card.name}` : `details.${card.name}`}
      accessibilityState={choose ? {checked: !!selected} : undefined}
      aria-checked={choose ? !!selected : undefined}
      accessibilityLabel={action}
      accessibilityLabelledBy={choose ? control : undefined}
      accessibilityHint={choose ? undefined : hint}
      onPress={activate}
      style={({pressed}) => [onPress && s.choice, pressed && {opacity: 0.75}]}>
      {choose && <Text nativeID={control} testID={check?.playable ? 'card.playStatus' : undefined}
        style={s.controlLabel} accessible={false}>{action}</Text>}
      <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
        style={onPress && s.printArea}>
        <CardFace resources={card.resources} bonus={card.bonusResource} info={info} name={name} cost={price}
          reduced={reduced} effect={effect} measurements={measurements} form="column"
          width={width} owner={owner} actionStatus={played ? props.actionStatus : undefined} />
        <CardHintLine width={width} picker={!!onPress} locked={locked} advice={props.advice}
          conditions={props.conditions} result={card.facts?.result} preview={preview} />
      </View>
      {selected && <View testID="card.checked" pointerEvents="none" accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants" style={s.check}>
        <Ionicons allowFontScaling={false} name="checkmark" size={17} color={c.white} />
      </View>}
    </Pressable>
  );
  const details = shown && <CardDetails {...props} left={left} onClose={() => setShown(false)} />;
  const notice = warnings && <Pressable accessible={false} tabIndex={-1} onPress={read} style={s.warnings}>{warnings}</Pressable>;
  if (!onPress) return (
    <LinearGradient colors={plate.body} style={[s.box, {width}]}>
      <View>{face}</View>
      {notice}
      {details}
    </LinearGradient>
  );
  return (
    <View style={[s.frame, {width}]}>
      {/* The check extends above the border. Only the background is inset, so the
          entire check is inside the face tap target, with one accessibility stop. */}
      <LinearGradient colors={plate.body} pointerEvents="none" testID="card.outline"
        style={[s.box, s.background, {width}, selected && s.selected]} />
      {selected && chosen && <View ref={marker} testID="card.chosenMarker" collapsable={false} pointerEvents="none" style={StyleSheet.absoluteFill} />}
      <View style={s.picker}>
        <InspectCard card={card} trigger={trigger} show={show} />
        {notice}
        {face}
      </View>
      {details}
    </View>
  );
}

// Sets `left` when its shortcut opens another screen, so focus stays there.
export function CardDetails(props: Props & {onClose: () => void; left?: React.RefObject<boolean>}) {
  const insets = useSafeAreaInsets();
  const {width, height, fontScale} = useWindowDimensions();
  const cardWidth = Math.min(faceLayout.detailWidth, width - 2 * layout.gutter, height * 0.31);
  const {card, selected, warnings, limit, onPress, advice, openingPrice} = props;
  const {name, info, price, printed, reduced, kind, unavailable, description, condition,
    label, extra, quantity, notes, quote, priceLabel} = useDescription(props);
  const header = React.useRef<React.ComponentRef<typeof View>>(null);
  const [faceHeight, setFaceHeight] = useState(0);
  const [summaryHeight, setSummaryHeight] = useState(0);
  const [actionHeight, setActionHeight] = useState(51);
  const topGap = height < 700 ? 18 : 54;
  const paddingBottom = Math.max(insets.bottom, layout.gutter);
  const space = height - insets.top - topGap - paddingBottom - layout.tap - actionHeight;
  const overflow = faceHeight + summaryHeight > space;
  const pin = overflow && space - summaryHeight >= 150 * fontScale;
  const result = advice?.consequence;
  const blocked = advice?.playable === false;
  const reasons: CardHint[] = blocked ? advice.blockers.filter(hint => !hint.funds) : [];
  const remaining = [];
  const requirements = props.conditions ?? (!advice && notes.length ? deficiencies(card) : []);
  for (const note of notes) {
    if (note.condition && note.tone === 'positive' && result?.kind === 'warning') continue;
    if (!advice && !props.played && !card.facts?.owner && note.tone === 'warning') {
      const loss = note.loss;
      const hint = requirements.find(h => note.condition ? h.condition === note.condition :
        loss && !h.condition && h.icons[0] === loss.unit && h.production === !loss.stock);
      const icons = hint?.icons ?? (note.track && [note.track]);
      if (icons) {
        const detail = loss && !loss.stock && loss.unit !== 'megacredits'
          ? loss.current + ' / ' + loss.count + ' ' + (loss.unit === 'plants' ? 'plant' : loss.unit) + ' production' : note.detail;
        reasons.push({...note, detail, icons, production: hint?.production ?? note.production});
        continue;
      }
    }
    remaining.push(note);
  }
  const funds = blocked && advice.blockers.find(hint => hint.funds)?.funds;
  const savings = card.savings?.filter(knownAdjustment);
  const rebates = quote !== undefined && !props.played && !props.reference ? card.rebates?.filter(knownAdjustment) : undefined;
  const cue = pin ? 'Scroll for full rules' : !result ? 'Scroll for details' :
    result.kind === 'warning' ? 'Scroll for warning' : 'Scroll for result';
  const summary = (
    <View testID="reader.summary" style={s.detail} onLayout={e => setSummaryHeight(e.nativeEvent.layout.height)}>
      {quote !== undefined && <View style={{flexDirection: 'column-reverse', gap: layout.gap}}>
        {reduced && printed !== undefined && <View testID="reader.prices" style={s.price}>
          {savings?.length ? <>
            <Text style={type.small} accessibilityLabel={'Printed price ' + credits(printed)}>Printed {printed}</Text>
            <View style={s.terms}>
              {savings.map(({name, amount}) => (
                <Text key={name} style={[type.small, {color:c.body}]}
                  accessibilityLabel={name + ' reduces the price by ' + credits(amount)}>{name} −{amount}</Text>
              ))}
            </View>
          </> : <>
            <Text style={type.small}>Printed price</Text>
            <Text style={[type.small, s.trailing]} accessibilityLabel={credits(printed)}>{printed} M€</Text>
          </>}
        </View>}
        <View style={s.price} accessible accessibilityLabel={priceLabel + ' ' + credits(quote)}>
          <Text style={type.strong}>{priceLabel}</Text>
          <Text style={[type.heading, s.trailing, {color:c.mint}]}>{quote} M€</Text>
        </View>
      </View>}
      {openingPrice !== undefined && <Text style={type.body}>Opening purchase · {openingPrice} M€</Text>}
      {props.purchaseCost !== undefined && <Text style={type.body}>Keep for {props.purchaseCost} M€</Text>}
      {!!rebates?.length && <View testID="reader.rebates" style={s.group}>
        {rebates.map(({name, amount}) =>
          <View key={name} style={s.price} accessible accessibilityLabel={name + ' returns ' + credits(amount) + ' after payment'}>
            <View style={s.reason}>
              <Ionicons name="return-down-back" size={size.head} color={c.gold} allowFontScaling={false} />
              <Text style={[type.body, {flexShrink:1}]}>{name} after payment</Text>
            </View>
            <Text style={[type.strong, s.trailing, {color:c.gold}]}>+{amount} M€</Text>
          </View>)}
      </View>}
      {result && <View style={s.group} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Consequence result={result} />
      </View>}
      {card.facts?.opening && <Text style={type.small}>Before your opening choices take effect</Text>}
      {(blocked || !!reasons.length) && <View style={{flexDirection: 'column-reverse', gap: 5}}>
        {(!!reasons.length || !funds) && <View testID="reader.needed" style={[s.group, s.price]}>
          <Text style={type.strong}>{reasons.length ? 'Still needed' : 'Blocked'}</Text>
          <View style={[s.terms, {justifyContent: 'flex-start'}]}>
            {reasons.map((hint, i) => (
              <View key={i} accessible accessibilityLabel={hint.speech ?? hint.detail} style={s.reason}>
                <HintIcons hint={hint} width={18} />
                <Text style={[type.body, {flexShrink: 1, color:c.blocked}]}>{hint.missing ?? hint.detail}</Text>
              </View>
            ))}
          </View>
        </View>}
        {funds && <View testID="reader.funds" style={s.price}>
          <Text style={type.body}>{funds[0]} </Text>
          <Text style={[type.strong, s.trailing, {color: c.blocked}]}>{funds[1]}</Text>
        </View>}
      </View>}
      {!!extra && <Text style={s.stock}>{extra}</Text>}
      {!!card.facts?.owner && <Text style={type.small}>Current board · {card.facts.owner}</Text>}
      {remaining.map(({detail, tone}, i) => (
        <Text key={i} style={[type.body, (tone === 'positive' || tone === 'result') && {color: c.mint},
          tone === 'warning' && {color: c.blocked}]}>{detail}</Text>
      ))}
      {!!quantity && <Text style={s.stock}>◆ {quantity}</Text>}
      {warnings}
      {limit && <Text style={type.small}>Undo a selection to choose another card.</Text>}
    </View>
  );
  return (
    <BottomSheet label="details" heading={header} onClose={props.onClose} topGap={topGap}
      header={overflow && <Text style={[type.small, {flex:1}]}>{cue}</Text>}
      footer={close => (
        <View onLayout={e => setActionHeight(e.nativeEvent.layout.height)}>
          {props.shortcut ? (
            <Button testID="card.start" label={props.shortcut.label} icon="arrow-forward"
              onPress={event => close(event, () => {
                if (props.left) props.left.current = true;
                props.shortcut?.onPress();
              })} />
          ) : !onPress || unavailable ? (
            <Button label="Done" soft onPress={close} />
          ) : selected ? (
            <Revision label="Undo selection" onPress={event => close(event, onPress)} />
          ) : (
            <Button label="Select card" icon="checkmark-circle-outline" onPress={event => close(event, onPress)} />
          )}
        </View>
      )}>
      <ScrollView testID="reader.scroll" style={{flexGrow:0, flexShrink:1, marginRight: -layout.gap}}
        contentContainerStyle={{paddingRight: layout.gap}} bounces={false} keyboardShouldPersistTaps="handled">
        <LinearGradient colors={plate.body} testID="reader.face" onLayout={e => setFaceHeight(e.nativeEvent.layout.height)}
          style={[s.box, {width:cardWidth, minHeight:kind === 'Standard project' ? undefined : cardWidth * 1.4, alignSelf:'center'}]}>
          <View ref={header} accessible accessibilityRole="header" accessibilityLabel={label}>
            <CardFace resources={card.resources} bonus={card.bonusResource} info={info} name={name}
              cost={printed ?? price} measurements={readerSize(cardWidth)} form="full"
              width={cardWidth} owner={props.owner} actionStatus={props.played ? props.actionStatus : undefined} />
          </View>
          <View style={s.printed}>
            <Text style={s.kind}>{kind}</Text>
            {!!condition && !description?.toLowerCase().includes('requires') &&
              !description?.toLowerCase().includes(condition.toLowerCase()) &&
              <Text style={[s.rules, {fontWeight:'600'}]}>{condition}</Text>}
            <Text selectable style={s.rules}>{description || 'No summary available for this card.'}</Text>
          </View>
        </LinearGradient>
        {!pin && summary}
      </ScrollView>
      {pin && summary}
    </BottomSheet>
  );
}
const tabHeight = 15;
const s = StyleSheet.create({
  box: {alignSelf: 'flex-start', borderRadius: layout.small, borderWidth: faceLayout.edge, borderColor: c.metal,
    backgroundColor: c.metal, overflow: 'hidden'},
  frame: {alignSelf: 'flex-start'},
  background: {position: 'absolute', alignSelf: 'stretch', top: tabHeight, bottom: 0, left: 0},
  picker: {flexDirection: 'column-reverse', paddingHorizontal: faceLayout.edge, paddingBottom: faceLayout.edge},
  choice: {paddingTop: tabHeight + faceLayout.edge},
  printArea: {overflow: 'hidden', borderTopLeftRadius: layout.small - faceLayout.edge,
    borderTopRightRadius: layout.small - faceLayout.edge},
  check: {position:'absolute', alignSelf:'center', top:0, width:26, height:21, borderRadius:7,
    alignItems:'center', justifyContent:'center', borderWidth:1, borderColor:c.mint, backgroundColor:c.selectedTab},
  inspect: {width:'100%', height:28},
  divider: {height:28, alignItems:'center', justifyContent:'center', borderTopWidth:1, borderColor:c.inspectDivider},
  controlLabel: {position: 'absolute', top: 0, width: 1, height: 1, overflow: 'hidden', opacity: 0, pointerEvents: 'none'},
  warnings: {backgroundColor: c.panel, paddingHorizontal: layout.gap},
  stock: {...type.small, color: c.mint, fontWeight: '700'},
  selected: {borderColor: c.selectedCard, outlineWidth: 2, outlineColor: c.selectedTab},
  kind: {...type.label, color:c.cardText},
  printed: {flexGrow:1,padding:10,gap:6,justifyContent:'center'},
  detail: {paddingVertical: 9, gap: 10},
  trailing: {marginLeft: 'auto', textAlign: 'right'},
  terms: {marginLeft: 'auto', maxWidth: '100%', justifyContent: 'flex-end', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: layout.gap, rowGap: 2},
  price: {flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent:'space-between', columnGap:8},
  group: {borderTopColor:c.line, borderTopWidth:1, paddingTop:10, gap:4},
  reason: {maxWidth: '100%', flexDirection: 'row', gap: 6, alignItems: 'center'},
  rules: {color: c.ink, fontSize: size.head, lineHeight: 21},
});
