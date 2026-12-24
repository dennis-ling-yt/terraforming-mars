import React from 'react';
import {Modal, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {c, layout, type} from './design';

type Props = {title: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode};

export function FilterSheet({title, onClose, children, footer}: Props) {
  const {top, bottom} = useSafeAreaInsets();
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View accessibilityViewIsModal style={[s.shade, {paddingTop: top + layout.gap}]}>
        <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={[s.sheet, {paddingBottom: bottom + layout.gap}]} onAccessibilityEscape={onClose}>
          <View style={s.head}>
            <Text accessibilityRole="header" style={[type.head, {flex: 1}]}>{title}</Text>
            <Pressable testID="filters.close" accessibilityRole="button" accessibilityLabel={'Close ' + title}
              style={s.close} onPress={onClose}>
              <Text style={[type.strong, {color: c.revision}]}>Close</Text>
            </Pressable>
          </View>
          <ScrollView style={{flexShrink: 1}} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
          {footer}
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  shade: {flex: 1, justifyContent: 'flex-end', alignItems: 'center', backgroundColor: c.shade},
  sheet: {backgroundColor: c.panel, borderTopLeftRadius: 18, borderTopRightRadius: 18,
    width: '100%', maxWidth: layout.maxWidth, maxHeight: '100%', paddingHorizontal: layout.gutter},
  head: {flexDirection: 'row', alignItems: 'center', gap: layout.gap, paddingTop: layout.gap},
  close: {minWidth: layout.tap, minHeight: layout.tap, justifyContent: 'center', alignItems: 'flex-end'},
  content: {gap: layout.gap, paddingBottom: layout.gap},
});
