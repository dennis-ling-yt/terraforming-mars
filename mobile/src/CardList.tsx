import {playerName} from './computers.ts';
import React, {useState} from 'react';
import {Text, View} from './Phone';
import {StyleSheet, View as MeasuredRow} from 'react-native';
import {CardFilters} from './CardFilters';
import {defaults, filterCards, handDefaults, toggleTag, type Filters} from './filterCards';
import {cardRoute, type Route} from './moveFlow';
import {spentAction, type Draft} from './decisions';
import {CardRow, FilterFocus, Shortcut, useProjectAdvice} from './CardRow';
import {useLatest} from './cover';
import {openingConditions, offerWarnings} from './cardAdvice';
import {Tableau} from './Tableau';
import {actionStatus, hasMissingCards, isProjectPicker, nextCards, openingTypes, printedTags, projectCheck, turnOptions, type CardSection} from './cardGuide';
import {cardInfo} from './cards';
import {hasActiveTurn} from './turnDraft';
import {draftPrompt} from './turnGuide';
import {Mosaic, useCardGrid, type GridAnchor, type GridScroll} from './Mosaic';
import {layout, type} from './design';
import {startingCards} from './presentation';
import type {TimedFeedback} from './moveFeedback';
import {viewerSeat, type Card, type PlayerView, type Prompt, type PublicPlayer} from './game';

export type BoardState = {anchor: GridAnchor; filters?: Filters; reader?: string; openingCollapsed?: boolean};
export type HandFilters = {filters: Filters; change: (next: Filters) => void};
type Props = {view: PlayerView; cards: Card[]; scroll?: GridScroll} & (
  | {mode: CardSection; draft: Draft; onChoose?: (route: Route) => void; hand?: HandFilters;
    player?: PublicPlayer; roster?: boolean; boardState?: BoardState; feedback?: TimedFeedback}
  | {mode: 'picker'; onCardSpace?: (height: number) => void; prompt: Prompt; openingPrice?: number; selected: string[]; onChange: (cards: string[]) => void;
    warnings: (codes?: string[]) => React.ReactNode; payment?: React.ReactNode; pinned?: boolean; handByType?: boolean}
);

export const CardList = React.memo(function CardList(props: Props) {
  const {cards, mode} = props;
  const search = React.useRef<React.ComponentRef<typeof View>>(null);
  if (!cards.length && mode !== 'picker') return null;
  return <FilterFocus value={search}>
    <List key={mode === 'picker' ? JSON.stringify(cards.map(c => c.name)) : mode} {...props} />
  </FilterFocus>;
});

export function choiceCard(view: PlayerView, prompt: Prompt, card: Card) {
  const owner = prompt.type === 'card'
    ? view.players.find(p => p.tableau.some(c => c.name === card.name)) : undefined;
  // A staged target can be on the projected board before the public tableau updates.
  const target = prompt.type === 'card' && !!(card.facts?.owner || prompt.showOwner || prompt.selectBlueCardAction ||
    (card.resources !== undefined && cardInfo(card.name).resourceType && /^Add (microbes?|animals?|resources?|floaters?)$/.test(prompt.buttonLabel)));
  return {
    card, played: !!owner || target, useAction: prompt.selectBlueCardAction,
    purchaseCost: prompt.max === 0 || card.isDisabled ? undefined : prompt.purchaseCost,
    owner: !prompt.showOwner ? undefined : !owner ? 'Owner unknown'
      : viewerSeat(view, owner) ? 'Your card' : 'Owned by ' + playerName(owner.name),
  };
}

// Turn offers playable cards first. Match the hand without replacing the offer's prices or restrictions.
function handOrder(view: PlayerView, prompt: Prompt, cards: Card[]) {
  if (!isProjectPicker(prompt) || !turnOptions(view)?.includes(prompt) || cards.length !== view.cardsInHand?.length) return;
  const offers = new Map(cards.map(card => [card.name, card]));
  const ordered: Card[] = [];
  for (const {name} of view.cardsInHand) {
    const card = offers.get(name);
    if (!card) return;
    ordered.push(card);
    offers.delete(name);
  }
  return ordered;
}

