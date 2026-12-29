import {directorPreview} from './director.ts';
import {availablePick, draftPrompt, isStandardPicker, turnAction} from './turnGuide.ts';
import {cardInfo} from './cards.ts';
import {emptyPayment, messageText, playerByColor, playerLabel} from './game.ts';
import type {Card, InputResponse, Payment, PlayerView, Prompt, Units} from './game.ts';

// A draft belongs to one server request. Each nested choice has its own draft
// so navigation and inspecting the map never change a pending answer.
export type Draft = {
  index?: number;
  children?: Record<number, Draft>;
  cards?: string[];
  value?: string;
  amount?: number;
  split?: Payment;
  counts?: Record<string, number>;
};
export function child(draft: Draft, index: number): Draft {
  return draft.children?.[index] ?? {};
}
export function withChild(draft: Draft, index: number, choice: Draft): Draft {
  return {...draft, children: {...draft.children, [index]: choice}};
}

export function openingBudget(view: PlayerView, prompt: Prompt, draft: Draft) {
  const name = child(draft, 0).cards?.[0];
  const projects = child(draft, (prompt.options?.length ?? 1) - 1).cards ?? [];
  const info = name ? cardInfo(name) : undefined;
  const price = name === 'Beginner Corporation' ? 0 : (info?.cardCost ?? view.thisPlayer.cardCost);
  const spend = projects.length * price;
  const balance =
    info?.startingMegaCredits === undefined
      ? undefined
      : info.startingMegaCredits + (name === 'Luna Trade Federation' ? 20 : 0) - spend;
  return {name, projects, price, spend, balance};
}

export function offeredCards(prompt: Prompt) {
  const cards = prompt.cards ?? [];
  if (!isStandardPicker(prompt)) return cards;

  // An absent standard project quote must never become a free payment.
  return cards.map(card => {
    const cost = card.calculatedCost;
    if (cost === undefined || !Number.isSafeInteger(cost) || cost < 0) {
      return {...card, calculatedCost: undefined, comparison: undefined, isDisabled: true};
    }
    return card.comparison === undefined ? card : {...card, comparison: undefined};
  });
}

export function selectedProject(prompt: Prompt, draft: Draft) {
  return offeredCards(prompt).find(card => card.name === draft.cards?.[0] && !card.isDisabled);
}

export function spentAction(view: PlayerView, prompt: Prompt, name: string) {
  if (!prompt.selectBlueCardAction) return false;
  const actions = view.thisPlayer.actionsThisGeneration;
  return Array.isArray(actions) && actions.includes(name);
}

// Apply optional resources first, then fill the remainder with M€. Preserve
// every payment field, including zeroes, as required by the server.
export function paymentFor(view: PlayerView, prompt: Prompt, draft: Draft, card?: Card) {
  const player = view.thisPlayer;
  const info = card && cardInfo(card.name);
  const cost = card ? (card.calculatedCost ?? info?.cost ?? 0) : (prompt.amount ?? 0);
  const reserved = card?.reserveUnits ?? prompt.reserveUnits;
  const options = prompt.paymentOptions ?? {};
  const standard = card?.standardProjectCanPayWith;
  const ingenuity = player.lastCardPlayed === 'Last Resort Ingenuity';
  const building = info?.tags.includes('building');
  const canUseSteel = !card ? options.steel : standard ? standard.steel : building || ingenuity;
  const canUseTitanium = !card
    ? options.titanium
    : standard
      ? standard.titanium
      : info?.tags.includes('space') || ingenuity;
  const titaniumRate = player.titaniumValue - (canUseTitanium ? 0 : 1);
  const payment = emptyPayment();
  const methods: {key: keyof typeof payment; label: string; rate: number; max: number}[] = [];
  function allow(key: keyof typeof payment, label: string, rate: number, max: number) {
    if (max > 0 && cost > 0) methods.push({key, label, rate, max});
  }
  if (canUseSteel) allow('steel', 'Steel', player.steelValue, player.steel - (reserved?.steel ?? 0));
  if (canUseTitanium || options.lunaTradeFederationTitanium) {
    allow('titanium', 'Titanium', titaniumRate, player.titanium - (reserved?.titanium ?? 0));
  }
  if (options.heat) allow('heat', 'Heat', 1, player.heat - (reserved?.heat ?? 0));
  if (standard || (!card && options.spireScience))
    allow('spireScience', 'Spire science', 2, prompt.spireScience ?? 0);
  if (options.plants && !standard && (!card || building))
    allow('plants', 'Plants', 3, player.plants - (reserved?.plants ?? 0));
  if (info?.tags.includes('plant') && !standard) allow('microbes', 'Microbes', 2, prompt.microbes ?? 0);
  let paid = 0;
  for (const method of methods) {
    const n = Math.min(draft.counts?.[method.key] ?? 0, method.max);
    payment[method.key] = n;
    paid += n * method.rate;
  }
  payment.megacredits = Math.min(
    Math.max(0, player.megacredits - (reserved?.megacredits ?? 0)),
    Math.max(0, cost - paid),
  );
  const short = cost - paid - payment.megacredits;
  return {methods, payment, short, cost};
}

