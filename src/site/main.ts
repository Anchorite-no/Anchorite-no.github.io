// 每一页都有的东西在这里按顺序接上（Site.astro 引入，一个文档里只跑一次）。这里只装配，各样东西在各自的文件里。
//
// 一样东西怎么接上，按它的性质三选一：
// - 常驻的：这里调它的 initX()。要跟着页面换的（顶栏上的线、读到哪了、记着哪几组开着、去列表的链接）自己靠 onRoute
//   跟上新的一页；挂在 document、window 上听一次就够的（折叠块的开收、打印）不用跟。路由是发出 route 事件的那一个；
//   按下的样子要给换进来的内容再接一次，在这个文件最后。
// - 只在某种页面上有的（文章左边的轴、评论、实验室）：那种页面自己引入脚本。脚本在一个文档里只跑一次，所以它每次
//   换页完（onRoute）都找一下此刻的那一页，是它的就接上，离开时收掉（rail.ts、comments/main.ts、src/lab/main.ts）。
// - 页面里的一小块、一页上可能有好几个的（代码块的换行开关、文章里的演示）：自定义元素，进页面、离开页面时自己起停
//   （live-element.ts）。
// 新页面放进文档之前就要摆好的（哪几组开着、正在开收的框）挂在 src/motion/morph/swap.ts 的 onArrive 上。
//
// 下面的先后有讲究：折叠块的标题要先标上能按（markSummaries），再接按下的样子（initPress）。

import { initPress } from "../motion/press.ts";
import { initRouter, onRoute } from "../motion/route.ts";
import "./code-wrap.ts";
import { guardSummaries, initFold, markSummaries } from "./fold.ts";
import { initGroups } from "./groups.ts";
import { initProgress } from "./progress.ts";
import { initListView } from "./list-view.ts";
import { initSeriesLine } from "./series-line.ts";
import { loadSavedFeel } from "./saved-feel.ts";
import { initNavLine } from "./nav-line.ts";
import { initPrint } from "./print.ts";

loadSavedFeel();
markSummaries();
initPress();
initRouter();
initFold();
initGroups();
initProgress();
initSeriesLine();
initListView();
guardSummaries();
initPrint();
initNavLine();

// 换进来的新内容里，折叠块的标题和按下的样子也要接上。
onRoute(() => {
  markSummaries();
  initPress();
});
