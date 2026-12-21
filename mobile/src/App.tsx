import React, {useState, useRef, useEffect} from 'react';
import {
  AppState,
  View,
  ScrollView,
  Text,
  TextInput,
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Pressable,
  Platform,
} from 'react-native';
import {SafeAreaProvider, SafeAreaView} from 'react-native-safe-area-context';
import {StatusBar} from 'expo-status-bar';
import {uuid} from 'expo';
import * as Store from 'expo-secure-store';
import Ionicons from '@expo/vector-icons/Ionicons';
import {useFonts} from 'expo-font';
import {SpaceGrotesk_700Bold} from '@expo-google-fonts/space-grotesk/700Bold';
import {authorizedDevice, listen, register, watchDevice} from './alerts';
import {styles as s, c, Banner, Tool, Button, Field, Toggle} from './UI';
import {changeAlerts} from './alertRecovery';
import {beta, normalizeInvite, previousAlerts, recall, remember, request, RequestFailure, type Home, type Table} from './client';
import {EXPIRED, restoreSession, type Startup} from './startup';
import type {PlayerView} from './game';
import Play from './Play';
import Activity from './Activity';
import {turnKey} from './turnKey';
import {SessionDrafts, type TurnDraft} from './turnDraft';

type Run = (job: () => Promise<void>) => void;
type Screen = 'home' | 'new' | 'settings' | 'game';

async function authenticate(create: boolean, name: string, password: string, invite: string) {
  try {
    const body = create && beta ? {name, password, invite} : {name, password};
    const result = await request<{token: string}>('', create ? '/signup' : '/login', body);
    return result.token;
  } catch (e) {
    if (!(e instanceof RequestFailure)) {
      throw new Error('Could not reach the table server. Check your connection and try again.');
    }
    if (!create && e.status === 401) throw new Error('Check your username and password.');
    if (create && beta && e.status === 403) {
      throw new Error('That invite word didn’t match. Check the spelling with your friend.');
    }
    if (create && e.status === 409) {
      throw new Error('That username is taken. Choose another or sign in instead.');
    }
    if (e.status === 400)
      throw new Error('Check your username and use a password with 12–128 characters.');
    throw e;
  }
}

