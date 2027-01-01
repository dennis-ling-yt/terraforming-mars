import React from 'react';
import {Text, TextInput, View} from './Phone';
import {ActivityIndicator, Image, Platform, Pressable, StyleSheet, type ViewStyle, Switch, useWindowDimensions, type GestureResponderEvent} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {c, layout, phoneScale, size, type} from './design';
import {boardArt} from './boardArt';
import {isCompact} from './cardGuide';
import {usePressVisit, useTap} from './gameSwipes';
import {pressGuard, pressTime} from './turnDraft';
export {c};
export function useCompact() {
  const {width, fontScale} = useWindowDimensions();
  return isCompact(width, fontScale);
}

// The fill of a panel, for what stands on the background picture without the room of one.
export const solid = {backgroundColor: c.panel, borderColor: c.line, borderWidth: 1, borderRadius: layout.radius};

export const styles = StyleSheet.create({
  page: {backgroundColor: c.bg, flex: 1},
  wrap: {width: '100%', maxWidth: layout.maxWidth, alignSelf: 'center', flex: 1},
  content: {paddingHorizontal: 20, paddingTop: 16, paddingBottom: 48, gap: 16},
  title: type.title,
  head: type.head,
  text: {fontSize: size.head, color: c.white, lineHeight: 23},
  muted: {fontSize: size.small, lineHeight: 21, color: c.muted},
  label: type.label,
  icon: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  button: {
    minHeight: 51,
    borderRadius: layout.gap,
    paddingHorizontal: 15,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 9,
  },
  row: {flexDirection: 'row', alignItems: 'center', gap: 10},
  controlRow: {flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12},
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: layout.radius,
    borderColor: c.controlEdge,
    borderWidth: 1,
    backgroundColor: c.panel,
    paddingRight: 4,
  },
  input: {
    flex: 1,
    minHeight: 50,
    paddingHorizontal: 15,
    color: c.white,
    fontSize: size.head,
  },
  panel: {
    ...solid,
    padding: 17,
    gap: 10,
  },
  hero: {minHeight: 122, justifyContent: 'flex-end'},
  notice: {
    marginBottom: 8,
    padding: 13,
    marginHorizontal: 16,
    borderRadius: layout.radius,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
});
const s = styles;
type Icon = React.ComponentProps<typeof Ionicons>['name'];
export function Backdrop() {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Image source={boardArt.backdrop} accessible={false} style={{width: '100%', height: '100%', opacity: 0.42}} />
    </View>
  );
}
export function Banner({title, tag}: {title: string; tag: string}) {
  return (
    <View style={s.hero}>
      <View style={[s.row, {paddingVertical: 12}]}>
        {title === 'Terraformars' && <View aria-hidden><Ionicons name="planet" size={39} color={c.hot} /></View>}
        <View style={{flex:1}}>
          <Text style={[s.label, {color: c.gold}]}>{tag}</Text>
          <Text style={[s.title, {marginTop: 1}]}>{title}</Text>
        </View>
      </View>
    </View>
  );
}
// Whether a control is off. During the first moment of a check it is off but keeps its look, since most checks end at once.
// In a chain of || a value that can be 'check' goes last, so that a control with another reason to be off looks off.
export type Off = boolean | 'check';

// Shows at once that a check is running, so a touch on a control that only looks ready gets an answer.
export const ShowCheck = React.createContext<(() => void) | undefined>(undefined);

type ControlProps = Omit<React.ComponentProps<typeof Pressable>, 'style' | 'children' | 'disabled'> &
  Pick<React.ComponentProps<typeof View>, 'style'> & {pressCanceled?: boolean; disabled?: Off};

