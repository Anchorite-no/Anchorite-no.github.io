import assert from "node:assert/strict";
import { test } from "node:test";
import { threadKey, type QuoteThread } from "../../src/lib/thread.ts";
import { Likes } from "./likes.ts";

const a = "AAAAAAAAAAAAAAAAAAAAAA";
const b = "BBBBBBBBBBBBBBBBBBBBBB";

test("同一个记号对同一样东西只算一次，再点是取消；数按记号数", () => {
  const db = new Likes(":memory:");
  assert.equal(db.set("p1", "p1", a, true, 1), 1);
  assert.equal(db.set("p1", "p1", a, true, 2), 1);
  assert.equal(db.set("p1", "p1", b, true, 3), 2);
  assert.equal(db.set("p1", "p1", a, false, 4), 1);
  assert.equal(db.set("p1", "p1", a, false, 5), 1);
  assert.deepEqual(db.forPost("p1", b), { counts: { p1: 1 }, quotes: [], mine: ["p1"] });
  assert.deepEqual(db.forPost("p1", a).mine, []);
  assert.deepEqual(db.forPost("p1").mine, []);
});

test("一句话：原文记下来；没人喜欢了就不再给；别的文章看不到", () => {
  const db = new Likes(":memory:");
  const ref: QuoteThread = { kind: "quote", post: "p1", quote: "反馈最先落在按钮上。", prefix: "前", suffix: "后" };
  const key = threadKey(ref);
  db.set("p1", key, a, true, 1, ref);
  db.set("p1", "c:DC_1", b, true, 2);
  const got = db.forPost("p1", a);
  assert.deepEqual(got.counts, { [key]: 1, "c:DC_1": 1 });
  assert.deepEqual(got.quotes, [ref]);
  assert.deepEqual(got.mine, [key]);
  assert.deepEqual(db.forPost("p2"), { counts: {}, quotes: [], mine: [] });
  db.set("p1", key, a, false, 3);
  assert.deepEqual(db.forPost("p1").quotes, []);
});

test("一句话的前后文：核对过的能盖掉，没核对上的只在还没有时记；没人喜欢了那一行删掉", () => {
  const db = new Likes(":memory:");
  const ref: QuoteThread = { kind: "quote", post: "p1", quote: "同一句。", prefix: "第一处前", suffix: "第一处后" };
  const key = threadKey(ref);
  db.set("p1", key, a, true, 1, { ...ref, prefix: "瞎编的" });
  assert.equal(db.forPost("p1").quotes[0].prefix, "瞎编的");
  db.set("p1", key, b, true, 2, ref, true);
  assert.equal(db.forPost("p1").quotes[0].prefix, "第一处前");
  db.set("p1", key, a, true, 3, { ...ref, prefix: "又瞎编" });
  assert.equal(db.forPost("p1").quotes[0].prefix, "第一处前");
  assert.ok(db.has(key, a) && !db.has(key, "CCCCCCCCCCCCCCCCCCCCCC"));
  db.set("p1", key, a, false, 4);
  db.set("p1", key, b, false, 5);
  // 删掉以后，下一个没核对上的又能先记下（不会永远钉着旧的那份）。
  db.set("p1", key, a, true, 6, { ...ref, prefix: "新的" });
  assert.equal(db.forPost("p1").quotes[0].prefix, "新的");
});
