import React, {useState} from 'react';
import {AccessibilityInfo, Platform, useWindowDimensions, Modal, Pressable, ScrollView, StyleSheet, Text, View, type GestureResponderEvent} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import {cardInfo} from './cards';
import {visibleCardNotes, type CardAdvice, type CardHint} from './cardAdvice';
import {CardHintLine, Consequence, HintIcons} from './CardHintLine';
import {cardEffect, standardProjects, standardDescriptions} from './effects';
import {LinearGradient} from 'expo-linear-gradient';
import {CardFace} from './CardFace';
import type {Card, PlayCheck} from './game';
import {actionRules} from './actionRules';
import {pressGuard, pressTime} from './turnDraft';
import {playLabels, pointsLabel, storedAmount, type ActionStatus} from './cardGuide';
import {cardGrid} from './presentation';
import {c, layout, type, resources, faceLayout, largeCard, plate, readerSize, size, type CardSize} from './design';
import {Button, Tool, Revision} from './UI';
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

function useDescription({card, owner, check, advice, openingPrice, reference, actionStatus, useAction, onPress, limit, inspectOnly, played}: Props) {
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
  const description = info.description || standard;
  const condition = info.requirements;
  const quantity = card.resources ? storedAmount(card.resources, info.resourceType) : undefined;
  const production = card.bonusResource?.map((key) => resources[key]?.label ?? key).join(' + ');
  const extra = [owner, production && production + ' production'].filter(Boolean).join(' · ');
  const stale = !React.useContext(ProjectAdvice);
  const notes = stale && !played && card.facts?.result?.when !== 'played' ? [] : visibleCardNotes(card, advice);
  const priceLabel = reference ? 'ThorGate preview' : played ? 'Current comparison' : 'Play price';
  const label = [
    name, extra, kind,
    price !== undefined && (kind === 'corporation' ? 'Starts with ' : quote !== undefined ? priceLabel + ' ' : 'Printed price ') +
      credits(price),
    reduced && 'Reduced from ' + credits(printed),
    openingPrice !== undefined && 'Opening purchase ' + credits(openingPrice),
    status,
    locked ? 'Cannot select' : limit ? 'Selection full' : undefined,
    ...info.tags,
    effect,
    !effect?.includes('VP') && pointsLabel(info.face?.vp),
    condition,
    card.facts?.owner && 'Current board · ' + card.facts.owner,
    ...notes.map(note => note.detail),
    quantity,
  ].filter(Boolean).join(', ');
  return {name, info, price, effect, kind, unavailable, description, printed, reduced,
    condition, extra, label, quantity, notes, quote, priceLabel};
}

export function focusOn(element: React.ComponentRef<typeof Pressable> | null) {
  if (!element) return;
  if (Platform.OS === 'ios') AccessibilityInfo.sendAccessibilityEvent(element, 'focus');
  else element.focus?.();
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

// Only the header takes the gesture, so a scroll through long rules never dismisses a sheet.
export function useSheetSwipe(close: (event: GestureResponderEvent) => void) {
  const start = React.useRef(0);
  return {
    onStartShouldSetResponder: () => true,
    onResponderGrant: (event: GestureResponderEvent) => { start.current = event.nativeEvent.pageY; },
    onResponderRelease: (event: GestureResponderEvent) => {
      if (event.nativeEvent.pageY - start.current >= layout.tap) close(event);
    },
  };
}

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
  React.useEffect(() => {
    const closed = previous.current && !open;
    previous.current = open;
    if (open) clearTimeout(moving);
    if (!closed) return;
    const moved = left?.current;
    if (left) left.current = false;
    if (covered || moved) return;
    return moveFocus(() => focusOn(trigger.current));
  }, [open, left, covered]);
  return trigger;
}

// Marks where the chosen card is, so the turn screen can keep all of it in sight.
export const ChosenCard = React.createContext<React.RefObject<React.ComponentRef<typeof View> | null> | undefined>(undefined);

