// 代码块的「自动换行」开关。每个代码块最外面那层 <code-block> 是构建时套的（src/markdown/code.ts），开关放在它里面。
//
// - 只有这一块真的要横着滚（或者已经折着）时，右上角才有开关；有标题的在标题那一条的右边。一直看得见，不靠悬停（第 11 条）。
// - 点一下：代码同一帧就折下来（第 6 条），框从原来的高度用弹簧长到折完的高度，下面的正文跟着让开；框的底边在长，
//   多出来的那截字从底边下面露出来（因果：折下来的字把框撑高）。再点一下原路收回（第 3 条）。
// - 长到一半再点：从此刻的高度和速度掉头（第 4、5 条）。
// - 只管这一块，不记住。没有 JS 就没有开关，代码照常横着滚；打印时一律折行（prose.css）。

import { LiveElement, defineElement } from "./live-element.ts";
import { boost, feel } from "../motion/feel.ts";
import { run, stop, type Tick } from "../motion/loop.ts";
import { pressable } from "../motion/press.ts";
import { Spring } from "../motion/spring.ts";

/** 一行字往右走、拐下来折回左边。 */
const ICON =
  '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M2 3.5h12"/><path d="M2 8h9.25a2.25 2.25 0 0 1 0 4.5H7.5"/><path d="M9.25 10.75 7.5 12.5l1.75 1.75"/><path d="M2 12.5h2.5"/>' +
  "</svg>";

class CodeBlock extends LiveElement {
  #pre!: HTMLPreElement;
  #button!: HTMLButtonElement;
  /** 正在变高变矮时框的高度；没在动时是 null，框按内容自己排。 */
  #h: Spring | null = null;
  /** 框要去的高度：此刻折没折，排出来多高。 */
  #to = 0;
  #tick: Tick = (dt) => this.#frame(dt);

  protected start(): void {
    const pre = this.querySelector("pre");
    if (!pre) return;
    this.#pre = pre;
    // 换页时存下的那一份拷贝里可能带着上次放的开关、半路锁住的高度：拿掉，按它此刻折没折重新来。
    this.querySelector(":scope > .code-wrap")?.remove();
    this.#unlock();

    const b = (this.#button = document.createElement("button"));
    b.type = "button";
    b.className = "code-wrap";
    b.dataset.press = "";
    b.title = "自动换行";
    b.setAttribute("aria-label", "自动换行");
    b.setAttribute("aria-pressed", String(this.#wrapped()));
    b.innerHTML = ICON;
    b.hidden = true;
    pressable(b);
    this.append(b);
    this.listen(b, "click", () => this.#toggle());

    // 两样东西变了要重新看：
    // - 代码本身（字体到了、折着时折出来的高）：框自己正在变高变矮时它不变，不会每一帧都来量一遍。
    // - 框的宽（窗口变宽变窄）：只看宽。不折时代码和最长的那一行一样宽，框在「最长那行」和「最长那行 + 开关让出的那截」
    //   之间变的时候代码的宽一点不变，只看代码就量不到这一下。框正在变高变矮时宽不变，不量。
    const code = pre.querySelector("code");
    if (code) this.observeSize(code, () => this.#sync());
    let width = -1;
    this.observeSize(this, () => {
      if (this.clientWidth === width) return;
      width = this.clientWidth;
      this.#sync();
    });
    this.#sync();
  }

  protected stop(): void {
    stop(this.#tick);
    this.#h = null;
    this.#unlock();
  }

  #wrapped(): boolean {
    return this.hasAttribute("data-wrap");
  }

  /** 开关在不在：要横着滚的，折着的，正在变的，都在。正在变高变矮的，目标高度重新量。 */
  #sync(): void {
    if (!this.#button) return;
    this.#button.hidden = !this.#wrapped() && !this.#h && !this.#overflows();
    if (this.#h) {
      this.#to = this.#natural();
      this.#paint();
    }
  }

  /**
   * 不折的话要不要横着滚。开关在的时候，第一行右边多让出它的宽（prose.css）：第一行正好最长时，这一截是开关自己撑出来的，
   * 量的时候不算（data-measure 先拿掉它），不然窗口先变窄（开关出来）再变宽，开关会一直撑着自己、多出一截空白可滚。
   * 拿掉那一截时能滚的范围变短，浏览器会把滚到头的位置夹回来：量完放回去，读者滚到哪还在哪（同一个任务里，画不出来）。
   * 只在真被夹了时才写：正甩着滚的时候被赋一下 scrollLeft，有的浏览器会把这一下甩停。
   */
  #overflows(): boolean {
    const pre = this.#pre;
    const left = pre.scrollLeft;
    this.dataset.measure = "";
    const over = pre.scrollWidth > pre.clientWidth + 1;
    delete this.dataset.measure;
    if (pre.scrollLeft !== left) pre.scrollLeft = left;
    return over;
  }

  /** 框按此刻折没折、不锁高度排出来有多高。 */
  #natural(): number {
    const pre = this.#pre;
    const locked = pre.style.height;
    pre.style.removeProperty("height");
    const h = pre.getBoundingClientRect().height;
    if (locked) pre.style.height = locked;
    return h;
  }

  #toggle(): void {
    const from = this.#h ? this.#h.x : this.#pre.getBoundingClientRect().height;
    const wrap = !this.#wrapped();
    this.toggleAttribute("data-wrap", wrap);
    this.#button.setAttribute("aria-pressed", String(wrap));
    this.#to = this.#natural();
    const s = this.#h;
    if (!s) {
      this.#h = new Spring(from);
    } else if ((s.aim - s.x) * (this.#to - s.aim) < 0) {
      // 掉头（瞄准点不在此刻到新目标这一段上）：位置和速度接着，瞄准点从此刻出发，不留往原处去的那股劲。
      s.release(s.v);
    }
    this.dataset.wrapping = "";
    this.#paint();
    run(this.#tick);
  }

  #frame(dt: number): boolean {
    const s = this.#h;
    if (!s) return false;
    const f = feel();
    s.step(this.#to, f.move * boost(), dt, { aim: f.aim / boost() });
    if (s.settled(this.#to)) {
      // 落定：拿掉锁，排版和最后一帧一样。
      this.#h = null;
      this.#unlock();
      this.#sync();
      return false;
    }
    this.#paint();
    return true;
  }

  #paint(): void {
    if (this.#h) this.#pre.style.height = `${this.#h.x.toFixed(2)}px`;
  }

  #unlock(): void {
    this.#pre?.style.removeProperty("height");
    delete this.dataset.wrapping;
  }
}

defineElement("code-block", CodeBlock);
