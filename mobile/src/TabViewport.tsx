import React from 'react';
import {Platform, ScrollView, View, type ViewStyle} from 'react-native';
import {CurrentCover} from './cover';

export const tabGap = 12;

/* The lists of a game's tabs, each as a call that takes it to its top if it is in front. */
export const TabLists = React.createContext<Set<() => void> | undefined>(undefined);

// How long a scroll event from before the jump to the top can still arrive, in milliseconds. It tells of a place the list has left.
const inFlight = 250;

type List = React.ComponentRef<typeof ScrollView>;

/* A list that goes to its top when the player taps the tab that is already open. `anchor` holds the offset it keeps. */
export function TabScroll({ref, anchor, ...props}: Omit<React.ComponentProps<typeof ScrollView>, 'ref'> & {
  ref?: React.RefObject<List | null>; anchor?: {offset: number};
}) {
  const own = React.useRef<List>(null);
  const list = ref ?? own;
  const lists = React.useContext(TabLists);
  const cover = React.useContext(CurrentCover);

  // A list that cannot be scrolled stands behind something else.
  const held = props.scrollEnabled === false;
  const jump = React.useRef(0);
  const last = React.useRef(0);
  React.useLayoutEffect(() => {
    if (!lists || held) return;
    const toTop = () => {
      if (cover?.covered) return;

      // A list at its top has no such event under way.
      jump.current = Math.max(last.current, anchor?.offset ?? 0) > 0 ? Date.now() + inFlight : 0;

      // A card that changes its height before the scroll event must not take the list back.
      if (anchor) anchor.offset = 0;
      list.current?.scrollTo?.({y: 0, animated: false});
    };
    lists.add(toTop);
    return () => {lists.delete(toTop);};
  }, [lists, cover, list, held, anchor]);
  const {onScroll, onScrollBeginDrag} = props;
  return <ScrollView {...props} ref={list}
    onScrollBeginDrag={e => {
      jump.current = 0;
      onScrollBeginDrag?.(e);
    }}
    {...onScroll && {onScroll: (e: Parameters<typeof onScroll>[0]) => {
      if (Date.now() < jump.current && e.nativeEvent.contentOffset.y > 0) return;
      jump.current = 0;
      last.current = e.nativeEvent.contentOffset.y;
      onScroll(e);
    }}} />;
}

// Clip scrolling content above the tabs without changing list measurements or return offsets.
export function TabViewport({clearance, children, finding}: {clearance: number; children: React.ReactNode; finding?: boolean}) {
  const [bounds, setBounds] = React.useState<{maxHeight: number; marginTop: number}>();
  React.useLayoutEffect(() => {
    if (!finding || Platform.OS !== 'web' || !window.visualViewport) return;
    const viewport = window.visualViewport;

    // Safari resizes the visual viewport for the keyboard but leaves the page at full height.
    const fit = () => setBounds(viewport.scale === 1 ? {maxHeight: viewport.height, marginTop: viewport.offsetTop} : undefined);
    fit();
    viewport.addEventListener('resize', fit);
    viewport.addEventListener('scroll', fit);
    return () => {
      viewport.removeEventListener('resize', fit);
      viewport.removeEventListener('scroll', fit);
    };
  }, [finding]);
  const inset = clearance > tabGap ? clearance - tabGap + 4 : 0;

  // A hidden Web overflow area can scroll itself when Safari focuses a descendant.
  const overflow = Platform.OS === 'web' ? 'clip' as ViewStyle['overflow'] : 'hidden';
  return <View pointerEvents="box-none" style={{flex: 1, overflow, marginBottom: inset,
    paddingTop: finding ? 8 : 0, ...(finding && bounds)}}>
    <View pointerEvents="box-none" style={{flex: 1, marginBottom: -inset}}>{children}</View>
  </View>;
}
