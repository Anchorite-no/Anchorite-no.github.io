// 手感：全站唯一的来源。组件里不写魔法数字，都从这里取。
//
// 初始值是位置 3.0 Hz、颜色 2.6 Hz，在 /lab 里按浏览器的观感重调，定稿后改这里的 DEFAULTS。

export interface Feel {
  /** 位置、尺寸的弹簧频率（Hz）。 */
  move: number;
  /** 颜色、透明度的弹簧频率（Hz）。 */
  calm: number;
  /** 按下那一下的频率（Hz）：按下要比别的都快。 */
  tap: number;
  /** 瞄准点的时间常数（秒）。 */
  aim: number;
  /**
   * 远近：按下是往里推，离眼睛远了，看着就小（sink 小于 1）；悬停时有实体的按钮迎上来一点（float），
   * 拖动时拿起来离眼睛近了（lift），都变大。按下和拿起方向相反，不共用「变大」。都是按钮那么大的东西的比例。
   */
  sink: number;
  float: number;
  lift: number;
  /** 按钮那么大的东西落定时的阻尼比（小于 1 会冲过头一点）。 */
  bounce: number;
  /** 橡皮筋系数。 */
  rubber: number;
  /** 甩出去的减速率（每毫秒）。 */
  decel: number;
  /** 悬停跟手：指针快于这个速度（像素每秒）才加快。 */
  paceFrom: number;
  /** 悬停跟手：最多加快几倍。 */
  paceMax: number;
}

export const DEFAULTS: Feel = {
  move: 3.0,
  calm: 2.6,
  tap: 6.0,
  aim: 0.05,
  sink: 0.96,
  float: 1.02,
  lift: 1.04,
  bounce: 0.55,
  rubber: 0.55,
  decel: 0.998,
  paceFrom: 140,
  paceMax: 24,
};

/** 能落定时冲过头的最大尺寸（像素）：按钮那么大。整行、卡片、面板不晃。 */
export const BOUNCY_MAX = 72;

/** 整行那么宽的东西按下、拿起时只动这么多（相对按钮的幅度）。 */
export const WIDE = 0.25;

/** 不能用的东西被点时轻摇一下：一脚踢出去的速度（像素每秒）、频率、阻尼比。 */
export const SHAKE = { kick: 240, freq: 7, zeta: 0.2 };

/** 键盘推到边界、推不动的东西时，朝墙踢一脚的速度（像素每秒）：被顶一下再回来。 */
export const NUDGE = 600;

/** 橡皮筋能拉的空间 d 占容器的比例。 */
export const ROOM = 0.5;

/**
 * 换栏目时两页横着挪多远（像素）：顶栏上去右边的栏目，新的一页从右边这么远的地方挪进来，旧的往左让开同样远；
 * 回去倒过来。只挪一小段说明方向，不让整页横穿屏幕（大的东西不晃）。打开文章时内容升上来是 ROUTE.rise，
 * 横着要大一点才看得出方向。
 */
export const SIDE = 24;

/** 滚轮拨橡皮筋：拨着的时候用多快的弹簧抹平一格一格的滚轮（Hz）；停手多久算松手（秒）。 */
export const WHEEL = { follow: 14, idle: 0.14 };

/** 悬停跟手：指针速度的低通、指针不动以后速度的衰减、倍数自己的低通（都是秒）。 */
export const HOVER = { speedTau: 0.05, speedDecay: 0.1, paceTau: 0.05 };

/**
 * 换页：离开的那一页原地淡掉的快慢（Hz，比颜色快，免得新旧两页叠在一起太久）；
 * 进来的内容从下面多远升上来（像素）；
 * lag：慢半拍的那一组（data-lag）瞄准点的时间常数多加几秒。同一个频率，只是瞄得慢一点：起步晚、到得晚，
 * 一起动的两组在时间上分开（打开文章时年份和月日一起先到、标题后到），看得出谁跟谁是一个整体。
 * still：动了不到、剩下不到这么多像素，眼睛就当它没动、已经到了。一个整体（data-whole）的各部分按这个对齐
 * 「看着动起来」和「看着停住」的那一刻：路短的那部分起步干脆一点、实际晚一点到（就像三色旗看着等分，实际并不等分）。
 * sharp：起步要干脆的那部分，瞄准点的时间常数最低压到这么多秒；再低，半路被打断时加速度几乎是跳的。
 * slack：半路被打断（掉头、又去了别处）以后，一个整体的各部分要重新对齐「看着停住」的那一刻：按平常的手感最晚
 * 停住的那部分不变，别的放慢去等它，最多慢到平时的这么多倍。谁都不加速（不和全站别处的手感不一样）；
 * 也不放得太慢（太软的弹簧刹不住此刻的速度，会往外飘）。
 * seen：两页里同一个东西，换页那一刻在旧页上、落定时在新页上，都至少有这么几成露在顶栏下面、屏幕里面，才算用户看得见它，
 * 才飞过去。一头看不见就不飞：从屏幕外飞进来是凭空冒出来的（读到一半回列表，标题从顶栏底下冲出来），飞出屏幕就来去不同路。
 */
export const ROUTE = { leave: 6, rise: 12, lag: 0.07, still: 1, sharp: 0.01, slack: 0.5, seen: 0.5 };

/**
 * 卷开（data-unroll）：打开文章时正文从标题底下往下卷开，字不动，动的是看得见的范围。soft：卷开那条边的软边有多高（像素），
 * 一条渐隐的边比一刀切的边像「展开」，不像「擦掉」。
 */
export const UNROLL = { soft: 48 };

/**
 * 文章侧边的轴（src/site/rail.ts）。
 * reach：手离轴多近（像素）算靠近了；sigma：手附近多大范围的横鼓起来（像素，一行 28，正对着的那一行鼓足，
 * 上下相邻的鼓三成多）；grow：正对着手的那一横长出多少（像素：大标题那一横鼓满 29，比读到哪了那一横的 30 短一点，
 * 细线看着比粗线长，这样两条看着才差不多长、细的略短）；idle：窄屏上滚动停下多久（秒）轴淡掉；
 * hold：滚到的那个小标题亮着停多久（秒）再退；settle：跳的时候亮的那一横离目标那一行不到这么多行（速度也小）算到了
 * （一行对应页面几百像素，这样页面差不到半个像素）；edge：字离屏幕左边至少留多少（像素）；
 * fit：左边空白放得下多宽的字（像素，六个字上下）才往左长，不然往右长、盖在正文开头上。
 */
export const RAIL = { reach: 24, sigma: 28, grow: 9, idle: 1, hold: 0.6, settle: 0.0005, edge: 8, fit: 96 };

let current: Feel = { ...DEFAULTS };
const subs = new Set<(f: Feel) => void>();

export function feel(): Feel {
  return current;
}

export function setFeel(patch: Partial<Feel>): void {
  current = { ...current, ...patch };
  for (const fn of subs) fn(current);
}

export function onFeel(fn: (f: Feel) => void): () => void {
  subs.add(fn);
  return () => subs.delete(fn);
}

/**
 * 系统开了「减少动态效果」时，大的空间移动更快到位（频率乘这个数）。不改成淡入淡出：那等于换人。
 * 按下、颜色这些小反馈不受影响。
 */
export function boost(): number {
  if (typeof matchMedia === "undefined") return 1;
  return matchMedia("(prefers-reduced-motion: reduce)").matches ? 3 : 1;
}
