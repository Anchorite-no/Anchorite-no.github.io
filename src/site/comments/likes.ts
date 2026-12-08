// 喜欢：几个人喜欢、这个浏览器喜欢过哪些，点一下心怎么和服务对上。不用登录，登录服务记数（src/lib/thread.ts 的 LikeSet）。
// 点下去先在本地改好、通知各处重画，再去问服务；没点上改回来，把原因交给点的那一处在原地说。

import type { LikeSet, QuoteThread } from "../../lib/thread.ts";
import { emptyThread, threadKey } from "../../lib/thread.ts";
import { changed, type Page } from "./page.ts";

/** 几个人喜欢这样东西（服务给的，加上本地已经改好的）。 */
export function likeCount(p: Page, key: string): number {
  return p.likes.get(key) ?? 0;
}

/** 读者要的那一头：点了还没对上照点的，不然照数据。 */
export function wantedOn(p: Page, key: string): boolean {
  return p.wants.get(key)?.on ?? p.mine.has(key);
}

/** 画出来的数：读者要的那一头和数据不一样时（点了、还没对上），先照点的加减一。 */
export function shownCount(p: Page, key: string): number {
  const mine = p.mine.has(key);
  const on = wantedOn(p, key);
  return likeCount(p, key) + (on === mine ? 0 : on ? 1 : -1);
}

/**
 * 点一下心：读者要的那一头翻过来，同一帧各处照它画；这样东西还没有在对的过程就起一个，把服务对到读者最后要的那一头
 * （对的时候又点了就接着对：等网络时再点就是改主意，不被忽略、不排队一下一下去切，随时可打断、反馈即时）。返回对完的那一刻；
 * 没点上抛出去，点的那一处在原地说（失败在原地说清楚）。
 */
export function flipHeart(p: Page, key: string, ref?: QuoteThread): Promise<void> {
  // 又点了一下：早先没点上的那句话作废（不然按钮已经是喜欢了，旁边还说刚才没点上）。
  p.likeMissed.delete(key);
  p.wants.set(key, { on: !wantedOn(p, key), ref: ref ?? p.wants.get(key)?.ref });
  changed(p, { kind: "heart", id: key });
  let run = p.syncs.get(key);
  if (!run) {
    run = (async () => {
      try {
        for (let w = p.wants.get(key); w && p.mine.has(key) !== w.on; w = p.wants.get(key)) await setHeart(p, key, w.on, w.ref);
      } finally {
        p.wants.delete(key);
        p.syncs.delete(key);
        changed(p, { kind: "heart", id: key });
      }
    })();
    p.syncs.set(key, run);
  }
  return run;
}

/**
 * 读进来的喜欢放进这一篇的数据：数、我喜欢过哪些；被喜欢过、还没有帖子的句子加进来（找回位置要在这之后）。
 * 这一次读开始以后读者动过的（touched，包括还在送的、已经送完的）照本地的：读进来的那份是动之前的。
 */
export function takeLikes(p: Page, set: LikeSet): void {
  const likes = new Map(Object.entries(set.counts));
  const mine = new Set(set.mine);
  for (const key of new Set([...p.touched, ...p.wants.keys()])) {
    likes.set(key, likeCount(p, key));
    if (p.mine.has(key)) mine.add(key);
    else mine.delete(key);
  }
  p.likes = likes;
  p.mine = mine;
  for (const ref of set.quotes) {
    const key = threadKey(ref);
    if (!p.data.quotes.some((t) => t.key === key)) p.data.quotes.push(emptyThread(key, ref));
  }
}

/**
 * 把喜欢设成 on（已经是就什么都不做）。先在本地改（同一帧看得见），失败了改回来再抛出去；成功了用服务给的数
 * （别人同时也点了的话，数跟着对上）。不用登录。
 */
async function setHeart(p: Page, key: string, on: boolean, ref?: QuoteThread): Promise<void> {
  if (p.mine.has(key) === on) return;
  const flip = (v: boolean) => {
    if (v) p.mine.add(key);
    else p.mine.delete(key);
    p.likes.set(key, Math.max(0, likeCount(p, key) + (v ? 1 : -1)));
    changed(p, { kind: "heart", id: key });
  };
  flip(on);
  try {
    const n = await p.api.like(p.post, key, on, ref);
    // 对上了才算动过（读回来的那份照本地的）：没点上的已经改回去了，读回来的那份才是对的。还在送的由 wants 盖住。
    p.touched.add(key);
    if (p.mine.has(key) === on && n !== likeCount(p, key)) {
      p.likes.set(key, n);
      changed(p, { kind: "heart", id: key });
    }
  } catch (e) {
    flip(!on);
    throw e;
  }
}
