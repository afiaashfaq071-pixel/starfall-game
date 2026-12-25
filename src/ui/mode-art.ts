/**
 * Original illustrations for the five Game Mode cards (inline SVG, no image files).
 * Palette only: greys, silver, racing red, green #399B62, amber #E6A13A.
 * Available modes use red and green; planned modes use amber.
 */
const BG = '#1c1e22';
const GREY = '#31353b';
const MID = '#73777d';
const SILVER = '#c0c0c0';
const RED = '#c4161c';
const GREEN = '#399b62';
const AMBER = '#e6a13a';
const INK = '#17191d';

/** Rear view of a coupe, centred on x. */
function car(x: number, y: number, s: number, body: string, rot = 0): string {
  return `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})">
    <rect x="-20" y="-12" width="40" height="13" rx="4" fill="${body}"/>
    <path d="M-14 -12 L-10 -21 H10 L14 -12 Z" fill="${body}"/>
    <path d="M-11 -13 L-8 -19.5 H8 L11 -13 Z" fill="${INK}"/>
    <rect x="-18" y="-8" width="9" height="3.4" rx="1" fill="#ff4a4a"/>
    <rect x="9" y="-8" width="9" height="3.4" rx="1" fill="#ff4a4a"/>
    <rect x="-23" y="-3" width="9" height="7" rx="2" fill="#0d0e10"/>
    <rect x="14" y="-3" width="9" height="7" rx="2" fill="#0d0e10"/>
  </g>`;
}

const road = (): string =>
  `<polygon points="80,30 0,90 160,90" fill="${GREY}"/>
   <polygon points="80,30 -40,90 0,90" fill="${GREEN}" opacity="0.9"/>
   <polygon points="80,30 160,90 200,90" fill="${GREEN}" opacity="0.9"/>
   <polygon points="79,32 81,32 84,90 76,90" fill="${SILVER}" opacity="0.85"/>`;

const SCENES: Record<string, string> = {
  driving: `<rect width="160" height="90" fill="${BG}"/>
    <rect width="160" height="30" fill="#262a30"/>
    <polygon points="0,30 18,14 34,30" fill="${MID}"/><polygon points="26,30 50,10 74,30" fill="${GREY}"/>
    <polygon points="100,30 126,12 150,30" fill="${MID}"/>
    ${road()}
    ${car(80, 78, 1.25, RED)}`,
  drifting: `<rect width="160" height="90" fill="${BG}"/>
    <rect y="58" width="160" height="32" fill="${GREY}"/>
    <path d="M10 84 C 50 84, 70 74, 96 56" stroke="${SILVER}" stroke-width="3" fill="none" opacity="0.85" stroke-linecap="round"/>
    <path d="M26 88 C 64 88, 84 78, 108 62" stroke="${SILVER}" stroke-width="3" fill="none" opacity="0.55" stroke-linecap="round"/>
    <ellipse cx="46" cy="66" rx="26" ry="9" fill="${MID}" opacity="0.55"/>
    <ellipse cx="30" cy="58" rx="18" ry="7" fill="${MID}" opacity="0.4"/>
    ${car(104, 66, 1.35, RED, -24)}
    <rect x="0" y="86" width="160" height="4" fill="${GREEN}"/>`,
  explore: `<rect width="160" height="90" fill="${BG}"/>
    <circle cx="124" cy="22" r="11" fill="${SILVER}" opacity="0.85"/>
    <polygon points="0,62 40,20 78,62" fill="${MID}"/><polygon points="30,62 84,14 140,62" fill="${GREY}"/>
    <polygon points="84,14 72,30 84,26 94,32" fill="${SILVER}"/>
    <polygon points="0,90 0,60 160,56 160,90" fill="${GREEN}"/>
    <path d="M-4 86 C 40 70, 70 80, 100 66 S 150 60, 168 62" stroke="${GREY}" stroke-width="9" fill="none"/>
    <path d="M-4 86 C 40 70, 70 80, 100 66 S 150 60, 168 62" stroke="${SILVER}" stroke-width="1.4" fill="none" stroke-dasharray="6 6"/>
    <rect x="118" y="30" width="2.4" height="32" fill="${SILVER}"/>
    <polygon points="120.4,30 140,36 120.4,42" fill="${RED}"/>`,
  'time-trial': `<rect width="160" height="90" fill="${BG}"/>
    <circle cx="80" cy="46" r="32" fill="${GREY}"/>
    <circle cx="80" cy="46" r="28" fill="${INK}"/>
    <rect x="74" y="8" width="12" height="7" fill="${AMBER}"/>
    <g stroke="${AMBER}" stroke-width="2.2" stroke-linecap="round">
      <line x1="80" y1="22" x2="80" y2="27"/><line x1="80" y1="65" x2="80" y2="70"/>
      <line x1="56" y1="46" x2="61" y2="46"/><line x1="99" y1="46" x2="104" y2="46"/>
    </g>
    <path d="M80 46 L80 30" stroke="${SILVER}" stroke-width="2.6" stroke-linecap="round"/>
    <path d="M80 46 L94 54" stroke="${AMBER}" stroke-width="3" stroke-linecap="round"/>
    <circle cx="80" cy="46" r="3.4" fill="${AMBER}"/>
    <rect y="82" width="160" height="8" fill="${GREY}"/>
    <g fill="${AMBER}" opacity="0.9"><rect x="8" y="82" width="8" height="4"/><rect x="24" y="82" width="8" height="4"/><rect x="128" y="82" width="8" height="4"/><rect x="144" y="82" width="8" height="4"/></g>`,
  challenges: `<rect width="160" height="90" fill="${BG}"/>
    <rect x="30" y="14" width="3" height="62" fill="${SILVER}"/>
    <g>${Array.from({ length: 24 }, (_, i) => `<rect x="${33 + (i % 6) * 8}" y="${14 + Math.floor(i / 6) * 8}" width="8" height="8" fill="${(i + Math.floor(i / 6)) % 2 ? AMBER : INK}"/>`).join('')}</g>
    <path d="M96 76 H140" stroke="${MID}" stroke-width="3"/>
    <path d="M100 66 H140" stroke="${GREY}" stroke-width="3"/>
    <path d="M104 56 H140" stroke="${MID}" stroke-width="3"/>
    <polygon points="118,24 124,38 140,38 127,47 132,62 118,53 104,62 109,47 96,38 112,38" fill="${AMBER}" opacity="0.92"/>
    <rect y="80" width="160" height="10" fill="${GREY}"/>`,
};

export function modeArt(id: string): string {
  const body = SCENES[id] ?? SCENES.driving;
  return `<svg class="mode-art" viewBox="0 0 160 90" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">${body}</svg>`;
}
