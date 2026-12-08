import assert from "node:assert/strict";
import { test } from "node:test";
import { alignAcross, clampAcross, goesUp, mergeLines } from "./place.ts";

// 四处用法各照调用的地方怎么传写一个小函数，下面的数是这几处一直以来放的位置。
// 屏幕 900 高、离底留 8，顶栏底在 56，小条离那一行 8。
const FLOOR = 900 - 8;
const HEAD = 56;
const GAP = 8;

/** 小条横着（bar.ts 的 clampX）：离屏幕两边留 8。 */
const barX = (x: number, w: number, left: number, body: number, view: number) => clampAcross(x, w, { left, body, view, margin: 8 });

/** 小条放在一行下面，放不下放上面（bar.ts 的 below）。 */
const barY = (line: { y: number; h: number }, hh: number, top: number) => {
  const under = line.y + line.h + GAP;
  const over = line.y - GAP - hh;
  return goesUp({ down: under, up: over, h: hh, top, floor: FLOOR, ceiling: HEAD }) ? over : under;
};

/** 小条长成评论框（bar.ts 的 openCompose）：小条在这一句上面时上面优先，贴着顶栏也算放得下。 */
const growY = (gy: number, gh: number, hh: number, top: number, lineY: number) => {
  const bottom = gy + gh;
  const up = goesUp({ down: gy, up: bottom - hh, h: hh, top, floor: FLOOR, ceiling: HEAD, touch: true, stay: bottom <= lineY });
  return [up, up ? bottom - hh : gy];
};

/** 句尾标记长成的评论框（pop.ts 的 target）。 */
const popXY = (pin: { x: number; y: number; w: number; h: number }, w: number, hh: number, room: number, top: number) => {
  const x = alignAcross(pin, w, room);
  const up = goesUp({ down: pin.y, up: pin.y + pin.h - hh, h: hh, top, floor: FLOOR, ceiling: HEAD });
  return [x, up ? pin.y + pin.h - hh : pin.y];
};

test("小条横着不出屏", () => {
  assert.equal(barX(100, 80, 200, 700, 1280), 100);
  // 出了屏幕左边：拉回到离左边 8。
  assert.equal(barX(-250, 80, 200, 700, 1280), -192);
  // 出了正文右边：右边对着正文右边。
  assert.equal(barX(650, 80, 200, 700, 1280), 620);
  // 窄屏：正文两边只有一点空，离屏幕两边 8。
  assert.equal(barX(-10, 120, 10, 355, 375), -2);
  assert.equal(barX(300, 120, 10, 360, 375), 237);
  // 比能放的还宽：靠右边那条，左边出去。
  assert.equal(barX(0, 400, 10, 355, 375), -45);
  assert.equal(barX(3.5, 80.25, 12.75, 700, 1280), 3.5);
});

test("小条放在那一行下面，放不下才放上面", () => {
  assert.equal(barY({ y: 300, h: 24 }, 40, 100), 332);
  assert.equal(barY({ y: 750, h: 24 }, 40, 100), 702);
  // 上下都放不下：留在下面。
  assert.equal(barY({ y: 30, h: 24 }, 900, 0), 62);
  // 底边正好碰到离屏幕底 8 的地方：算放得下。
  assert.equal(barY({ y: 744, h: 0 }, 40, 100), 752);
  // 放上面时上边正好贴着顶栏：不算放得下；再低一点就放上面。
  assert.equal(barY({ y: 104, h: 800 }, 40, 0), 912);
  assert.equal(barY({ y: 105, h: 800 }, 40, 0), 57);
});

