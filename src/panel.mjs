import { App } from "@modelcontextprotocol/ext-apps";

const app = new App(
  { name: "followup-pinboard", version: "0.1.0" },
  {},
  { autoResize: false },
);

const $ = (id) => document.getElementById(id);
const elements = {
  app: $("app"),
  threadLabel: $("threadLabel"),
  newButton: $("newButton"),
  searchInput: $("searchInput"),
  count: $("count"),
  editor: $("editor"),
  editorTitle: $("editorTitle"),
  closeEditor: $("closeEditor"),
  cancelEditor: $("cancelEditor"),
  form: $("pinForm"),
  title: $("titleInput"),
  question: $("questionInput"),
  snapshot: $("snapshotInput"),
  note: $("noteInput"),
  source: $("sourceInput"),
  savePin: $("savePin"),
  notice: $("notice"),
  pinList: $("pinList"),
  emptyState: $("emptyState"),
};

let state = {
  pins: [],
  query: "",
  editingId: null,
  busy: false,
  connected: false,
  threadLabel: "",
};

function showNotice(message) {
  elements.notice.textContent = message;
  elements.notice.hidden = !message;
}

function unpackResult(result) {
  const data =
    result?.structuredContent ??
    result?._meta?.followupPinboard ??
    (() => {
      const text = result?.content?.find((item) => item.type === "text")?.text;
      if (!text) return null;
      try {
        return JSON.parse(text);
      } catch {
        return null;
      }
    })();

  if (result?.isError || data?.ok === false) {
    const message =
      data?.error?.message ??
      result?.content?.find((item) => item.type === "text")?.text ??
      "操作失败，请重试。";
    throw new Error(message);
  }
  return data;
}

async function rpc(name, args = {}) {
  const result = await app.callServerTool({ name, arguments: args });
  return unpackResult(result);
}

function applyBoard(data) {
  state.pins = Array.isArray(data?.pins) ? data.pins : [];
  state.threadLabel = data?.threadLabel || "";
  elements.threadLabel.textContent = state.threadLabel
    ? `当前会话 · ${state.threadLabel}`
    : "当前会话";
  render();
}

async function reload() {
  showNotice("");
  elements.app.dataset.state = "loading";
  const data = await rpc("load_pinboard", {
    query: state.query || undefined,
  });
  applyBoard(data);
  elements.app.dataset.state = "ready";
}

function formatDate(timestamp) {
  if (!timestamp) return "";
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(timestamp));
}

function button(text, className, onClick, ariaLabel) {
  const node = document.createElement("button");
  node.type = "button";
  node.className = className;
  node.textContent = text;
  if (ariaLabel) node.setAttribute("aria-label", ariaLabel);
  node.addEventListener("click", onClick);
  return node;
}

function textElement(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.textContent = text;
  return node;
}

function pinAsText(pin) {
  const blocks = [`# ${pin.title}`];
  if (pin.question) blocks.push(`原追问：\n${pin.question}`);
  blocks.push(`回答：\n${pin.snapshot}`);
  if (pin.note) blocks.push(`备注：\n${pin.note}`);
  return blocks.join("\n\n");
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    showNotice("已复制到剪贴板。");
    window.setTimeout(() => showNotice(""), 1400);
    return;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    if (!ok) throw new Error("无法访问剪贴板。");
    showNotice("已复制到剪贴板。");
    window.setTimeout(() => showNotice(""), 1400);
  }
}

function resetEditor() {
  state.editingId = null;
  elements.form.reset();
  elements.editorTitle.textContent = "挂起一段讨论";
  elements.savePin.textContent = "保存到当前会话";
  elements.editor.hidden = true;
}

function openEditor(pin) {
  state.editingId = pin?.id ?? null;
  elements.form.reset();
  elements.editorTitle.textContent = pin ? "编辑挂起内容" : "挂起一段讨论";
  elements.savePin.textContent = pin ? "保存修改" : "保存到当前会话";
  elements.editor.hidden = false;
  if (pin) {
    elements.title.value = pin.title;
    elements.question.value = pin.question;
    elements.snapshot.value = pin.snapshot;
    elements.note.value = pin.note;
    elements.source.value = pin.sourceLabel;
  }
  elements.title.focus();
  elements.editor.scrollIntoView({ block: "nearest" });
}

async function saveInlineNote(pin, textarea, saveButton) {
  if (state.busy) return;
  state.busy = true;
  saveButton.disabled = true;
  showNotice("");
  try {
    const data = await rpc("update_pinboard_pin", {
      id: pin.id,
      note: textarea.value,
    });
    applyBoard(data);
    showNotice("备注已保存。");
    window.setTimeout(() => showNotice(""), 1200);
  } catch (error) {
    showNotice(error.message);
    saveButton.disabled = false;
  } finally {
    state.busy = false;
  }
}