type Mix = {payment: Payment; value: number; metal: number; kinds: number};

function isMetal(key: keyof Payment) {
  return key === 'steel' || key === 'titanium';
}

function preferred(a: Mix, b: Mix) {
  // Heat can also raise the temperature, so spend cash first for the same metal value.
  return b.metal - a.metal || a.payment.heat - b.payment.heat ||
    (a.metal ? a.value - b.value : b.value - a.value) || a.kinds - b.kinds;
}

function offers({methods, cost, payment}: ReturnType<typeof paymentFor>, card?: Card) {
  const cash = {payment, value: 0, metal: 0, kinds: 0};
  const totals = new Map<number, Mix[]>([[0, [cash]]]);
  const single: Mix[] = [];

  // Keep two ways to reach each value so equal-price alternatives still unlock Custom.
  for (const {key, max, rate} of methods) {
    if (!Number.isSafeInteger(rate) || rate <= 0) continue;

    // The offer does not say which card holds the last required microbe.
    const usable = key === 'microbes' && card?.name === 'Soil Enrichment' ? max - 1 : max;
    const previous = [...totals.values()].flat();
    for (const mix of previous) {
      const limit = Math.min(usable, Math.ceil((cost - mix.value) / rate));
      for (let n = 1; n <= limit; n++) {
        const value = mix.value + n * rate;
        const next = {
          payment: {...mix.payment, [key]: n, megacredits: Math.min(payment.megacredits, Math.max(0, cost - value))},
          value, metal: mix.metal + (isMetal(key) ? n * rate : 0), kinds: mix.kinds + 1,
        };
        if (next.kinds === 1 && value <= cost && n === Math.min(usable, Math.floor(cost / rate))) single.push(next);
        const group = totals.get(value) ?? [];
        group.push(next);
        group.sort(preferred);
        group.length = Math.min(group.length, 2);
        totals.set(value, group);
      }
    }
  }
  const valid = [...totals.values()].flat().filter(m => m.value + payment.megacredits >= cost);
  const exact = valid.filter(m => m.value <= cost).sort(preferred);
  const excess = valid.filter(m => m.value > cost).sort((a, b) => a.value - b.value || preferred(a, b));
  const best = exact[0] ?? excess[0];
  if (!best) return {initial: [...totals.values()].flat().sort((a, b) => b.value - a.value)[0].payment, splits: []};
  if (valid.length === 1) return {initial: best.payment, splits: []};

  const choices = [best];
  if (best !== cash && payment.megacredits === cost) choices.push(cash);
  const other = single.sort(preferred).find(m => m.value + payment.megacredits >= cost &&
    methods.some(({key}) => m.payment[key] && (!best.payment[key] || best.kinds > 1)));
  if (other) choices.push(other);
  if (choices.length < 3 && !other?.payment.heat) {
    const moreHeat = exact.filter(m => m.metal === best.metal && m.payment.heat > best.payment.heat).at(-1);
    if (moreHeat) choices.push(moreHeat);
  }
  if (choices.length < 3 && best.value < cost && excess[0]) choices.push(excess[0]);
  return {initial: best.payment, splits: choices.map(m => m.payment)};
}

