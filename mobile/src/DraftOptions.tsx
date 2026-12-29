import React from 'react';
import {Text, View} from './Phone';
import {StyleSheet} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {Control, styles as s} from './UI';
import {c, type} from './design';
import type {Setup} from './Setup';

type Mode = Setup['draft'];
const modes = ['stack', true, false] as const;

export function draftLabel(mode: Mode) {
  return mode === 'stack' ? 'Stack Ranking' : mode ? 'Regular draft' : 'No draft';
}

export function DraftOptions({value, supported, otherPlayers, busy, onChange}: {
  value: Mode; supported: boolean; otherPlayers: boolean; busy: boolean; onChange: (mode: Mode) => void;
}) {
  const unavailable = value === 'stack' && !supported;
  return (
    <View style={s.panel}>
      <Text style={s.head}>Project draft</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel="Project draft">
        {modes.filter(mode => mode !== 'stack' || supported || unavailable).map(mode => {
          const checked = mode === value;
          const disabled = busy || (mode === 'stack' && !supported);
          const color = disabled ? c.muted : checked ? c.mint : c.white;
          return (
            <Control key={draftLabel(mode)} accessibilityRole="radio" accessibilityLabel={draftLabel(mode)}
              accessibilityState={{checked, disabled}} disabled={disabled} onPress={() => onChange(mode)} style={style.row}>
              <Ionicons accessible={false} name={checked ? 'radio-button-on' : 'radio-button-off'} size={20} color={color} />
              <Text style={[type.strong, {color, flexShrink: 1}]}>{draftLabel(mode)}</Text>
            </Control>
          );
        })}
      </View>
      {unavailable ? <Text accessibilityRole="alert" style={[s.muted, {color: c.warning}]}>
        Stack Ranking is unavailable. Choose another draft mode.
      </Text> : <Text style={s.muted}>{value === 'stack'
        ? 'Rank each pack you see, favorite first, without waiting for the others. Once everyone finishes, you get your highest remaining pick on each pass, then you choose what to buy.' +
          (otherPlayers ? ' Everyone needs the latest version of the app.' : '')
        : value ? 'Keep one card and pass the rest. Wait for the next pass, then repeat. Choose which cards to buy.'
          : 'Draw your own projects and choose which to buy.'}</Text>}
    </View>
  );
}

const style = StyleSheet.create({
  // The filled circle already marks the choice, so the shared underline is hidden.
  row: {flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6, borderBottomWidth: 0},
});
