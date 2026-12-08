// 链接、公式要一段字（地址、LaTeX）时的小输入框：从被点的那个工具按钮长出来，用完原路缩回去。

import { COMPOSE, moveAim, moveFreq } from "../../motion/feel.ts";
import { run } from "../../motion/loop.ts";
import { Spring } from "../../motion/spring.ts";
import { inputCaret, type Caret, type CaretRect } from "./caret.ts";
import { h } from "./dom.ts";
import type { MdEditor } from "./editor.ts";

const clamp01 = (x: number) => Math.min(Math.max(x, 0), 1);

/** 链接、公式要一段字：输入框里的占位字、读屏念的名字。 */
type AskTool = "link" | "math";
const ASK: Record<AskTool, { hint: string; label: string }> = {
  link: { hint: "https://", label: "链接地址" },
  math: { hint: "LaTeX", label: "公式" },
};

/** 写评论的框里，小输入框要用到的那几样。 */
export interface AskerHost {
  /** 工具按钮，按顺序（「发送」不在里面）。 */
  tools: HTMLElement[];
  toolRow: HTMLElement;
  /** 输入框放在这一层里。 */
  fieldRow: HTMLElement;
  /** 自己画的光标按焦点所在的输入框量：这里登记每个输入框怎么量。 */
  fieldAt: Map<Element, () => CaretRect | null>;
  cursor: Caret;
  /** 编辑器（还没加载好是 null）：收回去时焦点还给它。 */
  editor(): MdEditor | null;
  /** 工具那一行按此刻重画（输入框让出来的那一份跟着变）。 */
  paintRow(): void;
}

