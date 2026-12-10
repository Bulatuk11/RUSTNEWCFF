import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '../public/assets/icons');

// Shared rich Rust-style SVG material definitions (included cleanly per SVG)
const DEFS = `
  <defs>
    <filter id="ds" x="-15%" y="-15%" width="130%" height="130%">
      <feDropShadow dx="0" dy="1.8" stdDeviation="1.5" flood-color="#05070a" flood-opacity="0.72"/>
    </filter>
    <linearGradient id="wood" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#c9854c"/>
      <stop offset="50%" stop-color="#8b4f26"/>
      <stop offset="100%" stop-color="#4e2910"/>
    </linearGradient>
    <linearGradient id="woodLight" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#e7be89"/>
      <stop offset="55%" stop-color="#bd8449"/>
      <stop offset="100%" stop-color="#7c4b23"/>
    </linearGradient>
    <linearGradient id="steel" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#dbe2ea"/>
      <stop offset="45%" stop-color="#7b8796"/>
      <stop offset="100%" stop-color="#2b3340"/>
    </linearGradient>
    <linearGradient id="darkMetal" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#647080"/>
      <stop offset="48%" stop-color="#333c48"/>
      <stop offset="100%" stop-color="#171c23"/>
    </linearGradient>
    <linearGradient id="gunmetal" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#9aa6b5"/>
      <stop offset="45%" stop-color="#4b5563"/>
      <stop offset="100%" stop-color="#181e27"/>
    </linearGradient>
    <linearGradient id="rustIron" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#a86442"/>
      <stop offset="50%" stop-color="#6f4331"/>
      <stop offset="100%" stop-color="#382520"/>
    </linearGradient>
    <linearGradient id="brass" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#fef08a"/>
      <stop offset="50%" stop-color="#d99b1e"/>
      <stop offset="100%" stop-color="#7c4e09"/>
    </linearGradient>
    <linearGradient id="copper" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#fdba74"/>
      <stop offset="50%" stop-color="#c25921"/>
      <stop offset="100%" stop-color="#6a280b"/>
    </linearGradient>
    <linearGradient id="rope" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#dfc293"/>
      <stop offset="55%" stop-color="#ad8651"/>
      <stop offset="100%" stop-color="#684a26"/>
    </linearGradient>
    <linearGradient id="burlap" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#d2b68a"/>
      <stop offset="55%" stop-color="#9e7f54"/>
      <stop offset="100%" stop-color="#5d462b"/>
    </linearGradient>
    <linearGradient id="stone" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#cbd2da"/>
      <stop offset="50%" stop-color="#7e8792"/>
      <stop offset="100%" stop-color="#3f4650"/>
    </linearGradient>
    <linearGradient id="sulfurG" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#fef9c3"/>
      <stop offset="45%" stop-color="#eab308"/>
      <stop offset="100%" stop-color="#854d0e"/>
    </linearGradient>
    <linearGradient id="hqmG" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#bae6fd"/>
      <stop offset="45%" stop-color="#64748b"/>
      <stop offset="100%" stop-color="#1e293b"/>
    </linearGradient>
    <linearGradient id="military" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#6e8050"/>
      <stop offset="55%" stop-color="#455233"/>
      <stop offset="100%" stop-color="#222a19"/>
    </linearGradient>
    <linearGradient id="hazmatG" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#fde047"/>
      <stop offset="55%" stop-color="#ca8a04"/>
      <stop offset="100%" stop-color="#713f12"/>
    </linearGradient>
    <linearGradient id="medRed" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#f87171"/>
      <stop offset="55%" stop-color="#dc2626"/>
      <stop offset="100%" stop-color="#7f1d1d"/>
    </linearGradient>
    <linearGradient id="medGreen" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#6ee7b7"/>
      <stop offset="50%" stop-color="#10b981"/>
      <stop offset="100%" stop-color="#065f46"/>
    </linearGradient>
    <linearGradient id="blueGlass" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#bae6fd"/>
      <stop offset="50%" stop-color="#38bdf8"/>
      <stop offset="100%" stop-color="#0369a1"/>
    </linearGradient>
    <linearGradient id="meatG" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#e0665c"/>
      <stop offset="55%" stop-color="#a8322b"/>
      <stop offset="100%" stop-color="#5c1714"/>
    </linearGradient>
    <linearGradient id="cookedG" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#b46b42"/>
      <stop offset="55%" stop-color="#753a1d"/>
      <stop offset="100%" stop-color="#3a190a"/>
    </linearGradient>
    <linearGradient id="boneG" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#faf5e8"/>
      <stop offset="60%" stop-color="#d6cbb5"/>
      <stop offset="100%" stop-color="#8c806a"/>
    </linearGradient>
    <linearGradient id="bpBlue" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#3b82f6"/>
      <stop offset="55%" stop-color="#1d4ed8"/>
      <stop offset="100%" stop-color="#1e3a8a"/>
    </linearGradient>
    <linearGradient id="leatherG" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#a8653c"/>
      <stop offset="55%" stop-color="#6d3a1c"/>
      <stop offset="100%" stop-color="#3a1d0b"/>
    </linearGradient>
    <linearGradient id="kc_green" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#4ade80"/>
      <stop offset="60%" stop-color="#16a34a"/>
      <stop offset="100%" stop-color="#14532d"/>
    </linearGradient>
    <linearGradient id="kc_blue" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#60a5fa"/>
      <stop offset="60%" stop-color="#2563eb"/>
      <stop offset="100%" stop-color="#1e3a8a"/>
    </linearGradient>
    <linearGradient id="kc_red" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#f87171"/>
      <stop offset="60%" stop-color="#dc2626"/>
      <stop offset="100%" stop-color="#7f1d1d"/>
    </linearGradient>
  </defs>`;

