import React, {useEffect, useRef, useState} from 'react';
import {Text, View, useGap} from './Phone';
import * as Native from 'react-native';
import {Platform} from 'react-native';
import {uuid} from 'expo';
import * as Store from 'expo-secure-store';
import Ionicons from '@expo/vector-icons/Ionicons';
import {endpoint, RequestFailure, type Home, type PendingGame} from './client';
import {Control, Button, c, Field, styles as s, Tool} from './UI';
import {localDate} from './localDate.ts';
import {friendFields, hasPendingInvitation} from './lobby';
import {canRetryCreation, frequentFriends, savedFriends} from './friends';
import type {Difficulty} from './computers';

type Api = <T>(path: string, body?: object) => Promise<T>;
type Run = (job: () => Promise<void>) => Promise<void>;
export type Setup = {friends: string[]; computers: Difficulty[]; open: number; draft: boolean | 'stack'; showVP: 'all' | 'yours'; fastMode?: true};
type Attempt = Setup & {title: string; requestId: string; automatic?: boolean};
type Props = {home: Home; busy: boolean; run: Run; api: Api; reload: () => Promise<void>};

const browser = new Map<string, string>();
export function clearBrowserFriends() {
  browser.clear();
}

function confirm(title: string, detail: string, action: string, accept: () => void) {
  if (Platform.OS === 'web') {
    if (window.confirm(title + ' ' + detail)) accept();
    return;
  }
  Native.Alert.alert(title, detail, [
    {text: 'Cancel', style: 'cancel'},
    {text: action, style: 'destructive', onPress: accept},
  ]);
}

function privateStore(name: string, purpose: string) {
  const account = uuid.v5(JSON.stringify([process.env.EXPO_PUBLIC_TABLE_URL, name]), uuid.namespace.url);
  const key = 'mars.table.' + purpose + '.' + account;
  const web = Platform.OS === 'web';
  if (web && purpose === 'create.v1') {
    return {
      account,
      read: async () => sessionStorage.getItem(key),
      write: async (value?: string) => value ? sessionStorage.setItem(key, value) : sessionStorage.removeItem(key),
    };
  }
  return {
    account,
    read: async () => (web ? (browser.get(key) ?? null) : Store.getItemAsync(key)),
    write: async (value?: string) => {
      if (web) {
        if (value) browser.set(key, value);
        else browser.delete(key);
      } else if (value)
        await Store.setItemAsync(key, value, {keychainAccessible: Store.WHEN_UNLOCKED_THIS_DEVICE_ONLY});
      else await Store.deleteItemAsync(key);
    },
  };
}

type Status = {id?: string; state?: 'cancelled' | 'open' | 'frozen' | 'published' | 'unavailable' | 'unpublished'};
type Intent = {body: Attempt; fingerprint: string; matches: string[]};

// In front of a stored request that has Fast mode. An app without the mode shows such a record as an old one and never sends it.
const fastRecord = 'fast';

