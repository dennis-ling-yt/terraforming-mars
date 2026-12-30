import React from 'react';
import type {LayoutChangeEvent, LayoutRectangle, ViewStyle} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {Text, View} from './Phone';
import {cardInfo} from './cards';
import {splitEffects, verifiedParts} from './activityGroups';
import {standardDescriptions} from './effects';
import type {ActionEffect, ActivityEntry, Payment, Space, TileGain} from './game';
import {boardArt} from './boardArt';
import {BoardIcon} from './GameIcon';
import {ProductionIcon} from './CardFace';
import {c, layout, type} from './design';
import {Control} from './UI';
import {Covered} from './navigation';
import {guardNextPress} from './turnDraft';
import {tileNames, activityPlacement, placementTarget, type PlacementLink} from './presentation';
import {CardDetails, credits, useDetailFocus, useSheet} from './CardRow';
import {playerColor} from './PlayMap';
import {activityText, playerName} from './computers';

// A reference to a source on a later gain is not a second play of that card.
export function actionCard(entry: ActivityEntry) {
  const parts = verifiedParts(entry);
  if (entry.private || !parts) return;
  const [lead, ref] = parts;
  if (!lead || lead.card || lead.icon || !ref?.card || ref.card !== ref.text) return;
  const name = ref.card;
  const printed = !!cardInfo(name).type;
  if (!printed && !Object.hasOwn(standardDescriptions, name)) return;
  const verb = lead.text.endsWith(' played ') ? 'Played' :
    lead.text.endsWith(' took the first action of ') || lead.text.endsWith(' used ') ? 'Used' : undefined;
  if (!verb) return;
  return {name, printed, verb: printed || name === 'Sell Patents' ? verb : 'Built'};
}

// Older logs can name a play and its actual payment without recording any resulting gains.
export function describedAction(entry: ActivityEntry, card = actionCard(entry)) {
  const h = entry.history;
  return !entry.private && (!!h?.effects || (!!card && h?.role === 'action' &&
    (h.cost === undefined ? !entry.text.includes(' [ ') || !!h.paid :
      Number.isSafeInteger(h.cost) && h.cost > 0 && !h.paid)));
}

const row = {flexDirection: 'row', alignItems: 'center', gap: 6} as const;

// The printed production box is 25 points tall. Extend links into the surrounding padding.
const line = 26;
const inset = (layout.tap - line) / 2;
const wrap = {flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 6, rowGap: 2, maxWidth: '100%'} as const;
export function ActionActor({actor, name}: {actor: string; name: string}) {
  return <View style={[row, {maxWidth: '100%'}]}>
    <View style={{width: 8, height: 8, borderRadius: 4, backgroundColor: playerColor(actor),
      borderColor: c.body, borderWidth: actor === 'black' ? 1 : 0}} />
    <Text style={[type.strong, {flexShrink: 1}]}>{playerName(name)}</Text>
  </View>;
}

type Targets = {
  names: Record<string, string>;
  spaces: Space[];
  locate: (target: PlacementLink) => void;
  tiles: PlacementLink[];
};

// Only remove the facing insets of links that share actual screen space.
const extended = {minHeight: layout.tap, marginVertical: -inset};
function useRecapLinks(spaces: PlacementLink[], grouped: boolean) {
  const [frames, setFrames] = React.useState<Record<string, LayoutRectangle>>({});
  const measure = (key: string) => spaces.length ? (event: LayoutChangeEvent) => {
    const rect = event.nativeEvent.layout;
    setFrames(previous => {
      const last = previous[key];
      if (last && last.x === rect.x && last.y === rect.y && last.width === rect.width && last.height === rect.height) return previous;
      return {...previous, [key]: rect};
    });
  } : undefined;
  const offset = grouped ? frames.gains : undefined;
  const tiles = spaces.flatMap(({id}) => {
    const r = frames[id];
    return r ? [{...r, id, x: r.x + (offset?.x ?? 0), y: r.y + (offset?.y ?? 0)}] : [];
  });
  const links = frames.title ? [...tiles, {...frames.title, id: 'title'}] : tiles;
  function bounds(id: string) {
    const rect = links.find(link => link.id === id);
    if (!rect) return;
    const near = links.filter(link => link.x < rect.x + rect.width && rect.x < link.x + link.width);
    const above = near.some(link => link.y < rect.y && link.y + Math.max(link.height, layout.tap) > rect.y);
    const below = near.some(link => link.y > rect.y && link.y < rect.y + Math.max(rect.height, layout.tap));
    if (!above && !below) return;
    const height = layout.tap - (above ? inset : 0) - (below ? inset : 0);
    return {minHeight: height, height: id === 'title' ? undefined : height,
      marginTop: above ? 0 : -inset, marginBottom: below ? 0 : -inset,
      paddingTop: above ? 0 : inset, paddingBottom: below ? 0 : inset};
  }
  return {measure, bounds};
}

