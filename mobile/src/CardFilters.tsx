import React, {useContext, useState} from 'react';
import {Keyboard, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {Covered, useDetailFocus} from './CardRow';
import {BoardIcon} from './GameIcon';
import {FilterSheet} from './FilterSheet';
import {defaults, toggleTag, type CardGroup, type Filters, type filterCards} from './filterCards';
import {c, display, layout, size, tags, type} from './design';
import type {CardOrder} from './cardGuide';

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
};

type Panel = 'tags' | 'sort' | 'actions' | 'search';
const label = (id: string) => tags[id]?.label ?? id;

export function CardFilters({mode, filters, change, result, total, choices, eligible, actions}: Props) {
  const board = mode === 'played';
  const title = board ? 'My board' : mode === 'picker' ? 'Play project card' : 'Hand';
  const noun = board ? 'board cards' : 'projects';
  const {width, fontScale} = useWindowDimensions();
  const compact = board && width / fontScale < layout.compact;
  const [panel, setPanel] = useState<Panel>();
  const [pending, setPending] = useState<string[]>([]);
  const covered = useContext(Covered);
  if (covered && panel && panel !== 'search') setPanel(undefined);
  const trigger = {
    tags: useDetailFocus(panel === 'tags'), actions: useDetailFocus(panel === 'actions'),
    sort: useDetailFocus(panel === 'sort'),
  };
  const {group, query, order} = filters;
  const {visible, counts, byGroup, paused, sort, filtered} = result;
  const ordering: Record<CardOrder, string> = {
    original: board ? 'Play order' : 'Hand order', ready: board ? 'Ready first' : 'Playable first',
    cost: 'Lowest cost first', name: 'Name A–Z',
  };
  const ready = board ? 'Ready' : 'Playable';
  const readyOn = group === 'ready';
  const editing = panel === 'search';
  const restrictions = filters.tags.length + Number(!!query.trim()) + Number(group !== 'all');
  const preview = result.preview(pending);
  function close() {
    Keyboard.dismiss();
    setPanel(undefined);
  }
  function clear() {
    close();
    change({...defaults, order});
  }
  function menu(id: 'tags' | 'actions' | 'sort', text: string, name = text) {
    return <Pressable ref={trigger[id]} testID={'filters.' + id} accessibilityRole="button"
      accessibilityLabel={name} accessibilityState={{expanded: panel === id}} style={[s.tool, s.grow, compact && s.compact]}
      onPress={() => {
        Keyboard.dismiss();
        if (id === 'tags') setPending(filters.tags);
        setPanel(id);
      }}>
      <Text style={s.text}>{text}</Text>
      <Ionicons name="chevron-down" size={13} color={c.muted} />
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
  const includeBlocked = !board && readyOn && byGroup('all') > 0;
  const explain = board && filters.tags.length === 1 && !query.trim() && group === 'all'
    ? visible.filter(row => row.info.type === 'event').length : 0;
  return (
    <View style={s.wrap}>
      <View style={s.row}>
        {!!choices.length && menu('tags', 'Tags')}
        {(eligible || readyOn) && <Pressable testID="filters.ready" accessibilityRole="button"
          accessibilityState={{selected: readyOn}} style={[s.tool, s.grow, compact && s.compact, readyOn && s.selected]}
          onPress={() => change({...filters, group: readyOn ? 'all' : 'ready'})}>
          {readyOn && <Ionicons name="checkmark" size={14} color={c.revision} />}
          <Text style={s.text}>{ready}{eligible ? ' ' + byGroup('ready') : ''}</Text>
        </Pressable>}
        {actions && menu('actions', 'Actions')}
        {mode !== 'picker' && <>
          <Pressable testID={editing ? 'filters.done' : 'filters.search'} accessibilityRole="button"
            accessibilityLabel={editing ? 'Done' : 'Search ' + title} style={[s.tool, s.grow, compact && s.compact]}
            onPress={editing ? close : edit}>
            <Text style={s.text}>{editing ? 'Done' : 'Search'}</Text>
          </Pressable>
          {menu('sort', {original: 'Sort', cost: 'Cost ↑', name: 'A–Z', ready: ready + ' first'}[order], 'Sort ' + title + ' · ' + ordering[order])}
        </>}
      </View>
      {editing && <View style={s.row}>
        <TextInput testID="filters.query" accessibilityLabel={'Search ' + title + ' by name'} autoFocus
          value={query} onChangeText={value => change({...filters, query: value})} style={s.search}
          autoCapitalize="none" autoCorrect={false} placeholderTextColor={c.muted} returnKeyType="done"
          placeholder={'Find in ' + title} onSubmitEditing={close} />
        <Pressable style={s.tool} accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => change({...filters, query: ''})}>
          <Text style={s.text}>Clear</Text>
        </Pressable>
      </View>}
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
      <View style={[s.row, {justifyContent: 'space-between'}]}>
        <Text style={type.small} testID="filters.count" accessibilityLiveRegion="polite"
          accessibilityLabel={title + ', ' + visible.length + ' of ' + total + ' ' + noun}>
          {visible.length} of {total} {noun}
        </Text>
        {mode !== 'picker' && <Text style={type.small}>{ordering[sort]}</Text>}
      </View>
      {explain > 0 && <Text style={type.small}>
        {explain === 1 ? 'One matching event shows' : explain + ' matching events show'} {label(filters.tags[0])}. Event tags don’t count toward your total.
      </Text>}
      {(paused || order !== sort) && <Text style={type.body}>
        {ready} {paused ? 'filter' : 'order'} paused until your next action.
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
        {(['original', 'ready', 'cost', 'name'] as const).map(key =>
          (board && key === 'cost') || (!eligible && key === 'ready') ? null :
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
  wrap: {marginHorizontal: -layout.gap, gap: layout.gap},
  row: {flexDirection: 'row', flexWrap: 'wrap', gap: 5, alignItems: 'center'},
  grow: {flexGrow: 1, flexShrink: 1},
  compact: {paddingHorizontal: 4, gap: 2},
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