export function useCreation({
  home,
  busy,
  run,
  api,
  done,
  update,
  selected,
}: {
  home: Home;
  busy: boolean;
  run: Run;
  api: Api;
  done: () => Promise<void>;
  update: (next: Home) => void;
  selected: string[];
}) {
  const store = privateStore(home.name, 'create.v1');
  const [attempt, setAttempt] = useState<Intent | 'legacy' | null>();
  const [failed, setFailed] = useState(false);
  const [resolved, setResolved] = useState('');
  const hosted = !!(home.beta || home.pilot);
  const pending = attempt && attempt !== 'legacy' ? attempt.body : undefined;

  // Keep the source of a picked seat through refreshes until the user removes it.
  const verified = useRef<string[]>([]);
  useEffect(() => {
    const current = frequentFriends(home.games, home.name);
    verified.current = selected.filter(name => verified.current.includes(name) || current.includes(name));
  }, [home.games, home.name, selected]);
  async function readHome() {
    const latest = await api<Home>('/home');
    if (latest.name !== home.name) throw Error('Sign in again.');
    update(latest);
    return latest;
  }
  async function read() {
    setFailed(false);
    try {
      const stored = await store.read();
      const raw = stored?.startsWith(fastRecord) ? stored.slice(fastRecord.length) : stored;
      if (!raw) return setAttempt(null);
      if (!raw.startsWith('{')) return setAttempt('legacy');
      const saved: Intent = JSON.parse(raw);
      if (!saved.body || saved.fingerprint !== uuid.v5(JSON.stringify([saved.body, saved.matches]), store.account)) {
        return setAttempt('legacy');
      }
      setAttempt(saved);
      if (!hosted || !home.automaticTitles) return;
      const result = await api<Status>('/create-status', {requestId: saved.body.requestId});
      if (result.state === 'unavailable') throw Error('Open seats are unavailable. Check again later.');
      if (result.id || result.state === 'cancelled') {
        const latest = await readHome();
        const game = latest.games.find(g => g.id === result.id);
        if (result.id && !game && !latest.pending?.some(g => g.id === result.id)) {
          throw Error('Could not verify the previous game.');
        }
        const name = game && hasPendingInvitation(game) ? game.title : 'The game';
        setResolved(result.id ? name + ' is in My games.' : 'The previous game was cancelled.');
        await store.write();
        setAttempt(null);
      }
    } catch (error) {
      setFailed(true);
      throw error;
    }
  }

  // The refresh that opened setup can still hold the foreground guard.
  useEffect(() => {
    if (!busy && attempt === undefined && !failed) void run(read);
  }, [busy]);
  async function send(intent: Intent, first: boolean) {
    const {body} = intent;
    if (first) {
      const raw = JSON.stringify(intent);
      if (raw.length >= 1800) throw Error('Too many matching games to verify this request.');
      await store.write((body.fastMode ? fastRecord : '') + raw);
      setAttempt(intent);
    } else if (body.fastMode && !(await readHome()).supportsFastMode) {
      throw Error('Fast mode is unavailable. Check again later.');
    }
    let result: Status;
    try {
      result = await api<Status>(body.open ? '/open' : '/create', body);
      if (!result?.id && result?.state !== 'cancelled') throw Error('Could not confirm the game.');
    } catch (error) {
      if (first && error instanceof RequestFailure && error.status === 400) {
        await store.write();
        setAttempt(null);
      }
      throw error;
    }
    await store.write();
    setAttempt(null);
    if (result.state === 'cancelled') return setResolved('The previous game was cancelled.');
    await done();
  }
  function submit(form: Setup) {
    if (attempt !== null) return;
    return run(async () => {
      const latest = await readHome();
      if ((form.open && !latest.supportsLinks) || (form.computers.length && !latest.supportsComputers)) {
        throw Error('These seats are unavailable. Review the players.');
      }
      if (form.draft === 'stack' && !latest.supportsStackRanking) {
        throw Error('Stack Ranking is unavailable. Refresh and try again.');
      }
      if (form.fastMode && !latest.supportsFastMode) throw Error('Fast mode is unavailable. Review the options.');
      const fresh = frequentFriends(latest.games, home.name);
      const lost = verified.current.filter(name => !fresh.includes(name));
      if (lost.length) {
        throw Error('The player list changed. Remove and reselect ' + lost.join(', ') + ' before creating.');
      }
      let title: string;
      do title = 'Mars ' + uuid.v4().slice(0, 6).toUpperCase();
      while (latest.games.some(game => game.title === title));
      const body = {...form, title, requestId: uuid.v4(), automatic: latest.automaticTitles || undefined};
      const matches: string[] = [];
      const fingerprint = uuid.v5(JSON.stringify([body, matches]), store.account);
      await send({body, matches, fingerprint}, true);
    });
  }
  const computers = pending?.computers?.length ?? 0;
  const recovery = (
    <>
      {!!resolved && <Text style={s.muted}>{resolved}</Text>}
      {failed && <Button label="Retry checking previous game" onPress={() => run(read)} />}
      {!!attempt && (
        <View style={s.panel}>
          <Text style={s.head}>Previous game unconfirmed</Text>
          {pending && (
            <Text style={s.text}>
              {[...pending.friends, computers > 0 && computers + (computers === 1 ? ' computer' : ' computers'), pending.open + ' open', pending.fastMode && 'Fast mode'].filter(Boolean).join(' · ')}
            </Text>
          )}
          <Text style={s.muted}>Check My games before creating another.</Text>
          {attempt !== 'legacy' && canRetryCreation(pending, hosted) && (!pending?.open || home.supportsLinks) && (
            <Button label="Retry original game" onPress={() => run(() => send(attempt, false))} />
          )}
          <Button
            soft
            label="Discard attempt"
            onPress={() =>
              confirm('Discard attempt?', 'The game and invitations may already exist.', 'Discard', () =>
                run(async () => {
                  await store.write();
                  setAttempt(null);
                  setFailed(false);
                })
              )
            }
          />
        </View>
      )}
    </>
  );
  return {submit, recovery, blocked: attempt !== null};
}

