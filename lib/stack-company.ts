// 客戶報告裡「積木是誰」那幾頁的資料。全部抄自 stack.com.tw（12-23：成功案例、GEO 服務、AI SEO 文章列表三頁），
// 官網改了要跟著改。官網沒寫的（媒體報導、成立幾年、員工數）不要自己補。

const UP = 'https://stack.com.tw/wp-content/uploads/';

export const CLIENTS: { name: string; img: string }[] = [
  ['Relove', '2026/06/relove_2.webp'], ['Grace Gift', '2026/06/gracegift.webp'], ['Round2', '2026/07/朗貳.webp'], ['Simply 新普利', '2026/06/simply.webp'],
  ['穿透行銷 X-way', '2026/06/穿透.webp'], ['紅杉宅料理', '2026/06/紅杉宅.webp'], ['久大御典品', '2026/06/久大御典品.webp'], ['九日牙醫集團', '2026/06/九日.webp'],
  ['幣聖課', '2026/06/幣勝課.webp'], ['原沐製材所', '2026/06/原沐-1.webp'], ['白金花園酒店', '2026/06/白金.webp'], ['廣昱建築', '2026/06/廣昱.webp'],
  ['穎流行銷', '2026/06/穎流.webp'], ['澤予堂', '2026/06/澤予堂.webp'], ['貝拉醫美診所', '2026/06/貝拉醫美.png'], ['貝恩寵物', '2026/06/貝恩寵物.png'],
  ['美杜莎', '2026/06/美杜莎.png'], ['佛羅倫斯渡假山莊', '2026/06/佛羅倫斯渡假山莊.png'], ['安好食創意早午餐', '2026/06/安好食.webp'], ['耘萱雞肉', '2026/06/耘萱雞肉.png'],
  ['老墨旅遊', '2026/06/老墨.webp'], ['未來美', '2026/06/未來美.webp'], ['美樂淨', '2026/06/美樂淨.webp'], ['研大國際', '2026/06/研大國際.png'],
  ['炬色', '2026/06/炬色.webp'], ['貝恩嬰兒', '2026/06/貝恩嬰兒2.png'], ['FOF', '2026/06/FOF2.webp'], ['同富倉儲', '2026/06/同富倉儲.webp'],
  ['妮娜巧克力', '2026/06/conas.webp'], ['全球探物', '2026/06/全球探物.webp'], ['全球探探', '2026/06/全球探探.webp'],
].map(([name, p]) => ({ name, img: encodeURI(UP + p) }));

// 官網「真實案例」：Google 搜尋的總點擊、曝光、平均點擊率、平均排名
export const CASES = [
  { name: 'Relove', clicks: '23.8 萬', views: '425 萬', ctr: '5.6%', pos: '11.9' },
  { name: 'Round2 Hair Salon', clicks: '17.1 萬', views: '283 萬', ctr: '6%', pos: '7.9' },
  { name: '穿透行銷 X-way', clicks: '4.4 萬', views: '68.6 萬', ctr: '6.4%', pos: '10.9' },
  { name: '全球探物', clicks: '3.42 萬', views: '91.2 萬', ctr: '3.7%', pos: '9.8' },
  { name: '澤予堂', clicks: '2.5 萬', views: '68.6 萬', ctr: '3.6%', pos: '8.5' },
  { name: '大愛眼科', clicks: '1.61 萬', views: '43.8 萬', ctr: '3.7%', pos: '10' },
];

