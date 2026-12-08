// 打印时收着的也要印出来：打印前全打开，印完把刚才打开的收回去。文章页标题上面那一组的目录不算正文，照原样印。

export function initPrint(): void {
  let opened: HTMLDetailsElement[] = [];
  addEventListener("beforeprint", () => {
    opened = [...document.querySelectorAll<HTMLDetailsElement>('details:not([open]):not([data-where="post"])')];
    for (const d of opened) d.open = true;
  });
  addEventListener("afterprint", () => {
    for (const d of opened) d.open = false;
    opened = [];
  });
}
