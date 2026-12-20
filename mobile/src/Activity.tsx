import React, {useEffect, useState} from 'react';
import {ActivityIndicator, Modal, ScrollView, Text, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {request} from './client';
import {styles as s, c, Tool} from './UI';

type Entry = {text: string; timestamp: number; private: boolean};
type Props = {id: string; token: string; generation: number; onClose: () => void};
export default function Activity({id, token, generation, onClose}: Props) {
  const [current, setCurrent] = useState(generation);
  const [entries, setEntries] = useState<Entry[]>();
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    setEntries(undefined);
    setError('');
    request<Entry[]>(token, '/activity', {id, generation: current})
      .then((result) => {
        if (alive) setEntries(result);
      })
      .catch(() => {
        if (alive) setError('Activity unavailable. Close and try again.');
      });
    return () => {
      alive = false;
    };
  }, [id, token, current]);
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
              onPress={() => setCurrent(current - 1)}
            />
            <Text style={[s.head, {flex: 1, textAlign: 'center'}]}>Generation {current}</Text>
            <Tool
              label="Next generation"
              disabled={current >= generation}
              icon="chevron-forward"
              onPress={() => setCurrent(current + 1)}
            />
          </View>
          <ScrollView key={current} contentContainerStyle={s.content}>
            {error ? (
              <Text style={s.muted}>{error}</Text>
            ) : entries === undefined ? (
              <ActivityIndicator color={c.mint} />
            ) : entries.length === 0 ? (
              <Text style={s.muted}>No activity yet.</Text>
            ) : (
              entries.map((entry, i) => (
                <View key={i} style={[s.panel, {gap: 4}]}>
                  <Text style={s.label}>
                    {entry.private ? 'Only you  ·  ' : ''}
                    {new Date(entry.timestamp).toLocaleString(undefined, {
                      month: 'short',
                      day: 'numeric',
                      hour: 'numeric',
                      minute: '2-digit',
                    })}
                  </Text>
                  <Text style={s.text}>{entry.text}</Text>
                </View>
              ))
            )}
          </ScrollView>
        </View>
      </SafeAreaView>
    </Modal>
  );
}
