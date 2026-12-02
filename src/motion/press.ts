// 按下的样子：按下的同一帧就变；按住拖出范围退回去，拖回来再按下；键盘空格、回车同样有。
// 样子本身写在 CSS 里（[data-pressed]），这里只管什么时候算「按着」。
// 点不能用的东西（aria-disabled）照样按下，松手后轻摇一下，不触发动作。

import { SHAKE } from "./feel.ts";
import { run } from "./loop.ts";
import { Spring } from "./spring.ts";

/**
 * 拖出元素多远才算出去了（像素）。鼠标和笔在元素外松手，浏览器就不会给它发 click，所以按下的样子
 * 也要在一出边界就退回去，和结果一致：余量为 0 时直接问浏览器指针底下是谁（和它判定点击用的是同一个
 * 命中测试，按下时缩小、按着时补回来的那圈边都算在内）。触屏的点击按手势判定，手指稍微挪一点仍算点击，
 * 给宽一点，量的是按下时的范围。
 */
const SLOP: Record<string, number> = { mouse: 0, pen: 0, touch: 16 };

const bound = new WeakSet<HTMLElement>();
let ready = false;

export function initPress(root: ParentNode = document): void {
  for (const el of root.querySelectorAll<HTMLElement>("[data-press]")) pressable(el);
  if (ready) return;
  ready = true;
  // 接管以后，CSS 里 :active 那条后备就停用（见 global.css）。
  document.documentElement.dataset.pressReady = "";
  // 页面进往返缓存之前把按着的样子清掉，按后退回来时不会停在按下的样子。
  addEventListener("pagehide", () => {
    for (const el of document.querySelectorAll<HTMLElement>("[data-pressed]")) delete el.dataset.pressed;
  });
}

export function pressable(el: HTMLElement): void {
  if (bound.has(el)) return;
  bound.add(el);

  /**
   * 松手时已经不是按下的样子，紧跟着的那次指针点击就不算：结果跟着样子走。上面的命中测试只在指针动的时候问，
   * 拖出去以后东西弹回原大小、长到停着不动的指针底下，浏览器照样会发 click，这里把它拦下。
   * 鼠标的 click 和 pointerup 在同一个任务里派发，所以只管到这个任务结束，不留过期的状态（在外面松手时
   * click 根本不来，留着会吞掉之后辅助工具模拟的点击）。键盘的 click（detail 为 0）不拦。
   */
  let cancelled = false;

  el.addEventListener("pointerdown", (e) => {
    cancelled = false;
    if (!e.isPrimary || e.button !== 0) return;
    const id = e.pointerId;
    const slop = SLOP[e.pointerType] ?? 0;
    const rect = el.getBoundingClientRect();
    el.dataset.pressed = "";
    const move = (m: PointerEvent) => {
      if (m.pointerId !== id) return;
      const inside =
        slop === 0
          ? el.contains(document.elementFromPoint(m.clientX, m.clientY))
          : m.clientX >= rect.left - slop &&
            m.clientX <= rect.right + slop &&
            m.clientY >= rect.top - slop &&
            m.clientY <= rect.bottom + slop;
      if (inside) el.dataset.pressed = "";
      else delete el.dataset.pressed;
    };
    const end = (u: PointerEvent) => {
      if (u.pointerId !== id) return;
      cancelled = u.type === "pointerup" && el.dataset.pressed === undefined;
      if (cancelled) setTimeout(() => (cancelled = false));
      delete el.dataset.pressed;
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", end);
      removeEventListener("pointercancel", end);
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", end);
    addEventListener("pointercancel", end);
  });

  el.addEventListener("keydown", (e) => {
    cancelled = false;
    if (e.repeat) return;
    const isLink = el.tagName === "A";
    if (e.key === "Enter" || (!isLink && e.key === " ")) el.dataset.pressed = "";
  });
  const up = () => delete el.dataset.pressed;
  el.addEventListener("keyup", up);
  el.addEventListener("blur", up);

  el.addEventListener(
    "click",
    (e) => {
      if (cancelled && e.detail > 0) {
        cancelled = false;
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      if (el.getAttribute("aria-disabled") !== "true") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      shake(el);
    },
    true,
  );
}

const shaking = new WeakMap<HTMLElement, Spring>();

/** 左右轻摇一下：一脚踢出去，欠阻尼的弹簧自己晃几下停住。再点一下就再踢一脚，从此刻接着晃。 */
export function shake(el: HTMLElement): void {
  let s = shaking.get(el);
  if (!s) {
    const spring = new Spring(0);
    shaking.set(el, spring);
    s = spring;
    run((dt) => {
      spring.step(0, SHAKE.freq, dt, { zeta: SHAKE.zeta, aim: 0 });
      el.style.translate = `${spring.x.toFixed(2)}px 0`;
      if (spring.settled(0, 0.05)) {
        el.style.translate = "";
        shaking.delete(el);
        return false;
      }
      return true;
    });
  }
  s.v += s.v >= 0 ? SHAKE.kick : -SHAKE.kick;
}
