import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { emptyThread, threadKey, type QuoteThread } from "../../lib/thread.ts";
import type { Change, Page } from "./page.ts";

// page.ts 经 api.ts 引到 src/config.ts，它一加载就读 import.meta.env（Astro 给的，Node 里没有）：换成一份空的常量。
registerHooks({
  load(url, context, next) {
    if (url.endsWith("/src/config.ts")) return { format: "module", source: "export const COMMENTS_SERVICE = ''; export const REPO = ''; export const COMMENTS_ON = false;", shortCircuit: true };
    return next(url, context);
  },
});
const { flipHeart, likeCount, shownCount, takeLikes, wantedOn } = await import("./likes.ts");

/** 等着手动给结果的一次请求。 */
interface Ask {
  on: boolean;
  resolve(n: number): void;
  reject(e: unknown): void;
}

/** 只有喜欢要用的那几样的一页；api.like 每调一次记一条，结果由测试给。 */
function fakePage() {
  const asks: Ask[] = [];
  const seen: Change[] = [];
  const p = {
    post: "a",
    data: { post: null, quotes: [] },
    likes: new Map<string, number>(),
    mine: new Set<string>(),
    wants: new Map(),
    syncs: new Map(),
    touched: new Set<string>(),
    likeMissed: new Map<string, string>(),
    listeners: new Set([(c: Change) => seen.push(c)]),
    api: {
      like: (_post: string, _key: string, on: boolean) => new Promise<number>((resolve, reject) => asks.push({ on, resolve, reject })),
    },
  } as unknown as Page;
  return { p, asks, seen };
}

/** 让已经排着的 then 都跑完。 */
const settle = () => new Promise((r) => setTimeout(r, 0));

test("画出来的数：点了还没对上，照读者要的那一头加减一", () => {
  const { p } = fakePage();
  p.likes.set("k", 3);
  assert.equal(likeCount(p, "k"), 3);
  assert.equal(likeCount(p, "没有"), 0);
  assert.equal(wantedOn(p, "k"), false);
  assert.equal(shownCount(p, "k"), 3);
  p.wants.set("k", { on: true });
  assert.equal(wantedOn(p, "k"), true);
  assert.equal(shownCount(p, "k"), 4);
  p.mine.add("k");
  assert.equal(shownCount(p, "k"), 3);
  p.wants.set("k", { on: false });
  assert.equal(shownCount(p, "k"), 2);
});

test("点一下：同一帧就画成喜欢，对上以后用服务给的数", async () => {
  const { p, asks, seen } = fakePage();
  p.likes.set("k", 1);
  p.likeMissed.set("k", "刚才没点上");
  const done = flipHeart(p, "k");
  assert.equal(shownCount(p, "k"), 2);
  assert.ok(!p.likeMissed.has("k"));
  assert.deepEqual(seen[0], { kind: "heart", id: "k" });
  await settle();
  assert.deepEqual(
    asks.map((a) => a.on),
    [true],
  );
  // 别人同时也点了：服务说是 5。
  asks[0].resolve(5);
  await done;
  assert.ok(p.mine.has("k"));
  assert.equal(likeCount(p, "k"), 5);
  assert.equal(p.wants.size, 0);
  assert.equal(p.syncs.size, 0);
  assert.ok(p.touched.has("k"));
});

test("等网络时又点：改主意了，接着对到最后要的那一头，不排队一下一下去切", async () => {
  const { p, asks } = fakePage();
  const first = flipHeart(p, "k");
  await settle();
  // 第一下还在路上，又点两下：最后要的还是喜欢，已经在送的那一下就够了。
  assert.equal(flipHeart(p, "k"), first);
  assert.equal(shownCount(p, "k"), 0);
  flipHeart(p, "k");
  assert.equal(shownCount(p, "k"), 1);
  asks[0].resolve(1);
  await first;
  assert.deepEqual(
    asks.map((a) => a.on),
    [true],
  );
  assert.ok(p.mine.has("k"));

  // 再来：点一下取消，路上又改回喜欢。
  const again = flipHeart(p, "k");
  await settle();
  flipHeart(p, "k");
  asks[1].resolve(0);
  await settle();
  // 第一下（取消）对上了，读者最后要的是喜欢：接着送一下喜欢。
  assert.deepEqual(
    asks.map((a) => a.on),
    [true, false, true],
  );
  asks[2].resolve(1);
  await again;
  assert.ok(p.mine.has("k"));
  assert.equal(likeCount(p, "k"), 1);
});

test("没点上：改回原来的样子，错误交给点的那一处", async () => {
  const { p, asks } = fakePage();
  p.likes.set("k", 2);
  const done = flipHeart(p, "k");
  await settle();
  assert.equal(likeCount(p, "k"), 3);
  const why = new Error("连不上");
  asks[0].reject(why);
  await assert.rejects(done, (e) => e === why);
  assert.ok(!p.mine.has("k"));
  assert.equal(likeCount(p, "k"), 2);
  assert.equal(shownCount(p, "k"), 2);
  assert.equal(p.wants.size, 0);
  assert.equal(p.syncs.size, 0);
  assert.ok(!p.touched.has("k"));
});

test("读进来的喜欢：读者动过的照本地的；被喜欢过、还没有帖子的句子加进来", () => {
  const { p } = fakePage();
  const q = (quote: string): QuoteThread => ({ kind: "quote", post: "a", quote, prefix: "", suffix: "" });
  const had = q("早就有帖子的一句");
  p.data.quotes.push(emptyThread(threadKey(had), had, { id: "D_1", number: 1, url: "u" }));
  // 读的途中：x 刚点了喜欢（已经对上），y 点了取消（已经对上），z 还在送。
  p.touched = new Set(["x", "y"]);
  p.likes = new Map([
    ["x", 2],
    ["y", 0],
    ["z", 7],
  ]);
  p.mine = new Set(["x"]);
  p.wants.set("z", { on: true });
  const fresh = q("只被喜欢过的一句");
  takeLikes(p, { counts: { x: 1, y: 1, z: 6, w: 4 }, quotes: [had, fresh], mine: ["y", "w"] });
  assert.deepEqual(Object.fromEntries(p.likes), { x: 2, y: 0, z: 7, w: 4 });
  assert.deepEqual([...p.mine].sort(), ["w", "x"]);
  assert.deepEqual(
    p.data.quotes.map((t) => [t.key, t.id]),
    [
      [threadKey(had), "D_1"],
      [threadKey(fresh), ""],
    ],
  );
});
