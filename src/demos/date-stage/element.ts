// 文章里的舞台：一个缩小的列表页和文章页。点开一篇、再回来，看日期怎么从列表走到文章页。
//
// 同一个舞台有十套做法（ROUNDS，在 rounds.ts），每一套是网站在某一轮时的样子：从整页淡出淡入开始，一轮一轮改到现在。
// 文章里每一轮放一个舞台（.md 里写 ```stage 代码块，构建时换成舞台的 HTML，见 src/markdown/stage.ts；样子在
// src/styles/date-stage.css），后面几轮还能切到上一轮，在同一个地方来回比。
// 动的部分和换页的引擎（src/motion/morph/）用的是同一份算法（src/motion/whole.ts：整体怎么对齐、半路怎么接手），
// 手感是那一轮时的样子：第 1 到 8 轮换页和全站别处同一根弹簧（瞄准点一级，feel.ts 的 move、aim）；第 9 轮和网站现在一样
// 走 FLY（feel.ts 的 flyFreq、flyAim：瞄准点四级，起步慢、中间快、快到了减速，加速和减速时长更接近），半路接手也是
// whole.ts 的 handOver：掉头立刻刹，同向各级原样接着、越过新目标的截掉。舞台是一个固定的盒子，没有网站上滚动、两头看不看得见、排版晚到那些情况，
// 所以只走直线、不切段（标题在舞台里只占一行）。
//
// 同一个东西不换人：标题、月日、年份各是一个节点。飞的时候从它所在的位置（data-home）拿出来放进飞行层，
// 落定后放进另一页的位置；离开的那个位置锁成它原来的大小，旁边的东西不跟着挪。
// 早几轮里「不飞」的部分（第 0 轮的全部、第 1 轮的年份），文章页上是另一份文字（.copy），随文章页淡入：
// 那正是那一轮的毛病，舞台照实演出来。第 0 轮整页淡出再淡入用的是固定时长的 CSS 过渡，也是那一轮本来的做法。
//
// 量：每一程记下各部分「动了超过 1 像素」和「剩下不到 1 像素」是第几帧（按每秒 60 帧数），掉头时顺着原方向
// 又冲出去多远，停下以后写在舞台下面（data-measure；数怎么说成一句话在 report.ts）。
// 轨迹（默认开着）：像课本上的频闪照片，怎么记、怎么画在 trace.ts。
//
// 自己播：不用每次点才动，默认带教学用的轨迹、放得慢一点。所以这个舞台和 src/site/live-element.ts 里「读者动它才动」不一样：它是讲课用的，像动图一样自己放。
// 舞台有一半进了屏幕才放：打开、停一会儿、回到列表、停一会儿，一遍遍放，默认放慢 4 倍；出了屏幕就不再起下一程。
// 读者一点舞台里的行或「文章」就接手，自动播放停下（「自动播放」弹起来），再按它接着放。系统开了「减少动态效果」时
// 默认不自己放。data-play="turn" 的舞台（第 8 轮）自己放的是「打开，第 5 帧就返回」。
// 其余照 live-element.ts：随时能打断；按下的同一帧有反应；能用键盘；「减少动态效果」时更快到位。

import { boost, feel, flyAim, flyFreq, moveFreq, ROUTE } from "../../motion/feel.ts";
import { run, stop, type Tick } from "../../motion/loop.ts";
import { pressable } from "../../motion/press.ts";
import { Spring, SUB, type StepOptions } from "../../motion/spring.ts";
import { aimAt, handOver, matchPart, paceTo, settleTime, slowTo, stopOf } from "../../motion/whole.ts";
import { LiveElement, defineElement } from "../../site/live-element.ts";
import { FPS, KINDS, sentence, type Kind, type View } from "./report.ts";
import { ROUNDS, type Round } from "./rounds.ts";
import { center, Trace } from "./trace.ts";

const VIEWS: View[] = ["list", "post"];

