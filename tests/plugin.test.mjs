import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const server = join(root, "plugins", "followup-pinboard", "server.cjs");

test("the built MCP plugin exposes the sidebar and model tools", async (t) => {
  const data = mkdtempSync(join(tmpdir(), "followup-pinboard-mcp-"));
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [server],
    env: {
      ...process.env,
      FOLLOWUP_PINBOARD_DATA: data,
      FOLLOWUP_PINBOARD_SCOPE: "integration-scope",
      FOLLOWUP_PINBOARD_THREAD_ID: "integration-thread",
    },
    stderr: "pipe",
  });
  const client = new Client({
    name: "followup-pinboard-test",
    version: "0.1.0",
  });

  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    const names = new Set(tools.map((tool) => tool.name));
    for (const expected of [
      "open_followup_pinboard",
      "load_pinboard",
      "save_pinboard_pin",
      "list_followup_pins",
      "create_followup_pin",
    ]) {
      assert.equal(names.has(expected), true, `missing tool: ${expected}`);
    }

    const launcher = tools.find((tool) => tool.name === "open_followup_pinboard");
    assert.equal(launcher._meta.ui.resourceUri.startsWith("ui://followup-pinboard/"), true);
    assert.deepEqual(launcher._meta.ui.entrypoints, [{ type: "thread" }]);

    const created = await client.callTool({
      name: "create_followup_pin",
      arguments: {
        title: "测试卡片",
        snapshot: "这是一段独立保存的回答。",
        note: "仅用于集成测试。",
      },
    });
    assert.notEqual(created.isError, true);

    const loaded = await client.callTool({
      name: "load_pinboard",
      arguments: {},
    });
    assert.equal(loaded.structuredContent.pins.length, 1);
    assert.equal(loaded.structuredContent.pins[0].title, "测试卡片");

    const resource = await client.readResource({
      uri: "ui://followup-pinboard/panel-0.1.0.html",
    });
    assert.equal(resource.contents[0].mimeType, "text/html;profile=mcp-app");
    assert.match(resource.contents[0].text, /追问挂板/);
  } finally {
    await client.close().catch(() => {});
    rmSync(data, { recursive: true, force: true });
  }
});

test("the Windows PowerShell launcher starts the bundled MCP server", {
  skip: process.platform !== "win32",
}, async () => {
  const data = mkdtempSync(join(tmpdir(), "followup-pinboard-launch-"));
  const plugin = join(root, "plugins", "followup-pinboard");
  const transport = new StdioClientTransport({
    command: "powershell.exe",
    args: [
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      join(plugin, "run.ps1"),
    ],
    cwd: plugin,
    env: {
      ...process.env,
      FOLLOWUP_PINBOARD_DATA: data,
      FOLLOWUP_PINBOARD_SCOPE: "launcher-scope",
      FOLLOWUP_PINBOARD_THREAD_ID: "launcher-thread",
    },
    stderr: "pipe",
  });
  const client = new Client({
    name: "followup-pinboard-launcher-test",
    version: "0.1.0",
  });
  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    assert.equal(
      tools.some((tool) => tool.name === "open_followup_pinboard"),
      true,
    );
  } finally {
    await client.close().catch(() => {});
    rmSync(data, { recursive: true, force: true });
  }
});

test("the packaged plugin contains buildable public metadata", () => {
  const pluginJson = JSON.parse(
    readFileSync(join(root, "plugins", "followup-pinboard", "plugin.json"), "utf8"),
  );
  const marketplace = JSON.parse(
    readFileSync(join(root, ".agents", "plugins", "marketplace.json"), "utf8"),
  );
  const panel = readFileSync(
    join(root, "plugins", "followup-pinboard", "panel.html"),
    "utf8",
  );

  assert.equal(pluginJson.name, "followup-pinboard");
  assert.equal(pluginJson.extensions["com.openai"].interface.displayName, "追问挂板");
  assert.equal(marketplace.plugins[0].source.path, "./plugins/followup-pinboard");
  assert.match(panel, /<!doctype html>/i);
  assert.equal(panel.includes("/*__PANEL_CSS__*/"), false);
  assert.equal(panel.includes("/*__PANEL_JS__*/"), false);
});