test("小条长成评论框：往下还是往上撑高", () => {
  // 小条在这一句下面：下面放得下就往下。
  assert.deepEqual(growY(340, 40, 300, 100, 300), [false, 340]);
  assert.deepEqual(growY(600, 40, 300, 100, 560), [true, 340]);
  // 小条在这一句上面：上面放得下就往上。
  assert.deepEqual(growY(200, 40, 100, 100, 248), [true, 140]);
  assert.deepEqual(growY(200, 40, 100, 100, 240), [true, 140]);
  // 在上面、上面放不下、下面放得下：往下。
  assert.deepEqual(growY(0, 40, 300, 50, 48), [false, 0]);
  // 上下都放不下：在上面的往上，在下面的往下。
  assert.deepEqual(growY(0, 40, 2000, 50, 48), [true, -1960]);
  assert.deepEqual(growY(0, 40, 2000, 50, 10), [false, 0]);
  // 往上时上边正好贴着顶栏：算放得下。
  assert.deepEqual(growY(516, 40, 500, 0, 400), [true, 56]);
  assert.deepEqual(growY(517, 40, 500, 0, 400), [true, 57]);
});

test("句尾的评论框：对着标记，放不下往左、往上长", () => {
  assert.deepEqual(popXY({ x: 100, y: 300, w: 40, h: 24 }, 420, 200, 700, 100), [100, 300]);
  // 右边放不下：右边对着标记的右边。
  assert.deepEqual(popXY({ x: 500, y: 300, w: 40, h: 24 }, 420, 200, 700, 100), [120, 300]);
  assert.deepEqual(popXY({ x: 280, y: 300, w: 40, h: 24 }, 420, 200, 700, 100), [280, 300]);
  // 窄屏：往左长也放不下，左边对着正文左边。
  assert.deepEqual(popXY({ x: 100, y: 300, w: 40, h: 24 }, 355, 200, 355, 100), [0, 300]);
  // 下面放不下、上面放得下：下边对着标记的下边。
  assert.deepEqual(popXY({ x: 100, y: 700, w: 40, h: 24 }, 420, 200, 700, 100), [100, 524]);
  // 上下都放不下：往下。
  assert.deepEqual(popXY({ x: 100, y: 20, w: 40, h: 24 }, 420, 1000, 700, 0), [100, 20]);
  // 往上时上边正好贴着顶栏：不算放得下。
  assert.deepEqual(popXY({ x: 100, y: 532, w: 40, h: 24 }, 420, 500, 700, 0), [100, 532]);
  assert.deepEqual(popXY({ x: 100, y: 533, w: 40, h: 24 }, 420, 500, 700, 0), [100, 57]);
  assert.deepEqual(popXY({ x: 100, y: 368, w: 40, h: 24 }, 420, 500, 700, 0), [100, 368]);
});

/** 屏幕上的一个字框：左、上、宽、高。 */
const rect = (left: number, top: number, width: number, height: number) => ({ left, top, width, height, right: left + width, bottom: top + height });

test("一句话的行：同一行的几段并成一段，相对正文", () => {
  const box = { left: 100, top: 50 };
  // 一行里一段正文、一段高一点的行内公式（底边差 2），下一行另起。
  const got = mergeLines([rect(120, 60, 200, 20), rect(320, 58, 40, 24), rect(100, 92, 150, 20)], box);
  assert.deepEqual(got, [
    { x: 20, y: 8, w: 240, h: 24 },
    { x: 0, y: 42, w: 150, h: 20 },
  ]);
});

test("一句话的行：没有宽的不算；底边差到 4 就是另一行", () => {
  const box = { left: 0, top: 0 };
  assert.deepEqual(mergeLines([rect(10, 0, 0.5, 20)], box), []);
  assert.deepEqual(mergeLines([rect(0, 0, 10, 20), rect(10, 4, 10, 20)], box), [
    { x: 0, y: 0, w: 10, h: 20 },
    { x: 10, y: 4, w: 10, h: 20 },
  ]);
  // 后来的一段在左边：那一行往左撑。
  assert.deepEqual(mergeLines([rect(50, 0, 10, 20), rect(0, 1, 10, 20)], box), [{ x: 0, y: 0, w: 60, h: 21 }]);
});
