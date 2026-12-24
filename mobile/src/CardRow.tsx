import React, {useState} from 'react';
import {AccessibilityInfo, Platform, useWindowDimensions, Modal, Pressable, ScrollView, StyleSheet, Text, View, type GestureResponderEvent} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import {cardInfo} from './cards';
import {visibleCardNotes} from './cardAdvice';
import {readiness} from './presentation';
import {cardEffect, standardProjects, standardDescriptions} from './effects';
import {LinearGradient} from 'expo-linear-gradient';
import {CardFace} from './CardFace';
import type {Card, PlayCheck} from './game';
import {actionRules} from './actionRules';
import {pressGuard, pressTime} from './turnDraft';
import {playLabels, pointsLabel, storedAmount, type ActionStatus} from './cardGuide';
import {c, layout, type, resources, display, faceLayout, largeCard, plate, size, type CardSize} from './design';
import {Button, Tool, Revision} from './UI';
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
  actionStatus?: ActionStatus;
  useAction?: boolean;
  shortcut?: {label: string; onPress: () => void};

  // Set when the parent draws the open card's details, so they survive the row moving.
  detail?: {open: boolean; show: () => void; left: React.RefObject<boolean>};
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
        : card.comparison ?? card.calculatedCost ?? info.cost;
  const printed = info.cost ?? standardProjects.find(c => c.name === card.name)?.calculatedCost;
  const reduced = price !== undefined && printed !== undefined && price < printed;
  const description = info.description || standard;
  const condition = info.requirements;
  const quantity = card.resources ? storedAmount(card.resources, info.resourceType) : undefined;
  const production = card.bonusResource?.map((key) => resources[key]?.label ?? key).join(' + ');
  const extra = [owner, production && production + ' production'].filter(Boolean).join(' · ');
  const context = extra ? <Text style={s.stock}>{extra}</Text> : null;
  const notes = visibleCardNotes(card);
  const label = [
    name,
    extra,
    effect,
    kind,
    status,
    price !== undefined && (kind === 'corporation' ? 'Starts with ' : '') + price + ' M€',
    reduced && 'Reduced from ' + printed + ' M€',
    ...info.tags,
    !effect?.includes('VP') && pointsLabel(info.face?.vp),
    condition,
    card.facts?.owner && 'Current board · ' + card.facts.owner,
    ...notes.map(note => note.detail),
    quantity,
  ]
    .filter(Boolean)
    .join(', ');
  return {name, info, price, effect, kind, locked, unavailable, status, description, printed, reduced,
    condition, extra, context, label, quantity, rules, play, playIcon, hint, notes};
}

export function focusOn(element: React.ComponentRef<typeof Pressable> | null) {
  if (!element) return;
  if (Platform.OS === 'ios') AccessibilityInfo.sendAccessibilityEvent(element, 'focus');
  else element.focus?.();
}

// Moves focus once a closing sheet has faded, since iOS would take it back before then.
// The latest call wins: a pick made in a sheet can open the payment, which asks after the card does.
let moving: ReturnType<typeof setTimeout> | undefined;
export function moveFocus(move: () => void) {
  clearTimeout(moving);
  const timer = moving = setTimeout(move, Platform.OS === 'ios' ? 600 : 16);
  return () => clearTimeout(timer);
}

// True inside a screen that something else covers. Card sheets there close, and nothing takes focus.
export const Covered = React.createContext(false);

export function useSheet() {
  const covered = React.useContext(Covered);
  const [open, setOpen] = useState(false);
  if (covered && open) setOpen(false);
  return [open && !covered, setOpen] as const;
}

// After a modal closes, return focus to the same control if its row still exists.
// `left` is true when closing it also opened another screen.
export function useDetailFocus(open: boolean, left?: React.RefObject<boolean>) {
  const trigger = React.useRef<React.ComponentRef<typeof Pressable>>(null);
  const previous = React.useRef(false);
  const covered = React.useContext(Covered);
  React.useEffect(() => {
    const closed = previous.current && !open;
    previous.current = open;
    if (open) clearTimeout(moving);
    if (!closed) return;
    const moved = left?.current;
    if (left) left.current = false;
    if (covered || moved) return;
    return moveFocus(() => focusOn(trigger.current));
  }, [open, left, covered]);
  return trigger;
}

// Marks where the chosen card is, so the turn screen can keep all of it in sight.
export const ChosenCard = React.createContext<React.RefObject<React.ComponentRef<typeof View> | null> | undefined>(undefined);

