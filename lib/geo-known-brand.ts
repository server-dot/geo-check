// 用品牌名問，這家 AI 認不認得你。
// 12-10 Simply：Perplexity 把品牌講得很清楚，只是引用屈臣氏、PChome，沒引用官網，報告卻寫成「不認得你」。
// 「認得」跟「有沒有引用官網」是兩件事：講的是你（沒認成別人），而且引用了官網或說得出你的品類、產品，就算認得。
export interface BrandCheckLike {
  engine?: string;
  citedSelf: boolean;
  wrongEntity?: string;
}
export interface ProfileLike {
  rows: { cells: { engine: string }[] }[];
}

const short = (e: string) => e.split(/[（(]/)[0].trim();

export function knowsBrand(b: BrandCheckLike, profile?: ProfileLike | null): boolean {
  if (b.wrongEntity) return false;
  if (b.citedSelf) return true;
  const engine = short(b.engine ?? '');
  return !!engine && !!profile?.rows?.some((r) => r.cells.some((c) => short(c.engine) === engine));
}