function Login({
  signIn,
  busy,
  create,
  switchMode,
  clearError,
}: {
  signIn: (create: boolean, name: string, password: string, invite: string) => void;
  busy: boolean;
  create: boolean;
  switchMode: () => void;
  clearError: () => void;
}) {
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [invite, setInvite] = useState('');
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    // A successful signup followed by an unavailable lobby also switches to sign-in.
    if (!create) {
      setInvite('');
      setPassword('');
      setVisible(false);
    }
  }, [create]);
  const passwordInput = useRef<React.ComponentRef<typeof TextInput>>(null);
  const inviteInput = useRef<React.ComponentRef<typeof TextInput>>(null);
  const needsInvite = beta && create;
  const code = needsInvite ? normalizeInvite(invite) : '';
  const username = name.trim();
  const validName = /^[a-z0-9_]{3,20}$/i.test(username);
  const validPassword = password.length >= 12 && password.length <= 128;
  const ready = validName && validPassword && (!needsInvite || !!code) && !busy;
  function submit() {
    if (!ready) return;
    Keyboard.dismiss();
    setVisible(false);
    signIn(create, username.toLowerCase(), password, code);
  }
  function changeMode() {
    // Clear in the same render as the mode change, before mounting the new password field.
    setPassword('');
    setInvite('');
    setVisible(false);
    Keyboard.dismiss();
    clearError();
    switchMode();
  }
  return (
    <>
      <Banner title="Mars Table" tag={beta ? 'Terraforming Mars beta' : 'Terraforming Mars'} />
      <View style={{gap: 6}}>
        <Text style={s.head}>{create ? 'Create your player account' : 'Welcome back'}</Text>
        <Text style={s.muted}>
          {create ? 'Friends will use your username to invite you.' : 'Sign in to return to your games.'}
        </Text>
      </View>
      <View style={{gap: 6}}>
        <Field
          label="Username"
          value={name}
          onChangeText={(value) => {
            clearError();
            setName(value);
          }}
          editable={!busy}
          placeholder={create ? '3–20 letters, numbers or _' : 'Your username'}
          maxLength={20}
          autoComplete={Platform.OS === 'ios' ? undefined : 'username'}
          textContentType={Platform.OS === 'ios' ? 'username' : undefined}
          spellCheck={false}
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => passwordInput.current?.focus()}
        />
        {!!name && !validName && (
          <Text style={[s.muted, {color: c.hot}]}>Use 3–20 letters (A–Z), numbers or underscores.</Text>
        )}
      </View>
      <View style={{gap: 7}}>
        <Text style={[s.text, {fontWeight: '600'}]}>Password</Text>
        <View style={{justifyContent: 'center'}}>
          <TextInput
            key={create ? 'new-password' : 'current-password'}
            ref={passwordInput}
            testID="auth.password"
            accessibilityLabel="Password"
            value={password}
            editable={!busy}
            onChangeText={(value) => {
              clearError();
              setPassword(value);
            }}
            autoCorrect={false}
            autoCapitalize="none"
            spellCheck={false}
            secureTextEntry={!visible}
            autoComplete={
              Platform.OS === 'ios' ? undefined : create ? 'new-password' : 'current-password'
            }
            textContentType={Platform.OS === 'ios' ? (create ? 'newPassword' : 'password') : undefined}
            passwordRules={
              Platform.OS === 'ios' && create ? 'minlength: 12; maxlength: 128;' : undefined
            }
            placeholder={create ? '12–128 characters' : 'Your password'}
            placeholderTextColor="#91a7b8"
            selectionColor={c.hot}
            maxLength={128}
            returnKeyType={needsInvite ? 'next' : 'go'}
            submitBehavior={needsInvite ? 'submit' : 'blurAndSubmit'}
            onSubmitEditing={() => needsInvite ? inviteInput.current?.focus() : submit()}
            style={[s.field, {paddingRight: 56}]}
          />
          <View style={{position: 'absolute', right: 5}}>
            <Tool
              label={visible ? 'Hide password' : 'Show password'}
              icon={visible ? 'eye-off-outline' : 'eye-outline'}
              onPress={() => setVisible(!visible)}
              disabled={busy}
            />
          </View>
        </View>
        {!!password && !validPassword && (
          <Text style={[s.muted, {color: c.hot}]}>Use at least 12 characters.</Text>
        )}
      </View>
      {needsInvite && (
        <View style={{gap: 7}}>
          <Text style={[s.text, {fontWeight: '600'}]}>Invite word</Text>
          <TextInput
            ref={inviteInput}
            accessibilityLabel="Invite word"
            value={invite}
            onChangeText={(value) => {
              clearError();
              setInvite(value);
            }}
            editable={!busy}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            textContentType="none"
            spellCheck={false}
            placeholder="4 or 5 letters"
            placeholderTextColor="#91a7b8"
            selectionColor={c.hot}
            returnKeyType="go"
            onSubmitEditing={submit}
            style={s.field}
          />
          {!code && !/^[a-zA-Z]{0,3}$/.test(invite.trim()) ? (
            <Text style={[s.muted, {color: c.hot}]} accessibilityLiveRegion="polite">
              Enter one word with 4 or 5 letters.
            </Text>
          ) : (
            <Text style={s.muted}>Use the word your friend shared. Uppercase or lowercase both work.</Text>
          )}
        </View>
      )}
      {!beta && (
        <Text style={s.muted}>
          Local test server. Use a test username and a unique, throwaway password.
        </Text>
      )}
      <Button
        testID="auth.submit"
        label={create ? 'Create account' : 'Sign in'}
        icon="arrow-forward-circle-outline"
        disabled={!ready}
        onPress={submit}
      />
      <Button
        soft
        label={create ? 'Sign in instead' : 'Create a new account'}
        disabled={busy}
        onPress={changeMode}
      />
      {busy && <ActivityIndicator color={c.hot} accessibilityLabel="Checking your account" />}
    </>
  );
}
function lobbyGroup(g: Table) {
  if (g.offline) return 4;
  if (!g.joined) return 1;
  if (g.phase === 'end') return 3;
  return g.turn ? 0 : 2;
}

