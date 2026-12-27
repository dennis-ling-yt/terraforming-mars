import React from 'react';
import {Text, View} from 'react-native';
import {guardNextPress} from './turnDraft';
import {styles as s, c} from './UI';
import {layout} from './design';
import {GlassControl, GlassVisible} from './Glass';
import type {ActivityEntry, ActivityPart} from './game';
import {CardDetails, Covered, useDetailFocus, useSheet} from './CardRow';
import {BoardIcon} from './GameIcon';
import {boardArt} from './boardArt';
import {standardDescriptions} from './effects';
import {cardInfo} from './cards';
import {tileNames} from './presentation';

const link = {color: c.revision, fontWeight: '700', textDecorationLine: 'underline'} as const;
const target = {paddingHorizontal: 2 * layout.small, flexShrink: 1, justifyContent: 'center'} as const;

function CardLinks({visible, children}: React.PropsWithChildren<{visible: boolean}>) {
  const shown = React.useContext(GlassVisible);
  return <Covered value={!shown || !visible}>{children}</Covered>;
}

function CardLink({name, cost}: {name: string; cost?: number}) {
  const [open, setOpen] = useSheet(name);
  const trigger = useDetailFocus(open);
  const label = name.replace(/:SP$/, '');
  return (
    <>
      <GlassControl
        ref={trigger}
        glassInset={6} accessibilityRole="link"
        onPress={guardNextPress(() => setOpen(true))}
        accessibilityLabel={name.replace(/:SP$/, ', Standard project') +
          (cost === undefined ? '' : ', ' + cost + (cost === 1 ? ' megacredit' : ' megacredits'))}
        style={target}
      >
        <Text style={s.text}>
          <Text style={link}>{label}</Text>
          {cost !== undefined && (
            <Text>
              {' ('}{cost} <BoardIcon name="megacredits" size={16} />)
            </Text>
          )}
        </Text>
      </GlassControl>
      {open && <CardDetails card={{name}} onClose={() => setOpen(false)} />}
    </>
  );
}

type Placement = {tile: number; actor?: string; open: () => void};

function PlacementLink({tile, open, actor}: Placement) {
  const name = tileNames[tile].toLowerCase();
  const city = name === 'city';
  const article = /^[aeiou]/.test(name) ? 'an' : 'a';
  return (
    <View pointerEvents="box-none" style={{flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center'}}>
      <Text pointerEvents="none" style={s.text}>{actor ? actor + ' placed' : 'Placed'} {article} </Text>
      <GlassControl glassInset={6} accessibilityRole="link" accessibilityLabel={'Show ' + name + ' on Mars'} onPress={guardNextPress(open)}
        style={[s.row, target, {gap: 4, paddingHorizontal: 8}]}>
        {city && <BoardIcon name="city" size={20} />}
        <Text style={[s.text, link, {flexShrink: 1}]}>{name}</Text>
      </GlassControl>
    </View>
  );
}

export default function ActivityLine({entry, placement, visible}: {entry: ActivityEntry; placement?: Placement; visible: boolean}) {
  const parts = entry.parts?.map(p => p.text).join('') === entry.text ? entry.parts : undefined;
  const paid = entry.history?.paid;
  const tender =
    paid &&
    !entry.text.includes(' [ ') &&
    Object.entries(paid)
      .map(([unit, count]) => count + ' ' + (unit === 'megacredits' ? 'M€' : unit))
      .join(' · ');
  if (!parts) return placement ? <PlacementLink {...placement} /> : <Text style={s.text}>{entry.text}</Text>;
  const cardLink = ({card, text}: ActivityPart) =>
    card && card === text && (cardInfo(card).type || Object.hasOwn(standardDescriptions, card));
  const cardIndex = parts.findIndex(cardLink);
  const cost = cardIndex >= 0 ? entry.history?.cost : undefined;
  const runs = parts.map(({card, icon, text}, i) => {
    if (card && cardLink(parts[i])) {
      return <CardLink key={i + card} name={card} cost={i === cardIndex ? cost : undefined} />;
    }
    if (cost !== undefined && i > cardIndex && entry.text.includes(' [ ')) return null;
    return (
      <Text pointerEvents="none" key={i} style={s.text}>
        {icon && Object.hasOwn(boardArt, icon) && <BoardIcon name={icon} size={16} />}
        {icon && Object.hasOwn(boardArt, icon) ? ' ' : ''}
        {text}
      </Text>
    );
  });
  return (
    <>
      {cardIndex >= 0 ? (
        <CardLinks visible={visible}>
          <View pointerEvents="box-none" style={{flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center'}}>{runs}</View>
        </CardLinks>
      ) : (
        <Text pointerEvents="none" style={s.text}>{runs}</Text>
      )}
      {!!tender && <Text pointerEvents="none" style={s.muted}>Paid {tender}</Text>}
      {placement && <PlacementLink {...placement} />}
    </>
  );
}
