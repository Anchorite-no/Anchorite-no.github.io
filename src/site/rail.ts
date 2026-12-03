// 文章侧边的轴：每个小标题一横（大标题长一点，小一级的短一点），一行一横、等距排紧，手挪一小段就能从头扫到尾。
// 轴是拿来快速跳的，所以每一行从上到下整行都能点（比旁边的字还高一圈），行和行之间没有点不到的缝；
// 只有手底下的那一行长出这一节的标题字，出了字就一定点得到。
// 亮的那一横是读到哪了，跟着滚动连续地走；滚到点哪一行会去的地方，它就正好落在那一行上（见 hereAt）。
// 手靠近：附近几横鼓起来（照手的高度直接算，一比一；鼓不鼓是一根弹簧）。
// 点一行（或者它的字）：亮的那一横按行走一根弹簧滑到那一行，页面跟着它滚过去，记一条历史，到了那个小标题亮一下再退；
// 后退、前进也这样滚回去。
// 窄屏上贴着左边、平常淡着，滚动时出来、停下一会儿淡掉。没有 JS 时它就是一列锚点链接，照样一行一行排好。
// 打开文章时这一列（‹ 和轴）整块一起浮上来（data-unroll="whole"，见 src/motion/morph.ts），和正文同时、晚出发一点。
// 这一列最上面是回列表的 ‹（宽屏才有，点下去怎么回去见 src/motion/route.ts）：悬停时和横一样长出字，字往哪边长
// 也按这一列量。没有轴的文章这一列只有它。
//
// 文章页自己引入这个脚本（换页时由路由补进来），每次换进来（route 事件）找这一页的轴初始化，离开时收掉。

import { hereAt, scrollAt, spreadStops, swell } from "../motion/axis.ts";
import { boost, feel, RAIL } from "../motion/feel.ts";
import { run } from "../motion/loop.ts";
import { anchorTop, pushJump, setScroller } from "../motion/route.ts";
import { Spring } from "../motion/spring.ts";

let stop: (() => void) | null = null;

/** 到了：那个小标题亮一下，过一会儿退掉（颜色的变化是 CSS）。 */
function light(head: HTMLElement): void {
  head.setAttribute("data-arrived", "");
  setTimeout(() => head.removeAttribute("data-arrived"), RAIL.hold * 1000);
}

function init(): void {
  stop?.();
  stop = null;
  const rail = document.querySelector<HTMLElement>("main[data-swap] [data-rail]");
  if (!rail) return;
  const ac = new AbortController();
  const on = { signal: ac.signal, passive: true };
  rail.style.setProperty("--rail-grow", `${RAIL.grow}px`);

  // 字往左长，左边空白够不够：不够就往右长、盖在正文开头上（data-tight）。‹ 和横的字从同一处长出来，按这一列量。
  // 窗口变了、滚动条出来或者没了（栏跟着挪半个滚动条），都重量；页面只是变高（折叠块开收）时量出来一样，不写。
  let room = NaN;
  const fit = () => {
    const now = Math.max(rail.getBoundingClientRect().left - RAIL.edge, 0);
    if (now === room) return;
    room = now;
    rail.style.setProperty("--room", `${room}px`);
    rail.toggleAttribute("data-tight", room < RAIL.fit);
  };
  fit();
  const sized = new ResizeObserver(fit);
  sized.observe(document.documentElement);
  const marks = initMarks(rail, on);
  stop = () => {
    ac.abort();
    sized.disconnect();
    marks?.();
  };
}

