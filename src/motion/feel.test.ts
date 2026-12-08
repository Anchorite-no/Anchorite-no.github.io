import assert from "node:assert/strict";
import { test } from "node:test";
import { boost, DEFAULTS, feel, moveAim, moveFreq, setFeel } from "./feel.ts";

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
