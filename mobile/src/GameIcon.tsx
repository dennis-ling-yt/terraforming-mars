import React from 'react';
import {Image, Text} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {boardArt} from './boardArt';
import {c, size as textSize, type GameGlyph} from './design';

export function BoardIcon({name, size}: {name: string; size: number}) {
  if (!Object.hasOwn(boardArt, name)) {
    return <Text allowFontScaling={false} style={{fontSize: textSize.fine, flexShrink: 1, color: c.white, backgroundColor: c.panel}}>{name}</Text>;
  }
  return <Image accessible={false} source={boardArt[name]} resizeMode="contain" style={{width: size, height: size}} />;
}

function isControl(name: GameGlyph): name is React.ComponentProps<typeof Ionicons>['name'] {
  return Object.hasOwn(Ionicons.glyphMap, name);
}

export function GameIcon({name, color, size}: {name: GameGlyph; color: string; size: number}) {
  if (name === 'volcano') {
    return <Image accessible={false} source={require('./art/volcano.png')} style={{width: size, height: size}} />;
  }
  if (!Object.hasOwn(boardArt, name) && isControl(name)) return <Ionicons name={name} color={color} size={size} />;
  return <BoardIcon name={name} size={size} />;
}
