// 首页两种排法（按时间 /、按文件夹 /folders/，src/components/ListSwitch.astro）选了哪种记在本机：去列表的链接
// （站名、顶栏的「文章」、文章页的 ‹、404 页的「回到文章列表」）都去那一种。没有 JS、本机存不了时就是按时间。
// 只改链接指向哪，不拦点击：前进后退、新标签页照常；去列表时「身后有列表就退回去」（src/motion/route.ts）也照常，
// 因为身后那一条列表多半就是上次选的那一种。

const KEY = "anchorite:list-view";
const PATHS: Record<string, string> = { time: "/", folders: "/folders/" };

function preferred(): string {
  try {
    return PATHS[localStorage.getItem(KEY) ?? ""] ?? "/";
  } catch {
    return "/";
  }
}

/** 页面上去列表的链接（不算切换排法的那两个）指向选的那一种。 */
function apply(): void {
  const to = preferred();
  for (const a of document.querySelectorAll<HTMLAnchorElement>('a[href="/"], a[href="/folders/"]')) {
    if (a.dataset.listView === undefined) a.setAttribute("href", to);
  }
}

export function initListView(): void {
  document.addEventListener(
    "click",
    (e) => {
      const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[data-list-view]") : null;
      if (!a) return;
      try {
        localStorage.setItem(KEY, a.dataset.listView ?? "time");
      } catch {
        // 存不了就不记，下次还是按时间。
      }
      apply();
    },
    true,
  );
  apply();
  addEventListener("route", apply);
}
