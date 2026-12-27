export type Role = "GM" | "PLAYER";
export type Health = "Healthy" | "Injured" | "Bloodied" | "Dead";
export type Token = { id: string; name: string; image?: string; visible: boolean };
export type PublicRow = { id: string; init: number | null; ac: number | null; health: Health | null };
export type Row = PublicRow & { hp?: number; max?: number; staged?: boolean };
export type Roster = { rows: Row[]; turn: string | null; round: number };
export type Encounter = Roster & { removed: Row[] };
export type Field = "init" | "ac" | "hp" | "max";
export type Command =
  | { action: "add" | "stage" | "remove" | "unstage"; ids: string[] }
  | { action: "set"; id: string; field: Field; value: number | null }
  | { action: "next" | "back" | "reset" };

export function empty(): Encounter {
  return { rows: [], turn: null, round: 0, removed: [] };
}

export function health(hp: number, max: number): Health {
  if (hp <= 0) return "Dead";
  if (hp * 2 <= max) return "Bloodied";
  if (hp * 4 <= max * 3) return "Injured";
  return "Healthy";
}

// The insertion order in rows is also the tiebreaker. Unrolled entries sort last.
export function ordered(rows: Row[]): Row[] {
  return [...rows].sort((a, b) => (b.init ?? -Infinity) - (a.init ?? -Infinity));
}

export function playerView(state: Roster, tokens: Token[]): Roster {
  const visible = new Set(tokens.filter(t => t.visible).map(t => t.id));
  const rows = state.rows.filter(r => !r.staged && visible.has(r.id))
    .map(({ id, init, ac, health }) => ({ id, init, ac, health }));
  return {
    rows,
    turn: rows.some(r => r.id === state.turn) ? state.turn : null,
    round: rows.length ? state.round : 0,
  };
}

export const bounds = {
  init: [-999, 9999], ac: [0, 9999], hp: [0, 999999], max: [1, 999999],
} as const;

export function valid(field: Field, value: unknown): boolean {
  if (value === null) return field === "init" || field === "ac";
  return typeof value === "number" && Number.isInteger(value)
    && value >= bounds[field][0] && value <= bounds[field][1];
}

const isId = (id: unknown): id is string => typeof id === "string" && id.length > 0 && id.length <= 128;

// Only allow known operations over the wire. Never accept a role, a row or a whole roster.
export function isCommand(raw: unknown, role: Role): raw is Command {
  if (!raw || typeof raw !== "object") return false;
  const c = raw as Command;
  switch (c.action) {
    case "back": case "reset": case "next":
      return role === "GM";
    case "add": case "remove": case "stage": case "unstage":
      return (role === "GM" || c.action === "add" || c.action === "remove")
        && Array.isArray(c.ids) && c.ids.length > 0 && c.ids.length <= 100 && c.ids.every(isId);
    case "set":
      return isId(c.id)
        && (c.field === "ac" || c.field === "init" ||
          (role === "GM" && (c.field === "hp" || c.field === "max")))
        && valid(c.field, c.value);
    default: return false;
  }
}

function advance(s: Encounter, step: 1 | -1) {
  const live = ordered(s.rows.filter(r => !r.staged));
  if (!live.length) return;
  const index = live.findIndex(r => r.id === s.turn);
  if (index < 0) {
    if (step === 1) { s.turn = live[0].id; s.round = 1; }
    return;
  }
  if (index === 0 && step === -1 && s.round === 1) {
    s.turn = null;
    s.round = 0;
    return;
  }
  const next = index + step;
  if (next === live.length) s.round++;
  if (next < 0) s.round--;
  s.turn = live[(next + live.length) % live.length].id;
}

// Preserve the successor in the old order when the active token leaves mid-round.
function repairTurn(s: Encounter, before: Encounter) {
  if (!s.turn || s.rows.some(r => r.id === s.turn && !r.staged)) return;
  const live = new Set(s.rows.filter(r => !r.staged).map(r => r.id));
  const old = ordered(before.rows.filter(r => !r.staged));
  const i = old.findIndex(r => r.id === s.turn);
  const next = old.slice(i + 1).find(r => live.has(r.id));
  s.turn = next?.id ?? old.find(r => live.has(r.id))?.id ?? null;
  if (!s.turn) s.round = 0;
  else if (!next) s.round++;
}

export function reconcile(before: Encounter, tokens: Token[]): Encounter {
  const ids = new Set(tokens.map(t => t.id));
  const s = { ...before, rows: before.rows.filter(r => ids.has(r.id)),
    removed: before.removed.filter(r => ids.has(r.id)) };
  repairTurn(s, before);
  return s;
}

export function apply(before: Encounter, tokens: Token[], raw: unknown, role: Role): Encounter {
  if (!isCommand(raw, role)) throw new Error("Invalid or unauthorized change.");
  const gm = role === "GM";
  const allowed = new Set(tokens.filter(t => gm || t.visible).map(t => t.id));
  const s = structuredClone(before);
  if (raw.action === "set") {
    const row = s.rows.find(r => r.id === raw.id);
    if (!row || !allowed.has(row.id) || (!gm && row.staged)) return before;
    const { field, value } = raw;
    if (field === "init" || field === "ac") row[field] = value;
    else if (value !== null) {
      // Set either box first. If only maximum is provided, start at full HP.
      if (field === "max") {
        row.max = value;
        row.hp = Math.min(row.hp ?? value, value);
      } else {
        if (row.max !== undefined && value > row.max)
          throw new Error("Current HP exceeds maximum HP. Increase the maximum first.");
        row.max ??= Math.max(value, 1);
        row.hp = value;
      }
      row.health = health(row.hp, row.max);
    }
  } else if ("ids" in raw && ["add", "stage", "unstage", "remove"].includes(raw.action)) {
    for (const id of new Set(raw.ids)) {
      if (!allowed.has(id)) continue;
      const row = s.rows.find(r => r.id === id);
      if (row?.staged && !gm) continue;
      if (raw.action === "remove" && row) {
        s.rows = s.rows.filter(r => r !== row);
        // Keep HP private even when a player removes and re-adds a combatant.
        s.removed.push({ ...row, staged: false });
      } else if (raw.action === "unstage" && row) {
        row.staged = false;
      } else if (raw.action === "stage" && row) {
        row.staged = true;
      } else if (!row && (raw.action === "stage" || raw.action === "add")) {
        const saved = s.removed.find(r => r.id === id);
        s.removed = s.removed.filter(r => r.id !== id);
        const initial = saved ?? { id, init: null, ac: null, health: null };
        s.rows.push({ ...initial, staged: raw.action === "stage" });
      }
    }
    repairTurn(s, before);
  } else if (raw.action === "reset") {
    s.turn = null;
    s.round = 0;
  } else {
    advance(s, raw.action === "next" ? 1 : -1);
  }
  return s;
}
