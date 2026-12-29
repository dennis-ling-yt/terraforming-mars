import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {test} from 'node:test';
import {actionRules} from '../src/actionRules.ts';
import {actionEffects} from '../src/effects-actions.ts';
import {automatedEffects} from '../src/effects-automated.ts';
import {openingEffects} from '../src/effects-opening.ts';
import {cardEffect, standardDescriptions} from '../src/effects.ts';

const load = createRequire(import.meta.url);
const cards: Record<string, {type: string; description: string}> = load('../src/card-data.json');
const names = [...Object.keys(cards), ...Object.keys(standardDescriptions)];

// These exact strings went through the Build 6 copy and mobile layout review.
// Any edit to one of them, including a shorter one, needs a fresh review.
const reviewed = new Map([
  ['CrediCor', 'Get 4 M€ back on cards or standard projects with a base cost of 20 M€ or more'],
  ['Mining Guild', 'Place on steel or titanium to raise steel production by 1'],
  ['ThorGate', 'Power cards and the Power Plant project cost 3 M€ less'],
  ['Tharsis Republic', 'Each new city on Mars raises M€ production by 1'],
  ['Aquifer Turbines', 'Pay 3 M€ · Place 1 ocean · +2 energy production'],
  ['Eccentric Sponsor', 'Play a card from your hand for 25 M€ less'],
  ['Board of Directors', 'Draw a Prelude · Discard it or spend 12 M€ and 1 Director to play it'],
  ['Preservation Program', '+5 TR · Skip the first TR you gain each action phase'],
  ['Hired Raiders', 'Steal up to 2 steel or 3 M€'],
  ['Ants', 'Take 1 microbe · 1 VP per 2 microbes here'],
  ['Ironworks', '4 energy → +1% O₂, 1 steel'],
  ['Large Convoy', '1 ocean · Draw 2 cards · 5 plants or 4 animals on another card · 2 VP'],
  ['Virus', 'Remove up to 2 animals or 5 plants'],
  ['Earth Catapult', 'Cards cost 2 M€ less · 2 VP'],
  ['Space Elevator', '+1 titanium production · Sell 1 steel for 5 M€ · 2 VP'],
  ['Asteroid', '+2°C · Gain 2 titanium · Remove up to 3 plants'],
  ['Protected Habitats', 'Shield plants, animals, microbes'],
  ['Advanced Alloys', 'Steel and titanium worth +1 M€'],
  ['Algae', '+2 plant production · 1 plant'],
  ['Artificial Photosynthesis', '+1 plant production or +2 energy production'],
  ['Beam From A Thorium Asteroid', '+3 heat production · +3 energy production · 1 VP'],
  ['Capital', 'Place a city · 1 VP per adjacent ocean'],
  ['Worms', '+1 plant production per 2 microbe tags'],
  ['Strip Mine', 'Production −2 energy, +2 steel, +1 titanium · +2% oxygen'],
  ['Hackers', '−1 energy production · Transfer 2 M€ production to yourself · −1 VP'],
  ['Lava Tube Settlement', 'Place a city on volcanic land'],

  // Approved cost and gain patterns, rendered at both 320 and 393 points.
  ['Aerobraked Ammonia Asteroid', 'Production +3 heat, +1 plant · Add 2 microbes to another card'],
  ['Asteroid Mining Consortium', 'Transfer 1 titanium prod. to yourself · 1 VP'],
  ['Big Asteroid', '+4°C · Gain 4 titanium · Remove up to 4 plants'],
  ['Biofuels', 'Production +1 energy, +1 plant · Gain 2 plants'],
  ['Biomass Combustors', 'Reduce any plant prod. by 1 · +2 energy prod. · −1 VP'],
  ['Black Polar Dust', 'Production −2 M€, +3 heat · Place 1 ocean'],
  ['Building Industries', '−1 energy prod. · +2 steel prod.'],
  ['Carbonate Processing', '−1 energy prod. · +3 heat prod.'],
  ['Cloud Seeding', 'Reduce any heat prod. by 1 · Your production −1 M€, +2 plants'],
  ['Comet', '+2°C · Place 1 ocean · Remove up to 3 plants'],
  ['Corporate Stronghold', 'Production −1 energy, +3 M€ · Place a city · −2 VP'],
  ['Cupola City', 'Production −1 energy, +3 M€ · Place a city'],
  ['Deimos Down', '+6°C · Gain 4 steel · Remove up to 8 plants'],
  ['Domed Crater', 'Production −1 energy, +3 M€ · Gain 3 plants · Place a city · 1 VP'],
  ['Energy Tapping', 'Transfer 1 energy prod. to yourself · −1 VP'],
  ['Eos Chasma National Park', '+2 M€ prod. · Gain 3 plants · Add 1 animal to any animal card · 1 VP'],
  ['Farming', '+2 plants prod. · +2 M€ prod. · Gain 2 plants · 2 VP'],
  ['Food Factory', '−1 plant prod. · +4 M€ prod. · 1 VP'],
  ['Fuel Factory', 'Production −1 energy, +1 titanium, +1 M€'],
  ['Fueled Generators', 'Production −1 M€, +1 energy'],
  ['GHG Factories', '−1 energy prod. · +4 heat prod.'],
  ['Giant Ice Asteroid', '+4°C · Place 2 oceans · Remove up to 6 plants'],
  ['Great Escarpment Consortium', 'Transfer 1 steel prod. to yourself'],
  ['Heat Trappers', 'Reduce any heat prod. by 2 · +1 energy prod. · −1 VP'],
  ['Imported Hydrogen', 'Place 1 ocean · Gain 3 plants or add 3 microbes or 2 animals to an eligible card'],
  ['Imported Nitrogen', '+1 TR · Gain 4 plants · Add 3 microbes and 2 animals to other cards'],
  ['Industrial Microbes', 'Production +1 energy, +1 steel'],
  ['Kelp Farming', 'Production +3 plants, +2 M€ · Gain 2 plants · 1 VP'],
  ['Lightning Harvest', 'Production +1 energy, +1 M€ · 1 VP'],
  ['Lunar Beam', 'Production −2 M€, +2 heat, +2 energy'],
  ['Magnetic Field Dome', 'Production −2 energy, +1 plant · +1 TR'],
  ['Magnetic Field Generators', 'Production −4 energy, +2 plants · +3 TR'],
  ['Martian Industries', 'Production +1 energy, +1 steel · Gain 6 M€'],
  ['Medical Lab', '+1 M€ prod. per 2 of your building tags · 1 VP'],
  ['Metals Company', 'Production +1 M€, +1 steel, +1 titanium'],
  ['Methane From Titan', 'Production +2 heat, +2 plants · 2 VP'],
  ['Mining Expedition', '+1% O₂ · Gain 2 steel · Remove up to 2 plants'],
  ['Mohole Excavation', 'Production +1 steel, +2 heat · Gain 2 heat'],
  ['Nitrogen Shipment', '+1 plant prod. · +1 TR · Gain 5 M€'],
  ['Noctis City', 'Production −1 energy, +3 M€ · Place Noctis City'],
  ['Nuclear Power', 'Production −2 M€, +3 energy'],
  ['Open City', 'Production −1 energy, +4 M€ · Gain 2 plants · Place a city · 1 VP'],
  ['Peroxide Power', 'Production −1 M€, +2 energy'],
  ['Power Supply Consortium', 'Transfer 1 energy prod. to yourself'],
  ['Saturn Systems', '+1 M€ prod. whenever anyone plays a Jovian tag'],
  ['Small Animals', 'Reduce any plant prod. by 1 · Action +1 animal here · 1 VP per 2 animals here'],
  ['Society Support', 'Production −1 M€, +1 plant, +1 energy, +1 heat'],
  ['Soil Factory', '−1 energy prod. · +1 plant prod. · 1 VP'],
  ['Trees', '+3 plant production · Gain 1 plant · 1 VP'],
  ['Tropical Resort', '−2 heat prod. · +3 M€ prod. · 2 VP'],
  ['Tundra Farming', 'Production +1 plant, +2 M€ · Gain 1 plant · 2 VP'],
  ['Underground City', 'Production −2 energy, +2 steel · Place a city'],
  ['Urbanized Area', 'Production −1 energy, +2 M€ · Place a city next to 2+ cities'],
  ['Vitor', 'Fund an award for free · Gain 3 M€ per positive VP card you play'],
  ['Zeppelins', '+1 M€ prod. per city on Mars · 1 VP'],

  ['Ecological Zone', 'Place next to any greenery · +1 animal per plant/animal tag'],
  ['Ganymede Colony', 'City on its reserved space · 1 VP per Jovian tag'],
  ['Phobos Space Haven', 'City on its reserved space · +1 titanium prod. · 3 VP'],
  ['Mining Rights', 'Place on steel or titanium · +1 production of that resource'],
  ['Mining Area', 'Place on steel or titanium next to your tile · +1 production of that resource'],
  ['Mohole Area', '+4 heat production · Place on an ocean space'],
  ['Natural Preserve', '+1 M€ production · Place next to no other tile · 1 VP'],
  ['Research Outpost', 'City next to no other tile · 1 M€ off cards'],
  ['Industrial Center', 'Place next to a city · 7 M€ for +1 steel production'],
  ['Extreme-Cold Fungus', 'Gain 1 plant or add 2 microbes to another card'],
  ['Flooding', 'Place 1 ocean · Remove up to 4 M€ from the owner of an adjacent tile · −1 VP'],
  ['Local Heat Trapping', '5 heat → 4 plants or 2 animals on another card'],
  ['Search For Life', 'Pay 1 M€ to reveal the top card · A microbe tag adds 1 science here'],
  ['Viral Enhancers', 'Bio tag → 1 plant or 1 resource on that card'],
  ['Sagitta Frontier Services', 'Gain 4 M€ per card with no tags, 1 M€ with exactly 1 tag · An event counts as a tag, wild does not'],
  ['EcoTec', 'Bio tag → 1 plant or 1 microbe on any card'],
  ['Spire', 'Draw 4 cards, then discard 3 · A card with 2+ tags adds 1 science here · An event counts as a tag'],
  ['Applied Science', '1 science here → 1 standard resource or 1 resource on a card that holds one'],
  ['Floating Trade Hub', 'Add 2 floaters to any card or trade floaters here for resources'],
  ['Main Belt Asteroids', 'Add 1 asteroid to any card · +1 titanium per asteroid added here'],
  ['Recession', 'Gain 10 M€ · Each rival loses 5 M€ and 1 M€ production'],
  ['World Government Advisor', '+2 TR · Draw 1 card · Action raises 1 global parameter without TR or bonuses'],
]);

