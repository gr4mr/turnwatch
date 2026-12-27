import { apply, health, playerView } from "./model.ts";
import type { Command, Encounter, Row, Token } from "./model.ts";
import type { Snapshot } from "./session.ts";
import { icon } from "./icons.ts";

// Standalone sample. It has no connection to a room, device storage or real characters.
const drawings = [
  '<path fill="#f3bd72" d="M17 11Q12 1 4 9l5 4 5-1 1 4z"/><path fill="#bacfea" d="M8 16q0-10 9-8 8 2 7 11l-2 6-6 4-6-4z"/><path fill="#5e81ae" d="M16 8v20l6-3 2-9z"/><path fill="#13243e" d="m8 15 8 2 8-2v3l-7 2-1 6-1-6-7-2z"/>',
  '<path fill="#95be71" d="M3 11l7 3q6-10 12 0l7-3-3 8-4 1-2 6h-8l-2-6-4-1z"/><path fill="#45683c" d="m16 10 5 3 6 1-5 5-2 7h-4z"/><path fill="#191f10" d="m9 15 5 2-2 2-2-1zm14 0-5 2 2 2 2-1zM12 22h8v1h-8z"/><path fill="#fff3c0" d="m12 20 2 3h-2zm8 0-2 3h2z"/>',
  '<path fill="#ba93f4" d="M9 16 16 5l10 2-6 3 2 8 7 2-9 2-4 5-5-5-8-3z"/><path fill="#633e95" d="m16 5 10 2-6 3 2 8-7-1zM7 20l17 1-8 5-5-4z"/><path fill="#ffe59e" d="m9 14 12 1 1 3-14-1zm4 7h2v2h-2zm5 0h2v2h-2z"/>',
  '<path fill="#e1d5bc" d="M7 16Q6 6 16 6t9 10l-2 5-3 1v4h-8v-4l-3-1z"/><path fill="#482c2c" d="M9 14l6 1-2 4-3-1zm14 0-6 1 2 4 3-1zm-7 3-2 4h4zm-2 6h1v3h-1zm3 0h1v3h-1z"/>',
  '<path fill="#ed956e" d="M4 23Q8 6 16 4q8 2 12 19l-7 1-5 5-5-5z"/><path fill="#a83c36" d="M16 4q9 3 12 19l-7 1-5 5z"/><path fill="#251e35" d="m8 19 8-8 8 8-8 8z"/><path fill="#ffe4a8" d="m11 17 4 1-2 2zm10 0-4 1 2 2z"/>',
  '<path fill="#8bcfc7" d="M6 5l7 5h6l7-5-2 13-8 10-8-10z"/><path fill="#3c8589" d="M16 10h3l7-5-2 13-8 10z"/><path fill="#1e2732" d="m8 14 6 2-2 2zm16 0-6 2 2 2zm-11 7h6l-3 4z"/>',
];
const colors = ["#324e74", "#324422", "#462b69", "#68443a", "#742e39", "#244851"];
export function examples(): Token[] {
  return ["Knight", "Goblin Scout", "Arcanist", "Skeleton", "Cutthroat", "Dire Wolf", "Goblin Guard", "Sentinel"]
    .map((name, i) => {
      const n = i % drawings.length;
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="' + colors[n] + '"/>' + drawings[n] + '</svg>';
      return { id: String(i), name, visible: i !== 4, image: "data:image/svg+xml," + encodeURIComponent(svg) };
    });
}

function example(id: number, init: number, ac: number, hp: number, max: number, staged = false): Row {
  return { id: String(id), init, ac, hp, max, health: health(hp, max), staged };
}

export function preview(draw: (data: Snapshot) => void, warn: (msg: string) => void) {
  const tokens = examples();
  let encounter: Encounter = { rows: [
    example(0, 21, 18, 38, 40), example(1, 18, 14, 5, 14),
    example(2, 15, 13, 16, 24), example(3, 12, 13, 0, 13),
    example(4, 9, 15, 24, 24), example(5, 16, 14, 37, 37, true),
  ], turn: "1", round: 2, removed: [] };
  let gm = true;
  const strip = document.createElement("aside");
  strip.innerHTML = '<span>Preview as</span><div><button aria-pressed="true">GM</button><button aria-pressed="false">Player</button></div><button class="copy">' + icon("copy") + 'Copy manifest URL</button>';
  document.body.prepend(strip);
  const [master, player, copy] = strip.querySelectorAll("button");
  if (location.protocol === "file:" || import.meta.env.MODE === "offline") copy.remove();
  const render = () => {
    master.setAttribute("aria-pressed", String(gm));
    player.setAttribute("aria-pressed", String(!gm));
    draw({ scene: "preview", gm, selection: [], roster: gm ? encounter : playerView(encounter, tokens),
      tokens: tokens.filter(t => gm || t.visible) });
  };
  master.onclick = () => { gm = true; render(); };
  player.onclick = () => { gm = false; render(); };
  copy.onclick = async () => {
    const url = new URL("manifest.json", location.href).href;
    try {
      await navigator.clipboard.writeText(url);
      copy.innerHTML = icon("check") + "Copied";
      setTimeout(() => { copy.innerHTML = icon("copy") + "Copy manifest URL"; }, 1600);
    } catch { window.prompt("Manifest URL", url); }
  };
  render();
  return (c: Command) => {
    try { encounter = apply(encounter, tokens, c, gm ? "GM" : "PLAYER"); }
    catch (e) { warn((e as Error).message); }
    render();
  };
}
