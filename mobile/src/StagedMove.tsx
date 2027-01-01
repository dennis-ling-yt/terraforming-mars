import React, {useState} from 'react';
import {Text, View} from './Phone';
import {ActivityIndicator, Platform, ScrollView, StyleSheet} from 'react-native';
import {directorPreview} from './director';
import {ProductionIcon} from './CardFace';
import {CardRows, choiceCard} from './CardList';
import {ChosenCard, useProjectAdvice, useChosenCard} from './CardRow';
import {child, decide, isDirectorOffer, offeredCards, playerTargets, selectedProject, type Draft} from './decisions';
import {c, layout, resources, type} from './design';
import {scoreName} from './goalRules';
import {cardName, messageText, playerByColor, type Action, type PlayerView, type Prompt, type Units} from './game';
import type {ListHeight} from './Mosaic';
import {needsPreview, queueStep, previousStep, projectedView, revisePlan, type Plan, type Preview, type PreviewRecovery} from './moveFlow';
import PlayForm, {activeChoice, amountOnly, questionTitle, paymentRows, MoveActions, offerDetails, Payment, usePaymentOverflow, usePlacement} from './PlayForm';
import {Covered, useCovered} from './cover';
import {TabScroll} from './TabViewport.tsx';
import {Check, type StepBack, useStepBack} from './navigation';
import {usePressVisit, useTurnPress} from './gameSwipes';
import {describe, noIncome, place, PlacementResult} from './PlayMap';
import {buttonTitle} from './buttonTitle';
import {promptLabel, promptTitle} from './promptWords';
import {guardNextPress} from './turnDraft';
import {isStandardPicker} from './turnGuide';
import {Button, type Off, Revision} from './UI';

type Props = {
  plan: Plan;
  draft: Draft;
  view: PlayerView;
  busy: Off;
  paused: Off;
  sheet?: boolean;
  clearance: number;
  notice?: React.ReactNode;
  recover: (error: unknown) => PreviewRecovery;
  refresh: () => Promise<void>;
  preview: (actions: Action[]) => Promise<Preview>;
  abandonPreview?: React.Ref<() => void>;
  update: (plan?: Plan) => void;
  cancel: () => void;
  submit: (action: Action, title: string) => void;
};

const production = {
  megacredits: 'megacreditProduction', steel: 'steelProduction', titanium: 'titaniumProduction',
  energy: 'energyProduction', plants: 'plantProduction', heat: 'heatProduction',
} as const;

function Changes({before, after}: {before: PlayerView; after: PlayerView}) {
  return <>{(Object.keys(production) as (keyof Units)[]).flatMap(key => {
    const name = key === 'megacredits' ? 'M€' : resources[key].label;
    return ([key, production[key]] as const).map(field => {
      const a = before.thisPlayer[field], b = after.thisPlayer[field];
      return a === b ? null : <View key={field} style={s.line}>
        {key === field ? <Text style={type.body}>{name}</Text> :
          <View accessible accessibilityLabel={name + ' production'} style={s.line}>
            <Text style={type.body}>{b > a ? '+' : ''}{b - a}</Text><ProductionIcon name={key} size={18} />
          </View>}
        <Text style={[type.strong, {color: b < a ? c.warning : c.mint}]}>{a} → {b}</Text>
      </View>;
    });
  })}</>;
}

function paymentSummary(action: Action): string[] {
  if (action.type === 'or') return paymentSummary(action.response as Action);
  if (!action.payment) return [];
  return Object.entries(action.payment).filter(([, value]) => value > 0)
    .map(([key, value]) => value + ' ' + (key === 'megacredits' ? 'M€' : key));
}

function reviewCards(view: PlayerView, prompt: Prompt | undefined, draft: Draft, projects: ReturnType<typeof useProjectAdvice>): React.ReactNode {
  if (!prompt) return;
  if (prompt.type === 'or' && draft.index !== undefined) {
    return reviewCards(view, prompt.options?.[draft.index], child(draft, draft.index), projects);
  }
  if (prompt.type === 'and') return prompt.options?.map((option, i) => (
    <React.Fragment key={i}>{reviewCards(view, option, child(draft, i), projects)}</React.Fragment>
  ));
  if (!draft.cards?.length) return;
  const selected = offeredCards(prompt).filter(card => draft.cards?.includes(card.name));
  if (selected.length) return <CardRows rows={selected.map(card => ({
    ...choiceCard(view, prompt, card),
    ...(!isDirectorOffer(prompt) && offerDetails(view, prompt, card, projects)),
  }))} />;
}