function wrap(body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64" fill="none">${DEFS}<g filter="url(#ds)">${body}</g></svg>\n`;
}

// Keycard generator
function keycardSvg(cTop, cBot, badge, labelColor) {
  return `
    <g transform="rotate(-12 32 32)">
      <rect x="10" y="16" width="44" height="30" rx="3.5" fill="url(#${badge})" stroke="#0b0e12" stroke-width="2"/>
      <rect x="11.5" y="17.5" width="41" height="27" rx="2.5" stroke="#ffffff" stroke-opacity="0.24" stroke-width="1"/>
      <rect x="10" y="21" width="44" height="5.5" fill="#11161d"/>
      <rect x="15" y="31" width="9" height="7" rx="1.2" fill="url(#brass)" stroke="#78350f" stroke-width="0.8"/>
      <path d="M15 34.5h9M19.5 31v7" stroke="#78350f" stroke-width="0.7"/>
      <rect x="28" y="31" width="20" height="2.6" rx="1" fill="${cTop}" opacity="0.85"/>
      <rect x="28" y="36" width="13" height="2.2" rx="1" fill="${cBot}" opacity="0.75"/>
      <circle cx="46" cy="37" r="2.2" fill="${labelColor}"/>
    </g>`;
}

const ICONS = {
  _fallback: `
    <rect x="13" y="13" width="38" height="38" rx="6" fill="url(#darkMetal)" stroke="#0c0f14" stroke-width="2.2"/>
    <path d="M18 18h28v28H18z" stroke="#ffffff" stroke-opacity="0.12" stroke-width="1"/>
    <path d="M26 25c0-3.5 2.7-6 6.2-6 3.6 0 6 2.3 6 5.4 0 2.6-1.6 4-3.7 5.1-1.6.9-2.2 1.8-2.2 3.5v1" stroke="#e2e8f0" stroke-width="3.2" stroke-linecap="round"/>
    <circle cx="32.3" cy="40.5" r="2.1" fill="#f59e0b"/>`,

  // ==================== RESOURCES ====================
  wood: `
    <g transform="rotate(-14 32 32)">
      <rect x="9" y="31" width="36" height="14" rx="5" fill="url(#wood)" stroke="#1d0e04" stroke-width="2"/>
      <ellipse cx="42" cy="38" rx="4.2" ry="6.8" fill="url(#woodLight)" stroke="#2e1505" stroke-width="1.4"/>
      <rect x="17" y="17" width="38" height="14" rx="5" fill="url(#wood)" stroke="#1d0e04" stroke-width="2"/>
      <ellipse cx="51" cy="24" rx="4.4" ry="6.8" fill="url(#woodLight)" stroke="#2e1505" stroke-width="1.4"/>
      <circle cx="51" cy="24" r="1.8" fill="#7c4119"/>
      <path d="M19 22h21M22 26h14M13 36h18M16 40h12" stroke="#3c1b07" stroke-width="1.5" stroke-linecap="round"/>
      <path d="M16 19.5h28" stroke="#f5cfa0" stroke-opacity="0.32" stroke-width="1.2" stroke-linecap="round"/>
    </g>`,

  stone: `
    <path d="M14 45L10 29l11-14 18-3 15 14-3 19-16 6z" fill="url(#stone)" stroke="#11161d" stroke-width="2.2" stroke-linejoin="round"/>
    <path d="M21 15l12 9 12-5M33 24l-4 17-15 4M33 24l18 2M29 41l15 7" stroke="#1e242d" stroke-width="1.5" stroke-linejoin="round"/>
    <polygon points="21,15 39,12 45,19 33,24" fill="#e2e8f0" fill-opacity="0.28"/>
    <polygon points="10,29 21,15 33,24 29,41 14,45" fill="#0f172a" fill-opacity="0.16"/>`,

  metal_ore: `
    <path d="M13 46L10 30l12-16 17-2 15 15-4 19-17 5z" fill="url(#stone)" stroke="#11161d" stroke-width="2.2" stroke-linejoin="round"/>
    <path d="M22 14l9 11 14-3M31 25l-3 16" stroke="#1e293b" stroke-width="1.4"/>
    <polygon points="19,26 27,21 31,29 22,34" fill="url(#copper)" stroke="#431407" stroke-width="1.1"/>
    <polygon points="36,19 46,21 48,30 38,31" fill="url(#rustIron)" stroke="#29120a" stroke-width="1.1"/>
    <polygon points="29,37 39,34 42,43 31,45" fill="url(#copper)" stroke="#431407" stroke-width="1.1"/>`,

  metal_frag: `
    <polygon points="10,36 22,22 39,26 32,42 15,47" fill="url(#steel)" stroke="#0f172a" stroke-width="2" stroke-linejoin="round"/>
    <polygon points="26,18 44,14 54,28 40,37 25,30" fill="url(#gunmetal)" stroke="#0f172a" stroke-width="2" stroke-linejoin="round"/>
    <polygon points="31,40 48,32 54,44 37,51" fill="url(#steel)" stroke="#0f172a" stroke-width="2" stroke-linejoin="round"/>
    <path d="M23 24l12 4M30 20l13-2M35 41l12-5" stroke="#ffffff" stroke-opacity="0.5" stroke-width="1.2" stroke-linecap="round"/>`,

  hqm_ore: `
    <path d="M13 46L11 30l11-16 17-2 14 14-3 20-16 5z" fill="url(#darkMetal)" stroke="#090d12" stroke-width="2.2" stroke-linejoin="round"/>
    <polygon points="20,21 30,17 34,26 23,31" fill="url(#hqmG)" stroke="#0f172a" stroke-width="1.2"/>
    <polygon points="36,24 47,20 49,31 38,35" fill="url(#blueGlass)" stroke="#082f49" stroke-width="1.1"/>
    <polygon points="25,36 37,35 40,45 27,46" fill="url(#hqmG)" stroke="#0f172a" stroke-width="1.1"/>
    <path d="M22 22l7-2M38 25l7-2" stroke="#e0f2fe" stroke-width="1.3" stroke-linecap="round"/>`,

  hqm: `
    <g transform="translate(0, 2)">
      <path d="M10 38l8-15h24l12 10-8 14H20z" fill="url(#hqmG)" stroke="#0c131d" stroke-width="2.1" stroke-linejoin="round"/>
      <polygon points="18,23 42,23 48,30 24,30" fill="#cbd5e1"/>
      <polygon points="24,30 48,30 46,47 20,47" fill="#334155" fill-opacity="0.45"/>
      <path d="M20 25h20M14 37h28" stroke="#e0f2fe" stroke-opacity="0.55" stroke-width="1.2" stroke-linecap="round"/>
      <path d="M28 19l6-6h18l6 9-6 7H34z" fill="url(#steel)" stroke="#0f172a" stroke-width="1.8" stroke-linejoin="round"/>
      <polygon points="34,13 52,13 55,18 37,18" fill="#e2e8f0" fill-opacity="0.7"/>
    </g>`,

  sulfur_ore: `
    <path d="M13 46L10 30l12-16 17-2 15 15-4 19-17 5z" fill="url(#stone)" stroke="#11161d" stroke-width="2.2" stroke-linejoin="round"/>
    <polygon points="19,25 29,18 33,28 23,34" fill="url(#sulfurG)" stroke="#713f12" stroke-width="1.2"/>
    <polygon points="36,21 47,23 48,33 37,33" fill="url(#sulfurG)" stroke="#713f12" stroke-width="1.2"/>
    <polygon points="26,37 39,35 42,45 28,46" fill="url(#sulfurG)" stroke="#713f12" stroke-width="1.2"/>
    <path d="M22 24l6-3M38 24l6 1" stroke="#fef9c3" stroke-width="1.3" stroke-linecap="round"/>`,

  sulfur: `
    <polygon points="24,14 40,12 46,24 38,34 22,31" fill="url(#sulfurG)" stroke="#422006" stroke-width="1.9" stroke-linejoin="round"/>
    <polygon points="11,36 23,26 35,34 31,49 14,48" fill="url(#sulfurG)" stroke="#422006" stroke-width="1.9" stroke-linejoin="round"/>
    <polygon points="32,33 48,27 54,40 44,51 31,48" fill="url(#sulfurG)" stroke="#422006" stroke-width="1.9" stroke-linejoin="round"/>
    <path d="M25 18l11-2M16 36l6-6M36 37l10-5" stroke="#fef9c3" stroke-width="1.4" stroke-linecap="round"/>`,

  coal: `
    <polygon points="19,20 35,13 47,23 41,36 22,35" fill="#1e222a" stroke="#05070a" stroke-width="2.1" stroke-linejoin="round"/>
    <polygon points="11,38 22,29 36,36 31,50 15,49" fill="#282d37" stroke="#05070a" stroke-width="2.1" stroke-linejoin="round"/>
    <polygon points="33,36 47,29 53,42 44,51 32,48" fill="#161920" stroke="#05070a" stroke-width="2.1" stroke-linejoin="round"/>
    <path d="M23 20l9-4 7 6M15 39l6-6M36 39l8-4" stroke="#64748b" stroke-opacity="0.55" stroke-width="1.3" stroke-linecap="round"/>`,

  gunpowder: `
    <path d="M10 47c4-14 13-25 22-25s18 11 22 25c-8 4-36 4-44 0z" fill="#2a2f3a" stroke="#090c10" stroke-width="2.2" stroke-linejoin="round"/>
    <path d="M18 42c4-9 9-15 14-15s10 6 14 15" stroke="#475569" stroke-width="1.4" stroke-linecap="round"/>
    <circle cx="24" cy="40" r="1.4" fill="#94a3b8"/>
    <circle cx="32" cy="31" r="1.4" fill="#cbd5e1"/>
    <circle cx="38" cy="42" r="1.4" fill="#94a3b8"/>
    <circle cx="30" cy="44" r="1.3" fill="#64748b"/>`,

  cloth: `
    <path d="M13 24c10-9 22-3 31-10l9 13c-11 9-20 3-31 11z" fill="url(#burlap)" stroke="#23180c" stroke-width="2" stroke-linejoin="round"/>
    <path d="M11 38c11-9 21-3 33-11l9 13c-11 10-22 3-32 11z" fill="#e5d4b3" stroke="#23180c" stroke-width="2" stroke-linejoin="round"/>
    <path d="M19 37c8-4 17-1 26-7M22 43c8-4 16-2 23-6" stroke="#8b6f47" stroke-width="1.3" stroke-linecap="round"/>`,

  leather: `
    <path d="M16 14c7 4 15 4 22 0l8 5-4 12 6 14-10 6c-6-3-12-3-18 0l-10-6 6-14-4-12z" fill="url(#leatherG)" stroke="#1e0f06" stroke-width="2.2" stroke-linejoin="round"/>
    <path d="M22 22c6 3 14 3 20 0M24 31c5 2 11 2 16 0M22 41c6-2 14-2 20 0" stroke="#c27a4e" stroke-opacity="0.45" stroke-width="1.4" stroke-linecap="round"/>`,

  fat: `
    <path d="M22 17c7-4 18-1 23 6 5 7 3 19-5 24-9 5-22 3-26-5-4-8 1-21 8-25z" fill="#fef3c7" stroke="#451a03" stroke-width="2.1"/>
    <path d="M20 28c6-5 15-4 19 2 3 5 1 11-5 14" stroke="#f59e0b" stroke-opacity="0.5" stroke-width="2" stroke-linecap="round"/>
    <ellipse cx="26" cy="24" rx="5" ry="2.5" transform="rotate(-25 26 24)" fill="#ffffff" fill-opacity="0.7"/>`,

  bones: `
    <g transform="rotate(-32 32 32)">
      <path d="M18 27h28v10H18z" fill="url(#boneG)"/>
      <circle cx="16" cy="26" r="5" fill="url(#boneG)" stroke="#292218" stroke-width="1.8"/>
      <circle cx="16" cy="38" r="5" fill="url(#boneG)" stroke="#292218" stroke-width="1.8"/>
      <circle cx="48" cy="26" r="5" fill="url(#boneG)" stroke="#292218" stroke-width="1.8"/>
      <circle cx="48" cy="38" r="5" fill="url(#boneG)" stroke="#292218" stroke-width="1.8"/>
      <rect x="17" y="27" width="30" height="10" fill="url(#boneG)"/>
      <path d="M18 27h28M18 37h28" stroke="#292218" stroke-width="1.8"/>
      <path d="M22 30h20" stroke="#ffffff" stroke-opacity="0.6" stroke-width="1.4" stroke-linecap="round"/>
    </g>`,

  fuel: `
    <path d="M16 18h24l8 8v25H16z" fill="url(#medRed)" stroke="#1a0909" stroke-width="2.2" stroke-linejoin="round"/>
    <path d="M22 18v-5h12v5" stroke="#1a0909" stroke-width="2.2" stroke-linejoin="round"/>
    <rect x="24" y="13" width="8" height="5" fill="#991b1b" stroke="#1a0909" stroke-width="1.6"/>
    <path d="M40 18l8-6 4 4-4 6" fill="#dc2626" stroke="#1a0909" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M22 29l20 16M42 29L22 45" stroke="#7f1d1d" stroke-width="2.6" stroke-linecap="round"/>
    <path d="M20 22h18" stroke="#fecaca" stroke-opacity="0.45" stroke-width="1.5" stroke-linecap="round"/>`,

  scrap: `
    <circle cx="24" cy="28" r="9" fill="url(#rustIron)" stroke="#140c09" stroke-width="2"/>
    <circle cx="24" cy="28" r="3.5" fill="#181c22"/>
    <path d="M24 16v4M24 36v4M12 28h4M32 28h4M16 20l3 3M29 33l3 3M32 20l-3 3M19 33l-3 3" stroke="#6f4331" stroke-width="3" stroke-linecap="round"/>
    <rect x="31" y="34" width="21" height="8" rx="2" transform="rotate(-18 41 38)" fill="url(#steel)" stroke="#0f172a" stroke-width="1.8"/>
    <path d="M28 45h22v5H28z" fill="url(#brass)" stroke="#422006" stroke-width="1.6"/>
    <circle cx="43" cy="20" r="5" fill="url(#steel)" stroke="#0f172a" stroke-width="1.8"/>
    <circle cx="43" cy="20" r="1.8" fill="#181c22"/>`,

  tech_trash: `
    <rect x="12" y="15" width="40" height="34" rx="4" fill="#166534" stroke="#052e16" stroke-width="2.2"/>
    <rect x="18" y="21" width="14" height="14" rx="1.5" fill="#18181b" stroke="#94a3b8" stroke-width="1.2"/>
    <circle cx="41" cy="26" r="5" fill="url(#copper)" stroke="#431407" stroke-width="1.4"/>
    <rect x="36" y="36" width="11" height="7" rx="1" fill="url(#brass)" stroke="#422006" stroke-width="1.2"/>
    <path d="M18 40h12M18 44h10M15 24h3M15 28h3M15 32h3" stroke="#fde047" stroke-width="1.5" stroke-linecap="round"/>`,

  // ==================== COMPONENTS ====================
  gears: `
    <g transform="translate(-3, -2)">
      <circle cx="28" cy="28" r="11" fill="url(#steel)" stroke="#0f172a" stroke-width="2"/>
      <path d="M28 12v5M28 39v5M12 28h5M39 28h5M16.5 16.5l3.5 3.5M36 36l3.5 3.5M39.5 16.5L36 20M20 36l-3.5 3.5" stroke="#94a3b8" stroke-width="4.5" stroke-linecap="round"/>
      <circle cx="28" cy="28" r="10.5" fill="url(#steel)" stroke="#0f172a" stroke-width="1.8"/>
      <circle cx="28" cy="28" r="4.2" fill="#14181f" stroke="#0f172a" stroke-width="1.5"/>
    </g>
    <g transform="translate(15, 16) scale(0.66)">
      <path d="M28 12v5M28 39v5M12 28h5M39 28h5M16.5 16.5l3.5 3.5M36 36l3.5 3.5M39.5 16.5L36 20M20 36l-3.5 3.5" stroke="#cbd5e1" stroke-width="5" stroke-linecap="round"/>
      <circle cx="28" cy="28" r="10.5" fill="url(#gunmetal)" stroke="#0f172a" stroke-width="2.2"/>
      <circle cx="28" cy="28" r="4" fill="#14181f"/>
    </g>`,

  metal_spring: `
    <path d="M20 14h24c4 0 4 6 0 6H20c-4 0-4 6 0 6h24c4 0 4 6 0 6H20c-4 0-4 6 0 6h24c4 0 4 6 0 6H20" stroke="#0f172a" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M20 14h24c4 0 4 6 0 6H20c-4 0-4 6 0 6h24c4 0 4 6 0 6H20c-4 0-4 6 0 6h24c4 0 4 6 0 6H20" stroke="url(#steel)" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M22 14h20M22 26h20M22 38h20M22 50h20" stroke="#ffffff" stroke-opacity="0.45" stroke-width="1.2" stroke-linecap="round"/>`,

  metal_pipe: `
    <g transform="rotate(-32 32 32)">
      <rect x="10" y="24" width="42" height="16" rx="2" fill="url(#gunmetal)" stroke="#0f172a" stroke-width="2"/>
      <rect x="46" y="22" width="7" height="20" rx="1.5" fill="url(#steel)" stroke="#0f172a" stroke-width="1.8"/>
      <ellipse cx="11" cy="32" rx="3" ry="8" fill="#1e293b" stroke="#0f172a" stroke-width="1.6"/>
      <path d="M15 28h29" stroke="#e2e8f0" stroke-opacity="0.48" stroke-width="2" stroke-linecap="round"/>
      <path d="M15 36h29" stroke="#0f172a" stroke-opacity="0.45" stroke-width="2" stroke-linecap="round"/>
    </g>`,

  sheet_metal: `
    <g transform="rotate(-8 32 32)">
      <rect x="11" y="15" width="42" height="34" rx="2.5" fill="url(#steel)" stroke="#0f172a" stroke-width="2.2"/>
      <path d="M11 23h42M11 32h42M11 41h42" stroke="#334155" stroke-width="2.2"/>
      <path d="M11 21h42M11 30h42M11 39h42" stroke="#f8fafc" stroke-opacity="0.4" stroke-width="1.2"/>
      <circle cx="16" cy="19" r="1.4" fill="#1e293b"/>
      <circle cx="48" cy="19" r="1.4" fill="#1e293b"/>
      <circle cx="16" cy="45" r="1.4" fill="#1e293b"/>
      <circle cx="48" cy="45" r="1.4" fill="#1e293b"/>
    </g>`,

  wire: `
    <ellipse cx="32" cy="33" rx="17" ry="13" stroke="#1c1917" stroke-width="8"/>
    <ellipse cx="32" cy="33" rx="17" ry="13" stroke="url(#copper)" stroke-width="5"/>
    <ellipse cx="32" cy="31" rx="13" ry="9" stroke="#ea580c" stroke-width="2.5"/>
    <path d="M44 25c5-4 8-10 6-14M18 42c-5 4-7 9-5 12" stroke="url(#copper)" stroke-width="3" stroke-linecap="round"/>
    <circle cx="50" cy="11" r="2" fill="#fde047"/>
    <circle cx="13" cy="54" r="2" fill="#fde047"/>`,

  circuit_board: `
    <rect x="11" y="13" width="42" height="38" rx="3" fill="#14532d" stroke="#052e16" stroke-width="2.2"/>
    <rect x="20" y="21" width="16" height="16" rx="1.5" fill="#18181b" stroke="#cbd5e1" stroke-width="1.2"/>
    <path d="M15 24h5M15 29h5M15 34h5M36 24h8M36 29h6v10M24 37v8M31 37v8" stroke="#facc15" stroke-width="1.8" stroke-linecap="round"/>
    <circle cx="44" cy="24" r="2.2" fill="#facc15"/>
    <circle cx="42" cy="40" r="2.2" fill="#38bdf8"/>
    <circle cx="24" cy="45" r="2" fill="#facc15"/>`,

  sewing_kit: `
    <rect x="16" y="17" width="22" height="29" rx="3" fill="url(#wood)" stroke="#231206" stroke-width="2"/>
    <rect x="19" y="22" width="16" height="19" fill="url(#medRed)"/>
    <path d="M19 26h16M19 30h16M19 34h16M19 38h16" stroke="#7f1d1d" stroke-width="1.4"/>
    <path d="M36 46L50 15" stroke="#e2e8f0" stroke-width="2.6" stroke-linecap="round"/>
    <circle cx="49" cy="16" r="2.2" fill="none" stroke="#94a3b8" stroke-width="1.4"/>
    <path d="M49 17c5 8 1 18-7 22" stroke="#fca5a5" stroke-width="1.5" stroke-linecap="round"/>`,

  // ==================== KEYCARDS & SPECIAL ====================
  keycard_green: keycardSvg('#bbf7d0', '#86efac', 'kc_green', '#4ade80'),
  keycard_blue: keycardSvg('#bfdbfe', '#93c5fd', 'kc_blue', '#60a5fa'),
  keycard_red: keycardSvg('#fecaca', '#fca5a5', 'kc_red', '#f87171'),

  battery_small: `
    <rect x="16" y="19" width="32" height="31" rx="3" fill="url(#darkMetal)" stroke="#090d12" stroke-width="2.2"/>
    <rect x="16" y="19" width="32" height="8" rx="2" fill="url(#medRed)" stroke="#090d12" stroke-width="1.8"/>
    <rect x="21" y="13" width="6" height="6" rx="1" fill="url(#copper)" stroke="#090d12" stroke-width="1.5"/>
    <rect x="37" y="13" width="6" height="6" rx="1" fill="url(#steel)" stroke="#090d12" stroke-width="1.5"/>
    <path d="M33 30l-5 8h5l-2 7 7-9h-5z" fill="#facc15"/>`,

  battery_large: `
    <rect x="10" y="18" width="44" height="33" rx="3.5" fill="url(#military)" stroke="#0f170a" stroke-width="2.2"/>
    <rect x="13" y="25" width="38" height="20" rx="2" fill="#181c22" stroke="#475569" stroke-width="1.2"/>
    <rect x="16" y="12" width="8" height="6" rx="1" fill="url(#medRed)" stroke="#0f170a" stroke-width="1.6"/>
    <rect x="40" y="12" width="8" height="6" rx="1" fill="url(#steel)" stroke="#0f170a" stroke-width="1.6"/>
    <path d="M33 28l-6 8h5l-2 7 8-9h-5z" fill="#facc15"/>`,

  targeting_computer: `
    <rect x="11" y="15" width="42" height="34" rx="4" fill="url(#military)" stroke="#0e1409" stroke-width="2.2"/>
    <rect x="16" y="20" width="22" height="17" rx="2" fill="#091914" stroke="#475569" stroke-width="1.5"/>
    <circle cx="27" cy="28.5" r="5.5" stroke="#22c55e" stroke-width="1.2"/>
    <path d="M27 21v15M20 28.5h14" stroke="#22c55e" stroke-width="1.1"/>
    <circle cx="44" cy="23" r="2.2" fill="#ef4444"/>
    <circle cx="44" cy="30" r="2.2" fill="#facc15"/>
    <rect x="16" y="40" width="32" height="5" rx="1" fill="#181c22"/>`,

  cctv_camera: `
    <g transform="rotate(-15 32 32)">
      <rect x="12" y="20" width="36" height="17" rx="3" fill="url(#steel)" stroke="#0f172a" stroke-width="2.2"/>
      <polygon points="48,22 54,19 54,38 48,35" fill="url(#darkMetal)" stroke="#0f172a" stroke-width="1.8"/>
      <circle cx="51" cy="28.5" r="3" fill="url(#blueGlass)"/>
      <circle cx="42" cy="24" r="1.8" fill="#ef4444"/>
      <path d="M24 37v10h-10" stroke="url(#darkMetal)" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
    </g>`,

  blueprint_fragment: `
    <rect x="13" y="11" width="38" height="42" rx="3" fill="#e2e8f0" stroke="#0f172a" stroke-width="2.2"/>
    <rect x="17" y="16" width="30" height="14" rx="1.5" fill="url(#bpBlue)" stroke="#1e3a8a" stroke-width="1"/>
    <path d="M21 23h22M32 18v10" stroke="#bae6fd" stroke-width="1.2"/>
    <path d="M18 35h28M18 40h22M18 45h16" stroke="#475569" stroke-width="2" stroke-linecap="round"/>
    <circle cx="43" cy="44" r="5" fill="url(#medRed)"/>`,

  // ==================== CONSUMABLES & MEDICAL ====================
  meat_raw: `
    <path d="M14 38c-2-10 7-20 19-21 12-1 20 7 18 17-2 9-12 16-23 15-8-1-12-5-14-11z" fill="url(#meatG)" stroke="#2b0907" stroke-width="2.2"/>
    <path d="M21 26c6-3 15-2 20 3M19 34c7-2 16 0 21 5" stroke="#fecaca" stroke-width="2.4" stroke-linecap="round"/>
    <ellipse cx="40" cy="31" rx="4.5" ry="3.2" fill="url(#boneG)" stroke="#451a03" stroke-width="1.4"/>`,

  meat_cooked: `
    <path d="M14 38c-2-10 7-20 19-21 12-1 20 7 18 17-2 9-12 16-23 15-8-1-12-5-14-11z" fill="url(#cookedG)" stroke="#1d0b04" stroke-width="2.2"/>
    <path d="M22 25l16 12M29 21l14 11M18 32l14 11" stroke="#2e1105" stroke-width="2.4" stroke-linecap="round"/>
    <ellipse cx="40" cy="31" rx="4" ry="3" fill="url(#boneG)" stroke="#451a03" stroke-width="1.3"/>`,

  water: `
    <rect x="25" y="10" width="14" height="6" rx="1.5" fill="#1d4ed8" stroke="#082f49" stroke-width="1.8"/>
    <path d="M24 16h16l4 9v24c0 2.8-2 4-4 4H24c-2 0-4-1.2-4-4V25z" fill="url(#blueGlass)" stroke="#082f49" stroke-width="2.2" stroke-linejoin="round"/>
    <rect x="21" y="30" width="22" height="12" fill="#e0f2fe" fill-opacity="0.82"/>
    <path d="M24 23v22" stroke="#ffffff" stroke-opacity="0.55" stroke-width="2.2" stroke-linecap="round"/>`,

  bandage: `
    <g transform="rotate(-18 32 32)">
      <rect x="14" y="21" width="32" height="22" rx="6" fill="#f1f5f9" stroke="#1e293b" stroke-width="2.2"/>
      <ellipse cx="21" cy="32" rx="4.5" ry="9" fill="#cbd5e1" stroke="#475569" stroke-width="1.4"/>
      <path d="M40 28h12v10H40" fill="#e2e8f0" stroke="#1e293b" stroke-width="1.8"/>
      <path d="M31 27v10M26 32h10" stroke="#dc2626" stroke-width="2.8" stroke-linecap="round"/>
    </g>`,

  syringe: `
    <g transform="rotate(-45 32 32)">
      <path d="M6 32h11" stroke="url(#steel)" stroke-width="2.6" stroke-linecap="round"/>
      <rect x="17" y="26" width="4" height="12" rx="1" fill="url(#darkMetal)" stroke="#0f172a" stroke-width="1.5"/>
      <rect x="21" y="24" width="22" height="16" rx="2" fill="#e2e8f0" fill-opacity="0.88" stroke="#0f172a" stroke-width="2"/>
      <rect x="23" y="26.5" width="14" height="11" fill="url(#medGreen)"/>
      <path d="M27 25v4M31 25v4M35 25v4M39 25v4" stroke="#1e293b" stroke-width="1.2"/>
      <path d="M43 32h10M53 25v14" stroke="url(#medRed)" stroke-width="3.2" stroke-linecap="round"/>
    </g>`,

  medkit: `
    <path d="M25 18v-4h14v4" stroke="#18181b" stroke-width="3" stroke-linejoin="round"/>
    <rect x="11" y="18" width="42" height="33" rx="5" fill="url(#medRed)" stroke="#2b0808" stroke-width="2.2"/>
    <rect x="22" y="24" width="20" height="20" rx="10" fill="#fef2f2"/>
    <path d="M32 28v12M26 34h12" stroke="#dc2626" stroke-width="4" stroke-linecap="round"/>`,

  pills: `
    <rect x="18" y="13" width="28" height="7" rx="2" fill="#f8fafc" stroke="#1e293b" stroke-width="2"/>
    <rect x="20" y="20" width="24" height="31" rx="3" fill="url(#wood)" stroke="#291206" stroke-width="2.2"/>
    <rect x="20" y="27" width="24" height="15" fill="#f8fafc"/>
    <path d="M32 30v9M27.5 34.5h9" stroke="#dc2626" stroke-width="2.4" stroke-linecap="round"/>`,

  // ==================== TOOLS & MELEE ====================
  rock: `
    <path d="M16 45c-5-7-5-18 2-26 6-7 17-9 25-4 8 5 11 17 6 26-5 8-26 12-33 4z" fill="url(#stone)" stroke="#11161d" stroke-width="2.2"/>
    <path d="M21 23c6-4 14-4 19 0M24 38c6 3 13 2 18-3" stroke="#334155" stroke-width="1.4" stroke-linecap="round"/>
    <ellipse cx="26" cy="22" rx="6" ry="3" transform="rotate(-18 26 22)" fill="#e2e8f0" fill-opacity="0.35"/>`,

  bone_knife: `
    <g transform="rotate(-40 32 32)">
      <path d="M26 36h26l-5 8H26z" fill="url(#boneG)" stroke="#292218" stroke-width="2" stroke-linejoin="round"/>
      <path d="M12 37h14v6H12z" fill="url(#rope)" stroke="#292218" stroke-width="1.8"/>
      <path d="M16 37v6M20 37v6M24 37v6" stroke="#5c3c18" stroke-width="1.3"/>
    </g>`,

  hatchet_stone: `
    <g transform="rotate(-35 32 32)">
      <rect x="10" y="30" width="40" height="7" rx="3" fill="url(#wood)" stroke="#1d0e04" stroke-width="2"/>
      <path d="M35 16l13 2-2 22-13-4z" fill="url(#stone)" stroke="#11161d" stroke-width="2" stroke-linejoin="round"/>
      <path d="M34 27h9v10h-9z" fill="url(#rope)" stroke="#2e1505" stroke-width="1.4"/>
    </g>`,

  pickaxe_stone: `
    <g transform="rotate(-35 32 32)">
      <rect x="10" y="30" width="40" height="7" rx="3" fill="url(#wood)" stroke="#1d0e04" stroke-width="2"/>
      <path d="M36 14c7 8 7 24 0 34l-5-4c4-9 4-17 0-26z" fill="url(#stone)" stroke="#11161d" stroke-width="2" stroke-linejoin="round"/>
      <rect x="33" y="28" width="8" height="11" rx="1.5" fill="url(#rope)" stroke="#2e1505" stroke-width="1.4"/>
    </g>`,

  hatchet_metal: `
    <g transform="rotate(-35 32 32)">
      <rect x="9" y="30" width="42" height="7" rx="3" fill="url(#wood)" stroke="#1d0e04" stroke-width="2"/>
      <path d="M35 17h13l2 20-15 1z" fill="url(#steel)" stroke="#0f172a" stroke-width="2" stroke-linejoin="round"/>
      <path d="M47 18l3 18" stroke="#f8fafc" stroke-width="1.8" stroke-linecap="round"/>
      <rect x="34" y="29" width="8" height="9" fill="url(#darkMetal)" stroke="#0f172a" stroke-width="1.5"/>
    </g>`,

  pickaxe_metal: `
    <g transform="rotate(-35 32 32)">
      <rect x="9" y="30" width="42" height="7" rx="3" fill="url(#wood)" stroke="#1d0e04" stroke-width="2"/>
      <path d="M37 13c7 10 7 26 0 38l-4-4c3-10 3-20 0-30z" fill="url(#steel)" stroke="#0f172a" stroke-width="2" stroke-linejoin="round"/>
      <rect x="33" y="29" width="8" height="9" fill="url(#darkMetal)" stroke="#0f172a" stroke-width="1.5"/>
    </g>`,

  salvaged_axe: `
    <g transform="rotate(-35 32 32)">
      <rect x="8" y="30" width="42" height="7" rx="2.5" fill="url(#gunmetal)" stroke="#0f172a" stroke-width="2"/>
      <path d="M34 15l17 2-3 24-14-3z" fill="url(#rustIron)" stroke="#1c0d07" stroke-width="2" stroke-linejoin="round"/>
      <path d="M48 17l-2 22" stroke="#e2e8f0" stroke-width="2"/>
      <circle cx="39" cy="25" r="2" fill="#0f172a"/>
      <circle cx="39" cy="34" r="2" fill="#0f172a"/>
    </g>`,

  salvaged_icepick: `
    <g transform="rotate(-35 32 32)">
      <rect x="8" y="30" width="42" height="6.5" rx="2" fill="url(#gunmetal)" stroke="#0f172a" stroke-width="2"/>
      <path d="M37 14l10 15-8 19-4-3 5-14-5-13z" fill="url(#steel)" stroke="#0f172a" stroke-width="2" stroke-linejoin="round"/>
      <rect x="33" y="29" width="8" height="9" fill="url(#rustIron)" stroke="#1c0d07" stroke-width="1.5"/>
    </g>`,

  jackhammer: `
    <g transform="rotate(-25 32 32)">
      <rect x="14" y="20" width="6" height="20" rx="2" fill="url(#darkMetal)" stroke="#0f172a" stroke-width="2"/>
      <rect x="20" y="23" width="22" height="14" rx="2" fill="url(#brass)" stroke="#2e1805" stroke-width="2"/>
      <rect x="42" y="27" width="14" height="6" rx="1" fill="url(#steel)" stroke="#0f172a" stroke-width="1.8"/>
      <path d="M24 27h14M24 33h14" stroke="#451a03" stroke-width="1.8"/>
    </g>`,

  blueprint: `
    <g transform="rotate(-8 32 32)">
      <rect x="11" y="15" width="42" height="34" rx="2.5" fill="url(#bpBlue)" stroke="#0f172a" stroke-width="2.2"/>
      <path d="M16 23h32M16 32h32M16 41h32M24 18v28M38 18v28" stroke="#93c5fd" stroke-opacity="0.32" stroke-width="1"/>
      <path d="M21 38l11-16 11 16z" stroke="#e0f2fe" stroke-width="2" stroke-linejoin="round"/>
      <circle cx="32" cy="33" r="4" stroke="#e0f2fe" stroke-width="1.5"/>
    </g>`,

  hammer: `
    <g transform="rotate(-35 32 32)">
      <rect x="10" y="30" width="34" height="7" rx="3" fill="url(#wood)" stroke="#1d0e04" stroke-width="2"/>
      <rect x="36" y="19" width="13" height="26" rx="2.5" fill="url(#woodLight)" stroke="#1d0e04" stroke-width="2"/>
      <path d="M36 24h13M36 40h13" stroke="#5c2d0c" stroke-width="1.5"/>
    </g>`,

  knife: `
    <g transform="rotate(-40 32 32)">
      <rect x="10" y="29" width="15" height="7" rx="2" fill="url(#darkMetal)" stroke="#0f172a" stroke-width="2"/>
      <rect x="24" y="26" width="4" height="13" rx="1" fill="url(#gunmetal)" stroke="#0f172a" stroke-width="1.6"/>
      <path d="M28 28h25l-6 8H28z" fill="url(#steel)" stroke="#0f172a" stroke-width="2" stroke-linejoin="round"/>
      <path d="M30 30h19" stroke="#ffffff" stroke-opacity="0.55" stroke-width="1.4" stroke-linecap="round"/>
    </g>`,

  spear: `
    <g transform="rotate(-45 32 32)">
      <rect x="7" y="30" width="38" height="4.5" rx="2" fill="url(#wood)" stroke="#1d0e04" stroke-width="1.8"/>
      <polygon points="45,27 59,32.2 45,37.5" fill="url(#steel)" stroke="#0f172a" stroke-width="1.8" stroke-linejoin="round"/>
      <rect x="41" y="29" width="5" height="6.5" fill="url(#rope)" stroke="#2e1505" stroke-width="1.2"/>
    </g>`,

  // ==================== WEAPONS ====================
  bow: `
    <g transform="rotate(-12 32 32)">
      <path d="M18 11c5 5 11 10 11 21s-6 16-11 21" stroke="#2a1406" stroke-width="7.5" stroke-linecap="round"/>
      <path d="M18 11c5 5 11 10 11 21s-6 16-11 21" stroke="url(#wood)" stroke-width="4.5" stroke-linecap="round"/>
      <rect x="25.5" y="24" width="5.5" height="15" rx="2" fill="url(#woodLight)" stroke="#2a1406" stroke-width="1.3"/>
      <path d="M25 18l5 2M25 46l5-2" stroke="url(#rope)" stroke-width="3.2" stroke-linecap="round"/>
      <line x1="18" y1="11" x2="18" y2="53" stroke="#5aa396" stroke-width="1.8"/>
      <line x1="14" y1="32" x2="49" y2="32" stroke="url(#woodLight)" stroke-width="2.4"/>
      <polygon points="54,32 45,27.5 45,36.5" fill="url(#steel)" stroke="#0f172a" stroke-width="1.5" stroke-linejoin="round"/>
      <path d="M15 32l4-3M15 32l4 3" stroke="#ef4444" stroke-width="1.8" stroke-linecap="round"/>
    </g>`,

  crossbow: `
    <g transform="rotate(-22 32 32)">
      <path d="M40 13c6 12 6 26 0 38" stroke="#0f172a" stroke-width="5.5" stroke-linecap="round"/>
      <path d="M40 13c6 12 6 26 0 38" stroke="url(#steel)" stroke-width="3" stroke-linecap="round"/>
      <line x1="40" y1="13" x2="26" y2="32" stroke="#94a3b8" stroke-width="1.4"/>
      <line x1="40" y1="51" x2="26" y2="32" stroke="#94a3b8" stroke-width="1.4"/>
      <rect x="10" y="29" width="38" height="6.5" rx="2" fill="url(#wood)" stroke="#1d0e04" stroke-width="2"/>
      <rect x="24" y="27.5" width="22" height="3" fill="url(#darkMetal)"/>
      <polygon points="55,32 47,29 47,35" fill="url(#steel)" stroke="#0f172a" stroke-width="1.4"/>
    </g>`,

  waterpipe: `
    <g transform="rotate(-20 32 32)">
      <path d="M9 36l9-5h7v7l-9 7-6-3z" fill="url(#wood)" stroke="#1d0e04" stroke-width="2" stroke-linejoin="round"/>
      <rect x="23" y="27" width="30" height="6.5" rx="1" fill="url(#rustIron)" stroke="#140c09" stroke-width="1.9"/>
      <rect x="24" y="33.5" width="17" height="3.5" fill="url(#darkMetal)" stroke="#0f172a" stroke-width="1.3"/>
      <rect x="27" y="26.5" width="7" height="11" rx="1" fill="url(#rope)" stroke="#2e1505" stroke-width="1.3"/>
    </g>`,

  revolver: `
    <g transform="rotate(-14 32 32)">
      <path d="M14 45l4-14h10l-3 14z" fill="url(#wood)" stroke="#1d0e04" stroke-width="2" stroke-linejoin="round"/>
      <rect x="20" y="24" width="31" height="6.5" rx="1.2" fill="url(#steel)" stroke="#0f172a" stroke-width="2"/>
      <rect x="23" y="28" width="12" height="8.5" rx="2" fill="url(#gunmetal)" stroke="#0f172a" stroke-width="1.8"/>
      <path d="M27 29v6.5M31 29v6.5" stroke="#0f172a" stroke-width="1.2"/>
      <path d="M24 36h6v4h-6z" stroke="#0f172a" stroke-width="1.5"/>
    </g>`,

  m92: `
    <g transform="rotate(-12 32 32)">
      <path d="M16 47l3-16h9l-2 16z" fill="url(#darkMetal)" stroke="#090d12" stroke-width="2" stroke-linejoin="round"/>
      <rect x="17" y="21" width="32" height="8" rx="1.5" fill="url(#gunmetal)" stroke="#090d12" stroke-width="2"/>
      <rect x="28" y="29" width="16" height="3.5" fill="url(#steel)"/>
      <path d="M27 32h7v5h-7z" stroke="#090d12" stroke-width="1.6"/>
      <path d="M21 24h24" stroke="#cbd5e1" stroke-opacity="0.45" stroke-width="1.2"/>
    </g>`,

  smg: `
    <g transform="rotate(-15 32 32)">
      <rect x="8" y="29" width="11" height="4" fill="url(#darkMetal)" stroke="#0f172a" stroke-width="1.6"/>
      <rect x="18" y="24" width="22" height="9" rx="1.5" fill="url(#rustIron)" stroke="#140c09" stroke-width="2"/>
      <rect x="40" y="26" width="14" height="5" fill="url(#steel)" stroke="#0f172a" stroke-width="1.8"/>
      <path d="M20 33l-3 12h6l2-12" fill="url(#wood)" stroke="#1d0e04" stroke-width="1.8"/>
      <rect x="29" y="33" width="5.5" height="14" rx="1" fill="url(#darkMetal)" stroke="#0f172a" stroke-width="1.7"/>
      <circle cx="44" cy="28.5" r="1.2" fill="#0f172a"/>
      <circle cx="48" cy="28.5" r="1.2" fill="#0f172a"/>
    </g>`,

  mp5: `
    <g transform="rotate(-15 32 32)">
      <path d="M9 27h10v7H9z" fill="url(#darkMetal)" stroke="#090d12" stroke-width="1.8"/>
      <rect x="18" y="24" width="24" height="9" rx="1.5" fill="url(#gunmetal)" stroke="#090d12" stroke-width="2"/>
      <rect x="42" y="26" width="13" height="5" rx="1" fill="url(#darkMetal)" stroke="#090d12" stroke-width="1.8"/>
      <path d="M20 33l-2 11h6l2-11" fill="url(#darkMetal)" stroke="#090d12" stroke-width="1.8"/>
      <path d="M31 33h5.5l2 14h-5.5z" fill="url(#darkMetal)" stroke="#090d12" stroke-width="1.8"/>
      <rect x="26" y="21" width="6" height="3" fill="#0f172a"/>
    </g>`,

  shotgun: `
    <g transform="rotate(-18 32 32)">
      <path d="M7 35l11-7h7v7l-11 9-7-3z" fill="url(#wood)" stroke="#1d0e04" stroke-width="2" stroke-linejoin="round"/>
      <rect x="23" y="27" width="32" height="5" rx="1" fill="url(#steel)" stroke="#0f172a" stroke-width="1.9"/>
      <rect x="25" y="32" width="24" height="3.5" fill="url(#darkMetal)" stroke="#0f172a" stroke-width="1.4"/>
      <rect x="33" y="31.5" width="11" height="5" rx="1.2" fill="url(#wood)" stroke="#1d0e04" stroke-width="1.6"/>
    </g>`,

  sar: `
    <g transform="rotate(-18 32 32)">
      <path d="M7 34l10-6h6v6l-9 8-7-3z" fill="url(#wood)" stroke="#1d0e04" stroke-width="2" stroke-linejoin="round"/>
      <rect x="21" y="26" width="20" height="7" rx="1" fill="url(#rustIron)" stroke="#140c09" stroke-width="1.9"/>
      <rect x="41" y="27.5" width="15" height="4" fill="url(#steel)" stroke="#0f172a" stroke-width="1.7"/>
      <rect x="31" y="33" width="6" height="10" rx="1" fill="url(#darkMetal)" stroke="#0f172a" stroke-width="1.6"/>
      <path d="M24 29h14" stroke="#cbd5e1" stroke-opacity="0.4" stroke-width="1.3"/>
    </g>`,

  ak47: `
    <g transform="rotate(-18 32 32)">
      <path d="M6 34l12-6h6v7l-11 8-7-3z" fill="url(#wood)" stroke="#1d0e04" stroke-width="2" stroke-linejoin="round"/>
      <rect x="22" y="26" width="16" height="7.5" fill="url(#gunmetal)" stroke="#0f172a" stroke-width="1.9"/>
      <rect x="38" y="26.5" width="11" height="6.5" fill="url(#wood)" stroke="#1d0e04" stroke-width="1.7"/>
      <rect x="49" y="28" width="9" height="3.5" fill="url(#steel)" stroke="#0f172a" stroke-width="1.5"/>
      <path d="M24 33.5l-2 9h5l2-9" fill="url(#wood)" stroke="#1d0e04" stroke-width="1.7"/>
      <path d="M32 33.5h5.5c1 5 3 9 5.5 13l-5.5 2c-3-4-5-9-5.5-15z" fill="url(#steel)" stroke="#0f172a" stroke-width="1.8"/>
    </g>`,

  lr300: `
    <g transform="rotate(-18 32 32)">
      <rect x="7" y="27" width="14" height="6.5" rx="1" fill="url(#darkMetal)" stroke="#090d12" stroke-width="1.9"/>
      <rect x="21" y="25.5" width="23" height="8" rx="1" fill="url(#gunmetal)" stroke="#090d12" stroke-width="1.9"/>
      <rect x="44" y="27.5" width="13" height="3.8" fill="url(#steel)" stroke="#090d12" stroke-width="1.6"/>
      <rect x="25" y="21.5" width="11" height="4" rx="1" fill="url(#darkMetal)" stroke="#090d12" stroke-width="1.5"/>
      <path d="M23 33.5l-2 10h5l2-10" fill="url(#darkMetal)" stroke="#090d12" stroke-width="1.7"/>
      <path d="M32 33.5h5.5l1.5 13h-5.5z" fill="url(#darkMetal)" stroke="#090d12" stroke-width="1.8"/>
    </g>`,

  sniper: `
    <g transform="rotate(-20 32 32)">
      <path d="M6 35l12-6h16v6l-19 1-9 6z" fill="url(#wood)" stroke="#1d0e04" stroke-width="2" stroke-linejoin="round"/>
      <rect x="21" y="26.5" width="18" height="6" fill="url(#gunmetal)" stroke="#0f172a" stroke-width="1.8"/>
      <rect x="39" y="27.5" width="20" height="3.8" fill="url(#steel)" stroke="#0f172a" stroke-width="1.7"/>
      <rect x="23" y="20" width="17" height="5" rx="1.5" fill="url(#darkMetal)" stroke="#0f172a" stroke-width="1.7"/>
      <circle cx="38.5" cy="22.5" r="2" fill="url(#blueGlass)"/>
    </g>`,

  launcher: `
    <g transform="rotate(-18 32 32)">
      <rect x="8" y="26" width="44" height="10" rx="2" fill="url(#military)" stroke="#0f170a" stroke-width="2.2"/>
      <polygon points="52,26 58,23 58,39 52,36" fill="url(#darkMetal)" stroke="#0f170a" stroke-width="1.8"/>
      <polygon points="8,26 4,23 4,39 8,36" fill="url(#darkMetal)" stroke="#0f170a" stroke-width="1.8"/>
      <rect x="22" y="36" width="6" height="10" rx="1.5" fill="url(#wood)" stroke="#1d0e04" stroke-width="1.8"/>
      <rect x="34" y="36" width="5" height="8" rx="1.5" fill="url(#darkMetal)" stroke="#0f170a" stroke-width="1.6"/>
      <rect x="25" y="22" width="12" height="4" fill="url(#steel)"/>
    </g>`,

  // ==================== EXPLOSIVES & AMMO ====================
  satchel: `
    <path d="M15 24h34l2 24H13z" fill="url(#burlap)" stroke="#291a0a" stroke-width="2.2" stroke-linejoin="round"/>
    <path d="M15 24c4-9 30-9 34 0" stroke="#6b4c26" stroke-width="3"/>
    <path d="M22 24v24M42 24v24" stroke="url(#rope)" stroke-width="3"/>
    <rect x="26" y="14" width="12" height="7" rx="1.5" fill="url(#medRed)" stroke="#450a0a" stroke-width="1.6"/>`,

  c4: `
    <rect x="11" y="18" width="42" height="28" rx="3.5" fill="url(#military)" stroke="#0d1408" stroke-width="2.2"/>
    <rect x="19" y="22" width="26" height="13" rx="2" fill="#11161d" stroke="#64748b" stroke-width="1.4"/>
    <circle cx="25" cy="28.5" r="2.6" fill="#ef4444"/>
    <rect x="31" y="26" width="10" height="5" rx="1" fill="#22c55e"/>
    <path d="M17 18v-5M47 18v-5M17 46v5M47 46v5" stroke="#18181b" stroke-width="3.6" stroke-linecap="round"/>
    <path d="M22 39h20" stroke="#facc15" stroke-width="2" stroke-linecap="round"/>`,

  arrow: `
    <g transform="rotate(-42 32 32)">
      <line x1="11" y1="32" x2="46" y2="32" stroke="url(#woodLight)" stroke-width="3.4" stroke-linecap="round"/>
      <polygon points="56,32 43,26 46,32 43,38" fill="url(#steel)" stroke="#0f172a" stroke-width="1.8" stroke-linejoin="round"/>
      <polygon points="10,32 18,26 22,26 16,32" fill="url(#medRed)" stroke="#450a0a" stroke-width="1.2"/>
      <polygon points="10,32 18,38 22,38 16,32" fill="url(#medRed)" stroke="#450a0a" stroke-width="1.2"/>
    </g>`,

  ammo_pistol: `
    <g transform="translate(-8, 0)">
      <rect x="21" y="24" width="10" height="23" rx="1" fill="url(#brass)" stroke="#291803" stroke-width="1.9"/>
      <path d="M21 24c0-7 10-7 10 0z" fill="url(#copper)" stroke="#291803" stroke-width="1.9"/>
      <rect x="20" y="45" width="12" height="3.5" fill="url(#brass)" stroke="#291803" stroke-width="1.4"/>
    </g>
    <g transform="translate(8, 2)">
      <rect x="21" y="24" width="10" height="23" rx="1" fill="url(#brass)" stroke="#291803" stroke-width="1.9"/>
      <path d="M21 24c0-7 10-7 10 0z" fill="url(#copper)" stroke="#291803" stroke-width="1.9"/>
      <rect x="20" y="45" width="12" height="3.5" fill="url(#brass)" stroke="#291803" stroke-width="1.4"/>
    </g>`,

  ammo_rifle: `
    <g transform="translate(-8, 1)">
      <rect x="22" y="28" width="9" height="21" rx="1" fill="url(#brass)" stroke="#291803" stroke-width="1.8"/>
      <polygon points="22,28 24,22 29,22 31,28" fill="url(#brass)" stroke="#291803" stroke-width="1.6"/>
      <polygon points="24,22 26.5,11 29,22" fill="url(#copper)" stroke="#291803" stroke-width="1.6"/>
    </g>
    <g transform="translate(8, -1)">
      <rect x="22" y="28" width="9" height="21" rx="1" fill="url(#brass)" stroke="#291803" stroke-width="1.8"/>
      <polygon points="22,28 24,22 29,22 31,28" fill="url(#brass)" stroke="#291803" stroke-width="1.6"/>
      <polygon points="24,22 26.5,11 29,22" fill="url(#copper)" stroke="#291803" stroke-width="1.6"/>
    </g>`,

  ammo_shotgun: `
    <g transform="translate(-8, 1)">
      <rect x="21" y="16" width="11" height="24" rx="1.5" fill="url(#medRed)" stroke="#2b0808" stroke-width="1.9"/>
      <rect x="21" y="38" width="11" height="10" rx="1" fill="url(#brass)" stroke="#291803" stroke-width="1.9"/>
    </g>
    <g transform="translate(8, -1)">
      <rect x="21" y="16" width="11" height="24" rx="1.5" fill="url(#medRed)" stroke="#2b0808" stroke-width="1.9"/>
      <rect x="21" y="38" width="11" height="10" rx="1" fill="url(#brass)" stroke="#291803" stroke-width="1.9"/>
    </g>`,

  rocket: `
    <g transform="rotate(-38 32 32)">
      <rect x="15" y="28" width="24" height="8" rx="1" fill="url(#military)" stroke="#0f170a" stroke-width="1.9"/>
      <polygon points="39,25 56,32 39,39" fill="url(#medRed)" stroke="#2b0808" stroke-width="2" stroke-linejoin="round"/>
      <polygon points="10,24 18,28 18,36 10,40" fill="url(#steel)" stroke="#0f172a" stroke-width="1.8" stroke-linejoin="round"/>
    </g>`,

  // ==================== ARMOR & CLOTHING ====================
  burlap_clothes: `
    <path d="M21 15c4 3 18 3 22 0l10 10-7 8-5-4v21H23V29l-5 4-7-8z" fill="url(#burlap)" stroke="#291b0c" stroke-width="2.2" stroke-linejoin="round"/>
    <path d="M27 17l5 7 5-7M25 32h14" stroke="#5c4024" stroke-width="1.6" stroke-linecap="round"/>`,

  armor_wood: `
    <path d="M20 14h24l5 12-5 4v21H20V30l-5-4z" fill="url(#wood)" stroke="#1d0e04" stroke-width="2.2" stroke-linejoin="round"/>
    <rect x="23" y="21" width="18" height="23" rx="1.5" fill="url(#woodLight)" stroke="#2e1505" stroke-width="1.6"/>
    <path d="M23 28h18M23 36h18M32 21v23" stroke="#4e2910" stroke-width="1.8"/>
    <path d="M20 26h24" stroke="url(#rope)" stroke-width="2.5"/>`,

  hazmat_suit: `
    <path d="M22 13c4-3 16-3 20 0l9 13-7 5-4-6v26H24V25l-4 6-7-5z" fill="url(#hazmatG)" stroke="#2b1903" stroke-width="2.2" stroke-linejoin="round"/>
    <rect x="25" y="14" width="14" height="9" rx="3" fill="url(#blueGlass)" stroke="#082f49" stroke-width="1.8"/>
    <path d="M24 27h16M27 25v18M37 25v18" stroke="#181c22" stroke-width="2.4"/>
    <rect x="24" y="34" width="16" height="4" fill="#181c22"/>`,

  armor_metal: `
    <path d="M20 15l6-3h12l6 3 6 11-7 4-2-4v24H23V26l-2 4-7-4z" fill="url(#steel)" stroke="#0f172a" stroke-width="2.2" stroke-linejoin="round"/>
    <path d="M25 22h14v18H25z" fill="url(#gunmetal)" stroke="#0f172a" stroke-width="1.6"/>
    <path d="M23 31h18" stroke="#1e293b" stroke-width="2.5"/>
    <circle cx="27" cy="25" r="1.2" fill="#e2e8f0"/>
    <circle cx="37" cy="25" r="1.2" fill="#e2e8f0"/>`,

  armor_hqm: `
    <path d="M19 14l7-3h12l7 3 7 12-7 5-3-4v24H22V27l-3 4-7-5z" fill="url(#hqmG)" stroke="#090d12" stroke-width="2.2" stroke-linejoin="round"/>
    <polygon points="25,21 39,21 41,38 32,44 23,38" fill="url(#darkMetal)" stroke="#0f172a" stroke-width="1.8"/>
    <path d="M25 28h14M32 21v22" stroke="#bae6fd" stroke-opacity="0.55" stroke-width="1.6"/>`,

  armor_heavy: `
    <path d="M17 14l8-3h14l8 3 7 14-8 5-3-5v23H21V28l-3 5-8-5z" fill="url(#darkMetal)" stroke="#05070a" stroke-width="2.3" stroke-linejoin="round"/>
    <rect x="23" y="20" width="18" height="23" rx="2" fill="url(#rustIron)" stroke="#090d12" stroke-width="1.8"/>
    <path d="M23 28h18M23 36h18" stroke="#090d12" stroke-width="2.4"/>
    <circle cx="26" cy="24" r="1.3" fill="#cbd5e1"/>
    <circle cx="38" cy="24" r="1.3" fill="#cbd5e1"/>`,

  burlap_headwrap: `
    <path d="M18 33c0-11 6-18 14-18s14 7 14 18v13H18z" fill="url(#burlap)" stroke="#291b0c" stroke-width="2.2" stroke-linejoin="round"/>
    <rect x="21" y="25" width="22" height="9" rx="3" fill="#181c22"/>
    <circle cx="27" cy="29.5" r="2.1" fill="#e2e8f0"/>
    <circle cx="37" cy="29.5" r="2.1" fill="#e2e8f0"/>
    <path d="M19 21c8 2 18 2 26 0M19 40c8 2 18 2 26 0" stroke="#5c4024" stroke-width="1.6"/>`,

  coffee_can_helmet: `
    <path d="M17 31c0-11 6-17 15-17s15 6 15 17v13H17z" fill="url(#rustIron)" stroke="#140c09" stroke-width="2.2" stroke-linejoin="round"/>
    <path d="M21 28h22v7H21z" fill="#181c22" stroke="#0f172a" stroke-width="1.5"/>
    <path d="M18 21h28" stroke="#cbd5e1" stroke-opacity="0.4" stroke-width="2"/>`,

  metal_facemask: `
    <path d="M17 20c5-6 25-6 30 0l2 18-10 12H25L15 38z" fill="url(#steel)" stroke="#0f172a" stroke-width="2.2" stroke-linejoin="round"/>
    <polygon points="21,27 29,28 28,33 22,32" fill="#0f172a"/>
    <polygon points="43,27 35,28 36,33 42,32" fill="#0f172a"/>
    <path d="M27 42h10" stroke="#0f172a" stroke-width="3" stroke-linecap="round"/>
    <path d="M19 22h26" stroke="#ffffff" stroke-opacity="0.4" stroke-width="1.3"/>`,

  bandana_mask: `
    <path d="M14 23c12 4 24 4 36 0l-5 15-13 12-13-12z" fill="url(#medRed)" stroke="#2b0808" stroke-width="2.2" stroke-linejoin="round"/>
    <path d="M20 31l12 7 12-7" stroke="#fecaca" stroke-opacity="0.55" stroke-width="1.8" stroke-linecap="round"/>
    <circle cx="32" cy="34" r="2.2" fill="#fef2f2" fill-opacity="0.7"/>`,

  respirator_mask: `
    <path d="M19 25c6-5 20-5 26 0l3 13-10 10H26L16 38z" fill="url(#darkMetal)" stroke="#090d12" stroke-width="2.2" stroke-linejoin="round"/>
    <circle cx="21" cy="39" r="6" fill="url(#steel)" stroke="#0f172a" stroke-width="1.8"/>
    <circle cx="43" cy="39" r="6" fill="url(#steel)" stroke="#0f172a" stroke-width="1.8"/>
    <circle cx="32" cy="35" r="4" fill="#334155" stroke="#0f172a" stroke-width="1.5"/>`,

  arm_guards: `
    <g transform="rotate(-12 32 32)">
      <rect x="13" y="21" width="16" height="24" rx="4" fill="url(#rustIron)" stroke="#140c09" stroke-width="2"/>
      <rect x="35" y="19" width="16" height="24" rx="4" fill="url(#steel)" stroke="#0f172a" stroke-width="2"/>
      <path d="M14 28h14M14 37h14M36 26h14M36 35h14" stroke="#181c22" stroke-width="2.4"/>
    </g>`,

  tactical_gloves: `
    <path d="M20 48V30l-5-5 4-4 5 5V16h5v10h2V14h5v12h2V16h5v12h2V21h4v16c0 6-5 11-11 11z" fill="url(#darkMetal)" stroke="#090d12" stroke-width="2.1" stroke-linejoin="round"/>
    <rect x="23" y="28" width="21" height="5" rx="1.5" fill="url(#gunmetal)" stroke="#090d12" stroke-width="1.4"/>
    <path d="M22 43h20" stroke="#475569" stroke-width="2"/>`,

  burlap_trousers: `
    <path d="M19 14h26l4 36H37l-5-20-5 20H15z" fill="url(#burlap)" stroke="#291b0c" stroke-width="2.2" stroke-linejoin="round"/>
    <path d="M19 19h26" stroke="#5c4024" stroke-width="2.4"/>`,

  roadsign_kilt: `
    <path d="M18 14h28v7H18z" fill="url(#leatherG)" stroke="#1e0f06" stroke-width="2"/>
    <rect x="16" y="21" width="14" height="24" rx="2" fill="url(#medRed)" stroke="#2b0808" stroke-width="2"/>
    <rect x="34" y="21" width="14" height="24" rx="2" fill="url(#brass)" stroke="#422006" stroke-width="2"/>
    <path d="M19 30h8M37 30h8" stroke="#f8fafc" stroke-width="2.2" stroke-linecap="round"/>`,

  leather_boots: `
    <path d="M16 18h14v18l14 4c4 1 6 5 6 8v3H14V18z" fill="url(#leatherG)" stroke="#1e0f06" stroke-width="2.2" stroke-linejoin="round"/>
    <rect x="14" y="47" width="36" height="5" rx="1.5" fill="#181c22"/>
    <path d="M24 23h5M24 28h5M24 33h5" stroke="#e2e8f0" stroke-width="1.8" stroke-linecap="round"/>`,

  tactical_backpack: `
    <rect x="16" y="16" width="32" height="36" rx="6" fill="url(#military)" stroke="#0d1408" stroke-width="2.2"/>
    <path d="M25 16c0-5 14-5 14 0" stroke="#0d1408" stroke-width="3"/>
    <rect x="20" y="31" width="24" height="15" rx="3" fill="#2d3820" stroke="#0d1408" stroke-width="1.8"/>
    <path d="M23 24h18M24 37h16" stroke="#a3b18a" stroke-width="2" stroke-linecap="round"/>`,

  // ==================== DEPLOYABLES & BASE ====================
  bag: `
    <g transform="rotate(-12 32 32)">
      <rect x="14" y="13" width="36" height="38" rx="6" fill="url(#military)" stroke="#0d1408" stroke-width="2.2"/>
      <rect x="17" y="13" width="30" height="10" rx="4" fill="#d97706" stroke="#291503" stroke-width="1.6"/>
      <path d="M20 28h24M20 38h24" stroke="#26301b" stroke-width="2"/>
    </g>`,

  tc: `
    <rect x="16" y="11" width="32" height="42" rx="2" fill="url(#wood)" stroke="#1d0e04" stroke-width="2.2"/>
    <rect x="20" y="15" width="24" height="34" fill="url(#woodLight)" stroke="#2e1505" stroke-width="1.5"/>
    <line x1="32" y1="15" x2="32" y2="49" stroke="#2e1505" stroke-width="1.8"/>
    <circle cx="28" cy="32" r="2" fill="#181c22"/>
    <circle cx="36" cy="32" r="2" fill="#181c22"/>`,

  lock: `
    <path d="M22 28v-8c0-6 4.5-10 10-10s10 4 10 10v8" stroke="url(#steel)" stroke-width="4.5" stroke-linecap="round"/>
    <rect x="16" y="26" width="32" height="26" rx="3.5" fill="url(#darkMetal)" stroke="#090d12" stroke-width="2.2"/>
    <rect x="22" y="31" width="20" height="16" rx="1.5" fill="#1e293b" stroke="#475569" stroke-width="1.2"/>
    <circle cx="26" cy="35" r="2.2" fill="#22c55e"/>
    <circle cx="38" cy="35" r="2.2" fill="#ef4444"/>
    <path d="M24 41h4M30 41h4M36 41h4" stroke="#cbd5e1" stroke-width="2" stroke-linecap="round"/>`,

  chest: `
    <rect x="12" y="21" width="40" height="29" rx="3" fill="url(#wood)" stroke="#1d0e04" stroke-width="2.2"/>
    <path d="M12 30h40" stroke="#1d0e04" stroke-width="2.2"/>
    <rect x="16" y="21" width="5" height="29" fill="url(#steel)" stroke="#0f172a" stroke-width="1.3"/>
    <rect x="43" y="21" width="5" height="29" fill="url(#steel)" stroke="#0f172a" stroke-width="1.3"/>
    <rect x="29" y="27" width="6" height="8" rx="1" fill="url(#brass)" stroke="#422006" stroke-width="1.4"/>`,

  workbench1: `
    <rect x="11" y="24" width="42" height="6" rx="1" fill="url(#woodLight)" stroke="#1d0e04" stroke-width="2"/>
    <rect x="14" y="30" width="6" height="21" fill="url(#wood)" stroke="#1d0e04" stroke-width="1.8"/>
    <rect x="44" y="30" width="6" height="21" fill="url(#wood)" stroke="#1d0e04" stroke-width="1.8"/>
    <rect x="18" y="38" width="28" height="4.5" fill="url(#wood)" stroke="#1d0e04" stroke-width="1.6"/>
    <rect x="20" y="18" width="12" height="6" fill="url(#steel)" stroke="#0f172a" stroke-width="1.5"/>`,

  workbench2: `
    <rect x="10" y="22" width="44" height="6" rx="1" fill="url(#steel)" stroke="#0f172a" stroke-width="2"/>
    <rect x="13" y="28" width="6" height="23" fill="url(#darkMetal)" stroke="#0f172a" stroke-width="1.8"/>
    <rect x="45" y="28" width="6" height="23" fill="url(#darkMetal)" stroke="#0f172a" stroke-width="1.8"/>
    <rect x="19" y="31" width="26" height="12" fill="url(#rustIron)" stroke="#0f172a" stroke-width="1.8"/>
    <rect x="24" y="14" width="16" height="8" rx="1" fill="url(#medRed)" stroke="#2b0808" stroke-width="1.6"/>`,

  furnace: `
    <path d="M16 51l3-24 6-14h14l6 14 3 24z" fill="url(#stone)" stroke="#11161d" stroke-width="2.2" stroke-linejoin="round"/>
    <ellipse cx="32" cy="14" rx="7" ry="2.5" fill="#181c22"/>
    <path d="M24 51v-11c0-5 16-5 16 0v11z" fill="#181c22" stroke="#0f172a" stroke-width="1.8"/>
    <path d="M27 50c0-5 2-8 5-10 3 2 5 5 5 10z" fill="#f97316"/>
    <path d="M29 50c0-3 1.5-5 3-6 1.5 1 3 3 3 6z" fill="#fde047"/>`,

  refinery: `
    <rect x="14" y="24" width="24" height="26" rx="3" fill="url(#rustIron)" stroke="#140c09" stroke-width="2.2"/>
    <rect x="38" y="14" width="8" height="36" rx="1.5" fill="url(#steel)" stroke="#0f172a" stroke-width="2"/>
    <path d="M16 32h20M16 42h20" stroke="#181c22" stroke-width="2.2"/>
    <circle cx="26" cy="24" r="3.5" fill="url(#brass)" stroke="#422006" stroke-width="1.5"/>`,

  research: `
    <rect x="11" y="25" width="42" height="6" rx="1" fill="url(#steel)" stroke="#0f172a" stroke-width="2"/>
    <rect x="14" y="31" width="6" height="20" fill="url(#darkMetal)" stroke="#0f172a" stroke-width="1.8"/>
    <rect x="44" y="31" width="6" height="20" fill="url(#darkMetal)" stroke="#0f172a" stroke-width="1.8"/>
    <rect x="20" y="18" width="16" height="7" fill="url(#bpBlue)" stroke="#0f172a" stroke-width="1.5"/>
    <circle cx="42" cy="19" r="5" fill="url(#blueGlass)" stroke="#0f172a" stroke-width="1.6"/>`,
};

fs.mkdirSync(OUT_DIR, { recursive: true });
let count = 0;
for (const [key, body] of Object.entries(ICONS)) {
  const filePath = path.join(OUT_DIR, `${key}.svg`);
  fs.writeFileSync(filePath, wrap(body), 'utf8');
  count++;
}

// Verify every existing svg file in OUT_DIR was updated and matches items
const allFiles = fs.readdirSync(OUT_DIR).filter((f) => f.endsWith('.svg'));
const missingFromScript = allFiles.filter((f) => !(f.replace(/\.svg$/, '') in ICONS));
console.log(`Generated ${count} icons. Total SVG files: ${allFiles.length}. Missing from script: ${missingFromScript.length}`, missingFromScript);
