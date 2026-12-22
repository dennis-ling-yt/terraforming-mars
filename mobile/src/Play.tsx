import React, {useRef, useState} from 'react';
import {AccessibilityInfo, Platform, Keyboard, ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, useWindowDimensions, View} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {messageText} from './game';
import type {Card, InputResponse, PlayerView, Prompt, Units} from './game';
import PlayForm, {activeChoice, CashSummary, Payment} from './PlayForm';
import type {TurnDraft} from './turnDraft';
import {GameHeader} from './GameHeader';
import {Goals} from './Goals';
import {Players, Waiting} from './Players';
import {CardList, CardRows} from './CardList';
import {GameIcon} from './GameIcon';
import {GlobalTracks} from './GlobalTracks';
import {Button, Revision} from './UI';
import {c, display, size, type, layout} from './design';
import {buttonTitle, child, decide, openingBudget, withChild, lossPreview, pairedAmount, resourceChoice, amount} from './decisions';
import type {Draft} from './decisions';
import PlayMap, {describe} from './PlayMap';

type Props = {
  view: PlayerView;
  onActivity: () => void;
  onBack: () => void;
  onMenu: () => void;
  onRefresh: () => Promise<void>;
  attemptedAction?: string;
  onSubmit: (input: InputResponse, title: string) => void;
  confirmMove?: () => void;
  busy: boolean;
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

function Hand({view, draft, onChoose, refreshControl}: {
  view: PlayerView; draft: Draft; onChoose?: (next: Draft) => void;
  refreshControl?: React.ReactElement<React.ComponentProps<typeof RefreshControl>>;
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
          const control = hidden && refreshControl
            ? React.cloneElement(refreshControl, {refreshing: false}) : refreshControl;
          return (
            <View key={key} collapsable={false} style={[StyleSheet.absoluteFill, hidden && hiddenSide]}
              pointerEvents={hidden ? 'none' : 'auto'} aria-hidden={hidden}>
              <ScrollView refreshControl={control} scrollsToTop={!hidden} style={s.grow} contentContainerStyle={[s.content, {paddingTop: 0}]}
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
            </View>
          );
        })}
      </View>
    </>
  );
}

// Keep both native scroll views laid out, and remove hidden browser controls from keyboard navigation.
const hiddenSide = Platform.OS === 'web' ? {opacity: 0, visibility: 'hidden'} : {opacity: 0};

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
  const [showSteps, setShowSteps] = useState(false);
  const {width, fontScale} = useWindowDimensions();
  const compact = width / fontScale < 365;
  const {name, price, spend, projects, balance} = openingBudget(view, prompt, draft);
  const title =
    step === 0
      ? 'Choose a corporation'
      : step === count - 1
        ? 'Buy project cards'
        : step === count
          ? 'Review your opening'
          : 'Choose two Preludes';
  return (
    <View style={s.section}>
      {compact && (
        <Pressable accessibilityRole="button" accessibilityState={{expanded: showSteps}}
          onPress={() => setShowSteps(!showSteps)} style={[s.row, {minHeight: 44}]}>
          <Text style={[s.mint, s.grow]}>Step {step + 1} of {count + 1} · {stageName(step, count)}</Text>
          <Ionicons name={showSteps ? 'chevron-up' : 'chevron-down'} size={18} color={c.mint} />
        </Pressable>
      )}
      {(!compact || showSteps) && <View style={compact ? s.stack : s.row}>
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
              onPress={() => {setShowSteps(false); go(i);}}
              style={[s.progress, !compact && s.grow]}>
              <View style={[s.track, {backgroundColor: step === i ? c.hot : seen && valid ? c.mint : c.line}]} />
              <Text style={[s.small, step === i && s.active]}>{stage}</Text>
              <Text style={[s.small, seen && valid && {color: c.mint}]}>{status}</Text>
            </Pressable>
          );
        })}
      </View>}
      <Text style={s.heading}>{title}</Text>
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

