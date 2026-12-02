// 文章侧边的轴：每个小标题一横（大标题长一点，小一级的短一点），一行一横、等距排紧，手挪一小段就能从头扫到尾。
// 轴是拿来快速跳的，所以每一行从上到下整行都能点（比旁边的字还高一圈），行和行之间没有点不到的缝；
// 只有手底下的那一行长出这一节的标题字，出了字就一定点得到。
// 亮的那一横是读到哪了，跟着滚动连续地走；滚到点哪一行会去的地方，它就正好落在那一行上（见 hereAt）。
// 手靠近：附近几横鼓起来（照手的高度直接算，一比一；鼓不鼓是一根弹簧）。
// 点一行（或者它的字）：平滑滚过去，记一条历史，到了那个小标题亮一下再退；后退平滑滚回来。
// 窄屏上贴着左边、平常淡着，滚动时出来、停下一会儿淡掉。没有 JS 时它就是一列锚点链接，照样一行一行排好。
// 打开文章时它和正文一起从上往下卷开（data-unroll，见 src/motion/morph.ts），进度和正文一样。
//
// 文章页自己引入这个脚本（换页时由路由补进来），每次换进来（route 事件）找这一页的轴初始化，离开时收掉。

import { hereAt, swell } from "../motion/axis.ts";
import { boost, feel, RAIL } from "../motion/feel.ts";
import { run } from "../motion/loop.ts";
import { anchorTop, jumpTo } from "../motion/route.ts";
import { Spring } from "../motion/spring.ts";

let stop: (() => void) | null = null;

/** 点这个小标题会滚到哪：让开顶栏、它的顶再往下留 scroll-margin-top（滚不了那么远就滚到底）。 */
function targetOf(head: HTMLElement): number {
  const max = document.documentElement.scrollHeight - innerHeight;
  return Math.min(Math.max(0, anchorTop(head)), Math.max(max, 0));
}