function Lobby({
  home, open, create, busy, invited, retry,
}: {
  home: Home;
  open: (table: Table) => void;
  create: () => void;
  busy: boolean;
  invited: string[];
  retry: () => void;
}) {
  const games = [...home.games].sort((a, b) => lobbyGroup(a) - lobbyGroup(b));
  const pending = games.filter((g) => lobbyGroup(g) === 0).length;
  return (
    <>
      {games.length ? (
        <View style={s.row}>
          <Text style={[s.title, {flex: 1}]}>My games</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="New game"
            testID="lobby.create"
            disabled={busy}
            onPress={create}
            style={[s.row, {minHeight: 44, gap: 4}]}
          >
            <Ionicons name="add-circle-outline" size={21} color={c.mint} />
            <Text style={[s.head, {color: c.mint}]}>New game</Text>
          </Pressable>
        </View>
      ) : (
        <Banner title="My games" tag={'@' + home.name} />
      )}
      {invited.length > 0 ? (
        <Text accessibilityLiveRegion="polite" style={[s.text, {color: c.mint}]}>
          You can choose your opening now. Ask {invited.join(', ')} to refresh My games to accept.
        </Text>
      ) : (home.pilot || home.beta) && <Text style={s.muted}>Tap Refresh to check for turns and invitations.</Text>}
      {!games.length && (
        <>
          <Button testID="lobby.create" label="New game" icon="add-circle-outline" onPress={create} disabled={busy} />
          <View style={s.panel}>
            <Ionicons name="planet-outline" size={28} color={c.mint} />
            <Text style={s.head}>Your first table</Text>
            <Text style={s.muted}>
              Invite a friend by username or have them invite @{home.name}. Invitations will appear here.
            </Text>
          </View>
        </>
      )}
      {games.map((g) => {
        const ready = lobbyGroup(g) === 0;
        return (
          <View style={[s.panel, ready && {borderColor: c.hot}, !g.joined && {borderColor: c.mint}]} key={g.id}>
            <Text style={[s.label, {color: ready ? c.hot : c.mint}]}>
              {g.offline ? 'Unavailable' : !g.joined ? 'Invitation from @' + g.host :
                g.phase === 'end' ? 'Finished' : ready ?
                  'Your move' + (pending > 1 ? ' · ' + pending + ' awaiting you' : '') : 'Waiting for players'}
            </Text>
            <Text style={s.head}>{g.title}</Text>
            {!g.offline && (
              <Text style={s.muted}>
                {g.generation ? 'Generation ' + g.generation + '  ·  ' : ''}
                {g.names.map((n) => n.name + (n.joined ? '' : ' (invited)')).join(', ')}
              </Text>
            )}
            <Button
              testID={g.offline ? 'lobby.retry' : g.joined ? 'lobby.open' : 'lobby.join'}
              label={g.offline ? 'Retry' : g.joined ? 'Open game' : 'Accept invitation'}
              soft={!ready}
              icon={g.offline ? 'refresh' : 'arrow-forward'}
              onPress={g.offline ? retry : () => open(g)}
              disabled={busy}
            />
          </View>
        );
      })}
    </>
  );
}

// Keep one pending attempt per service and account. When a new matching table
// appears in My games, submitting the same form again is a new invitation.
async function createTable(
  home: Home,
  title: string,
  friends: string[],
  draft: boolean,
  send: (body: object) => Promise<unknown>,
) {
  const body = {title: title.trim(), friends: friends.map((n) => n.trim().toLowerCase()), draft};
  const visible = home.games.filter((g) => g.host === home.name && g.title === body.title &&
    g.names.length === friends.length + 1 && body.friends.every((n, i) => g.names[i + 1].name === n));
  const account = uuid.v5(JSON.stringify([process.env.EXPO_PUBLIC_TABLE_URL, home.name]), uuid.namespace.url);
  const key = 'mars.table.create.v1.' + account;
  const form = uuid.v5(JSON.stringify([body, visible.map((g) => g.id).sort()]), account);
  const web = Platform.OS === 'web';
  const pending = web ? sessionStorage.getItem(key) : await Store.getItemAsync(key);
  const [previous, id] = (pending ?? '').split(':');
  const requestId = previous === form && id ? id : uuid.v4();
  const value = form + ':' + requestId;
  if (web) sessionStorage.setItem(key, value);
  else await Store.setItemAsync(key, value, {keychainAccessible: Store.WHEN_UNLOCKED_THIS_DEVICE_ONLY});
  await send({...body, requestId});
  if (web) sessionStorage.removeItem(key);
  else await Store.deleteItemAsync(key);
}

