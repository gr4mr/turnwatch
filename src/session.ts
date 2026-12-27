import { apply, empty, isCommand, playerView, reconcile, valid } from "./model.ts";
import type { Command, Encounter, Role, Roster, Token } from "./model.ts";
import type { Item, Image } from "@owlbear-rodeo/sdk";

export const NS = "rodeo.turnwatch.initiative/v1";
export const META = NS + "/scene";
export const EDIT = NS + "/edit";
export const ACK = NS + "/result";
export function connect(room: string, conn: string) {
  return new BroadcastChannel([NS, room, conn].join("/"));
}

export type Snapshot = {
  scene: string;
  gm: boolean;
  tokens: Token[];
  roster: Roster;
  selection: string[];
  notice?: string;
};
export type Screen = { view: Snapshot } | { waiting: string } | { error: string };
export type Published = Roster & { scene: string; host: string };

export function extractTokens(items: Item[]): Token[] {
  return items.filter((i): i is Image => i.type === "IMAGE" && i.layer === "CHARACTER")
    .map(i => ({
      id: i.id, visible: i.visible === true,
      name: i.text?.plainText?.trim() || i.name?.trim() || "Unnamed token",
      image: i.image?.url,
    }));
}

export function readPublic(value: unknown): Published | undefined {
  const x = value as Published;
  if (!x || typeof x.scene !== "string" || !x.scene || typeof x.host !== "string"
    || !Array.isArray(x.rows) || !Number.isSafeInteger(x.round) || x.round < 0) return;
  const rows = x.rows.filter(r => r && typeof r.id === "string" && valid("init", r.init)
    && valid("ac", r.ac) && [null, "Healthy", "Injured", "Bloodied", "Dead"].includes(r.health))
    .map(({ id, init, ac, health }) => ({ id, init, ac, health }));
  return {
    scene: x.scene, host: x.host, rows,
    turn: rows.some(r => r.id === x.turn) ? x.turn : null, round: x.round,
  };
}

// A single GM owns the private state for this connection. The GM's popover can
// close without stopping synchronization. No local record is read by a player.
export class Session {
  state: Encounter;
  scene: string;
  host: string;
  warning = "";
  private key: string;
  private storage?: Pick<Storage, "getItem" | "setItem">;
  private lastSaved = "";
  private lastPublished = "";

  constructor(data: Published | undefined, scene: string, host: string, user: string,
    storage?: Pick<Storage, "getItem" | "setItem">) {
    this.scene = scene;
    this.host = host;
    this.storage = storage;
    this.key = NS + "/private/" + encodeURIComponent(user) + "/" + encodeURIComponent(scene);
    this.state = data ? { rows: data.rows, turn: data.turn, round: data.round, removed: [] } : empty();
    if (data) this.lastPublished = JSON.stringify(data);
    try {
      const raw = storage?.getItem(this.key);
      if (raw) {
        const saved = JSON.parse(raw);
        if (!Array.isArray(saved.rows) || !Array.isArray(saved.removed))
          throw new Error("Unreadable private record");
        this.state = saved;
        this.lastSaved = raw;
      } else if (data?.rows.some(r => r.health)) {
        this.warning = "Exact HP and staged tokens are only available in the original GM browser.";
      }
    } catch {
      this.storage = undefined;
    }
  }

  update(tokens: Token[], change?: Command, role: Role = "GM") {
    const current = reconcile(this.state, tokens);
    this.state = change ? apply(current, tokens, change, role) : current;
    const raw = JSON.stringify(this.state);
    if (raw !== this.lastSaved) {
      try {
        if (!this.storage) throw new Error("No browser storage");
        this.storage.setItem(this.key, raw);
        this.lastSaved = raw;
      } catch {
        this.warning = "Browser storage is unavailable. Private stats will be lost on reload.";
      }
    }
  }

  async publish(tokens: Token[], send: (data: Published) => Promise<void>) {
    const value = { scene: this.scene, host: this.host, ...playerView(this.state, tokens) };
    const raw = JSON.stringify(value);
    if (raw === this.lastPublished) return;
    await send(value);
    this.lastPublished = raw;
  }
}

export function checkRequest(request: unknown, scene: string): request is {
  nonce: string; scene: string; change: Command;
} {
  if (!request || typeof request !== "object") return false;
  const r = request as Record<string, unknown>;
  return r.scene === scene && typeof r.nonce === "string" && r.nonce.length <= 64
    && isCommand(r.change, "PLAYER");
}
