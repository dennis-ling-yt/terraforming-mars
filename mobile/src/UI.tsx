import React from 'react';
import {Image, View, Text, Pressable, StyleSheet, TextInput, TextInputProps, Switch, useWindowDimensions, type GestureResponderEvent} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {c, layout, size, type} from './design';
import {Glass} from './Glass';
import {boardArt} from './boardArt';
import {isCompact} from './cardGuide';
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
    minHeight: layout.tap,
    minWidth: layout.tap,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: layout.radius,
    backgroundColor: c.panel,
  },
  button: {
    minHeight: 51,
    borderRadius: 22,
    paddingHorizontal: 15,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 9,
  },
  row: {flexDirection: 'row', alignItems: 'center', gap: 10},
  field: {
    minHeight: 52,
    borderRadius: layout.radius,
    borderWidth: 1,
    borderColor: c.line,
    backgroundColor: c.panel,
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
  error: {
    marginBottom: 8,
    padding: 13,
    marginHorizontal: 16,
    borderRadius: layout.radius,
    backgroundColor: c.error,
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
        {title === 'Terraformars' && <Ionicons name="planet" size={39} color={c.hot}/>}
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
  disabled = false,
}: {
  label: string;
  testID?: string;
  accessibilityLabel?: string;
  feedback?: string;
  icon?: Icon;
  onPress: (event: GestureResponderEvent) => void;
  soft?: boolean;
  disabled?: boolean;
}) {
  const color = disabled ? c.muted : c.white;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityValue={feedback ? {text: feedback} : undefined}
      accessibilityState={{disabled}}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      style={({pressed}) => [
        s.button,
        {backgroundColor: disabled ? c.raised : soft ? c.line : c.primary, opacity: pressed ? 0.7 : 1},
      ]}
    >
      {icon && <Ionicons name={icon} size={20} color={feedback ? 'transparent' : color} />}
      <Text style={{...type.strong, color, textAlign: 'center', flexShrink: 1, paddingVertical: 8, opacity: feedback ? 0 : 1}}>
        {label}
      </Text>
      {!!feedback && (
        <View style={[StyleSheet.absoluteFill, s.row, {justifyContent: 'center'}]}>
          <Ionicons name="checkmark" size={20} color={color} />
          <Text accessibilityLiveRegion="polite" style={[type.strong, {color, flexShrink: 1}]}>{feedback}</Text>
        </View>
      )}
    </Pressable>
  );
}
export function Tool({
  label,
  icon,
  onPress,
  disabled,
}: {
  label: string;
  icon: Icon;
  onPress: (event: GestureResponderEvent) => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({pressed}) => ({opacity: disabled ? 0.4 : pressed ? 0.6 : 1})}
    >
      <Glass style={{width:44,height:44,alignItems:'center',justifyContent:'center'}}>
        <Ionicons size={21} name={icon} color={c.white} />
      </Glass>
    </Pressable>
  );
}
export function Field({label, ...props}: TextInputProps & {label: string}) {
  return (
    <View style={{gap: 7}}>
      <Text style={[s.text, {fontWeight: '600', fontSize: size.body}]}>{label}</Text>
      <TextInput
        testID={`field.${label}`}
        autoCapitalize="none"
        autoCorrect={false}
        placeholderTextColor={c.muted}
        accessibilityLabel={label}
        selectionColor={c.hot}
        style={s.field}
        {...props}
      />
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
        value={value}
        disabled={disabled}
        trackColor={{true: c.switchOn, false: c.switchOff}}
        onValueChange={onChange}
      />
    </View>
  );
}

export function Revision({label, full = false}: {label: string; full?: boolean}) {
  return (
    <View style={[s.row, {borderRadius: layout.radius, backgroundColor: c.revisionSurface, paddingVertical: 7,
      minHeight: full ? layout.tap : 32, gap: 5, paddingHorizontal: 10, justifyContent: 'center', flexShrink: 1}]}>
      <Ionicons name="arrow-undo-outline" size={17} color={c.revision} />
      <Text style={{fontSize: size.small, fontWeight: '600', color: c.revision, flexShrink: 1}}>{label}</Text>
    </View>
  );
}
