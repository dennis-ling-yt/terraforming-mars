import {activityText} from './promptWords.ts';
import React from 'react';
import {Text, View} from './Phone';
import {guardNextPress} from './turnDraft';
import {Control, styles as s, c} from './UI';
import {layout, type} from './design';
import {cardName, type ActivityEntry, type ActivityPart} from './game';
import {CardDetails, useDetailFocus, useSheet} from './CardRow';
import {ProductionIcon} from './CardFace';
import {BoardIcon} from './GameIcon';
import {boardArt} from './boardArt';
import {standardDescriptions} from './effects';
import {cardInfo} from './cards';
import {verifiedParts} from './activityGroups';
import {tileNames} from './presentation';
import {PlayerInText} from './NamedPlayer';

const link = {color: c.revision, fontWeight: '700'} as const;
const inset = {paddingVertical: layout.small, paddingHorizontal: 2 * layout.small};
const target = {flexShrink: 1, justifyContent: 'center'} as const;

function CardLink({name, cost, leading, history, afterText, source, flat, comma, close}: {
  name: string; comma?: boolean; close?: boolean; cost?: number; leading: boolean; history?: boolean; afterText?: boolean; source?: boolean; flat?: boolean;
}) {
  const [wrapped, setWrapped] = React.useState(false);
  const [open, setOpen] = useSheet(name);
  const trigger = useDetailFocus(open);
  const label = cardName(name);
  return (
    <>
      <Control
        ref={trigger}
        accessibilityRole="link"
        onPress={guardNextPress(() => setOpen(true))}
        accessibilityLabel={name.replace(/:SP$/, ', Standard project') +
          (cost === undefined ? '' : ', ' + cost + (cost === 1 ? ' megacredit' : ' megacredits'))}
        onLayout={afterText ? event => setWrapped(event.nativeEvent.layout.x === 0) : undefined}
        style={[target, !history && inset, leading && {paddingLeft: 0}, close && {minHeight: layout.near}, source ? {marginVertical: -layout.small} : wrapped && {justifyContent: 'flex-start'}]}
      >
        <Text style={source || flat ? type.body : s.text}>
          <Text style={source || flat ? {color: c.revision, fontWeight: '600'} : link}>{label}</Text>
          {comma && ','}
          {cost !== undefined && (
            <Text>
              {' ('}{cost} <BoardIcon name="megacredits" size={16} />)
            </Text>
          )}
        </Text>
      </Control>
      {open && <CardDetails card={{name}} onClose={() => setOpen(false)} />}
    </>
  );
}

type Placement = {tile: number; coordinate?: string; actor?: string; open: () => void};

