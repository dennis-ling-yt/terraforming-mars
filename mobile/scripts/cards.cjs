// Derive card text and faces from the upstream build's generated manifest.
const fs = require('node:fs');
const path = require('node:path');
const {face, lost, nameWidths} = require('./face.cjs');
const {checkArt} = require('./board-art.cjs');
const input = process.argv[2] || path.resolve(__dirname, '../../src/genfiles/cards.json');
const cards = JSON.parse(fs.readFileSync(input, 'utf8'));
function lines(node) {
  if (!node) return [];
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap(lines);
  if (node.rows) return lines(node.rows);
  if (node.text && (!node.type || node.type === 'text')) return [node.text];
  return [];
}
function requirements(req) {
  return req
    .map((r) => {
      if (r.text) return r.text;
      if (r.tag) {
        const count = r.count ?? 1;
        return count + ' ' + r.tag + (count === 1 ? ' tag' : ' tags');
      }
      if (r.production) return r.count + ' ' + r.production + ' production';
      if (r.plantsRemoved) return 'Plants removed';
      const key = Object.keys(r).find((k) => !['count', 'max', 'all', 'nextTo'].includes(k));
      if (!key) return '';
      const units = {temperature: '°C', oxygen: '%'};
      return (
        (r.max ? 'Max ' : 'Min ') + r[key] + (units[key] || '') + ' ' + key + (r.all ? ' in play' : '')
      );
    })
    .join(' · ');
}
const index = {};
for (const c of cards) {
  if (!['base', 'corpera', 'prelude', 'prelude2'].includes(c.module) || c.compatibility.length) continue;
  if (c.name === 'Beginner Corporation' || c.type.startsWith('standard_')) continue;
  const parts = [...lines(c.metadata.description), ...lines(c.metadata.renderData)];
  // Protected Habitats completes its sentence with icons instead of text.
  if (c.name === 'Protected Habitats') {
    const icons = c.metadata.renderData.rows[1].map((item) => item.resource ?? item.type);
    if (icons.join(',') !== 'plants,Animal,Microbe') throw Error('Check Protected Habitats resources.');
    parts.push('plants, animals, or microbes.');
  }
  if (typeof c.victoryPoints === 'number') parts.push(c.victoryPoints + ' VP');
  // Leaves out what only labels an icon, such as a printed "x". A line may also lack its period.
  const description = [...new Set(parts.map((s) => s.trim()))].filter((s) => !/^(-?x|[+]|[+]\/- 2|-3|next card|steal|Copy A)$/i.test(s)).join('\n')
    .replace(/([a-z])\n(?=Effect:|Action:|\d+ VP)/g, '$1. ').replaceAll('\n', ' ').trim();
  const printed = face(c);
  const difference = lost(c, printed);
  if (difference) throw Error(difference);
  checkArt(c.name, printed);
  index[c.name] = {
    type: c.type,
    description,
    tags: c.tags,
    requirements: requirements(c.requirements || []),
    cost: c.cost,
    startingMegaCredits: c.startingMegaCredits,
    cardCost: c.cardCost,
    resourceType: c.resourceType,
    hasAction: c.hasAction || undefined,
    face: printed,
    w: nameWidths(c.name),
  };
}
if (Object.keys(index).length !== 287)
  throw Error('Deck changed. Review game scope before regenerating.');
fs.writeFileSync(path.join(__dirname, '../src/card-data.json'), JSON.stringify(index, null, 2) + '\n');
console.log('Prepared', Object.keys(index).length, 'cards');
