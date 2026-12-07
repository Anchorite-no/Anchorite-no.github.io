// 文章侧边的轴：每个小标题一横（大标题长一点，小一级的短一点），一行一横、等距排紧，手挪一小段就能从头扫到尾。
// 轴是拿来快速跳的，所以每一行从上到下整行都能点（比旁边的字还高一圈），行和行之间没有点不到的缝；
// 只有手底下的那一行长出这一节的标题字，出了字就一定点得到。
// 亮的那一横是读到哪了，跟着滚动连续地走；滚到点哪一行会去的地方，它就正好落在那一行上（见 hereAt）。
// 手靠近：附近几横鼓起来（照手的高度直接算，一比一；鼓不鼓是一根弹簧）。
// 点一行（或者它的字）：亮的那一横按行走一根弹簧滑到那一行，页面跟着它滚过去，记一条历史，到了那个小标题亮一下再退；
// 后退、前进也这样滚回去。
// 窄屏上贴着左边、平常淡着，滚动时出来、停下一会儿淡掉。手指比一横粗、横上又没有字，所以窄屏上一节是一个小点，
// 整串是一个开关：点一下展开成带字的目录（每个点挪到自己那一行，旁边长出节名），点哪行跳哪行，同时收回成一串点。
// 没有 JS 时它就是一列锚点链接，照样一行一行排好。
// 打开文章时这一列（‹ 和轴）整块一起浮上来（data-unroll="whole"，见 src/motion/morph.ts），和正文同时、晚出发一点。
// 这一列最上面是回列表的 ‹（宽屏才有，点下去怎么回去见 src/motion/route.ts）：悬停时和横一样长出字，字往哪边长
// 也按这一列量。没有轴的文章这一列只有它。
//
// 文章页自己引入这个脚本（换页时由路由补进来），每次换进来（route 事件）找这一页的轴初始化，离开时收掉。

import { hereAt, scrollAt, spreadStops, swell } from "../motion/axis.ts";
import { boost, feel, RAIL } from "../motion/feel.ts";
import { run } from "../motion/loop.ts";
import { raisedHere, yieldScroll } from "../motion/raise.ts";
import { anchorTop, pushJump, setScroller } from "../motion/route.ts";
import { Spring } from "../motion/spring.ts";

let stop: (() => void) | null = null;

/** 单独按下时不滚动、也不挪焦点的键。 */
const MODIFIERS = new Set(["Shift", "Control", "Alt", "Meta"]);

/** 到了：那个小标题亮一下，过一会儿退掉（颜色的变化是 CSS）。 */
function light(head: HTMLElement): void {
  head.setAttribute("data-arrived", "");
  setTimeout(() => head.removeAttribute("data-arrived"), RAIL.hold * 1000);
}

function init(): void {
  stop?.();
  stop = null;
  const rail = document.querySelector<HTMLElement>("main[data-swap] [data-rail]");
  if (!rail) return;
  const ac = new AbortController();
  const on = { signal: ac.signal, passive: true };
  rail.style.setProperty("--rail-grow", `${RAIL.grow}px`);

  // 这一列在页面最顶上时离页面顶多远：轴就吸在这个高度（prose.css 的 --rail-top），滚到哪都不动。
  // 按排版一层层加 offsetTop，不按屏幕上的位置：换页时这一列和整页带着 translate 浮上来，屏幕上的位置差着那一截。
  // 上面的东西变高变矮（一组的目录开收、字体晚到、窗口变了）页面也跟着变高变矮，下面的 ResizeObserver 会重量。
  let top = NaN;
  const settle = () => {
    let y = 0;
    for (let e: HTMLElement | null = rail; e; e = e.offsetParent instanceof HTMLElement ? e.offsetParent : null) y += e.offsetTop;
    if (y === top) return;
    top = y;
    rail.style.setProperty("--rail-top", `${y}px`);
  };
  // 字往左长，左边空白够不够：不够就往右长、盖在正文开头上（data-tight）。横的字从这一列长出来，按这一列量。
  // 窗口变了、滚动条出来或者没了（栏跟着挪半个滚动条），都重量；页面只是变高（折叠块开收）时量出来一样，不写。
  let room = NaN;
  const fit = () => {
    settle();
    const now = Math.max(rail.getBoundingClientRect().left - RAIL.edge, 0);
    if (now === room) return;
    room = now;
    rail.style.setProperty("--room", `${room}px`);
    rail.toggleAttribute("data-tight", room < RAIL.fit);
  };
  fit();
  const sized = new ResizeObserver(fit);
  sized.observe(document.documentElement);
  const marks = initMarks(rail, on);
  stop = () => {
    ac.abort();
    sized.disconnect();
    marks?.();
  };
}