export function paymentPlan(view: PlayerView, prompt: Prompt, draft: Draft, card?: Card) {
  const quote = paymentFor(view, prompt, {}, card);
  const {initial, splits} = offers(quote, card);
  const chosen = draft.split && splits.find(mix => Object.entries(mix).every(([key, n]) => draft.split?.[key as keyof Payment] === n));
  const selected = draft.counts ? undefined : chosen ?? initial;
  const resolved = paymentFor(view, prompt, {counts: selected ?? draft.counts}, card);
  return {...resolved, splits, selected};
}

export function target(prompt: Prompt) {
  return prompt.payProduction?.cost ?? prompt.count ?? 0;
}

export function playerTargets(prompt: Prompt) {
  return prompt.players?.filter((color, i, all) => color && all.indexOf(color) === i && all.lastIndexOf(color) === i) ?? [];
}

export function amount(prompt: Prompt, draft: Draft) {
  return draft.amount ?? (prompt.maxByDefault ? prompt.max : prompt.min) ?? 0;
}

// A visible choice can still be pending without needing a second instruction.
export type Decision =
  | {response: InputResponse; issue?: never}
  | {response?: never; issue: string}
  | {response?: never; issue?: string; needsCard: true}
  | {response?: never; issue?: never; pending: true};
export function decide(view: PlayerView, prompt: Prompt, draft: Draft): Decision {
  const {type, min = 1, max = 1, options = []} = prompt;
  const cards = draft.cards ?? [];
  switch (type) {
    case 'initialCards':
    case 'and': {
      const responses: InputResponse[] = [];
      for (const [i, option] of options.entries()) {
        const result = decide(view, option, child(draft, i));
        if (!result.response) return result;
        responses.push(result.response);
      }
      if (type === 'initialCards') {
        const {balance} = openingBudget(view, prompt, draft);
        if (balance !== undefined && balance < 0)
          return {issue: `Remove projects worth ${-balance} M€ or more.`};
      }
      return {response: {type, responses}};
    }
    case 'or': {
      const index = draft.index;
      if (index === undefined && options.length) return {pending: true};
      if (index === undefined || !options[index]) return {issue: 'Choose an option.'};
      const result = decide(view, options[index], child(draft, index));
      return result.response ? {response: {type, index, response: result.response}} : result;
    }
    case 'card':
      if (isDirectorOffer(prompt) && draft.cards === undefined)
        return {pending: true};
      if (cards.length < min) return {needsCard: true};
      if (cards.length > max || new Set(cards).size !== cards.length ||
          !cards.every(name => !spentAction(view, prompt, name) && (draftPrompt(view) === prompt ?
            availablePick(prompt, name) : prompt.cards?.some(c => c.name === name && !c.isDisabled))))
        return {needsCard: true, issue: 'Choose an available card.'};
      return {response: {type, cards}};
    case 'projectCard':
    case 'payment': {
      const card = selectedProject(prompt, draft);
      if (type === 'projectCard' && !card) return {needsCard: true, issue: cards.length ? 'Choose an available project.' : undefined};
      const {payment, short} = draft.counts ? paymentFor(view, prompt, draft, card) : paymentPlan(view, prompt, draft, card);
      if (short > 0) return {issue: `Add ${short} M€ to pay.`};
      return {response: card ? {type, card: card.name, payment} : {type, payment}};
    }
    case 'option':
      return {response: {type}};
    case 'space':
      return draft.value && prompt.spaces?.includes(draft.value) && view.game.spaces.some(space => space.id === draft.value)
        ? {response: {type, spaceId: draft.value}}
        : {issue: 'Choose an available space.'};
    case 'player':
      return draft.value && playerTargets(prompt).includes(draft.value)
        ? {response: {type, player: draft.value}}
        : {issue: 'Choose a player.'};
    case 'resource':
      return draft.value && prompt.include?.some((item) => item === draft.value)
        ? {response: {type, resource: draft.value}}
        : {issue: 'Choose a resource.'};
    case 'amount':
      return {response: {type, amount: amount(prompt, draft)}};
    case 'productionToLose':
    case 'resources': {
      const counts: Units = {megacredits: 0, steel: 0, titanium: 0, plants: 0, energy: 0, heat: 0};
      for (const key of Object.keys(counts) as (keyof Units)[]) counts[key] = draft.counts?.[key] ?? 0;
      for (const [unit, count] of Object.entries(counts)) {
        if (!Number.isInteger(count) || count < 0) return {issue: 'Choose a whole number of resources.'};
        if (prompt.payProduction && count > productionLimit(prompt, unit as keyof Units))
          return {issue: 'You cannot reduce production that far.'};
      }
      if (Object.values(counts).reduce((a, b) => a + b, 0) !== target(prompt))
        return {issue: `Select exactly ${target(prompt)}.`};
      return {response: {type, units: counts}};
    }
    default:
      return {issue: 'This choice is unavailable in the app.'};
  }
}

