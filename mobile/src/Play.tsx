import React, {useRef, useState} from 'react';
import {AccessibilityInfo, Keyboard, Platform, ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, useWindowDimensions, View} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {messageText} from './game';
import type {Card, InputResponse, PlayerView, Prompt, Units} from './game';
import PlayForm, {activeChoice, CashSummary, ChosenAction, Payment, useTallSummary} from './PlayForm';
import {pressGuard, pressTime, type TurnDraft} from './turnDraft';
import {ChosenCard, Covered} from './CardRow';
import {GameHeader} from './GameHeader';
import {Goals} from './Goals';
import {Players, Waiting} from './Players';
import {CardList, CardRows} from './CardList';
import {GameIcon} from './GameIcon';
import {GlobalTracks} from './GlobalTracks';
import {Button, Revision, useCompact} from './UI';
import {c, display, size, type, layout} from './design';
import {standardProjects} from './effects';
import {buttonTitle, child, decide, openingBudget, withChild, lossPreview, pairedAmount, resourceChoice, amount} from './decisions';
import type {Draft} from './decisions';
import PlayMap, {describe, MapMode} from './PlayMap';

type Props = {
  view: PlayerView;
  onActivity: () => void;
  onBack: () => void;
  onMenu: () => void;
  onRefresh: () => Promise<void>;
  attemptedAction?: string;
  onSubmit: (input: InputResponse, title: string) => void;
  confirmMove?: () => void;
  notice?: React.ReactNode;
  busy: boolean;

  // Set while a menu or the activity list is over the game.
  covered: boolean;
  initial?: TurnDraft;
  save: (value: TurnDraft) => void;
};
const tabs = [
  ['Turn', 'flash-outline'],
  ['Mars', 'planet-outline'],
  ['Cards', 'albums-outline'],
  ['Players', 'people-outline'],
] as const;
function Cards({cards, title}: {cards: Card[]; title: string}) {
  if (!cards.length) return null;
  return (
    <View style={s.stack}>
      <Text style={s.heading}>
        {title} · {cards.length}
      </Text>
      <CardRows rows={cards.map(card => ({card}))} />
    </View>
  );
}

function Hand({view, draft, onChoose, refresh, active}: {
  view: PlayerView; draft: Draft; onChoose?: (next: Draft) => void;
  refresh: Refresh; active: boolean;
}) {
  const [side, setSide] = useState('hand');
  const hand = view.cardsInHand.length + view.preludeCardsInHand.length + view.draftedCards.length;
  const board = view.thisPlayer.tableau.length;
  const sides = [['hand', 'Hand', hand], ['board', 'My board', board]] as const;
  return (
    <>
      <View style={s.sides}>
        {sides.map(([key, label, count]) => (
          <Pressable key={key} testID={'cards.side.' + key} accessibilityRole="tab"
            accessibilityState={{selected: key === side}} aria-selected={key === side}
            style={[s.side, side === key && s.currentSide]}
            onPress={() => {Keyboard.dismiss(); setSide(key);}}>
            <Text style={[type.strong, key !== side && {color: c.muted}]}>{label} · {count}</Text>
          </Pressable>
        ))}
      </View>
      <View style={s.grow}>
        {sides.map(([key]) => {
          const hidden = side !== key;
          return (
            <Layer key={key} hidden={hidden}>
              <ScrollView refreshControl={refresh('cards.' + key)} scrollsToTop={active && !hidden} style={s.grow}
                contentContainerStyle={[s.content, {paddingTop: 0}]}
                keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
                {key === 'hand' ? (
                  <>
                    <Cards cards={view.preludeCardsInHand} title="Preludes" />
                    <CardList view={view} cards={view.cardsInHand} mode="hand" draft={draft} onChoose={onChoose} />
                    <Cards cards={view.draftedCards} title="Drafted" />
                    {!hand && <Text style={s.body}>{board ? 'No cards in hand.'
                      : 'Your cards will appear here after your opening selection.'}</Text>}
                  </>
                ) : (
                  <>
                    <CardList view={view} cards={view.thisPlayer.tableau} mode="played" draft={draft} onChoose={onChoose} />
                    {!board && <Text style={s.body}>Cards you play will appear here.</Text>}
                  </>
                )}
              </ScrollView>
            </Layer>
          );
        })}
      </View>
    </>
  );
}

