// 示例演示：一条轨道上一个小球。点轨道上哪里，小球就用弹簧走过去；半路再点别处，从此刻的位置和速度掉头。
// 键盘：焦点在轨道上时 ← → 每次挪十分之一，Home / End 到两头。实验室「掉头」那个演示的简化版。

import { run, stop, type Tick } from "../motion/loop.ts";
import { boost, feel } from "../motion/feel.ts";
import { Spring } from "../motion/spring.ts";
import { Demo, defineDemo } from "./demo.ts";

/** 键盘一次挪多少（轨道长的几分之一）。 */
const STEP = 0.1;

class SpringDot extends Demo {
  #spring = new Spring(0);
  #target = 0;
  #track!: HTMLElement;
  #dot!: HTMLElement;
  #tick: Tick = (dt) => this.#frame(dt);
  #off: (() => void)[] = [];

  protected start(): void {
    this.#track = this.querySelector<HTMLElement>("[data-track]")!;
    this.#dot = this.querySelector<HTMLElement>("[data-dot]")!;
    this.#track.tabIndex = 0;
    const down = (e: PointerEvent) => {
      if (e.button !== 0) return;
      // 点哪里，小球的中心就去哪里。
      const left = this.#track.getBoundingClientRect().left + this.#dot.offsetLeft + this.#dot.offsetWidth / 2;
      this.#aim((e.clientX - left) / this.#room());
    };
    const key = (e: KeyboardEvent) => {
      const to = { ArrowLeft: this.#target - STEP, ArrowRight: this.#target + STEP, Home: 0, End: 1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      this.#aim(to);
    };
    this.#track.addEventListener("pointerdown", down);
    this.#track.addEventListener("keydown", key);
    this.#off = [() => this.#track.removeEventListener("pointerdown", down), () => this.#track.removeEventListener("keydown", key)];
    this.#draw();
  }

  protected stop(): void {
    for (const off of this.#off) off();
    this.#off = [];
    stop(this.#tick);
  }

  /** 小球能走的长度（像素）：轨道宽减去小球宽和两头的留白（留白就是小球起点离轨道左边多远，CSS 里定）。 */
  #room(): number {
    return Math.max(this.#track.clientWidth - this.#dot.offsetWidth - 2 * this.#dot.offsetLeft, 1);
  }

  /** 改目标（0 到 1）：弹簧的位置、速度原样接着走，所以半路改就是从此刻掉头。 */
  #aim(to: number): void {
    this.#target = Math.min(Math.max(to, 0), 1);
    this.#track.setAttribute("aria-valuenow", String(Math.round(this.#target * 100)));
    run(this.#tick);
  }

  #frame(dt: number): boolean {
    const f = feel();
    this.#spring.step(this.#target, f.move * boost(), dt, { aim: f.aim });
    this.#draw();
    const done = Math.abs(this.#spring.x - this.#target) < 1e-4 && Math.abs(this.#spring.v) < 1e-3;
    if (done) {
      this.#spring.x = this.#target;
      this.#spring.v = 0;
      this.#draw();
    }
    return !done;
  }

  #draw(): void {
    this.#dot.style.translate = `${this.#spring.x * this.#room()}px 0`;
  }
}

defineDemo("spring-dot", SpringDot);
