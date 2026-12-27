import OBR from "@owlbear-rodeo/sdk";
import type { Item, Player } from "@owlbear-rodeo/sdk";
import { isCommand, playerView } from "./model.ts";
import type { Command, Role, Token } from "./model.ts";
import { ACK, EDIT, META, NS, Session, checkRequest, connect, extractTokens, readPublic } from "./session.ts";
import type { Published, Screen } from "./session.ts";

let channel: BroadcastChannel;
let role: Role;
let conn: string;
let selection: string[] = [];
let tokens: Token[] = [];
let shared: Published | undefined;
let gm: Session | undefined;
let loaded = false;
let generation = 0;
let unsubscribe: (() => void)[] = [];
let queue = Promise.resolve();
let peers: Player[] = [];
const pending = new Map<string, number>();
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const notify = (text: string) => void OBR.notification.show(text, "WARNING").catch(console.warn);
const send = (msg: Screen) => channel.postMessage(msg);

function redraw() {
  if (!loaded) return send({ waiting: "Open a scene to track initiative." });
  const scene = gm?.scene ?? shared?.scene;
  if (!scene || (!gm && !shared)) return send({ waiting: "Waiting for the GM to connect…" });
  const roster = gm ? { rows: gm.state.rows, turn: gm.state.turn, round: gm.state.round }
    : playerView(shared!, tokens);
  const online = peers.some(p => p.connectionId === shared?.host && p.role === "GM");
  const notice = gm ? gm.warning : role === "GM" ? "Another GM window controls private stats."
    : !online ? "The GM needs to be connected for changes to sync." : undefined;
  send({ view: { scene, gm: !!gm, roster, tokens: gm ? tokens : tokens.filter(t => t.visible),
    selection, notice } });
}

// Process commands in arrival order, preserving simultaneous edits to different fields.
// Work queued for a previous scene must never write to its successor.
function enqueue(work: () => Promise<void>) {
  const epoch = generation;
  queue = queue.then(async () => {
    if (loaded && epoch === generation) await work();
  }).catch((e) => {
    if (epoch !== generation) return;
    console.error("Turnwatch sync", e);
    notify(e instanceof Error && e.message.startsWith("Current HP") ? e.message :
      "Could not sync initiative. Check the room connection and try again.");
    redraw();
  });
}

async function commit(change?: Command, actor: Role = "GM") {
  const owner = gm;
  if (!owner || !loaded) return;
  owner.update(tokens, change, actor);
  redraw();
  await owner.publish(tokens, async value => {
    if (gm !== owner || !loaded) return;
    await OBR.scene.setMetadata({ [META]: value });
    if (gm === owner) shared = value;
  });
}

function syncHost() {
  if (role === "GM") {
    // Prefer the existing writer in rooms with more than one GM connection.
    const options = [conn, ...peers.filter(p => p.role === "GM").map(p => p.connectionId)];
    const host = shared && options.includes(shared.host) ? shared.host : options.sort()[0];
    if (host === conn && !gm) {
      let storage: Storage | undefined;
      try { storage = window.localStorage; } catch { /* warn in Session.update */ }
      gm = new Session(shared, shared?.scene ?? crypto.randomUUID(), conn, OBR.player.id, storage);
      enqueue(() => commit());
    } else if (host !== conn) gm = undefined;
  }
  redraw();
}

function submit(change: Command) {
  if (!loaded) return notify("Open a scene first.");
  if (!isCommand(change, gm ? "GM" : "PLAYER")) return notify("That change isn't available.");
  if (gm) return enqueue(() => commit(change));
  if (!shared) return notify("Waiting for the GM to connect.");
  const nonce = crypto.randomUUID();
  const fail = () => {
    if (pending.delete(nonce)) {
      notify("No response from the GM. Check that the GM is connected.");
      redraw();
    }
  };
  pending.set(nonce, window.setTimeout(fail, 5500));
  void OBR.broadcast.sendMessage(EDIT, { scene: shared.scene, nonce, change },
    { destination: "REMOTE" }).catch(fail);
}

function bindChannel() {
  channel?.close();
  channel = connect(OBR.room.id, conn);
  channel.onmessage = ({ data }) => {
    if (data?.request === "view") redraw();
    if (loaded && data?.request === "edit" && data.scene === (gm?.scene ?? shared?.scene))
      submit(data.change);
  };
}

function updateItems(items: Item[]) {
  const next = extractTokens(items);
  if (same(tokens, next)) return;
  tokens = next;
  if (gm) enqueue(() => commit());
  else redraw();
}

