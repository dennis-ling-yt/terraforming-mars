import {playerName} from './computers.ts';
import type {Card, CardFacts, CardResult} from './game.ts';

type Condition = NonNullable<CardFacts['requirements']>[number];
type Note = {
  text: string; detail: string; tone: 'neutral' | 'positive' | 'warning' | 'result';
  condition?: string; loss?: NonNullable<CardFacts['losses']>[number]; track?: string; production?: boolean; speech?: string;
};

function resource(unit: string, n: number) {
  if (unit === 'megacredits') return 'M€';
  if (unit === 'plants' && n === 1) return 'plant';
  if (unit === 'resources' && n === 1) return 'resource';
  return unit;
}

export function missingProduction({unit, count}: NonNullable<CardFacts['targets']>) {
  return 'No player can lose ' + count + (count === 1 ? ' step' : ' steps') + ' of ' + resource(unit, 1) + ' production.';
}

// Match one clause of the printed requirement. Preserve any clauses without a live reading.
export function printedRequirement({kind, target, max}: Condition) {
  if (kind.endsWith(' tag')) return target + ' ' + kind + (target === 1 ? '' : 's');
  if (kind.endsWith(' production')) return target + ' ' + kind;
  const suffix = kind === 'temperature' ? '°C' : kind === 'oxygen' ? '%' : '';
  return (max ? 'Max ' : 'Min ') + target + suffix + ' ' + kind + (kind === 'cities' ? ' in play' : '');
}

function progress(req: Condition, played: boolean): Note {
  const {kind, current, max, target, satisfied, wild, waived} = req;
  const suffix = kind === 'temperature' ? '°C' : kind === 'oxygen' ? '%' : '';
  const unit = kind === 'greeneries' ? 'owned greenery' : kind === 'cities' ? 'cities in play'
    : kind === 'oceans' && target === 1 ? 'ocean'
    : kind.endsWith(' tag') && target !== 1 ? kind + 's' : kind;
  const count = suffix ? current + suffix + ' · ' + (max ? 'Max ' : 'Min ') + target + suffix
    : max ? current + ' · Max ' + target + ' ' + unit : current + ' / ' + target + ' ' + unit;
  const text = (played ? 'Now · ' : '') + count + (waived && !played ? ' · Waived' : '');
  const detail = waived && !played ? count + ' · Waived by Ecology Experts'
    : text + (wild ? ' · Includes ' + wild + ' wild' : '') + (played ? '' : satisfied ? ' · Met' : ' · Not met');
  const speech = suffix ? kind + ' ' + detail : max ? detail : detail.replace(' / ', ' · Min ');
  return {text, detail, speech, condition: printedRequirement(req), track: suffix ? kind : undefined,
    tone: played || waived ? 'neutral' : satisfied ? 'positive' : 'warning'};
}

function effect(result: CardResult, card: Card): Note {
  const {when, unit, production, amount, count, basis, limit} = result;
  const timing = when === 'copy' ? 'Copy' : when === 'played' ? 'On play' :
    when === 'action' ? 'Action' : when === 'points' && card.facts?.owner ? 'Now' : 'If played now';
  const prefix = unit === 'VP' ? '' : limit ? 'Up to ' : '+';
  const value = unit === 'production types' ? amount + ' production ' + (amount === 1 ? 'type' : 'types') + ' → 1'
    : prefix + amount + ' ' + resource(unit, amount) + (production ? ' prod.' : '');
  const text = timing + ' · ' + value;
  const label = typeof basis === 'string' && count === 1 ? basis.replace('cities', 'city').replace(/(tags|resources|events)\b/, w => w.slice(0, -1)) : basis;
  const detail = result.preservationBlocked ? text + ' · Preservation Program blocks 1 TR'
    : count !== undefined && label ? text + ' · ' + count + ' ' + label : text;
  return {text, detail, tone: 'result'};
}

// This is informational, not a playability check. Read the same values in
// compact columns, picker rows, modal details and spoken descriptions.
export function cardNotes(card: Card): Note[] {
  const facts = card.facts;
  const requirements: Condition[] = facts?.requirements ?? card.playCheck?.requirements ?? [];
  const notes = requirements.filter(req => req.kind && typeof req.max === 'boolean' && Number.isSafeInteger(req.current) && Number.isSafeInteger(req.target) &&
    (facts?.owner || req.waived || typeof req.satisfied === 'boolean'))
    .map(req => progress(req, !!facts?.owner));
  for (const loss of facts?.losses ?? []) {
    if (!loss.unit || typeof loss.met !== 'boolean' || !Number.isSafeInteger(loss.current) || !Number.isSafeInteger(loss.count)) continue;
    const name = resource(loss.unit, loss.count) + (loss.stock ? '' : ' prod.');
    const text = loss.met && !loss.stock
      ? name + ' · ' + loss.current + ' → ' + (loss.current - loss.count)
      : 'Lose ' + loss.count + ' ' + name + ' · Have ' + loss.current;
    const detail = loss.met && loss.stock && loss.current < loss.count
      ? text + ' · Covered by an effect' : text;
    notes.push({text, detail, loss, tone: loss.met ? 'neutral' : 'warning'});
  }
  const target = facts?.targets;
  if (target?.unit && Number.isSafeInteger(target.count) && Number.isSafeInteger(target.eligible)) {
    const label = target.count + ' ' + resource(target.unit, target.count) + ' prod.';
    const text = target.gainFirst ? 'Only you · Energy prod. 0 → 1 → 0' : !target.eligible ? 'No player can lose ' + label : target.onlySelf ? 'Only you can lose ' + label
      : target.eligible + (target.eligible === 1 ? ' player can lose ' : ' players can lose ') + label;
    const missing = target.eligible === 0 && !target.gainFirst && !target.onlySelf && target.count > 0;
    const detail = missing ? missingProduction(target) : text;
    notes.push({text, detail, track: missing ? target.unit : undefined, production: missing,
      tone: !target.eligible || target.onlySelf ? 'warning' : 'neutral'});
  }
  if (facts?.lowest) {
    const text = 'Lowest prod. · ' + (facts.lowest.length === 6 ? 'All tied' : facts.lowest.map(k => resource(k, 2)).join(', '));
    notes.push({text, detail: text, tone: 'neutral'});
  }
  if (facts?.recession?.length) {
    const unavailable = facts.recession.some(r => r.atMinimum);
    const text = unavailable ? 'A rival is at minimum M€ production'
      : 'Rivals lose ' + facts.recession.reduce((n, rival) => n + rival.cash, 0) + ' M€ total and 1 M€ prod. each';
    const detail = unavailable ? text : facts.recession.map(r => playerName(r.name) + ' −' + r.cash + ' M€').join(' · ') + ' · −1 M€ prod. each';
    notes.push({text, detail, tone: unavailable ? 'warning' : 'neutral'});
  }
  if (facts?.dependsOn) {
    const text = facts.dependsOn === 'placement' ? 'VP depend on placement' : 'Production depends on the card you copy';
    notes.push({text, detail: text, tone: 'neutral'});
  }
  if (facts?.result?.unit && Number.isSafeInteger(facts.result.amount)) notes.push(effect(facts.result, card));
  return notes;
}
