// 折叠块（正文里的 <details>、折叠的提示块、一组文章，src/components/GroupList.astro）怎么开、怎么收。
//
// 点标题：框的高度是一根弹簧（和换页同一个手感，从静止起步），框的下沿往下走。里面的字不动，动的是框能看见的范围，
// 和打开文章时正文从标题底下卷开是同一个说法：眼睛先落在第一行，第一行一开始就在它最后的位置上，不用追着字读。
// 下面的字不另做动画：框每一帧真的变高，它们被框的下沿推着走，速度和下沿一模一样（推它们的东西看得见）。
// 箭头不跟这根弹簧：它回答的是「点到了吗」，要在点下去的同一帧就转（CSS 的 settle 曲线，出手起步，和没有 JS 时
// 一样），朝这一下要去的那一头（data-fold-to）。框是点了以后的结果，从静止起步、慢慢卷开。原来箭头读框的进度，
// 头三帧只转了一成，用户说「转得稍微慢了一点」。收起来是同一条路倒着走。
// 半路再点：从此刻的高度和速度掉头，瞄准点从此刻出发。收起来时 open 一直留到框合上那一刻才拿掉，半路掉头时里面的东西还在。
//
// 只接管点标题（鼠标、触屏、键盘的回车和空格都是 click）。别的方式打开的（Ctrl F 搜到收着的字、跳到里面的锚点、
// 打印前全打开）由浏览器一下打开：它要马上滚到那段字上，不能等框慢慢长。没有 JS 时就是浏览器原生的一下打开。
// 框外的样子（只在下沿裁、箭头朝要去的那一头）在 post/details-callout.css 和 GroupList.astro 的 [data-folding] 里。
// 每点一下，在这个框上发一个 fold 事件（冒泡），detail 是要去的那一头：1 打开，0 收起。一组文章开没开记在历史里，靠它。

import { moveAim, moveFreq } from "../motion/feel.ts";
import { run } from "../motion/loop.ts";
import { onArrive } from "../motion/morph/swap.ts";
import { hashId } from "../motion/route.ts";
import { Spring } from "../motion/spring.ts";

interface Fold {
  /** 框的高度（像素，边框盒）。 */
  h: Spring;
  /** 1 打开，0 收起。 */
  goal: 0 | 1;
  /** 收着、打开时各多高：弹簧的两个目标。 */
  closed: number;
  opened: number;
  /** 里面的东西变高变矮了（图片、公式晚到）就重量。 */
  watch: ResizeObserver;
}

const folds = new Map<HTMLDetailsElement, Fold>();

/** 能开收的框的标题：正文里的，和一组文章的那一行。 */
const SUMMARY = ".prose summary, details[data-group] > summary";

/** 这个框要去的那一头：正在开收的看它的目标（收到一半时 open 还在），不然看它现在开没开。 */
export function goalOf(d: HTMLDetailsElement): boolean {
  const s = folds.get(d);
  return s ? s.goal === 1 : d.open;
}

/**
 * 量收着、打开时各多高：拿掉锁着的高度，打开量一次、收起量一次，再打开。在同一个任务里做完，画不出中间的样子。
 * 收着和打开时框自己的留白不一样（post/details-callout.css 的 [open]），所以两头都按真的排版量，落定拿掉锁时不跳。
 */
function measure(d: HTMLDetailsElement, s: Fold): void {
  const locked = d.style.height;
  d.style.removeProperty("height");
  d.open = true;
  s.opened = d.getBoundingClientRect().height;
  d.open = false;
  s.closed = d.getBoundingClientRect().height;
  d.open = true;
  d.style.height = locked;
}

/** 按弹簧此刻的高度画框。 */
function paint(d: HTMLDetailsElement, s: Fold): void {
  d.style.height = `${s.h.x.toFixed(2)}px`;
}

/** 落定：收起的这时才拿掉 open（高度已经正好是收着的高度），再拿掉锁，排版和最后一帧一样。 */
function finish(d: HTMLDetailsElement, s: Fold): void {
  s.watch.disconnect();
  folds.delete(d);
  if (!s.goal) d.open = false;
  d.style.removeProperty("height");
  delete d.dataset.folding;
  delete d.dataset.foldTo;
}

const tick = (dt: number): boolean => {
  const fr = moveFreq();
  const aim = moveAim();
  for (const [d, s] of folds) {
    // 换页把它带走了（离开的那一页淡完被拿掉）：没人看得见了，直接落到终点。
    if (!d.isConnected) {
      finish(d, s);
      continue;
    }
    const to = s.goal ? s.opened : s.closed;
    s.h.step(to, fr, dt, aim);
    if (s.h.settled(to)) finish(d, s);
    else paint(d, s);
  }
  return folds.size > 0;
};

