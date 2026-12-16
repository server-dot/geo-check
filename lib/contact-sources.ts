// 「聯絡積木行銷」按鈕出現在哪幾塊。前後端共用，所以不跟資料庫程式放一起。
export const CONTACT_SOURCES = {
  rivals: '競爭對手分析',
  why: '未被推薦原因',
  keywords: '關鍵字排名',
  seofix: 'SEO 建議做法',
} as const;
export type ContactSource = keyof typeof CONTACT_SOURCES;
