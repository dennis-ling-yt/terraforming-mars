import React, {useContext, useState} from 'react';
import {Text, TextInput, View} from './Phone';
import {Keyboard, ScrollView, StyleSheet, useWindowDimensions} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {guardNextPress} from './turnDraft';
import {FilterFocus, useDetailFocus} from './CardRow';
import {Covered} from './navigation';
import {keepTouch} from './gameSwipes';
import {BoardIcon} from './GameIcon';
import {Control} from './UI';
import {rowPages, useRowStops} from './Players';
import {FilterSheet, type Close} from './FilterSheet';
import type {GridScroll} from './Mosaic';
import {defaults, toggleTag, type CardGroup, type Filters, type filterCards} from './filterCards';
import {c, display, layout, phoneScale, size, tags, type} from './design';

const groups: Record<CardGroup, string> = {
  all: 'All cards', actions: 'Has action', ready: 'Ready', used: 'Used this generation',
};

type Props = {
  mode: 'hand' | 'played' | 'picker';
  filters: Filters;
  handOffer?: boolean;
  change: (next: Filters) => void;
  result: ReturnType<typeof filterCards>;
  total: number;
  groupsLabel?: string;
  choices: string[];
  eligible: boolean;
  actions: boolean;
  sortable?: boolean;
  rival?: boolean;
  totals?: React.ReactNode;
  scroll?: GridScroll;
};

type Panel = 'tags' | 'sort' | 'actions' | 'search';
const label = (id: string) => id === 'event' ? 'Event' : tags[id]?.label ?? id;

function TagRow({choices, counts, filters, change}: Pick<Props, 'choices' | 'filters' | 'change'> & {counts: Map<string, number>}) {
  const [available, setAvailable] = useState(0);
  const [widths, setWidths] = useState<Record<string, number>>({});
  const scale = phoneScale(useWindowDimensions().width);
  const gap = s.tags.gap;
  const sizes = choices.map(tag => widths[tag] ?? layout.tap);
  const overflow = available > 0 && sizes.reduce((sum, w) => sum + w + gap, -gap) > available;
  const viewport = available - (overflow ? size.head : 0);
  const pages = rowPages(choices, widths, overflow ? viewport : 0, gap);
  const {scroll, focus, blur} = useRowStops(viewport, overflow && !pages ? null : pages);
  return <View style={{flex: 1, flexDirection: 'row', alignItems: 'center', minWidth: Math.max(layout.tap, ...sizes) + size.head}}
    onTouchStart={keepTouch} onLayout={event => setAvailable(event.nativeEvent.layout.width)}>
    <ScrollView horizontal testID="filters.tagRow" {...scroll} style={{flex: 1}} contentContainerStyle={s.tags}
      keyboardShouldPersistTaps="handled" onTouchStart={keepTouch} showsHorizontalScrollIndicator={false} scrollsToTop={false}>
      {choices.map(tag => {
        const n = counts.get(tag) ?? 0;
        return <Control key={tag} testID={'filters.tag.' + tag} accessibilityRole="button" style={[s.icon, pages?.styles[tag]]}
          accessibilityLabel={label(tag) + ', ' + n + (n === 1 ? ' card' : ' cards')}
          accessibilityState={{selected: filters.tags.includes(tag)}}
          onLayout={event => {
            const width = event.nativeEvent.layout.width;
            setWidths(prev => prev[tag] === width ? prev : {...prev, [tag]: width});
          }}
          onFocus={event => focus(tag, typeof event.currentTarget === 'number' ? undefined : event.currentTarget)}
          onBlur={blur}
          onPress={guardNextPress(() => change({...filters, tags: toggleTag(filters.tags, tag)}))}>
          <BoardIcon name={'tag-' + tag} size={19 * scale} />
          <Text style={type.strong}>{n}</Text>
        </Control>;
      })}
    </ScrollView>
    {overflow && <View aria-hidden pointerEvents="none" style={{width: size.head}}>
      <Ionicons name="swap-horizontal" size={size.head} allowFontScaling={false} color={c.muted} />
    </View>}
  </View>;
}

