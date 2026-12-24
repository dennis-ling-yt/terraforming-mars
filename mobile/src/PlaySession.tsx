import React, {useState} from 'react';
import Play from './Play';
import {handDefaults} from './filterCards';
import type {GridAnchor} from './Mosaic';
import {decisionKey} from './turnDraft';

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
  return <Play key={decisionKey(props.view)} {...props} hand={{filters, change, anchor: anchor.current}} />;
}
