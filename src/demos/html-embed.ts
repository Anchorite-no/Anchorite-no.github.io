// 嵌进文章的 HTML 动画（<Embed src="/embeds/xxx.html" />，src/components/Embed.astro）：一个 iframe。
// 现成的 HTML 动画自带样式和脚本，往往还假设自己独占整个页面，直接贴进文章会和博客互相干扰，脚本在同文档换页时也不跑；
// 放进 iframe，它在自己的文档里跑，换页进来照常加载，离开时浏览器整个销毁它，动画自然停。
//
// 这里管两件事：
// - 高度跟着里面的内容（fit="auto"）。同一个站点下的文件读得到里面的文档，量它的高，框正好包住，里面变高变矮也跟着
//   （用 iframe 自己那个窗口的 ResizeObserver）。别的站点的读不到，就用组件给的高度。里面写了 height: 100% / 100vh 这种
//   撑满框的页面，量出来就是框本身的高，不会越量越高；这种页面给固定的 height、写 fit="fixed"。
//   iframe 刚插进页面、还没开始加载真正的文件时，里面是浏览器先放的空白页（about:blank，同源、已经「加载完」），不量它。
// - 没加载出来（断网时浏览器放的错误页、文件不在了返回的博客 404 页）：不把那一页显示在文章中间，在原地说一句，
//   旁边一个「重新加载」（失败在原地说清楚）。

import { pressable } from "../motion/press.ts";
import { pageMain } from "../nav/logic.ts";
import { LiveElement, defineElement } from "../site/live-element.ts";

class HtmlEmbed extends LiveElement {
  #frame!: HTMLIFrameElement;
  #src = "";
  #height = "";
  #ro: ResizeObserver | null = null;
  #note: HTMLElement | null = null;

  protected start(): void {
    this.#frame = this.querySelector("iframe")!;
    this.#src = this.#frame.getAttribute("src") ?? "";
    this.#height = this.#frame.style.height;
    this.listen(this.#frame, "load", () => this.#loaded());
    // 已经是那个文件、加载完了（不是插进来时的空白页）：直接按加载完处理。
    if (this.#readable()?.readyState === "complete") this.#loaded();
  }

  protected stop(): void {
    this.#ro?.disconnect();
    this.#ro = null;
    // 失败的提示也收掉：它的按钮已经跟着解绑了。换页回来时 start 重新判断一遍，还失败就再放一个能点的。
    this.#unfail();
  }

  /** 读得到的、真正加载进来的文档；别的站点的、还是空白页的，都是 null。 */
  #readable(): Document | null {
    try {
      const doc = this.#frame.contentDocument;
      return doc && doc.URL !== "about:blank" ? doc : null;
    } catch {
      return null;
    }
  }

  #loaded(): void {
    const doc = this.#readable();
    const sameSite = new URL(this.#src, location.href).origin === location.origin;
    // 同一个站点的文件却读不到（浏览器的错误页），或者读到的是博客自己的页面（文件不在了，返回了 404 页）：没加载出来。
    if (sameSite && (!doc || pageMain(doc))) {
      this.#fail();
      return;
    }
    this.#unfail();
    this.#ro?.disconnect();
    this.#ro = null;
    if (this.dataset.fit !== "auto" || !doc) {
      this.#frame.style.height = this.#height;
      return;
    }
    const win = this.#frame.contentWindow as (Window & typeof globalThis) | null;
    if (!win) return;
    const root = doc.documentElement;
    // 框正好包住内容，里面竖着用不着滚：只关竖着的滚动。不关的话 Windows 上会卡在一条空滚动条上——框先比内容矮，出了滚动条，
    // 内容变窄（800 → 785）、按宽度缩放的图跟着变矮，量出来刚好放得下；可滚动条一撤，内容变宽又放不下，滚动条只好一直留着。
    // 横着的留给浏览器：写死宽度的动画在窄屏上比框宽，还能横着滑过去看全（先是一个好网页、不和浏览器抢）。
    root.style.overflowY = "hidden";
    const measure = () => {
      // 横着出了滚动条时它占掉底下一截（innerHeight − clientHeight），量高度时补上，不让它盖住内容。
      const h = Math.ceil(root.getBoundingClientRect().height + (win.innerHeight - root.clientHeight));
      if (h > 0) this.#frame.style.height = `${h}px`;
    };
    this.#ro = new win.ResizeObserver(measure);
    this.#ro.observe(root);
    measure();
  }

  /** 没加载出来：框藏起来，原地一句话加一个「重新加载」。重试又失败了：按钮回到能点的样子。 */
  #fail(): void {
    this.#frame.hidden = true;
    if (this.#note) {
      this.#idle();
      return;
    }
    const note = document.createElement("p");
    note.className = "embed-failed";
    note.setAttribute("role", "status");
    note.textContent = "这个动画没加载出来，可能是网络断了，或者文件不在了。";
    const retry = document.createElement("button");
    retry.type = "button";
    retry.dataset.press = "";
    pressable(retry);
    this.listen(retry, "click", () => {
      // 点了：提示留着，按钮说「正在加载…」、先点不了；框还藏着，加载完（load）再决定是好了还是又失败了。
      // 藏着的 iframe 懒加载不会去取，改成立刻加载。
      retry.disabled = true;
      retry.textContent = "正在加载…";
      this.#frame.loading = "eager";
      this.#frame.src = this.#src;
    });
    note.append(" ", retry);
    this.append(note);
    this.#note = note;
    this.#idle();
  }

  /** 「重新加载」回到能点的样子。 */
  #idle(): void {
    const retry = this.#note?.querySelector("button");
    if (!retry) return;
    retry.disabled = false;
    retry.textContent = "重新加载";
  }

  #unfail(): void {
    this.#frame.hidden = false;
    this.#note?.remove();
    this.#note = null;
  }
}

defineElement("html-embed", HtmlEmbed);
