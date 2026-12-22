import React from 'react';
import {Image} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import type {CustomGlyph, GameGlyph} from './design';

// Terrain has its own palette. Shared shapes inherit their context's tint.
const icons = {
  'terraform-rating': require('./art/terraform-rating.png'),
  'microbe-cell': require('./art/microbe-cell.png'),
  'jovian-bands': require('./art/jovian-bands.png'),
  'steel-tools': require('./art/steel-tools.png'),
  'titanium-plate': require('./art/titanium-plate.png'),
  'banknote': require('./art/banknote.png'),
  'volcano': require('./art/volcano.png'),
  'ocean-wave': require('./art/ocean-wave.png'),
  'playing-card': require('./art/playing-card.png'),
} satisfies Record<CustomGlyph, number>;

function isCustom(name: GameGlyph): name is CustomGlyph {
  return Object.hasOwn(icons, name);
}

export function GameIcon({name, color, size}: {name: GameGlyph; color: string; size: number}) {
  if (isCustom(name)) {
    const tintColor = name === 'terraform-rating' || name === 'volcano' || name === 'ocean-wave' ? undefined : color;
    return (
      <Image accessible={false} source={icons[name]} style={{width: size, height: size, tintColor}} />
    );
  }
  return <Ionicons name={name} color={color} size={size} />;
}
