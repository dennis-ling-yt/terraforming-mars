import React, {useRef, useState} from 'react';
import {Text, View} from './Phone';
import * as RN from 'react-native';
import type {GestureResponderEvent, LayoutChangeEvent} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {cardName, namedPlayerByColor, boardKey, boardSeat, hasRequest, viewerSeat} from './game';
import type {Card, InputResponse, PlayerView, Prompt, PublicPlayer, Units} from './game';
import PlayForm, {activeChoice, amountOnly, questionTitle, ChosenAction, MoveActions, Payment, usePaymentOverflow, usePlacement, paymentRows} from './PlayForm';
import {tabGap, TabViewport} from './TabViewport.tsx';
import {GameSwipes, keepTouch, usePressVisit, useSwipePair, useTurnPress} from './gameSwipes';
import {Covered, useCover, useCovered, useLatest, useUntilLeft} from './cover';
import {same} from './same';
import {CardSearch, Check, DraftedShown, preference, PublishBack, type StepBack, useStepBack} from './navigation';
import {currentRankPack, validPack, hasActiveTurn, guardNextPress, type PressGuard, type TurnDraft} from './turnDraft';
import {cardInfo} from './cards';
import {printedTags, turnOptions} from './cardGuide';
import {currentProjects} from './cardAdvice';
import {ProjectAdvice, useProjectAdvice, cardPrice, ChosenCard, useChosenCard, useDetailFocus, useSheet, validAdjustments} from './CardRow';
import {FilterSheet} from './FilterSheet';
import {ActionActor, ActionResults, tileArt} from './ActionResults';
import {opponents, presentRows} from './activitySummary';
import ActivityLine from './ActivityLine';
import {newestFirst} from './activityGroups';
import {ProductionIcon} from './CardFace';
import TurnRecap, {groupedLine, RecapHeading} from './TurnRecap';
import {buttonTitle} from './buttonTitle';
import {plainWords} from './promptWords';
import type {RecapState} from './PlaySession';
import {cardRoute, type Route, type Preview, type PreviewRecovery} from './moveFlow';
import type {TimedFeedback} from './moveFeedback';
import {fits, naturalWidth, type Bounds} from './MoveLabel';
import {RankPack} from './RankPack';
import {StagedMove} from './StagedMove';
import {GameHeader} from './GameHeader';
import {Goals} from './Goals';
import {BoardSummary, draftColor, opponentName, seatName, Seats, StockDisclosure, Waiting} from './Players';
import {AllPlayers, type ComparisonState, PlayerSwitcher} from './PlayerComparison';
import {offstage, StockState, StockTable, UnderStock, WhileStock} from './StockTable';
import {afterScreen} from './afterScreen';
import {CardList, CardRows, type BoardState, type HandFilters} from './CardList';
import {GridPending, type GridAnchor, type ListHeight} from './Mosaic';
import {GlobalTracks} from './GlobalTracks';
import {Backdrop, Button, Control, type Off, Revision, ShowCheck, styles} from './UI';
import {c, display, size, type, layout, phoneScale} from './design';
import {BoardIcon} from './GameIcon';
import {activityPlacement, contentWidth, openingLocked, referenceProjects, placementTarget, spaceName, type PlacementLink} from './presentation';
import {child, decide, openingBudget, withChild, lossPreview, pairedAmount, playerTargets, resourceChoice, amount} from './decisions';
import {completeOffer, draftPrompt, fastModeRule, isStandardPicker, secondActionOrPass, singleCardChoice} from './turnGuide';
import type {Draft} from './decisions';
import PlayMap, {describe, PlacementResult} from './PlayMap';

const {AccessibilityInfo, ActivityIndicator, Keyboard, Platform, RefreshControl, ScrollView, StyleSheet, useWindowDimensions} = RN;

type StockReturn = {tab: number; seat: string | null};

export type Browsing = {
  tab?: number;
  side?: 'hand' | 'board';
  // Undefined opens the first rival. Null is an explicit choice of All.
  rosterSeat?: string | null;
  stockReturn?: StockReturn;
  comparison?: ComparisonState;
  boards: Map<string, BoardState>;
  lastStep: PressGuard;
};

export type NextGameOffer = {
  message: string;
  announce?: boolean;
  action?: {
    label: 'Next game' | 'Retry';
    press?: (event: GestureResponderEvent, began?: number) => void;
  };
};
export type NextGameRow = NextGameOffer | 'recount';

type Props = {
  view: PlayerView;
  nextGame?: NextGameRow;
  onWaiting?: (visible: boolean) => void;
  switching?: boolean;
  feedback?: TimedFeedback;
  browsing?: Browsing;
  recap?: RecapState;
  decision?: string;
  hand?: HandFilters & {anchor: GridAnchor};
  onActivity: (visible?: boolean, direct?: boolean) => void;
  onBodyLayout?: (top: number) => void;
  onClearance?: (height: number) => void;
  onBack: () => void;
  onRematch: () => void;
  delayed?: boolean;
  refreshing?: boolean;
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
  sheet?: boolean;
  stock?: StockState;
  initial?: TurnDraft;
  save: (value: TurnDraft) => void;
};
const tabs = [
  [0, 'Turn', 'flash'],
  [1, 'Mars', 'planet-outline'],
  [2, 'Cards', 'albums-outline'],
  [4, 'Players', 'people-outline'],
  [3, 'History', 'time-outline'],
] as const;

function useTabMotion(index: number, step: number) {
  const swipes = React.useContext(GameSwipes);
  const [motion, setMotion] = useState(false);
  React.useEffect(() => {
    const api = RN.Animated;
    if (!api?.View || typeof api.Value !== 'function' || typeof api.timing !== 'function' ||
        typeof api.Value.prototype?.interpolate !== 'function') return;
    return preference('reduceMotionChanged', AccessibilityInfo?.isReduceMotionEnabled, value => setMotion(value === false));
  }, []);
  const x = index * step;
  const position = React.useMemo(() => motion && step > 0 ? new RN.Animated.Value(0) : undefined, [motion, step]);
  const target = useRef<{position: RN.Animated.Value; x: number}>(undefined);
  React.useLayoutEffect(() => {
    if (!position) return;
    let slide: RN.Animated.CompositeAnimation | undefined;
    let drag: {from?: number; distance: number; last?: number} | undefined;
    const settle = () => {
      const next = RN.Animated.timing(position, {toValue: x, duration: 220, useNativeDriver: true});
      slide = next;
      next.start(() => {
        if (slide === next) slide = undefined;
      });
    };
    const follow = () => {
      if (drag?.from === undefined) return;
      const left = Math.min(drag.from, Math.max(0, x - step));
      const right = Math.max(drag.from, Math.min((tabs.length - 1) * step, x + step));
      const next = Math.max(left, Math.min(right, drag.from + drag.distance));
      if (next === (drag.last ?? drag.from)) return;
      drag.last = next;
      position.setValue(next);
    };
    if (target.current?.position !== position) position.setValue(x);
    else if (target.current.x !== x) settle();
    target.current = {position, x};
    if (swipes) swipes.motion = {
      move(distance) {
        if (drag) {
          drag.distance = distance;
        } else {
          const running = slide;
          running?.stop();
          slide = undefined;
          if (running && typeof position.stopAnimation === 'function') {
            const pending = {distance};
            drag = pending;

            // A native frame can arrive after release or during a different drag.
            position.stopAnimation(from => {
              if (drag !== pending) return;
              drag.from = from;
              follow();
            });
            return;
          }
          drag = {from: x, distance};
        }
        follow();
      },
      finish(changing) {
        if (!drag) return;
        drag = undefined;
        if (!changing) settle();
      },
      snap() {
        if (!drag && !slide) return;
        drag = undefined;
        slide?.stop();
        slide = undefined;
        position.setValue(x);
      },
    };
    return () => {
      drag = undefined;
      slide?.stop();
      if (swipes) swipes.motion = undefined;
    };
  }, [position, x, step, swipes]);
  const lift = React.useMemo(() => tabs.map((_, i) => position?.interpolate({
    inputRange: [(i - 1) * step, (i - 0.25) * step, i * step, (i + 0.25) * step, (i + 1) * step],
    outputRange: [0, -2, 0, -2, 0], extrapolate: 'clamp',
  })), [position, step]);
  return {position, lift};
}

const Cards = React.memo(function Cards({cards, title, feedback}: {cards: Card[]; title: string; feedback?: TimedFeedback}) {
  if (!cards.length) return null;
  return (
    <View style={{gap: 13}}>
      <Text accessibilityRole="header" style={[display, {fontSize: size.completion, lineHeight: 28}]}>
        {title}<Text style={{color: c.muted}}> · {cards.length}</Text>
      </Text>
      <CardRows feedback={feedback} rows={cards.map(card => ({card}))} />
    </View>
  );
});

type Browse = {
  focusBoard?: React.RefObject<boolean>;
  clearance: number; noticeHeight: number;
  view: PlayerView; player: PublicPlayer;
  roster?: boolean; draft: Draft; onChoose?: (route: Route) => void; refresh: Refresh; active: boolean; boards?: Browsing['boards'];
};

function useCardScroll(visible: boolean, anchor: GridAnchor, clearance: number, noticeHeight: number) {
  const ref = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [minHeight, setSearchHeight] = useState<ListHeight>(0);
  const shifted = useRef(false);

  // Hiding the Hand and Board controls over another seat can clamp a list behind it.
  const onScroll: React.ComponentProps<typeof ScrollView>['onScroll'] = e => {
    const y = e.nativeEvent.contentOffset.y;
    anchor.moves = (anchor.moves ?? 0) + 1;
    if (visible) anchor.offset = y;
    else shifted.current = y !== anchor.offset;
  };
  const drag: Drag = {
    onScroll,
    onScrollBeginDrag: () => {anchor.held = true;},
    onScrollEndDrag: () => {
      anchor.held = false;
      anchor.moves = (anchor.moves ?? 0) + 1;
    },
  };

  // A list that is taken away or hidden during a drag never hears that the drag ended.
  React.useLayoutEffect(() => () => {anchor.held = false;}, [visible, anchor]);
  React.useLayoutEffect(() => {
    if (visible && shifted.current) {
      shifted.current = false;
      ref.current?.scrollTo({y: anchor.offset, animated: false});
    }
  }, [visible, anchor]);
  const scroll = React.useMemo(() => ({ref, anchor, clearance, noticeHeight, setSearchHeight}), [anchor, clearance, noticeHeight]);
  return {ref, drag, minHeight, scroll};
}

const Board = React.memo(function Board({view, player, roster, active, refresh, draft, onChoose, boards, visible, clearance, noticeHeight, focusBoard, hand}: Browse & {visible: boolean; hand: GridAnchor}) {
  const finding = React.useContext(CardSearch)?.active && visible && active;
  const key = boardKey(player);
  const state = useRef<BoardState>(boards?.get(key) ?? {anchor: {offset: 0}}).current;
  const own = viewerSeat(view, player);

  // Let the space under the stock scroll away with the rival summary.
  const inset = own || noticeHeight ? clearance : Math.max(layout.gap, clearance - layout.gap);
  const {ref, drag, minHeight, scroll} = useCardScroll(active && visible, state.anchor, inset, noticeHeight);
  const [visited, setVisited] = useState(visible);
  const drawn = useUntilLeft(visited);
  React.useEffect(() => {
    if (!visible || !active || !focusBoard?.current) return;
    focusBoard.current = false;
    const node = ref.current;
    if (node instanceof window.HTMLElement) {
      node.tabIndex = -1;
      node.focus();
    }
  });
  React.useLayoutEffect(() => {
    if (visited) boards?.set(key, state);
    if (!visible || !player.tableau.length) state.reader = undefined;
  }, [boards, key, state, visited, visible, player.tableau]);
  // Your own board is one tap from your hand, so it is drawn before you ask for it, once the game is on screen.
  React.useEffect(() => {
    if (!own || roster || visited || Platform.OS !== 'ios') return;

    // It takes a few frames, which would show while the hand scrolls.
    let stop: ReturnType<typeof afterScreen>;
    const wait = () => {
      const moves = hand.moves;
      stop = afterScreen(() => hand.moves === moves && !hand.held ? setVisited(true) : wait(), 700);
    };
    wait();
    return () => stop?.();
  }, [own, roster, hand, visited]);
  if (!drawn && !visible) return null;
  if (!visited) setVisited(true);
  return (
    <Layer hidden={!visible}>
      <ScrollView testID={'board.' + player.color} {...refresh('board.' + key, active && visible, drag)}
        style={s.grow} ref={ref} keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'web' ? 'none' : 'on-drag'} contentContainerStyle={[s.browse, {minHeight, paddingTop: roster ? 6 : 0, paddingBottom: inset}]}>
        <BoardSummary view={view} player={player} roster={roster} hidden={finding} showTotals={!player.tableau.length} />
        <CardList view={view} cards={player.tableau} mode="played" player={player} roster={roster} draft={draft}
          scroll={scroll} onChoose={own && !roster ? onChoose : undefined} boardState={state} />
        {!player.tableau.length && <Text style={s.body}>{own ? 'Cards you play will appear here.' : 'No cards played yet.'}</Text>}
      </ScrollView>
    </Layer>
  );
});

