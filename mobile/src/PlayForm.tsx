import React, {Activity, useState} from 'react';
import {PhoneScale, Text, View} from './Phone';
import {AccessibilityInfo, Platform, ScrollView, StyleSheet, useWindowDimensions, type GestureResponderEvent} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {Control, Button, type Off, Revision, styles} from './UI';
import {guardNextPress, hasActiveTurn, pressGuard, pressTime} from './turnDraft';
import {keepTouch, usePressVisit, useTurnPress} from './gameSwipes';
import {CurrentCover, useCovered} from './cover';
import {type StepBack} from './navigation';
import {CardList, CardRows} from './CardList';
import type {GridScroll} from './Mosaic';
import {offerWarnings} from './cardAdvice';
import {hasMissingCards, isProjectPicker, projectCheck, storedChange, turnOptions, usedActions} from './cardGuide';
import {fundingTitle, goalDescription, sharedGoalCost} from './goalRules';
import {useProjectAdvice, CardDetails, cardPrice, credits, knownAdjustments, moveFocus, useDetailFocus, useSheet, validAdjustments} from './CardRow';
import {Coin, ProductionIcon} from './CardFace';
import {standardDescriptions} from './effects';
import {focusOn} from './FilterSheet';
import {GameIcon} from './GameIcon';
import {boardArt} from './boardArt';
import {Consequence} from './CardHintLine';
import {resources, c, type, layout, size, turnSymbols} from './design';
import {completeOffer, isStandardPicker, limits, orderedChoices, singleCardChoice, type TurnAction} from './turnGuide';
import {orderStandardProjects} from './presentation';
import {cardName, messageText, playerByColor, playerLabel} from './game';
import type {Card, PlayerView, Prompt, Units} from './game';
import {promptTitle} from './promptWords';
import PlayMap from './PlayMap';
import {placementSelection, withholdsBonus} from './placementPreview';
import {directorPreview} from './director';
import {amount, pairedAmount, isDirectorOffer, offeredCards, spentAction, productionLimit, stockDelta, lossPreview, child, withChild, paymentFor, paymentPlan, playerTargets, selectedProject, target, type Decision, type Draft} from './decisions';

type Unit = keyof Units;
const units = Object.keys(resources) as Unit[];
const signed = (n: number) => n > 0 ? '+' + n : String(n);
const warnings: Record<string, string> = {
  maxtemp: 'The temperature is already at its maximum.',
  maxoxygen: 'Oxygen is already at its maximum.',
  'maxoxygen-reduce': 'Oxygen cannot decrease after it reaches the goal.',
  maxoceans: 'All ocean tiles are already on Mars.',
  decreaseOwnProduction: 'Only your production can be reduced.',
  removeOwnPlants: 'You will lose your own plants.',
  preludeFizzle: 'This Prelude will be discarded for 15 M€.',
  deckTooSmall: 'There are too few cards to complete this draw.',
  cannotAffordBoardOfDirectors: 'You need 12 M€ to act on a Prelude.',
  marsIsTerraformed: 'Mars is already terraformed.',
  noMatchingCards: 'No cards will receive this reward.',
  noEffect: 'This action has no effect.',
  selfTarget: 'You will target yourself.',
};

function warningText(codes?: string[]) {
  if (!Array.isArray(codes)) return [];
  return codes.filter(code => typeof code === 'string' && code.trim() && code !== 'pass')
    .map(code => Object.hasOwn(warnings, code) ? warnings[code] : code);
}

function Warnings({codes}: {codes?: string[]}) {
  return warningText(codes).map((message, i) => <Text key={i} style={s.warning}>{message}</Text>);
}

function unavailableWarnings(option: Prompt, view: PlayerView, advice: ReturnType<typeof useProjectAdvice>) {
  const title = optionLabel(option, view);
  const messages = warningText(option.warnings);
  if (option.warning) messages.unshift(cardName(messageText(option.warning, view)));
  return [
    ...messages.map(message => title + ' · ' + message),
    ...(option.cards ?? []).flatMap(card => {
      if (!Array.isArray(card.warnings)) return [];
      const codes = isProjectPicker(option) ? offerWarnings(view, card, advice) : card.warnings;
      return warningText(codes).map(message => cardName(card.name) + ' · ' + message);
    }),
  ];
}

function Counter({
  production,
  resource,
  method,
  disabled,
  reserved = 0,
  label,
  count,
  min,
  max,
  visit,
  onChange,
}: {
  visit?: {live: boolean};
  resource?: string;
  production?: boolean;
  disabled?: Off;
  method?: ReturnType<typeof paymentFor>['methods'][number];
  reserved?: number;
  label: string;
  count: number;
  min: number;
  max: number;
  onChange: (n: number, event: GestureResponderEvent) => void;
}) {
  const item = resource ? resources[resource as Unit] : undefined;
  const icon = production && resource ? <ProductionIcon name={resource} size={18} /> : item && <GameIcon name={item.icon} color={item.color} size={18} />;
  const {width, fontScale} = useWindowDimensions();
  const controls = (
    <>
      <Control
        accessibilityRole="button"
        accessibilityLabel={`Decrease ${label}`}
        accessibilityValue={{text: `${count} selected`}}
        visit={visit}
        style={s.counter}
        disabled={count <= min || disabled}
        onPress={event => onChange(count - 1, event)}
      >
        <Ionicons name="remove" allowFontScaling={method ? false : undefined} color={count <= min ? c.muted : c.white} size={20} />
      </Control>
      <Text style={[s.amount, method && {minWidth: Math.max(28, 11 * String(method.max).length * fontScale)}]}>{count}</Text>
      <Control
        accessibilityRole="button"
        accessibilityLabel={`Increase ${label}`}
        accessibilityValue={{text: `${count} selected`}}
        visit={visit}
        style={s.counter}
        disabled={count >= max || disabled}
        onPress={event => onChange(count + 1, event)}
      >
        <Ionicons name="add" allowFontScaling={method ? false : undefined} color={count >= max ? c.muted : c.white} size={20} />
      </Control>
    </>
  );
  if (!method) return (
    <View style={s.row} onTouchStart={keepTouch}>
      {icon}
      <Text style={[s.body, s.grow]}>{production ? label.replace('\nProduction ', '\n') : label}</Text>
      {controls}
    </View>
  );
  const stacked = width - 2 * layout.gutter < (method.key === 'titanium' ? 300 : 250) * fontScale;
  const remaining = method.max - count;
  const paid = count * method.rate;
  return (
    <View onTouchStart={keepTouch} style={s.method}>
      <View style={s.methodLine}>
        <View style={[s.grow, {marginRight: layout.gap}]} accessible accessibilityLiveRegion="polite"
          accessibilityLabel={`${method.label}, ${remaining} of ${method.max} usable units left` + (reserved ? `, ${reserved} reserved` : '')}>
          <View style={[s.row, {gap: 4}]}>
            {icon}
            <Text style={[type.head, s.grow]}>{method.label}</Text>
          </View>
          <Text style={[type.small, stacked && method.max >= 10 && {minHeight: 2 * type.small.lineHeight * fontScale}]}>
            {remaining} of {method.max} left
          </Text>
          {reserved > 0 && <Text style={type.small}>{reserved} reserved</Text>}
        </View>
        {!stacked && controls}
        <View style={s.grow} accessible accessibilityLiveRegion="polite"
          accessibilityLabel={`${count} selected, ${credits(paid)} at ${credits(method.rate)} each`}>
          <Text style={[type.head, s.credit]}>{paid} M€</Text>
          <Text style={[type.small, {textAlign: 'right'}]}>{method.rate} M€ each</Text>
        </View>
      </View>
      {stacked && <View style={[s.row, {justifyContent: 'center'}]}>{controls}</View>}
    </View>
  );
}

