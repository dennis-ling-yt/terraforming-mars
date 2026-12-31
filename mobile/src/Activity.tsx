import {activityText} from './promptWords.ts';
import React, {useLayoutEffect, useRef, useState} from 'react';
import {Text, View} from './Phone';
import {AccessibilityInfo, ActivityIndicator, ScrollView, useWindowDimensions} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {request, RequestFailure} from './client';
import {localDate} from './localDate.ts';
import {retryDelay} from './updates';
import {Control, styles as s, c, Tool, Button} from './UI';
import {layout, smallCard, type} from './design';
import {Covered} from './cover';
import {CardRow} from './CardRow';
import {NamedPlayer} from './NamedPlayer';
import {ActionResults, actionCard, describedAction} from './ActionResults';
import {presentRows, type DisplayEntry} from './activitySummary';
import {actorLine, groups} from './activityGroups';
import ActivityLine from './ActivityLine';
import {activityPlacement, type PlacementLink} from './presentation';
import {boardKey, namedPlayerByColor, viewerSeat, type ActivityEntry, type PlayerView, type Space} from './game';

type Targets = {
  names: Record<string, string>;
  spaces: Space[];
  locate: (target: PlacementLink) => void;
};
type Props = Targets & {
  visible: boolean;
  clearance: number;
  view: PlayerView;
  direct?: boolean;
  id: string;
  token: string;
  revision?: string | PlayerView;
  foreground: boolean;
  expired: (error: RequestFailure) => void;
};

type LogProps = Omit<Props, 'clearance' | 'view' | 'direct'> & {
  generation: number;
  viewer?: string;
  owner?: string;
  live: boolean;
  firstBottom: (value: number) => void;
};

function Log({id, token, viewer, generation, live, revision, foreground, visible, expired, ...targets}: LogProps) {
  const [log, setLog] = useState<{
    id: string; token: string; viewer?: string; attempt?: number; marker?: string; entries?: ActivityEntry[]; error?: boolean;
  }>({id, token, viewer});
  const attempt = log.attempt ?? 0;
  if (log.id !== id || log.token !== token) setLog({id, token, viewer});
  else if (log.viewer !== viewer) setLog({id, token, viewer, entries: log.entries?.filter(entry => entry.private === false)});

  // A view object triggers refresh on older servers but cannot certify an unchanged log.
  const current = !!log.marker && log.marker === revision;
  useLayoutEffect(() => {
    if (!foreground || current) return;
    const controller = new AbortController();
    const {signal} = controller;
    let timer: ReturnType<typeof setTimeout>;
    let failures = 0;
    async function load() {
      try {
        const entries = await request<ActivityEntry[]>(token, '/activity', {id, generation}, signal);
        if (signal.aborted) return;
        setLog({id, token, viewer, attempt, entries: viewer ? entries : entries.filter(entry => entry.private === false),
          marker: typeof revision === 'string' ? revision : undefined});
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof RequestFailure && error.status === 401) return expired(error);
        setLog(previous => ({id, token, viewer, attempt, entries: previous.entries, error: true}));
        timer = setTimeout(load, retryDelay(failures++));
      }
    }
    void load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [id, token, viewer, generation, live, revision, current, foreground, expired, attempt]);

  const retry = log.error && (
    <LogPart style={[s.panel, {marginTop: layout.gap}]}>
      <Text style={s.muted} accessibilityRole="alert">Couldn’t load history.</Text>
      <Button soft label="Retry" icon="refresh" onPress={() => {
        setLog(current => current === log ? {...current, error: false, attempt: attempt + 1} : current);
      }} />
    </LogPart>
  );
  if (!log.entries) return retry || <LogPart style={{marginTop: layout.gap}}><ActivityIndicator color={c.mint} /></LogPart>;
  return <>{retry}<Covered value={!visible}>
    <Entries key={viewer} {...targets} entries={log.entries} year={new Date().getFullYear()} />
  </Covered></>;
}

