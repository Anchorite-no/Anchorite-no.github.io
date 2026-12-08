// 把弹簧变成 CSS 的 linear() 曲线：CSS 那层（颜色、悬停、按下）和 JS 弹簧用同一个手感。
//
// CSS 过渡没有速度可接，被打断时从此刻的值重新起步。所以这里用「出手」起步：一起步最快，
// 同一帧就看得见变化。

import { Spring, SUB } from "./spring.ts";

export interface SpringCurve {
  /** `linear(...)`，从 0 到 1（阻尼比小于 1 时中途会超过 1）。 */
  easing: string;
  /** 走到停所需的毫秒数。 */
  ms: number;
}

const DT = SUB;

export function springCurve(freq: number, zeta = 1, eps = 0.001): SpringCurve {
  const s = new Spring(0);
  s.launch(1, freq);
  const xs = [0];
  let t = 0;
  while (t < 4) {
    s.step(1, freq, DT, { zeta, aim: 0 });
    t += DT;
    xs.push(s.x);
    if (Math.abs(1 - s.x) < eps && Math.abs(s.v) < eps * 10) break;
  }
  const ms = Math.round(t * 1000);
  const n = Math.min(64, Math.max(12, Math.round(ms / 10)));
  const pts: string[] = [];
  for (let i = 0; i <= n; i++) {
    const f = (i / n) * (xs.length - 1);
    const j = Math.floor(f);
    const a = xs[j];
    const b = xs[Math.min(j + 1, xs.length - 1)];
    const x = i === 0 ? 0 : i === n ? 1 : a + (b - a) * (f - j);
    pts.push(String(Math.round(x * 10000) / 10000));
  }
  return { easing: `linear(${pts.join(", ")})`, ms };
}
