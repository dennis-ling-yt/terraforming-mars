import {activityText, playerName} from './computers.ts';
import React from 'react';
import {Text, View} from './Phone';
import {} from 'react-native';
import {guardNextPress} from './turnDraft';
import {Control, styles as s, c} from './UI';
import {layout} from './design';
import type {ActivityEntry, ActivityPart} from './game';
import {CardDetails, useDetailFocus, useSheet} from './CardRow';
import {Covered} from './navigation';
import {ProductionIcon} from './CardFace';
import {BoardIcon} from './GameIcon';
import {boardArt} from './boardArt';
import {standardDescriptions} from './effects';
import {cardInfo} from './cards';
import {tileNames} from './presentation';

const link = {color: c.revision, fontWeight: '700', textDecorationLine: 'underline'} as const;
const inset = {paddingVertical: layout.small, paddingHorizontal: 2 * layout.small};
const target = {flexShrink: 1, justifyContent: 'center'} as const;

function CardLink({name, cost, leading, history, afterText}: {
  name: string; cost?: number; leading: boolean; history?: boolean; afterText?: boolean;
}) {
  const [wrapped, setWrapped] = React.useState(false);
  const covered = React.useContext(Covered);
  const [open, setOpen] = useSheet(name);
  const trigger = useDetailFocus(open);
  const label = name.replace(/:SP$/, '');
  return (
    <>
      <Control
        ref={trigger} disabled={covered}
        accessibilityRole="link"
        onPress={guardNextPress(() => setOpen(true))}
        accessibilityLabel={name.replace(/:SP$/, ', Standard project') +
          (cost === undefined ? '' : ', ' + cost + (cost === 1 ? ' megacredit' : ' megacredits'))}
        onLayout={afterText ? event => setWrapped(event.nativeEvent.layout.x === 0) : undefined}
        style={[target, !history && inset, leading && {paddingLeft: 0}, wrapped && {justifyContent: 'flex-start'}]}
      >
        <Text style={s.text}>
          <Text style={link}>{label}</Text>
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

function PlacementLink({tile, coordinate, open, actor, disabled, history}: Placement & {disabled: boolean; history?: boolean}) {
  const name = tileNames[tile].toLowerCase();
  const city = name === 'city';
  const article = /^[aeiou]/.test(name) ? 'an' : 'a';
  return (
    <View pointerEvents="box-none" style={{flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center'}}>
      <Text pointerEvents="none" style={s.text}>{actor ? playerName(actor) + ' placed' : 'Placed'} {article} </Text>
      <Control disabled={disabled} accessibilityRole="link" accessibilityLabel={'Show ' + name + (name === 'ocean' && coordinate ? ' ' + coordinate : '') + ' on Mars'} onPress={guardNextPress(open)}
        style={[s.row, target, {gap: 4}, !history && {paddingVertical: layout.small, paddingHorizontal: 8}]}>
        {city && <BoardIcon name="city" size={20} />}
        <Text style={[s.text, link, {flexShrink: 1}]}>{name}</Text>
      </Control>
    </View>
  );
}

export default function ActivityLine({entry, placement, visible, recap, history}: {
  recap?: boolean; history?: boolean; entry: ActivityEntry; placement?: Placement; visible: boolean;
}) {
  const covered = React.useContext(Covered) || !visible;
  const parts = entry.parts?.map(p => p.text).join('') === entry.text ? entry.parts : undefined;
  const paid = entry.history?.paid;
  const tender =
    paid &&
    !entry.text.includes(' [ ') &&
    Object.entries(paid)
      .map(([unit, count]) => count + ' ' + (unit === 'megacredits' ? 'M€' : unit))
      .join(' · ');
  if (!parts) return placement ? <PlacementLink {...placement} history={history} disabled={covered} /> : <Text style={s.text}>{activityText(entry.text)}</Text>;
  const cardLink = ({card, text}: ActivityPart) =>
    card && card === text && (cardInfo(card).type || Object.hasOwn(standardDescriptions, card));
  const cardIndex = parts.findIndex(cardLink);
  const cost = cardIndex >= 0 ? entry.history?.cost : undefined;
  const production = parts.findIndex(({icon, text}, i) => icon && Object.hasOwn(boardArt, icon) &&
    (text.endsWith(' production') || parts[i + 1]?.text === ' production'));
  const runs = parts.map(({card, icon, text}, i) => {
    if (card && cardLink(parts[i])) {
      return <CardLink history={history} afterText={history && i > 0} leading={!!recap && i === 0}
        key={i + card} name={card} cost={i === cardIndex ? cost : undefined} />;
    }
    if (cost !== undefined && i > cardIndex && entry.text.includes(' [ ')) return null;
    if (i === production && icon) return <View key={i} accessible accessibilityLabel={icon + ' production'}>
      <ProductionIcon name={icon} size={16} />
    </View>;
    if (production >= 0 && i === production + 1 && text === ' production') return null;
    const showIcon = icon && Object.hasOwn(boardArt, icon) && !(icon === 'megacredits' && text.includes('M€'));
    return (
      <Text pointerEvents="none" key={i} style={s.text}>
        {showIcon && <BoardIcon name={icon} size={16} />}
        {showIcon ? ' ' : ''}
        {activityText(text)}
      </Text>
    );
  });
  return (
    <>
      {cardIndex >= 0 || production >= 0 ? (
        <Covered value={covered}>
          <View pointerEvents="box-none" style={{flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center'}}>{runs}</View>
        </Covered>
      ) : (
        <Text pointerEvents="none" style={s.text}>{runs}</Text>
      )}
      {!!tender && <Text pointerEvents="none" style={s.muted}>Paid {tender}</Text>}
      {placement && <PlacementLink {...placement} history={history} disabled={covered} />}
    </>
  );
}
