import {playerName} from './computers.ts';
import React, {useState} from 'react';
import {Text, View} from './Phone';
import {type ScrollView, StyleSheet} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {Control, Button} from './UI';
import {c, layout, type} from './design';
import type {Draft} from './decisions';
import {fullName, namedPlayerByColor, type Game, type PlayerView} from './game';
import {same} from './same';
import {turnOptions} from './cardGuide';
import {awardStanding, goalChoice, goalRule, isProjected, milestoneTarget, projection, remaining, scoreName, sharedGoalCost, viewerProgress} from './goalRules';
import {guardNextPress} from './turnDraft';

type Props = {view: PlayerView; onChoose?: (draft: Draft) => void};

function GoalRow({view, goal, onChoose, action}: Props & {
  goal: Game['milestones'][number]; action: 'Claim' | 'Fund';
}) {
  const [expanded, setExpanded] = useState(false);
  const {game} = view;
  const claim = action === 'Claim';
  const taken = !!(goal.playerName || goal.color);
  const taker = namedPlayerByColor(view, goal.color);
  const owner = goal.playerName?.trim() ?
    taker && playerName(taker.name) === playerName(goal.playerName) ? fullName(view, taker) : playerName(goal.playerName) :
    goal.color?.trim() && scoreName(view, goal.color, goal);
  const status = claim ? 'Claimed' : 'Funded';
  const summary = owner ? status + ' · ' + owner : status;
  const detail = owner ? status + ' by ' + owner : status;
  const mine = claim ? viewerProgress(view, goal) : undefined;
  const met = claim && !taken && mine?.claimable;
  const target = milestoneTarget(game, goal.name);
  const estimate = !claim && goal.scores.length > 0 && isProjected(game, goal.name);
  const rule = goalRule(game, goal.name);
  const choice = onChoose && goalChoice(view, action, goal);
  const closed = !taken && (!remaining(game, action) || game.phase === 'end' || !!view.closed);
  const score = claim
    ? taken ? summary : mine && !closed
      ? String(mine.score) + (target ? ' / ' + target : '') + (met ? ' ✓ Met' : '') : undefined
    : awardStanding(view, goal);
  const snapshot = taken ? goal.snapshot : undefined;
  const standings: typeof goal.scores = [...claim && taken ? snapshot ?? [] : goal.scores].sort((a, b) => b.score - a.score);
  const when = claim ? 'When claimed' : 'When funded';
  return (
    <View>
      <Control
        accessibilityRole="button"
        accessibilityState={{expanded}}
        accessibilityLabel={[goal.name, estimate && 'Projected', score, !claim && taken && detail,
          closed && 'Closed'].filter(Boolean).join('. ')}
        testID={'goal.' + goal.name}
        onPress={() => setExpanded(!expanded)}
        style={s.toggle}
      >
        <Text style={[s.name, s.grow]}>{goal.name}{estimate && '*'}</Text>
        <View style={s.status}>
          {!!score && <Text style={[s.score, (met || taken && claim) && s.met]}>{score}</Text>}
          {!claim && taken && <Text style={s.funded}>{summary}</Text>}
          {closed && <Text style={type.small}>Closed</Text>}
        </View>
        <Ionicons name={expanded ? 'remove' : 'add'} size={17} color={c.mint} />
      </Control>
      {expanded && (
        <View style={s.detail}>
          {rule && <Text style={type.body}>{rule}</Text>}
          {taken && <Text style={s.met}>{detail}</Text>}
          {estimate && <Text style={type.small}>Includes {projection(goal.name)}.</Text>}
          {snapshot && !estimate && projection(goal.name) && (
            <Text style={type.small}>Funding scores include {projection(goal.name)}.</Text>
          )}
          {taken && !snapshot && <Text style={type.small}>
            {claim ? 'Scores weren’t saved when claimed.' : 'Scores weren’t saved when funded.'}
          </Text>}
          {taken && standings.length > 0 && <View style={s.row}>
            <View style={s.grow} />
            {snapshot && <Text style={[type.small, s.past]}>{when}</Text>}
            {!claim && <Text style={[type.small, s.current]}>Now</Text>}
          </View>}
          {standings.map((entry, i) => {
            const name = scoreName(view, entry.color, goal);
            const past = snapshot?.find(row => row.color === entry.color)?.score;
            const label = taken ? [name, past !== undefined && when + ' ' + past, !claim && 'Now ' + entry.score]
              .filter(Boolean).join(', ') : undefined;
            return (
              <View style={s.row} key={entry.color + i} accessible={taken || undefined} accessibilityLabel={label}>
                <Text style={[type.body, s.grow]}>{name}</Text>
                {snapshot && <Text style={[type.body, s.past]}>{past}</Text>}
                {(!taken || !claim) && <Text style={[type.body, taken && s.current]}>{entry.score}{entry.claimable && ' ✓ Met'}</Text>}
              </View>
            );
          })}
          {onChoose && choice && (
            <Button label={(claim ? 'Review claim' : 'Review funding') + ' · ' + choice.cost + ' M€'}
              testID={'goal.review.' + goal.name} onPress={guardNextPress(() => onChoose(choice.draft))} />
          )}
        </View>
      )}
    </View>
  );
}

