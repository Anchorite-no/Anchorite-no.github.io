// 写评论时的光标。浏览器按字体的上下留白画光标，正文的衬线字体留白很宽：15 像素的字，光标有 22.7 高，汉字画出来
// 只有 13 左右，上下各多出 5（用户：「光标……感觉现在有点高」，选的 a：只改短，移动照系统的来）。CSS 改不了光标的高
// （caret-color 只管颜色），所以把系统光标设成透明、自己画一根：
// - 高：1.05em（comments/compose.css 的 .cm-caret；按那里的字号，约一个字高），竖着按光标那一行字的中线摆（字体内容区的中线，量过和汉字、字母
//   画出来的中线差不到半像素）；墨色，和字一样。
// - 动：打字、点击、方向键，同一帧画到新位置，不滑（第 6 条反馈即时；手比字快，滑着追会落后）。一挪就实心，停下
//   才开始闪，节奏照系统（约 0.53 秒亮、0.53 秒灭，CSS 动画，只是状态的切换）。
// - 什么时候不画：框没焦点、选中了一段字（选区自己有底色）。输入法正在拼的字照样跟着光标。
// - 选区、输入法候选框、复制粘贴、读屏靠的都是浏览器自己记的光标，不受影响；脚本没接管时系统光标照常。

import type { Lean } from "./editor.ts";

/**
 * 光标此刻的屏幕坐标：左边、那一行字的上下（字体内容区）、字号；area：光标属于哪一块（滚出它的可见范围就不画）；
 * start：在一行的开头（前面没有字），由量的那一方说（列表、引用、代码块的行首往里缩，按坐标猜不准）。
 */
export type CaretRect = { left: number; top: number; bottom: number; size: number; area?: Element; start?: boolean };
export type CaretAt = (lean?: Lean) => CaretRect | null;

export interface Caret {
  /** 光标可能挪了（打字、选区变了、滚了）：按此刻量、同一帧画。 */
  update(): void;
  destroy(): void;
}

/** 在 host（定位的容器，评论框）里画光标；at 给出此刻光标的屏幕坐标。 */
export function makeCaret(host: HTMLElement, at: CaretAt): Caret {
  const el = document.createElement("span");
  el.className = "cm-caret";
  el.setAttribute("aria-hidden", "true");
  el.hidden = true;
  host.append(el);
  host.dataset.caret = "";
  let last = "";

  // 挂在 document、window 上的监听：框不在页面上了就摘掉（评论框没有销毁的入口，回复框、小条里的框来来去去），
  // 回到页面上、拿到焦点时再挂回去。
  let listening = false;
  const listen = (on: boolean) => {
    if (on === listening) return;
    listening = on;
    const m = on ? "addEventListener" : "removeEventListener";
    document[m]("selectionchange", onSel);
    for (const type of ["resize", "blur", "focus"]) window[m](type, onSel);
  };

  // 自动换行的地方，上一行末尾和下一行开头是同一个位置，浏览器画在哪一边（affinity）网页拿不到：按最后一下操作猜，
  // 和 Chrome 一样——点鼠标看点在哪一行；打字、删字、End、→ 在上一行末尾；Home、← 在下一行开头；↑↓ 挑离原来的
  // 横坐标近的那边。量过：点第一行行尾右边的空白，系统光标在第一行末尾，不猜的话画到了第二行开头。
  // 只看真正挪光标的操作：点在编辑区里（点工具栏、下面那一行不算）、挪光标的键；Alt、Ctrl、Shift 这些不动它。
  // ↑↓ 连按时用第一下之前的横坐标（浏览器也是一直朝着那一列），换了别的键再重新记。
  let lean: Lean = -1;
  let lastX = 0;
  let goalX: number | null = null;
  host.addEventListener(
    "pointerdown",
    (e) => {
      if (e.target instanceof Element && e.target.closest(".cm-editor")) {
        lean = { y: e.clientY };
        goalX = null;
      }
    },
    true,
  );
  host.addEventListener(
    "keydown",
    (e) => {
      const k = e.key;
      if (k === "ArrowUp" || k === "ArrowDown") {
        goalX ??= lastX;
        lean = { x: goalX };
        return;
      }
      if (k === "Home" || k === "ArrowLeft") lean = 1;
      else if (k === "End" || k === "ArrowRight" || k === "Backspace" || k === "Delete") lean = -1;
      else return;
      goalX = null;
    },
    true,
  );
  host.addEventListener(
    "beforeinput",
    () => {
      lean = -1;
      goalX = null;
    },
    true,
  );

  const hide = () => {
    el.hidden = true;
    last = "";
  };

  const draw = () => {
    listen(host.isConnected);
    // 窗口失焦（切到别的程序）：系统光标不画，这根也不画。
    const c = host.isConnected && document.hasFocus() ? at(lean) : null;
    if (!c) return hide();
    // 光标那一行滚出了它所在的那一块（编辑区写长了往上翻、小输入框里字往左滚）：不画，不压到别的东西上。
    const mid = (c.top + c.bottom) / 2;
    const areaEl = c.area ?? host.querySelector(".cm-editor");
    const area = areaEl?.getBoundingClientRect();
    if (area && (mid < area.top || mid > area.bottom || c.left < area.left - 1 || c.left > area.right + 1)) return hide();
    // 一行的开头（前面没有字）：整根画在插入点左边。平常往右让 1 是为了不压前一个字，行首往右让就压到了后面那个字
    // （量过：「https」按 Home 回到开头，光标压在 h 那一竖上，像个加粗的 h）。
    el.toggleAttribute("data-start", !!c.start);
    // 框可能正被缩放（小条从缩着长出来）：屏幕上量到的差除以缩放，换成框自己的坐标，光标跟着框一起缩放。
    const h = host.getBoundingClientRect();
    const k = host.offsetWidth ? h.width / host.offsetWidth : 1;
    el.style.fontSize = `${c.size}px`;
    el.hidden = false;
    const height = el.offsetHeight;
    lastX = c.left;
    const x = (c.left - h.left) / k;
    const y = (mid - h.top) / k - height / 2;
    const key = `${x.toFixed(2)},${y.toFixed(2)},${c.size}`;
    el.style.translate = `${x}px ${y}px`;
    // 挪了才重新从实心开始闪（同一处反复量不打断闪烁）。
    if (key !== last) {
      el.style.animation = "none";
      void el.offsetWidth;
      el.style.animation = "";
      last = key;
    }
  };

  // 出了错（编辑器和状态一时对不上之类）：不画了，退回系统光标，不让框里没有光标。
  let broken = false;
  const update = () => {
    if (broken) return;
    try {
      draw();
    } catch {
      broken = true;
      el.remove();
      delete host.dataset.caret;
      listen(false);
    }
  };

  // 选区变了（替身里打字、输入法拼字、点到别处）；框里的内容自己滚了；窗口变了；拿到、丢了焦点。
  // 小输入框里光标挪了：Chrome 在输入框上发 selectionchange；打字、按键、点也补一下（键按住连发时没有 keyup）。
  function onSel() {
    update();
  }
  host.addEventListener("scroll", onSel, true);
  host.addEventListener("input", onSel, true);
  host.addEventListener("keydown", () => requestAnimationFrame(update), true);
  host.addEventListener("pointerup", () => requestAnimationFrame(update), true);
  host.addEventListener("focusin", onSel);
  host.addEventListener("focusout", () => requestAnimationFrame(update));
  listen(true);

  return {
    update,
    destroy() {
      listen(false);
      host.removeEventListener("scroll", onSel, true);
      el.remove();
      delete host.dataset.caret;
    },
  };
}

