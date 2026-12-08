import assert from "node:assert/strict";
import { test } from "node:test";
import { boost, DEFAULTS, feel, moveAim, moveFreq, setFeel } from "./feel.ts";
import { MAX_PACE, Spring } from "./spring.ts";

// spring.ts 是不读手感的内核，不引用 feel.ts，自己留着两个默认数：它们得和 DEFAULTS 一样。
test("弹簧的默认数和 DEFAULTS 一样：时间轴最多压短几倍", () => {
  assert.equal(MAX_PACE, DEFAULTS.paceMax);
});

test("弹簧的默认数和 DEFAULTS 一样：不传瞄准点时用的就是 DEFAULTS.aim", () => {
  const a = new Spring(0);
  const b = new Spring(0);
  for (let i = 0; i < 30; i++) {
    a.step(100, DEFAULTS.move, 1 / 60);
    b.step(100, DEFAULTS.move, 1 / 60, { aim: DEFAULTS.aim });
  }
  assert.deepEqual([a.x, a.v, a.aim], [b.x, b.v, b.aim]);
});

test("全站平常的空间手感：频率和瞄准点取自此刻的手感", () => {
  assert.equal(moveFreq(), feel().move * boost());
  assert.deepEqual(moveAim(), { aim: feel().aim / boost() });
});

test("调了手感就跟着变，调回去又一样", () => {
  setFeel({ move: 5, aim: 0.02 });
  assert.equal(moveFreq(), 5 * boost());
  assert.deepEqual(moveAim(), { aim: 0.02 / boost() });
  setFeel({ move: DEFAULTS.move, aim: DEFAULTS.aim });
  assert.equal(moveFreq(), DEFAULTS.move * boost());
  assert.deepEqual(moveAim(), { aim: DEFAULTS.aim / boost() });
});
