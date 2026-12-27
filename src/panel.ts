import OBR from "@owlbear-rodeo/sdk";
import { bounds, ordered, valid } from "./model.ts";
import type { Command, Field, Row, Token } from "./model.ts";
import { connect } from "./session.ts";
import type { Screen, Snapshot } from "./session.ts";
import { icon } from "./icons.ts";
import "./style.css";

const app = document.querySelector<HTMLElement>("#app")!;
const find = <T extends HTMLElement = HTMLElement>(q: string, root: ParentNode = app) =>
  root.querySelector<T>(q)!;
let view: Snapshot | undefined;
let dispatch: (command: Command) => void;
let flashTimer = 0;
const flash = document.createElement("div");
flash.className = "toast";
flash.setAttribute("role", "status");
flash.hidden = true;
document.body.append(flash);

function warn(message: string) {
  flash.textContent = message;
  flash.hidden = false;
  clearTimeout(flashTimer);
  flashTimer = window.setTimeout(() => { flash.hidden = true; }, 3500);
}

function button(label: string, glyph: Parameters<typeof icon>[0], text = "") {
  const b = document.createElement("button");
  b.innerHTML = icon(glyph);
  if (text) b.append(text);
  b.title = label;
  b.setAttribute("aria-label", label);
  return b;
}

function portrait(el: HTMLElement, token: Token) {
  if (el.dataset.src === (token.image ?? "") && el.dataset.name === token.name) return;
  el.dataset.src = token.image ?? "";
  el.dataset.name = token.name;
  el.textContent = token.name.slice(0, 1).toUpperCase();
  if (token.image && /^(https:|blob:|data:image\/)/i.test(token.image)) {
    const img = document.createElement("img");
    img.alt = "";
    img.referrerPolicy = "no-referrer";
    img.onerror = () => img.remove();
    img.src = token.image;
    el.append(img);
  }
}

function edit(input: HTMLInputElement, id: string, field: Field) {
  const [min, max] = bounds[field];
  input.inputMode = field === "init" ? "text" : "numeric";
  input.autocomplete = "off";
  input.placeholder = "–";
  input.oninput = () => input.classList.toggle("wide", input.value.length > 4);
  input.onfocus = () => input.select();
  input.onkeydown = e => {
    if (e.key === "Escape") { input.value = input.defaultValue; input.blur(); }
    else if (e.key === "Enter") input.blur();
  };
  input.onchange = () => {
    const text = input.value.trim();
    const value = !text ? null : /^[-+]?\d+$/.test(text) ? Number(text) : NaN;
    if (!valid(field, value)) {
      warn("Enter a whole number from " + min + " to " + max + ".");
      input.value = input.defaultValue;
      return;
    }
    const row = view?.roster.rows.find(r => r.id === id);
    if (!row || (row[field] ?? null) === value) {
      input.value = row?.[field]?.toString() ?? "";
      return;
    }
    if (field === "hp" && row.max !== undefined && value! > row.max) {
      warn("Increase maximum HP first.");
      input.value = input.defaultValue;
      return;
    }
    dispatch({ action: "set", id, field, value });
  };
}

const labels = { init: "Initiative", ac: "Armor class", hp: "Current HP", max: "Maximum HP" };
function newRow(id: string, gm: boolean) {
  const div = document.createElement("div");
  div.className = "combatant columns";
  div.dataset.id = id;
  div.innerHTML = '<input class="init" data-field="init"><div class="identity"><div class="avatar"></div><div class="details"><div class="name"></div><div class="flags"></div></div></div>' +
    '<input class="ac" data-field="ac">' +
    (gm ? '<div class="hp"><input data-field="hp"><span>/</span><input data-field="max"><div class="track"><div></div></div></div>'
      : '<div class="status"></div>') + '<div class="more"></div>';
  for (const input of div.querySelectorAll("input")) edit(input, id, input.dataset.field as Field);
  const remove = button("Remove", "close");
  remove.className = "remove";
  remove.onclick = () => dispatch({ action: "remove", ids: [id] });
  find(".more", div).append(remove);
  return div;
}