export function Tile({effect, tiles, spaces, locate, justifyContent, inline, bounds}: Targets & {
  bounds?: ViewStyle;
  inline?: boolean; justifyContent: 'flex-start' | 'flex-end'; effect: Extract<ActionEffect, {kind: 'tile'}>;
}) {
  const covered = React.useContext(Covered);
  const tile = tileNames[effect.tileType]?.toLowerCase();
  const space = spaces.find(s => s.id === effect.space);
  const link = tiles.find(t => t.id === effect.space && space?.tileType === effect.tileType && placementTarget(spaces, t));
  const place = tile === 'ocean' || tiles.length > 1 ? ' ' + (space?.a9 ?? effect.space) : '';
  const symbol = 'tile-' + tile?.replaceAll(' ', '-');
  const icon = ['greenery', 'oceans', 'city'][effect.tileType] ?? (Object.hasOwn(boardArt, symbol) ? symbol : tile ?? 'Tile');
  const content = <><BoardIcon name={icon} size={20} /><Text style={[type.strong, {color: link ? c.revision : c.body}]}>{space?.a9 ?? effect.space}</Text></>;
  return link ? <Control disabled={covered} onPress={guardNextPress(() => locate(link))} accessibilityRole="link"
    accessibilityLabel={'Show ' + tile + place + ' on Mars'} style={[row, {gap: 3, justifyContent}, inline && (bounds ?? extended)]}>{content}</Control>
    : <View accessible accessibilityLabel={tile + ' ' + (space?.a9 ?? effect.space)}
      style={[row, {gap: 3}]}>{content}</View>;
}

// An older play can carry its own exact payment and a verified placement. Never infer an effect from card text.
export function recordedResults(entry: ActivityEntry, targets: Pick<Targets, 'spaces' | 'locate'>, gains: ActionEffect[] = []): ActionEffect[] {
  const h = entry.history;
  if (h?.effects) return h.effects;
  if (!h?.actor || h.role !== 'action') return [];
  const items: ActionEffect[] = [];
  if (h.cost) items.push({kind: 'payment', player: h.actor, unit: 'megacredits', amount: -h.cost});
  for (const [unit, amount] of Object.entries(h.paid ?? {})) {
    if (amount > 0) items.push({kind: 'payment', player: h.actor, unit: unit as keyof Payment, amount: -amount});
  }
  items.push(...gains);
  const placement = activityPlacement(entry, targets.spaces, h.actor, targets.locate);
  if (placement && h.tile) items.push({kind: 'tile', player: h.actor, tileType: placement.tile, space: h.tile.id});
  return items;
}

type Amounts = Exclude<ActionEffect, {kind: 'tile'}> | TileGain;

function Amount({effect: e, other, compact, linked}: {effect: Amounts; other?: string; compact?: boolean; linked?: boolean}) {
  const unit = 'unit' in e ? e.unit : e.kind === 'draw' ? 'cards' : 'tr';
  const image = e.kind === 'payment' && !Object.hasOwn(boardArt, unit) ? 'res-' + unit.replace(/s$/, '') : unit;
  const amount = (e.amount > 0 ? '+' : '') + e.amount + (unit === 'temperature' ? '°C' : '');
  const speech = [other, e.kind === 'payment' && 'paid', amount, unit, e.kind === 'production' && 'production'].filter(Boolean).join(' ');
  return <View pointerEvents="none" accessible accessibilityLabel={speech}
    style={[row, {gap: compact ? 1 : 3, minHeight: line, maxWidth: '100%'}, linked && extended]}>
    {compact && !!other && <Text style={[type.small, {flexShrink: 1}]}>{other}</Text>}
    <Text style={[type.strong, {color: e.amount < 0 ? c.hot : c.mint}]}>{amount}</Text>
    {e.kind === 'production' ? <ProductionIcon name={unit} size={19} /> : <BoardIcon name={Object.hasOwn(boardArt, image) ? image : unit} size={19} />}
  </View>;
}

const arrow = <Ionicons name="arrow-forward" size={15} color={c.muted} accessible={false} allowFontScaling={false} />;

function CompactResults({entry, links, ...targets}: Targets & {links: ReturnType<typeof useRecapLinks>; entry: ActivityEntry}) {
  const effects = recordedResults(entry, targets);
  const costs = effects.filter(e => e.kind === 'payment');
  const gains = effects.filter(e => e.kind !== 'payment');
  const linked = targets.tiles.length > 0;
  return <>
    {[costs, gains].map((side, i) => {
      if (!side.length) return null;
      const items = side.map((e, j) => {
        const other = 'player' in e && e.player !== entry.history?.actor ? playerName(targets.names[e.player] ?? e.player) : '';
        if (e.kind !== 'tile') return <Amount key={j} compact effect={e} other={other} linked={linked} />;
        return <View key={j} pointerEvents="box-none" onLayout={links.measure(e.space)}
          style={[row, {minHeight: line, maxWidth: '100%'}, linked && extended]}>
          {!!other && <Text style={[type.small, {flexShrink: 1}]}>{other}</Text>}
          <Tile bounds={links.bounds(e.space)} inline effect={e} justifyContent="flex-end" {...targets} />
        </View>;
      });
      if (!costs.length) return items;
      const split = !i && items.length > 1;
      return <React.Fragment key={i}>
        {split && items.slice(0, -1)}
        <View pointerEvents={i ? 'box-none' : 'none'} onLayout={i ? links.measure('gains') : undefined}
          style={[wrap, {justifyContent: 'flex-end', minHeight: line}, linked && !i && {...extended, alignContent: 'center'}]}>
          {split ? items.at(-1) : items}
          {!i && !!gains.length && arrow}
        </View>
      </React.Fragment>;
    })}
  </>;
}