function Turn({view, refreshControl, onSubmit, onActivity, busy, prompt, turn, update, confirmMove, attemptedAction}: Props & {
  refreshControl?: React.ReactElement<React.ComponentProps<typeof RefreshControl>>;
  prompt: Prompt; turn: TurnDraft; update: (turn: TurnDraft) => void;
}) {
  const {step, draft, visited = [step]} = turn;
  const setStep = (n: number) => update({step: n, draft, visited: Array.from(new Set([...visited, step, n]))});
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
  const heading = useRef<React.ComponentRef<typeof Text>>(null);
  React.useEffect(() => {
    if (Platform.OS !== 'ios') return;
    const frame = requestAnimationFrame(() => {
      if (heading.current) AccessibilityInfo.sendAccessibilityEvent(heading.current, 'focus');
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  const {height, fontScale} = useWindowDimensions();
  if (confirmMove) {
    return (
      <ScrollView refreshControl={refreshControl} contentContainerStyle={s.content}>
        <View style={s.panel} accessibilityRole="alert">
          <Ionicons name="cloud-offline-outline" size={30} color={c.warning} />
          <Text style={s.heading}>Move unconfirmed</Text>
          {!!attemptedAction && <Text style={s.mint}>{attemptedAction}</Text>}
          <Text style={s.body}>Your move may have gone through. Tap Refresh game to check.</Text>
          <Button label="Refresh game" testID="turn.refresh" icon="refresh-outline" onPress={confirmMove} disabled={busy} />
        </View>
      </ScrollView>
    );
  }
  const choice = activeChoice({view, prompt, draft, onChange: setDraft});
  const project = choice.prompt.type === 'projectCard'
    ? choice.prompt.cards?.find((card) => card.name === choice.draft.cards?.[0] && !card.isDisabled)
    : undefined;
  const paying = !!project || choice.prompt.type === 'payment';
  // When the counters need more than the compact panel, give them the full
  // turn scroll area. Keep the cash summary and submit button outside it.
  const expandedPayment = paying && height / fontScale < 780;
  const space = choice.prompt.type === 'space' && choice.prompt.spaces?.includes(choice.draft.value ?? '')
    ? view.game.spaces.find((s) => s.id === choice.draft.value)
    : undefined;
  const opening = prompt.type === 'initialCards';
  const count = prompt.options?.length ?? 0;
  const review = opening && step === count;
  const progress = opening && !review;
  const result = progress
    ? decide(view, prompt.options![step], child(draft, step))
    : decide(view, prompt, draft);
  const budget = opening ? openingBudget(view, prompt, draft) : undefined;
  const over = budget?.balance !== undefined && budget.balance < 0;
  const needsProjects = review && !visited.includes(count - 1);
  const disabled = needsProjects || busy || !result.response || (over && step === count - 1);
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
  return (
    <>
      {expandedPayment && <ScrollView refreshControl={refreshControl} style={s.grow} contentContainerStyle={s.content}>
        <Payment {...choice} card={project} pinned />
      </ScrollView>}
      <ScrollView key={step} ref={scroller} refreshControl={expandedPayment ? undefined : refreshControl} contentContainerStyle={s.content}
        style={[s.grow, expandedPayment && s.hidden]}>
        <View ref={origin} collapsable={false} style={s.section}>
          {opening ? (
            <Opening
              view={view}
              prompt={prompt}
              draft={draft}
              onChange={setDraft}
              step={step}
              visited={visited}
              go={setStep}
            />
          ) : (
            <>
              {prompt.sourceCard && <Text style={s.mint}>{prompt.sourceCard}</Text>}
              <Text ref={heading} accessible accessibilityRole="header" style={s.heading}>{messageText(prompt.title, view).trim() || 'Your turn'}</Text>
              {view.recap && (
                <View style={paying ? s.hidden : undefined}>
                  <Recap recap={view.recap} onActivity={onActivity} />
                </View>
              )}
              <PlayForm partRefs={parts.current} view={view} prompt={prompt} draft={draft} onChange={setDraft} pinned />
            </>
          )}
        </View>
      </ScrollView>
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
          {needsProjects && <Pressable accessibilityRole="button" onPress={() => setStep(count - 1)} style={{minHeight: 44, justifyContent: 'center'}}>
            <Text style={s.mint}>Review Projects before confirming</Text>
          </Pressable>}
          {paying && <CashSummary {...choice} card={project} />}
          {space && <Text style={s.mint} accessibilityLiveRegion="polite">{describe(space, view)}</Text>}
          {budget && budget.balance !== undefined && (
            <Text style={over ? s.active : s.mint} accessibilityLiveRegion="polite">
              {over
                ? `Over budget by ${-budget.balance} M€`
                : `${budget.balance} M€ ${budget.name === 'Luna Trade Federation' ? 'in buying power' : 'after purchases'}  ·  ${budget.projects.length} project${budget.projects.length === 1 ? '' : 's'}`}
            </Text>
          )}
          {!!result.issue && (
            <Text accessibilityLiveRegion="polite" style={paying ? s.active : s.small}>
              {result.issue}
            </Text>
          )}
        </ScrollView>
        <Pressable
          accessibilityRole="button"
          testID="turn.submit"
          accessibilityState={{disabled}}
          disabled={disabled}
          onPress={() => {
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
  const {fontScale, width} = useWindowDimensions();
  const [pulling, setPulling] = useState(false);
  const refreshControl = Platform.OS === 'web' ? undefined : (
    <RefreshControl refreshing={pulling} tintColor={c.hot} onRefresh={async () => {
      if (props.busy || pulling) return;
      setPulling(true);
      try {
        await props.onRefresh();
      } finally {
        setPulling(false);
      }
    }} />
  );
  const narrow = width / fontScale < 365;
  const setTab = (i: number) => {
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
      {mounted.map(i => (
        <View key={i} style={[s.grow, tab !== i && s.hidden]} accessibilityElementsHidden={tab !== i}>
          {i === 0 && view.waitingFor ? (
            <Turn {...props} refreshControl={tab === i ? refreshControl : undefined} prompt={view.waitingFor} turn={turn} update={update} />
          ) : i === 2 ? (
            <Hand view={view} draft={turn.draft} onChoose={chooseCard} refreshControl={tab !== i && refreshControl
              ? React.cloneElement(refreshControl, {refreshing: false}) : refreshControl} />
          ) : (
            <ScrollView refreshControl={tab === i ? refreshControl : undefined} style={s.grow} contentContainerStyle={s.content}
              keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
              {i === 0 ? <Waiting view={view} onCards={() => setTab(2)} onMars={() => setTab(1)}
                onPlayers={() => setTab(3)} onActivity={props.onActivity} />
                : i === 1 ? <Mars view={view} onChoose={chooseGoal} />
                : <Players view={view} />}
            </ScrollView>
          )}
        </View>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  screen: {flex: 1},
  grow: {flex: 1},
  hidden: {display: 'none'},
  content: {padding: layout.gutter, paddingBottom: 32, gap: 14},
  section: {gap: 14},
  stack: {gap: 9},
  row: {flexDirection: 'row', alignItems: 'center', gap: 8},
  sides: {flexDirection: 'row', gap: layout.gap, padding: layout.gap},
  side: {flex: 1, minHeight: layout.tap, alignItems: 'center', justifyContent: 'center',
    backgroundColor: c.panel, borderRadius: layout.small},
  currentSide: {backgroundColor: c.primary},
  tabs: {flexDirection: 'row', marginHorizontal: 12, borderBottomColor: c.line, borderBottomWidth: 1},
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