export function CardRow(props: Props) {
  const [shown, setShown] = useSheet();
  const {open, show} = props.detail ?? {open: shown, show: () => setShown(true)};
  const own = React.useRef(false);
  const left = props.detail?.left ?? own;
  const trigger = useDetailFocus(open, left);
  const chosen = React.useContext(ChosenCard);
  const {width: windowWidth} = useWindowDimensions();
  const {card, onPress, selected, warnings, check, owner, played, form = 'full', measurements = largeCard,
    width = Math.min(windowWidth, layout.maxWidth) - 2 * layout.gutter} = props;
  const {name, info, price, effect, unavailable, status, label, notes, reduced, printed} = describe(props);
  const ready = readiness(card, check);
  const choose = !!onPress && !unavailable;
  const inspect = onPress && (
    <Pressable accessibilityRole="button" ref={trigger} testID={`details.${card.name}`}
      accessibilityLabel={'Details for ' + label} onPress={show}
      style={({pressed}) => [s.inspect,pressed && s.pressed]}>
      <Ionicons name="search" size={16} color={c.ink} />
    </Pressable>
  );
  return (
    <LinearGradient colors={plate.body} style={[s.box, {width}, selected && s.selected]}>
      {selected && chosen && <View ref={node => { chosen.current = node; }} collapsable={false} pointerEvents="none" style={StyleSheet.absoluteFill} />}
      <View style={s.main}>
        {inspect}
        <Pressable
          accessibilityRole={choose ? 'checkbox' : 'button'}
          ref={onPress ? undefined : trigger}
          testID={onPress ? `select.${card.name}` : `details.${card.name}`}
          accessibilityState={choose ? {checked: !!selected} : undefined}
          accessibilityLabel={(choose ? selected ? 'Undo ' : 'Select ' : 'Details for ') + label}
          onPress={choose ? onPress : show}
          style={({pressed}) => [StyleSheet.absoluteFill, !!onPress && {bottom:44}, {zIndex:1}, pressed && {backgroundColor:c.lens}]} />
        {!!onPress && <Pressable accessible={false} tabIndex={-1} onPress={choose ? onPress : show}
          style={{position:'absolute',left:0,right:44,bottom:0,height:44,zIndex:1}} />}
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={s.main}>
          <CardFace resources={card.resources} bonus={card.bonusResource} info={info} name={name} cost={price}
            reduced={reduced} effect={effect} measurements={measurements} form={form}
            width={width} owner={owner} actionStatus={played ? props.actionStatus : undefined} />
          {reduced && <Text style={s.saving}>{printed! - price!} M€ less</Text>}
          {card.rebates?.map(({name,amount}) => <Text key={name} style={s.saving}>+{amount} M€ after payment</Text>)}
          {notes.map(({text, tone}, index) => (
            <View key={index} style={[s.note, tone === 'result' && {backgroundColor: c.selected}]} testID="card.fact">
              <Text style={[s.noteText, tone === 'result' && {color: c.mint},
                tone === 'warning' && {color: c.blocker}, tone === 'positive' && {color: c.ready}]}>{text}</Text>
            </View>
          ))}
          {(onPress || (!played && status)) && <View style={[s.strip, !!onPress && {paddingRight:34}]}>
            {selected && <View style={s.fill} />}
            {selected && <Ionicons name="checkmark" size={15} color={c.ink} />}
            <Text numberOfLines={1} testID={check ? check.playable ? 'card.playStatus' : 'card.blocker' : undefined}
              style={[s.stripText, !selected && check && {color:check.playable ? c.ready : c.blocker}]}>
              {selected ? check?.playable ? 'Playable · Undo' : 'Selected' : ready?.label ?? status}
            </Text>
            {!selected && !!ready?.more && <Text style={s.stripText}>+{ready.more}</Text>}
          </View>}
        </View>
      </View>
      {warnings && <Pressable accessible={false} tabIndex={-1} onPress={show} style={s.warnings}>{warnings}</Pressable>}
      {shown && <CardDetails {...props} left={left} onClose={() => setShown(false)} />}
    </LinearGradient>
  );
}

