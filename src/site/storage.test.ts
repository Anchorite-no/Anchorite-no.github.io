import assert from "node:assert/strict";
import { test } from "node:test";
import { stringList } from "./storage.ts";

test("只要字符串的数组：不是数组当空的，里面不是字符串的不要", () => {
  assert.deepEqual(stringList(["a", "b"]), ["a", "b"]);
  assert.deepEqual(stringList(["a", 1, null, { x: 1 }, "b", ["c"]]), ["a", "b"]);
  for (const bad of [null, undefined, "a", 3, { 0: "a", length: 1 }]) assert.deepEqual(stringList(bad), []);
});
