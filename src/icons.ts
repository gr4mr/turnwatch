const paths = {
  die: "M12 1 22 6.5v11L12 23 2 17.5v-11z M12 5l6.5 11h-13ZM2 6.5 12 5l10 1.5M5.5 16 12 23l6.5-7M2 17.5 5.5 16m13 0 3.5 1.5M12 1v4",
  plus: "M12 5v14M5 12h14",
  close: "m6 6 12 12M6 18 18 6",
  next: "m9 5 7 7-7 7",
  back: "m15 5-7 7 7 7",
  layers: "m2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5",
  eye: "m3 3 18 18M10 5.3A10 10 0 0 1 12 5c6.8 0 10 7 10 7s-.9 2-3 3.9M6 6.8C3.5 8.6 2 12 2 12s3.2 7 10 7c1.9 0 3.4-.5 4.7-1.1M9.8 9.8a3.1 3.1 0 0 0 4.4 4.4",
  down: "M12 4v16m6-6-6 6-6-6",
  shield: "m12 2 8 3v6c0 5-3 8-8 11-5-3-8-6-8-11V5z",
  heart: "M20.2 5.3a5.6 5.6 0 0 0-7.9 0l-.3.4-.3-.4a5.6 5.6 0 0 0-7.9 7.9L12 21l8.2-7.8a5.6 5.6 0 0 0 0-7.9z",
  search: "M18 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0zM16 16l5.5 5.5",
  reset: "M3 11a9 9 0 1 1 2.4 7m-2.5-13v6H9",
  copy: "M9 9h12v12H9zM5 15H3V3h12v2",
  check: "m4 12 5 5 11-11",
  play: "M6 3l14 9-14 9z",
};
export function icon(name: keyof typeof paths) {
  return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="' + paths[name] + '"/></svg>';
}
