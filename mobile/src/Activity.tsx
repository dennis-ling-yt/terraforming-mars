import React, {useEffect, useState} from 'react';
import {ActivityIndicator, Modal, Pressable, ScrollView, Text, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import {request} from './client';
import {styles as s, c, Tool, Button} from './UI';
import type {ActivityEntry} from './game';

type Props = {id: string; token: string; generation: number; onClose: () => void};

function Log({id, token, generation}: Omit<Props, 'onClose'>) {
  const [entries, setEntries] = useState<ActivityEntry[]>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    request<ActivityEntry[]>(token, '/activity', {id, generation})
      .then((result) => {
        if (alive) setEntries(result);
      })
      .catch(() => {
        if (alive) setError(true);
      });
    return () => { alive = false; };
  }, [id, token, generation, attempt]);

  if (error) return (
    <View style={s.panel}>
      <Text style={s.muted} accessibilityRole="alert">Couldn’t load activity.</Text>
      <Button soft label="Retry" icon="refresh" onPress={() => {
        setError(false);
        setAttempt(attempt + 1);
      }} />
    </View>
  );
  if (!entries) return <ActivityIndicator color={c.mint} />;
  if (!entries.length) return <Text style={s.muted}>No activity yet.</Text>;
  const date = new Intl.DateTimeFormat(undefined, {month: 'short', day: 'numeric', year: 'numeric'});
  const time = new Intl.DateTimeFormat(undefined, {hour: 'numeric', minute: '2-digit'});
  return entries.map((entry, i) => {
    const day = date.format(entry.timestamp);
    return (
      <View key={i} style={{gap: 9}}>
        {(i === 0 || day !== date.format(entries[i - 1].timestamp)) && (
          <Text accessibilityRole="header" style={s.head}>{day}</Text>
        )}
        <View style={[s.panel, {gap: 4}]}>
          <Text style={s.label}>
            {entry.private ? 'Only you  ·  ' : ''}{time.format(entry.timestamp)}
          </Text>
          <Text style={s.text}>{entry.text}</Text>
        </View>
      </View>
    );
  });
}

export default function Activity({id, token, generation, onClose}: Props) {
  const [current, setCurrent] = useState(generation);
  const [menu, setMenu] = useState(false);
  function jump(value: number) {
    setCurrent(value);
    setMenu(false);
  }
  return (
    <Modal visible onRequestClose={onClose} animationType="slide">
      <SafeAreaView style={s.page}>
        <View style={s.wrap}>
          <View style={[s.row, {padding: 16}]}>
            <Text style={[s.title, {flex: 1}]}>Activity</Text>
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
          <ScrollView key={current} style={menu && {display: 'none'}} contentContainerStyle={s.content}>
            <Log id={id} token={token} generation={current} />
          </ScrollView>
        </View>
      </SafeAreaView>
    </Modal>
  );
}
