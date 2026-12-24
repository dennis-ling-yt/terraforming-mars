import React, {useState} from 'react';
import {AccessibilityInfo} from 'react-native';
import Play, {type Browsing} from './Play';
import {decisionKey} from './turnDraft';
import {handDefaults} from './filterCards';
import type {GridAnchor} from './Mosaic';
import {marsComplete} from './turnGuide';

type Props = React.ComponentProps<typeof Play>;

// A renewed decision resets the form. Only a change of viewer or table resets browsing.
export default function PlaySession({service, account, table, ...props}: Props & {
  service: string; account: string; table: string;
}) {
  const {color, thisPlayer, players} = props.view;
  const seated = players?.some(player => player.color === color && player.name === thisPlayer.name);
  const identity = [service, account, table, color, thisPlayer.name, seated];
  return <Session key={JSON.stringify(identity)} {...props} />;
}

function Session(props: Props) {
  const [filters, change] = useState(handDefaults);
  const anchor = React.useRef<GridAnchor>({offset: 0});
  const browsing = React.useRef<Browsing>({boards: new Map()});
  const {game} = props.view;
  const complete = [game.temperature, game.oxygenLevel, game.oceans].every(Number.isFinite) ? marsComplete(game) : undefined;
  const previous = React.useRef(complete);
  React.useEffect(() => {
    if (previous.current === false && complete) AccessibilityInfo.announceForAccessibility?.('Mars is terraformed!');
    previous.current = complete;
  }, [complete]);
  return <Play key={decisionKey(props.view)} {...props} browsing={browsing.current} hand={{filters, change, anchor: anchor.current}} />;
}
