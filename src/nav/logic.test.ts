import assert from "node:assert/strict";
import { test } from "node:test";
import {
  backTo,
  drivesFocus,
  hashId,
  pageKey,
  revealAt,
  shouldHandle,
  sideOf,
  stepTrail,
  type ClickInfo,
  type KeyInfo,
} from "./logic.ts";

const here = "https://anchorite-no.github.io/";
const plain: ClickInfo = { button: 0, meta: false, ctrl: false, shift: false, alt: false, defaultPrevented: false };
const link = (href: string, extra: Partial<{ target: string; download: boolean }> = {}) => ({
  href,
  target: extra.target ?? "",
  download: extra.download ?? false,
});

test("站内的普通左键点击：接管", () => {
  assert.equal(shouldHandle(plain, link("/posts/a/"), here)?.pathname, "/posts/a/");
});

test("修饰键、中键、新标签页、下载：交给浏览器", () => {
  for (const k of ["meta", "ctrl", "shift", "alt"] as const) {
    assert.equal(shouldHandle({ ...plain, [k]: true }, link("/posts/a/"), here), null, k);
  }
  assert.equal(shouldHandle({ ...plain, button: 1 }, link("/posts/a/"), here), null);
  assert.equal(shouldHandle(plain, link("/posts/a/", { target: "_blank" }), here), null);
  assert.equal(shouldHandle(plain, link("/posts/a/", { download: true }), here), null);
  assert.equal(shouldHandle({ ...plain, defaultPrevented: true }, link("/posts/a/"), here), null);
});

test("站外链接、同一页的锚点、不是页面的文件：交给浏览器", () => {
  assert.equal(shouldHandle(plain, link("https://github.com/"), here), null);
  assert.equal(shouldHandle(plain, link("#top"), here), null);
  assert.equal(shouldHandle(plain, link("/rss.xml"), here), null);
  assert.equal(shouldHandle(plain, link("/images/a.png"), here), null);
});

test("别的页面带锚点：接管（换页以后滚到锚点）", () => {
  assert.equal(shouldHandle(plain, link("/posts/a/#x"), here)?.hash, "#x");
});

test("坏掉的链接不接管", () => {
  assert.equal(shouldHandle(plain, link("http://[bad"), here), null);
});

test("锚点名：正常的解码，坏掉的百分号编码原样用，不抛错", () => {
  assert.equal(hashId("#%E5%BC%B9%E7%B0%A7"), "弹簧");
  assert.equal(hashId("#a%E0%A4%A"), "a%E0%A4%A");
  assert.equal(hashId(""), "");
});

test("缓存的键：同一页不同锚点算一页，index.html 和目录算一页", () => {
  assert.equal(pageKey(new URL("https://x.io/posts/a/#y")), "/posts/a/");
  assert.equal(pageKey(new URL("https://x.io/posts/a/index.html")), "/posts/a/");
  assert.equal(pageKey(new URL("https://x.io/?p=1")), "/?p=1");
});

test("换栏目的方向按顶栏的顺序：去右边是 1，回左边是 -1", () => {
  const order = ["posts", "lab"];
  assert.equal(sideOf(order, "posts", "lab"), 1);
  assert.equal(sideOf(order, "lab", "posts"), -1);
});

test("同一个栏目、认不出的栏目：不横着挪", () => {
  const order = ["posts", "lab"];
  assert.equal(sideOf(order, "posts", "posts"), 0);
  assert.equal(sideOf(order, "posts", "about"), 0);
  assert.equal(sideOf(order, undefined, "lab"), 0);
});

test("从列表点进文章：身后最近的列表就是那一条，回列表退一步", () => {
  const list = { depth: 0 };
  const post = stepTrail(list, "/", true);
  assert.deepEqual(post, { depth: 1, list: { depth: 0, page: "/" } });
  assert.equal(backTo(post, "/"), -1);
});

test("文章里跳过锚点、又去了下一篇：身后的列表照抄，回列表一次退到那一条", () => {
  const post = stepTrail({ depth: 3 }, "/", true);
  const jumped = stepTrail(post, "/posts/a/", false);
  const next = stepTrail(jumped, "/posts/a/", false);
  assert.equal(next.depth, 6);
  assert.equal(backTo(next, "/"), -3);
});

test("直接打开的文章、去的不是身后那一页、没记过第几条：往前开", () => {
  assert.equal(backTo({ depth: 0 }, "/"), 0);
  assert.equal(backTo(stepTrail({ depth: 0 }, "/", true), "/lab"), 0);
  assert.equal(backTo({ list: { depth: 0, page: "/" } }, "/"), 0);
});

test("没记过第几条的一页（旧的历史）往前走：从 0 接着数，差照样对", () => {
  const post = stepTrail({}, "/", true);
  assert.equal(backTo(post, "/"), -1);
});

test("回列表时露出那一行：从顶上就看得见不滚，不然放在看得见的那一条正中，滚不过头", () => {
  assert.equal(revealAt(300, 46, 86, 800, 5000), 0);
  assert.equal(revealAt(2000, 46, 86, 800, 5000), 2000 + 23 - 443);
  assert.equal(revealAt(4900, 46, 86, 800, 4300), 4300);
  assert.equal(revealAt(780, 46, 86, 800, 0), 0);
});

const key = (k: string, mods: Partial<Omit<KeyInfo, "key">> = {}): KeyInfo => ({
  key: k,
  alt: false,
  ctrl: false,
  meta: false,
  ...mods,
});

test("键盘在走焦点：Tab（含 Shift+Tab）、回车、浏览器的前进后退", () => {
  for (const k of [key("Tab"), key("Enter")]) assert.equal(drivesFocus(k), true, k.key);
  for (const side of ["ArrowLeft", "ArrowRight"]) {
    assert.equal(drivesFocus(key(side, { alt: true })), true, `Alt ${side}`);
    assert.equal(drivesFocus(key(side, { meta: true })), true, `⌘ ${side}`);
  }
  assert.equal(drivesFocus(key("[", { meta: true })), true);
  assert.equal(drivesFocus(key("]", { meta: true })), true);
});

test("滚着读、单按修饰键、别的快捷键：不算键盘在走焦点", () => {
  for (const k of [" ", "PageDown", "PageUp", "Home", "End", "ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight"]) {
    assert.equal(drivesFocus(key(k)), false, `滚动键 ${JSON.stringify(k)}`);
  }
  for (const k of ["Shift", "Control", "Alt", "Meta", ""]) assert.equal(drivesFocus(key(k)), false, `修饰键 ${k}`);
  assert.equal(drivesFocus(key("f", { ctrl: true })), false, "Ctrl F");
  assert.equal(drivesFocus(key("f", { meta: true })), false, "⌘ F");
  assert.equal(drivesFocus(key("Enter", { ctrl: true })), false, "Ctrl 回车是开新标签页");
  assert.equal(drivesFocus(key("Tab", { ctrl: true })), false, "Ctrl Tab 是换标签页");
  assert.equal(drivesFocus(key("ArrowLeft", { ctrl: true, alt: true })), false);
});
