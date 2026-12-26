import React, {useRef, useState} from 'react';
import {AccessibilityInfo, Keyboard, Platform, ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, useWindowDimensions, View} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {messageText} from './game';
import type {Card, InputResponse, PlayerView, Prompt, PublicPlayer, Units} from './game';
import PlayForm, {activeChoice, CashSummary, ChosenAction, Payment, useTallSummary} from './PlayForm';
import {draftPrompt, pressGuard, pressTime, type TurnDraft} from './turnDraft';
import {cardInfo} from './cards';
import {currentProjects} from './cardAdvice';
import {ProjectAdvice, CardRow, ChosenCard, Covered, useDetailFocus, useSheet} from './CardRow';
import {FilterSheet} from './FilterSheet';
import {type Route, type Preview, type PreviewRecovery} from './moveFlow';
import {StagedMove} from './StagedMove';
import {GameHeader} from './GameHeader';
import {Goals} from './Goals';
import {BoardSummary, Seats, Waiting} from './Players';
import {CardList, CardRows, type BoardState, type HandFilters} from './CardList';
import {useCardGrid, type GridAnchor} from './Mosaic';
import {GlobalTracks} from './GlobalTracks';
import {Button, Revision} from './UI';
import {c, size, type, layout} from './design';
import {openingLocked, referenceProjects, placementTarget, type PlacementLink} from './presentation';
import {Glass, GlassControl, TabSelector} from './Glass';
import {buttonTitle, child, decide, selectedProject, openingBudget, withChild, lossPreview, pairedAmount, resourceChoice, amount} from './decisions';
import {isStandardPicker} from './turnGuide';
import type {Draft} from './decisions';
import PlayMap, {describe, MapMode} from './PlayMap';

export type Browsing = {
  tab?: number;
  side?: 'hand' | 'board';
  rival?: string;
  boards: Map<string, BoardState>;
};