type Props = {
  view: PlayerView;
  prompt: Prompt;
  draft: Draft;
  onChange: (choice: Draft) => void;
  pinned?: boolean;
  handByType?: boolean;
  scroll?: GridScroll;
  opening?: boolean;
  openingPrice?: number;
  returnTo?: StepBack;
  disabled?: Off;
  // The turn screen shows the chosen action above the scrolling area.
  choicePinned?: boolean;
  onCardSpace?: (height: number) => void;
  pickerHeading?: React.RefObject<React.ComponentRef<typeof View> | null>;
  placement?: ReturnType<typeof usePlacement> & {room: number; onTitle?: (top: number) => void};
  paired?: number;
  partRefs?: Map<number, React.ComponentRef<typeof View>>;
};

export function usePlacement(view: PlayerView, prompt: Prompt | undefined, draft: Draft, active: boolean) {
  // Several parts can have a map. Keep focus local and leave the saved answers alone.
  const [focused, focus] = React.useState<Draft>();
  let picker: {prompt: Prompt; draft: Draft} | undefined;
  function visit(option: Prompt, answer: Draft) {
    if (option.type === 'space' && answer.value && (!picker || answer === focused)) {
      picker = {prompt: option, draft: answer};
    } else if (option.type === 'and' || option.type === 'or') {
      option.options?.forEach((part, i) => {
        if (option.type === 'and' || i === answer.index) visit(part, child(answer, i));
      });
    }
  }
  if (prompt) visit(prompt, draft);
  const selection = picker && placementSelection(view, picker.prompt, picker.draft);
  return {active, focus, prompt: picker?.prompt, selection};
}

function branch({view, draft, onChange}: Props, prompt: Prompt, index: number): Props {
  return {
    view, prompt,
    draft: child(draft, index),
    onChange: (next) => onChange(withChild(draft, index, next)),
  };
}

function cancelChoice({prompt, draft, returnTo, onChange}: Props) {
  const goal = draft.index === undefined ? undefined : prompt.options?.[draft.index]?.goal;
  const label = !goal ? 'Cancel' : goal.action === 'Fund' ? 'Back to awards' : 'Back to milestones';
  return returnTo ?? {label, back: () => onChange({})};
}

function changeProject(onChange: Props['onChange']) {
  return {label: 'Back to projects', back: () => onChange({cards: []})};
}

// Keep an AND intact for rendering, even when its last selected branch owns Back.
export function activeChoice(props: Props, path = ''): Props & {stepBack?: StepBack; project?: Card} {
  const {prompt, draft} = props;
  const options = prompt.options ?? [];
  const index = draft.index;
  if (prompt.type === 'or' && index !== undefined && options[index]) {
    const next = path + '/' + index;
    const choice = activeChoice(branch(props, options[index], index), next);
    return choice.stepBack ? choice : {...choice, stepBack: {...cancelChoice(props), path: next}};
  }
  if (prompt.type === 'and') {
    for (let i = options.length - 1; i >= 0; i--) {
      const {stepBack} = activeChoice(branch(props, options[i], i), path + '/' + i);
      if (stepBack) return {...props, stepBack};
    }
  }
  if (prompt.type === 'projectCard' && draft.cards?.length) {
    const project = selectedProject(prompt, draft);
    if (project) return {...props, project, stepBack: {...changeProject(props.onChange), path: path + '/' + project.name}};
  }
  return props;
}

export function MoveActions({inline, action, payments = [], sheet, busy, paused, clearance, children, decision, label, onHeight, onPress, staged = false}: {
  inline?: boolean; action?: object; payments?: Quote[]; sheet?: boolean;
  busy: Off; paused?: Off; clearance: number; children?: React.ReactNode; decision?: Decision;
  label?: string; onHeight?: (height: number) => void; onPress: () => void; staged?: boolean;
}) {
  const disabled = !!decision && !decision.response || paused;
  const empty = !staged && label === undefined && !React.Children.toArray(children).length;
  const inactive = sheet || !label || busy || disabled;
  const response = payments.length ? JSON.stringify(decision?.response) : undefined;
  const {height, fontScale} = useWindowDimensions();
  const compact = fontScale > 2 && payments.length > 0;
  const missing = decision && 'needs' in decision ? 'Choose ' + decision.needs : undefined;
  const title = missing ?? label;
  const short = missing && height / fontScale < 250 ? 'Choose' :
    compact && title?.match(/^(Continue|Build|Play) /)?.[1];
  const confirmation = React.useMemo(() => ({action}), [action, response]);
  const submit = useTurnPress((event, began) => {
    if (pressGuard.accept(pressTime(event), event.nativeEvent, began)) onPress();
  }, confirmation, inactive);
  const content = <>
    {children}
    {payments.map((row, i) => <CashSummary key={i} {...row} number={payments.length > 1 ? i + 1 : undefined} />)}
    {title && <Button move testID={staged ? decision ? 'stage.next' : 'stage.confirm' : 'turn.submit'}
      label={short || title} accessibilityLabel={title} busy={!!busy && !paused} disabled={disabled}
      {...submit} />}
  </>;
  if (inline) return <View testID="turn.actions" onTouchStart={keepTouch} style={s.controls}>{content}</View>;
  return (
    <ScrollView onTouchStart={keepTouch} testID={staged ? 'stage.actions' : 'turn.actions'} scrollsToTop={false}
      keyboardShouldPersistTaps="handled" onLayout={e => onHeight?.(e.nativeEvent.layout.height)}
      style={[s.actions, {marginBottom: clearance}]}
      contentContainerStyle={empty ? {...s.controls, paddingTop: 0} : s.controls}>
      {content}
    </ScrollView>
  );
}

