// 写评论的编辑器：所见即所得的 Markdown（像 Typora）。打 **加粗** 就是加粗，# 开头是标题，- 是列表，> 是引用，
// ``` 是代码块，$x^2$ 是公式；粘贴 Markdown 也照样变。发出去时转回 Markdown（GitHub 认的写法，它在那边渲染）。
//
// 只在写评论的框第一次展开时才加载（Tiptap、ProseMirror、KaTeX 不小），打开文章不变慢。

import { Editor, Extension, InputRule, markInputRule } from "@tiptap/core";
import { Plugin, Selection, TextSelection } from "@tiptap/pm/state";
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
   * 光标、选区放到纯文字里第 anchor、head 个字的地方，同一帧拿到焦点（从替身交过来时接着写）。块和块之间、
   * 换行算一个字；Infinity 是末尾。字数对不上时（公式这种解析掉的）尽量靠近。
   */
  select(anchor: number, head: number): void;
  clear(): void;
  /** 工具栏上的按钮：点了做什么。链接、公式要一段字（网址、LaTeX），由调用的人问。 */
  run(tool: Tool, text?: string): void;
  /** 光标所在处这个样式开着没有（按钮按下的样子）。 */
  active(tool: Tool): boolean;
  /** 选中的字（链接、公式拿它当默认值）。 */
  selected(): string;
  destroy(): void;
}

export interface EditorOptions {
  text: string;
  placeholder: string;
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
      Placeholder.configure({ placeholder: o.placeholder }),
      Typora,
    ],
    content: o.text,
    contentType: "markdown",
    editorProps: {
      attributes: { class: "cm-md cm-editor", "aria-label": o.placeholder, "aria-multiline": "true", role: "textbox" },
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
    select(anchor, head) {
      const doc = editor.state.doc;
      const posAt = (n: number): number => {
        if (n === Infinity) return Selection.atEnd(doc).from;
        let left = n;
        let first = true;
        let found = -1;
        doc.descendants((node, pos) => {
          if (found >= 0) return false;
          if (!node.isTextblock) return true;
          if (!first) left -= 1;
          first = false;
          if (left <= 0) {
            found = pos + 1;
            return false;
          }
          node.forEach((child, off) => {
            if (found >= 0) return;
            const len = child.isText ? child.text!.length : child.type.name === "hardBreak" ? 1 : 0;
            if (left <= len) found = pos + 1 + off + (child.isText ? left : len);
            else left -= len;
          });
          if (found < 0 && left <= 0) found = pos + 1 + node.content.size;
          return false;
        });
        return found >= 0 ? found : Selection.atEnd(doc).from;
      };
      editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(doc, posAt(anchor), posAt(head))));
      editor.view.focus();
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
    destroy: () => editor.destroy(),
  };
}