/** 轴本身（这一篇有两个以上小标题才有）。返回收掉它的办法。 */
function initMarks(rail: HTMLElement, on: { signal: AbortSignal; passive: boolean }): (() => void) | null {
  const prose = rail.parentElement?.querySelector<HTMLElement>(".prose");
  const inner = rail.querySelector<HTMLElement>("[data-rail-inner]");
  const list = rail.querySelector<HTMLElement>(".rail-marks");
  const here = rail.querySelector<HTMLElement>("[data-rail-here]");
  const toggle = rail.querySelector<HTMLButtonElement>("[data-rail-toggle]");
  if (!prose || !inner || !list || !here || !toggle) return null;
  const ticks = [...rail.querySelectorAll<HTMLAnchorElement>("a[data-rail-tick]")];
  const heads = ticks.map((a) => document.getElementById(decodeURIComponent(a.hash.slice(1))));

  /** 正在跳：亮的那一横在行上走的弹簧、要去第几行、到了亮哪个小标题、上一帧把页面放在了哪。 */
  let jump: { r: Spring; goal: number; head: HTMLElement | null; set: number } | null = null;

  // 读到哪了：每一行的落点先量好（末尾滚不到顶的几行分开），滚动时只查表。正文的高度变了（图片、公式晚到、窗口变了）就重量；
  // 正文下面变了（评论晚到、评论框展开）也要重量：末尾几行的落点和「滚到底」都按整页能滚多远算，只看正文的话，
  // 评论读进来页面长了 400，在底部点轴，跳的第一帧按旧的页面高度起步，一下跳 458 像素。
  // 跳的时候亮的那一横由跳来画，这里不管。
  let stops: number[] = [];
  let max = 0;
  // 离底不到一像素就算到底：滚动的位置按屏幕的物理像素取整（缩放 150% 时最多只滚得到 2157.33），量到的高度却是整数。
  const reading = () => hereAt(scrollY >= max - 1 ? max : scrollY, stops, max);
  // 亮的那一个此刻在第几行（连续的）：窄屏展开时按它把读到的那一节留在原来那个点旁边。
  // 画出来的 = 读数 + 偏移。读数一比一：不在跳时是滚动查表，在跳时是跳的那根弹簧。落点表换了（评论晚到、页面长了），
  // 同一个滚动位置对应的行变了，读者却没动：差的那一截记进偏移（画出来的位置、速度、加速度都不变），偏移由一根弹簧从静止起步
  // 带回 0。滚动、点轴、换表，偏移都接着走，不清掉、不重起：画出来的从不一帧跳过去。
  let at = 0;
  let base = 0;
  const off = new Spring(0);
  const drawHere = () => {
    at = base + off.x;
    here.style.setProperty("--at", at.toFixed(4));
  };
  const offTick = (dt: number): boolean => {
    const f = feel();
    off.step(0, f.move * boost(), dt, { aim: f.aim / boost() });
    const done = off.settled(0, 0.0005);
    if (done) off.hold(0);
    drawHere();
    return !done;
  };
  /** 读数换了坐标（落点表换了）：画出来的不动，差的那一截记进偏移。 */
  const rebase = (to: number) => {
    off.shift(base - to);
    base = to;
    drawHere();
    run(offTick);
  };
  const mark = () => {
    if (jump) return;
    base = reading();
    drawHere();
  };
  /** 第 row 行附近，每一行对应页面多少像素（按这一张落点表）。 */
  const pxPerRow = (row: number, s: number[], m: number) => (scrollAt(row + 0.001, s, m) - scrollAt(row - 0.001, s, m)) / 0.002;
  const place = () => {
    const was = { stops, max };
    max = Math.max(document.documentElement.scrollHeight - innerHeight, 0);
    stops = spreadStops(
      heads.map((h) => (h ? anchorTop(h) : 0)),
      max,
    );
    const first = !rail.hasAttribute("data-placed");
    rail.setAttribute("data-placed", "");
    if (jump) {
      if (Math.abs(scrollY - jump.set) > 1) {
        // 跳到一半正文变高了（上面的图片、公式晚到，浏览器为了不让字跳会自己挪一下滚动）：按新的落点接着跳，
        // 不当成用户接管了。
        window.scrollTo({ top: scrollAt(jump.r.x, stops, max), behavior: "instant" });
        jump.set = scrollY;
      } else {
        // 下面变了（评论晚到），页面没挪：只换坐标系，页面不动，亮的那一横从此刻对应的那一行接着走，最后照样停在
        // 那一行的新落点上。按新落点把页面放一次，页面这一帧会凭空跳一截。
        // 速度也一起换：弹簧走的是行，末尾几行每一行对应的像素跟着页面长了（长 400 时多一倍多），行速度不变的话
        // 页面一帧从 35 像素变成 85。按新旧两张表在此刻这一行每行多少像素的比，把行速度、瞄准点离此刻的那一截一起缩放，
        // 页面的速度、加速度都接得上。
        // 亮的那一横画在跳的弹簧上，行号、行速度换了它也跟着换：差的那一截、差的那点速度都记进偏移，画出来的
        // 位置、速度、加速度都不跳，再由偏移的弹簧带回去。
        const r = jump.r;
        const x = reading();
        const k = pxPerRow(r.x, was.stops, was.max) / (pxPerRow(x, stops, max) || 1);
        const lead = r.aim - r.x;
        const v0 = r.v;
        r.shift(x - r.x);
        if (Number.isFinite(k) && k > 0) {
          r.v *= k;
          r.aim = r.x + lead * k;
        }
        rebase(x);
        // 加速度也接上：临界阻尼弹簧的加速度是 w²(瞄准点 − 位置) − 2wv，跳的弹簧那两样都缩了 k 倍，
        // 缩掉的速度、缩掉的那一截瞄准点都补进偏移，画出来的位置、速度、加速度三样都不突变。
        off.v += v0 - r.v;
        off.aim += lead - (r.aim - r.x);
      }
      return;
    }
    const to = reading();
    if (first) return mark();
    if (Math.abs(to - base) >= 0.0005) rebase(to);
  };
  place();
  const watch = new ResizeObserver(place);
  watch.observe(prose);
  watch.observe(document.documentElement);
  addEventListener("resize", place, on);

  // 滚动：亮的那一横跟着走；窄屏上醒过来，停下一会儿再淡掉（淡入淡出是 CSS）。手指按在轴上也算醒着。
  // 看得见就点得到：淡掉的半路还点得到（data-lit），淡完了才点不到。
  // 淡完了没有，等淡出的过渡结束时看一眼（不逐帧去读）；键盘焦点在轴上时 CSS 让它亮着，不会淡，也就一直点得到。
  // 展开着的时候一直看得见（CSS 按 data-open），不淡、不收点得到。
  let sleep = 0;
  const unlit = () => {
    if (rail.hasAttribute("data-awake") || rail.hasAttribute("data-open")) return;
    if (parseFloat(getComputedStyle(inner).opacity) < 0.02) rail.removeAttribute("data-lit");
  };
  inner.addEventListener("transitionend", unlit, on);
  // 转屏、拖窗口跨过窄屏的断点时淡出的过渡会被取消，等不到 transitionend：窗口一变就再看一眼，不留一块看不见却点得到的地方。
  addEventListener("resize", unlit, on);
  const wake = () => {
    rail.setAttribute("data-awake", "");
    rail.setAttribute("data-lit", "");
    clearTimeout(sleep);
    sleep = window.setTimeout(() => {
      rail.removeAttribute("data-awake");
      unlit();
    }, RAIL.idle * 1000);
  };
  // 展开着时用户自己滚了页面（手指拖、键盘、拖滚动条）：收回去。跳的时候是我们在滚，不算；跳完以后还会来一个
  // 滚动事件，所以跳的每一帧都把「展开时页面在哪」挪到此刻。
  let openAt = 0;
  addEventListener(
    "scroll",
    () => {
      mark();
      // 评论区长高、页面跟着往上挤的那几下不是读者滚的：窄屏上的轴不醒（醒了说不出为什么）。
      if (!raisedHere()) wake();
      if (unfold && !jump && Math.abs(scrollY - openAt) > 2) setOpen(false, false);
    },
    on,
  );
  rail.addEventListener("pointerdown", wake, on);

  // 手靠近：附近几横鼓起来，照手的高度一比一地算；靠没靠近是一根弹簧。出字只看手在不在那一行上（CSS 的 :hover）。
  // 靠近按横那一块量，不算上面的 ‹：手放在 ‹ 上，横不鼓。
  const close = new Spring(0);
  let want = 0;
  let y = 0;
  const draw = () => {
    // 先把每一行的高度都量完再写，不读一个写一个（不然每写一次都逼浏览器重排一次）。
    const ys = ticks.map((a) => {
      const r = a.getBoundingClientRect();
      return r.top + r.height / 2;
    });
    ticks.forEach((a, i) => a.style.setProperty("--grow", (close.x * swell(ys[i] - y, RAIL.sigma)).toFixed(3)));
  };
  const tick = (dt: number): boolean => {
    const f = feel();
    close.step(want, f.move * boost(), dt, { aim: f.aim / boost() });
    draw();
    return !close.settled(want, 0.001);
  };
  document.addEventListener(
    "pointermove",
    (e) => {
      if (e.pointerType !== "mouse") return;
      const r = list.getBoundingClientRect();
      const by = RAIL.reach;
      const over = (e.target as Element | null)?.closest?.("a[data-rail-tick]");
      const inside = e.clientX >= r.left - by && e.clientX <= r.right + by && e.clientY >= r.top - by && e.clientY <= r.bottom + by;
      want = inside || (over instanceof HTMLAnchorElement && rail.contains(over)) ? 1 : 0;
      y = e.clientY;
      draw();
      run(tick);
    },
    on,
  );
  document.documentElement.addEventListener(
    "pointerleave",
    () => {
      want = 0;
      run(tick);
    },
    on,
  );

  // 跳：亮的那一横按行走一根弹簧（和标题飞过去同一个手感：起步慢、中间快、到了减速），不管每一节多长，它在轴上的
  // 速度都一样，不会一节快一节慢；页面每一帧滚到「它在第几行」反算出来的地方（scrollAt），两边始终对得上，页面在长的
  // 一节里滚得快、短的一节里滚得慢。半路点别的行：从此刻的位置和速度转去新的那一行。半路用户自己滚（滚轮、手指、键盘、
  // 按下、拖滚动条）：立刻撒手，页面归用户，亮的那一横此刻就在读到哪了的位置上，接着跟着滚动走，不跳。
  const letGo = () => {
    if (!jump) return;
    jump = null;
    mark();
  };
  const fly = (dt: number): boolean => {
    const j = jump;
    if (!j) return false;
    // 页面不在上一帧放的地方：有人滚了它（拖滚动条这类没有输入事件的），撒手。
    if (Math.abs(scrollY - j.set) > 1) {
      letGo();
      return false;
    }
    const f = feel();
    j.r.step(j.goal, f.move * boost(), dt, { aim: f.aim / boost() });
    const done = j.r.settled(j.goal, RAIL.settle);
    const row = done ? j.goal : j.r.x;
    window.scrollTo({ top: scrollAt(row, stops, max), behavior: "instant" });
    j.set = scrollY;
    openAt = scrollY;
    base = row;
    drawHere();
    if (fold.x > 0.0005) drawFold();
    if (!done) return true;
    jump = null;
    if (j.head) light(j.head);
    return false;
  };
  const go = (row: number, head: HTMLElement | null) => {
    // 评论区正在长、页面正跟着往上挤（src/motion/raise.ts）：读者点了轴，页面归这一跳，那边撒手、跳完以前也不再跟。
    // 不然两边每帧都滚页面、都把对方当成读者接手了，点了像没点到。
    yieldScroll();
    if (jump) {
      jump.r.release(jump.r.v);
      // 换表时搬进偏移的那一截「往旧目标去的劲」也一起放掉：两根加起来，和没换过表时整体掉头一样，不往旧方向多冲一截。
      off.release(off.v);
      jump.goal = row;
      jump.head = head;
    } else {
      jump = { r: new Spring(reading()), goal: row, head, set: scrollY };
    }
    run(fly);
  };
  // 在横上按（改去别的行）不算接管；按开关、别处都算。
  const takeover = (e: Event) => {
    if (!(e.target instanceof Node && list.contains(e.target))) letGo();
  };
  for (const type of ["wheel", "touchstart", "keydown", "pointerdown"]) addEventListener(type, takeover, on);

  // 窄屏的开关。开到几成是一根弹簧（--q），行高、底板、节名的深浅都由 CSS 按它算；随时可以掉头，从此刻的位置和速度接着走。
  // 读到的那一节留在原来那个点旁边：展开那一刻亮的那个点在第 anchor 行，行高从 --gap 变成此刻的行高，它就往下
  // 多走了 anchor ×（行高 − --gap），整串往上挪回这么多；底板出了屏幕（顶栏底下、屏幕底）就整体挪回来。
  // 按展开那一刻算，不按此刻读到哪：点了一行，跳的同时收回去，整串还是收回到展开时的地方（来去同路），
  // 每个点都只朝一个方向走，不会先被跳着的读数拽上去再落下来。
  const narrow = matchMedia("(max-width: 960px)");
  const fold = new Spring(0);
  let unfold = 0;
  let gap = 0;
  let bar = 0;
  let anchor = 0;
  // 放不下、目录里面要滚的时候，展开、收起的一路上目录滚到哪由这里管（managed）：读到的那一节（第 middle 行）待在中间
  // （centered），再加上接管那一刻差的那一点（bias）。差的只随开到几成变：从接管时的 q0 往两头缩到 0，开足时正好居中，
  // 收回到起点时回到接管时的位置；半路掉头还在同一条路上，速度不突变。只有从静止起步、手碰过目录以后才重新记差多少。
  // 手一碰目录就归手。展开途中键盘焦点走进目录的某一行（pin）：不再居中，改成把那一行钉在它此刻在目录里的高度，
  // 行怎么长高它都不被挤出去；钉在哪等浏览器把它滚进来以后（下一帧）再量。
  let managed = false;
  let bias = 0;
  let q0 = 0;
  let middle = 0;
  let pin = -1;
  let pinY = NaN;
  /** 目录里面滚到哪，第 middle 行正好在中间（按此刻的行高和留白；滚不到的那部分浏览器会夹住）。 */
  const centered = (step: number, pad: number) =>
    Math.min(Math.max(pad + middle * step - list.clientHeight / 2, 0), Math.max(list.scrollHeight - list.clientHeight, 0));
  /** 从此刻接着管目录滚到哪：记下此刻和「该在的地方」差多少（这一帧不跳）。 */
  const takeScroll = () => {
    const step = ticks[0].getBoundingClientRect().height;
    bias = list.scrollTop - centered(step, 4 + 4 * fold.x);
    q0 = fold.x;
    managed = true;
  };
  const drawFold = () => {
    const q = fold.x;
    rail.style.setProperty("--q", q.toFixed(4));
    if (q <= 0.0005) {
      rail.style.removeProperty("--shift");
      return;
    }
    const step = ticks[0].getBoundingClientRect().height;
    const top = inner.getBoundingClientRect().top;
    // 上下的留白也跟着从 4 长到 8，多出来的那点一起挪回去。
    const pad = 4 + 4 * q;
    const lo = bar + 8 - top;
    const hi = innerHeight - 8 - list.offsetHeight - top;
    const shift = Math.max(Math.min(-anchor * (step - gap) - (pad - 4), hi), lo);
    rail.style.setProperty("--shift", `${shift.toFixed(2)}px`);
    if (pin >= 0) {
      const row = pad + (pin + 0.5) * step;
      if (Number.isNaN(pinY)) pinY = row - list.scrollTop;
      // 钉的是这一行的正中；贴着上下沿的行往两头长高时，整行连同留白还要在看得见的范围里。
      const edge = pad + pin * step;
      list.scrollTop = Math.min(Math.max(row - pinY, edge + step + pad - list.clientHeight), edge - pad);
    } else if (managed && list.scrollHeight > list.clientHeight + 1) {
      const k = q >= q0 ? (q0 < 1 ? (1 - q) / (1 - q0) : 0) : q / q0;
      list.scrollTop = centered(step, pad) + bias * k;
    }
  };
  const folding = (dt: number): boolean => {
    const f = feel();
    fold.step(unfold, f.move * boost(), dt, { aim: f.aim / boost() });
    const done = fold.settled(unfold, 0.0005);
    if (done) {
      fold.x = unfold;
      fold.v = 0;
    }
    drawFold();
    if (done) {
      managed = false;
      pin = -1;
    }
    return !done;
  };
  // 收着的时候行只有一个点那么高、看不见字，交给开关；键盘和读屏也只走开关（宽屏上一横一横照常能走到）。
  const syncInert = () => list.toggleAttribute("inert", narrow.matches && !unfold);
  syncInert();
  rail.setAttribute("data-foldable", "");
  /** 开或收。`keyed`：是键盘收的，焦点要是在目录里，交回开关（不然随着目录收起就丢了）。 */
  const setOpen = (open: boolean, keyed: boolean) => {
    const to = open ? 1 : 0;
    if (to === unfold) return;
    if (open) openAt = scrollY;
    // 从静止起步才重新认「读到的那一节」；半路掉头是同一程，沿用原来的，回到展开时的那个地方。
    if (fold.x <= 0.0005 && open) {
      const root = getComputedStyle(document.documentElement);
      gap = parseFloat(getComputedStyle(rail).getPropertyValue("--gap")) || 0;
      bar = parseFloat(root.getPropertyValue("--head")) || 0;
      anchor = at;
      middle = at;
      managed = false;
    }
    unfold = to;
    // 从静止起步、或者手刚碰过目录、刚钉过焦点那一行：从此刻接着管目录滚到哪。正在管着的（半路掉头）不重记。
    pin = -1;
    if (!managed && narrow.matches) takeScroll();
    // 瞄准点从此刻出发：掉头时只带着速度，不留「还想往原处去」的那股劲。
    fold.release(fold.v);
    rail.toggleAttribute("data-open", open);
    toggle.setAttribute("aria-expanded", String(open));
    if (!open && keyed && list.contains(document.activeElement)) toggle.focus({ preventScroll: true });
    syncInert();
    wake();
    run(folding);
  };
  toggle.addEventListener("click", (e) => setOpen(!unfold, e.detail === 0), on);
  // 手碰到目录（滚轮、手指、键盘）：目录滚到哪归手，不再一帧一帧拽回去。
  const hands = () => {
    managed = false;
    pin = -1;
  };
  for (const type of ["wheel", "touchstart", "pointerdown"]) list.addEventListener(type, hands, on);
  // 键也算手：Tab 的 keydown 先清掉旧的钉，接着来的 focusin 再钉新的那一行；方向键、翻页键滚目录不被拽回去。
  // 单按 Shift、Ctrl 这类不滚也不挪焦点的键不算（按着 Shift 等 Tab 的时候，那一行还钉着）。
  list.addEventListener("keydown", (e) => (MODIFIERS.has(e.key) ? undefined : hands()), on);
  // 键盘焦点走进目录的某一行、还在展开（行还在长高）：钉住这一行（见上）。手点的链接也会拿到焦点，那是手，不钉。
  // 已经停下了就交给浏览器自己滚进来。
  list.addEventListener(
    "focusin",
    (e) => {
      const a = (e.target as Element | null)?.closest?.("a[data-rail-tick]");
      const i = a instanceof HTMLAnchorElement ? ticks.indexOf(a) : -1;
      if (i < 0 || !narrow.matches || !a?.matches(":focus-visible") || Math.abs(fold.x - unfold) <= 0.0005) return hands();
      managed = false;
      pin = i;
      pinY = NaN;
    },
    on,
  );
  // 收回去：手放到别处（不是目录、不是开关）、滚轮、Esc。
  const shut = (e: Event) => {
    if (!unfold) return;
    if (e instanceof KeyboardEvent) {
      if (e.key === "Escape") setOpen(false, true);
      return;
    }
    // 目录里的滚轮是在滚目录（放不下的时候），不收。
    if (e.target instanceof Node && (list.contains(e.target) || toggle.contains(e.target))) return;
    setOpen(false, false);
  };
  for (const type of ["wheel", "keydown", "pointerdown"]) addEventListener(type, shut, on);
  // 窗口拖宽、转屏跨过断点：宽屏上没有开关，直接收起（布局整个换了，不是同一个东西在动）。
  narrow.addEventListener(
    "change",
    () => {
      if (!narrow.matches && unfold) {
        unfold = 0;
        fold.hold(0);
        rail.removeAttribute("data-open");
        toggle.setAttribute("aria-expanded", "false");
        drawFold();
      }
      syncInert();
    },
    on,
  );

  // 点一行：记一条历史，跳过去，到了那个小标题亮一下。带修饰键、中键的照浏览器的来。
  rail.addEventListener(
    "click",
    (e) => {
      const a = (e.target as Element | null)?.closest?.("a[data-rail-tick]");
      if (!(a instanceof HTMLAnchorElement) || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const i = ticks.indexOf(a);
      const head = heads[i];
      if (i < 0 || !head) return;
      e.preventDefault();
      pushJump(head.id, stops[i]);
      go(i + 0.5, head);
      // 窄屏：跳的同时收回成一串点，亮的那个点一路跟着滚动走到那一节。
      if (unfold) setOpen(false, e.detail === 0);
    },
    { signal: on.signal },
  );
  // 同一页里后退、前进：怎么跳过去的就怎么滚回来（来去同路），回到的是那时滚到的地方，不亮。
  setScroller((top) => {
    go(hereAt(top >= max - 1 ? max : top, stops, max), null);
    return true;
  });

  return () => {
    watch.disconnect();
    clearTimeout(sleep);
    setScroller(null);
    jump = null;
  };
}

init();
addEventListener("route", init);
