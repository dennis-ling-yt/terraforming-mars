import React, {useEffect, useState} from 'react';
import {ActivityIndicator, ScrollView, StyleSheet, Text, View} from 'react-native';
import {directorPreview} from './director';
import {CardRows, choiceCard} from './CardList';
import {ChosenCard, Covered, ProjectAdvice, useChosenCard} from './CardRow';
import {buttonTitle, child, decide, isDirectorOffer, offeredCards, selectedProject, type Draft} from './decisions';
import {c, layout, resources, type} from './design';
import {messageText, type Action, type PlayerView, type Prompt, type Units} from './game';
import {queueStep, previousStep, projectedView, revisePlan, type Plan, type Preview, type PreviewRecovery} from './moveFlow';
import PlayForm, {activeChoice, MoveActions, offerDetails, Payment} from './PlayForm';
import {describe} from './PlayMap';
import {guardNextPress} from './turnDraft';
import {Button, MoveControls} from './UI';
import {isStandardPicker} from './turnGuide';

type Props = {
  plan: Plan;
  draft: Draft;
  view: PlayerView;
  busy: boolean;
  paused: boolean;
  clearance: number;
  notice?: React.ReactNode;
  recover: (error: unknown) => PreviewRecovery;
  refresh: () => Promise<void>;
  preview: (actions: Action[]) => Promise<Preview>;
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
        <Text style={type.body}>{name}{key !== field ? ' prod.' : ''}</Text>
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

function reviewCards(view: PlayerView, prompt: Prompt | undefined, draft: Draft, projects: React.ContextType<typeof ProjectAdvice>): React.ReactNode {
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

// A prompt can ask to take a card *from* the discard pile. Only an explicit
// discard instruction names a cost. Keep the selected names in the summary
// even when the actual cards are far below it in a long review.
function cardSummary(view: PlayerView, prompt: Prompt, draft: Draft): string | undefined {
  if (prompt.type === 'or' && draft.index !== undefined && prompt.options?.[draft.index]) {
    return cardSummary(view, prompt.options[draft.index], child(draft, draft.index));
  }
  if (prompt.type === 'and' && prompt.options) {
    const cards = prompt.options.map((part, i) => cardSummary(view, part, child(draft, i)));
    if (cards.some(Boolean)) return prompt.options.map((part, i) =>
      cards[i] ?? buttonTitle(part, child(draft, i), view)).join(' · ');
  }
  if (prompt.type !== 'card' || !draft.cards?.length) return;
  const title = messageText(prompt.title, view);
  const names = draft.cards.join(', ');
  return prompt.buttonLabel === 'Discard' || /^Select (?:a |\d+ )?cards? to discard$/i.test(title)
    ? 'Discard ' + names : title ? title + ' · ' + names : names;
}

function backLabel(view: PlayerView, prompt: Prompt | undefined, draft: Draft) {
  if (!prompt) return 'Back';
  const previous = activeChoice({view, prompt, draft, onChange: () => {}});
  switch (previous.prompt.type) {
    case 'projectCard':
    case 'payment': return 'Back to payment';
    case 'card': return 'Back to card choice';
    case 'space': return 'Back to placement';
    case 'player': return 'Back to players';
    case 'resource': return 'Back to resources';
    case 'amount': return 'Back to amount';
    default: return 'Back to options';
  }
}

// A request here can only ask for a disposable preview. The real move is
// submitted once from the final page through the normal lost-reply guard.
export function StagedMove({plan, draft, view, busy, paused, clearance, notice, preview, recover, refresh, update, cancel, submit}: Props) {
  const [error, setError] = useState<PreviewRecovery>();
  const scroller = React.useRef<React.ComponentRef<typeof ScrollView>>(null);
  const anchor = React.useMemo(() => ({offset: 0, projects: 0}), [plan.actions.length]);
  const covered = React.useContext(Covered);
  const projects = React.useContext(ProjectAdvice);
  const [retry, setRetry] = useState(0);
  const last = plan.steps[plan.steps.length - 1];
  const pending = plan.steps.length < plan.actions.length;
  const prompt = pending ? undefined : last?.prompt;
  const projected = last ? projectedView(view, plan) : view;
  const complete = !!last && !pending && !prompt;
  const project = prompt?.type === 'projectCard' ? selectedProject(prompt, last.draft) : undefined;
  const paying = !!project;
  const scroll = {ref: scroller, anchor, clearance: 0};
  const [viewportHeight, setViewportHeight] = useState(0);
  const choice = prompt && activeChoice({view: projected, prompt, draft: last.draft,
    onChange: draft => update(revisePlan(plan, draft))});
  const target = choice?.prompt.type === 'card' && choice.prompt.max === 1 ? choice.draft.cards?.[0] : undefined;
  const {chosen: chosenCard, setViewport} = useChosenCard(scroll, !covered && !paying, target);
  React.useLayoutEffect(() => {
    if (paying) anchor.projects = anchor.offset;
    const y = paying ? 0 : anchor.projects;
    if (y !== anchor.offset) {
      anchor.offset = y;
      scroller.current?.scrollTo({y, animated: false});
    }
  }, [anchor, paying]);
  const decision = prompt ? decide(projected, prompt, last.draft) : undefined;
  const boundary = last?.boundary;
  const payment = paymentSummary(plan.actions[0]);
  const selfOnly = prompt?.type === 'player' && prompt.players?.length === 1 && prompt.players[0] === view.color;
  const loss = prompt?.productionLoss;
  const current = loss && projected.thisPlayer[production[loss.resource]];
  const title = plan.name.replace(/:SP$/, '');
  const offer = view.waitingFor && isDirectorOffer(view.waitingFor) && plan.actions[0].type === 'card'
    ? directorPreview(view.waitingFor, view) : undefined;
  const paidFee = offer && plan.steps[0]?.prompt?.type === 'payment';
  const confirm = offer?.discarded ? 'Spend 1 Director and discard' : boundary === 'draw' ? 'Confirm and draw' : boundary ? 'Confirm and continue' : 'Confirm ' + title;
  // The parent is keyed by decision. A tab switch can re-render the parent
  // with new callbacks while an identical read is outstanding.
  const read = React.useRef(preview);
  const save = React.useRef(update);
  const failure = React.useRef(recover);
  failure.current = recover;
  read.current = preview;
  save.current = update;
  useEffect(() => {
    if (!pending) return;
    let abandoned = false;
    setError(undefined);
    read.current(plan.actions).then(result => {
      if (abandoned) return;
      if (!result || typeof result !== 'object') throw new Error('Invalid preview');
      save.current({...plan, steps: [...plan.steps, {...result, draft: {}}]});
    }).catch(reason => { if (!abandoned) setError(failure.current(reason)); });
    return () => { abandoned = true; };
  }, [pending, plan, retry]);
  const back = () => {
    setError(undefined);
    if (pending) update(plan.steps.length ? {...plan, actions: plan.actions.slice(0, -1)} : undefined);
    else update(previousStep(plan));
  };
  const placing = choice?.prompt.type === 'space';
  const space = placing && decision?.response && projected.game.spaces.find(p => p.id === choice.draft.value);
  const selectedOption = prompt?.type === 'or' && last.draft.index !== undefined ? prompt.options?.[last.draft.index] : undefined;
  const nested = selectedOption && selectedOption.type !== 'option';
  const question = messageText(nested ? selectedOption.title : prompt?.title, projected).replace('step(s)', loss?.amount === 1 ? 'step' : 'steps');
  const who = view.players.find(player => player.color === last?.draft.value);
  const chosen = prompt && (prompt.type === 'payment' && decision?.response
    ? 'Pay ' + paymentSummary(decision.response).join(' + ')
    : selectedOption?.type === 'option' ? messageText(selectedOption.title, projected)
    : who && loss ? (who.color === view.color ? 'You' : who.name) + ' · −' + loss.amount + ' ' +
      resources[loss.resource].label.toLowerCase() + ' prod.'
    : space ? describe(space, projected)
    : cardSummary(projected, prompt, last.draft) ??
      (prompt.type === 'card' ? 'None' : buttonTitle(prompt, last.draft, projected)));
  const changed = !!last?.player && (Object.keys(production) as (keyof Units)[]).some(key =>
    [key, production[key]].some(field => projected.thisPlayer[field] !== view.thisPlayer[field]));
  const previous = plan.steps.slice(0, pending ? plan.steps.length : -1);
  const prior = previous[previous.length - 1];
  const destination = project && prompt ? (isStandardPicker(prompt) ? 'Back to standard projects' : 'Back to projects')
    : nested ? 'Back to options'
    : prior ? backLabel(view, prior.prompt, prior.draft)
    : plan.actions[0].type === 'card' ? 'Back to cards' : backLabel(view, view.waitingFor, draft);
  return <View style={s.full} testID="stage.screen">
    <ScrollView key={plan.actions.length} testID="stage.scroll" style={{flex: 1}} ref={scroller}
      onLayout={e => {
        setViewport(e.nativeEvent.layout.height);
        setViewportHeight(e.nativeEvent.layout.height);
      }}
      onScroll={e => {anchor.offset = e.nativeEvent.contentOffset.y;}} scrollEventThrottle={16}
      keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
      contentContainerStyle={s.body}>
      <MoveControls stage disabled={busy} cancel={cancel} label={destination}
        back={project || nested ? () => update(revisePlan(plan, {})) : back} />
      <Text accessibilityRole="header" style={type.head}>
        {title} · <Text style={type.small}>Preview</Text>
        {!!payment.length && ' · Pay ' + payment.join(' + ')}
      </Text>
      {previous.map((step, i) => step.summary && <Text key={i} style={type.body}>{step.summary}</Text>)}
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
        {error === 'retry' && <Button testID="stage.retry" label="Try again" soft disabled={busy} onPress={guardNextPress(() => setRetry(n => n + 1))} />}
        {(error === 'refresh' || error === 'signin') &&
          <Button testID="stage.refresh" label="Refresh game" soft disabled={busy} onPress={guardNextPress(refresh)} />}
      </View> : <ActivityIndicator color={c.mint} accessibilityLabel="Checking choices" />)}
      {prompt && <>
        <Text style={type.strong}>{question}</Text>
        {selfOnly && <Text accessibilityRole="alert" style={s.warning}>
          {loss && current !== undefined ? 'Only you can lose ' + resources[loss.resource].label.toLowerCase() +
            ' production · ' + current + ' → ' + (current - loss.amount) : 'You are the only eligible player.'}
        </Text>}
        <Covered value={covered || !!project}>
          <ChosenCard value={chosenCard}>
            <View style={project && {display: 'none'}}>
              <PlayForm view={projected} prompt={prompt} draft={last.draft} disabled={busy} choicePinned={nested}
                pinned={prompt.type === 'projectCard' || placing} mapViewport={{ref: scroller, height: viewportHeight, anchor}}
                scroll={scroll} returnTo={prompt.type === 'or' ? {
                  label: title === 'Robinson Industries' ? 'Change production' : 'Change choice',
                  back: () => update(revisePlan(plan, {})),
                } : undefined}
                onChange={draft => update(revisePlan(plan, draft))} />
            </View>
          </ChosenCard>
        </Covered>
        {project && <Payment view={projected} prompt={prompt} draft={last.draft} card={project} issue={decision?.issue}
          hideBack onChange={draft => update(revisePlan(plan, draft))} />}
        {!project && !!decision?.issue && (!placing || choice.draft.value !== undefined) && <Text style={s.warning}>{decision.issue}</Text>}
      </>}
      {complete && changed && <View style={s.panel}>
        <Text style={type.strong}>Your changes</Text>
        <Changes before={view} after={projected} />
      </View>}
    </ScrollView>
    <MoveActions staged busy={busy} paused={paused} clearance={clearance} decision={decision}
      label={pending || (placing && !space) ? undefined : complete ? confirm : 'Continue'} onPress={() => {
        if (complete) submit({type: 'staged', actions: plan.actions}, confirm);
        else if (decision?.response) update(queueStep(plan, decision.response, chosen));
      }}>
      {notice}
      {!!space && <Text accessibilityLiveRegion="polite" style={type.body}>{describe(space, projected)}</Text>}
    </MoveActions>
  </View>;
}

const s = StyleSheet.create({
  full: {flex: 1},
  body: {paddingHorizontal: layout.gutter, paddingBottom: layout.gutter, gap: 7},
  line: {flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 5},
  stack: {gap: 10},
  panel: {padding: layout.gutter, backgroundColor: c.panel, gap: 9, borderRadius: layout.radius},
  warning: {...type.body, color: c.warning},
});
