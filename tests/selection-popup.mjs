import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const host = {
  focus: null,
  selection: null,
  opened: [],
  closed: [],
};
globalThis.testHerdr = host;
const moduleBody = `
  const h = globalThis.testHerdr;
  export const focused = () => h.focus;
  export const terminals = () => [{address:"t", selection:h.selection}];
  export const terminalRows = (_, from, count) => ({ rows: Array.from({ length:count }, () => ({
    cells: Array.from(h.row, text => ({ text, wide:false }))
  })) });
  export const settings = () => ({zoom:1});
  export const openOverlay = spec => { h.opened.push(spec); return "overlay-id"; };
  export const closeOverlay = id => h.closed.push(id);
`;
registerHooks({
  resolve(id, context, next) {
    if (id === "herdr") return { url: "data:text/javascript," + encodeURIComponent(moduleBody), shortCircuit: true };
    return next(id, context);
  },
});
const { SelectionGesture } = await import("../mods/side-chat-pane/selection.js");
const range = { start: { row: 4, col: 1 }, end: { row: 4, col: 12 } };
const bounds = { x: 200, y: 40, width: 400, height: 32 };
const start = { x: 270, y: 200 };
const end = { x: 390, y: 200 };

function fixture(app = "codex") {
  const gesture = new SelectionGesture();
  const pane = { pane: "p", terminal: "t", tab: "tab", app };
  host.focus = { ...pane, selection: null };
  host.selection = null;
  host.opened = [];
  host.closed = [];
  host.row = "some selectable words";
  let clipboard = "old text";
  let pending;
  const cx = {
    read_from_clipboard: () => clipboard,
    sleep: async () => {},
    spawn(fn) { pending = fn(cx); return { cancel() {} }; },
  };
  return {
    press(position = start, count = 1) {
      gesture.press({ bounds, position, button: "left", click_count: count }, pane, cx);
    },
    move() { gesture.move({ bounds, position: end, pressed_button: "left" }, pane, cx); },
    async release(position = end) {
      gesture.release({ bounds, position, button: "left" }, pane, cx);
      await pending;
    },
    copy(text) { clipboard = text; },
  };
}

test("plain clicks and unselected drags leave the button hidden", async () => {
  const f = fixture();
  f.press();
  await f.release(start);
  f.press();
  f.move();
  await f.release();
  assert.deepEqual(host.opened, []);
});

test("a native drag opens a non-focusing window above the selected line", async () => {
  const f = fixture();
  f.press();
  f.move();
  host.selection = range;
  await f.release();
  assert.equal(host.opened.length, 1);
  const [popup] = host.opened;
  assert.equal(popup.kind, "window");
  assert.equal(popup.props.range, "4,1,4,12");
  assert.equal(popup.at.x + popup.width / 2, (start.x + end.x) / 2);
  assert.equal(popup.at.y + popup.height, start.y - 9);
});

test("a terminal-captured press can be picked up on its first held move", async () => {
  const f = fixture();
  f.move();
  host.focus.selection = range;
  await f.release();
  assert.equal(host.opened.length, 1);
});

test("a native range containing only whitespace stays hidden", async () => {
  const f = fixture();
  host.row = "                ";
  f.press();
  f.move();
  host.selection = range;
  await f.release();
  assert.deepEqual(host.opened, []);
});

test("a backwards multiline drag uses the upper endpoint", async () => {
  const f = fixture();
  f.press(end);
  f.move();
  host.focus.selection = range;
  await f.release({ x: 240, y: 130 });
  assert.equal(host.opened[0].at.y, 130 - 37);
  assert.ok(host.opened[0].at.x >= bounds.x);
});

test("double-click selection can open without a mouse move", async () => {
  const f = fixture();
  f.press(start, 2);
  host.focus.selection = range;
  await f.release(start);
  assert.equal(host.opened.length, 1);
});

test("Claude's own drag requires a fresh nonblank copy on release", async () => {
  const f = fixture("claude-code");
  for (const text of ["old text", "   ", "selected words"]) {
    f.press();
    f.move();
    f.copy(text);
    await f.release();
  }
  assert.equal(host.opened.length, 1);
  assert.equal(host.opened[0].props.range, null);
});

test("a focus change during selection cannot open a button in the new pane", async () => {
  const f = fixture();
  f.press();
  f.move();
  host.focus = { ...host.focus, pane: "other", selection: range };
  await f.release();
  assert.deepEqual(host.opened, []);
});
