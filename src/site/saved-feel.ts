// 在实验室调过的手感：存在这台电脑上，整个站都按它来（打开任何一页先读出来），「恢复默认」清掉。
// 实验室和文章在同一个文档里换页，调完去点一篇文章，用的就是调过的手感；刷新以后也还是它，不会一处一个样。

import { applyFeelCss } from "../motion/css.ts";
import { DEFAULTS, setFeel, type Feel } from "../motion/feel.ts";
import { GROUPS } from "../lab/params.ts";

const KEY = "lab-feel";

/** 本机存储：浏览器禁止存数据时读写都会抛错，这里一律吞掉，存不了就只是不记住。 */
export const store = {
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

export type Ranges = Partial<Record<keyof Feel, { min: number; max: number }>>;

/** 实验室滑块的范围。 */
export const RANGES: Ranges = Object.fromEntries(GROUPS.flatMap((g) => g.params).map((p) => [p.key, { min: p.min, max: p.max }]));

/**
 * 只认识的键、只要有限的数字，并且夹在滑块的范围里：本机存的东西可能是旧版本留下的，也可能被改坏了。
 * 纯函数，测试用。
 */
export function pick(saved: unknown, ranges: Ranges): Partial<Feel> {
  const out: Partial<Feel> = {};
  if (!saved || typeof saved !== "object") return out;
  const obj = saved as Record<string, unknown>;
  for (const k of Object.keys(DEFAULTS) as (keyof Feel)[]) {
    const v = obj[k];
    const r = ranges[k];
    if (typeof v === "number" && Number.isFinite(v)) out[k] = r ? Math.min(Math.max(v, r.min), r.max) : v;
  }
  return out;
}

/** 读出存着的手感用上（JS 弹簧和 CSS 曲线都换）。存的东西坏了就清掉。 */
export function loadSavedFeel(): void {
  const raw = store.get();
  if (!raw) return;
  try {
    const got = pick(JSON.parse(raw), RANGES);
    if (!Object.keys(got).length) return;
    setFeel(got);
    applyFeelCss({ ...DEFAULTS, ...got });
  } catch {
    store.clear();
  }
}