export function Control({children, style, disabled: off = false, accessibilityState, onPress, pressCanceled, visit, focusOffset = -2, ...props}: ControlProps & {
  children?: React.ReactNode | ((focused: boolean) => React.ReactNode);
  visit?: {live: boolean};
  focusOffset?: number;
}) {
  const disabled = !!off;
  const checking = off === 'check';
  const showCheck = checking ? React.use(ShowCheck) : undefined;
  const current = usePressVisit(undefined, disabled, !!visit);
  const press = useTap(onPress);
  const [focused, setFocused] = React.useState(false);
  const link = Platform.OS === 'web' && props.accessibilityRole === 'link';
  return <Pressable
    aria-checked={accessibilityState?.checked} aria-selected={accessibilityState?.selected}
    aria-busy={accessibilityState?.busy} aria-expanded={accessibilityState?.expanded}
    {...props} {...checking && {[Platform.OS === 'web' ? 'onPointerDown' : 'onTouchStart']: showCheck}}
    disabled={disabled} onPress={press && (event => {
      if (current.live && (!visit || visit.live)) press(event);
    })}
    onKeyDown={link ? event => {
      props.onKeyDown?.(event);
      const {key, repeat, isComposing} = event.nativeEvent;

      // A link without an href has no native Enter click on web.
      if (!disabled && key === 'Enter' && !repeat && !isComposing && !event.defaultPrevented &&
          event.currentTarget instanceof window.HTMLElement) event.currentTarget.click();
    } : props.onKeyDown}
    onFocus={event => {setFocused(true); props.onFocus?.(event);}}
    onBlur={event => {setFocused(false); props.onBlur?.(event);}}
    accessibilityState={{...accessibilityState, disabled}}
    style={({pressed}) => [
      {minHeight: layout.tap, minWidth: layout.tap},
      disabled && !checking && {opacity: 0.7},
      style,

      // A web control that is off lets touches on its padding through to what is behind it.
      checking && {pointerEvents: 'auto'},
      focused && !disabled && {outlineWidth: 2, outlineColor: c.white, outlineOffset: focusOffset},
      pressed && !disabled && !pressCanceled && {opacity: 0.65},
    ]}>
    {typeof children === 'function' ? children(focused) : children}
  </Pressable>;
}

