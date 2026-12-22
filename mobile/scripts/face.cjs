const fs = require('node:fs');
const path = require('node:path');

const TILES = {3: 'tile-capital', 4: 'tile-commercial-district', 5: 'tile-ecological-zone', 6: 'tile-industrial-center',
  7: 'tile-lava-flows', 8: 'tile-mining-area', 9: 'tile-mining-rights', 10: 'tile-mohole-area', 11: 'tile-natural-preserve',
  12: 'tile-nuclear-zone', 13: 'tile-restricted-area'};
const WORDS = {vp: 'VP', prelude: 'Prelude', award: 'Award', ignore_global_requirements: 'Ignore global requirements'};
const SPACE = new Set(['nbsp', ' ', 'vspace']);
const SYMBOLS = new Set(['+', '-', ':', '->', '/', 'OR', '*', '=', '(', ')']);

// These cards spread one effect over several rows, combine effects or print signs as text.
const OVERRIDES = {
  'Viral Enhancers': {fx: [{
    c: [{i: 'tag-plant'}, {s: '/'}, {i: 'tag-microbe'}, {s: '/'}, {i: 'tag-animal'}], d: ':',
    r: [{i: 'plants'}, {s: '/'}, {i: 'res-microbe'}, {s: '*'}, {s: '/'}, {i: 'res-animal'}, {s: '*'}]}]},
  'Olympus Conference': {fx: [{
    c: [{i: 'tag-science'}], d: ':',
    r: [{i: 'res-science'}, {s: 'OR'}, {s: '-'}, {i: 'res-science'}, {s: '+'}, {i: 'cards'}]}]},
  'Tharsis Republic': {
    fx: [
      {c: [{i: 'city', any: true}, {s: '*'}], d: ':', r: [{box: {m: [], p: [[{i: 'megacredits', n: 1}]]}}]},
      {c: [{i: 'city'}], d: ':', r: [{i: 'megacredits', n: 3}]}],
    out: [[{i: 'megacredits', n: 40}, {i: 'city'}]]},
  'Insulation': {prod: {m: [[{t: 'X'}, {i: 'heat'}]], p: [[{i: 'megacredits', x: 'x'}]]}},
};

const isSpace = (n) => n === null || n === undefined || typeof n === 'string' || (n.is === 'symbol' && SPACE.has(n.type));

function keptText(n) {
  return n.isPlate || n.size === 'M' || (n.size === 'S' && !n.inParens && n.text.trim().length <= 30);
}

function atom(n, card) {
  if (n.is === 'symbol') {
    if (!SYMBOLS.has(n.type)) throw Error(card + ': unknown symbol ' + n.type);
    return {s: n.type};
  }
  if (n.is === 'tile') {
    if (!TILES[n.tile]) throw Error(card + ': unknown tile ' + n.tile);
    return {i: TILES[n.tile]};
  }
  if (n.is === 'production-box') return {box: production(n.rows, card)};
  if (n.is !== 'item') throw Error(card + ': unknown node ' + n.is);
  if (n.type === 'text' || n.type === 'plate') return {t: n.text.trim()};
  if (WORDS[n.type]) return {t: WORDS[n.type]};
  const o = {i: n.type === 'resource' ? 'res-' + n.resource.toLowerCase() : n.type === 'tag' ? 'tag-' + n.tag : n.type};
  if (n.amount !== undefined && (n.amount !== 1 || n.type === 'megacredits')) o.n = n.amount;
  if (n.anyPlayer) o.any = true;
  if (n.secondaryTag) o.tag = n.secondaryTag;
  if (n.innerText) {
    o.x = n.innerText;
    delete o.n;
  }
  if (n.cancelled) o.no = true;
  return o;
}

const keep = (n) => !isSpace(n) && !(n.is === 'item' && (n.type === 'text' || n.type === 'plate') && !keptText(n));
const atoms = (row, card) => row.filter(keep).map((n) => atom(n, card));

