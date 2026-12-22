import { createHash } from "node:crypto";

const THREAD_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function threadFrom(meta = {}) {
  const turn = meta["x-codex-turn-metadata"] ?? {};
  const candidates = [
    meta.threadId,
    meta.thread_id,
    turn.thread_id,
    turn.threadId,
  ].filter((value) => value != null);

  if (new Set(candidates).size !== 1) return null;
  if (typeof candidates[0] !== "string" || !THREAD_ID.test(candidates[0])) return null;
  return candidates[0].toLowerCase();
}

export function scopeFrom(meta = {}) {
  const threadId = threadFrom(meta);
  if (!threadId) return null;
  return createHash("sha256")
    .update(`followup-pinboard/v1/${threadId}`)
    .digest("hex");
}

export function contextFromExtra(extra = {}) {
  const forced = process.env.FOLLOWUP_PINBOARD_SCOPE;
  if (forced) {
    return {
      scope: forced,
      threadId: process.env.FOLLOWUP_PINBOARD_THREAD_ID || forced,
    };
  }

  const threadId = threadFrom(extra._meta);
  return {
    scope: scopeFrom(extra._meta),
    threadId,
  };
}
