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
import Ionicons from '@expo/vector-icons/Ionicons';
import {useFonts} from 'expo-font';
import {SpaceGrotesk_700Bold} from '@expo-google-fonts/space-grotesk/700Bold';
import {listen, register, watchDevice} from './alerts';
import {styles as s, c, Banner, Tool, Button, Field, Toggle} from './UI';
import {recall, remember, request, RequestFailure, type Home, type Table} from './client';
import type {PlayerView} from './game';
import Play from './Play';
import Activity from './Activity';
import {turnKey} from './turnKey';

type Run = (job: () => Promise<void>) => void;
type Screen = 'home' | 'new' | 'settings' | 'game';

async function authenticate(create: boolean, name: string, password: string) {
  try {
    const result = await request<{token: string}>('', create ? '/signup' : '/login', {name, password});
    return result.token;
  } catch (e) {
    if (!(e instanceof RequestFailure)) {
      throw new Error('Could not reach the table server. Check your connection and try again.');
    }
    if (!create && e.status === 401) throw new Error('Check your username and password.');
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
  signIn: (create: boolean, name: string, password: string) => void;
  busy: boolean;
  create: boolean;
  switchMode: () => void;
  clearError: () => void;
}) {
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const passwordInput = useRef<React.ComponentRef<typeof TextInput>>(null);
  const username = name.trim();
  const validName = /^[a-z0-9_]{3,20}$/i.test(username);
  const validPassword = password.length >= 12 && password.length <= 128;
  const ready = validName && validPassword && !busy;
  function submit() {
    if (!ready) return;
    Keyboard.dismiss();
    setVisible(false);
    signIn(create, username.toLowerCase(), password);
  }
  function changeMode() {
    // Clear in the same render as the mode change, before mounting the new password field.
    setPassword('');
    setVisible(false);
    Keyboard.dismiss();
    clearError();
    switchMode();
  }
  return (
    <>
      <Banner title="Mars Table" tag="Terraforming Mars" />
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
            returnKeyType="go"
            onSubmitEditing={submit}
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
      <Text style={s.muted}>
        Local test server. Use a test username and a unique, throwaway password.
      </Text>
      <Button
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
function Lobby({
  home,
  open,
  create,
  busy,
}: {
  home: Home;
  open: (table: Table) => void;
  create: () => void;
  busy: boolean;
}) {
  const games = [...home.games].sort((a, b) => Number(b.turn ?? false) - Number(a.turn ?? false));
  const pending = games.filter((g) => g.turn).length;
  return (
    <>
      <Banner title="My games" tag={pending ? pending + ' awaiting you' : '@' + home.name} />
      <Button label="New game" icon="add-circle-outline" onPress={create} disabled={busy} />
      {!games.length && (
        <View style={s.panel}>
          <Ionicons name="planet-outline" size={28} color={c.mint} />
          <Text style={s.head}>Your first table</Text>
          <Text style={s.muted}>
            Invite a friend by username or have them invite @{home.name}. Invitations will appear here.
          </Text>
        </View>
      )}
      {games.map((g) => (
        <View style={s.panel} key={g.id}>
          <Text style={[s.label, {color: g.turn ? c.hot : c.mint}]}>
            {!g.joined
              ? 'Invitation from @' + g.host
              : g.offline
                ? 'Unavailable'
                : g.phase === 'end'
                  ? 'Finished'
                  : g.turn
                    ? 'Your move'
                    : 'Waiting for players'}
          </Text>
          <Text style={s.head}>{g.title}</Text>
          <Text style={s.muted}>
            {g.generation ? 'Generation ' + g.generation + '  ·  ' : ''}
            {g.names.map((n) => n.name + (n.joined ? '' : ' (invited)')).join(', ')}
          </Text>
          <Button
            label={g.joined ? 'Open game' : 'Accept invitation'}
            soft={!g.turn && g.joined}
            icon="arrow-forward"
            onPress={() => open(g)}
            disabled={busy}
          />
        </View>
      ))}
    </>
  );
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
        label="Create and invite"
        icon="people-outline"
        disabled={busy || !title.trim() || friends.some((n) => !n.trim())}
        onPress={() => onCreate(title, friends, draft)}
      />
    </>
  );
}
function AppContent() {
  const [creatingAccount, setCreatingAccount] = useState(true);
  const [token, setToken] = useState(''),
    [home, setHome] = useState<Home>(),
    [screen, setScreen] = useState<Screen>('home');
  const [game, setGame] = useState<Table>(),
    [view, setView] = useState<PlayerView>();
  const [busy, setBusy] = useState(true),
    [error, setError] = useState(''),
    [pending, setPending] = useState('');
  const [history, setHistory] = useState(false);
  const active = useRef(false);
  const api = <T,>(path: string, body: object = {}) => request<T>(token, path, body);
  async function clear() {
    setCreatingAccount(false);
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
    setView(next);
    setScreen('game');
  };
  const back = () => {
    setScreen('home');
    setGame(undefined);
    setView(undefined);
    setError('');
    run(reload);
  };
  const refresh = () =>
    run(async () => {
      if (screen === 'game' && game) setView(await api<PlayerView>('/view', {id: game.id}));
      else await reload();
    });
  useEffect(() => {
    run(async () => {
      const session = await recall();
      if (!session) return;
      setCreatingAccount(false);
      try {
        setHome(await request<Home>(session, '/home'));
        setToken(session);
      } catch (e) {
        if (e instanceof RequestFailure && e.status === 401) {
          await remember(null);
          setError('Your session expired. Sign in again to continue.');
        } else throw e;
      }
    });
    return listen(setPending);
  }, []);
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
  }, [token, screen, game?.id, view?.requestId, error]);
  useEffect(() => {
    if (Platform.OS !== 'ios' || !token || !home?.enabled || !home.pushAvailable) return;
    return watchDevice(async (device) => {
      await api('/device', {device, refresh: true});
      if (!device) setHome((prev) => prev && {...prev, enabled: false});
    });
  }, [token, home?.enabled, home?.pushAvailable]);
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
      <View style={s.panel}>
        <Text style={s.label}>This device</Text>
        <Toggle
          title="Turn notifications"
          value={home.enabled}
          disabled={busy || !home.pushAvailable || Platform.OS !== 'ios'}
          detail={
            home.pushAvailable && Platform.OS === 'ios'
              ? 'Receive an alert through Apple when a decision is ready.'
              : 'Push delivery is off in this local build.'
          }
          onChange={(enable) =>
            run(async () => {
              const device = enable ? await register() : null;
              if (enable)
                await api('/preferences', {
                  reminder: home.reminder,
                  sleep: home.sleep,
                  zone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
                });
              await api('/device', {device});
              await reload();
            })
          }
        />
      </View>
      <View style={s.panel}>
        <Text style={s.label}>Reminder preferences</Text>
        <Text style={s.text}>Remind me once after</Text>
        <View style={s.row}>
          {[0, 12, 24, 48].map((n) => (
            <Pressable
              key={n}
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
      </View>
      <Button
        soft
        label="Sign out"
        icon="log-out-outline"
        disabled={busy}
        onPress={() =>
          run(async () => {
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
            {busy && <ActivityIndicator color={c.hot} />}
            {screen === 'game' && (
              <Tool label="Game activity" icon="time-outline" onPress={() => setHistory(true)} />
            )}
            {(screen === 'home' || screen === 'game') && (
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
            view={view}
            busy={busy}
            onSubmit={(action) =>
              run(async () => {
                try {
                  setView(
                    await api<PlayerView>('/move', {id: game.id, requestId: view.requestId, action}),
                  );
                } catch (e) {
                  if (!(e instanceof RequestFailure) || e.status !== 409) throw e;
                  const fresh = await api<PlayerView>('/view', {id: game.id});
                  setView(fresh);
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
            {!home ? (
              <Login
                busy={busy}
                create={creatingAccount}
                switchMode={() => setCreatingAccount(!creatingAccount)}
                clearError={() => setError('')}
                signIn={(create, name, password) =>
                  run(async () => {
                    const session = await authenticate(create, name, password);
                    try {
                      const next = await request<Home>(session, '/home');
                      await remember(session);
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
                    await api('/create', {title, friends, draft});
                    setScreen('home');
                    await reload();
                  })
                }
              />
            ) : screen === 'settings' ? (
              settings
            ) : (
              <Lobby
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
