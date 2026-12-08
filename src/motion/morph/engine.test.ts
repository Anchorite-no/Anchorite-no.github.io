import assert from "node:assert/strict";
import { test } from "node:test";
import { FLY, flyAim } from "../feel.ts";
import { Spring } from "../spring.ts";
import { offsetFor } from "./engine.ts";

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

test("换页从静止起步：起步慢、中间快、快到了减速（不出手）", () => {
  for (const lag of [false, true]) {
    const s = new Spring(0);
    const dt = 1 / 120;
    const v: number[] = [];
    const x: number[] = [];
    for (let i = 0; i < 240; i++) {
      const before = s.x;
      s.step(1, FLY.freq, dt, flyAim(lag));
      v.push((s.x - before) / dt);
      x.push(s.x);
    }
    const peak = Math.max(...v);
    const top = v.indexOf(peak);
    assert.ok(v[3] < 0.05 * peak, `第 4 帧就有峰值的 ${(v[3] / peak).toFixed(2)}，不是慢慢起步`);
    assert.ok(x[top] > 0.25 && x[top] < 0.55, `最快的时候已经走了 ${x[top].toFixed(2)}，不在中段`);
    const near = x.findIndex((q) => q >= 0.9);
    assert.ok(v[near] < 0.35 * peak, `走到九成时还有峰值的 ${(v[near] / peak).toFixed(2)}，快碰上时没减速`);
    // 加速和减速的时长接近：到最快用的时间比上从最快到走完 99% 用的时间，原来一级瞄准点时标题 0.22、日期 0.26，
    // 现在标题 0.41、日期 0.53（标题慢半拍的那 0.07 秒是固定的，整体越快它占得越多，形状偏一点）。
    const done = x.findIndex((q) => q >= 0.99);
    assert.ok(top / (done - top) > 0.35, `加速 ${top}、减速 ${done - top}（每 1/120 秒）`);
  }
});

test("换页飞得不急也不慢：慢半拍的标题一半路在 250 毫秒上下（用户定的），不慢半拍的早五六十毫秒", () => {
  const half = (lag: boolean) => {
    const s = new Spring(0);
    for (let i = 1; i < 240; i++) {
      s.step(1, FLY.freq, 1 / 240, flyAim(lag));
      if (s.x >= 0.5) return i / 240;
    }
    return 1;
  };
  assert.ok(Math.abs(half(true) - 0.25) < 0.01, `慢半拍的标题一半路 ${(half(true) * 1000).toFixed(0)} 毫秒`);
  assert.ok(half(true) - half(false) > 0.04, `不慢半拍的 ${(half(false) * 1000).toFixed(0)} 毫秒`);
});