function Create({
  name,
  busy,
  onCreate,
}: {
  name: string;
  busy: boolean;
  onCreate: (title: string, friends: string[], draft: boolean) => void;
}) {
  const [title, setTitle] = useState(''),
    [friends, setFriends] = useState(['']),
    [draft, setDraft] = useState(false);
  return (
    <>
      <Text style={s.title}>Set the table</Text>
      <Field
        label="Game name"
        placeholder="Sunday crew"
        value={title}
        onChangeText={setTitle}
        maxLength={42}
        autoCapitalize="sentences"
      />
      <View style={s.panel}>
        <Text style={s.label}>Players · {friends.length + 1} of 5</Text>
        <Text style={s.text}>@{name} · Host, first player</Text>
        {friends.map((n, i) => (
          <View key={i} style={[s.row, {alignItems: 'flex-end'}]}>
            <View style={{flex: 1}}>
              <Field
                label={'Friend ' + (i + 1)}
                value={n}
                placeholder="Existing username"
                maxLength={20}
                onChangeText={(v) => setFriends(friends.map((p, j) => (i === j ? v : p)))}
              />
            </View>
            {friends.length > 1 && (
              <Tool
                icon="remove"
                label={'Remove friend ' + (i + 1)}
                onPress={() => setFriends(friends.filter((_, j) => j !== i))}
              />
            )}
          </View>
        ))}
        {friends.length < 4 && (
          <Button
            soft
            label="Add player"
            icon="person-add-outline"
            onPress={() => setFriends([...friends, ''])}
          />
        )}
      </View>
      <View style={s.panel}>
        <Text style={s.label}>Tharsis · Corporate Era</Text>
        <Text style={s.head}>Prelude + Prelude 2</Text>
        <Text style={s.muted}>
          Each player chooses one of two corporations and two of four Preludes. No turn timer.
        </Text>
        <Toggle
          title="Draft projects"
          detail="Pass cards during research after the first generation."
          value={draft}
          onChange={setDraft}
        />
      </View>
      <Button
        testID="table.invite"
        label="Create and invite"
        icon="people-outline"
        disabled={busy || !title.trim() || friends.some((n) => !n.trim())}
        onPress={() => onCreate(title, friends, draft)}
      />
    </>
  );
}
function Reconnect({state, retry}: {state: Exclude<Startup, 'done'>; retry: () => void}) {
  if (state === 'checking') {
    return (
      <View style={[s.row, {justifyContent: 'center', paddingTop: 32}]}>
        <ActivityIndicator color={c.hot} />
        <Text accessibilityLiveRegion="polite" style={s.muted}>Reconnecting to your games…</Text>
      </View>
    );
  }
  const offline = state === 'offline';
  return (
    <>
      <Banner title="Mars Table" tag="Terraforming Mars" />
      <View style={s.panel}>
        <Ionicons name={offline ? 'cloud-offline-outline' : 'lock-closed-outline'} size={30} color={c.hot} />
        <Text accessibilityRole="alert" style={s.head}>
          {offline ? 'Couldn’t load your games' : 'Couldn’t access your saved sign-in'}
        </Text>
        <Text style={s.text}>
          {offline
            ? 'Your sign-in is saved on this device. Check your connection and try again.'
            : 'Unlock your iPhone and try again.'}
        </Text>
      </View>
      <Button label="Try again" icon="refresh-outline" onPress={retry} />
    </>
  );
}

