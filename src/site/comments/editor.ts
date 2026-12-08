// 写评论的编辑器：所见即所得的 Markdown（像 Typora）。打 **加粗** 就是加粗，# 开头是标题，- 是列表，> 是引用，
// ``` 是代码块，$x^2$ 是公式；粘贴 Markdown 也照样变。发出去时转回 Markdown（GitHub 认的写法，它在那边渲染）。
//
// 只在写评论的框第一次展开时才加载（Tiptap、ProseMirror、KaTeX 不小），打开文章不变慢。

import { Editor, Extension, InputRule, markInputRule } from "@tiptap/core";
import { Plugin, Selection, TextSelection } from "@tiptap/pm/state";
import { Transform } from "@tiptap/pm/transform";
import { Mathematics } from "@tiptap/extension-mathematics";
import { Placeholder } from "@tiptap/extensions";
import { Markdown } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";

export type Tool = "bold" | "italic" | "code" | "link" | "quote" | "bullet" | "ordered" | "codeBlock" | "math";

export interface MdEditor {
  /** 发出去的 Markdown。 */
  markdown(): string;
  /** 渲染好的 HTML（开发时的假数据用它显示，真的由 GitHub 渲染）。 */
  html(): string;
  empty(): boolean;
  /**
   * 光标进去。atEnd：放到末尾（从替身交过来、点了框）；false：放回原来的地方（链接、公式那一行按 Esc 回来）。
   * 同一帧就进去（Tiptap 的 focus 要等下一帧，这一帧里按的键会丢）。
   */
  focus(atEnd?: boolean): void;
  /**
   * 从替身交过来时把光标、选区放回同一个字旁边，同一帧拿到焦点。marked 是替身里的字、在光标两头各插了一个记号
   * （anchor、head 两个字符）。放不准（记号改了 Markdown 的读法，或者落进了公式、链接地址里）就放到末尾。
   */
  place(marked: string, anchor: string, head: string): void;
  /** 在最后接一段 Markdown（另起一段）。 */
  append(md: string): void;
  clear(): void;
  /** 工具栏上的按钮：点了做什么。链接、公式要一段字（网址、LaTeX），由调用的人问。 */
  run(tool: Tool, text?: string): void;
  /** 光标所在处这个样式开着没有（按钮按下的样子）。 */
  active(tool: Tool): boolean;
  /** 选中的字（链接、公式拿它当默认值）。 */
  selected(): string;
  /** 占位字变了（登录状态变了）：重画。 */
  repaint(): void;
  /**
   * 光标在哪（屏幕坐标）：左边、那一行字的上下（字体的内容区）、那里的字号。选中了一段、没有焦点时是 null。
   * 空的一行也算得准（ProseMirror 的 coordsAtPos），自己画光标用（caret.ts）。hint：自动换行的地方上一行末尾和
   * 下一行开头是同一个位置，浏览器画在哪一边网页拿不到，由画光标的那边按最后一下操作猜（caret.ts 的 Lean）。
   */
  caret(hint?: Lean): { left: number; top: number; bottom: number; size: number; start: boolean } | null;
  destroy(): void;
}

/** 自动换行处光标靠哪一边：-1 上一行末尾，1 下一行开头；或者给一个点（点鼠标的那一点、上下键时原来的横坐标），挑离它近的。 */
export type Lean = -1 | 1 | { x?: number; y?: number };

export interface EditorOptions {
  text: string;
  /** 占位字；给函数时每次重画都问一遍（登录状态变了，评论框调 repaint）。 */
  placeholder: string | (() => string);
  /** 读屏念的名字（这一块是干什么的）。 */
  label: string;
  /** content：内容变了；不然只是光标、选区挪了（工具按钮按下的样子要跟着变）。 */
  onChange(content: boolean): void;
  onSubmit(): void;
  /** 点了已经插进去的公式：调用的人给出改它的地方。 */
  onEditMath(latex: string, replace: (latex: string) => void): void;
}

/**
 * 像 Typora 那样边打边变。Tiptap 自带的规则要 ** 前面是空格，中文里 ** 常紧跟着字或「，」，变不了；
 * 公式自带的是 $$x$$，大家（GitHub、Typora）写的是 $x$。这里补上：前面是什么都行；$ 里面两头不能是空格
 * （「$5 和 $6」这种钱数不会被当成公式）。
 * 粘贴：剪贴板里只有纯文字、又像 Markdown，就按 Markdown 解析（不然 **x** 原样贴进来）。
 */
