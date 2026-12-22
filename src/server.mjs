import { readFileSync } from "node:fs";
import { join } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  registerAppResource,
  registerAppTool,
  RESOURCE_MIME_TYPE,
} from "@modelcontextprotocol/ext-apps/server";
import { z } from "zod";
import { contextFromExtra } from "./scope.mjs";
import { openStore } from "./store.mjs";

const VERSION = "0.1.0";
const pluginRoot = __dirname;
const panelHtml = readFileSync(join(pluginRoot, "panel.html"), "utf8");
const panelUri = `ui://followup-pinboard/panel-${VERSION}.html`;
const iconBytes = readFileSync(join(pluginRoot, "assets", "icon.svg")).toString("base64");
const icons = [{
  src: `data:image/svg+xml;base64,${iconBytes}`,
  mimeType: "image/svg+xml",
  sizes: ["96x96"],
}];

const readonly = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};
const writable = {
  ...readonly,
  readOnlyHint: false,
  idempotentHint: false,
};
const appOnlyUi = { ui: { visibility: ["app"] } };

const mcp = new McpServer({
  name: "followup-pinboard",
  title: "追问挂板",
  version: VERSION,
  icons,
});

let store;
function getStore() {
  store ??= openStore();
  return store;
}

function panelResult(data) {
  return {
    content: [{ type: "text", text: JSON.stringify(data) }],
    structuredContent: data,
    _meta: { followupPinboard: data },
  };
}

function modelResult(data) {
  return panelResult(data);
}

function failure(error, code = "pinboardError") {
  const message = error instanceof Error ? error.message : String(error);
  return {
    isError: true,
    content: [{ type: "text", text: message }],
    structuredContent: { ok: false, error: { code, message } },
    _meta: { followupPinboard: { ok: false, error: { code, message } } },
  };
}

function bound(handler) {
  return (args, extra) => {
    const context = contextFromExtra(extra);
    if (!context.scope) {
      return failure(
        "当前会话还没有可供插件识别的线程 ID。请先把会话保存到本机，再打开追问挂板。",
        "missingThread",
      );
    }

    try {
      return handler(context, args, extra);
    } catch (error) {
      return failure(error);
    }
  };
}

function boardPayload(context, input = {}) {
  const pins = getStore().list(context, input);
  return panelResult({
    ok: true,
    threadLabel: context.threadId.slice(0, 8),
    pins,
  });
}

registerAppResource(
  mcp,
  "追问挂板",
  panelUri,
  { description: "查看当前会话中挂起的追问、回答快照和备注。" },
  async () => ({
    contents: [{
      uri: panelUri,
      mimeType: RESOURCE_MIME_TYPE,
      text: panelHtml,
      _meta: {
        ui: {
          prefersBorder: false,
          csp: { connectDomains: [], resourceDomains: [] },
        },
        "openai/ui": {
          preferredDisplayMode: "fullscreen",
          availableDisplayModes: ["fullscreen"],
        },
      },
    }],
  }),
);

registerAppTool(
  mcp,
  "open_followup_pinboard",
  {
    title: "追问挂板",
    description: "在当前 Codex 会话右侧栏打开追问挂板。",
    inputSchema: z.object({}),
    annotations: readonly,
    icons,
    _meta: {
      ui: {
        resourceUri: panelUri,
        visibility: ["app"],
        entrypoints: [{ type: "thread" }],
      },
      "openai/ui": {
        entrypoints: [{ type: "thread" }],
      },
    },
  },
  bound((context) => boardPayload(context)),
);

const boardQuery = z.object({
  query: z.string().max(500).optional(),
  includeArchived: z.boolean().optional(),
}).strict();

const pinInput = z.object({
  title: z.string().max(160).optional(),
  question: z.string().max(12000).optional(),
  snapshot: z.string().min(1).max(60000),
  note: z.string().max(16000).optional(),
  sourceLabel: z.string().max(240).optional(),
}).strict();