function targetSummary(view: PlayerView, prompt: Prompt | undefined, draft: Draft): string | undefined {
  if (prompt?.type === 'or' && draft.index !== undefined) {
    const option = prompt.options?.[draft.index];
    return option?.type === 'option' ? promptTitle(option, view) : targetSummary(view, option, child(draft, draft.index));
  }
  if (prompt?.type !== 'player') return;
  const loss = prompt.productionLoss;
  if (!loss || !draft.value) return buttonTitle(prompt, draft, view);
  const name = scoreName(view, draft.value);
  return name + ' · −' + loss.amount + ' ' + resources[loss.resource].label.toLowerCase() + ' prod.';
}

// Only an explicit discard instruction makes the selected cards a cost. Other prompts can take cards from a pile.
function cardSummary(view: PlayerView, prompt: Prompt, draft: Draft): string | undefined {
  if (prompt.type === 'or' && draft.index !== undefined && prompt.options?.[draft.index]) {
    return cardSummary(view, prompt.options[draft.index], child(draft, draft.index));
  }
  if (prompt.type === 'and' && prompt.options) {
    const cards = prompt.options.map((part, i) => cardSummary(view, part, child(draft, i)));
    if (cards.some(Boolean)) return prompt.options.map((part, i) => cards[i] ?? buttonTitle(part, child(draft, i), view)).join(' · ');
  }
  if (prompt.type !== 'card' || !draft.cards?.length) return;
  const title = promptTitle(prompt, view);
  const names = draft.cards.join(', ');
  return prompt.buttonLabel === 'Discard' || /^Select (?:a |\d+ )?cards? to discard$/i.test(messageText(prompt.title, view))
    ? 'Discard ' + names : title ? title + ' · ' + names : names;
}

/** Finds the prompt and the answer that a draft has reached. */
function reached(view: PlayerView, prompt: Prompt, draft: Draft) {
  return activeChoice({view, prompt, draft, onChange() {}});
}

// Greenery always raises oxygen, so that part belongs to the tile.
const tileOnly = new Set(['Ice Cap Melting', 'Permafrost Extraction', 'Subterranean Reservoir', 'Plantation']);

/** Names a move by the tiles it places. The title stays the card's name when the card does more. */
function placedMove(view: PlayerView, plan: Plan, draft: Draft) {
  const placed = plan.steps.flatMap(({prompt, draft}) => {
    const target = prompt && reached(view, prompt, draft).prompt;
    return target?.type === 'space' ? [target] : [];
  });

  // The ocean at 0°C comes on top of a move, so it never names one by itself.
  const own = placed.filter(prompt => prompt.title !== 'Select space for ocean from temperature increase');
  if (!own.length || !view.waitingFor) return;
  const {prompt} = reached(view, view.waitingFor, draft);
  const only = own.length === 1 && (isStandardPicker(prompt) || prompt.selectBlueCardAction || tileOnly.has(plan.name));
  const oceans = placed.length > 1 && placed.every(prompt => promptLabel(prompt, view) === 'Place ocean');
  return {
    title: only ? questionTitle(own[0], view) : undefined,
    label: oceans ? `Place ${placed.length} oceans` : own.length === 1 ? promptLabel(own[0], view) : undefined,
  };
}

function backLabel(view: PlayerView, prompt: Prompt | undefined, draft: Draft) {
  if (!prompt) return 'Back';
  switch (reached(view, prompt, draft).prompt.type) {
    case 'projectCard':
    case 'payment': return 'Back to payment';
    case 'card': return 'Back to cards';
    case 'space': return 'Back to placement';
    case 'player': return 'Back to players';
    case 'resource': return 'Back to resources';
    case 'amount': return 'Back to amount';
    default: return 'Back to options';
  }
}

