'use strict';
/* kosmos#11192: icons for the marketplace teams that have none of their own. One deep ground, one cream object, one accent.
   Each entry: [ground top, ground bottom, drawing on a 256 square]. */
const C = '#F8F2E7';   // cream
const D = '#E3D9C8';   // cream in shadow
const line = (x, y, w, fill, h = 11) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="${fill}"/>`;

module.exports = {
  marketing: ['#7A2E5D', '#4E1A3C', `
    <path d="M62 112h34l78-40v112l-78-40H62a14 14 0 0 1-14-14v-4a14 14 0 0 1 14-14z" fill="${C}"/>
    <path d="M72 144h26l12 46a9 9 0 0 1-9 11H91a9 9 0 0 1-9-7z" fill="${D}"/>
    <path d="M96 112v32" stroke="${D}" stroke-width="6"/>
    <g stroke="#FFB547" stroke-width="12" stroke-linecap="round"><path d="M194 128h22"/><path d="M190 96l17-13"/><path d="M190 160l17 13"/></g>`],
  sales: ['#1F5C4B', '#123A30', `
    <path d="M52 182l48-48 30 28 62-70" fill="none" stroke="${C}" stroke-width="18" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M152 78h52v52z" fill="${C}" stroke="${C}" stroke-width="10" stroke-linejoin="round"/>
    <circle cx="100" cy="134" r="17" fill="#FF8A4C" stroke="#184B3D" stroke-width="7"/>`],
  support: ['#2B59C9', '#1B3A8C', `
    <path d="M66 142v-14a62 62 0 0 1 124 0v14" fill="none" stroke="${C}" stroke-width="16" stroke-linecap="round"/>
    <rect x="50" y="132" width="34" height="56" rx="15" fill="${C}"/><rect x="172" y="132" width="34" height="56" rx="15" fill="${C}"/>
    <path d="M189 186c0 18-16 24-40 24" fill="none" stroke="${C}" stroke-width="10" stroke-linecap="round"/>
    <circle cx="140" cy="210" r="14" fill="#FFC84A"/>`],
  accounting: ['#24435E', '#14283B', `
    <rect x="72" y="46" width="112" height="164" rx="18" fill="${C}"/>
    <rect x="88" y="64" width="80" height="34" rx="8" fill="#24435E"/>${line(126, 76, 32, '#7FE0B0', 10)}
    <g fill="${D}"><rect x="88" y="112" width="22" height="20" rx="6"/><rect x="117" y="112" width="22" height="20" rx="6"/><rect x="146" y="112" width="22" height="20" rx="6"/>
    <rect x="88" y="142" width="22" height="20" rx="6"/><rect x="117" y="142" width="22" height="20" rx="6"/><rect x="88" y="172" width="22" height="20" rx="6"/><rect x="117" y="172" width="22" height="20" rx="6"/></g>
    <rect x="146" y="142" width="22" height="50" rx="7" fill="#F2704E"/>`],
  website: ['#3A3F9E', '#23265F', `
    <rect x="42" y="62" width="172" height="132" rx="16" fill="${C}"/>
    <path d="M42 94V78a16 16 0 0 1 16-16h140a16 16 0 0 1 16 16v16z" fill="${D}"/>
    <g fill="#3A3F9E"><circle cx="60" cy="78" r="5"/><circle cx="76" cy="78" r="5"/><circle cx="92" cy="78" r="5"/></g>
    ${line(60, 112, 62, '#3A3F9E')}${line(60, 134, 46, D)}${line(60, 156, 54, D)}
    <path d="M144 122l52 22-22 8-8 22z" fill="#FF6F52" stroke="#FF6F52" stroke-width="10" stroke-linejoin="round"/>`],
  home: ['#C65D3B', '#8E3B22', `
    <path d="M128 52l78 66v78a12 12 0 0 1-12 12H62a12 12 0 0 1-12-12v-78z" fill="${C}" stroke="${C}" stroke-width="8" stroke-linejoin="round"/>
    <path d="M106 208v-46a22 22 0 0 1 44 0v46z" fill="#8E3B22"/><circle cx="140" cy="174" r="5" fill="#FFCE5C"/>
    <rect x="114" y="94" width="28" height="28" rx="8" fill="#FFCE5C"/>`],
  hr: ['#5A3E85', '#382456', `
    <circle cx="98" cy="96" r="30" fill="${C}"/><path d="M46 194c0-34 22-56 52-56s52 22 52 56a8 8 0 0 1-8 8H54a8 8 0 0 1-8-8z" fill="${C}"/>
    <circle cx="170" cy="108" r="24" fill="#FFA38A"/><path d="M160 202h44a8 8 0 0 0 8-8c0-30-18-48-42-48-8 0-14 2-20 5 8 11 12 25 12 43 0 3 0 5-2 8z" fill="#FFA38A"/>`],
  ecommerce: ['#0F766E', '#0A4B47', `
    <path d="M66 92h124l12 106a10 10 0 0 1-10 11H64a10 10 0 0 1-10-11z" fill="${C}"/>
    <path d="M94 112V86a34 34 0 0 1 68 0v26" fill="none" stroke="#FFC45A" stroke-width="13" stroke-linecap="round"/>
    <path d="M104 152a24 24 0 0 0 48 0" fill="none" stroke="#0F766E" stroke-width="10" stroke-linecap="round"/>`],
  'wedding-planning': ['#B3566F', '#7A3148', `
    <circle cx="102" cy="150" r="46" fill="none" stroke="#FFD27A" stroke-width="15"/>
    <circle cx="156" cy="150" r="46" fill="none" stroke="${C}" stroke-width="15"/>
    <path d="M129 113a46 46 0 0 1 19 37" fill="none" stroke="#FFD27A" stroke-width="15"/>
    <path d="M134 62h44l14 18-36 32-36-32z" fill="${C}"/><path d="M134 62l22 50 22-50M120 80h72" fill="none" stroke="#B3566F" stroke-width="4" stroke-linejoin="round"/>`],
  'meal-planning': ['#4B7A2F', '#2E4F1B', `
    <path d="M44 124h168c0 46-30 78-84 78s-84-32-84-78z" fill="${C}"/>
    <rect x="38" y="112" width="180" height="20" rx="10" fill="${D}"/>
    <path d="M98 110c-4-34 14-52 48-56 4 34-12 54-48 56z" fill="#A8DE6B"/><path d="M100 108c8-16 18-28 32-40" stroke="#4B7A2F" stroke-width="5" stroke-linecap="round" fill="none"/>
    <circle cx="166" cy="94" r="19" fill="#FF6B4A"/>`],
  'learning-and-tutoring': ['#1E4F8A', '#12325A', `
    <path d="M128 66l92 42-92 42-92-42z" fill="${C}" stroke="${C}" stroke-width="8" stroke-linejoin="round"/>
    <path d="M78 140v34c0 14 22 26 50 26s50-12 50-26v-34l-50 23z" fill="${D}"/>
    <path d="M206 112v48" stroke="#FFC247" stroke-width="9" stroke-linecap="round"/><circle cx="206" cy="172" r="13" fill="#FFC247"/>`],
  finance: ['#2D3142', '#171A26', `
    <g fill="${D}"><rect x="52" y="172" width="84" height="26" rx="13"/><rect x="52" y="112" width="84" height="26" rx="13"/></g>
    <g fill="${C}"><rect x="58" y="142" width="84" height="26" rx="13"/></g>
    <g fill="${D}"><rect x="146" y="172" width="64" height="26" rx="13"/></g>
    <circle cx="164" cy="104" r="42" fill="#F3B63F"/><path d="M179 92c-3-6-8-8-15-8-9 0-15 4-15 10 0 14 30 6 30 20 0 6-6 10-15 10-8 0-13-3-16-9M164 76v8M164 124v8" fill="none" stroke="#2D3142" stroke-width="7.5" stroke-linecap="round" stroke-linejoin="round"/>`],
};
module.exports.svg = (key, size = 256) => {
  const [a, b, art] = module.exports[key];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="${size}" height="${size}"><defs><linearGradient id="g-${key}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="256" height="256" rx="58" fill="url(#g-${key})"/>${art}</svg>`;
};