function Mars({view, onChoose}: {view: PlayerView; onChoose?: (draft: Draft) => void}) {
  return (
    <View style={s.section}>
      <Text style={s.heading}>{view.game.gameOptions.boardName}</Text>
      <GlobalTracks game={view.game} />
      <PlayMap view={view} />
      <Goals view={view} onChoose={onChoose} />
    </View>
  );
}

function stageName(index: number, count: number) {
  if (index === 0) return 'Corporation';
  if (index === count - 1) return 'Projects';
  if (index === count) return 'Review';
  return 'Preludes';
}

function openingTitle(step: number, count: number) {
  if (step === 0) return 'Choose a corporation';
  if (step === count - 1) return 'Buy project cards';
  if (step === count) return 'Review your opening';
  return 'Choose two Preludes';
}

type StepsProps = {
  view: PlayerView; prompt: Prompt; draft: Draft; step: number; visited: number[]; go: (n: number) => void;
};
function Steps({view, prompt, draft, step, visited, go}: StepsProps) {
  const options = prompt.options ?? [];
  const count = options.length;
  const compact = useCompact();
  const {projects} = openingBudget(view, prompt, draft);
  return (
    <View style={compact ? s.stack : s.row}>
      {Array.from({length: count + 1}, (_, i) => {
        const stage = stageName(i, count);
        const seen = visited.includes(i);
        const valid = i < count && !!decide(view, options[i], child(draft, i)).response;
        const status = i === step ? 'Current' : !seen ? 'Unvisited'
          : i === count ? 'Visited' : !valid ? 'Incomplete'
          : i === count - 1 && !projects.length ? 'None' : 'Complete';
        return (
          <Pressable key={i} testID={'stage.' + i} accessibilityRole="button"
            accessibilityLabel={stage + ', ' + status} accessibilityState={{selected: i === step}}
            onPress={() => go(i)}
            style={[s.progress, !compact && s.grow]}>
            <View style={[s.track, {backgroundColor: step === i ? c.hot : seen && valid ? c.mint : c.line}]} />
            <Text style={[s.small, step === i && s.active]}>{stage}</Text>
            <Text style={[s.small, seen && valid && {color: c.mint}]}>{status}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

// What the opening shows in place of its cards.
type Panel = 'steps' | 'projects' | undefined;

// Shown above the scrolling choices when there is room, so the steps never slide
// up to the tab bar. Its height stays the same when a panel opens or closes.
function OpeningHeader({panel, setPanel, fixed, ...props}: StepsProps & {
  panel: Panel; setPanel: (panel: Panel) => void; fixed: boolean;
}) {
  const {step} = props;
  const count = props.prompt.options?.length ?? 0;
  const {width, fontScale} = useWindowDimensions();
  const compact = useCompact();
  const toggle = (name: Panel) => setPanel(panel === name ? undefined : name);
  return (
    <View style={fixed ? s.pinned : s.section}>
      {compact ? (
        <Pressable accessibilityRole="button" testID="steps.toggle" accessibilityState={{expanded: panel === 'steps'}}
          onPress={() => toggle('steps')} style={[s.row, {minHeight: layout.tap}]}>
          <Text style={[s.mint, s.grow]}>Step {step + 1} of {count + 1} · {stageName(step, count)}</Text>
          <Ionicons name={panel === 'steps' ? 'chevron-up' : 'chevron-down'} size={18} color={c.mint} />
        </Pressable>
      ) : <Steps {...props} />}
      <View style={s.row}>
        {!compact && <Text accessibilityRole="header" numberOfLines={1}
          style={[width / fontScale < 414 ? type.head : s.heading, s.grow]}>{openingTitle(step, count)}</Text>}
        <Pressable accessibilityRole="button" testID="standard.toggle" accessibilityState={{expanded: panel === 'projects'}}
          onPress={() => toggle('projects')} style={[s.row, {minHeight: layout.tap, gap: 5}]}>
          <Text style={s.mint}>Standard projects</Text>
          <Ionicons name={panel === 'projects' ? 'chevron-up' : 'chevron-down'} size={17} color={c.mint} />
        </Pressable>
      </View>
    </View>
  );
}

function StandardProjects() {
  return (
    <View style={s.section}>
      <Text accessibilityRole="header" style={s.heading}>Standard projects</Text>
      <Text style={s.body}>Buy these on any of your turns. Corporation and card effects can change the prices.</Text>
      <CardRows rows={standardProjects.map(card => ({card}))} />
    </View>
  );
}

function Opening({
  view,
  prompt,
  draft,
  onChange,
  step,
  visited,
  go,
}: {
  view: PlayerView;
  prompt: Prompt;
  draft: Draft;
  onChange: (draft: Draft) => void;
  step: number;
  visited: number[];
  go: (n: number) => void;
}) {
  const options = prompt.options ?? [];
  const count = options.length;
  const {name, price, spend, projects, balance} = openingBudget(view, prompt, draft);
  const compact = useCompact();
  return (
    <View style={s.section}>
      {compact && <Text accessibilityRole="header" style={s.heading}>{openingTitle(step, count)}</Text>}
      {step === count - 1 && (
        <Text style={s.body}>
          Keep cards for {price} M€ each.
        </Text>
      )}
      {step === count ? (
        <>
          {options.map((_, i) => (
            <Pressable key={i} style={s.panel} accessibilityRole="button" onPress={() => go(i)}>
              <View style={s.row}>
                <Text style={[s.strong, s.grow]}>{stageName(i, count)}</Text>
                <Revision label="Edit" />
              </View>
              <Text style={s.body}>
                {child(draft, i).cards?.join('\n') ||
                  (i === count - 1 ? visited.includes(i) ? 'No projects' : 'Unvisited' : 'Selection required')}
              </Text>
            </Pressable>
          ))}
          {name && balance !== undefined && (
            <View style={s.panel}>
              <Text style={s.strong}>{name}</Text>
              <Text style={s.body}>Starts with {balance + spend - (name === 'Luna Trade Federation' ? 20 : 0)} M€</Text>
              {name === 'Luna Trade Federation' && <Text style={s.body}>Plus up to 20 M€ from starting titanium. Choose payment later.</Text>}
              <Text style={s.body}>{projects.length} × {price} M€ = {spend} M€ for projects</Text>
              <Text style={s.mint}>{balance + spend} M€ − {spend} M€ = {balance} M€ {name === 'Luna Trade Federation' ? 'in buying power' : 'left'}</Text>
              <Text style={s.small}>Prelude effects apply later.</Text>
            </View>
          )}
          {!projects.length && visited.includes(count - 1) && (
            <Text style={s.active}>You’re starting without buying any project cards.</Text>
          )}
        </>
      ) : (
        <PlayForm
          view={view}
          prompt={options[step]}
          draft={child(draft, step)}
          onChange={(next) => onChange(withChild(draft, step, next))}
        />
      )}
    </View>
  );
}

function Recap({recap, onActivity}: {recap: NonNullable<PlayerView['recap']>; onActivity: () => void}) {
  const [expanded, setExpanded] = useState(true);
  return (
    <View style={[s.panel, {paddingVertical: 4}]}>
      <Pressable
        testID="recap.toggle"
        accessibilityRole="button"
        accessibilityState={{expanded}}
        onPress={() => setExpanded(!expanded)}
        style={[s.row, {minHeight: layout.tap}]}
      >
        <Ionicons name="time-outline" color={c.mint} size={19} />
        <Text style={[s.strong, s.grow]}>{recap.sinceMove ? 'Since your last move' : 'Recent activity'}</Text>
        <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} color={c.mint} size={18} />
      </Pressable>
      {expanded && (
        <>
          {recap.entries.map((entry, i) => (
            <Text key={i} style={s.body}>
              {entry.private && <Text style={s.mint}>Only you · </Text>}{entry.text}
            </Text>
          ))}
          <Pressable testID="recap.all" accessibilityRole="button" onPress={onActivity}
            style={[s.row, {minHeight: layout.tap}]}>
            <Text style={s.mint}>View all activity</Text>
            <Ionicons name="arrow-forward" color={c.mint} size={18} />
          </Pressable>
        </>
      )}
    </View>
  );
}

// Covers its parent. A hidden layer keeps its size: iOS moves a scrolled list when it is laid out again.
function Layer({hidden, under = false, children}: {hidden: boolean; under?: boolean; children: React.ReactNode}) {
  const covered = React.useContext(Covered) || under;
  return (
    <View collapsable={false} style={[StyleSheet.absoluteFill, hidden && s.offstage]} pointerEvents={hidden ? 'none' : 'auto'} aria-hidden={hidden}>
      <Covered value={covered || hidden}>{children}</Covered>
    </View>
  );
}

type Refresh = (list: string) => React.ComponentProps<typeof ScrollView>['refreshControl'];

function Unconfirmed({refresh, active, notice, busy, confirmMove, attemptedAction}: Props & {refresh: Refresh; active: boolean}) {
  return (
    <>
      <ScrollView refreshControl={refresh('unconfirmed')} scrollsToTop={active} style={s.grow} contentContainerStyle={s.content}>
        <View style={s.panel} accessibilityRole="alert">
          <Ionicons name="cloud-offline-outline" size={30} color={c.warning} />
          <Text style={s.heading}>Move unconfirmed</Text>
          {!!attemptedAction && <Text style={s.mint}>{attemptedAction}</Text>}
          <Text style={s.body}>Your move may have gone through. Tap Refresh game to check.</Text>
          <Button label="Refresh game" testID="turn.refresh" icon="refresh-outline" onPress={() => confirmMove?.()} disabled={busy} />
        </View>
      </ScrollView>
      {notice}
    </>
  );
}

function Turn({view, refresh, active, notice, onSubmit, onActivity, busy, prompt, turn, update, confirmMove}: Props & {
  refresh: Refresh; active: boolean; prompt: Prompt; turn: TurnDraft; update: (turn: TurnDraft) => void;
}) {
  const {step, draft, visited = [step]} = turn;
  const [opened, setPanel] = useState<Panel>();
  const [mapList, setMapList] = useState(false);
  const setStep = (n: number) => {
    setPanel(undefined);
    update({step: n, draft, visited: Array.from(new Set([...visited, step, n]))});
  };
  const setDraft = (draft: Draft) => update({...turn, draft});
  const scroller = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const origin = useRef<React.ComponentRef<typeof View>>(null);
  const parts = useRef(new Map<number, React.ComponentRef<typeof View>>());
  const focusPart = (index: number) => {
    const node = parts.current.get(index);
    if (!node || !origin.current) return;
    node.measureLayout(origin.current, (_, y) => {
      scroller.current?.scrollTo({y: Math.max(0, y - 6), animated: false});
    });
  };
  // New choices open at their first line, even if the old ones were scrolled further.
  const form = useRef<React.ComponentRef<typeof View>>(null);
  const offset = useRef(0);
  const toForm = () => {
    if (!origin.current) return;
    form.current?.measureLayout(origin.current, (_, y) => {
      if (offset.current <= y) return;
      offset.current = y;
      scroller.current?.scrollTo({y, animated: false});
    });
  };
  // The payment takes room from the list, which must not hide the card just chosen.
  const chosenCard = useRef<React.ComponentRef<typeof View>>(null);
  const room = useRef(0);
  const resized = (next: number) => {
    const before = room.current;
    room.current = next;
    if (next >= before || !active || swapped || !origin.current) return;
    chosenCard.current?.measureLayout(origin.current, (_, y, width, height) => {
      const top = y + layout.gutter;
      const bottom = top + height;
      const seen = top < offset.current + before && bottom > offset.current;
      if (!seen || bottom + layout.gap <= offset.current + next) return;
      scroller.current?.scrollTo({y: Math.min(top - layout.gap, bottom + layout.gap - next), animated: false});
    });
  };
  const {height, fontScale} = useWindowDimensions();
  const compact = useCompact();
  const choice = activeChoice({view, prompt, draft, onChange: setDraft});
  const project = choice.prompt.type === 'projectCard'
    ? choice.prompt.cards?.find((card) => card.name === choice.draft.cards?.[0] && !card.isDisabled)
    : undefined;
  const paying = !!project || choice.prompt.type === 'payment';
  const tight = height / fontScale < 780;
  // When the counters need more than the compact panel, give them the full
  // turn scroll area. Keep the cash summary and submit button outside it.
  const expandedPayment = paying && height / fontScale < 900;
  // Without a card to name, the payment needs the decision's own title.
  const titledPayment = expandedPayment && !project;
  // Very large text leaves no room for both, so the summary scrolls with the counters.
  const tallSummary = useTallSummary();
  const summaryInside = expandedPayment && tallSummary;
  // Keep the controls that change this screen out of the scroll area, where they
  // would slide up to the tab bar. A small screen needs that height for the choices.
  const payable = choice.prompt.type === 'projectCard' || choice.prompt.type === 'payment';
  const chosen = !tight && prompt.type === 'or' && draft.index !== undefined ? prompt.options?.[draft.index] : undefined;
  const choosingSpace = choice.prompt.type === 'space';
  const mapPinned = choosingSpace && !tight;
  const changeMapList = (list: boolean) => {
    setMapList(list);
    if (mapPinned) toForm();
  };
  const space = choosingSpace && choice.prompt.spaces?.includes(choice.draft.value ?? '')
    ? view.game.spaces.find((s) => s.id === choice.draft.value)
    : undefined;
  // Moves that arrive during this decision would lengthen the recap and push the choices down.
  const [recap] = useState(view.recap);
  const opening = prompt.type === 'initialCards';
  const count = prompt.options?.length ?? 0;
  const review = opening && step === count;
  const panel = opened === 'steps' && !compact ? undefined : opened;
  const progress = opening && !review;
  const result = progress
    ? decide(view, prompt.options![step], child(draft, step))
    : decide(view, prompt, draft);
  const budget = opening ? openingBudget(view, prompt, draft) : undefined;
  const over = budget?.balance !== undefined && budget.balance < 0;
  const needsProjects = review && !visited.includes(count - 1);
  const browsing = panel === 'projects';
  const disabled = browsing || needsProjects || busy || !result.response || (over && step === count - 1);
  const title = review
    ? 'Confirm opening'
    : progress
      ? step === count - 1
        ? 'Review opening'
        : 'Continue'
      : buttonTitle(prompt, draft, view);
  const loss = lossPreview(choice.prompt, view);
  const compound = choice.prompt.type === 'and' ? choice.prompt.options : undefined;
  const quantity = pairedAmount(choice.prompt, choice.draft);
  const short = height / fontScale < 600;
  const stepsProps = {view, prompt, draft, step, visited, go: setStep};
  const header = opening && <OpeningHeader {...stepsProps} panel={panel} setPanel={setPanel} fixed={!short} />;
  const panelContent = panel === 'steps' ? <Steps {...stepsProps} /> : browsing && <StandardProjects />;
  // A short screen shows the panel under its scrolling header instead.
  const swapped = expandedPayment || !!panel && !short;
  React.useLayoutEffect(toForm, [draft.index]);
  const heading = useRef<React.ComponentRef<typeof Text>>(null);
  const announced = useRef(false);
  const unconfirmed = !!confirmMove;
  React.useEffect(() => {
    if (unconfirmed) announced.current = false;
    if (Platform.OS !== 'ios' || !active || swapped && !titledPayment || announced.current) return;
    const frame = requestAnimationFrame(() => {
      announced.current = true;
      if (heading.current) AccessibilityInfo.sendAccessibilityEvent(heading.current, 'focus');
    });
    return () => cancelAnimationFrame(frame);
  }, [active, swapped, titledPayment, unconfirmed]);
  const question = (
    <>
      {prompt.sourceCard && <Text style={s.mint}>{prompt.sourceCard}</Text>}
      <Text ref={heading} accessible accessibilityRole="header" style={s.heading}
        accessibilityHint={mapPinned ? 'Map and List buttons are just above.' : undefined}>{messageText(prompt.title, view).trim() || 'Your turn'}</Text>
    </>
  );
  return (
    <>
      {!short && header}
      {(!!chosen || mapPinned) && <View style={s.pinned}>
        {!!chosen && <ChosenAction option={chosen} view={view} onChange={() => setDraft({...draft, index: undefined})} />}
        {mapPinned && <MapMode list={mapList} onChange={changeMapList} />}
      </View>}
      <View style={s.grow}>
        <Layer hidden={swapped}>
          <ScrollView key={step} ref={scroller} refreshControl={refresh('turn' + step)} scrollsToTop={active && !swapped} contentContainerStyle={s.content}
            onLayout={e => resized(e.nativeEvent.layout.height)}
            onScroll={e => { offset.current = e.nativeEvent.contentOffset.y; }} scrollEventThrottle={16} style={s.grow}>
            <View ref={origin} collapsable={false} style={s.section}>
              {short && header}
              {short && panelContent}
              {opening ? (
                <View style={short && !!panel && s.hidden}>
                  <Opening
                    view={view}
                    prompt={prompt}
                    draft={draft}
                    onChange={setDraft}
                    step={step}
                    visited={visited}
                    go={setStep}
                  />
                </View>
              ) : (
                <>
                  {!titledPayment && question}
                  {recap && (
                    <View style={payable && s.hidden}>
                      <Recap recap={recap} onActivity={onActivity} />
                    </View>
                  )}
                  <View ref={form} collapsable={false}>
                    <ChosenCard value={chosenCard}>
                      <PlayForm partRefs={parts.current} view={view} prompt={prompt} draft={draft} onChange={setDraft} pinned
                        choicePinned={!!chosen} mapMode={{list: mapList, onChange: changeMapList, fixed: mapPinned}} />
                    </ChosenCard>
                  </View>
                </>
              )}
            </View>
          </ScrollView>
        </Layer>
        {/* Drawn again after an unconfirmed move, so VoiceOver starts here again. */}
        {expandedPayment && !unconfirmed && <ScrollView refreshControl={refresh('payment')} scrollsToTop={active} style={StyleSheet.absoluteFill} contentContainerStyle={s.content}>
          {titledPayment && question}
          <Payment {...choice} card={project} pinned={!summaryInside} issue={result.issue} covers={active} />
        </ScrollView>}
        {!!panel && !short && <ScrollView key={panel} refreshControl={refresh('panel' + panel)} scrollsToTop={active} style={StyleSheet.absoluteFill} contentContainerStyle={s.content}>
          {panelContent}
        </ScrollView>}
      </View>
      {notice}
      <View style={[s.footer, short && {paddingVertical: 5, gap: 4}]}>
        {paying && !expandedPayment && (
          <ScrollView key={project?.name ?? 'payment'} scrollsToTop={false} style={{maxHeight: 228 * fontScale}} nestedScrollEnabled>
            <Payment {...choice} card={project} pinned />
          </ScrollView>
        )}
        <ScrollView scrollsToTop={false} style={{flexGrow: 0, maxHeight: height * (short ? 0.2 : 0.35)}} contentContainerStyle={{gap: 5}} nestedScrollEnabled>
          {!!compound && <View style={{gap: 2}}>
            {compound.map((part, index) => {
              const partDraft = child(choice.draft, index);
              const valid = decide(view, part, partDraft).response;
              const answer = !valid ? messageText(part.title, view)
                : part.type === 'resource' ? resourceChoice(part, partDraft.value as keyof Units, quantity)
                : part.type === 'amount' ? String(amount(part, partDraft))
                : part.type === 'card' && partDraft.cards?.length
                  ? (part.title === 'Select card to discard' ? 'Discard ' : '') + partDraft.cards.join(', ')
                : buttonTitle(part, partDraft, view);
              return <Pressable accessibilityRole="button" key={index} testID={'part.' + index}
                style={{minHeight: layout.tap, justifyContent: 'center'}} onPress={() => focusPart(index)}>
                <Text style={valid ? s.mint : s.body}>{index + 1} · {valid ? '✓ ' : ''}{answer}</Text>
              </Pressable>;
            })}
          </View>}
          {!!loss && <Text style={choice.prompt.loss?.target === view.color ? s.active : s.mint}>{loss}</Text>}
          {needsProjects && !browsing && <Pressable accessibilityRole="button" onPress={() => setStep(count - 1)} style={{minHeight: 44, justifyContent: 'center'}}>
            <Text style={s.mint}>Review Projects before confirming</Text>
          </Pressable>}
          {paying && !summaryInside && <CashSummary {...choice} card={project} issue={result.issue} />}
          {space && <Text style={s.mint} accessibilityLiveRegion="polite">{describe(space, view)}</Text>}
          {budget && budget.balance !== undefined && (
            <Text style={over ? s.active : s.mint} accessibilityLiveRegion="polite">
              {over
                ? `Over budget by ${-budget.balance} M€`
                : `${budget.balance} M€ ${budget.name === 'Luna Trade Federation' ? 'in buying power' : 'after purchases'}  ·  ${budget.projects.length} project${budget.projects.length === 1 ? '' : 's'}`}
            </Text>
          )}
          {(browsing || !!result.issue && !paying) && (
            <Text accessibilityLiveRegion="polite" style={s.small}>
              {browsing ? 'Close Standard projects to continue.' : result.issue}
            </Text>
          )}
        </ScrollView>
        <Pressable
          accessibilityRole="button"
          testID="turn.submit"
          accessibilityState={{disabled}}
          disabled={disabled}
          onPress={e => {
            // A double tap must not also answer the step or decision it opens.
            if (!pressGuard.accept(pressTime(e))) return;
            if (progress) setStep(step + 1);
            else if (result.response) onSubmit(result.response, title);
          }}
          style={({pressed}) => [s.button, disabled && s.disabled, pressed && {opacity: 0.75}]}
        >
          {busy ? (
            <ActivityIndicator color={c.white} />
          ) : (
            <Text style={[s.buttonLabel, disabled && {color: c.muted}]}>{title}</Text>
          )}
        </Pressable>
      </View>
    </>
  );
}

export default function Play(props: Props) {
  const {view} = props;
  const [tab, setActive] = useState(0);
  const [mounted, setMounted] = useState([0]);
  const [turn, setTurn] = useState<TurnDraft>(() => props.initial ?? {step: 0, draft: {}, visited: [0]});
  // Only the list that was pulled spins: iOS moves any other list by the height of its spinner.
  // Every list keeps its control, because iOS rebuilds the content when one comes or goes.
  const [pulling, setPulling] = useState<string>();
  const refresh: Refresh = list => Platform.OS === 'web' ? undefined : (
    <RefreshControl refreshing={pulling === list} tintColor={c.hot} onRefresh={async () => {
      if (props.busy || pulling) return;
      setPulling(list);
      try {
        await props.onRefresh();
      } finally {
        setPulling(undefined);
      }
    }} />
  );
  const narrow = useCompact();
  const setTab = (i: number) => {
    // The tab being left stays mounted, so its search field would keep the keyboard open.
    Keyboard.dismiss();
    setMounted(current => current.includes(i) ? current : [...current, i]);
    setActive(i);
  };
  const update = (next: TurnDraft) => {
    setTurn(next);
    props.save(next);
  };
  const chooseGoal = props.busy || props.confirmMove || turn.draft.index !== undefined ? undefined : (next: Draft) => {
    update({...turn, draft: {...turn.draft, ...next, children: {...turn.draft.children, ...next.children}}});
    setTab(0);
  };
  const chooseCard = props.busy || props.confirmMove ? undefined : (draft: Draft) => {
    if (draft !== turn.draft) update({...turn, draft});
    setTab(0);
  };
  return (
    <View style={s.screen}>
      <GameHeader view={view} busy={props.busy} onBack={props.onBack} onMenu={props.onMenu} />
      <View style={s.tabs}>
        {tabs.map(([name, icon], i) => (
          <Pressable
            key={name}
            testID={`tab.${i}`}
            accessibilityRole="tab"
            accessibilityLabel={name}
            aria-selected={tab === i}
            accessibilityState={{selected: tab === i}}
            onPress={() => setTab(i)}
            style={[s.tab, tab === i && s.selectedTab]}
          >
            {!narrow && <GameIcon name={icon} size={17} color={tab === i ? c.hot : c.muted} />}
            <Text style={[s.tabText, {flexShrink: 1, textAlign: 'center'}, tab === i && s.active]}>{name}</Text>
          </Pressable>
        ))}
      </View>
      {/* Mount lazily and retain each view for this decision only. The parent
          keys Play to the seat, request and legal choices. */}
      <View style={s.grow}>
        {mounted.map(i => (
          <Layer key={i} hidden={tab !== i} under={props.covered}>
            {i === 0 && view.waitingFor ? (
              <>
                <Layer hidden={!!props.confirmMove}>
                  <Turn {...props} refresh={refresh} active={tab === i && !props.confirmMove && !props.covered} prompt={view.waitingFor} turn={turn} update={update} />
                </Layer>
                {props.confirmMove && <Unconfirmed {...props} refresh={refresh} active={tab === i} />}
              </>
            ) : (
              <>
                {i === 2 ? <Hand view={view} draft={turn.draft} onChoose={chooseCard} refresh={refresh} active={tab === i} /> : (
                  // Mars starts with a title, not a control, and its whole map must fit on one screen.
                  <ScrollView refreshControl={refresh('tab' + i)} scrollsToTop={tab === i} style={s.grow}
                    contentContainerStyle={[s.content, i === 1 && {paddingTop: 8}]}
                    keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
                    {i === 0 ? <Waiting view={view} onCards={() => setTab(2)} onMars={() => setTab(1)}
                      onPlayers={() => setTab(3)} onActivity={props.onActivity} />
                      : i === 1 ? <Mars view={view} onChoose={chooseGoal} />
                      : <Players view={view} />}
                  </ScrollView>
                )}
                {props.notice}
              </>
            )}
          </Layer>
        ))}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  screen: {flex: 1},
  grow: {flex: 1},
  hidden: {display: 'none'},
  // A browser would still let the Tab key reach a transparent button.
  offstage: Platform.OS === 'web' ? {visibility: 'hidden'} as object : {opacity: 0},
  content: {padding: layout.gutter, paddingBottom: 32, gap: 14},
  pinned: {paddingHorizontal: layout.gutter, paddingTop: 16, paddingBottom: 8, gap: 8, flexShrink: 1,
    borderBottomColor: c.line, borderBottomWidth: 1},
  section: {gap: 14},
  stack: {gap: 9},
  row: {flexDirection: 'row', alignItems: 'center', gap: 8},
  // The bar above already leaves a gap over the switch.
  sides: {flexDirection: 'row', gap: layout.gap, paddingHorizontal: layout.gap, paddingBottom: layout.gap},
  side: {flex: 1, minHeight: layout.tap, alignItems: 'center', justifyContent: 'center',
    backgroundColor: c.panel, borderRadius: layout.small},
  currentSide: {backgroundColor: c.primary},
  // Scrolled controls stop short of the tabs, so a thumb near the edge hits neither by mistake.
  tabs: {flexDirection: 'row', marginHorizontal: 12, marginBottom: 8, borderBottomColor: c.line, borderBottomWidth: 1},
  tab: {
    flexDirection: 'row',
    flex: 1,
    gap: 4,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 47,
    borderBottomWidth: 2,
    borderColor: 'transparent',
  },
  selectedTab: {borderColor: c.hot},
  tabText: {...display, color: c.muted, fontSize: size.body},
  panel: {padding: 16, borderRadius: layout.radius, gap: 8, backgroundColor: c.panel},
  heading: type.heading,
  strong: type.strong,
  small: type.small,
  body: type.body,
  mint: {fontSize: size.small, color: c.mint, fontWeight: '600'},
  active: {color: c.hot, fontWeight: '700'},
  progress: {gap: 3, minHeight: 44, justifyContent: 'center'},
  track: {height: 4, borderRadius: layout.small},
  footer: {
    borderTopColor: c.line,
    borderTopWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 8,
  },
  button: {
    borderRadius: layout.radius,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 12,
    minHeight: 52,
    backgroundColor: c.primary,
  },
  buttonLabel: {...type.strong, color: c.white, textAlign: 'center'},
  disabled: {backgroundColor: c.raised},
});
