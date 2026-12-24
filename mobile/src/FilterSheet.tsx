import React from 'react';
import {Modal, Pressable, ScrollView, StyleSheet, Text, View, type GestureResponderEvent} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {c, layout, type} from './design';
import {focusOn, useSheetSwipe} from './CardRow';

type Props = {title: string; onClose: (event?: GestureResponderEvent) => void; children: React.ReactNode; footer?: React.ReactNode};

export function FilterSheet({title, onClose, children, footer}: Props) {
  const {top, bottom} = useSafeAreaInsets();
  const heading = React.useRef<React.ComponentRef<typeof View>>(null);
  const swipe = useSheetSwipe(onClose);
  return (
    <Modal visible transparent animationType="fade" onShow={() => focusOn(heading.current)} onRequestClose={() => onClose()}>
      <View accessibilityViewIsModal style={[s.shade, {paddingTop: top + layout.gap}]}>
        <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={[s.sheet, {paddingBottom: bottom + layout.gap}]} onAccessibilityEscape={onClose}>
          <View style={s.head} {...swipe}>
            <View ref={heading} accessible accessibilityRole="header" style={{flex: 1}}>
              <Text style={type.head}>{title}</Text>
            </View>
            <Pressable testID="filters.close" accessibilityRole="button" accessibilityLabel={'Close ' + title}
              style={({pressed}) => [s.close, pressed && {opacity: 0.6}]} onPress={onClose}>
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