export function Button({
  testID,
  pressCanceled,
  onBlur,
  accessibilityLabel,
  feedback,
  label,
  icon,
  onPressIn,
  onPressOut,
  onKeyDown,
  onKeyUp,
  onPress,
  visit,
  scaled = false,
  move = false,
  soft = false,
  busy = false,
  disabled = false,
}: {
  visit?: {live: boolean};
  label: string;
  testID?: string;
  pressCanceled?: boolean;
  onBlur?: ControlProps['onBlur'];
  accessibilityLabel?: string;
  feedback?: string;
  icon?: Icon;
  onPressIn?: ControlProps['onPressIn'];
  onPressOut?: ControlProps['onPressOut'];
  onKeyDown?: ControlProps['onKeyDown'];
  onKeyUp?: ControlProps['onKeyUp'];
  onPress: (event: GestureResponderEvent) => void;
  scaled?: boolean;
  move?: boolean;
  soft?: boolean;
  busy?: boolean;
  disabled?: Off;
}) {
  const scale = phoneScale(useWindowDimensions().width);
  const color = disabled === true || busy ? c.muted : soft ? c.white : c.ink;
  const backgroundColor = disabled === true || busy ? c.raised : soft ? c.line : c.cyan;
  return (
    <Control visit={visit}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      pressCanceled={pressCanceled}
      onBlur={onBlur}
      accessibilityValue={feedback ? {text: feedback} : undefined}
      accessibilityState={busy ? {busy} : undefined}
      disabled={disabled || busy}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
      onPress={onPress}
      testID={testID}
      style={[s.button, {backgroundColor, opacity: 1},
        scaled && {minHeight: Math.max(layout.tap, 51 * scale), gap: 9 * scale}, move && {minHeight: 54 * scale}]}
    >
      {icon && <Ionicons name={icon} size={scaled ? 20 * scale : 20} color={feedback ? 'transparent' : color} />}
      <Text style={[type.strong, move && {fontSize: size.heading, lineHeight: 26},
        {color, textAlign: 'center', flexShrink: 1, paddingVertical: 8, opacity: feedback || busy ? 0 : 1}]}>
        {label}
      </Text>
      {busy && <ActivityIndicator style={StyleSheet.absoluteFill} color={c.white} />}
      {!!feedback && (
        <View style={[StyleSheet.absoluteFill, s.row, {justifyContent: 'center'}]}>
          <Ionicons name="checkmark" size={20} color={color} />
          <Text accessibilityLiveRegion="polite" style={[type.strong, {color, flexShrink: 1}]}>{feedback}</Text>
        </View>
      )}
    </Control>
  );
}
export function Tool({
  testID,
  label,
  icon,
  onPressIn,
  onPress,
  disabled,
  busy,
  small,
  style,
}: {
  testID?: string;
  label: string;
  icon: Icon;
  style?: ViewStyle;
  onPressIn?: (event: GestureResponderEvent) => void;
  onPress: (event: GestureResponderEvent) => void;
  disabled?: Off;

  // Looks off while its own work runs, yet keeps the focus.
  busy?: boolean;

  // A smaller picture in the same tap area, for a helper beside the main controls.
  small?: boolean;
}) {
  const scale = phoneScale(useWindowDimensions().width);
  return (
    <Control
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{busy}}
      testID={testID}
      disabled={disabled}
      onPressIn={onPressIn}
      onPress={onPress}
      style={[s.icon, {width: layout.tap, height: layout.tap, opacity: 1}, style]}
    >
      <Ionicons size={(small ? 18 : 24) * scale} allowFontScaling={false} name={icon} color={disabled === true || busy ? c.muted : c.white} />
    </Control>
  );
}
export function Field({label, trailing, ...props}: React.ComponentProps<typeof TextInput> & {label: string; trailing?: React.ReactNode}) {
  const [focused, setFocused] = React.useState(false);
  return (
    <View style={{gap: 7}}>
      <Text style={[s.text, {fontWeight: '600', fontSize: size.body}]}>{label}</Text>
      <View style={[s.field, focused && {borderColor: c.revision}]}>
        <TextInput
          testID={`field.${label}`}
          autoCapitalize="none"
          autoCorrect={false}
          placeholderTextColor={c.muted}
          accessibilityLabel={label}
          selectionColor={c.hot}
          style={s.input}
          {...props}
          onFocus={Platform.OS === 'web' ? event => {
            setFocused(true);
            props.onFocus?.(event);
          } : props.onFocus}
          onBlur={Platform.OS === 'web' ? event => {
            setFocused(false);
            props.onBlur?.(event);
          } : props.onBlur}
        />
        {trailing}
      </View>
    </View>
  );
}
export function Toggle({
  title,
  label = title,
  detail,
  value,
  disabled,
  onChange,
}: {
  title: string;
  label?: string;
  detail?: string;
  value: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <View style={s.row}>
      <View style={{flex: 1, gap: 3}}>
        <Text style={s.text}>{title}</Text>
        {detail && <Text style={s.muted}>{detail}</Text>}
      </View>
      <Switch
        accessibilityLabel={label}
        accessibilityState={{disabled}}

        // iOS fades a disabled switch itself.
        style={Platform.OS === 'web' && disabled && {opacity: 0.5}}
        value={value}
        disabled={disabled}
        trackColor={{true: c.switchOn, false: c.switchOff}}
        onValueChange={onChange}
      />
    </View>
  );
}

export function Revision({label, style, children, onPress, visit, ...props}: ControlProps & {visit?: {live: boolean}; label: string; children?: React.ReactNode}) {
  const icon: Icon = label.startsWith('Cancel') ? 'close-outline'
    : label === 'Refresh' ? 'refresh-outline'
    : label === 'Board' ? 'grid-outline'
    : label.startsWith('Edit') ? 'create-outline'
    : 'arrow-undo-outline';
  return (
    <Control accessibilityRole="button" accessibilityLabel={children ? undefined : label} {...props} visit={visit}
      onPress={event => {
        pressGuard.record(pressTime(event), event.nativeEvent, 'action');
        onPress?.(event);
      }}
      style={[s.row, {paddingVertical: 7, gap: 5, paddingHorizontal: 10,
        justifyContent: 'center', flexShrink: 1}, style]}>
      {children}
      <Ionicons accessible={false} name={icon} size={17} color={props.disabled === true ? c.muted : c.revision} />
      <Text style={{fontSize: size.small, fontWeight: '600', color: props.disabled === true ? c.muted : c.revision, flexShrink: 1}}>{label}</Text>
    </Control>
  );
}
