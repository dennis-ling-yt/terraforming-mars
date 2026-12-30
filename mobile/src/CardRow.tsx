import {playerName} from './computers.ts';
import React, {useState} from 'react';
import {AccessibilityInfo, Platform, useWindowDimensions, Pressable, ScrollView, StyleSheet, Text, View, type LayoutChangeEvent, type LayoutRectangle} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import {cardInfo} from './cards';
import {boardResult, deficiencies, visibleCardNotes, type CardAdvice, type CardHint} from './cardAdvice';
import {CardHintLine, cardStripHeight, Consequence, HintIcons} from './CardHintLine';
import {cardEffect, standardProjects, standardDescriptions} from './effects';
import {LinearGradient} from 'expo-linear-gradient';
import {CardFace} from './CardFace';
import {cardName, type Card, type PlayCheck} from './game';
import {actionRules} from './actionRules';
import {CurrentCover, useCloseCovered} from './cover';
import {usePressVisit, useTap} from './gameSwipes';
import {same} from './same';
import {guardNextPress} from './turnDraft';
import {PhoneScale} from './Phone';
import {BottomSheet, focusOn} from './FilterSheet';
import {playLabels, pointsLabel, printedTags, storedAmount, type ActionStatus} from './cardGuide';
import {cardGrid} from './presentation';
import type {GridScroll} from './Mosaic';
import {c, layout, type, resources, faceLayout, largeCard, plate, readerSize, size, type CardSize} from './design';
import {Button, Control, Revision} from './UI';

type Projects = ReadonlyMap<Card, CardAdvice> | undefined;
const Advice = React.createContext<Projects>(new Map());
const Checked = React.createContext(true);

// A card row depends only on whether the advice is current, so new advice for one card leaves the others alone.
export function ProjectAdvice({value, children}: {value: Projects; children?: React.ReactNode}) {
  return <Advice value={value}><Checked value={!!value}>{children}</Checked></Advice>;
}
export const useProjectAdvice = () => React.useContext(Advice);
export const useAdviceChecked = () => React.useContext(Checked);

// Finds what the open card can start. Asked only by its details, which draw again with every answer.
export const Shortcut = React.createContext<((name: string) => {label: string; onPress: () => void} | undefined) | undefined>(undefined);

type Props = {
  card: Card;
  width?: number;
  measurements?: CardSize;
  played?: boolean;
  recap?: boolean;
  dimFace?: boolean;
  selected?: boolean;
  newUntil?: number;
  owner?: string;
  onPress?: () => void;
  onTag?: (tag: string) => void;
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

  // The pick already made this pass, shown while other players choose.
  draftPick?: boolean;

  // Set when the parent draws the open card's details, so they survive the row moving.
  detail?: {open: boolean; show: (name: string) => void; left: React.RefObject<boolean>};
};

export function credits(amount: number) {
  return amount + (amount === 1 ? ' megacredit' : ' megacredits');
}

export function knownAdjustments(rows: Card['savings']) {
  return Array.isArray(rows) ? rows.filter(row => typeof row?.name === 'string' && row.name.trim() &&
    Number.isSafeInteger(row.amount) && row.amount > 0) : undefined;
}

export function validAdjustments(rows: Card['savings'], discount?: number) {
  if (rows === undefined) return true;
  const valid = knownAdjustments(rows);
  return !!valid && valid.length === rows.length && new Set(valid.map(row => row.name)).size === rows.length &&
    (discount === undefined || !valid.length || valid.reduce((sum, row) => sum + row.amount, 0) === discount);
}

export function cardPrice(card: Card, cost: number | undefined) {
  const info = cardInfo(card.name);
  const printed = info.cost ?? standardProjects.find(c => c.name === card.name)?.calculatedCost;
  const quote = cost === undefined || !Number.isSafeInteger(cost) || cost < 0 || card.facts?.opening ||
    info.type === 'corporation' || info.type === 'prelude' ? undefined : cost;
  return {info, printed, quote};
}