function production(rows, card) {
  const m = [], p = [];
  for (const row of rows) {
    const loss = [], gain = [];
    let side = gain;
    for (const a of atoms(row, card)) {
      if (a.t !== undefined) throw Error(card + ': text inside a production box');
      if (a.s === '-') side = loss;
      else if (a.s === '+') side = gain;
      else if (a.i && a.n < 0) loss.push({...a, n: -a.n});
      else side.push(a);
    }
    if (loss.length) m.push(loss);
    if (gain.length) p.push(gain);
  }
  return {m, p};
}

function effect(node, card) {
  if (node.rows.length !== 3) throw Error(card + ': effect with ' + node.rows.length + ' rows');
  const [cause, delimiter, result] = node.rows;
  const d = atoms(delimiter, card).map((a) => a.s).join('') || ':';
  if (d !== '->' && d !== ':') throw Error(card + ': unknown delimiter ' + d);
  return {c: atoms(cause, card), d, r: atoms(result, card)};
}

function requirements(list, card) {
  return list.map((r) => {
    if (r.tag) return {i: 'tag-' + r.tag, n: r.count ?? 1};
    if (r.production) return {i: r.production, n: r.count, prod: true};
    const key = ['oxygen', 'temperature', 'oceans', 'greeneries', 'cities'].find((k) => r[k] !== undefined);
    if (!key) throw Error(card + ': unknown requirement ' + JSON.stringify(r));
    return {i: {greeneries: 'greenery', cities: 'city'}[key] ?? key, n: r.count, ...(r.max && {max: true}), ...(r.all && {any: true})};
  });
}

function points(v, card) {
  if (v === undefined || typeof v === 'number') return v;
  if (!v.item) throw Error(card + ': victory points without an item');

  // Capital's points item has amount -1 but represents one ocean.
  const item = atom({...v.item, amount: undefined}, card);
  return {points: v.points, per: v.target, item, ...(v.asterisk && {star: true}), ...(v.targetOneOrMore && {once: true})};
}

function body(card) {
  const name = card.name;
  const fx = [], out = [];
  let prod;
  for (const row of card.metadata.renderData?.rows ?? []) {
    const rest = [];
    const nodes = row.filter((n) => !isSpace(n));
    for (let index = 0; index < nodes.length; index++) {
      const n = nodes[index];
      if (n.is === 'effect') fx.push(effect(n, name));
      else if (String(n.is).startsWith('corp-box')) {
        for (const e of n.rows.flat().filter(keep)) {
          if (e.is !== 'effect') throw Error(name + ': ' + (e.type ?? e.is) + ' in a corporation box outside an effect');
          fx.push(effect(e, name));
        }
      } else if (n.is === 'production-box') {
        if (prod) throw Error(name + ': two production boxes');
        prod = production(n.rows, name);
        const next = nodes[index + 1];
        if (next?.is === 'symbol' && next.type === '*') {
          prod.star = true;
          index++;
        }
      } else rest.push(n);
    }
    const line = atoms(rest, name);
    const k = line.findIndex((a) => a.s === '->' || a.s === ':');
    if (k < 0) {
      if (line.length) out.push(line);
      continue;
    }
    const r = line.slice(k + 1);
    const or = r.at(-1)?.s === 'OR';
    if (or) r.pop();
    fx.push({c: line.slice(0, k), d: line[k].s, r, ...(or && {or: true})});
  }
  return {fx: fx.filter((e) => e.c.length || e.r.length), prod, out};
}

function face(card) {
  const built = OVERRIDES[card.name] ?? body(card);
  const result = {};
  const req = requirements(card.requirements ?? [], card.name);
  if (req.length) result.req = req;
  if (built.fx?.length) result.fx = built.fx;
  if (built.prod && (built.prod.m.length || built.prod.p.length)) result.prod = built.prod;
  if (built.out?.length) result.out = built.out;
  const vp = points(card.metadata.victoryPoints, card.name);
  if (vp !== undefined) result.vp = vp;
  return result;
}