function handSize(view: PlayerView) {
  return view.cardsInHand.length + view.preludeCardsInHand.length + (view.draftedCards?.length ?? 0);
}

function PublicCards({view, active, clearance, refresh, back}: Pick<Browse, 'view' | 'active' | 'clearance' | 'refresh'> & {
  back: () => void;
}) {
  const [show, setShow] = useState(false);
  const roster = view.players.length > 0;
  return <ScrollView {...refresh('cards.public', active)} contentContainerStyle={[s.content, {paddingBottom: clearance}]}>
    <Text style={type.heading}>{roster ? 'Hand unavailable' : 'Cards unavailable'}</Text>
    <Revision testID="cards.return" label="Return to Turn" onPress={back} />
    {roster && <Revision testID="cards.side.board" label="Board" onPress={() => setShow(true)} />}
    {roster && show && <>
      {view.players.map((player, i) => <View key={boardSeat(view, boardKey(player)) ? boardKey(player) : i} testID={'board.' + player.color}>
        <Text accessibilityRole="header" style={type.head}>{seatName(player)}</Text>
        <CardRows rows={player.tableau.map(card => ({card, played: true}))} />
      </View>)}
    </>}
  </ScrollView>;
}

const PlayerCards = React.memo(function PlayerCards({side, setSide, browsing, back, feedback, decision, ...props}: Browse & {
  decision?: string;
  feedback?: TimedFeedback;
  browsing?: Props['hand'];
  side: 'board' | 'hand';
  setSide: (side: 'board' | 'hand') => void;
  back: () => void;
}) {
  const {view, player, active, draft, onChoose, refresh} = props;
  const local = useRef<GridAnchor>({offset: 0});
  const anchor = browsing?.anchor ?? local.current;
  const hand = handSize(view);
  const sides = [['hand', 'Hand', hand], ['board', 'Board', view.thisPlayer.tableau.length]] as const;
  const own = viewerSeat(view, player);
  const finding = React.useContext(CardSearch)?.active && active;
  const showHand = !props.roster && own && side === 'hand';
  const {ref, drag, minHeight, scroll} = useCardScroll(active && showHand, anchor, props.clearance, props.noticeHeight);
  const [height, setHeight] = useState(0);
  const [body, setBody] = useState({y: 0, height: 0});

  // If the cards fit alone, let the side controls scroll completely out of view.
  const inset = body.y + body.height + props.clearance > height ?
    Math.max(props.clearance, height - body.height) : props.clearance;
  const opening = openingLocked(view);
  const changeSide = (board: boolean) => {
    Keyboard.dismiss();
    setSide(board ? 'board' : 'hand');
  };
  const pair = useSwipePair(side === 'board', changeSide);
  const controls = !props.roster && own && (
    <View style={s.sides} {...pair}>
      {sides.map(([key, label, count]) => (
        <Control key={key} testID={'cards.side.' + key} accessibilityRole="tab"
          accessibilityState={{selected: key === side}}
          style={s.side}
          onPress={() => changeSide(key === 'board')}>
          <Text style={[type.strong, {color: key === side ? c.cyan : c.muted}]}>{label} · {count}</Text>
        </Control>
      ))}
    </View>
  );
  return (
    <>
      {!showHand && !finding && controls}
      <View style={s.grow}>
        <Layer hidden={!showHand}>
          <ScrollView testID="cards.scroll" {...refresh('cards.hand', active && showHand, drag)} style={s.grow}
            ref={ref}
            onLayout={event => setHeight(event.nativeEvent.layout.height)}
            contentContainerStyle={{minHeight, paddingBottom: inset}} keyboardShouldPersistTaps="handled" keyboardDismissMode={Platform.OS === 'web' ? 'none' : 'on-drag'}>
            {showHand && !finding && controls}
            <View testID="cards.body" style={s.browse} onLayout={event => setBody(event.nativeEvent.layout)}>
              <Cards cards={view.preludeCardsInHand} title="Preludes" feedback={feedback} />
              <CardList view={view} cards={view.cardsInHand} mode="hand" hand={browsing} feedback={feedback} scroll={scroll} draft={draft} onChoose={onChoose} />
              <Cards key={decision} cards={view.draftedCards ?? []} title="Drafted" />
              {!hand && (opening ? <>
                <Text style={s.heading}>No cards yet</Text>
                <Text style={s.body}>Your cards will appear here after your opening selection.</Text>
                <Revision testID="cards.return" label="Return to Turn" onPress={back} />
              </> : <Text style={s.body}>No cards in hand.</Text>)}
            </View>
          </ScrollView>
        </Layer>
        {[view.thisPlayer, ...view.players.filter(p => !viewerSeat(view, p) && boardSeat(view, boardKey(p)))].map(seat => (
          <Board key={boardKey(seat)} {...props} player={seat} roster={!viewerSeat(view, seat) || props.roster && own}
            hand={anchor} visible={!showHand && boardKey(seat) === boardKey(player)} />
        ))}
      </View>
    </>
  );
});

const Mars = React.memo(function Mars({view, onChoose, highlight, dismiss, viewport, reading, offset, feedback, paused, sheet}: {
  paused: Off; sheet?: boolean;
  feedback?: TimedFeedback;
  offset: React.RefObject<number>;
  reading: boolean; highlight?: string; dismiss: () => void; viewport: React.ComponentProps<typeof PlayMap>['viewport'];
  view: PlayerView; onChoose?: (draft: Draft) => void;
}) {
  const playing = view.waitingFor?.type !== 'initialCards' && !openingLocked(view) && view.game.phase !== 'end';
  const [reference, showReference] = useSheet(JSON.stringify([view.game.spectatorId, view.id, playing]));
  const book = useDetailFocus(reference);
  const blocked = !!sheet || reading || paused;
  const visit = usePressVisit(view, sheet || reading || !onChoose);
  const choose = React.useMemo(() => onChoose && ((draft: Draft) => {if (visit.live) onChoose(draft);}), [onChoose, visit]);
  return (
    <View style={s.section}>
      <GlobalTracks game={view.game} />
      <PlayMap view={view} feedback={feedback} highlight={highlight} dismiss={dismiss} viewport={viewport} />
      <Goals reading={reading} scroll={viewport?.ref} offset={offset} view={view}
        onChoose={choose} />
      {playing && <ProjectsLink ref={book} view={view} reading={reading && !sheet && !paused} blocked={blocked}
        open={() => showReference(true)} />}
      {playing && reference && <StandardProjects view={paused === true ? undefined : view} close={() => showReference(false)} />}
    </View>
  );
});

function ProjectsLink({ref, view, reading: scrolling, blocked: paused, open}: {
  ref: React.Ref<React.ComponentRef<typeof View>>; view: PlayerView; reading: boolean; blocked: Off; open: () => void;
}) {
  const covered = useCovered();
  const reading = scrolling && !covered;
  const blocked = covered || paused;
  const press = useTurnPress(guardNextPress(open), view, blocked);
  return <Control ref={ref} testID="mars.projects" accessibilityRole="link" accessibilityLabel="Standard projects"
    focusOffset={Platform.OS === 'web' ? 2 : undefined}
    disabled={blocked}
    style={[{alignSelf: 'flex-start', justifyContent: 'center'}, reading && {opacity: 1}]}
    {...press}
    onKeyDown={press.onKeyDown && (event => {
      if (event.nativeEvent.key === 'Enter') press.onKeyDown?.(event);
    })}
    onKeyUp={undefined}>
    <Text style={s.mint}>Standard projects</Text>
  </Control>;
}

function stageName(index: number, count: number) {
  if (index === 0) return 'Corporation';
  if (index === count - 1) return 'Projects';
  if (index === count) return 'Review';
  return 'Preludes';
}

function useCompactOpening() {
  const {height, fontScale} = useWindowDimensions();
  return height < 700 && fontScale > 1.2;
}

function StandardProjects({name, view, close}: {name?: string; view?: PlayerView; close: () => void}) {
  const compact = useCompactOpening();
  const advice = useProjectAdvice();
  const options = view && advice && hasActiveTurn(view) ? turnOptions(view) : undefined;
  const offers = options?.every(Boolean) ? options.filter(isStandardPicker) : [];
  const offer = offers.length === 1 && singleCardChoice(offers[0]) ? offers[0] : undefined;
  const quotes = completeOffer(offer?.cards) ? offer.cards : [];
  const rows = referenceProjects(name).map(card => {
    const quote = quotes.find(item => item.name === card.name);
    const price = quote && cardPrice(quote, quote.calculatedCost).quote;
    if (!quote || price === undefined || card.calculatedCost === undefined || quote.comparison !== undefined ||
        quote.facts?.owner !== undefined || !validAdjustments(quote.savings, card.calculatedCost - price) ||
        !validAdjustments(quote.rebates)) return {card, reference: true};
    return {card: {name: card.name, calculatedCost: price, savings: quote.savings, rebates: quote.rebates}, reference: false};
  });
  const quoted = rows.filter(row => !row.reference).map(row => cardName(row.card.name));
  const mixed = quoted.length > 0 && rows.some(row => row.reference && row.card.calculatedCost !== undefined);
  return (
    <FilterSheet title="Standard projects" onClose={close} inlineTitle={compact}>
      <Text style={s.body}>{mixed ? 'Play prices · ' + quoted.join(', ') : quoted.length ? 'Play prices for this turn.' :
        name === 'ThorGate' ? 'ThorGate preview · Power Plant costs 3 M€ less.' : 'Printed prices · Effects can change the cost.'}</Text>
      {mixed && <Text style={s.body}>Printed prices for all other projects.</Text>}
      <CardRows flow="rows" rows={rows} />
    </FilterSheet>
  );
}

type OpeningProps = {
  prompt: Prompt;
  draft: Draft;
  budget: ReturnType<typeof openingBudget>;
};

function OpeningReview({prompt, draft, budget, go}: OpeningProps & {go: (n: number) => void}) {
  const options = prompt.options ?? [];
  const count = options.length;
  const {price, projects} = budget;
  return (
    <View style={s.section}>
      <Text accessibilityRole="header" style={s.heading}>Review your opening</Text>
      {!projects.length && (
        <Text style={s.active}>You’re starting without buying any project cards.</Text>
      )}
      {options.map((option, i) => {
        const selected = child(draft, i).cards ?? [];
        const cards = (option.cards ?? []).filter(card => selected.includes(card.name));
        return (
          <View key={i} style={s.stack} testID={'review.' + i}>
            <Revision label="Edit" accessibilityLabel={'Edit ' + stageName(i, count)}
              testID={'review.edit.' + i} onPress={() => go(i)}>
              <Text style={[s.strong, s.grow]}>{stageName(i, count)} · {cards.length}</Text>
            </Revision>
            {cards.length ? <CardRows rows={cards.map(card => ({card, openingPrice: i === count - 1 ? price : undefined}))} /> :
              <Text style={s.body}>{i === count - 1 ? 'No projects' : 'Selection required'}</Text>}
          </View>
        );
      })}
    </View>
  );
}