// Sets `left` when its shortcut opens another screen, so focus stays there.
export function CardDetails(props: Props & {onClose: () => void; left?: React.RefObject<boolean>}) {
  const insets = useSafeAreaInsets();
  const {width,height} = useWindowDimensions();
  const cardWidth = Math.min(faceLayout.detailWidth, width - 2 * layout.gutter, Math.max(240, height*0.365));
  const {card, selected, warnings, limit, onPress} = props;
  const {name, info, price, printed, reduced, kind, unavailable, description, condition, label,
    context, quantity, play, hint, notes} = describe({...props, check: props.useAction ? undefined : props.check ?? card.playCheck});
  function close(event?: GestureResponderEvent) {
    // The second tap of a double tap would land on the button under this sheet.
    pressGuard.record(event && pressTime(event));
    props.onClose();
  }
  function choose(event: GestureResponderEvent) {
    close(event);
    onPress?.();
  }
  return (
    <Modal transparent visible animationType="fade" onRequestClose={() => close()}>
      <View style={[s.scrim, {paddingTop: insets.top + (height < 700 ? 42 : 54)}]} accessibilityViewIsModal>
        <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={close} />
        <View style={[s.sheet, {paddingBottom: Math.max(insets.bottom, layout.gutter)}]}>
          <View style={s.close}>
            <Tool label="Close details" icon="close" onPress={close} />
          </View>
          <ScrollView style={{flexGrow:0}} bounces={false} contentContainerStyle={{paddingBottom: 18}}>
            <LinearGradient colors={plate.body} style={[s.box, {width:cardWidth, minHeight:kind === 'Standard project' ? undefined : cardWidth * 1.29, alignSelf:'center'}]}>
              <View accessible accessibilityRole="header" accessibilityLabel={label}>
                <CardFace resources={card.resources} bonus={card.bonusResource} info={info} name={name}
                  cost={printed ?? price} measurements={largeCard} form="full"
                  width={cardWidth} owner={props.owner} actionStatus={props.played ? props.actionStatus : undefined} />
              </View>
              <View style={s.printed}>
                <Text style={s.kind}>{kind}</Text>
                {!!condition && !description?.toLowerCase().includes(condition.toLowerCase()) && <Text style={[s.rules, {fontWeight:'600'}]}>{condition}</Text>}
                <Text selectable style={s.rules}>{description || 'No summary available for this card.'}</Text>
              </View>
            </LinearGradient>
            <View style={s.detail}>
              {reduced && <Text style={s.stock}>{props.played ? 'Current comparison' : 'Play price'} · {price} M€ · {printed! - price!} M€ less</Text>}
              {!!card.savings?.length && <Text style={type.body}>{card.savings.map(({name,amount}) => name+' −'+amount+' M€').join(' · ')}</Text>}
              {card.rebates?.map(({name,amount}) => <Text key={name} style={type.body}>{name} · +{amount} M€ after payment</Text>)}
              {context}
              {!notes.length && hint}
              {(!!condition || notes.length > 0 || !!play?.details.length) && (
                <View style={s.condition}>
                  {card.facts?.opening && <Text style={type.small}>Before your opening choices take effect</Text>}
                  {!!card.facts?.owner && <Text style={type.small}>Current board · {card.facts.owner}</Text>}
                  {notes.map(({detail, tone}, i) => (
                    <Text key={i} style={[type.body, (tone === 'positive' || tone === 'result') && {color: c.mint},
                      tone === 'warning' && {color: c.blocked}]}>{detail}</Text>
                  ))}
                  {!notes.length && play?.details.map((text, i) => <Text key={i} style={type.small}>{text}</Text>)}
                </View>
              )}
              {!!quantity && <Text style={s.stock}>◆ {quantity}</Text>}
              {warnings}
              {limit && <Text style={type.small}>Undo a selection to choose another card.</Text>}
            </View>
          </ScrollView>
          <View style={{paddingHorizontal: layout.gutter}}>
            {props.shortcut ? (
              <Button testID="card.start" label={props.shortcut.label} icon="arrow-forward"
                onPress={event => {
                  if (props.left) props.left.current = true;
                  close(event);
                  props.shortcut?.onPress();
                }} />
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
  box: {borderRadius: layout.small, borderWidth: faceLayout.edge, borderColor: c.metal,
    backgroundColor: c.metal, overflow: 'hidden'},
  note: {paddingVertical: 4, paddingHorizontal: 6, backgroundColor: c.effect},
  noteText: {...display, color: c.cardText, fontSize: size.small, textAlign: 'center'},
  main: {flexGrow: 1, justifyContent: 'space-between'},
  inspect: {position:'absolute', zIndex:1, right:0, bottom:0, width:44, height:44,
    justifyContent:'flex-end', alignItems:'flex-end', padding:7},
  strip: {height:30, flexDirection:'row', gap:3, paddingHorizontal:4, alignItems:'center', backgroundColor:c.metal, overflow:'hidden'},
  stripText: {...display,fontSize:size.caption,color:c.ink,flexShrink:1},
  fill: {position:'absolute', top:0, bottom:-14, left:-15, right:29, borderTopRightRadius:9,
    backgroundColor:c.minimum, transform:[{skewX:'-22deg'}]},
  saving: {...display,fontSize:size.caption,color:c.discount,textAlign:'center',padding:2},
  warnings: {backgroundColor: c.panel, paddingHorizontal: layout.gap},
  status: {flexDirection: 'row', gap: 4, alignItems: 'center', justifyContent: 'center', flexShrink: 1},
  statusText: {flexShrink: 1, fontWeight: '700'},
  stock: {...type.small, color: c.mint, fontWeight: '700'},
  selected: {borderColor:c.minimum},
  kind: {...type.label, color:c.cardText},
  printed: {flexGrow:1,padding:14,gap:8,justifyContent:'center'},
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
  detail: {paddingHorizontal: 20, paddingTop: 12, gap: 7},
  condition: {padding: 12, gap: 3, backgroundColor: c.bg, borderRadius: layout.small},
  rules: {color: c.ink, fontSize: size.head, lineHeight: 23},
});