function List(props: Props) {
  const {view, cards, mode} = props;
  const board = props.mode === 'played' ? props.player ?? view.thisPlayer : undefined;
  const rival = !!board && !viewerSeat(view, board);
  const picker = props.mode === 'picker' ? props : undefined;
  const prompt = picker?.prompt;
  const max = prompt?.max ?? 1;
  const projects = mode === 'hand' || isProjectPicker(prompt);
  const advice = useProjectAdvice();
  const turnProjects = prompt && prompt === turnOptions(view)?.find(isProjectPicker) ? prompt.cards : undefined;
  const currentOffer = !!advice && (!turnProjects || hasActiveTurn(view));
  const roster = props.mode === 'played' && props.roster;
  const boardState = props.mode === 'played' ? props.boardState : undefined;
  const hand = picker?.pinned ? handOrder(view, picker.prompt, cards) : undefined;
  const [handOffer] = useState(!!hand && !!picker?.handByType);
  const [local, setLocal] = useState(boardState?.filters ?? (mode === 'hand' || handOffer ? handDefaults : defaults));
  React.useLayoutEffect(() => {
    if (boardState) boardState.filters = local;
  }, [boardState, local]);
  const {filters, change} = props.mode === 'hand' && props.hand ? props.hand : {filters: local, change: setLocal};
  const source = hand && filters.order === 'type' ? hand : cards;
  const items = source.map(card => {
    const info = cardInfo(card.name);
    const check = projects ? projectCheck(view, card.name) : undefined;
    const action = !rival && info.hasAction && (mode === 'played' || prompt?.selectBlueCardAction)
      ? actionStatus(view, card.name) : undefined;
    const status = advice || action === 'Used this generation' ? action : undefined;
    const ready = mode === 'played' ? action === 'Action ready' : !!check?.playable;
    const current = projects ? advice?.get(card) : undefined;
    const codes = projects ? offerWarnings(view, card, advice) : card.warnings;
    const shown = mode === 'hand' && !advice ? {...card, calculatedCost: undefined} : card;
    const row = {card: shown, check: current && check, advice: current, openingPrice: picker?.openingPrice,
      conditions: advice && view.waitingFor?.type === 'initialCards' ? openingConditions(card) : undefined,
      warnings: codes?.length ? picker?.warnings(codes) : undefined};
    const tags = printedTags(info);
    return {card, info, tags, check, status, ready, row, cost: card.calculatedCost ?? info.cost};
  });
  const actions = !rival && mode === 'played' && items.some(item => item.info.hasAction);
  const eligible = actions ? !!turnOptions(view)?.every(option => !option?.selectBlueCardAction || !hasMissingCards(option))
    : projects && items.length > 0 && items.every(item => item.check);
  const choices = [...new Set(items.flatMap(item => item.tags))];
  if (local.tags.some(tag => !choices.includes(tag))) {
    setLocal({...local, tags: local.tags.filter(tag => choices.includes(tag))});
  }
  const result = filterCards(items, filters, eligible);

  // Keep the filtered rows mounted during recovery without advertising a stale playable count.
  const showReady = eligible && currentOffer;
  const rows = result.visible;

  // Inline payments stay beside the original offer row.
  const sortable = mode !== 'picker' || !!picker?.pinned;
  const flow = projects && sortable ? (result.sort === 'type' ? 'columns' : 'shortest')
    : prompt?.type === 'projectCard' ? 'rows' : undefined;
  const outside = picker ? items.filter(item => picker.selected.includes(item.card.name) && !rows.includes(item)) : [];

  // One callback per card keeps an unchanged row from rendering when another is chosen.
  const [presses] = useState(() => new Map<string, () => void>());
  const pick = useLatest((name: string) => {
    const offers = items.filter(item => item.card.name === name);
    const item = offers.find(item => !item.card.isDisabled) ?? offers[0];
    if (picker && item) picker.onChange(nextCards(picker.selected, item.card, max));
  });
  function press(name: string) {
    let onPress = presses.get(name);
    if (!onPress) presses.set(name, onPress = () => pick(name));
    return onPress;
  }
  const toggle = useLatest((tag: string) => change({...filters, tags: toggleTag(filters.tags, tag)}));
  const onTag = projects || board ? toggle : undefined;
  function shortcut(name: string) {
    if (rival || props.mode === 'picker' || !props.onChoose) return;
    const choice = cardRoute(view, props.mode, name, props.draft);
    if (!choice) return;
    const {route} = choice;
    const label = route.resume ? choice.label : route.conflict ? 'Review replacement' :
      route.from === 'hand' ? 'Review payment' : 'Review action';
    return {label, onPress: () => props.onChoose?.(route)};
  }
  function cardRow({card, row, status, check}: typeof items[number]) {
    const selected = !!picker?.selected.includes(card.name);
    return {
      ...row, ...(prompt && choiceCard(view, prompt, card)), actionStatus: status, selected,
      dimFace: currentOffer && check?.playable === false && card.isDisabled === true && turnProjects?.includes(card),
      onTag,
      limit: !!picker && !selected && max > 1 && picker.selected.length >= max,
      inspectOnly: !!picker && (max === 0 || !selected && spentAction(view, picker.prompt, card.name)),
      draftPick: !!picker && !!card.isDisabled && !!draftPrompt(view),
      onPress: picker ? press(card.name) : undefined,
    };
  }
  const drafted = view.draftedCards?.length;
  const starting = startingCards(view).length;
  const groups = mode === 'hand' && result.filtered ?
    (drafted ? ' · ' + drafted + ' drafted' : '') + (starting ? ' · ' + starting + ' starting' : '') : '';
  const controls = (heading?: React.ReactNode) => <CardFilters key={mode === 'hand' ? view.requestId : undefined}
    scroll={props.scroll} handOffer={handOffer} groupsLabel={groups} boardTotals={board?.tags}
    {...{mode, filters, change, result, actions, choices, rival, heading, sortable}} eligible={showReady} total={cards.length} />;
  return <Shortcut value={shortcut}>
    <View style={s.stack} testID={'cards.' + mode}>
      {max === 0 && prompt?.purchaseCost === undefined && (
        <Text style={type.body} accessibilityLiveRegion="polite">You can select 0 cards. Tap a card to inspect it.</Text>
      )}
      {projects && cards.length > 0 && controls()}
      {!!outside.length && <>
        <Text style={type.strong}>Selected outside these filters</Text>
        <CardRows flow="rows" rows={outside.map(cardRow)} payment={picker?.payment} />
      </>}
      {mode === 'played' && board ? (
        <Tableau onTag={onTag} controls={controls} roster={roster} filtered={result.filtered} memory={boardState} player={board} cards={rows} hidden={result.hidden} own={!rival}
          grouped={rival && result.sort === 'original'} separateOpening={roster || result.sort === 'original'}
          scroll={props.scroll} />
      ) : (
        <CardRows feedback={props.mode === 'hand' ? props.feedback : undefined} flow={flow} scroll={props.mode === 'hand' ? props.scroll : undefined} scrolled={(props.scroll?.anchor.offset ?? 0) > 0}
          onCardSpace={picker?.onCardSpace} payment={outside.length ? undefined : picker?.payment} rows={rows.map(cardRow)} hidden={result.hidden.map(cardRow)} />
      )}
    </View>
  </Shortcut>;
}

