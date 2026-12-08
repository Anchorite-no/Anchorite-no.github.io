import assert from "node:assert/strict";
import { test } from "node:test";
import { ROUTE } from "../feel.ts";
import { inView } from "./swap.ts";

// 看得见的那一条：顶栏底下 86 到屏幕底 768。
test("看得见：整个在那一条里", () => {
  assert.equal(inView(200, 240, 86, 768, ROUTE.seen), true);
});

test("看不见：读到一半，标题滚到顶栏上面一千多像素", () => {
  assert.equal(inView(-1059, -1019, 86, 768, ROUTE.seen), false);
});

test("藏在顶栏底下的不算：屏幕里面，但被顶栏盖着", () => {
  assert.equal(inView(20, 60, 86, 768, ROUTE.seen), false);
});

test("露出一半正好算，差一点不算", () => {
  assert.equal(inView(66, 106, 86, 768, 0.5), true);
  assert.equal(inView(65, 105, 86, 768, 0.5), false);
  assert.equal(inView(748, 788, 86, 768, 0.5), true);
  assert.equal(inView(749, 789, 86, 768, 0.5), false);
});

test("没有高度的算看不见", () => {
  assert.equal(inView(300, 300, 86, 768, ROUTE.seen), false);
});
