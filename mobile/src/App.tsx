import * as Native from 'react-native';
import {Text, TextInput, View, PhoneScale, useGap} from './Phone';
import {computerNames, difficulties, type Difficulty} from './computers';
import React, {useState, useRef, useEffect, useLayoutEffect, useMemo, useReducer} from 'react';
import {
  AppState,
  ScrollView,
  ActivityIndicator,
  Keyboard,
  type KeyboardEvent,
  Linking,
  useWindowDimensions,
  Platform,
} from 'react-native';
import {SafeAreaProvider, SafeAreaView} from 'react-native-safe-area-context';
import {StatusBar} from 'expo-status-bar';
import {endpoint, recapPreference} from './client';
import {readLink, rematch, gameLabel, muteRows} from './friends';
import {clearBrowserFriends, FriendChoices, OpenGame, useCreation, usePublishedLinks} from './Setup.tsx';
import Ionicons from '@expo/vector-icons/Ionicons';
import {useFonts} from 'expo-font';
import {boardArt} from './boardArt';
import {authorizedDevice, listen, register, watchDevice} from './alerts';
import {Control, styles as s, c, Backdrop, Banner, Tool, Button, Field, Toggle} from './UI';
import {layout, phoneScale, size} from './design';
import {DraftOptions, draftLabel} from './DraftOptions';
import {fastModeRule} from './turnGuide';
import {useAlertOffer} from './alertOffer';
import {changeAlerts} from './alertRecovery';
import {beta, currentView, moveNeedsRefresh, normalizeInvite, previousAlerts, recall, refused, remember, request, RequestFailure, requestView, type Home, type Table} from './client';
import {EXPIRED, restoreSession, type Startup} from './startup';
import {hasRequest, StaleTurnError, viewerSeat, type PlayerView} from './game';
import PlaySession from './PlaySession.tsx';
import {afterScreen} from './afterScreen';
import {Cover, Covered, LeftGame} from './cover';
import type {NextGameOffer, NextGameRow} from './Play';
import {confirmedWait, listed, nextGames, relisted, sourceTurn, sourceUpdate, stillWaiting} from './nextGame';
import {checkNextGame} from './nextGameSwitch';
import {previewRecovery} from './moveFlow';
import {moveFeedback, type TimedFeedback} from './moveFeedback';
import Activity from './Activity';
import {attemptedMove, draftChanged, friendFields, moveUpdate, passwordHint, usernameHint, usernameState} from './lobby';
import {Lobby, CopyButton} from './LobbyView';
import {share} from './same';
import {decisionKey, guardNextPress, KeptGames, pointerPress, pressGuard, pressTime, SessionDrafts, tableKey, type TurnDraft} from './turnDraft';
import {followChanges} from './updates';
import {useTurnPress} from './gameSwipes';
import {Check, DraftedShown, LoadGame} from './navigation';
import {downloadUpdate} from './iosUpdates';

const alertsDeniedMessage = 'Notifications are turned off for Terraformars in iPhone Settings. Allow them there to get turn notifications.';

