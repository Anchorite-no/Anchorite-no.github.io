// 吸顶的顶栏有多高（像素）：html 的 scroll-padding-top（global.css 里是 --head）。浏览器自己跳锚点时让开它；
// 脚本里跳锚点、算「看得见的那一条」、小条和浮层往上放不放得下，也都让开它。没设就是 0。

export function headOf(): number {
  return parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
}
