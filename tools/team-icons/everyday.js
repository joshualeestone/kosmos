'use strict';
/* kosmos#11192: the third set: operations, home and family, plans, health and learning, money and paperwork. */
const C = '#F8F2E7';
const D = '#E3D9C8';
const bar = (x, y, w, f = D, h = 11) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="${f}"/>`;
const box = (x, y, w, h, r = 14, f = C) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${f}"/>`;
const dot = (x, y, r, f) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${f}"/>`;
const ring = (x, y, r, s, w) => `<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="${s}" stroke-width="${w}"/>`;
const pen = (d, s, w) => `<path d="${d}" fill="none" stroke="${s}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const fill = (d, f) => `<path d="${d}" fill="${f}" stroke="${f}" stroke-width="6" stroke-linejoin="round"/>`;
const tick = (x, y, r, f, s = C) => dot(x, y, r, f) + pen(`M${x - r * 0.42} ${y}l${r * 0.3} ${r * 0.34}l${r * 0.54} -${r * 0.64}`, s, r * 0.24);
const heart = (x, y, k, f) => `<path transform="translate(${x} ${y}) scale(${k})" d="M0 40c-34-22-48-38-48-56a24 24 0 0 1 48-8 24 24 0 0 1 48 8c0 18-14 34-48 56z" fill="${f}"/>`;
const house = (f) => fill('M128 54l74 62v84H54v-84z', f);
const person = (x, y, k, f) => `<g transform="translate(${x} ${y}) scale(${k})" fill="${f}"><circle cx="0" cy="-34" r="26"/><path d="M-46 50c0-30 18-50 46-50s46 20 46 50a8 8 0 0 1-8 8h-76a8 8 0 0 1-8-8z"/></g>`;
const gear = (x, y, r, f, hole) => [0, 45, 90, 135].map((a) => `<rect x="${x - r * 0.2}" y="${y - r * 1.32}" width="${r * 0.4}" height="${r * 2.64}" rx="${r * 0.1}" fill="${f}" transform="rotate(${a} ${x} ${y})"/>`).join('') + dot(x, y, r, f) + dot(x, y, r * 0.42, hole);

/* A medical cross here is always the icon's own colour: a red one on white is the protected Red Cross emblem. */
module.exports = {
  // Operations and people
  'business-automation': ['#36489E', '#1F2B66', gear(106, 112, 42, C, '#2E3E8B') + gear(172, 170, 27, '#FFC84A', '#253374')],
  'compliance-and-audit-preparation': ['#2C5F5D', '#173837', box(62, 58, 132, 150, 16) + box(96, 44, 64, 30, 10, D) + [104, 136, 168].map((y, i) => (i < 2 ? tick(88, y, 12, '#3FA58F') : ring(88, y, 10, D, 5)) + bar(112, y - 5, 62, D)).join('')],
  'contract-review-and-management': ['#5A2E4F', '#371A30', box(62, 46, 120, 162, 14) + bar(80, 70, 66, '#5A2E4F') + bar(80, 94, 84) + bar(80, 116, 84) + pen('M82 174c10-22 18-22 20-4 2 14 10 8 16-2 6 10 12 8 22 2', '#5A2E4F', 7) + fill('M160 176l44-58 18 14-44 58-24 10z', '#FFB547')],
  'demand-and-inventory-planning': ['#8A6A1F', '#57420F', box(48, 132, 74, 72, 8) + box(134, 132, 74, 72, 8, D) + box(91, 50, 74, 72, 8) + box(76, 132, 18, 28, 2, '#FF8A4C') + box(162, 132, 18, 28, 2, '#FF8A4C') + box(119, 50, 18, 28, 2, '#FF8A4C')],
  exec: ['#1E293B', '#0E1522', box(46, 92, 164, 110, 16) + pen('M100 90V76a12 12 0 0 1 12-12h32a12 12 0 0 1 12 12v14', C, 12) + '<path d="M46 108a16 16 0 0 1 16-16h132a16 16 0 0 1 16 16v30c-52 20-112 20-164 0z" fill="' + D + '"/>' + box(114, 136, 28, 28, 8, '#FFC84A')],
  logistics: ['#1C6E8C', '#0F4357', box(34, 88, 112, 84, 10) + fill('M152 112h38l26 32v28h-64z', D) + box(164, 120, 24, 22, 4, '#1C6E8C') + dot(78, 180, 21, '#FFB547') + dot(78, 180, 8, '#0F4357') + dot(178, 180, 21, '#FFB547') + dot(178, 180, 8, '#0F4357')],
  operations: ['#4A5568', '#2A3140', gear(128, 128, 54, C, '#3B4454') + dot(128, 128, 13, '#FF8A4C')],
  'process-improvement-and-documentation': ['#176B53', '#0B4031', box(46, 60, 60, 46, 12) + box(150, 60, 60, 46, 12, D) + box(150, 152, 60, 46, 12) + box(46, 152, 60, 46, 12, '#FFC84A') + pen('M112 83h26M180 112v28M144 175h-26', C, 9)],
  'procurement-and-vendor-management': ['#9A4A1E', '#612C0F', pen('M40 70h24l22 92h92l18-66H74', C, 14) + '<path d="M74 96h122l-18 66H86z" fill="' + C + '"/>' + dot(98, 192, 14, '#FFD15C') + dot(168, 192, 14, '#FFD15C') + pen('M112 128l14 14 26-28', '#9A4A1E', 10)],
  'project-management': ['#243B7A', '#14234D', box(42, 54, 172, 148, 16) + box(58, 72, 42, 112, 8, D) + box(107, 72, 42, 112, 8, D) + box(156, 72, 42, 112, 8, D) + box(64, 80, 30, 26, 5, '#FF7A59') + box(64, 112, 30, 26, 5) + box(113, 80, 30, 26, 5, '#FFC84A') + box(162, 80, 30, 26, 5, '#45B894') + box(162, 112, 30, 26, 5, '#45B894')],
  'property-management': ['#355E3B', '#1D3822', ring(92, 100, 34, C, 18) + pen('M116 124l74 74', C, 18) + pen('M166 174l18-18M186 194l16-16', C, 14) + dot(92, 100, 10, '#FFC84A')],
  'translation-and-localization': ['#2D4FA3', '#1A2F66', fill('M54 56h86a12 12 0 0 1 12 12v58a12 12 0 0 1-12 12H92l-26 24v-24H54a12 12 0 0 1-12-12V68a12 12 0 0 1 12-12z', C) + pen('M78 118l19-42 19 42M85 104h24', '#2D4FA3', 8)
    + fill('M120 152h76a14 14 0 0 1 14 14v30a14 14 0 0 1-14 14h-4v10l-16-10h-56a10 10 0 0 1-10-10v-38a10 10 0 0 1 10-10z', '#FFC84A') + pen('M138 172h44M160 164v8M174 172c-4 14-14 22-30 26M146 174c4 12 14 20 28 24', '#1A2F66', 6)],
  // Home and family
  family: ['#E0764A', '#9C4624', person(88, 138, 0.95, C) + person(168, 138, 0.95, D) + person(128, 168, 0.66, '#FFD15C')],
  'family-care-coordination': ['#3D7F86', '#215055', heart(128, 122, 1.55, C) + pen('M128 96v46M105 119h46', '#2F686E', 15)],
  'home-buying': ['#3C6EAF', '#214577', house(C) + ring(118, 140, 17, '#FFB547', 10) + pen('M134 140h40M166 140v14M152 140v10', '#FFB547', 10)],
  'home-renovation': ['#A8552B', '#6D3316', box(48, 58, 140, 44, 12) + pen('M188 80h18v38h-74v22', D, 10) + box(118, 136, 28, 70, 10, '#FFC84A')],
  'home-selling': ['#7C2F4B', '#4C1A2D', pen('M78 48v164M78 70h122', D, 13) + pen('M104 72v16M184 72v16', C, 6) + box(90, 88, 108, 74, 10) + fill('M144 100l26 22v28h-52v-28z', '#FF8A6B')],
  'moving-and-relocation': ['#6B4E9B', '#412D63', box(50, 102, 156, 104, 8) + fill('M50 102l22-38h112l22 38z', D) + box(114, 64, 28, 76, 2, '#FFC84A') + pen('M76 180v-22M68 166l8-9 8 9M100 180v-22M92 166l8-9 8 9', '#6B4E9B', 6)],
  'new-parent-planning': ['#5B8FB9', '#34607F', box(88, 102, 80, 104, 26) + box(80, 88, 96, 22, 9, '#FFC84A') + fill('M112 84c0-22 4-34 16-34s16 12 16 34z', D) + bar(88, 138, 30, '#5B8FB9', 8) + bar(88, 158, 22, '#5B8FB9', 8) + bar(88, 178, 30, '#5B8FB9', 8)],
  'pet-care-coordination': ['#B7791F', '#774B0C', fill('M128 124c28 0 50 30 50 54 0 20-18 24-30 20-12-5-28-5-40 0-12 4-30 0-30-20 0-24 22-54 50-54z', C) + [[70, 116, 17], [104, 82, 19], [152, 82, 19], [186, 116, 17]].map(([x, y, r]) => `<ellipse cx="${x}" cy="${y}" rx="${r * 0.85}" ry="${r * 1.15}" fill="${C}"/>`).join('') + heart(128, 160, 0.42, '#F2704E')],
  // Plans and projects
  'community-and-volunteer-coordination': ['#2F8F6B', '#1A5A42', dot(128, 128, 22, '#FFC84A') + [0, 72, 144, 216, 288].map((a) => `<g transform="rotate(${a} 128 128)">${dot(128, 52, 17, C)}${fill('M106 94c2-14 10-20 22-20s20 6 22 20z', C)}</g>`).join('')],
  'creative-projects': ['#B23A6E', '#6F1F43', fill('M44 104h168v92a12 12 0 0 1-12 12H56a12 12 0 0 1-12-12z', C) + `<g transform="rotate(-9 44 100)">${box(44, 68, 168, 30, 6, D)}${[60, 102, 144].map((x) => `<path d="M${x} 68h22l-14 30h-22z" fill="#B23A6E"/>`).join('')}</g>` + fill('M112 136v44l38-22z', '#FF8A4C')],
  'event-planning': ['#4B2E83', '#2C1952', fill('M84 106l70 66-92 32z', C) + pen('M80 146l30 42', '#FF7A59', 10) + pen('M140 110c0-24 10-36 30-44M164 136c18-12 32-14 48-8', '#FFC84A', 10) + dot(112, 66, 10, '#5FD6C0') + dot(200, 96, 10, '#FF7A59') + dot(196, 172, 10, '#5FD6C0') + dot(142, 60, 7, C)],
  life: ['#1F7A8C', '#0F4B57', box(52, 64, 152, 142, 16) + `<path d="M52 96V80a16 16 0 0 1 16-16h120a16 16 0 0 1 16 16v16z" fill="#FF8A5C"/>` + pen('M90 50v28M166 50v28', C, 12) + tick(128, 150, 34, '#1F7A8C')],
  'personal-research': ['#5C4A32', '#392C1B', fill('M128 78c-22-16-50-20-82-18v124c32-2 60 2 82 18z', C) + fill('M128 78c22-16 50-20 82-18v124c-32-2-60 2-82 18z', D) + ring(160, 124, 24, '#F2704E', 10) + pen('M178 142l18 18', '#F2704E', 13)],
  'shopping-and-product-research': ['#D05A7A', '#8B3049', fill('M60 92h92l8 112H52z', C) + pen('M82 108V82a24 24 0 0 1 48 0v26', D, 11) + fill('M180 78l12 25 27 4-20 19 5 27-24-13-24 13 5-27-20-19 27-4z', '#FFC84A')],
  'travel-and-vacation-planning': ['#2585C7', '#145180', `<g transform="rotate(40 128 128)">${fill('M128 40c10 0 14 14 14 28v34l64 40v18l-64-18v36l20 16v14l-34-10-34 10v-14l20-16v-36l-64 18v-18l64-40V68c0-14 4-28 14-28z', C)}</g>` + dot(66, 78, 20, '#FFC84A')],
  // Health, learning and work
  career: ['#334E8A', '#1C2E57', box(56, 48, 110, 158, 14) + dot(92, 86, 15, '#334E8A') + `<path d="M68 124a24 24 0 0 1 48 0z" fill="#334E8A"/>` + bar(124, 76, 28) + bar(124, 98, 28) + bar(74, 142, 74) + bar(74, 164, 74) + fill('M180 108l10 20 22 3-16 16 4 22-20-10-20 10 4-22-16-16 22-3z', '#FFC84A')],
  'college-and-scholarship-applications': ['#7B2D3B', '#4A1721', fill('M128 48l84 40H44z', C) + box(48, 94, 160, 14, 4, D) + [62, 98, 138, 174].map((x) => box(x, 114, 20, 66, 4)).join('') + box(44, 186, 168, 18, 5, D) + dot(128, 74, 10, '#FFC84A')],
  health: ['#2E9E7A', '#17614A', heart(128, 124, 1.6, C) + pen('M62 126h32l14-28 22 54 16-34 8 8h38', '#F2704E', 11)],
  'side-business': ['#E08A2E', '#975513', fill('M58 106h140v98H58z', C) + `<path d="M46 60h164l12 42H34z" fill="${D}"/>` + [34, 81, 128, 175].map((x, i) => `<path d="M${x} 102h47v8a23.500 23.500 0 0 1-47 0z" fill="${i % 2 ? C : '#C8452F'}"/>`).join('') + box(74, 146, 38, 58, 5, '#975513') + box(126, 146, 56, 34, 5, '#FFD98A')],
  // Money and paperwork
  'estate-and-legacy-organization': ['#4F4A3A', '#2D2A1F', box(116, 138, 24, 70, 6, D) + dot(128, 88, 42, C) + dot(88, 122, 32, C) + dot(168, 122, 32, C) + dot(106, 104, 9, '#E9A23B') + dot(150, 96, 9, '#E9A23B') + dot(134, 126, 9, '#E9A23B') + box(72, 202, 112, 10, 5, D)],
  'healthcare-administration': ['#2F7FB8', '#1A4E75', box(58, 58, 140, 150, 16) + box(96, 44, 64, 28, 10, D) + pen('M128 92v44M106 114h44', '#2F7FB8', 15) + bar(80, 158, 96) + bar(80, 180, 64)],
  'insurance-comparison-and-claims': ['#3B5BA9', '#213769', `<path d="M36 134a92 92 0 0 1 184 0c-14-14-32-14-46 0-14-14-32-14-46 0-14-14-32-14-46 0-14-14-32-14-46 0z" fill="${C}"/>` + `<path d="M82 134c0-44 16-76 46-92 30 16 46 48 46 92-14-14-32-14-46 0-14-14-32-14-46 0z" fill="${D}"/>` + pen('M128 130v58a18 18 0 0 0 36 0', '#FFC84A', 12)],
  money: ['#27785A', '#134934', box(44, 78, 164, 122, 18) + fill('M60 76l104-26 8 26z', D) + box(150, 116, 66, 44, 14, '#FFC84A') + dot(174, 138, 9, '#134934')],
  'retirement-planning': ['#D9803A', '#8E4A1A', dot(128, 112, 38, '#FFD98A') + pen('M128 46v-4M74 66l-4-4M182 66l4-4', '#FFD98A', 11) + `<path d="M34 138c32-16 62-16 94 0s62 16 94 0v36c-32 16-62 16-94 0s-62-16-94 0z" fill="${C}"/>` + pen('M60 200c22-10 46-10 68 0s46 10 68 0', D, 11)],
  'tax-preparation-organization': ['#5E3C78', '#38214B', fill('M52 76h54l14 18h84v108H52z', D) + box(76, 56, 104, 110, 10) + bar(92, 76, 56, '#5E3C78') + bar(92, 98, 72) + fill('M46 122h164l-10 82H56z', '#FFC84A') + pen('M108 178l40-32', '#38214B', 10) + dot(108, 148, 9, '#38214B') + dot(148, 178, 9, '#38214B')],
};
