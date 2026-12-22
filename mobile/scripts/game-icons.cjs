// Use fixed colors for terrain and tinted silhouettes for resources.
// Keep counters and gaps readable on small bonus markers.
const {Resvg} = require('@resvg/resvg-js');
const {writeFileSync} = require('node:fs');
const {join} = require('node:path');

const masks = {
  'microbe-cell': `
    <g transform="rotate(-38 12 12)">
      <path fill-rule="evenodd" d="M9 5h6a7 7 0 0 1 0 14H9A7 7 0 0 1 9 5
        M9.3 8.9a3.1 3.1 0 1 0 0 6.2a3.1 3.1 0 1 0 0-6.2
        M16.5 8.5a1.45 1.45 0 1 0 0 2.9a1.45 1.45 0 1 0 0-2.9
        M15.4 13.3a1.35 1.35 0 1 0 0 2.7a1.35 1.35 0 1 0 0-2.7"/>
      <path fill="none" stroke="black" stroke-width="1.8" stroke-linecap="round"
        d="M4 8 2.3 6.6M9 6 8.6 3M15 6 16.1 3M20 8 22 6.5M4 16 2 17.5M9 18l-1 3M15 18l.5 3M20 16l1.8 1.5"/>
    </g>`,
  'jovian-bands': `
    <mask id="spot">
      <rect width="24" height="24" fill="white"/>
      <ellipse cx="15.8" cy="16.4" rx="2.85" ry="1.66"/>
    </mask>
    <g transform="rotate(12 12 12)" mask="url(#spot)">
      <path d="M3 6A10.8 10.8 0 0 1 21 6Q12 8.3 3 6
        M1.2 11.6q0-1.9.7-3.6Q12 10.4 22.1 8q.7 1.7.7 3.6Q12 14.1 1.2 11.6
        M1.35 13.6Q12 16 22.65 13.6Q22.4 16 21 18Q12 19.4 3 18Q1.75 16.4 1.35 13.6
        M4.7 20Q12 21.2 19.3 20A10.8 10.8 0 0 1 4.7 20"/>
    </g>`,
  'steel-tools': `
    <g transform="translate(6 5.7) rotate(-45)">
      <path d="M-5.5-2.8h2.4v.9H-2V-2.8h4Q6-2.8 5.8 2.2L4 1.4 2 2v2.7h-4V2h-1.1v.8h-2.4Z"/>
      <rect x="-2.2" y="12.6" width="4.4" height="10.5" rx="1.1"/>
    </g>
    <path fill-rule="evenodd" d="M23 5A5.3 5.3 0 0 1 16.4 11.6L6.1 22a2.9 2.9 0 0 1-4.1-4.1L12.4 7.6A5.3 5.3 0 0 1 19 1l-3.3 3.3.8 3.2 3.2.8ZM5.3 20a1.2 1.2 0 1 0-2.4 0 1.2 1.2 0 1 0 2.4 0"/>
  `,
  banknote: `
    <path fill-rule="evenodd" d="M2 5h20q2 0 2 2v10q0 2-2 2H2q-2 0-2-2V7q0-2 2-2Z
      M16 12a4 4 0 1 0-8 0 4 4 0 1 0 8 0M2 7h3a3 3 0 0 1-3 3zm20 0v3a3 3 0 0 1-3-3z
      M2 17v-3a3 3 0 0 1 3 3zm20 0h-3a3 3 0 0 1 3-3z"/>
  `,
  // 15 × 21 is the standard 5:7 poker card ratio. Knock a ringed planet
  // out of the face so the mark inherits the background of each space.
  'playing-card': `
    <mask id="face"><rect width="24" height="24" fill="white"/>
      <g transform="rotate(-30 12 12)">
        <circle cx="12" cy="12" r="4.35"/>
        <ellipse cx="12" cy="12" rx="6" ry="1.8" fill="none" stroke="black" stroke-width="1.4"/>
        <path d="M7.7 12Q12 13.7 16.3 12" fill="none" stroke="white" stroke-width="1.1"/>
      </g>
    </mask>
    <rect x="4.5" y="1.5" width="15" height="21" rx="2.5" mask="url(#face)"/>`,
  'titanium-plate': `
    <path fill-rule="evenodd" d="M5 1h14l4 4v14l-4 4H5l-4-4V5z
      M4 6h10v3h-3.5v9h-3V9H4zM16 6h3.5v3H16zM16 10.5h3.5V18H16z"/>`,
};

