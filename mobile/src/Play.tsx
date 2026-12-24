import React, {useRef, useState} from 'react';
import {AccessibilityInfo, Keyboard, Platform, ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, useWindowDimensions, View} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {messageText} from './game';
import type {Card, InputResponse, PlayerView, Prompt, Units} from './game';
import PlayForm, {activeChoice, CashSummary, ChosenAction, Payment, useTallSummary} from './PlayForm';
import {pressGuard, pressTime, type TurnDraft} from './turnDraft';
import {cardInfo} from './cards';
import {currentProjects} from './cardAdvice';
import {CardRow, ChosenCard, Covered} from './CardRow';
import {type Route, type Preview, type PreviewRecovery} from './moveFlow';
import {StagedMove} from './StagedMove';
import {GameHeader} from './GameHeader';
import {Goals} from './Goals';
import {Players, Waiting} from './Players';
import {CardList, CardRows, ProjectAdvice, type HandFilters} from './CardList';
import type {GridAnchor} from './Mosaic';
import {GameIcon} from './GameIcon';
import {GlobalTracks} from './GlobalTracks';
import {Button, Revision} from './UI';
import {c, size, smallCard, type, layout} from './design';
import {cardGrid, openingLocked, referenceProjects, placementTarget, type PlacementLink} from './presentation';
import {Glass} from './Glass';
import {buttonTitle, child, decide, openingBudget, withChild, lossPreview, pairedAmount, resourceChoice, amount} from './decisions';
import type {Draft} from './decisions';
import PlayMap, {describe, MapMode} from './PlayMap';

