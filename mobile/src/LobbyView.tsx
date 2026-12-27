import React, {useEffect, useState} from 'react';
import {Clipboard, Platform, StyleSheet, Text, useWindowDimensions, View} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {styles as s, c, Button} from './UI';
import {layout, size, uiEmphasis} from './design';
import {GlassControl} from './Glass';
import {localDate} from './localDate.ts';
import {gameLabel} from './friends';
import {invitation, lobbySections, pendingPlayers} from './lobby';
import {guardNextPress} from './turnDraft';
import type {Home, PendingGame, Table} from './client';

export function CopyButton({label, value, context}: {label: string; value: string; context?: string}) {
  const [state, setState] = useState<'copied' | 'manual'>();
  useEffect(() => {
    if (state !== 'copied') return;
    const timer = setTimeout(() => setState(undefined), 1800);
    return () => clearTimeout(timer);
  }, [state]);
  async function copy() {
    try {
      if (Platform.OS === 'web') await navigator.clipboard.writeText(value);
      else Clipboard.setString(value);
      setState('copied');
    } catch {
      setState('manual');
    }
  }
  return (
    <>
      <Button
        soft icon="copy-outline"
        feedback={state === 'copied' ? 'Copied' : undefined}
        label={label} accessibilityLabel={context ? label + ' for ' + context : label}
        onPress={copy}
      />
      {state === 'manual' && (
        <View style={{gap: 4}}>
          <Text style={s.muted}>Select to copy</Text>
          <Text selectable style={s.text}>{value}</Text>
        </View>
      )}
    </>
  );
}

