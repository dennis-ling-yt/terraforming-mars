// Illustrations for the local deck. Generate from vector primitives at build time.
// A card keeps its own composition across installs and across deck reordering.
const {Resvg} = require('@resvg/resvg-js');
const {createHash} = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const subjects = require('./subjects.cjs');
const palettes = [
  ['#1b264a', '#e27859', '#ffc469', '#c45135', '#79283a'],
  ['#12314d', '#5bbabf', '#fff4b1', '#307985', '#214263'],
  ['#271c46', '#935694', '#ffa986', '#6d4268', '#39294a'],
  ['#143746', '#6db398', '#fff1a2', '#347566', '#174756'],
  ['#321f4f', '#e25845', '#ffce76', '#bc3933', '#701d36'],
  ['#20204e', '#436da6', '#f8a992', '#514270', '#2b254a'],
];
const ink = '#101d32',
  light = '#fff2c4',
  azure = '#71d9db',
  ember = '#ff814c',
  slate = '#405577';
const pathD = (d, fill, opacity = 1) => `<path d="${d}" fill="${fill}" opacity="${opacity}"/>`;
const line = (d, color, width = 2, opacity = 1) =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" opacity="${opacity}"/>`;
const circle = (cx, cy, r, fill, opacity = 1) =>
  `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" opacity="${opacity}"/>`;
const box = (x, y, w, h, fill, r = 0) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" rx="${r}"/>`;
const at = (x, y, k, art, angle = 0) =>
  `<g transform="translate(${x} ${y}) rotate(${angle}) scale(${k})">${art}</g>`;
