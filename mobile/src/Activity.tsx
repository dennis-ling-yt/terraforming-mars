import React, {useLayoutEffect, useState} from 'react';
import {ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {request, RequestFailure} from './client';
import {localDate} from './localDate.ts';
import {retryDelay} from './updates';
import {styles as s, c, Tool, Button} from './UI';
import {GlassControl, GlassVisible} from './Glass.tsx';
import {layout, type} from './design';
import {newestFirst, shortLine} from './activityGroups';
import {type PlacementLink, placementTarget} from './presentation';
import type {ActivityEntry, PlayerView, Space} from './game';

const ActivityLine = React.lazy(() => import('./ActivityLine'));

type Targets = {
  names: Record<string, string>;
  spaces: Space[];
  locate: (target: PlacementLink) => void;
};
type Props = Targets & {
  visible: boolean;
  clearance: number;
  id: string;
  token: string;
  generation: number;
  revision?: string | PlayerView;
  foreground: boolean;
  expired: (error: RequestFailure) => void;
};

function Log({id, token, generation, revision, foreground, visible, expired, ...targets}: Omit<Props, 'clearance'>) {
  const [log, setLog] = useState<{
    id: string; token: string; marker?: string; entries?: ActivityEntry[]; error?: boolean;
  }>({id, token});
  const [attempt, setAttempt] = useState(0);
  if (log.id !== id || log.token !== token) setLog({id, token});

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
        setLog({id, token, entries, marker: typeof revision === 'string' ? revision : undefined});
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof RequestFailure && error.status === 401) return expired(error);
        setLog(previous => ({id, token, entries: previous.entries, error: true}));
        timer = setTimeout(load, retryDelay(failures++));
      }
    }
    void load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [id, token, generation, revision, current, foreground, expired, attempt]);

  const retry = log.error && (
    <View style={s.panel}>
      <Text style={s.muted} accessibilityRole="alert">Couldn’t load history.</Text>
      <Button soft label="Retry" icon="refresh" onPress={() => {
        setLog({...log, error: false});
        setAttempt(attempt + 1);
      }} />
    </View>
  );
  if (!log.entries) return retry || <ActivityIndicator color={c.mint} />;
  if (!log.entries.length) return retry || <Text style={s.muted}>No activity yet.</Text>;
  return <>{retry}<GlassVisible value={visible}>
    <Entries {...targets} entries={log.entries} year={new Date().getFullYear()} />
  </GlassVisible></>;
}

const time = new Intl.DateTimeFormat(undefined, {hour: 'numeric', minute: '2-digit'});

const Entries = React.memo(function Entries({entries, spaces, locate, names, year}: {entries: ActivityEntry[]; year: number} & Targets) {
  const [expanded, setExpanded] = useState<string[]>([]);
  const turns = newestFirst(entries);
  const {width, fontScale} = useWindowDimensions();
  const stacked = width / fontScale < 330;
  function line(entry: ActivityEntry) {
    const target = !entry.private && entry.history?.tile;
    const id = target && placementTarget(spaces, target);
    const space = id ? spaces.find(s => s.id === id) : undefined;
    const actor = entry.history?.actor && names[entry.history.actor];
    const plain = <Text pointerEvents="none" style={s.text}>{entry.text}</Text>;
    if (!entry.parts && !space) return plain;
    return <React.Suspense fallback={space ? null : plain}>
      <ActivityLine entry={entry} visible
        placement={space?.tileType !== undefined && target ? {
          tile: space.tileType, actor: actor && !entry.parts && entry.text.startsWith(actor + ' ') ? actor : undefined,
          open: () => locate(target),
        } : undefined} />
    </React.Suspense>;
  }
  return <>
    {turns.map(({key, latest, actions}, i) => {
      const day = localDate(latest.timestamp, false, year);
      const fold = actions.length > 1 || actions[0].length > 1;
      const open = fold && expanded.includes(key);
      const actor = fold && latest.history?.actor ? names[latest.history.actor] : undefined;
      const title = (actor ? actor + ' · ' : '') + (actions.length === 2 ? '2 actions' : 'Action');
      const toggle = () => setExpanded(open ? expanded.filter(k => k !== key) : [...expanded, key]);
      return <React.Fragment key={key}>
        {(!i || day !== localDate(turns[i - 1].latest.timestamp, false, year)) && <Text accessibilityRole="header" style={s.head}>{day}</Text>}
        <View collapsable={false} style={{borderBottomColor: c.line, borderBottomWidth: 1, paddingBottom: 10}}>
          {fold && <Pressable testID="history.expand" accessible={false} onPress={toggle} style={StyleSheet.absoluteFill} />}
          <View testID="history.entry" pointerEvents="box-none" style={{flexDirection: stacked ? 'column' : 'row', gap: layout.small,
            alignItems: !stacked && !fold && !latest.private ? 'center' : 'stretch'}}>
            <Text pointerEvents="none" style={[type.small, {paddingTop: fold && !stacked ? 13 : 2}, !stacked && {minWidth: 52 * fontScale, maxWidth: 62 * fontScale}]}>
              {time.format(latest.timestamp)}
            </Text>
            <View pointerEvents="box-none" style={{flex: stacked ? undefined : 1, gap: 2}}>
              {fold ? <GlassControl accessibilityRole="button" accessibilityLabel={title} accessibilityState={{expanded: open}}
                onPress={toggle} style={s.controlRow}>
                <Text style={[type.strong, {flex: 1, color: c.mint}]}>{title}</Text>
                <Ionicons name={open ? 'chevron-up' : 'chevron-down'} color={c.mint} size={17} />
              </GlassControl> : latest.private && <Text style={[type.strong, {color: c.gold}]}>Only you</Text>}
              {/* New entries are prepended. Key by resolution order to keep a linked reader and its focus target mounted. */}
              {actions.map((events, index) => (
                <View key={actions.length - index} pointerEvents="box-none" style={[{gap: open ? 4 : 0}, index > 0 && {
                  marginTop: 4, paddingTop: 6, borderTopWidth: 1, borderTopColor: c.line,
                }]}>
                  {open && <Text pointerEvents="none" style={type.label}>
                    {actions.length > 1 ? 'Action ' + (actions.length - index) : 'Latest first'}
                  </Text>}
                  {events.map((event, j) => <View key={events.length - j} pointerEvents="box-none">
                    {open && time.format(event.timestamp) !== time.format((events[j - 1] ?? latest).timestamp) &&
                      <Text pointerEvents="none" style={type.small}>{time.format(event.timestamp)}</Text>}
                    {line(open ? event : shortLine(event, actor))}
                  </View>)}
                </View>
              ))}
            </View>
          </View>
        </View>
      </React.Fragment>;
    })}
  </>;
});