// Read the printed rows independently so a lost sign, row break or badge fails generation.
const mark = (i, n, anyPlayer, tag, x, no) =>
  [i, x !== undefined ? '=' + x : n ?? 1, anyPlayer ? 'any' : '', tag ?? '', no ? 'no' : ''].join('|');

// Repeats the rule in `keptText`, so a word that rule drops by mistake is still reported as lost.
const blank = (n) => isSpace(n) || (n.is === 'item' && (n.type === 'text' || n.type === 'plate') &&
  !n.isPlate && n.size !== 'M' && (n.size !== 'S' || !!n.inParens || n.text.trim().length > 30));

function printedBox(node) {
  const m = [], p = [];
  for (const row of node.rows) {
    const loss = [], gain = [];
    let minus = false;
    for (const n of row.filter((x) => !blank(x))) {
      if (n.is === 'symbol' && (n.type === '-' || n.type === '+')) {
        minus = n.type === '-';
        continue;
      }
      const negative = n.is === 'item' && n.amount < 0;
      (minus || negative ? loss : gain).push(printedPiece(negative ? {...n, amount: -n.amount} : n));
    }
    if (loss.length) m.push(loss.join(' '));
    if (gain.length) p.push(gain.join(' '));
  }
  return 'box{' + m.join(' / ') + ' ; ' + p.join(' / ') + '}';
}

function printedPiece(n) {
  if (n.is === 'symbol') return n.type;
  if (n.is === 'tile') return mark(TILES[n.tile]);
  if (n.is === 'production-box') return printedBox(n);
  if (n.type === 'text' || n.type === 'plate') return '“' + n.text.trim() + '”';
  if (WORDS[n.type]) return '“' + WORDS[n.type] + '”';
  const i = n.type === 'resource' ? 'res-' + n.resource.toLowerCase() : n.type === 'tag' ? 'tag-' + n.tag : n.type;
  return mark(i, n.amount, n.anyPlayer, n.secondaryTag, n.innerText, n.cancelled);
}

const printedRow = (row) => row.filter((n) => !blank(n)).map(printedPiece);

function printedBody(card) {
  const fx = [], out = [];
  let prod;
  const effect = (e) => {
    const c = printedRow(e.rows[0]), r = printedRow(e.rows[2]);
    if (c.length || r.length) fx.push([...c, printedRow(e.rows[1]).join('') || ':', ...r].join(' '));
  };
  for (const row of card.metadata.renderData?.rows ?? []) {
    const rest = [];
    const nodes = row.filter((n) => !blank(n));
    nodes.forEach((n, index) => {
      const before = nodes[index - 1];
      if (n.is === 'effect') effect(n);
      else if (String(n.is).startsWith('corp-box')) n.rows.flat().filter((e) => e && e.is === 'effect').forEach(effect);
      else if (n.is === 'production-box') prod = printedBox(n) + (nodes[index + 1]?.type === '*' ? '*' : '');
      else if (!(n.type === '*' && before?.is === 'production-box')) rest.push(printedPiece(n));
    });
    if (rest.includes('->') || rest.includes(':')) fx.push(rest.join(' '));
    else if (rest.length) out.push(rest.join(' '));
  }
  return {fx, prod, out};
}

function drawnPiece(a) {
  if (a.s) return a.s;
  if (a.t !== undefined) return '“' + a.t + '”';
  if (a.box) return drawnBox(a.box);
  return mark(a.i, a.n, a.any, a.tag, a.x, a.no);
}

function drawnBox(b) {
  const rows = (side) => side.map((r) => r.map(drawnPiece).join(' ')).join(' / ');
  return 'box{' + rows(b.m) + ' ; ' + rows(b.p) + '}' + (b.star ? '*' : '');
}

const drawnBody = (f) => ({
  fx: (f.fx ?? []).map((e) => [...e.c.map(drawnPiece), e.d, ...e.r.map(drawnPiece), ...(e.or ? ['OR'] : [])].join(' ')),
  prod: f.prod && drawnBox(f.prod),
  out: (f.out ?? []).map((r) => r.map(drawnPiece).join(' ')),
});
const sorted = (o) => JSON.stringify(Object.entries(o).filter(([, v]) => v !== undefined && v !== false).sort());
const PLURAL = {greenery: 'greeneries', city: 'cities'};

