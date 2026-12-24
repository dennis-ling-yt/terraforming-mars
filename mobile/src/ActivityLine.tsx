import React, {useState} from 'react';
import {Pressable, Text, View} from 'react-native';
import {styles as s, c} from './UI';
import type {ActivityEntry} from './game';
import {CardDetails, useDetailFocus} from './CardRow';
import {BoardIcon} from './GameIcon';
import {boardArt} from './boardArt';
import {standardDescriptions} from './effects';
import {cardInfo} from './cards';

function CardLink({name, cost}: {name: string; cost?: number}) {
  const [open, setOpen] = useState(false);
  const trigger = useDetailFocus(open);
  const label = name.replace(/:SP$/, '');
  return (
    <>
      <Pressable
        ref={trigger}
        accessibilityRole="link"
        onPress={() => setOpen(true)}
        accessibilityLabel={label + (cost === undefined ? '' : ', ' + cost + ' megacredits')}
        style={({pressed}) => [{minHeight: 44, justifyContent: 'center', opacity: pressed ? 0.6 : 1}]}
      >
        <Text style={s.text}>
          <Text style={{color: c.revision, fontWeight: '700', textDecorationLine: 'underline'}}>{label}</Text>
          {cost !== undefined && (
            <Text>
              {' '}
              ({cost} <BoardIcon name="megacredits" size={16} />)
            </Text>
          )}
        </Text>
      </Pressable>
      {open && <CardDetails card={{name}} onClose={() => setOpen(false)} />}
    </>
  );
}

export default function ActivityLine({entry}: {entry: ActivityEntry}) {
  const parts = entry.parts?.map(p => p.text).join('') === entry.text ? entry.parts : undefined;
  const paid = entry.history?.paid;
  const tender =
    paid &&
    !entry.text.includes(' [ ') &&
    Object.entries(paid)
      .map(([unit, count]) => count + ' ' + (unit === 'megacredits' ? 'M€' : unit))
      .join(' · ');
  if (!parts) return <Text style={s.text}>{entry.text}</Text>;
  const cardIndex = parts.findIndex(
    p => p.card && (cardInfo(p.card).type || Object.hasOwn(standardDescriptions, p.card))
  );
  const cost = cardIndex >= 0 ? entry.history?.cost : undefined;
  const runs = parts.map(({card, icon, text}, i) => {
    if (card && (cardInfo(card).type || Object.hasOwn(standardDescriptions, card))) {
      return <CardLink key={i} name={card} cost={i === cardIndex ? cost : undefined} />;
    }
    if (cost !== undefined && i > cardIndex && entry.text.includes(' [ ')) return null;
    return (
      <Text key={i} style={s.text}>
        {icon && Object.hasOwn(boardArt, icon) && <BoardIcon name={icon} size={16} />}
        {icon && Object.hasOwn(boardArt, icon) ? ' ' : ''}
        {text}
      </Text>
    );
  });
  return (
    <>
      {cardIndex >= 0 ? (
        <View style={{flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center'}}>{runs}</View>
      ) : (
        <Text style={s.text}>{runs}</Text>
      )}
      {!!tender && <Text style={s.muted}>Paid {tender}</Text>}
    </>
  );
}
