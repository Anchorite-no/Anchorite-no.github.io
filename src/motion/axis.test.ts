import assert from "node:assert/strict";
import { test } from "node:test";
import { hereAt, scrollAt, spreadStops, swell } from "./axis.ts";

test("落点：末尾几节滚不到顶、都夹在滚到底那一处时，在最后那段能滚的距离里分开", () => {
  // 加宽以后这一篇：最后两节的落点 1801、2300 都超过最多能滚的 1719
  assert.deepEqual(spreadStops([314, 730, 1333, 1801, 2300], 1719), [314, 730, 1333, 1526, 1719]);
  // 只有最后一节滚不到：它就停在滚到底
  assert.deepEqual(spreadStops([300, 900, 5000], 2000), [300, 900, 2000]);
  // 都滚得到：不动
  assert.deepEqual(spreadStops([300, 900, 1500], 2400), [300, 900, 1500]);
  // 全都滚不到（很短的一篇）：从 0 起分开
  assert.deepEqual(spreadStops([500, 600], 100), [50, 100]);
  // 负的夹到 0
  assert.deepEqual(spreadStops([-20, 400], 1000), [0, 400]);
});

test("按行反算滚到哪：和读到哪了互为反函数，行在哪页面就在哪", () => {
  const stops = [314, 730, 1333, 1526, 1719];
  for (let s = 0; s <= 1719; s += 7) assert.ok(Math.abs(scrollAt(hereAt(s, stops, 1719), stops, 1719) - s) < 1e-6, `在 ${s}`);
  // 每一行正中正好是那一行的落点
  stops.forEach((v, i) => assert.ok(Math.abs(scrollAt(i + 0.5, stops, 1719) - v) < 1e-9));
  // 出界的夹住
  assert.equal(scrollAt(-1, stops, 1719), 0);
  assert.equal(scrollAt(99, stops, 1719), 1719);
  // 最后一节之后还能滚的：从最后一行走到轴底
  assert.equal(scrollAt(2.75, [300, 900, 1500], 2400), 1950);
});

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