function init(): void {
  stop?.();
  stop = null;
  const rail = document.querySelector<HTMLElement>("main[data-swap] [data-rail]");
  const prose = rail?.parentElement?.querySelector<HTMLElement>(".prose");
  const inner = rail?.querySelector<HTMLElement>("[data-rail-inner]");
  const here = rail?.querySelector<HTMLElement>("[data-rail-here]");
  if (!rail || !prose || !inner || !here) return;
  const ticks = [...rail.querySelectorAll<HTMLAnchorElement>("a[data-rail-tick]")];
  const heads = ticks.map((a) => document.getElementById(decodeURIComponent(a.hash.slice(1))));
  const ac = new AbortController();
  const on = { signal: ac.signal, passive: true };
  rail.style.setProperty("--rail-grow", `${RAIL.grow}px`);

  // 读到哪了：每一行会滚到哪先量好，滚动时只查表。正文的高度变了（图片、公式晚到、窗口变了）就重量。
  let stops: number[] = [];
  let max = 0;
  // 离底不到一像素就算到底：滚动的位置按屏幕的物理像素取整（缩放 150% 时最多只滚得到 2157.33），量到的高度却是整数。
  const mark = () => here.style.setProperty("--at", hereAt(scrollY >= max - 1 ? max : scrollY, stops, max).toFixed(4));
  const place = () => {
    max = Math.max(document.documentElement.scrollHeight - innerHeight, 0);
    stops = heads.map((h) => (h ? targetOf(h) : 0));
    for (let i = 1; i < stops.length; i++) stops[i] = Math.max(stops[i], stops[i - 1]);
    // 字往左长，左边空白够不够：不够就往右长、盖在正文开头上（data-tight）。
    const room = (ticks[0]?.getBoundingClientRect().left ?? 0) - RAIL.edge;
    rail.style.setProperty("--room", `${Math.max(room, 0)}px`);
    rail.toggleAttribute("data-tight", room < RAIL.fit);
    rail.setAttribute("data-placed", "");
    mark();
  };
  place();
  const watch = new ResizeObserver(place);
  watch.observe(prose);
  addEventListener("resize", place, on);

  // 滚动：亮的那一横跟着走；窄屏上醒过来，停下一会儿再淡掉（淡入淡出是 CSS）。手指按在轴上也算醒着。
  // 看得见就点得到：淡掉的半路还点得到（data-lit），淡完了才点不到。
  // 淡完了没有，等淡出的过渡结束时看一眼（不逐帧去读）；键盘焦点在轴上时 CSS 让它亮着，不会淡，也就一直点得到。
  let sleep = 0;
  const unlit = () => {
    if (!rail.hasAttribute("data-awake") && parseFloat(getComputedStyle(inner).opacity) < 0.02) rail.removeAttribute("data-lit");
  };
  inner.addEventListener("transitionend", unlit, on);
  // 转屏、拖窗口跨过窄屏的断点时淡出的过渡会被取消，等不到 transitionend：窗口一变就再看一眼，不留一块看不见却点得到的地方。
  addEventListener("resize", unlit, on);
  const wake = () => {
    rail.setAttribute("data-awake", "");
    rail.setAttribute("data-lit", "");
    clearTimeout(sleep);
    sleep = window.setTimeout(() => {
      rail.removeAttribute("data-awake");
      unlit();
    }, RAIL.idle * 1000);
  };
  addEventListener(
    "scroll",
    () => {
      mark();
      wake();
    },
    on,
  );
  rail.addEventListener("pointerdown", wake, on);

  // 手靠近：附近几横鼓起来，照手的高度一比一地算；靠没靠近是一根弹簧。出字只看手在不在那一行上（CSS 的 :hover）。
  const close = new Spring(0);
  let want = 0;
  let y = 0;
  const draw = () => {
    // 先把每一行的高度都量完再写，不读一个写一个（不然每写一次都逼浏览器重排一次）。
    const ys = ticks.map((a) => {
      const r = a.getBoundingClientRect();
      return r.top + r.height / 2;
    });
    ticks.forEach((a, i) => a.style.setProperty("--grow", (close.x * swell(ys[i] - y, RAIL.sigma)).toFixed(3)));
  };
  const tick = (dt: number): boolean => {
    const f = feel();
    close.step(want, f.move * boost(), dt, { aim: f.aim / boost() });
    draw();
    return !close.settled(want, 0.001);
  };
  document.addEventListener(
    "pointermove",
    (e) => {
      if (e.pointerType !== "mouse") return;
      const r = inner.getBoundingClientRect();
      const by = RAIL.reach;
      const over = (e.target as Element | null)?.closest?.("a[data-rail-tick]");
      const inside = e.clientX >= r.left - by && e.clientX <= r.right + by && e.clientY >= r.top - by && e.clientY <= r.bottom + by;
      want = inside || (over instanceof HTMLAnchorElement && rail.contains(over)) ? 1 : 0;
      y = e.clientY;
      draw();
      run(tick);
    },
    on,
  );
  document.documentElement.addEventListener(
    "pointerleave",
    () => {
      want = 0;
      run(tick);
    },
    on,
  );

  // 点一行：平滑滚过去，记一条历史；滚到了，那个小标题亮一下再退。带修饰键、中键的照浏览器的来。
  rail.addEventListener(
    "click",
    (e) => {
      const a = (e.target as Element | null)?.closest?.("a[data-rail-tick]");
      if (!(a instanceof HTMLAnchorElement) || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const id = decodeURIComponent(a.hash.slice(1));
      const head = document.getElementById(id);
      if (!head) return;
      e.preventDefault();
      jumpTo(id, targetOf(head));
      arriving = { head, still: 0, waited: 0, last: scrollY };
      run(arrive);
    },
    { signal: ac.signal },
  );
  // 用户自己接管了滚动（滚轮、手指、键盘、按下）：不再是往那个小标题去，到时候也不亮。
  for (const type of ["wheel", "touchstart", "keydown", "pointerdown"]) addEventListener(type, () => (arriving = null), on);

  stop = () => {
    ac.abort();
    watch.disconnect();
    clearTimeout(sleep);
    arriving = null;
  };
}

/** 跳过去以后在等它停下的那一个小标题。同时只等一个：点了新的一行，旧的就不等了。 */
let arriving: { head: HTMLElement; still: number; waited: number; last: number } | null = null;

/**
 * 滚动在那个小标题的落点上停下了（差不到 1 像素、连着 RAIL.still 帧不动），它亮一下，过一会儿退掉（颜色的变化是 CSS）。
 * 停了但不在落点（平滑滚动起步的头一两帧几乎不动）就接着等；用户自己接管了由那几个输入作废，拖滚动条这类没有
 * 输入事件的，等满 RAIL.wait 秒还没到就不等了。
 */
const arrive = (dt: number): boolean => {
  const a = arriving;
  if (!a) return false;
  if (!a.head.isConnected) {
    arriving = null;
    return false;
  }
  a.waited += dt;
  const there = Math.abs(scrollY - targetOf(a.head)) <= 1;
  a.still = there && Math.abs(scrollY - a.last) < 0.5 ? a.still + 1 : 0;
  a.last = scrollY;
  if (a.still < RAIL.still) {
    if (a.waited < RAIL.wait) return true;
    arriving = null;
    return false;
  }
  arriving = null;
  const head = a.head;
  head.setAttribute("data-arrived", "");
  setTimeout(() => head.removeAttribute("data-arrived"), RAIL.hold * 1000);
  return false;
};

init();
addEventListener("route", init);