export function CardRows({rows, hidden = [], payment, flow, scroll, scrolled, feedback, onCardSpace}: {
  onCardSpace?: (height: number) => void;
  feedback?: TimedFeedback;
  rows: Array<React.ComponentProps<typeof CardRow>>;
  hidden?: Array<React.ComponentProps<typeof CardRow>>;
  payment?: React.ReactNode;
  flow?: 'columns' | 'shortest' | 'rows';
  scroll?: GridScroll;
  scrolled?: boolean;
}) {
  const [height, setHeight] = useState(0);
  const grid = useCardGrid(rows.length, !!payment && !flow, onCardSpace && !payment ? setHeight : undefined, hidden.length);
  const {paymentGroup, gap} = grid;
  React.useLayoutEffect(() => {
    onCardSpace?.(rows.length === 1 && grid.count > 1 ? Math.max(height, 2 * layout.tap) : 0);
  }, [onCardSpace, rows.length, grid.count, height]);
  const draw = (props: typeof rows[number], {width, measurements}: typeof grid.parked) => <CardRow key={props.card.name} {...props}
    newUntil={feedback?.hand?.includes(props.card.name) ? feedback.expiresAt : undefined}
    measurements={measurements} width={width} />;
  const cards = rows.map(row => draw(row, grid));
  const opening = !flow && rows.every(({card}) => openingTypes.includes(cardInfo(card.name).type));
  if (flow !== 'rows' && !payment && !opening) {
    return <Mosaic grid={grid} downColumns={flow === 'columns'} scroll={scroll} scrolled={scrolled} parked={hidden.map(row => draw(row, grid.parked))}>{cards}</Mosaic>;
  }
  const pair = rows.length === 2 && rows.every(({card}) => cardInfo(card.name).type === 'corporation');
  const chosen = rows.findIndex(item => item.selected);

  // Insert payment after the chosen row or pair without changing the card widths or keys.
  if (chosen >= 0 && payment) {
    cards.splice((Math.floor(chosen / paymentGroup) + 1) * paymentGroup, 0, <View key="payment" style={s.payment}>{payment}</View>);
  }
  return (
    <MeasuredRow onLayout={grid.onLayout} style={[s.cards, {gap}, pair && {justifyContent: 'center'}]}>
      {cards}
    </MeasuredRow>
  );
}

const s = StyleSheet.create({
  stack: {gap: layout.gap},
  cards: {flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start'},
  payment: {width: '100%'},
});
