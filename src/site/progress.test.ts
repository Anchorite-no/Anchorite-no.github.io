import assert from "node:assert/strict";
import { test } from "node:test";
import { readFraction } from "./progress.ts";

test("滚到正文底边碰到屏幕底边算读完，中间按比例", () => {
  // 正文底边在页面 3000 处，屏幕高 1000：滚 2000 读完。
  assert.equal(readFraction(0, 3000, 1000), 0);
  assert.equal(readFraction(1000, 3000, 1000), 0.5);
  assert.equal(readFraction(2000, 3000, 1000), 1);
  // 滚过了正文、到了页尾：还是读完，不超过。
  assert.equal(readFraction(2600, 3000, 1000), 1);
});

test("一屏放得下的正文一直是 0；回弹到负的滚动位置也是 0", () => {
  assert.equal(readFraction(0, 800, 1000), 0);
  assert.equal(readFraction(300, 1000, 1000), 0);
  assert.equal(readFraction(-40, 3000, 1000), 0);
});