type Operation = 'read' | 'action' | 'retry' | 'alert' | 'switch';
type Run = (job: (signal: AbortSignal) => Promise<void>, operation?: Operation) => Promise<void>;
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
        <Field
          key={create ? 'new-password' : 'current-password'}
          ref={passwordInput}
          testID="auth.password"
          label="Password"
          value={password}
          editable={!busy}
          onChangeText={(value) => {
            clearError();
            setPassword(value);
          }}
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
          onFocus={() => setTouched(t => ({...t, password: false}))}
          onBlur={() => setTouched(t => ({...t, password: true}))}
          returnKeyType={needsInvite ? 'next' : 'go'}
          submitBehavior={needsInvite ? 'submit' : 'blurAndSubmit'}
          onSubmitEditing={() => needsInvite ? inviteInput.current?.focus() : submit()}
          trailing={
            <Tool
              label={visible ? 'Hide password' : 'Show password'}
              icon={visible ? 'eye-off-outline' : 'eye-outline'}
              onPress={() => setVisible(!visible)}
              disabled={busy}
            />
          }
        />
        {(create || passwordError) && (
          <Text style={[s.muted, passwordError && {color: c.hot}]}>
            {passwordHint}
          </Text>
        )}
      </View>
      {needsInvite && (
        <View style={{gap: 7}}>
          <Field
            ref={inviteInput}
            onFocus={() => setTouched(t => ({...t, invite: false}))}
            onBlur={() => setTouched(t => ({...t, invite: true}))}
            label="Invite word"
            value={invite}
            onChangeText={(value) => {
              clearError();
              setInvite(value);
            }}
            editable={!busy}
            autoComplete="off"
            textContentType="none"
            spellCheck={false}
            placeholder="4 or 5 letters"
            returnKeyType="go"
            onSubmitEditing={submit}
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
  const addRow = useGap(s.row);
  const [friends, setFriends] = useState<string[]>(initial?.friends ?? []);
  const [computers, setComputers] = useState<Difficulty[]>(initial?.computers ?? []);
  const [open, setOpen] = useState(0);
  const [draft, setDraft] = useState<boolean | 'stack'>(home.supportsStackRanking ? 'stack' : true);
  const [publicVP, setPublicVP] = useState(false);
  const [fastMode, setFastMode] = useState(false);
  const {submit, recovery, blocked} = useCreation({home, busy, run, api, done, update, selected: friends});
  const seats = friendFields(friends, home.name);
  const count = friends.length + computers.length + 1 + open;
  const lostLinks = open > 0 && !home.supportsLinks;
  return (
    <>
      {recovery}
      <View style={s.panel}>
        <View style={s.row}>
          <Text style={[s.head,{flex:1}]}>{count-open} reserved · {open} open</Text>
          <Text style={[s.muted, {maxWidth: '48%'}]}>{home.name} · Host</Text>
        </View>
        <FriendChoices all={all} home={home} run={run} busy={busy} selected={friends} full={count >= 5}
          toggle={n => setFriends(list => list.includes(n) ? list.filter(p => p !== n) : [...list, n])} />
        {computers.map((level, i) => (
          <View key={i} style={{gap: 4}}>
            <View style={s.row}>
              <Ionicons name="hardware-chip-outline" size={20} color={c.mint} />
              <Text style={[s.head, {flex: 1}]}>{computerNames[i]}</Text>
              <Tool icon="remove" label={'Remove ' + computerNames[i]} disabled={busy}
                onPress={() => setComputers(computers.filter((_, j) => i !== j))} />
            </View>
            <View style={[s.row, {flexWrap: 'wrap'}]}>
              {(Object.keys(difficulties) as Difficulty[]).map(key => (
                <Control key={key} accessibilityRole="radio" disabled={busy}
                  accessibilityLabel={computerNames[i] + ' · ' + difficulties[key]}
                  accessibilityState={{checked: key === level, disabled: busy}}
                  onPress={() => setComputers(computers.map((current, j) => j === i ? key : current))}
                  style={[s.icon, {flexGrow: 1, paddingHorizontal: 10}]}>
                  <Text style={[s.text, {color: key === level ? c.cyan : c.muted}]}>{difficulties[key]}</Text>
                </Control>
              ))}
            </View>
          </View>
        ))}
        {count < 5 && home.supportsComputers && (
          <Control testID="table.computer" accessibilityRole="button" accessibilityLabel="Add computer"
            disabled={busy} onPress={() => setComputers([...computers, 'normal'])} style={addRow}>
            <Ionicons name="hardware-chip-outline" size={20} color={c.mint} />
            <Text style={[s.text, {color: c.mint, flex: 1}]}>Add computer</Text>
          </Control>
        )}
        {(home.supportsLinks || lostLinks) && <>
          <View style={[s.row,{borderTopWidth:1,borderColor:c.line,paddingTop:10,flexWrap:'wrap'}]}>
            <View aria-hidden><Ionicons name="link-outline" size={20} color={c.mint} /></View>
            <Text style={[s.head,{flexGrow:1}]}>Open seats</Text>
            <View style={s.row}>
              {([-1,1] as const).map(delta => {
                const disabled = busy || (delta < 0 ? !open : lostLinks || count >= 5);
                return <React.Fragment key={delta}>
                  {delta === 1 && <Text style={s.head} accessibilityLiveRegion="polite">{open}</Text>}
                  <Tool label={delta < 0 ? 'Remove open seat' : 'Add open seat'} icon={delta < 0 ? 'remove' : 'add'}
                    disabled={disabled} onPress={() => setOpen(open + delta)} />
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
      <DraftOptions value={draft} supported={!!home.supportsStackRanking} otherPlayers={friends.length + open > 0}
        busy={busy} onChange={setDraft} />
      <View style={s.panel}>
        <Toggle
          title="Show other players’ VP"
          detail="Everyone can see each other’s victory points during play. Final scores are always public."
          value={publicVP}
          disabled={busy}
          onChange={setPublicVP}
        />
        {(home.supportsFastMode || fastMode) && <View style={{borderTopWidth: 1, borderColor: c.line, paddingTop: 10}}>
          <Toggle title="Fast mode" detail={fastModeRule} value={fastMode} disabled={busy} onChange={setFastMode} />
        </View>}
      </View>
      <Text style={s.muted}>
        {count} {count === 1 ? "player" : "players"} · {draftLabel(draft)} · {publicVP ? 'All VP visible' : 'Only your VP visible'}{fastMode && ' · Fast mode'}
      </Text>
      <Button
        testID="table.invite"
        label={open ? "Create game" : friends.length ? "Create and invite" : "Start game"}
        icon="people-outline"
        disabled={busy || blocked || lostLinks || (draft === 'stack' && !home.supportsStackRanking) || count < 2 || count > 5 || seats.some(seat => !!seat.issue)}
        onPress={() => submit({friends:seats.map(seat => seat.name), computers, draft, open, showVP:publicVP ? 'all' : 'yours', fastMode: fastMode || undefined})}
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
        const details = (
          <>
            <Ionicons name={turn ? 'notifications-outline' : 'time-outline'} size={20} color={turn ? c.hot : c.mint} />
            <View style={{flex: 1}}>
              <Text style={s.text}>{alert.title}</Text>
              <Text style={s.muted}>{kind} · {time}</Text>
              {!joined && <Text style={s.muted}>Game unavailable</Text>}
            </View>
          </>
        );
        return joined ? (
          <Control key={alert.id} accessibilityRole="button" disabled={busy}
            accessibilityLabel={`Open ${alert.title} from simulated ${kind.toLowerCase()}, ${time}`}
            onPress={() => onOpen(alert.table)} style={[s.controlRow, {paddingVertical: 8}]}>
            {details}
            <Ionicons name="chevron-forward" size={18} color={c.muted} />
          </Control>
        ) : (
          <View key={alert.id} accessible accessibilityRole="text" style={s.row}
            accessibilityLabel={`${alert.title}, ${kind}, ${time}, game unavailable`}>
            {details}
          </View>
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

function RetryComputer({view, busy, reading, retry}: {view: PlayerView; busy: boolean; reading: boolean; retry: () => void}) {
  // The copy on History has no running check to follow.
  const check = React.useContext(Check) ?? reading;
  const off = busy || check;
  const activate = useTurnPress((event, began) => {
    if (pressGuard.accept(event && pressTime(event), event?.nativeEvent, began)) retry();
  }, view, off);
  return <Button label="Retry computer turn" soft disabled={off} {...activate} />;
}

// Every tab keeps its own copy of the notice, and only the one on Turn sends the player to Drafted.
function MoveNotice({message, drafted, dismiss}: {message: string; drafted?: boolean; dismiss: () => void}) {
  const shown = React.useContext(DraftedShown);
  const scale = phoneScale(useWindowDimensions().width);
  const text = drafted && shown ? 'We couldn’t confirm your draft pick. See your cards in Drafted.' : message;
  return (
    <Control
      accessibilityRole="button"
      accessibilityLabel={text}
      accessibilityHint="Dismisses this message."
      onPress={guardNextPress(dismiss)}
      style={[s.notice, {backgroundColor: c.line, marginBottom: layout.gap * scale, marginHorizontal: layout.gutter,
        gap: 12 * scale, padding: 13 * scale}]}>
      <Text accessibilityLiveRegion="polite" style={{flex: 1, color: c.white, fontSize: size.small, lineHeight: 21}}>
        {text}
      </Text>
      <Ionicons name="close" color={c.white} size={19 * scale} />
    </Control>
  );
}

// Keep the waiting list at its measured size without retaining a stale count or tap.
function recount(previous?: NextGameRow): NextGameRow | undefined {
  return previous && 'recount';
}

function AppContent({ready}: {ready: boolean}) {
  const [wait, setWait] = useState<PlayerView>();
  const orderChanged = useRef(false);
  const interruption = useRef(0);
  const [turn, setTurn] = useState<symbol>();
  const [offer, setOffer] = useState<NextGameRow>();
  const checking = useRef<AbortController | undefined>(undefined);
  const readingSource = useRef<AbortSignal | undefined>(undefined);
  const switching = useRef<Promise<void> | undefined>(undefined);
  const revoke = React.useCallback(() => {
    checking.current?.abort();
    checking.current = undefined;
    setOffer(recount);
  }, []);
  const onWaiting = React.useCallback((visible: boolean) => {
    if (!visible) revoke();
    setTurn(visible ? Symbol() : undefined);
  }, [revoke]);
  const dismissWait = React.useCallback(() => {
    interruption.current++;
    revoke();
    setWait(undefined);
  }, [revoke]);
  const [allFriends, setAllFriends] = useState(false);
  const setupScroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [match, setMatch] = useState<ReturnType<typeof rematch>>();
  const [delay, setDelayed] = useState<boolean | 'switch' | 'retry'>(false);
  const delayed = !!delay;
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
        dismissWait();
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
    [home, storeHome] = useState<Home>(),
    [screen, setScreen] = useState<Screen>('home');
  const setHome = React.useCallback((next: React.SetStateAction<Home | undefined>) =>
    storeHome(prev => share(prev, typeof next === 'function' ? next(prev) : next)), []);
  usePublishedLinks(home);
  const [game, setGame] = useState<Table>(),
    [view, replaceView] = useState<PlayerView>();
  const blocked = React.useMemo(() => new Set<string>(), [endpoint, token, home?.name, game]);
  const [feedback, setFeedback] = useState<TimedFeedback>();
  const activePeriod = useRef<symbol | undefined>(undefined);
  const source = React.useMemo(() => ({delayed, waiting: !!wait}), [endpoint, token, home?.name, screen, game, view, delayed, wait]);
  const live = useRef<typeof source | undefined>(undefined);

  // A restored plan reads its preview in a child layout effect, before the parent starts watching.
  React.useInsertionEffect(() => {
    live.current = source;
    return () => {live.current = undefined;};
  }, [source]);
  useLayoutEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => {
      setFeedback(current => current === feedback ? undefined : current);
    }, Math.max(0, feedback.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [feedback]);

  // Parts of the game that did not change stay the same objects, so nothing that shows them renders.
  // A background check that finds nothing new also keeps the game and the moves it allows.
  // Any other replacement invalidates callbacks before React commits it.
  // Returns whether the game on screen was kept.
  const shown = useRef<PlayerView | undefined>(undefined);
  function setView(received: PlayerView | undefined, automatic = false) {
    readingSource.current = undefined;
    let next = share(shown.current, received);
    if (next && next === shown.current) {
      if (automatic && live.current && !live.current.waiting) return true;
      next = {...next};
    }
    shown.current = next;
    live.current = undefined;
    if (typeof catchUp.current === 'object') catchUp.current = false;
    revoke();
    setWait(previous => previous && next && home && stillWaiting(previous, next, home.name) ? next : undefined);
    setFeedback(undefined);
    replaceView(next);
    return false;
  }
  const names = React.useMemo(() => Object.fromEntries((view?.players ?? []).map(p => [p.color, p.name])), [view?.players]);
  const [operation, setOperation] = useState<Operation | undefined>('read'),
    [error, setError] = useState(''),
    [pending, setPending] = useState<{id: string; interruptedSwitch: boolean}>();
  const busy = operation !== undefined;
  const reading = operation === 'read' || operation === 'alert';
  const [drafts] = useState(() => new SessionDrafts());
  const [kept] = useState(() => new KeptGames());
  useEffect(() => {
    if (home) kept.retain(home.games.map(table => tableKey(endpoint, home.name, table.id)));
  }, [home]);
  const [savedTurn, setSavedTurn] = useState<TurnDraft>();
  const attempts = useRef(new Map<string, ReturnType<typeof attemptedMove>>());
  useEffect(() => {
    void downloadUpdate(token);
  }, [token]);
  const [unconfirmed, setUnconfirmed] = useState('');
  useEffect(() => {
    if (delayed && !unconfirmed && Platform.OS === 'ios') {
      Native.AccessibilityInfo.announceForAccessibility?.('Updates delayed');
    }
  }, [delayed, unconfirmed]);
  const [notice, setNotice] = useState<{decision: string; message: string; drafted?: boolean}>();
  const moveStatus = notice?.message;
  const restoreFor = useRef('');

  // The operation the screen waits for. Leaving the game aborts it, and nothing it finds later reaches the screen.
  const active = useRef<AbortController | undefined>(undefined);

  // Moves still on their way after the player left, by game. Each ends when its answer is in or can no longer come.
  const sending = useRef(new Map<string, Promise<void>>());
  const deviceWrites = useRef(0);

  // Registrations reach the service in the order they were asked for, so the last choice holds.
  const deviceQueue = useRef<Promise<unknown>>(Promise.resolve());
  const sendDevice = (body: object, wanted = () => true) => {
    const sent = deviceQueue.current.then(async () => {
      if (wanted()) await api('/device', body);
    });
    deviceQueue.current = sent.catch(() => {});
    return sent;
  };
  const failedRead = useRef(false);
  const stopUpdates = useRef<(() => void) | undefined>(undefined);
  const catchUp = useRef<boolean | {snapshot: PlayerView; renew?: () => void}>(false);
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const [cycle, restart] = useReducer(n => n + 1, 0);
  const api = <T,>(path: string, body: object = {}, signal?: AbortSignal) => request<T>(token, path, body, signal);
  function showView(id: string, next: PlayerView, {automatic = false, account = home?.name, known = game?.id === id ? shown.current : undefined}: {
    automatic?: boolean; account?: string; known?: PlayerView;
  } = {}) {
    const prior = attempts.current.get(id);
    attempts.current.delete(id);
    setUnconfirmed('');
    if (prior) setError('');
    if (!viewerSeat(next)) {
      setNotice(undefined);
    } else if (prior) {
      setNotice({decision: decisionKey(next), message: moveUpdate(prior, next, 'History'), drafted: draftChanged(prior, next)});
    } else if (game?.id === id && view?.waitingFor?.type === 'initialCards' &&
        next.waitingFor?.type === 'initialCards' && decisionKey(view) !== decisionKey(next)) {
      setNotice({decision:decisionKey(next),message:'Opening choices changed. Review the new deal.'});
    } else {
      setNotice(prev => automatic && prev && prev.decision === decisionKey(next) ? prev : undefined);
    }
    const key = account && tableKey(endpoint, account, id);

    // The list must not tell of a turn that has passed when the player goes back to it.
    const moved = !!known && known.marker !== next.marker;
    setHome(prev => {
      const row = prev?.games.find(table => table.id === id && table.joined);
      const now = row && relisted(row, next, moved);
      return prev && now !== row ? {...prev, games: prev.games.map(table => table === row && now ? now : table)} : prev;
    });
    if (!setView(next, automatic)) setSavedTurn(key ? drafts.restore(key, next) : undefined);
    if (key && shown.current) kept.keep(key, shown.current);
    setDelayed(false);
  }
  async function clear(expired = false) {
    catchUp.current = false;
    restoreFor.current = '';
    drafts.clear();
    kept.clear();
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
    setToken('');
    setHome(undefined);
    leaveGame();
    setPending(undefined);
    await remember(null);
  }
  const run: Run = async (job, kind = 'action') => {
    if (active.current) return;
    if (kind !== 'switch') revoke();
    const operation = active.current = new AbortController();
    const {signal} = operation;
    failedRead.current = false;
    stopUpdates.current?.();
    setOperation(kind);
    setError('');
    try {
      await job(signal);
    } catch (e) {
      if (signal.aborted) return;
      failedRead.current = kind === 'read';
      if (failedRead.current) setDelayed(true);
      if (e instanceof RequestFailure && e.status === 401 && token) await clear(true);
      setError(e instanceof Error ? e.message : 'Please try again.');
    } finally {
      if (!signal.aborted) {
        active.current = undefined;
        setOperation(undefined);
        // A fast operation can batch both busy changes into one render.
        restart();
      }
    }
  };
  const session = useRef(token);
  React.useInsertionEffect(() => {session.current = token;}, [token]);
  const expired = React.useCallback((error: RequestFailure) => {
    // An answer can arrive after its session ended.
    if (session.current !== token) return;

    // Nothing else can succeed in this session, so it ends whatever else is running.
    active.current?.abort();
    active.current = undefined;
    void run(() => Promise.reject(error));
  }, [token]);
  async function loadGame(signal: AbortSignal) {
    try {
      return (await api<{text: string}>('/record', {id: game?.id}, signal)).text;
    } catch (error) {
      if (!signal.aborted && error instanceof RequestFailure && error.status === 401) expired(error);
      throw error;
    }
  }
  const reload = async (signal?: AbortSignal) => {
    setHome(await api<Home>('/home', {}, signal));
    setDelayed(false);
  };
  function showJoined(g: Table, next: PlayerView, account: string, known?: PlayerView) {
    setWait(undefined);
    setGame({...g, joined: true});
    showView(g.id, next, {account, known});
    setScreen('game');
  }
  const open = async (g: Table, account: string, signal: AbortSignal, known?: PlayerView) => {
    // This read also answers a check that leaving the last screen asked for.
    const check = catchUp.current;
    catchUp.current = false;
    try {
      // Read too early, the game could still offer the decision that this move is answering.
      await sending.current.get(g.id);
      if (!g.joined) {
        const {view} = await api<{view?: PlayerView}>('/join', {id: g.id, view: true}, signal);
        if (view) return showJoined(g, view, account);
      }
      showJoined(g, await requestView(token, g.id, known, signal), account, known);
    } catch (e) {
      // After the player left, the next screen has its own check.
      if (!signal.aborted) catchUp.current ||= check;
      throw e;
    }
  };

  // Shows a game from earlier in this session at once. It counts as updating until the service answers,
  // so nothing can be sent from it. A game the list or this phone knows to have changed waits as usual.
  function openListed(g: Table, account: string) {
    const key = tableKey(endpoint, account, g.id);
    const view = attempts.current.has(g.id) ? undefined : kept.read(key);
    if (!view || !listed(g, view) || !drafts.canSwitch(key, view)) return run(signal => open(g, account, signal));
    return run(async signal => {
      showJoined(g, view, account);
      try {
        await open(g, account, signal, view);
      } catch (e) {
        if (signal.aborted || e instanceof RequestFailure && e.status === 401) throw e;
        if (refused(e)) return dropGame(g.id, account, e);

        // The game stays on screen as it does when the app returns without a connection.
        failedRead.current = true;
        setDelayed(true);
      }
    }, 'read');
  }
  function startSetup(id?:string) {
    setAllFriends(false);
    if (!id && !home?.automaticTitles) {
      setMatch(undefined);
      setScreen('new');
      return;
    }
    run(async signal => {
      const latest = await api<Home>('/home', {}, signal);
      const previous = latest.games.find(item => item.id === id);
      const next = previous && rematch(previous, latest.name);
      if (id && (!next || (next.computers.length && !latest.supportsComputers))) {
        return setError('This game is unavailable for a rematch.');
      }
      setHome(latest);
      setGame(undefined);
      setView(undefined);
      catchUp.current = false;
      setMatch(next);
      setScreen('new');
    }, 'read');
  }
  const leaveGame = () => {
    setScreen('home');
    setGame(undefined);
    setView(undefined);
  };

  // A game the service refuses does not stay on screen, whichever read finds out.
  function dropGame(id: string, account: string, error: Error) {
    kept.drop(tableKey(endpoint, account, id));
    leaveGame();
    setDelayed(false);

    // The reason stays when the list loads.
    failedRead.current = false;
    setError(error.message);
    catchUp.current = true;
  }
  // Ignores the second tap on a control that led here, such as Games.
  const unlessRepeat = (choose: () => void) => (event?: Native.GestureResponderEvent) => {
    if (!event || !pointerPress(event) || !pressGuard.captureRepeat(event)) choose();
  };
  const back = async () => {
    if (switching.current) {
      revoke();
      await switching.current;
    }
    active.current?.abort();
    active.current = undefined;
    setOperation(undefined);
    setPending(undefined);
    stopUpdates.current?.();
    leaveGame();
    setError('');

    // The last lobby stays usable while the check for changes runs behind it.
    catchUp.current = true;
    restart();
  };
  const offered = useRef(-1);
  useEffect(() => {
    if (!link || !home || !foreground || busy || active.current || screen === 'home' || offered.current === arrival) return;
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
  }, [arrival,link,home,foreground,busy,screen,cycle]);
  const refresh = () =>
    run(async signal => {
      if (screen !== 'game' || !game) return reload(signal);
      try {
        showView(game.id, await requestView(token, game.id, shown.current, signal));
      } catch (e) {
        if (!home || !refused(e)) throw e;
        dropGame(game.id, home.name, e);
      }
    }, 'read');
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
        restoreFor.current = result.home.name;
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
  function queueAlert(id: string) {
    dismissWait();
    setPending(id ? {id, interruptedSwitch: !!switching.current} : undefined);
  }
  useEffect(() => {
    if (nativeAlerts) return listen(queueAlert);
  }, [nativeAlerts]);
  useEffect(() => {
    if (!pending || !home || busy || active.current) return;
    setPending(undefined);
    run(async signal => {
      const read = async () => {
        await sending.current.get(pending.id);
        return api<PlayerView>('/view', {id: pending.id}, signal);
      };
      const [lobby, view] = [api<Home>('/home', {}, signal), read()];
      view.catch(() => {});
      const latest = await lobby;
      if (latest.name !== home.name) leaveGame();
      setHome(latest);
      const table = latest.games.find((g) => g.id === pending.id && g.joined);
      if (table) {
        try {
          showJoined(table, await (latest.name === home.name ? view : read()), latest.name);
        } catch (e) {
          if (!refused(e)) throw e;
          if (table.id === game?.id) return dropGame(table.id, latest.name, e);
          kept.drop(tableKey(endpoint, latest.name, table.id));
          throw e;
        }
      } else {
        const gone = new Error('This alert is no longer available for this account.');
        if (pending.id !== game?.id) throw gone;
        dropGame(pending.id, latest.name, gone);
      }
    }, pending.id === game?.id ? 'read' : 'alert');
  }, [pending, home, busy, cycle, game?.id]);
  useLayoutEffect(() => {
    let visible = AppState.currentState === 'active';
    activePeriod.current = visible ? Symbol() : undefined;
    setForeground(visible);
    const listener = AppState.addEventListener('change', (state) => {
      if (visible === (state === 'active')) return;
      visible = state === 'active';
      activePeriod.current = visible ? Symbol() : undefined;
      setForeground(visible);
      if (!visible) {
        dismissWait();
        setFeedback(undefined);
        stopUpdates.current?.();
      } else if (startup === 'offline' || startup === 'storage') void reconnect();
      else if (token) {
        catchUp.current = true;
        restart();
      }
    });
    return () => listener.remove();
  }, [token, startup]);
  const finished = view?.game.phase === 'end' || !!view?.closed;
  const interruptedSwitch = !!pending?.interruptedSwitch;
  useLayoutEffect(() => {
    if (!foreground || busy || active.current || !token || interruptedSwitch) return;
    if (screen === 'new') {
      if (catchUp.current && home?.automaticTitles) void run(reload, 'read');
      catchUp.current = false;
      return;
    }
    const resume = catchUp.current;
    if ((finished || screen === 'settings') && !resume && !failedRead.current && !delayed) return;
    const id = game?.id;
    const marker = id ? view?.marker : home?.marker;
    const needsView = !!resume || delayed || failedRead.current || (id !== undefined && attempts.current.has(id));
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
    const stop = followChanges(token, id, marker, needsView, async (signal, recovering, answer) => {
      if (id) {
        readingSource.current = signal;
        if (!live.current?.delayed) revoke();
        const known = shown.current;
        let next: PlayerView;
        try {
          next = answer ? currentView(answer, known) : await requestView(token, id, known, signal);
        } catch (e) {
          if (signal.aborted || !home || !refused(e)) throw e;
          dropGame(id, home.name, e);
          return null;
        }
        const check = typeof catchUp.current === 'object' ? catchUp.current : undefined;
        if (check && (!home || !sourceUpdate(check.snapshot, next, home.name))) {
          throw new Error('Couldn’t check this game.');
        }
        if (accept(signal)) {
          if (check?.renew) check.renew();
          else if (next.waitingFor && (check || live.current?.waiting)) pressGuard.protectDecision();
          showView(id, next, {automatic: true});
        }
        return next.game.phase === 'end' || next.closed ? null : next.marker;
      }
      const next = await request<Home>(token, '/home', {}, signal);
      const includeSettings = screen === 'settings' || recovering || catchUp.current || failedRead.current;
      if (accept(signal)) {
        // Device registration can complete independently, including between retries.
        const deviceChanged = deviceVersion !== deviceWrites.current;
        deviceVersion = deviceWrites.current;
        setHome(prev => {
          if (!prev) return next;
          if (includeSettings) return deviceChanged ? {...next, enabled: prev.enabled} : next;
          return {...prev, games: next.games, pending:next.pending, supportsComputers:next.supportsComputers, supportsStackRanking:next.supportsStackRanking, supportsFastMode:next.supportsFastMode, automaticTitles:next.automaticTitles, supportsLinks:next.supportsLinks, supportsClose:next.supportsClose, marker: next.marker, simulatedAlerts: next.simulatedAlerts};
        });
      }
      return screen === 'settings' ? null : next.marker;
    }, expired, late => {
      if (late && !live.current?.delayed) {
        revoke();
        live.current = undefined;
      }
      setDelayed(current => late && typeof current === 'string' ? 'switch' : late);
    }, () => id && shown.current?.version);
    stopUpdates.current = stop;
    return () => {
      stop();
      stopUpdates.current = undefined;
    };
  }, [token, screen, game?.id, foreground, busy, cycle, finished, interruptedSwitch]);

  const waiting = !!wait && wait === view && foreground && !pending && !unconfirmed;
  const eligible = waiting && delay !== true && (!busy || operation === 'switch');
  useEffect(() => {
    if (!eligible || !turn || !game || !home || !view || !token || live.current !== source) return;
    if (!delayed && readingSource.current && !readingSource.current.aborted) return;
    const {id} = game;
    const snapshot = view;
    const account = home.name;
    const controller = new AbortController();
    checking.current = controller;
    const {signal} = controller;
    const current = () => !signal.aborted && live.current === source && !attempts.current.has(id);
    function refreshSource(renew?: () => void) {
      revoke();
      catchUp.current = {snapshot, renew};
      restart();
    }
    if (delay === 'retry') {
      setOffer({message: 'Checking games…', action: {label: 'Next game'}});
      return () => controller.abort();
    }
    if (delay === 'switch') {
      setOffer({message: 'Couldn’t check this game.', announce: true, action: {label: 'Retry', press(event, began) {
        if (!current() || active.current) return;
        const renew = pressGuard.acceptSwitch(pressTime(event), event.nativeEvent, began);
        if (!renew) return;
        setDelayed('retry');
        refreshSource(renew);
      }}});
      return () => controller.abort();
    }
    const canSwitch = (target: string, candidate?: PlayerView) => !blocked.has(target) && !attempts.current.has(target) &&
      !sending.current.has(target) &&
      drafts.canSwitch(tableKey(endpoint, account, target), candidate);
    let timer: ReturnType<typeof setTimeout>;
    let displayed: NextGameOffer | undefined;

    function scheduleCount() {
      clearTimeout(timer);
      timer = setTimeout(() => void count(), 90000);
    }
    function publish(row?: NextGameOffer) {
      displayed = row;
      setOffer(row);
      scheduleCount();
    }
    function checkingGames(tapped: boolean) {
      clearTimeout(timer);
      displayed = undefined;
      setOffer(tapped ? {message: 'Checking games…', action: {label: 'Next game'}} : recount);
    }
    function block(target: string, tapped: boolean) {
      blocked.add(target);
      orderChanged.current = false;
      publish(tapped ? {message: 'Go back to My games to open the next game.', announce: true} : undefined);
    }
    function retry() {
      const row: NextGameOffer = {message: 'Couldn’t check games.', announce: true, action: {label: 'Retry', press(event, began) {
        if (!current() || active.current || displayed !== row) return;
        const renew = pressGuard.acceptSwitch(pressTime(event), event.nativeEvent, began);
        if (renew) void count(renew);
      }}};
      publish(row);
    }
    function ready(queue: {count: number; first?: string}, changed = false) {
      const {first, count: total} = queue;
      if (!first) {
        orderChanged.current = false;
        return publish();
      }
      if (!canSwitch(first)) return block(first, changed);
      if (changed) orderChanged.current = true;
      const label = 'Your move in ' + total + (total === 1 ? ' game' : ' games');
      const row: NextGameOffer = {
        message: orderChanged.current ? 'Order changed. Tap again.\n' + label : label,
        announce: changed,
        action: {label: 'Next game', press(event, began) {
          if (!current() || active.current || displayed !== row) return;
          const renew = pressGuard.acceptSwitch(pressTime(event), event.nativeEvent, began);
          if (!renew) return;
          orderChanged.current = false;
          checkingGames(true);
          switching.current = run(() => verify(first, renew), 'switch').finally(() => {switching.current = undefined;});
        }},
      };
      publish(row);
    }
    async function count(renew?: () => void) {
      if (!current() || active.current) return;
      checkingGames(!!renew);
      try {
        const latest = await request<Home>(token, '/home', {}, signal);
        if (!current()) return;
        if (sourceTurn(latest, account, id)) {
          setWait(undefined);
          return refreshSource(renew);
        }
        const queue = nextGames(latest, account, id, snapshot);
        if (queue) return ready(queue);
      } catch (error) {
        if (!current()) return;
        if (error instanceof RequestFailure && error.status === 401) return expired(error);
      }
      if (renew) retry();
      else scheduleCount();
    }
    async function verify(first: string, renew: () => void) {
      try {
        const result = await checkNextGame({token, account, id, first, source: snapshot, signal, current, canSwitch,
          onRefused: refusedId => kept.drop(tableKey(endpoint, account, refusedId))});
        if (!current() || !result) return;
        switch (result.kind) {
          case 'source':
            renew();
            return showView(id, result.view);
          case 'changed': return ready(result, true);
          case 'blocked': return block(result.id, true);
          case 'refused':
            if (result.id === id) return dropGame(id, account, result.error);
            return retry();
          case 'failed':
            if (result.source) {
              failedRead.current = true;
              return setDelayed('switch');
            }
            return retry();
          case 'open':
            if (!canSwitch(first, result.view)) return block(first, true);
            renew();
            return showJoined(result.table, result.view, account);
        }
      } catch (error) {
        if (!current()) return;
        if (error instanceof RequestFailure && error.status === 401) throw error;
        retry();
      }
    }
    if (switching.current) void switching.current.then(() => count());
    else void count();
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [eligible, turn, source, delay]);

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
            device => sendDevice({device}, isCurrent), isCurrent);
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

    // Whatever ends the registration, an opt-out here aside, the next return to the app may restore it.
    restoreFor.current = home.name;
    void previousAlerts.remember(home.name);
    let current = true;
    const stop = watchDevice(async (device) => {
      await sendDevice({device, refresh: true}, () => current);
      if (!device && current) {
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
      await changeAlerts(home, enable, register,
        (path, body) => path === '/device' ? sendDevice(body) : api(path, body), previousAlerts.remember);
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
  const alertsBlocked = Platform.OS !== 'ios' ? 'Turn notifications only work in the iPhone app.'
    : !home?.pushAvailable ? 'The game server can’t send notifications right now.'
    : alertOffer.denied ? alertsDeniedMessage : undefined;
  const mutes = screen === 'settings' && home && (!home.beta || home.pushAvailable) ? muteRows(home) : [];
  const settings = screen === 'settings' && home && (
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
          onOpen={queueAlert}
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
            value={home.enabled && !alertsBlocked}
            disabled={busy || !!alertsBlocked}
            detail={alertsBlocked ?? 'Notify me when I need to make a choice.'}
            onChange={setAlerts}
          />
          {alertOffer.denied && deviceSettings}
        </View>
      )}
      {(!home.beta || home.pushAvailable) && <View style={s.panel}>
        <Text style={s.label}>Reminder preferences</Text>
        <Text style={s.text}>{home.pilot ? 'Simulate one reminder after' : 'Remind me once after'}</Text>
        <View style={[s.row, {flexWrap: 'wrap'}]}>
          {[0, 12, 24, 48].map((n) => (
            <Control
              key={n}
              testID={`reminder.${n}`}
              accessibilityRole="radio"
              aria-checked={home.reminder === n}
              onPress={() => preferences(n, home.sleep)}
              disabled={busy}
              style={[s.icon, {flexGrow: 1, paddingHorizontal: 8}]}
            >
              <Text style={{fontWeight: '600', color: home.reminder === n ? c.cyan : c.muted}}>
                {n ? n + 'h' : 'Off'}
              </Text>
            </Control>
          ))}
        </View>
        <Toggle
          value={home.sleep}
          disabled={busy}
          title="Quiet hours"
          detail="Pause alerts from 10 PM to 8 AM local time."
          onChange={(v) => preferences(home.reminder, v)}
        />
      </View>}
      {!!mutes.length && <View style={s.panel}>
        <Text style={s.label}>Mute a game</Text>
        {mutes.map(({game: g, name, detail, label}) => (
          <Toggle
            key={g.id}
            value={g.muted}
            title={name}
            label={label}
            detail={detail}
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
  const playing = screen === 'game' && !!home && !!game && !!view;
  // During a game, show this at the bottom of the list so no control moves when it appears.
  const messages = (
    <>
      {screen === 'game' && !!moveStatus && !error && <MoveNotice message={moveStatus} drafted={notice?.drafted} dismiss={() => setNotice(undefined)} />}
      {!!error && (
        <Control
          accessibilityRole="alert"
          accessibilityLabel={error}
          accessibilityHint="Dismisses this message."
          style={[s.notice, {backgroundColor: c.error}]}
          onPress={guardNextPress(() => setError(''))}>
          <Text style={[s.text, {flex: 1}]}>{error}</Text>
          <Ionicons name="close" color={c.white} size={19} />
        </Control>
      )}
    </>
  );

  // The session and the lobby load while the fonts do.
  if (!ready) {
    return (
      <View style={[s.page, {justifyContent: 'center'}]}>
        <ActivityIndicator color={c.hot} />
      </View>
    );
  }
  return (
    <SafeAreaView style={s.page} edges={playing ? ['top', 'left', 'right'] : undefined}>
      {!playing && <Backdrop />}
      <StatusBar style="light" />
      <KeyboardRoom>
        {home && screen !== 'game' && (
          <View testID="lobby.header" style={[s.row, {paddingHorizontal: 16, paddingVertical: 10}]}>
            {screen === 'home' ? (
              <View aria-hidden><Ionicons name="planet" color={c.hot} size={27} /></View>
            ) : (
              <Tool label="Back to games" icon="chevron-back" onPress={back} disabled={operation === 'action'} />
            )}
            <Text
              testID={screen === 'settings' ? 'settings.heading' : undefined}
              style={[s.head, {flex: 1}]}
              numberOfLines={2}
            >
              {title}
            </Text>
            {screen === 'new' && <Control style={[s.controlRow, {maxWidth: '45%'}]} disabled={busy}
              accessibilityRole="button" accessibilityLabel={allFriends ? 'Fewer' : 'Friends'} accessibilityState={{expanded: allFriends}}
              onPress={() => {
                setupScroll.current?.scrollTo({y:0,animated:false});
                setAllFriends(value => !value);
              }}>
              <Ionicons name="people-outline" size={19} color={c.mint}/>
              <Text style={[s.text,{color:c.mint,flexShrink:1}]}>{allFriends ? 'Fewer' : 'Friends'}</Text>
            </Control>}
            {screen === 'home' && <Tool label="Friends" icon="people-outline" disabled={busy}
              onPress={unlessRepeat(() => setScreen('friends'))} />}
            {busy && <ActivityIndicator color={c.hot} />}
            {(hosted && screen === 'settings') && (
              <Tool label="Refresh" icon="refresh-outline" onPress={refresh} disabled={busy} />
            )}
            {screen === 'home' && (
              <Tool
                label="Settings"
                icon="settings-outline"
                onPress={unlessRepeat(() => setScreen('settings'))}
                disabled={busy}
              />
            )}
          </View>
        )}
        {!playing && messages}
        <GameStage>{playing && (
          <LoadGame value={loadGame}><PlaySession recapPreference={recapPreference}
            service={endpoint} account={home.name} table={game.id}
            onWaiting={eligible ? onWaiting : undefined}
            nextGame={eligible ? offer : waiting ? recount(offer) : undefined}
            switching={operation === 'switch'}
            notice={(moveStatus || error || view.computerStatus || view.closed) ? <>
              {messages}
              {view.closed && <Text style={s.muted}>This game was closed by the host.</Text>}
              {view.computerStatus === 'playing' && <Text style={s.muted}>Computers are playing…</Text>}
              {view.computerStatus === 'paused' && viewerSeat(view) && (
                <View style={s.panel}>
                  <Text style={s.text}>Computer turn paused. Your last move is saved.</Text>
                  <RetryComputer view={view} busy={!!delayed || busy && !reading} reading={reading} retry={() => live.current === source && !failedRead.current && run(async signal => {
                    kept.drop(tableKey(endpoint, home.name, game.id));
                    const next = await api<PlayerView>('/retry-computer', {id: game.id, marker: view.marker}, signal).catch(error => {
                      if (!(error instanceof RequestFailure) || error.status !== 409) throw error;

                      // The computers went on in the meantime. Retry stays off until the current turn is read.
                      return api<PlayerView>('/view', {id: game.id}, signal).catch(failure => {
                        if (signal.aborted || failure instanceof RequestFailure && failure.status === 401) throw failure;
                        if (refused(failure)) dropGame(game.id, home.name, failure);
                        else {
                          catchUp.current = true;
                          setDelayed(true);
                        }
                      });
                    });
                    if (next) showView(game.id, next);
                  }, 'retry')} />
                </View>
              )}
            </> : undefined}
            attemptedAction={unconfirmed}
            onBack={back}
            onRefresh={async () => {
              if (live.current === source) await refresh();
            }}
            onPreviewFailure={error => {
              const recovery = previewRecovery(error instanceof RequestFailure || error instanceof StaleTurnError ? error.status : undefined);
              if (recovery === 'signin' && error instanceof RequestFailure) expired(error);

              // The player may have left this game, or opened another, before the answer came.
              if (recovery === 'refresh' && live.current === source) void refresh();
              return recovery;
            }}
            onPreview={actions => live.current === source && !busy && hasRequest(view) && viewerSeat(view) ?
              api('/preview', {id: game.id, requestId: view.requestId, actions}) : Promise.reject(new StaleTurnError())}
            onRematch={() => startSetup(game.id)}
            delayed={delayed}
            title={gameLabel(game, home.name)}
            history={route => <Activity {...route} id={game.id} token={token} spaces={view.game.spaces}
              names={names}
              view={view} revision={view.version || view.marker || view}
              foreground={foreground && !busy} expired={expired} />}
            initial={savedTurn}
            confirmMove={unconfirmed ? refresh : undefined}
            save={value => {
              if (live.current === source && viewerSeat(view)) drafts.save(tableKey(endpoint, home.name, game.id), view, value);
            }}
            view={view}
            feedback={feedback}
            busy={busy}
            refreshing={reading}
            answering={operation === 'action'}
            onSubmit={(action, title, accepted) => {
              if (!hasRequest(view) || !viewerSeat(view) || live.current !== source || delayed || failedRead.current || attempts.current.has(game.id)) return;
              return run(async signal => {
                const period = activePeriod.current;
                const prior = interruption.current;
                const command: typeof action = JSON.parse(JSON.stringify(action));
                const submitted = {id: game.id, requestId: view.requestId, action: command};
                setFeedback(undefined);
                setNotice(undefined);
                let next: PlayerView;
                kept.drop(tableKey(endpoint, home.name, game.id));

                const move = api<PlayerView>('/move', submitted);

                // A move that is on its way when the player leaves can still arrive. The next opening finds out.
                signal.addEventListener('abort', () => {
                  const attempt = attemptedMove(view, title);
                  attempts.current.set(game.id, attempt);
                  const sent = move.then(() => {
                    if (attempts.current.get(game.id) === attempt) attempts.current.delete(game.id);
                  }, error => {
                    if (error instanceof RequestFailure && error.status === 401) expired(error);
                  }).then(() => {
                    if (sending.current.get(game.id) === sent) sending.current.delete(game.id);
                  });
                  sending.current.set(game.id, sent);
                });
                try {
                  next = await move;
                } catch (e) {
                  if (live.current !== source) return;
                  if (!moveNeedsRefresh(e)) throw e;
                  // Keep the guard even if the conflict refresh itself fails.
                  attempts.current.set(game.id, attemptedMove(view, title));
                  setUnconfirmed(title || 'Your move');
                  if (!(e instanceof RequestFailure) || e.status !== 409) return;
                  const fresh = await api<PlayerView>('/view', {id: game.id}, signal).catch(error => {
                    if (live.current === source) throw error;
                  });
                  if (fresh && live.current === source) showView(game.id, fresh);
                  return;
                }
                if (live.current !== source) return;
                const expiresAt = Date.now() + 3000;
                try {
                  accepted?.();
                } finally {
                  showView(game.id, next);
                }
                if (period && period === activePeriod.current && prior === interruption.current &&
                    confirmedWait(view, next, home.name, submitted.requestId)) {
                  orderChanged.current = false;
                  setOffer(undefined);
                  setWait(shown.current);
                }
                if (hosted && period && period === activePeriod.current) {
                  const result = moveFeedback(view, next, home.name, submitted);
                  if (result) setFeedback({...result, expiresAt});
                }
              });
            }}
          /></LoadGame>
        )}</GameStage>
        {!playing && (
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
                join={home.supportsLinks ? () => setPaste(true) : undefined}
                close={home.supportsClose ? (g) => run(async () => {
                  await api('/close', {id: g.id});
                  await reload();
                }) : undefined}
                seats={g => <OpenGame key={g.id} home={home} game={g} run={run} api={api} reload={reload} busy={busy}/>}
                home={home}
                busy={busy}
                create={() => startSetup()}
                open={g => openListed(g, home.name)}
              >
                {delayed && <View style={[s.panel, s.row, {paddingVertical: 4}]}>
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
                  <Button disabled={busy || !link} label="Join game" onPress={() => run(async signal => {
                    const result = await api<{id:string}>('/claim', {link});
                    setInviteUrl(current => current === inviteUrl ? '' : current);
                    setPaste(false);
                    const next = await api<Home>('/home');
                    setHome(next);
                    // Opening also accepts a reserved seat in a game that already started.
                    const started = next.games.find(g => g.id === result.id && !g.offline);
                    if (started) await open(started, next.name, signal);
                  })} />
                  <Button soft disabled={busy} label="Cancel" onPress={() => {setInviteUrl(''); setPaste(false);}}/>
                </View>}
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
      </KeyboardRoom>
    </SafeAreaView>
  );
}

// Holds the open game.
//
// Taking a game apart takes several frames, so an iPhone draws the lobby first.
function GameStage({children: game}: {children: React.ReactNode}) {
  const open = !!game;
  const [visit, setVisit] = useState({open, count: 0});
  if (open !== visit.open) setVisit({open, count: visit.count + Number(open)});
  const size = useRef<{width: number; height: number}>(undefined);
  const last = useRef<React.ReactNode>(undefined);
  const [, clear] = useState(0);
  const cover = useMemo(() => new Cover(), [visit.count]);
  useLayoutEffect(() => {
    if (Platform.OS !== 'ios') return;
    if (game) {
      last.current = game;
      return;
    }
    if (!last.current) return;

    // Sheets and the keyboard are drawn above the lobby, so they cannot wait with the rest of the game.
    cover.set(true);
    Keyboard.dismiss();
    return afterScreen(() => {
      last.current = undefined;
      clear(n => n + 1);
    });
  }, [game]);
  if (Platform.OS !== 'ios') return game;
  if (!game && !last.current) return;

  // The last size stays, so nothing in the hidden game is laid out again.
  return <View key={visit.count} collapsable={false} pointerEvents={open ? 'auto' : 'none'} aria-hidden={!open}
    onLayout={open ? event => {size.current = event.nativeEvent.layout;} : undefined}
    style={open ? s.wrap : {position: 'absolute', top: 0, left: 0, ...size.current, transform: [{translateX: '100%'}]}}>
    <LeftGame value={cover}><Covered value={false} by={cover}>{game || last.current}</Covered></LeftGame>
  </View>;
}

// Makes room for the iPhone keyboard once it is in place.
//
// `KeyboardAvoidingView` animates the layout, which leaves no time to draw a tap until the keyboard has arrived.
function KeyboardRoom({children}: {children: React.ReactNode}) {
  const [bottom, setBottom] = useState(0);

  // The top edge of the keyboard. It is 0 without one, and when Reduce Motion makes the keyboard fade in.
  const [keyboard, setKeyboard] = useState(0);
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    const place = ({endCoordinates}: KeyboardEvent) => setKeyboard(endCoordinates.screenY);
    const clear = () => setKeyboard(0);

    // Closing the keyboard while it still rises can report that it is up after it began to leave.
    const listeners = [
      Keyboard.addListener?.('keyboardDidShow', place),
      Keyboard.addListener?.('keyboardDidChangeFrame', place),
      Keyboard.addListener?.('keyboardWillHide', clear),
      Keyboard.addListener?.('keyboardDidHide', clear),
    ];
    return () => listeners.forEach(listener => listener?.remove());
  }, []);
  return <View style={[s.wrap, {paddingBottom: Math.max(0, bottom - (keyboard || bottom))}]}
    onLayout={({nativeEvent: {layout}}) => setBottom(layout.y + layout.height)}>{children}</View>;
}

export default function App() {
  const scale = phoneScale(useWindowDimensions().width);
  const [loaded, error] = useFonts({Prototype: boardArt.font, ...Ionicons.font});
  return (
    <SafeAreaProvider>
      <PhoneScale value={scale}><AppContent ready={loaded || !!error} /></PhoneScale>
    </SafeAreaProvider>
  );
}