type Props = {
  view: PlayerView;
  browsing?: Browsing;
  decision?: string;
  hand?: HandFilters & {anchor: GridAnchor};
  onActivity: (visible?: boolean) => void;
  onBodyLayout?: (top: number) => void;
  onClearance?: (height: number) => void;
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
  onSubmit: (input: InputResponse, title: string, accepted?: () => void) => void;
  confirmMove?: () => void;
  notice?: React.ReactNode;
  busy: boolean;

  covered: boolean;
  initial?: TurnDraft;
  save: (value: TurnDraft) => void;
};
const tabInset = 4;
const tabs = [
  ['Turn', 'flash-outline'],
  ['Mars', 'planet-outline'],
  ['Cards', 'albums-outline'],
  ['History', 'time-outline'],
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

type Browse = {
  clearance: number; noticeHeight: number;
  view: PlayerView; player: PublicPlayer; select: (player: PublicPlayer) => void;
  draft: Draft; onChoose?: (route: Route) => void; refresh: Refresh; active: boolean; boards?: Browsing['boards'];
};

function boardKey(player: PublicPlayer) {
  return player.color + ':' + player.name;
}

function Board({view, player, select, active, refresh, draft, onChoose, boards, visible, clearance, noticeHeight}: Browse & {visible: boolean}) {
  const ref = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const key = boardKey(player);
  const state = useRef<BoardState>(boards?.get(key) ?? {anchor: {offset: 0}}).current;
  const [visited, setVisited] = useState(visible);
  React.useLayoutEffect(() => {
    if (visited) boards?.set(key, state);
    if (!visible || !player.tableau.length) state.reader = undefined;
  }, [boards, key, state, visited, visible, player.tableau]);
  if (!visited && !visible) return null;
  if (!visited) setVisited(true);
  const own = player.color === view.color;
  return (
    <Layer hidden={!visible}>
      <ScrollView testID={'board.' + player.color} refreshControl={refresh('board.' + player.color)}
        scrollsToTop={active && visible} style={s.grow} ref={ref} keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag" contentContainerStyle={[s.browse, {paddingBottom: clearance}]}
        onScroll={e => {state.anchor.offset = e.nativeEvent.contentOffset.y;}} scrollEventThrottle={16}>
        <BoardSummary view={view} player={player} select={select} />
        <CardList view={view} cards={player.tableau} mode="played" player={player} draft={draft}
          scroll={{ref, anchor: state.anchor, clearance, noticeHeight}} onChoose={own ? onChoose : undefined} boardState={state} />
        {!player.tableau.length && <Text style={s.body}>{own ? 'Cards you play will appear here.' : 'No cards played yet.'}</Text>}
      </ScrollView>
    </Layer>
  );
}

function PlayerCards({side, setSide, browsing, back, ...props}: Browse & {
  browsing?: Props['hand'];
  side: 'board' | 'hand';
  setSide: (side: 'board' | 'hand') => void;
  back: () => void;
}) {
  const {view, player, select, active, draft, onChoose, refresh} = props;
  const ref = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const local = useRef<GridAnchor>({offset: 0});
  const anchor = browsing?.anchor ?? local.current;
  const hand = view.cardsInHand.length + view.preludeCardsInHand.length + view.draftedCards.length;
  const sides = [['hand', 'Hand', hand], ['board', 'Board', view.thisPlayer.tableau.length]] as const;
  const own = player.color === view.color;
  const showHand = own && side === 'hand';
  const opening = openingLocked(view);
  const compare = (seat: PublicPlayer) => {
    if (seat.color === view.color) setSide('board');
    select(seat);
  };
  return (
    <>
      <Seats view={view} player={player} select={select} />
      {own && <View style={s.sides}>
        {sides.map(([key, label, count]) => (
          <GlassControl key={key} testID={'cards.side.' + key} accessibilityRole="tab"
            accessibilityState={{selected: key === side}} aria-selected={key === side}
            style={s.side}
            onPress={() => {Keyboard.dismiss(); setSide(key);}}>
            <Text style={[type.strong, key !== side && {color: c.muted}]}>{label} · {count}</Text>
          </GlassControl>
        ))}
      </View>}
      <View style={s.grow}>
        <Layer hidden={!showHand}>
          <ScrollView testID="cards.scroll" refreshControl={refresh('cards.hand')} scrollsToTop={active && showHand} style={s.grow}
            ref={ref} onScroll={e => {anchor.offset = e.nativeEvent.contentOffset.y;}} scrollEventThrottle={16}
            contentContainerStyle={[s.browse, {paddingBottom: props.clearance}]} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
            <Cards cards={view.preludeCardsInHand} title="Preludes" />
            <CardList view={view} cards={view.cardsInHand} mode="hand" hand={browsing} scroll={{ref, anchor, clearance: props.clearance, noticeHeight: props.noticeHeight}} draft={draft} onChoose={onChoose} />
            <Cards cards={view.draftedCards} title="Drafted" />
            {!hand && (opening ? <>
              <Text style={s.heading}>No cards yet</Text>
              <Text style={s.body}>Your cards will appear here after your opening selection.</Text>
              <Revision testID="cards.return" label="Return to Turn" onPress={back} />
            </> : <Text style={s.body}>No cards in hand.</Text>)}
          </ScrollView>
        </Layer>
        {[view.thisPlayer, ...view.players.filter(p => p.color !== view.color)].map(seat => (
          <Board key={boardKey(seat)} {...props} player={seat} select={compare}
            visible={!showHand && seat.color === player.color} />
        ))}
      </View>
    </>
  );
}

function Mars({view, onChoose, highlight, dismiss, viewport, reading, offset}: {
  offset: React.RefObject<number>;
  reading: boolean; highlight?: string; dismiss: () => void; viewport: React.ComponentProps<typeof PlayMap>['viewport'];
  view: PlayerView; onChoose?: (draft: Draft) => void;
}) {
  return (
    <View style={s.section}>
      <GlobalTracks game={view.game} />
      <PlayMap view={view} highlight={highlight} dismiss={dismiss} viewport={viewport} />
      <Goals reading={reading} scroll={viewport?.ref} offset={offset} view={view} onChoose={onChoose} />
    </View>
  );
}

function stageName(index: number, count: number) {
  if (index === 0) return 'Corporation';
  if (index === count - 1) return 'Projects';
  if (index === count) return 'Review';
  return 'Preludes';
}

function StandardProjects({name, close}: {name?: string; close: React.ComponentProps<typeof FilterSheet>['onClose']}) {
  return (
    <FilterSheet title="Standard projects" onClose={close}>
      <Text style={s.body}>{name === 'ThorGate' ? 'ThorGate preview · Power Plant costs 3 M€ less.' : 'Printed prices · Effects can change the cost.'}</Text>
      <CardRows flow="rows" rows={referenceProjects(name).map(card => ({card, reference: true}))} />
    </FilterSheet>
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
  const grid = useCardGrid(1);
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
                <Revision label="Edit" accessibilityLabel={'Edit ' + stageName(i, count)}
                  testID={'review.edit.' + i} onPress={() => go(i)}>
                  <Text style={[s.strong, s.grow]}>{stageName(i, count)} · {cards.length}</Text>
                </Revision>
                {i === 0 && cards.length === 1 && funds ? (
                  <View onLayout={grid.onLayout} style={grid.count === 3 ? [s.row, {alignItems: 'flex-start'}] : s.stack}>
                    <CardRow card={cards[0]} width={grid.width} measurements={grid.measurements} />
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

function Unconfirmed({refresh, active, notice, busy, confirmMove, attemptedAction, clearance}: Pick<Props, 'busy' | 'notice' | 'attemptedAction'> & {
  confirmMove: () => void;
  refresh: Refresh; active: boolean; clearance: number;
}) {
  return (
    <ScrollView testID="unconfirmed.scroll" refreshControl={refresh('unconfirmed')} scrollsToTop={active}
      style={s.grow} contentContainerStyle={[s.content, {paddingBottom: clearance}]}>
      <View style={s.panel} accessibilityRole="alert">
        <Ionicons name="cloud-offline-outline" size={30} color={c.warning} />
        <Text style={s.heading}>Move unconfirmed</Text>
        {!!attemptedAction && <Text style={s.mint}>{attemptedAction}</Text>}
        <Text style={s.body}>Your move may have gone through. Check its status before trying again.</Text>
        <Button label="Check move" testID="turn.refresh" icon="refresh-outline" onPress={confirmMove} disabled={busy} />
      </View>
      {notice}
    </ScrollView>
  );
}

function Turn({clearance, view, refresh, active, notice, onSubmit, onActivity, busy, prompt, turn, update, confirmMove, returnToCards}:
  Pick<Props, 'view' | 'notice' | 'onSubmit' | 'onActivity' | 'busy' | 'confirmMove'> & {
  clearance: number; returnToCards: () => void; refresh: Refresh; active: boolean; prompt: Prompt; turn: TurnDraft; update: (turn: TurnDraft) => void;
}) {
  const {step, draft} = turn;
  const [reference, showReference] = useSheet();
  const book = useDetailFocus(reference);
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
  const anchor = useRef<GridAnchor>({offset: 0}).current;
  const toForm = () => {
    if (!origin.current) return;
    form.current?.measureLayout(origin.current, (_, y) => {
      if (anchor.offset <= y) return;
      anchor.offset = y;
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
      const seen = top < anchor.offset + before && bottom > anchor.offset;
      if (!seen || bottom + layout.gap <= anchor.offset + next) return;
      scroller.current?.scrollTo({y: Math.min(top - layout.gap, bottom + layout.gap - next), animated: false});
    });
  };
  const {height, fontScale} = useWindowDimensions();
  const choice = activeChoice({view, prompt, draft, onChange: setDraft});
  const project = choice.prompt.type === 'projectCard' ? selectedProject(choice.prompt, choice.draft) : undefined;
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
    : project ? {label: isStandardPicker(choice.prompt) ? 'Back to standard projects' : 'Back to projects',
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
  const [footer, setFooter] = useState(0);
  const [viewport, setViewport] = useState(0);
  const inset = opening ? 0 : footer + clearance;
  const content = opening ? s.content : [s.content, {paddingBottom: inset + layout.gutter}];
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
  React.useLayoutEffect(() => resized(viewport - inset), [viewport, inset]);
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
          <ScrollView testID="turn.scroll" key={step} ref={scroller} refreshControl={refresh('turn' + step)}
            scrollsToTop={active && !swapped && !reference} contentContainerStyle={content}
            onLayout={e => setViewport(e.nativeEvent.layout.height)}
            keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
            onScroll={e => { anchor.offset = e.nativeEvent.contentOffset.y; }} scrollEventThrottle={16} style={s.grow}>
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
                        scroll={{ref: scroller, anchor, clearance: inset}}
                        choicePinned={!!chosen || !!project} returnTo={returnTo} mapMode={{list: mapList, onChange: changeMapList, fixed: mapPinned}} />
                    </ChosenCard>
                  </View>
                </>
              )}
            </View>
          </ScrollView>
        </Layer>
        {/* Drawn again after an unconfirmed move, so VoiceOver starts here again. */}
        {expandedPayment && !unconfirmed && <ScrollView refreshControl={refresh('payment')} scrollsToTop={active} style={StyleSheet.absoluteFill} contentContainerStyle={content}>
          {titledPayment && question}
          <Payment {...choice} returnTo={returnTo} card={project} pinned={!summaryInside} issue={result.issue} covers={active} />
        </ScrollView>}
      </View>
      <View testID={opening ? 'opening.panel' : 'turn.actions'}
        onLayout={opening ? undefined : e => setFooter(e.nativeEvent.layout.height)}
        style={[s.footer, short && {paddingVertical: 5, gap: 4},
          opening ? [s.opening, {paddingBottom: clearance}] : [s.dock, {bottom: clearance}]]}>
        {notice}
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
              <Text style={over ? s.active : s.strong} accessibilityLiveRegion="polite">
                {over ? `Over budget by ${-budget.balance} M€`
                  : `${budget.balance} M€ ${budget.name === 'Luna Trade Federation' ? 'in buying power' : 'left'}`}
              </Text>
            )}
            <Pressable ref={book} testID="opening.browse.2" accessibilityRole="button" disabled={busy}
              onPress={() => showReference(true)} style={({pressed}) => [s.return, s.row, (pressed || busy) && {opacity: 0.6}]}>
              <Ionicons name="book-outline" size={18} color={c.revision}/>
              <Text style={[s.strong,{color:c.revision,flexShrink:1}]}>Standard projects</Text>
            </Pressable>
          </View>}
          {!!result.issue && !paying && (
            <Text accessibilityLiveRegion="polite" style={s.small}>
              {result.issue}
            </Text>
          )}
        </ScrollView>
        {review && (
          <Revision testID="opening.back" label="Edit opening" onPress={() => setStep(0)} disabled={busy} />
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
            } else if (result.response) {
              onSubmit(result.response, title, draftPrompt(view) ? () => setDraft({}) : undefined);
            }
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
      {reference && budget && <StandardProjects name={budget.name} close={event => {
        pressGuard.record(event && pressTime(event));
        showReference(false);
      }} />}
    </>
  );
}

export default function Play(props: Props) {
  const {view, hand, browsing} = props;
  React.useLayoutEffect(() => {
    if (!hand?.filters.tags.length) return;
    const tags = hand.filters.tags.filter(tag => view.cardsInHand.some(card => cardInfo(card.name).tags.includes(tag)));
    if (tags.length !== hand.filters.tags.length) hand.change({...hand.filters, tags});
  }, [hand, view.cardsInHand]);
  const [tab, setActive] = useState(browsing?.tab ?? 0);
  const [typing, setTyping] = useState(false);
  React.useEffect(() => {
    if (tab !== 2 && tab !== 0) return;
    const show = Keyboard.addListener?.('keyboardWillShow', () => setTyping(true));
    const hide = Keyboard.addListener?.('keyboardWillHide', () => setTyping(false));
    return () => {
      show?.remove();
      hide?.remove();
      setTyping(false);
    };
  }, [tab]);
  const searching = (tab === 2 || tab === 0) && typing;
  const [newTurn, setNewTurn] = useState(tab !== 0 && !!view.waitingFor);
  React.useEffect(() => {
    if (newTurn) AccessibilityInfo.announceForAccessibility?.('Your turn');
  }, [newTurn]);
  const [rival, setRival] = useState(browsing?.rival);
  const viewed = rival ? view.players.find(player => boardKey(player) === rival) : undefined;
  if (rival && !viewed) setRival(undefined);
  const select = (player: PublicPlayer) => {
    Keyboard.dismiss();
    setRival(player.color === view.color ? undefined : boardKey(player));
  };
  const [turn, setTurn] = useState<TurnDraft>(() => props.initial ?? {step: 0, draft: {}});
  const [side, setSide] = useState(browsing?.side ?? (turn.from === 'played' ? 'board' : 'hand'));
  const [mounted, setMounted] = useState(() => tab !== 0 && tab !== 3 ? [0, tab] : turn.from ? [0, 2] : [0]);

  const bottom = Math.max(useSafeAreaInsets().bottom, layout.gap);
  const [barHeight, setBarHeight] = useState(62);
  const clearance = searching ? layout.gap : bottom + barHeight + 12;
  const [noticeHeight, setNoticeHeight] = useState(0);
  const listInset = clearance + (props.notice ? noticeHeight : 0);
  React.useLayoutEffect(() => props.onClearance?.(clearance), [props.onClearance, clearance]);

  React.useLayoutEffect(() => {
    if (!browsing) return;
    browsing.tab = tab;
    browsing.side = side;
    browsing.rival = rival;
    for (const key of browsing.boards.keys()) {
      if (!view.players.some(p => boardKey(p) === key)) browsing.boards.delete(key);
    }
  }, [browsing, tab, side, rival, view.players]);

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
  const current = !props.delayed && !props.confirmMove;
  const projects = React.useMemo(() => currentProjects(view, current), [view, current]);

  const setTab = (i: number) => {
    if (i === 3 && props.busy) return;
    if (i !== 2) setRival(undefined);

    // The tab being left stays mounted, so its search field would keep the keyboard open.
    Keyboard.dismiss();
    if (i === 3 || tab === 3) props.onActivity(i === 3);
    if (i !== 3) setMounted(current => current.includes(i) ? current : [...current, i]);
    setReplace(undefined);
    if (i !== 1 && props.placement) props.clearPlacement();
    if (i === 0) setNewTurn(false);
    setActive(i);
  };
  const map = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [reading, setReading] = useState(false);
  const offset = useRef(0);
  const momentum = useRef(false);
  const [mapHeight, setMapHeight] = useState(0);
  const highlight = props.placement && placementTarget(view.game.spaces, props.placement);
  React.useLayoutEffect(() => {
    if (!props.placement) return;
    if (!highlight) return props.clearPlacement();
    if (tab === 1) return;
    setTab(1);
    const space = view.game.spaces.find(space => space.id === highlight);
    if (space) AccessibilityInfo.announceForAccessibility?.(describe(space,view));
  }, [props.placement, highlight, tab]);
  const update = (next: TurnDraft) => {
    setTurn(next);
    props.save(next);
  };
  const chooseGoal = props.busy || props.confirmMove || turn.plan || turn.draft.index !== undefined ? undefined : (next: Draft) => {
    update({...turn, draft: {...turn.draft, ...next, children: {...turn.draft.children, ...next.children}}});
    setTab(0);
  };
  const [replace, setReplace] = useState<Route>();
  const [decision, setDecision] = useState(props.decision);
  if (decision !== props.decision) {
    setDecision(props.decision);
    setTurn(props.initial ?? {step: 0, draft: {}});
    setReplace(undefined);
    setNewTurn(tab !== 0 && !!view.waitingFor);
  }
  const chooseCard = props.busy || props.confirmMove ? undefined : (route: Route) => {
    if (route.conflict) return setReplace(route);
    if (!route.resume) update({step: 0, draft: route.draft, from: route.from});
    setTab(0);
  };
  const showBoard = (player: PublicPlayer = view.thisPlayer) => {
    select(player);
    setSide('board');
    setTab(2);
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
    <View style={s.screen} pointerEvents="box-none">
      <GameHeader retry={props.delayed && !props.confirmMove && !props.busy ? props.onRefresh : undefined}
        view={view} busy={props.busy} title={props.title} onBack={props.onBack} player={viewed ?? view.thisPlayer} />
      {replace && !props.confirmMove && <ScrollView contentContainerStyle={[s.content, {paddingBottom: clearance}]}>
        <Text style={s.heading}>Replace {replace.conflict}?</Text>
        <Text style={s.body}>Starting {replace.name} clears the current selection, payment and targets.</Text>
        <Button testID="draft.resume" label={'Resume ' + replace.conflict} soft onPress={() => setTab(0)} />
        <Button testID="draft.replace" disabled={props.busy} label={'Replace with ' + replace.name} onPress={() => {
          update({step: 0, draft: replace.draft, from: replace.from});
          setTab(0);
        }} />
        <Button soft label="Keep browsing" onPress={() => setReplace(undefined)} />
      </ScrollView>}
      <View pointerEvents={props.covered ? 'none' : 'auto'} aria-hidden={props.covered}
        onLayout={event => props.onBodyLayout?.(event.nativeEvent.layout.y)}
        style={[s.grow, !!replace && s.hidden]}>
        <ProjectAdvice value={projects}>{mounted.map(i => (
          <Layer key={i === 0 ? decision ?? i : i} hidden={tab !== i} under={props.covered}>
            {i === 0 && view.waitingFor ? (
              <>
                <Layer hidden={!!props.confirmMove || !!turn.plan}>
                  <Turn {...props} onActivity={() => setTab(3)} clearance={clearance} returnToCards={returnToCards} refresh={refresh} active={tab === i && !turn.plan && !props.confirmMove && !props.covered} prompt={view.waitingFor} turn={turn} update={update} />
                </Layer>
                {turn.plan && !props.confirmMove && <StagedMove
                  plan={turn.plan} view={view} preview={props.onPreview} busy={props.busy} clearance={clearance}
                  recover={props.onPreviewFailure} refresh={props.onRefresh}
                  update={plan => update({...turn, plan})} cancel={cancelPlan}
                  submit={props.onSubmit} notice={props.notice} />}
                {props.confirmMove && <Unconfirmed {...props} confirmMove={props.confirmMove} clearance={clearance} refresh={refresh} active={tab === i} />}
              </>
            ) : (
              <>
                {i === 2 ? <PlayerCards clearance={listInset} noticeHeight={listInset - clearance} side={side} setSide={setSide} view={view} browsing={hand}
                  player={viewed ?? view.thisPlayer} select={select} back={() => setTab(0)} boards={browsing?.boards}
                  draft={turn.draft} onChoose={chooseCard} refresh={refresh} active={tab === i} /> : (
                  <ScrollView testID={i === 1 ? 'mars.scroll' : undefined}
                    onLayout={i === 1 ? e => setMapHeight(e.nativeEvent.layout.height) : undefined}
                    scrollEventThrottle={16}
                    onScroll={i === 1 ? e => {offset.current = e.nativeEvent.contentOffset.y;} : undefined}
                    onScrollBeginDrag={i === 1 ? () => setReading(true) : undefined}
                    onScrollEndDrag={i === 1 ? () => requestAnimationFrame(() => {
                      if (!momentum.current) setReading(false);
                    }) : undefined}
                    onMomentumScrollBegin={i === 1 ? () => {momentum.current = true; setReading(true);} : undefined}
                    onMomentumScrollEnd={i === 1 ? () => {momentum.current = false; setReading(false);} : undefined}
                    ref={i === 1 ? map : undefined} refreshControl={refresh('tab' + i)} scrollsToTop={tab === i} style={s.grow}
                    contentContainerStyle={[s.content, {paddingBottom: listInset}, i === 1 && {paddingTop: 8}]}
                    keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
                    {i === 0 ? <Waiting view={view} onRematch={props.onRematch} onCards={() => setTab(2)} onMars={() => setTab(1)}
                      onPlayers={showBoard} onActivity={() => setTab(3)} />
                      : <Mars offset={offset} reading={reading} view={view} onChoose={chooseGoal} highlight={highlight} dismiss={props.clearPlacement}
                        viewport={{ref: map, height: mapHeight - listInset}} />}
                  </ScrollView>
                )}
                {props.notice && <View style={[s.dock, {bottom: clearance}]}
                  onLayout={event => setNoticeHeight(event.nativeEvent.layout.height)}>{props.notice}</View>}
              </>
            )}
          </Layer>
        ))}</ProjectAdvice>
      </View>
      <Glass clear testID="game.tabs" pointerEvents={searching ? 'none' : 'auto'} aria-hidden={searching}
        style={[s.tabs, {bottom}, searching && {opacity: 0}]} onLayout={event => setBarHeight(event.nativeEvent.layout.height)}>
        {!searching && <TabSelector index={tab} count={tabs.length} inset={tabInset} />}
        {tabs.map(([name, icon], i) => {
          const selected = !searching && tab === i;
          const disabled = searching || (i === 3 && props.busy);
          const color = selected ? c.hot : disabled ? c.muted : c.white;
          const pending = i === 0 && newTurn;
          return <Pressable key={name} testID={`tab.${i}`} accessibilityRole="tab"
            accessibilityLabel={pending ? 'Your turn' : name}
            accessibilityState={{selected,disabled}} disabled={disabled}
            onPress={() => setTab(i)}
            style={({pressed}) => [s.tab, pressed && !disabled && {borderColor: c.white}]}>
            <Ionicons name={icon} size={21} color={color} style={s.tabShadow} />
            <Text style={[s.tabText, s.tabShadow, {color}]}>{name}</Text>
            {pending && <View style={s.pending} />}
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
  browse: {paddingHorizontal: layout.gutter, gap: layout.gap},
  sides: {flexDirection: 'row', gap: layout.gap, paddingHorizontal: layout.gutter, paddingBottom: 10},
  side: {flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 16},
  tabs: {position:'absolute', left:layout.gutter, right:layout.gutter, flexDirection:'row', padding:tabInset, borderRadius:36},
  tab: {flex:1, gap:3, alignItems:'center', justifyContent:'center', minHeight:52, borderRadius:30,
    borderWidth: 1, borderColor: 'transparent'},
  tabShadow: {textShadowColor: c.ink, textShadowOffset: {width: 0, height: 1}, textShadowRadius: 2},
  pending: {position: 'absolute', top: 6, right: '24%', width: 8, height: 8, borderRadius: 4, backgroundColor: c.hot},
  tabText: {fontSize:size.caption, textAlign:'center'},
  panel: {padding: 16, borderRadius: layout.radius, gap: 8, backgroundColor: c.panel},
  heading: type.heading,
  strong: type.strong,
  small: type.small,
  body: type.body,
  mint: {fontSize: size.small, color: c.mint, fontWeight: '600'},
  active: {color: c.hot, fontWeight: '700'},
  return: {minHeight: layout.tap, alignItems: 'center', justifyContent: 'center'},
  dock: {position: 'absolute', left: 0, right: 0, backgroundColor: c.bg},
  opening: {backgroundColor: c.panel, borderTopLeftRadius: 24, borderTopRightRadius: 24,
    borderTopWidth: 0, paddingTop: 2, gap: 2},
  footer: {
    borderTopColor: c.line,
    borderTopWidth: 1,
    paddingHorizontal: layout.gutter,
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
