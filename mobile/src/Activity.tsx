import React, {useLayoutEffect, useState} from 'react';
import {ActivityIndicator, ScrollView, Text, useWindowDimensions, View} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {request, RequestFailure} from './client';
import {localDate} from './localDate.ts';
import {retryDelay} from './updates';
import {styles as s, c, Tool, Button} from './UI';
import {GlassControl} from './Glass.tsx';
import {layout, type} from './design';
import {groups} from './activityGroups';
import {type PlacementLink, placementTarget} from './presentation';
import type {ActivityEntry, PlayerView, Space} from './game';

const ActivityLine = React.lazy(() => import('./ActivityLine'));

type Targets = {
  names: Record<string, string>;
  spaces: Space[];
  locate: (target: PlacementLink) => void;
  visible: boolean;
};
type Props = Targets & {
  clearance: number;
  id: string;
  token: string;
  generation: number;
  revision?: string | PlayerView;
  foreground: boolean;
  expired: (error: RequestFailure) => void;
};

function Log({id, token, generation, revision, foreground, expired, ...targets}: Omit<Props, 'clearance'>) {
  const [entries, setEntries] = useState<ActivityEntry[]>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useLayoutEffect(() => {
    if (!foreground) return;
    const controller = new AbortController();
    const {signal} = controller;
    let timer: ReturnType<typeof setTimeout>;
    let failures = 0;
    async function load() {
      try {
        const result = await request<ActivityEntry[]>(token, '/activity', {id, generation}, signal);
        if (signal.aborted) return;
        setEntries(result);
        setError(false);
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof RequestFailure && error.status === 401) return expired(error);
        setError(true);
        timer = setTimeout(load, retryDelay(failures++));
      }
    }
    void load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [id, token, generation, revision, foreground, expired, attempt]);

  const retry = error && (
    <View style={s.panel}>
      <Text style={s.muted} accessibilityRole="alert">Couldn’t load history.</Text>
      <Button soft label="Retry" icon="refresh" onPress={() => {
        setError(false);
        setAttempt(attempt + 1);
      }} />
    </View>
  );
  if (!entries) return retry || <ActivityIndicator color={c.mint} />;
  if (!entries.length) return retry || <Text style={s.muted}>No activity yet.</Text>;
  return <>{retry}<Entries {...targets} entries={entries} /></>;
}

const time = new Intl.DateTimeFormat(undefined, {hour: 'numeric', minute: '2-digit'});

function Entries({entries, spaces, locate, names, visible}: {entries: ActivityEntry[]} & Targets) {
  const rows = groups(entries);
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
      <ActivityLine key={JSON.stringify(entry)} entry={entry} visible={visible}
        placement={space?.tileType !== undefined && target ? {
          tile: space.tileType, actor: actor && !entry.parts && entry.text.startsWith(actor + ' ') ? actor : undefined,
          open: () => locate(target),
        } : undefined} />
    </React.Suspense>;
  }
  return <>
    {rows.map(({key, root, results}, i) => {
      const day = localDate(root.timestamp);
      const clock = time.format(root.timestamp);
      let previousDay = day;
      let previousTime = clock;
      return <React.Fragment key={key}>
        {(!i || day !== localDate(rows[i - 1].root.timestamp)) && (
          <View style={[s.row, {justifyContent: 'space-between', flexWrap: 'wrap'}]}>
            <Text accessibilityRole="header" style={s.head}>{day}</Text>
            {i === 0 && <Text style={type.small}>Newest actions first</Text>}
          </View>
        )}
        <View collapsable={false} testID="history.entry" style={{
          borderBottomColor: c.line, borderBottomWidth: 1, paddingBottom: 10,
          flexDirection: stacked ? 'column' : 'row', gap: layout.small,
          alignItems: !stacked && !results.length && !root.private ? 'center' : 'stretch',
        }}>
          <Text style={[type.small, !stacked && {
            minWidth: 52 * fontScale, maxWidth: 62 * fontScale, paddingTop: results.length ? 13 : 0,
          }]}>
            {clock}
          </Text>
          <View style={{flex: stacked ? undefined : 1, gap: 2}}>
            {root.private && <Text style={[type.strong, {color: c.gold}]}>Only you</Text>}
            {line(root)}
            {results.map((result, index) => {
              const date = localDate(result.timestamp);
              const at = time.format(result.timestamp);
              const changed = date !== previousDay || at !== previousTime;
              previousDay = date;
              previousTime = at;
              return <View key={index} style={{gap: 2}}>
                {changed && <Text style={type.small}>Results at {at}{date !== day && ' · ' + date}</Text>}
                <View style={[s.row, {gap: layout.small}]}>
                  <Ionicons name="return-down-forward" accessibilityLabel="Direct result" size={16} color={c.muted} />
                  <View style={{flex: 1}}>{line(result)}</View>
                </View>
              </View>;
            })}
          </View>
        </View>
      </React.Fragment>;
    })}
  </>;
}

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
