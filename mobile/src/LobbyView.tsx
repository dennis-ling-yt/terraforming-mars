import {playerName} from './computers.ts';
import React, {useEffect, useState} from 'react';
import {Text, View} from './Phone';
import {Clipboard, Platform} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {Control, styles as s, c, Button} from './UI';
import {layout} from './design';
import {gameSections} from './friends';
import {gameResult, gameStatus, invitation, pendingPlayers} from './lobby';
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

// The fill of a panel, for what stands on the background picture without the room of one.
const solid = {backgroundColor: c.panel, borderColor: c.line, borderWidth: 1, borderRadius: layout.radius};

function LobbyAction({id, label, icon, busy, press}: {
  id: string; label: string; icon: React.ComponentProps<typeof Ionicons>['name']; busy: boolean; press: () => void;
}) {
  const color = busy ? c.muted : c.mint;
  return (
    <Control accessibilityRole="button" accessibilityLabel={label} testID={id} disabled={busy} onPress={guardNextPress(press)}
      style={[s.row, solid, {gap: 6, paddingHorizontal: 14, flexShrink: 1}]}>
      <Ionicons name={icon} size={21} color={color} />
      <Text style={[s.head, {color, flexShrink: 1}]}>{label}</Text>
    </Control>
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
  const [finished, setFinished] = useState(false);
  const rosters = home.pending ?? [];
  const sections = gameSections(home);
  const instructions = 'Play against a computer, invite a friend, or share ' + home.name + ' to join their game.';
  const empty = !sections.length && !joining;
  return (
    <>
      <View>
        <Text style={s.title}>My games</Text>
        <View style={[s.row, {flexWrap: 'wrap', marginTop: 10}]}>
          <LobbyAction id="lobby.create" label="New game" icon="add-circle-outline" busy={busy} press={create} />
          {join && !joining && <LobbyAction id="lobby.link" label="Join with a link" icon="link-outline" busy={busy} press={join} />}
        </View>
      </View>
      {children}
      {empty && (
        <Control testID="lobby.first" accessibilityRole="button" accessibilityLabel="Start your first game" accessibilityHint={instructions}
          disabled={busy} onPress={guardNextPress(create)} style={[s.panel, s.row]}>
          <View style={{flex: 1, gap: 10}}>
            <View aria-hidden><Ionicons name="planet-outline" size={28} color={c.mint} /></View>
            <Text style={s.head}>Start your first game</Text>
            <Text style={s.muted}>{instructions}</Text>
          </View>
          <Ionicons name="chevron-forward" color={c.mint} size={20} />
        </Control>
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
                style={[s.controlRow, solid, {paddingHorizontal: 17}]} onPress={() => setFinished(!finished)}
              >
                <Text style={[s.label, {flex: 1}]}>{heading}</Text>
                <Ionicons name={finished ? 'chevron-up' : 'chevron-down'} size={18} color={c.mint} />
              </Control>
            ) : (
              <Text accessibilityRole="header" style={[s.label, ready && {color: c.hot}]}>{heading}</Text>
            )}
            {waiting && seats && rosters.map(seats)}
            {(!collapsible || finished) && rows.map(({game: g, generated, name, date, invite, position, title}) => {
              const skipped = g.offline || !g.joined;
              const openGame = guardNextPress(() => open(g));
              const pending = pendingPlayers(g, home.name).map(n => n.slice(1));
              const phase = g.phase === 'end' ? undefined : g.phase?.replaceAll('_', ' ');
              const result = gameResult(g, home.name);

              // The host already reads below who has not accepted yet.
              const repeated = !g.turn && !!g.waits?.length && g.waits.every(({name}) => pending.includes(name));
              const status = result?.text ?? (repeated ? '' : gameStatus(g));
              const info = [!g.waits && g.waiting && !skipped && !g.turn && 'Waiting for ' + playerName(g.waiting), g.generation && 'Generation ' + g.generation,
                !gameStatus(g) && phase, g.fastMode && 'Fast mode'].filter(Boolean).join(' · ');
              const roster = g.names.filter(n => !generated || !n.joined || n.name === home.name)
                .map(n => (n.computer ? playerName(n.name) : n.name) + (n.joined ? '' : ' (invited)')).join(', ');
              const details = (
                <View style={{flex: 1, gap: 4}}>
                  <Text style={s.head}>{name}</Text>
                  {generated && (date || position) ? <Text style={s.muted}>{[date, position].filter(Boolean).join(' · ')}</Text> : null}
                  {!!invite && <Text style={s.muted}>{invite}</Text>}
                  {!!status && <Text style={[s.muted, {color: ready ? c.hot : result?.won ? c.mint : c.white}]}>{status}</Text>}
                  {!!info && <Text style={s.muted}>{info}</Text>}
                  {!!roster && !generated && <Text style={s.muted}>{roster}</Text>}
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
                      label={action} accessibilityLabel={action + ' for ' + (invite || title) + (g.offline ? '' : ' from ' + g.host)}
                      icon={g.offline ? 'refresh' : 'arrow-forward'}
                      onPress={g.offline ? retry : openGame} disabled={busy}
                    />
                  </View>
                );
              }
              return (
                <View key={g.id} style={[solid, ready && {borderColor: c.hot}]}>
                  <Control
                    testID="lobby.open" accessibilityRole="button"
                    accessibilityLabel={['Open ' + title, invite, result && label, status || label, info, roster].filter(Boolean).join(', ')}
                    disabled={busy} onPress={openGame}
                    style={[s.row, {padding: 17}]}
                  >
                    {details}
                    <Ionicons name="chevron-forward" color={ready ? c.hot : c.muted} size={20} />
                  </Control>
                  {pending.length > 0 && (
                    <View style={{gap: 10, padding: 17, paddingTop: 0}}>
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