/** 慢放时时间慢几倍（默认开着）。 */
const SLOW = 4;
/** 「打开，第几帧就返回」。 */
const QUICK = 5;
/** 自己放：进了屏幕多久开始第一程、打开以后停多久、回到列表以后停多久（毫秒，真实时间）。 */
const PLAY = { first: 700, open: 1400, list: 1100 };
/**
 * 第 0 轮整页淡出再淡入的两段时长（毫秒，不算慢放）：离开的一页淡掉 out，要去的那一页等它淡完再用 in 出来。
 * 照抄 src/styles/date-stage.css 里第 0 轮那两段 CSS 过渡（220ms、420ms），改了两边一起改。
 */
const FADE_PART = { out: 220, in: 420 };
/** 第 0 轮整页淡出再淡入一共多久（毫秒，不算慢放）。 */
const FADE = FADE_PART.out + FADE_PART.in;

/** 这一轮飞的频率（赫兹）。 */
const freqOf = (R: Round): number => (R.fly ? flyFreq() : moveFreq());

/** 这一轮飞的瞄准点：慢不慢半拍，时间常数乘 `k`（一个整体里路短的那部分起步干脆一点）。早几轮慢半拍加在唯一那一级上。 */
const aimOf = (R: Round, lag: boolean, k = 1): StepOptions => {
  if (R.fly) return flyAim(lag, k);
  const f = feel();
  return { aim: (((lag ? f.aim + ROUTE.lag : f.aim) / boost()) * k) };
};

interface Mover {
  el: HTMLElement;
  kind: Kind;
  /** 它在两页上各自的位置。 */
  homes: Record<View, HTMLElement>;
  /** 正在去、或者停在哪一页。 */
  at: View;
  /** 在飞行层里，还没落定。 */
  flying: boolean;
  x: Spring;
  y: Spring;
  s: Spring;
  /** 终点：左上角（相对舞台）和字号。 */
  tx: number;
  ty: number;
  ts: number;
  /** 在终点字号下盒子多宽、多高（轨迹画盒子正中走过的路）。 */
  w: number;
  h: number;
  /** 上一帧盒子的正中（轨迹在两帧之间插点用）。 */
  cx: number;
  cy: number;
  /** 这一程慢半拍。 */
  lag: boolean;
  /** 这一程的频率倍数、瞄准点时间常数的倍数（整体对齐时路短的那部分调它们）。 */
  pace: number;
  aimK: number;
  /** 这一程从哪出发、从什么时候算；看着动起来、看着停住是出发后几秒（-1 还没有）。 */
  sx: number;
  sy: number;
  moved: number;
  still: number;
  /** 第 9 轮半路被接手、同向接着走的那几根：接手那一刻的加速度（频率倍数定下来以后按它摆瞄准点，见 aimAt）。 */
  hand?: { x?: number; y?: number; s?: number };
  /** 半路被接手的：那一刻离新终点多远、之后最远离到多远（多出来的就是顺着原方向冲出去的）。 */
  turned: boolean;
  d0: number;
  far: number;
  color: string;
}

interface Row {
  button: HTMLElement;
  title: Mover;
  md: Mover;
}

/** 这一程：去哪一页、从什么时候起、谁在动、是不是半路接手的。 */
interface Leg {
  to: View;
  t0: number;
  parts: Mover[];
  turn: boolean;
}

const lock = (home: HTMLElement): void => {
  const r = home.getBoundingClientRect();
  home.style.width = `${r.width}px`;
  home.style.height = `${r.height}px`;
};

const unlock = (home: HTMLElement): void => {
  home.style.removeProperty("width");
  home.style.removeProperty("height");
};

/** 拿掉飞的时候加上去的位置和字号：放回一页里时按那一页的样式排。 */
const ground = (el: HTMLElement): void => {
  el.style.removeProperty("translate");
  el.style.removeProperty("font-size");
};

/**
 * 早几轮文章页上自己的那一份文字（.copy）：照着列表上那一个的样子另做一个（浅拷贝带上它的 class，样子跟着 date-stage.css 走），
 * 放进文章页。这是那几轮的毛病本身，舞台照实演出来；飞的那几样从来不这样做。
 */
const copyOf = (of: HTMLElement): HTMLElement => {
  const c = of.cloneNode(false) as HTMLElement;
  c.removeAttribute("data-part");
  c.removeAttribute("style");
  c.classList.add("copy");
  c.textContent = of.textContent;
  return c;
};

