import React, {useContext, useState} from 'react';
import {Text, TextInput, View} from './Phone';
import {Keyboard, Platform, StyleSheet, useWindowDimensions} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {guardNextPress} from './turnDraft';
import {FilterFocus, useDetailFocus} from './CardRow';
import {CurrentCover, useCloseCovered, useCovered} from './cover';
import {CardSearch} from './navigation';
import {same} from './same';
import {keepTouch} from './gameSwipes';
import {BoardIcon} from './GameIcon';
import {Control} from './UI';
import {contentWidth} from './presentation';
import {FilterSheet, type Close} from './FilterSheet';
import type {GridAnchor, GridScroll, ListHeight} from './Mosaic';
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
  heading?: React.ReactNode;
  boardTotals?: Record<string, number>;
  scroll?: GridScroll;
};

type Panel = 'sort' | 'actions' | 'search';
const label = (id: string) => id === 'event' ? 'Event' : tags[id]?.label ?? id;

// The widest digit of the display font, and the word Playable, as shares of the font size.
const digit = 0.63;
const playableWord = 3.75;
const iconSize = 19;
const iconGap = 3;

/* Places tags of these widths with one gap between them, on the line of the icons if all of them fit there.
 * Tags that need more than one line stand in even columns, and the icons stand beside the last of them if they fit. */
function tagLines(sizes: Array<number>, room: number, icons: number, least: number, most: number) {
  const count = sizes.length;
  const total = sizes.reduce((sum, width) => sum + width, 0);
  let gap = (room - icons - total) / (count - 0.5);
  let columns = count;
  let cells = sizes;
  const alone = !icons || gap < least;
  if (alone) {
    gap = (room - total) / (count - 1 || 1);
    most = layout.tap;
  }
  if (gap < least) {
    const widest = Math.max(...sizes);
    const spread = () => (room - widest) / (columns - 1 || 1);
    columns = Math.max(1, Math.floor((room + least) / (widest + least)));
    const lines = Math.ceil(count / columns);
    const rest = count - (lines - 1) * columns;

    // Without the icons, a few tags left over would look lost on a line of their own.
    if (!icons || rest * spread() + icons > room) columns = Math.ceil(count / lines);
    gap = spread() - widest;
    cells = sizes.map(() => widest);
  }
  const half = Math.max(0, Math.min(gap, most)) / 2;

  // Half of each gap belongs to the tag on either side of it. What a full line leaves over stays empty, or the next tag would move up.
  return cells.map((width, i) => {
    const paddingLeft = i % columns ? half : 0;
    const last = alone && i % columns === columns - 1;
    const marginRight = last && i < count - 1 ? Math.max(0, room - columns * (width + 2 * half) + 2 * half) : 0;
    return {paddingLeft, width: paddingLeft + width + (last ? 0 : half), marginRight};
  });
}

const TagRow = React.memo(function TagRow({choices, counts, printed, room, icons, boardTotals, filters, change}: Pick<Props, 'choices' | 'boardTotals' | 'filters' | 'change'> & {
  counts: Record<string, number | undefined>;
  // Counts before any filter, so that a filter never changes a width.
  printed: Record<string, number | undefined>;
  room: number;
  icons: number;
}) {
  // A Board can earn tags with no printed card to filter, or show two symbols on one card.
  const extra = boardTotals ? Object.keys(boardTotals).filter(tag => boardTotals[tag] > 0 && !choices.includes(tag)) : [];
  const keys = [...choices, ...extra];
  const {width, fontScale} = useWindowDimensions();
  const scale = phoneScale(width);
  const count = (tag: string) => (boardTotals ?? counts)[tag] ?? 0;
  const sizes = keys.map(tag => iconSize * scale + iconGap +
    String(Math.max(count(tag), !boardTotals && printed[tag] || 0)).length * digit * type.strong.fontSize * scale * fontScale);

  // Rounding may not push the last column to the next line.
  const cells = tagLines(sizes, room - 0.5, icons, 8 * scale, 14 * scale);
  return keys.map((tag, i) => {
    const n = count(tag);
    const disabled = extra.includes(tag);
    const selected = filters.tags.includes(tag);
    return <Control key={tag} testID={'filters.tag.' + tag} accessibilityRole="button"
      style={[s.icon, s.tag, cells[i]]}
      disabled={disabled}
      accessibilityLabel={boardTotals ? label(tag) + ' ×' + n : label(tag) + ', ' + n + (n === 1 ? ' card' : ' cards')}
      accessibilityHint={disabled ? 'Board total only' : 'Toggle filter by printed tag'}
      accessibilityState={{selected}}
      onPress={disabled ? undefined : guardNextPress(() => change({...filters, tags: toggleTag(filters.tags, tag)}))}>
      <BoardIcon name={'tag-' + tag} size={iconSize * scale} />
      <Text style={[type.strong, selected && {color: c.cyan}]}>{n}</Text>
      {selected && <View pointerEvents="none" style={[s.chosen, {left: cells[i].paddingLeft, width: sizes[i]}]}>
        <Ionicons accessible={false} name="checkmark" size={12} allowFontScaling={false} color={c.cyan} />
      </View>}
    </Control>;
  });
}, same);