function useDescription({card, owner, check, advice, openingPrice, purchaseCost, reference, actionStatus, useAction, onPress, limit, inspectOnly, played}: Props) {
  const name = cardName(card.name);
  const {info, printed, quote: valid} = cardPrice(card, played ? undefined : card.calculatedCost);
  const rules = actionRules(card.name);
  const effect = (useAction && rules?.action) || cardEffect(card.name);
  const spoken = played && rules ? [
    rules.action, rules.ongoing, rules.points, rules.onPlay && 'On play, ' + rules.onPlay,
  ].filter(Boolean).join(' · ') : effect;
  const standard = Object.hasOwn(standardDescriptions, card.name) ? standardDescriptions[card.name] : undefined;
  const kind = info.type || (standard ? 'Standard project' : 'Card');
  const locked = !!inspectOnly || (!!card.isDisabled && !!onPress);
  const unavailable = locked || !!limit;
  const status = advice?.label ?? playLabels(check)?.label ?? actionStatus;
  const quote = openingPrice !== undefined || (reference && (printed === undefined || valid === undefined || valid >= printed))
    ? undefined : valid;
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
  const extra = production && production + ' production';
  const stale = !useAdviceChecked();
  const preview = boardResult(card, !stale, advice);
  const notes = (stale && !played && card.facts?.result?.when !== 'played' ? [] : visibleCardNotes(card, advice))
    .filter(note => note.tone !== 'result' || preview)

    // The stored amount below names the resource, so the points do not count it again.
    .map(note => quantity ? {...note, detail: note.detail.replace(/ · \d+ resources? here$/, '')} : note);
  if (preview?.detail) notes.push({text: preview.compact, detail: preview.detail, tone: 'result'});
  const priceLabel = reference ? 'ThorGate preview' : 'Play price';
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
    spoken,
    !spoken?.includes('VP') && pointsLabel(info.face?.vp),
    ...condition.split(' · ').filter(rule => !notes.some(note => note.condition === rule) &&
      !advice?.blockers.some(hint => hint.condition === rule)),
    card.facts?.owner && 'Current board · ' + playerName(card.facts.owner),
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

export const FilterFocus = React.createContext<React.RefObject<React.ComponentRef<typeof View> | null> | undefined>(undefined);

export function useSheet(identity = '') {
  const [shown, setShown] = useState<string>();
  const open = shown === identity;
  if (!open && shown !== undefined) setShown(undefined);
  useCloseCovered(open, () => setShown(undefined));

  // A card a filter hides keeps its state, but its details must not open again with it.
  React.useLayoutEffect(() => () => setShown(undefined), []);
  return [open, (show: boolean) => setShown(show ? identity : undefined)] as const;
}

// After a modal closes, return focus to the same control if its row still exists.
// `left` is true when closing it also opened another screen.
export function useDetailFocus(open: boolean, left?: React.RefObject<boolean>) {
  const trigger = React.useRef<React.ComponentRef<typeof Pressable>>(null);
  const previous = React.useRef(false);
  const cover = React.useContext(CurrentCover);
  const fallback = React.useContext(FilterFocus);
  React.useEffect(() => {
    const closed = previous.current && !open;
    previous.current = open;
    if (open) {
      clearTimeout(moving);

      // A refresh can remove the inspected row while the list is still visible.
      return () => {
        if (!trigger.current && fallback?.current && !left?.current) moveFocus(() => {
          if (!cover?.covered) focusOn(fallback.current);
        });
      };
    }
    if (!closed) return;
    const moved = left?.current;
    if (left) left.current = false;
    if (cover?.covered || moved) return;
    const cancel = moveFocus(() => {
      if (!cover?.covered) focusOn(trigger.current ?? fallback?.current ?? null);
    });
    return () => {
      if (trigger.current || !fallback?.current) cancel();
    };
  }, [open, left, cover, fallback]);
  return trigger;
}

// Marks where the chosen card is, so the turn screen can keep all of it in sight.
export const ChosenCard = React.createContext<{
  ref: React.RefObject<React.ComponentRef<typeof View> | null>; pick?: string;
} | undefined>(undefined);

export function useChosenCard({ref, anchor, clearance = 0}: GridScroll, active: boolean, selection?: string | string[],
  order?: React.RefObject<React.ComponentRef<typeof View> | null>, form?: React.RefObject<React.ComponentRef<typeof View> | null>) {
  // A restored draft can list picks in a different order from the grid.
  const latest = Array.isArray(selection) ? selection.at(-1) : undefined;
  const pick = typeof selection === 'string' ? selection : latest;
  const chosen = React.useRef<React.ComponentRef<typeof View>>(null);
  const [viewport, setViewport] = useState(0);
  const room = Math.max(0, viewport - clearance);
  const previous = React.useRef({room, pick});
  const [aligned, setAligned] = useState<{y: number; offset: number; pick?: string; animated: boolean}>();
  React.useLayoutEffect(() => {
    if (aligned && aligned.pick === pick && anchor.offset === aligned.offset) {
      ref.current?.scrollTo({y: aligned.y, animated: aligned.animated});
    }
  }, [aligned, anchor, ref, pick]);
  React.useLayoutEffect(() => {
    const before = previous.current;
    previous.current = {room, pick};
    if (pick !== before.pick) setAligned(undefined);
    const card = chosen.current;
    const list = ref.current;
    if (!active || !card || !list || room <= 0) return;
    if (room >= before.room && !(pick && (pick !== before.pick || !before.room))) return;
    const content = list.getInnerViewRef?.();
    if (!content) return;
    let current = true;

    // A pull temporarily moves the list below its resting edge.
    const offset = Math.max(0, anchor.offset);
    card.measureLayout(content, (_, top, _width, height) => {
      if (!current || chosen.current !== card || ref.current !== list || anchor.offset !== offset) return;
      const bottom = top + height;
      const seen = top < offset + (before.room || room) && bottom > offset;
      if ((!seen && (before.room || !pick)) || bottom + layout.gap <= offset + room) return;
      const nearest = Math.max(0, Math.min(top - layout.gap, bottom + layout.gap - room));
      let y = nearest;

      // An automatic reveal can leave half a heading or rating above the offer.
      const seats = order?.current?.getBoundingClientRect?.();
      if (y > 0 && seats?.height) {
        const origin = content.getBoundingClientRect().top;
        const start = seats.top - origin - layout.gap;
        const end = seats.bottom - origin + layout.gap;
        const fitsOrder = bottom + layout.gutter <= start + room;
        y = Math.min(top - layout.gap, fitsOrder ? start : Math.max(y, end));

        const offer = form?.current?.getBoundingClientRect?.();
        if (offer?.height && y > offer.top - origin) y = top - layout.gap;
      }
      const reveal = (reduced: boolean) => {
        if (!current || chosen.current !== card || ref.current !== list || anchor.offset !== offset) return;

        // Commit the extra scroll space before moving past a short pack's natural limit.
        if (y > nearest) setAligned({y, offset, pick, animated: reduced === false});
        else list.scrollTo({y, animated: reduced === false});
      };
      const read = AccessibilityInfo?.isReduceMotionEnabled;
      if ((pick || clearance) && typeof read === 'function') {
        void Promise.resolve().then(read).then(reveal, () => reveal(true));
      } else {
        reveal(true);
      }
    });
    return () => { current = false; };
  }, [active, anchor, ref, room, pick, clearance, order, form, viewport]);
  const target = React.useMemo(() => ({ref: chosen, pick: latest}), [latest]);
  return {chosen: target, setViewport, room, revealHeight: aligned && aligned.pick === pick ? aligned.y + viewport + layout.gap : 0};
}

function PrintedTag({size, onPress}: {size: number; onPress: () => void}) {
  const press = useTap(guardNextPress(onPress));
  return <Pressable accessible={false} tabIndex={-1} pressRetentionOffset={0}
    style={{width: size, height: size}} onPress={press} />;
}

// The lens keeps its full touch target above the printed strip.
export function InspectCard({card, trigger, show}: {
  card: Card; trigger: React.RefObject<React.ComponentRef<typeof Pressable> | null>; show: () => void;
}) {
  const press = useTap(guardNextPress(show));
  return (
    <>
      <Pressable accessible={false} tabIndex={-1} testID={`inspectStrip.${card.name}`} onPress={press}
        style={{position: 'absolute', left: 0, right: layout.tap, bottom: 0, height: cardStripHeight, zIndex: 1}} />
      <Pressable accessibilityRole="button" ref={trigger} testID={`details.${card.name}`}
        accessibilityLabel={'Inspect ' + cardName(card.name)} onPress={press}
        style={({pressed}) => [s.inspect, pressed && s.pressed]}>
        <Ionicons allowFontScaling={false} name="search" size={16} color={c.ink} />
      </Pressable>
    </>
  );
}

// Draws again only when something it shows has changed.
export const CardRow = React.memo(function CardRow(props: Props) {
  // A release can arrive after a filter or another screen has hidden the card.
  const visit = usePressVisit();
  const [shown, setShown] = useSheet(props.card.name);
  const open = props.detail?.open ?? shown;
  const show = () => {
    if (!visit.live) return;
    if (props.detail) props.detail.show(props.card.name);
    else setShown(true);
  };
  const own = React.useRef(false);
  const left = props.detail?.left ?? own;
  const trigger = useDetailFocus(open, left);
  const target = React.useContext(ChosenCard);
  const {card, onPress, onTag, selected, warnings, check, owner, played} = props;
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
  const tags = onTag && printedTags(info);
  const [measured, setMeasured] = useState<{width: number; strip: LayoutRectangle}>();
  const measureTags = React.useCallback((event: LayoutChangeEvent) => {
    setMeasured({width, strip: event.nativeEvent.layout});
  }, [width]);
  const strip = measured && Math.abs(measured.width - width) < 1 ? measured.strip : undefined;
  const control = React.useId();
  const choose = !!onPress && !unavailable;
  const inspectCard = useTap(guardNextPress(show));
  const activate = useTap(guardNextPress(choose ? () => {if (visit.live) onPress();} : show));
  const hint = choose ? selected ? 'Undo selection' : 'Select this card' : 'Open card details';
  const fresh = props.newUntil !== undefined && props.newUntil > Date.now();
  const action = choose ? label.replace(/\.$/, '') + '. ' + hint : label;
  const face = <CardFace newUntil={fresh ? props.newUntil : undefined} resources={card.resources} bonus={card.bonusResource} info={info} name={name} cost={price}
    onTagsLayout={onTag && measureTags}
    reduced={reduced} effect={effect} measurements={measurements} form="column"
    width={width} owner={owner} actionStatus={played ? props.actionStatus : undefined} />;
  return (
    <LinearGradient colors={plate.body} style={[s.box, {width}, fresh && {borderColor: c.gold}, props.draftPick && s.draftPick, selected && s.selected]}>
      {selected && chosen && <View ref={marker} collapsable={false} pointerEvents="none" style={StyleSheet.absoluteFill} />}
      <View onStartShouldSetResponderCapture={tags?.length && !strip ? () => true : undefined}>
        {onPress && <InspectCard card={card} trigger={trigger} show={show} />}
        {props.recap ? <Control ref={trigger} testID={'recap.card.' + card.name}
          accessibilityRole="button" accessibilityLabel={name} accessibilityHint={hint}
          style={[StyleSheet.absoluteFill, {zIndex: 1}]} onPress={guardNextPress(show)} /> : <Pressable
          accessibilityRole={choose ? 'checkbox' : 'button'}
          ref={onPress ? undefined : trigger}
          testID={onPress ? `select.${card.name}` : `details.${card.name}`}
          aria-checked={choose ? !!selected : undefined}
          accessibilityState={choose ? {checked: !!selected} : undefined}
          accessibilityLabel={fresh ? action + ', New in Hand' : action}
          accessibilityLabelledBy={choose ? control : undefined}
          accessibilityHint={choose ? undefined : hint}
          accessibilityActions={played && tags ? [...new Set(tags)].map(name => ({name, label: 'Toggle ' + name + ' filter'})) : undefined}
          onAccessibilityAction={played && tags ? ({nativeEvent: {actionName}}) => {
            if (visit.live && tags.includes(actionName)) onTag?.(actionName);
          } : undefined}
          onPress={activate}
          style={({pressed}) => [StyleSheet.absoluteFill, !!onPress && {bottom:layout.tap}, {zIndex:1}, pressed && {backgroundColor:c.lens}]}>
          {choose && <Text nativeID={control} testID={check?.playable ? 'card.playStatus' : undefined}
            style={s.controlLabel} accessible={false}>{action}</Text>}
        </Pressable>}
        {!!onPress && <Pressable accessible={false} tabIndex={-1} onPress={activate}
          style={{position: 'absolute', left: 0, right: layout.tap, bottom: cardStripHeight, height: layout.tap - cardStripHeight, zIndex: 1}} />}
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
          style={onPress && s.picker}>
          {props.dimFace ? <View style={s.dimmed}>{face}</View> : face}
          <CardHintLine width={width} picker={!!onPress} selected={selected} locked={locked} advice={props.advice}
            conditions={props.conditions} result={card.facts?.result} preview={preview} />
        </View>
        {onTag && tags && strip && (
          <View testID="card.tagStrip" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
            onStartShouldSetResponder={() => true}
            style={[s.tagStrip, {left: strip.x - layout.gap, top: strip.y - layout.gap}]}>
            {tags.map((tag, i) => (
              <PrintedTag key={i} size={strip.height} onPress={() => {if (visit.live) onTag(tag);}} />
            ))}
          </View>
        )}
      </View>
      {warnings && <Pressable accessible={false} tabIndex={-1} onPress={inspectCard} style={s.warnings}>{warnings}</Pressable>}
      {shown && <CardDetails {...props} left={left} onClose={() => setShown(false)} />}
    </LinearGradient>
  );
}, same);

// Sets `left` when its shortcut opens another screen, so focus stays there.
export function CardDetails(props: Props & {onClose: () => void; left?: React.RefObject<boolean>}) {
  const insets = useSafeAreaInsets();
  const {width, height, fontScale} = useWindowDimensions();
  const cardWidth = Math.min(faceLayout.detailWidth, width - 2 * layout.gutter, height * 0.31);
  const {card, selected, warnings, limit, onPress, advice, openingPrice} = props;
  const shortcut = React.useContext(Shortcut)?.(card.name);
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
  const savings = knownAdjustments(card.savings);
  const rebates = quote !== undefined && !props.played && !props.reference ? knownAdjustments(card.rebates) : undefined;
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
      {!!card.facts?.owner && <Text style={type.small}>Current board · {playerName(card.facts.owner)}</Text>}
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
    <PhoneScale value={1}><BottomSheet label="details" heading={header} onClose={props.onClose} topGap={topGap}
      header={overflow && <Text style={[type.small, {flex:1}]}>{cue}</Text>}
      footer={close => (
        <View onLayout={e => setActionHeight(e.nativeEvent.layout.height)}>
          {shortcut ? (
            <Button testID="card.start" label={shortcut.label} icon="arrow-forward"
              onPress={event => close(event, () => {
                if (props.left) props.left.current = true;
                shortcut.onPress();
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
    </BottomSheet></PhoneScale>
  );
}
const s = StyleSheet.create({
  box: {alignSelf: 'flex-start', borderRadius: layout.small, borderWidth: faceLayout.edge, borderColor: c.metal,
    backgroundColor: c.metal, overflow: 'hidden'},
  inspect: {position:'absolute', zIndex:1, right:0, bottom:0, width:layout.tap, height:layout.tap,
    justifyContent:'flex-end', alignItems:'flex-end', padding:6},
  picker: {minHeight: 2 * layout.tap, justifyContent: 'space-between'},
  dimmed: {opacity: 0.68},

  // The padding catches misses before they reach the card underneath.
  tagStrip: {position: 'absolute', zIndex: 2, flexDirection: 'row', gap: faceLayout.tagGap, padding: layout.gap},
  controlLabel: {position: 'absolute', width: 1, height: 1, opacity: 0, overflow: 'hidden'},
  warnings: {backgroundColor: c.panel, paddingHorizontal: layout.gap},
  stock: {...type.small, color: c.mint, fontWeight: '700'},
  selected: {borderColor:c.selectedCard},
  draftPick: {borderColor: c.lockedCard},
  kind: {...type.label, color:c.cardText},
  printed: {flexGrow:1,padding:10,gap:6,justifyContent:'center'},
  pressed: {opacity: 0.65},
  detail: {paddingVertical: 9, gap: 10},
  trailing: {marginLeft: 'auto', textAlign: 'right'},
  terms: {marginLeft: 'auto', maxWidth: '100%', justifyContent: 'flex-end', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: layout.gap, rowGap: 2},
  price: {flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent:'space-between', columnGap:8},
  group: {borderTopColor:c.line, borderTopWidth:1, paddingTop:10, gap:4},
  reason: {maxWidth: '100%', flexDirection: 'row', gap: 6, alignItems: 'center'},
  rules: {color: c.ink, fontSize: size.head, lineHeight: 21},
});