// A request here can only ask for a disposable preview. The real move is
// submitted once from the final page through the normal lost-reply guard.
export function StagedMove({plan, draft, view, busy, paused, sheet, clearance, notice, preview, abandonPreview, recover, refresh, update, cancel, submit}: Props) {
  const [error, setError] = useState<PreviewRecovery>();
  const scroller = React.useRef<React.ComponentRef<typeof ScrollView>>(null);
  const anchor = React.useMemo(() => ({offset: 0, projects: 0}), [plan.actions.length]);
  const covered = useCovered();
  const check = React.useContext(Check);
  const projects = useProjectAdvice();
  const [retry, setRetry] = useState(0);
  const last = plan.steps[plan.steps.length - 1];
  const pending = needsPreview(plan);
  const prompt = pending ? undefined : last?.prompt;
  const projected = last ? projectedView(view, plan) : view;
  const complete = !!last && !pending && !prompt;
  const project = prompt?.type === 'projectCard' ? selectedProject(prompt, last.draft) : undefined;
  const paying = !!project;
  const [minHeight, setSearchHeight] = useState<ListHeight>(0);
  const scroll = {ref: scroller, anchor, clearance: 0, setSearchHeight};
  const name = cardName(plan.name);
  const placed = prompt ? undefined : placedMove(view, plan, draft);
  const title = placed?.title ?? name;
  const selectedOption = prompt?.type === 'or' && last.draft.index !== undefined ? prompt.options?.[last.draft.index] : undefined;
  const nested = selectedOption && selectedOption.type !== 'option';

  // The card reader can select a card for this step while it covers the Back and Cancel controls.
  // A choice stays on this phone, so it can also change while a check runs.
  const selection = usePressVisit(plan, !!busy && !paused);
  const visit = usePressVisit(plan, sheet || busy);
  const reset = () => update(revisePlan(plan, {}));
  const form = prompt && {
    view: projected, prompt, draft: last.draft, onChange: (draft: Draft) => {
      if (selection.live) update(revisePlan(plan, draft));
    },
    returnTo: prompt.type === 'or' ? {
      label: nested ? 'Back to options' : name === 'Robinson Industries' ? 'Change production' : 'Change choice',
      back: reset,
    } : undefined,
  };
  const payments = form ? paymentRows(form) : [];
  const choice = form && !project ? activeChoice(form) : undefined;

  // The confirmation page repeats the card, the payment and the earlier choices left out above the map.
  const placing = choice?.prompt.type === 'space';
  const target = choice?.prompt.type === 'card' && choice.prompt.max === 1 ? choice.draft.cards?.[0] : undefined;
  const {chosen: chosenCard, setViewport, room} = useChosenCard(scroll, !covered && !paying, target);
  const decision = prompt ? decide(projected, prompt, last.draft) : undefined;
  const boundary = last?.boundary;
  const placement = usePlacement(projected, prompt, last?.draft ?? {}, !covered && !sheet && paused !== true && busy !== true && !boundary);
  const payment = paymentSummary(plan.actions[0]);
  const selfOnly = prompt?.type === 'player' && prompt.players?.length === 1 && prompt.players[0] === view.color &&
    !!playerByColor(view.players, view.color);
  const loss = prompt?.productionLoss;
  const current = loss && projected.thisPlayer[production[loss.resource]];
  const offer = view.waitingFor && isDirectorOffer(view.waitingFor) && plan.actions[0].type === 'card'
    ? directorPreview(view.waitingFor, view) : undefined;
  const paidFee = offer && plan.steps[0]?.prompt?.type === 'payment';
  const confirm = offer?.discarded ? 'Spend 1 Director and discard' : boundary === 'draw' ? 'Confirm and draw' : boundary ? 'Confirm and continue' : placed?.label ?? 'Confirm ' + name;
  // The parent is keyed by decision. A tab switch can re-render the parent
  // with new callbacks while an identical read is outstanding.
  const read = React.useRef(preview);
  const save = React.useRef(update);
  const failure = React.useRef(recover);
  const abandon = React.useRef<() => void>(undefined);
  React.useImperativeHandle(abandonPreview, () => () => abandon.current?.(), []);
  failure.current = recover;
  read.current = preview;
  save.current = update;
  React.useLayoutEffect(() => {
    if (!pending) return;
    let abandoned = false;
    abandon.current = () => { abandoned = true; };
    setError(undefined);
    read.current(plan.actions).then(result => {
      if (abandoned) return;
      if (!result || typeof result !== 'object') throw new Error('Invalid preview');
      save.current({...plan, steps: [...plan.steps, {...result, draft: {}}]});
    }).catch(reason => { if (!abandoned) setError(failure.current(reason)); });
    return abandon.current;
  }, [pending, plan, retry]);
  const previous = plan.steps.slice(0, pending ? plan.steps.length : -1);
  const prior = previous.at(-1);
  const stageBack: StepBack = {
    label: project && prompt ? isStandardPicker(prompt) ? 'Back to standard projects' : 'Back to projects'
      : nested ? 'Back to options'
      : prior ? backLabel(view, prior.prompt, prior.draft)
      : backLabel(view, view.waitingFor, draft),
    back: () => {
      abandon.current?.();
      setError(undefined);
      if (project || nested) reset();
      else if (pending) update(plan.steps.length ? {...plan, actions: plan.actions.slice(0, -1)} : undefined);
      else update(previousStep(plan));
    },
  };
  const [spaceBesideCard, setSpaceBesideCard] = useState(0);
  const picker = choice?.prompt.type === 'projectCard' && !choice.project ? choice.prompt : undefined;
  const measureCard = choice?.prompt.type === 'projectCard';
  const noTarget = choice?.prompt.type === 'player' && !playerTargets(choice.prompt).length;
  const refreshTarget = useTurnPress(() => {
    update(undefined);
    void refresh();
  }, plan, !noTarget || sheet || busy);
  const overflow = usePaymentOverflow(plan.actions.length, layout.gutter, 0, pending ? 'pending' : project?.name ?? choice?.stepBack?.path,
    project ? prompt : choice?.project ? choice.prompt : picker, picker ? (decision?.issue ? 0 : spaceBesideCard) : undefined);
  React.useLayoutEffect(() => {
    if (paying) anchor.projects = anchor.offset;
    const y = paying ? 0 : anchor.projects;
    if (y !== anchor.offset) {
      anchor.offset = y;
      overflow.scroll(y);
      scroller.current?.scrollTo({y, animated: false});
    }
  }, [anchor, paying]);
  const step = choice?.stepBack ?? stageBack;
  useStepBack(covered ? undefined : {...step, path: 'stage/' + plan.actions.length + '/' + plan.steps.length + (step.path ?? '')});
  const unpaid = placement.selection?.unpaid;
  const space = placing && (prompt?.type === 'space' || unpaid) && placement.selection?.space;

  // The fee for drawing a Prelude names no card of its own.
  const question = nested && promptTitle(selectedOption, projected) || prompt &&
    (offer && plan.steps.length === 1 && amountOnly(prompt, projected) ? 'Board of Directors' : questionTitle(prompt, projected));
  const heading = placing && question || title;
  const chosen = prompt && (targetSummary(view, prompt, last.draft) ?? (prompt.type === 'payment' && decision?.response
    ? 'Pay ' + paymentSummary(decision.response).join(' + ')
    : space ? unpaid ? place(space, projected) + ' · ' + noIncome : describe(space, projected)
    : cardSummary(projected, prompt, last.draft) ??
      (prompt.type === 'card' ? 'None' : buttonTitle(prompt, last.draft, projected))));
  const changed = !!last?.player && (Object.keys(production) as (keyof Units)[]).some(key =>
    [key, production[key]].some(field => projected.thisPlayer[field] !== view.thisPlayer[field]));
  return <View style={s.full} testID="stage.screen">
    <TabScroll key={plan.actions.length} testID="stage.scroll" anchor={anchor} scrollsToTop={false} style={{flex: 1}} ref={scroller}
      onLayout={e => {
        const {height} = e.nativeEvent.layout;
        if (overflow.layout(height)) setViewport(height);
      }}
      onContentSizeChange={overflow.content}
      onScroll={e => {
        const {y} = e.nativeEvent.contentOffset;
        if (overflow.scroll(y)) anchor.offset = y;
      }} scrollEventThrottle={16}
      keyboardShouldPersistTaps="handled" keyboardDismissMode={Platform.OS === 'web' ? 'none' : 'on-drag'}
      contentContainerStyle={[s.body, {minHeight: paying ? 0 : minHeight}, (paying || placing) && {gap: layout.gap}]}>
      <View style={s.line}>
        <Revision visit={visit} testID="stage.back" onPress={stageBack.back} disabled={busy} label={stageBack.label} style={s.edge} />
        <Revision visit={visit} testID="stage.cancel" label="Cancel move" style={[s.edge, {marginLeft: 'auto'}]} disabled={busy} onPress={() => {
          abandon.current?.();
          cancel();
        }} />
      </View>
      <Text accessibilityRole="header" style={type.heading}>{heading}</Text>
      {!placing && !!payment.length && <Text style={type.strong}>Pay {payment.join(' + ')}</Text>}
      {!placing && previous.map((step, i) => {
        const target = step.prompt && reached(view, step.prompt, step.draft);
        const loss = target?.prompt.productionLoss;
        if (loss && target?.prompt.type === 'player' && target.draft.value) {
          const name = scoreName(view, target.draft.value);
          return <View key={i} style={[s.line, {justifyContent: 'flex-start'}]} accessible
            accessibilityLabel={name + ' loses ' + loss.amount + ' ' + resources[loss.resource].label + ' production'}>
            <Text style={type.body}>{name} · −{loss.amount}</Text><ProductionIcon name={loss.resource} size={18} />
          </View>;
        }
        const summary = targetSummary(view, step.prompt, step.draft) ?? step.summary;
        const paid = step.prompt?.type === 'projectCard' ? paymentSummary(plan.actions[i + 1]) : [];
        return !!summary && <Text key={i} style={type.body}>{summary}{paid.length ? ' · ' + paid.join(' + ') : ''}</Text>;
      })}
      {complete && <>
        {offer && <View style={s.panel}>
          <Text style={type.strong}>{paidFee ? 'Spend 1 Director' : offer.paidLabel}</Text>
          {!!offer.warning && <Text style={s.warning}>{offer.warning}</Text>}
          {!!offer.outcome && <Text style={offer.discarded ? s.warning : type.body}>{offer.outcome}</Text>}
        </View>}
        {boundary && <Text style={s.warning}>{boundary === 'draw'
          ? 'Confirming reveals a card. You can’t undo this move after the reveal.'
          : 'This confirms your choices. You can’t undo them once play continues.'}</Text>}
        {reviewCards(view, view.waitingFor, draft, projects)}
        {previous.map((step, i) => <React.Fragment key={i}>
          {reviewCards({...view, waitingFor: step.prompt}, step.prompt, step.draft, projects)}
        </React.Fragment>)}
      </>}
      {pending && (error ? <View style={s.stack}>
        <Text accessibilityRole="alert" style={type.body}>{{
          retry: 'Couldn’t check this choice. Your move hasn’t been submitted.',
          refresh: 'The turn changed. Refresh the game to see the current choices.',
          signin: 'Your session expired. Sign in again to continue.',
          revise: 'This choice is no longer available. Go back to change it.',
        }[error]}</Text>
        {error === 'retry' && <Button testID="stage.retry" label="Try again" soft disabled={busy || check} onPress={guardNextPress(() => setRetry(n => n + 1))} />}
        {(error === 'refresh' || error === 'signin') &&
          <Button testID="stage.refresh" label="Refresh game" soft disabled={busy} onPress={guardNextPress(refresh)} />}
      </View> : <ActivityIndicator color={c.mint} accessibilityLabel="Checking choices" />)}
      {form && <>
        {question !== heading && <Text style={type.strong}>{question}</Text>}
        {noTarget && <Revision testID="stage.refresh" label="Refresh" disabled={busy} {...refreshTarget} />}
        {selfOnly && <Text accessibilityRole="alert" style={s.warning}>
          {loss && current !== undefined ? 'Only you can lose ' + resources[loss.resource].label.toLowerCase() +
            ' production · ' + current + ' → ' + (current - loss.amount) : 'You are the only eligible player.'}
        </Text>}
        <Covered value={!!project}>
          <ChosenCard value={chosenCard}>
            <View collapsable={false} style={project && {display: 'none'}}>
              <PlayForm {...form} disabled={busy} choicePinned={nested} onCardSpace={measureCard ? setSpaceBesideCard : undefined}
                placement={{...placement, room}} pinned={form.prompt.type === 'projectCard'} scroll={scroll} />
            </View>
          </ChosenCard>
        </Covered>
        {project && <Payment {...form} card={project} hideBack disabled={busy} />}
        {!project && !!decision?.issue && !(payments.length && decision.issue.startsWith('Add ')) && <Text style={s.warning}>{decision.issue}</Text>}
      </>}
      {complete && changed && <View style={s.panel}>
        <Text style={type.strong}>Your changes</Text>
        <Changes before={view} after={projected} />
      </View>}
    </TabScroll>
    {(paying || choice?.prompt.type === 'projectCard' || choice?.prompt.type === 'payment') && overflow.cue('stage.more')}
    <MoveActions payments={payments} staged action={plan} sheet={sheet} busy={busy} paused={paused} clearance={clearance} decision={decision}
      label={pending ? undefined : complete ? confirm :
        choice?.prompt.type === 'player' && !decision?.response ? 'Choose player' : 'Continue'} onPress={() => {
        if (complete) submit({type: 'staged', actions: plan.actions}, confirm);
        else if (decision?.response) update(queueStep(plan, decision.response, chosen));
      }}>
      {notice}
      {placement.selection && <PlacementResult active={placement.active} view={projected} selection={placement.selection} />}
    </MoveActions>
  </View>;
}

const s = StyleSheet.create({
  full: {flex: 1},
  body: {paddingHorizontal: layout.gutter, paddingBottom: layout.gutter, gap: 12},
  line: {flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 5},
  edge: {paddingHorizontal: 0},
  stack: {gap: 10},
  panel: {padding: layout.gutter, backgroundColor: c.panel, gap: 9, borderRadius: layout.radius},
  warning: {...type.body, color: c.warning},
});