function Opening({view, prompt, draft, budget, onChange, parts}: OpeningProps & {
  view: PlayerView;
  onChange: (draft: Draft) => void;
  parts: Map<number, React.ComponentRef<typeof View>>;
}) {
  const {name, price} = budget;
  const options = prompt.options ?? [];
  const count = options.length;
  const compact = useCompactOpening();
  const title = <>
    <Text accessibilityRole="header" style={s.heading}>Opening deal</Text>
    {view.game.gameOptions.fastModeOption === true && <Text style={s.body}>Fast mode: {fastModeRule.charAt(0).toLowerCase() + fastModeRule.slice(1)}</Text>}
  </>;
  return (
    <View style={s.section}>
      {!compact && title}
      {options.map((option, i) => (
        <View key={i} collapsable={false} style={compact && i === 0 ? {gap: 4} : s.stack} ref={node => {
          if (node) parts.set(i, node);
          else parts.delete(i);
        }}>
          {compact && i === 0 && title}
          <View style={[s.row,{flexWrap:'wrap',justifyContent:'space-between'}]}>
            <Text accessibilityRole="header" style={type.heading}>{i === 0 && !name ? 'Choose a corporation' : stageName(i, count)}</Text>
            <Text style={type.strong} accessibilityLiveRegion="polite">
              {child(draft,i).cards?.length ?? 0} of {option.max}
              {i === count - 1 ? ' · ' + price + ' M€ each' : ''}
            </Text>
          </View>
          <PlayForm opening openingPrice={i === count - 1 ? price : undefined} view={view} prompt={option} draft={child(draft, i)}
            onChange={next => onChange(withChild(draft, i, next))} />
        </View>
      ))}
    </View>
  );
}

const Recap = React.memo(function Recap({view, recap, compact, hidden, onActivity}: Pick<Props, 'view' | 'recap'> & {compact?: boolean; hidden?: boolean; onActivity?: () => void}) {
  const {phase, generation} = view.game;
  if (!viewerSeat(view) || phase === 'end' || phase === 'initial_drafting') return null;
  const drafting = !!draftPrompt(view) || view.waitingFor?.type === 'rankPack';
  if ((view.turnWindow || generation === 1 && phase === 'research') && !view.players.every(player => player.tableau.length)) return null;

  // A pending choice keeps its Recap, except when an update of the service tells the same lines differently.
  const release = view.version?.slice(0, 8);
  return <Covered value={!!hidden}>
    {!drafting && view.turnWindow && recap
      ? <TurnRecap key={recap.reset + ':' + release} {...recap} view={view} hidden={hidden} />
      : <PreviewRecap key={release} compact={compact} view={view} locate={recap?.locate} hidden={hidden} drafting={drafting} onActivity={onActivity} />}
  </Covered>;
}, same);

function PreviewRecap({view, locate, hidden, onActivity, drafting, compact}: {
  compact?: boolean;
  view: PlayerView; locate?: RecapState['locate']; hidden?: boolean; onActivity?: () => void; drafting: boolean;
}) {
  // The preview holds three lines, which can all come from the engine. A draft reads the whole turn instead.
  const recent = drafting && view.turnWindow ? {entries: opponents(view)} : view.recap;

  // Later moves must not push the choices down during the same decision.
  const [snapshot] = useState(recent);
  const recap = onActivity ? snapshot : recent;
  const [expanded = !drafting && !compact, setExpanded] = useState<boolean>();
  if (!recap) return null;
  const names = Object.fromEntries(view.players.filter(p => namedPlayerByColor(view, p.color)).map(p => [p.color, p.name]));
  const {rows, links} = presentRows(recap.entries, names, entry => activityPlacement(entry, view.game.spaces, entry.history?.actor, locate)?.tile, view.color);
  const entries = rows.filter(({display, history, text, private: hidden}) => !hidden && history?.actor !== view.color &&
    (!display || display.actor && display.actor !== view.color) &&
    !view.players.some(p => text === p.name + ' passed' || text === p.name + ' ended turn'));
  if (!entries.length) return null;
  const grouped = entries.every(e => e.history?.action && e.history.actor);
  const count = grouped ? new Set(entries.map(e => e.history?.actor + ':' + e.history?.action)).size : entries.length;
  return (
    <View collapsable={false} style={[{width: '100%'}, hidden && s.hidden]}>
      <RecapHeading count={count} ungrouped={!grouped} expanded={expanded} toggle={() => setExpanded(!expanded)} />
      {expanded && (
        <>
          {!drafting && <Text style={type.small}>Recent activity</Text>}
          {newestFirst(drafting ? entries : entries.slice(-3)).map((entry, i, all) => {
            const actor = entry.display?.actor;
            const first = !i || actor !== all[i - 1].display?.actor;
            const last = i < all.length - 1 && actor !== all[i + 1].display?.actor;
            return entry.display && locate ? (
              <View key={i} style={groupedLine(first, last)}>
                {actor && first && <ActionActor actor={actor} name={names[actor]} />}
                <ActionResults entry={entry} names={names} compact spaces={view.game.spaces} locate={locate} tiles={links(entry)} />
              </View>
            ) : (
              <View key={i}>
                <ActivityLine entry={entry} placement={activityPlacement(entry, view.game.spaces,
                  view.players.find(player => player.color === entry.history?.actor)?.name, locate)} />
              </View>
            );
          })}
          {onActivity && <Control testID="recap.all" accessibilityRole="link" accessibilityLabel="View all activity"
            onPress={guardNextPress(onActivity)} style={[styles.controlRow, {paddingHorizontal: 0}]}>
            <Text style={[s.mint, s.grow]}>View all activity</Text>
            <Ionicons name="arrow-forward" color={c.mint} size={18} />
          </Control>}
        </>
      )}
    </View>
  );
}

// Takes the arrow from the header in the same frame as another screen comes in front, before the form itself renders.
function HeaderBack({step}: {step?: StepBack}) {
  const covered = useCovered();
  useStepBack(covered ? undefined : step);
  return undefined;
}

// Covers its parent. A hidden layer keeps its size: iOS moves a scrolled list when it is laid out again.
// It also keeps its last contents until the screen in front has drawn, and always shows the current ones.
function Layer({hidden, children: current}: {hidden: boolean; children: React.ReactNode}) {
  const behind = React.useDeferredValue(current);
  const children = hidden ? behind : current;
  return (
    <View collapsable={false} style={[StyleSheet.absoluteFill, hidden && offstage]} pointerEvents={hidden ? 'none' : 'auto'} aria-hidden={hidden}>
      <Covered value={hidden}>{children}</Covered>
    </View>
  );
}

type Drag = Pick<React.ComponentProps<typeof ScrollView>, 'onScroll' | 'onScrollBeginDrag' | 'onScrollEndDrag'>;
type Refresh = (list: string, active: boolean, drag?: Drag) => Drag &
  Pick<React.ComponentProps<typeof ScrollView>, 'refreshControl' | 'scrollEventThrottle' | 'scrollsToTop'>;

// UIRefreshControl can insert its 60 pt inset while the finger is still moving.
// Keep the system spinner in the exposed space and refresh on release instead.
const pullDistance = 80;
function GamePull({ready, list, attach, ...control}: React.ComponentProps<typeof RefreshControl> & {
  ready: boolean; list: string; attach: (list: string) => () => void;
}) {
  // A hidden list can keep its old props for a while, but it always learns that it is covered.
  const covered = useCovered();
  React.useLayoutEffect(() => covered ? undefined : attach(list), [covered, list, attach]);
  if (Platform.OS !== 'ios') return <RefreshControl {...control} />;
  return <ActivityIndicator size="large" color={control.tintColor} animating={ready} aria-hidden
    style={{position: 'absolute', alignSelf: 'center', transform: [{translateY: (control.progressViewOffset ?? 0) - 40}]}} />;
}

function Unconfirmed({refresh, active, notice, busy, confirmMove, attemptedAction, clearance}: Pick<Props, 'notice' | 'attemptedAction'> & {
  busy: Off;
  confirmMove: () => void;
  refresh: Refresh; active: boolean; clearance: number;
}) {
  return (
    <ScrollView testID="unconfirmed.scroll" {...refresh('unconfirmed', active)}
      style={s.grow} contentContainerStyle={[s.content, {paddingBottom: clearance}]}>
      <View style={s.panel} accessibilityRole="alert">
        <Ionicons name="cloud-offline-outline" size={30} color={c.warning} />
        <Text style={s.heading}>Move unconfirmed</Text>
        {!!attemptedAction && <Text style={s.mint}>{attemptedAction}</Text>}
        <Text style={s.body}>Your move may have gone through. Check its status before trying again.</Text>
        <Button label="Check move" testID="turn.refresh" icon="refresh-outline" onPress={guardNextPress(confirmMove)} disabled={busy} />
      </View>
      {notice}
    </ScrollView>
  );
}

function distinctPlayer(players: ReadonlyArray<PublicPlayer>, player: PublicPlayer) {
  const name = player.name?.trim().toLowerCase();
  return !!name && !!player.color?.trim() && players.filter(other =>
    other.color === player.color || other.name?.trim().toLowerCase() === name).length === 1;
}

function draftOffer({players, color, thisPlayer}: PlayerView, {title, min, max, optional}: Prompt) {
  if (!title || typeof title === 'string' || min !== max || (min !== 1 && min !== 2)) return;
  const deadline = 'You can change your selection until all players have selected a card.';
  const expected = optional ? deadline + ' Passing to ${0}' : min === 1 ?
    'Select a card to keep and pass the rest to ${0}' : 'Select two cards to keep and pass the rest to ${0}';
  if (title.message !== expected) return;

  // The prompt names the recipient independently of the generation's play order.
  const target = title.data?.length === 1 ? title.data[0] : undefined;
  const recipient = target?.type === 2 && target.value !== color && target.value !== thisPlayer.color ?
    players?.find(player => player.color === target.value) : undefined;
  const pass = recipient && distinctPlayer(players, recipient) ? recipient : undefined;
  const quantity = (optional ? 'Change pick · ' : 'Keep ') + (min === 1 ? '1 card' : '2 cards');
  const note = optional ? plainWords(deadline) : undefined;
  return {quantity, pass, note, label: [quantity, pass && 'Pass to ' + opponentName(pass), note].filter(Boolean).join('. ')};
}

function DraftOrder({view, active, recipient, ref}: {
  view: PlayerView; active: boolean; recipient?: PublicPlayer; ref: React.RefObject<React.ComponentRef<typeof View> | null>;
}) {
  // Keep the hidden Turn list tall enough that iOS won't clamp its scroll position.
  const height = useRef(0);
  if (!active) return <View style={{height: height.current}} />;
  const {game, players} = view;
  const seated = viewerSeat(view, view.thisPlayer);
  const ordered = Number.isSafeInteger(game.generation) && game.generation >= 2 && seated &&
    players.length >= 2 && players.length <= 5 && players.every(player => distinctPlayer(players, player));
  return (
    <View ref={ref} onLayout={event => {height.current = event.nativeEvent.layout.height;}}>
      <Seats view={view} player={seated ? view.thisPlayer : undefined} draft={{ordered, recipient}} />
    </View>
  );
}

