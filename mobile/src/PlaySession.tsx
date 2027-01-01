import {opponents} from './activitySummary';
import React, {useState} from 'react';
import {PhoneScale} from './Phone';
import {c, phoneScale} from './design';
import * as RN from 'react-native';
import {GameSwipes, Swipes} from './gameSwipes';
import Play, {type Browsing} from './Play';
import {StockState, UnderStock} from './StockTable';
import {TabLists, TabViewport} from './TabViewport.tsx';
import {Covered, useLatest} from './cover';
import {preference, SheetVisibility} from './navigation';
import {decisionKey, PressGuard, pressGuard, tableKey} from './turnDraft';
import {handDefaults} from './filterCards';
import type {GridAnchor} from './Mosaic';
import {turnOptions} from './cardGuide';
import {draftPrompt, marsComplete} from './turnGuide';
import type {PlacementLink} from './presentation';
import {viewerSeat, type PlayerView} from './game';

type RecapPreference = (key: string, value?: string) => string | null | undefined;

function useRecap(view: PlayerView, decision: string, locate: (target: PlacementLink) => void, identity: string, preference?: RecapPreference) {
  const {turnWindow} = view;
  const current = view.game.generation;
  const valid = Number.isSafeInteger(current) && current > 0;
  const key = turnWindow?.boundary ?? turnWindow?.scope;
  const rows = React.useMemo(() => opponents(view), [view]);
  const last = rows.at(-1);

  // Each Recap has its own boundary. An earlier service gives none, so there the lines tell one Recap from the next.
  // A pending play can gain public effects without adding another opponent row.
  const marker = turnWindow?.boundary ?? JSON.stringify([key, last?.generation, last?.ordinal, last?.timestamp,
    rows.filter(e => e.history?.effects).length]);
  const waiting = !view.waitingFor;
  const [prior, remember] = useState({generation: valid ? current : 0, key, waiting, reset: 0});
  const known = (value?: string | null) => value === 'full:' + marker || value === 'hidden:' + marker ? value : undefined;

  // What the player changed about this Recap: opened in full on a turn, or hidden while waiting. Neither affects the other.
  const [choice, choose] = useState(() => key ? known(preference?.(identity)) : undefined);
  const generation = valid ? current : prior.generation;
  const reset = key !== prior.key || generation < prior.generation;
  if (reset || generation !== prior.generation || waiting !== prior.waiting) {
    remember({generation, key, waiting, reset: prior.reset + Number(reset)});
    if (reset || (!waiting && !known(choice))) choose(undefined);
  }

  // Recap starts short above the turn buttons, and in full while waiting, where nothing else has to stay in view.
  // A choice that opens by itself, such as research, comes first. Its Recap starts folded.
  const asked = !waiting && !turnOptions(view)?.length;
  const [unfolded, unfold] = useState<string>();
  const full = asked ? unfolded === decision : waiting ? !choice?.startsWith('hidden:') : !!choice?.startsWith('full:');
  const toggle = useLatest(() => {
    if (asked) return unfold(full ? undefined : decision);
    const next = full !== waiting ? '' : (waiting ? 'hidden:' : 'full:') + marker;
    choose(next);
    if (key) preference?.(identity, next);
  });
  const {reset: count} = prior;
  const empty = !rows.length && !turnWindow?.incomplete;
  return React.useMemo(() => ({reset: count, full, empty, locate, toggle}), [count, full, empty, locate, toggle]);
}

export type RecapState = ReturnType<typeof useRecap>;

const {AccessibilityInfo, AppState, Platform, View, useWindowDimensions} = RN;

type PlayProps = React.ComponentProps<typeof Play>;
type Navigation = 'onActivity' | 'clearPlacement' | 'covered';
type Props = Omit<PlayProps, Navigation | 'sheet' | 'recap' | 'stock'> & Partial<Pick<PlayProps, Navigation>> & {
  recapPreference?: RecapPreference;
  history?: (route: {visible: boolean; direct: boolean; locate: (target: PlacementLink) => void; clearance: number}) => React.ReactNode;
};

// A renewed decision resets the form. Only a change of viewer or table resets browsing.
export default function PlaySession({service, account, table, ...props}: Props & {
  service: string; account: string; table: string;
}) {
  const {color, thisPlayer} = props.view;
  const identity = [tableKey(service, account, table), props.view.game.spectatorId, props.view.id, color, thisPlayer.name];
  return <Session key={JSON.stringify(identity)} identity={JSON.stringify([tableKey(service, account, table), color])} {...props} />;
}

function newSeat() {
  const anchor: GridAnchor = {offset: 0};
  const browsing: Browsing = {boards: new Map(), lastStep: new PressGuard()};
  return {filters: handDefaults, anchor, browsing};
}

