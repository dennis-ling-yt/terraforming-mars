import React from 'react';
import {Image, Platform, Text} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {boardArt} from './boardArt';
import {c, size as textSize, type GameGlyph} from './design';

export const CardArt = React.createContext<((id: string, event: 'mount' | 'start' | 'end') => void) | undefined>(undefined);

// Art that has loaded once draws again without a wait.
export const loadedArt = new Set<unknown>();

export function BoardImage(props: React.ComponentProps<typeof Image>) {
  const observer = React.useContext(CardArt);

  // iOS loads PNGs from the app bundle synchronously. Waiting for JS events costs a blank frame.
  const bundled = observer && Platform.OS === 'ios' && props.source &&
    /^file:.*\.app\/.*\.png$/.test(Image.resolveAssetSource?.(props.source)?.uri ?? '');
  const track = bundled || loadedArt.has(props.source) ? undefined : observer;
  const id = React.useId();
  React.useLayoutEffect(() => {
    if (!track || loadedArt.has(props.source)) return;
    track(id, 'mount');
    return () => track(id, 'end');
  }, [track, id, props.source]);
  return <Image {...props} onLoadStart={track && (() => track(id, 'start'))} onLoadEnd={track && (() => {
    loadedArt.add(props.source);
    track(id, 'end');
  })} />;
}

export function BoardIcon({name, size}: {name: string; size: number}) {
  if (!Object.hasOwn(boardArt, name)) {
    return <Text allowFontScaling={false} style={{fontSize: textSize.fine, flexShrink: 1, color: c.white, backgroundColor: c.panel}}>{name}</Text>;
  }
  return <BoardImage accessible={false} source={boardArt[name]} resizeMode="contain" style={{width: size, height: size}} />;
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
