import assert from "node:assert/strict";
import { test } from "node:test";
import { feelVars } from "./css.ts";
import { springCurve } from "./ease.ts";
import { DEFAULTS } from "./feel.ts";

function points(easing: string): number[] {
  const m = /^linear\((.*)\)$/.exec(easing);
  assert.ok(m, `不是 linear()：${easing}`);
  return m[1].split(",").map((s) => Number(s.trim()));
}

test("临界阻尼的曲线：从 0 到 1，一路不回头，不超过 1", () => {
  const { easing, ms } = springCurve(3);
  const p = points(easing);
  assert.equal(p[0], 0);
  assert.equal(p.at(-1), 1);
  for (let i = 1; i < p.length; i++) {
    assert.ok(p[i] >= p[i - 1], `第 ${i} 个点往回走了`);
    assert.ok(p[i] <= 1, `第 ${i} 个点超过 1：${p[i]}`);
  }
  assert.ok(ms > 250 && ms < 600, `3 Hz 走到停要 ${ms}ms`);
});

test("出手起步：第一段就走了很大一截", () => {
  const p = points(springCurve(3).easing);
  assert.ok(p[1] > 0.1, `第一个点只有 ${p[1]}`);
});

test("阻尼比小于 1 的曲线中途超过 1", () => {
  const p = points(springCurve(3, 0.5).easing);
  assert.ok(Math.max(...p) > 1.02);
  assert.equal(p.at(-1), 1);
});

test("频率越高越快", () => {
  assert.ok(springCurve(6).ms < springCurve(3).ms);
});

test("手感变量齐全", () => {
  const vars = feelVars(DEFAULTS);
  for (const k of ["--sink", "--sink-wide", "--float", "--lift", "--lift-wide", "--ease-tap", "--ms-tap", "--ease-release", "--ease-settle", "--ease-calm"]) {
    assert.ok(vars[k], `缺 ${k}`);
  }
});
