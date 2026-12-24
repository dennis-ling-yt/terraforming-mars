const fs = require('node:fs');
const path = require('node:path');

const drawn = 'drawn in code';
const png = (name, source, size = 22) => ({file: name + '.png', sources: [source + '.png'], size});
const art = {
  megacredits: png('megacredits', 'resources/megacredit', 24),
  steel: png('steel', 'resources/steel'),
  titanium: png('titanium', 'resources/titanium'),
  plants: png('plants', 'resources/plant'),
  energy: png('energy', 'resources/power'),
  heat: png('heat', 'resources/heat'),
  cards: {...png('cards', 'resources/card'), edge: true},
  tr: png('tr', 'resources/tr', 24),
  wild: png('wild', 'resources/wild', 24),
  one: png('one', 'resources/one'),
  empty_tag: png('empty-tag', 'tags/empty'),
  oceans: png('oceans', 'tiles/ocean'),
  city: png('city', 'tiles/city'),
  greenery: png('greenery', 'tiles/greenery_no_O2'),
  'greenery^oxygen': png('greenery-oxygen', 'tiles/greenery'),
  temperature: png('temperature', 'global-parameters/temperature'),
  oxygen: png('oxygen', 'global-parameters/oxygen'),
  venus: png('venus', 'global-parameters/venus'),
  '+': png('plus', 'misc/plus', 10),
  '-': png('minus', 'misc/minus', 10),
  ':': png('colon', 'misc/colon', 22),
  '->': png('arrow', 'misc/arrow', 20),
  '*': png('star', 'misc/asterisc', 10),
  'production box': png('production', 'misc/production', 120),
  mars: {file: 'mars.png', sources: ['board/mars-without-venus.png'], width: 620, height: 600},
  backdrop: {file: 'stars.png', sources: ['stars.jpg'], width: 444, height: 794},
  font: {file: 'Prototype.ttf', sources: ['Prototype.ttf']},
  no_tags: drawn,
  'badge:no_tags': drawn,
  'badge:req': drawn,
  '(': drawn,
  ')': drawn,
  '/': drawn,
  '=': drawn,
  OR: drawn,
};
for (const name of ['animal', 'microbe', 'science', 'fighter', 'floater', 'asteroid', 'director']) {
  art['res-' + name] = png('res-' + name, 'resources/' + name);
}
for (const name of [
  'science', 'plant', 'microbe', 'animal', 'space', 'building', 'jovian', 'power', 'city', 'earth', 'wild', 'event', 'venus',
]) {
  art['tag-' + name] = png('tag-' + name, 'tags/' + name);
}
for (const name of ['plant', 'microbe', 'space']) art['badge:' + name] = art['tag-' + name];
for (const name of [
  'commercial_district', 'ecological_zone', 'industrial_center', 'lava_flows', 'mining_area',
  'mohole_area', 'natural_preserve', 'nuclear_zone', 'restricted_area',
]) {
  const key = 'tile-' + name.replaceAll('_', '-');
  art[key] = {file: key + '.png', sources: ['tiles/special.png', 'tiles/special_tile_icons/' + name + '.png'], size: 22};
}
art['tile-capital'] = art.city;
art['tile-mining-rights'] = art['tile-mining-area'];

function checkArt(name, face) {
  function use(key) {
    if (!Object.hasOwn(art, key)) throw Error(name + ': unknown icon ' + key);
  }
  function visit(node) {
    if (!node || typeof node !== 'object') return;
    if ('i' in node) use(node.i);
    if (node.tag) use(node.i === 'greenery' && node.tag === 'oxygen' ? 'greenery^oxygen' : 'badge:' + node.tag);
    if (node.s) use(node.s);
    if (node.d) use(node.d);
    if (node.or) use('OR');
    if (node.star) use('*');
    if (node.box || node.prod) use('production box');
    Object.values(node).forEach(visit);
  }
  visit(face);
}

module.exports = {art, checkArt};

if (require.main === module) {
  const {Resvg} = require('@resvg/resvg-js');
  const assets = path.join(__dirname, '../../assets');
  const output = path.join(__dirname, '../src/art/board');
  fs.mkdirSync(output, {recursive: true});

  const image = (bytes, x, y, w, h, type = 'png') =>
    `<image href="data:image/${type};base64,${bytes.toString('base64')}" x="${x}" y="${y}" width="${w}" height="${h}"/>`;
  function draw(width, height, layers) {
    return new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${layers}</svg>`).render().asPng();
  }

  // Resvg skips pixels when it shrinks an image to less than half, which leaves dotted edges.
  function halve(png, target) {
    const w = png.readUInt32BE(16);
    const h = png.readUInt32BE(20);
    if (w <= 2 * target) return png;
    const width = Math.ceil(w / 2);
    const height = Math.ceil(h / 2);
    return halve(draw(width, height, image(png, 0, 0, width, height)), target);
  }

  function render({sources, size, edge}) {
    const [base, symbol] = sources.map((file) => fs.readFileSync(path.join(assets, file)));
    const w = base.readUInt32BE(16);
    const h = base.readUInt32BE(20);
    const scale = 3 * size / Math.max(w, h);
    const width = Math.round(w * scale);
    const height = Math.round(h * scale);
    let layers = image(halve(base, width), 0, 0, width, height);
    if (symbol) {
      const side = height * 5 / 9;
      layers += image(halve(symbol, side), (width - side) / 2, (height - side) / 2, side, side);
    }
    if (edge) {
      layers += `<rect x="1.5" y="1.5" width="${width - 3}" height="${height - 3}" rx="4" fill="none" stroke="#c8cbd0" stroke-width="3"/>`;
    }
    return draw(width, height, layers);
  }

  const files = new Set();
  const lines = ['// Generated by scripts/board-art.cjs.', 'export const boardArt: Record<string, number> = {'];
  for (const [key, entry] of Object.entries(art)) {
    if (entry === drawn) continue;
    const {file, size, width, height} = entry;
    if (!files.has(file)) {
      const target = path.join(output, file);
      if (size) fs.writeFileSync(target, render(entry));
      else if (width && entry.sources[0].endsWith('.jpg')) fs.writeFileSync(target, draw(width, height, image(fs.readFileSync(path.join(assets, entry.sources[0])), 0, 0, width, height, 'jpeg')));
      else fs.copyFileSync(path.join(assets, entry.sources[0]), target);
      files.add(file);
    }
    lines.push('  ' + JSON.stringify(key) + ': require("./art/board/' + file + '"),');
  }
  fs.writeFileSync(path.join(__dirname, '../src/boardArt.ts'), lines.join('\n') + '\n};\n');
  console.log('Prepared', files.size, 'board assets');
}
