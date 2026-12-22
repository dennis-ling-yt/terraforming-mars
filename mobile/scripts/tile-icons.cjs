// Small, high-contrast variants of the uploaded game's tile motifs.
// The original mining tiles share a glyph. Keep the shovel and pick for
// Mining Area and pair a pick with a deed for Mining Rights.
const {Resvg} = require('@resvg/resvg-js');
const {writeFileSync} = require('node:fs');
const {join} = require('node:path');
const shapes = {
  capital: '<path d="M1 21V11h5V8h3V5h2V1h2v4h2v3h3v3h5v10H1Z"/><path stroke="#246" stroke-width="2" d="M4 14v4M8 12v6M12 8v10M16 12v6M20 14v4"/>',
  commercial: '<path d="M21 4C13-2 6 2 5 8H2v3h13V8H9c1-3 6-4 10-1ZM2 13v3h3c2 7 10 9 16 4l-2-3c-4 3-9 2-10-1h6v-3Z"/>',
  ecological: '<ellipse cx="4" cy="10" rx="2.6" ry="3.5" transform="rotate(-24 4 10)"/><ellipse cx="9" cy="5" rx="2.5" ry="3.8"/><ellipse cx="15.5" cy="5" rx="2.5" ry="3.8"/><ellipse cx="20.5" cy="10" rx="2.5" ry="3.5" transform="rotate(25 20 10)"/><path d="M5 17Q12 5 19 17C23 24 16 22 12 21C8 22 1 24 5 17"/>',
  industrial: '<path fill-rule="evenodd" d="M1 22V11l6-4v4l6-4v4h3l1-9h4l1 20ZM4 14h3v4H4ZM10 14h3v4h-3ZM16 14h3v4h-3Z"/>',
  lava: '<path d="M1 22Q6 16 8 10h8q2 6 7 12ZM10 8Q3 8 5 4q1-2 4-1q4-6 8 0q5-1 4 4q-2 2-6 0l-3 2Z"/><path d="M12 11l-2 5 3-1-1 5" fill="none" stroke="#844126" stroke-width="2"/>',
  mine: '<path d="m2 5 3-3 5 1 2 3-2 2 12 12-2 2L8 10l-2 2-3-2ZM2 20 17 5l2 2L4 22Z M10 2Q21 1 23 14L13 5Z"/>',
  rights: '<path d="M2 2h13l5 5H2ZM2 7h5v15H2ZM6 18h5v4H6ZM10 20 20 10l2 2-10 10ZM10 10Q21 5 23 18l-6-6Z"/>',
  mohole: '<path d="M1 12h6v10H1ZM17 12h6v10h-6ZM10 22V10H7l5-6 5 6h-3v12ZM1 9Q0 4 5 4q1-5 6-2L5 9ZM13 2q5-3 6 2 5 0 4 5h-4Z"/>',
  preserve: '<circle cx="9.5" cy="14.5" r="7" fill="none" stroke="white" stroke-width="3.5"/><path d="m13 9 4-4-4-2 10-2-2 10-2-4-4 5Z"/>',
  nuclear: '<circle cx="12" cy="12" r="2.65"/><path id="fan" d="M10 8.5 6.4 2.4a11 11 0 0 1 11.2 0L14 8.5a4 4 0 0 0-4 0"/><use href="#fan" transform="rotate(120 12 12)"/><use href="#fan" transform="rotate(240 12 12)"/>',
  restricted: '<circle cx="12" cy="12" r="9" fill="none" stroke="white" stroke-width="3.5"/><path stroke="white" stroke-width="3.5" d="M5 5l14 14"/>',
};
for (const [name, shape] of Object.entries(shapes)) {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 24 24" fill="white">' + shape + '</svg>';
  writeFileSync(join(__dirname, '../src/art/tile-' + name + '.png'), new Resvg(svg).render().asPng());
}