// Keep the picker separate from tab visibility so a return does not rebuild the log.
const Picking = React.createContext(false);

function LogPart(props: React.ComponentProps<typeof View>) {
  const hidden = React.useContext(Picking);
  return <View {...props} collapsable={false} style={[props.style, hidden && {opacity: 0}]} aria-hidden={hidden} pointerEvents={hidden ? 'none' : 'auto'} />;
}

const time = new Intl.DateTimeFormat(undefined, {hour: 'numeric', minute: '2-digit'});

const Entries = React.memo(function Entries({entries, spaces, locate, names, owner, year, firstBottom}: {
  entries: ActivityEntry[]; year: number; owner?: string; firstBottom: LogProps['firstBottom'];
} & Targets) {
  const {rows: actions, links} = presentRows(entries.slice().reverse(), names, entry => activityPlacement(entry, spaces, entry.history?.actor, locate)?.tile, undefined, owner, true);
  const rows = groups(actions.reverse());
  let lastDay: string | undefined;
  const {width, fontScale} = useWindowDimensions();
  if (!rows.length) return <LogPart style={{marginTop: layout.gap}}><Text style={s.muted}>No activity yet.</Text></LogPart>;
  function line(entry: DisplayEntry) {
    if (entry.display) return <ActionResults entry={entry} names={names} spaces={spaces} locate={locate} tiles={links(entry)} />;
    const color = entry.history?.actor;
    const actor = color && names[color];
    const placement = activityPlacement(entry, spaces, actor, locate);
    const plain = <Text pointerEvents="none" style={type.body}>{activityText(entry.text)}</Text>;
    return !entry.parts && !placement ? plain :
      <ActivityLine key={JSON.stringify(entry)} entry={entry} placement={placement} history flat />;
  }
  return <>
    {rows.map(({key, root, results}, i) => {
      const card = actionCard(root);
      const printed = card?.printed;
      const tiles = links(root);
      const recorded = root.display?.actor ?? root.history?.actor;
      const actor = root.actor ?? (!root.private && recorded && (root.display || root.text.startsWith(names[recorded] + ' ')) ? recorded : undefined);
      const name = actor && names[actor];
      const address = root.private && root.text.startsWith('You ') ? 'You' : name;
      const described = root.display || !!name && describedAction(root, card);
      const column = printed ? width / fontScale < 205 : fontScale > 1.5;
      const day = localDate(root.timestamp, false, year);
      const showDay = day !== lastDay;
      lastDay = day;
      const clock = time.format(root.timestamp);
      let previousDay = day;
      let previousTime = clock;
      return <React.Fragment key={key}>
        {showDay && (
          <LogPart style={[s.row, {justifyContent: 'space-between', flexWrap: 'wrap', marginTop: layout.gap}]}>
            <Text accessibilityRole="header" style={s.head}>{day}</Text>
            {i === 0 && <Text style={type.small}>Newest actions first</Text>}
          </LogPart>
        )}
        <View collapsable={false} testID="history.entry" onLayout={i ? undefined : event => {
          const {y, height} = event.nativeEvent.layout;
          firstBottom(y + height);
        }} style={{
          flexDirection: column ? 'column' : 'row', gap: printed ? 12 : column ? 0 : layout.small,
          paddingTop: printed ? 11 : layout.small,
          paddingBottom: printed || tiles.length || root.display?.changes?.some(e => e.kind === 'resource' && e.on) ? 11 : layout.small,
          alignItems: !column && !results.length && !root.private ? 'center' : 'stretch',
        }}>
          <LogPart style={{flex: column ? undefined : 1, gap: 2}} testID="history.body">
            <View style={[s.row, {gap: 6, flexWrap: 'wrap'}]}>
              {actor && name && <NamedPlayer color={actor} name={name} />}
              <Text style={type.small}>{clock}</Text>
            </View>
            {root.private && <Text style={[type.strong, {color: c.gold}]}>Only you</Text>}
            {described ? <ActionResults entry={root} names={names} spaces={spaces} locate={locate} tiles={tiles} /> :
              line(actorLine(root, address))}
            {results.map((result, index) => {
              const date = localDate(result.timestamp, false, year);
              const at = time.format(result.timestamp);
              const changed = date !== previousDay || at !== previousTime;
              previousDay = date;
              previousTime = at;
              return <View key={JSON.stringify([results.length - index, result])} style={{gap: 2}}>
                {changed && <Text style={type.small}>Results at {at}{date !== day && ' · ' + date}</Text>}
                <View style={[s.row, {gap: layout.small}]}>
                  <Ionicons name="return-down-forward" accessibilityLabel="Direct result" size={16} color={c.muted} />
                  <View style={{flex: 1}}>{line(actorLine(result, name))}</View>
                </View>
              </View>;
            })}
          </LogPart>
          {printed && <LogPart>
            <CardRow key={JSON.stringify({...root, display: undefined, notes: undefined})} card={{name: card.name}} played recap width={126} measurements={smallCard} />
          </LogPart>}
          <LogPart style={{position: 'absolute', left: 0, right: 0, bottom: 0, height: 1, backgroundColor: c.line}} />
        </View>
      </React.Fragment>;
    })}
  </>;
});