function PlacementLink({tile, coordinate, open, actor, color, history}: Placement & {color?: string; history?: boolean}) {
  const name = tileNames[tile].toLowerCase();
  const city = name === 'city';
  const article = /^[aeiou]/.test(name) ? 'an' : 'a';
  return (
    <View pointerEvents="box-none" style={{flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center'}}>
      <Text pointerEvents="none" style={s.text}>{actor && <PlayerInText color={color ?? ''} name={actor} />}{actor ? ' placed' : 'Placed'} {article} </Text>
      <Control accessibilityRole="link" accessibilityLabel={'Show ' + name + (name === 'ocean' && coordinate ? ' ' + coordinate : '') + ' on Mars'} onPress={guardNextPress(open)}
        style={[s.row, target, {gap: 4}, !history && {paddingVertical: layout.small, paddingHorizontal: 8}]}>
        {city && <BoardIcon name="city" size={20} />}
        <Text style={[s.text, link, {flexShrink: 1}]}>{name}</Text>
      </Control>
    </View>
  );
}

export default function ActivityLine({entry, placement, recap, history, flat, close}: {
  recap?: boolean; history?: boolean; flat?: boolean; close?: boolean; entry: ActivityEntry; placement?: Placement;
}) {
  const parts = verifiedParts(entry);
  const paid = entry.history?.paid;
  const tender =
    paid &&
    !entry.text.includes(' [ ') &&
    Object.entries(paid)
      .map(([unit, count]) => count + ' ' + (unit === 'megacredits' ? 'M€' : unit))
      .join(' · ');
  if (!parts) return placement ? <PlacementLink {...placement} color={entry.history?.actor} history={history} /> : <Text style={recap ? type.body : s.text}>{activityText(entry.text)}</Text>;
  const cardLink = ({card, text}: ActivityPart) =>
    card && card === text && (cardInfo(card).type || Object.hasOwn(standardDescriptions, card));
  const linked = parts.map(p => !!cardLink(p));
  const cardIndex = linked.indexOf(true);
  const only = cardIndex === linked.lastIndexOf(true);
  const listed = parts.some((p, i) => p.text === ', ' && linked[i - 1]);
  const cost = cardIndex >= 0 ? entry.history?.cost : undefined;
  const production = parts.findIndex(({icon, text}, i) => icon && Object.hasOwn(boardArt, icon) &&
    (text.endsWith(' production') || parts[i + 1]?.text === ' production'));
  const standard = cardIndex === 1 && parts.length === 3 && parts[2].text === ' standard project';
  const unit = parts[1]?.icon;
  const stored = !!unit?.startsWith('res-');
  const delta = !entry.private && (history || (recap && (stored || parts.length === 2))) && unit && Object.hasOwn(boardArt, unit) &&
    (stored ? /^(Added |Removed )(\d+|a) $/ : /^(Gained |Lost |[+])(\d+) $/).exec(parts[0].text);
  const source = !!delta && cardIndex === (parts[3]?.player ? 5 : 3) && (stored ? /^ (to|from) / : /^ because of $/).test(parts[2].text);
  const plain = flat || stored && source ? type.body : s.text;
  const runs = parts.map(({card, icon, player, text}, i) => {
    if (card && linked[i]) {
      return <CardLink flat={flat} history={history} close={close && listed} source={source} afterText={history && i > 0 && only} leading={!!recap && i === 0}
        comma={parts[i + 1]?.text === ', '} key={i + card} name={card} cost={i === cardIndex ? cost : undefined} />;
    }
    if (player) return <Text pointerEvents="none" key={i} style={plain}><PlayerInText color={player} name={text} /></Text>;
    if (text === ', ' && i && linked[i - 1]) return <Text key={i}> </Text>;
    if (standard) return i === 0 ? <Text key={i} style={flat ? type.body : s.text}>{activityText(text)}standard project </Text> : null;
    if (delta && i === 0) return null;
    if (delta && i === 1 && icon) {
      const loss = delta[1] === 'Lost ' || delta[1] === 'Removed ';
      const amount = (loss ? '-' : '+') + (delta[2] === 'a' ? 1 : delta[2]);
      return <View key={i} accessible accessibilityLabel={amount + ' ' + (stored ? text.toLowerCase() : icon) + (production === i ? ' production' : '')}
        style={[s.row, {gap: 3}]}>
        <Text style={[type.strong, {color: loss ? c.hot : c.mint}]}>{amount}</Text>
        {production === i ? <ProductionIcon name={icon} size={19} /> : <BoardIcon name={icon} size={19} />}
      </View>;
    }
    if (source && i === 2) return <Text key={i} style={type.body}>{stored ? activityText(text) : ' from '}</Text>;
    if (cost !== undefined && i > cardIndex && entry.text.includes(' [ ')) return null;
    if (i === production && icon) return <View key={i} accessible accessibilityLabel={icon + ' production'}>
      <ProductionIcon name={icon} size={16} />
    </View>;
    if (production >= 0 && i === production + 1 && text === ' production') return null;
    const showIcon = icon && Object.hasOwn(boardArt, icon) && !(icon === 'megacredits' && text.includes('M€'));
    return (
      <Text pointerEvents="none" key={i} style={plain}>
        {showIcon && <BoardIcon name={icon} size={16} />}
        {showIcon ? ' ' : ''}
        {activityText(text)}
      </Text>
    );
  });
  return (
    <>
      {cardIndex >= 0 || production >= 0 || delta || parts.some(part => part.player) ? (
        <View pointerEvents="box-none" style={{flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center'}}>{runs}</View>
      ) : (
        <Text pointerEvents="none" style={s.text}>{runs}</Text>
      )}
      {!!tender && <Text pointerEvents="none" style={s.muted}>Paid {tender}</Text>}
      {placement && <PlacementLink {...placement} color={entry.history?.actor} history={history} />}
    </>
  );
}