function Session(props: Props & {identity: string}) {
  const [{filters, anchor, browsing}, setSeat] = useState(newSeat);
  const seated = viewerSeat(props.view);
  const change = React.useCallback((filters: typeof handDefaults) =>
    setSeat(seat => seat.anchor === anchor ? {...seat, filters} : seat), [anchor]);
  const request = decisionKey(props.view);
  const decision = JSON.stringify([seated, request]);
  const drafting = !!draftPrompt(props.view);
  const [prior, setPrior] = useState({decision, key: 0, waiting: !props.view.waitingFor, drafting, seated});
  const [history, setHistory] = useState<boolean>();

  // Keep the browsing surfaces and a returning draft list mounted across decisions.
  if (decision !== prior.decision) {
    const {tab, side} = browsing;
    const reading = tab === 2 && side === 'hand' && prior.waiting || tab === 4 && browsing.rosterSeat === null;
    const keep = tab === 1 || prior.seated === seated && (reading || prior.drafting && drafting);
    if (prior.seated !== seated) {
      setSeat(newSeat());
      setHistory(undefined);
    }
    setPrior({decision, key: keep ? prior.key : prior.key + 1, waiting: !props.view.waitingFor, drafting, seated});
  }
  const [top, setTop] = useState(0);
  const [noticeHeight, measureNotice] = useState(0);
  const [clearance, setClearance] = useState(0);
  const [sheet, setSheet] = useState(false);
  const [table] = useState(() => new StockState());
  const [lists] = useState(() => new Set<() => void>());
  const [direct, setDirect] = useState(false);
  const [placement, setPlacement] = useState<PlacementLink>();
  const recap = useRecap(props.view, request, setPlacement, props.identity, props.recapPreference);
  const {game} = props.view;
  const complete = [game.temperature, game.oxygenLevel, game.oceans].every(Number.isFinite) ? marsComplete(game) : undefined;
  const previous = React.useRef(complete);
  React.useEffect(() => {
    if (previous.current === false && complete) AccessibilityInfo.announceForAccessibility?.('Mars is terraformed!');
    previous.current = complete;
  }, [complete]);
  const {width, height, fontScale} = useWindowDimensions();
  const [swipes] = useState(() => {
    if (Platform.isTV) return;
    if (Platform.OS === 'ios' && !Platform.isPad && !Platform.isVision && !Platform.isMacCatalyst) return new Swipes();
    if (Platform.OS === 'android' && Math.min(width, height) < 600) return new Swipes();
  });
  React.useLayoutEffect(() => {
    if (swipes) swipes.windowWidth = width;
  }, [swipes, width]);

  // The tabs answer a swipe during a check, just as they answer a tap.
  const moving = props.busy && !props.refreshing;
  React.useLayoutEffect(() => {
    if (!swipes) return;
    swipes.blocked = !!props.covered || moving || sheet;

    // Closing a sheet or changing the header can be part of a committed tab switch.
    return swipes.cancel;
  }, [swipes, props.covered, moving, sheet, top, clearance]);
  React.useLayoutEffect(() => {
    if (!swipes) return;
    swipes.under = table;
    return table.subscribe(swipes.cancel);
  }, [swipes, table]);
  React.useLayoutEffect(() => swipes?.interrupt, [swipes, props.covered, moving, decision, width, height, fontScale]);
  React.useLayoutEffect(() => {
    if (!swipes) return;
    const reader = preference('screenReaderChanged', AccessibilityInfo?.isScreenReaderEnabled, enabled => {
      swipes.interrupt();
      swipes.reader = enabled !== false;
    });
    if (!reader) return;
    swipes.active = !AppState || AppState.currentState === 'active';
    const state = AppState?.addEventListener?.('change', value => {
      swipes.interrupt();
      swipes.active = value === 'active';
    });

    // A change can interrupt a drag even when motion is disabled.
    const changes = ['reduceMotionChanged', 'reduceTransparencyChanged', 'darkerSystemColorsChanged'] as const;
    const subscriptions = changes.map(name => {
      try {
        return AccessibilityInfo?.addEventListener?.(name, swipes.interrupt);
      } catch {
        return undefined;
      }
    });
    return () => {
      state?.remove();
      reader();
      subscriptions.forEach(subscription => subscription?.remove());
    };
  }, [swipes]);
  const responders = swipes?.handlers ?? {onStartShouldSetResponderCapture: pressGuard.captureRepeat};
  const hand = React.useMemo(() => ({filters, change, anchor}), [filters, change, anchor]);
  const clearPlacement = useLatest(() => {
    setPlacement(undefined);
    props.clearPlacement?.();
  });
  const onActivity = useLatest((visible: boolean = true, link: boolean = false) => {
    if (visible) props.onActivity?.();
    setDirect(link);
    setHistory(visible);
  });
  const historyInset = clearance + (props.notice ? noticeHeight : 0);
  return <PhoneScale value={phoneScale(width)}><SheetVisibility value={setSheet}><GameSwipes value={swipes}><TabLists value={lists}><View style={{flex: 1}} {...responders}>
    {/* Safari can read a title and the next line as a street name, for example Greenery Place. */}
    {Platform.OS === 'web' && <style href="game-text" precedence="default">{`
      a[x-apple-data-detectors], a[href^="x-apple-data-detectors:"] {
        color: inherit !important;
        text-decoration: none !important;
      }
    `}</style>}
    {history !== undefined && props.history && (
      <UnderStock table={table} hidden={!history}
        style={[{position: 'absolute', top, left: 0, right: 0, bottom: 0},
          !history && (Platform.OS === 'web' ? {visibility: 'hidden'} as object : {opacity: 0})]}>
        <Covered value={!history || !!props.covered} by={table}>
          <TabViewport clearance={historyInset}>
            {props.history({visible: history, direct, locate: setPlacement, clearance: historyInset})}
          </TabViewport>
          {props.notice && <View style={{position: 'absolute', left: 0, right: 0, bottom: clearance, backgroundColor: c.bg}}
            onLayout={event => measureNotice(event.nativeEvent.layout.height)}>
            <Covered value={sheet}>{props.notice}</Covered>
          </View>}
        </Covered>
      </UnderStock>
    )}
    <Play key={prior.key} {...props} stock={table} sheet={sheet} recap={recap} decision={decision} browsing={browsing} hand={hand}
      notice={props.notice && <Covered value={sheet}>{props.notice}</Covered>}
      feedback={props.feedback && props.feedback.expiresAt > Date.now() ? props.feedback : undefined}
      onBodyLayout={setTop} onClearance={setClearance} covered={props.covered || !!history}
      placement={placement ?? props.placement} clearPlacement={clearPlacement} onActivity={onActivity} />
  </View></TabLists></GameSwipes></SheetVisibility></PhoneScale>;
}
