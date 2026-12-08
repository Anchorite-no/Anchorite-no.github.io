import assert from "node:assert/strict";
import { test } from "node:test";
import { rollEdge } from "./unroll.ts";

test("卷开的边：进度 0 什么都看不见，进度 1 卷过屏幕上看得见的那一段再加软边；只卷屏幕上那一段", () => {
  // 正文顶在屏幕 300 处，高 5000，屏幕高 800：看得见的是 500 像素，加软边 48
  assert.equal(rollEdge(0, 300, 5000, 800, 48), 0);
  assert.equal(rollEdge(1, 300, 5000, 800, 48), 548);
  assert.equal(rollEdge(0.5, 300, 5000, 800, 48), 274);
  // 正文比屏幕上剩下的还短：卷到它的底就够
  assert.equal(rollEdge(1, 300, 200, 800, 48), 248);
  // 进度冲出 0 到 1 之外也不越界
  assert.equal(rollEdge(1.2, 300, 5000, 800, 48), 548);
  assert.equal(rollEdge(-0.1, 300, 5000, 800, 48), 0);
});

test("卷开：页面已经滚到一半（这块的顶在屏幕上面），从屏幕顶上往下卷，不在屏幕外面卷完", () => {
  // 正文顶在 -1700：边从 1700（屏幕顶）起，卷满到屏幕底再加软边
  assert.equal(rollEdge(0, -1700, 5000, 800, 48), 1700);
  assert.equal(rollEdge(0.5, -1700, 5000, 800, 48), 1700 + 424);
  assert.equal(rollEdge(1, -1700, 5000, 800, 48), 1700 + 848);
  // 只剩一小截在屏幕上：卷到它的底就够
  assert.equal(rollEdge(1, -4900, 5000, 800, 48), 5000 + 48);
  // 屏幕顶刚好过了正文的顶：和顶在 0 的时候接得上
  assert.ok(Math.abs(rollEdge(0.5, -0.001, 5000, 800, 48) - rollEdge(0.5, 0, 5000, 800, 48)) < 0.01);
});