export function lossPreview(option: Prompt, view: PlayerView) {
  const loss = option.loss;
  if (!loss) return;
  const player = playerByColor(view.players, loss.target);
  const before = player?.[loss.resource];
  if (before === undefined || loss.amount > before || loss.amount <= 0) return;
  const resource = loss.resource === 'megacredits' ? 'M€' : loss.resource;
  if (loss.target === view.color) return `Your ${resource} · ${before} → ${before - loss.amount}`;
  const unit = resource === 'plants' && before === 1 ? 'plant' : resource;
  return `${before} ${unit} → ${before - loss.amount}`;
}

export function buttonTitle(prompt: Prompt, draft: Draft, view?: PlayerView): string {
  if (prompt.type === 'or' && draft.index !== undefined && prompt.options?.[draft.index]) {
    const choice = prompt.options[draft.index];
    const action = turnAction(prompt, choice);
    if (action === 'pass') return 'Pass for this generation';
    if (action === 'end') return 'End this turn';
    if (action === 'heat') return messageText(choice.title);
    if (choice.type === 'option' && !choice.goal) {
      if (choice.title === 'Skip removing plants') return 'Skip removal';
      const targeted = typeof choice.title !== 'string' && choice.title.data.some((d) => d.type === 2);
      if (prompt.sourceCard || choice.loss || (view && targeted)) {
        return messageText(choice.title, view) || choice.buttonLabel || 'Confirm';
      }
    }
    return buttonTitle(choice, child(draft, draft.index), view);
  }
  if (prompt.type === 'projectCard' && view && draft.cards?.length) {
    const chosen = selectedProject(prompt, draft);
    if (chosen) return (chosen.name.endsWith(':SP') ? 'Build ' : 'Play ') + chosen.name.replace(/:SP$/, '');
  }
  if (prompt.type === 'resource' && draft.value && prompt.include?.some(item => item === draft.value))
    return resourceChoice(prompt, draft.value as keyof Units);
  if (prompt.type === 'and' && prompt.options?.every((part, i) =>
    view && decide(view, part, child(draft, i)).response)) {
    const quantity = pairedAmount(prompt, draft);
    if (quantity !== undefined && prompt.options[1]?.type === 'resource') {
      return 'Spend ' + quantity + (quantity === 1 ? ' floater' : ' floaters') + ' · ' +
        resourceChoice(prompt.options[1], child(draft, 1).value as keyof Units, quantity);
    }
    const [first, second] = prompt.options;
    if (prompt.options.length === 2 && first.type === 'resource' && first.title === 'Select resource to discard' &&
        second.type === 'card' && second.title === 'Select card to discard' && child(draft, 1).cards?.length) {
      return buttonTitle(first, child(draft, 0), view) + ' and ' + child(draft, 1).cards?.join(', ');
    }
    return prompt.options.map((part, i) => part.type === 'card' && part.title === 'Select card to discard'
      ? 'Discard ' + child(draft, i).cards?.join(', ') : buttonTitle(part, child(draft, i), view)).join(' · ');
  }
  if (prompt.type === 'player' && view && draft.value && (!prompt.players || playerTargets(prompt).includes(draft.value))) {
    const action = !prompt.buttonLabel || ['Save', 'Confirm'].includes(prompt.buttonLabel) ? 'Choose' : prompt.buttonLabel;
    return `${action} · ${playerLabel(view, draft.value)}`;
  }
  if (prompt.goal && typeof prompt.title === 'string') {
    return `${prompt.goal.action} ${prompt.title} · ${prompt.goal.cost} M€`;
  }
  if (prompt.type === 'card') {
    const n = draft.cards?.length ?? 0;
    if (prompt.purchaseCost !== undefined) {
      if (!n) return 'Buy no cards';
      return `Buy ${n} ${n === 1 ? 'card' : 'cards'} for ${n * prompt.purchaseCost} M€`;
    }
    if (prompt.buttonLabel === 'Sell' && prompt.title === 'Sell patents' && n) {
      return `Sell ${n} ${n === 1 ? 'patent' : 'patents'} for ${n} M€`;
    }
    // Board of Directors offers a single optional Prelude. An empty answer discards it.
    if (isDirectorOffer(prompt)) {
      if (view && draft.cards === undefined) return 'Choose an outcome';
      if (!n) return 'Discard Prelude';
      return view ? directorPreview(prompt, view).paidLabel : 'Play for 12 M€ + 1 Director';
    }
    if (n === 1 && prompt.selectBlueCardAction) return 'Use ' + draft.cards![0];
    const label = prompt.buttonLabel?.trim().toLowerCase();
    if (n && (!label || ['save', 'confirm', 'choose', 'choose card', 'select', 'select card', 'ok'].includes(label))) return 'Select';
  }
  return prompt.buttonLabel?.trim() || 'Confirm';
}