/** 轴本身（这一篇有两个以上小标题才有）。返回收掉它的办法。 */
function initMarks(rail: HTMLElement, on: { signal: AbortSignal; passive: boolean }): (() => void) | null {
  const prose = rail.parentElement?.querySelector<HTMLElement>(".prose");
  const inner = rail.querySelector<HTMLElement>("[data-rail-inner]");
  const list = rail.querySelector<HTMLElement>(".rail-marks");
  const here = rail.querySelector<HTMLElement>("[data-rail-here]");
  if (!prose || !inner || !list || !here) return null;
  const ticks = [...rail.querySelectorAll<HTMLAnchorElement>("a[data-rail-tick]")];
  const heads = ticks.map((a) => document.getElementById(decodeURIComponent(a.hash.slice(1))));

  /** 正在跳：亮的那一横在行上走的弹簧、要去第几行、到了亮哪个小标题、上一帧把页面放在了哪。 */
  let jump: { r: Spring; goal: number; head: HTMLElement | null; set: number } | null = null;

  // 读到哪了：每一行的落点先量好（末尾滚不到顶的几行分开），滚动时只查表。正文的高度变了（图片、公式晚到、窗口变了）就重量。
  // 跳的时候亮的那一横由跳来画，这里不管。
  let stops: number[] = [];
  let max = 0;
  // 离底不到一像素就算到底：滚动的位置按屏幕的物理像素取整（缩放 150% 时最多只滚得到 2157.33），量到的高度却是整数。
  const reading = () => hereAt(scrollY >= max - 1 ? max : scrollY, stops, max);
  const mark = () => {
    if (!jump) here.style.setProperty("--at", reading().toFixed(4));
  };
  const place = () => {
    max = Math.max(document.documentElement.scrollHeight - innerHeight, 0);
    stops = spreadStops(
      heads.map((h) => (h ? anchorTop(h) : 0)),
      max,
    );
    rail.setAttribute("data-placed", "");
    // 跳到一半正文变高了（上面的图片、公式晚到，浏览器为了不让字跳会自己挪一下滚动）：按新的落点接着跳，
    // 不当成用户接管了。
    if (jump) {
      window.scrollTo({ top: scrollAt(jump.r.x, stops, max), behavior: "instant" });
      jump.set = scrollY;
    }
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
  // 靠近按横那一块量，不算上面的 ‹：手放在 ‹ 上，横不鼓。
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
      const r = list.getBoundingClientRect();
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

  // 跳：亮的那一横按行走一根弹簧（和标题飞过去同一个手感：起步慢、中间快、到了减速），不管每一节多长，它在轴上的
  // 速度都一样，不会一节快一节慢；页面每一帧滚到「它在第几行」反算出来的地方（scrollAt），两边始终对得上，页面在长的
  // 一节里滚得快、短的一节里滚得慢。半路点别的行：从此刻的位置和速度转去新的那一行。半路用户自己滚（滚轮、手指、键盘、
  // 按下、拖滚动条）：立刻撒手，页面归用户，亮的那一横此刻就在读到哪了的位置上，接着跟着滚动走，不跳。
  const letGo = () => {
    if (!jump) return;
    jump = null;
    mark();
  };
  const fly = (dt: number): boolean => {
    const j = jump;
    if (!j) return false;
    // 页面不在上一帧放的地方：有人滚了它（拖滚动条这类没有输入事件的），撒手。
    if (Math.abs(scrollY - j.set) > 1) {
      letGo();
      return false;
    }
    const f = feel();
    j.r.step(j.goal, f.move * boost(), dt, { aim: f.aim / boost() });
    const done = j.r.settled(j.goal, RAIL.settle);
    const row = done ? j.goal : j.r.x;
    window.scrollTo({ top: scrollAt(row, stops, max), behavior: "instant" });
    j.set = scrollY;
    here.style.setProperty("--at", row.toFixed(4));
    if (!done) return true;
    jump = null;
    if (j.head) light(j.head);
    return false;
  };
  const go = (row: number, head: HTMLElement | null) => {
    if (jump) {
      jump.r.release(jump.r.v);
      jump.goal = row;
      jump.head = head;
    } else {
      jump = { r: new Spring(reading()), goal: row, head, set: scrollY };
    }
    run(fly);
  };
  // 在横上按（改去别的行）不算接管；按 ‹、别处都算。
  const takeover = (e: Event) => {
    if (!(e.target instanceof Node && list.contains(e.target))) letGo();
  };
  for (const type of ["wheel", "touchstart", "keydown", "pointerdown"]) addEventListener(type, takeover, on);

  // 点一行：记一条历史，跳过去，到了那个小标题亮一下。带修饰键、中键的照浏览器的来。
  rail.addEventListener(
    "click",
    (e) => {
      const a = (e.target as Element | null)?.closest?.("a[data-rail-tick]");
      if (!(a instanceof HTMLAnchorElement) || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const i = ticks.indexOf(a);
      const head = heads[i];
      if (i < 0 || !head) return;
      e.preventDefault();
      pushJump(head.id, stops[i]);
      go(i + 0.5, head);
    },
    { signal: on.signal },
  );
  // 同一页里后退、前进：怎么跳过去的就怎么滚回来（来去同路），回到的是那时滚到的地方，不亮。
  setScroller((top) => {
    go(hereAt(top >= max - 1 ? max : top, stops, max), null);
    return true;
  });

  return () => {
    watch.disconnect();
    clearTimeout(sleep);
    setScroller(null);
    jump = null;
  };
}

init();
addEventListener("route", init);
