import {computerNames, difficulties, type Difficulty} from './computers';
import React, {useState, useRef, useEffect, useLayoutEffect, useReducer} from 'react';
import {
  AppState,
  View,
  ScrollView,
  Text,
  TextInput,
  AccessibilityInfo,
  ActivityIndicator,
  Modal,
  StyleSheet,
  Keyboard,
  Linking,
  KeyboardAvoidingView,
  useWindowDimensions,
  Pressable,
  Platform,
} from 'react-native';
import {SafeAreaProvider, SafeAreaView} from 'react-native-safe-area-context';
import {StatusBar} from 'expo-status-bar';
import {uuid} from 'expo';
import * as Store from 'expo-secure-store';
import Ionicons from '@expo/vector-icons/Ionicons';
import {useFonts} from 'expo-font';
import {boardArt} from './boardArt';
import {authorizedDevice, listen, register, watchDevice} from './alerts';
import {styles as s, c, Backdrop, Banner, Tool, Button, Field, Toggle} from './UI';
import {useAlertOffer} from './alertOffer';
import {changeAlerts} from './alertRecovery';
import {beta, moveNeedsRefresh, normalizeInvite, previousAlerts, recall, remember, request, RequestFailure, type Home, type Table} from './client';
import {EXPIRED, restoreSession, type Startup} from './startup';
import type {PlayerView} from './game';
import Play from './Play';
import {previewRecovery} from './moveFlow';
import Activity from './Activity';
import {attemptedMove, friendFields, moveUpdate, passwordHint, usernameHint, usernameState} from './lobby';
import {Lobby, CopyButton} from './LobbyView';
import {decisionKey, SessionDrafts, type TurnDraft} from './turnDraft';
import {followChanges} from './updates';
import {downloadUpdate} from './iosUpdates';

const alertsDeniedMessage = 'Notifications are off in iPhone Settings. Allow them there, then turn on alerts here.';

