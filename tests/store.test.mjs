import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../src/store.mjs";
import { scopeFrom, threadFrom } from "../src/scope.mjs";

const threadA = "11111111-1111-4111-8111-111111111111";
const threadB = "22222222-2222-4222-8222-222222222222";
const contextA = { scope: scopeFrom({ threadId: threadA }), threadId: threadA };
const contextB = { scope: scopeFrom({ threadId: threadB }), threadId: threadB };

function temporaryStore(t) {
  const folder = mkdtempSync(join(tmpdir(), "followup-pinboard-"));
  const store = openStore(folder);
  t.after(() => {
    store.close();
    rmSync(folder, { recursive: true, force: true });
  });
  return store;
}

test("thread metadata is validated across supported host shapes", () => {
  assert.equal(threadFrom({ threadId: threadA }), threadA);
  assert.equal(
    threadFrom({ "x-codex-turn-metadata": { thread_id: threadA } }),
    threadA,
  );
  assert.equal(threadFrom({ threadId: "not-a-thread" }), null);
  assert.equal(
    threadFrom({
      threadId: threadA,
      "x-codex-turn-metadata": { thread_id: threadB },
    }),
    null,
  );
});

test("cards are isolated by conversation and keep immutable snapshots", (t) => {
  const store = temporaryStore(t);
  const first = store.create(contextA, {
    title: "自建还是云服务",
    question: "成本和维护难度怎么选？",
    snapshot: "结论：小团队优先云服务。",
    note: "用户重点问的是总成本。",
  });
  const second = store.create(contextB, {
    title: "部署时间",
    snapshot: "预计需要两天。",
  });

  assert.equal(store.list(contextA).length, 1);
  assert.equal(store.list(contextB).length, 1);
  assert.equal(store.list(contextA)[0].id, first.id);
  assert.notEqual(first.id, second.id);

  const updated = store.update(contextA, first.id, {
    note: "已确认需要比较三年总成本。",
  });
  assert.equal(updated.note, "已确认需要比较三年总成本。");
  assert.equal(updated.snapshot, first.snapshot);
  assert.equal(store.update(contextB, first.id, { note: "不应生效" }), null);
  assert.equal(store.remove(contextB, first.id), false);
  assert.equal(store.list(contextA).length, 1);
});

test("search stays within one conversation", (t) => {
  const store = temporaryStore(t);
  store.create(contextA, {
    title: "数据库成本",
    snapshot: "三年总成本约为三万元。",
  });
  store.create(contextA, {
    title: "迁移步骤",
    snapshot: "先备份，再切换。",
  });
  store.create(contextB, {
    title: "数据库成本",
    snapshot: "另一个会话里的答案。",
  });

  assert.deepEqual(
    store.list(contextA, { query: "数据库" }).map((pin) => pin.title),
    ["数据库成本"],
  );
  assert.deepEqual(
    store.list(contextA, { query: "三年" }).map((pin) => pin.title),
    ["数据库成本"],
  );
  assert.equal(store.list(contextB, { query: "三年" }).length, 0);
});