test('the reviewed Build 6 card cues retain the exact selected wording', () => {
  assert.equal(reviewed.size, 103);
  for (const [name, value] of reviewed) assert.equal(cardEffect(name), value, name);
});

test('recurring actions preserve the reviewed language and exclude unrelated one-time gains', () => {
  for (const name of ['Ironworks', 'Board of Directors']) {
    assert.equal(actionRules(name)?.action, reviewed.get(name));
  }
  const ants = actionRules('Ants');
  assert.equal([ants?.action, ants?.points].join(' · '), reviewed.get('Ants'));
  const elevator = actionRules('Space Elevator');
  assert.equal([elevator?.onPlay, elevator?.action, elevator?.points].join(' · '), reviewed.get('Space Elevator'));
});

test('every card and standard project has one short effect in its own category', () => {
  for (const [effects, types] of [
    [openingEffects, ['prelude', 'corporation']],
    [actionEffects, ['event', 'active']],
    [automatedEffects, ['automated']],
  ] as const) {
    const expected = Object.keys(cards).filter((name) => types.some((t) => t === cards[name].type));
    assert.deepEqual(Object.keys(effects).sort(), expected.sort());
  }
  assert.deepEqual(Object.keys(standardDescriptions).sort(), names.filter((n) => !cards[n]).sort());
  assert.equal(names.length, 293);
  for (const name of names) {
    const effect = cardEffect(name);
    assert.ok(effect && effect.trim() === effect, name);
    assert.doesNotMatch(effect, /[\r\n…]|\.\.\./, name);
    if ((reviewed.get(name)?.length ?? 0) > 34) assert.equal(effect, reviewed.get(name), name);
    else assert.ok(effect.length <= 34, name + ' needs a shorter summary or a layout review');
  }
});