type Run = (job: () => Promise<void>, reading?: boolean) => Promise<void>;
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
  const [touched, setTouched] = useState({name: false, password: false, invite: false});
  useEffect(() => {
    setTouched({name: false, password: false, invite: false});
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
  const {valid: validName, error: nameError} = usernameState(name, touched.name);
  const validPassword = password.length >= 12 && password.length <= 128;
  const passwordError = !validPassword && (touched.password || password.length > 128);
  const ready = validName && validPassword && (!needsInvite || !!code) && !busy;
  function submit() {
    if (!ready) {
      setTouched({name: true, password: true, invite: true});
      return;
    }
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
      <Banner title="Terraformars" tag={beta ? 'Terraforming Mars beta' : 'Terraforming Mars'} />
      <View style={{gap: 6}}>
        <Text style={s.head}>{create ? 'Create your account' : 'Welcome back'}</Text>
        <Text style={s.muted}>
          {create ? 'This is how players will view you.' : 'Sign in to pick up where you left off.'}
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
          placeholder={create ? undefined : 'Your username'}
          onFocus={() => setTouched(t => ({...t, name: false}))}
          onBlur={() => setTouched(t => ({...t, name: true}))}
          autoComplete={Platform.OS === 'ios' ? undefined : 'username'}
          textContentType={Platform.OS === 'ios' ? 'username' : undefined}
          spellCheck={false}
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => passwordInput.current?.focus()}
        />
        {(create || nameError) && (
          <Text style={[s.muted, nameError && {color: c.hot}]}>{usernameHint}</Text>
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
            placeholder={create ? undefined : 'Your password'}
            placeholderTextColor={c.muted}
            selectionColor={c.hot}
            onFocus={() => setTouched(t => ({...t, password: false}))}
            onBlur={() => setTouched(t => ({...t, password: true}))}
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
        {(create || passwordError) && (
          <Text style={[s.muted, passwordError && {color: c.hot}]}>
            {passwordHint}
          </Text>
        )}
      </View>
      {needsInvite && (
        <View style={{gap: 7}}>
          <Text style={[s.text, {fontWeight: '600'}]}>Invite word</Text>
          <TextInput
            ref={inviteInput}
            onFocus={() => setTouched(t => ({...t, invite: false}))}
            onBlur={() => setTouched(t => ({...t, invite: true}))}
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
            placeholderTextColor={c.muted}
            selectionColor={c.hot}
            returnKeyType="go"
            onSubmitEditing={submit}
            style={s.field}
          />
          {!code && (touched.invite || !/^[a-zA-Z]{0,3}$/.test(invite.trim())) ? (
            <Text style={[s.muted, {color: c.hot}]} accessibilityLiveRegion="polite">
              Enter one word with 4 or 5 letters.
            </Text>
          ) : (
            <Text style={s.muted}>Enter the word your friend sent. Capitalization doesn’t matter.</Text>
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
// Keep one pending attempt per service and account. When a new matching table
// appears in My games, submitting the same form again is a new invitation.
async function createTable(
  home: Home,
  title: string,
  friends: string[],
  computers: Difficulty[],
  draft: boolean,
  showVP: 'all' | 'yours',
  send: (body: object) => Promise<unknown>,
) {
  if (computers.length && !home.supportsComputers) {
    throw new Error('This server does not support computers yet. Refresh your games and try again.');
  }
  // Omit the default to preserve retries from builds created before the VP toggle.
  const body = {
    title: title.trim(), friends: friends.map((n) => n.trim().toLowerCase()), draft,
    ...(computers.length ? {computers} : {}),
    ...(showVP === 'all' ? {showVP} : {}),
  };
  const visible = home.games.filter((g) => g.host === home.name && g.title === body.title &&
    g.names.length === friends.length + computers.length + 1 &&
    body.friends.every((n, i) => g.names[i + 1].name === n) &&
    computers.every((level, i) => g.names[friends.length + i + 1].computer === level));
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
  onCreate: (title: string, friends: string[], computers: Difficulty[], draft: boolean, showVP: 'all' | 'yours') => void;
}) {
  const [title, setTitle] = useState(''),
    [friends, setFriends] = useState<string[]>([]),
    [computers, setComputers] = useState<Difficulty[]>([]),
    [draft, setDraft] = useState(false);
  const [editingFriend, setEditingFriend] = useState<number>();
  const [publicVP, setPublicVP] = useState(false);
  const [example, setExample] = useState(false);
  const seats = friendFields(friends, name);
  const count = friends.length + computers.length + 1;
  const {width, fontScale} = useWindowDimensions();
  const stackButtons = width / fontScale < 420;
  return (
    <>
      <Text style={s.title}>Set up your game</Text>
      <Field
        label="Game name"
        placeholder="Sunday crew"
        value={title}
        onChangeText={setTitle}
        maxLength={42}
        autoCapitalize="sentences"
      />
      <View style={s.panel}>
        <Text style={s.label}>Players · {count} of 5</Text>
        <Text style={s.text}>@{name} · Host, first player</Text>
        {friends.map((n, i) => (
          <View key={i} style={[s.row, {alignItems: 'flex-end'}]}>
            <View style={{flex: 1}}>
              <Field
                label={'Friend ' + (i + 1)}
                value={n}
                placeholder="Existing username"
                editable={!busy}
                onFocus={() => setEditingFriend(i)}
                onBlur={() => setEditingFriend(undefined)}
                onChangeText={(v) => setFriends(friends.map((p, j) => (i === j ? v : p)))}
              />
              {!!n && !!seats[i].issue && (
                <Text
                  style={[s.muted, !(editingFriend === i && /^@?[a-z0-9_]{0,2}$/i.test(n.trim())) && {color: c.hot}]}
                  accessibilityLiveRegion="polite"
                >{seats[i].issue}</Text>
              )}
            </View>
            {friends.length > 0 && (
              <Tool
                icon="remove"
                label={'Remove friend ' + (i + 1)}
                onPress={() => setFriends(friends.filter((_, j) => j !== i))}
              />
            )}
          </View>
        ))}
        {computers.map((level, i) => (
          <View key={i} style={{gap: 4}}>
            <View style={s.row}>
              <Ionicons name="hardware-chip-outline" size={20} color={c.mint} />
              <Text style={[s.head, {flex: 1}]}>{computerNames[i]} · Computer</Text>
              <Tool icon="remove" label={'Remove ' + computerNames[i]} disabled={busy}
                onPress={() => setComputers(computers.filter((_, j) => i !== j))} />
            </View>
            <View style={[s.row, {flexWrap: 'wrap'}]}>
              {(Object.keys(difficulties) as Difficulty[]).map(key => (
                <Pressable key={key} accessibilityRole="radio" aria-checked={key === level} disabled={busy}
                  accessibilityLabel={computerNames[i] + ' · ' + difficulties[key]}
                  accessibilityState={{checked: key === level, disabled: busy}}
                  onPress={() => setComputers(computers.map((current, j) => j === i ? key : current))}
                  style={{flexGrow: 1, minHeight: 44, justifyContent: 'center', alignItems: 'center',
                    borderRadius: 12, paddingHorizontal: 10, backgroundColor: key === level ? c.primary : c.line}}>
                  <Text style={[s.text, {color: c.white}]}>{difficulties[key]}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        ))}
        {count < 5 && (
          <View style={{gap: 8, flexDirection: stackButtons ? 'column' : 'row'}}>
            <View style={!stackButtons && {flex: 1}}>
              <Button soft testID="table.friend" label="Add friend" icon="person-add-outline" disabled={busy}
                onPress={() => setFriends([...friends, ''])} />
            </View>
            <View style={!stackButtons && {flex: 1}}>
              <Button soft testID="table.computer" label="Add computer" icon="hardware-chip-outline" disabled={busy}
                onPress={() => setComputers([...computers, 'normal'])} />
            </View>
          </View>
        )}
      </View>
      <View style={s.panel}>
        <Text style={s.label}>Fixed rules</Text>
        <Text style={s.head}>Tharsis · Corporate Era</Text>
        <Text style={s.text}>Prelude + Prelude 2</Text>
        <Text style={s.muted}>
          Each player chooses one of two corporations and two of four Preludes. No turn timer.
        </Text>
      </View>
      <View style={s.panel}>
        <Toggle
          title="Draft projects"
          detail="Pass cards during research after the first generation."
          value={draft}
          onChange={setDraft}
        />
        <Pressable
          accessibilityRole="button" accessibilityLabel="How drafting works" accessibilityState={{expanded: example}}
          onPress={() => setExample(!example)} style={[s.row, {minHeight: 44}]}
        >
          <Text style={[s.text, {color: c.mint, flex: 1}]}>How drafting works</Text>
          <Ionicons name={example ? 'chevron-up' : 'chevron-down'} size={16} color={c.mint} />
        </Pressable>
        {example && <Text style={s.muted}>
          Choose one project and pass the rest. Repeat until you have four, then decide which to buy.
        </Text>}
      </View>
      <View style={s.panel}>
        <Toggle
          title="Show other players’ VP"
          detail="Everyone can see each other’s victory points during play. Final scores are always public."
          value={publicVP}
          disabled={busy}
          onChange={setPublicVP}
        />
      </View>
      <Text style={s.muted}>
        {count} {count === 1 ? "player" : "players"} · Draft {draft ? 'on' : 'off'} · {publicVP ? 'All VP visible' : 'Only your VP visible'}
      </Text>
      <Button
        testID="table.invite"
        label={friends.length ? "Create and invite" : "Start game"}
        icon="people-outline"
        disabled={busy || !title.trim() || count < 2 || seats.some(seat => !!seat.issue)}
        onPress={() => onCreate(title, seats.map(seat => seat.name), computers, draft, publicVP ? 'all' : 'yours')}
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
      <Banner title="Terraformars" tag="Terraforming Mars" />
      <View style={s.panel}>
        <Ionicons name={offline ? 'cloud-offline-outline' : 'lock-closed-outline'} size={30} color={c.hot} />
        <Text accessibilityRole="alert" style={s.head}>
          {offline ? 'Couldn’t load your games' : 'Couldn’t access your saved sign-in'}
        </Text>
        <Text style={s.text}>
          {offline
            ? 'Check your connection and try again.'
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

function GameMenu({title, visible, busy, close, activity, refresh, browse}: {
  browse?: (tab: number) => void;
  title: string;
  visible: boolean;
  busy: boolean;
  close: () => void;
  activity: () => void;
  refresh: () => void;
}) {
  const heading = useRef<React.ComponentRef<typeof Text>>(null);
  const showActivity = useRef(false);
  function openActivity() {
    if (busy) return;
    // Present the Activity sheet only after iOS finishes dismissing this modal.
    showActivity.current = Platform.OS === 'ios';
    close();
    if (!showActivity.current) activity();
  }
  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      onRequestClose={close}
      onShow={() => {
        if (Platform.OS === 'ios' && heading.current) {
          AccessibilityInfo.sendAccessibilityEvent(heading.current, 'focus');
        }
      }}
      onDismiss={() => {
        if (showActivity.current) {
          showActivity.current = false;
          activity();
        }
      }}
    >
      <SafeAreaView
        accessibilityViewIsModal
        onAccessibilityEscape={close}
        style={{flex: 1, backgroundColor: c.shade, paddingHorizontal: 16, justifyContent: 'center'}}
      >
        <ScrollView
          style={{zIndex: 1, flexGrow: 0, width: '100%', maxWidth: 400, alignSelf: 'center'}}
          contentContainerStyle={s.panel}
        >
          <Text
            ref={heading} testID="game.menu.title" accessibilityRole="header" accessible
            style={[s.head, {marginBottom: 4}]}
          >
            {title}
          </Text>
          {browse && (['Mars', 'Players', 'Standard projects'] as const).map((label, i) => (
            <Button key={label} testID={'opening.browse.' + i} soft label={label}
              icon={(['planet-outline', 'people-outline', 'albums-outline'] as const)[i]}
              disabled={busy} onPress={() => {close(); browse([1, 3, 4][i]);}} />
          ))}
          <Button
            testID="game.activity" soft label="Game activity" icon="time-outline"
            disabled={busy} onPress={openActivity}
          />
          <Button
            testID="game.refresh" soft label="Refresh game" icon="refresh-outline"
            disabled={busy} onPress={() => {
              close();
              refresh();
            }}
          />
          <Button testID="game.menu.close" label="Close" onPress={close} />
        </ScrollView>
        <Pressable accessible={false} focusable={false} tabIndex={-1} style={StyleSheet.absoluteFill} onPress={close} />
      </SafeAreaView>
    </Modal>
  );
}

function AppContent() {
  const {width, fontScale} = useWindowDimensions();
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
  const attempts = useRef(new Map<string, ReturnType<typeof attemptedMove>>());
  useEffect(() => {
    void downloadUpdate(token);
  }, [token]);
  const [unconfirmed, setUnconfirmed] = useState('');
  const [notice, setNotice] = useState<{decision: string; message: string}>();
  const moveStatus = notice?.message;
  const [history, setHistory] = useState(false);
  const browseOpening = useRef<((tab: number) => void) | undefined>(undefined);
  const [gameMenu, setGameMenu] = useState(false);
  function closeGameSheets() {
    setGameMenu(false);
    setHistory(false);
  }
  const restoreFor = useRef('');
  const active = useRef(false);
  const deviceWrites = useRef(0);
  const failedRead = useRef(false);
  const stopUpdates = useRef<(() => void) | undefined>(undefined);
  const catchUp = useRef(false);
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const [cycle, restart] = useReducer(n => n + 1, 0);
  const api = <T,>(path: string, body: object = {}) => request<T>(token, path, body);
  function showView(id: string, next: PlayerView, automatic = false) {
    const prior = attempts.current.get(id);
    attempts.current.delete(id);
    setUnconfirmed('');
    if (prior) {
      setError('');
      setNotice({decision: decisionKey(next), message: moveUpdate(prior, next)});
    } else {
      setNotice(prev => automatic && prev && prev.decision === decisionKey(next) ? prev : undefined);
    }
    setSavedTurn(drafts.restore(id, next));
    setView(next);
  }
  async function clear() {
    catchUp.current = false;
    restoreFor.current = '';
    drafts.clear();
    attempts.current.clear();
    setUnconfirmed('');
    setNotice(undefined);
    setSavedTurn(undefined);
    setCreatingAccount(false);
    closeGameSheets();
    setToken('');
    setHome(undefined);
    setView(undefined);
    setGame(undefined);
    setScreen('home');
    setPending('');
    await remember(null);
  }
  const run: Run = async (job, reading = false) => {
    if (active.current) return;
    active.current = true;
    failedRead.current = false;
    stopUpdates.current?.();
    setBusy(true);
    setError('');
    try {
      await job();
    } catch (e) {
      failedRead.current = reading;
      if (e instanceof RequestFailure && e.status === 401 && token) await clear();
      setError(e instanceof Error ? e.message : 'Please try again.');
    } finally {
      active.current = false;
      setBusy(false);
      // A fast operation can batch both busy changes into one render.
      restart();
    }
  };
  const expired = React.useCallback((error: RequestFailure) => void run(() => Promise.reject(error)), [token]);
  const reload = async () => {
    setHome(await api<Home>('/home'));
  };
  const open = async (g: Table) => {
    if (!g.joined) await api('/join', {id: g.id});
    const next = await api<PlayerView>('/view', {id: g.id});
    closeGameSheets();
    setGame({...g, joined: true});
    showView(g.id, next);
    setScreen('game');
  };
  const back = () => {
    if (active.current) return;
    closeGameSheets();
    setScreen('home');
    setGame(undefined);
    setView(undefined);
    setError('');
    run(reload, true);
  };
  const refresh = () =>
    run(async () => {
      if (screen === 'game' && game) showView(game.id, await api<PlayerView>('/view', {id: game.id}));
      else await reload();
    }, true);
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
  const alertOffer = useAlertOffer(home);
  const nativeAlerts = !!home && !home.pilot && (!home.beta || home.pushAvailable);
  const hosted = !!(home?.pilot || home?.beta);
  useEffect(() => {
    if (nativeAlerts) return listen(setPending);
  }, [nativeAlerts]);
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
  useLayoutEffect(() => {
    let visible = AppState.currentState === 'active';
    setForeground(visible);
    const listener = AppState.addEventListener('change', (state) => {
      if (visible === (state === 'active')) return;
      visible = state === 'active';
      setForeground(visible);
      if (!visible) stopUpdates.current?.();
      else if (startup === 'offline' || startup === 'storage') void reconnect();
      else if (token) {
        catchUp.current = true;
        restart();
      }
    });
    return () => listener.remove();
  }, [token, startup]);
  const finished = view?.game.phase === 'end';
  useLayoutEffect(() => {
    if (!foreground || busy || active.current || !token) return;
    if (screen === 'new') {
      catchUp.current = false;
      return;
    }
    const resume = catchUp.current;
    if ((finished || screen === 'settings') && !resume && !failedRead.current) return;
    const id = game?.id;
    const marker = id ? view?.marker : home?.marker;
    const needsView = resume || failedRead.current || (id !== undefined && attempts.current.has(id));
    function accept(signal: AbortSignal) {
      if (signal.aborted) return false;
      catchUp.current = false;
      if (failedRead.current) {
        failedRead.current = false;
        setError('');
      }
      return true;
    }
    let deviceVersion = deviceWrites.current;
    const stop = followChanges(token, id, marker, needsView, async (signal, recovering) => {
      if (id) {
        const next = await request<PlayerView>(token, '/view', {id}, signal);
        if (accept(signal)) showView(id, next, true);
        return next.game.phase === 'end' ? null : next.marker;
      }
      const next = await request<Home>(token, '/home', {}, signal);
      const includeSettings = recovering || catchUp.current || failedRead.current;
      if (accept(signal)) {
        // Device registration can complete independently, including between retries.
        const deviceChanged = deviceVersion !== deviceWrites.current;
        deviceVersion = deviceWrites.current;
        setHome(prev => {
          if (!prev) return next;
          if (includeSettings) return deviceChanged ? {...next, enabled: prev.enabled} : next;
          return {...prev, games: next.games, marker: next.marker, simulatedAlerts: next.simulatedAlerts};
        });
      }
      return screen === 'settings' ? null : next.marker;
    }, expired);
    stopUpdates.current = stop;
    return () => {
      stop();
      stopUpdates.current = undefined;
    };
  }, [token, screen, game?.id, foreground, busy, cycle, finished]);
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
          if (restored && isCurrent()) {
            deviceWrites.current++;
            setHome(prev => prev && {...prev, enabled: true});
          }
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
        deviceWrites.current++;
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
    if (!enable) alertOffer.dismiss();
    try {
      await changeAlerts(home, enable, register, api, previousAlerts.remember);
      if (enable) alertOffer.dismiss();
      await reload();
    } finally {
      await alertOffer.recheck();
    }
  });
  const deviceSettings = (
    <Button
      soft label="Open iPhone Settings" icon="settings-outline"
      onPress={() => void Linking.openSettings().catch(() =>
        setError('Open iPhone Settings to allow notifications for Terraformars.'))}
    />
  );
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
      <View style={s.panel}>
        <Text style={s.label}>Account</Text>
        <Text style={s.head}>@{home.name}</Text>
        <CopyButton label="Copy username" value={home.name} />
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
            disabled={busy || !home.pushAvailable || Platform.OS !== 'ios' || (!home.enabled && alertOffer.denied)}
            detail={
              home.pushAvailable && Platform.OS === 'ios'
                ? 'Notify me when I need to make a choice.'
                : home.beta
                  ? 'Apple notifications aren’t available in this beta yet.'
                  : 'Push delivery is off in this local build.'
            }
            onChange={setAlerts}
          />
          {alertOffer.denied && (
            <>
              <Text style={s.muted}>{alertsDeniedMessage}</Text>
              {deviceSettings}
            </>
          )}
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
          detail="Pause alerts from 10 PM to 8 AM local time."
          onChange={(v) => preferences(home.reminder, v)}
        />
        {home.games
          .filter((g) => g.joined && !g.solo)
          .map((g) => (
            <Toggle
              key={g.id}
              value={g.muted}
              title={'Mute ' + g.title}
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
  const title = screen === 'settings' ? 'Settings' : screen === 'new' ? 'New game' : 'Terraformars';
  const playing = screen === 'game' && !!game && !!view;
  // During a game, show this at the bottom of the list so no control moves when it appears.
  const messages = (
    <>
      {screen === 'game' && !!moveStatus && !error && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={moveStatus}
          accessibilityHint="Dismisses this message."
          onPress={() => setNotice(undefined)}
          style={[s.error, {backgroundColor: c.line, minHeight: 44}]}>
          <Text accessibilityLiveRegion="polite" style={[s.muted, {flex: 1}]}>{moveStatus}</Text>
          <Ionicons name="close" color={c.white} size={19} />
        </Pressable>
      )}
      {!!error && (
        <Pressable
          accessibilityRole="alert"
          accessibilityLabel={error}
          accessibilityHint="Dismisses this message."
          style={s.error}
          onPress={() => setError('')}>
          <Text style={[s.text, {flex: 1}]}>{error}</Text>
          <Ionicons name="close" color={c.white} size={19} />
        </Pressable>
      )}
    </>
  );
  return (
    <SafeAreaView style={s.page}>
      <Backdrop />
      <StatusBar style="light" />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={s.wrap}>
        {home && screen !== 'game' && (
          <View style={[s.row, {paddingHorizontal: 16, paddingVertical: 10}]}>
            {screen === 'home' ? (
              <Ionicons name="planet" color={c.hot} size={27} />
            ) : (
              <Tool label="Back to games" icon="chevron-back" onPress={back} disabled={busy} />
            )}
            <Text
              testID={screen === 'settings' ? 'settings.heading' : undefined}
              style={[s.head, {flex: 1}]}
              numberOfLines={2}
            >
              {title}
            </Text>
            {hosted && screen === 'home' && width / fontScale >= 370 && !busy && <Text style={s.label}>{home.beta ? 'Beta' : 'Pilot'}</Text>}
            {busy && <ActivityIndicator color={c.hot} />}
            {(screen === 'home' || (hosted && screen === 'settings')) && (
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
        {playing && (
          <GameMenu
            key={game.id}
            visible={gameMenu}
            title={game.title}
            busy={busy}
            browse={view?.waitingFor?.type === 'initialCards' ? browseOpening.current : undefined}
            close={() => setGameMenu(false)}
            refresh={refresh}
            activity={() => setHistory(true)}
          />
        )}
        {history && game && view && (
          <Activity
            key={'activity:' + game.id}
            token={token}
            id={game.id}
            generation={view.game.generation}
            revision={view.marker ?? view}
            foreground={foreground && !busy}
            expired={expired}
            onClose={() => setHistory(false)}
          />
        )}
        {!playing && messages}
        {playing ? (
          <Play
            key={game.id + ':' + decisionKey(view)}
            covered={gameMenu || history}
            notice={<>
              {messages}
              {view.computerStatus === 'playing' && <Text style={s.muted}>Computers are playing…</Text>}
              {view.computerStatus === 'paused' && (
                <View style={s.panel}>
                  <Text style={s.text}>Computer turn paused. Your last move is saved.</Text>
                  <Button label="Retry computer turn" soft disabled={busy} onPress={() => run(async () => {
                    const next = await api<PlayerView>('/retry-computer', {id: game.id, marker: view.marker});
                    showView(game.id, next);
                  })} />
                </View>
              )}
            </>}
            attemptedAction={unconfirmed}
            onBack={back}
            onRefresh={refresh}
            onPreviewFailure={error => {
              const recovery = previewRecovery(error instanceof RequestFailure ? error.status : undefined);
              if (recovery === 'signin' && error instanceof RequestFailure) expired(error);
              if (recovery === 'refresh') void refresh();
              return recovery;
            }}
            onPreview={actions => api('/preview', {id: game.id, requestId: view.requestId, actions})}
            onMenu={browse => {
              browseOpening.current = browse;
              if (!active.current && !history) setGameMenu(true);
            }}
            onActivity={() => setHistory(true)}
            initial={savedTurn}
            confirmMove={unconfirmed ? refresh : undefined}
            save={(value) => drafts.save(game.id, view, value)}
            view={view}
            busy={busy}
            onSubmit={(action, title) =>
              run(async () => {
                if (attempts.current.has(game.id)) return;
                setNotice(undefined);
                try {
                  showView(
                    game.id,
                    await api<PlayerView>('/move', {id: game.id, requestId: view.requestId, action}),
                  );
                } catch (e) {
                  if (!moveNeedsRefresh(e)) throw e;
                  // Keep the guard even if the conflict refresh itself fails.
                  attempts.current.set(game.id, attemptedMove(view, title));
                  setUnconfirmed(title || 'Your move');
                  if (!(e instanceof RequestFailure) || e.status !== 409) return;
                  const fresh = await api<PlayerView>('/view', {id: game.id});
                  showView(game.id, fresh);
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
                onCreate={(title, friends, computers, draft, showVP) =>
                  run(async () => {
                    await createTable(home, title, friends, computers, draft, showVP, (body) => api('/create', body));
                    setScreen('home');
                    await reload();
                  })
                }
              />
            ) : screen === 'settings' ? (
              settings
            ) : (
              <Lobby
                retry={refresh}
                home={home}
                busy={busy}
                create={() => setScreen('new')}
                open={(g) => run(() => open(g))}
              >
                {alertOffer.visible && (
                  <View style={s.panel}>
                    <Text style={s.head}>Get notified when it’s your turn?</Text>
                    {alertOffer.denied ? (
                      <>
                        <Text style={s.muted}>{alertsDeniedMessage}</Text>
                        {deviceSettings}
                      </>
                    ) : (
                      <Button label="Turn on alerts" onPress={() => setAlerts(true)} disabled={busy} />
                    )}
                    <Button soft label="Maybe later" onPress={alertOffer.dismiss} />
                  </View>
                )}
              </Lobby>
            )}
          </ScrollView>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
export default function App() {
  const [loaded, error] = useFonts({Prototype: boardArt.font, ...Ionicons.font});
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
