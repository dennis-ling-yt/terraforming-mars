const {Resvg} = require('@resvg/resvg-js');
const {writeFileSync} = require('node:fs');
const {join} = require('node:path');

const drawing = `
    <path fill="#ffede1" d="M10.8 8c.4-2.3-2.4-1.9-2.4-4.2A2.6 2.6 0 0 1 12 1.4C14-.9 18 .2 18 2.8c3.4.6 2.6 4.7-.8 4-1.4-.3-3.4-1.5-4.1 1.2Z"/>
    <path fill="#66302a" stroke="#ffd9ab" stroke-width="1.5" stroke-linejoin="round" d="M1 21.8C4 18 6 14.6 8.1 10h7.8C18 14.6 20 18 23 21.8Z"/>
    <path fill="#ff6c31" d="M7.4 10Q12 8.2 16.6 10l3.4 7q.7 2-1.1 2c-2 0-2-4.9-3.8-4.9-1.4 0-.4 6.9-3.4 6.9-2.3 0-.6-7.2-2-7.2-1.5 0-1.8 4.5-4 3.2Q5 16.5 7.4 10"/>
    <path fill="#ffdc75" d="M7.4 10C8.2 8.3 15.8 8.3 16.6 10l2.1 4.5c-2 .2-2.4-2.8-3.9-2.1-1.8.8-1 6-2.8 6s.4-6.5-2-6.5c-1.5 0-1.9 3.3-4.6 2.6Z"/>`;

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 24 24">${drawing}</svg>`;
writeFileSync(join(__dirname, '../src/art/volcano.png'), new Resvg(svg).render().asPng());