test('similar names preserve card identity and distinguish production from stock', () => {
  assert.equal(cardEffect('Asteroid:SP'), 'Raise temperature 1 step');
  assert.equal(cardEffect('Asteroid'), '+2°C · Gain 2 titanium · Remove up to 3 plants');
  assert.equal(cardEffect('Mine'), '+1 steel production');
  assert.equal(cardEffect('Mineral Deposit'), 'Gain 5 steel');
  assert.equal(cardEffect('Donation'), 'Gain 21 M€');
  assert.equal(cardEffect('Helion'), 'Spend heat as M€');
  assert.equal(cardEffect('Lava Flows'), '+4°C · Lava tile on volcanic land');
  assert.equal(cardEffect('Suitable Infrastructure'), '2 M€ per action raising production');
  assert.equal(cardEffect('Unknown'), undefined);
  assert.equal(cardEffect('constructor'), undefined);
});

test('the Protected Habitats effect and detail both include its three resource icons', () => {
  for (const resource of ['plants', 'animals', 'microbes']) {
    assert.ok(cardEffect('Protected Habitats')?.includes(resource));
    assert.ok(cards['Protected Habitats'].description.includes(resource));
  }
});

// The texts are corrected by hand after `npm run cards`, which still writes these labels.
test('no card text keeps the label of an icon or runs two sentences together', () => {
  for (const [name, {description}] of Object.entries(cards)) {
    assert.doesNotMatch(description, /(?:^|[.:] )(?:-?x|[+]|[+]\/- 2|-3|next card|steal|Copy A)(?= (?:Effect|Action|-?\d+ VP)|$)|-X [+]|[+]\/- 2 |[a-z] (?:Effect:|Action:|\d+ VP)/i, name + ': ' + description);
  }
});
