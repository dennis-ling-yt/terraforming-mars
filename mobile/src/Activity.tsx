import React, {useLayoutEffect, useState} from 'react';
import {ActivityIndicator, Modal, Pressable, ScrollView, Text, useWindowDimensions, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import {request, RequestFailure} from './client';
import {localDate} from './localDate.ts';
import {retryDelay} from './updates';
import {styles as s, c, Tool, Button} from './UI';
import {type} from './design';
import {groups, shortLine} from './activityGroups';
import {type PlacementLink, placementTarget} from './presentation';
import type {ActivityEntry, PlayerView, Space} from './game';

const ActivityLine = React.lazy(() => import('./ActivityLine'));

type Targets = {names?:Record<string,string>; expanded:string[]; setExpanded:(next:string[]) => void; spaces:Space[]; locate:(target:PlacementLink) => void};
type Props = Omit<Targets, 'expanded'|'setExpanded'> & {
  visible:boolean;
  title:string;
  id: string;
  token: string;
  generation: number;
  revision?: string | PlayerView;
  foreground: boolean;
  expired: (error: RequestFailure) => void;
  onClose: () => void;
};

function Log({id, token, generation, revision, foreground, expired, spaces, locate, names, expanded, setExpanded}: Omit<Props, 'onClose' | 'visible' | 'title'> & Targets) {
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
      <Text style={s.muted} accessibilityRole="alert">Couldn’t load activity.</Text>
      <Button soft label="Retry" icon="refresh" onPress={() => {
        setError(false);
        setAttempt(attempt + 1);
      }} />
    </View>
  );
  if (!entries) return retry || <ActivityIndicator color={c.mint} />;
  if (!entries.length) return retry || <Text style={s.muted}>No activity yet.</Text>;
  return <>{retry}<Entries names={names} expanded={expanded} setExpanded={setExpanded} entries={entries} spaces={spaces} locate={locate} /></>;
}

const time = new Intl.DateTimeFormat(undefined, {hour:'numeric', minute:'2-digit'});

function Entries({entries, spaces, locate, names, expanded, setExpanded}: {entries:ActivityEntry[]} & Targets) {
  const turns = groups(entries);
  const {width,fontScale} = useWindowDimensions();
  const stacked = width/fontScale < 330;
  function line(entry:ActivityEntry, detailed:boolean) {
    const target = entry.history?.tile;
    const id = target && placementTarget(spaces,target);
    return <View style={{gap:4}}>
      {(entry.parts ? <React.Suspense fallback={<Text style={s.text}>{entry.text}</Text>}>
        <ActivityLine entry={entry} />
      </React.Suspense> : <Text style={s.text}>{entry.text}</Text>)}
      {detailed && !!id && target && <Pressable accessibilityRole="button" onPress={() => locate(target)}
        style={[s.row,{minHeight:44}]}>
        <Ionicons name="location-outline" size={18} color={c.mint}/>
        <Text style={[type.strong,{color:c.mint}]}>Show {spaces.find(space => space.id === id)?.a9 ?? id} on Mars</Text>
      </Pressable>}
    </View>;
  }
  return <>
    {turns.map(({key,latest,actions},i) => {
      const day = localDate(latest.timestamp);
      const fold = !!latest.history?.action && !latest.private &&
        (actions.length > 1 || actions[0].length > 1 || !!(latest.history.tile && placementTarget(spaces,latest.history.tile)));
      const open = fold && expanded.includes(key);
      const actor = fold && latest.history?.actor ? names?.[latest.history.actor] : undefined;
      const toggle = () => setExpanded(open ? expanded.filter(k => k !== key) : [...expanded,key]);
      return <View key={key} style={{gap:8}}>
        {(!i || day !== localDate(turns[i-1].latest.timestamp)) && <Text accessibilityRole="header" style={s.head}>{day}</Text>}
        <Pressable accessible={false} disabled={!fold} onPress={toggle}
          style={{paddingHorizontal:3,paddingBottom:14,borderBottomColor:c.line,borderBottomWidth:1}}>
          <View style={{flexDirection:stacked ? 'column' : 'row',gap:8}}>
            <Text style={[type.small,{paddingTop:fold && !stacked ? 13 : 2}, !stacked && {width:74 * fontScale}]}>
              {time.format(latest.timestamp)}
            </Text>
            <View style={{flex:stacked ? undefined : 1,gap:8}}>
              {fold ? <Pressable accessibilityRole="button" accessibilityState={{expanded:open}}
                onPress={toggle} style={[s.row,{minHeight:44}]}>
                <Text style={[type.strong,{flex:1,color:c.mint}]}>
                  {actor ? actor + ' · ' : ''}{actions.length === 2 ? '2 actions' : 'Action'}
                </Text>
                <Ionicons name={open ? 'chevron-up' : 'chevron-down'} color={c.mint} size={17} />
              </Pressable> : latest.private && <Text style={[type.strong,{color:c.gold}]}>Only you</Text>}
              {actions.map((events,index) => (
                <View key={index} style={{gap:open ? 10 : 4}}>
                  {open && <Text style={type.label}>
                    {actions.length > 1 ? 'Action ' + (index + 1) : 'In order'}
                  </Text>}
                  {events.map((event,j) => <View key={j}>
                    {open && time.format(event.timestamp) !== time.format((events[j-1] ?? latest).timestamp) &&
                      <Text style={type.small}>{time.format(event.timestamp)}</Text>}
                    {line(open && j === 0 ? event : shortLine(event,actor), !fold || open)}
                  </View>)}
                </View>
              ))}
            </View>
          </View>
        </Pressable>
      </View>;
    })}
  </>;
}

