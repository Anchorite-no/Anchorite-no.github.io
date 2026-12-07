// 写评论的那一块。小条里、浮层里、文末、回复都用它。
//
// 收着：一条安静的输入条（一行高的淡底，里面是淡的占位字）。点一下就地展开：框的高度是一根弹簧，往下长到能写好几行；
// 下面那一行（左边工具栏、右边「发送」）被框的下沿卷出来，工具一个接一个淡出来——按框展开到了几成算，不按时间：
// 半路点到别处，从此刻缩回去，工具跟着一个接一个退回去（第 2、4 条）。空着、焦点离开了：同一条路收回一行；
// 写了字不收（字不丢）。
//
// 编辑器是所见即所得的 Markdown（editor.ts，像 Typora）：打 **加粗** 就是加粗，$x^2$ 就是公式。第一次展开时才加载。
// 工具栏：加粗、斜体、行内代码、链接、引用、无序列表、有序列表、代码块、公式。链接和公式要一段字：工具栏那一行就地
// 换成一个输入框，回车用上，Esc 回去。
//
// 「发送」永远写「发送」：没登录时点它先弹登录（小窗口），登好了接着发。空着点它：按钮轻摇一下、焦点回到输入框，
// 不写字（第 8 条：不加说明的小字；第 6 条：不能用的东西也回应）。发送按钮长得和句尾的气泡一样：在小条里发出去，
// 这个按钮本身就变成那一句的气泡飞过去（bar.ts、marks.ts）。
// 没发出去：框里一行人话说为什么，「发送」还在原地，再点就是重试，写的字都在（第 7 条）。

import { boost, feel } from "../../motion/feel.ts";
import { run } from "../../motion/loop.ts";
import { pressable } from "../../motion/press.ts";
import { Spring } from "../../motion/spring.ts";
import { ApiError } from "./api.ts";
import { bubble, h, toolIcon } from "./dom.ts";
import type { MdEditor, Tool } from "./editor.ts";

export interface Composer {
  el: HTMLElement;
  send: HTMLButtonElement;
  /** 展开、把光标放进去。 */
  focus(): void;
  clear(): void;
  /** 现在写着的（Markdown）：没发出去就关掉时记着。 */
  value(): string;
}

export interface ComposeOptions {
  placeholder: string;
  /** 发出去：成功 resolve；失败 reject（ApiError 的 message 是给读者看的话）。cancel 不算错，回到原样。 */
  onSend(markdown: string, html: string, send: HTMLButtonElement): Promise<void>;
  /** 框变高变矮了（外面的小条要跟着）。 */
  onResize?(): void;
  /** 一开始就有的字（Markdown）。 */
  text?: string;
  /** 一开始就展开（小条里点了「评论」、点了「回复」）；这种由外面收，焦点离开时自己不收。 */
  open?: boolean;
}

const TOOLS: [Tool, string][] = [
  ["bold", "加粗"],
  ["italic", "斜体"],
  ["code", "行内代码"],
  ["link", "链接"],
  ["quote", "引用"],
  ["bullet", "无序列表"],
  ["ordered", "有序列表"],
  ["codeBlock", "代码块"],
  ["math", "公式"],
];

/** 编辑器的代码只加载一次，大家共用。 */
let loading: Promise<typeof import("./editor.ts")> | null = null;
const loadEditor = () => (loading ??= import("./editor.ts"));