function renderCard(pin) {
  const card = document.createElement("article");
  card.className = "pin-card";
  card.dataset.pinId = pin.id;

  const head = document.createElement("div");
  head.className = "card-head";
  const titleWrap = document.createElement("div");
  titleWrap.className = "card-title-wrap";
  titleWrap.append(textElement("h2", "", pin.title));

  const meta = document.createElement("div");
  meta.className = "card-meta";
  const created = document.createElement("span");
  created.textContent = formatDate(pin.createdAt);
  meta.append(created);
  if (pin.sourceLabel) meta.append(textElement("span", "", pin.sourceLabel));
  titleWrap.append(meta);

  const actions = document.createElement("div");
  actions.className = "card-actions";
  actions.append(
    button("编辑", "card-action", () => openEditor(pin)),
    button("复制", "card-action", () => {
      void copyText(pinAsText(pin)).catch((error) => showNotice(error.message));
    }),
    button("删除", "card-action danger", () => {
      if (!window.confirm(`永久删除“${pin.title}”？`)) return;
      if (state.busy) return;
      state.busy = true;
      void rpc("delete_pinboard_pin", { id: pin.id })
        .then((data) => {
          applyBoard(data);
          showNotice("卡片已删除。");
          window.setTimeout(() => showNotice(""), 1200);
        })
        .catch((error) => showNotice(error.message))
        .finally(() => {
          state.busy = false;
        });
    }),
  );
  head.append(titleWrap, actions);
  card.append(head);

  if (pin.question) {
    const block = document.createElement("section");
    block.className = "context-block";
    block.append(
      textElement("span", "block-label", "原追问 / 上下文"),
      textElement("p", "", pin.question),
    );
    card.append(block);
  }

  const snapshot = document.createElement("section");
  snapshot.className = "snapshot-block";
  const answer = textElement("pre", "snapshot", pin.snapshot);
  snapshot.append(textElement("span", "block-label", "挂起的回答"), answer);
  if (pin.snapshot.length > 520 || pin.snapshot.split("\n").length > 7) {
    const toggle = button("展开全文", "expand-button", () => {
      const expanded = card.classList.toggle("expanded");
      toggle.textContent = expanded ? "收起" : "展开全文";
    });
    snapshot.append(toggle);
  }
  card.append(snapshot);

  const noteZone = document.createElement("section");
  noteZone.className = "note-zone";
  const noteLabel = document.createElement("label");
  noteLabel.textContent = "备注";
  noteLabel.htmlFor = `note-${pin.id}`;
  const row = document.createElement("div");
  row.className = "note-row";
  const note = document.createElement("textarea");
  note.id = `note-${pin.id}`;
  note.maxLength = 16000;
  note.rows = 1;
  note.placeholder = "给这张卡片补一句说明…";
  note.value = pin.note;
  const save = button("保存备注", "btn", () => {
    void saveInlineNote(pin, note, save);
  });
  save.disabled = true;
  note.addEventListener("input", () => {
    save.disabled = note.value === pin.note || state.busy;
    note.style.height = "auto";
    note.style.height = `${Math.min(note.scrollHeight, 160)}px`;
  });
  row.append(note, save);
  noteZone.append(noteLabel, row);
  card.append(noteZone);
  return card;
}

function render() {
  elements.pinList.replaceChildren();
  elements.count.textContent = `${state.pins.length} 张`;
  elements.newButton.disabled = state.busy;
  if (!state.pins.length) {
    elements.emptyState.hidden = false;
    elements.pinList.append(elements.emptyState);
    return;
  }
  elements.emptyState.hidden = true;
  for (const pin of state.pins) elements.pinList.append(renderCard(pin));
}

let searchTimer;
elements.searchInput.addEventListener("input", () => {
  window.clearTimeout(searchTimer);
  searchTimer = window.setTimeout(() => {
    state.query = elements.searchInput.value.trim();
    void reload().catch((error) => showNotice(error.message));
  }, 180);
});

elements.newButton.addEventListener("click", () => openEditor(null));
elements.closeEditor.addEventListener("click", resetEditor);
elements.cancelEditor.addEventListener("click", resetEditor);
elements.form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (state.busy) return;
  showNotice("");
  state.busy = true;
  elements.savePin.disabled = true;
  const payload = {
    title: elements.title.value.trim() || undefined,
    question: elements.question.value.trim() || undefined,
    snapshot: elements.snapshot.value.trim(),
    note: elements.note.value.trim() || undefined,
    sourceLabel: elements.source.value.trim() || undefined,
  };
  try {
    const data = state.editingId
      ? await rpc("update_pinboard_pin", { id: state.editingId, ...payload })
      : await rpc("save_pinboard_pin", payload);
    applyBoard(data);
    resetEditor();
  } catch (error) {
    showNotice(error.message);
  } finally {
    state.busy = false;
    elements.savePin.disabled = false;
  }
});

async function initialize() {
  try {
    await app.connect();
    state.connected = true;
    await reload();
  } catch (error) {
    elements.app.dataset.state = "error";
    elements.threadLabel.textContent = "无法连接 Codex";
    elements.pinList.replaceChildren(elements.emptyState);
    elements.emptyState.hidden = false;
    showNotice(error instanceof Error ? error.message : "无法连接 Codex 会话。");
  }
}

void initialize();
