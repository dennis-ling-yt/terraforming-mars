import * as Native from 'react-native';
import {computerNames, difficulties, type Difficulty} from './computers';
import React, {useState, useRef, useEffect, useLayoutEffect, useReducer} from 'react';
import {
  AppState,
  View,
  ScrollView,
  Text,
  TextInput,
  ActivityIndicator,
  StyleSheet,
  Keyboard,
  Linking,
  KeyboardAvoidingView,
  Pressable,
  Platform,
} from 'react-native';
import {SafeAreaProvider, SafeAreaView} from 'react-native-safe-area-context';
import {StatusBar} from 'expo-status-bar';
import {endpoint} from './client';
import {readLink, rematch, gameLabel} from './friends';
import {clearBrowserFriends, FriendChoices, OpenGame, useCreation} from './Setup.tsx';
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
import type {PlacementLink} from './presentation';
import PlaySession from './PlaySession.tsx';
import {previewRecovery} from './moveFlow';
import Activity from './Activity';
import {attemptedMove, friendFields, moveUpdate, passwordHint, usernameHint, usernameState} from './lobby';
import {Lobby, CopyButton} from './LobbyView';
import {decisionKey, SessionDrafts, type TurnDraft} from './turnDraft';
import {followChanges} from './updates';
import {downloadUpdate} from './iosUpdates';

const alertsDeniedMessage = 'Notifications are off in iPhone Settings. Allow them there, then turn on alerts here.';

