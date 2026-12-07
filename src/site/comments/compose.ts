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
import { pressable, shake } from "../../motion/press.ts";
import { Spring } from "../../motion/spring.ts";
import { ApiError } from "./api.ts";
import { bubble, h, toolIcon } from "./dom.ts";
import { grow } from "./grow.ts";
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
/** 加载失败（断网、部署后旧的分包没了）就忘掉这次，下次再点重新拿。 */
const loadEditor = () =>
  (loading ??= import("./editor.ts").catch((e) => {
    loading = null;
    throw e;
  }));

/** 读者可能要写了（选了字出小条、评论区快到屏幕里了）：先把编辑器的代码拿过来，展开时不用等。 */
export function preloadEditor(): void {
  loadEditor().catch(() => {});
}

export function makeComposer(o: ComposeOptions): Composer {
  // 编辑器加载好之前的替身：那一段本身就能打字（纯文字），已经有的字（草稿）照样显示；加载好以后这些字交给编辑器，
  // 按 Markdown 解析。第一次展开、网慢的时候打的字不丢。能打字的是段落本身（不是外面的框）：删光了段落还在，
  // 占位字照样出来。
  const draft = h("p", { contenteditable: "plaintext-only", role: "textbox", "aria-label": o.placeholder, "aria-multiline": "true", "data-placeholder": o.placeholder }, [o.text ?? ""]);
  const stub = h("div", { class: "cm-md cm-editor cm-stub" }, [draft]);
  const stubText = () => draft.innerText.replaceAll(String.fromCharCode(160), " ");
  const paintStub = () => draft.classList.toggle("is-editor-empty", !stubText().trim());
  paintStub();
  const edit = h("div", { class: "cm-edit" }, [stub]);
  const err = h("p", { class: "cm-error", role: "status", "aria-live": "polite" });
  err.hidden = true;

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

  const isEmpty = () => (ed ? ed.empty() : !stubText().trim());

  /**
   * 框里那一行说为什么的话：出来时从 0 高长出来、去掉时收回去（框跟着它长、缩，不一下跳一行）；收到一半又要说，
   * 从此刻掉头长回来。只在内容真的变了时才去掉（光标挪一下不算，话还没读完）。
   */
  let errShown = false;
  const setErr = (msg: string) => {
    if (msg) {
      err.textContent = msg;
      if (!errShown) {
        errShown = true;
        grow(err, 1);
      }
    } else if (errShown) {
      errShown = false;
      grow(err, 0, () => {
        if (!errShown) err.textContent = "";
      });
    }
  };
  const paintSend = () => {
    send.setAttribute("aria-disabled", String(isEmpty()));
    send.toggleAttribute("aria-busy", busy);
  };
  const paintTools = () => {
    for (const b of tools) b.setAttribute("aria-pressed", String(!!ed && ed.active(b.dataset.tool as Tool)));
  };

  /**
   * 工具栏这一行展开到几成：按框开到了几成，一个接一个出来。位移写在 transform 上：translate 留给空着点发送时的
   * 轻摇（press.ts），两个不互相盖掉。透明度每帧由这里写，CSS 不另加过渡（不然「发送」会被抹慢半拍）。
   */
  const paintProgress = (k: number) => {
    const n = tools.length + 1;
    [...tools, send].forEach((b, i) => {
      const t = Math.min(Math.max((k - 0.35 - (i / n) * 0.4) / 0.25, 0), 1);
      b.style.opacity = t.toFixed(3);
      b.style.transform = `translateY(${((1 - t) * 4).toFixed(2)}px)`;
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
    // 替身里的字（草稿、加载时打的）交给编辑器，按 Markdown 解析。
    ed = makeEditor(holder, {
      text: stubText(),
      placeholder: o.placeholder,
      onChange: (content) => {
        paintTools();
        if (!content) return;
        paintSend();
        if (!busy) setErr("");
      },
      onSubmit: () => go(),
      onEditMath: (latex, replace) => ask("math", latex, replace),
    });
    const hadFocus = draft === document.activeElement;
    edit.replaceChildren(...holder.childNodes);
    paintSend();
    if (hadFocus) ed.focus();
    return ed;
  };

  /** 拿编辑器；没加载出来就在框里说，读者再点一下输入的地方就重新加载（第 7 条）。 */
  const tryMount = async (): Promise<MdEditor | null> => {
    try {
      return await mount();
    } catch {
      setErr("写评论的框没加载出来，网络好了再点一下。");
      return null;
    }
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
    // 编辑器还没好：光标先放进替身那一段的末尾，能打字；好了以后 mount 把焦点交过去。
    if (!ed && draft !== document.activeElement) {
      draft.focus({ preventScroll: true });
      getSelection()?.selectAllChildren(draft);
      getSelection()?.collapseToEnd();
    }
    const e = await tryMount();
    if (e && !el.contains(document.activeElement)) e.focus();
  };

  // 收着时点哪儿都是展开、光标进去。
  draft.addEventListener("focus", () => void focus());
  draft.addEventListener("input", () => {
    paintStub();
    paintSend();
    if (!busy) setErr("");
  });
  // 展开着、编辑器还没好：点框里哪儿都是再去拿一次编辑器（上次没加载出来，「再点一下」说的就是这一下）；
  // 点到段落下面的空白，光标也进去（和编辑器一样，框里哪儿都能点）。点在字上照常放光标。
  stub.addEventListener("pointerdown", (e) => {
    if (!open || ed) return;
    if (e.target === stub) e.preventDefault();
    void focus();
  });
  draft.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      void go();
    }
  });
  box.addEventListener("pointerdown", (e) => {
    if (!open && !(e.target instanceof Element && e.target.closest("button"))) {
      e.preventDefault();
      void focus();
    }
  });
  // 手靠近、评论区快到屏幕里：先把编辑器的代码拿过来（第一次展开时不用等）。
  el.addEventListener("pointerenter", preloadEditor, { once: true });
  const near = new IntersectionObserver(
    (es) => {
      if (!es.some((x) => x.isIntersecting)) return;
      preloadEditor();
      near.disconnect();
    },
    { rootMargin: "600px 0px" },
  );
  near.observe(el);
  // 框里的东西变高变矮（出错的话长出来、打字多了一行）：外面的小条跟着。
  new ResizeObserver(() => o.onResize?.()).observe(box);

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
  /** 收回输入框。refocus：按 Esc 时把焦点还给编辑器；点到别处（失焦）时不抢，读者点哪儿就是哪儿（第 10 条）。 */
  const unask = (apply: boolean, refocus: boolean) => {
    const done = asking;
    asking = null;
    fieldRow.classList.remove("on");
    toolRow.classList.remove("off");
    if (apply && done) done(field.value);
    else if (refocus) ed?.focus(false);
  };
  field.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      unask(true, false);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      unask(false, true);
    }
  });
  field.addEventListener("blur", () => {
    if (asking) unask(false, false);
  });

  toolRow.addEventListener("mousedown", (e) => e.preventDefault());
  toolRow.addEventListener("click", async (e) => {
    const b = e.target instanceof Element ? e.target.closest<HTMLButtonElement>(".cm-tool") : null;
    if (!b) return;
    const e2 = await tryMount();
    if (!e2) return;
    const tool = b.dataset.tool as Tool;
    if (tool === "link") ask("link", "", (t) => e2.run("link", t));
    else if (tool === "math") ask("math", e2.selected(), (t) => e2.run("math", t));
    else e2.run(tool);
    paintTools();
  });

  // ---- 发送 ----

  const go = async () => {
    if (busy) return;
    // 空着按 Ctrl+Enter：和空着点「发送」一样，按钮轻摇、焦点回去。
    if (isEmpty()) {
      shake(send);
      void focus();
      return;
    }
    const e = await tryMount();
    if (!e || e.empty()) return;
    busy = true;
    setErr("");
    paintSend();
    try {
      await o.onSend(e.markdown(), e.html(), send);
    } catch (x) {
      if (!(x instanceof ApiError && x.kind === "cancel")) {
        setErr(x instanceof ApiError ? `没发出去：${x.message}，再点一下发送。` : "没发出去：出了点问题，再点一下发送。");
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
      void tryMount();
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
      if (ed) ed.clear();
      else {
        draft.textContent = "";
        paintStub();
      }
      setErr("");
      paintSend();
    },
    value: () => (ed ? ed.markdown() : stubText().trim()),
  };
}