export function FriendChoices({
  home,
  busy,
  run,
  selected,
  all,
  toggle,
  full,
}: Pick<Props, 'home' | 'busy' | 'run'> & {
  selected?: string[];
  all?: boolean;
  toggle?: (name: string) => void;
  full?: boolean;
}) {
  const addRow = useGap(s.row);
  const [names, setNames] = useState<string[]>();
  const [error, setError] = useState(false);
  const [typed, setTyped] = useState('');
  const [editing, setEditing] = useState(!toggle);
  const store = privateStore(home.name, 'friends.v1');
  async function load() {
    setError(false);
    try {
      setNames(savedFriends(await store.read(), home.name));
    } catch {
      setError(true);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  function save(name: string, remove = false) {
    if (!names || busy) return;
    const next = remove ? names.filter(n => n !== name) : [...names, name];
    run(async () => {
      const value = JSON.stringify(next);
      savedFriends(value, home.name);
      await store.write(value);
      setNames(next);
    });
  }
  const recent = React.useMemo(() => frequentFriends(home.games, home.name), [home.games, home.name]);
  const saved = React.useMemo(
    () => frequentFriends(home.games, home.name, names ?? []),
    [home.games, home.name, names]
  );
  const shown = new Set([...(selected ?? []), ...(all ? saved : saved.slice(0, 3))]);
  const [{name, issue}] = friendFields([typed], home.name);
  return (
    <>
      {toggle ? (
        <>
          <View style={[s.row, {flexWrap: 'wrap'}]}>
            {Array.from(shown).map(n => {
              const picked = selected?.includes(n);
              return (
                <Control
                  key={n}
                  accessibilityRole="checkbox"
                  accessibilityState={{checked: picked}}
                  disabled={busy || (full && !picked)}
                  onPress={() => toggle(n)}
                  style={[s.row, {maxWidth: '100%', paddingHorizontal: 10, gap: 5}]}
                >
                  <Ionicons
                    name={picked ? 'checkmark-circle' : 'add-circle-outline'}
                    size={18}
                    color={picked ? c.mint : c.white}
                  />
                  <Text style={[s.text, {flexShrink: 1}]}>{n}</Text>
                </Control>
              );
            })}
          </View>
          {all && names && saved.length <= 3 && <Text style={s.muted}>{saved.length ? 'All saved friends shown.' : 'No saved friends yet.'}</Text>}
          {!!selected?.length && <Text style={s.muted}>Players · You, {selected.join(', ')}</Text>}
          {selected?.some(n => !recent.includes(n)) && (
            <Text style={s.muted}>New usernames are checked when creating the game.</Text>
          )}
          {!full && (
            <Control style={addRow} accessibilityRole="button" accessibilityLabel="Add by username"
              accessibilityState={{expanded: editing}} onPress={() => setEditing(!editing)}>
              <Ionicons name={editing ? 'chevron-up' : 'person-add-outline'} size={20} color={c.mint} />
              <Text style={[s.text, {color: c.mint, flex: 1}]}>Add by username</Text>
            </Control>
          )}
        </>
      ) : (
        <Text style={s.muted}>
          Private to this account on this {Platform.OS === 'web' ? 'browser tab' : 'phone'}. Saving a name sends no
          invitation.
        </Text>
      )}
      {error && <Button label="Retry loading friends" onPress={load} />}
      {editing && !full && (
        <>
          <Field label="Username" value={typed} editable={!busy} onChangeText={setTyped} />
          {!!typed && !!issue && <Text style={s.muted}>{issue}</Text>}
          {toggle && (
            <Button
              label={selected?.includes(name) ? 'Added' : 'Add to game'}
              disabled={busy || !!issue || selected?.includes(name)}
              onPress={() => {
                toggle(name);
                setEditing(false);
              }}
            />
          )}
          <Button
            soft={!!toggle}
            label={names?.includes(name) ? 'Saved' : 'Save friend'}
            disabled={busy || !names || !!issue || names.includes(name)}
            onPress={() => save(name)}
          />
        </>
      )}
      {!toggle && names && (
        <>
          {[
            {label: 'Friends', list: saved},
            {label: 'Played together', list: recent.filter(n => !saved.includes(n))},
          ].map(
            ({label, list}) =>
              !!list.length && (
                <View key={label} style={s.panel}>
                  <Text style={s.label}>{label}</Text>
                  {list.map(n => (
                    <View key={n} style={s.row}>
                      <Text style={[s.text, {flex: 1}]}>{n}</Text>
                      {names.includes(n) ? (
                        <Tool
                          label={'Remove ' + n}
                          icon="remove-circle-outline"
                          disabled={busy}
                          onPress={() =>
                            confirm('Remove ' + n + '?', 'Games and invitations stay as they are.', 'Remove', () =>
                              save(n, true)
                            )
                          }
                        />
                      ) : (
                        <Tool label={'Save ' + n} icon="person-add-outline" disabled={busy} onPress={() => save(n)} />
                      )}
                    </View>
                  ))}
                </View>
              )
          )}
        </>
      )}
    </>
  );
}

export function usePublishedLinks(home?: Home) {
  const prior = useRef<Home | undefined>(undefined);
  useEffect(() => {
    const previous = prior.current;
    prior.current = home;
    if (!home || previous?.name !== home.name) return;
    for (const game of previous.pending ?? []) {
      if (game.host && home.games.some(table => table.id === game.id && !table.offline)) {
        // Publication already invalidated the link. Cleanup must not interrupt play.
        void privateStore(home.name, 'link.' + game.id).write().catch(() => {});
      }
    }
  }, [home]);
}

export function OpenGame({game, home, busy, run, api, reload}: Props & {game: PendingGame}) {
  const {id, host, frozen, open} = game;
  const [manage, setManage] = useState(false);
  const store = privateStore(home.name, 'link.' + id);
  const [missing, setMissing] = useState(false);
  const active = !!game.expires && game.expires > Date.now();
  const needsReplacement = missing || (!!game.expires && !active);
  function change(path: string) {
    run(async () => {
      await api(path, {id});
      await store.write();
      await reload();
    });
  }
  function share(replace = false) {
    run(async () => {
      let link: string;
      const latest = await api<Home>('/home');
      const current = latest.pending?.find(p => p.id === id && p.host && !p.frozen);
      if (
        !current ||
        current.expires !== game.expires ||
        (!replace && current.expires && current.expires <= Date.now())
      ) {
        await reload();
        throw Error('The link changed. Check open seats before sharing.');
      }
      if (current.expires && !replace) {
        const saved = JSON.parse((await store.read()) ?? 'null');
        if (saved?.expires !== game.expires) {
          setMissing(true);
          return;
        }
        link = saved.link;
      } else {
        const result = await api<{link: string; expires: number}>('/link', {id, expectedExpires: current.expires ?? null});
        await store.write(JSON.stringify(result));
        setMissing(false);
        link = result.link;
        await reload();
      }
      if (!/^[0-9a-f]{64}$/.test(link)) throw Error('Replace this link to share it.');
      const message = endpoint + '/join#' + link;
      if (Platform.OS === 'web') await navigator.clipboard.writeText(message);
      else await Native.Share.share({message});
    });
  }
  if (game.unavailable)
    return (
      <View style={s.panel}>
        <Text style={s.head}>Open seats are temporarily unavailable</Text>
        <Text style={s.muted}>Your seat is saved.</Text>
        <Button soft disabled={busy} label="Retry" onPress={() => run(reload)} />
      </View>
    );
  const names = game.names?.join(', ');
  return (
    <View style={s.panel}>
      <View style={s.row}>
        <Text style={[s.head, {flex: 1}]}>
          {names ? names + ' + ' : ''}
          {frozen ? 'Starting game' : open + ' open ' + (open === 1 ? 'seat' : 'seats')}
        </Text>
        {!frozen && (
          <Tool
            label="Manage open seats"
            icon="ellipsis-horizontal"
            disabled={busy}
            onPress={() => setManage(!manage)}
          />
        )}
      </View>
      <Text style={s.muted}>
        {localDate(game.createdAt, true)} · {game.count} players
        {host && game.draft === 'stack' && ' · Stack Ranking'}
        {host && typeof game.draft === 'boolean' && (game.draft ? ' · Draft on' : ' · Draft off')}
        {game.fastMode && ' · Fast mode'}
      </Text>
      {frozen ? (
        <Button label="Finish starting game" disabled={busy} onPress={() => change('/finish-open')} />
      ) : host ? (
        <>
          <View style={s.row}>
            <Ionicons name="link-outline" size={20} color={c.mint} />
            <Text style={[s.head, {flex: 1}]}>
              {open === 1 ? 'Link for the last seat' : open === 2 ? 'One link for both seats' : 'One link for all open seats'}
            </Text>
          </View>
          <Text style={s.muted}>
            The first players to join get the open seats, even if the link is forwarded. Links expire after 24 hours.
          </Text>
          <Button
            icon="share-outline"
            label={needsReplacement ? 'Replace link' : Platform.OS === 'web' ? 'Copy link' : 'Share link'}
            disabled={busy}
            onPress={() => share(needsReplacement)}
          />
          {manage && active && (
            <>
              <Button soft label="Replace link" disabled={busy} onPress={() => share(true)} />
              <Button soft label="Revoke link" disabled={busy} onPress={() => change('/revoke')} />
            </>
          )}
        </>
      ) : (
        <Text style={s.muted}>Your seat is reserved.</Text>
      )}
      {manage && !frozen && (
        <Button
          soft
          label={host ? 'Cancel game' : 'Leave game'}
          disabled={busy}
          onPress={() =>
            confirm(
              host ? 'Cancel this game?' : 'Give up this seat?',
              'This cannot be undone.',
              host ? 'Cancel game' : 'Leave',
              () => change(host ? '/cancel-open' : '/leave-open')
            )
          }
        />
      )}
    </View>
  );
}
