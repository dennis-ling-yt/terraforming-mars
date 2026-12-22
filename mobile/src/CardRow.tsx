import React, {useState} from 'react';
import {AccessibilityInfo, Platform, Image, Modal, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import {cardInfo} from './cards';
import {cardEffect, standardDescriptions} from './effects';
import {artwork} from './artwork';
import type {Card, PlayCheck} from './game';
import {actionRules} from './actionRules';
import {playLabels, storedAmount} from './cardGuide';
import {c, layout, type, tags, kinds, resources} from './design';
import {Button, Tool, Revision} from './UI';
import {GameIcon} from './GameIcon';

export function Tags({names, full = false}: {names: string[]; full?: boolean}) {
  return (
    <View style={s.tags}>
      {names.map((name, i) => {
        const item = tags[name];
        return (
          <View
            key={i}
            accessible
            accessibilityLabel={item?.label ?? name}
            style={[s.tag, full && s.full]}
          >
            <GameIcon
              name={item?.icon ?? 'pricetag'}
              color={item?.color ?? c.white}
              size={full ? 16 : 14}
            />
            {full && <Text style={type.small}>{item?.label ?? name}</Text>}
          </View>
        );
      })}
    </View>
  );
}
type Props = {
  card: Card;
  selected?: boolean;
  owner?: string;
  onPress?: () => void;
  limit?: boolean;
  warnings?: React.ReactNode;
  check?: PlayCheck;
  actionStatus?: string;
  useAction?: boolean;
  shortcut?: {label: string; onPress: () => void};
};
function describe({card, owner, check, actionStatus, useAction, onPress, limit}: Props) {
  const name = card.name.replace(/:SP$/, '');
  const info = cardInfo(card.name);
  const rules = actionRules(card.name);
  const effect = (useAction && rules?.action) || cardEffect(card.name);
  const play = playLabels(check);
  const standard = Object.hasOwn(standardDescriptions, card.name) ? standardDescriptions[card.name] : undefined;
  const kind = info.type || (standard ? 'Standard project' : 'Card');
  const locked = !!card.isDisabled && !!onPress;
  const unavailable = locked || !!limit;
  const status = play?.label ?? actionStatus ?? (locked ? 'Cannot select' : limit ? 'Selection full' : undefined);
  const positive = actionStatus === 'Action ready';
  const playIcon = check && (
    <Ionicons testID="card.playStatus" name={check.playable ? 'checkmark-circle' : 'ban'}
      accessibilityLabel={check.playable ? 'Playable' : 'Cannot play now'}
      size={20} color={check.playable ? c.mint : c.blocked} />
  );
  const hint = play ? (
    !check?.playable && <Text testID="card.blocker" style={[type.small, s.statusText, {color: c.blocked}]}>{status}</Text>
  ) : status ? (
    <View style={s.status}>
      <Ionicons name={positive ? 'checkmark-circle' : locked ? 'lock-closed' : 'information-circle-outline'}
        size={16} color={positive ? c.mint : locked ? c.warning : c.muted} />
      <Text style={[type.small, s.statusText, positive && {color: c.mint}, locked && {color: c.warning}]}>{status}</Text>
    </View>
  ) : null;
  const image = Object.hasOwn(artwork, card.name) ? artwork[card.name] : artwork['Mars Table'];
  const price =
    kind === 'corporation'
      ? info.startingMegaCredits
      : kind === 'prelude'
        ? undefined
        : (card.calculatedCost ?? info.cost);
  const description = info.description || standard;
  const badge = <Text style={[s.kind, {color: kinds[kind] ?? c.muted}]}>{kind}</Text>;
  const amount = price === undefined ? null : <Text style={s.price}>{price} M€</Text>;
  const stock = !!card.resources && <Text style={s.stock}>◆ {card.resources}</Text>;
  const condition = info.requirements;
  const quantity = card.resources ? storedAmount(card.resources, info.resourceType) : undefined;
  const production = card.bonusResource?.map((key) => resources[key]?.label ?? key).join(' + ');
  const extra = [owner, production && production + ' production'].filter(Boolean).join(' · ');
  const context = extra ? <Text style={s.stock}>{extra}</Text> : null;
  const label = [
    name,
    extra,
    effect,
    kind,
    status,
    !useAction && price !== undefined && (kind === 'corporation' ? 'Starts with ' : '') + price + ' M€',
    ...info.tags,
    condition,
    quantity,
  ]
    .filter(Boolean)
    .join(', ');
  return {name, info, effect, kind, locked, unavailable, image, description, badge, amount, stock,
    condition, extra, context, label, quantity, rules, play, playIcon, hint};
}

export function focusOn(element: React.ComponentRef<typeof Pressable> | null) {
  if (!element) return;
  if (Platform.OS === 'ios') AccessibilityInfo.sendAccessibilityEvent(element, 'focus');
  else element.focus?.();
}

// After a modal closes, return focus to the same control if its row still exists.
// `left` is true when closing it also opened another screen.
export function useDetailFocus(open: boolean, left?: React.RefObject<boolean>) {
  const trigger = React.useRef<React.ComponentRef<typeof Pressable>>(null);
  const previous = React.useRef(false);
  React.useEffect(() => {
    const closed = previous.current && !open;
    previous.current = open;
    if (!closed) return;
    if (left?.current) {
      left.current = false;
      return;
    }
    const frame = requestAnimationFrame(() => focusOn(trigger.current));
    return () => cancelAnimationFrame(frame);
  }, [open, left]);
  return trigger;
}

export function CardRow(props: Props) {
  const [open, setOpen] = useState(false);
  const left = React.useRef(false);
  const trigger = useDetailFocus(open, left);
  const {card, onPress, selected, warnings, useAction} = props;
  const {name, info, effect, locked, unavailable, image, badge, amount, stock,
    condition, extra, context, label, hint, playIcon} = describe(props);
  return (
    <View style={[s.box, selected && s.selected]}>
      <View style={s.row}>
        <Pressable
          accessibilityRole="button"
          ref={trigger}
          testID={`details.${card.name}`}
          accessibilityLabel={'Details for ' + label}
          onPress={() => setOpen(true)}
          style={({pressed}) => [s.main, pressed && s.pressed]}
        >
          <Image accessible={false} source={image} resizeMode="cover" style={s.thumbnail} />
          <View style={s.copy}>
            <View style={[s.summary, !onPress && s.withArrow]}>
              <View style={s.meta}>
                {badge}
                {stock}
              </View>
              <Text style={type.strong}>{name}</Text>
              {context}
              {(!!info.tags.length || (!useAction && (!!amount || !!condition))) && (
                <View style={s.meta}>
                  {!useAction && amount}
                  <Tags names={info.tags} />
                  {!useAction && !!condition && <Ionicons name="alert-circle-outline" color={c.warning} size={16} />}
                </View>
              )}
            </View>
            {hint}
            {!!effect && (
              <Text testID="card-effect" style={s.effect}>
                {effect.split(' · ').map((part, i) => (
                  <React.Fragment key={i}>
                    {i > 0 && <Text style={s.divider}>{' │\u00a0'}</Text>}
                    {part}
                  </React.Fragment>
                ))}
              </Text>
            )}
          </View>
          {!onPress && (
            <View style={[s.arrow, !!playIcon && {top: 28}]}>
              <Ionicons name="chevron-forward" size={18} color={c.muted} />
            </View>
          )}
        </Pressable>
        {onPress && (
          <Pressable
            testID={`select.${card.name}`}
            accessibilityRole="checkbox"
            aria-checked={!!selected}
            accessibilityLabel={(selected ? 'Undo ' : 'Select ') + name + (extra ? ', ' + extra : '') + (locked ? ', locked' : props.limit ? ', selection full' : '')}
            accessibilityState={{disabled: unavailable, checked: !!selected}}
            disabled={unavailable}
            onPress={onPress}
            style={({pressed}) => [s.check, !!playIcon && s.checkWithStatus, pressed && s.pressed]}
          >
            {!(locked && playIcon) && <Ionicons
              name={locked ? 'lock-closed' : selected ? 'checkmark-circle' : 'ellipse-outline'}
              size={26}
              color={selected ? c.mint : locked ? c.warning : c.muted}
            />}
            {!unavailable && <Text style={[type.small, selected && {color: c.revision, fontWeight: '600'}]}>{selected ? 'Undo' : 'Pick'}</Text>}
          </Pressable>
        )}
        {!!playIcon && (
          <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
            aria-hidden style={s.corner}>{playIcon}</View>
        )}
      </View>
      {warnings}
      {open && <CardDetails {...props} onClose={() => setOpen(false)} shortcut={props.shortcut && {
        label: props.shortcut.label,
        onPress: () => {
          left.current = true;
          props.shortcut?.onPress();
        },
      }} />}
    </View>
  );
}

export function CardDetails(props: Props & {onClose: () => void}) {
  const insets = useSafeAreaInsets();
  const {card, selected, warnings, limit, onPress, onClose: close} = props;
  const {name, info, kind, unavailable, image, description, badge, amount, condition,
    context, quantity, rules, play, playIcon, hint} = describe({...props, check: props.check ?? card.playCheck});
  const priceLabel = amount && (
    <View style={s.meta}>
      <Text style={type.small}>{kind === 'corporation' ? 'Starting funds' : 'Play cost'}</Text>
      {amount}
    </View>
  );
  function choose() {
    close();
    onPress?.();
  }
  return (
    <Modal transparent visible animationType="fade" onRequestClose={close}>
      <View style={[s.scrim, {paddingTop: insets.top + 12}]} accessibilityViewIsModal>
        <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={close} />
        <View style={[s.sheet, {paddingBottom: Math.max(insets.bottom, layout.gutter)}]}>
          <ScrollView bounces={false} contentContainerStyle={{paddingBottom: 18}}>
            <View style={s.hero}>
              <Image accessible={false} source={image} style={{width: '100%', height: '100%'}} />
            </View>
            <View style={s.detail}>
              <View style={[s.meta, {justifyContent: 'space-between'}]}>
                {badge}
                {playIcon ?? priceLabel}
              </View>
              <Text accessibilityRole="header" style={type.heading}>
                {name}
              </Text>
              {!!play && priceLabel}
              {context}
              {hint}
              {!!info.tags.length && <Tags full names={info.tags} />}
              {!!condition && (
                <View style={s.condition}>
                  <Text style={[type.label, {color: c.warning}]}>Requirements</Text>
                  <Text style={type.body}>{condition}</Text>
                  {play?.details.map((text, i) => <Text key={i} style={type.small}>{text}</Text>)}
                </View>
              )}
              {rules && (
                <View style={s.parts}>
                  {[
                    ['On play', rules.onPlay],
                    ['Action', rules.action],
                    ['Effect', rules.ongoing],
                    ['Points', rules.points],
                  ].map(([title, text]) => text && (
                    <View key={title}>
                      <Text style={type.label}>{title}</Text>
                      <Text style={type.body}>{text}</Text>
                    </View>
                  ))}
                  <Text style={type.label}>Full rules</Text>
                </View>
              )}
              <Text selectable style={s.rules}>
                {description || 'No summary available for this card.'}
              </Text>
              {!!quantity && <Text style={s.stock}>◆ {quantity}</Text>}
              {warnings}
              {limit && <Text style={type.small}>Undo a selection to choose another card.</Text>}
            </View>
          </ScrollView>
          <View style={s.close}>
            <Tool label="Close details" icon="close" onPress={close} />
          </View>
          <View style={{paddingHorizontal: layout.gutter}}>
            {props.shortcut ? (
              <Button testID="card.start" label={props.shortcut.label} icon="arrow-forward"
                onPress={() => {close(); props.shortcut?.onPress();}} />
            ) : !onPress || unavailable ? (
              <Button label="Done" soft onPress={close} />
            ) : selected ? (
              <Pressable accessibilityRole="button" accessibilityLabel="Undo selection" onPress={choose}>
                <Revision label="Undo selection" full />
              </Pressable>
            ) : (
              <Button label="Select card" icon="checkmark-circle-outline" onPress={choose} />
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}
const s = StyleSheet.create({
  box: {
    borderRadius: layout.radius,
    borderWidth: 1,
    borderColor: c.line,
    backgroundColor: c.panel,
    padding: layout.gap,
  },
  row: {flexDirection: 'row', alignItems: 'stretch'},
  main: {flex: 1, flexDirection: 'row', alignItems: 'center', gap: 11, minHeight: 68},
  thumbnail: {
    width: '22%',
    maxWidth: 96,
    height: '100%',
    minHeight: 68,
    borderRadius: layout.small,
    backgroundColor: c.line,
  },
  copy: {flex: 1, gap: 5},
  summary: {gap: 3},
  status: {flexDirection: 'row', gap: 4, alignItems: 'center'},
  corner: {position: 'absolute', right: 0, top: 0},
  checkWithStatus: {paddingTop: 22},
  statusText: {flexShrink: 1, fontWeight: '700'},
  parts: {gap: 9},
  withArrow: {paddingRight: 20},
  arrow: {position: 'absolute', right: 0, top: 15},
  effect: {...type.small, color: c.body},
  divider: {fontSize: 11, color: c.muted},
  kind: {...type.label, fontSize: 10.5, letterSpacing: 1.05, lineHeight: 14},
  meta: {flexDirection: 'row', gap: 6, alignItems: 'center', flexWrap: 'wrap'},
  tags: {flexDirection: 'row', gap: 4, alignItems: 'center', flexWrap: 'wrap', flexShrink: 1},
  tag: {
    backgroundColor: c.bg,
    borderRadius: 11,
    minWidth: 21,
    minHeight: 21,
    justifyContent: 'center',
    alignItems: 'center',
    flexDirection: 'row',
  },
  full: {paddingHorizontal: 9, paddingVertical: 5, gap: 5, borderRadius: 9},
  stock: {...type.small, color: c.mint, fontWeight: '700'},
  price: {
    color: c.gold,
    backgroundColor: '#3d3127',
    borderRadius: 6,
    overflow: 'hidden',
    paddingVertical: 2,
    paddingHorizontal: 6,
    fontSize: 13,
    lineHeight: 17,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  check: {
    minWidth: layout.tap,
    maxWidth: '28%',
    minHeight: layout.tap,
    paddingLeft: 4,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
  },
  selected: {borderColor: c.mint, backgroundColor: c.selected},
  pressed: {opacity: 0.65},
  scrim: {backgroundColor: c.shade, flex: 1, justifyContent: 'flex-end', alignItems: 'center'},
  sheet: {
    width: '100%',
    maxHeight: '100%',
    maxWidth: layout.maxWidth,
    backgroundColor: c.panel,
    overflow: 'hidden',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
  },
  hero: {width: '100%', aspectRatio: 2, flexShrink: 0, backgroundColor: c.bg},
  close: {position: 'absolute', top: 12, right: 12},
  detail: {paddingHorizontal: 20, paddingTop: 16, gap: 12},
  condition: {padding: 12, gap: 3, backgroundColor: c.bg, borderRadius: layout.small},
  rules: {color: c.white, fontSize: 17, lineHeight: 26},
});
