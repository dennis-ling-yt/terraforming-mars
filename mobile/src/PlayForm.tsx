import React from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {CardRow} from './CardRow';
import {GameIcon} from './GameIcon';
import {resources, c, type, layout} from './design';
import {messageText} from './game';
import type {Card, PlayerView, Prompt, Units} from './game';
import PlayMap from './PlayMap';
import {amount, lossPreview, child, withChild, paymentFor, target, type Draft} from './decisions';

type Unit = keyof Units;
const units = Object.keys(resources) as Unit[];
const warnings: Record<string, string> = {
  pass: 'Passing ends your actions for this generation.',
  maxtemp: 'The temperature is already at its maximum.',
  maxoxygen: 'Oxygen is already at its maximum.',
  'maxoxygen-reduce': 'Oxygen cannot decrease after it reaches the goal.',
  maxoceans: 'All ocean tiles are already on Mars.',
  decreaseOwnProduction: 'Only your production can be reduced.',
  removeOwnPlants: 'You will lose your own plants.',
  preludeFizzle: 'This Prelude will be discarded for 15 M€.',
  deckTooSmall: 'There are too few cards to complete this draw.',
  cannotAffordBoardOfDirectors: 'You need 12 M€ to act on a Prelude.',
  marsIsTerraformed: 'Mars is already terraformed.',
  noMatchingCards: 'No cards will receive this reward.',
  noEffect: 'This action has no effect.',
  selfTarget: 'You will target yourself.',
};

function Warnings({codes}: {codes?: string[]}) {
  return (
    codes?.map((code) => (
      <Text key={code} style={s.warning}>
        {warnings[code] ?? code}
      </Text>
    )) ?? null
  );
}

function Counter({
  resource,
  label,
  count,
  min,
  max,
  onChange,
}: {
  resource?: string;
  label: string;
  count: number;
  min: number;
  max: number;
  onChange: (n: number) => void;
}) {
  const item = resource ? resources[resource as Unit] : undefined;
  return (
    <View style={s.row}>
      {item && <GameIcon name={item.icon} color={item.color} size={18} />}
      <Text style={[s.body, s.grow]}>{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Decrease ${label}`}
        accessibilityValue={{text: `${count} selected`}}
        style={[s.counter, count <= min && s.locked]}
        disabled={count <= min}
        onPress={() => onChange(count - 1)}
      >
        <Ionicons name="remove" color="#fff" size={20} />
      </Pressable>
      <Text style={s.amount}>{count}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Increase ${label}`}
        accessibilityValue={{text: `${count} selected`}}
        style={[s.counter, count >= max && s.locked]}
        disabled={count >= max}
        onPress={() => onChange(count + 1)}
      >
        <Ionicons name="add" color="#fff" size={20} />
      </Pressable>
    </View>
  );
}

type Props = {
  view: PlayerView;
  prompt: Prompt;
  draft: Draft;
  onChange: (choice: Draft) => void;
  pinned?: boolean;
};

// Follow the selected branch without flattening an AND with multiple payments.
export function activeChoice(props: Props): Props {
  const {prompt, draft, onChange} = props;
  const index = draft.index;
  if (prompt.type !== 'or' || index === undefined || !prompt.options?.[index]) return props;
  return activeChoice({
    ...props,
    prompt: prompt.options[index],
    draft: child(draft, index),
    onChange: (next) => onChange(withChild(draft, index, next)),
  });
}

type PaymentProps = Props & {card?: Card};

export function CashSummary({view, prompt, draft, card}: Omit<PaymentProps, 'onChange'>) {
  const {payment, short, cost} = paymentFor(view, prompt, draft, card);
  const cash = payment.megacredits;
  const balance = view.thisPlayer.megacredits;
  const paid = cost - short - cash;
  return (
    <View style={{gap: 3}} accessibilityLiveRegion="polite">
      {paid > 0 && <Text style={s.link}>{paid} M€ from resources</Text>}
      <Text
        style={s.name}
        accessibilityLabel={`From your balance · ${cash} of ${balance} M€`}
        accessibilityValue={{text: `${balance - cash} M€ left`}}
      >
        Pay {cash} M€ · {balance - cash} M€ left
      </Text>
      {short < 0 && <Text style={s.warning}>You will overpay by {-short} M€.</Text>}
    </View>
  );
}