const pinPatch = z.object({
  id: z.string().uuid(),
  title: z.string().max(160).optional(),
  question: z.string().max(12000).optional(),
  snapshot: z.string().min(1).max(60000).optional(),
  note: z.string().max(16000).optional(),
  sourceLabel: z.string().max(240).optional(),
  archived: z.boolean().optional(),
}).strict();

const pinId = z.object({ id: z.string().uuid() }).strict();

mcp.registerTool(
  "load_pinboard",
  {
    title: "加载挂板",
    description: "加载当前会话的挂板卡片。仅供追问挂板界面调用。",
    inputSchema: boardQuery,
    annotations: readonly,
    _meta: appOnlyUi,
  },
  bound((context, input) => boardPayload(context, input)),
);

mcp.registerTool(
  "save_pinboard_pin",
  {
    title: "保存挂板卡片",
    description: "保存当前会话的一张挂板卡片。仅供追问挂板界面调用。",
    inputSchema: pinInput,
    annotations: writable,
    _meta: appOnlyUi,
  },
  bound((context, input) => {
    const pin = getStore().create(context, input);
    return boardPayload(context);
  }),
);

mcp.registerTool(
  "update_pinboard_pin",
  {
    title: "更新挂板卡片",
    description: "更新或归档当前会话中的一张挂板卡片。仅供追问挂板界面调用。",
    inputSchema: pinPatch,
    annotations: writable,
    _meta: appOnlyUi,
  },
  bound((context, input) => {
    const pin = getStore().update(context, input.id, input);
    if (!pin) return failure("卡片不存在，或不属于当前会话。", "notFound");
    return boardPayload(context);
  }),
);

mcp.registerTool(
  "delete_pinboard_pin",
  {
    title: "删除挂板卡片",
    description: "永久删除当前会话中的一张挂板卡片。仅供追问挂板界面调用。",
    inputSchema: pinId,
    annotations: { ...writable, destructiveHint: true, idempotentHint: true },
    _meta: appOnlyUi,
  },
  bound((context, input) => {
    if (!getStore().remove(context, input.id)) {
      return failure("卡片不存在，或不属于当前会话。", "notFound");
    }
    return boardPayload(context);
  }),
);

mcp.registerTool(
  "list_followup_pins",
  {
    title: "查看当前会话挂板",
    description: "列出或搜索当前会话中挂起的追问、回答快照和备注。不会读取其他会话。",
    inputSchema: boardQuery,
    annotations: readonly,
  },
  bound((context, input) => modelResult({
    ok: true,
    threadLabel: context.threadId.slice(0, 8),
    pins: getStore().list(context, input),
  })),
);

mcp.registerTool(
  "create_followup_pin",
  {
    title: "挂起当前讨论",
    description: "把当前会话中用户明确选择的一段追问和回答保存为独立卡片。只传相关片段，不要传整段对话。",
    inputSchema: pinInput,
    annotations: writable,
  },
  bound((context, input) => {
    const pin = getStore().create(context, input);
    return modelResult({ ok: true, pin });
  }),
);

mcp.registerTool(
  "update_followup_pin",
  {
    title: "更新挂起讨论",
    description: "更新当前会话中的挂板卡片标题、原文快照、备注或归档状态。",
    inputSchema: pinPatch,
    annotations: writable,
  },
  bound((context, input) => {
    const pin = getStore().update(context, input.id, input);
    if (!pin) return failure("卡片不存在，或不属于当前会话。", "notFound");
    return modelResult({ ok: true, pin });
  }),
);

mcp.registerTool(
  "delete_followup_pin",
  {
    title: "删除挂起讨论",
    description: "永久删除当前会话中的一张挂板卡片。只有用户明确要求删除时才调用。",
    inputSchema: pinId,
    annotations: { ...writable, destructiveHint: true, idempotentHint: true },
  },
  bound((context, input) => {
    const removed = getStore().remove(context, input.id);
    if (!removed) return failure("卡片不存在，或不属于当前会话。", "notFound");
    return modelResult({ ok: true, id: input.id });
  }),
);

const transport = new StdioServerTransport();
mcp.connect(transport).catch(() => {
  process.exitCode = 1;
});
