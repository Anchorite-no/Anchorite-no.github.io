// 手感面板：拖滑块立刻生效（JS 弹簧下一帧就用新值，CSS 曲线当场重新生成），存在本机，调好了复制出来。

import { applyFeelCss } from "../motion/css.ts";
import { DEFAULTS, feel, setFeel, type Feel } from "../motion/feel.ts";
import { run } from "../motion/loop.ts";
import { shake } from "../motion/press.ts";
import { Spring } from "../motion/spring.ts";
import { clamp, q, qa } from "./dom.ts";
import { GROUPS, type Param } from "./params.ts";

const KEY = "lab-feel";

/** 本机存储：浏览器禁止存数据时读写都会抛错，这里一律吞掉，存不了就只是不记住。 */
const store = {
  get(): string | null {
    try {
      return localStorage.getItem(KEY);
    } catch {
      return null;
    }
  },
  set(v: string): void {
    try {
      localStorage.setItem(KEY, v);
    } catch {
      // 存不了就不记住。
    }
  },
  clear(): void {
    try {
      localStorage.removeItem(KEY);
    } catch {
      // 同上。
    }
  },
};

export function initPanel(): void {
  const panel = q("[data-panel]");
  const inputs = qa<HTMLInputElement>("input[data-key]", panel);
  const params = new Map(GROUPS.flatMap((g) => g.params).map((p) => [p.key, p]));
  const exportWrap = q("[data-export-wrap]", panel);
  const exportInner = q("[data-export-inner]", panel);
  const exportText = q<HTMLTextAreaElement>("[data-export]", panel);

  const json = () => JSON.stringify(feel(), null, 2);

  const show = (f: Feel) => {
    for (const input of inputs) {
      const key = input.dataset.key as keyof Feel;
      const p = params.get(key);
      if (!p) continue;
      input.value = String(f[key]);
      const out = panel.querySelector<HTMLOutputElement>(`output[data-for="${key}"]`);
      if (out) out.value = p.fmt(f[key]);
    }
    if (exportWrap.hasAttribute("data-open")) exportText.value = json();
  };

  // 参数框的高度走弹簧：从按钮下面长出来，收回去也是原路。收着的时候 inert，Tab 不会走进去。
  const height = new Spring(0);
  let open = false;
  // 长出来的时候，它所在的滚动区跟着往上推，让它的下沿一直看得见：补救的东西不能长在看不见的地方。
  const keepInView = () => {
    const scroller = panel.scrollHeight > panel.clientHeight ? panel : null;
    const bottom = scroller ? scroller.getBoundingClientRect().bottom : window.innerHeight;
    const over = exportWrap.getBoundingClientRect().bottom - bottom + 12;
    if (over <= 0) return;
    if (scroller) scroller.scrollTop += over;
    else window.scrollBy(0, over);
  };
  const exportTick = (dt: number): boolean => {
    const f = feel();
    const goal = open ? exportInner.offsetHeight : 0;
    height.step(goal, f.move, dt, { aim: f.aim });
    exportWrap.style.height = `${Math.max(height.x, 0).toFixed(2)}px`;
    if (open) keepInView();
    return !height.settled(goal, 0.05);
  };
  const setOpen = (next: boolean) => {
    open = next;
    exportWrap.inert = !next;
    if (next) exportWrap.dataset.open = "";
    else delete exportWrap.dataset.open;
    run(exportTick);
  };

  try {
    const saved = JSON.parse(store.get() ?? "null") as Partial<Feel> | null;
    if (saved) setFeel(pick(saved, params));
  } catch {
    store.clear();
  }
  show(feel());
  applyFeelCss(feel());

  for (const input of inputs) {
    input.addEventListener("input", () => {
      const key = input.dataset.key as keyof Feel;
      setFeel({ [key]: Number(input.value) });
      show(feel());
      applyFeelCss(feel());
      store.set(JSON.stringify(feel()));
    });
  }

  const copy = q<HTMLButtonElement>("[data-copy]", panel);
  const label = q("[data-copy-label]", copy);
  let timer = 0;
  copy.addEventListener("click", async () => {
    clearTimeout(timer);
    if (await copyText(json())) {
      label.textContent = "已复制";
      copy.dataset.state = "done";
      if (open) setOpen(false);
    } else {
      // 两种办法都复制不了：参数就在按钮下面展开，选好了，长按或 Ctrl C 自己复制。
      label.textContent = "没能复制";
      copy.dataset.state = "failed";
      shake(copy);
      exportText.value = json();
      setOpen(true);
      exportText.focus({ preventScroll: true });
      exportText.select();
    }
    timer = window.setTimeout(() => {
      label.textContent = "复制参数";
      delete copy.dataset.state;
    }, 1600);
  });

  q("[data-reset]", panel).addEventListener("click", () => {
    setFeel(DEFAULTS);
    store.clear();
    show(feel());
    applyFeelCss(feel());
  });
}

/** 先用剪贴板接口；不是安全上下文（比如手机用局域网 IP 打开开发服务器）时它不存在，自动退回老办法再试一次。 */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // 退回老办法。
  }
  // 老办法要先把焦点挪进一个临时文本框，用完把焦点还回去，键盘用户不会从页面开头重新走。
  const had = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.top = "0";
  ta.style.left = "0";
  ta.style.opacity = "0";
  ta.style.pointerEvents = "none";
  document.body.append(ta);
  ta.focus({ preventScroll: true });
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  ta.remove();
  had?.focus({ preventScroll: true });
  return ok;
}

/** 只认识的键、只要数字，并且夹在滑块的范围里：本机存的东西可能是旧版本留下的。 */
function pick(saved: Partial<Feel>, params: Map<keyof Feel, Param>): Partial<Feel> {
  const out: Partial<Feel> = {};
  for (const k of Object.keys(DEFAULTS) as (keyof Feel)[]) {
    const v = saved[k];
    const p = params.get(k);
    if (typeof v === "number" && Number.isFinite(v)) out[k] = p ? clamp(v, p.min, p.max) : v;
  }
  return out;
}
