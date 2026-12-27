import React from 'react';
import {ActivityIndicator, Image, View, Text, StyleSheet, TextInput, Switch, useWindowDimensions, type GestureResponderEvent} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {c, layout, size, type} from './design';
import {Glass, GlassControl} from './Glass';
import {boardArt} from './boardArt';
import {isCompact} from './cardGuide';
import {pressGuard, pressTime} from './turnDraft';
export {c};
export function useCompact() {
  const {width, fontScale} = useWindowDimensions();
  return isCompact(width, fontScale);
}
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
    borderRadius: layout.radius,
  },
  button: {
    minHeight: 51,
    paddingHorizontal: 15,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 9,
  },
  row: {flexDirection: 'row', alignItems: 'center', gap: 10},
  controlRow: {flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, borderRadius: layout.radius},
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: layout.radius,
    borderColor: c.controlEdge,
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
    padding: 17,
    backgroundColor: c.panel,
    borderColor: c.line,
    borderWidth: 1,
    borderRadius: layout.radius,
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
export function Button({
  testID,
  accessibilityLabel,
  feedback,
  label,
  icon,
  onPress,
  soft = false,
  busy = false,
  disabled = false,
}: {
  label: string;
  testID?: string;
  accessibilityLabel?: string;
  feedback?: string;
  icon?: Icon;
  onPress: (event: GestureResponderEvent) => void;
  soft?: boolean;
  busy?: boolean;
  disabled?: boolean;
}) {
  const color = disabled ? c.muted : c.white;
  return (
    <GlassControl
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityValue={feedback ? {text: feedback} : undefined}
      accessibilityState={busy ? {busy} : undefined}
      disabled={disabled || busy}
      onPress={onPress}
      testID={testID}
      style={s.button}
      surface={soft ? c.line : c.primary}
    >
      {icon && <Ionicons name={icon} size={20} color={feedback ? 'transparent' : color} />}
      <Text style={{...type.strong, color, textAlign: 'center', flexShrink: 1, paddingVertical: 8, opacity: feedback || busy ? 0 : 1}}>
        {label}
      </Text>
      {busy && <ActivityIndicator style={StyleSheet.absoluteFill} color={c.white} />}
      {!!feedback && (
        <View style={[StyleSheet.absoluteFill, s.row, {justifyContent: 'center'}]}>
          <Ionicons name="checkmark" size={20} color={color} />
          <Text accessibilityLiveRegion="polite" style={[type.strong, {color, flexShrink: 1}]}>{feedback}</Text>
        </View>
      )}
    </GlassControl>
  );
}
export function Tool({
  testID,
  label,
  icon,
  onPress,
  disabled,
}: {
  testID?: string;
  label: string;
  icon: Icon;
  onPress: (event: GestureResponderEvent) => void;
  disabled?: boolean;
}) {
  return (
    <GlassControl
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={testID}
      disabled={disabled}
      onPress={onPress}
      style={[s.icon, {width: layout.tap, height: layout.tap, borderRadius: layout.tap / 2}]}
    >
      <Ionicons size={21} name={icon} color={disabled ? c.muted : c.white} />
    </GlassControl>
  );
}
export function Field({label, trailing, ...props}: React.ComponentProps<typeof TextInput> & {label: string; trailing?: React.ReactNode}) {
  return (
    <View style={{gap: 7}}>
      <Text style={[s.text, {fontWeight: '600', fontSize: size.body}]}>{label}</Text>
      <Glass style={s.field}>
        <TextInput
          testID={`field.${label}`}
          autoCapitalize="none"
          autoCorrect={false}
          placeholderTextColor={c.muted}
          accessibilityLabel={label}
          selectionColor={c.hot}
          style={s.input}
          {...props}
        />
        {trailing}
      </Glass>
    </View>
  );
}
export function Toggle({
  title,
  detail,
  value,
  disabled,
  onChange,
}: {
  title: string;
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
        accessibilityLabel={title}
        accessibilityState={{disabled}}
        value={value}
        disabled={disabled}
        trackColor={{true: c.switchOn, false: c.switchOff}}
        onValueChange={onChange}
      />
    </View>
  );
}

// Going back edits one decision. Cancel abandons the unsubmitted move.
export function MoveControls({label, back, cancel, disabled, stage, backID, cancelID, accessibilityLabel}: {
  label: string; back: () => void; cancel?: () => void; disabled?: boolean; stage?: boolean;
  backID?: string; cancelID?: string; accessibilityLabel?: string;
}) {
  function guard(action: () => void) {
    return (event: GestureResponderEvent) => {
      pressGuard.record(pressTime(event), event.nativeEvent, 'action');
      action();
    };
  }
  const destination = label.replace(/^Back to /, '');
  return (
    <View style={move.row}>
      <GlassControl glassInset={4} surface={c.revisionSurface} accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label} testID={backID ?? (stage ? 'stage.back' : 'payment.change')}
        onPress={guard(back)} disabled={disabled} style={[move.button, disabled && move.dim]}>
        <View style={move.previous}>
          <Ionicons name="chevron-back" size={19} color={c.revision} />
          <Text style={move.backLabel}>{destination.charAt(0).toUpperCase() + destination.slice(1)}</Text>
        </View>
      </GlassControl>
      {cancel && <GlassControl glassInset={4} surface={c.cancelSurface} testID={cancelID ?? (stage ? 'stage.cancel' : 'payment.cancel')} accessibilityRole="button"
        accessibilityLabel="Cancel move" disabled={disabled} onPress={guard(cancel)}
        style={[move.button, disabled && move.dim]}>
        <CancelLabel />
      </GlassControl>}
    </View>
  );
}

export function CancelLabel() {
  return <View style={move.cancel}><Text style={move.cancelLabel}>Cancel move</Text></View>;
}

const move = StyleSheet.create({
  row: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6},
  button: {minHeight: layout.tap, minWidth: layout.tap, maxWidth: '100%', justifyContent: 'center', borderRadius: 11},
  previous: {flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 36,
    paddingVertical: 6, paddingLeft: 8, paddingRight: 13, borderWidth: 1, borderRadius: 11,
    borderColor: c.backBorder},
  backLabel: {...type.strong, fontWeight: '700', color: c.backText, flexShrink: 1},
  cancelLabel: {...type.strong, color: c.cancelText, flexShrink: 1},
  cancel: {paddingHorizontal: 12, paddingVertical: 7, borderWidth: 1, borderRadius: 12,
    borderColor: c.cancelBorder, backgroundColor: c.cancelSurface},
  dim: {opacity: 0.55},
});

export function Revision({label, style, children, onPress, ...props}: React.ComponentProps<typeof GlassControl> & {label: string}) {
  return (
    <GlassControl accessibilityRole="button" accessibilityLabel={children ? undefined : label} surface={c.revisionSurface} {...props}
      onPress={event => {
        pressGuard.record(pressTime(event), event.nativeEvent, 'action');
        onPress?.(event);
      }}
      style={[s.row, {borderRadius: layout.radius, paddingVertical: 7, gap: 5, paddingHorizontal: 10,
        justifyContent: 'center', flexShrink: 1}, style]}>
      {children}
      <Ionicons accessible={false} name="arrow-undo-outline" size={17} color={props.disabled ? c.muted : c.revision} />
      <Text style={{fontSize: size.small, fontWeight: '600', color: props.disabled ? c.muted : c.revision, flexShrink: 1}}>{label}</Text>
    </GlassControl>
  );
}
