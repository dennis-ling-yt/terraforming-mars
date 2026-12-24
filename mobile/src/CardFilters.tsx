import React, {useContext, useState} from 'react';
import {Keyboard, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {Covered, useDetailFocus} from './CardRow';
import {BoardIcon} from './GameIcon';
import {FilterSheet} from './FilterSheet';
import type {GridScroll} from './Mosaic';
import {defaults, toggleTag, type CardGroup, type Filters, type filterCards} from './filterCards';
import {c, display, layout, size, tags, type} from './design';

const groups: Record<CardGroup, string> = {
  all: 'All cards', actions: 'Has action', ready: 'Ready', used: 'Used this generation',
};

type Props = {
  mode: 'hand' | 'played' | 'picker';
  filters: Filters;
  change: (next: Filters) => void;
  result: ReturnType<typeof filterCards>;
  total: number;
  choices: string[];
  eligible: boolean;
  actions: boolean;
  rival?: boolean;
  totals?: React.ReactNode;
  scroll?: GridScroll;
};

type Panel = 'tags' | 'sort' | 'actions' | 'search';
const label = (id: string) => tags[id]?.label ?? id;

export function CardFilters({mode, filters, change, result, total, choices, eligible, actions, rival, totals, scroll}: Props) {
  const board = mode === 'played';
  const hand = mode === 'hand';
  const title = rival ? 'Board' : board ? 'My board' : mode === 'picker' ? 'Play project card' : 'Hand';
  const noun = board ? 'board cards' : 'projects';
  const {width, fontScale} = useWindowDimensions();
  const icons = mode !== 'picker';
  const [panel, setPanel] = useState<Panel>();
  const [pending, setPending] = useState<string[]>([]);
  const available = pending.filter(tag => choices.includes(tag));
  if (available.length !== pending.length) setPending(available);
  const covered = useContext(Covered);
  if (covered && panel && panel !== 'search') setPanel(undefined);
  const trigger = {
    tags: useDetailFocus(panel === 'tags'), actions: useDetailFocus(panel === 'actions'),
    sort: useDetailFocus(panel === 'sort'), search: useDetailFocus(panel === 'search'),
  };
  const {group, query, order} = filters;
  const {visible, counts, byGroup, paused, sort, filtered} = result;
  const ordering: Record<Filters['order'], string> = {
    original: rival ? 'Board order' : board ? 'Play order' : 'Hand order', ready: board ? 'Ready first' : 'Playable first',
    type: 'By type', cost: 'Lowest cost first', name: 'Name A to Z',
  };
  const ready = board ? 'Ready' : 'Playable';
  const readyOn = group === 'ready';
  const editing = panel === 'search';
  const field = React.useRef<React.ComponentRef<typeof TextInput>>(null);
  const {ref, anchor, clearance, noticeHeight = 0} = scroll ?? {};
  const reveal = React.useCallback(() => {
    const input = field.current;
    const node = ref?.current;
    const inner = node?.getInnerViewRef?.();
    if (!inner || !node || !anchor || !clearance || !input?.isFocused()) return;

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
        const countHeight = board ? layout.gap + type.small.lineHeight * fontScale : 0;
        // Keep enough of the first row visible to read a two-line card title.
        if (y < anchor.offset || y + countHeight + 2 * layout.tap + overlap > anchor.offset) {
          node.scrollTo({y: Math.max(0, y), animated: false});
        }
      });
    });
  }, [ref, anchor, clearance, noticeHeight, board, fontScale]);
  React.useEffect(() => {
    if (!editing || !ref) return;
    if (Keyboard.isVisible?.()) reveal();
    const listener = Keyboard.addListener?.('keyboardDidShow', reveal);
    return () => listener?.remove();
  }, [editing, ref, reveal]);
  const restrictions = filters.tags.length + Number(!!query.trim()) + Number(group !== 'all');
  const preview = result.preview(pending);
  const unit = hand && total === 1 ? 'project' : noun;
  const count = <Text style={[type.small, board && !filtered && !editing && s.live]} testID="filters.count" accessibilityLiveRegion="polite"
    accessibilityLabel={title + ', ' + visible.length + ' of ' + total + ' ' + unit}>
    {(hand || board) && !filtered ? total : visible.length + ' of ' + total} {unit}
  </Text>;
  function close() {
    Keyboard.dismiss();
    setPanel(undefined);
  }
  function clear() {
    close();
    change({...defaults, order});
  }
  function menu(id: 'tags' | 'actions' | 'sort', text: string, name = text) {
    const selected = id === 'tags' ? !!filters.tags.length
      : id === 'actions' ? group !== 'all' : order !== (hand ? 'type' : 'original');
    const disabled = id === 'tags' && !choices.length;
    return <Pressable ref={trigger[id]} testID={'filters.' + id} accessibilityRole="button"
      accessibilityLabel={name} disabled={disabled}
      accessibilityState={{expanded: panel === id, disabled, selected: icons ? selected : undefined}}
      style={icons ? [s.icon, selected && s.selected] : [s.tool, s.grow]}
      onPress={() => {
        Keyboard.dismiss();
        if (id === 'tags') setPending(filters.tags);
        setPanel(id);
      }}>
      {icons ? <Ionicons name={id === 'tags' ? 'pricetags-outline' : id === 'actions' ? 'flash-outline' : 'swap-vertical-outline'}
        size={20} color={disabled ? c.muted : c.revision} /> : <>
        <Text style={s.text}>{text}</Text>
        <Ionicons name="chevron-down" size={13} color={c.muted} />
      </>}
    </Pressable>;
  }
  function choice(id: string, text: string, selected: boolean, onPress: () => void, count?: number, disabled = false) {
    return <Pressable key={id} testID={'filters.' + id} accessibilityRole="radio" disabled={disabled}
      accessibilityState={{checked: selected, disabled}} style={[s.choice, selected && s.selected]}
      onPress={() => {close(); onPress();}}>
      <Text style={[type.strong, s.grow, disabled && {color: c.muted}]}>{text}</Text>
      {count !== undefined && <Text style={type.body}>{count}</Text>}
      {selected && <Ionicons name="checkmark" size={18} color={c.revision} />}
    </Pressable>;
  }
  function remove(id: string, text: string, onPress: () => void, icon?: string) {
    return <Pressable key={id} testID={'filters.remove.' + id} accessibilityRole="button"
      accessibilityState={{selected: true}} accessibilityLabel={'Remove ' + text + (icon ? ' tag' : '')} onPress={onPress} style={[s.tool, s.selected]}>
      {icon && <BoardIcon name={'tag-' + icon} size={18} />}
      <Text style={s.text}>{text}</Text>
      <Ionicons name="close" color={c.revision} size={17} />
    </Pressable>;
  }
  const edit = () => setPanel('search');
  const resetGroup = () => change({...filters, group: 'all'});
  const unavailable = !eligible && !readyOn;
  const readyCount = eligible ? byGroup('ready') : undefined;
  // Figure spaces reserve the same digit widths when search narrows the count.
  const digits = board ? String(readyCount ?? '').padStart(String(total).length, '\u2007') : readyCount;
  const playable = ready + (readyCount === undefined ? '' : ' ' + readyCount);
  const includeBlocked = !board && readyOn && byGroup('all') > 0;
  const explain = board && !rival && filters.tags.length === 1 && !query.trim() && group === 'all'
    ? visible.filter(row => row.info.type === 'event').length : 0;
  const tools = (
    <View style={icons ? s.icons : s.row}>
      {(hand || !!choices.length) && menu('tags', 'Tags', filters.tags.length ? 'Tags, ' + filters.tags.length + ' selected' : 'Tags')}
      {(hand || eligible || readyOn) && <Pressable testID="filters.ready" accessibilityRole="button"
        accessibilityLabel={playable} disabled={unavailable} accessibilityState={{selected: readyOn, disabled: unavailable}}
        style={[icons ? s.icon : [s.tool, s.grow], readyOn && s.selected]}
        onPress={() => change({...filters, group: readyOn ? 'all' : 'ready'})}>
        {icons ? <>
          <Ionicons name={readyOn ? 'checkmark-circle' : 'checkmark-circle-outline'} size={19}
            color={unavailable ? c.muted : c.revision} />
          {eligible && <Text style={[type.small, {fontVariant: ['tabular-nums']}]}>{digits}</Text>}
        </> : <>
          {readyOn && <Ionicons name="checkmark" size={14} color={c.revision} />}
          <Text style={s.text}>{playable}</Text>
        </>}
      </Pressable>}
      {actions && menu('actions', 'Actions')}
      {mode !== 'picker' && <>
        <Pressable ref={trigger.search} testID={editing ? 'filters.done' : 'filters.search'} accessibilityRole="button"
          accessibilityLabel={editing ? 'Done' : 'Search ' + title} accessibilityState={{expanded: editing, selected: !!query.trim()}}
          style={[s.icon, !!query.trim() && s.selected]}
          onPress={editing ? close : edit}>
          <Ionicons name={editing ? 'checkmark' : 'search-outline'} size={20} color={c.revision} />
        </Pressable>
        {menu('sort', order === 'original' ? 'Sort' : ordering[order], 'Sort ' + title + ' · ' + ordering[order])}
      </>}
    </View>
  );
  return (
    <View style={s.wrap}>
      {icons ? <View style={s.row} testID={board ? 'board.tags' : undefined}>{board ? totals : count}{tools}</View> : tools}
      {editing && <View style={s.row}>
        <TextInput ref={field} onFocus={reveal} testID="filters.query" accessibilityLabel={'Search ' + title + ' by name'} autoFocus
          value={query} onChangeText={value => change({...filters, query: value})} style={s.search}
          autoCapitalize="none" autoCorrect={false} placeholderTextColor={c.muted} returnKeyType="done"
          placeholder={'Find in ' + title} onSubmitEditing={close} />
        <Pressable style={s.tool} accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => change({...filters, query: ''})}>
          <Text style={s.text}>Clear</Text>
        </Pressable>
      </View>}
      {board && count}
      {(!!filters.tags.length || (!editing && !!query.trim()) || group === 'used' || group === 'actions') &&
        <View style={s.row}>
          {filters.tags.map(t => remove(t, label(t), () => change({...filters, tags: toggleTag(filters.tags, t)}), t))}
          {!editing && !!query.trim() && <View style={s.query}>
            <Pressable style={[s.tool, s.shrink]} accessibilityRole="button" accessibilityLabel={'Edit search ' + query} onPress={edit}>
              <Text numberOfLines={1} style={s.text}>“{query.trim()}”</Text>
            </Pressable>
            <Pressable style={s.tool} testID="filters.remove.query" accessibilityRole="button" accessibilityLabel="Remove search"
              onPress={() => change({...filters, query: ''})}>
              <Ionicons name="close" color={c.revision} size={18} />
            </Pressable>
          </View>}
          {(group === 'used' || group === 'actions') && remove('group', groups[group], resetGroup)}
          {restrictions > 1 && <Pressable style={s.tool} accessibilityRole="button" testID="filters.clear" onPress={clear}>
            <Text style={s.text}>Clear filters</Text>
          </Pressable>}
        </View>}
      {!icons && count}
      {explain > 0 && <Text style={type.small}>
        {explain === 1 ? 'One matching event shows' : explain + ' matching events show'} {label(filters.tags[0])}. Event tags don’t count toward your total.
      </Text>}
      {(paused || order !== sort) && <Text style={type.body}>
        {ready} {paused ? 'filter' : 'order'} paused until your next action.{hand && !paused && ' Showing Hand order.'}
      </Text>}
      {!visible.length && filtered && <View style={s.empty}>
        {!paused && <Text style={type.body}>{includeBlocked ? 'Matching projects can’t be played now.'
          : 'No ' + noun + ' match these filters.'}</Text>}
        <Pressable accessibilityRole="button" style={s.tool} onPress={includeBlocked || paused ? resetGroup : clear}>
          <Text style={s.text}>{paused ? 'Remove ' + ready : includeBlocked ? 'Include blocked cards' : 'Show all cards'}</Text>
        </Pressable>
      </View>}
      {panel === 'tags' && <FilterSheet title="Filter by printed tag" onClose={close} footer={
        <View style={s.row}>
          <Pressable accessibilityRole="button" style={s.tool} onPress={() => setPending([])}>
            <Text style={s.text}>Clear tags</Text>
          </Pressable>
          <Pressable accessibilityRole="button" testID="filters.apply" style={[s.tool, s.grow, {backgroundColor: c.primary}]}
            onPress={() => {change({...filters, tags: pending}); close();}}>
            <Text style={type.strong}>Show {preview} {preview === 1 ? 'card' : 'cards'}</Text>
          </Pressable>
        </View>}>
        <Text style={type.small}>Match any selected tag. Each card counts once.</Text>
        <View style={s.row}>
          {choices.map(t => {
            const selected = pending.includes(t);
            const count = counts.get(t) ?? 0;
            return <Pressable key={t} testID={'filters.tag.' + t} accessibilityRole="checkbox"
              accessibilityLabel={label(t) + ', ' + count + (count === 1 ? ' card' : ' cards')}
              accessibilityState={{checked: selected}} style={[s.choice, {width: width / fontScale >= 306 ? '49%' : '100%'}, selected && s.selected]}
              onPress={() => setPending(toggleTag(pending, t))}>
              <BoardIcon name={'tag-' + t} size={19} />
              <Text style={[s.text, s.grow]}>{label(t)}</Text>
              <Text style={s.text}>{count}</Text>
              <Ionicons name={selected ? 'checkbox' : 'square-outline'} size={17} color={selected ? c.revision : c.muted} />
            </Pressable>;
          })}
        </View>
      </FilterSheet>}
      {panel === 'sort' && <FilterSheet title={'Sort ' + title} onClose={close}>
        {(['type', 'original', 'ready', 'cost', 'name'] as const).map(key =>
          (!hand && key === 'type') || (board && key === 'cost') || (!eligible && key === 'ready') ? null :
            choice('order.' + key, ordering[key], order === key, () => change({...filters, order: key})))}
      </FilterSheet>}
      {panel === 'actions' && <FilterSheet title="Filter board actions" onClose={close}>
        <Text style={type.small}>Includes corporations and Preludes.</Text>
        {(Object.keys(groups) as CardGroup[]).map(key =>
          choice('action.' + key, key === 'ready' && !eligible ? 'Ready · Check on your turn' : groups[key], group === key,
            () => change({...filters, group: key}), key === 'ready' && !eligible ? undefined : byGroup(key), key === 'ready' && !eligible))}
      </FilterSheet>}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: {gap: layout.gap},
  live: {position: 'absolute', width: 1, height: 1, overflow: 'hidden', color: 'transparent'},
  row: {flexDirection: 'row', flexWrap: 'wrap', gap: 5, alignItems: 'center'},
  icons: {flexDirection: 'row', flexWrap: 'wrap', marginLeft: 'auto'},
  icon: {minHeight: layout.tap, minWidth: layout.tap, borderRadius: layout.small,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3},
  grow: {flexGrow: 1, flexShrink: 1},
  shrink: {flexShrink: 1},
  tool: {minHeight: layout.tap, minWidth: layout.tap, maxWidth: '100%', paddingHorizontal: 8, paddingVertical: 5,
    backgroundColor: c.panel, borderRadius: layout.small, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4},
  text: {...display, fontSize: size.small, flexShrink: 1},
  search: {...type.body, flex: 1, minHeight: layout.tap, paddingHorizontal: 12, backgroundColor: c.panel,
    borderRadius: layout.small, borderWidth: 1, borderColor: c.revision},
  query: {flexDirection: 'row', maxWidth: '100%', borderRadius: layout.small, borderWidth: 1, borderColor: c.revision},
  choice: {flexDirection: 'row', alignItems: 'center', minHeight: layout.tap, padding: 8, gap: 6,
    borderRadius: layout.small, backgroundColor: c.raised, borderWidth: 1, borderColor: c.line},
  selected: {borderWidth: 1, borderColor: c.revision, backgroundColor: c.revisionSurface},
  empty: {gap: layout.gap, alignItems: 'flex-start'},
});