function fill(div: HTMLElement, r: Row, t: Token, gm: boolean) {
  div.classList.toggle("active", view?.roster.turn === r.id);
  div.dataset.health = r.health ?? "";
  const name = find(".name", div);
  name.textContent = name.title = t.name;
  const flags = find(".flags", div);
  flags.replaceChildren();
  if (!t.visible) {
    const hidden = document.createElement("span");
    hidden.innerHTML = icon("eye") + "Hidden";
    hidden.title = "Hidden on the map. Only the GM sees this entry.";
    flags.append(hidden);
  }
  if (r.staged) {
    const release = button("Unstage " + t.name, "layers", "Unstage");
    release.onclick = () => dispatch({ action: "unstage", ids: [r.id] });
    flags.append(release);
  }
  portrait(find(".avatar", div), t);
  find(".remove", div).setAttribute("aria-label", "Remove " + t.name);
  find(".remove", div).title = "Remove " + t.name + " from initiative";
  for (const input of div.querySelectorAll("input")) {
    const field = input.dataset.field as Field;
    input.title = labels[field];
    input.setAttribute("aria-label", labels[field] + " for " + t.name);
    const value = r[field]?.toString() ?? "";
    input.defaultValue = value;
    if (document.activeElement !== input) {
      input.value = value;
      input.classList.toggle("wide", value.length > 4);
    }
  }
  if (gm) {
    find(".hp", div).title = r.health ?? "Set HP in either box";
    find(".track > div", div).style.width = (r.max ? 100 * (r.hp ?? 0) / r.max : 0) + "%";
    if (r.hp === 0) find(".track", div).title = "Dead";
  } else find(".status", div).textContent = r.health ?? "–";
}

function syncList(list: HTMLElement, rows: Row[], tokens: Map<string, Token>, gm: boolean) {
  const old = new Map(Array.from(list.children, el => [(el as HTMLElement).dataset.id!, el as HTMLElement]));
  // Retain existing inputs when a remote edit or token move arrives during typing.
  let index = 0;
  for (const r of ordered(rows)) {
    const token = tokens.get(r.id);
    if (!token) continue;
    const div = old.get(r.id) ?? newRow(r.id, gm);
    old.delete(r.id);
    fill(div, r, token, gm);
    const at = list.children[index++];
    if (at !== div) list.insertBefore(div, at ?? null);
  }
  old.forEach(el => el.remove());
}

let picks = new Set<string>();
function picker() {
  if (!view) return;
  const gm = view.gm;
  const query = find<HTMLInputElement>("#search").value.trim().toLocaleLowerCase();
  const tracked = new Set(view.roster.rows.map(r => r.id));
  const options = view.tokens.filter(t => !tracked.has(t.id));
  const shown = options.filter(t => t.name.toLocaleLowerCase().includes(query));
  const choices = find("#choices");
  choices.replaceChildren();
  if (!shown.length) choices.textContent = query ? "No matching tokens." : "No more character tokens in this scene.";
  const refresh = () => {
    for (const b of app.querySelectorAll<HTMLButtonElement>(".confirm")) {
      b.disabled = !picks.size;
      b.textContent = b.dataset.word + (picks.size ? " (" + picks.size + ")" : "");
    }
  };
  picks = new Set(options.filter(t => picks.has(t.id)).map(t => t.id));
  for (const t of shown) {
    const label = document.createElement("label");
    label.innerHTML = '<input type="checkbox"><div class="avatar"></div><span class="name"></span>';
    portrait(find(".avatar", label), t);
    find(".name", label).textContent = t.name;
    if (gm && !t.visible) label.insertAdjacentHTML("beforeend", icon("eye") + "Hidden");
    const box = find<HTMLInputElement>("input", label);
    box.checked = picks.has(t.id);
    box.onchange = () => {
      if (box.checked) picks.add(t.id);
      else picks.delete(t.id);
      refresh();
    };
    choices.append(label);
  }
  refresh();
}

