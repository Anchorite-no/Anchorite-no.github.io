import assert from "node:assert/strict";
import { test } from "node:test";
import { paceFor, VelocityTracker } from "./velocity.ts";

test("匀速拖动：量出来就是那个速度", () => {
  const t = new VelocityTracker();
  for (let i = 0; i <= 20; i++) t.add(i / 120, 600 * (i / 120), -300 * (i / 120));
  const [vx, vy] = t.velocity();
  assert.ok(Math.abs(vx - 600) < 1e-6, `${vx}`);
  assert.ok(Math.abs(vy + 300) < 1e-6, `${vy}`);
});

test("手停住了再松手：速度是 0", () => {
  const t = new VelocityTracker();
  for (let i = 0; i <= 20; i++) t.add(i / 120, 2000 * (i / 120));
  const x = 2000 * (20 / 120);
  t.add(20 / 120 + 0.2, x);
  assert.deepEqual(t.velocity(), [0, 0]);
});

test("只有一个点：速度是 0", () => {
  const t = new VelocityTracker();
  t.add(0, 10);
  assert.deepEqual(t.velocity(), [0, 0]);
});

test("跟手加速：慢于起点不加速，最多加到上限，中间连续", () => {
  assert.equal(paceFor(0, 140, 24), 1);
  assert.equal(paceFor(140, 140, 24), 1);
  assert.equal(paceFor(280, 140, 24), 2);
  assert.equal(paceFor(1e6, 140, 24), 24);
  assert.equal(paceFor(500, 100, 3), 3);
});
