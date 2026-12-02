// 手感变成 CSS 变量：构建时内联进页面，/lab 里调参时运行时重写。两边用同一个函数。

import { springCurve } from "./ease.ts";
import { WIDE_SWELL, type Feel } from "./feel.ts";

export function feelVars(f: Feel): Record<string, string> {
  const tap = springCurve(f.tap);
  const release = springCurve(f.move, f.bounce);
  const settle = springCurve(f.move);
  const calm = springCurve(f.calm);
  return {
    "--swell": String(f.swell),
    "--swell-wide": String(1 + (f.swell - 1) * WIDE_SWELL),
    "--ease-tap": tap.easing,
    "--ms-tap": `${tap.ms}ms`,
    "--ease-release": release.easing,
    "--ms-release": `${release.ms}ms`,
    "--ease-settle": settle.easing,
    "--ms-settle": `${settle.ms}ms`,
    "--ease-calm": calm.easing,
    "--ms-calm": `${calm.ms}ms`,
  };
}

export function feelCss(f: Feel): string {
  return Object.entries(feelVars(f))
    .map(([k, v]) => `${k}:${v};`)
    .join("");
}

export function applyFeelCss(f: Feel, el: HTMLElement = document.documentElement): void {
  for (const [k, v] of Object.entries(feelVars(f))) el.style.setProperty(k, v);
}
