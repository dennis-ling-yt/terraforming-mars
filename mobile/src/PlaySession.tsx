import React, {useState} from 'react';
import {AccessibilityInfo, Platform, View} from 'react-native';
import Play, {type Browsing} from './Play';
import {GlassVisible} from './Glass.tsx';
import {decisionKey, draftPrompt, hasSeat, pressGuard, tableKey} from './turnDraft';
import {handDefaults} from './filterCards';
import type {GridAnchor} from './Mosaic';
import {marsComplete} from './turnGuide';
import type {PlacementLink} from './presentation';
import type {PlayerView} from './game';

type Mode = 'summary' | 'all' | 'closed';

function useRecap(view: PlayerView, locate: (target: PlacementLink) => void) {
  const {generation} = view.game;
  const boundary = view.turnWindow?.boundary ?? view.turnWindow?.scope;
  const [prior, remember] = useState({generation, boundary, reset: 0});
  const [mode, setMode] = useState<Mode>('summary');
  if (boundary !== prior.boundary || generation < prior.generation) {
    remember({generation, boundary, reset: prior.reset + 1});
    setMode('summary');
  } else if (generation !== prior.generation) {
    remember({...prior, generation});
  }
  return {reset: prior.reset, mode, setMode, locate};
}

export type RecapState = ReturnType<typeof useRecap>;

type PlayProps = React.ComponentProps<typeof Play>;
type Navigation = 'onActivity' | 'clearPlacement' | 'covered';
type Props = Omit<PlayProps, Navigation | 'recap'> & Partial<Pick<PlayProps, Navigation>> & {
  history?: (route: {visible: boolean; locate: (target: PlacementLink) => void; clearance: number}) => React.ReactNode;
};

// A renewed decision resets the form. Only a change of viewer or table resets browsing.
export default function PlaySession({service, account, table, ...props}: Props & {
  service: string; account: string; table: string;
}) {
  const {color, thisPlayer} = props.view;
  const identity = [tableKey(service, account, table), color, thisPlayer.name, hasSeat(props.view)];
  return <Session key={JSON.stringify(identity)} {...props} />;
}

function Session(props: Props) {
  const [filters, change] = useState(handDefaults);
  const anchor = React.useRef<GridAnchor>({offset: 0});
  const browsing = React.useRef<Browsing>({boards: new Map()});
  const decision = decisionKey(props.view);
  const drafting = !!draftPrompt(props.view);
  const [prior, setPrior] = useState({decision, key: 0, waiting: !props.view.waitingFor, drafting});

  // Keep the browsing surfaces and a returning draft list mounted across decisions.
  if (decision !== prior.decision) {
    const {tab, side, rival} = browsing.current;
    const reading = tab === 1 || (tab === 2 && !rival && side === 'hand' && prior.waiting);
    const keep = reading || prior.drafting && drafting;
    setPrior({decision, key: keep ? prior.key : prior.key + 1, waiting: !props.view.waitingFor, drafting});
  }
  const [top, setTop] = useState(0);
  const [clearance, setClearance] = useState(0);
  const [history, setHistory] = useState<boolean>();
  const [placement, setPlacement] = useState<PlacementLink>();
  const recap = useRecap(props.view, setPlacement);
  const {game} = props.view;
  const complete = [game.temperature, game.oxygenLevel, game.oceans].every(Number.isFinite) ? marsComplete(game) : undefined;
  const previous = React.useRef(complete);
  React.useEffect(() => {
    if (previous.current === false && complete) AccessibilityInfo.announceForAccessibility?.('Mars is terraformed!');
    previous.current = complete;
  }, [complete]);
  return <View style={{flex: 1}} onStartShouldSetResponderCapture={pressGuard.captureRepeat}>
    {history !== undefined && props.history && (
      <View pointerEvents={history ? 'auto' : 'none'} aria-hidden={!history}
        style={[{position: 'absolute', top, left: 0, right: 0, bottom: 0},
          !history && (Platform.OS === 'web' ? {visibility: 'hidden'} as object : {opacity: 0})]}>
        <GlassVisible value={history}>
          {props.history({visible: history, locate: setPlacement, clearance})}
        </GlassVisible>
      </View>
    )}
    <Play key={prior.key} {...props} recap={recap} decision={decision} browsing={browsing.current} hand={{filters, change, anchor: anchor.current}}
      onBodyLayout={setTop} onClearance={setClearance} covered={props.covered || !!history}
      placement={placement ?? props.placement} clearPlacement={() => {
        setPlacement(undefined);
        props.clearPlacement?.();
      }}
      onActivity={(visible = true) => {
        if (visible) props.onActivity?.();
        setHistory(visible);
      }} />
  </View>;
}
