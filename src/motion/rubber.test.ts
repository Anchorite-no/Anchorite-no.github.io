import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULTS } from "./feel.ts";
import { band, bandRate, project, rubber, rubberRate, unband, unrubber } from "./rubber.ts";

const c = DEFAULTS.rubber;

test("橡皮筋：从 0 开始，越拉越沉，永远到不了 d", () => {
  assert.equal(rubber(0, 300, c), 0);
  let last = 0;
  let lastStep = Infinity;
  for (let x = 10; x <= 5000; x += 10) {
    const y = rubber(x, 300, c);
    assert.ok(y > last, "应该一直往外走");
    assert.ok(y - last < lastStep + 1e-9, "每多拉一点，走得应该更少");
    assert.ok(y < 300, `超过 d 了：${y}`);
    lastStep = y - last;
    last = y;
  }
});

test("刚越界时斜率是 c：手走一点，内容走 c 那么多", () => {
  assert.ok(Math.abs(rubberRate(0, 300, c) - 0.55) < 1e-12);
});

test("rubberRate 就是 rubber 的斜率", () => {
  for (const x of [0, 5, 40, 200, 900]) {
    const slope = rubber(x + 0.5, 700, c) - rubber(x - 0.5, 700, c);
    assert.ok(Math.abs(rubberRate(x, 700, c) - slope) < 2e-3, `${x}: ${rubberRate(x, 700, c)} vs ${slope}`);
  }
});

test("unrubber 把内容的位置换回手的位置", () => {
  for (const x of [0, 1, 30, 250, 2000]) {
    assert.ok(Math.abs(unrubber(rubber(x, 400, c), 400, c) - x) < 1e-6 * Math.max(1, x), `${x}`);
  }
});

test("band：区间里一比一，两头越界打橡皮筋，边界上连续", () => {
  assert.equal(band(50, 0, 100, 200, c), 50);
  assert.ok(Math.abs(band(100.0001, 0, 100, 200, c) - 100) < 1e-3);
  assert.ok(Math.abs(band(-0.0001, 0, 100, 200, c)) < 1e-3);
  assert.ok(band(400, 0, 100, 200, c) < 300);
  assert.ok(band(-400, 0, 100, 200, c) > -200);
  for (const s of [-150, -3, 0, 42, 100, 160]) {
    assert.ok(Math.abs(band(unband(s, 0, 100, 200, c), 0, 100, 200, c) - s) < 1e-6, `${s}`);
  }
  assert.equal(bandRate(50, 0, 100, 200, c), 1);
  assert.ok(bandRate(150, 0, 100, 200, c) < 0.55);
});

test("投影：1000 px/s、减速率 0.998 甩出去约 499px", () => {
  assert.ok(Math.abs(project(1000, 0.998) - 499) < 1e-9);
  assert.ok(Math.abs(project(-1000, 0.998) + 499) < 1e-9);
  assert.equal(project(0, DEFAULTS.decel), 0);
});
