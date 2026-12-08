// 写评论的框里那一行说为什么的话：一个对象管着「此刻说的是哪一种」「外面要说的说明、登录那半句」「编辑器没加载出来那句和
// 它的补救入口」，框的别处（加载、登录、发送）只调它的方法，不直接改这些。说哪句、怎么拼在 note-words.ts。

import { pressable } from "../../motion/press.ts";
import { ApiError } from "./api.ts";
import { h } from "./dom.ts";
import { grow, type Lift } from "./grow.ts";
import { failedLine, joinNotes, clearsOnTyping, signinPlan, type NoteKind, type Why } from "./note-words.ts";

/** 补救的入口：按钮上的字、点了做什么，放在这句话后面（失败在原地说清楚）。 */
export type Remedy = [string, () => void];

const whyOf = (x: unknown): Why => (x instanceof ApiError ? x : null);

export interface Note {
  /** 此刻说的是哪一种；没在说是 null。 */
  kind(): NoteKind | null;
  /** 说这一句（空串是收回去）。action：补救的入口。 */
  say(msg: string, kind?: NoteKind | null, action?: Remedy): void;
  /** 编辑器加载好了：加载失败那句收掉；之前有说明（字是从哪儿搬过来的）的，说明回来。 */
  loaded(): void;
  /** 编辑器里改了字（content 变了）：说明、登录那半句都不要了；canClear 时那一行也收。 */
  edited(canClear: boolean): void;
  /** 替身里改了字：说明、登录那半句都不要了；canClear 时没发出去、说明、登录的话收掉，加载失败那句留着。 */
  typed(canClear: boolean): void;
  /** 登好了（这里、别处的框）：说「点登录」的那句不对了，收回去；接在说明后面的，只收那半句。 */
  signedIn(): void;
  /** 又去登录了：上一次没登上、没发出去的那句收回（重新来了）；字是从哪儿搬过来的那句说明留着。 */
  signingIn(): void;
  /** 没登录上（x：出的错）。返回 true：要当场轻摇「登录」（话已经说过了，见 note-words.ts 的 signinPlan）。 */
  signinFailed(x: unknown): boolean;
  /** 没发出去（见 Composer.failed）。 */
  failed(x: unknown, earlier: boolean, needsLogin: () => boolean): void;
  /** 外面要框里说一句（见 Composer.note）。 */
  note(msg: string, login?: boolean): void;
}

/**
 * err：那一行；lift：它长出来、收回去时框（回复框是「回复」那一行）留在屏幕里（grow.ts 的 Lift）。
 * 出来时从 0 高长出来、去掉时收回去（框跟着它长、缩，不一下跳一行）；收到一半又要说，从此刻掉头长回来。
 * 只在内容真的变了时才去掉（光标挪一下不算，话还没读完）。
 */
export function makeNote(err: HTMLElement, lift: Lift): Note {
  let errShown = false;
  let errKind: NoteKind | null = null;
  /**
   * 外面要框里说的：note 是说明（字是从哪儿搬过来的、刚才没发出去），loginNote 是登录的事（没登录上、登录过期了），
   * 两句都有就接着说。加载失败的话盖过它们时记着，加载好了放回来；读者改了字就都不要了；登好了只收登录那半句，
   * 说明留着（字为什么在这里，登没登上都还是那样）。
   */
  let note = "";
  let loginNote = "";
  /**
   * 编辑器没加载出来那句和它的补救入口：别的话要接在它后面说时，按原样再说一遍。loadPlus：后面接着「没登录上」
   * （signinFailed），重新点登录、登好了就收回那半句（unsayLoadLogin）。
   */
  let loadSaid: [string, Remedy | undefined] = ["", undefined];
  let loadPlus = false;
  /** action：补救的入口，放在这句话后面（失败在原地说清楚）。 */
  const setErr = (msg: string, kind: NoteKind | null = null, action?: Remedy) => {
    errKind = msg ? kind : null;
    if (kind === "load") {
      loadSaid = [msg, action];
      loadPlus = false;
    }
    if (msg) {
      err.replaceChildren(msg);
      if (action) {
        const b = h("button", { type: "button", class: "cm-link", "data-press": true }, [action[0]]);
        pressable(b);
        b.addEventListener("click", action[1]);
        err.append(" ", b);
      }
      if (!errShown) {
        errShown = true;
        grow(err, 1, undefined, lift);
      }
    } else if (errShown) {
      errShown = false;
      grow(
        err,
        0,
        () => {
          if (!errShown) err.textContent = "";
        },
        lift,
      );
    }
  };
  /** 把说明、登录那半句说出来。编辑器没加载出来那句正说着：先不盖它（补救是「刷新」，网回来还要自己再去拿），记着，加载好了再说。 */
  const unsayLoadLogin = () => {
    if (errKind === "load" && loadPlus) setErr(loadSaid[0], "load", loadSaid[1]);
  };
  const sayNotes = () => {
    if (errKind === "load") return;
    const { msg, kind } = joinNotes(note, loginNote);
    setErr(msg, kind);
  };

  return {
    kind: () => errKind,
    say: setErr,
    loaded() {
      if (errKind === "load") {
        errKind = null;
        sayNotes();
      }
    },
    edited(canClear) {
      note = loginNote = "";
      // 发送中不收（发出去、没发出去那一下自己会说）；登录中改了字照样收。
      if (canClear) setErr("");
    },
    typed(canClear) {
      note = loginNote = "";
      if (canClear && clearsOnTyping(errKind)) setErr("");
    },
    signedIn() {
      loginNote = "";
      if (errKind === "login") sayNotes();
      unsayLoadLogin();
    },
    signingIn() {
      loginNote = "";
      if (errKind === "login" || errKind === "send") sayNotes();
      unsayLoadLogin();
    },
    signinFailed(x) {
      const plan = signinPlan(whyOf(x), errKind === "load" ? loadSaid[0] : null);
      if (!plan) return false;
      if ("shake" in plan) return true;
      if ("say" in plan) {
        loginNote = plan.say;
        sayNotes();
        return false;
      }
      const said = loadSaid;
      setErr(plan.append, "load", said[1]);
      // 记着的还是那句本身：再没登上一次，接的还是这一句，不越接越长。
      loadSaid = said;
      loadPlus = true;
      return false;
    },
    failed(x, earlier, needsLogin) {
      const line = failedLine(whyOf(x), earlier, needsLogin);
      if (!line) return;
      if (!earlier) return setErr(line.msg, line.login ? "login" : "send");
      if (line.login) loginNote = line.msg;
      else note = line.msg;
      sayNotes();
    },
    note(msg, login) {
      if (login) loginNote = msg;
      else note = msg;
      sayNotes();
    },
  };
}
