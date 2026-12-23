/**
 * Small original line icons, drawn as inline SVG (no emoji, no icon font, no extra files).
 * They use currentColor, so buttons colour them. All are 24x24 viewBox, stroke based.
 */
const wrap = (body: string): string =>
  `<svg class="ui-icon" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" focusable="false">${body}</svg>`;

export const ICONS = {
  coin: wrap('<circle cx="12" cy="12" r="9"/><path d="M12 7v10M9 10h5M9 14h5" stroke-width="1.6"/>'),
  speaker: wrap('<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 9.5a4 4 0 0 1 0 5M19 7a7.5 7.5 0 0 1 0 10"/>'),
  speakerOff: wrap('<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M17 9.5l4 5M21 9.5l-4 5"/>'),
  fullscreen: wrap('<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>'),
  play: wrap('<path d="M7 4l13 8-13 8z" fill="currentColor"/>'),
  garage: wrap('<path d="M3 11l9-7 9 7v9H3z"/><path d="M7 20v-6h10v6M7 17h10"/>'),
  wrench: wrap('<path d="M14.5 6.5a4 4 0 0 0 4.9 4.9L20 12l-8 8-4-4 8-8z"/><path d="M5 19l1.5-1.5"/>'),
  gear: wrap('<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>'),
  back: wrap('<path d="M20 12H5M11 5l-7 7 7 7"/>'),
  retry: wrap('<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>'),
  user: wrap('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>'),
  store: wrap('<path d="M3 4h2l2.4 11h11L20 7H6.2"/><circle cx="9" cy="19.5" r="1.5"/><circle cx="17" cy="19.5" r="1.5"/>'),
  flag: wrap('<path d="M5 21V4M5 4h13l-3 4.5L18 13H5"/>'),
  chart: wrap('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
  diamond: wrap('<path d="M6 4h12l4 6-10 11L2 10z"/><path d="M2 10h20M9 4l3 6 3-6M12 21l-3-11M12 21l3-11" stroke-width="1.3"/>'),
  gift: wrap('<path d="M3 9h18v4H3zM5 13v8h14v-8M12 9v12"/><path d="M12 9c-2-4-6-4-6-1.5S10 9 12 9zM12 9c2-4 6-4 6-1.5S14 9 12 9z"/>'),
  car: wrap('<path d="M2 15v-3l2.5-4.5h11L19 12l3 1v2z"/><circle cx="7" cy="16.5" r="2"/><circle cx="17" cy="16.5" r="2"/>'),
  lock: wrap('<rect x="5" y="11" width="14" height="10"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
  pause: wrap('<path d="M8 5v14M16 5v14" stroke-width="3"/>'),
  check: wrap('<path d="M4 12.5l5 5L20 6.5"/>'),
} as const;

export type IconName = keyof typeof ICONS;
