import assert from "node:assert/strict";
import { test } from "node:test";
import { RANGES } from "../motion/feel-ranges.ts";
import { pick } from "./saved-feel.ts";

test("存着的手感：只要认识的键和有限的数字", () => {
  assert.deepEqual(pick({ move: 4, nope: 1, calm: "3", tap: Number.NaN }, RANGES), { move: 4 });
});

test("存着的手感：夹在实验室滑块的范围里", () => {
  assert.deepEqual(pick({ move: 99, sink: 0.5 }, RANGES), { move: 8, sink: 0.88 });
});

test("存坏了的东西：什么都不用", () => {
  for (const bad of [null, 3, "x", []]) assert.deepEqual(pick(bad, RANGES), {});
});