export function Lobby({
  home, open, create, join, busy, retry, children, seats, invitation: joining,
}: {
  home: Home;
  open: (table: Table) => void;
  create: () => void;
  join?: () => void;
  busy: boolean;
  retry: () => void;
  children?: React.ReactNode;
  seats?: (game: PendingGame) => React.ReactNode;
  invitation?:boolean;
}) {
  const {width, fontScale} = useWindowDimensions();
  const room = (Math.min(width, layout.maxWidth) - 2 * layout.gutter) / fontScale;
  const stacked = room < 280;
  const [finished, setFinished] = useState(false);
  const rosters = home.pending ?? [];
  const sections = lobbySections(home.games, rosters.length);
  const empty = !sections.length && !joining;
  return (
    <>
      <Text style={s.title}>My games</Text>
      <View style={[actions.row, !stacked && {flexDirection: 'row'}]}>
        <GlassControl accessibilityRole="button" accessibilityLabel="New game" testID="lobby.create"
          disabled={busy} onPress={guardNextPress(create)} style={[actions.item, !stacked && {flex: 1}]}>
          <Ionicons name="add-circle-outline" size={19} color={busy ? c.muted : c.mint} />
          <Text style={[actions.label, busy && {color: c.muted}]}>New game</Text>
        </GlassControl>
        {join && !joining && <>
          <View style={[actions.divider, stacked ? {height: 1, width: '90%'} : {width: 1, height: 22}]} />
          <GlassControl accessibilityRole="button" accessibilityLabel="Join with a link" testID="lobby.link"
            disabled={busy} onPress={guardNextPress(join)} style={[actions.item, !stacked && {flex: 1.2}]}>
            <Ionicons name="link-outline" size={19} color={busy ? c.muted : c.mint} />
            <Text style={[actions.label, busy && {color: c.muted}]}>Join with a link</Text>
          </GlassControl>
        </>}
      </View>
      {children}
      {empty && (
        <View style={s.panel}>
          <View aria-hidden><Ionicons name="planet-outline" size={28} color={c.mint} /></View>
          <Text style={s.head}>Your first game</Text>
          <Text style={s.muted}>
            Play against a computer, invite a friend, or share {home.name} to join their game.
          </Text>
        </View>
      )}
      {sections.map(({label, rows}) => {
        const collapsible = label === 'Finished';
        const ready = label === 'Your move';
        const waiting = label === 'Waiting for players';
        const heading = label + ' · ' + (rows.length + (waiting ? rosters.length : 0));
        return (
          <View key={label} style={{gap: 9}}>
            {collapsible ? (
              <GlassControl
                testID="lobby.finished" accessibilityLabel={heading} accessibilityRole="button" accessibilityState={{expanded: finished}}
                style={s.controlRow} onPress={() => setFinished(!finished)}
              >
                <Text style={[s.label, {flex: 1}]}>{heading}</Text>
                <Ionicons name={finished ? 'chevron-up' : 'chevron-down'} size={18} color={c.mint} />
              </GlassControl>
            ) : (
              <Text accessibilityRole="header" style={[s.label, ready && {color: c.hot}]}>{heading}</Text>
            )}
            {waiting && seats && rosters.map(seats)}
            {(!collapsible || finished) && rows.map((g, index) => {
              const skipped = g.offline || !g.joined;
              const openGame = guardNextPress(() => open(g));
              const pending = pendingPlayers(g, home.name).map(n => n.slice(1));
              const labelForGame = gameLabel(g, home.name);
              const phase = g.phase === 'end' ? undefined : g.phase?.replaceAll('_', ' ');
              const info = [g.waiting && !skipped && !g.turn && 'Waiting for ' + g.waiting, g.generation && 'Generation ' + g.generation, phase].filter(Boolean).join(' · ');
              const title = rows.some(other => other !== g && other.title === g.title)
                ? g.title + ', game ' + (index + 1) + ' of ' + rows.length : g.title;
              const roster = g.names.map(n => n.name + (n.joined ? '' : ' (invited)')).join(', ');
              const details = (
                <View style={{flex: 1, gap: 4}}>
                  <Text style={s.head}>{labelForGame}</Text>
                  {labelForGame !== g.title && <Text style={s.muted}>{localDate(g.createdAt!, true)} · {g.title}</Text>}
                  {!!info && <Text style={s.muted}>{info}</Text>}
                  {!!roster && labelForGame === g.title && <Text style={s.muted}>{roster}</Text>}
                </View>
              );
              if (skipped) {
                const action = g.offline ? 'Retry' : 'Accept invitation';
                return (
                  <View style={[s.panel, !g.offline && {borderColor: c.mint}]} key={g.id}>
                    {!g.offline && <Text style={s.label}>Invitation from {g.host}</Text>}
                    {details}
                    <Button
                      soft testID={g.offline ? 'lobby.retry' : 'lobby.join'}
                      label={action} accessibilityLabel={action + ' for ' + title + (g.offline ? '' : ' from ' + g.host)}
                      icon={g.offline ? 'refresh' : 'arrow-forward'}
                      onPress={g.offline ? retry : openGame} disabled={busy}
                    />
                  </View>
                );
              }
              return (
                <View key={g.id}>
                  <GlassControl
                    testID="lobby.open" accessibilityRole="button"
                    accessibilityLabel={['Open ' + title, label, info, roster].filter(Boolean).join(', ')}
                    disabled={busy} onPress={openGame}
                    style={[s.controlRow, {padding: 16}, ready && {borderColor: c.hot}]}
                  >
                    {details}
                    <Ionicons name="chevron-forward" color={ready ? c.hot : c.muted} size={20} />
                  </GlassControl>
                  {pending.length > 0 && (
                    <View style={{gap: 10, padding: 16}}>
                      <Text style={[s.muted, {color: c.mint}]}>
                        Waiting for {pending.join(', ')} to accept.
                      </Text>
                      <CopyButton label="Copy invite message" context={title} value={invitation(g.title, true)} />
                    </View>
                  )}
                </View>
              );
            })}
          </View>
        );
      })}
    </>
  );
}

const actions = StyleSheet.create({
  row: {borderWidth: 1, borderRadius: layout.radius, borderColor: c.line, backgroundColor: c.panel, overflow: 'hidden'},
  item: {flexDirection: 'row', gap: 6, minHeight: 50, paddingVertical: 6, paddingHorizontal: 4, justifyContent: 'center',
    alignItems: 'center', borderColor: 'transparent', borderRadius: 0},
  label: {...uiEmphasis, fontSize: size.small, color: c.mint, textAlign: 'center', flexShrink: 1},
  divider: {backgroundColor: c.line, alignSelf: 'center'},
});