const Typora = Extension.create({
  name: "typoraRules",
  addInputRules() {
    const s = this.editor.schema;
    const rules = [];
    if (s.marks.bold) {
      rules.push(markInputRule({ find: /\*\*([^*\s](?:[^*]*[^*\s])?)\*\*$/, type: s.marks.bold }));
      rules.push(markInputRule({ find: /__([^_\s](?:[^_]*[^_\s])?)__$/, type: s.marks.bold }));
    }
    if (s.marks.italic) rules.push(markInputRule({ find: /(?<![*\w])\*([^*\s](?:[^*]*[^*\s])?)\*$/, type: s.marks.italic }));
    if (s.marks.code) rules.push(markInputRule({ find: /`([^`]+)`$/, type: s.marks.code }));
    if (s.marks.strike) rules.push(markInputRule({ find: /~~([^~\s](?:[^~]*[^~\s])?)~~$/, type: s.marks.strike }));
    const math = s.nodes.inlineMath;
    if (math) {
      // 整个 $…$（连两个 $）换成公式。Tiptap 的 nodeInputRule 只换括号里那一截，两个 $ 会留在外面。
      rules.push(
        new InputRule({
          find: /(?<![$\\])\$([^$\s](?:[^$\n]*[^$\s])?)\$$/,
          handler: ({ state, range, match }) => {
            state.tr.replaceWith(range.from, range.to, math.create({ latex: match[1] }));
          },
        }),
      );
    }
    return rules;
  },
  addProseMirrorPlugins() {
    const editor = this.editor;
    const looksMd = /(^|\n)\s{0,3}(#{1,6}\s|[-*+]\s|\d+\.\s|>\s|```)|\*\*[^*]+\*\*|`[^`]+`|\$[^$\s][^$]*\$|\[[^\]]+\]\([^)]+\)/;
    return [
      new Plugin({
        props: {
          handlePaste: (_view, e) => {
            const text = e.clipboardData?.getData("text/plain") ?? "";
            if (!text || e.clipboardData?.types.includes("text/html") || !looksMd.test(text)) return false;
            editor.commands.insertContent(text, { contentType: "markdown" });
            return true;
          },
        },
      }),
    ];
  },
});

export function makeEditor(el: HTMLElement, o: EditorOptions): MdEditor {
  let editMath: ((latex: string) => void) | null = null;
  const editor = new Editor({
    element: el,
    extensions: [
      StarterKit.configure({
        heading: { levels: [3, 4] },
        link: { openOnClick: false, autolink: true, linkOnPaste: true, defaultProtocol: "https" },
        // 下划线 Markdown 写不出来，不要。
        underline: false,
      }),
      Markdown,
      Mathematics.configure({
        katexOptions: { throwOnError: false },
        inlineOptions: {
          onClick: (node, pos) => {
            editMath = (latex) => editor.chain().setNodeSelection(pos).updateInlineMath({ latex }).focus().run();
            o.onEditMath(node.attrs.latex ?? "", (latex) => editMath?.(latex));
          },
        },
        blockOptions: {
          onClick: (node, pos) => {
            editMath = (latex) => editor.chain().setNodeSelection(pos).updateBlockMath({ latex }).focus().run();
            o.onEditMath(node.attrs.latex ?? "", (latex) => editMath?.(latex));
          },
        },
      }),
      // 占位字可以随登录状态换（没登录时写「登录 GitHub 后发表评论」）：给函数，换了以后 repaint。
      Placeholder.configure({ placeholder: typeof o.placeholder === "function" ? o.placeholder : () => o.placeholder as string }),
      Typora,
    ],
    content: o.text,
    contentType: "markdown",
    editorProps: {
      attributes: { class: "cm-md cm-editor", "aria-label": o.label, "aria-multiline": "true", role: "textbox" },
      handleKeyDown: (_view, e) => {
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
          o.onSubmit();
          return true;
        }
        return false;
      },
    },
    onUpdate: () => o.onChange(true),
    onSelectionUpdate: () => o.onChange(false),
  });

  const chain = () => editor.chain().focus();
  return {
    markdown: () => editor.getMarkdown().trim(),
    html: () => editor.getHTML(),
    empty: () => editor.isEmpty,
    place(marked, anchor, head) {
      // 用同一个解析器读带记号的字，找到两个记号在文档里的位置；删掉记号以后要和编辑器里的文档一模一样，
      // 位置才算数。不靠数字数（Markdown 记号解析掉了多少个字猜不准）。
      const tryAt = (text: string): boolean => {
        const json = editor.markdown?.parse(text);
        if (!json) return false;
        const doc = editor.schema.nodeFromJSON(json);
        const at = new Map<string, number>();
        doc.descendants((node, pos) => {
          if (!node.isText) return true;
          for (const m of [anchor, head]) {
            const i = node.text!.indexOf(m);
            if (i >= 0) at.set(m, pos + i);
          }
          return false;
        });
        const pa = at.get(anchor);
        const ph = at.get(head);
        if (pa === undefined || ph === undefined) return false;
        const lo = Math.min(pa, ph);
        const hi = Math.max(pa, ph);
        // 后面的先删，前面的位置不变；删完以后前面那个在 lo，后面那个在 hi - 1。
        const clean = new Transform(doc).delete(hi, hi + 1).delete(lo, lo + 1).doc;
        if (!clean.eq(editor.state.doc)) return false;
        const to = (p: number) => (p === lo ? lo : hi - 1);
        editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, to(pa), to(ph))));
        editor.view.focus();
        return true;
      };
      // 光标在一行的行首、在「- 」「### 」「> 」前面：记号会让这一行不再是列表、标题、引用。在编辑器里，那一处就是
      // 这一块文字的开头：把记号挪到块记号后面再读一次。
      const m = `[${anchor}${head}]+`;
      const lineStart = new RegExp(String.raw`(^|\n)([ \t]*)(${m})((?:[ \t]*(?:#{1,6}|[-*+]|\d+[.)]|>)[ \t]+)+)`, "g");
      try {
        if (tryAt(marked) || tryAt(marked.replace(lineStart, "$1$2$4$3"))) return;
      } catch {
        // 解析不了就放末尾。
      }
      this.focus(true);
    },
    append(md) {
      // 光标、选区不动：读者可能正在别处打字。
      editor.commands.insertContentAt(editor.state.doc.content.size, md, { contentType: "markdown", updateSelection: false });
    },
    focus(atEnd = true) {
      if (atEnd) editor.view.dispatch(editor.state.tr.setSelection(Selection.atEnd(editor.state.doc)));
      editor.view.focus();
    },
    clear: () => editor.commands.clearContent(true),
    selected: () => {
      const { from, to } = editor.state.selection;
      return editor.state.doc.textBetween(from, to, " ");
    },
    run(tool, text) {
      switch (tool) {
        case "bold":
          return void chain().toggleBold().run();
        case "italic":
          return void chain().toggleItalic().run();
        case "code":
          return void chain().toggleCode().run();
        case "quote":
          return void chain().toggleBlockquote().run();
        case "bullet":
          return void chain().toggleBulletList().run();
        case "ordered":
          return void chain().toggleOrderedList().run();
        case "codeBlock":
          return void chain().toggleCodeBlock().run();
        case "link": {
          const href = (text ?? "").trim();
          if (!href) return void chain().extendMarkRange("link").unsetLink().run();
          const url = /^[a-z][\w+.-]*:/i.test(href) ? href : `https://${href}`;
          if (editor.state.selection.empty && !editor.isActive("link")) {
            return void chain().insertContent({ type: "text", text: href, marks: [{ type: "link", attrs: { href: url } }] }).run();
          }
          return void chain().extendMarkRange("link").setLink({ href: url }).run();
        }
        case "math": {
          const latex = (text ?? "").trim();
          if (!latex) return;
          return void chain().deleteSelection().insertInlineMath({ latex }).run();
        }
      }
    },
    active(tool) {
      const name = { bold: "bold", italic: "italic", code: "code", link: "link", quote: "blockquote", bullet: "bulletList", ordered: "orderedList", codeBlock: "codeBlock", math: "inlineMath" }[tool];
      return editor.isActive(name);
    },
    repaint: () => editor.view.dispatch(editor.state.tr.setMeta("addToHistory", false)),
    caret(hint?: Lean) {
      const { view, state } = editor;
      // 只认普通的文字光标：块公式前后的 GapCursor 由 ProseMirror 自己画一条横线，这里不再画一根。
      if (!view.hasFocus() || !(state.selection instanceof TextSelection) || !state.selection.empty) return null;
      const head = state.selection.head;
      const up = view.coordsAtPos(head, -1);
      const down = view.coordsAtPos(head, 1);
      // 同一行（不在自动换行处）两边一样；在换行处按 hint 挑。换没换行看中点：前一边的竖直中点在后一边的上沿之上
      // 才是换了行（中英文、行内代码、公式的框高低不一样，比上沿差几像素会把同一行当成换行处）。
      const mid = (k: typeof up) => (k.top + k.bottom) / 2;
      let c = down;
      if (mid(up) < down.top) {
        const lean = hint ?? -1;
        if (lean === -1) c = up;
        else if (lean !== 1) {
          const d = (k: typeof up) => (lean.y !== undefined ? Math.abs((k.top + k.bottom) / 2 - lean.y) : Math.abs(k.left - (lean.x ?? 0)));
          c = d(up) <= d(down) ? up : down;
        }
      }
      const at = view.domAtPos(head).node;
      const el = at instanceof Element ? at : at.parentElement;
      // 行首：这一块的开头，或者前一个字不在同一行（自动换行后的第二行开头）。
      const $h = state.selection.$head;
      const start = $h.parentOffset === 0 || mid(view.coordsAtPos(head - 1, 1)) < c.top;
      return { left: c.left, top: c.top, bottom: c.bottom, size: parseFloat(getComputedStyle(el ?? view.dom).fontSize), start };
    },
    destroy: () => editor.destroy(),
  };
}