export function CardFilters({mode, groupsLabel = '', filters, handOffer, change, result, total, choices, eligible, actions, sortable = true, rival, totals, scroll}: Props) {
  const board = mode === 'played';
  const hand = mode === 'hand';
  const title = rival ? 'Board' : board ? 'My board' : mode === 'picker' ? 'Play project card' : 'Hand';
  const noun = board ? 'board cards' : 'projects';
  const {width, fontScale} = useWindowDimensions();
  const [panel, setPanel] = useState<Panel>();
  const [pending, setPending] = useState<string[]>([]);
  const available = pending.filter(tag => choices.includes(tag));
  if (available.length !== pending.length) setPending(available);
  const covered = useContext(Covered);
  const fallback = useContext(FilterFocus);
  if (covered && panel && panel !== 'search') setPanel(undefined);
  const trigger = {
    tags: useDetailFocus(panel === 'tags'), actions: useDetailFocus(panel === 'actions'),
    sort: useDetailFocus(panel === 'sort'), search: useDetailFocus(panel === 'search'),
  };
  const {group, query, order} = filters;
  const {visible, counts, byGroup, paused, sort, filtered} = result;
  const ordering: Record<Filters['order'], string> = {
    original: rival ? 'Board order' : board ? 'Play order' : hand ? 'Hand order' : 'Offer order',
    ready: board ? 'Ready first' : 'Playable first',
    type: 'By type', cost: 'Lowest cost first', name: 'Name A to Z',
  };
  const ready = board ? 'Ready' : 'Playable';
  const picker = mode === 'picker';
  const compact = picker && sortable && width / fontScale < 360;
  const readyOn = group === 'ready';
  const editing = panel === 'search';
  const field = React.useRef<React.ComponentRef<typeof TextInput>>(null);
  const done = trigger.search;
  React.useEffect(() => {
    if (covered && editing) field.current?.blur();
  }, [covered, editing]);
  const {ref, anchor, clearance, noticeHeight = 0, setSearchHeight} = scroll ?? {};
  const beforeKeyboard = React.useRef(0);
  React.useLayoutEffect(() => {
    if (editing) return () => setSearchHeight?.(0);
  }, [editing, setSearchHeight]);
  const reveal = React.useCallback(() => {
    const input = field.current;
    const node = ref?.current;
    const inner = node?.getInnerViewRef?.();
    if (!inner || !node || !anchor || clearance === undefined || !input?.isFocused()) return;

    // Native avoidance reveals the field but can leave its matches behind the keyboard.
    input.measureLayout(inner, (_, y, _width, height) => {
      node.measure((_x, _y, _w, viewport) => {
        if (field.current !== input || !input.isFocused() || ref.current !== node) return;

        // Dismiss the keyboard only when clearing a notice would make the field fit.
        const overlap = height + clearance - viewport;
        if (overlap > 0 && overlap <= noticeHeight) {
          input.blur();
          return;
        }
        // Keep Done reachable above the field whenever both fit, even if the toolbar wrapped.
        const button = done.current?.getBoundingClientRect?.();
        const distance = button ? input.getBoundingClientRect().top - button.top : 0;
        const top = distance > 0 && distance + overlap <= 0 ? y - distance : y;
        const countHeight = board ? layout.gap + type.small.lineHeight * fontScale : 0;
        const move = top < anchor.offset || y + countHeight + 2 * layout.tap + overlap > anchor.offset;
        const offset = Math.max(0, move ? top : anchor.offset);

        // Keep one row of travel for the drag already in progress when the keyboard hides.
        if (beforeKeyboard.current > viewport) {
          setSearchHeight?.(beforeKeyboard.current + Math.min(y, offset + layout.tap));
        }
        if (move) node.scrollTo({y: offset, animated: false});
      });
    });
  }, [ref, anchor, clearance, noticeHeight, board, fontScale, done, setSearchHeight]);
  React.useEffect(() => {
    if (covered || !editing || !ref) return;
    if (Keyboard.isVisible?.()) reveal();
    const listener = Keyboard.addListener?.('keyboardDidShow', reveal);
    return () => listener?.remove();
  }, [covered, editing, ref, reveal]);
  const restrictions = filters.tags.length + Number(!!query.trim()) + Number(group !== 'all');
  const preview = panel === 'tags' ? result.preview(pending) : 0;
  const unit = !board && total === 1 ? 'project' : noun;
  const count = <Text style={[type.small, !filtered && !editing && s.live]} testID="filters.count" accessibilityLiveRegion="polite"
    accessibilityLabel={title + ', ' + visible.length + ' of ' + total + ' ' + unit + groupsLabel}>
    {(hand || board) && !filtered ? total : visible.length + ' of ' + total} {unit}{groupsLabel}
  </Text>;
  function close() {
    Keyboard.dismiss();
    setPanel(undefined);
  }
  function clear() {
    close();
    change({...defaults, order});
  }
  function menu(id: 'tags' | 'actions' | 'sort', name: string) {
    const selected = id === 'tags' ? !!filters.tags.length
      : id === 'actions' ? group !== 'all' : order !== (hand || handOffer ? 'type' : 'original');
    return <Control ref={trigger[id]} testID={'filters.' + id} accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityState={{expanded: panel === id, selected}} style={s.icon}
      onPress={guardNextPress(() => {
        Keyboard.dismiss();
        if (id === 'tags') setPending(filters.tags);
        setPanel(id);
      })}>
      <Ionicons name={id === 'tags' ? 'pricetags-outline' : id === 'actions' ? 'flash-outline' : 'swap-vertical-outline'}
        size={20} color={c.revision} />
    </Control>;
  }
  function choice(dismiss: Close, id: string, text: string, selected: boolean, onPress: () => void, count?: number, disabled = false) {
    return <Control key={id} testID={'filters.' + id} accessibilityRole="radio" disabled={disabled}
      accessibilityLabel={count === undefined ? text : text + ', ' + count}
      accessibilityState={{checked: selected, disabled}} style={s.choice}
      onPress={event => dismiss(event, onPress)}>
      <Text style={[type.strong, s.grow, disabled && {color: c.muted}]}>{text}</Text>
      {count !== undefined && <Text style={type.body}>{count}</Text>}
      {selected && <Ionicons accessible={false} name="checkmark" size={18} color={c.revision} />}
    </Control>;
  }
  function remove(id: string, text: string, onPress: () => void, icon?: string) {
    return <Control key={id} testID={'filters.remove.' + id} accessibilityRole="button"
      accessibilityState={{selected: true}} accessibilityLabel={'Remove ' + text + (icon ? ' tag' : '')} onPress={onPress} style={s.tool}>
      {icon && <BoardIcon name={'tag-' + icon} size={18} />}
      <Text style={s.text}>{text}</Text>
      <Ionicons name="close" color={c.revision} size={17} />
    </Control>;
  }
  const edit = () => {
    beforeKeyboard.current = ref?.current?.getBoundingClientRect?.().height ?? 0;
    setPanel('search');
  };
  const resetGroup = () => change({...filters, group: 'all'});
  const unavailable = !eligible && !readyOn;
  const readyCount = eligible ? byGroup('ready') : undefined;
  // Figure spaces reserve the same digit widths when search narrows the count.
  const digits = board ? String(readyCount ?? '').padStart(String(total).length, '\u2007') : readyCount;
  const playable = ready + (readyCount === undefined ? '' : ' ' + readyCount);
  const includeBlocked = !board && eligible && readyOn && byGroup('all') > 0;
  const explain = board && !rival && filters.tags.length === 1 && !query.trim() && group === 'all'
    ? visible.filter(row => row.info.type === 'event').length : 0;
  const orderButton = sortable && menu('sort', 'Sort ' + title + ' · ' + ordering[order]);
  const tools = (
    <View style={s.icons}>
      {board && !!choices.length && menu('tags', filters.tags.length ? 'Tags, ' + filters.tags.length + ' selected' : 'Tags')}
      {(hand || eligible || readyOn) && <Control testID="filters.ready" accessibilityRole="button"
        accessibilityLabel={playable} disabled={unavailable} accessibilityState={{selected: readyOn, disabled: unavailable}}
        style={s.icon}
        onPress={() => change({...filters, group: readyOn ? 'all' : 'ready'})}>
        <Ionicons name={readyOn ? 'checkmark-circle' : 'checkmark-circle-outline'} size={19}
          color={unavailable ? c.muted : c.revision} />
        {picker && <Text style={type.strong}>Playable</Text>}
        {eligible && <Text style={[type.small, {fontVariant: ['tabular-nums']}]}>{digits}</Text>}
      </Control>}
      {actions && menu('actions', 'Actions')}
      <Control ref={node => {
        trigger.search.current = node;
        if (fallback) fallback.current = covered ? null : node;
      }} testID={editing ? 'filters.done' : 'filters.search'} accessibilityRole="button"
        accessibilityLabel={editing ? 'Done' : (compact ? 'Search and sort ' : 'Search ') + title}
        accessibilityState={{expanded: editing, selected: !!query.trim() || (compact && order !== (handOffer ? 'type' : 'original'))}}
        style={s.icon} onPress={guardNextPress(editing ? close : edit)}>
        <Ionicons name={editing ? 'checkmark' : 'search-outline'} size={20} color={c.revision} />
      </Control>
      {!compact && orderButton}
    </View>
  );
  return (
    <View style={s.wrap}>
      <View style={s.row} testID={board ? 'board.tags' : undefined}>
        {picker && !!choices.length && <Text testID="filters.tagLabel" style={type.strong}>Tags</Text>}
        {board ? totals : <TagRow choices={choices} counts={counts} filters={filters} change={change} />}
        {tools}
      </View>
      {editing && <View style={[s.row, s.search]} onTouchStart={keepTouch}>
        <TextInput ref={field} onFocus={reveal} testID="filters.query" accessibilityLabel={'Search ' + title + ' by name'} autoFocus
          value={query} onChangeText={value => change({...filters, query: value})} style={s.input}
          autoCapitalize="none" autoCorrect={false} placeholderTextColor={c.muted} returnKeyType="done"
          placeholder={'Find in ' + title} onSubmitEditing={close} />
        {compact && orderButton}
        <Control style={s.tool} accessibilityRole="button" accessibilityLabel="Clear search"
          onPress={() => change({...filters, query: ''})}>
          <Text style={s.text}>Clear</Text>
        </Control>
      </View>}
      {(board || !filtered) && count}
      {(board ? !!filters.tags.length || (!editing && !!query.trim()) || group === 'used' || group === 'actions' : filtered) &&
        <View style={s.row}>
          {!board && count}
          {board && filters.tags.map(t => remove(t, label(t), () => change({...filters, tags: toggleTag(filters.tags, t)}), t))}
          {!editing && !!query.trim() && <View style={s.query}>
            <Control style={[s.tool, s.shrink]} accessibilityRole="button" accessibilityLabel={'Edit search ' + query} onPress={edit}>
              <Text numberOfLines={1} style={s.text}>“{query.trim()}”</Text>
            </Control>
            <Control style={s.tool} testID="filters.remove.query" accessibilityRole="button" accessibilityLabel="Remove search"
              onPress={() => change({...filters, query: ''})}>
              <Ionicons name="close" color={c.revision} size={18} />
            </Control>
          </View>}
          {(group === 'used' || group === 'actions') && remove('group', groups[group], resetGroup)}
          {restrictions > 1 && <Control style={s.tool} accessibilityRole="button" testID="filters.clear" onPress={clear}>
            <Text style={s.text}>Clear filters</Text>
          </Control>}
        </View>}
      {explain > 0 && <Text style={type.small}>
        {explain === 1 ? 'One matching event shows' : explain + ' matching events show'} {label(filters.tags[0])}. Event tags don’t count toward your total.
      </Text>}
      {(paused || order !== sort) && <Text style={type.body}>
        {ready} {paused ? 'filter' : 'order'} paused until your next action.{hand && !paused && ' Showing Hand order.'}
      </Text>}
      {!visible.length && filtered && <View style={s.empty}>
        {!paused && <Text style={type.body}>{includeBlocked ? 'Matching projects can’t be played now.'
          : 'No ' + noun + ' match these filters.'}</Text>}
        <Control accessibilityRole="button" style={s.tool} onPress={includeBlocked || paused ? resetGroup : clear}>
          <Text style={s.text}>{paused ? 'Remove ' + ready : includeBlocked ? 'Include blocked cards' : 'Show all cards'}</Text>
        </Control>
      </View>}
      {panel === 'tags' && <FilterSheet title="Filter by printed tag" onClose={close} footer={dismiss =>
        <View style={s.row}>
          <Control accessibilityRole="button" style={s.tool} onPress={() => setPending([])}>
            <Text style={s.text}>Clear tags</Text>
          </Control>
          <Control accessibilityRole="button" testID="filters.apply" style={[s.tool, s.grow, {backgroundColor: c.cyan, borderRadius: layout.gap}]}
            onPress={event => dismiss(event, () => change({...filters, tags: pending}))}>
            <Text style={[type.strong, {color: c.ink}]}>Show {preview} {preview === 1 ? 'card' : 'cards'}</Text>
          </Control>
        </View>}>
        <Text style={type.small}>Match any selected tag. Each card counts once.</Text>
        <View style={s.row}>
          {choices.map(t => {
            const selected = pending.includes(t);
            const count = counts.get(t) ?? 0;
            return <Control key={t} testID={'filters.tag.' + t} accessibilityRole="checkbox"
              accessibilityLabel={label(t) + ', ' + count + (count === 1 ? ' card' : ' cards')}
              accessibilityState={{checked: selected}} style={[s.choice, {width: width / fontScale >= 306 ? '49%' : '100%'}]}
              onPress={() => setPending(toggleTag(pending, t))}>
              <BoardIcon name={'tag-' + t} size={19} />
              <Text style={[s.text, s.grow]}>{label(t)}</Text>
              <Text style={s.text}>{count}</Text>
              <Ionicons name={selected ? 'checkbox' : 'square-outline'} size={17} color={selected ? c.revision : c.muted} />
            </Control>;
          })}
        </View>
      </FilterSheet>}
      {panel === 'sort' && <FilterSheet title={'Sort ' + title} onClose={close}>
        {dismiss => (['type', 'original', 'ready', 'cost', 'name'] as const).map(key =>
          (board && (key === 'type' || key === 'cost')) || (!eligible && key === 'ready') ? null :
            choice(dismiss, 'order.' + key, ordering[key], order === key, () => change({...filters, order: key})))}
      </FilterSheet>}
      {panel === 'actions' && <FilterSheet title="Filter board actions" onClose={close}>
        {dismiss => <>
          <Text style={type.small}>Includes corporations and Preludes.</Text>
          {(Object.keys(groups) as CardGroup[]).map(key =>
            choice(dismiss, 'action.' + key, key === 'ready' && !eligible ? 'Ready · Check on your turn' : groups[key], group === key,
              () => change({...filters, group: key}), key === 'ready' && !eligible ? undefined : byGroup(key), key === 'ready' && !eligible))}
        </>}
      </FilterSheet>}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: {gap: layout.gap},
  live: {position: 'absolute', width: 1, height: 1, overflow: 'hidden', color: 'transparent'},
  row: {flexDirection: 'row', flexWrap: 'wrap', gap: 5, alignItems: 'center'},
  tags: {gap: 4, alignItems: 'center'},
  icons: {flexDirection: 'row', flexWrap: 'wrap', marginLeft: 'auto'},
  icon: {flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3},
  grow: {flexGrow: 1, flexShrink: 1},
  shrink: {flexShrink: 1},
  tool: {maxWidth: '100%', paddingHorizontal: 8, paddingVertical: 5,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4},
  text: {...display, fontSize: size.small, flexShrink: 1},
  search: {borderRadius: layout.small, borderWidth: 1, borderColor: c.revision, backgroundColor: c.panel},
  input: {...type.body, flex: 1, minHeight: layout.tap, paddingHorizontal: 12},
  query: {flexDirection: 'row', maxWidth: '100%', gap: 5},
  choice: {flexDirection: 'row', alignItems: 'center', padding: 8, gap: 6},
  empty: {gap: layout.gap, alignItems: 'flex-start'},
});
