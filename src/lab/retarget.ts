// 掉头：在轨道上点哪儿，小球就去哪儿；半路再点，它从此刻的位置和速度掉头。
// 三种走法对比：弹簧、出手（从静止起步时一起步最快）、CSS 过渡（半路换目标时速度断开）。

import { boost, feel, moveAim, moveFreq, NUDGE, REST } from "../motion/feel.ts";
import { Follower } from "../motion/follow.ts";
import { run, stop } from "../motion/loop.ts";
import { Spring } from "../motion/spring.ts";
import { clamp, q, qa } from "./dom.ts";
import { Trace } from "./trace.ts";

type Mode = "spring" | "launch" | "css";

/** 小球离轨道两头的距离。和 src/components/lab/Retarget.astro 里 .puck、.mark 的 left: 12px 一致。 */
const PAD = 12;

/** CSS 那一档：常见的 ease-out，时长和 3 Hz 的弹簧走到停差不多。 */
const CSS_TRANSITION = "translate 520ms cubic-bezier(0.2, 0.8, 0.2, 1)";

export function initRetarget(lab: ParentNode): void {
  const root = q("#retarget", lab);
  const track = q("[data-track]", root);
  const puck = q("[data-puck]", root);
  const mark = q("[data-mark]", root);
  const seg = q("[data-seg]", root);
  const options = qa<HTMLButtonElement>("[data-mode]", seg);
  const trace = new Trace(q<HTMLCanvasElement>("[data-trace]", root));
  const segHl = new Follower(q("[data-seg-hl]", seg), seg);

  let mode: Mode = "spring";
  let span = 0;
  let goal = 0;
  let css = false;
  let lastX = 0;
  const s = new Spring(0);

  const render = () => {
    puck.style.translate = `${s.x.toFixed(2)}px 0`;
  };

  const tick = (dt: number): boolean => {
    s.step(goal, moveFreq(), dt, moveAim());
    render();
    trace.push(dt, s.x, s.v, goal);
    return !s.settled(goal, 0.05);
  };

  // CSS 过渡自己在跑：每帧读出它此刻画在哪，差分出速度，画进示波器。
  const cssTick = (dt: number): boolean => {
    const x = parseFloat(getComputedStyle(puck).translate) || 0;
    const v = dt > 0 ? (x - lastX) / dt : 0;
    lastX = x;
    s.x = x;
    s.v = v;
    s.aim = x;
    trace.push(dt, x, v, goal);
    return puck.getAnimations().length > 0 || Math.abs(x - goal) > 0.05;
  };

  const toCss = () => {
    if (!css) {
      // 从弹簧交给 CSS：位置接上，速度接不上（CSS 过渡没有初速度），这正是要对比的。
      stop(tick);
      css = true;
      puck.style.transition = "none";
      render();
      void puck.offsetWidth;
      lastX = s.x;
    }
    puck.style.transition = CSS_TRANSITION;
    puck.style.translate = `${goal}px 0`;
    run(cssTick);
  };

  const fromCss = () => {
    // 从 CSS 交回弹簧：此刻画在哪就从哪接着走，速度用最后一帧差分出来的。
    stop(cssTick);
    const x = parseFloat(getComputedStyle(puck).translate) || 0;
    puck.style.transition = "none";
    s.x = x;
    s.aim = x;
    css = false;
    render();
  };

  const setGoal = (x: number) => {
    goal = clamp(x, 0, span);
    mark.style.translate = `${(goal + puck.offsetWidth / 2).toFixed(2)}px 0`;
    mark.dataset.on = "";
    track.setAttribute("aria-valuenow", String(span ? Math.round((goal / span) * 100) : 0));
    if (mode === "css") return toCss();
    if (css) fromCss();
    // 出手只在静止时用：正在动的时候改目标，要保留此刻的速度。
    const resting = Math.abs(s.v) < REST.speed && Math.abs(s.x - s.aim) < REST.lead;
    if (mode === "launch" && resting) s.launch(goal, feel().move * boost());
    run(tick);
  };

  const measure = () => {
    span = Math.max(track.clientWidth - puck.offsetWidth - PAD * 2, 0);
    trace.range = span;
    if (goal > span) setGoal(span);
  };
  new ResizeObserver(measure).observe(track);
  measure();
  render();

  const goalAt = (clientX: number) => {
    const r = track.getBoundingClientRect();
    setGoal(clientX - r.left - PAD - puck.offsetWidth / 2);
  };

  // 鼠标和笔：按下的同一帧就出发。
  // 触屏：手指落下时还不知道是不是在滚页面。落下的那一刻轨道先浓一点（收到了）；抬起时没被浏览器拿去滚动
  // （没有 pointercancel），才出发。不用 click：长按以后浏览器不发 click。
  let touch = -1;
  track.addEventListener("pointerdown", (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    if (e.pointerType === "touch") {
      touch = e.pointerId;
      track.dataset.touching = "";
      return;
    }
    goalAt(e.clientX);
  });
  const endTouch = (e: PointerEvent, go: boolean) => {
    if (e.pointerId !== touch) return;
    touch = -1;
    delete track.dataset.touching;
    if (go) goalAt(e.clientX);
  };
  track.addEventListener("pointerup", (e) => endTouch(e, true));
  track.addEventListener("pointercancel", (e) => endTouch(e, false));

  track.addEventListener("keydown", (e) => {
    const step = span / 4;
    const to: Record<string, number> = {
      ArrowLeft: goal - step,
      ArrowDown: goal - step,
      ArrowRight: goal + step,
      ArrowUp: goal + step,
      Home: 0,
      End: span,
    };
    if (!(e.key in to)) return;
    e.preventDefault();
    const want = clamp(to[e.key], 0, span);
    if (want === goal) {
      // 已经在头上了还往外推：朝墙踢一脚，被顶一下再回来。
      if (css) fromCss();
      s.v += (e.key === "Home" || e.key === "ArrowLeft" || e.key === "ArrowDown" ? -1 : 1) * NUDGE;
      run(tick);
      return;
    }
    setGoal(want);
  });

  const choose = (btn: HTMLButtonElement) => {
    mode = (btn.dataset.mode as Mode) ?? "spring";
    for (const o of options) o.setAttribute("aria-checked", String(o === btn));
    segHl.to(btn);
  };
  segHl.place(options[0]);
  for (const o of options) o.addEventListener("click", () => choose(o));
}
