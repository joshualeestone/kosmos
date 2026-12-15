'use strict';
/* kosmos#11192: the second set. Same rules as icons.js: one deep ground, one cream object, one accent. */
const C = '#F8F2E7';
const D = '#E3D9C8';
const bar = (x, y, w, f = D, h = 11) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="${f}"/>`;
const box = (x, y, w, h, r = 14, f = C) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${f}"/>`;
const dot = (x, y, r, f) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${f}"/>`;
const ring = (x, y, r, s, w) => `<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="${s}" stroke-width="${w}"/>`;
const pen = (d, s, w) => `<path d="${d}" fill="none" stroke="${s}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const fill = (d, f) => `<path d="${d}" fill="${f}" stroke="${f}" stroke-width="6" stroke-linejoin="round"/>`;
const tick = (x, y, r, f, s = C) => dot(x, y, r, f) + pen(`M${x - r * 0.42} ${y}l${r * 0.3} ${r * 0.34}l${r * 0.54} -${r * 0.64}`, s, r * 0.24);
const glass = (x, y, r, s, w) => ring(x, y, r, s, w) + pen(`M${x + r * 0.78} ${y + r * 0.78}l${r * 0.75} ${r * 0.75}`, s, w * 1.35);

module.exports = {
  // Marketing and sales
  'branding-and-design': ['#8A3FA0', '#57246A', fill('M128 48c-46 0-82 34-82 78s34 80 76 80c12 0 18-8 18-17 0-12-8-14-8-24s8-16 20-16h22c20 0 34-14 34-34 0-40-36-67-80-67z', C)
    + dot(88, 124, 13, '#FF7A59') + dot(106, 90, 13, '#FFC84A') + dot(146, 84, 13, '#4CC3A5') + dot(176, 112, 13, '#5B8DEF')],
  'business-development': ['#14615F', '#0B3B3A', pen('M44 150a84 84 0 0 1 168 0', C, 15) + pen('M86 150V84M128 150V68M170 150V84', D, 8) + box(34, 146, 188, 20, 10) + box(62, 166, 20, 38, 5, D) + box(174, 166, 20, 38, 5, D) + dot(128, 66, 16, '#FFB547')],
  'campaign-and-product-launch': ['#D2462E', '#8F2818', fill('M128 44c26 22 36 50 32 88l-12 30h-40l-12-30c-4-38 6-66 32-88z', C) + dot(128, 106, 15, '#D2462E')
    + fill('M92 128l-24 28v26l30-18z', D) + fill('M164 128l24 28v26l-30-18z', D) + fill('M114 174h28l-14 40z', '#FFC84A')],
  content: ['#2F4858', '#1A2B36', fill('M66 190l10-40 84-84 30 30-84 84z', C) + fill('M66 190l10-40 30 30z', D) + pen('M146 80l30 30', '#2F4858', 6) + pen('M124 204h76', '#FF9F5A', 13)],
  'email-marketing': ['#3D5AF1', '#2338A8', box(44, 76, 168, 118, 16) + pen('M54 90l74 58 74-58', '#3D5AF1', 10) + dot(198, 78, 27, '#FF6F61') + fill('M190 78h16M198 70v16', '#FF6F61') + pen('M189 78h18M198 69v18', C, 7)],
  'paid-advertising': ['#1F3D7A', '#12254D', ring(116, 136, 72, C, 13) + ring(116, 136, 40, D, 13) + dot(116, 136, 14, '#FF7043') + pen('M116 136l66-66', '#FF7043', 11) + fill('M178 46l6 26 26 6-20 20-24-8-8-24z', '#FF7043')],
  'proposal-and-rfp': ['#6B2737', '#421420', box(64, 46, 106, 150, 14, D) + box(80, 60, 106, 150, 14) + bar(98, 82, 58, '#6B2737') + bar(98, 106, 70) + bar(98, 128, 70) + bar(98, 150, 44) + fill('M160 168h36v40l-18-12-18 12z', '#FFC84A')],
  'public-relations': ['#234E70', '#132F46', box(44, 64, 150, 134, 14) + `<path d="M194 96h18v84a18 18 0 0 1-36 0z" fill="${D}"/>` + box(62, 82, 52, 44, 8, '#FF8552') + bar(126, 84, 50, '#234E70') + bar(126, 106, 50) + bar(62, 142, 114) + bar(62, 164, 84)],
  'seo-and-website-optimization': ['#0E7C5A', '#084C37', glass(112, 112, 56, C, 17) + box(84, 116, 13, 22, 5, '#FFD15C') + box(105, 100, 13, 38, 5, '#FFD15C') + box(126, 86, 13, 52, 5, '#FFD15C')],
  social: ['#C2386B', '#822047', fill('M62 70h104a14 14 0 0 1 14 14v56a14 14 0 0 1-14 14h-56l-32 30v-30H62a14 14 0 0 1-14-14V84a14 14 0 0 1 14-14z', C)
    + `<path d="M114 138c-20-14-30-24-30-36a15 15 0 0 1 30-5 15 15 0 0 1 30 5c0 12-10 22-30 36z" fill="#C2386B"/>` + dot(194, 178, 25, '#FFC84A') + pen('M184 178h20M194 168v20', '#822047', 7)],
  // Customers
  'customer-insights': ['#4A4E9E', '#2B2E66', fill('M60 58h136a14 14 0 0 1 14 14v76a14 14 0 0 1-14 14h-66l-36 32v-32H60a14 14 0 0 1-14-14V72a14 14 0 0 1 14-14z', C)
    + box(76, 112, 18, 30, 6, D) + box(106, 92, 18, 50, 6, D) + box(136, 78, 18, 64, 6, '#FF8A4C') + box(166, 100, 18, 42, 6, D)],
  'customer-success-and-onboarding': ['#167A8B', '#0C4B57', box(48, 164, 48, 42, 8, D) + box(104, 130, 48, 76, 8, C) + box(160, 94, 48, 112, 8, D) + pen('M184 90V46', C, 9) + fill('M186 48h34l-10 12 10 12h-34z', '#FFC84A')],
  frontdesk: ['#8B5A2B', '#573515', fill('M60 160a68 68 0 0 1 136 0z', C) + box(44, 168, 168, 24, 12, D) + dot(128, 82, 12, '#FFD15C') + pen('M84 146a46 46 0 0 1 28-28', '#FFD15C', 9)],
  'tech-support': ['#33415C', '#1B2439', box(46, 58, 164, 112, 14) + box(60, 72, 136, 84, 6, '#33415C') + box(112, 170, 32, 22, 2, D) + box(86, 190, 84, 14, 7, D)
    + pen('M106 136l34-34', '#5FD6C0', 13) + ring(150, 92, 13, '#5FD6C0', 9)],
  // Money
  'board-and-investor-reporting': ['#1D2F4F', '#0F1B30', box(44, 52, 168, 112, 12) + pen('M128 164v22M128 186l-34 22M128 186l34 22', D, 10) + dot(96, 108, 30, D) + '<path d="M96 108V78a30 30 0 0 1 30 30z" fill="#E9B44C"/>' + bar(144, 88, 50, '#1D2F4F') + bar(144, 110, 50) + bar(144, 132, 32)],
  fundraising: ['#A63D57', '#6B2135', fill('M128 128c-34-22-48-38-48-56a24 24 0 0 1 48-8 24 24 0 0 1 48 8c0 18-14 34-48 56z', '#FFC2A8') + fill('M40 160h44l30 12h32a10 10 0 0 1 0 22h-30 34l44-22a12 12 0 0 1 12 20l-54 26H92l-52-16z', C)],
  'pricing-and-packaging': ['#3F6B4F', '#244231', fill('M56 62h66l86 86-60 60-92-86z', C) + dot(90, 96, 13, '#3F6B4F') + pen('M122 150l30-30M142 168l26-26', '#FF8A4C', 11)],
  // Technology
  cybersecurity: ['#1B3A4B', '#0D1F29', fill('M128 46l72 26v50c0 44-30 74-72 88-42-14-72-44-72-88V72z', C) + '<path d="M128 46l72 26v50c0 44-30 74-72 88z" fill="' + D + '"/>' + box(100, 116, 56, 46, 10, '#1B3A4B') + pen('M112 116v-14a16 16 0 0 1 32 0v14', '#1B3A4B', 9) + dot(128, 138, 8, '#5FE0B7')],
  'quality-assurance-and-testing': ['#7B4FB5', '#4B2C78', fill('M104 54h48M112 54v50l-50 82a14 14 0 0 0 12 20h108a14 14 0 0 0 12-20l-50-82V54z', C) + '<path d="M92 142h72l28 44a12 12 0 0 1-10 18H74a12 12 0 0 1-10-18z" fill="#5FD6A8"/>' + pen('M104 174l16 16 32-36', C, 11)],
  software: ['#232946', '#11142A', box(40, 58, 176, 140, 16) + pen('M98 100l-28 28 28 28M158 100l28 28-28 28', '#232946', 13) + pen('M138 92l-20 72', '#FF7A59', 12)],
  // Strategy and research
  'business-planning-and-startup': ['#2E6F40', '#194225', fill('M74 152h108l-12 56H86z', C) + box(64, 142, 128, 22, 10, D) + pen('M128 142V92', '#A8DE6B', 11) + fill('M126 100c-34 4-52-12-54-42 34-2 52 12 54 42z', '#A8DE6B') + fill('M130 84c0-26 16-42 48-42 0 30-16 44-48 42z', '#C9F08F')],
  'business-strategy': ['#37323E', '#1D1A22', box(78, 186, 100, 20, 8, D) + fill('M96 178c4-26 12-40 14-62h36c2 22 10 36 14 62z', C) + box(102, 98, 52, 18, 8, D) + dot(128, 76, 27, C) + pen('M122 70a10 10 0 0 1 12-2', '#FFB547', 7)],
  'competitive-intelligence': ['#7A2F24', '#481911', box(52, 90, 60, 108, 24) + box(144, 90, 60, 108, 24) + box(64, 62, 36, 40, 10, D) + box(156, 62, 36, 40, 10, D) + box(108, 108, 40, 28, 8, D) + dot(82, 170, 18, '#FFC84A') + dot(174, 170, 18, '#FFC84A')],
  'data-analysis': ['#0B5C7D', '#063A50', dot(116, 138, 70, C) + '<path d="M116 138V68a70 70 0 0 1 66 94z" fill="' + D + '"/>' + '<path d="M134 120V48a72 72 0 0 1 72 72z" fill="#FF8A4C"/>'],
  'due-diligence': ['#4C5B3A', '#2C3621', fill('M46 72h56l16 18h92v108H46z', D) + box(46, 104, 164, 96, 12, C) + glass(120, 144, 26, '#4C5B3A', 10) + dot(120, 144, 9, '#F2704E')],
  'market-research': ['#5B3F8F', '#372359', dot(116, 120, 68, C) + pen('M48 120h136M116 52c-36 40-36 96 0 136M116 52c36 40 36 96 0 136', D, 8) + dot(182, 178, 30, '#FFC84A') + pen('M172 190v-10M182 190v-22M192 190v-16', '#372359', 7)],
  'product-strategy-and-management': ['#B4642A', '#743B14', fill('M128 50l74 36-74 36-74-36z', C) + fill('M54 122l74 36 74-36v8l-74 36-74-36z', D) + fill('M54 160l74 36 74-36v8l-74 36-74-36z', '#FFD27A')],
  'real-estate-investment-research': ['#2A5674', '#163248', box(56, 62, 72, 144, 8) + box(138, 106, 62, 100, 8, D) + [80, 106, 132, 158].map((y) => box(70, y, 16, 15, 4, '#2A5674') + box(98, y, 16, 15, 4, '#2A5674')).join('') + box(152, 122, 13, 14, 4, '#2A5674') + box(174, 122, 13, 14, 4, '#2A5674')
    + dot(176, 178, 28, '#F3B63F') + pen('M164 186l10-12 8 7 10-14', '#163248', 7)],
};
