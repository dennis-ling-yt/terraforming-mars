import React from 'react';
import {Text, View} from './Phone';
import {c, playerColor, type} from './design';
import {playerName} from './computers';

export function PlayerDot({color}: {color: string}) {
  return <View style={{width: 8, height: 8, borderRadius: 4, backgroundColor: playerColor(color),
    borderColor: c.body, borderWidth: color === 'black' ? 1 : 0}} />;
}

// Shows a player beside their color. Use this wherever History, Recap or tile details name a player.
export function NamedPlayer({color, name, small}: {color: string; name: string; small?: boolean}) {
  return <View pointerEvents="none" style={{flexDirection: 'row', alignItems: 'center', gap: small ? 4 : 6, flexShrink: 1, maxWidth: '100%'}}>
    <PlayerDot color={color} />
    <Text style={[small ? type.small : type.strong, {flexShrink: 1}]}>{playerName(name)}</Text>
  </View>;
}