const formula = [wrap, {columnGap: 8}];

// Total the action first, then list each placement and each other player on a separate line.
function HistoryResults({entry, ...targets}: Targets & {entry: ActivityEntry}) {
  const actor = entry.history?.actor;
  const {costs, gains, tiles, others} = splitEffects(recordedResults(entry, targets), actor);
  return <View pointerEvents="box-none" style={{gap: 2}}>
    {(!!costs.length || !!gains.length) && <View testID="history.summary" style={formula}>
      {costs.map((e, i) => <Amount key={'cost' + i} effect={e} />)}
      {!!costs.length && !!gains.length && arrow}
      {gains.map((e, i) => <Amount key={i} effect={e} />)}
    </View>}
    {tiles.map(e => <View key={e.space} testID="history.placement" pointerEvents="box-none" style={[formula, {minHeight: layout.tap}]}>
      <Text accessible={false} style={{color: c.muted}}>•</Text>
      {e.player !== actor && <Text style={[type.small, {flexShrink: 1}]}>{playerName(targets.names[e.player] ?? e.player)}</Text>}
      <Tile effect={e} justifyContent="flex-start" {...targets} />
      {e.gains?.map((gain, i) => <Amount key={i} effect={gain} />)}
    </View>)}
    {others.map(([player, changes]) => {
      const name = targets.names[player] ?? player;
      return <View key={player} testID="history.other" style={formula}>
        <ActionActor actor={player} name={name} />
        {changes.map((e, i) => <Amount key={i} effect={e} other={playerName(name)} />)}
      </View>;
    })}
  </View>;
}

export function ActionResults({entry, compact, ...targets}: Targets & {entry: ActivityEntry; compact?: boolean}) {
  const card = actionCard(entry);
  const actor = entry.history?.actor && targets.names[entry.history.actor];
  const price = entry.history?.effects ? undefined : entry.history?.cost;
  const label = card?.name.replace(/:SP$/, '');
  const covered = React.useContext(Covered);

  // Rechecking an old placement can change the results without changing the card.
  const [open, setOpen] = useSheet(JSON.stringify([entry.timestamp, entry.text, card?.name,
    entry.history?.actor, entry.history?.turn, entry.history?.action]));
  const trigger = useDetailFocus(open);
  const title = card ? <Text style={[type.body, {lineHeight: 18}]}>{card.verb} <Text style={{color: c.revision, fontWeight: '600'}}>{label}</Text></Text>
    : <Text style={[type.body, {maxWidth: '100%'}, compact && {marginRight: 'auto'}]}>{activityText(actor && entry.text.startsWith(actor + ' ') ?
      entry.text.slice(actor.length + 1).replace(/^./, c => c.toUpperCase()) : entry.text)}</Text>;
  const inlinePrice = !compact && !!price && !entry.history?.tile;
  const links = useRecapLinks(compact ? targets.tiles : [], !!price || !!entry.history?.paid ||
    !!entry.history?.effects?.some(e => e.kind === 'payment'));
  const results = compact ? <CompactResults links={links} entry={entry} {...targets} /> : <HistoryResults entry={entry} {...targets} />;
  return <View style={compact ? [wrap, {justifyContent: 'flex-end', paddingVertical: inset, minHeight: layout.tap}] : {gap: 2}}>
    {card && (compact || !card.printed || inlinePrice) ? <Control ref={trigger} onLayout={links.measure('title')} disabled={covered} accessibilityRole="link"
      accessibilityLabel={label + (card.printed ? '' : ', Standard project') + (price ? ', ' + credits(price) : '')}
      onPress={guardNextPress(() => setOpen(true))}
      style={[{maxWidth: '100%', justifyContent: compact || inlinePrice ? 'center' : 'flex-end'},
        inlinePrice && {alignSelf: 'flex-start'},
        compact && {marginRight: 'auto'}, compact && (links.bounds('title') ?? extended)]}>
      {inlinePrice ? <View style={{gap: 2}}>{title}{results}</View> : title}
    </Control> : title}
    {!inlinePrice && results}
    {card && open && <CardDetails card={{name: card.name}} onClose={() => setOpen(false)} />}
  </View>;
}