function sourceReq(q) {
  const o = q.prod ? {production: q.i} : q.i.startsWith('tag-') ? {tag: q.i.slice(4)} : {[PLURAL[q.i] ?? q.i]: q.n};
  return sorted({...o, count: q.n, max: q.max, all: q.any});
}

const sourceVp = (v) => v === undefined || typeof v === 'number' ? String(v) :
  sorted({points: v.points, target: v.per, item: drawnPiece(v.item), asterisk: v.star, targetOneOrMore: v.once});

function lost(card, f) {
  const say = (what, a, b) => card.name + ': ' + what + ' printed ' + JSON.stringify(a) + ' drawn ' + JSON.stringify(b);
  const req = (card.requirements ?? []).map((r) => sorted({count: 1, ...r}));
  const reqDrawn = (f.req ?? []).map(sourceReq);
  if (req.join() !== reqDrawn.join()) return say('requirements', req, reqDrawn);
  const v = card.metadata.victoryPoints;
  const vp = v === undefined || typeof v === 'number' ? String(v) :
    sorted({
      points: v.points, target: v.target, item: printedPiece({...v.item, amount: undefined}),
      asterisk: v.asterisk, targetOneOrMore: v.targetOneOrMore,
    });
  if (vp !== sourceVp(f.vp)) return say('points', vp, sourceVp(f.vp));
  if (OVERRIDES[card.name]) return undefined;
  const a = printedBody(card), b = drawnBody(f);
  for (const part of ['fx', 'prod', 'out']) {
    if (JSON.stringify(a[part]) !== JSON.stringify(b[part])) return say(part, a[part], b[part]);
  }
  return undefined;
}

// Reads the advance width of each character from the font.
//
// Prototype uses a format 4 cmap. Each segment maps character codes by delta or glyph index.
function fontAdvances(font) {
  const u16 = (offset) => font.readUInt16BE(offset);
  const tables = {};
  for (let i = 0; i < u16(4); i++) {
    const record = 12 + i * 16;
    tables[font.toString('latin1', record, record + 4)] = font.readUInt32BE(record + 8);
  }
  const {head, hhea, hmtx, cmap} = tables;
  const units = u16(head + 18);
  const lastMetric = u16(hhea + 34) - 1;
  const widths = new Map();
  for (let i = 0; i < u16(cmap + 2); i++) {
    const offset = cmap + font.readUInt32BE(cmap + 8 + i * 8);
    if (u16(offset) !== 4) continue;
    const length = u16(offset + 6);
    const end = offset + 14;
    const start = end + length + 2;
    const delta = start + length;
    const range = delta + length;
    for (let j = 0; j < length; j += 2) {
      const first = u16(start + j);
      const last = u16(end + j);
      const shift = font.readInt16BE(delta + j);
      const index = u16(range + j);
      for (let code = first; code <= last && code < 0xffff; code++) {
        const id = index ? u16(range + j + index + (code - first) * 2) : code;
        if (index && !id) continue;
        const glyph = (id + shift) & 0xffff;
        if (glyph && !widths.has(code)) widths.set(code, u16(hmtx + 4 * Math.min(glyph, lastMetric)));
      }
    }
  }
  return {widths, units};
}

const {widths, units} = fontAdvances(fs.readFileSync(path.join(__dirname, '../../assets/Prototype.ttf')));

function nameWidths(name) {
  return name.toUpperCase().split(/ |(?<=-)/).map((piece) => {
    let total = 0;
    for (const char of piece) {
      const width = widths.get(char.codePointAt(0));
      if (width === undefined) throw Error(name + ': missing glyph ' + char);
      total += width;
    }
    return total / units;
  });
}

module.exports = {face, lost, nameWidths};
