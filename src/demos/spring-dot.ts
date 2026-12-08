// 示例演示：一条轨道上一个小球。点轨道上哪里，小球就用弹簧走过去；半路再点别处，从此刻的位置和速度掉头。
// 键盘：焦点在轨道上时 ← → 每次挪十分之一，Home / End 到两头，到头了再推会被墙顶一下。
// 实验室「掉头」那个演示的简化版（src/lab/retarget.ts），触屏、撞墙的处理照它来。

import { run, stop, type Tick } from "../motion/loop.ts";
import { boost, feel, NUDGE } from "../motion/feel.ts";
import { Spring } from "../motion/spring.ts";
import { LiveElement, defineElement } from "../site/live-element.ts";

/** 键盘一次挪多少（轨道长的几分之一）。 */
const STEP = 0.1;

class SpringDot extends LiveElement {
  #spring = new Spring(0);
  #target = 0;
  #track!: HTMLElement;
  #dot!: HTMLElement;
  #touch = -1;
  #tick: Tick = (dt) => this.#frame(dt);

  protected start(): void {
    const track = (this.#track = this.querySelector<HTMLElement>("[data-track]")!);
    this.#dot = this.querySelector<HTMLElement>("[data-dot]")!;
    // 有 JS 才是能操作的滑块：键盘、读屏这时才接上（没有 JS 时它只是一张图）。
    track.tabIndex = 0;
    track.setAttribute("role", "slider");
    track.setAttribute("aria-label", "小球的目标位置");
    track.setAttribute("aria-valuemin", "0");
    track.setAttribute("aria-valuemax", "100");
    track.setAttribute("aria-valuenow", "0");

    // 鼠标和笔：按下的同一帧就出发（轨道也浓一点）。
    // 触屏：手指落下时还不知道是不是在滚页面。落下的那一刻轨道先浓一点（收到了）；抬起时没被浏览器拿去滚动
    // （没有 pointercancel），才出发。
    this.listen(track, "pointerdown", (e) => {
      if (!e.isPrimary || e.button !== 0) return;
      track.dataset.pressed = "";
      if (e.pointerType === "touch") {
        this.#touch = e.pointerId;
        return;
      }
      track.setPointerCapture(e.pointerId);
      this.#aimAt(e.clientX);
    });
    const end = (e: PointerEvent, go: boolean) => {
      delete track.dataset.pressed;
      if (e.pointerId !== this.#touch) return;
      this.#touch = -1;
      if (go) this.#aimAt(e.clientX);
    };
    this.listen(track, "pointerup", (e) => end(e, true));
    this.listen(track, "pointercancel", (e) => end(e, false));

    this.listen(track, "keydown", (e) => {
      const to = { ArrowLeft: this.#target - STEP, ArrowRight: this.#target + STEP, Home: 0, End: 1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      const want = Math.min(Math.max(to, 0), 1);
      // 「已经在头上」要留一点容差：一次次加 0.1，十次以后是 0.9999999999999999 不是 1，不留的话那一下会被当成
      // 「还差一点」、走一段几乎为零的路，画面不变，要再按一次才顶墙（另一个会话审阅时发现的）。只在这一处留，
      // 不给目标取整：鼠标点到 0.97 以后再按 → 照样走到 1。
      if (Math.abs(want - this.#target) < 1e-6) {
        // 已经在头上了还往外推：朝墙踢一脚，被顶一下再回来。临界阻尼的弹簧从静止被踢一下最远冲出 v / (ωe)，
        // 力度按两头的留白算，最远正好碰到轨道边，不穿出去。弹簧按轨道长的比例算，速度也换成比例。
        // 只在停在头上时踢：还在动（正被顶回来、正往墙边走）时它动着本身就是回应；按住连发也不会一脚叠一脚冲出去。
        if (this.#moving()) return;
        const w = 2 * Math.PI * feel().move * boost();
        const kick = Math.min(NUDGE, this.#dot.offsetLeft * w * Math.E);
        this.#spring.v = ((e.key === "ArrowLeft" || e.key === "Home" ? -1 : 1) * kick) / this.#room();
        run(this.#tick);
        return;
      }
      this.#aim(want);
    });

    // 改窗口宽度、转屏：小球按比例跟着轨道。
    this.observeSize(track, () => this.#draw());
    this.#draw();
  }

  protected stop(): void {
    stop(this.#tick);
  }

  /** 小球能走的长度（像素）：轨道宽减去小球宽和两头的留白（留白就是小球起点离轨道左边多远，CSS 里定）。 */
  #room(): number {
    return Math.max(this.#track.clientWidth - this.#dot.offsetWidth - 2 * this.#dot.offsetLeft, 1);
  }

  /** 点在屏幕上 clientX 处：小球的中心去那里。 */
  #aimAt(clientX: number): void {
    const left = this.#track.getBoundingClientRect().left + this.#dot.offsetLeft + this.#dot.offsetWidth / 2;
    this.#aim((clientX - left) / this.#room());
  }

  /**
   * 改目标（0 到 1）。速度原样留着。瞄准点（弹簧追的那个低通过的点）还在「此刻的位置到新目标」这一段上，就不动它：
   * 往同一个方向点得更远，往前拉的劲接着在，不会先顿一下。不在这一段上（掉头，或者新目标比瞄准点近），
   * 瞄准点从此刻的位置出发（release）：不会被还想往原处去的那股劲多拽一截。
   */
  #aim(to: number): void {
    to = Math.min(Math.max(to, 0), 1);
    const s = this.#spring;
    if ((s.aim - s.x) * (to - s.aim) < 0) s.release(s.v);
    this.#target = to;
    this.#track.setAttribute("aria-valuenow", String(Math.round(this.#target * 100)));
    run(this.#tick);
  }

  /** 还在动：离目标还远，或者还有速度（和帧循环判断停下用同一个标准）。 */
  #moving(): boolean {
    return Math.abs(this.#spring.x - this.#target) >= 1e-4 || Math.abs(this.#spring.v) >= 1e-3;
  }

  #frame(dt: number): boolean {
    const f = feel();
    this.#spring.step(this.#target, f.move * boost(), dt, { aim: f.aim });
    const done = !this.#moving();
    if (done) {
      this.#spring.x = this.#target;
      this.#spring.v = 0;
    }
    this.#draw();
    return !done;
  }

  #draw(): void {
    this.#dot.style.translate = `${this.#spring.x * this.#room()}px 0`;
  }
}

defineElement("spring-dot", SpringDot);
