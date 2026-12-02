import assert from "node:assert/strict";
import { test } from "node:test";
import { hashId, pageKey, shouldHandle, sideOf, type ClickInfo } from "./route.ts";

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
