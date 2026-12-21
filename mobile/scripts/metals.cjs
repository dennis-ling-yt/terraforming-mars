// Single-color masks tinted by GameIcon. Outline the Ti lettering so it
// stays independent of font metrics on small map markers.
const {Resvg} = require('@resvg/resvg-js');
const {writeFileSync} = require('node:fs');
const {join} = require('node:path');

const masks = {
  // The cut end of a structural I-beam with the length receding to the right.
  'steel-beam': `
    <path d="M1 6h14v3h-5v10h5v3H1v-3h5V9H1z"/>
    <path opacity=".8" d="M2 4.5 8 1h15l-6.5 3.5zM16.5 6 23 2.5V6l-6.5 3.5zM16.5 19 23 15.5v3L16.5 22z"/>
    <path opacity=".55" d="m11.5 10 5-2.5v7.4l-5 2.6zM14 17.5l4-2.2h2l-4 2.2z"/>`,
  'titanium-plate': `
    <path fill-rule="evenodd" d="M5 1h14l4 4v14l-4 4H5l-4-4V5z
      M4 6h10v3h-3.5v9h-3V9H4zM16 6h3.5v3H16zM16 10.5h3.5V18H16z"/>`,
};

for (const [name, drawing] of Object.entries(masks)) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="72" height="72" viewBox="0 0 24 24">${drawing}</svg>`;
  writeFileSync(join(__dirname, '../src/art', name + '.png'), new Resvg(svg).render().asPng());
}
