import { DatabaseSync } from "node:sqlite";
import { chmodSync, existsSync, lstatSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

export const LIMITS = Object.freeze({
  title: 160,
  question: 12000,
  snapshot: 60000,
  note: 16000,
  sourceLabel: 240,
});

function defaultFolder() {
  if (process.env.FOLLOWUP_PINBOARD_DATA) return process.env.FOLLOWUP_PINBOARD_DATA;
  if (process.platform === "win32") {
    return join(process.env.LOCALAPPDATA || homedir(), "FollowupPinboard");
  }
  if (process.platform === "darwin") {
    return join(homedir(), "Library", "Application Support", "FollowupPinboard");
  }
  return join(process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"), "followup-pinboard");
}

function checkedFile(folder) {
  const file = join(folder, "pins.sqlite3");
  for (const path of [folder, file]) {
    if (existsSync(path) && lstatSync(path).isSymbolicLink()) {
      throw new Error("Unsafe pinboard data location");
    }
  }
  return file;
}

function firstLine(text, max = 72) {
  const compact = String(text || "").replace(/\s+/g, " ").trim();
  if (compact.length <= max) return compact;
  return `${compact.slice(0, max - 1)}…`;
}

function cleanText(value, field, required = false) {
  const text = String(value ?? "").trim();
  if (required && !text) throw new Error(`${field} is required`);
  if (text.length > LIMITS[field]) {
    throw new Error(`${field} exceeds ${LIMITS[field]} characters`);
  }
  return text;
}

function rowToPin(row) {
  return {
    id: row.id,
    title: row.title,
    question: row.question,
    snapshot: row.snapshot,
    note: row.note,
    sourceLabel: row.source_label,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    archived: Boolean(row.archived),
  };
}

export function openStore(folder = defaultFolder()) {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  if (process.platform !== "win32") chmodSync(folder, 0o700);
  const db = new DatabaseSync(checkedFile(folder));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS pins (
      id TEXT PRIMARY KEY,
      scope TEXT NOT NULL,
      thread_id TEXT NOT NULL,
      title TEXT NOT NULL,
      question TEXT NOT NULL,
      snapshot TEXT NOT NULL,
      note TEXT NOT NULL,
      source_label TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      archived INTEGER NOT NULL DEFAULT 0
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS pins_scope_updated
      ON pins(scope, archived, updated_at DESC);
  `);

  const insert = db.prepare(`
    INSERT INTO pins(
      id, scope, thread_id, title, question, snapshot, note, source_label,
      created_at, updated_at, archived
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
  `);
  const find = db.prepare(
    "SELECT * FROM pins WHERE scope = ? AND id = ?",
  );
  const remove = db.prepare(
    "DELETE FROM pins WHERE scope = ? AND id = ?",
  );

  function create(context, input) {
    if (!context?.scope || !context?.threadId) throw new Error("Missing thread context");
    const question = cleanText(input.question ?? "", "question");
    const snapshot = cleanText(input.snapshot, "snapshot", true);
    const note = cleanText(input.note ?? "", "note");
    const sourceLabel = cleanText(input.sourceLabel ?? "", "sourceLabel");
    const title =
      cleanText(input.title ?? "", "title") ||
      firstLine(question || snapshot);
    const id = randomUUID();
    const now = Date.now();

    insert.run(
      id,
      context.scope,
      context.threadId,
      title,
      question,
      snapshot,
      note,
      sourceLabel,
      now,
      now,
    );
    return rowToPin(find.get(context.scope, id));
  }

  function list(context, { query = "", includeArchived = false } = {}) {
    if (!context?.scope) throw new Error("Missing thread context");
    const needle = String(query || "").trim();
    const conditions = ["scope = ?"];
    const values = [context.scope];
    if (!includeArchived) conditions.push("archived = 0");
    if (needle) {
      conditions.push(
        "(title LIKE ? ESCAPE '\\' OR question LIKE ? ESCAPE '\\' OR snapshot LIKE ? ESCAPE '\\' OR note LIKE ? ESCAPE '\\')",
      );
      const escaped = `%${needle.replace(/[\\%_]/g, "\\$&")}%`;
      values.push(escaped, escaped, escaped, escaped);
    }
    const rows = db
      .prepare(
        `SELECT * FROM pins WHERE ${conditions.join(" AND ")} ORDER BY updated_at DESC`,
      )
      .all(...values);
    return rows.map(rowToPin);
  }

  function update(context, id, patch) {
    if (!context?.scope) throw new Error("Missing thread context");
    const existing = find.get(context.scope, String(id));
    if (!existing) return null;

    const fields = {
      title: patch.title === undefined
        ? existing.title
        : cleanText(patch.title, "title"),
      question: patch.question === undefined
        ? existing.question
        : cleanText(patch.question, "question"),
      snapshot: patch.snapshot === undefined
        ? existing.snapshot
        : cleanText(patch.snapshot, "snapshot", true),
      note: patch.note === undefined
        ? existing.note
        : cleanText(patch.note, "note"),
      sourceLabel: patch.sourceLabel === undefined
        ? existing.source_label
        : cleanText(patch.sourceLabel, "sourceLabel"),
      archived: patch.archived === undefined
        ? existing.archived
        : patch.archived ? 1 : 0,
    };
    if (!fields.title) fields.title = firstLine(fields.question || fields.snapshot);

    db.prepare(`
      UPDATE pins
      SET title = ?, question = ?, snapshot = ?, note = ?, source_label = ?,
          updated_at = ?, archived = ?
      WHERE scope = ? AND id = ?
    `).run(
      fields.title,
      fields.question,
      fields.snapshot,
      fields.note,
      fields.sourceLabel,
      Date.now(),
      fields.archived,
      context.scope,
      String(id),
    );
    return rowToPin(find.get(context.scope, String(id)));
  }

  function removePin(context, id) {
    if (!context?.scope) throw new Error("Missing thread context");
    return remove.run(context.scope, String(id)).changes > 0;
  }

  return {
    create,
    list,
    update,
    remove: removePin,
    close: () => db.close(),
  };
}
