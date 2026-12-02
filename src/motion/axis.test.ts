import assert from "node:assert/strict";
import { test } from "node:test";
import { hereAt, swell } from "./axis.ts";

test("读到哪了：滚到点第 i 行会去的地方，正好落在第 i 行正中", () => {
  const stops = [300, 900, 1500];
  assert.equal(hereAt(300, stops, 2400), 0.5);
  assert.equal(hereAt(900, stops, 2400), 1.5);
  assert.equal(hereAt(1500, stops, 2400), 2.5);
});

test("读到哪了：两行之间按滚了几成走几成，开头从轴顶走起，最后一节走到轴底", () => {
  const stops = [300, 900, 1500];
  assert.equal(hereAt(0, stops, 2400), 0);
  assert.equal(hereAt(150, stops, 2400), 0.25);
  assert.equal(hereAt(600, stops, 2400), 1);
  assert.equal(hereAt(1950, stops, 2400), 2.75);
  assert.equal(hereAt(2400, stops, 2400), 3);
  assert.equal(hereAt(9999, stops, 2400), 3);
});

test("读到哪了：跟着滚动连续地走，不跳，也不往回走", () => {
  const stops = [300, 900, 1500];
  let last = -1;
  for (let s = 0; s <= 2400; s += 1) {
    const h = hereAt(s, stops, 2400);
    assert.ok(h >= last, `在 ${s} 往回走了`);
    assert.ok(last < 0 || h - last < 0.01, `在 ${s} 跳了 ${h - last}`);
    last = h;
  }
});

test("读到哪了：末尾几节滚不到顶、落在同一处时，滚到底落在最后一行", () => {
  assert.equal(hereAt(2000, [300, 2000, 2000], 2000), 2.5);
  assert.equal(hereAt(1150, [300, 2000, 2000], 2000), 1);
  // 第一节就在最顶上
  assert.equal(hereAt(0, [0, 600], 1200), 0.5);
  assert.equal(hereAt(0, [], 1200), 0);
});

test("鼓起：手正对着最鼓，越远越小，对称", () => {
  assert.equal(swell(0, 28), 1);
  assert.ok(swell(14, 28) > swell(28, 28));
  assert.ok(swell(80, 28) < 0.001);
  assert.equal(swell(-20, 28), swell(20, 28));
});