export function makeComposer(o: ComposeOptions): Composer {
  const stub = h("div", { class: "cm-md cm-editor cm-stub", tabindex: 0, role: "textbox", "aria-label": o.placeholder }, [h("p", { "data-placeholder": o.placeholder, class: "is-editor-empty" })]);
  const edit = h("div", { class: "cm-edit" }, [stub]);
  const err = h("p", { class: "cm-error", role: "status", "aria-live": "polite" });

  const tools = TOOLS.map(([name, label]) => {
    const b = h("button", { type: "button", class: "cm-tool", "data-press": true, "aria-label": label, title: label, "aria-pressed": "false", "data-tool": name }, [toolIcon(name)]);
    pressable(b);
    return b;
  });
  const field = h("input", { class: "cm-field", type: "text", "aria-label": "" });
  const fieldRow = h("div", { class: "cm-field-row" }, [field]);
  const toolRow = h("div", { class: "cm-tools", role: "toolbar", "aria-label": "格式" }, tools);
  const send = h("button", { type: "button", class: "cm-send", "data-press": true, "aria-disabled": "true" }, [bubble(), h("span", { class: "cm-send-label" }, ["发送"])]);
  const foot = h("div", { class: "cm-foot" }, [h("div", { class: "cm-foot-left" }, [toolRow, fieldRow]), send]);
  const box = h("div", { class: "cm-box" }, [edit, err, foot]);
  const el = h("div", { class: "cm-compose" }, [box]);

  let ed: MdEditor | null = null;
  let open = false;
  let busy = false;
  /** 框的高度：开收时是弹簧，开好以后跟着内容（打字时直接长，不等弹簧）。 */
  const H = new Spring(0);
  let animating = false;
  let closedH = 0;

  const isEmpty = () => (ed ? ed.empty() : !(o.text ?? "").trim());
  const paintSend = () => {
    send.setAttribute("aria-disabled", String(isEmpty()));
    send.toggleAttribute("aria-busy", busy);
  };
  const paintTools = () => {
    for (const b of tools) b.setAttribute("aria-pressed", String(!!ed && ed.active(b.dataset.tool as Tool)));
  };

  /** 工具栏这一行展开到几成：按框开到了几成，一个接一个出来。 */
  const paintProgress = (k: number) => {
    const n = tools.length + 1;
    [...tools, send].forEach((b, i) => {
      const t = Math.min(Math.max((k - 0.35 - (i / n) * 0.4) / 0.25, 0), 1);
      b.style.opacity = t.toFixed(3);
      b.style.translate = `0 ${((1 - t) * 4).toFixed(2)}px`;
    });
  };

  const openHeight = () => {
    const prev = box.style.height;
    box.style.height = "auto";
    const hh = box.getBoundingClientRect().height;
    box.style.height = prev;
    return hh;
  };

  const tick = (dt: number): boolean => {
    const f = feel();
    const to = open ? openHeight() : closedH;
    H.step(to, f.move * boost(), dt, { aim: f.aim / boost() });
    const span = Math.max(openHeight() - closedH, 1);
    paintProgress(open ? (H.x - closedH) / span : (H.x - closedH) / span);
    if (H.settled(to, 0.3)) {
      animating = false;
      H.hold(to);
      if (open) box.style.removeProperty("height");
      else {
        box.style.height = `${closedH}px`;
        el.removeAttribute("data-open");
        delete el.dataset.closing;
      }
      paintProgress(open ? 1 : 0);
      o.onResize?.();
      return false;
    }
    box.style.height = `${Math.max(H.x, 0).toFixed(2)}px`;
    o.onResize?.();
    return true;
  };

  const animate = () => {
    if (!animating) {
      // 从此刻的高度起步（开好以后高度是 auto，先量出来）。
      H.hold(box.getBoundingClientRect().height);
      animating = true;
    } else H.release(H.v);
    run(tick);
  };

  const mount = async () => {
    if (ed) return ed;
    const { makeEditor } = await loadEditor();
    if (ed) return ed;
    const holder = h("div", {});
    ed = makeEditor(holder, {
      text: o.text ?? "",
      placeholder: o.placeholder,
      onChange: () => {
        paintSend();
        paintTools();
        if (err.textContent && !busy) {
          err.textContent = "";
          o.onResize?.();
        }
      },
      onSubmit: () => go(),
      onEditMath: (latex, replace) => ask("math", latex, replace),
    });
    edit.replaceChildren(...holder.childNodes);
    paintSend();
    return ed;
  };

  const setOpen = (v: boolean) => {
    if (open === v) return;
    open = v;
    if (v) {
      el.setAttribute("data-open", "");
      delete el.dataset.closing;
    } else el.dataset.closing = "";
    animate();
  };

  const focus = async () => {
    setOpen(true);
    const e = await mount();
    e.focus();
  };

  // 收着时点哪儿都是展开、光标进去。
  stub.addEventListener("focus", () => focus());
  box.addEventListener("pointerdown", (e) => {
    if (!open && !(e.target instanceof Element && e.target.closest("button"))) {
      e.preventDefault();
      focus();
    }
  });
  // 手靠近就先把编辑器的代码拿过来（第一次展开时不用等）。
  el.addEventListener("pointerenter", () => void loadEditor(), { once: true });

  // 空着、焦点离开了整个框：收回一行（外面管开收的不收）。
  el.addEventListener("focusout", (e) => {
    if (o.open || busy) return;
    if (e.relatedTarget instanceof Node && el.contains(e.relatedTarget)) return;
    requestAnimationFrame(() => {
      if (!el.contains(document.activeElement) && isEmpty() && !fieldRow.classList.contains("on")) setOpen(false);
    });
  });

  // ---- 工具栏 ----

  /** 链接、公式：工具栏那一行换成一个输入框，回车用上，Esc 回去。 */
  let asking: ((text: string) => void) | null = null;
  const ask = (tool: "link" | "math", value: string, done: (text: string) => void) => {
    asking = done;
    field.value = value;
    field.placeholder = tool === "link" ? "https://" : "LaTeX";
    field.setAttribute("aria-label", tool === "link" ? "链接地址" : "公式");
    fieldRow.classList.add("on");
    toolRow.classList.add("off");
    field.focus();
    field.select();
  };
  const unask = (apply: boolean) => {
    const done = asking;
    asking = null;
    fieldRow.classList.remove("on");
    toolRow.classList.remove("off");
    if (apply && done) done(field.value);
    else ed?.focus();
  };
  field.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      unask(true);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      unask(false);
    }
  });
  field.addEventListener("blur", () => {
    if (asking) unask(false);
  });

  toolRow.addEventListener("mousedown", (e) => e.preventDefault());
  toolRow.addEventListener("click", async (e) => {
    const b = e.target instanceof Element ? e.target.closest<HTMLButtonElement>(".cm-tool") : null;
    if (!b) return;
    const e2 = await mount();
    const tool = b.dataset.tool as Tool;
    if (tool === "link") ask("link", "", (t) => e2.run("link", t));
    else if (tool === "math") ask("math", e2.selected(), (t) => e2.run("math", t));
    else e2.run(tool);
    paintTools();
  });

  // ---- 发送 ----

  const go = async () => {
    if (busy) return;
    const e = await mount();
    if (e.empty()) return;
    busy = true;
    err.textContent = "";
    paintSend();
    try {
      await o.onSend(e.markdown(), e.html(), send);
    } catch (x) {
      if (!(x instanceof ApiError && x.kind === "cancel")) {
        err.textContent = x instanceof ApiError ? `没发出去：${x.message}。` : "没发出去。";
        o.onResize?.();
      }
    } finally {
      busy = false;
      paintSend();
    }
  };
  // 空着点「发送」：press.ts 让它轻摇（aria-disabled），这里把焦点放回输入框。要在 pressable 之前挂上，它会拦下后面的。
  send.addEventListener(
    "click",
    () => {
      if (send.getAttribute("aria-disabled") === "true") void focus();
    },
    true,
  );
  pressable(send);
  send.addEventListener("click", () => void go());

  // ---- 一开始 ----

  queueMicrotask(() => {
    closedH = edit.getBoundingClientRect().height || 40;
    if (o.open || (o.text ?? "").trim()) {
      open = true;
      el.setAttribute("data-open", "");
      paintProgress(1);
      void mount();
    } else {
      box.style.height = `${closedH}px`;
      H.hold(closedH);
      paintProgress(0);
    }
  });
  paintSend();

  return {
    el,
    send,
    focus: () => void focus(),
    clear() {
      ed?.clear();
      err.textContent = "";
      paintSend();
    },
    value: () => (ed ? ed.markdown() : (o.text ?? "")),
  };
}