export function Payment({view, prompt, draft, onChange, card, pinned}: PaymentProps) {
  const {methods, payment, short, cost} = paymentFor(view, prompt, draft, card);
  return (
    <View style={s.card}>
      <Text style={s.name}>
        {card ? card.name.replace(/:SP$/, '') + ' · ' : ''}Pay {cost} M€
      </Text>
      {methods.map(({key, label, rate, max}) => (
        <Counter
          key={key}
          resource={key}
          label={`${label} · ${rate} M€ each · ${max} available`}
          count={payment[key]}
          min={0}
          max={short + payment.megacredits > 0 ? max : payment[key]}
          onChange={(n) => onChange({...draft, counts: {...draft.counts, [key]: n}})}
        />
      ))}
      {!pinned && <CashSummary view={view} prompt={prompt} draft={draft} card={card} />}
    </View>
  );
}

function optionLabel(option: Prompt, view: PlayerView) {
  if (option.title === 'Skip removing plants') return 'Skip removal';
  const title = messageText(option.title, view) || option.buttonLabel;
  return option.goal ? `${title} · ${option.goal.cost} M€` : title;
}

export default function PlayForm(props: Props) {
  const {prompt, view, draft, onChange} = props;
  const selected = draft.cards ?? [];
  const options = prompt.options ?? [];
  function subform(index: number) {
    return (
      <PlayForm
        view={view}
        prompt={options[index]}
        pinned={props.pinned && prompt.type === 'or'}
        draft={child(draft, index)}
        onChange={(next) => onChange(withChild(draft, index, next))}
      />
    );
  }
  function content() {
    switch (prompt.type) {
      case 'or': {
        const index = draft.index;
        if (index !== undefined && options[index])
          return (
            <>
              <Pressable
                accessibilityRole="button"
                testID="choice.change"
                style={[s.choice, s.selected]}
                onPress={() => onChange({...draft, index: undefined})}
              >
                <Text style={[s.grow, s.name]}>{optionLabel(options[index], view)}</Text>
                <Text style={s.link}>Change</Text>
              </Pressable>
              {!!options[index].loss && <Text style={s.link}>{lossPreview(options[index], view)}</Text>}
              {options[index].goal && <Text style={s.body}>{options[index].goal.description}</Text>}
              {subform(index)}
            </>
          );
        return options.map((option, index) => (
          <Pressable
            key={index}
            accessibilityRole="button"
            testID={`option.${index}`}
            accessibilityLabel={[optionLabel(option, view), option.goal?.description].filter(Boolean).join('. ')}
            accessibilityHint={lossPreview(option, view)}
            onPress={() => onChange({...draft, index})}
            style={({pressed}) => [s.choice, pressed && s.pressed]}
          >
            <View style={[s.grow, {gap: 4}]}>
              <Text style={s.name}>{optionLabel(option, view)}</Text>
              {!!option.loss && <Text style={option.loss.target === view.color ? s.warning : s.link}>
                {lossPreview(option, view)}
              </Text>}
              {option.goal && <Text style={s.body}>{option.goal.description}</Text>}
            </View>
            <Ionicons name="chevron-forward" size={20} color={c.mint} />
          </Pressable>
        ));
      }
      case 'and':
        return options.map((option, index) => (
          <View key={index} style={s.stack}>
            <Text style={s.name}>{messageText(option.title, view)}</Text>
            {subform(index)}
          </View>
        ));
      case 'card':
      case 'projectCard': {
        const max = prompt.max ?? 1;
        const project = prompt.type === 'projectCard';
        const cards = prompt.cards ?? [];
        const chosen = cards.find((c) => c.name === selected[0]);
        return (
          <>
            {prompt.title === 'Sell patents' && prompt.buttonLabel === 'Sell' && (
              <Text style={s.body}>Each discarded card earns 1 M€, regardless of its play cost.</Text>
            )}
            {prompt.purchaseCost !== undefined && max > 0 && (
              <Text style={s.body}>
                Keep cards for {prompt.purchaseCost} M€ each. Card prices show what you pay to play them later.
              </Text>
            )}
            {!project && max > 1 && (
              <Text style={s.link}>
                {selected.length} of {max} selected
                {selected.length === max && max < cards.length ? ' · Deselect one to change' : ''}
              </Text>
            )}
            {cards.map((card, index) => {
              const checked = selected.includes(card.name);
              const owner = prompt.showOwner
                ? view.players.find((p) => p.tableau.some((c) => c.name === card.name))
                : undefined;
              return (
                <View key={index} style={s.stack}>
                  <CardRow
                    card={card}
                    owner={
                      !prompt.showOwner ? undefined
                        : !owner ? 'Owner unknown'
                        : owner.color === view.color ? 'Your card'
                        : 'Owned by ' + owner.name
                    }
                    limit={!checked && max > 1 && selected.length >= max}
                    warnings={<Warnings codes={card.warnings} />}
                    selected={checked}
                    onPress={() => {
                      const cards = checked
                        ? selected.filter((name) => name !== card.name)
                        : max === 1
                          ? [card.name]
                          : selected.length < max
                            ? [...selected, card.name]
                            : selected;
                      onChange({cards});
                    }}
                  />
                  {project && checked && !props.pinned && <Payment {...props} card={chosen} />}
                </View>
              );
            })}
          </>
        );
      }
      case 'payment':
        return props.pinned ? null : <Payment {...props} />;
      case 'option':
        return null;
      case 'amount':
        return (
          <Counter
            min={prompt.min ?? 0}
            max={prompt.max ?? 0}
            count={amount(prompt, draft)}
            label={`Amount · ${prompt.min}–${prompt.max}`}
            onChange={(n) => onChange({amount: n})}
          />
        );
      case 'player':
      case 'resource':
        return (prompt.players ?? prompt.include ?? []).map((value) => (
          <Pressable
            key={value}
            accessibilityRole="radio"
            aria-checked={draft.value === value}
            onPress={() => onChange({value})}
            style={[s.choice, draft.value === value && s.selected]}
          >
            <Text style={[s.name, s.grow]}>
              {prompt.type === 'player'
                ? (view.players.find((p) => p.color === value)?.name ?? value) + (value === view.color ? ' (you)' : '')
                : (resources[value as Unit]?.label ?? value)}
            </Text>
            {draft.value === value && <Ionicons name="checkmark" size={20} color={c.mint} />}
          </Pressable>
        ));
      case 'resources':
      case 'productionToLose': {
        const total = Object.values(draft.counts ?? {}).reduce((a, b) => a + b, 0);
        return (
          <>
            <Text style={s.link}>
              {total} of {target(prompt)} selected
            </Text>
            {units.map((key) => {
              const count = draft.counts?.[key] ?? 0;
              const available = prompt.payProduction
                ? prompt.payProduction.units[key] + (key === 'megacredits' ? 5 : 0)
                : target(prompt);
              return (
                <Counter
                  key={key}
                  resource={key}
                  label={resources[key].label}
                  count={count}
                  min={0}
                  max={Math.min(target(prompt) - total + count, available)}
                  onChange={(n) => onChange({counts: {...draft.counts, [key]: n}})}
                />
              );
            })}
          </>
        );
      }
      case 'space':
        return (
          <PlayMap
            view={view}
            allowed={prompt.spaces}
            selected={draft.value}
            pinned={props.pinned}
            onPick={(value) => onChange({value})}
          />
        );
      default:
        return <Text style={s.warning}>This choice requires a newer version of the app.</Text>;
    }
  }
  return (
    <View style={s.stack}>
      {!!prompt.warning && <Text style={s.warning}>{messageText(prompt.warning, view)}</Text>}
      <Warnings codes={prompt.warnings} />
      {content()}
    </View>
  );
}

const s = StyleSheet.create({
  grow: {flex: 1},
  row: {flexDirection: 'row', alignItems: 'center', gap: 9},
  stack: {gap: 10},
  card: {
    gap: 8,
    backgroundColor: c.panel,
    borderRadius: 16,
    borderColor: c.line,
    borderWidth: 1,
    padding: 15,
  },
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: c.panel,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: c.line,
    padding: 15,
    minHeight: 56,
  },
  selected: {backgroundColor: c.selected, borderColor: c.mint},
  locked: {opacity: 0.5},
  pressed: {opacity: 0.72},
  name: type.strong,
  warning: {fontSize: 14, lineHeight: 20, color: c.warning},
  link: {fontSize: 15, fontWeight: '600', color: c.mint},
  body: type.body,
  counter: {
    width: layout.tap,
    height: layout.tap,
    backgroundColor: '#283f50',
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  amount: {
    fontVariant: ['tabular-nums'],
    fontSize: 18,
    color: 'white',
    fontWeight: '600',
    minWidth: 32,
    textAlign: 'center',
  },
});