/** 点了这个折叠块的标题：开着（或正在开）的就收，收着（或正在收）的就开。 */
function toggle(d: HTMLDetailsElement): void {
  let s = folds.get(d);
  if (s) {
    // 半路掉头：位置和速度接着，瞄准点从此刻出发（和松手一样），不留「还想往原处去」的那股劲。
    s.h.release(s.h.v);
    s.goal = s.goal ? 0 : 1;
  } else {
    const fold: Fold = {
      h: new Spring(d.getBoundingClientRect().height),
      goal: d.open ? 0 : 1,
      closed: 0,
      opened: 0,
      watch: new ResizeObserver(() => {
        if (folds.get(d) !== fold) return;
        measure(d, fold);
        paint(d, fold);
      }),
    };
    s = fold;
    folds.set(d, s);
    for (const c of d.children) if (c.tagName !== "SUMMARY") s.watch.observe(c);
  }
  d.dataset.folding = "";
  d.dataset.foldTo = s.goal ? "open" : "closed";
  measure(d, s);
  paint(d, s);
  run(tick);
  d.dispatchEvent(new CustomEvent("fold", { bubbles: true, detail: s.goal }));
}

declare global {
  interface HTMLElementEventMap {
    /** 一个折叠块被点了（见 toggle）。detail 是要去的那一头：1 打开，0 收起。冒泡。 */
    fold: CustomEvent<0 | 1>;
  }
  interface DocumentEventMap {
    fold: CustomEvent<0 | 1>;
  }
}

/** 有折叠块被点了（开或收）叫 `fn`：哪一个框，要去哪一头（1 打开，0 收起）。 */
export function onFold(fn: (d: HTMLDetailsElement, goal: 0 | 1) => void): void {
  document.addEventListener("fold", (e) => {
    if (e.target instanceof HTMLDetailsElement) fn(e.target, e.detail);
  });
}

/**
 * 正文里手写的 <details>（Markdown 里的原始 HTML，构建时的插件碰不到）：标题和折叠的提示块一样，是能按的一整行
 * （按下的样子，src/motion/press.ts；展开收起的开关只浓不缩，data-flat）。要在 initPress 之前标上。
 */
export function markSummaries(): void {
  for (const s of document.querySelectorAll<HTMLElement>(".prose summary:not([data-press])")) {
    s.dataset.press = "";
    s.dataset.flat = "";
  }
}

/**
 * 折叠块的标题是开关：连着点几下（开、关、再开）浏览器会当成双击、三击去选字，三击选中整块，展开的内容一起变蓝。
 * 在标题上连点不选字；单击照常开关，从标题拖着选字也照常。一组文章的那一行也一样。
 */
export function guardSummaries(): void {
  document.addEventListener("mousedown", (e) => {
    if (e.detail > 1 && e.target instanceof Element && e.target.closest(SUMMARY)) e.preventDefault();
  });
}

export function initFold(): void {
  // 换进来的页面可能是离开那一刻的一份拷贝（首屏那一页存进缓存时，src/motion/route.ts）：正在开收时拷下来的，
  // 带着锁住的高度。新页面上没有在开收的框，拿掉这些，按它开没开排。
  onArrive((main) => {
    for (const d of main.querySelectorAll<HTMLDetailsElement>("details[data-folding]")) {
      d.style.removeProperty("height");
      delete d.dataset.folding;
      delete d.dataset.foldTo;
    }
  });
  document.addEventListener("click", (e) => {
    if (e.defaultPrevented || !(e.target instanceof Element)) return;
    const summary = e.target.closest(SUMMARY);
    const d = summary?.parentElement;
    if (!summary || !(d instanceof HTMLDetailsElement) || d.querySelector(":scope > summary") !== summary) return;
    // 标题里的链接、按钮照它们自己的来。
    const inner = e.target.closest("a[href], button, input, select, textarea, label");
    if (inner && summary.contains(inner)) return;
    e.preventDefault();
    toggle(d);
  });
  // 窗口变了、字体到了：正在开收的重新量两头，从此刻的高度接着走。
  const remeasure = () => {
    for (const [d, s] of folds) {
      measure(d, s);
      paint(d, s);
    }
  };
  addEventListener("resize", remeasure);
  document.fonts?.addEventListener?.("loadingdone", remeasure);
  // 跳到的锚点在一个正在收起的块里：它还没合上（open 还在），浏览器不会自己打开它，跳到的字马上又要被收进去。
  // 从此刻的高度和速度掉头打开，和半路再点一下一样。地址变了（前进后退、改地址栏）看 hashchange；
  // 点的是地址栏里已经是的那个锚点（脚注回跳、再点一次目录里的同一项），地址不变、没有 hashchange，看点击。
  // （Ctrl F 搜到正在收起的字没有事件可听；再按一次回车，那时它已经合上，浏览器会自己打开。）
  const reopen = (hash: string) => {
    const target = hash ? document.getElementById(hashId(hash)) : null;
    if (!target) return;
    for (const [d, s] of folds) if (!s.goal && d.contains(target)) toggle(d);
  };
  addEventListener("hashchange", () => reopen(location.hash));
  document.addEventListener(
    "click",
    (e) => {
      // 带修饰键、中键、target 是别处的：浏览器在新标签页、新窗口里打开，这一页不动。
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (!(a instanceof HTMLAnchorElement) || (a.target && a.target !== "_self")) return;
      if (a.hash && a.pathname === location.pathname && a.search === location.search) reopen(a.hash);
    },
    true,
  );
}
