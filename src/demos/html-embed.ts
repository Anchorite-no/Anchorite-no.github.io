// 嵌进文章的 HTML 动画（<Embed src="/embeds/xxx.html" />，src/components/Embed.astro）：一个 iframe。
// 现成的 HTML 动画自带样式和脚本，往往还假设自己独占整个页面，直接贴进文章会和博客互相干扰，脚本在同文档换页时也不跑；
// 放进 iframe，它在自己的文档里跑，换页进来照常加载，离开时浏览器整个销毁它，动画自然停。
//
// 这里只做一件事：高度跟着里面的内容（fit="auto"）。同一个站点下的文件读得到里面的文档，量它的高，框正好包住，
// 里面变高变矮也跟着（用 iframe 自己那个窗口的 ResizeObserver）。别的站点的读不到，就保持组件给的高度。
// 里面写了 height: 100% / 100vh 这种撑满框的页面，量出来就是框本身的高，不会越量越高；这种页面给固定的 height。

import { Demo, defineDemo } from "./demo.ts";

class HtmlEmbed extends Demo {
  #frame!: HTMLIFrameElement;
  #ro: ResizeObserver | null = null;

  protected start(): void {
    this.#frame = this.querySelector("iframe")!;
    if (this.dataset.fit !== "auto") return;
    this.listen(this.#frame, "load", () => this.#fit());
    // 已经加载好了（换页时那一页被拿回来）：直接量。
    if (this.#frame.contentDocument?.readyState === "complete") this.#fit();
  }

  protected stop(): void {
    this.#ro?.disconnect();
    this.#ro = null;
  }

  #fit(): void {
    let doc: Document | null = null;
    try {
      doc = this.#frame.contentDocument;
    } catch {
      return;
    }
    const win = this.#frame.contentWindow as (Window & typeof globalThis) | null;
    if (!doc?.documentElement || !win) return;
    const root = doc.documentElement;
    const measure = () => {
      const h = Math.ceil(root.getBoundingClientRect().height);
      if (h > 0) this.#frame.style.height = `${h}px`;
    };
    this.#ro?.disconnect();
    this.#ro = new win.ResizeObserver(measure);
    this.#ro.observe(root);
    measure();
  }
}

defineDemo("html-embed", HtmlEmbed);