type PaymentProps = Props & {hideBack?: boolean; cancel?: () => void; card?: Card; covers?: boolean};

export function usePaymentOverflow(list: boolean | number, padding: number, inset = 0, page?: string, picker?: Prompt, space?: number) {
  const bounds = React.useMemo(() => ({height: 0, content: 0, offset: 0}), [list]);
  const [edge, setEdge] = React.useState(0);
  const [beside, setBeside] = React.useState(false);
  const saved = React.useMemo<{content?: number}>(() => ({}), [bounds, picker]);

  // A staged picker and its payment share the viewport but can deliver events after Back.
  const visit = React.useMemo(() => ({live: false, space: 0}), [bounds, page, picker]);
  React.useLayoutEffect(() => {
    visit.live = true;
    return () => {visit.live = false;};
  }, [visit]);
  React.useLayoutEffect(() => setEdge(0), [bounds]);

  // The mounted list can still report the payment height when Back first restores the picker.
  React.useLayoutEffect(() => {
    visit.space = space ?? 0;
    if (space !== undefined) update('content', saved.content ?? bounds.content);
  }, [visit, picker, space]);
  function update(field: keyof typeof bounds, value: number) {
    if (!visit.live) return false;
    bounds[field] = value;
    setEdge(bounds.content - padding > bounds.height + Math.max(0, bounds.offset) ? bounds.height : 0);

    if (space !== undefined) {
      if (field === 'content') saved.content = value;
      setBeside(visit.space > 0 && bounds.content - padding - bounds.height - bounds.offset + layout.gutter <= visit.space);
    }
    return true;
  }
  return {
    layout: (height: number) => update('height', height),
    content: (_: number, height: number) => update('content', height),
    scroll: (y: number) => update('offset', y),
    cue: (testID: string) => edge > inset && <View testID={testID} aria-hidden accessible={false} pointerEvents="none"
      style={{position: 'absolute', top: edge - inset - layout.gutter, right: space && beside ? layout.gutter : 0}}>
      <Ionicons name="chevron-down" size={layout.gutter} color={c.cyan} allowFontScaling={false} />
    </View>,
  };
}

export function questionTitle(prompt: Prompt, view: PlayerView) {
  const offered = isDirectorOffer(prompt) && directorPreview(prompt, view).discarded && prompt.cards?.[0];
  if (offered) return 'Choose how to discard ' + offered.name;
  return amountOnly(prompt, view) ? cardName(prompt.sourceCard || 'Payment') : promptTitle(prompt, view);
}

export function amountOnly(prompt: Prompt, view: PlayerView) {
  return prompt.type === 'payment' && promptTitle(prompt, view) === `Pay ${prompt.amount ?? 0} M€`;
}

type Quote = Pick<Props, 'view' | 'prompt' | 'draft'>;

export function paymentRows({view, prompt, draft}: Quote): Quote[] {
  const {index} = draft;
  if (prompt.type === 'or' && index !== undefined && prompt.options?.[index]) {
    return paymentRows({view, prompt: prompt.options[index], draft: child(draft, index)});
  }
  if (prompt.type === 'and') {
    return prompt.options?.flatMap((part, i) => paymentRows({view, prompt: part, draft: child(draft, i)})) ?? [];
  }
  return prompt.type === 'payment' || (prompt.type === 'projectCard' && selectedProject(prompt, draft))
    ? [{view, prompt, draft}] : [];
}

function money(value: number, scale: number) {
  return value + (scale > 1 ? '\u00a0' : ' ') + 'M€';
}

function resourceTotal({methods, payment, cost}: ReturnType<typeof paymentFor>, fontScale: number) {
  const names = methods.filter(({key}) => payment[key] > 0).map(({label}) => label.toLowerCase());
  if (!names.length) return null;
  const source = names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names.at(-1) : names[0];
  const amount = money(cost - payment.megacredits, fontScale);
  return <Text style={s.link} accessibilityLabel={amount + ' from resources'}>{amount} from {source}</Text>;
}

export function CashSummary({view, prompt, draft, number}: Quote & {number?: number}) {
  const plan = paymentPlan(view, prompt, draft, selectedProject(prompt, draft));
  const {methods, payment, short, cost} = plan;
  const cash = payment.megacredits;
  const balance = view.thisPlayer.megacredits;
  const {width, fontScale} = useWindowDimensions();
  const tall = width - 2 * layout.gutter < 230 * fontScale;
  return (
    <View style={{gap: 3}} accessibilityLiveRegion="polite">
      {number && <Text style={type.strong}>{number} · {questionTitle(prompt, view)}</Text>}
      {!!short ? <Text style={s.warning}>
        {short > 0 ? `Add ${money(short, fontScale)} to pay.` : `You will overpay by ${money(-short, fontScale)}.`}
      </Text> : !!methods.length && !tall && resourceTotal(plan, fontScale)}
      <View accessible style={tall ? undefined : s.balance}
        accessibilityLabel={`From your balance · ${cash} of ${balance} M€`}
        accessibilityHint={prompt.type === 'payment' ? 'Price ' + credits(cost) : undefined}
        accessibilityValue={{text: `${balance - cash} M€ left`}}
      >
        <View style={s.row}>
          <GameIcon name="megacredits" size={20} color={c.gold} />
          <Text style={type.head}>Pay {money(cash, fontScale)}</Text>
        </View>
        <Text style={[type.head, {color: c.mint}]}>{money(balance - cash, fontScale)} left</Text>
      </View>
    </View>
  );
}

