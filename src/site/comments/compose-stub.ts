// 编辑器加载好之前的替身：那一段本身就能打字（纯文字），已经有的字（草稿）照样显示；加载好以后这些字交给编辑器，
// 按 Markdown 解析。第一次展开、网慢的时候打的字不丢。能打字的是段落本身（不是外面的框）：删光了段落还在，
// 占位字照样出来。交给编辑器时光标、选区放回同一个字旁边（caretIn，编辑器那头是 editor.ts 的 place）。

import { h } from "./dom.ts";

/**
 * 能打纯文字的那一段里写着什么：自己按 DOM 读，div、p 起新的一行，br 是换行（Chrome 插多行字时会把行包成 div）。
 * 不用 innerText：浮层、小条刚打开那一刻是 visibility: hidden，innerText 会跳过看不见的字，读出来是空的。
 */
export const NL = String.fromCharCode(10);
function plainText(root: Node): string {
  let out = "";
  const walk = (n: Node) => {
    for (const c of n.childNodes) {
      if (c.nodeType === Node.TEXT_NODE) out += (c as Text).data;
      else if (c instanceof HTMLBRElement) out += NL;
      else if (c instanceof HTMLElement) {
        if ((c.tagName === "DIV" || c.tagName === "P") && out && !out.endsWith(NL)) out += NL;
        walk(c);
      }
    }
  };
  walk(root);
  return out;
}

export interface Stub {
  /** 能打字的那一段。 */
  draft: HTMLElement;
  /** 包着它、长得和编辑器一样的那一块。 */
  stub: HTMLElement;
  /** 写着的字（不间断空格换成空格）。 */
  text(): string;
  /** 空着的样子（占位字）跟着字画。 */
  paint(): void;
  /** 读者正在用输入法拼一个字（拼音还没上屏）。 */
  composing(): boolean;
  /** 拼的这个字上屏以后（下一轮）。 */
  composed(): Promise<unknown>;
  /**
   * 替身里的字，光标、选区两头各插一个记号（读法和交给编辑器的字一样：plainText，换行包成 div 也读得出）；
   * 编辑器拿它把光标放回同一个字旁边。光标不在替身里是 null。读完把记号拿掉。
   */
  caretIn(): { marked: string; anchor: string; head: string } | null;
}

/** initial：一开始的字；label：读屏念的名字；placeholder：此刻的占位字。 */
export function makeStub(initial: string, label: string, placeholder: string): Stub {
  const draft = h("p", { contenteditable: "plaintext-only", role: "textbox", "aria-label": label, "aria-multiline": "true", "data-placeholder": placeholder }, [initial]);
  const stub = h("div", { class: "cm-md cm-editor cm-stub" }, [draft]);
  const stubText = () => plainText(draft).replaceAll(String.fromCharCode(160), " ");
  const paintStub = () => draft.classList.toggle("is-editor-empty", !stubText().trim());
  paintStub();

  let composing = false;
  draft.addEventListener("compositionstart", () => (composing = true));
  draft.addEventListener("compositionend", () => (composing = false));

  const A = String.fromCharCode(0xe000);
  const B = String.fromCharCode(0xe001);
  const caretIn = (): { marked: string; anchor: string; head: string } | null => {
    const sel = getSelection();
    if (draft !== document.activeElement || !sel?.rangeCount || !sel.anchorNode || !sel.focusNode || !draft.contains(sel.anchorNode)) return null;
    const backward = sel.anchorNode === sel.focusNode ? sel.focusOffset < sel.anchorOffset : !!(sel.anchorNode.compareDocumentPosition(sel.focusNode) & Node.DOCUMENT_POSITION_PRECEDING);
    const r = sel.getRangeAt(0);
    const b = document.createTextNode(B);
    const a = document.createTextNode(A);
    const end = r.cloneRange();
    end.collapse(false);
    end.insertNode(b);
    const start = r.cloneRange();
    start.collapse(true);
    start.insertNode(a);
    const marked = stubText();
    a.remove();
    b.remove();
    draft.normalize();
    return backward ? { marked, anchor: B, head: A } : { marked, anchor: A, head: B };
  };

  return {
    draft,
    stub,
    text: stubText,
    paint: paintStub,
    composing: () => composing,
    composed: () => new Promise((r) => draft.addEventListener("compositionend", () => setTimeout(r, 0), { once: true })),
    caretIn,
  };
}