export default function Activity({generation, revision, foreground, visible, clearance, ...props}: Props) {
  const [selected, setSelected] = useState<number>();
  const [menu, setMenu] = useState(false);
  const current = Math.min(selected ?? generation, generation);
  if (selected !== undefined && selected > generation) setSelected(current);
  function jump(value: number) {
    setSelected(value);
    setMenu(false);
  }
  const content = {paddingHorizontal: layout.gutter, paddingBottom: clearance, gap: 10};
  return <>
    <View style={[s.row, {paddingHorizontal: layout.gutter, paddingBottom: 8, flexWrap: 'wrap'}]}>
      <Text accessibilityRole="header" style={[s.title, {flexGrow: 1}]}>History</Text>
      <View style={[s.row, {maxWidth: '100%', marginLeft: 'auto', gap: 6}]}>
        {current > 1 && <Tool label="Previous generation" icon="chevron-back" onPress={() => jump(current - 1)} />}
        <GlassControl style={[s.row, {paddingHorizontal: 10, gap: 5, flexShrink: 1}]} accessibilityRole="button"
          accessibilityState={{expanded: menu}} accessibilityLabel={'Generation ' + current}
          onPress={() => setMenu(!menu)}>
          <Ionicons name={menu ? 'chevron-up' : 'chevron-down'} size={16} color={c.revision} />
          <Text style={[type.strong, {color: c.revision, flexShrink: 1}]}>Generation {current}</Text>
        </GlassControl>
        {current < generation && <Tool label="Next generation" icon="chevron-forward" onPress={() => jump(current + 1)} />}
      </View>
    </View>
    {menu && <ScrollView scrollsToTop={visible} contentContainerStyle={[content, {flexDirection: 'row', flexWrap: 'wrap'}]}>
      {Array.from({length: generation}, (_, i) => i + 1).map(n => (
        <GlassControl accessibilityRole="button" accessibilityLabel={'Go to generation ' + n}
          accessibilityState={{selected: n === current}} key={n}
          style={s.icon} onPress={() => jump(n)}>
          <Text style={[s.head, {color: n === current ? c.mint : c.white}]}>{n}</Text>
        </GlassControl>
      ))}
    </ScrollView>}
    <ScrollView testID="history.entries" key={current} scrollsToTop={visible && !menu}
      onLayout={() => setSelected(current)} maintainVisibleContentPosition={{minIndexForVisible: 0}}
      style={menu && {display: 'none'}} contentContainerStyle={content}>
      <Log {...props} visible={visible && !menu} generation={current} foreground={visible && foreground}
        revision={current === generation ? revision : undefined} />
    </ScrollView>
  </>;
}
