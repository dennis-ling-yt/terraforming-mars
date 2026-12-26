import React, {useEffect, useState} from 'react';
import {ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {directorPreview} from './director';
import {Covered} from './CardRow';
import {buttonTitle, decide, isDirectorOffer, selectedProject} from './decisions';
import {c, layout, resources, type} from './design';
import {messageText, type Action, type PlayerView, type Units} from './game';
import {queueStep, previousStep, projectedView, revisePlan, type Plan, type Preview, type PreviewRecovery} from './moveFlow';
import PlayForm, {MoveActions, Payment} from './PlayForm';
import {describe} from './PlayMap';
import {Button, Revision} from './UI';

type Props = {
  plan: Plan;
  view: PlayerView;
  busy: boolean;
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

// A request here can only ask for a disposable preview. The real move is
// submitted once from the final page through the normal lost-reply guard.
export function StagedMove({plan, view, busy, clearance, notice, preview, recover, refresh, update, cancel, submit}: Props) {
  const [error, setError] = useState<PreviewRecovery>();
  const [footer, setFooter] = useState(0);
  const scroller = React.useRef<React.ComponentRef<typeof ScrollView>>(null);
  const anchor = React.useMemo(() => ({offset: 0}), [plan.actions.length]);
  const inset = clearance + footer;
  const covered = React.useContext(Covered);
  const [retry, setRetry] = useState(0);
  const last = plan.steps[plan.steps.length - 1];
  const pending = plan.steps.length < plan.actions.length;
  const prompt = pending ? undefined : last?.prompt;
  const projected = last ? projectedView(view, plan) : view;
  const complete = !!last && !pending && !prompt;
  const project = prompt?.type === 'projectCard' ? selectedProject(prompt, last.draft) : undefined;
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
  const space = prompt?.type === 'space' && projected.game.spaces.find(p => p.id === last.draft.value);
  const question = messageText(prompt?.title, projected).replace('step(s)', loss?.amount === 1 ? 'step' : 'steps');
  const selectedOption = prompt?.type === 'or' && last.draft.index !== undefined ? prompt.options?.[last.draft.index] : undefined;
  const who = view.players.find(player => player.color === last?.draft.value);
  const chosen = prompt && (prompt.type === 'payment' && decision?.response
    ? 'Pay ' + paymentSummary(decision.response).join(' + ')
    : selectedOption?.type === 'option' ? messageText(selectedOption.title, projected)
    : who && loss ? (who.color === view.color ? 'You' : who.name) + ' · −' + loss.amount + ' ' +
      resources[loss.resource].label.toLowerCase() + ' prod.'
    : space ? describe(space, projected)
    : prompt.type === 'card' ? last.draft.cards?.join(', ') || 'None'
    : buttonTitle(prompt, last.draft, projected));
  const changed = !!last?.player && (Object.keys(production) as (keyof Units)[]).some(key =>
    [key, production[key]].some(field => projected.thisPlayer[field] !== view.thisPlayer[field]));
  const reviewLines = plan.steps.slice(0, pending ? plan.steps.length : -1).map(step => step.summary).filter(Boolean);
  return <View style={s.full} testID="stage.screen">
    <ScrollView key={plan.actions.length} testID="stage.scroll" style={{flex: 1}} ref={scroller}
      onScroll={e => {anchor.offset = e.nativeEvent.contentOffset.y;}} scrollEventThrottle={16}
      keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
      contentContainerStyle={[s.body, {paddingBottom: inset + layout.gutter}]}>
      <View style={s.line}>
        <Revision testID="stage.back" onPress={project ? () => update(revisePlan(plan, {})) : back} disabled={busy}
          label={project ? 'Back to projects' : plan.actions.length === 1 ? (payment.length ? 'Back to payment' : 'Back to cards') : 'Back'} />
        <Pressable accessibilityRole="button" testID="stage.cancel" onPress={cancel} disabled={busy} style={s.back}>
          <Text style={[type.strong, {color: c.revision}]}>Cancel move</Text>
        </Pressable>
      </View>
      <Text accessibilityRole="header" style={type.heading}>{title}</Text>
      <Text style={type.small}>Preview · No move submitted</Text>
      {!!payment.length && <Text style={type.strong}>Pay {payment.join(' + ')}</Text>}
      {reviewLines.map((text, i) => <Text key={i} style={type.body}>{text}</Text>)}
      {pending && (error ? <View style={s.stack}>
        <Text accessibilityRole="alert" style={type.body}>{{
          retry: 'Couldn’t check this choice. Your move hasn’t been submitted.',
          refresh: 'The turn changed. Refresh the game to see the current choices.',
          signin: 'Your session expired. Sign in again to continue.',
          revise: 'This choice is no longer available. Go back to change it.',
        }[error]}</Text>
        {error === 'retry' && <Button testID="stage.retry" label="Try again" soft onPress={() => setRetry(n => n + 1)} />}
        {(error === 'refresh' || error === 'signin') &&
          <Button testID="stage.refresh" label="Refresh game" soft disabled={busy} onPress={refresh} />}
      </View> : <ActivityIndicator color={c.mint} accessibilityLabel="Checking choices" />)}
      {prompt && <>
        <Text style={type.strong}>{question}</Text>
        {selfOnly && <Text accessibilityRole="alert" style={s.warning}>
          {loss && current !== undefined ? 'Only you can lose ' + resources[loss.resource].label.toLowerCase() +
            ' production · ' + current + ' → ' + (current - loss.amount) : 'You are the only eligible player.'}
        </Text>}
        <Covered value={covered || !!project}>
          <View style={project && {display: 'none'}}>
            <PlayForm view={projected} prompt={prompt} draft={last.draft} pinned={prompt.type === 'projectCard'}
              scroll={{ref: scroller, anchor, clearance: inset}}
              returnTo={prompt.type === 'or' ? {
                label: title === 'Robinson Industries' ? 'Change production' : 'Change choice',
                back: () => update(revisePlan(plan, {})),
              } : undefined}
              onChange={draft => update(revisePlan(plan, draft))} />
          </View>
        </Covered>
        {project && <Payment view={projected} prompt={prompt} draft={last.draft} card={project} issue={decision?.issue}
          hideBack onChange={draft => update(revisePlan(plan, draft))} />}
        {!!space && <Text style={type.body}>{describe(space, projected)}</Text>}
        {!project && !!decision?.issue && <Text style={s.warning}>{decision.issue}</Text>}
      </>}
      {complete && <>
        {offer && <View style={s.panel}>
          <Text style={type.strong}>{paidFee ? 'Spend 1 Director' : offer.paidLabel}</Text>
          {!!offer.warning && <Text style={s.warning}>{offer.warning}</Text>}
          {!!offer.outcome && <Text style={offer.discarded ? s.warning : type.body}>{offer.outcome}</Text>}
        </View>}
        {changed && <View style={s.panel}>
          <Text style={type.strong}>Your changes</Text>
          <Changes before={view} after={projected} />
        </View>}
        {boundary && <Text style={s.warning}>{boundary === 'draw'
          ? 'Confirming reveals a card. You can’t undo this move after the reveal.'
          : 'This confirms your choices. You can’t undo them once play continues.'}</Text>}
      </>}
    </ScrollView>
    <MoveActions staged busy={busy} clearance={clearance} onHeight={setFooter} decision={decision}
      label={pending ? undefined : complete ? confirm : 'Continue'} onPress={() => {
        if (complete) submit({type: 'staged', actions: plan.actions}, confirm);
        else if (decision?.response) update(queueStep(plan, decision.response, chosen));
      }}>
      {notice}
    </MoveActions>
  </View>;
}

const s = StyleSheet.create({
  full: {flex: 1},
  body: {paddingHorizontal: layout.gutter, gap: 12},
  line: {flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 5},
  back: {minHeight: layout.tap, justifyContent: 'center'},
  stack: {gap: 10},
  panel: {padding: layout.gutter, backgroundColor: c.panel, gap: 9, borderRadius: layout.radius},
  warning: {...type.body, color: c.warning},
});