export const Goals = React.memo(function Goals(props: Props & {
  reading?: boolean;
  scroll?: React.RefObject<React.ComponentRef<typeof ScrollView> | null>;
  offset?: React.RefObject<number>;
}) {
  const sections = React.useRef(new Map<string, {y: number; height: number}>());
  const anchor = React.useRef<string | undefined>(undefined);
  const {game} = props.view;
  const claimed = !remaining(game,'Claim');
  const [awardsFirst, setAwardsFirst] = useState(claimed);
  React.useEffect(() => {
    if (props.reading || awardsFirst === claimed) return;
    const top = props.offset?.current ?? 0;
    anchor.current = [...sections.current].find(([, box]) => top >= box.y && top < box.y + box.height)?.[0];
    setAwardsFirst(claimed);
  }, [claimed, props.reading, awardsFirst, props.offset]);
  const order: ('Claim'|'Fund')[] = !awardsFirst ? ['Claim','Fund'] : ['Fund','Claim'];
  const projected = game.awards.some(goal => goal.scores.length && isProjected(game, goal.name));
  return (
    <>
      {order.map(action => {
        const claim = action === 'Claim';
        const goals = claim ? game.milestones : game.awards;
        const left = remaining(game, action);
        const cost = goals.some(goal => goalChoice(props.view, action, goal))
          ? sharedGoalCost(turnOptions(props.view), action) : undefined;
        return (
          <View key={action} style={s.section} onLayout={event => {
            const box = event.nativeEvent.layout;
            const prior = sections.current.get(action);
            sections.current.set(action, box);
            if (action !== anchor.current || !prior || !props.offset) return;
            anchor.current = undefined;
            props.scroll?.current?.scrollTo({y: props.offset.current + box.y - prior.y, animated: false});
          }}>
            <View style={s.row}>
              <Text style={[type.heading, s.grow]}>{claim ? 'Milestones' : 'Awards'}</Text>
              {game.phase !== 'end' && !props.view.closed && <Text style={type.small}>{left} {left === 1 ? 'slot' : 'slots'} left{cost !== undefined && ' · '+action+' '+cost+' M€'}</Text>}
            </View>
            {(claim || goals.some(goal => awardStanding(props.view, goal))) &&
              <Text style={type.small}>{claim ? '5 VP per milestone claimed' : 'Your score  /  Leader'}</Text>}
            <View style={s.panel}>
              {goals.map(goal => <GoalRow key={goal.name} {...props} action={action} goal={goal} />)}
            </View>
            {!claim && projected && <Text style={type.small}>* Projected after production</Text>}
          </View>
        );
      })}
    </>
  );
}, same);

const s = StyleSheet.create({
  section: {gap: 7},
  panel: {backgroundColor: c.panel, borderRadius: layout.radius, overflow: 'hidden'},
  toggle: {flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 48, paddingHorizontal: 11, paddingVertical: 6,
    borderBottomColor: c.line, borderBottomWidth: 1},
  name: {...type.strong, fontSize: type.body.fontSize},
  score: {...type.body, textAlign: 'right', fontSize: type.small.fontSize, fontVariant: ['tabular-nums']},
  met: {color: c.mint, fontWeight: '600'},
  funded: {...type.small, color: c.gold, textAlign: 'right'},
  status: {maxWidth: '58%', alignItems: 'flex-end'},
  row: {flexDirection: 'row', alignItems: 'center', gap: layout.gap},
  grow: {flex: 1},
  past: {width: '28%', textAlign: 'right', fontVariant: ['tabular-nums']},
  current: {width: '20%', textAlign: 'right', fontVariant: ['tabular-nums']},
  detail: {padding: 12, gap: 8, borderBottomColor: c.line, borderBottomWidth: 1},
});