export default function Activity({title, visible, locate, spaces, names, id, token, generation, revision, foreground, expired, onClose}: Props) {
  const [selected, setSelected] = useState<number>();
  const current = Math.min(selected ?? generation, generation);
  const [expanded, setExpanded] = useState<string[]>([]);
  const offset = React.useRef(0);
  const scroll = React.useRef<React.ComponentRef<typeof ScrollView>>(null);
  const restore = React.useRef(false);
  const [menu, setMenu] = useState(false);
  function jump(value: number) {
    offset.current = 0;
    setSelected(value);
    setMenu(false);
  }
  return (
    <Modal onShow={() => setSelected(current)} onDismiss={() => {restore.current = true;}} visible={visible} onRequestClose={onClose} animationType="slide">
      <SafeAreaView style={s.page}>
        <View style={s.wrap}>
          <View style={[s.row, {padding: 16}]}>
            <View style={{flex:1}}><Text style={s.title}>Activity</Text><Text style={s.muted}>{title}</Text></View>
            <Tool label="Close activity" icon="close" onPress={onClose} />
          </View>
          <View style={[s.row, {paddingHorizontal: 16}]}>
            <Tool
              label="Previous generation"
              disabled={current <= 1}
              icon="chevron-back"
              onPress={() => jump(current - 1)}
            />
            <Pressable
              style={[s.row, {flex: 1, justifyContent: 'center', minHeight: 44}]}
              accessibilityRole="button"
              accessibilityState={{expanded: menu}}
              accessibilityLabel={'Generation ' + current}
              onPress={() => setMenu(!menu)}
            >
              <Text style={[s.head, {flexShrink: 1, textAlign: 'center'}]}>Generation {current}</Text>
              <Ionicons name={menu ? 'chevron-up' : 'chevron-down'} size={16} color={c.mint} />
            </Pressable>
            <Tool
              label="Next generation"
              disabled={current >= generation}
              icon="chevron-forward"
              onPress={() => jump(current + 1)}
            />
          </View>
          {menu && (
            <ScrollView contentContainerStyle={[s.content, {flexDirection: 'row', flexWrap: 'wrap'}]}>
              {Array.from({length: generation}, (_, i) => i + 1).map(n => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={'Go to generation ' + n}
                  accessibilityState={{selected: n === current}}
                  key={n}
                  style={[s.icon, n === current && {backgroundColor: c.line}]}
                  onPress={() => jump(n)}
                >
                  <Text style={[s.head, {color: n === current ? c.mint : c.white}]}>{n}</Text>
                </Pressable>
              ))}
            </ScrollView>
          )}
          <ScrollView ref={scroll} onScroll={event => {
            if (visible && !restore.current) offset.current = Math.max(0,event.nativeEvent.contentOffset.y);
          }} onContentSizeChange={(_,height) => {
            if (restore.current && height > offset.current) {
              restore.current = false;
              scroll.current?.scrollTo({y:offset.current,animated:false});
            }
          }} onScrollBeginDrag={() => setSelected(current)} onTouchStart={() => setSelected(current)} maintainVisibleContentPosition={{minIndexForVisible:0,autoscrollToTopThreshold:8}} key={current} style={menu && {display: 'none'}} contentContainerStyle={s.content}>
            <Log names={names} expanded={expanded} setExpanded={setExpanded} spaces={spaces} locate={locate} id={id} token={token} generation={current} foreground={visible && foreground} expired={expired}
              revision={current === generation ? revision : undefined} />
          </ScrollView>
        </View>
      </SafeAreaView>
    </Modal>
  );
}
