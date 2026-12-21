import React, {useState} from 'react';
import {Image, Modal, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import {cardInfo} from './cards';
import {cardEffect, standardDescriptions} from './effects';
import {artwork} from './artwork';
import type {Card} from './game';
import {c, layout, type, tags, kinds, resources} from './design';
import {Button, Tool} from './UI';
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
};
export function CardRow({card, owner, selected, onPress, limit, warnings}: Props) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const insets = useSafeAreaInsets();
  const name = card.name.replace(/:SP$/, '');
  const info = cardInfo(card.name);
  const effect = cardEffect(card.name);
  const standard = Object.hasOwn(standardDescriptions, card.name) ? standardDescriptions[card.name] : undefined;
  const kind = info.type || (standard ? 'Standard project' : 'Card');
  const locked = !!card.isDisabled && !!onPress;
  const unavailable = locked || !!limit;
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
  const production = card.bonusResource?.map((key) => resources[key]?.label ?? key).join(' + ');
  const extra = [owner, production && production + ' production'].filter(Boolean).join(' · ');
  const context = extra ? <Text style={s.stock}>{extra}</Text> : null;
  const label = [
    name,
    extra,
    effect,
    kind,
    price !== undefined && (kind === 'corporation' ? 'Starts with ' : '') + price + ' M€',
    ...info.tags,
    condition,
    card.resources ? card.resources + ' resources' : null,
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <View style={[s.box, selected && s.selected]}>
      <View style={s.row}>
        <Pressable
          accessibilityRole="button"
          testID={`details.${card.name}`}
          accessibilityLabel={'Details for ' + label}
          onPress={() => setOpen(true)}
          style={({pressed}) => [s.main, pressed && s.pressed]}
        >
          <Image accessible={false} source={image} resizeMode="cover" style={s.thumbnail} />
          <View style={s.copy}>
            <View style={[s.summary, onPress ? s.withCheck : s.withArrow]}>
              <View style={s.meta}>
                {badge}
                {stock}
              </View>
              <Text style={type.strong}>{name}</Text>
              {context}
              {(!!info.tags.length || !!amount || !!condition) && (
                <View style={s.meta}>
                  {amount}
                  <Tags names={info.tags} />
                  {!!condition && <Ionicons name="alert-circle-outline" color={c.warning} size={16} />}
                </View>
              )}
            </View>
            {!!effect && (
              <Text testID="card-effect" style={s.effect}>
                {effect}
              </Text>
            )}
          </View>
          {!onPress && (
            <View style={s.arrow}>
              <Ionicons name="chevron-forward" size={18} color={c.muted} />
            </View>
          )}
        </Pressable>
        {onPress && (
          <Pressable
            testID={`select.${card.name}`}
            accessibilityRole="checkbox"
            aria-checked={!!selected}
            accessibilityLabel={'Select ' + name + (extra ? ', ' + extra : '')}
            accessibilityState={{disabled: unavailable, checked: !!selected}}
            disabled={unavailable}
            onPress={onPress}
            style={({pressed}) => [s.check, pressed && s.pressed]}
          >
            <Ionicons
              name={locked ? 'lock-closed' : selected ? 'checkmark-circle' : 'ellipse-outline'}
              size={26}
              color={selected ? c.mint : unavailable ? c.line : c.muted}
            />
          </Pressable>
        )}
      </View>
      {warnings}
      {open && (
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
                    {!!amount && (
                      <View style={s.meta}>
                        <Text style={type.small}>
                          {kind === 'corporation' ? 'Starting funds' : 'Play cost'}
                        </Text>
                        {amount}
                      </View>
                    )}
                  </View>
                  <Text accessibilityRole="header" style={type.heading}>
                    {name}
                  </Text>
                  {context}
                  {!!info.tags.length && <Tags full names={info.tags} />}
                  {!!condition && (
                    <View style={s.condition}>
                      <Text style={[type.label, {color: c.warning}]}>Requirements</Text>
                      <Text style={type.body}>{condition}</Text>
                    </View>
                  )}
                  <Text selectable style={s.rules}>
                    {description || 'No summary available for this card.'}
                  </Text>
                  {!!card.resources && <Text style={s.stock}>Resources on card · {card.resources}</Text>}
                  {warnings}
                  {locked && <Text style={type.small}>This card is unavailable for this choice.</Text>}
                  {limit && <Text style={type.small}>Deselect a card before choosing another.</Text>}
                </View>
              </ScrollView>
              <View style={s.close}>
                <Tool label="Close details" icon="close" onPress={close} />
              </View>
              <View style={{paddingHorizontal: layout.gutter}}>
                {onPress && !unavailable ? (
                  <Button
                    label={selected ? 'Deselect card' : 'Select card'}
                    icon={selected ? 'remove-circle-outline' : 'checkmark-circle-outline'}
                    soft={!!selected}
                    onPress={() => {
                      close();
                      onPress();
                    }}
                  />
                ) : (
                  <Button label="Done" soft onPress={close} />
                )}
              </View>
            </View>
          </View>
        </Modal>
      )}
    </View>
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
  withCheck: {paddingRight: layout.tap},
  withArrow: {paddingRight: 20},
  arrow: {position: 'absolute', right: 0, top: 15},
  effect: {...type.small, color: c.body},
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
    position: 'absolute',
    top: 0,
    right: 0,
    width: layout.tap,
    height: layout.tap,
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