export function isDirectorOffer(prompt: Prompt) {
  return prompt.type === 'card' && prompt.buttonLabel === 'Buy' && prompt.min === 0 &&
    prompt.max === 1 && prompt.cards?.length === 1 && cardInfo(prompt.cards[0].name).type === 'prelude';
}

export function productionLimit(prompt: Prompt, unit: keyof Units) {
  if (!prompt.payProduction) return 0;
  return prompt.payProduction.units[unit] + (unit === 'megacredits' ? 5 : 0);
}

// Match only effects whose quantities the engine actually supplies. Floating
// Trade Hub has the same title as Focused Organization and a variable amount.
export function stockDelta(prompt: Prompt, pairedAmount?: number): number | undefined {
  if (prompt.type === 'resources' && typeof prompt.title !== 'string' &&
      prompt.title.message === 'Gain ${0} standard resources') return prompt.count;
  if (prompt.type !== 'resource') return;
  if (typeof prompt.title !== 'string') {
    if (prompt.title.message !== 'Gain ${0} units of a standard resource') return;
    const count = Number(prompt.title.data[0]?.value);
    if (Number.isInteger(count) && count > 0) return count;
    return;
  }
  switch (prompt.title) {
    case 'Gain 1 standard resource':
    case 'Select a standard resource to gain': return 1;
    case 'Select resource to gain': return pairedAmount ?? 1;
    case 'Select resource to discard': return -1;
  }
}

export function resourceChoice(prompt: Prompt, unit: keyof Units, pairedAmount?: number) {
  const delta = stockDelta(prompt, pairedAmount);
  const name = unit === 'megacredits' ? 'M€' : unit === 'plants' && Math.abs(delta ?? 0) === 1 ? 'plant' : unit;
  if (delta === undefined) return 'Choose ' + name;
  return (delta < 0 ? 'Discard ' : 'Gain ') + Math.abs(delta) + ' ' + name;
}

export function pairedAmount(prompt: Prompt, draft: Draft) {
  if (prompt.type === 'and' && prompt.title === 'Convert floaters to standard resources' &&
      prompt.options?.[0]?.type === 'amount') return amount(prompt.options[0], child(draft, 0));
}