function Split({label, checked, testID, disabled, select, editing}: {
  editing: ReturnType<typeof usePressVisit>;
  label: string; checked: boolean; testID: string; disabled?: Off; select: () => void;
}) {
  const visit = React.useMemo(() => ({label, editing}), [label, editing]);
  const press = useTurnPress(event => {
    pressGuard.record(pressTime(event));
    select();
  }, visit, disabled);
  return (
    <Control accessibilityRole="radio" accessibilityState={{checked}} accessibilityLabel={label}
      testID={testID} disabled={disabled} {...press} style={[s.paymentRow, {paddingVertical: layout.small}]}>
      <Text style={[s.name, s.grow]}>{label}</Text>
      <Ionicons accessible={false} name={checked ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={c.mint} />
    </Control>
  );
}

export function offerDetails(view: PlayerView, prompt: Prompt, card: Card | undefined, projects: ReturnType<typeof useProjectAdvice>) {
  const project = isProjectPicker(prompt);
  const advice = card && project ? projects?.get(card) : undefined;
  const codes = card && project ? offerWarnings(view, card, projects) : card?.warnings;
  return {advice, warnings: codes?.length ? <Warnings codes={codes} /> : undefined};
}

export function Payment({view, prompt, draft, onChange, card, covers, returnTo, hideBack, cancel, disabled: locked}: PaymentProps) {
  const change = returnTo ?? changeProject(onChange);
  const [open, setOpen] = useSheet(card?.name);
  const {advice, warnings: safeguards} = offerDetails(view, prompt, card, useProjectAdvice());
  const trigger = useDetailFocus(open);
  const cover = React.useContext(CurrentCover);
  // The row that was just picked is out of reach under this panel, so focus starts here.
  const focused = React.useRef(false);
  React.useEffect(() => {
    if (!covers || focused.current) return;
    return moveFocus(() => {
      if (cover?.covered) return;
      focused.current = true;
      focusOn(trigger.current);
    });
  }, [covers, trigger, cover]);
  const plan = paymentPlan(view, prompt, draft, card);
  const {methods, payment, short, cost, splits, selected} = plan;
  const name = card && cardName(card.name);
  const cardLabel = name && name + ' · Pay ' + cost + ' M€';
  const price = card && cardPrice(card, card.calculatedCost);
  const printed = price?.quote === cost ? price.printed : undefined;
  const reduced = printed !== undefined && printed > cost;
  const savings = reduced && validAdjustments(card?.savings, printed - cost) ? card?.savings : undefined;
  const discount = savings?.map(row => row.name + ' −' + row.amount).join(' · ');
  const rebates = price?.quote === cost ? knownAdjustments(card?.rebates) : undefined;
  const effect = card && Object.hasOwn(standardDescriptions, card.name) && standardDescriptions[card.name];
  const balance = view.thisPlayer.megacredits;
  const reserves = card?.reserveUnits ?? prompt.reserveUnits;
  const reserved = reserves?.megacredits ?? 0;
  const available = Math.max(0, balance - reserved);
  const openValue = short + payment.megacredits;
  const {width, fontScale} = useWindowDimensions();
  const custom = !splits.length || !selected;
  const edited = React.useRef<keyof typeof payment>(undefined);
  const covered = useCovered();
  const amounts = JSON.stringify(payment);
  const quote = React.useMemo(() => ({draft, amounts}), [draft, amounts]);
  const editing = usePressVisit(quote, open || locked);

  // Live regions are Android only. Let VoiceOver finish speaking and coalesce rapid edits.
  React.useEffect(() => {
    const key = edited.current;
    if (!key) return;
    const method = methods.find(item => item.key === key);
    if (!method || covered || open || Platform.OS !== 'ios') {
      edited.current = undefined;
      return;
    }
    const n = payment[key];
    const cash = payment.megacredits;
    const message = `${n} ${method.label} worth ${credits(n * method.rate)}, ${method.max - n} usable units left. ` +
      `Pay ${credits(cash)}, ${credits(balance - cash)} left.` +
      (short > 0 ? ` Add ${credits(short)}.` : short < 0 ? ` Overpaying by ${credits(-short)}.` : '');
    const timer = setTimeout(() => {
      edited.current = undefined;
      if (cover?.covered) return;
      AccessibilityInfo.announceForAccessibilityWithOptions?.(message, {queue: true});
    }, 350);
    return () => clearTimeout(timer);
  }, [draft.counts, view, prompt, card, covered, cover, open]);

  // Block a quick confirmation without capturing the next tap on this counter.
  function edit(key: keyof typeof payment, count: number, event: GestureResponderEvent) {
    if (!editing.live) return;
    pressGuard.record(pressTime(event));
    edited.current = key;
    onChange({...draft, split: undefined, counts: {...payment, [key]: count}});
  }
  if (!card && !methods.length && !reserved && cost <= available) return null;
  return (
    <View style={{gap: layout.small}}>
      <View style={s.card}>
        {card && (
          <Control ref={trigger} accessibilityRole="button" testID="payment.details"
            accessibilityLabel={cardLabel} accessibilityHint="View card details" onPress={guardNextPress(() => setOpen(true), editing)}
            accessibilityValue={reduced ? {text: `Was ${credits(printed)}, ${credits(printed - cost)} off` +
              (discount ? ', ' + discount : '')} : undefined}
            style={[s.paymentRow, {paddingVertical: 5}]}>
            <Coin amount={cost} reduced={reduced} width={Math.min(48, 32 * fontScale)} />
            <View style={s.grow}>
              <Text style={type.heading}>{name}</Text>
              {reduced && <Text style={type.small}>{discount || money(printed - cost, fontScale) + ' off'}</Text>}
            </View>
            <Ionicons name="information-circle-outline" allowFontScaling={false} size={20} color={c.mint} />
          </Control>
        )}
        {!card && cost > available && <Text style={s.name}>Cost {money(cost, fontScale)}</Text>}
        {advice?.consequence?.kind === 'warning' && <Consequence result={advice.consequence} />}
        {safeguards}
        {!!effect && <Text style={s.body}>{effect}</Text>}
        {reserved > 0 && <Text style={type.small} accessibilityLabel={`${available} of ${credits(balance)} available`}>
          {money(available, fontScale)} available
        </Text>}
        {!!splits.length && <View onTouchStart={keepTouch}>
          {splits.map((split, i) => {
            const parts = methods.filter(({key}) => split[key]).map(({key, label}) => split[key] + ' ' + label.toLowerCase());
            if (split.megacredits) parts.push(money(split.megacredits, fontScale));
            const extra = methods.reduce((sum, {key, rate}) => sum + split[key] * rate, 0) - cost;
            const label = parts.join(' + ') + (extra > 0 ? ' · Overpay ' + money(extra, fontScale) : '');
            return <Split editing={editing} key={i} label={label} checked={split === selected} testID={'payment.split.' + i}
              disabled={open || locked} select={() => onChange({...draft, counts: undefined, split})} />;
          })}
          <Split editing={editing} label="Custom" checked={custom} testID="payment.custom" disabled={open || locked}
            select={() => onChange({...draft, split: undefined, counts: payment})} />
        </View>}
        {custom && !!methods.length && <View style={{gap: layout.small}}>
          {methods.map(method => (
            <Counter visit={editing} key={method.key} resource={method.key} method={method} disabled={open || locked}
              reserved={reserves && Object.hasOwn(reserves, method.key) ? reserves[method.key as Unit] : 0}
              label={`${method.label} · ${method.rate} M€ each · ${method.max} available`}
              count={payment[method.key]} min={0} max={openValue > 0 ? method.max : payment[method.key]}
              onChange={(n, event) => edit(method.key, n, event)} />
          ))}
        </View>}
        {!!methods.length && !short && width - 2 * layout.gutter < 230 * fontScale && resourceTotal(plan, fontScale)}
        {rebates?.map(({name, amount}) => (
          <View key={name} style={[s.row, {gap: 4}]} accessible
            accessibilityLabel={name + ' returns ' + credits(amount) + ' after payment'}>
            <Ionicons name="return-down-back" size={size.head} color={c.gold} allowFontScaling={false} />
            <Text style={[s.body, {flexShrink: 1, color: c.gold}]}>{name} +{amount} M€ after payment</Text>
          </View>
        ))}
      </View>
      {card && !hideBack && <View style={s.changes}>
        <Revision label={change.label} testID="payment.change" disabled={locked} visit={editing} onPress={change.back} />
        {cancel && <Revision label="Cancel move" testID="payment.cancel" disabled={locked} visit={editing} onPress={cancel} />}
      </View>}
      {open && card && <CardDetails card={card}
        advice={advice} warnings={safeguards} onClose={() => setOpen(false)} />}
    </View>
  );
}

function optionLabel(option: Prompt, view: PlayerView) {
  const title = promptTitle(option, view) || option.buttonLabel;
  return option.goal ? `${title} · ${option.goal.cost} M€` : fundingTitle(turnOptions(view), option, title);
}

function turnDetail(view: PlayerView, option: Prompt, action: TurnAction, canSelect: boolean):
  {title?: string; value: string; select?: string; available?: number} | undefined {
  const {cards, options} = option;
  const player = view.thisPlayer;
  switch (action) {
    case 'project': {
      if (!completeOffer(cards) || !completeOffer(view.cardsInHand) || option !== turnOptions(view)?.find(isProjectPicker)) return;
      let playable = 0;
      for (const card of cards) {
        const check = projectCheck(view, card.name);
        if (!check) return;
        if (check.playable) playable++;
      }
      return {title: 'Play project', available: playable, value: playable + ' playable'};
    }
    case 'standard': {
      if (!completeOffer(cards)) return;
      const enabled = cards.filter(card => !card.isDisabled).length;

      // The picker disables enabled offers with missing or invalid quotes.
      if (offeredCards(option).filter(card => !card.isDisabled).length !== enabled) return;
      return {available: enabled, value: enabled + ' available'};
    }
    case 'activate': {
      if (option.selectBlueCardAction !== true || !completeOffer(cards) || !usedActions(view)) return;
      const ready = cards.filter(card => !card.isDisabled && !spentAction(view, option, card.name));
      const name = ready[0]?.name;
      const select = canSelect && !option.optional && option.min === 1 && option.max === 1 && ready.length === 1 &&
        player.tableau?.filter(card => card.name === name).length === 1 ? name : undefined;
      return {title: select ? 'Use ' + select : 'Use card action', select, available: ready.length,
        value: ready.length + (ready.length === 1 ? ' action' : ' actions')};
    }
    case 'fund': {
      const cost = sharedGoalCost(turnOptions(view), 'Fund');
      if (cost !== undefined && options?.every(Boolean)) return {title: 'Fund an award', value: cost + ' M€'};
      return;
    }
    case 'claim': {
      if (!options?.length || !options.every(item => item?.type === 'option' && typeof item.title === 'string' &&
        item.title.trim() && item.goal?.action === 'Claim' && Number.isSafeInteger(item.goal.cost) && item.goal.cost >= 0)) return;
      if (new Set(options.map(item => item.title)).size !== options.length) return;
      return {title: 'Claim milestone', value: options.length + ' available'};
    }
    case 'plants': {
      if (!option.spaces?.length) return;
      const spend = Number(/^Convert ([1-9]\d*) plants into greenery$/.exec(messageText(option.title, view))?.[1]);
      if (Number.isSafeInteger(spend) && Number.isSafeInteger(player.plants) && player.plants >= spend) {
        return {title: 'Place greenery', value: `Use ${spend} of ${player.plants} plants`};
      }
      return;
    }
    case 'heat':
      if (Number.isSafeInteger(player.heat) && player.heat >= 8) {
        const raise = view.game.temperature < limits.temperature && !option.warnings?.includes('maxtemp');
        return {title: raise ? 'Raise temperature' : 'Convert heat', value: `Use 8 of ${player.heat} heat`};
      }
      return;
    case 'sell':
      if (option.buttonLabel === 'Sell' && cards?.length) return {value: '1 M€ each'};
  }
}

export function ChosenAction({option, view, onChange, onTitle, label = 'Cancel', disabled, pickerHeading}: {
  onTitle?: (top: number) => void; label?: string; disabled?: Off; option: Prompt; view: PlayerView; onChange: () => void; pickerHeading?: Props['pickerHeading'];
}) {
  const visit = usePressVisit(option, disabled);
  const title = optionLabel(option, view);
  const priceOnly = amountOnly(option, view);
  const spoken = priceOnly && option.sourceCard ? cardName(option.sourceCard) + ', ' + title : title;
  const visible = option.goal || priceOnly ? questionTitle(option, view) :
    option.type === 'or' && title === `Fund an award (${sharedGoalCost(turnOptions(view), 'Fund')} M€)` ? 'Fund an award' : title;
  const placing = option.type === 'space';
  const context = pickerHeading && view.waitingFor ? promptTitle(view.waitingFor, view) + '. ' : '';
  return (
    <Revision visit={visit} ref={pickerHeading} label={label} accessibilityLabel={context + spoken + ', ' + label} testID="choice.change" style={[s.choice, placing && s.placing]} disabled={disabled} onPress={onChange}>
      <Text onLayout={onTitle && placing ? (e => onTitle(e.nativeEvent.layout.y)) : undefined} style={[s.grow, placing ? type.heading : s.name]}>{visible}</Text>
    </Revision>
  );
}

export default function PlayForm(props: Props) {
  const {prompt, view, draft, onChange} = props;
  const advice = useProjectAdvice();

  // Long action names outgrow paired tiles between XXXL and the first iOS accessibility size.
  const scale = React.useContext(PhoneScale);
  const {height, fontScale} = useWindowDimensions();
  const singleColumn = fontScale > 1.5;
  const tile = [s.tile, height < 700 && s.shortTile];
  const selected = draft.cards ?? [];
  const options = prompt.options ?? [];

  // Most turns play a card, so the turn menu draws that list out of sight. Leaving the list starts a new one.
  const picker = prompt === view.waitingFor && turnOptions(view)?.length ? options.findIndex(option => isProjectPicker(option) && !hasMissingCards(option)) : -1;
  // An open list keeps the order it opened with.
  const byType = !!props.handByType;
  const [opened, setOpened] = useState({index: draft.index, count: 0, byType});
  if (opened.index !== draft.index || opened.byType !== byType && draft.index !== picker) {
    setOpened({index: draft.index, count: opened.count + Number(opened.index === picker), byType});
  }
  const picking = picker >= 0 && draft.index === picker;
  const projects = picker >= 0 && <View collapsable={false} testID={picking ? undefined : 'choice.ready'} aria-hidden={!picking || undefined}
    style={!picking && {display: 'none'}}>
    <Activity key={opened.count + '/' + opened.byType} mode={picking ? 'visible' : 'hidden'}>{subform(picker)}</Activity>
  </View>;
  function subform(index: number) {
    return (
      <PlayForm
        {...branch(props, options[index], index)}
        paired={pairedAmount(prompt, draft)}
        onCardSpace={props.onCardSpace}
        partRefs={props.partRefs}
        scroll={props.scroll}
        pinned={props.pinned && prompt.type === 'or'}
        handByType={props.handByType}
        disabled={props.disabled}
        placement={props.placement}
      />
    );
  }
  function content() {
    switch (prompt.type) {
      case 'or': {
        const index = draft.index;
        const cancel = cancelChoice(props);
        if (index !== undefined && options[index]) {
          const loss = !props.pinned && lossPreview(options[index], view);
          return (
            <>
              {!props.choicePinned && (
                <ChosenAction pickerHeading={props.pickerHeading} option={options[index]} view={view} onTitle={props.placement?.onTitle}
                  disabled={props.disabled} onChange={cancel.back} label={cancel.label} />
              )}
              {!!loss && <Text style={s.link}>{loss}</Text>}
              {!!storedChange(options[index], view) && <Text style={s.link}>{storedChange(options[index], view)}</Text>}
              {options[index].goal && <Text style={s.body}>{goalDescription(options[index], view)}</Text>}
              {!picking && subform(index)}
            </>
          );
        }
        const menu = prompt === view.waitingFor && !!turnOptions(view)?.length;
        const current = menu && advice && hasActiveTurn(view);
        const ordered = orderedChoices(prompt, view.color).map(choice => {
          const {option, index, action} = choice;
          const missingChoice = menu && (hasMissingCards(option) ||
            (option.type === 'or' && !option.options?.some(Boolean)));
          const detail = current && action && !missingChoice ?
            turnDetail(view, option, action, !prompt.optional && !draft.children?.[index]) : undefined;
          return {...choice, missingChoice, detail};
        });
        const choices = ordered.filter(({detail, option, index, action}) => detail?.available !== 0 || prompt.optional || option.optional ||
          !singleCardChoice(option) || draft.children?.[index] || ordered.length !== options.length ||
          ordered.some(other => other.action === action && other.index !== index));
        const rows = choices.map(({option, index, action, finish, ownLoss, missingChoice, detail}, position) => {
          const end = action === 'end';
          const endDetail = end ? 'Act again later' : undefined;
          const endScope = end ? 'Ends this turn only.' : undefined;
          if (menu && action) {
            const pass = action === 'pass';
            const {icon, color} = turnSymbols[action];
            const title = detail?.title ?? optionLabel(option, view);
            const value = endScope ?? detail?.value;
            const select = detail?.select;
            const symbol = <GameIcon name={icon} color={missingChoice ? c.muted : color} size={pass ? 19 : 21} />;
            return (
              <Control key={index} testID={`option.${index}`} accessibilityRole="button" accessibilityLabel={title}
                disabled={missingChoice}
                accessibilityValue={value ? {text: value} : undefined}
                style={pass ? s.turnPass : [tile, singleColumn && s.stackedTile, {backgroundColor: c.panel}]}
                onPress={guardNextPress(() => {
                  const next = {...draft, index};
                  onChange(select ? withChild(next, index, {cards: [select]}) : next);
                })}>
                {pass ? !singleColumn && symbol : <View style={[s.tileTop, missingChoice && Object.hasOwn(boardArt, icon) && s.dimIcon]}>
                  {symbol}
                  {!!value && <Text style={[s.tileValue, {color}]}>{endDetail ?? value}</Text>}
                </View>}
                <Text style={[s.name, singleColumn && {lineHeight: 18}, pass && s.passTitle, missingChoice && s.unavailable]}>{title}</Text>
                {pass && !singleColumn && <Ionicons name="chevron-forward" size={16} color={color} />}
              </Control>
            );
          }
          const group = finish && !choices[position - 1]?.finish ? 'Finish playing'
            : ownLoss && !choices[position - 1]?.ownLoss && playerByColor(view.players, view.color) ? 'Your resources' : undefined;
          const symbol = action && turnSymbols[action];
          const consequence = endScope ?? storedChange(option, view);
          const loss = lossPreview(option, view);
          return (
            <React.Fragment key={index}>
              {!!group && <Text accessibilityRole="header" style={s.group}>{group}</Text>}
              <Control
                accessibilityRole="button"
                testID={`option.${index}`}
                disabled={missingChoice}
                accessibilityLabel={[optionLabel(option, view), goalDescription(option, view), consequence].filter(Boolean).join('. ')}
                accessibilityHint={loss}
                onPress={guardNextPress(() => onChange({...draft, index}))}
                style={[s.choice, symbol && s.action, action === 'pass' && s.pass]}
              >
                {symbol && (
                  <View accessible={false} style={s.symbol}>
                    <GameIcon name={symbol.icon} size={21} color={symbol.color} />
                  </View>
                )}
                <View style={[s.grow, {gap: 4}]}>
                  <Text style={[s.name, action === 'pass' && {color: c.warning}, missingChoice && s.unavailable]}>{optionLabel(option, view)}</Text>
                  {!!consequence && <Text style={type.small}>{endDetail ?? consequence}</Text>}
                  {!!loss && <Text style={option.loss?.target === view.color ? s.warning : s.link}>
                    {loss}
                  </Text>}
                  {option.goal && <Text style={s.body}>{goalDescription(option, view)}</Text>}
                </View>
                <Ionicons name="chevron-forward" size={20} color={missingChoice ? c.muted : symbol?.color ?? c.mint} />
              </Control>
            </React.Fragment>
          );
        });
        if (!menu) return rows;
        const lines = [];
        for (let i = 0; i < rows.length; i++) {
          const {action, index} = choices[i];
          if (!action || action === 'pass') {
            lines.push(rows[i]);
            continue;
          }
          const next = choices[i + 1]?.action;
          const paired = !singleColumn && next && next !== 'pass';
          const centered = !singleColumn && !paired && action === 'end';
          lines.push(<View key={'row.' + index} style={[s.tileRow, centered && {width: '50%', alignSelf: 'center', paddingHorizontal: layout.gap * scale / 4}]}>
            {rows[i]}
            {paired ? rows[i + 1] : !singleColumn && !centered && <View style={tile} />}
          </View>);
          if (paired) i++;
        }
        const notices = ordered.flatMap(choice => choices.includes(choice) ? [] : unavailableWarnings(choice.option, view, advice));
        return <View style={{gap: layout.gap}}>
          {lines}
          {notices.map((notice, i) => <Text key={i} accessibilityRole="alert" accessibilityLabel={notice} style={s.warning}>{notice}</Text>)}
        </View>;
      }
      case 'and':
        return options.map((option, index) => (
          <View key={index} style={s.stack} collapsable={false}
            ref={node => { if (node) props.partRefs?.set(index, node); else props.partRefs?.delete(index); }}>
            <Text accessibilityRole="header" style={s.name}>{index + 1} · {questionTitle(option, view)}</Text>
            {subform(index)}
          </View>
        ));
      case 'card':
      case 'projectCard': {
        const max = prompt.max ?? 1;
        const project = prompt.type === 'projectCard';
        const offered = offeredCards(prompt);
        const cards = isStandardPicker(prompt) ? orderStandardProjects(offered) : offered;
        const chosen = cards.find(c => c.name === selected[0] && !c.isDisabled);
        if (isDirectorOffer(prompt)) {
          const card = cards[0];
          const offer = directorPreview(prompt, view);
          const summary = [offer.balance, storedChange(prompt, view)].filter(Boolean).join(' · ');
          return (
            <>
              <CardRows rows={[{card}]} />
              <Warnings codes={card.warnings?.filter(code => code !== 'preludeFizzle')} />
              {!!offer.warning && <Text accessibilityRole="alert" style={s.warning}>{offer.warning}</Text>}
              {(card.isDisabled ? [1, 0] : [0, 1]).map(i => {
                const label = i ? 'Discard Prelude' : offer.paidLabel;
                const checked = draft.cards !== undefined && (i ? !selected.length : selected.includes(card.name));
                return (
                  <Control key={label} accessibilityRole="radio" accessibilityState={{checked}}
                    accessibilityLabel={i ? label : [label, offer.outcome, offer.placement, summary].filter(Boolean).join(' ')}
                    testID={i ? 'director.discard' : 'select.' + card.name} disabled={!i && card.isDisabled}
                    onPress={guardNextPress(() => onChange({cards: i ? [] : [card.name]}))}
                    style={[s.choice, {minHeight: layout.tap, paddingVertical: layout.small}]}>
                    <View style={s.grow}>
                      <Text style={[s.name, !i && card.isDisabled && {color: c.muted}]}>{label}</Text>
                      {i === 0 && !!offer.outcome && <Text style={offer.discarded ? s.warning : type.small}>{offer.outcome}</Text>}
                      {i === 0 && !!offer.placement && <Text style={type.small}>{offer.placement}</Text>}
                      {i === 0 && !!summary && <Text style={type.small}>{summary}</Text>}
                    </View>
                    <Ionicons accessible={false} name={checked ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={c.mint} />
                  </Control>
                );
              })}
            </>
          );
        }
        return (
          <>
            {prompt.title === 'Sell patents' && prompt.buttonLabel === 'Sell' && (
              <Text style={s.body}>Discard cards for 1 M€ each.</Text>
            )}
            {prompt.purchaseCost !== undefined && max > 0 && (
              <Text style={s.body}>
                {prompt.purchaseCost} M€ each
              </Text>
            )}
            {!props.opening && !project && max > 1 && (
              <Text style={s.link}>
                {selected.length} of {max} selected
                {prompt.min && prompt.min > 1 && prompt.min < max ? ' · Minimum ' + prompt.min : ''}
                {selected.length === max && max < cards.length ? ' · Deselect one to change' : ''}
              </Text>
            )}
            <CardList view={view} cards={cards} mode="picker" pinned={props.pinned} onCardSpace={props.onCardSpace} scroll={props.scroll}
              openingPrice={props.openingPrice} prompt={prompt} selected={selected} handByType={props.handByType}
              onChange={(cards) => onChange({cards})} warnings={codes => <Warnings codes={codes} />}
              payment={project && chosen && !props.pinned ? <Payment {...props} card={chosen} /> : null} />
          </>
        );
      }
      case 'payment':
        return props.pinned ? null : <>
          {!!prompt.sourceCard && !amountOnly(prompt, view) && <Text style={s.link}>{cardName(prompt.sourceCard)}</Text>}
          <Payment {...props} />
        </>;
      case 'option':
        return null;
      case 'amount':
        return (
          <Counter
            min={prompt.min ?? 0}
            max={prompt.max ?? 0}
            count={amount(prompt, draft)}
            label={`Amount · ${prompt.min}–${prompt.max}`}
            onChange={(n) => onChange({amount: n})}
          />
        );
      case 'player':
      case 'resource': {
        const delta = stockDelta(prompt, props.paired);
        const values = prompt.type === 'player' ? playerTargets(prompt) : prompt.include ?? [];
        return [...values].sort((a, b) => Number(a === view.color) - Number(b === view.color)).map(value => {
          const label = prompt.type === 'player'
            ? playerLabel(view, value)
            : resources[value as Unit]?.label ?? value;
          const stock = view.thisPlayer?.[value as Unit];
          const change = delta === undefined || stock === undefined ? undefined : 'Stock ' + stock + ' → ' + (stock + delta);
          return (
            <React.Fragment key={value}>
              {value === view.color && playerByColor(view.players, value) && <Text style={s.group}>Yourself</Text>}
              <Control
                key={value}
                accessibilityRole="radio"
                accessibilityLabel={change ? label + ', ' + change : label}
                aria-checked={draft.value === value}
                onPress={guardNextPress(() => onChange({value}))}
                style={s.choice}
              >
                <Text style={[s.name, s.grow]}>{label}</Text>
                {change && <Text style={s.link}>{change}</Text>}
                {draft.value === value && <Ionicons accessible={false} name="checkmark" size={20} color={c.mint} />}
              </Control>
            </React.Fragment>
          );
        });
      }
      case 'resources':
      case 'productionToLose': {
        const total = Object.values(draft.counts ?? {}).reduce((a, b) => a + b, 0);
        return (
          <>
            <Text style={s.link}>
              {total} of {target(prompt)} selected
            </Text>
            {units.map((key) => {
              const count = draft.counts?.[key] ?? 0;
              const available = prompt.payProduction ? productionLimit(prompt, key) : target(prompt);
              const production = prompt.payProduction?.units[key];
              const before = view.thisPlayer[key];
              const change = production !== undefined
                ? 'Production ' + signed(production) + ' → ' + signed(production - count)
                : stockDelta(prompt) !== undefined ? 'Stock ' + before + ' → ' + (before + count) : '';
              return (
                <Counter
                  key={key}
                  resource={key}
                  production={production !== undefined}
                  label={resources[key].label + (change ? '\n' + change : '')}
                  count={count}
                  min={0}
                  max={Math.min(target(prompt) - total + count, available)}
                  onChange={(n) => onChange({counts: {...draft.counts, [key]: n}})}
                />
              );
            })}
          </>
        );
      }
      case 'space': {
        const placement = props.placement?.prompt === prompt ? props.placement : undefined;
        return (
          <PlayMap
            view={view}
            allowed={prompt.spaces}
            selected={draft.value}
            pinned={props.pinned || !!props.placement}
            printedOnly={props.placement && withholdsBonus(view) ? id => {
              const selection = placementSelection(view, prompt, {value: id});
              return !!selection?.preview && selection.unpaid;
            } : undefined}
            contributors={placement?.active ? placement.selection?.preview?.contributors : undefined}
            viewport={placement?.selection && props.scroll ?
              {ref: props.scroll.ref, height: placement.room, anchor: props.scroll.anchor} : undefined}
            onPick={value => {
              const answer = draft.value === value ? draft : {value};
              props.placement?.focus(answer);
              if (answer !== draft) onChange(answer);
            }}
          />
        );
      }
      default:
        return <Text style={s.warning}>This choice requires a newer version of the app.</Text>;
    }
  }
  return (
    <View style={s.stack}>
      {!!prompt.warning && <Text style={s.warning}>{cardName(messageText(prompt.warning, view))}</Text>}
      <Warnings codes={prompt.warnings} />
      {content()}
      {projects}
    </View>
  );
}

const s = StyleSheet.create({
  actions: {flexGrow: 0, maxHeight: '50%'},
  controls: {paddingHorizontal: layout.gutter, paddingTop: 4, gap: layout.gap},
  grow: {flex: 1},
  row: {flexDirection: 'row', alignItems: 'center', gap: 9},
  changes: {flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 5},
  stack: {gap: 10},
  paymentRow: {...styles.controlRow, paddingHorizontal: 0},
  card: {
    gap: layout.small,
    backgroundColor: c.panel,
    borderRadius: layout.radius,
    paddingVertical: layout.small,
    paddingHorizontal: 10,
  },
  balance: {flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center',
    columnGap: layout.gap},
  method: {gap: 4},
  methodLine: {flexDirection: 'row', alignItems: 'center'},
  credit: {color: c.mint, textAlign: 'right', fontVariant: ['tabular-nums']},
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: layout.radius,
    paddingVertical: 15,
    paddingHorizontal: 0,
    minHeight: 56,
  },
  placing: {paddingVertical: 0, minHeight: layout.tap},
  unavailable: {color: c.muted},
  tileRow: {flexDirection: 'row', gap: layout.gap},
  stackedTile: {flexDirection: 'column-reverse', paddingVertical: 4},
  tile: {flex: 1, minWidth: layout.tap, minHeight: 70, opacity: 1, borderWidth: 0, borderRadius: layout.radius,
    paddingHorizontal: layout.gap, paddingVertical: 10, justifyContent: 'center', gap: 6},
  shortTile: {minHeight: 60, paddingVertical: layout.gap, gap: 4},
  dimIcon: {opacity: 0.68},
  tileTop: {flexDirection: 'row', gap: layout.gap, alignItems: 'center'},
  tileValue: {...type.small, flexShrink: 1, fontWeight: '600', fontVariant: ['tabular-nums']},
  turnPass: {flexDirection: 'row', alignItems: 'center', gap: 9, minHeight: 48, borderRadius: layout.radius,
    paddingHorizontal: 12, paddingVertical: 8, backgroundColor: c.passSurface},
  passTitle: {flex: 1, color: c.warning},
  action: {paddingVertical: 9, gap: 12},
  symbol: {width: 36, height: 36, alignItems: 'center', justifyContent: 'center'},
  pass: {backgroundColor: c.passSurface, paddingHorizontal: 12},
  group: {...type.label, borderTopColor: c.line, borderTopWidth: 1, paddingTop: 16, marginTop: 6},
  name: type.strong,
  warning: {fontSize: size.small, lineHeight: 20, color: c.warning},
  link: {fontSize: size.body, fontWeight: '600', color: c.mint},
  body: type.body,
  counter: {
    width: layout.tap,
    height: layout.tap,
    alignItems: 'center',
    justifyContent: 'center',
  },
  amount: {
    fontVariant: ['tabular-nums'],
    fontSize: size.head,
    color: c.white,
    fontWeight: '600',
    minWidth: 32,
    textAlign: 'center',
  },
});