export default function Activity({view, direct, revision, foreground, visible, clearance, ...props}: Props) {
  const {generation} = view.game;
  const names = React.useMemo(() => Object.fromEntries(Object.entries(props.names)
    .filter(([color, name]) => namedPlayerByColor(view, color)?.name === name)), [view.players, props.names]);
  const [selected, setSelected] = useState<number>();
  const current = Math.min(selected ?? generation, generation);
  const [latest, setLatest] = useState(generation);

  // A new generation replaces an earlier selection once the tab is hidden, never while it is being read.
  if (latest !== generation && (!visible || current === generation)) {
    setLatest(generation);
    setSelected(generation);
  }

  const list = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const title = useRef<React.ComponentRef<typeof Text>>(null);
  const picker = useRef<React.ComponentRef<typeof View>>(null);
  const focusPicker = useRef(false);
  const [viewport, setViewport] = useState(0);
  const [headingHeight, setHeadingHeight] = useState(0);
  const [menu, setMenu] = useState(false);
  const [anchor, setAnchor] = useState(false);
  const offset = useRef(0);
  const [first, setFirst] = useState(Infinity);
  const content = useRef(0);
  const pending = useRef(false);

  function scrollToTop() {
    setAnchor(false);
    offset.current = 0;
    list.current?.scrollTo({y: 0, animated: false});
  }
  function followLink() {
    if (!pending.current || !viewport || !headingHeight || content.current + 1 < viewport) return;
    pending.current = false;
    scrollToTop();
    if (title.current) AccessibilityInfo.sendAccessibilityEvent?.(title.current, 'focus');
  }
  useLayoutEffect(() => {
    pending.current = !!direct && visible;
    if (pending.current) setMenu(false);
    followLink();
  }, [direct, visible]);
  useLayoutEffect(followLink, [viewport, headingHeight]);

  useLayoutEffect(() => {
    setFirst(Infinity);
    setAnchor(false);
    setMenu(false);
    if (offset.current > 0) scrollToTop();
  }, [current]);

  function jump(value: number) {
    focusPicker.current = value !== current;
    setMenu(false);
    setSelected(value);
  }
  function toggle() {
    if (menu) return jump(current);
    setMenu(true);
  }

  function updateAnchor() {
    if (!menu) setAnchor(offset.current > 0 && offset.current + headingHeight >= first);
  }
  useLayoutEffect(updateAnchor, [first, headingHeight, menu]);

  // Fabric can reuse a stale frame when anchoring is reenabled. Keep an immovable first child
  // for top reads. With the sticky header ordered last, child three can be the second event.
  const position = {minIndexForVisible: anchor ? 3 : 0};

  // Cancel the picker height in the sticky header so Fabric never shifts the anchored events.
  const menuHeight = Math.max(0, viewport - clearance - headingHeight);
  return (
    <ScrollView testID="history.entries" ref={list} scrollsToTop={visible && !menu}
      scrollEnabled={!menu} stickyHeaderIndices={[1]} scrollEventThrottle={16}
      maintainVisibleContentPosition={position}
      contentContainerStyle={{paddingHorizontal: layout.gutter, paddingBottom: clearance, minHeight: viewport}}
      onLayout={event => {
        setViewport(event.nativeEvent.layout.height);
        setSelected(current);
      }}
      onContentSizeChange={(_, height) => {
        content.current = height;
        followLink();
      }}
      onScrollBeginDrag={() => {pending.current = false;}}
      onScroll={event => {
        offset.current = event.nativeEvent.contentOffset.y;
        updateAnchor();
      }}>
      <View testID="history.top" collapsable={false} pointerEvents="none" aria-hidden
        style={{position: 'absolute', top: 0, bottom: 0, left: 0, width: 1}} />

      {/* A previous sticky translation can survive a nonanimated scroll to a shorter log on iOS. */}
      <View key={current} testID="history.controls" accessibilityViewIsModal={menu} style={menu && {marginBottom: -menuHeight}} onLayout={event => {
        if (!menu) setHeadingHeight(event.nativeEvent.layout.height);
        if (focusPicker.current && visible && picker.current) AccessibilityInfo.sendAccessibilityEvent?.(picker.current, 'focus');
        focusPicker.current = false;
      }}>
        <View style={[s.row, {backgroundColor: c.bg, flexWrap: 'wrap'}]}>
          <Text ref={title} accessibilityRole="header" style={[type.heading, {flexGrow: 1}]}>History</Text>
          <View style={[s.row, {maxWidth: '100%', marginLeft: 'auto', gap: 6}]}>
            {current > 1 && <Tool label="Previous generation" icon="chevron-back" onPress={() => jump(current - 1)} />}
            <Control ref={picker} style={[s.row, {paddingHorizontal: 10, gap: 5, flexShrink: 1}]} accessibilityRole="button"
              accessibilityState={{expanded: menu}} accessibilityLabel={'Generation ' + current}
              onPress={toggle}>
              <Ionicons name={menu ? 'chevron-up' : 'chevron-down'} size={16} color={c.revision} />
              <Text style={[type.strong, {color: c.revision, flexShrink: 1}]}>Generation {current}</Text>
            </Control>
            {current < generation && <Tool label="Next generation" icon="chevron-forward" onPress={() => jump(current + 1)} />}
          </View>
        </View>
        {menu && <ScrollView testID="history.menu" scrollsToTop={visible}
          style={{flexGrow: 0, height: menuHeight, maxHeight: menuHeight}}
          contentContainerStyle={{backgroundColor: c.bg, paddingVertical: layout.gap, gap: layout.gap, flexDirection: 'row', flexWrap: 'wrap'}}>
          {Array.from({length: generation}, (_, i) => i + 1).map(n => (
            <Control accessibilityRole="button" accessibilityLabel={'Go to generation ' + n}
              accessibilityState={{selected: n === current}} key={n}
              style={s.icon} onPress={() => jump(n)}>
              <Text style={[s.head, {color: n === current ? c.cyan : c.muted}]}>{n}</Text>
            </Control>
          ))}
        </ScrollView>}
      </View>
      <Picking value={menu}>
        <Log {...props} names={names} viewer={viewerSeat(view) ? boardKey(view.thisPlayer) : undefined} owner={view.color} key={current} visible={visible && !menu} generation={current}
          live={current === generation} foreground={visible && foreground}
          firstBottom={setFirst} revision={current === generation ? revision : view.version?.slice(0, 8)} />
      </Picking>
    </ScrollView>
  );
}