function PilotAlerts({
  home,
  busy,
  onChange,
  onOpen,
}: {
  home: Home;
  busy: boolean;
  onChange: (enabled: boolean) => void;
  onOpen: (table: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const alerts = [...(home.simulatedAlerts ?? [])].sort((a, b) => b.at - a.at);
  const previewCount = 3;
  const date = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
  return (
    <View style={s.panel}>
      <Text style={s.label}>Cloudflare pilot</Text>
      <Toggle
        title="Simulated alerts"
        value={home.enabled}
        disabled={busy}
        detail="Record turns and reminders for your account here. No push notifications are sent."
        onChange={onChange}
      />
      <Text style={[s.label, {marginTop: 6}]}>Recent simulations</Text>
      {!alerts.length && (
        <Text style={s.muted}>
          {home.enabled
            ? 'No alerts yet. Refresh to check for new activity.'
            : 'Turn on simulated alerts to start recording them.'}
        </Text>
      )}
      {(expanded ? alerts : alerts.slice(0, previewCount)).map((alert) => {
        const joined = home.games.some((game) => game.id === alert.table && game.joined);
        const turn = alert.kind === 'turn';
        const kind = turn ? 'Turn alert' : 'Reminder';
        const time = date.format(alert.at);
        return (
          <Pressable
            key={alert.id}
            disabled={!joined || busy}
            accessibilityRole={joined ? 'button' : 'text'}
            accessibilityLabel={joined
              ? `Open ${alert.title} from simulated ${kind.toLowerCase()}, ${time}`
              : `${alert.title}, ${kind}, ${time}, game unavailable`}
            onPress={() => onOpen(alert.table)}
            style={({pressed}) => [
              s.row,
              {paddingTop: 10, borderTopWidth: 1, borderColor: c.line, opacity: pressed ? 0.65 : 1},
            ]}
          >
            <Ionicons
              name={turn ? 'notifications-outline' : 'time-outline'}
              size={20}
              color={turn ? c.hot : c.mint}
            />
            <View style={{flex: 1}}>
              <Text style={s.text} numberOfLines={2}>{alert.title}</Text>
              <Text style={s.muted}>{kind} · {time}</Text>
              {!joined && <Text style={s.muted}>Game unavailable</Text>}
            </View>
            {joined && <Ionicons name="chevron-forward" size={18} color={c.muted} />}
          </Pressable>
        );
      })}
      {alerts.length > previewCount && (
        <Button
          soft
          label={expanded ? 'Show fewer' : `Show all ${alerts.length} simulations`}
          onPress={() => setExpanded(!expanded)}
        />
      )}
    </View>
  );
}

function AppContent() {
  const [startup, setStartup] = useState<Startup>('checking');
  const [creatingAccount, setCreatingAccount] = useState(true);
  const [token, setToken] = useState(''),
    [home, setHome] = useState<Home>(),
    [screen, setScreen] = useState<Screen>('home');
  const [game, setGame] = useState<Table>(),
    [view, setView] = useState<PlayerView>();
  const [busy, setBusy] = useState(true),
    [error, setError] = useState(''),
    [pending, setPending] = useState('');
  const [drafts] = useState(() => new SessionDrafts());
  const [savedTurn, setSavedTurn] = useState<TurnDraft>();
  const [invited, setInvited] = useState<string[]>([]);
  const [history, setHistory] = useState(false);
  const restoreFor = useRef('');
  const active = useRef(false);
  const api = <T,>(path: string, body: object = {}) => request<T>(token, path, body);
  function showView(id: string, next: PlayerView) {
    setSavedTurn(drafts.restore(id, next));
    setView(next);
  }
  async function clear() {
    restoreFor.current = '';
    drafts.clear();
    setSavedTurn(undefined);
    setCreatingAccount(false);
    setInvited([]);
    setHistory(false);
    setToken('');
    setHome(undefined);
    setView(undefined);
    setGame(undefined);
    setScreen('home');
    setPending('');
    await remember(null);
  }
  const run: Run = async (job) => {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    setError('');
    try {
      await job();
    } catch (e) {
      if (e instanceof RequestFailure && e.status === 401 && token) await clear();
      setError(e instanceof Error ? e.message : 'Please try again.');
    } finally {
      active.current = false;
      setBusy(false);
    }
  };
  const reload = async () => {
    setHome(await api<Home>('/home'));
  };
  const open = async (g: Table) => {
    if (!g.joined) await api('/join', {id: g.id});
    const next = await api<PlayerView>('/view', {id: g.id});
    setGame({...g, joined: true});
    showView(g.id, next);
    setInvited([]);
    setScreen('game');
  };
  const back = () => {
    setInvited([]);
    setScreen('home');
    setGame(undefined);
    setView(undefined);
    setError('');
    run(reload);
  };
  const refresh = () =>
    run(async () => {
      if (screen === 'game' && game) showView(game.id, await api<PlayerView>('/view', {id: game.id}));
      else {
        await reload();
        setInvited([]);
      }
    });
  const reconnect = () =>
    run(async () => {
      setStartup('checking');
      const result = await restoreSession({
        read: recall,
        load: async (session) => {
          try {
            return await request<Home>(session, '/home');
          } catch (e) {
            if (e instanceof RequestFailure && e.status === 401) return EXPIRED;
            throw e;
          }
        },
        forget: () => remember(null),
      });
      if (result.state === 'offline' || result.state === 'storage') {
        setStartup(result.state);
        return;
      }
      if (result.state === 'ready') {
        setHome(result.home);
        setToken(result.session);
      } else if (result.state === 'expired') {
        setCreatingAccount(false);
        setError('Your session expired. Sign in again to continue.');
      }
      setStartup('done');
    });
  useEffect(() => {
    reconnect();
  }, []);
  const nativeAlerts = !!home && !home.pilot && (!home.beta || home.pushAvailable);
  const manualRefresh = !!(home?.pilot || home?.beta);
  useEffect(() => {
    if (nativeAlerts) return listen(setPending);
  }, [nativeAlerts]);
  useEffect(() => {
    if (startup !== 'offline' && startup !== 'storage') return;
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') reconnect();
    });
    return () => listener.remove();
  }, [startup]);
  useEffect(() => {
    if (!pending || !home || busy) return;
    setPending('');
    run(async () => {
      const latest = await api<Home>('/home');
      setHome(latest);
      const table = latest.games.find((g) => g.id === pending && g.joined);
      if (table) await open(table);
      else throw new Error('This alert is no longer available for this account.');
    });
  }, [pending, home, busy]);
  useEffect(() => {
    if (!token || screen === 'new') return;
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    if (manualRefresh) return () => listener.remove();
    const timer = setInterval(() => {
      if (
        AppState.currentState === 'active' &&
        !error &&
        (screen === 'home' || (screen === 'game' && (!view?.waitingFor || view.waitingFor.optional)))
      )
        refresh();
    }, 15000);
    return () => {
      listener.remove();
      clearInterval(timer);
    };
  }, [token, screen, game?.id, view?.requestId, error, manualRefresh]);
  useEffect(() => {
    if (!nativeAlerts || Platform.OS !== 'ios' || !token || !home?.pushAvailable) return;
    if (!home.enabled) {
      if (restoreFor.current !== home.name) return;
      let current = true;
      const isCurrent = () => current && restoreFor.current === home.name;
      let running = false;
      const recover = async () => {
        if (running || !isCurrent()) return;
        running = true;
        try {
          const restored = await previousAlerts.restore(home, authorizedDevice,
            async device => { await api('/device', {device}); }, isCurrent);
          if (restored && isCurrent()) setHome(prev => prev && {...prev, enabled: true});
        } catch {
          // Leave gameplay available and try again on the next foreground event.
        } finally {
          running = false;
        }
      };
      void recover();
      const listener = AppState.addEventListener('change', state => {
        if (state === 'active') void recover();
      });
      return () => {
        current = false;
        listener.remove();
      };
    }
    restoreFor.current = '';
    void previousAlerts.remember(home.name);
    let current = true;
    const stop = watchDevice(async (device) => {
      await api('/device', {device, refresh: true});
      if (!device && current) {
        void previousAlerts.remember(null);
        setHome((prev) => prev && {...prev, enabled: false});
      }
    });
    return () => {
      current = false;
      stop();
    };
  }, [nativeAlerts, token, home?.enabled, home?.pushAvailable, home?.name]);
  const setAlerts = (enable: boolean) => run(async () => {
    if (!home) return;
    restoreFor.current = '';
    await changeAlerts(home, enable, register, api, previousAlerts.remember);
    await reload();
  });
  const preferences = (reminder: number, sleep: boolean) =>
    run(async () => {
      await api('/preferences', {
        reminder,
        sleep,
        zone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
      });
      await reload();
    });
  const settings = home && (
    <>
      <Text style={s.title}>Settings</Text>
      <View style={s.panel}>
        <Text style={s.label}>Account</Text>
        <Text style={s.head}>@{home.name}</Text>
        <Text style={s.muted}>Share your username without the @ so friends can invite you.</Text>
      </View>
      {home.pilot ? (
        <PilotAlerts
          home={home}
          busy={busy}
          onOpen={setPending}
          onChange={(enabled) =>
            run(async () => {
              await api('/simulation', {
                enabled,
                zone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
              });
              await reload();
            })
          }
        />
      ) : (
        <View style={s.panel}>
          <Text style={s.label}>This device</Text>
          <Toggle
            title="Turn notifications"
            value={home.enabled}
            disabled={busy || !home.pushAvailable || Platform.OS !== 'ios'}
            detail={
              home.pushAvailable && Platform.OS === 'ios'
                ? 'Receive an alert through Apple when a decision is ready.'
                : home.beta
                  ? 'Apple notifications aren’t available in this beta yet.'
                  : 'Push delivery is off in this local build.'
            }
            onChange={setAlerts}
          />
        </View>
      )}
      {(!home.beta || home.pushAvailable) && <View style={s.panel}>
        <Text style={s.label}>Reminder preferences</Text>
        <Text style={s.text}>{home.pilot ? 'Simulate one reminder after' : 'Remind me once after'}</Text>
        <View style={s.row}>
          {[0, 12, 24, 48].map((n) => (
            <Pressable
              key={n}
              testID={`reminder.${n}`}
              accessibilityRole="radio"
              aria-checked={home.reminder === n}
              onPress={() => preferences(n, home.sleep)}
              disabled={busy}
              style={[s.icon, {flex: 1, backgroundColor: home.reminder === n ? c.mint : c.line}]}
            >
              <Text style={{fontWeight: '600', color: home.reminder === n ? c.bg : c.white}}>
                {n ? n + 'h' : 'Off'}
              </Text>
            </Pressable>
          ))}
        </View>
        <Toggle
          value={home.sleep}
          disabled={busy}
          title="Quiet hours"
          detail="Pause alerts from 10 pm to 8 am in your local time zone."
          onChange={(v) => preferences(home.reminder, v)}
        />
        {home.games
          .filter((g) => g.joined)
          .map((g) => (
            <Toggle
              key={g.id}
              value={g.muted}
              title={'Mute ' + g.title}
              detail="Skip alerts for this table."
              disabled={busy}
              onChange={(muted) =>
                run(async () => {
                  await api('/mute', {id: g.id, muted});
                  await reload();
                })
              }
            />
          ))}
      </View>}
      <Button
        soft
        label="Sign out"
        icon="log-out-outline"
        disabled={busy}
        onPress={() =>
          run(async () => {
            restoreFor.current = '';
            await previousAlerts.remember(null);
            await api('/logout');
            await clear();
          })
        }
      />
    </>
  );
  const title =
    screen === 'game'
      ? game?.title
      : screen === 'settings'
        ? 'Preferences'
        : screen === 'new'
          ? 'New game'
          : 'Mars Table';
  return (
    <SafeAreaView style={s.page}>
      <StatusBar style="light" />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={s.wrap}>
        {home && (
          <View style={[s.row, {paddingHorizontal: 16, paddingVertical: 10}]}>
            {screen === 'home' ? (
              <Ionicons name="planet" color={c.hot} size={27} />
            ) : (
              <Tool label="Back to games" icon="chevron-back" onPress={back} disabled={busy} />
            )}
            <Text style={[s.head, {flex: 1}]} numberOfLines={1}>
              {title}
            </Text>
            {manualRefresh && screen === 'home' && <Text style={s.label}>{home.beta ? 'Beta' : 'Pilot'}</Text>}
            {busy && <ActivityIndicator color={c.hot} />}
            {screen === 'game' && (
              <Tool label="Game activity" icon="time-outline" onPress={() => setHistory(true)} />
            )}
            {(screen === 'home' || screen === 'game' || (manualRefresh && screen === 'settings')) && (
              <Tool label="Refresh" icon="refresh-outline" onPress={refresh} disabled={busy} />
            )}
            {screen === 'home' && (
              <Tool
                label="Settings"
                icon="settings-outline"
                onPress={() => setScreen('settings')}
                disabled={busy}
              />
            )}
          </View>
        )}
        {manualRefresh && screen === 'game' && view && view.game.phase !== 'end' &&
          (!view.waitingFor || view.waitingFor.optional) && (
            <Text style={[s.muted, {paddingHorizontal: 16}]}>Tap Refresh to check for your turn.</Text>
          )}
        {history && game && view && (
          <Activity
            token={token}
            id={game.id}
            generation={view.game.generation}
            onClose={() => setHistory(false)}
          />
        )}
        {!!error && (
          <Pressable accessibilityRole="alert" style={s.error} onPress={() => setError('')}>
            <Text style={[s.text, {flex: 1}]}>{error}</Text>
            <Ionicons name="close" color={c.white} size={19} />
          </Pressable>
        )}
        {screen === 'game' && game && view ? (
          <Play
            key={game.id + ':' + turnKey(view)}
            onActivity={() => setHistory(true)}
            initial={savedTurn}
            save={(value) => drafts.save(game.id, view, value)}
            view={view}
            busy={busy}
            onSubmit={(action) =>
              run(async () => {
                try {
                  showView(
                    game.id,
                    await api<PlayerView>('/move', {id: game.id, requestId: view.requestId, action}),
                  );
                } catch (e) {
                  if (!(e instanceof RequestFailure) || e.status !== 409) throw e;
                  const fresh = await api<PlayerView>('/view', {id: game.id});
                  showView(game.id, fresh);
                  setError(
                    view.waitingFor?.type === 'initialCards' && turnKey(fresh) === turnKey(view)
                      ? 'Your selections are still here. Review and confirm again.'
                      : 'This turn changed. The latest game is now open.',
                  );
                }
              })
            }
          />
        ) : (
          <ScrollView
            key={screen + (home?.name || '')}
            contentContainerStyle={s.content}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
          >
            {startup !== 'done' ? (
              <Reconnect state={startup} retry={reconnect} />
            ) : !home ? (
              <Login
                busy={busy}
                create={creatingAccount}
                switchMode={() => setCreatingAccount(!creatingAccount)}
                clearError={() => setError('')}
                signIn={(create, name, password, invite) =>
                  run(async () => {
                    const session = await authenticate(create, name, password, invite);
                    try {
                      const next = await request<Home>(session, '/home');
                      await remember(session);
                      restoreFor.current = create ? '' : next.name;
                      setToken(session);
                      setHome(next);
                    } catch {
                      setCreatingAccount(false);
                      throw new Error(
                        create
                          ? 'Account created. Sign in to load your games.'
                          : 'Could not load your games. Sign in again.',
                      );
                    }
                  })
                }
              />
            ) : screen === 'new' ? (
              <Create
                name={home.name}
                busy={busy}
                onCreate={(title, friends, draft) =>
                  run(async () => {
                    await createTable(home, title, friends, draft, (body) => api('/create', body));
                    setInvited(friends.map((name) => '@' + name.trim().toLowerCase()));
                    setScreen('home');
                    await reload();
                  })
                }
              />
            ) : screen === 'settings' ? (
              settings
            ) : (
              <Lobby
                invited={invited}
                retry={refresh}
                home={home}
                busy={busy}
                create={() => setScreen('new')}
                open={(g) => run(() => open(g))}
              />
            )}
          </ScrollView>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
export default function App() {
  const [loaded, error] = useFonts({SpaceBold: SpaceGrotesk_700Bold, ...Ionicons.font});
  if (!loaded && !error)
    return (
      <View style={[s.page, {justifyContent: 'center'}]}>
        <ActivityIndicator color={c.hot} />
      </View>
    );
  return (
    <SafeAreaProvider>
      <AppContent />
    </SafeAreaProvider>
  );
}