const terrain = {
  'terraform-rating': `
    <defs><linearGradient id="copper" x2="0" y2="1">
      <stop stop-color="#ffad7a"/><stop offset="1" stop-color="#fa681f"/>
    </linearGradient></defs>
    <rect x=".5" y="3" width="23" height="18" rx="2" fill="url(#copper)" stroke="#ffcd95"/>
    <g stroke="#29170c" stroke-width="1.35" fill="none">
      <circle cx="12" cy="10.5" r="5.4"/><ellipse cx="12" cy="10.5" rx="2.15" ry="5.4"/>
      <path d="M6.6 10.5h10.8M4.2 8c-.3 6 1.4 9 7.8 10.2 6.4-1.2 8.1-4.2 7.8-10.2"/>
    </g>
    <path fill="#29170c" d="M4 10Q3 7 6 5Q6 8 4 10M4 14Q1 12 2 9Q4 11 4 14M6 17Q3 17 2 14Q5 14 6 17M11 18Q8 20.5 5 18Q8 17 11 18M20 10Q21 7 18 5Q18 8 20 10M20 14Q23 12 22 9Q20 11 20 14M18 17Q21 17 22 14Q19 14 18 17M13 18Q16 20.5 19 18Q16 17 13 18"/>`,
  volcano: `
    <path fill="#ffede1" d="M10.8 8c.4-2.3-2.4-1.9-2.4-4.2A2.6 2.6 0 0 1 12 1.4C14-.9 18 .2 18 2.8c3.4.6 2.6 4.7-.8 4-1.4-.3-3.4-1.5-4.1 1.2Z"/>
    <path fill="#66302a" stroke="#ffd9ab" stroke-width="1.5" stroke-linejoin="round" d="M1 21.8C4 18 6 14.6 8.1 10h7.8C18 14.6 20 18 23 21.8Z"/>
    <path fill="#ff6c31" d="M7.4 10Q12 8.2 16.6 10l3.4 7q.7 2-1.1 2c-2 0-2-4.9-3.8-4.9-1.4 0-.4 6.9-3.4 6.9-2.3 0-.6-7.2-2-7.2-1.5 0-1.8 4.5-4 3.2Q5 16.5 7.4 10"/>
    <path fill="#ffdc75" d="M7.4 10C8.2 8.3 15.8 8.3 16.6 10l2.1 4.5c-2 .2-2.4-2.8-3.9-2.1-1.8.8-1 6-2.8 6s.4-6.5-2-6.5c-1.5 0-1.9 3.3-4.6 2.6Z"/>`,
  'ocean-wave': `
    <path fill="#70d5f9" d="M.3 16.9C8.1 16.2 7.8 5.2 16.3 5c3.1 0 5.2 1.7 6 4.1-4.3-1.7-6.7 2.6-4.5 5.2 1.5 1.9 4 2.3 6 1.2-.5 2-2.6 4.1-5.4 4.1-3.1 0-4.4-2-7.3-1.8-3.8.4-6.3 4-10.8-.9Z"/>
    <path fill="#289adb" d="M2 18.2c6.2 0 8.4-6.8 11.7-7.5-1.9 2-1.4 4.3.8 5.5-5.7-2-6.7 5.3-12.5 2Z"/>
    <path fill="#f0fcff" d="M3 16c4-2.3 4.9-9 9.4-10.4C15 2.8 20.1 3.2 21.5 6c2.3.6 2.9 4.5.2 5.1-2.1.3-1.6-2.2-3.3-2.3-2 .8-2-1.7-4.2-1C9.6 9 9 14.2 3 16Z"/>
    <path fill="#f0fcff" d="M.2 16.6c4.8 1.8 6.4-2 10.9-2 4.7 0 6.1 4.5 12.7.9-3.9 6.8-8.5 1.1-12.8 1.4-4.5.4-6.7 4-10.8-.3Z"/>`,
};

for (const [name, drawing] of Object.entries({...masks, ...terrain})) {
  const size = ['playing-card', 'microbe-cell', 'jovian-bands'].includes(name) || name in terrain ? 144 : 72;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24">${drawing}</svg>`;
  writeFileSync(join(__dirname, '../src/art', name + '.png'), new Resvg(svg).render().asPng());
}
