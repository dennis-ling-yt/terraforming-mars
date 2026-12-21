// Render the opaque iOS marketing icon from original vector artwork.
const {Resvg} = require('@resvg/resvg-js');
const {PNG} = require('pngjs');
const fs = require('node:fs');
const path = require('node:path');
const svg = `<svg width="1024" height="1024" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg">
<defs>
  <linearGradient id="sky" x2=".35" y2="1"><stop stop-color="#243961"/><stop offset="1" stop-color="#071427"/></linearGradient>
  <linearGradient id="sun" x1=".15" y1="0" x2=".68" y2="1"><stop stop-color="#ffdf89"/><stop offset=".39" stop-color="#ff8c53"/><stop offset="1" stop-color="#d43d37"/></linearGradient>
  <linearGradient id="cliff" x2=".2" y2="1"><stop stop-color="#b63437"/><stop offset="1" stop-color="#511e3d"/></linearGradient>
  <clipPath id="orb"><circle cx="256" cy="258" r="165"/></clipPath>
  <path id="star" d="M0 -16Q1 -1 14 0Q1 1 0 16Q-1 1 -14 0Q-1 -1 0 -16" fill="#fff1c9"/>
</defs>
<path fill="url(#sky)" d="M0 0H512V512H0Z"/>
<g fill="#fff1c9">
  <use href="#star" transform="translate(111 112) scale(1.15)"/>
  <use href="#star" transform="translate(390 398) scale(.82)"/>
  <circle cx="122" cy="397" r="3"/><circle cx="418" cy="119" r="4"/><circle cx="162" cy="76" r="2.5"/>
  <circle cx="342" cy="67" r="3"/><circle cx="76" cy="202" r="2"/><circle cx="436" cy="307" r="3"/>
</g>
<circle cx="256" cy="258" r="171" fill="#ffae71" opacity=".12"/>
<circle cx="256" cy="258" r="165" fill="url(#sun)"/>
<g clip-path="url(#orb)">
  <path fill="#fff0bd" d="M121 152L192 146L230 133L278 138L342 114L394 139L336 101L212 75Z"/>
  <path fill="#e65b40" d="M67 280L175 208L218 201L246 173L281 190L310 225L409 238L466 400H80Z"/>
  <path fill="#ffad59" d="M136 261L218 201L246 173L228 216L200 222L182 244Z"/>
  <path fill="#cf4439" d="M63 257L152 272L227 246L270 257L332 207L396 202L464 177V426H66Z"/>
  <path fill="url(#cliff)" d="M69 284L135 308L211 297L289 283L315 266L429 242V450H78Z"/>
  <path fill="#f46e43" d="M170 419L193 374L278 332L241 327L327 286L307 319L345 324L244 377L235 421Z"/>
  <path fill="#78243b" d="M156 371L201 331L128 348M293 398L322 369L384 338L396 414Z"/>
</g>
<path fill="#fff1cc" d="M103 274C33 323 20 369 97 367C190 365 363 294 439 226C485 185 477 153 395 164C438 164 459 176 424 206C338 279 173 344 94 345C57 346 64 316 103 274Z"/>
<circle cx="420" cy="210" r="13" fill="#9ef4e0" stroke="#162948" stroke-width="5"/>
</svg>`;
const bitmap = new Resvg(svg).render();
const png = PNG.sync.write({width:1024, height:1024, data:Buffer.from(bitmap.pixels)}, {colorType:2});
fs.writeFileSync(path.join(__dirname, '..', 'icon.png'), png);