type Props = {
  view: PlayerView;
  hand?: HandFilters & {anchor: GridAnchor};
  onActivity: () => void;
  onBack: () => void;
  onRematch: () => void;
  delayed?: boolean;
  title: string;
  placement?: PlacementLink;
  clearPlacement: () => void;
  onPreviewFailure: (error: unknown) => PreviewRecovery;
  onPreview: (actions: InputResponse[]) => Promise<Preview>;
  onRefresh: () => Promise<void>;
  attemptedAction?: string;
  onSubmit: (input: InputResponse, title: string) => void;
  confirmMove?: () => void;
  notice?: React.ReactNode;
  busy: boolean;

  // Set while Activity covers the game.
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

function Hand({view, draft, onChoose, refresh, active, side, setSide, browsing}: {
  browsing?: Props['hand'];
  side: 'board' | 'hand';
  setSide: (side: 'board' | 'hand') => void;
  view: PlayerView; draft: Draft; onChoose?: (route: Route) => void;
  refresh: Refresh; active: boolean;
}) {
  const handScroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const boardScroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const handAnchor = useRef<GridAnchor>({offset: 0});
  const boardAnchor = useRef<GridAnchor>({offset: 0});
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
          const scroll = key === 'hand' ? {ref: handScroll, anchor: browsing?.anchor ?? handAnchor.current}
            : {ref: boardScroll, anchor: boardAnchor.current};
          return (
            <Layer key={key} hidden={hidden}>
              <ScrollView refreshControl={refresh('cards.' + key)} scrollsToTop={active && !hidden} style={s.grow}
                ref={scroll.ref} onScroll={e => { scroll.anchor.offset = e.nativeEvent.contentOffset.y; }} scrollEventThrottle={16}
                contentContainerStyle={[s.content, {paddingTop: 0, paddingBottom: 95}]}
                keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
                {key === 'hand' ? (
                  <>
                    <Cards cards={view.preludeCardsInHand} title="Preludes" />
                    <CardList view={view} cards={view.cardsInHand} mode="hand" hand={browsing} scroll={scroll} draft={draft} onChoose={onChoose} />
                    <Cards cards={view.draftedCards} title="Drafted" />
                    {!hand && <Text style={s.body}>{board ? 'No cards in hand.'
                      : 'Your cards will appear here after your opening selection.'}</Text>}
                  </>
                ) : (
                  <>
                    <CardList view={view} cards={view.thisPlayer.tableau} mode="played" scroll={scroll} draft={draft} onChoose={onChoose} />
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

function Mars({view, onChoose, highlight, dismiss, scroll, reading}: {reading:boolean; highlight?:string; dismiss:()=>void; scroll:(y:number)=>void; view: PlayerView; onChoose?: (draft: Draft) => void}) {
  return (
    <View style={s.section}>
      <GlobalTracks game={view.game} />
      <View onLayout={event => scroll(event.nativeEvent.layout.y)}>
        <PlayMap view={view} highlight={highlight} dismiss={dismiss}/>
      </View>
      <Goals reading={reading} view={view} onChoose={onChoose} />
    </View>
  );
}

function stageName(index: number, count: number) {
  if (index === 0) return 'Corporation';
  if (index === count - 1) return 'Projects';
  if (index === count) return 'Review';
  return 'Preludes';
}

function StandardProjects({name, back}: {name?: string; back: () => void}) {
  return (
    <View style={s.stack}>
      <Pressable accessibilityRole="button" onPress={back} style={s.return}>
        <Revision label="Back to opening" />
      </Pressable>
      <Text accessibilityRole="header" style={s.heading}>Standard projects</Text>
      <Text style={s.body}>{name === 'ThorGate' ? 'ThorGate preview · Power Plant costs 3 M€ less.' : 'Printed prices · Effects can change the cost.'}</Text>
      <CardRows rows={referenceProjects(name).map(card => ({card}))} />
    </View>
  );
}

function Opening({
  view,
  prompt,
  draft,
  onChange,
  parts,
  review,
  go,
}: {
  view: PlayerView;
  prompt: Prompt;
  draft: Draft;
  onChange: (draft: Draft) => void;
  parts: Map<number, React.ComponentRef<typeof View>>;
  review: boolean;
  go: (n: number) => void;
}) {
  const options = prompt.options ?? [];
  const count = options.length;
  const {name, price, spend, projects, balance} = openingBudget(view, prompt, draft);
  const {width, fontScale} = useWindowDimensions();
  const grid = cardGrid(width, fontScale);
  const funds = name && balance !== undefined && (
    <View style={[s.panel, {padding: 10, gap: 5, flexShrink: 1}]}>
      <Text style={s.body}>Starts with {balance + spend - (name === 'Luna Trade Federation' ? 20 : 0)} M€</Text>
              {name === 'Luna Trade Federation' && <Text style={s.body}>Plus up to 20 M€ from starting titanium. Choose payment later.</Text>}
      <Text style={s.body}>{projects.length} × {price} M€ = {spend} M€ for projects</Text>
      <Text style={s.mint}>{balance + spend} M€ − {spend} M€ = {balance} M€ {name === 'Luna Trade Federation' ? 'in buying power' : 'left'}</Text>
      <Text style={s.small}>Prelude effects apply later.</Text>
    </View>
  );
  return (
    <View style={s.section}>
      <Text accessibilityRole="header" style={s.heading}>{review ? 'Review your opening' : 'Opening deal'}</Text>
      {review ? (
        <>
          {options.map((option, i) => {
            const selected = child(draft, i).cards ?? [];
            const cards = (option.cards ?? []).filter(card => selected.includes(card.name));
            return (
              <View key={i} style={s.stack} testID={'review.' + i}>
                <Pressable accessibilityRole="button" accessibilityLabel={'Edit ' + stageName(i, count)}
                  testID={'review.edit.' + i} style={[s.row, {minHeight: layout.tap}]} onPress={() => go(i)}>
                  <Text style={[s.strong, s.grow]}>{stageName(i, count)} · {cards.length}</Text>
                  <Revision label="Edit" />
                </Pressable>
                {i === 0 && cards.length === 1 && funds ? (
                  <View style={grid.count === 3 ? [s.row, {alignItems: 'flex-start'}] : s.stack}>
                    <CardRow card={cards[0]} width={grid.width} measurements={smallCard} />
                    {funds}
                  </View>
                ) : cards.length ? <CardRows rows={cards.map(card => ({card, openingPrice: i === count - 1 ? price : undefined}))} /> :
                  <Text style={s.body}>{i === count - 1 ? 'No projects' : 'Selection required'}</Text>}
              </View>
            );
          })}
          {!projects.length && (
            <Text style={s.active}>You’re starting without buying any project cards.</Text>
          )}
        </>
      ) : (
        options.map((option, i) => (
          <View key={i} collapsable={false} style={s.stack} ref={node => {
            if (node) parts.set(i, node);
            else parts.delete(i);
          }}>
            <View style={[s.row,{flexWrap:'wrap',justifyContent:'space-between'}]}>
              <Text accessibilityRole="header" style={type.heading}>{stageName(i,count)}</Text>
              <Text style={type.strong} accessibilityLiveRegion="polite">
                {child(draft,i).cards?.length ?? 0} of {option.max}
                {i === count - 1 ? ' · ' + price + ' M€ each' : ''}
              </Text>
            </View>
            <PlayForm opening openingPrice={i === count - 1 ? price : undefined} view={view} prompt={option} draft={child(draft, i)}
              onChange={next => onChange(withChild(draft, i, next))} />
          </View>
        ))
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
        <Text style={[s.strong, s.grow]}>Recap</Text>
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
          <Text style={s.body}>Your move may have gone through. Check its status before trying again.</Text>
          <Button label="Check move" testID="turn.refresh" icon="refresh-outline" onPress={() => confirmMove?.()} disabled={busy} />
        </View>
      </ScrollView>
      {notice}
    </>
  );
}

function Turn({reference, view, refresh, active, notice, onSubmit, onActivity, busy, prompt, turn, update, confirmMove, returnToCards}: Props & {
  reference: () => void; returnToCards: () => void; refresh: Refresh; active: boolean; prompt: Prompt; turn: TurnDraft; update: (turn: TurnDraft) => void;
}) {
  const {step, draft} = turn;
  const [mapList, setMapList] = useState(false);
  const edit = useRef<number | undefined>(undefined);
  const setStep = (n: number) => {
    edit.current = n;
    update({...turn, step: 0});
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
  const choice = activeChoice({view, prompt, draft, onChange: setDraft});
  const project = choice.prompt.type === 'projectCard'
    ? choice.prompt.cards?.find((card) => card.name === choice.draft.cards?.[0] && !card.isDisabled)
    : undefined;
  const paying = !!project || choice.prompt.type === 'payment';
  const tight = height / fontScale < 780;
  // When the counters need more than the compact panel, give them the full
  // turn scroll area. Keep the cash summary and submit button outside it.
  const expandedPayment = !!project || paying && height / fontScale < 900;
  const endMove = () => {
    update({step, draft: {}});
    if (turn.from) returnToCards();
  };
  const returnTo = turn.from ? {label: turn.from === 'hand' ? 'Back to hand' : 'Back to my board', back: endMove}
    : project ? {label: choice.prompt.title === 'Standard projects' ? 'Back to standard projects' : 'Back to projects',
      back: () => choice.onChange({})}
    : undefined;
  // Without a card to name, the payment needs the decision's own title.
  const titledPayment = expandedPayment && !project;
  // Very large text leaves no room for both, so the summary scrolls with the counters.
  const tallSummary = useTallSummary();
  const summaryInside = expandedPayment && tallSummary;
  // Keep the controls that change this screen out of the scroll area, where they
  // would slide up to the tab bar. A small screen needs that height for the choices.
  const payable = choice.prompt.type === 'projectCard' || choice.prompt.type === 'payment';
  const chosen = !project && !tight && prompt.type === 'or' && draft.index !== undefined ? prompt.options?.[draft.index] : undefined;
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
  const result = decide(view, prompt, draft);
  const budget = opening ? openingBudget(view, prompt, draft) : undefined;
  const over = budget?.balance !== undefined && budget.balance < 0;
  const disabled = busy || ((!opening || review) && !result.response);
  const title = review ? 'Confirm opening' : opening ? 'Review opening' : buttonTitle(prompt, draft, view);
  React.useLayoutEffect(() => {
    if (review || edit.current === undefined) return;
    focusPart(edit.current);
    edit.current = undefined;
  }, [review]);
  const candidate = project ?? (choice.prompt.type === 'card' && choice.draft.cards?.length === 1
    ? choice.prompt.cards?.find(card => card.name === choice.draft.cards?.[0]) : undefined);
  const loss = lossPreview(choice.prompt, view);
  const compound = choice.prompt.type === 'and' ? choice.prompt.options : undefined;
  const quantity = pairedAmount(choice.prompt, choice.draft);
  const short = height / fontScale < 600;
  const swapped = expandedPayment;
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
      {(!!chosen || mapPinned) && <View style={s.pinned}>
        {!!chosen && <ChosenAction option={chosen} view={view} label={returnTo?.label} onChange={endMove} />}
        {mapPinned && <MapMode list={mapList} onChange={changeMapList} />}
      </View>}
      <View style={s.grow}>
        <Layer hidden={swapped}>
          <ScrollView key={step} ref={scroller} refreshControl={refresh('turn' + step)} scrollsToTop={active && !swapped} contentContainerStyle={s.content}
            onLayout={e => resized(e.nativeEvent.layout.height)}
            onScroll={e => { offset.current = e.nativeEvent.contentOffset.y; }} scrollEventThrottle={16} style={s.grow}>
            <View ref={origin} collapsable={false} style={s.section}>
              {opening ? (
                <Opening view={view} prompt={prompt} draft={draft} onChange={setDraft}
                  review={review} go={setStep} parts={parts.current} />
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
                        choicePinned={!!chosen || !!project} returnTo={returnTo} mapMode={{list: mapList, onChange: changeMapList, fixed: mapPinned}} />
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
          <Payment {...choice} returnTo={returnTo} card={project} pinned={!summaryInside} issue={result.issue} covers={active} />
        </ScrollView>}
      </View>
      {notice}
      <View style={[s.footer, short && {paddingVertical: 5, gap: 4}]}>
        {paying && !expandedPayment && (
          <ScrollView key="payment" scrollsToTop={false} style={{maxHeight: 228 * fontScale}} nestedScrollEnabled>
            <Payment {...choice} returnTo={returnTo} card={project} pinned />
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
          {!!candidate?.commitWarning && !candidate.stage && <Text style={s.active}>{candidate.commitWarning}</Text>}
          {!!loss && <Text style={choice.prompt.loss?.target === view.color ? s.active : s.mint}>{loss}</Text>}
          {paying && !summaryInside && <CashSummary {...choice} card={project} issue={result.issue} />}
          {space && <Text style={s.mint} accessibilityLiveRegion="polite">{describe(space, view)}</Text>}
          {budget && <View style={[s.row,{flexWrap:'wrap',justifyContent:'space-between'}]}>
            {budget.balance === undefined ? <Text style={s.small}>Choose a corporation</Text> : (
              <Text style={over ? s.active : s.mint} accessibilityLiveRegion="polite">
                {over ? `Over budget by ${-budget.balance} M€`
                  : `${budget.balance} M€ ${budget.name === 'Luna Trade Federation' ? 'in buying power' : 'left'}`}
              </Text>
            )}
            <Pressable testID="opening.browse.2" accessibilityRole="button" onPress={reference} style={[s.return,s.row]}>
              <Ionicons name="book-outline" size={18} color={c.revision}/>
              <Text style={[s.mint,{color:c.revision}]}>Standard projects</Text>
            </Pressable>
          </View>}
          {!!result.issue && !paying && (
            <Text accessibilityLiveRegion="polite" style={s.small}>
              {result.issue}
            </Text>
          )}
        </ScrollView>
        {review && (
          <Pressable testID="opening.back" accessibilityRole="button" onPress={() => setStep(0)}
            disabled={busy} style={s.return}>
            <Revision label="Edit opening" />
          </Pressable>
        )}
        <Pressable
          accessibilityRole="button"
          testID="turn.submit"
          accessibilityState={{disabled}}
          disabled={disabled}
          onPress={e => {
            // A double tap must not also answer the step or decision it opens.
            if (!pressGuard.accept(pressTime(e))) return;
            if (opening && !review) {
              const first = prompt.options?.findIndex((option, i) => !decide(view, option, child(draft, i)).response);
              if (!result.response) focusPart(first !== undefined && first >= 0 ? first : count - 1);
              else update({step: count, draft});
            } else if (result.response && candidate?.stage) {
              update({...turn, plan: {name: candidate.name, actions: [result.response], steps: []}});
            } else if (result.response) onSubmit(result.response, title);
          }}
          style={({pressed}) => [s.button, disabled && s.disabled, pressed && {opacity: 0.75}]}
        >
          {busy ? (
            <ActivityIndicator color={c.white} />
          ) : (
            <Text style={[s.buttonLabel, disabled && {color: c.muted}]}>{candidate?.stage ? 'Continue · ' + candidate.name : title}</Text>
          )}
        </Pressable>
      </View>
    </>
  );
}

export default function Play(props: Props) {
  const {view, hand} = props;
  React.useLayoutEffect(() => {
    if (!hand?.filters.tags.length) return;
    const tags = hand.filters.tags.filter(tag => view.cardsInHand.some(card => cardInfo(card.name).tags.includes(tag)));
    if (tags.length !== hand.filters.tags.length) hand.change({...hand.filters, tags});
  }, [hand, view.cardsInHand]);
  const [tab, setActive] = useState(0);
  const [turn, setTurn] = useState<TurnDraft>(() => props.initial ?? {step: 0, draft: {}});
  const [side, setSide] = useState<'board' | 'hand'>(turn.from === 'played' ? 'board' : 'hand');
  const [mounted, setMounted] = useState(() => turn.from ? [0, 2] : [0]);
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
  const locked = openingLocked(view);
  const current = !props.delayed && !props.confirmMove;
  const projects = React.useMemo(() => currentProjects(view, current), [view, current]);

  const setTab = (i: number) => {
    if (i === 2 && locked) return;
    // The tab being left stays mounted, so its search field would keep the keyboard open.
    Keyboard.dismiss();
    setMounted(current => current.includes(i) ? current : [...current, i]);
    setReplace(undefined);
    if (i !== 1 && props.placement) props.clearPlacement();
    setActive(i);
  };
  const map = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [reading, setReading] = useState(false);
  const mapTop = useRef(0);
  const highlight = props.placement && placementTarget(view.game.spaces, props.placement);
  React.useLayoutEffect(() => {
    if (!props.placement) return;
    if (!highlight) return props.clearPlacement();
    setTab(1);
    map.current?.scrollTo({y:mapTop.current,animated:false});
    const space = view.game.spaces.find(space => space.id === highlight);
    if (space) AccessibilityInfo.announceForAccessibility?.(describe(space,view));
  },[props.placement,highlight]);
  const update = (next: TurnDraft) => {
    setTurn(next);
    props.save(next);
  };
  const chooseGoal = props.busy || props.confirmMove || turn.plan || turn.draft.index !== undefined ? undefined : (next: Draft) => {
    update({...turn, draft: {...turn.draft, ...next, children: {...turn.draft.children, ...next.children}}});
    setTab(0);
  };
  const [replace, setReplace] = useState<Route>();
  const chooseCard = props.busy || props.confirmMove ? undefined : (route: Route) => {
    if (route.conflict) return setReplace(route);
    if (!route.resume) update({step: 0, draft: route.draft, from: route.from});
    setTab(0);
  };
  const returnToCards = () => {
    setSide(turn.from === 'played' ? 'board' : 'hand');
    setTab(2);
  };
  const cancelPlan = () => {
    update({step: 0, draft: {}});
    if (turn.from) returnToCards();
  };
  return (
    <View style={s.screen}>
      <GameHeader retry={props.delayed && !props.confirmMove && !props.busy ? props.onRefresh : undefined} view={view} busy={props.busy} title={props.title} onBack={props.onBack} onActivity={props.onActivity} />
      {/* Mount lazily and retain each view for this decision only. The parent
          keys Play to the seat, request and legal choices. */}
      {replace && !props.confirmMove && <ScrollView contentContainerStyle={s.content}>
        <Text style={s.heading}>Replace {replace.conflict}?</Text>
        <Text style={s.body}>Starting {replace.name} clears the current selection, payment and targets.</Text>
        <Button testID="draft.resume" label={'Resume ' + replace.conflict} soft onPress={() => setTab(0)} />
        <Button testID="draft.replace" disabled={props.busy} label={'Replace with ' + replace.name} onPress={() => {
          update({step: 0, draft: replace.draft, from: replace.from});
          setTab(0);
        }} />
        <Button soft label="Keep browsing" onPress={() => setReplace(undefined)} />
      </ScrollView>}
      <View style={[s.grow, !!replace && s.hidden, ((tab === 0 && !!view.waitingFor) || !!props.notice) && {marginBottom: 72}]}>
        <ProjectAdvice value={projects}>{mounted.map(i => (
          <Layer key={i} hidden={tab !== i} under={props.covered}>
            {i === 0 && view.waitingFor ? (
              <>
                <Layer hidden={!!props.confirmMove || !!turn.plan}>
                  <Turn {...props} reference={() => setTab(4)} returnToCards={returnToCards} refresh={refresh} active={tab === i && !turn.plan && !props.confirmMove && !props.covered} prompt={view.waitingFor} turn={turn} update={update} />
                </Layer>
                {turn.plan && !props.confirmMove && <StagedMove
                  plan={turn.plan} view={view} preview={props.onPreview} busy={props.busy}
                  recover={props.onPreviewFailure} refresh={props.onRefresh}
                  update={plan => update({...turn, plan})} cancel={cancelPlan}
                  submit={props.onSubmit} notice={props.notice} />}
                {props.confirmMove && <Unconfirmed {...props} refresh={refresh} active={tab === i} />}
              </>
            ) : (
              <>
                {i === 2 ? <Hand side={side} setSide={setSide} view={view} browsing={hand} draft={turn.draft} onChoose={chooseCard} refresh={refresh} active={tab === i} /> : (
                  <ScrollView onScroll={i === 1 ? e => setReading(e.nativeEvent.contentOffset.y > 10) : undefined}
                    ref={i === 1 ? map : undefined} refreshControl={refresh('tab' + i)} scrollsToTop={tab === i} style={s.grow}
                    contentContainerStyle={[s.content, {paddingBottom: 95}, i === 1 && {paddingTop: 8}]}
                    keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
                    {i === 0 ? <Waiting view={view} onRematch={props.onRematch} onCards={() => setTab(2)} onMars={() => setTab(1)}
                      onPlayers={() => setTab(3)} onActivity={props.onActivity} />
                      : i === 1 ? <Mars reading={reading} view={view} onChoose={chooseGoal} highlight={highlight} dismiss={props.clearPlacement}
                        scroll={y => {
                          mapTop.current = y;
                          if (highlight) map.current?.scrollTo({y,animated:false});
                        }}/>
                      : i === 4 ? <StandardProjects back={() => setTab(0)} name={view.waitingFor && openingBudget(view, view.waitingFor, turn.draft).name} /> : <Players view={view} />}
                  </ScrollView>
                )}
                {props.notice}
              </>
            )}
          </Layer>
        ))}</ProjectAdvice>
      </View>
      <Glass style={s.tabs}>
        {tabs.map(([name, icon], i) => {
          const selected = tab === i || (i === 0 && tab === 4);
          const disabled = i === 2 && locked;
          return <Pressable key={name} testID={`tab.${i}`} accessibilityRole="tab"
            accessibilityLabel={name}
            accessibilityState={{selected,disabled}} disabled={disabled}
            accessibilityHint={disabled ? 'Available when you have cards' : undefined}
            onPress={() => setTab(i)}
            style={({pressed}) => [s.tab, selected && s.selectedTab, (disabled || pressed) && {opacity:0.45}]}>
            <GameIcon name={icon} size={21} color={selected ? c.hot : c.white} />
            <Text style={[s.tabText, selected && {color:c.hot}]}>{name}</Text>
          </Pressable>;
        })}
      </Glass>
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
  tabs: {position:'absolute', bottom:5, left:12, right:12, flexDirection:'row', padding:4, borderRadius:36},
  tab: {flex:1, gap:3, alignItems:'center', justifyContent:'center', minHeight:52, borderRadius:30},
  selectedTab: {backgroundColor:c.lens},
  tabText: {color:c.white, fontSize:size.caption, textAlign:'center'},
  panel: {padding: 16, borderRadius: layout.radius, gap: 8, backgroundColor: c.panel},
  heading: type.heading,
  strong: type.strong,
  small: type.small,
  body: type.body,
  mint: {fontSize: size.small, color: c.mint, fontWeight: '600'},
  active: {color: c.hot, fontWeight: '700'},
  return: {minHeight: layout.tap, alignItems: 'center', justifyContent: 'center'},
  footer: {
    borderTopColor: c.line,
    borderTopWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 8,
  },
  button: {
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 12,
    minHeight: 52,
    backgroundColor: c.primary,
  },
  buttonLabel: {...type.strong, color: c.white, textAlign: 'center'},
  disabled: {backgroundColor: c.raised},
});
