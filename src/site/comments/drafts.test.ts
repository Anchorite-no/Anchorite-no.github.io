import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import type { QuoteThread } from "../../lib/thread.ts";
import type { Composer } from "./compose.ts";
import type { Page } from "./page.ts";

// api.ts 引的 src/config.ts 一加载就读 import.meta.env（Astro 给的，Node 里没有）：换成一份空的常量。
registerHooks({
  load(url, context, next) {
    if (url.endsWith("/src/config.ts")) return { format: "module", source: "export const COMMENTS_SERVICE = ''; export const REPO = ''; export const COMMENTS_ON = false;", shortCircuit: true };
    return next(url, context);
  },
});
const { ApiError } = await import("./api.ts");
const { dropKept, isKept, keepFailed, markLogin, putDraft, saveKept, takeDraft, takeKept } = await import("./drafts.ts");

/** 内存里的 sessionStorage。 */
const memory = new Map<string, string>();
Object.defineProperty(globalThis, "sessionStorage", {
  configurable: true,
  value: {
    getItem: (k: string) => memory.get(k) ?? null,
    setItem: (k: string, v: string) => void memory.set(k, String(v)),
    removeItem: (k: string) => void memory.delete(k),
  },
});
const KEPT = "anchorite-comments-kept";

function fakePage(): Page {
  return { drafts: new Map(), failed: new Map(), boxes: new Map() } as unknown as Page;
}

/** 开着的框：只记往里加了什么、说了什么。 */
function fakeBox(value: string) {
  const said: [unknown, boolean | undefined][] = [];
  const box = {
    value: () => value,
    append: (t: string) => void (value = `${value}${t}`),
    failed: (e: unknown, keep?: boolean) => void said.push([e, keep]),
  } as unknown as Composer;
  return { box, said, now: () => value };
}

const ref: QuoteThread = { kind: "quote", post: "a", quote: "一句话", prefix: "", suffix: "" };

test("草稿：关掉时记下（空的不记），打开时拿走", () => {
  const p = fakePage();
  putDraft(p, "k", "写了一半");
  assert.equal(p.drafts.get("k"), "写了一半");
  putDraft(p, "k", "  \n ");
  assert.ok(!p.drafts.has("k"));
  putDraft(p, "k", "又写了");
  assert.equal(takeDraft(p, "k"), "又写了");
  assert.ok(!p.drafts.has("k"));
  assert.equal(takeDraft(p, "k"), undefined);
});

test("没发出去、框已经关了：字记回草稿，后来又写的接在前面，连同为什么", () => {
  const p = fakePage();
  const why = new ApiError("连不上评论服务", "network");
  keepFailed(p, "k", "第一段", why);
  assert.equal(p.drafts.get("k"), "第一段");
  assert.equal(p.failed.get("k"), why);
  // 这一句后来又写了别的、关掉了：没发出去的接在后面，空一行。
  p.drafts.set("k", "后来写的");
  keepFailed(p, "k", "第一段", why);
  assert.equal(p.drafts.get("k"), "后来写的\n\n第一段");
  // 同一段又失败一次：不重复接。
  p.drafts.set("k", "第一段");
  keepFailed(p, "k", "第一段", why);
  assert.equal(p.drafts.get("k"), "第一段");
  // 草稿里已经带着这一段、后面又接着写了：草稿原样留着，后写的不丢。
  // 草稿只认一模一样的。字面上以它开头、碰巧含着它的都照样接在后面：宁可重复，不丢。
  p.drafts.set("k", "第一段，又接着写的");
  keepFailed(p, "k", "第一段", why);
  assert.equal(p.drafts.get("k"), ["第一段，又接着写的", "第一段"].join(String.fromCharCode(10, 10)));
  p.drafts.set("k", "我觉得好看");
  keepFailed(p, "k", "好", why);
  assert.equal(p.drafts.get("k"), ["我觉得好看", "好"].join(String.fromCharCode(10, 10)));
});

test("读者自己关了登录窗口：字照样记回去，但不算失败", () => {
  const p = fakePage();
  keepFailed(p, "k", "字", new ApiError("登录窗口关掉了", "cancel"));
  assert.equal(p.drafts.get("k"), "字");
  assert.ok(!p.failed.has("k"));
});

test("这一句的框正开着：字接在框里（已经在了就不接），当场说", () => {
  const p = fakePage();
  const { box, said, now } = fakeBox("又写的");
  p.boxes.set("k", box);
  const why = new ApiError("连不上评论服务", "network");
  keepFailed(p, "k", "没发出去的", why);
  assert.equal(now(), "又写的没发出去的");
  assert.deepEqual(said, [[why, true]]);
  // 开着的就是发出去的那个框：字还在里面（在它前面又写了别的也认得出），不再接一遍。
  keepFailed(p, "k", "没发出去的", why, box);
  assert.equal(now(), "又写的没发出去的");
  keepFailed(p, "k", "别的", new ApiError("登录窗口关掉了", "cancel"));
  assert.equal(now(), "又写的没发出去的别的");
  assert.equal(said.length, 2);
  assert.equal(p.drafts.size, 0);
  assert.equal(p.failed.size, 0);
});

test("刷新、去登录之前记下的那一份：同一篇才拿走，登录前记的带着 login", () => {
  memory.clear();
  saveKept({ post: "a", text: "字", where: "quote", ref });
  assert.equal(takeKept("b"), null);
  assert.ok(memory.has(KEPT));
  markLogin();
  assert.deepEqual(takeKept("a"), { post: "a", text: "字", where: "quote", ref, login: true });
  assert.ok(!memory.has(KEPT));
  assert.equal(takeKept("a"), null);
  saveKept({ post: "a", text: "字", where: "post" });
  dropKept();
  assert.equal(takeKept("a"), null);
});

test("存着的那一份坏了：当成没有", () => {
  for (const raw of ["{", "null", "3", '"a"', "[]", JSON.stringify({ post: "a", text: "字" }), JSON.stringify({ post: "a", text: "字", where: "quote", ref: { kind: "post", post: "a" } })]) {
    memory.set(KEPT, raw);
    assert.equal(takeKept("a"), null, raw);
  }
});

test("存着的那一份像不像样", () => {
  assert.ok(isKept({ post: "a", text: "", where: "post" }));
  assert.ok(isKept({ post: "a", text: "字", where: "quote", ref, login: true }));
  assert.ok(isKept({ post: "a", text: "字", where: "pop", key: "a#x" }));
  assert.ok(isKept({ post: "a", text: "字", where: "reply", id: "DC_1" }));
  assert.ok(isKept({ post: "a", text: "字", where: "reply", id: "DC_1", pop: "a#x" }));
  for (const bad of [
    null,
    { text: "字", where: "post" },
    { post: "a", where: "post" },
    { post: "a", text: "字", where: "post", login: "yes" },
    { post: "a", text: "字", where: "somewhere" },
    { post: "a", text: "字", where: "quote" },
    { post: "a", text: "字", where: "quote", ref: { ...ref, quote: "" } },
    { post: "a", text: "字", where: "pop" },
    { post: "a", text: "字", where: "reply" },
    { post: "a", text: "字", where: "reply", id: "DC_1", pop: 3 },
  ])
    assert.ok(!isKept(bad), JSON.stringify(bad));
});
