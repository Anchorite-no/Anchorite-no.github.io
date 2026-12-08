import assert from "node:assert/strict";
import { test } from "node:test";
import { ROUTE } from "../feel.ts";
import { Spring } from "../spring.ts";

test("换页交接：离开的淡出加上进来的淡入，任何时刻都不少于 1（页面不会空一下）", () => {
  const out = new Spring(1);
  const inn = new Spring(0);
  inn.launch(1, ROUTE.leave);
  for (let i = 0; i < 120; i++) {
    out.step(0, ROUTE.leave, 1 / 120, { aim: 0 });
    inn.step(1, ROUTE.leave, 1 / 120, { aim: 0 });
    assert.ok(out.x + inn.x >= 1 - 1e-3, `第 ${i} 帧加起来只有 ${(out.x + inn.x).toFixed(3)}`);
  }
});
