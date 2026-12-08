// 这台电脑上记的东西（localStorage）。浏览器禁止存数据时读写都会抛错，这里一律吞掉：读不到当没存过，存不了就只是不记住。

/**
 * 站里在本机存的键，都在这里登记。键名不能改：改了读者这台电脑上已经存下的就读不到了，所以写法不统一也不改。
 * read：读完过哪几篇（src/site/series-line.ts）；listView：首页最后用的是哪种排法（list-view.ts）；
 * feel：在实验室调过的手感（saved-feel.ts，src/lab/panel.ts 往里写）。
 */
export const KEYS = { read: "anchorite:read", listView: "anchorite:list-view", feel: "lab-feel" } as const;

export interface Stored {
  get(): string | null;
  set(v: string): void;
  clear(): void;
}

/** 本机存的一样东西，按键名取。 */
export function stored(key: string): Stored {
  return {
    get() {
      try {
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    set(v) {
      try {
        localStorage.setItem(key, v);
      } catch {
        // 存不了就不记住。
      }
    },
    clear() {
      try {
        localStorage.removeItem(key);
      } catch {
        // 同上。
      }
    },
  };
}

/**
 * 只要字符串的数组：存在本机、记在历史里的东西可能是旧版本留下的，也可能被改坏了，不是数组就当空的，里面不是字符串的不要。
 * 纯函数，测试用。
 */
export function stringList(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}