export function makeAskers(host: AskerHost) {
  const { tools, toolRow, fieldRow, fieldAt, cursor, paintRow } = host;

  /** 一个工具按钮在输入框那一层（fieldRow）里的左右边。 */
  const boxOf = (b: HTMLElement) => {
    const x = b.offsetLeft + toolRow.offsetLeft - toolRow.scrollLeft - fieldRow.offsetLeft;
    return { l: x, r: x + b.offsetWidth };
  };

  /**
   * 链接、公式要一段字：输入框从被点的那个按钮长出来（同一个东西不换人，因果看得见）。
   * - 一开始输入框的外形就是那个按钮的方块（位置、30 × 30、圆角），左右两条边各一根弹簧走到整行；开好以后交还给 CSS
   *   （整行，窗口变宽变窄跟着排版）。两条边同一个手感、同时起步，任何时刻都走到各自那段路的同样几成，是一个整体。
   * - 按钮的图标挪进输入框最左边当前缀（同一个节点；两边都是在 30 的方块里离左边、上边 7，挪过去画出来的位置不变），
   *   跟着左边沿走。按钮自己留在输入框底下：输入框一开始是透明的，按钮按下、悬停的底色从它底下透上来，白底、描边由
   *   CSS 过渡长出来（颜色是状态）——按钮就这样变成了输入框，不是一个消失、另一个出现。
   * - 别的工具：输入框的边沿朝它走过来，它跟着淡掉，边沿碰到它的图标时正好没了（被输入框盖住，不被边沿切开）。
   *   透明度只看边沿此刻走到哪，不另起一个过渡：收回去、半路掉头都按同一条路淡回来（来去同路）。
   * - 回车用上、Esc、点到别处：原路缩回那个按钮的方块，白底、描边褪掉，图标回到按钮里。半路掉头保留此刻的速度
   *   （随时可打断、速度不断）。收回去的路上手又点到它（手底下的是它，按钮在它底下），就是又要它：从此刻长回去。
   * - 位置按排版量（offsetLeft、offsetWidth）：小条从缩着长出来时框在缩放，屏幕上量的要除以缩放，排版的本来就是框
   *   自己的坐标；按下时按钮的 scale 也不算进去。
   * 链接、公式各一个：一个收回去的路上点了另一个，各走各的，不把正在收的那个换掉。
   */
  const makeAsker = (tool: AskTool) => {
    const index = tools.findIndex((b) => b.dataset.tool === tool);
    const btn = tools[index];
    const icon = btn.querySelector("svg") as SVGSVGElement;
    const input = h("input", { class: "cm-field-input", type: "text", tabindex: "-1", placeholder: ASK[tool].hint, "aria-label": ASK[tool].label });
    fieldAt.set(input, inputCaret(input));
    const shell = h("div", { class: "cm-field", "data-tool": tool }, [input]);
    fieldRow.append(shell);
    /** 左、右边沿（fieldRow 里的横坐标）。 */
    const L = new Spring(0);
    const R = new Spring(0);
    /** 看得见：开着，或者还在收回去的路上。 */
    let live = false;
    /** 开着（在问）。 */
    let on = false;
    let animating = false;
    let done: ((text: string) => void) | null = null;

    const full = () => ({ l: 0, r: fieldRow.clientWidth });

    /** 图标换个父亲（按钮 ↔ 输入框）：画出来的位置不变；颜色从此刻的接着过渡到新地方的（悬停的按钮是墨色、静着是淡的），不跳。 */
    const moveIcon = (into: HTMLElement) => {
      const c = getComputedStyle(icon).color;
      into.prepend(icon);
      icon.style.transition = "color var(--ms-calm) var(--ease-calm)";
      icon.style.color = c;
      void getComputedStyle(icon).color;
      icon.style.removeProperty("color");
      if (!icon.getAnimations().length) icon.style.removeProperty("transition");
    };
    // 过渡完就拿掉：留着的话，按钮悬停时字色的过渡会在图标上再抹一遍，慢半拍。
    for (const t of ["transitionend", "transitioncancel"]) icon.addEventListener(t, () => icon.style.removeProperty("transition"));

    const paint = () => {
      shell.style.left = `${L.x.toFixed(2)}px`;
      shell.style.width = `${Math.max(R.x - L.x, 0).toFixed(2)}px`;
    };

    const tick = (dt: number): boolean => {
      const to = on ? full() : boxOf(btn);
      const o = moveAim();
      L.step(to.l, moveFreq(), dt, o);
      R.step(to.r, moveFreq(), dt, o);
      const still = L.settled(to.l, 0.3) && R.settled(to.r, 0.3);
      if (still) {
        L.hold(to.l);
        R.hold(to.r);
      }
      paint();
      paintRow();
      // 输入框正在长、收：里面的光标跟着它这一帧的位置。
      cursor.update();
      if (!still) return true;
      if (on) {
        shell.style.removeProperty("left");
        shell.style.removeProperty("width");
        animating = false;
        return false;
      }
      // 缩回按钮的方块了：白底、描边还在褪（CSS 过渡）就等它褪完，再把图标还给按钮。
      if (shell.getAnimations().length) return true;
      animating = false;
      live = false;
      delete shell.dataset.live;
      moveIcon(btn);
      for (const p of ["left", "width", "opacity", "transform"]) shell.style.removeProperty(p);
      paintRow();
      return false;
    };

    /** 从此刻起步：正在走的保留速度、瞄准点从此刻出发（掉头）；停着的从它画着的地方 `from` 起步。 */
    const animate = (from: { l: number; r: number }) => {
      if (animating) {
        L.release(L.v);
        R.release(R.v);
      } else {
        L.hold(from.l);
        R.hold(from.r);
      }
      animating = true;
      paint();
      run(tick);
    };

    const self = {
      tool,
      index,
      live: () => live,
      on: () => on,
      /** 第 i 个工具（「发送」是最后一个）让给这个输入框之后还剩几成。 */
      fade(i: number): number {
        if (i === index || i >= tools.length) return 1;
        const me = boxOf(btn);
        const it = boxOf(tools[i]);
        const half = icon.clientWidth / 2;
        const mid = (it.l + it.r) / 2;
        if (i < index) {
          // 在左边：左边沿从按钮的左边出发，走到它图标的右边时它正好没了。
          const near = mid + half;
          return me.l > near ? clamp01((L.x - near) / (me.l - near)) : L.x > near ? 1 : 0;
        }
        const near = mid - half;
        return near > me.r ? clamp01((near - R.x) / (near - me.r)) : R.x < near ? 1 : 0;
      },
      /** 跟着按钮的那一份（框展开、收起时工具一个接一个出来、退回去）：输入框是这个按钮长出来的，和它一起。 */
      follow(t: number) {
        shell.style.opacity = t.toFixed(3);
        shell.style.transform = `translateY(${((1 - t) * COMPOSE.drop).toFixed(2)}px)`;
      },
      open(value: string, then: (text: string) => void) {
        done = then;
        input.value = value;
        if (!live) {
          live = true;
          shell.dataset.live = "";
          moveIcon(shell);
        }
        if (!on) {
          on = true;
          shell.dataset.on = "";
          input.tabIndex = 0;
          animate(boxOf(btn));
        }
        paintRow();
        // 焦点同一帧给到输入框，马上能打字。选区朝前（光标在开头）：输入框还窄的时候浏览器不用为了露出光标把字往左滚。
        input.focus({ preventScroll: true });
        input.setSelectionRange(0, value.length, "backward");
      },
      /** 收回去。refocus：按 Esc 时把焦点还给编辑器；点到别处（失焦）时不抢，读者点哪儿就是哪儿（不和浏览器抢）。 */
      close(apply: boolean, refocus: boolean) {
        if (!on) return;
        on = false;
        delete shell.dataset.on;
        input.tabIndex = -1;
        const then = done;
        done = null;
        animate(full());
        if (apply && then) then(input.value);
        else if (refocus) host.editor()?.focus(false);
        // 用上了却没做什么（空着按回车）：焦点别留在正在缩回去的输入框里，接着打的字会丢；还给编辑器。
        if (document.activeElement === input) host.editor()?.focus(false);
      },
    };

    input.addEventListener("keydown", (e) => {
      // 输入法正在拼字：回车是上屏、Esc 是取消拼写，交给输入法（不和浏览器抢）。
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Enter") {
        e.preventDefault();
        if (asking === self) unask(true, false);
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (asking === self) unask(false, true);
      }
    });
    input.addEventListener("blur", () => {
      if (asking === self) unask(false, false);
    });
    // 开着：点在图标、边上不让输入框失焦（一点就收了）。收回去的路上它不接指针（comments/compose-foot.css），手直接落在底下那个
    // 按钮上：按下的样子、拖出去取消、点了从此刻长回去，都是按钮原来那一套。
    shell.addEventListener("mousedown", (e) => {
      if (!on || e.target !== input) e.preventDefault();
    });
    return self;
  };

  const askers = (["link", "math"] as const).map(makeAsker);
  /** 正开着的那个输入框。 */
  let asking: ReturnType<typeof makeAsker> | null = null;
  const ask = (tool: AskTool, value: string, done: (text: string) => void) => {
    const a = askers.find((x) => x.tool === tool);
    if (!a) return;
    if (asking && asking !== a) unask(false, false);
    asking = a;
    toolRow.classList.add("off");
    a.open(value, done);
  };
  const unask = (apply: boolean, refocus: boolean) => {
    const a = asking;
    if (!a) return;
    asking = null;
    toolRow.classList.remove("off");
    a.close(apply, refocus);
  };

  return {
    /** 链接、公式各一个。 */
    list: askers,
    ask,
    /** 正开着的那个输入框。 */
    asking: () => asking,
  };
}