/**
 * 链接、公式这种单行输入框里的光标：光标前那段字有多宽（canvas 按输入框的字体量），加上左边的内边距、减去横向滚动；
 * 竖着按输入框的中线摆（单行，字在输入框里竖着居中）。框在缩放（小条长出来）时按缩放换算。选中一段时不画。
 */
export function inputCaret(input: HTMLInputElement): () => CaretRect | null {
  const cv = document.createElement("canvas").getContext("2d");
  return () => {
    if (!cv || document.activeElement !== input) return null;
    const s = input.selectionStart;
    if (s === null || s !== input.selectionEnd) return null;
    const cs = getComputedStyle(input);
    cv.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const w = cv.measureText(input.value.slice(0, s)).width;
    const m = cv.measureText("中");
    const r = input.getBoundingClientRect();
    const k = input.offsetWidth ? r.width / input.offsetWidth : 1;
    const pad = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.borderLeftWidth) || 0);
    const content = (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent) * k;
    const mid = r.top + r.height / 2;
    return { left: r.left + (pad + w - input.scrollLeft) * k, top: mid - content / 2, bottom: mid + content / 2, size: parseFloat(cs.fontSize), area: input, start: s === 0 };
  };
}

/** 替身（编辑器加载好之前那一段纯文字）里的光标：按浏览器的选区量；空着的一段按这一段本身。 */
export function stubCaret(draft: HTMLElement): CaretAt {
  return () => {
    if (document.activeElement !== draft) return null;
    const sel = getSelection();
    if (!sel?.rangeCount || !sel.isCollapsed || !draft.contains(sel.anchorNode)) return null;
    const cs = getComputedStyle(draft);
    const size = parseFloat(cs.fontSize);
    const line = parseFloat(cs.lineHeight) || size * 1.6;
    const range = sel.getRangeAt(0);
    const r = [...range.getClientRects()].at(-1);
    const n0 = range.startContainer;
    const before = n0.nodeType === Node.TEXT_NODE && range.startOffset > 0 ? (n0 as Text).data[range.startOffset - 1] : "";
    if (r && r.height > 0) return { left: r.left, top: r.top, bottom: r.bottom, size, start: !before || before === String.fromCharCode(10) };
    const p = draft.getBoundingClientRect();
    const left = p.left + (parseFloat(cs.paddingLeft) || 0);
    // 回车后的空行：量不到光标，就量它前面那个换行符，光标在它下一行的行首。
    const n = range.startContainer;
    if (n.nodeType === Node.TEXT_NODE && range.startOffset > 0 && (n as Text).data[range.startOffset - 1] === String.fromCharCode(10)) {
      const prev = document.createRange();
      prev.setStart(n, range.startOffset - 1);
      prev.setEnd(n, range.startOffset);
      const b = prev.getBoundingClientRect();
      if (b.height > 0) return { left, top: b.top + line, bottom: b.bottom + line, size, start: true };
    }
    // 空着的一段：这一段的第一行。
    return { left, top: p.top + (parseFloat(cs.paddingTop) || 0), bottom: p.top + (parseFloat(cs.paddingTop) || 0) + line, size, start: true };
  };
}
