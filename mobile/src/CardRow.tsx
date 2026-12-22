import React, {useState} from 'react';
import {AccessibilityInfo, Platform, useWindowDimensions, Modal, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import {cardInfo} from './cards';
import {cardEffect, standardDescriptions} from './effects';
import {LinearGradient} from 'expo-linear-gradient';
import {CardFace} from './CardFace';
import type {Card, PlayCheck} from './game';
import {actionRules} from './actionRules';
import {playLabels, storedAmount} from './cardGuide';
import {c, layout, type, tags, resources, display, faceLayout, largeCard, plate, size, type CardSize} from './design';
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
  width?: number;
  form?: 'full' | 'column';
  measurements?: CardSize;
  played?: boolean;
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
function describe({card, owner, check, actionStatus, useAction, onPress, limit, played}: Props) {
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
  const price =
    kind === 'corporation'
      ? info.startingMegaCredits
      : kind === 'prelude'
        ? undefined
        : (played ? info.cost ?? card.calculatedCost : card.calculatedCost ?? info.cost);
  const description = info.description || standard;
  const badge = <Text style={type.label}>{kind}</Text>;
  const amount = price === undefined ? null : <Text style={s.price}>{price} M€</Text>;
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
  return {name, info, effect, kind, locked, unavailable, status, description, badge, amount,
    condition, extra, context, label, quantity, rules, play, playIcon, hint};
}

// After a modal closes, return focus to the same control if its row still exists.
export function useDetailFocus(open: boolean) {
  const trigger = React.useRef<React.ComponentRef<typeof Pressable>>(null);
  const previous = React.useRef(false);
  React.useEffect(() => {
    const closed = previous.current && !open;
    previous.current = open;
    if (!closed) return;
    const frame = requestAnimationFrame(() => {
      const element = trigger.current;
      if (!element) return;
      if (Platform.OS === 'ios') AccessibilityInfo.sendAccessibilityEvent(element, 'focus');
      else element.focus?.();
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);
  return trigger;
}

export function CardRow(props: Props) {
  const [open, setOpen] = useState(false);
  const trigger = useDetailFocus(open);
  const {width: windowWidth} = useWindowDimensions();
  const {card, onPress, selected, warnings, check, owner, played, form = 'full', measurements = largeCard,
    width = Math.min(windowWidth, layout.maxWidth) - 2 * layout.gutter} = props;
  const {name, info, effect, locked, unavailable, status, extra, label} = describe(props);
  const ready = check?.playable || props.actionStatus === 'Action ready';

  // In a picker only the chosen cards are filled, so they stand out from cards that are merely playable.
  const filled = onPress ? selected : ready;
  const strip = status && !(selected && ready) && (
    <View style={s.status}>
      {check && <Ionicons testID="card.playStatus" name={check.playable ? 'checkmark-circle' : 'ban'}
        size={size.head} color={filled ? c.white : ready ? c.ready : c.blocker} />}
      <Text testID={check && !check.playable ? 'card.blocker' : undefined}
        style={[s.stripText, ready && {color: c.ready}, filled && s.positive]}>{status}</Text>
    </View>
  );
  return (
    <LinearGradient colors={plate.body} style={[s.box, {width}, selected && s.selected]}>
      <Pressable
        accessibilityRole="button"
        ref={trigger}
        testID={`details.${card.name}`}
        accessibilityLabel={'Details for ' + label}
        onPress={() => setOpen(true)}
        style={({pressed}) => [s.main, pressed && s.pressed]}
      >
        <CardFace card={card} info={info} effect={effect} measurements={measurements} form={form}
          width={width} owner={owner} played={played} actionStatus={played ? props.actionStatus : undefined} />
        {!onPress && !played && !!strip && <View style={[s.strip, filled && s.filled]}>{strip}</View>}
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
          style={({pressed}) => [s.strip, filled && s.filled, pressed && s.pressed]}
        >
          {strip}
          <View style={s.check}>
            <Ionicons name={locked ? 'lock-closed' : selected ? 'checkmark-circle' : 'ellipse-outline'}
              size={size.heading} color={filled ? c.white : c.ink} />
            {!unavailable && <Text style={[s.pick, filled && s.positive]}>{selected ? 'Undo' : 'Pick'}</Text>}
          </View>
        </Pressable>
      )}
      {warnings && <Pressable accessible={false} focusable={false} onPress={() => setOpen(true)} style={s.warnings}>
        {warnings}
      </Pressable>}
      {open && <CardDetails {...props} onClose={() => setOpen(false)} />}
    </LinearGradient>
  );
}

export function CardDetails(props: Props & {onClose: () => void}) {
  const insets = useSafeAreaInsets();
  const {width} = useWindowDimensions();
  const cardWidth = Math.min(faceLayout.detailWidth, width - 2 * layout.gutter);
  const {card, selected, warnings, limit, onPress, onClose: close} = props;
  const {name, info, kind, unavailable, effect, description, badge, amount, condition,
    context, quantity, rules, play, playIcon, hint} = describe({...props, check: props.useAction ? undefined : props.check ?? card.playCheck});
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
          <View style={s.close}>
            <Tool label="Close details" icon="close" onPress={close} />
          </View>
          <ScrollView bounces={false} contentContainerStyle={{paddingBottom: 18}}>
            <LinearGradient colors={plate.body} style={[s.box, {width: cardWidth, alignSelf: 'center'}]}>
              <CardFace card={card} info={info} effect={effect} measurements={largeCard} form="full" width={cardWidth}
                owner={props.owner} played={props.played} actionStatus={props.played ? props.actionStatus : undefined} />
            </LinearGradient>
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
  box: {borderRadius: layout.small, borderWidth: faceLayout.edge, borderColor: c.white,
    backgroundColor: c.metal, overflow: 'hidden'},
  main: {flexGrow: 1, justifyContent: 'space-between'},
  strip: {minHeight: layout.tap, borderTopWidth: 1, borderColor: c.cardLine, padding: 4,
    flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 4, alignItems: 'center', alignContent: 'center', justifyContent: 'center'},
  stripText: {...display, fontSize: size.small, color: c.blocker, flexShrink: 1, textAlign: 'center'},
  positive: {color: c.white},
  filled: {backgroundColor: c.ready},
  check: {flexDirection: 'row', gap: 6, justifyContent: 'center', alignItems: 'center', minWidth: layout.tap, maxWidth: '100%'},
  pick: {...display, fontSize: size.small, color: c.ink},
  warnings: {backgroundColor: c.panel, paddingHorizontal: layout.gap},
  status: {flexDirection: 'row', gap: 4, alignItems: 'center', justifyContent: 'center', flexShrink: 1},
  statusText: {flexShrink: 1, fontWeight: '700'},
  parts: {gap: layout.gap},
  meta: {flexDirection: 'row', gap: 6, alignItems: 'center', flexWrap: 'wrap'},
  tags: {flexDirection: 'row', gap: 4, alignItems: 'center', flexWrap: 'wrap', flexShrink: 1},
  tag: {
    backgroundColor: c.bg,
    borderRadius: layout.radius,
    minWidth: 21,
    minHeight: 21,
    justifyContent: 'center',
    alignItems: 'center',
    flexDirection: 'row',
  },
  full: {paddingHorizontal: 9, paddingVertical: 5, gap: 5, borderRadius: layout.radius},
  stock: {...type.small, color: c.mint, fontWeight: '700'},
  price: {
    color: c.gold,
    backgroundColor: c.price,
    borderRadius: layout.small,
    overflow: 'hidden',
    paddingVertical: 2,
    paddingHorizontal: 6,
    fontSize: size.small,
    lineHeight: 17,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  selected: {borderColor: c.switchOn},
  pressed: {opacity: 0.65},
  scrim: {backgroundColor: c.shade, flex: 1, justifyContent: 'flex-end', alignItems: 'center'},
  sheet: {
    width: '100%',
    maxHeight: '100%',
    maxWidth: layout.maxWidth,
    backgroundColor: c.panel,
    overflow: 'hidden',
    borderTopLeftRadius: layout.radius,
    borderTopRightRadius: layout.radius,
  },
  close: {height: layout.tap, alignItems: 'flex-end', paddingHorizontal: layout.gap},
  detail: {paddingHorizontal: 20, paddingTop: 16, gap: 12},
  condition: {padding: 12, gap: 3, backgroundColor: c.bg, borderRadius: layout.small},
  rules: {color: c.white, fontSize: size.head, lineHeight: 26},
});