function mount(gm: boolean) {
  app.innerHTML =
    '<header><h1>' + icon("die") + 'Turnwatch</h1><div id="round"></div><nav></nav></header>' +
    '<div id="notice"></div>' +
    '<div class="columns headings"><span>Init' + icon("down") + '</span><span>Character</span><span>' + icon("shield") + 'AC</span><span>' +
    icon("heart") + (gm ? 'HP' : 'Health') + '</span></div>' +
    '<section class="scroll"><div id="live"></div><div id="empty">' + icon("die") +
    '<strong>No turns yet</strong><span>Add character tokens from the scene<br>or use the dice icon on a map token.</span></div>' +
    '<div id="staging"><h2>' + icon("layers") + 'Staged <span></span><small>GM only</small></h2><div id="staged"></div></div></section>' +
    '<footer><button id="add">' + icon("plus") + 'Add tokens</button><div id="count"></div></footer>' +
    '<section id="picker" hidden><header><h1>Add tokens</h1><button id="cancel" aria-label="Close picker">' + icon("close") +
    '</button></header><label id="filter">' + icon("search") + '<input id="search" type="search" placeholder="Search scene tokens" aria-label="Search scene tokens"></label>' +
    '<div id="choices"></div><footer>' + (gm ? '<button class="confirm" data-word="Stage">Stage</button>' : '') +
    '<button class="confirm primary" data-word="Add">Add</button></footer></section>';
  if (gm) {
    const reset = button("Reset round and turn", "reset");
    const back = button("Previous turn", "back");
    const next = button("Next turn", "next", "Next turn");
    reset.id = "reset";
    back.id = "back";
    next.id = "next";
    next.className = "primary";
    reset.onclick = () => dispatch({ action: "reset" });
    back.onclick = () => dispatch({ action: "back" });
    next.onclick = () => dispatch({ action: "next" });
    find("nav").append(reset, back, next);
  }
  const modal = find("#picker");
  function close() {
    modal.hidden = true;
    find("#add").focus();
  }
  find("#add").onclick = () => {
    picks = new Set(view?.selection);
    const search = find<HTMLInputElement>("#search");
    search.value = "";
    modal.hidden = false;
    picker();
    search.focus();
  };
  find("#cancel").onclick = close;
  modal.onkeydown = e => {
    if (e.key === "Escape") { e.stopPropagation(); close(); }
    if (e.key === "Tab") {
      const fields = modal.querySelectorAll<HTMLElement>("input,button:not(:disabled)");
      const first = fields[0], last = fields[fields.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  };
  find("#search").oninput = picker;
  for (const btn of app.querySelectorAll<HTMLButtonElement>(".confirm")) {
    btn.onclick = () => {
      const action = btn.dataset.word === "Stage" ? "stage" : "add";
      const ids = [...picks];
      close();
      for (let i = 0; i < ids.length; i += 100) dispatch({ action, ids: ids.slice(i, i + 100) });
    };
  }
}

function display(next: Snapshot) {
  const { gm, roster, tokens, notice } = next;
  if (view?.gm !== gm || view.scene !== next.scene) mount(gm);
  view = next;
  find("#notice").textContent = notice || "";
  const byId = new Map(tokens.map(t => [t.id, t]));
  const live = roster.rows.filter(r => !r.staged);
  const staged = roster.rows.filter(r => r.staged);
  syncList(find("#live"), live, byId, gm);
  syncList(find("#staged"), staged, byId, gm);
  find("#count").textContent = live.length + (live.length === 1 ? " combatant" : " combatants");
  find("#empty").hidden = !!live.length;
  find("#staging").hidden = !gm || !staged.length;
  find("h2 span").textContent = String(staged.length);
  find("#round").textContent = roster.round ? "Round " + roster.round : "";
  if (gm) {
    find("#back").hidden = find("#reset").hidden = !roster.round;
    const nextButton = find<HTMLButtonElement>("#next");
    nextButton.disabled = !live.length;
    nextButton.innerHTML = roster.round ? "Next turn" + icon("next") : icon("play") + "Start";
    nextButton.setAttribute("aria-label", nextButton.title = roster.round ? "Next turn" : "Start combat");
  }
  if (!find("#picker").hidden) picker();
}

function waiting(message: string) {
  view = undefined;
  app.innerHTML = '<p class="waiting"></p>';
  find(".waiting").textContent = message;
}

async function live() {
  let link: BroadcastChannel;
  let connection = "";
  let role = "";
  let ping: number;
  function bind(id: string, currentRole: string) {
    connection = id;
    role = currentRole;
    link?.close();
    clearInterval(ping);
    waiting("Connecting to the tracker…");
    link = connect(OBR.room.id, id);
    dispatch = change => link.postMessage({ request: "edit", scene: view?.scene, change });
    link.onmessage = ({ data }: MessageEvent<Screen>) => {
      if ("view" in data && data.view.gm && role !== "GM") return;
      clearInterval(ping);
      if ("view" in data) display(data.view);
      else if ("waiting" in data) waiting(data.waiting);
      else warn(data.error);
    };
    const sync = () => link.postMessage({ request: "view" });
    sync();
    ping = window.setInterval(sync, 700);
  }
  const [id, currentRole, theme] = await Promise.all([
    OBR.player.getConnectionId(), OBR.player.getRole(), OBR.theme.getTheme(),
  ]);
  document.documentElement.dataset.mode = theme.mode;
  OBR.theme.onChange(t => { document.documentElement.dataset.mode = t.mode; });
  bind(id, currentRole);
  OBR.player.onChange(p => {
    if (p.connectionId !== connection || p.role !== role) bind(p.connectionId, p.role);
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) link.postMessage({ request: "view" });
  });
}

if (import.meta.env.MODE !== "offline" && OBR.isAvailable) {
  OBR.onReady(() => void live().catch(() => waiting("Couldn’t connect. Reload the Owlbear room.")));
} else {
  document.body.classList.add("demo");
  void import("./demo.ts").then(({ preview }) => { dispatch = preview(display, warn); });
}
