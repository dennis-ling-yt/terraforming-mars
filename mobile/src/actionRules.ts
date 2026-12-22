// Short summaries for cards with a recurring action. Keep printed rules available.
// Never split a translated rules sentence to infer timing or costs.
type ActionRules = {action: string; onPlay?: string; ongoing?: string; points?: string};
const animal = 'Add 1 animal here';
const anyPlant = 'Reduce any plant production by 1';
const top = 'Look at the top card and buy or discard it';
const rules: Record<string, ActionRules> = {
  Ants: {action: 'Take 1 microbe', points: '1 VP per 2 microbes here'},
  'Aquifer Pumping': {action: 'Pay 8 M€ to place an ocean. You can use steel.'},
  Birds: {action: animal, onPlay: 'Reduce any plant production by 2', points: '1 VP per animal here'},
  'Equatorial Magnetizer': {action: 'Reduce energy production by 1 to gain 1 TR'},
  'Extreme-Cold Fungus': {action: 'Gain 1 plant or add 2 microbes to another card'},
  Fish: {action: animal, onPlay: anyPlant, points: '1 VP per animal here'},
  'GHG Producing Bacteria': {action: 'Add 1 microbe here or spend 2 here to raise temperature 2°C'},
  Ironworks: {action: '4 energy → +1% O₂, 1 steel'},
  Livestock: {action: animal, onPlay: '−1 plant production and +2 M€ production', points: '1 VP per animal here'},
  'Martian Rails': {action: 'Spend 1 energy for 1 M€ per city on Mars'},
  'Nitrite Reducing Bacteria': {action: 'Add 1 microbe here or spend 3 here for 1 TR', onPlay: 'Add 3 microbes here'},
  'Ore Processor': {action: 'Spend 4 energy for 1 titanium and +1% oxygen'},
  Predators: {action: 'Move 1 animal from any card to this one', points: '1 VP per animal here'},
  'Regolith Eaters': {action: 'Add 1 microbe here or spend 2 here for +1% oxygen'},
  'Search For Life': {
    action: 'Pay 1 M€ to reveal the top card. Add 1 science here if it has a microbe tag.',
    points: '3 VP if this card has any science',
  },
  'Small Animals': {action: animal, onPlay: anyPlant, points: '1 VP per 2 animals here'},
  'Space Mirrors': {action: 'Pay 7 M€ for +1 energy production'},
  Steelworks: {action: 'Spend 4 energy for 2 steel and +1% oxygen'},
  'Symbiotic Fungus': {action: 'Add 1 microbe to another card'},
  'Underground Detonations': {action: 'Pay 10 M€ for +2 heat production'},
  'Water Import From Europa': {action: 'Pay 12 M€ to place an ocean. You can use titanium.', points: '1 VP per Jovian tag you have'},
  'Water Splitting Plant': {action: 'Spend 3 energy for +1% oxygen'},
  'United Nations Mars Initiative': {action: 'If you raised your TR this generation, pay 3 M€ to gain 1 TR'},
  'AI Central': {action: 'Draw 2 cards', onPlay: '−1 energy production', points: '1 VP'},
  'Business Network': {action: top, onPlay: '−1 M€ production'},
  'Caretaker Contract': {action: 'Spend 8 heat for 1 TR'},
  'Development Center': {action: 'Spend 1 energy to draw 1 card'},
  'Electro Catapult': {action: 'Sell 1 plant or 1 steel for 7 M€', onPlay: '−1 energy production', points: '1 VP'},
  'Industrial Center': {action: 'Pay 7 M€ for +1 steel production', onPlay: 'Place this tile next to a city'},
  "Inventors' Guild": {action: top},
  'Physics Complex': {action: 'Spend 6 energy to add 1 science here', points: '2 VP per science here'},
  'Power Infrastructure': {action: 'Sell any amount of energy for 1 M€ each'},
  'Restricted Area': {action: 'Pay 2 M€ to draw 1 card', onPlay: 'Place this tile'},
  'Security Fleet': {action: 'Spend 1 titanium to add 1 fighter here', points: '1 VP per fighter here'},
  'Space Elevator': {action: 'Sell 1 steel for 5 M€', onPlay: '+1 titanium production', points: '2 VP'},
  Tardigrades: {action: 'Add 1 microbe here', points: '1 VP per 4 microbes here'},
  Psychrophiles: {action: 'Add 1 microbe here', ongoing: 'Each microbe here can pay 2 M€ toward a plant card'},
  'Robinson Industries': {action: 'Pay 4 M€ to raise one of your lowest productions by 1'},
  'Palladin Shipping': {action: 'Spend 2 titanium to raise temperature 2°C', onPlay: 'Gain 5 titanium', ongoing: 'Gain 1 titanium per space event you play'},
  'Applied Science': {action: 'Spend 1 science here to gain 1 standard resource or add 1 resource to a card with a resource', onPlay: 'Add 6 science here'},
  'Board of Directors': {action: 'Draw a Prelude · Discard it or spend 12 M€ and 1 Director to play it', onPlay: 'Add 4 Directors here'},
  'Floating Trade Hub': {action: 'Add 2 floaters to any card or trade floaters here for the same amount of one standard resource'},
  'Focused Organization': {
    action: 'Discard 1 card and spend 1 standard resource to draw 1 card and gain 1 standard resource',
    onPlay: 'Draw 1 card and gain 1 standard resource',
  },
  'Main Belt Asteroids': {action: 'Add 1 asteroid to any card', onPlay: 'Lose 5 M€', ongoing: 'Gain 1 titanium per asteroid added here', points: '1 VP per 2 asteroids here'},
  'World Government Advisor': {action: 'Raise 1 global parameter without TR or other bonuses', onPlay: 'Gain 2 TR and draw 1 card'},
};

export function actionRules(name: string): ActionRules | undefined {
  return Object.hasOwn(rules, name) ? rules[name] : undefined;
}
