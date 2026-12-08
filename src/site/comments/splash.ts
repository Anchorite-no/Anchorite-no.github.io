// 点亮一颗心时，从心里溅出几滴墨（用户：「点击爱心应该要有一点水花效果或者水墨效果，现在动效有点少」，在并排小样里选了水花）。
//
// 因果：点亮那一下当作一滴墨按进心里，把墨打出去；只在这一处、这一下点亮时溅（读回来的数据把心画成实心、别处点的，不溅）。
// 反馈：和心变实心同一帧开始，飞出去出手起步（被撞出去的墨点开头最快），第一帧就看得见。
// 点灭（或者没点上、被画回空心）：正在飞的墨点照此刻的速度接着减速，当场用 tap 淡掉，不收回心里（墨回到心里是让心更满）。
// 尺度：只在心周围一小圈，往上、下、左溅；朝右的几滴按量出来的右边那段字截短，离字至少留 SPLASH.clear。不动按钮、不动整行。
// 墨点画在按钮里、心和字的底下（z-index -1，按钮按下时的 scale 让它自成一层），颜色跟着按钮此刻的字色。
// 系统开了「减少动态效果」：不溅，心照样同一帧变实心。
// 连点几下不排队：每一下各起一批，旧的接着淡。

import { feel, SPLASH } from "../../motion/feel.ts";
import { run } from "../../motion/loop.ts";
import { Spring } from "../../motion/spring.ts";

const NS = "http://www.w3.org/2000/svg";
const TAU = Math.PI * 2;
/** 效果那一层多大（像素，以心的中心为原点）：最远的墨点加上拉长也在里面。 */
const BOX = 48;

const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
};

export interface Splash {
  /** 心被画回空心：当场淡掉。 */
  cancel(): void;
}

/**
 * 心中心在按钮里的哪（按钮自己的坐标，不算按下的缩放）、右边最近的那段字（或者按钮的右边）离心中心多远。量画出来的。
 */
function measure(btn: HTMLElement, icon: Element): { cx: number; cy: number; gap: number } {
  const b = btn.getBoundingClientRect();
  const k = b.width / btn.offsetWidth || 1;
  const h = icon.getBoundingClientRect();
  const cx = (h.left + h.width / 2 - b.left) / k;
  const cy = (h.top + h.height / 2 - b.top) / k;
  // 心后面第一样看得见的（「喜欢这一篇」、数）；都没有（评论上的心还没人喜欢）就是按钮的右边。
  let right = b.right;
  for (let n = icon.nextElementSibling; n; n = n.nextElementSibling) {
    const r = n.getBoundingClientRect();
    if (r.width > 0 && n.textContent) {
      right = r.left;
      break;
    }
  }
  return { cx, cy, gap: (right - b.left) / k - cx };
}

/** 从 btn 里的心（icon）溅一下。减少动态效果时不溅，返回 null。 */
export function splash(btn: HTMLElement, icon: Element): Splash | null {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
  const f = feel();
  const { cx, cy, gap } = measure(btn, icon);
  const layer = svg("svg", { class: "cm-splash", viewBox: `${-BOX / 2} ${-BOX / 2} ${BOX} ${BOX}`, width: BOX, height: BOX, "aria-hidden": "true" });
  layer.style.left = `${cx - BOX / 2}px`;
  layer.style.top = `${cy - BOX / 2}px`;
  const g = svg("g", { fill: "currentColor" });
  layer.append(g);
  btn.append(layer);

  const drops = SPLASH.drops.map((d) => {
    const deg = d.a + (Math.random() * 2 - 1) * SPLASH.jitterA;
    const a = (deg * Math.PI) / 180;
    const cos = Math.cos(a);
    let r = d.r * (1 + (Math.random() * 2 - 1) * SPLASH.jitterR);
    // 朝右的几滴：飞到头时墨点的右边离字至少留 clear。
    if (cos > 0) r = Math.max(Math.min(r, (gap - SPLASH.clear - d.s * (1 - SPLASH.shrink)) / cos), SPLASH.r0);
    const el = svg("ellipse");
    g.append(el);
    return { deg, cos, sin: Math.sin(a), r, s: d.s, o: d.o, el };
  });

  // 飞：从心里出手，同一批走同样几成。淡：从静止起步、瞄准点几级，自己慢半拍。点灭：gone 从 1 出手淡到 0。
  const fly = new Spring(0);
  fly.launch(1, SPLASH.fly);
  const fade = new Spring(0);
  const gone = new Spring(1);
  let cancelled = false;
  const life = () => Math.max(0, 1 - fade.x) * Math.max(0, gone.x);

  const draw = () => {
    const p = fly.x;
    const quick = Math.max(fly.v, 0) / (TAU * SPLASH.fly); // 1 是刚溅出去那一刻的速度
    const l = life();
    for (const d of drops) {
      const r = SPLASH.r0 + (d.r - SPLASH.r0) * p;
      const x = d.cos * r;
      const y = -d.sin * r;
      const size = d.s * (1 - SPLASH.shrink * p) * (SPLASH.keep + (1 - SPLASH.keep) * l);
      d.el.setAttribute("cx", x.toFixed(3));
      d.el.setAttribute("cy", y.toFixed(3));
      d.el.setAttribute("rx", (size * (1 + SPLASH.stretch * quick)).toFixed(3));
      d.el.setAttribute("ry", size.toFixed(3));
      d.el.setAttribute("transform", `rotate(${(-d.deg).toFixed(2)} ${x.toFixed(3)} ${y.toFixed(3)})`);
      d.el.setAttribute("opacity", (d.o * l).toFixed(4));
    }
  };

  run((dt) => {
    fly.step(1, SPLASH.fly, dt, { aim: 0 });
    fade.step(1, SPLASH.fade, dt, { aim: 1 / (TAU * SPLASH.fade), stages: SPLASH.stages });
    if (cancelled) gone.step(0, f.tap, dt, { aim: 0 });
    if (!layer.isConnected || life() < 0.002) {
      layer.remove();
      return false;
    }
    draw();
    return true;
  });
  draw();

  return {
    cancel() {
      if (cancelled) return;
      cancelled = true;
      gone.launch(0, f.tap);
    },
  };
}