const Turn = React.memo(function Turn({resultLine, clearance, view, handByType, refresh, onRefresh, active, sheet, notice: shared, delayed, onSubmit, onActivity, busy, paused, prompt, turn, update, confirmMove, returnToCards, returnToMars, decision, recap}:
  Pick<Props, 'view' | 'onRefresh' | 'sheet' | 'notice' | 'delayed' | 'onSubmit' | 'onActivity' | 'confirmMove' | 'decision' | 'recap'> & {
    resultLine?: (room?: number) => React.ReactNode; busy: Off; paused: Off; handByType: boolean;
  clearance: number; returnToCards: () => void; returnToMars: () => void; refresh: Refresh; active: boolean; prompt: Prompt; turn: TurnDraft; update: (turn: TurnDraft) => void;
}) {
  const finding = React.useContext(CardSearch)?.active && active;
  const {step, draft} = turn;
  const [reference, showReference] = useSheet();
  const book = useDetailFocus(reference);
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
    const inner = scroller.current?.getInnerViewRef?.() ?? origin.current;
    if (!node || !inner) return;
    node.measureLayout(inner, (_, y) => {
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
  const {width, height, fontScale} = useWindowDimensions();
  const endMove = () => {
    update({step, draft: {}});
    if (turn.from) returnToCards();
    else if (turn.fromMars) returnToMars();
  };
  const cancel = {label: turn.from === 'hand' ? 'Back to hand' : turn.from ? 'Back to my board' :
    turn.fromMars ? 'Back to Mars' : 'Cancel', back: endMove};
  const choice = activeChoice({view, prompt, draft, onChange: setDraft, returnTo: cancel});
  const {project} = choice;
  const paying = !!project || choice.prompt.type === 'payment';
  const tight = height / fontScale < 780;
  const payments = paymentRows(choice);
  const shortcut = turn.from && draft.index !== undefined && prompt.options?.[draft.index] === choice.prompt;
  const returnTo = shortcut ? cancel : project ? {
    path: choice.stepBack?.path,
    label: isStandardPicker(choice.prompt) ? 'Back to standard projects' : 'Back to projects',
    back: () => choice.onChange({}),
  } : undefined;
  const cancelMove = project && !turn.from && prompt.type === 'or' ? endMove : undefined;
  // Without a card to name, the payment needs the decision's own title.
  const titledPayment = paying && !project;
  // Keep the controls that change this screen out of the scroll area, where they
  // would slide up to the tab bar. A small screen needs that height for the choices.
  const payable = choice.prompt.type === 'projectCard' || choice.prompt.type === 'payment';
  const chosen = !project && !tight && prompt.type === 'or' && draft.index !== undefined ? prompt.options?.[draft.index] : undefined;

  // The action that was picked has its own title and Cancel, so nothing else sits above its choices.
  const menu = !!turnOptions(view)?.length;
  const picked = menu && draft.index !== undefined;
  const choosingSpace = choice.prompt.type === 'space';
  const placement = usePlacement(view, choice.prompt, choice.draft, active && !sheet && paused !== true && busy !== true);
  const opening = prompt.type === 'initialCards';
  const [footer, setFooter] = useState(0);
  const count = prompt.options?.length ?? 0;
  const review = opening && step === count;
  const editOpening = {label: 'Edit opening', back: () => setStep(0)};
  const back = !active ? undefined : review ? editOpening : project ? returnTo : choice.stepBack;
  const result = decide(view, prompt, draft);
  const budget = opening ? openingBudget(view, prompt, draft) : undefined;
  const over = budget?.balance !== undefined && budget.balance < 0;
  const drafting = !!draftPrompt(view);
  const identified = drafting && viewerSeat(view) && distinctPlayer(view.players, view.thisPlayer);
  const drafted = identified && view.draftedCards?.length ? view.draftedCards : undefined;
  const notice = shared && <DraftedShown value={!!drafted}>{shared}</DraftedShown>;

  // The restored pick is valid before its first layout, including after a type size change.
  const [preparing, setPreparing] = useState(false);
  const display = width + ':' + fontScale;
  const [measured, setMeasured] = useState<string>();
  React.useLayoutEffect(() => {
    if (drafting) setMeasured(display);
  }, [drafting, display]);
  const title = review ? 'Confirm opening' : opening ? 'Review opening' : drafting ? 'Draft' : buttonTitle(prompt, draft, view);
  const choosingAction = menu && !picked;
  const stackedMenu = choosingAction && fontScale > 1.5;
  const inlineRecap = stackedMenu && fontScale > 2.5;

  // The recap's tap area already spaces its one line, so all seven actions and Pass fit a short screen.
  const shortMenu = choosingAction && height < 700;
  const closeMenu = stackedMenu || shortMenu && !!recap?.closed;
  React.useLayoutEffect(() => {
    if (review || edit.current === undefined) return;
    if (edit.current > 0) focusPart(edit.current);
    else if (anchor.offset > 0) scroller.current?.scrollTo({y: 0, animated: false});
    edit.current = undefined;
  }, [review]);
  const candidate = project ?? (choice.prompt.type === 'card' && choice.draft.cards?.length === 1
    ? choice.prompt.cards?.find(card => card.name === choice.draft.cards?.[0]) : undefined);
  const loss = lossPreview(choice.prompt, view);
  const compound = choice.prompt.type === 'and' ? choice.prompt.options : undefined;
  const showIssue = !!result.issue && !paying && !over && !(payments.length && result.issue.startsWith('Add '));
  const quantity = pairedAmount(choice.prompt, choice.draft);
  const swapped = paying;
  const [listScrolled, setListScrolled] = useState(false);
  const [paymentScrolled, setPaymentScrolled] = useState(false);
  if (!paying && paymentScrolled) setPaymentScrolled(false);
  const warning = !candidate?.stage && candidate?.commitWarning;

  // Resizing the iOS scroll view during its bounce snaps the list to the top.
  const overlay = Platform.OS === 'ios' && delayed && notice;
  const [noticeHeight, setNoticeHeight] = useState(0);
  const [returning, setReturning] = useState(false);
  const [keepSpace, setKeepSpace] = useState(false);
  const covered = overlay && !returning ? noticeHeight : 0;
  const inset = choosingSpace ? layout.gap : layout.gutter;

  // A shorter payment dock can expand the hidden list and clamp its saved position.
  const content = [s.content, {paddingBottom: inset + (keepSpace ? noticeHeight : covered) + (swapped ? footer + clearance : 0)}];
  const [minHeight, setSearchHeight] = useState<ListHeight>(0);
  const scroll = {ref: scroller, anchor, clearance: covered, noticeHeight: covered, setSearchHeight};
  const [titleTop, setTitleTop] = useState(placingTop);
  const onTitle = (top: number) => setTitleTop(Math.min(placingTop, top));
  const order = useRef<React.ComponentRef<typeof View>>(null);
  const {chosen: chosenCard, setViewport, room, revealHeight} = useChosenCard(scroll, active && !swapped && !review,
    drafting ? draft.cards : budget?.name, order, form);
  React.useLayoutEffect(() => {
    if (drafting && anchor.offset > 0) {
      anchor.offset = 0;
      scroller.current?.scrollTo?.({y: 0, animated: false});
    }
  }, [decision, drafting, anchor]);
  React.useLayoutEffect(toForm, [draft.index]);
  const heading = useRef<React.ComponentRef<typeof Text>>(null);
  const projectTitle = useRef<React.ComponentRef<typeof View>>(null);
  const pickerHeading = !project && draft.index !== undefined && (choosingSpace || picked) ? projectTitle : undefined;
  const announced = useRef<string | undefined | null>(null);
  const unconfirmed = !!confirmMove;
  const showPayment = paying && !unconfirmed;

  // At maximum text on a short screen, two scroll areas leave less than one control for payment.
  const singlePage = showPayment && height / fontScale < 250;

  // Fractional offsets can fall just short of the measured content height at the end.
  const paymentOverflow = usePaymentOverflow(showPayment, singlePage ? 0.5 : s.content.paddingBottom, covered,
    choice.stepBack?.path ?? project?.name);
  React.useEffect(() => {
    if (unconfirmed) announced.current = null;
    if (Platform.OS !== 'ios' || !active || swapped && !titledPayment || announced.current === decision) return;
    const frame = requestAnimationFrame(() => {
      announced.current = decision;
      const target = projectTitle.current ?? heading.current;
      if (target) AccessibilityInfo.sendAccessibilityEvent(target, 'focus');
    });
    return () => cancelAnimationFrame(frame);
  }, [active, swapped, titledPayment, unconfirmed, decision]);
  const scale = phoneScale(width);
  const offer = drafting ? draftOffer(view, prompt) : undefined;

  // Allow for the extra leading in the native line boxes before each pair.
  const draftSpacing = drafting ? {marginTop: -4 / 3 * scale} : undefined;
  const fee = choice.prompt.type === 'payment' && choice.prompt !== prompt ? choice.prompt : undefined;
  const serverTitle = offer?.label ?? questionTitle(prompt, view);
  const promptTitle = !serverTitle || drafting && /\$\{\d+\}/.test(serverTitle) ? 'Your turn' : serverTitle;
  const recapPanel = <Recap key="recap" compact={stackedMenu || !choosingAction} view={view} recap={recap} hidden={payable || choosingSpace || picked} onActivity={onActivity} />;
  const question = (
    <>
      {prompt.sourceCard && !choosingSpace && !amountOnly(prompt, view) &&
        !(fee?.sourceCard === prompt.sourceCard && amountOnly(fee, view)) && <Text style={s.mint}>{cardName(prompt.sourceCard)}</Text>}
      {offer ? <View style={{gap: 4}}>
        <View style={[s.draftRow, {columnGap: 8 * scale, rowGap: 4 * scale}]}>
          <Text ref={heading} accessible accessibilityRole="header" accessibilityLabel={promptTitle}
            style={type.title}>{offer.quantity}</Text>
          {offer.pass && <Text aria-hidden style={{fontWeight: '700', fontSize: size.head, color: c.muted, maxWidth: '100%'}}>
            Pass to <Text style={{color: draftColor(offer.pass)}}>{opponentName(offer.pass)}</Text>
          </Text>}
        </View>
        {!!offer.note && <Text aria-hidden style={type.body}>
          {offer.note}
        </Text>}
      </View> : <Text ref={heading} accessible accessibilityRole="header" style={inlineRecap ? s.menuHeading : s.heading}
        accessibilityLabel={stackedMenu ? promptTitle : undefined}>
        {inlineRecap ? secondActionOrPass(view, prompt) ? 'Second action or pass' : prompt.title === 'Take your first action' ? 'First action' : 'Next action' : promptTitle}
      </Text>}
      {!!fee?.sourceCard && fee.sourceCard !== prompt.sourceCard && !amountOnly(fee, view) && <Text style={s.mint}>{cardName(fee.sourceCard)}</Text>}
      {fee && titledPayment && fee !== chosen && <Text style={s.strong}>{questionTitle(fee, view)}</Text>}
    </>
  );
  const paymentDetails = showPayment && <>
    {titledPayment && question}
    <Payment {...choice} disabled={busy} returnTo={returnTo} cancel={cancelMove} card={project} covers={active} />
  </>;
  const body = (
    <>
      <HeaderBack step={back} />
      {chosen && !finding && <View style={[s.pinned, choosingSpace && {borderBottomWidth: 0}]}>
        <ChosenAction pickerHeading={pickerHeading} option={chosen} view={view} disabled={busy} label={cancel.label} onChange={cancel.back} onTitle={onTitle} />
      </View>}
      <View style={[s.grow, singlePage && {marginBottom: clearance}]}>
        {review && budget && <ScrollView testID="opening.review" {...refresh('turn' + step, active && !reference)}
          contentContainerStyle={content} style={s.grow}>
          <OpeningReview prompt={prompt} draft={draft} budget={budget} go={setStep} />
        </ScrollView>}
        <Layer hidden={swapped || review}>
          <ScrollView testID="turn.scroll" ref={scroller} {...refresh('turn0', active && !swapped && !review && !reference, {onScroll: e => {
            const y = e.nativeEvent.contentOffset.y;
            if (Platform.OS === 'ios' && (y < 0) !== (anchor.offset < 0)) setReturning(y < 0);

            // Removing the warning's space while it is in view would clamp the scroll offset.
            if (covered || keepSpace) {
              const {contentSize, layoutMeasurement} = e.nativeEvent;
              setKeepSpace(y > 0 && y + layoutMeasurement.height > contentSize.height - noticeHeight);
            }
            setListScrolled(y !== 0);
            anchor.offset = y;
          }})}
            contentContainerStyle={[...content, finding && {paddingTop: 0}, {minHeight: typeof minHeight === 'number' ? Math.max(minHeight, revealHeight) : `max(${minHeight}, ${revealHeight}px)` as ListHeight}]}
            onLayout={e => setViewport(e.nativeEvent.layout.height)}
            keyboardShouldPersistTaps="handled" keyboardDismissMode={Platform.OS === 'web' ? 'none' : 'on-drag'}
            style={s.grow}>
            <ChosenCard value={chosenCard}>
              <View key={decision} ref={origin} collapsable={false} style={drafting ? {gap: 22} : closeMenu ? {gap: 4} : s.section}>
                {budget ? (
                  <Opening view={view} prompt={prompt} draft={draft} budget={budget} onChange={setDraft} parts={parts.current} />
                ) : (
                  <>
                    {drafting ? <>
                      {question}
                      <DraftOrder ref={order} view={view} active={active} recipient={offer?.pass} />
                      {recapPanel}
                    </> : (
                      <View style={inlineRecap ? {flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between'} :
                        stackedMenu || shortMenu ? {gap: 4} : {display: 'contents'}}>
                        {!titledPayment && !pickerHeading && question}
                        {recapPanel}
                      </View>
                    )}
                    <View ref={form} collapsable={false} style={draftSpacing}>
                      <GridPending value={drafting ? setPreparing : undefined}>
                        <PlayForm pickerHeading={pickerHeading} partRefs={parts.current} view={view} prompt={prompt} draft={draft} onChange={setDraft} pinned
                          scroll={scroll} handByType={handByType} choicePinned={!!chosen || !!project || (finding && !!pickerHeading)}
                          disabled={busy} returnTo={cancel}
                          placement={{...placement, room, onTitle}} />
                      </GridPending>
                    </View>
                    {drafted &&
                      <View testID="draft.reference" style={draftSpacing}>
                        <Cards cards={drafted} title="Drafted" />
                      </View>}
                  </>
                )}
              </View>
            </ChosenCard>
          </ScrollView>
        </Layer>
        {/* Drawn again after an unconfirmed move, so VoiceOver starts here again. */}
        {showPayment && <ScrollView testID={singlePage ? 'payment.page' : 'payment.scroll'} {...refresh('payment', active, {
          onScroll: e => {
            const y = e.nativeEvent.contentOffset.y;
            if (paymentOverflow.scroll(y)) setPaymentScrolled(y !== 0);
          },
        })} style={StyleSheet.absoluteFill} onLayout={e => paymentOverflow.layout(e.nativeEvent.layout.height)}
          onContentSizeChange={paymentOverflow.content}
          contentContainerStyle={singlePage ? {paddingBottom: covered} :
            [s.content, {paddingTop: layout.small, paddingBottom: s.content.paddingBottom + covered}]}>
          {singlePage ? <>
            <View testID="payment.scroll" style={[s.content, {paddingTop: layout.small, paddingBottom: layout.small}]}>{paymentDetails}</View>
            {moveActions()}
          </> : paymentDetails}
        </ScrollView>}
        {showPayment && paymentOverflow.cue('payment.more')}
        {overlay && <ScrollView scrollsToTop={false} keyboardShouldPersistTaps="handled" style={[s.dock, {bottom: 0, maxHeight: '75%'}]}
          contentContainerStyle={{paddingHorizontal: layout.gutter, paddingVertical: 4}}
          onLayout={event => setNoticeHeight(event.nativeEvent.layout.height)}>{overlay}</ScrollView>}
      </View>
      {!singlePage && moveActions()}
      {!finding && !(paying ? paymentScrolled : listScrolled) && resultLine?.(paying && !chosen ? layout.small : !chosen && !pickerHeading ? resultRoom : choosingSpace ? resultRoom + titleTop : chosenRoom)}
      {reference && budget && <StandardProjects name={budget.name} close={() => showReference(false)} />}
    </>
  );

  function moveActions() {
    return (
      <MoveActions inline={singlePage} payments={payments} action={turn} sheet={sheet} busy={busy} paused={!hasRequest(view) || drafting && (!identified || measured !== display || preparing) || paused}
        clearance={opening ? 0 : clearance} onHeight={setFooter}
        decision={result} label={choosingAction ? undefined : candidate?.stage ? 'Continue · ' + cardName(candidate.name) : title} onPress={() => {
          if (!result.response) return;
          if (opening && !review) update({step: count, draft});
          else if (candidate?.stage) update({...turn, plan: {name: candidate.name, actions: [result.response], steps: []}});
          else onSubmit(result.response, title, drafting ? () => setDraft({}) : undefined);
        }}>
        {(!hasRequest(view) || choice.prompt.type === 'player' && !playerTargets(choice.prompt).length) &&
          <Revision testID="turn.refresh" label="Refresh" onPress={onRefresh} disabled={busy} />}
        {!overlay && notice}
        {!!compound && <View style={{gap: 2}}>
          {compound.map((part, index) => {
            const partDraft = child(choice.draft, index);
            const valid = decide(view, part, partDraft).response;
            const answer = !valid && !amountOnly(part, view) ? questionTitle(part, view)
              : part.type === 'resource' ? resourceChoice(part, partDraft.value as keyof Units, quantity)
              : part.type === 'amount' ? String(amount(part, partDraft))
              : part.type === 'card' && partDraft.cards?.length
                ? (part.title === 'Select card to discard' ? 'Discard ' : '') + partDraft.cards.join(', ')
              : buttonTitle(part, partDraft, view);
            return <Control accessibilityRole="button" key={index} testID={'part.' + index}
              style={{paddingHorizontal: 12, justifyContent: 'center'}} onPress={() => focusPart(index)}>
              <Text style={valid ? s.mint : s.body}>{index + 1} · {valid ? '✓ ' : ''}{answer}</Text>
            </Control>;
          })}
        </View>}
        {!!warning && <Text style={s.active}>{warning}</Text>}
        {!!loss && <Text style={choice.prompt.loss?.target === view.color ? s.active : s.mint}>{loss}</Text>}
        {budget && <View style={[s.row,{flexWrap:'wrap',justifyContent:'space-between'}]}>
          {budget.balance !== undefined && (
            <Text style={over ? s.active : s.strong} accessibilityLiveRegion="polite">
              {over ? `Over budget by ${-budget.balance} M€`
                : `${budget.balance} M€ ${budget.name === 'Luna Trade Federation' ? 'in buying power' : 'left'}`}
            </Text>
          )}
          <Control ref={book} testID="opening.browse.2" accessibilityRole="button" accessibilityLabel="Standard projects" disabled={busy}
            onPress={guardNextPress(() => showReference(true))} style={[s.row, {paddingHorizontal: 10, marginLeft: 'auto'}]}>
            <Ionicons accessible={false} name="book-outline" size={18} color={c.revision}/>
            <Text style={[s.strong,{color:c.revision,flexShrink:1}]}>Standard projects</Text>
          </Control>
        </View>}
        {showIssue && (
          <Text accessibilityLiveRegion="polite" style={s.small}>
            {result.issue}
          </Text>
        )}
        {review && (
          <Revision testID="opening.back" label={editOpening.label} onPress={editOpening.back} disabled={busy} />
        )}
        {placement.selection && <PlacementResult active={placement.active} view={view} selection={placement.selection} />}
      </MoveActions>
    );
  }

  if (!opening) return body;

  // Cover the safe area beneath the tabs, leaving the deal and its controls on one backdrop.
  return (
    <View testID="opening.panel" style={[s.opening, {paddingBottom: clearance}]}>
      <View style={[styles.page, {marginHorizontal: -layout.gutter}]}>
        <Backdrop />
        {body}
      </View>
    </View>
  );
}, same);

// A longer line shrinks down to this share of its size, then gives way.
const smallestResult = 0.75;

/* What the last move paid, gained and placed, drawn as in Recap. `room` is the empty space below the header. */
function ResultLine({view, feedback, room, table}: {
  view: PlayerView; feedback: TimedFeedback; room: number; table: StockState;
}) {
  const [gap, setGap] = useState<Bounds>();
  const [line, setLine] = useState<Bounds>();
  const open = useCover(table);
  const spare = React.useSyncExternalStore(table.subscribe, () => table.place.spare) || layout.small;
  const losses: Array<React.ReactNode> = [];
  const gains: Array<React.ReactNode> = [];
  for (const key of Object.keys(feedback.resources) as (keyof Units)[]) {
    const change = feedback.resources[key];
    for (const field of ['stock', 'production'] as const) {
      const value = change?.[field];
      if (!value) continue;
      (value < 0 ? losses : gains).push(<View key={key + field} style={[s.row, {gap: 3}]}>
        <Text maxFontSizeMultiplier={1.4} style={[s.delta, {color: value < 0 ? c.hot : c.mint}]}>{(value > 0 ? '+' : '') + value}</Text>
        {field === 'production' ? <ProductionIcon name={key} size={11} /> : <BoardIcon name={key} size={15} />}
      </View>);
    }
  }
  for (const link of feedback.placements ?? []) {
    const space = view.game.spaces.find(item => item.id === link.id);
    if (space?.tileType === undefined) continue;
    gains.push(<View key={link.event} style={[s.row, {gap: 3}]}>
      <BoardIcon name={tileArt(space.tileType)} size={16} />
      <Text maxFontSizeMultiplier={1.4} style={[s.delta, {color: c.body}]}>{spaceName(space)}</Text>
    </View>);
  }
  if ((!losses.length && !gains.length) || feedback.expiresAt <= Date.now()) return null;
  const scale = gap && line?.width ? Math.min(1, gap.width / line.width) : 1;
  const height = spare + room;

  // The measured gap can be older than `height`.
  const show = !open && fits(gap && {...gap, height: Math.min(gap.height, height)},
    line && {width: line.width * smallestResult, height: line.height * scale});
  const measure = (save: (bounds: Bounds) => void) => (event: LayoutChangeEvent) => save(event.nativeEvent.layout);

  // Fills the space that is always empty between the rule under the stock and the screen's first content.
  return <View testID="move.line" pointerEvents="none" aria-hidden accessible={false} onLayout={measure(setGap)}
    style={[s.result, {top: -spare, height}]}>
    <View testID="move.changes" onLayout={measure(setLine)}
      style={[s.changes, naturalWidth, {opacity: show ? 1 : 0}, scale < 1 && {transform: [{scale}]}]}>
      {losses}
      {!!losses.length && !!gains.length &&
        <Ionicons name="arrow-forward" size={15} color={c.muted} accessible={false} allowFontScaling={false} />}
      {gains}
    </View>
  </View>;
}

const minimumRowHeight = 51;

const tabBarHeight = (width: number, fontScale: number) => Math.max(52, Math.round(56 * phoneScale(width)), 26 + 13.5 * fontScale);

// The bar draws again only for its own tab, size and turn mark.
const TabBar = React.memo(function TabBar({table, tab, bottom, searching, busy, pending, visit, select, onHeight}: {
  table: StockState; tab: number; bottom: number; searching: boolean; busy: Off; pending: boolean;
  visit: React.ComponentProps<typeof Control>['visit']; select: (tab: number) => void; onHeight: (height: number) => void;
}) {
  const swipes = React.useContext(GameSwipes);
  const {width, fontScale} = useWindowDimensions();
  const [step, setStep] = useState(0);
  const index = tabs.findIndex(([id]) => id === tab);
  const {position, lift} = useTabMotion(index, searching ? 0 : step);
  const TabContent = RN.Animated?.View ?? View;
  const scale = phoneScale(width);
  const tabWidth = step || contentWidth(width) / tabs.length;

  // Web ignores adjustsFontSizeToFit. Let the wider of Players and History size the row.
  const [playersWidth, setPlayersWidth] = useState(0);
  const [historyWidth, setHistoryWidth] = useState(0);
  const labelWidth = Math.max(playersWidth, historyWidth);
  const fit = labelWidth > tabWidth - 12 ? {transform: [{scale: (tabWidth - 12) / labelWidth}]} : undefined;
  const caption = Math.min(size.compact * fontScale, 15, tabWidth / (5.2 * scale));
  const tabHeight = tabBarHeight(width, fontScale);
  return <UnderStock table={table} hidden={searching} testID="game.tabs" pointerEvents={searching ? 'none' : 'auto'}
    style={[s.tabs, {bottom}, searching && {opacity: 0}]} onLayout={event => {
      const {width, height} = event.nativeEvent.layout;
      if (swipes) {
        swipes.interrupt();
        swipes.barWidth = width;
      }
      setStep(width / tabs.length);
      onHeight(height);
    }} onTouchStart={swipes && (event => {
      keepTouch(event);
      swipes.begin(event, swipes.page, swipes.barWidth);
    })}>
    <TabContent testID="game.pill" pointerEvents="none" aria-hidden
      style={[s.pill, {width: tabWidth - 8, transform: [{translateX: position ?? index * tabWidth}]}]} />
    {tabs.map(([i, name, icon], index) => {
      const selected = !searching && tab === i;
      const disabled = searching || i === 3 && busy;
      const color = selected ? c.cyan : c.muted;
      const waiting = i === 0 && pending;
      const translateY = lift[index] ?? 0;
      return <Control key={name} testID={`tab.${i}`} accessibilityRole="tab" visit={visit}
        accessibilityLabel={waiting ? 'Your turn' : name}
        accessibilityState={{selected}} disabled={disabled}
        onPress={() => select(i)}
        style={[s.tab, {minHeight: tabHeight}, disabled === true && {opacity: 0.55}]}>
        <TabContent pointerEvents="none" style={[s.tabContent, {gap: 2, transform: [{translateY}]}]}>
          <Ionicons name={icon} size={Math.round(20 * scale)} color={color} />
          <Text numberOfLines={1} adjustsFontSizeToFit allowFontScaling={false}
            onLayout={Platform.OS === 'web' && (i === 4 || i === 3) ? event => {
              const update = i === 4 ? setPlayersWidth : setHistoryWidth;
              update(event.nativeEvent.layout.width);
            } : undefined}
            style={[{color, fontSize: caption, fontWeight: '500'}, fit]}>{name}</Text>
          {waiting && <View style={s.pending} />}
        </TabContent>
      </Control>;
    })}
  </UnderStock>;
});

function NextGame({offer: {message, action, announce}, bottom, height, measure}: {
  offer: NextGameOffer; bottom: number; height: number; measure: (height: number) => void;
}) {
  const activate = useTurnPress(action?.press, action);
  React.useEffect(() => {
    if (announce && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibilityWithOptions?.(message, {queue: true});
  }, [message, announce]);

  // A shorter progress message would let iOS clamp the list before the next result.
  const minHeight = action && !action.press ? height : minimumRowHeight;
  const color = action?.press ? c.ink : c.muted;
  return <View testID="next.row" style={[s.next, {bottom, minHeight}]} onLayout={event => measure(event.nativeEvent.layout.height)}>
    <Text accessible accessibilityLabel={message} accessibilityLiveRegion="polite"
      style={[type.head, {flex: 1}]}>{message}</Text>
    {action && <Control accessibilityRole="button" accessibilityLabel={action.label}
      disabled={!action.press} style={[styles.button, {maxWidth: '52%', alignSelf: 'flex-end',
        backgroundColor: action.press ? c.cyan : c.raised, opacity: 1}]}
      {...activate}>
      <Text style={[type.strong, {color, flexShrink: 1, textAlign: 'center', paddingVertical: 8}]}>{action.label}</Text>
      <Ionicons accessible={false} name={action.label === 'Retry' ? 'refresh-outline' : 'arrow-forward'} size={20} color={color} />
    </Control>}
  </View>;
}

export default function Play(props: Props) {
  const {view, hand, browsing} = props;
  const seated = viewerSeat(view);
  const swipes = React.useContext(GameSwipes);
  React.useLayoutEffect(() => {
    if (!hand?.filters.tags.length) return;
    const tags = hand.filters.tags.filter(tag => view.cardsInHand.some(card => printedTags(cardInfo(card.name)).includes(tag)));
    if (tags.length !== hand.filters.tags.length) hand.change({...hand.filters, tags});
  }, [hand, view.cardsInHand]);
  const [tab, setActive] = useState(browsing?.tab ?? 0);
  const [ownStock] = useState(() => new StockState());
  const table = props.stock ?? ownStock;
  const stockTrigger = useRef<HTMLElement | null>(null);

  // A new request to focus a board renders that board, even if it is already open.
  const [focusBoard, setFocusBoard] = useState({current: false});
  const boardFocus = useRef(focusBoard);
  const stockClosed = React.useCallback(() => {
    if (!boardFocus.current.current) stockTrigger.current?.focus();
    stockTrigger.current = null;
  }, []);

  // A new decision, a sheet or a lost seat closes the table.
  const stockAllowed = seated && !props.sheet;
  React.useLayoutEffect(() => () => table.set(false), [table, props.decision, stockAllowed]);

  const stockVisit = usePressVisit(props.decision + '/' + tab, !stockAllowed);
  const toggleStock = React.useCallback((event?: GestureResponderEvent) => {
    if (!stockVisit.live) return;
    if (!table.covered && Platform.OS === 'web') {
      const trigger = event?.currentTarget ?? document.activeElement;
      if (trigger instanceof window.HTMLElement) stockTrigger.current = trigger;
    }
    table.set(!table.covered);
  }, [table, stockVisit]);

  // Keep seat cells mounted under a reader so closing it preserves the scrolled rival.
  const disclosure = React.useMemo(() => seated ? {state: table, tab, visit: stockVisit, toggle: toggleStock,
    onColumns: (heading?: StockState['place']['heading']) => table.measure({heading}),
  } : undefined, [seated, table, tab, stockVisit, toggleStock]);
  const [rosterSeat, setRosterSeat] = useState(browsing?.rosterSeat ?? null);
  const [replacement, setReplace] = useState<Pick<Route, 'name' | 'from'>>();
  const [stockReturn, setStockReturn] = useState<StockReturn & {replacement?: typeof replacement} | undefined>(browsing?.stockReturn);
  const tabVisit = usePressVisit(String(tab));
  const [overviewVisit, setOverviewVisit] = useState(0);
  const players = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const roster = tab === 4;
  const viewed = roster && seated && rosterSeat ? boardSeat(view, rosterSeat) : undefined;
  if (rosterSeat && !boardSeat(view, rosterSeat)) {
    setRosterSeat(null);
    if (roster && view.game.phase === 'end') setActive(0);
  }
  const bodyTab = viewed ? 2 : tab;
  const [finding, setFinding] = useState(false);
  const [typing, setTyping] = useState(false);
  React.useEffect(() => {
    const show = Keyboard.addListener?.(Platform.OS === 'android' ? 'keyboardDidShow' : 'keyboardWillShow', () => setTyping(true));
    const hide = Keyboard.addListener?.(Platform.OS === 'android' ? 'keyboardDidHide' : 'keyboardWillHide', () => setTyping(false));
    return () => {
      show?.remove();
      hide?.remove();
    };
  }, []);
  const searching = (bodyTab === 2 || tab === 0) && typing;
  const [unseen, setUnseen] = useState(tab !== 0);
  const newTurn = unseen && seated && !!view.waitingFor && hasRequest(view);
  React.useEffect(() => {
    if (newTurn) AccessibilityInfo.announceForAccessibility?.('Your turn');
  }, [newTurn]);
  const [turn, setTurn] = useState<TurnDraft>(() => seated && props.initial || {step: 0, draft: {}});
  const [side, setSide] = useState(browsing?.side ?? (turn.from === 'played' ? 'board' : 'hand'));

  // Lay out the private hand behind Turn so its first visible frame has the final columns and art.
  // An iPhone does that a moment after Turn is on screen.
  const [mounted, setMounted] = useState(() => {
    const tabs = tab === 1 ? [0, 1] : [0];
    if (tab === 4) tabs.push(4);
    if (tab === 4 || tab === 2 || turn.from || Platform.OS !== 'ios' && handSize(view)) tabs.push(2);
    return tabs;
  });

  // A History link needs the measured tracks and map before switching tabs.
  if (tab === 3 && !mounted.includes(1) && view.game.spaces.some(space => space.placement)) {
    setMounted([...mounted, 1]);
  }

  // The hand and the map are the slowest tabs to draw, so they are drawn before the player asks for them.
  const drawn = useUntilLeft(mounted);
  const prepare = (tab: number, wait?: number) => afterScreen(() => setMounted(tabs => tabs.includes(tab) ? tabs : [...tabs, tab]), wait);
  React.useEffect(() => handSize(view) ? prepare(2) : undefined, []);
  React.useEffect(() => view.game.spaces?.length ? prepare(1, 300) : undefined, []);

  const bottom = Math.max(useSafeAreaInsets().bottom, layout.gap);
  const {width, fontScale} = useWindowDimensions();
  const [barHeight, setBarHeight] = useState(tabBarHeight(width, fontScale));
  const [nextHeight, setNextHeight] = useState(minimumRowHeight);
  const index = tabs.findIndex(([id]) => id === tab);
  const measureStock = React.useCallback((top: number, spare: number) => table.measure({top, spare}), [table]);
  const tabClearance = bottom + barHeight + tabGap;
  const clearance = searching ? layout.gap : tabClearance;
  const [noticeHeight, setNoticeHeight] = useState(0);
  const noticeInset = props.notice ? noticeHeight : 0;
  const listInset = clearance + noticeInset;
  React.useLayoutEffect(() => props.onClearance?.(clearance), [props.onClearance, clearance]);

  React.useLayoutEffect(() => {
    if (!browsing) return;
    browsing.tab = tab;
    browsing.side = side;
    browsing.rosterSeat = rosterSeat;
    browsing.stockReturn = stockReturn && {tab: stockReturn.tab, seat: stockReturn.seat};
    for (const key of browsing.boards.keys()) {
      if (!boardSeat(view, key)) browsing.boards.delete(key);
    }
  }, [browsing, tab, side, rosterSeat, stockReturn, view.players]);

  const [pulling, setPulling] = useState<string>();
  const [finished, setFinished] = useState<string>();
  const [ready, setReady] = useState<string>();
  const dragging = useRef<string | undefined>(undefined);
  const inFront = useRef(new Set<string>());
  const endDrag = React.useCallback((list: string) => {
    if (dragging.current !== list) return;
    dragging.current = undefined;
    setReady(undefined);
  }, []);

  // A list that is replaced or covered may never send the end of its drag, or send it late.
  const attach = React.useCallback((list: string) => {
    const lists = inFront.current;
    lists.add(list);
    return () => {
      lists.delete(list);
      endDrag(list);
    };
  }, [endDrag]);

  const refreshGame = useLatest(props.onRefresh);
  const goBack = useLatest(props.onBack);
  const retry = props.delayed && !props.confirmMove ? refreshGame : undefined;
  const [stepBack, publishBack] = useState<StepBack>();
  const [waitingScrolled, setWaitingScrolled] = useState<number>();
  const read = useLatest(async (list: string) => {
    if (props.busy || pulling) return;
    setFinished(undefined);
    setPulling(list);
    try {
      await props.onRefresh();
    } finally {
      if (Platform.OS === 'ios') setFinished(list);
      setPulling(undefined);
    }
  });

  // Only the lists read this, so a new Back step shows without waiting for them.
  const toTop = React.useDeferredValue(!retry && !stepBack);
  const refresh: Refresh = React.useCallback((list, active, drag = {}) => {
    // A prior read can finish under the next pull.
    const done = finished === list && ready !== list;
    return {
      // iOS can also treat a header tap as a request to scroll the restored list to the top.
      scrollsToTop: active && toTop,
      scrollEventThrottle: 16,
      refreshControl: Platform.OS === 'web' ? undefined : (
        <GamePull list={list} attach={attach} ready={ready === list} refreshing={pulling === list} onRefresh={() => read(list)}
          accessibilityLabel={pulling === list ? 'Updating game' : undefined}
          tintColor={done ? 'transparent' : c.hot} progressViewOffset={Platform.OS === 'ios' ? (done ? -60 : -9) : undefined} />
      ),
      ...(Platform.OS !== 'ios' ? drag : {
        onScrollBeginDrag: e => {
          if (inFront.current.has(list)) dragging.current = list;
          if (done) setFinished(undefined);
          drag.onScrollBeginDrag?.(e);
        },
        onScroll: e => {
          drag.onScroll?.(e);
          if (dragging.current !== list) return;
          const past = e.nativeEvent.contentOffset.y <= -pullDistance;
          setReady(past ? list : undefined);
        },
        onScrollEndDrag: e => {
          endDrag(list);
          drag.onScrollEndDrag?.(e);
          if (e.nativeEvent.contentOffset.y <= -pullDistance) void read(list);
        },
      }),
    };
  }, [finished, ready, pulling, toTop, attach, endDrag, read]);
  const checking = !!(props.refreshing || pulling || (ready && !props.busy));

  // Most checks end sooner than this. Showing each one would only make the ring and the buttons flash.
  const [shown, setShown] = useState(false);
  const showCheck = React.useCallback(() => setShown(true), []);
  React.useEffect(() => {
    if (!checking) return;
    const timer = setTimeout(showCheck, 400);
    return () => {
      clearTimeout(timer);
      setShown(false);
    };
  }, [checking, showCheck]);
  const check: Off = checking && (shown || 'check');
  const paused: Off = !!props.delayed || check;
  const busy: Off = !!props.busy && (check || true);
  const fresh = !props.delayed && !props.confirmMove && seated;
  const current = fresh && hasRequest(view);
  const prices = fresh && (!view.waitingFor || current);
  const projects = React.useMemo(() => currentProjects(view, prices && distinctPlayer(view.players, view.thisPlayer)), [view, prices]);

  const map = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const offset = useRef(0);
  const mapTop = useRef(0);
  const [mapEntry, setMapEntry] = useState(0);
  const setTab = useLatest((i: number, direct: boolean = false, fromStock: boolean = false) => {
    if (table.covered) {
      table.set(false);
      if (!fromStock) return false;
    }
    const blocked = i === 3 && props.busy;
    swipes?.finish(!blocked && i !== tab);
    if (blocked) {
      if (check) showCheck();
      return false;
    }
    if (!fromStock) setStockReturn(undefined);
    else if (!roster || !stockReturn) setStockReturn({tab, seat: rosterSeat, replacement});
    if (tab === 0 && i !== 0) props.onWaiting?.(false);

    // The tab being left stays mounted, so its search field would keep the keyboard open.
    Keyboard.dismiss();
    if (i === 3 || tab === 3) props.onActivity(i === 3, direct);
    if (i !== 3) setMounted(current => {
      if (current.includes(i)) return current;
      return i === 4 && !current.includes(2) ? [...current, 2, 4] : [...current, i];
    });
    setReplace(undefined);
    if (i !== 1 && props.placement) props.clearPlacement();
    if (tab === 1 && i !== 1 && Platform.OS === 'ios') setMapEntry(Math.max(0, offset.current));
    if (i === 0) setUnseen(false);
    setActive(i);
    return true;
  });
  const showScales = useLatest(() => {
    setMapEntry(0);
    map.current?.scrollTo?.({y: 0, animated: false});
    setTab(1);
  });
  const pressTab = useLatest((i: number) => {
    if (i === 4 && !table.covered) {
      setRosterSeat(null);

      // Building every row again costs a frame, so do it only when a heading or a sort has to go back.
      const left = browsing?.comparison;
      if (left?.mode === 'overview' && !left.sort) players.current?.scrollTo?.({y: 0, animated: false});
      else {
        if (browsing) browsing.comparison = undefined;
        setOverviewVisit(n => n + 1);
      }
    }
    setTab(i);
  });
  const [reading, setReading] = useState(false);
  const webScroll = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  React.useEffect(() => () => clearTimeout(webScroll.current), []);
  const scrolling = useRef<'drag' | 'momentum' | 'caught' | undefined>(undefined);
  const [mapHeight, setMapHeight] = useState(0);
  const highlight = props.placement && placementTarget(view.game.spaces, props.placement);
  React.useLayoutEffect(() => {
    if (!props.placement) return;
    if (!highlight) return props.clearPlacement();
    if (tab === 1) return;

    // Move the hidden iOS scroll view in the same native update that reveals it.
    if (Platform.OS === 'ios') setMapEntry(mapTop.current);
    setTab(1);
    const space = view.game.spaces.find(space => space.id === highlight);
    if (space) AccessibilityInfo.announceForAccessibility?.(describe(space,view));
  }, [props.placement, highlight, tab]);
  // The current preview can finish while the table covers the controls that requested it.
  const promptVisit = usePressVisit(props.decision, !seated);
  const input = usePressVisit(turn);
  const write = useLatest((next: TurnDraft) => {
    setTurn(next);
    if (hasRequest(view)) props.save(next);
  });

  // Each of these belongs to one decision or one draft, so an older one can never change a newer choice.
  const saveTurn = React.useCallback((next: TurnDraft) => {
    if (promptVisit.live) write(next);
  }, [promptVisit, write]);
  const update = React.useCallback((next: TurnDraft) => {
    if (input.live && !table.covered) saveTurn(next);
  }, [input, table, saveTurn]);
  // These only start a choice on this phone, so they stay while a check runs.
  const choosing = current && (!props.busy || !!check);
  const fromMars = choosing && !turn.plan && turn.draft.index === undefined;
  const chooseGoal = React.useMemo(() => fromMars ? (next: Draft) => {
    update({...turn, fromMars: true, draft: {...turn.draft, ...next, children: {...turn.draft.children, ...next.children}}});
    setTab(0);
  } : undefined, [fromMars, turn, update, setTab]);
  const abandonPreview = useRef<() => void>(null);
  const keepBrowsing = React.useMemo(() => ({label: 'Keep browsing', back: () => setReplace(undefined)}), []);
  const replace = replacement && cardRoute(view, replacement.from, replacement.name, turn.draft)?.route;

  // Only the tab in view hears that its search has opened.
  const [idle, searchOpen] = React.useMemo(() => [false, true].map(active => ({active, change: setFinding})), []);
  const mapView = React.useMemo(() => ({ref: map, height: mapHeight - listInset, top: mapTop}), [mapHeight, listInset]);
  const toTurn = React.useCallback(() => {setTab(0);}, [setTab]);
  const toMars = React.useCallback(() => {setTab(1);}, [setTab]);
  const toHistory = React.useCallback(() => {setTab(3, true);}, [setTab]);

  const feedback = seated && !viewed && !props.covered && !props.sheet && !replace && props.feedback &&
    props.feedback.expiresAt > Date.now() ? props.feedback : undefined;
  const turnActive = tab === 0 && !turn.plan && !props.confirmMove && !props.covered && !replace;
  const cardsActive = bodyTab === 2 && !props.covered && !replace;
  const waiting = tab === 0 && seated && !props.confirmMove && !view.waitingFor && !props.covered && !props.sheet &&
    !searching && !replace && !turn.plan && !props.placement;
  const onWaiting = props.onWaiting;
  React.useLayoutEffect(() => {
    if (!waiting || !onWaiting) return;
    onWaiting(true);
    return () => onWaiting(false);
  }, [waiting, onWaiting]);
  const offer = waiting && props.nextGame !== 'recount' && props.nextGame;
  const waitingInset = props.nextGame ? tabClearance + nextHeight + layout.gap : 0;
  if (replacement && (props.confirmMove || !replace?.conflict)) setReplace(undefined);
  const [decision, setDecision] = useState(props.decision);
  if (decision !== props.decision) {
    setDecision(props.decision);
    if (stockReturn?.replacement) setStockReturn({...stockReturn, replacement: undefined});
    setTurn(seated && props.initial || {step: 0, draft: {}});
    setReplace(undefined);
    setUnseen(tab !== 0);
  } else if (turn.plan && view.waitingFor && !decide(view, view.waitingFor, turn.draft).response) {

    // A refresh can mark an action spent while its preview is open.
    setTurn({...turn, plan: undefined});
  }
  React.useLayoutEffect(() => {
    if (!swipes) return;
    swipes.page = typing || replace ? undefined : {index, count: tabs.length, select: i => setTab(tabs[i][0])};
  });
  React.useLayoutEffect(() => swipes?.cancel, [swipes, tab, side, rosterSeat, typing, replacement, tab === 0 && turn, !!props.confirmMove]);
  const chooseCard = React.useMemo(() => choosing ? (route: Route) => {
    if (route.conflict) return setReplace(route);
    if (!route.resume) update({step: 0, draft: route.draft, from: route.from});
    setTab(0);
  } : undefined, [choosing, update, setTab]);
  const resumeTurn = guardNextPress(() => setTab(0));
  const inspectPlayer = React.useCallback((player?: PublicPlayer) => {
    Keyboard.dismiss();
    setRosterSeat(player ? boardKey(player) : null);
  }, []);
  const showBoard = (player?: PublicPlayer, fromStock = false) => {
    boardFocus.current = {current: fromStock && Platform.OS === 'web'};
    setFocusBoard(boardFocus.current);
    inspectPlayer(player);
    setTab(4, false, fromStock);
  };
  const destination = roster && stockReturn && tabs.find(([i]) => i === stockReturn.tab);
  const leavePlayers = useLatest(() => {
    if (!stockReturn || !setTab(stockReturn.tab)) return;
    setRosterSeat(stockReturn.seat);
    setReplace(stockReturn.replacement);
  });
  const playerBack = destination ? {label: 'Back to ' + destination[1], back: leavePlayers} : undefined;
  const returnToCards = useLatest(() => {
    setSide(turn.from === 'played' ? 'board' : 'hand');
    setTab(2);
  });
  const cancelPlan = () => {
    update({step: 0, draft: {}});
    if (turn.from) returnToCards();
  };
  const changes = React.useMemo(() => feedback && {resources: feedback.resources, expiresAt: feedback.expiresAt}, [feedback]);
  const line = tab === 0 && !turn.plan && !props.confirmMove && feedback &&
    (Object.keys(feedback.resources).length > 0 || !!feedback.placements?.length) ? feedback : undefined;
  const resultLine = React.useMemo(() => line && ((room = resultRoom) =>
    <ResultLine table={table} room={room} key={[width, fontScale, room, line.expiresAt, JSON.stringify(line.resources),
      line.placements?.map(link => link.event)].join('/')} view={view} feedback={line} />), [line, width, fontScale, view, table]);
  return <ShowCheck value={showCheck}><Check value={check}><StockDisclosure value={disclosure}>
    <TabViewport clearance={clearance} finding={finding}>
      <Covered value={finding}>
        <GameHeader hidden={finding} onMars={showScales} onStockLayout={measureStock} changes={changes} retry={retry} updating={props.refreshing && (!pulling || Platform.OS === 'ios') && check}
          lastStep={browsing?.lastStep} navigationKey={decision + '/' + tab} stepBack={replace ? keepBrowsing : playerBack ?? stepBack}
          view={view} busy={!!props.sheet || !props.switching && busy} sheet={!!props.sheet} title={props.title} onBack={goBack} player={view.thisPlayer} roster={roster}
          actionMenu={turnActive && turn.draft.index === undefined && !!turnOptions(view)?.length}
          draftRoster={turnActive && !!draftPrompt(view)} />
      </Covered>
      {!finding && roster && seated && !replace && <UnderStock table={table} hidden={props.covered}>
        <Covered value={props.covered} by={table}>
          <PlayerSwitcher view={view} player={viewed} select={inspectPlayer} />
        </Covered>
      </UnderStock>}
      {replace && <UnderStock table={table} hidden={props.covered} style={s.grow}>
        <Covered value={props.covered} by={table}>
          <ScrollView contentContainerStyle={[s.content, {paddingBottom: clearance}]}>
            <Text style={s.heading}>Replace {replace.conflict}?</Text>
            <Text style={s.body}>Starting {replace.name} clears the current selection, payment and targets.</Text>
            <Button visit={promptVisit} testID="draft.resume" label={'Resume ' + replace.conflict} soft onPress={resumeTurn} />
            <Button visit={promptVisit} testID="draft.replace" disabled={!chooseCard} label={'Replace with ' + replace.name} onPress={event => {
              abandonPreview.current?.();
              update({step: 0, draft: replace.draft, from: replace.from});
              resumeTurn(event);
            }} />
            <Button visit={promptVisit} soft label={keepBrowsing.label} onPress={guardNextPress(keepBrowsing.back)} />
          </ScrollView>
        </Covered>
      </UnderStock>}
      <UnderStock table={table} hidden={props.covered}
        onLayout={event => props.onBodyLayout?.(event.nativeEvent.layout.y)}
        style={[s.grow, !!replace && s.hidden]}>
        <Covered value={props.covered} by={table}>{drawn.map(i => (
          <Layer key={i === 0 && !draftPrompt(view) ? decision ?? i : i} hidden={bodyTab !== i || !!replace}>
            <CardSearch value={finding && bodyTab === i ? searchOpen : idle}><ProjectAdvice value={projects}>
              {i === 0 && view.waitingFor && ((!seated && !draftPrompt(view)) ||
                (view.waitingFor.type === 'rankPack' && !validPack(view.waitingFor))) ? (
                <ScrollView {...refresh('turn.unavailable', turnActive)} contentContainerStyle={[s.content, {paddingBottom: clearance}]}>
                  <Text style={type.heading}>Turn unavailable</Text>
                  <Revision testID="turn.refresh" label="Refresh" onPress={props.onRefresh} disabled={busy} />
                  {props.notice}
                </ScrollView>
              ) : i === 0 && view.waitingFor ? (
                <PublishBack value={publishBack}>
                  <Layer hidden={!!props.confirmMove || !!turn.plan}>
                    {view.waitingFor.type === 'rankPack' ? (
                      <RankPack key={props.decision} prompt={view.waitingFor} order={turn.draft.cards ?? []}
                        change={cards => update({step: 0, draft: {cards}})} sending={!!busy && !paused}
                        busy={!!props.confirmMove || !currentRankPack(view) || paused || busy}
                        clearance={clearance} refresh={refresh('rank', turnActive && !props.sheet)} active={turnActive && !props.sheet}
                        notice={props.notice} resultLine={resultLine?.()}
                        recap={<Recap view={view} recap={props.recap} onActivity={toHistory} />}
                        submit={(input, label) => props.onSubmit(input, label, () => saveTurn({step: 0, draft: {}}))} />
                    ) : <Turn view={view} handByType={hand?.filters.order === 'type'} recap={props.recap} decision={props.decision} notice={props.notice}
                      delayed={props.delayed} busy={busy} paused={paused} sheet={props.sheet}
                      resultLine={resultLine} clearance={clearance} refresh={refresh} active={turnActive}
                      onRefresh={refreshGame} onActivity={toHistory} returnToCards={returnToCards} returnToMars={toMars}
                      onSubmit={props.onSubmit} confirmMove={props.confirmMove} prompt={view.waitingFor} turn={turn} update={update} />}
                  </Layer>
                  {turn.plan && !props.confirmMove && <StagedMove
                    plan={turn.plan} draft={turn.draft} view={view} preview={props.onPreview} busy={busy} paused={paused} clearance={clearance}
                    recover={props.onPreviewFailure} refresh={props.onRefresh} abandonPreview={abandonPreview}
                    update={plan => saveTurn({...turn, plan})} cancel={cancelPlan}
                    submit={props.onSubmit} notice={props.notice} sheet={props.sheet} />}
                  {props.confirmMove && <Unconfirmed {...props} busy={busy} confirmMove={props.confirmMove} clearance={clearance} refresh={refresh} active={tab === i} />}
                </PublishBack>
              ) : (
                <>
                  {i === 2 && !seated ? <PublicCards view={view} active={cardsActive} clearance={listInset} refresh={refresh} back={toTurn} />
                    : i === 2 ? <PlayerCards focusBoard={focusBoard} decision={draftPrompt(view) ? decision : undefined} clearance={listInset} noticeHeight={noticeInset} side={side} setSide={setSide} view={view} browsing={hand}
                    feedback={cardsActive && !roster && side === 'hand' ? feedback : undefined}
                    player={viewed && !viewerSeat(view, viewed) ? viewed : view.thisPlayer} roster={!!viewed} back={toTurn} boards={browsing?.boards}
                    draft={turn.draft} onChoose={chooseCard} refresh={refresh} active={cardsActive} /> : (
                    <ScrollView key={i === 4 ? overviewVisit : i} testID={i === 1 ? 'mars.scroll' : i === 0 ? 'waiting.scroll' : undefined}
                      contentOffset={i === 1 && Platform.OS === 'ios' ? {x: 0, y: mapEntry} : undefined}
                      onLayout={i === 1 ? e => setMapHeight(e.nativeEvent.layout.height) : undefined}
                      {...refresh('tab' + i, bodyTab === i && !props.covered && !replace, i === 1 ? {
                        onScroll: e => {
                          offset.current = e.nativeEvent.contentOffset.y;

                          // Web scroll views omit drag and momentum events.
                          if (Platform.OS === 'web') {
                            setReading(true);
                            clearTimeout(webScroll.current);
                            webScroll.current = setTimeout(() => setReading(false), 120);
                          }
                        },
                        onScrollBeginDrag: () => {
                          scrolling.current = scrolling.current === 'momentum' ? 'caught' : 'drag';
                          setReading(true);
                        },
                        onScrollEndDrag: () => {
                          if (scrolling.current !== 'momentum') scrolling.current = undefined;
                          requestAnimationFrame(() => {
                            if (!scrolling.current) setReading(false);
                          });
                        },
                      } : i === 0 && resultLine ? {
                        onScroll: e => setWaitingScrolled(e.nativeEvent.contentOffset.y === 0 ? undefined : feedback?.expiresAt),
                      } : undefined)}
                      onMomentumScrollBegin={i === 1 ? () => {scrolling.current = 'momentum'; setReading(true);} : undefined}
                      onMomentumScrollEnd={i === 1 ? () => {
                        if (scrolling.current === 'caught') return;
                        scrolling.current = undefined;
                        setReading(false);
                      } : undefined}
                      ref={i === 1 ? map : i === 4 ? players : undefined}
                      style={[s.grow, i === 0 && waitingInset > 0 && {marginBottom: waitingInset + noticeInset}]}
                      contentContainerStyle={[s.content, {paddingBottom: i === 0 && waitingInset ? 0 : listInset}, i === 0 && view.game.phase !== 'end' && {paddingTop: resultRoom}, i === 1 && {paddingTop: 8}, i === 4 && {paddingTop: 0}]}
                      keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
                      {i === 0 ? <Waiting view={view} onRematch={props.onRematch} onPlayers={showBoard}>
                        <Recap view={view} recap={props.recap} />
                      </Waiting>
                        : i === 4 ? <AllPlayers view={view} select={inspectPlayer} browsing={browsing} />
                        : <Mars paused={paused || busy} sheet={props.sheet} feedback={tab === 1 ? feedback : undefined}
                          offset={offset} reading={reading} view={view} onChoose={chooseGoal} highlight={highlight} dismiss={props.clearPlacement}
                          viewport={mapView} />}
                    </ScrollView>
                  )}
                  {props.notice && <View style={[s.dock, {bottom: i === 0 && waitingInset ? waitingInset : clearance}]}
                    onLayout={event => setNoticeHeight(event.nativeEvent.layout.height)}>{props.notice}</View>}
                </>
              )}
            </ProjectAdvice></CardSearch>
          </Layer>
        ))}</Covered>
        {!view.waitingFor && waitingScrolled !== feedback?.expiresAt && resultLine?.()}
      </UnderStock>
      {offer && <WhileStock table={table} open={false}>
        <NextGame offer={offer} bottom={clearance} height={nextHeight} measure={setNextHeight} />
      </WhileStock>}
      {disclosure && <StockTable table={table} view={view} clearance={clearance} close={toggleStock} closed={stockClosed}
        select={player => showBoard(player, true)} />}
    </TabViewport>
    <TabBar table={table} tab={tab} bottom={bottom} searching={searching} busy={busy} pending={newTurn} visit={tabVisit}
      select={pressTab} onHeight={setBarHeight} />

    {/* The Web backdrop is clipped above the tabs, which cannot receive taps while inert. */}
    {Platform.OS === 'web' && <WhileStock table={table} open><RN.Pressable testID="stock.dismissTabs" accessible={false}
      tabIndex={-1} onPress={toggleStock} style={[s.tabs, {bottom, height: barHeight, backgroundColor: 'transparent'}]} /></WhileStock>}
  </StockDisclosure></Check></ShowCheck>;
}

// Room for the result line: the Turn padding and the empty part of its heading above the letters.
// The waiting screen starts with a panel, so its padding alone is this high.
const resultRoom = layout.gutter + layout.small;

// The same down to the letters of a chosen action.
const chosenRoom = 38;

// How far the title of a placement stands below the top of its row. With large text it can fill the row.
const placingTop = 9;

const s = StyleSheet.create({
  result: {position: 'absolute', left: layout.gutter, right: layout.gutter, flexDirection: 'row', alignItems: 'center', overflow: 'hidden'},
  changes: {position: 'absolute', left: 0, flexDirection: 'row', alignItems: 'center', gap: layout.gap, transformOrigin: 'left center'},
  delta: {...type.strong, lineHeight: 18, flexShrink: 0},
  grow: {flex: 1},
  hidden: {display: 'none'},
  content: {padding: layout.gutter, paddingBottom: 32, gap: 14},
  pinned: {paddingHorizontal: layout.gutter, paddingTop: 16, paddingBottom: 8, gap: 8, flexShrink: 1,
    borderBottomColor: c.line, borderBottomWidth: 1},
  section: {gap: 14},
  stack: {gap: 9},
  row: {flexDirection: 'row', alignItems: 'center', gap: 8},
  draftRow: {flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between'},
  browse: {paddingHorizontal: layout.gutter, gap: layout.gap},
  sides: {flexDirection: 'row', gap: layout.gap, paddingHorizontal: layout.gutter, paddingVertical: 10},
  next: {position: 'absolute', left: layout.gutter, right: layout.gutter,
    flexDirection: 'row', alignItems: 'center', gap: layout.gap},
  side: {flex: 1, alignItems: 'center', justifyContent: 'center'},
  tabs: {position: 'absolute', left: layout.gutter, right: layout.gutter, flexDirection: 'row',
    borderRadius: 50, backgroundColor: c.panel},
  pill: {position: 'absolute', top: 3, bottom: 3, left: 4, borderRadius: 50, backgroundColor: c.revisionSurface},
  tab: {flex: 1, justifyContent: 'center'},
  tabContent: {alignItems: 'center', marginHorizontal: Platform.OS === 'web' ? -4 : 0},
  pending: {position: 'absolute', top: 6, right: '24%', width: 8, height: 8, borderRadius: 4, backgroundColor: c.hot},
  panel: {padding: 16, borderRadius: layout.radius, gap: 8, backgroundColor: c.panel},
  heading: type.heading,
  menuHeading: {...type.small, ...display, fontSize: size.caption},
  strong: type.strong,
  small: type.small,
  body: type.body,
  mint: {fontSize: size.small, color: c.mint, fontWeight: '600'},
  active: {color: c.hot, fontWeight: '700'},
  dock: {position: 'absolute', left: 0, right: 0, backgroundColor: c.bg},
  opening: {flex: 1, backgroundColor: c.bg, paddingHorizontal: layout.gutter},
});
