import React from 'react';
import * as Native from 'react-native';

// Font accessibility scaling is applied by native text after the phone width adjustment.
export const PhoneScale = React.createContext(1);

function useType(style: Native.StyleProp<Native.TextStyle>) {
  const scale = React.useContext(PhoneScale);
  if (scale === 1 || !style) return style;
  const {fontSize, lineHeight, letterSpacing} = Native.StyleSheet.flatten(style) ?? {};
  return [style, {
    ...(fontSize !== undefined && {fontSize: fontSize * scale}),
    ...(lineHeight !== undefined && {lineHeight: lineHeight * scale}),
    ...(letterSpacing !== undefined && {letterSpacing: letterSpacing * scale}),
  }];
}

export function Text(props: React.ComponentProps<typeof Native.Text>) {
  return <Native.Text {...props} style={useType(props.style)} />;
}

export function TextInput(props: React.ComponentProps<typeof Native.TextInput>) {
  const style = useType(props.style);
  if (Native.Platform.OS !== 'web') return <Native.TextInput {...props} style={style} />;

  // Safari zooms the page when a focused field renders below 16 CSS pixels.
  const fontSize = Math.max(16, Native.StyleSheet.flatten(style)?.fontSize ?? 16);
  return <Native.TextInput {...props} style={[style, {fontSize, outlineStyle: 'solid', outlineWidth: 0}]} />;
}

export function useGap(style: Native.StyleProp<Native.ViewStyle>) {
  const scale = React.useContext(PhoneScale);
  if (scale === 1 || !style) return style;
  const {gap} = Native.StyleSheet.flatten(style) ?? {};
  return typeof gap === 'number' ? [style, {gap: gap * scale}] : style;
}

export function View(props: React.ComponentProps<typeof Native.View>) {
  return <Native.View {...props} style={useGap(props.style)} />;
}
