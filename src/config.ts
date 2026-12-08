// 构建时（页面的 frontmatter）和浏览器里（src/site）都要用的站点常量。只有常量，不碰 DOM。

/**
 * 评论登录服务的地址（server/comments，部署在 comments.zjurun.xyz）。构建时给 PUBLIC_COMMENTS_URL 可以换；
 * 给空字符串就关掉：开发时用存在浏览器里的假数据，正式站上不开评论。
 */
export const COMMENTS_SERVICE: string = (import.meta.env.PUBLIC_COMMENTS_URL as string | undefined) ?? "https://comments.zjurun.xyz";

/** 博客的仓库：评论存在它的 Discussions 里。 */
export const REPO = "Anchorite-no/Anchorite-no.github.io";

/** 开不开评论：配了登录服务，或者在本地开发（用假的）。构建时文章页按它决定放不放文末那一块。 */
export const COMMENTS_ON = !!COMMENTS_SERVICE || import.meta.env.DEV;
