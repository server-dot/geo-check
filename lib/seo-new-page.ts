import type { KeywordRank } from './seo-keyword-rank';

// 11-19 小積木：網站沒有對應主題的頁、只能拿首頁來比時，不要叫人把教學塞進首頁，改成「另外寫一篇」。
// 獨立一個檔：畫面也要用（舊報告存的結果沒有標記，打開時現算），seo-keyword-rank.ts 會帶進 node:fs，前端不能 import。
export const isHomeUrl = (u: string): boolean => {
  try {
    // 有些網站首頁會轉到 /zh-TW、/tw 這種語系網址，也是首頁
    return /^(\/(zh|tw|en|ja|jp|ko)([-_][a-z]{2,4})?)?\/*$/i.test(new URL(u).pathname);
  } catch {
    return false;
  }
};

// 首頁自己排進第一頁的不算：排得上就是有對到，照原本的改那頁
export const needsNewPage = (r: Pick<KeywordRank, 'selfRank' | 'selfPage'>): boolean => !r.selfRank && !!r.selfPage && isHomeUrl(r.selfPage.url);