export function CardFilters({mode, groupsLabel = '', filters, handOffer, change, result, total, choices, eligible, actions, sortable = true, rival, heading, boardTotals, scroll}: Props) {
  const board = mode === 'played';
  const hand = mode === 'hand';
  const title = rival ? 'Board' : board ? 'My board' : mode === 'picker' ? 'Play project card' : 'Hand';
  const noun = board ? 'board cards' : 'projects';
  const {width, height, fontScale} = useWindowDimensions();
  const [panel, setPanel] = useState<Panel>();

  // Only a browser whose scrollbar takes width leaves less room than the window tells.
  const [measured, setMeasured] = useState<number>();
  const covered = useCovered();
  const cover = useContext(CurrentCover);
  const fallback = useContext(FilterFocus);
  useCloseCovered(!!panel && panel !== 'search', () => setPanel(undefined));
  const trigger = {
    actions: useDetailFocus(panel === 'actions'),
    sort: useDetailFocus(panel === 'sort'), search: useDetailFocus(panel === 'search'),
  };
  const {group, query, order} = filters;
  const {visible, byGroup, paused, sort, filtered} = result;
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
  const [focused, setFocused] = useState(false);
  const field = React.useRef<React.ComponentRef<typeof TextInput>>(null);
  const {active, change: search} = useContext(CardSearch) ?? {};
  const origin = React.useRef<GridAnchor>({offset: 0});
  const restore = React.useRef(false);
  React.useLayoutEffect(() => {
    if (!editing || covered) return;
    search?.(true);
    return () => search?.(false);
  }, [editing, covered, search]);
  React.useEffect(() => {
    if (covered && editing) field.current?.blur();
  }, [covered, editing]);

  const {ref, anchor, clearance, noticeHeight = 0, setSearchHeight} = scroll ?? {};
  const beforeKeyboard = React.useRef(0);

  // iOS prepares the keyboard before it draws anything else, so the search is on screen first.
  React.useEffect(() => {
    if (Platform.OS !== 'ios' || !editing) return;
    const frame = requestAnimationFrame(() => {
      if (cover?.covered) return;

      // The list has grown by the game header, and the keyboard has not taken its part yet.
      beforeKeyboard.current = ref?.current?.getBoundingClientRect?.().height ?? 0;
      field.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [editing]);
  React.useLayoutEffect(() => {
    if (editing) return () => setSearchHeight?.(0);
  }, [editing, setSearchHeight]);

  // The list draws the cards around `anchor` first, so it has to be back before the search closes.
  function rewind() {
    if (anchor && ref?.current?.scrollTo) Object.assign(anchor, {...origin.current, cards: undefined});
  }
  React.useEffect(() => {
    if (!editing && !active && restore.current && anchor) {
      restore.current = false;
      if (!ref?.current?.scrollTo) return;
      rewind();
      ref.current.scrollTo({y: origin.current.offset, animated: false});
    }
  }, [editing, active, ref, anchor]);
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
        // Leave room to drag the whole field out of view even when the keyboard closes on a short result list.
        const extra = y + height + s.search.borderWidth;

        // A browser can follow every later size of the list by itself.
        setSearchHeight?.(Platform.OS === 'web' ? `calc(100% + ${extra}px)` as ListHeight : Math.max(beforeKeyboard.current, viewport) + extra);
        node.scrollTo({y: Math.max(0, Platform.OS === 'web' ? Math.floor(y) - 4 : y - s.search.borderWidth), animated: false});
      });
    });
  }, [ref, anchor, clearance, noticeHeight, setSearchHeight]);
  React.useEffect(() => {
    if (covered || !editing || !ref) return;
    if (Keyboard.isVisible?.()) reveal();
    if (Platform.OS !== 'ios') {
      const listener = Keyboard.addListener?.('keyboardDidShow', reveal);
      return () => listener?.remove();
    }

    // The screen makes room on the same event, so the list has its final height one frame later.
    let frame = 0;
    const settle = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(reveal);
    };
    const listeners = [
      Keyboard.addListener?.('keyboardDidShow', settle),

      // It also reports a new place as it leaves the screen.
      Keyboard.addListener?.('keyboardDidChangeFrame', ({endCoordinates}) => {if (endCoordinates.screenY < height) settle();}),
    ];
    return () => {
      cancelAnimationFrame(frame);
      listeners.forEach(listener => listener?.remove());
    };
  }, [covered, editing, ref, reveal, height]);
  const restrictions = filters.tags.length + Number(!!query.trim()) + Number(group !== 'all');
  const unit = !board && total === 1 ? 'project' : noun;
  const count = <Text style={[type.small, (editing || !filtered) && s.live]} testID="filters.count" accessibilityLiveRegion="polite"
    accessibilityLabel={title + ', ' + visible.length + ' of ' + total + ' ' + unit + groupsLabel}>
    {(hand || board) && !filtered ? total : visible.length + ' of ' + total} {unit}{groupsLabel}
  </Text>;
  function close() {
    Keyboard.dismiss();
    setPanel(undefined);

    // The screen makes room in the same render instead of a second one.
    if (editing) search?.(false);
  }
  function clear() {
    close();
    change({...defaults, order});
  }
  function menu(id: 'actions' | 'sort', name: string) {
    const selected = id === 'actions' ? group !== 'all' : order !== (hand || handOffer ? 'type' : 'original');
    return <Control key={id} ref={trigger[id]} testID={'filters.' + id} accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityState={{expanded: panel === id, selected}} style={s.icon}
      onPress={guardNextPress(() => {
        Keyboard.dismiss();
        setPanel(id);
      })}>
      <Ionicons name={id === 'actions' ? 'flash-outline' : 'swap-vertical-outline'}
        size={20} color={selected ? c.cyan : c.revision} />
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
  const edit = () => {
    origin.current = {offset: anchor?.offset ?? 0, top: anchor?.top};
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
  const explainEvents = boardTotals && choices.includes('event') &&
    choices.some(tag => tag !== 'event' && (!boardTotals[tag] || filters.tags.includes(tag) &&
      visible.some(row => row.info.type === 'event' && row.info.tags.includes(tag))));
  const orderButton = sortable && menu('sort', 'Sort ' + title + ' · ' + ordering[order]);
  const searched = !!query.trim() || (compact && order !== (handOffer ? 'type' : 'original'));
  const shown = editing && !board && query.trim()
    ? choices.filter(tag => filters.tags.includes(tag) || result.counts.has(tag)) : choices;
  const showReady = hand || eligible || readyOn;

  const room = Math.min(contentWidth(width), measured ?? Infinity);

  // The room the icons take on a line with tags. Above a title they share none. It stays during a search, so no tag moves.
  const text = phoneScale(width) * fontScale;
  const icons = heading ? 0 : layout.tap * (1 + Number(actions) + Number(sortable && !compact)) +
    (showReady ? Math.max(layout.tap, iconSize + 2 * iconGap + String(total).length * digit * size.small * text +
      (picker ? playableWord * type.strong.fontSize * text : 0)) : 0);
  const tagRow = (!!shown.length || boardTotals && Object.values(boardTotals).some(n => n > 0)) &&
    <TagRow key="tags" choices={shown} counts={Object.fromEntries(shown.map(tag => [tag, result.counts.get(tag)]))}
      printed={Object.fromEntries(shown.map(tag => [tag, result.printed.get(tag)]))} {...{room, icons, boardTotals, filters, change}} />;
  const tools = (
    <View key="tools" style={editing ? [s.search, !!tagRow && {marginBottom: layout.gap}, Platform.OS === 'web' && !focused && {borderColor: c.controlEdge}] : s.icons} onTouchStart={editing ? keepTouch : undefined}>
      {editing && <TextInput ref={field} onLayout={reveal} testID="filters.query"
        onFocus={Platform.OS === 'web' ? () => {setFocused(true); reveal();} : reveal}
        onBlur={Platform.OS === 'web' ? () => setFocused(false) : undefined}
        accessibilityLabel={'Search ' + title + ' by name'} autoFocus={Platform.OS !== 'ios'}
        value={query} onChangeText={value => change({...filters, query: value})} style={s.input}
        autoCapitalize="none" autoCorrect={false} placeholderTextColor={c.muted} returnKeyType="search"
        placeholder={mode === 'picker' ? 'Find a project card' : 'Find in ' + title} onSubmitEditing={close} />}
      {editing && !!query && <Control style={s.icon} accessibilityRole="button" accessibilityLabel="Clear search"
        onPress={guardNextPress(() => {
          change({...filters, query: ''});
          field.current?.focus();
        })}>
        <Ionicons name="close-circle" size={18} color={c.muted} />
      </Control>}
      {!editing && showReady && <Control testID="filters.ready" accessibilityRole="button"
        accessibilityLabel={playable} disabled={unavailable} accessibilityState={{selected: readyOn, disabled: unavailable}}
        style={s.icon}
        onPress={() => change({...filters, group: readyOn ? 'all' : 'ready'})}>
        <Ionicons name={readyOn ? 'checkmark-circle' : 'checkmark-circle-outline'} size={19}
          color={unavailable ? c.muted : c.revision} />
        {picker && <Text style={type.strong}>Playable</Text>}
        {eligible && <Text style={[type.small, {fontVariant: ['tabular-nums']}]}>{digits}</Text>}
      </Control>}
      {!editing && actions && menu('actions', 'Actions')}
      {editing && orderButton}
      <Control ref={node => {
        trigger.search.current = node;
        if (fallback) fallback.current = covered ? null : node;
      }} testID={editing ? 'filters.done' : 'filters.search'} accessibilityRole="button"
        accessibilityLabel={editing ? 'Done' : (compact ? 'Search and sort ' : 'Search ') + title}
        accessibilityState={{expanded: editing, selected: editing ? undefined : searched}}
        style={editing ? s.tool : s.icon} onPress={guardNextPress(editing ? () => {
          restore.current = true;
          rewind();
          change({...filters, query: ''});
          close();
        } : edit)}>
        {editing ? <Text style={s.text}>Done</Text> : <Ionicons name="search-outline" size={20} color={searched ? c.cyan : c.revision} />}
      </Control>
      {!editing && !compact && orderButton}
    </View>
  );
  return (
    <View style={s.wrap}>
      {/* The tags move below the search field without being drawn again. */}
      <View style={s.line} testID="filters.tagRow" onLayout={Platform.OS === 'web' ? event => setMeasured(event.nativeEvent.layout.width || undefined) : undefined}>
        {editing ? [tools, tagRow] : [tagRow,
          heading && tagRow && <View key="break" style={{width: '100%', height: layout.gap}} />,
          heading && <React.Fragment key="heading">{heading}</React.Fragment>, tools]}
      </View>
      {(editing || board || !filtered) && count}
      {!editing && (board ? restrictions > 1 || !!query.trim() || group === 'used' || group === 'actions' : filtered) &&
        <View style={s.row}>
          {!board && count}
          {!!query.trim() && <View style={s.query}>
            <Control style={[s.tool, s.shrink]} accessibilityRole="button" accessibilityLabel={'Edit search ' + query} onPress={edit}>
              <Text numberOfLines={1} style={s.text}>“{query.trim()}”</Text>
            </Control>
            <Control style={s.tool} testID="filters.remove.query" accessibilityRole="button" accessibilityLabel="Remove search"
              onPress={() => change({...filters, query: ''})}>
              <Ionicons name="close" color={c.revision} size={18} />
            </Control>
          </View>}
          {(group === 'used' || group === 'actions') && <Control testID="filters.remove.group" accessibilityRole="button"
            accessibilityLabel={'Remove ' + groups[group]} onPress={resetGroup} style={s.tool}>
            <Text style={s.text}>{groups[group]}</Text>
            <Ionicons name="close" color={c.revision} size={17} />
          </Control>}
          {restrictions > 1 && <Control style={s.tool} accessibilityRole="button" testID="filters.clear" onPress={clear}>
            <Text style={s.text}>Clear filters</Text>
          </Control>}
        </View>}
      {explainEvents && <Text style={type.small}>Events only add to the event count.</Text>}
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
  line: {flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center'},
  icons: {flexDirection: 'row', flexWrap: 'wrap', marginLeft: 'auto'},
  icon: {flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: iconGap},
  tag: {minWidth: 0, justifyContent: 'flex-start'},
  chosen: {position: 'absolute', bottom: 0, alignItems: 'center'},
  grow: {flexGrow: 1, flexShrink: 1},
  shrink: {flexShrink: 1},
  tool: {maxWidth: '100%', paddingHorizontal: 8, paddingVertical: 5,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4},
  text: {...display, fontSize: size.small, flexShrink: 1},
  search: {flex: 1, minWidth: '100%', flexDirection: 'row', alignItems: 'center', borderRadius: layout.small, borderWidth: 1, borderColor: c.revision, backgroundColor: c.panel},
  // As tall as the row, also when large text makes its button taller.
  input: {alignSelf: 'stretch', color: type.body.color, fontSize: type.body.fontSize, paddingVertical: 0, flex: 1, minWidth: 0, minHeight: layout.tap, paddingLeft: 10},
  query: {flexDirection: 'row', maxWidth: '100%', gap: 5},
  choice: {flexDirection: 'row', alignItems: 'center', padding: 8, gap: 6},
  empty: {gap: layout.gap, alignItems: 'flex-start'},
});
