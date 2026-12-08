// 随页面起停的自定义元素：进页面时接上，离开页面时收掉。文章里的演示（src/demos，<spring-dot> 这样，在 .mdx 文章里
// 用 src/components/demos/ 的组件放进去）和正文代码块的换行开关（code-wrap.ts）都是它。为什么是自定义元素：
// - 文章是同文档换页的（src/nav/router.ts），文章里直接写的 <script> 换页进来时不跑；组件的脚本是模块，换页时会补加载。
// - 浏览器在元素进页面、离开页面时各叫一次 connectedCallback / disconnectedCallback，同文档换页、换回来都一样，
//   在这两处起停，不用自己去听换页事件、找自己那一块。
// - 没有 JS、打印、阅读模式：组件先输出的静态样子就是它的 DOM 本身（演示停在起点，下面一句图注说演示的是什么）。
//   有 JS 时就在这同一份 DOM 上让它动起来，不另做一份替换掉它；能操作的样子（手型、悬停、按下、可聚焦、读屏的角色）
//   也是这时才接上，没有 JS 时它只是一张图，不假装能点。
//
// 文章里的演示还要守的规矩：读者动它才动（讲课用的日期舞台例外：进屏就自己放，
// 读者一点就接手，见 src/demos/date-stage/element.ts）；位置、大小走 src/motion 的弹簧，改目标时瞄准点从此刻出发
// （Spring.release）；随时能打断；按下的同一帧有反应；到头了有阻力；能用键盘；触屏上不和滚动抢
// （手指抬起、没被拿去滚动才算点）；「减少动态效果」时弹簧快一点到位（boost）。

export abstract class LiveElement extends HTMLElement {
  #live = false;
  #cleanups: (() => void)[] = [];

  connectedCallback(): void {
    if (this.#live) return;
    this.#live = true;
    // 有 JS 了：CSS 按这个标记显示能操作的样子。
    this.dataset.live = "";
    this.start();
  }

  disconnectedCallback(): void {
    // 换页时节点可能被挪一下又放回来：等这一轮事情做完，还不在页面上才收掉。
    queueMicrotask(() => {
      if (this.isConnected || !this.#live) return;
      this.#live = false;
      delete this.dataset.live;
      for (const off of this.#cleanups.splice(0)) off();
      this.stop();
    });
  }

  /**
   * 绑一个事件，离开页面时自动解绑。挂在 window、document 上的也走这里：元素离开页面以后它们还在，不解绑就一直空转。
   * 返回的函数提前解绑（比如按下时才挂、松手就摘的那种）。
   */
  protected listen<K extends keyof HTMLElementEventMap>(
    target: HTMLElement,
    type: K,
    handler: (e: HTMLElementEventMap[K]) => void,
    options?: AddEventListenerOptions,
  ): () => void;
  protected listen<K extends keyof WindowEventMap>(
    target: Window,
    type: K,
    handler: (e: WindowEventMap[K]) => void,
    options?: AddEventListenerOptions,
  ): () => void;
  protected listen<K extends keyof DocumentEventMap>(
    target: Document,
    type: K,
    handler: (e: DocumentEventMap[K]) => void,
    options?: AddEventListenerOptions,
  ): () => void;
  protected listen(target: EventTarget, type: string, handler: (e: Event) => void, options?: AddEventListenerOptions): () => void;
  protected listen(target: EventTarget, type: string, handler: (e: Event) => void, options?: AddEventListenerOptions): () => void {
    target.addEventListener(type, handler, options);
    const off = (): void => {
      const i = this.#cleanups.indexOf(off);
      if (i >= 0) this.#cleanups.splice(i, 1);
      target.removeEventListener(type, handler, options);
    };
    this.#cleanups.push(off);
    return off;
  }

  /** 元素尺寸变了（改窗口宽度、转屏）就调 fn，离开页面时自动停。 */
  protected observeSize(target: Element, fn: () => void): void {
    const ro = new ResizeObserver(() => fn());
    ro.observe(target);
    this.#cleanups.push(() => ro.disconnect());
  }

  /** 进页面：绑事件、摆好起始的样子。 */
  protected abstract start(): void;
  /** 离开页面：停掉还在跑的弹簧（事件和尺寸监听已经自动解绑）。 */
  protected abstract stop(): void;
}

/** 同一个名字只注册一次（同一个模块在一个文档里只跑一次，这里再保险一下）。 */
export function defineElement(name: string, ctor: CustomElementConstructor): void {
  if (!customElements.get(name)) customElements.define(name, ctor);
}