export function CardRow(props: Props) {
  const [shown, setShown] = useSheet(props.card.name);
  const {open, show} = props.detail ?? {open: shown, show: () => setShown(true)};
  const own = React.useRef(false);
  const left = props.detail?.left ?? own;
  const trigger = useDetailFocus(open, left);
  const chosen = React.useContext(ChosenCard);
  const {card, onPress, selected, warnings, check, owner, played} = props;
  const window = useWindowDimensions();
  const {width, measurements} = props.width === undefined ? cardGrid(window.width, window.fontScale) :
    {width: props.width, measurements: props.measurements ?? largeCard};
  const {name, info, price, effect, unavailable, label, reduced} = useDescription(props);
  const control = React.useId();
  const choose = !!onPress && !unavailable;
  const hint = choose ? selected ? 'Undo selection' : 'Select this card' : 'Open card details';
  const action = choose ? label + '. ' + hint : label;
  const inspect = onPress && (
    <Pressable accessibilityRole="button" ref={trigger} testID={`details.${card.name}`}
      accessibilityLabel={'Inspect ' + name} onPress={show}
      style={({pressed}) => [s.inspect,pressed && s.pressed]}>
      <Ionicons allowFontScaling={false} name="search" size={16} color={c.ink} />
    </Pressable>
  );
  return (
    <LinearGradient colors={plate.body} style={[s.box, {width}, selected && s.selected]}>
      {selected && chosen && <View ref={node => { chosen.current = node; }} collapsable={false} pointerEvents="none" style={StyleSheet.absoluteFill} />}
      <View>
        {inspect}
        <Pressable
          accessibilityRole={choose ? 'checkbox' : 'button'}
          ref={onPress ? undefined : trigger}
          testID={onPress ? `select.${card.name}` : `details.${card.name}`}
          accessibilityState={choose ? {checked: !!selected} : undefined}
          accessibilityLabel={action}
          accessibilityLabelledBy={choose ? control : undefined}
          accessibilityHint={choose ? undefined : hint}
          onPress={choose ? onPress : show}
          style={({pressed}) => [StyleSheet.absoluteFill, !!onPress && {bottom:layout.tap}, {zIndex:1}, pressed && {backgroundColor:c.lens}]}>
          {choose && <Text nativeID={control} testID={check?.playable ? 'card.playStatus' : undefined}
            style={s.controlLabel} accessible={false}>{action}</Text>}
        </Pressable>
        {!!onPress && <Pressable accessible={false} tabIndex={-1} onPress={choose ? onPress : show}
          style={{position:'absolute',left:0,right:layout.tap,bottom:0,height:layout.tap,zIndex:1}} />}
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
          style={onPress && s.picker}>
          <CardFace resources={card.resources} bonus={card.bonusResource} info={info} name={name} cost={price}
            reduced={reduced} effect={effect} measurements={measurements} form="column"
            width={width} owner={owner} actionStatus={played ? props.actionStatus : undefined} />
          <CardHintLine width={width} picker={!!onPress} selected={selected} advice={props.advice} conditions={props.conditions} />
        </View>
      </View>
      {warnings && <Pressable accessible={false} tabIndex={-1} onPress={show} style={s.warnings}>{warnings}</Pressable>}
      {shown && <CardDetails {...props} left={left} onClose={() => setShown(false)} />}
    </LinearGradient>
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
  const paddingTop = insets.top + (height < 700 ? 18 : 54);
  const paddingBottom = Math.max(insets.bottom, layout.gutter);
  const space = height - paddingTop - paddingBottom - layout.tap - actionHeight;
  const overflow = faceHeight + summaryHeight > space;
  const pin = overflow && space - summaryHeight >= 150 * fontScale;
  const result = advice?.consequence;
  const blocked = advice?.playable === false;
  const reasons = blocked ? advice.blockers.filter(hint => !hint.funds) : [];
  const funds = blocked && advice.blockers.find(hint => hint.funds)?.funds;
  const savings = card.savings?.filter(knownAdjustment);
  const rebates = quote !== undefined && !props.played && !props.reference ? card.rebates?.filter(knownAdjustment) : undefined;
  const cue = pin || !result ? 'Scroll for full rules' :
    result.kind === 'warning' ? 'Scroll for warning' : 'Scroll for result';
  const summary = (
    <View testID="reader.summary" style={s.detail} onLayout={e => setSummaryHeight(e.nativeEvent.layout.height)}>
      {quote !== undefined && <View style={{flexDirection: 'column-reverse', gap: layout.gap}}>
        {reduced && printed !== undefined && <View testID="reader.prices" style={s.price}>
          {savings?.length ? <>
            <Text style={type.small} accessibilityLabel={'Printed price ' + credits(printed)}>Printed {printed} M€</Text>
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
      {blocked && <View style={{flexDirection: 'column-reverse', gap: 5}}>
        {(!!reasons.length || !funds) && <View testID="reader.needed" style={[s.group, s.price]}>
          <Text style={type.strong}>{reasons.length ? 'Still needed' : 'Blocked'}</Text>
          <View style={s.terms}>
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
      {card.facts?.opening && <Text style={type.small}>Before your opening choices take effect</Text>}
      {!!card.facts?.owner && <Text style={type.small}>Current board · {card.facts.owner}</Text>}
      {notes.map(({detail, tone}, i) => (
        <Text key={i} style={[type.body, (tone === 'positive' || tone === 'result') && {color: c.mint},
          tone === 'warning' && {color: c.blocked}]}>{detail}</Text>
      ))}
      {!!quantity && <Text style={s.stock}>◆ {quantity}</Text>}
      {warnings}
      {limit && <Text style={type.small}>Undo a selection to choose another card.</Text>}
    </View>
  );
  function close(event?: GestureResponderEvent) {
    // The second tap of a double tap would land on the button under this sheet.
    pressGuard.record(event && pressTime(event));
    props.onClose();
  }
  function choose(event: GestureResponderEvent) {
    close(event);
    onPress?.();
  }
  const swipe = useSheetSwipe(close);
  return (
    <Modal transparent visible onShow={() => focusOn(header.current)} onRequestClose={() => close()}>
      <View style={[s.scrim, {paddingTop}]} accessibilityViewIsModal onAccessibilityEscape={() => close()}>
        <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={close} />
        <View style={[s.sheet, {paddingBottom}]}>
          <View style={s.close} {...swipe}>
            {overflow && <Text style={[type.small, {flex:1}]}>{cue}</Text>}
            <Tool label="Close details" icon="close" onPress={close} />
          </View>
          <ScrollView testID="reader.scroll" style={{flexGrow:0, flexShrink:1}} bounces={false}>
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
          <View style={{paddingHorizontal: layout.gutter}} onLayout={e => setActionHeight(e.nativeEvent.layout.height)}>
            {props.shortcut ? (
              <Button testID="card.start" label={props.shortcut.label} icon="arrow-forward"
                onPress={event => {
                  if (props.left) props.left.current = true;
                  close(event);
                  props.shortcut?.onPress();
                }} />
            ) : !onPress || unavailable ? (
              <Button label="Done" soft onPress={close} />
            ) : selected ? (
              <Revision label="Undo selection" onPress={choose} />
            ) : (
              <Button label="Select card" icon="checkmark-circle-outline" onPress={choose} />
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}
const s = StyleSheet.create({
  box: {alignSelf: 'flex-start', borderRadius: layout.small, borderWidth: faceLayout.edge, borderColor: c.metal,
    backgroundColor: c.metal, overflow: 'hidden'},
  inspect: {position:'absolute', zIndex:1, right:0, bottom:0, width:layout.tap, height:layout.tap,
    justifyContent:'flex-end', alignItems:'flex-end', padding:6},
  picker: {minHeight: 2 * layout.tap, justifyContent: 'space-between'},
  controlLabel: {position:'absolute', width:1, height:1, opacity:0},
  warnings: {backgroundColor: c.panel, paddingHorizontal: layout.gap},
  stock: {...type.small, color: c.mint, fontWeight: '700'},
  selected: {borderColor:c.selectedCard},
  kind: {...type.label, color:c.cardText},
  printed: {flexGrow:1,padding:10,gap:6,justifyContent:'center'},
  pressed: {opacity: 0.65},
  scrim: {backgroundColor: c.shade, flex: 1, justifyContent: 'flex-end', alignItems: 'center'},
  sheet: {
    width: '100%',
    maxHeight: '100%',
    maxWidth: layout.maxWidth,
    backgroundColor: c.panel,
    overflow: 'hidden',
    borderTopLeftRadius: layout.radius,
    borderTopRightRadius: layout.radius,
  },
  close: {minHeight: layout.tap, flexDirection:'row', alignItems:'center', justifyContent:'flex-end', paddingHorizontal: layout.gutter},
  detail: {paddingHorizontal: layout.gutter, paddingVertical: 9, gap: 10},
  trailing: {marginLeft: 'auto', textAlign: 'right'},
  terms: {marginLeft: 'auto', maxWidth: '100%', justifyContent: 'flex-end', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: layout.gap, rowGap: 2},
  price: {flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent:'space-between', columnGap:8},
  group: {borderTopColor:c.line, borderTopWidth:1, paddingTop:10, gap:4},
  reason: {maxWidth: '100%', flexDirection: 'row', gap: 6, alignItems: 'center'},
  rules: {color: c.ink, fontSize: size.head, lineHeight: 21},
});
