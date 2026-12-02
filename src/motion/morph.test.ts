import assert from "node:assert/strict";
import { test } from "node:test";
import { offsetFor } from "./morph.ts";

test("没有偏移、量到的就是该在的地方：不用挪", () => {
  assert.equal(offsetFor(120, 120, 0), 0);
});

test("此刻该在 300、不挪时排在 120：往下挪 180", () => {
  assert.equal(offsetFor(300, 120, 0), 180);
});

test("量到的位置已经带着上一帧的偏移：先减掉再算", () => {
  // 上一帧偏移了 180，量到 300（= 排在 120 + 180）；这一帧该在 250：新的偏移是 130。
  assert.equal(offsetFor(250, 300, 180), 130);
});