type Run = (job: () => Promise<void>, reading?: boolean) => Promise<void>;
type Screen = 'friends' | 'home' | 'new' | 'settings' | 'game';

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
function Create({home, initial, busy, run, api, done, update, all}: {
  all:boolean;
  home:Home; update:(next:Home)=>void; initial?: ReturnType<typeof rematch>; busy:boolean; run:Run;
  api:<T>(path:string, body?:object) => Promise<T>; done:() => Promise<void>;
}) {
  const [friends, setFriends] = useState<string[]>(initial?.friends ?? []);
  const [computers, setComputers] = useState<Difficulty[]>(initial?.computers ?? []);
  const [open, setOpen] = useState(0);
  const [draft, setDraft] = useState(true);
  const [publicVP, setPublicVP] = useState(false);
  const [example, setExample] = useState(false);
  const {submit, recovery, blocked} = useCreation({home, run, api, done, update});
  const seats = friendFields(friends, home.name);
  const count = friends.length + computers.length + 1 + open;
  const lostLinks = open > 0 && !home.supportsLinks;
  return (
    <>
      {recovery}
      <View style={s.panel}>
        <View style={s.row}>
          <Text style={[s.head,{flex:1}]}>{count-open} reserved · {open} open</Text>
          <Text style={s.muted}>{home.name} · Host</Text>
        </View>
        <FriendChoices all={all} home={home} run={run} busy={busy} selected={friends} full={count >= 5}
          toggle={n => setFriends(list => list.includes(n) ? list.filter(p => p !== n) : [...list, n])} />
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
        {count < 5 && home.supportsComputers && (
          <Pressable testID="table.computer" accessibilityRole="button" disabled={busy} onPress={() => setComputers([...computers,'normal'])}
            style={[s.row,{minHeight:44,borderTopWidth:1,borderColor:c.line}]}>
            <Text style={[s.text,{color:c.mint,flex:1}]}>Add computer</Text>
            <Ionicons name="hardware-chip-outline" size={20} color={c.mint}/>
          </Pressable>
        )}
        {(home.supportsLinks || lostLinks) && <>
          <View style={[s.row,{borderTopWidth:1,borderColor:c.line,paddingTop:10,flexWrap:'wrap'}]}>
            <Ionicons name="link-outline" size={20} color={c.mint} />
            <Text style={[s.head,{flexGrow:1}]}>Open seats</Text>
            <View style={[s.row,{gap:0,borderRadius:24,backgroundColor:c.raised}]}>
              {([-1,1] as const).map(delta => {
                const disabled = busy || (delta < 0 ? !open : lostLinks || count >= 5);
                return <React.Fragment key={delta}>
                  {delta === 1 && <Text style={s.head} accessibilityLiveRegion="polite">{open}</Text>}
                  <Pressable accessibilityRole="button" disabled={disabled}
                    accessibilityLabel={delta < 0 ? 'Remove open seat' : 'Add open seat'}
                    onPress={() => setOpen(open + delta)}
                    style={({pressed}) => ({width:44,height:44,alignItems:'center',justifyContent:'center',
                      opacity:disabled || pressed ? 0.4 : 1})}>
                    <Ionicons name={delta < 0 ? 'remove' : 'add'} size={20} color={c.mint}/>
                  </Pressable>
                </React.Fragment>;
              })}
            </View>
          </View>
          {lostLinks && <Text style={s.muted}>Links are unavailable. Remove open seats to create this game.</Text>}
          {!lostLinks && !!open && <Text style={s.muted}>Share one link from My games. The first players to join fill the open seats.</Text>}
        </>}
      </View>
      <View style={s.panel}>
        <Text style={s.head}>Tharsis · Corporate Era · Prelude + Prelude 2</Text>
        <Text style={s.muted}>
          Each player chooses one of two corporations and two of four Preludes. No turn timer.
        </Text>
      </View>
      <View style={s.panel}>
        <Toggle
          title="Draft projects"
          detail="Pass cards during research after the first generation."
          value={draft}
          disabled={busy}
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
        label={open ? "Create game" : friends.length ? "Create and invite" : "Start game"}
        icon="people-outline"
        disabled={busy || blocked || lostLinks || count < 2 || count > 5 || seats.some(seat => !!seat.issue)}
        onPress={() => submit({friends:seats.map(seat => seat.name), computers, draft, open, showVP:publicVP ? 'all' : 'yours'})}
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

function AppContent() {
  const [allFriends, setAllFriends] = useState(false);
  const setupScroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [match, setMatch] = useState<ReturnType<typeof rematch>>();
  const [delayed, setDelayed] = useState(false);
  const [paste, setPaste] = useState(false);
  const [inviteUrl, setInviteUrl] = useState('');
  const [arrival, received] = useReducer(n => n + 1, 0);
  const linkAccount = useRef<string | undefined>(undefined);
  const link = readLink(inviteUrl, endpoint);
  useEffect(() => {
    let mounted = true;
    let delivered = false;
    const incoming = (url:string | null | undefined) => {
      if (mounted && url && readLink(url, endpoint)) {
        delivered = true;
        setInviteUrl(url);
        received();
      }
    };
    if (!Linking.getInitialURL) return;
    void Linking.getInitialURL().then(url => {if (!delivered) incoming(url);}).catch(() => {});
    const listener = Linking.addEventListener('url', e => incoming(e.url));
    return () => {mounted = false; listener.remove();};
  }, []);
  useEffect(() => {
    if (!inviteUrl) return;
    const expire = setTimeout(() => setInviteUrl(''), 600000);
    return () => clearTimeout(expire);
  }, [inviteUrl,arrival]);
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
  const [placement, setPlacement] = useState<PlacementLink>();
  const [activityLoaded, setActivityLoaded] = useState(false);
  function closeGameSheets() {
    setPlacement(undefined);
    setActivityLoaded(false);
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
    } else if (game?.id === id && view?.waitingFor?.type === 'initialCards' &&
        next.waitingFor?.type === 'initialCards' && decisionKey(view) !== decisionKey(next)) {
      setNotice({decision:decisionKey(next),message:'Opening choices changed. Review the new deal.'});
    } else {
      setNotice(prev => automatic && prev && prev.decision === decisionKey(next) ? prev : undefined);
    }
    setSavedTurn(drafts.restore(id, next));
    setView(next);
    setDelayed(false);
  }
  async function clear(expired = false) {
    catchUp.current = false;
    restoreFor.current = '';
    drafts.clear();
    setMatch(undefined);
    clearBrowserFriends();
    if (expired && home) linkAccount.current = home.name;
    else {
      linkAccount.current = undefined;
      setInviteUrl('');
    }
    setPaste(false);
    setDelayed(false);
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
      if (e instanceof RequestFailure && e.status === 401 && token) await clear(true);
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
    setDelayed(false);
  };
  const open = async (g: Table) => {
    if (!g.joined) await api('/join', {id: g.id});
    const next = await api<PlayerView>('/view', {id: g.id});
    closeGameSheets();
    setGame({...g, joined: true});
    showView(g.id, next);
    setScreen('game');
  };
  function startSetup(id?:string) {
    setAllFriends(false);
    if (!id && !home?.automaticTitles) {
      setMatch(undefined);
      setScreen('new');
      return;
    }
    run(async () => {
      const latest = await api<Home>('/home');
      const previous = latest.games.find(item => item.id === id);
      const next = previous && rematch(previous, latest.name);
      if (id && (!next || (next.computers.length && !latest.supportsComputers))) {
        throw Error('This game is unavailable for a rematch.');
      }
      closeGameSheets();
      setHome(latest);
      setGame(undefined);
      setView(undefined);
      catchUp.current = false;
      setMatch(next);
      setScreen('new');
    }, true);
  }
  const back = () => {
    if (active.current) return;
    closeGameSheets();
    setScreen('home');
    setGame(undefined);
    setView(undefined);
    setError('');
    run(reload, true);
  };
  const offered = useRef(-1);
  useEffect(() => {
    if (!link || !home || !foreground || busy || active.current || history || screen === 'home' || offered.current === arrival) return;
    offered.current = arrival;
    if (!home.supportsLinks) {
      Native.Alert.alert('Game invitation', 'Joining by link is unavailable right now.');
      return;
    }
    Native.Alert.alert('Game invitation', 'Review the link in My games before joining.' +
      (screen === 'new' ? ' Leaving New game clears this setup.' : ''), [
      {text:'Later',style:'cancel'}, {text:'My games',onPress:() => {
        if (active.current) offered.current = -1;
        else back();
      }},
    ]);
  }, [arrival,link,home,foreground,busy,history,screen,cycle]);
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
      if (catchUp.current && home?.automaticTitles) void run(reload,true);
      catchUp.current = false;
      return;
    }
    const resume = catchUp.current;
    if ((finished || screen === 'settings') && !resume && !failedRead.current) return;
    const id = game?.id;
    const marker = id ? view?.marker : home?.marker;
    const needsView = resume || delayed || failedRead.current || (id !== undefined && attempts.current.has(id));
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
          return {...prev, games: next.games, pending:next.pending, supportsComputers:next.supportsComputers, automaticTitles:next.automaticTitles, supportsLinks:next.supportsLinks, marker: next.marker, simulatedAlerts: next.simulatedAlerts};
        });
      }
      return screen === 'settings' ? null : next.marker;
    }, expired, setDelayed);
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
        <Text style={s.label}>Account{home.beta?' · Beta':home.pilot?' · Pilot':''}</Text>
        <Text style={s.head}>{home.name}</Text>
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
              title={'Mute ' + gameLabel(g,home.name)}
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
  const title = screen === 'friends' ? 'Friends' : screen === 'settings' ? 'Settings' : screen === 'new' ? 'New game' : 'Terraformars';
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
            {screen === 'new' && <Pressable style={[s.row,{minHeight:44,maxWidth:'45%'}]} disabled={busy}
              accessibilityRole="button" accessibilityState={{expanded:allFriends}}
              onPress={() => {
                setupScroll.current?.scrollTo({y:0,animated:false});
                setAllFriends(value => !value);
              }}>
              <Ionicons name="people-outline" size={19} color={c.mint}/>
              <Text style={[s.text,{color:c.mint,flexShrink:1}]}>{allFriends ? 'Fewer' : 'Friends'}</Text>
            </Pressable>}
            {screen === 'home' && <Tool label="Friends" icon="people-outline" disabled={busy}
              onPress={() => setScreen('friends')} />}
            {busy && <ActivityIndicator color={c.hot} />}
            {(hosted && screen === 'settings') && (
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
        {activityLoaded && game && view && (
          <Activity visible={history} names={Object.fromEntries((view.players ?? []).map(p => [p.color,p.name]))} title={gameLabel(game,home?.name ?? view.thisPlayer.name)} spaces={view.game.spaces}
            locate={target => {setPlacement(target); setHistory(false);}}
            key={'activity:' + game.id}
            token={token}
            id={game.id}
            generation={view.game.generation}
            revision={view.marker ?? view}
            foreground={foreground && !busy}
            expired={expired}
            onClose={() => {setHistory(false); setActivityLoaded(false);}}
          />
        )}
        {!playing && messages}
        {playing ? (
          <PlaySession
            service={endpoint} account={home?.name ?? view.thisPlayer.name} table={game.id}
            covered={history}
            notice={(moveStatus || error || view.computerStatus) ? <>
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
            </> : undefined}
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
            onRematch={() => startSetup(game.id)}
            delayed={delayed}
            title={gameLabel(game,home?.name ?? view.thisPlayer.name)}
            placement={placement}
            clearPlacement={() => {
              setPlacement(undefined);
              if (!history) setActivityLoaded(false);
            }}
            onActivity={() => {setActivityLoaded(true); setHistory(true);}}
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
            ref={screen === 'new' ? setupScroll : undefined}
            key={screen + (home?.name || '')}
            refreshControl={home && screen === 'home' && Platform.OS !== 'web'
              ? <Native.RefreshControl refreshing={false} onRefresh={refresh} tintColor={c.mint}/> : undefined}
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
                      if (linkAccount.current && linkAccount.current !== next.name) setInviteUrl('');
                      linkAccount.current = undefined;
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
            ) : screen === 'friends' ? (
              <FriendChoices home={home} busy={busy} run={run} />
            ) : screen === 'new' ? (
              <Create all={allFriends} update={setHome} home={home} initial={match} busy={busy} run={run} api={api} done={async () => {
                setScreen('home');
                setMatch(undefined);
                await reload();
              }} />
            ) : screen === 'settings' ? (
              settings
            ) : (
              <Lobby
                retry={refresh}
                invitation={!!link || paste}
                home={home}
                busy={busy}
                create={() => startSetup()}
                open={(g) => run(() => open(g))}
              >
                {delayed && <View style={s.row}>
                  <Text accessibilityRole="alert" style={[s.text,{color:c.warning,flex:1}]}>Updates delayed</Text>
                  <Tool label="Retry" icon="refresh" onPress={refresh} disabled={busy}/>
                </View>}
                {!home.supportsLinks && !!link && <View style={s.panel}>
                  <Text style={s.text}>Joining by link is unavailable right now.</Text>
                  <Button soft label="Dismiss" onPress={() => setInviteUrl('')} />
                </View>}
                {home.supportsLinks && (link || paste) && <View style={s.panel}>
                  <Text style={s.head}>Join as {home.name}</Text>
                  {!link && <Field label="Game link" value={inviteUrl} secureTextEntry onChangeText={v => setInviteUrl(v.trim())} />}
                  <Button disabled={busy || !link} label="Join game" onPress={() => run(async () => {
                    const result = await api<{id:string}>('/claim', {link});
                    setInviteUrl(current => current === inviteUrl ? '' : current);
                    setPaste(false);
                    const next = await api<Home>('/home');
                    setHome(next);
                    const joined = next.games.find(g => g.id === result.id && g.joined && !g.offline);
                    if (joined) await open(joined);
                  })} />
                  <Button soft disabled={busy} label="Cancel" onPress={() => {setInviteUrl(''); setPaste(false);}}/>
                </View>}
                {home.pending?.map(g => <OpenGame key={g.id} home={home} game={g} run={run} api={api} reload={reload} busy={busy}/>)}
                {home.supportsLinks && !paste && !link && <Pressable accessibilityRole="button" style={{minHeight:44, justifyContent:'center'}}
                  onPress={() => setPaste(true)}><Text style={[s.text,{color:c.mint}]}>Join with a link</Text></Pressable>}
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
