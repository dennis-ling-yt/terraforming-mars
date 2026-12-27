import React, {useEffect, useState} from 'react';
import {Clipboard, Platform, Text, View} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {Control, styles as s, c, Banner, Button} from './UI';
import {layout} from './design';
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
  home, open, create, busy, retry, children, seats, invitation: joining,
}: {
  home: Home;
  open: (table: Table) => void;
  create: () => void;
  busy: boolean;
  retry: () => void;
  children?: React.ReactNode;
  seats?: (game: PendingGame) => React.ReactNode;
  invitation?:boolean;
}) {
  const [finished, setFinished] = useState(false);
  const rosters = home.pending ?? [];
  const sections = lobbySections(home.games, rosters.length);
  const empty = !sections.length && !joining;
  return (
    <>
      {!empty ? (
        <View style={[s.row, {flexWrap: 'wrap'}]}>
          <Text style={[s.title, {flexGrow: 1}]}>My games</Text>
          <Control
            accessibilityRole="button"
            accessibilityLabel="New game"
            testID="lobby.create"
            disabled={busy}
            onPress={create}
            style={[s.controlRow, {gap: 4, flexShrink: 1}]}
          >
            <Ionicons name="add-circle-outline" size={21} color={c.mint} />
            <Text style={[s.head, {color: c.mint, flexShrink: 1}]}>New game</Text>
          </Control>
        </View>
      ) : (
        <Banner title="My games" tag={home.name} />
      )}
      {children}
      {empty && (
        <>
          <Button testID="lobby.create" label="New game" icon="add-circle-outline" onPress={create} disabled={busy} />
          <View style={s.panel}>
            <View aria-hidden><Ionicons name="planet-outline" size={28} color={c.mint} /></View>
            <Text style={s.head}>Your first game</Text>
            <Text style={s.muted}>
              Play against a computer, invite a friend, or share {home.name} to join their game.
            </Text>
          </View>
        </>
      )}
      {sections.map(({label, rows}) => {
        const collapsible = label === 'Finished';
        const ready = label === 'Your move';
        const waiting = label === 'Waiting for players';
        const heading = label + ' · ' + (rows.length + (waiting ? rosters.length : 0));
        return (
          <View key={label} style={{gap: 9}}>
            {collapsible ? (
              <Control
                testID="lobby.finished" accessibilityLabel={heading} accessibilityRole="button" accessibilityState={{expanded: finished}}
                style={s.controlRow} onPress={() => setFinished(!finished)}
              >
                <Text style={[s.label, {flex: 1}]}>{heading}</Text>
                <Ionicons name={finished ? 'chevron-up' : 'chevron-down'} size={18} color={c.mint} />
              </Control>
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
                  <Control
                    testID="lobby.open" accessibilityRole="button"
                    accessibilityLabel={['Open ' + title, label, info, roster].filter(Boolean).join(', ')}
                    disabled={busy} onPress={openGame}
                    style={[s.controlRow, {padding: 16}, ready && {borderColor: c.hot, borderWidth: 1, borderRadius: layout.radius}]}
                  >
                    {details}
                    <Ionicons name="chevron-forward" color={ready ? c.hot : c.muted} size={20} />
                  </Control>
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