function updateShared(value: unknown) {
  const next = readPublic(value);
  if (same(next, shared)) return;
  shared = next;
  if (gm && gm.scene !== shared?.scene) gm = undefined;
  syncHost();
}

async function load(ready: boolean) {
  const epoch = ++generation;
  for (const off of unsubscribe) off();
  unsubscribe = [];
  for (const id of pending.values()) clearTimeout(id);
  pending.clear();
  loaded = false;
  gm = undefined;
  shared = undefined;
  tokens = [];
  if (!ready) return redraw();
  send({ waiting: "Loading initiative…" });
  try {
    let latestItems: Item[] | undefined;
    let latestData: Record<string, unknown> | undefined;
    unsubscribe.push(
      OBR.scene.items.onChange(items => {
        if (epoch !== generation) return;
        if (loaded) updateItems(items);
        else latestItems = items;
      }),
      OBR.scene.onMetadataChange(data => {
        if (epoch !== generation) return;
        if (loaded) updateShared(data[META]);
        else latestData = data;
      }),
    );
    const [items, metadata, selected, players] = await Promise.all([
      OBR.scene.items.getItems(), OBR.scene.getMetadata(), OBR.player.getSelection(), OBR.party.getPlayers(),
    ]);
    if (epoch !== generation) return;
    shared = readPublic((latestData ?? metadata)[META]);
    tokens = extractTokens(latestItems ?? items);
    peers = players;
    selection = selected ?? [];
    loaded = true;
    syncHost();
  } catch (e) {
    if (epoch === generation) send({ waiting: "Couldn’t load the scene. Reopen it to try again." });
    console.error(e);
  }
}

function registerMenu() {
  const every = [{ key: "type", value: "IMAGE" }, { key: "layer", value: "CHARACTER" }];
  const icon = (name: string) => new URL(name, location.href).href;
  void OBR.contextMenu.create({
    id: NS + "/toggle",
    icons: [{ icon: icon("turnwatch.svg"), label: "Add / remove initiative", filter: { every, min: 1 } }],
    onClick: ({ items }) => {
      const current = new Set((gm?.state.rows ?? shared?.rows ?? []).map(r => r.id));
      const ids = items.map(i => i.id);
      submit({ action: ids.every(id => current.has(id)) ? "remove" : "add", ids });
      void OBR.action.open();
    },
  });
  void OBR.contextMenu.create({
    id: NS + "/stage",
    icons: [{ icon: icon("stage.svg"), label: "Stage for initiative", filter: { every, min: 1, roles: ["GM"] } }],
    onClick: ({ items }) => {
      submit({ action: "stage", ids: items.map(i => i.id) });
      void OBR.action.open();
    },
  });
}

async function start() {
  [role, conn] = await Promise.all([OBR.player.getRole(), OBR.player.getConnectionId()]);
  bindChannel();
  registerMenu();
  OBR.broadcast.onMessage(EDIT, ({ data, connectionId }) => {
    // Never trust a role from a broadcast, even when it claims to be from another GM.
    if (!gm || !checkRequest(data, gm.scene) || connectionId === conn) return;
    enqueue(async () => {
      if (!gm || gm.scene !== data.scene) return;
      await commit(data.change, "PLAYER");
      await OBR.broadcast.sendMessage(ACK, { nonce: data.nonce }, { destination: "REMOTE" });
    });
  });
  OBR.broadcast.onMessage(ACK, ({ data, connectionId }) => {
    if (connectionId !== shared?.host || !data || typeof data !== "object" || !("nonce" in data)) return;
    if (typeof data.nonce === "string" && pending.has(data.nonce)) {
      clearTimeout(pending.get(data.nonce));
      pending.delete(data.nonce);
    }
  });
  OBR.player.onChange(p => {
    const next = p.selection ?? [];
    const changed = !same(selection, next);
    selection = next;
    if (p.role !== role || p.connectionId !== conn) {
      role = p.role;
      conn = p.connectionId;
      bindChannel();
      void load(false);
      const current = generation;
      void OBR.scene.isReady().then(ready => {
        if (generation === current && ready) return load(true);
      }).catch(console.error);
    } else if (changed) redraw();
  });
  OBR.party.onChange(players => {
    const signature = (a: Player[]) => a.map(p => [p.connectionId, p.role]);
    if (same(signature(players), signature(peers))) return;
    peers = players;
    if (loaded) syncHost();
  });
  OBR.scene.onReadyChange(ready => void load(ready));
  const ready = await OBR.scene.isReady();
  if (!generation) await load(ready);
}

if (OBR.isAvailable) OBR.onReady(() => void start().catch(e => {
  console.error(e);
  notify("Turnwatch could not connect. Reload the room to retry.");
}));