class DateStage extends LiveElement {
  #round = 0;
  #view: View = "list";
  #row = -1;
  #rows: Row[] = [];
  #year!: Mover;
  #movers: Mover[] = [];
  #stage!: HTMLElement;
  #fly!: HTMLElement;
  #pages = {} as Record<View, HTMLElement>;
  #post = {} as Record<Kind, HTMLElement>;
  #o: Record<View, Spring> = { list: new Spring(1), post: new Spring(0) };
  #back!: HTMLElement;
  #quick: HTMLElement | null = null;
  #say: HTMLElement | null = null;
  #rate = 1;
  #trace = new Trace();
  /** 自己放：开着没有、舞台在不在屏幕里、下一程的计时器、放的是不是「打开第 5 帧就返回」。 */
  #auto = false;
  #seen = false;
  #timer = 0;
  #turn = false;
  /** 读者正按着舞台里的行或「文章」（还没松手）：这时不起下一程。 */
  #hold = false;
  #autoBtn: HTMLElement | null = null;
  #io: IntersectionObserver | null = null;
  #time = 0;
  #pending = -1;
  #leg: Leg | null = null;
  #tick: Tick = (dt) => this.#frame(dt);

  protected start(): void {
    this.#round = Math.min(Math.max(Number(this.dataset.round) || 0, 0), ROUNDS.length - 1);
    this.#stage = this.querySelector<HTMLElement>("[data-stage]")!;
    this.#fly = this.querySelector<HTMLElement>("[data-fly]")!;
    this.#trace.attach(this.querySelector<HTMLCanvasElement>("[data-canvas]")!);
    this.#back = this.querySelector<HTMLElement>("[data-back]")!;
    this.#quick = this.querySelector<HTMLElement>("[data-quick]");
    this.#say = this.querySelector<HTMLElement>("[data-say]");
    for (const v of VIEWS) this.#pages[v] = this.querySelector<HTMLElement>(`[data-page="${v}"]`)!;
    for (const k of KINDS) this.#post[k] = this.querySelector<HTMLElement>(`[data-home="post:${k}"]`)!;

    const mover = (el: HTMLElement, kind: Kind): Mover => {
      const m: Mover = {
        el,
        kind,
        homes: { list: el.parentElement!, post: this.#post[kind] },
        at: "list",
        flying: false,
        x: new Spring(0),
        y: new Spring(0),
        s: new Spring(0),
        tx: 0,
        ty: 0,
        ts: 0,
        w: 0,
        h: 0,
        cx: 0,
        cy: 0,
        lag: false,
        pace: 1,
        aimK: 1,
        sx: 0,
        sy: 0,
        moved: -1,
        still: -1,
        turned: false,
        d0: 0,
        far: 0,
        color: "",
      };
      this.#movers.push(m);
      return m;
    };
    this.#year = mover(this.querySelector<HTMLElement>('[data-part="year"]')!, "year");
    this.#rows = [...this.querySelectorAll<HTMLElement>("[data-row]")].map((button) => ({
      button,
      title: mover(button.querySelector<HTMLElement>('[data-part="title"]')!, "title"),
      md: mover(button.querySelector<HTMLElement>('[data-part="md"]')!, "md"),
    }));

    // 行和「文章」在静态输出里是 disabled（没有 JS 时不假装能点），这里才变成能按的样子。
    for (const el of [...this.#rows.map((r) => r.button), this.#back]) {
      el.removeAttribute("disabled");
      el.dataset.press = "";
    }
    for (const el of this.querySelectorAll<HTMLElement>("[data-press]")) pressable(el);
    // 读者自己点：接手，自动播放停下。
    this.#rows.forEach((r, i) =>
      this.listen(r.button, "click", (e) => {
        this.#takeOver();
        this.#go("post", i, e.detail === 0);
      }),
    );
    this.listen(this.#back, "click", (e) => {
      this.#takeOver();
      this.#go("list", this.#row, e.detail === 0);
    });
    // 读者正要操作：按下去还没松手时先不起下一程（松手的那次 click 才算接手；手指拿去滚页面、在外面松手就接着放）；
    // 用键盘把焦点移到行或「文章」上就算接手，自动播放不在读者正操作的东西底下换页、挪焦点。
    const target = (e: Event): boolean => !!(e.target as Element | null)?.closest?.("[data-row], [data-back]");
    this.listen(this.#stage, "pointerdown", (e) => {
      if (!this.#auto || !target(e)) return;
      this.#hold = true;
      clearTimeout(this.#timer);
      const free = (): void => {
        offUp();
        offCancel();
        // click 和 pointerup 在同一个任务里：等它先跑（点到了就已经接手），没点到再接着放。
        setTimeout(() => {
          this.#hold = false;
          if (this.#auto && !this.#busy()) this.#later(this.#view === "post" ? PLAY.open : PLAY.list);
        });
      };
      const up = (): void => free();
      // 挂在 window 上：手指可能在舞台外面松开。按着的时候离开了页面，也跟着舞台一起解绑。
      const offUp = this.listen(window, "pointerup", up);
      const offCancel = this.listen(window, "pointercancel", free);
    });
    this.listen(this.#stage, "focusin", (e) => {
      if (target(e) && (e.target as Element).matches(":focus-visible")) this.#takeOver();
    });
    for (const b of this.querySelectorAll<HTMLElement>("[data-r]")) {
      this.listen(b, "click", () => this.#pick(Number(b.dataset.r)));
    }
    const slow = this.querySelector<HTMLElement>("[data-slow]");
    if (slow) {
      const set = (on: boolean): void => {
        slow.setAttribute("aria-pressed", String(on));
        this.#rate = on ? 1 / SLOW : 1;
        this.style.setProperty("--k", String(on ? SLOW : 1));
      };
      set(slow.getAttribute("aria-pressed") === "true");
      this.listen(slow, "click", () => set(slow.getAttribute("aria-pressed") !== "true"));
    }
    const trace = this.querySelector<HTMLElement>("[data-trace]");
    if (trace) {
      this.#trace.on = trace.getAttribute("aria-pressed") === "true";
      this.listen(trace, "click", () => {
        this.#trace.on = trace.getAttribute("aria-pressed") !== "true";
        trace.setAttribute("aria-pressed", String(this.#trace.on));
        if (!this.#trace.on) this.#trace.wipe();
      });
    }
    if (this.#quick) {
      const q = this.#quick;
      this.listen(q, "click", () => {
        if (q.getAttribute("aria-disabled") === "true") return;
        this.#takeOver();
        this.#go("post", 0, false);
        this.#pending = this.#time + QUICK / FPS;
        run(this.#tick);
      });
    }

    this.observeSize(this.#stage, () => {
      this.#trace.fit(this.#stage);
      this.#remeasure();
    });
    this.#apply();
    this.#reset();

    // 自己放：一半进了屏幕才开始，出了屏幕就不再起下一程（正在走的这一程走完）。
    this.#turn = this.dataset.play === "turn";
    this.#autoBtn = this.querySelector<HTMLElement>("[data-auto]");
    const auto = this.#autoBtn;
    if (auto) {
      this.#setAuto(auto.getAttribute("aria-pressed") === "true" && !matchMedia("(prefers-reduced-motion: reduce)").matches);
      this.listen(auto, "click", () => this.#setAuto(!this.#auto));
    }
    // 「进了屏幕」按露出来至少一半算：isIntersecting 只管有没有重叠，露一条边也算，所以看比例。只在进出变了的时候动计时器，
    // 来回轻轻滚动时不打乱节奏。
    this.#io = new IntersectionObserver(
      ([e]) => {
        const seen = e.isIntersecting && e.intersectionRatio >= 0.5;
        if (seen === this.#seen) return;
        this.#seen = seen;
        if (seen && !this.#busy()) this.#later(PLAY.first);
        else if (!seen) clearTimeout(this.#timer);
      },
      { threshold: [0, 0.5] },
    );
    this.#io.observe(this.#stage);
  }

  protected stop(): void {
    stop(this.#tick);
    clearTimeout(this.#timer);
    this.#io?.disconnect();
    this.#io = null;
    this.#seen = false;
    // 按着的时候离开了页面：松手的监听已经跟着解绑，等不到松手，在这里放开，换回来时照常自己放。
    this.#hold = false;
    this.#reset();
  }

  #setAuto(on: boolean): void {
    this.#auto = on;
    this.#autoBtn?.setAttribute("aria-pressed", String(on));
    // 自己放的时候量到的数每两三秒换一次，读屏不跟着念；读者接手以后，他点一下、量出一个数，才念。
    this.#say?.setAttribute("aria-live", on ? "off" : "polite");
    if (on && !this.#busy() && this.#pending < 0) this.#later(300);
    else if (!on) clearTimeout(this.#timer);
  }

  /** 读者自己点了：自动播放停下，从此刻起归读者。自己放时排好的「第 5 帧就返回」也作废，不替读者把文章页关掉。 */
  #takeOver(): void {
    if (!this.#auto) return;
    this.#setAuto(false);
    this.#pending = -1;
  }

  /** 过 `ms` 毫秒放下一程（只在开着、舞台在屏幕里时）。 */
  #later(ms: number): void {
    clearTimeout(this.#timer);
    if (!this.#auto || !this.#seen || this.#hold) return;
    this.#timer = window.setTimeout(() => this.#next(), ms);
  }

  /** 自己放的下一程：在列表上就打开第一行（turn：第 5 帧就返回），在文章页上就回列表。 */
  #next(): void {
    if (!this.#auto || !this.#seen || this.#hold || this.#busy() || this.#pending >= 0) return;
    const to: View = this.#view === "list" ? "post" : "list";
    const R = this.#R();
    this.#go(to, to === "post" ? 0 : this.#row, false);
    if (R.fade) {
      // 第 0 轮是 CSS 过渡，没有弹簧告诉它什么时候停：按过渡的时长算。
      this.#later(FADE / this.#rate + (to === "post" ? PLAY.open : PLAY.list));
    } else if (to === "post" && this.#turn) {
      this.#pending = this.#time + QUICK / FPS;
      run(this.#tick);
    }
  }

  #R(): Round {
    return ROUNDS[this.#round];
  }

  /** 这一轮的版式：整页淡出淡入、日期在标题上面还是下面（CSS 看这两个标记）。 */
  #apply(): void {
    const R = this.#R();
    this.toggleAttribute("data-fade", R.fade);
    this.toggleAttribute("data-above", R.above);
    for (const b of this.querySelectorAll<HTMLElement>("[data-r]")) {
      b.setAttribute("aria-pressed", String(Number(b.dataset.r) === this.#round));
    }
  }

  /** 切到上一轮 / 这一轮：舞台回到列表，静止，换做法。 */
  #pick(r: number): void {
    if (r === this.#round) return;
    this.#reset();
    this.#round = r;
    this.#apply();
    this.#later(PLAY.first);
  }

  /** 回到起点：所有东西放回列表里的位置，文章页藏起来，什么都不动。 */
  #reset(): void {
    stop(this.#tick);
    this.#pending = -1;
    this.#leg = null;
    for (const m of this.#movers) {
      ground(m.el);
      m.homes.list.append(m.el);
      Object.assign(m, { at: "list", flying: false, pace: 1, aimK: 1, hand: undefined });
    }
    for (const h of this.querySelectorAll<HTMLElement>("[data-home]")) {
      unlock(h);
      h.querySelector(".copy")?.remove();
    }
    this.#view = "list";
    this.#row = -1;
    for (const v of VIEWS) {
      const p = this.#pages[v];
      p.toggleAttribute("data-on", v === "list");
      p.inert = v !== "list";
      p.style.removeProperty("opacity");
      this.#o[v].hold(v === "list" ? 1 : 0);
    }
    this.#back.setAttribute("aria-current", "page");
    this.#trace.wipe();
    this.#tell("");
    this.#idle();
  }

  /** 文章页上不飞的那几样：这一轮里它们是文章页自己的另一份文字，随文章页淡入淡出。 */
  #fill(R: Round, row: Row): void {
    const of: Record<Kind, HTMLElement> = { year: this.#year.el, md: row.md.el, title: row.title.el };
    for (const k of KINDS) {
      const home = this.#post[k];
      home.querySelector(".copy")?.remove();
      if (R.fade || (k === "year" && !R.year)) home.append(copyOf(of[k]));
    }
  }

  #busy(): boolean {
    return this.#movers.some((m) => m.flying);
  }

  /** 「打开，第 5 帧就返回」只在列表上、什么都没在动的时候能用；别的时候按下去轻摇一下（press.ts）。 */
  #idle(): void {
    this.#quick?.setAttribute("aria-disabled", String(this.#view !== "list" || this.#busy() || this.#pending >= 0));
  }

  #go(to: View, row: number, keyboard: boolean): void {
    if (to === this.#view || row < 0) return;
    const R = this.#R();
    const from = this.#view;
    const focused = this.#pages[from].contains(document.activeElement);
    const fresh = !this.#busy();
    this.#view = to;
    this.#row = row;
    const r = this.#rows[row];
    this.#fill(R, r);
    for (const v of VIEWS) {
      const p = this.#pages[v];
      p.toggleAttribute("data-on", v === to);
      p.inert = v !== to;
    }
    if (to === "list") this.#back.setAttribute("aria-current", "page");
    else this.#back.removeAttribute("aria-current");
    // 焦点跟着读者走；自己放的时候不挪（读者没在操作它）。
    if (!this.#auto && (focused || keyboard)) (to === "post" ? this.#back : r.button).focus({ preventScroll: true });

    if (R.fade) {
      // 第 0 轮：整页的透明度交给 CSS 过渡（固定时长），什么都不飞。
      this.#idle();
      return;
    }
    // 两页的透明度：出手交接（离开的那一页原地淡掉，要去的那一页从此刻的透明度接着变）。上面换了 data-on，
    // CSS 会直接给出终点的透明度，这里马上写回此刻的值，等不到下一帧就会闪一下。
    for (const v of VIEWS) {
      this.#o[v].launch(v === to ? 1 : 0, ROUTE.leave * boost());
      this.#pages[v].style.opacity = String(Math.min(Math.max(this.#o[v].x, 0), 1));
    }

    const parts =
      to === "post" ? [r.title, r.md, ...(R.year ? [this.#year] : [])] : this.#movers.filter((m) => m.at === "post");
    const resting = new Set(parts.filter((m) => !m.flying));
    this.#place(parts, to);

    const fr = freqOf(R);
    for (const m of parts) {
      m.lag = R.lag && (to === "post" ? m.kind === "title" : m.kind !== "title");
      m.hand = undefined;
      if (resting.has(m)) {
        m.pace = m.aimK = 1;
        if (R.launch) {
          m.x.launch(m.tx, fr);
          m.y.launch(m.ty, fr);
          m.s.launch(m.ts, fr);
        }
      } else if (R.fly) {
        // 第 9 轮半路被接手：位置和速度接着；横、竖、字号三根各看新目标，掉头的立刻刹，同向的各级接着走（见 handOver）。
        // 加速度按它一直在用的频率读（这一程的倍数还没重新定）。
        const w = 2 * Math.PI * fr * m.pace;
        m.hand = { x: handOver(m.x, m.tx, m.x.accel(w)), y: handOver(m.y, m.ty, m.y.accel(w)), s: handOver(m.s, m.ts, m.s.accel(w)) };
      } else if (R.grab) {
        // 第 8 轮半路被接手：位置和速度接着，瞄准点从此刻出发（不留「还想往原处去」的那股劲）。
        m.x.release(m.x.v);
        m.y.release(m.y.v);
        m.s.release(m.s.v);
      }
      // 早几轮半路被接手：瞄准点、频率倍数原样留着（那几轮的毛病：刹不住，年份和月日各走各的）。
    }
    if (R.arrive) this.#align(parts.filter((m) => m.kind !== "title"), resting, R, fr);
    // 频率倍数都定下来了：同向接着走的那几根按最后的倍数摆瞄准点，接手那一刻的加速度接得上。
    for (const m of parts) {
      const h = m.hand;
      m.hand = undefined;
      if (!h) continue;
      const frm = fr * m.pace;
      aimAt(m.x, h.x, m.tx, frm);
      aimAt(m.y, h.y, m.ty, frm);
      aimAt(m.s, h.s, m.ts, frm);
    }

    // 量这一程。
    for (const m of parts) {
      m.sx = m.x.x;
      m.sy = m.y.x;
      m.moved = resting.has(m) ? -1 : 0;
      m.still = -1;
      m.turned = !resting.has(m);
      m.d0 = m.far = Math.hypot(m.tx - m.x.x, m.ty - m.y.x);
      m.color = getComputedStyle(m.el).color;
    }
    this.#leg = { to, t0: this.#time, parts, turn: resting.size < parts.length };
    // 新起一程才重新计时；半路掉头时记点的时刻接着走（上一帧已经记到此刻附近，拨回来会在掉头处多记一个点，
    // 那一截看着像多减了一下速）。正中按刚量过的盒子重算（#measure 换了宽高和终点字号）。
    if (fresh) this.#trace.restart(this.#time);
    for (const m of parts) [m.cx, m.cy] = center(m);
    // 上一程量到的那句不清掉（清掉的话下面的正文会往上缩），先淡下去，这一程量完再换。
    this.#say?.toggleAttribute("data-stale", !!this.#say.textContent);
    this.#idle();
    run(this.#tick);
  }

  /**
   * 一个整体（年份和月日）对齐。都从静止起步：路最长的不变，路短的调频率对齐「看着停住」（arrive），
   * 再调瞄准点对齐「看着动起来」（depart）。有部分半路被接手：grab 那一轮按此刻往下推，最晚停住的不变，
   * 别的放慢去等它；早几轮不管（各走各的）。和 src/motion/morph/swap.ts 一样。
   */
  #align(ms: Mover[], resting: Set<Mover>, R: Round, fr: number): void {
    if (ms.length < 2) return;
    // 一个整体的各部分慢不慢半拍是一样的，瞄准点按这一程的取。
    const aim = aimOf(R, ms[0].lag);
    const left = (m: Mover): number => Math.hypot(m.tx - m.x.x, m.ty - m.y.x);
    if (ms.some((m) => !resting.has(m))) {
      if (!R.grab) return;
      for (const m of ms) m.pace = m.aimK = 1;
      const own = ms.map((m) => (resting.has(m) ? settleTime(left(m), fr, aim, ROUTE.still) : stopOf(m, fr, aim, ROUTE.still)));
      const end = Math.max(...own);
      ms.forEach((m, i) => {
        if (own[i] >= end - SUB) return;
        m.pace = resting.has(m) ? paceTo(left(m), end, ROUTE.still, fr, aim, 1) : slowTo(m, end, fr, aim, ROUTE.still, ROUTE.slack);
      });
      return;
    }
    const far = ms.map(left);
    const most = Math.max(...far);
    ms.forEach((m, i) => {
      if (R.depart) {
        [m.pace, m.aimK] = matchPart(far[i], most, ROUTE.still, fr, aim, ROUTE.sharp / boost());
      } else {
        m.pace = far[i] >= most ? 1 : paceTo(far[i], settleTime(most, fr, aim, ROUTE.still), ROUTE.still, fr, aim, 1);
        m.aimK = 1;
      }
    });
  }

  /**
   * 把这几样东西交给飞行层：停着的先在原处量出发点、锁住它离开的位置；再一起放进要去的位置量终点、锁住；
   * 最后拿到飞行层，画在此刻的位置。全在同一个任务里做完，中间不会画出来。
   */
  #place(parts: Mover[], to: View): void {
    const o = this.#stage.getBoundingClientRect();
    for (const m of parts) {
      if (m.flying) continue;
      const r = m.el.getBoundingClientRect();
      m.x.hold(r.left - o.left);
      m.y.hold(r.top - o.top);
      m.s.hold(parseFloat(getComputedStyle(m.el).fontSize));
      lock(m.el.parentElement!);
    }
    this.#measure(parts, to);
    for (const m of parts) {
      m.at = to;
      m.flying = true;
      this.#fly.append(m.el);
      this.#paint(m);
    }
  }

  /** 量终点：放进要去的位置（先解锁），按那一页的样式排好，记下左上角和字号，锁住那个位置，再拿回飞行层。 */
  #measure(parts: Mover[], to: View): void {
    const o = this.#stage.getBoundingClientRect();
    for (const m of parts) {
      const home = m.homes[to];
      unlock(home);
      ground(m.el);
      home.append(m.el);
    }
    for (const m of parts) {
      const r = m.el.getBoundingClientRect();
      m.tx = r.left - o.left;
      m.ty = r.top - o.top;
      m.ts = parseFloat(getComputedStyle(m.el).fontSize);
      m.w = r.width;
      m.h = r.height;
    }
    for (const m of parts) lock(m.homes[to]);
    for (const m of parts) {
      if (!m.flying) continue;
      this.#fly.append(m.el);
      this.#paint(m);
    }
  }

  /** 舞台宽度变了（改窗口、转屏）：正在飞的重新量终点，弹簧只换目标。 */
  #remeasure(): void {
    const flying = this.#movers.filter((m) => m.flying);
    if (!flying.length) return;
    for (const v of VIEWS) {
      const ms = flying.filter((m) => m.at === v);
      if (!ms.length) continue;
      this.#measure(ms, v);
      // 盒子的宽高换了，正中会跳一截：从新的正中接着记，不在旧的和新的之间插出一串像真走过的点。
      for (const m of ms) [m.cx, m.cy] = center(m);
    }
  }

  #paint(m: Mover): void {
    m.el.style.translate = `${m.x.x}px ${m.y.x}px`;
    m.el.style.fontSize = `${m.s.x}px`;
  }

  /** 落定：放进要去的那一页的位置（解锁），按那一页的样式排，和飞行层里最后一帧画的一样。 */
  #land(m: Mover): void {
    const home = m.homes[m.at];
    unlock(home);
    ground(m.el);
    home.append(m.el);
    m.flying = false;
    m.x.hold(m.tx);
    m.y.hold(m.ty);
    m.s.hold(m.ts);
  }

  #frame(real: number): boolean {
    const dt = real * this.#rate;
    this.#time += dt;
    const R = this.#R();
    const fr = freqOf(R);
    let pages = false;
    if (!R.fade) {
      for (const v of VIEWS) {
        const o = this.#o[v];
        const goal = v === this.#view ? 1 : 0;
        o.step(goal, ROUTE.leave * boost(), dt, { aim: 0 });
        const p = this.#pages[v];
        if (o.settled(goal, 0.002)) {
          o.hold(goal);
          p.style.removeProperty("opacity");
        } else {
          p.style.opacity = String(Math.min(Math.max(o.x, 0), 1));
          pages = true;
        }
      }
    }
    for (const m of this.#movers) {
      if (!m.flying) continue;
      const aim = aimOf(R, m.lag, m.aimK);
      const frm = fr * m.pace;
      m.x.step(m.tx, frm, dt, aim);
      m.y.step(m.ty, frm, dt, aim);
      m.s.step(m.ts, frm, dt, aim);
      this.#watch(m);
      if (m.x.settled(m.tx, 0.05) && m.y.settled(m.ty, 0.05) && m.s.settled(m.ts, 0.01)) this.#land(m);
      else this.#paint(m);
    }
    this.#trace.sample(this.#time, this.#movers);
    if (this.#pending >= 0 && this.#time >= this.#pending) {
      this.#pending = -1;
      this.#go("list", this.#row, false);
    }
    const busy = this.#busy();
    if (!busy) this.#report();
    this.#idle();
    return busy || pages || this.#pending >= 0;
  }

  /** 这一程里：什么时候动了超过 1 像素、什么时候只剩不到 1 像素；掉头的那几样最远离终点多远。 */
  #watch(m: Mover): void {
    const leg = this.#leg;
    if (!leg || !leg.parts.includes(m)) return;
    const t = this.#time - leg.t0;
    if (m.moved < 0 && Math.hypot(m.x.x - m.sx, m.y.x - m.sy) > ROUTE.still) m.moved = t;
    const left = Math.hypot(m.tx - m.x.x, m.ty - m.y.x);
    if (m.still < 0 && left < ROUTE.still) m.still = t;
    if (m.turned) m.far = Math.max(m.far, left);
  }

  /** 停下以后把这一程量到的写在舞台下面（只有标了 data-measure 的舞台写）。 */
  #report(): void {
    const leg = this.#leg;
    this.#leg = null;
    if (!leg) return;
    // 这一程停下了：自己放的话，停一会儿再放下一程。
    this.#later(leg.to === "post" ? PLAY.open : PLAY.list);
    if (!this.#say) return;
    this.#tell(sentence(leg));
  }

  #tell(text: string): void {
    if (!this.#say) return;
    this.#say.textContent = text;
    this.#say.removeAttribute("data-stale");
  }
}

defineElement("date-stage", DateStage);