const repeat = (n, fn) => Array.from({length: n}, (_, i) => fn(i)).join('');
const hash = (name) => createHash('sha256').update(name).digest('hex');
function illustrate(name, subject) {
  let state = parseInt(hash(name).slice(0, 8), 16);
  const pick = (n) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((n * state) / 4294967296);
  };
  const space = ['asteroid', 'planet', 'orbital', 'satellite'].includes(subject);
  const eco = ['forest', 'farm', 'wildlife', 'microbe'].includes(subject);
  const palette = eco
    ? [3, 1, 3, 0]
    : space
      ? [5, 2, 0, 1]
      : ['glacier', 'ocean', 'wind'].includes(subject)
        ? [1, 5, 3]
        : [0, 1, 2, 4, 5];
  const [night, air, sky, far, near] = palettes[palette[pick(palette.length)]];
  const x = pick(2) ? 112 + pick(43) : 250 + pick(51),
    y = 48 + pick(50),
    r = 23 + pick(38);
  const gradient = (id, a, b, c) =>
    `<linearGradient id="${id}" x2="0" y2="1"><stop stop-color="${a}"/><stop offset=".63" stop-color="${b}"/><stop offset="1" stop-color="${c}"/></linearGradient>`;
  let art = `<defs>${gradient('sky', night, space ? night : air, space ? air : sky)}${gradient('orb', light, air, near)}${gradient('water', azure, far, ink)}</defs>`;
  art +=
    box(0, 0, 400, 163, 'url(#sky)') +
    repeat(100, () => circle(pick(400), pick(106), pick(8) ? 0.55 : 1.2, light, 0.5 + pick(5) / 10));
  art +=
    circle(x, y, r + 12, light, 0.08) +
    circle(x, y, r + 4, light, 0.13) +
    circle(x, y, r, space ? 'url(#orb)' : light, 0.93);
  art += circle(x < 200 ? 286 : 107, 35 + pick(45), 5 + pick(8), sky, 0.8);
  art += repeat(10, () =>
    line('M' + pick(390) + ' ' + (60 + pick(75)) + 'h' + (12 + pick(86)), light, 1 + pick(3), 0.18),
  );
  const ridge = (baseline, depth, col) =>
    pathD(
      'M-10 208 ' + repeat(23, (i) => 'L' + (i * 19 - 9) + ' ' + (baseline - pick(depth))) + 'V210H-10Z',
      col,
    );
  if (!space) {
    art += ridge(156, 39, far) + ridge(170, 36, near) + ridge(184, 25, ink);
  } else art += circle(176, 645, 480, azure) + circle(176, 652, 484, far) + circle(176, 677, 500, ink);
  const dome = () =>
    pathD('M-51 0A51 51 0 0 1 51 0Z', 'url(#water)') +
    line(
      'M-51 0A51 51 0 0 1 51 0M-30 0Q-28 -60 0 -51Q28 -60 30 0M0 0V-51M-48 -17H48M-38 -34H38',
      light,
      1.6,
    ) +
    box(-55, 0, 110, 6, ink) +
    box(-10, -13, 20, 13, ink) +
    box(-6, -10, 12, 7, sky);
  const building = (w, h) =>
    box(0, -h, w, h, ink) +
    box(0, -h, w * 0.33, h, slate) +
    box(0, -h, w, 3, light) +
    repeat(Math.floor(h / 10), (i) => box(3, 5 - h + i * 10, w - 6, 2, pick(3) ? azure : ember)) +
    (pick(2) ? line('M4 ' + -h + 'v-14', ink) + circle(4, -h - 14, 2, ember) : '');
  const skyline = () =>
    repeat(12, (i) => at(-95 + i * 15, 0, 1, building(13 + pick(12), 17 + pick(56))));
  const panel =
    box(-33, -15, 66, 30, ink) +
    box(-31, -13, 62, 26, slate) +
    line('M-31 0H31M-16 -13V13M0 -13V13M16 -13V13', azure, 1.6);
  const tree =
    pathD('M0 -70L-16 -34H-10L-23 -11H-3V0H3V-11H23L10 -34H16Z', ink) +
    pathD('M0 -70L-16 -34H-10L-23 -11L0 -20Z', '#48af85');
  const turbine =
    line('M0 0L0 84', light, 5) +
    repeat(3, (i) => at(0, 0, 1, pathD('M0 0L-4 -21L1 -50L3 -19Z', light), i * 120 + 10)) +
    circle(0, 0, 5, ink);
  const wheel = circle(0, 0, 14, ink) + circle(0, 0, 9, slate) + circle(0, 0, 4, light);
  const dish =
    pathD('M-27 0Q0 34 27 0Z', light) +
    line('M-26 0L0 -12L26 0M0 14V28', ink, 3) +
    circle(0, -12, 3, ember);
  const ship =
    pathD('M-16 29L-31 49L-28 18L-13 2H13L28 18L31 49L16 29Z', ember) +
    pathD('M0 -69Q23 -45 15 35H-15Q-23 -45 0 -69', light) +
    pathD('M0 -69Q23 -45 15 35H5L9 -24Z', slate) +
    pathD('M-12 35L0 96L12 35Z', ember) +
    pathD('M-7 35L0 70L7 35Z', light) +
    box(-17, 25, 34, 11, ink) +
    circle(0, -17, 10, ink) +
    circle(0, -17, 6, azure);
  const scene = () => {
    switch (subject) {
      case 'city':
        return skyline() + at(-16, 0, 1, building(24, 108)) + at(14, 0, 0.68, dome());
      case 'tower':
        return (
          skyline() +
          pathD('M-25 0L-3 -128H3L25 0Z', light) +
          box(-31, -85, 62, 12, ink, 5) +
          box(-24, -83, 48, 4, azure) +
          circle(0, -128, 4, ember)
        );
      case 'dome':
        return at(-70, 0, 0.63, dome()) + at(58, 0, 0.82, dome()) + at(-10, 5, 1.44, dome());
      case 'rocket':
        return at(0, -77, 1, ship, 12 + pick(30));
      case 'satellite':
        return at(
          0,
          -71,
          1,
          line('M-80 0H80', light, 5) +
            at(-60, 0, 1, panel) +
            at(60, 0, 1, panel) +
            box(-22, -24, 44, 48, light, 5) +
            box(-18, -20, 13, 40, ember) +
            at(1, -46, 0.8, dish) +
            circle(8, 0, 10, ink) +
            circle(8, 0, 6, azure),
          -32 + pick(58),
        );
      case 'orbital':
        return at(
          0,
          -71,
          1,
          line('M-60 0H60M0 -60V60', light, 6) +
            line('M-58 0A58 58 0 1 0 58 0A58 58 0 1 0 -58 0', slate, 14) +
            line('M-64 0A64 64 0 1 0 64 0A64 64 0 1 0 -64 0', light, 3) +
            box(-87, -11, 174, 22, light, 7) +
            box(-75, -6, 150, 12, slate) +
            circle(0, 0, 25, ink) +
            circle(0, 0, 14, ember) +
            circle(0, 0, 9, light),
          -20,
        );
      case 'planet':
        return at(
          0,
          -69,
          1,
          circle(0, 0, 66, 'url(#orb)') +
            line('M-57 -32Q18 -14 60 -24M-65 -10Q-10 7 66 -2M-64 11Q0 26 64 10', far, 6, 0.7) +
            line('M-63 -12C-195 14 117 39 64 -13', light, 7),
          -22,
        );
      case 'asteroid':
        return (
          at(
            -23,
            -47,
            1,
            pathD('M-21 -27L126 -117L25 28Z', ember) +
              pathD('M-10 -22L102 -94L15 27Z', light) +
              pathD('M-34 -11L-18 -32L10 -34L36 -13L23 22L-12 33L-37 13Z', far) +
              pathD('M-34 -11L-18 -32L-6 -8L23 22L-12 33L-37 13Z', ink) +
              circle(10, -15, 8, near) +
              circle(-15, 8, 6, slate),
          ) + repeat(9, () => line('M' + (pick(162) - 81) + ' ' + -pick(92) + 'l22 -18', light))
        );
      case 'forest':
        return (
          repeat(15, (i) => at(-120 + i * 16, 6, 0.52 + pick(90) / 100, tree)) +
          at(-18, 18, 1.96, tree) +
          at(41, 20, 1.5, tree)
        );
      case 'farm':
        return (
          at(-32, -27, 1, dome()) +
          at(45, -27, 0.6, dome()) +
          box(-160, -22, 320, 47, '#358466') +
          repeat(13, (i) => line('M' + (i - 6) * 15 + ' -22l' + (i - 6) * 20 + ' 55', '#bdd679', 7))
        );
      case 'wildlife':
        if (name === 'Fish')
          return (
            box(-215, -145, 430, 194, 'url(#water)') +
            repeat(3, (i) =>
              at(
                34 - i * 29,
                -108 + 43 * i,
                i === 1 ? 1.2 : 0.68,
                pathD('M-48 -18L-21 -4Q12 -33 45 0Q12 33 -21 4L-48 18Z', i === 1 ? light : azure) +
                  circle(27, -2, 4, ink) +
                  pathD('M-7 2L12 -8L5 9Z', ember),
                -9,
              ),
            )
          );
        if (name === 'Worms')
          return repeat(4, (i) =>
            at(
              i * 42 - 68,
              -18 - pick(56),
              0.8,
              line('M-32 0Q-24 -35 0 0T30 -2', light, 13) + circle(30, -2, 7, light),
              pick(100) - 45,
            ),
          );
        if (['Ants', 'Insects'].includes(name)) {
          const bug =
            line('M0 -22L-27 -48M0 -22L27 -48M-36 -18L0 1L36 -18M-38 8H38M-36 32L0 17L36 32', ink, 4) +
            circle(0, 23, 17, ink) +
            circle(0, 1, 10, ink) +
            circle(0, -17, 11, ink);
          return (
            pathD('M-130 30Q-99 -151 90 -141Q103 28 -130 30Z', '#68bd78') +
            line('M-130 30L90 -141', '#c6f39e', 4) +
            at(0, -64, 1, bug, 50) +
            at(-68, -23, 0.45, bug, 45)
          );
        }
        if (name !== 'Birds')
          return (
            at(-80, 4, 1.25, tree) +
            at(80, 0, 1.2, tree) +
            at(
              0,
              -69,
              1,
              repeat(4, (i) =>
                at(-42 + i * 28, i === 1 || i === 2 ? -35 : -18, 1, circle(0, 0, 12, ink)),
              ) + pathD('M-36 17Q0 -38 36 17Q52 55 0 43Q-52 55 -36 17Z', ink),
            )
          );
        return (
          at(-83, 5, 0.9, tree) +
          at(65, 6, 0.7, tree) +
          repeat(5, (i) =>
            at(
              -64 + 29 * i,
              -76 - pick(39),
              i === 2 ? 1.65 : 0.64,
              pathD('M-30 -12Q-8 -13 0 0Q9 -12 29 -14Q8 -4 0 8Z', ink),
              pick(30) - 15,
            ),
          )
        );
      case 'microbe':
        return repeat(6, (i) =>
          at(
            i === 5 ? 0 : pick(172) - 85,
            i === 5 ? -74 : -pick(120),
            i === 5 ? 1.18 : 0.46 + pick(22) / 100,
            repeat(12, (j) =>
              at(0, 0, 1, line('M0 25V43', light, 2) + circle(0, 44, 3, light), j * 30),
            ) +
              circle(0, 0, 34, light) +
              circle(0, 0, 31, '#279577') +
              circle(-5, 2, 17, ink) +
              circle(-10, -4, 6, azure) +
              circle(16, -17, 7, sky) +
              circle(15, 16, 4, light),
          ),
        );
      case 'ocean':
        return (
          box(-215, -33, 430, 82, 'url(#water)') +
          pathD('M-215 -35L-35 -35L-116 -11H-215ZM215 -31L39 -28L127 2H215Z', ink) +
          repeat(25, () => box(pick(220) - 110, pick(51) - 31, pick(42) + 5, 2, light))
        );
      case 'glacier':
        return (
          box(-209, -12, 420, 80, 'url(#water)') +
          repeat(6, (i) =>
            at(
              i * 32 - 87,
              -5,
              0.5 + pick(66) / 100,
              pathD('M-31 0L-18 -46L-10 -97L27 -68L38 0Z', light) +
                pathD('M-10 -97L-4 -40L-15 0H38L27 -68Z', azure) +
                pathD('M27 -68L14 -20L16 0H38Z', slate),
            ),
          )
        );
      case 'mine':
        return (
          line('M-57 0L-23 -93L14 0M-46 -32H2L-32 -81L-3 -70M-30 -65L95 -14', ink, 7) +
          circle(-23, -89, 22, ink) +
          circle(-23, -89, 14, sky) +
          circle(-23, -89, 8, ink) +
          at(37, 0, 1, building(42, 31)) +
          repeat(5, (i) => box(-125 + i * 8, i * 8, 220, 4, far))
        );
      case 'factory':
        return (
          repeat(4, (i) => at(i * 29 - 48, 0, 1, building(15, 65 + pick(46)))) +
          box(-78, -33, 155, 34, ink) +
          repeat(9, (i) => box(i * 16 - 70, -24, 10, 7, ember))
        );
      case 'solar':
        return (
          repeat(3, (i) =>
            at(-73 + i * 73, -38, 1, line('M0 0V42', ink, 5) + at(0, 0, 1.1, panel, -20)),
          ) + at(-20, -10, 1.6, panel, -20)
        );
      case 'reactor':
        return repeat(2, (i) =>
          at(
            i * 77 - 40,
            0,
            1 - i * 0.18,
            pathD('M-38 0Q-12 -57 -25 -93H25Q12 -57 38 0Z', light) +
              pathD('M5 -93H25Q12 -57 38 0H8Z', slate) +
              box(-26, -93, 52, 10, ember) +
              box(-21, -70, 42, 7, ember),
          ),
        );
      case 'laboratory':
        return (
          at(47, 0, 0.65, dome()) +
          at(-70, 0, 1, building(88, 44)) +
          at(-29, -91, 1.9, dish, 26) +
          box(-115, -13, 213, 15, ink)
        );
      case 'trade':
        return (
          skyline() +
          at(
            0,
            -56,
            1.2,
            circle(0, 0, 38, ember) +
              circle(0, 0, 34, light) +
              circle(0, 0, 29, '#e89d42') +
              line('M-16 15V-13L0 4L16 -13V15', ink, 6),
          )
        );
      case 'rover':
        return (
          pathD('M-72 -22L-63 -60H38L68 -32V-11H-65Z', light) +
          box(-60, -47, 43, 19, ember) +
          pathD('M-6 -54H37L58 -31H-6Z', ink) +
          at(-27, -82, 1, dish, -32) +
          box(49, -22, 22, 8, sky) +
          repeat(3, (i) => at(i * 43 - 46, -7, 1.2, wheel))
        );
      case 'volcano':
        return (
          pathD('M-150 0L-62 -45L-19 -94H15L76 -36L150 0Z', ink) +
          pathD('M-19 -94H15L56 -44L5 -78L1 -61L-13 -13L-7 -68L-41 -42Z', ember) +
          repeat(18, () => circle(pick(66) - 33, -97 - pick(41), 1 + pick(4), light))
        );
      case 'wind':
        return at(70, 0, 0.7, turbine) + at(-78, 0, 0.63, turbine) + at(-12, 1, 1.13, turbine);
      default:
        throw Error('No drawing for ' + subject);
    }
  };
  art += at(190 + pick(22), 166, 0.91 + pick(15) / 100, scene());
  if (!['ocean', 'farm', 'mine', 'glacier'].includes(subject)) art += ridge(201, 25, ink);
  art += repeat(35, () => box(pick(400), 181 + pick(19), 2 + pick(11), 1, near));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="400" viewBox="0 0 400 200">${art}</svg>`;
  return new Resvg(svg).render().asPng();
}
const dir = path.join(__dirname, '../src/art');
fs.mkdirSync(dir, {recursive: true});
const entries = [];
for (const [name, subject] of Object.entries({...subjects, 'Mars Table': 'city'})) {
  const file = hash(name).slice(0, 12) + '.png';
  fs.writeFileSync(path.join(dir, file), illustrate(name, subject));
  entries.push('  ' + JSON.stringify(name) + ': require("./art/' + file + '"),');
}
fs.writeFileSync(
  path.join(dir, '../artwork.ts'),
  '// Generated by scripts/art.cjs. Regenerate with npm run art.\nexport const artwork: Record<string,number> = {\n' +
    entries.join('\n') +
    '\n};\n',
);
console.log(entries.length, 'original illustrations rendered');
