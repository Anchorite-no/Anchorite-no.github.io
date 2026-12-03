// 文章里的动画演示：每个演示是一个自定义元素（<spring-dot> 这样），在 .mdx 文章里用组件放进去
// （src/components/demos/）。为什么是自定义元素：
// - 文章是同文档换页的（src/motion/route.ts），文章里直接写的 <script> 换页进来时不跑；组件的脚本是模块，换页时会补加载。
// - 浏览器在元素进页面、离开页面时各叫一次 connectedCallback / disconnectedCallback，同文档换页、换回来都一样，
//   演示在这两处起停，不用自己去听换页事件、找自己那一块。
// - 没有 JS、打印、阅读模式：组件先输出的静态样子就是演示的 DOM 本身（停在起点，下面一句说明）。有 JS 时
//   就在这同一份 DOM 上让它动起来，不另做一份替换掉它。
//
// 规矩（CLAUDE.md）：读者动它才动，不自动循环；位置、大小走 src/motion 的弹簧；随时能打断；能用键盘；
// 「减少动态效果」时弹簧快一点到位（boost）。

export abstract class Demo extends HTMLElement {
  #live = false;

  connectedCallback(): void {
    if (this.#live) return;
    this.#live = true;
    // 有 JS 了：CSS 按这个标记显示能操作的样子（手型、可聚焦的轮廓）。
    this.dataset.live = "";
    this.start();
  }

  disconnectedCallback(): void {
    // 换页时节点可能被挪一下又放回来：等这一轮事情做完，还不在页面上才收掉。
    queueMicrotask(() => {
      if (this.isConnected || !this.#live) return;
      this.#live = false;
      delete this.dataset.live;
      this.stop();
    });
  }

  /** 进页面：绑事件、摆好起始的样子。 */
  protected abstract start(): void;
  /** 离开页面：解绑、停掉还在跑的弹簧。 */
  protected abstract stop(): void;
}

/** 同一个名字只注册一次（同一个模块在一个文档里只跑一次，这里再保险一下）。 */
export function defineDemo(name: string, ctor: CustomElementConstructor): void {
  if (!customElements.get(name)) customElements.define(name, ctor);
}
