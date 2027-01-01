import React from 'react';
import {Text, View} from './Phone';
import {AccessibilityInfo, Keyboard, Modal, Platform, Pressable, ScrollView, StyleSheet, type GestureResponderEvent, type StyleProp, type ViewStyle} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {c, layout, type} from './design';
import {keepTouch, useTap} from './gameSwipes';
import {SheetVisibility} from './navigation';
import {InMenu, Tool} from './UI';
import {pressGuard, pressTime} from './turnDraft';

export function focusOn(element: React.ComponentRef<typeof Pressable> | null) {
  if (!element) return;
  if (Platform.OS === 'ios') AccessibilityInfo.sendAccessibilityEvent(element, 'focus');
  else element.focus?.();
}

const Nested = React.createContext<React.RefObject<boolean> | undefined>(undefined);
export type Close = (event?: GestureResponderEvent, action?: () => void) => void;
type Content = React.ReactNode | ((close: Close) => React.ReactNode);
type SheetProps = {
  label: string;
  heading: React.RefObject<React.ComponentRef<typeof View> | null>;
  onClose: () => void;
  closeID?: string;
  topGap?: number;
  header?: React.ReactNode;
  children: Content;
  footer?: (close: Close) => React.ReactNode;
};

type OverlayProps = {
  // Receives focus once the overlay is showing.
  heading: React.RefObject<React.ComponentRef<typeof View> | null>;
  onClose: () => void;
  // Lets assistive technology use the backdrop as a button.
  dismissLabel?: string;
  style: StyleProp<ViewStyle>;
  children: (close: Close) => React.ReactNode;
};

function Overlay({heading, onClose, dismissLabel, style, children}: OverlayProps) {
  const parent = React.useContext(Nested);
  const visibility = React.useContext(SheetVisibility);
  const nested = React.useRef(false);
  const closed = React.useRef(false);
  React.useLayoutEffect(() => {
    Keyboard.dismiss();
    closed.current = false;
    if (parent) parent.current = true;
    else visibility?.(true);
    return () => {
      closed.current = true;
      if (parent) parent.current = false;
      else visibility?.(false);
    };
  }, [parent, visibility]);

  function close(event?: GestureResponderEvent, action?: () => void) {
    if (nested.current || closed.current) return;
    closed.current = true;

    // The next tap may land on the move button underneath.
    pressGuard.record(event && pressTime(event), event?.nativeEvent);
    onClose();
    action?.();
  }

  const dismiss = useTap(close);
  return (
    <Modal visible transparent onShow={() => {
      if (!nested.current && !closed.current) focusOn(heading.current);
    }} onRequestClose={() => close()}>
      <View accessibilityViewIsModal onTouchStart={keepTouch} style={[s.shade, style]} onAccessibilityEscape={() => close()}
        onStartShouldSetResponderCapture={pressGuard.captureRepeat}>
        <Pressable accessible={!!dismissLabel} accessibilityRole={dismissLabel ? 'button' : undefined} accessibilityLabel={dismissLabel}
          style={StyleSheet.absoluteFill} onPress={dismiss} />
        <Nested value={nested}>{children(close)}</Nested>
      </View>
    </Modal>
  );
}

export function BottomSheet({label, heading, onClose, closeID, topGap = layout.gap, header, children, footer}: SheetProps) {
  const {top, bottom} = useSafeAreaInsets();
  const start = React.useRef({x: 0, y: 0});
  return (
    <Overlay heading={heading} onClose={onClose} style={{justifyContent: 'flex-end', paddingTop: top + topGap}}>
      {close => <View style={[s.sheet, {paddingBottom: Math.max(bottom, layout.gutter)}]}>
        <View style={s.head} onStartShouldSetResponder={() => true}
          onResponderGrant={({nativeEvent: {pageX = 0, pageY}}) => {start.current = {x: pageX, y: pageY};}}
          onResponderRelease={event => {
            const {pageX = 0, pageY} = event.nativeEvent;
            const down = pageY - start.current.y;
            if (down >= layout.tap && down >= Math.abs(pageX - start.current.x)) close(event);
          }}>
          {header}
          <Tool testID={closeID} label={'Close ' + label} icon="close" onPress={close} />
        </View>
        {typeof children === 'function' ? children(close) : children}
        {footer?.(close)}
      </View>}
    </Overlay>
  );
}

export type Anchor = {x: number; y: number; width: number; height: number};

// Opens a list directly below the control at `anchor`, which stays in view under the shade.
export function Dropdown({label, anchor, heading, onClose, children}: Pick<OverlayProps, 'heading' | 'onClose' | 'children'> & {
  label: string; anchor: Anchor;
}) {
  const {bottom} = useSafeAreaInsets();
  return (
    <Overlay heading={heading} onClose={onClose} dismissLabel={'Close ' + label}
      style={{paddingTop: anchor.y + anchor.height, paddingBottom: Math.max(bottom, layout.gutter)}}>
      {close => <ScrollView testID="dropdown" style={[s.dropdown, {marginLeft: anchor.x, width: anchor.width}]} keyboardShouldPersistTaps="handled">
        <InMenu value>{children(close)}</InMenu>
      </ScrollView>}
    </Overlay>
  );
}

type Props = {title: string; inlineTitle?: boolean; onClose: () => void; children: Content; footer?: SheetProps['footer']};

export function FilterSheet({title, inlineTitle, onClose, children, footer}: Props) {
  const heading = React.useRef<React.ComponentRef<typeof View>>(null);
  const label = <View ref={heading} accessible accessibilityRole="header" style={inlineTitle && {flex: 1}}>
    <Text style={type.heading}>{title}</Text>
  </View>;
  return (
    <BottomSheet label={title} closeID="filters.close" heading={heading} header={inlineTitle && label} onClose={onClose} footer={footer}>
      {close => <ScrollView style={{flexShrink: 1}} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        {!inlineTitle && label}
        <InMenu value>{typeof children === 'function' ? children(close) : children}</InMenu>
      </ScrollView>}
    </BottomSheet>
  );
}

const s = StyleSheet.create({
  shade: {flex: 1, backgroundColor: c.shade},
  dropdown: {flexGrow: 0, flexShrink: 1, backgroundColor: c.panel, borderRadius: layout.radius},
  sheet: {alignSelf: 'center', backgroundColor: c.panel, overflow: 'hidden', borderTopLeftRadius: layout.radius, borderTopRightRadius: layout.radius,
    width: '100%', maxWidth: layout.maxWidth, maxHeight: '100%', paddingHorizontal: layout.gutter},
  head: {minHeight: layout.tap, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: layout.gap},
  content: {gap: layout.gap, paddingBottom: layout.gap},
});