// 專欄裡跟 AI 搜尋有關的 6 篇。「16 家 SEO 公司比較」「國外專家推薦」不放：等於在提案裡幫同業打廣告
export const ARTICLES: { title: string; url: string; img: string }[] = [
  ['2026 SEO 指南：什麼是 SEO？AI 時代不可不知道的布局方法', 'seo2026_starter_guide', '2026/07/businessmen-use-computers-magnifying-glasses-with-ai-search-engine-bars-data-search-optimization-by-artificial-intelligence-technology-ai-search-concept-e1783326350236-768x383.jpg'],
  ['ChatGPT 購物新時代！品牌該如何用 AI 打造新一代購物體驗？', 'chatgpt購物新時代品牌該如何用ai打造新一代購物體驗', '2025/10/虛擬購物助理-e1780463252308-768x384.png'],
  ['2026 SEO 光靠排名已不夠？如何讓內容進入 AIO？', 'seo光靠排名已不夠如何讓內容進入ai-overviews', '2025/09/5094-e1780463142352-768x384.jpg'],
  ['2026 SEO 結合 AI 搶佔商機？掌握搜尋新時代的致勝關鍵', '2026-seo結合ai搶佔商機', '2025/09/AI-SEO-768x384.jpg'],
  ['突破搜尋引擎框架！AEO 是如何顛覆 SEO 的未來遊戲規則？', '突破搜尋引擎框架！aeo是如何顛覆seo的未來遊戲規則', '2024/12/AEO-768x384.webp'],
  ['ChatGPT Search 對 SEO 有影響嗎？', 'chatgpt-search-對-seo-有影響嗎了解-seo-如何應對ai搜尋', '2024/11/ChatGPT-Search-768x384.webp'],
].map(([title, slug, p]) => ({ title, url: encodeURI(`https://stack.com.tw/${slug}/`), img: encodeURI(UP + p) }));

// 官網 2026/10/28 的公告。只寫「入圍」：12-23 查過沒找到獨立媒體報導積木，媒體報導那頁不做
export const AWARD = {
  name: '銀髮陪伴機器人',
  what: '在 LINE 上使用的 AI 服務，有問候圖片生成、用藥提醒、飲食拍照分析、旅遊景點推薦。',
  url: 'https://stack.com.tw/2026_line_biz-solutions_awards/',
  img: encodeURI(UP + '2026/10/LINE-Biz-Solutions-Awards-2026_銀髮陪伴機器人介紹-1024x489.jpg'),
};

export type ModuleName = 'AI 友善內容與結構重構' | 'SEO 關鍵字優化' | '圖片與影音優化' | '影音製作與實測心得' | '品牌實體與 Schema 技術部署' | '網頁設計製作' | '媒體採購' | '反向連結' | '論壇與比價網站曝光' | 'AI 可見度與競爭對手診斷' | 'AI 數據追蹤與達標驗收';
export const MODULES: { group: string; items: { name: ModuleName; desc: string }[] }[] = [
  { group: '內容面', items: [
    { name: 'AI 友善內容與結構重構', desc: '依客人的問題撰寫答案，放在對應的頁面。' },
    { name: 'SEO 關鍵字優化', desc: '關鍵字研究、站內優化、內容規劃。' },
    { name: '圖片與影音優化', desc: '圖片標籤、嵌入影音。' },
    { name: '影音製作與實測心得', desc: '拍攝剪輯、產品實測（需配合廠商）。' }, // 自己沒做、有配合的廠商（12-23 小積木確認）
  ] },
  { group: '技術面', items: [
    { name: '品牌實體與 Schema 技術部署', desc: 'Schema、llms.txt 設定，統一各處的品牌名稱、地址、電話。' },
    { name: '網頁設計製作', desc: '符合 SEO 架構的網站設計與製作。' },
  ] },
  { group: '外部資源', items: [
    { name: '媒體採購', desc: '廣告投放與媒體版位。' },
    { name: '反向連結', desc: '200 多個 DR30 以上的外部網站資源。' },
    { name: '論壇與比價網站曝光', desc: '論壇和比價網站的品牌介紹（需配合廠商）。' }, // 自己沒做、有配合的廠商（12-23 小積木確認）
  ] },
  { group: '診斷與追蹤', items: [
    { name: 'AI 可見度與競爭對手診斷', desc: '用自行開發的工具向多家 AI 提問，分析推薦名單。' },
    { name: 'AI 數據追蹤與達標驗收', desc: '每月出報告，用 Google Search Console 的生成式 AI 數據驗收。' },
  ] },
];
export const MODULE_NAMES = MODULES.flatMap((g) => g.items.map((i) => i.name));
