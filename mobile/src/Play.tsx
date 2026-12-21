import React, {useState} from 'react';
import {ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {messageText} from './game';
import type {Card, InputResponse, PlayerView, Prompt, PublicPlayer} from './game';
import PlayForm, {activeChoice, CashSummary, Payment} from './PlayForm';
import type {TurnDraft} from './turnDraft';
import {CardRow} from './CardRow';
import {GameIcon} from './GameIcon';
import {resources, c, type, layout} from './design';
import {buttonTitle, child, decide, openingBudget, withChild} from './decisions';
import type {Draft} from './decisions';
import PlayMap, {describe, playerColor} from './PlayMap';

type Props = {
  view: PlayerView;
  onActivity: () => void;
  onSubmit: (input: InputResponse) => void;
  busy: boolean;
  initial?: TurnDraft;
  save: (value: TurnDraft) => void;
};
const tabs = [
  ['Turn', 'flash-outline'],
  ['Mars', 'planet-outline'],
  ['Cards', 'albums-outline'],
  ['Players', 'people-outline'],
] as const;
const signed = (num: number) => (num >= 0 ? '+' + num : String(num));

function Inventory({player}: {player: PublicPlayer}) {
  const production = {
    megacredits: player.megacreditProduction,
    steel: player.steelProduction,
    titanium: player.titaniumProduction,
    plants: player.plantProduction,
    energy: player.energyProduction,
    heat: player.heatProduction,
  };
  return (
    <View style={s.inventory}>
      {(Object.keys(resources) as (keyof typeof resources)[]).map((key) => {
        const {label, icon, color} = resources[key];
        return (
          <View
            key={key}
            style={s.unit}
            accessible
            accessibilityLabel={
              label + ', ' + player[key] + ' in stock, production ' + signed(production[key])
            }
          >
            <View style={[s.row, {gap: 4}]}>
              <GameIcon name={icon} size={15} color={color} />
              <Text style={[s.unitName, {color}]}>{label}</Text>
            </View>
            <View style={s.row}>
              <Text style={s.strong}>{player[key]}</Text>
              <Text style={s.small}>{signed(production[key])}</Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

function Cards({cards, title}: {cards: Card[]; title: string}) {
  if (!cards.length) return null;
  return (
    <View style={s.stack}>
      <Text style={s.heading}>
        {title} · {cards.length}
      </Text>
      {cards.map((card, i) => (
        <CardRow key={card.name + ':' + i} card={card} />
      ))}
    </View>
  );
}

function Hand({view}: {view: PlayerView}) {
  const player = view.thisPlayer;
  return (
    <View style={s.section}>
      <Text style={s.heading}>Your resources</Text>
      <Inventory player={player} />
      <Text style={s.small}>
        Stock and production per generation. Your M€ income also includes {player.terraformRating} TR.
      </Text>
      <Cards cards={view.preludeCardsInHand} title="Preludes" />
      <Cards cards={view.cardsInHand} title="Hand" />
      <Cards cards={view.draftedCards} title="Drafted" />
      <Cards cards={player.tableau} title="Played" />
      {!player.tableau.length &&
        !view.cardsInHand.length &&
        !view.preludeCardsInHand.length &&
        !view.draftedCards.length && (
          <Text style={s.body}>Your cards will appear here after your opening selection.</Text>
        )}
    </View>
  );
}

function playerState(view: PlayerView, p: PublicPlayer) {
  const phase = view.game.phase;
  if (phase === 'end') return `${p.victoryPointsBreakdown.total} VP`;
  if (phase === 'research') return p.needsToResearch ? 'Choosing' : 'Ready';
  if (phase.includes('drafting')) return p.needsToDraft ? 'Drafting' : 'Ready';
  if (view.game.passedPlayers.includes(p.color)) return 'Passed';
  return p.isActive ? 'Active' : '';
}

function Players({view}: {view: PlayerView}) {
  const [expanded, setExpanded] = useState<string>();
  const ended = view.game.phase === 'end';
  const players = ended
    ? [...view.players].sort(
        (a, b) =>
          b.victoryPointsBreakdown.total - a.victoryPointsBreakdown.total ||
          b.megacredits - a.megacredits,
      )
    : view.players;
  return (
    <View style={s.section}>
      <Text testID={ended ? 'scores.final' : 'players.order'} style={s.heading}>{ended ? 'Final scores' : 'Turn order'}</Text>
      {players.map((p) => {
        const open = expanded === p.color;
        const tags = Object.entries(p.tags)
          .filter(([, count]) => count > 0)
          .map(([name, count]) => `${name} ×${count}`);
        return (
          <View key={p.color} style={s.stack}>
            <Pressable
              accessibilityRole="button"
              aria-expanded={open}
              accessibilityState={{expanded: open}}
              style={s.panel}
              onPress={() => setExpanded(open ? undefined : p.color)}
            >
              <View style={s.row}>
                <View style={[s.dot, {backgroundColor: playerColor(p.color)}]} />
                <Text style={[s.grow, s.strong]}>
                  {p.name}
                  {p.color === view.color && ' (you)'}
                </Text>
                <Text style={s.mint}>{playerState(view, p)}</Text>
                <Ionicons color={c.muted} size={18} name={open ? 'chevron-up' : 'chevron-down'} />
              </View>
              <Text style={s.body}>
                {p.terraformRating} TR · {p.megacredits} M€ · {p.cardsInHandNbr} in hand
              </Text>
            </Pressable>
            {open && (
              <>
                {(ended || (p.color === view.color && view.game.gameOptions.showVP === 'yours')) && (
                  <View style={s.panel}>
                    <Text style={s.strong}>
                      {ended ? 'Score breakdown' : `Your score · ${view.thisPlayer.victoryPointsBreakdown.total} VP`}
                    </Text>
                    {(
                      [
                        'terraformRating',
                        'milestones',
                        'awards',
                        'greenery',
                        'city',
                        'victoryPoints',
                      ] as const
                    ).map((k, i) => (
                      <View key={k} style={s.row}>
                        <Text style={[s.body, s.grow]}>
                          {
                            ['Terraform rating', 'Milestones', 'Awards', 'Greenery', 'Cities', 'Cards'][
                              i
                            ]
                          }
                        </Text>
                        <Text style={s.strong}>{(ended ? p : view.thisPlayer).victoryPointsBreakdown[k]} VP</Text>
                      </View>
                    ))}
                  </View>
                )}
                <Inventory player={p} />
                {!!tags.length && <Text style={s.body}>{tags.join('  ·  ')}</Text>}
                <Cards cards={p.tableau} title="Played" />
              </>
            )}
          </View>
        );
      })}
    </View>
  );
}

function Mars({view}: {view: PlayerView}) {
  const {game} = view;
  return (
    <View style={s.section}>
      <Text style={s.heading}>{game.gameOptions.boardName}</Text>
      <View style={s.row}>
        {[
          ['Temperature', game.temperature + '°C'],
          ['Oxygen', game.oxygenLevel + '%'],
          ['Oceans', game.oceans + ' / 9'],
        ].map(([label, value]) => (
          <View key={label} style={[s.stat, s.grow]}>
            <Text style={s.small}>{label}</Text>
            <Text style={s.strong}>{value}</Text>
          </View>
        ))}
      </View>
      <PlayMap view={view} />
      {(
        [
          ['Milestones', game.milestones],
          ['Awards', game.awards],
        ] as const
      ).map(([title, goals]) => (
        <View key={title} style={s.stack}>
          <Text style={s.heading}>{title}</Text>
          {goals.map((goal) => (
            <View key={goal.name} style={s.panel}>
              <View style={s.row}>
                <Text style={[s.strong, s.grow]}>{goal.name}</Text>
                {!!goal.playerName && <Text style={[s.mint, {flexShrink: 1}]}>{goal.playerName}</Text>}
              </View>
              {!!goal.scores.length && (
                <View style={s.scores}>
                  {goal.scores.map((score) => {
                    const name = view.players.find((p) => p.color === score.color)?.name ?? score.color;
                    return (
                      <Text key={score.color} style={s.body}>
                        {name}{'\u00a0'}{score.score}{score.claimable ? ' ✓' : ''}
                      </Text>
                    );
                  })}
                </View>
              )}
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

function Waiting({view}: {view: PlayerView}) {
  if (view.game.phase === 'end') return <Players view={view} />;
  const others = view.players.filter(
    (p) => p.color !== view.color && ['Choosing', 'Drafting', 'Active'].includes(playerState(view, p)),
  );
  return (
    <View style={s.section}>
      <View style={s.panel}>
        <Ionicons name="time-outline" color={c.mint} size={30} />
        <Text style={s.heading}>
          Waiting for {others.map((p) => p.name).join(', ') || 'other players'}
        </Text>
        <Text style={s.body}>You can leave this game and return when it’s your turn.</Text>
      </View>
      <Players view={view} />
    </View>
  );
}

function stageName(index: number, count: number) {
  if (index === 0) return 'Corporation';
  if (index === count - 1) return 'Projects';
  if (index === count) return 'Review';
  return 'Preludes';
}

function Opening({
  view,
  prompt,
  draft,
  onChange,
  step,
  go,
}: {
  view: PlayerView;
  prompt: Prompt;
  draft: Draft;
  onChange: (draft: Draft) => void;
  step: number;
  go: (n: number) => void;
}) {
  const options = prompt.options ?? [];
  const count = options.length;
  const {name, price, spend, projects} = openingBudget(view, prompt, draft);
  const title =
    step === 0
      ? 'Choose a corporation'
      : step === count - 1
        ? 'Buy project cards'
        : step === count
          ? 'Review your opening'
          : 'Choose two Preludes';
  return (
    <View style={s.section}>
      <View style={s.row}>
        {Array.from({length: count + 1}, (_, i) => (
          <Pressable
            key={i}
            accessibilityRole="button"
            accessibilityState={{selected: i === step}}
            onPress={() => go(i)}
            style={s.progress}
          >
            <View
              style={[
                s.track,
                {
                  backgroundColor:
                    step === i
                      ? c.hot
                      : i < count && decide(view, options[i], child(draft, i)).response
                        ? c.mint
                        : '#2b4254',
                },
              ]}
            />
            <Text numberOfLines={1} adjustsFontSizeToFit style={[s.small, step === i && s.active]}>
              {stageName(i, count)}
            </Text>
          </Pressable>
        ))}
      </View>
      <Text style={s.heading}>{title}</Text>
      {step === 0 && <Text style={s.small}>Tap a card for details. Use the circle to select it.</Text>}
      {step === count - 1 && (
        <Text style={s.body}>
          Pay {price} M€ per card to keep it. The price on the card is what you’ll pay to play it later.
        </Text>
      )}
      {step === count ? (
        <>
          {options.map((_, i) => (
            <Pressable key={i} style={s.panel} accessibilityRole="button" onPress={() => go(i)}>
              <View style={s.row}>
                <Text style={[s.strong, s.grow]}>{stageName(i, count)}</Text>
                <Text style={s.mint}>Edit</Text>
              </View>
              <Text style={s.body}>
                {child(draft, i).cards?.join('\n') ||
                  (i === count - 1 ? 'No projects' : 'Selection required')}
              </Text>
            </Pressable>
          ))}
          {name && (
            <Text style={s.body}>
              {projects.length} × {price} M€ = {spend} M€ for projects
            </Text>
          )}
          {!projects.length && (
            <Text style={s.active}>You’re starting without buying any project cards.</Text>
          )}
        </>
      ) : (
        <PlayForm
          view={view}
          prompt={options[step]}
          draft={child(draft, step)}
          onChange={(next) => onChange(withChild(draft, step, next))}
        />
      )}
    </View>
  );
}

function Recap({recap, onActivity}: {recap: NonNullable<PlayerView['recap']>; onActivity: () => void}) {
  const [expanded, setExpanded] = useState(true);
  return (
    <View style={[s.panel, {paddingVertical: 4}]}>
      <Pressable
        testID="recap.toggle"
        accessibilityRole="button"
        accessibilityState={{expanded}}
        onPress={() => setExpanded(!expanded)}
        style={[s.row, {minHeight: layout.tap}]}
      >
        <Ionicons name="time-outline" color={c.mint} size={19} />
        <Text style={[s.strong, s.grow]}>{recap.sinceMove ? 'Since your last move' : 'Recent activity'}</Text>
        <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} color={c.mint} size={18} />
      </Pressable>
      {expanded && (
        <>
          {recap.entries.map((entry, i) => (
            <Text key={i} style={s.body}>
              {entry.private && <Text style={s.mint}>Only you · </Text>}{entry.text}
            </Text>
          ))}
          <Pressable testID="recap.all" accessibilityRole="button" onPress={onActivity}
            style={[s.row, {minHeight: layout.tap}]}>
            <Text style={s.mint}>View all activity</Text>
            <Ionicons name="arrow-forward" color={c.mint} size={18} />
          </Pressable>
        </>
      )}
    </View>
  );
}

function Turn({view, onSubmit, onActivity, busy, prompt, initial, save}: Props & {prompt: Prompt}) {
  const [{step, draft}, setTurn] = useState<TurnDraft>(() => initial ?? {step: 0, draft: {}});
  function update(value: TurnDraft) {
    setTurn(value);
    save(value);
  }
  const setStep = (step: number) => update({step, draft});
  const setDraft = (draft: Draft) => update({step, draft});
  const {height, fontScale} = useWindowDimensions();
  const choice = activeChoice({view, prompt, draft, onChange: setDraft});
  const project = choice.prompt.type === 'projectCard'
    ? choice.prompt.cards?.find((card) => card.name === choice.draft.cards?.[0] && !card.isDisabled)
    : undefined;
  const paying = !!project || choice.prompt.type === 'payment';
  // When the counters need more than the compact panel, give them the full
  // turn scroll area. Keep the cash summary and submit button outside it.
  const expandedPayment = paying && 228 * fontScale > height * 0.36;
  const space = choice.prompt.type === 'space' && choice.prompt.spaces?.includes(choice.draft.value ?? '')
    ? view.game.spaces.find((s) => s.id === choice.draft.value)
    : undefined;
  const opening = prompt.type === 'initialCards';
  const count = prompt.options?.length ?? 0;
  const review = opening && step === count;
  const progress = opening && !review;
  const result = progress
    ? decide(view, prompt.options![step], child(draft, step))
    : decide(view, prompt, draft);
  const budget = opening ? openingBudget(view, prompt, draft) : undefined;
  const over = budget?.balance !== undefined && budget.balance < 0;
  const disabled = busy || !result.response || (over && step === count - 1);
  const title = review
    ? 'Confirm opening'
    : progress
      ? step === count - 1
        ? 'Review opening'
        : 'Continue'
      : buttonTitle(prompt, draft, view);
  return (
    <>
      <ScrollView key={expandedPayment ? project?.name ?? 'payment' : step} contentContainerStyle={s.content} style={s.grow}>
        {opening ? (
          <Opening
            view={view}
            prompt={prompt}
            draft={draft}
            onChange={setDraft}
            step={step}
            go={setStep}
          />
        ) : (
          <>
            {prompt.sourceCard && <Text style={s.mint}>{prompt.sourceCard}</Text>}
            <Text style={s.heading}>{messageText(prompt.title, view).trim() || 'Your turn'}</Text>
            {view.recap && (
              <View style={paying ? s.hidden : undefined}>
                <Recap recap={view.recap} onActivity={onActivity} />
              </View>
            )}
            {expandedPayment && <Payment {...choice} card={project} pinned />}
            <PlayForm view={view} prompt={prompt} draft={draft} onChange={setDraft} pinned />
          </>
        )}
      </ScrollView>
      <View style={s.footer}>
        {paying && (
          <>
            {!expandedPayment && (
              <ScrollView key={project?.name ?? 'payment'} style={{maxHeight: 228 * fontScale}} nestedScrollEnabled>
                <Payment {...choice} card={project} pinned />
              </ScrollView>
            )}
            <CashSummary {...choice} card={project} />
          </>
        )}
        {space && <Text style={s.mint} accessibilityLiveRegion="polite">{describe(space, view)}</Text>}
        {budget && budget.balance !== undefined && (
          <Text style={over ? s.active : s.mint}>
            {over
              ? `Over budget by ${-budget.balance} M€`
              : `${budget.balance} M€ after purchases  ·  ${budget.projects.length} project${budget.projects.length === 1 ? '' : 's'}`}
          </Text>
        )}
        {!!result.issue && (
          <Text accessibilityLiveRegion="polite" style={paying ? s.active : s.small}>
            {result.issue}
          </Text>
        )}
        <Pressable
          accessibilityRole="button"
          testID="turn.submit"
          accessibilityState={{disabled}}
          disabled={disabled}
          onPress={() => {
            if (progress) setStep(step + 1);
            else if (result.response) onSubmit(result.response);
          }}
          style={({pressed}) => [s.button, disabled && s.disabled, pressed && {opacity: 0.75}]}
        >
          {busy ? (
            <ActivityIndicator color="white" />
          ) : (
            <Text style={[s.buttonLabel, disabled && {color: c.muted}]}>{title}</Text>
          )}
        </Pressable>
      </View>
    </>
  );
}

export default function Play(props: Props) {
  const {view} = props;
  const [tab, setTab] = useState(0);
  return (
    <View style={s.screen}>
      <View style={[s.row, s.status]}>
        <View style={[s.dot, {backgroundColor: playerColor(view.color)}]} />
        <Text numberOfLines={1} style={[s.grow, s.small]}>
          {view.thisPlayer.name} · {view.thisPlayer.terraformRating} TR
        </Text>
        <Text testID="game.phase" style={s.small}>
          Gen {view.game.generation} · {view.game.phase.replaceAll('_', ' ')}
        </Text>
      </View>
      <View style={s.tabs}>
        {tabs.map(([name, icon], i) => (
          <Pressable
            key={name}
            testID={`tab.${i}`}
            accessibilityRole="tab"
            accessibilityLabel={name}
            aria-selected={tab === i}
            accessibilityState={{selected: tab === i}}
            onPress={() => setTab(i)}
            style={[s.tab, tab === i && s.selectedTab]}
          >
            <Ionicons name={icon} size={17} color={tab === i ? c.hot : c.muted} />
            <Text style={[s.tabText, tab === i && s.active]}>{name}</Text>
          </Pressable>
        ))}
      </View>
      {/* Keep an unfinished draft mounted while players inspect the board or hand.
        A new server request invalidates only that draft, never another seat's. */}
      {view.waitingFor && (
        <View style={[s.grow, tab !== 0 && s.hidden]}>
          <Turn {...props} prompt={view.waitingFor} />
        </View>
      )}
      {(tab !== 0 || !view.waitingFor) && (
        <ScrollView key={tab} style={s.grow} contentContainerStyle={s.content}>
          {tab === 0 ? (
            <Waiting view={view} />
          ) : tab === 1 ? (
            <Mars view={view} />
          ) : tab === 2 ? (
            <Hand view={view} />
          ) : (
            <Players view={view} />
          )}
        </ScrollView>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  screen: {flex: 1, backgroundColor: c.bg},
  grow: {flex: 1},
  hidden: {display: 'none'},
  content: {padding: layout.gutter, paddingBottom: 32, gap: 14},
  section: {gap: 14},
  stack: {gap: 9},
  row: {flexDirection: 'row', alignItems: 'center', gap: 8},
  scores: {flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, rowGap: 6},
  status: {paddingHorizontal: 17, paddingVertical: 9},
  tabs: {flexDirection: 'row', marginHorizontal: 12, borderBottomColor: '#2a4052', borderBottomWidth: 1},
  tab: {
    flexDirection: 'row',
    flex: 1,
    gap: 4,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 47,
    borderBottomWidth: 2,
    borderColor: 'transparent',
  },
  selectedTab: {borderColor: c.hot},
  tabText: {color: c.muted, fontSize: 14, fontWeight: '600'},
  dot: {width: 11, height: 11, borderRadius: 6, borderWidth: 1, borderColor: '#dbeafa'},
  panel: {padding: 16, borderRadius: 16, gap: 8, backgroundColor: c.panel},
  stat: {padding: 10, borderRadius: 12, gap: 5, backgroundColor: c.panel},
  inventory: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: c.panel,
  },
  unit: {width: '33.33%', paddingVertical: 7, alignItems: 'center', gap: 3},
  unitName: {fontSize: 13, fontWeight: '600'},
  heading: type.heading,
  strong: type.strong,
  small: type.small,
  body: type.body,
  mint: {fontSize: 14, color: c.mint, fontWeight: '600'},
  active: {color: c.hot, fontWeight: '700'},
  progress: {flex: 1, gap: 7, minHeight: 44, justifyContent: 'center'},
  track: {height: 4, borderRadius: 4},
  footer: {
    borderTopColor: '#253847',
    borderTopWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 8,
  },
  button: {
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 12,
    minHeight: 52,
    backgroundColor: c.hot,
  },
  buttonLabel: {...type.strong, color: c.ink, textAlign: 'center'},
  disabled: {backgroundColor: c.raised},
});
