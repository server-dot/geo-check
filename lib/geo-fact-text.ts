import { parse } from 'node-html-parser';

// 核對「AI 講的品牌資訊對不對」用的官網全文。
// 跟 extractPageFacts 的 mainText 用途不同：那個量的是「不跑 JavaScript 的 AI 爬蟲讀得到什麼」，只留前 2000 字，不能拿來核對事實。
// 12-11 新普利、未來美（91APP）：首頁只剩選單、文章頁 0 字、商品頁前 2000 字是樣板碼，結果官網有寫的「色胺酸」被判成 AI 講錯。
// 很多開店平台把內文放在 <script> 的資料裡再由瀏覽器畫出來，所以畫面文字之外，連 script 裡的中文字串一起收。

const CJK = /[一-鿿]/g;
const cjkCount = (s: string) => (s.match(CJK) ?? []).length;

// script 裡的 HTML 常被跳脫一到兩層（&lt;p&gt;、&amp;nbsp;），還原後再拿掉標籤
function toPlain(s: string): string {
  let t = s.replace(/(<|&lt;)style[\s\S]*?(<|&lt;)\/style(>|&gt;)/gi, ' ');
  for (let i = 0; i < 2; i++) t = parse(t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/<(br|\/p|\/li|\/tr|\/h\d|\/div)[^>]*>/gi, '\n')).textContent;
  return t;
}

const tidy = (s: string) =>
  s
    .replace(/\{\{[^{}]*\}\}/g, ' ')
    .split('\n')
    .map((l) => l.replace(/[\s ]+/g, ' ').trim().replace(/^\/?>\s*/, ''))
    .filter(Boolean);

export function extractFactText(html: string): string {
  const root = parse(html, { blockTextElements: { script: true, style: false, noscript: false } });
  const lines: string[] = [];
  const meta = root.querySelector('meta[name="description"]')?.getAttribute('content');
  const title = root.querySelector('title')?.textContent;
  lines.push(...tidy([title, meta].filter(Boolean).join('\n')));

  const scripts = root.querySelectorAll('script');
  const fromScripts: string[] = [];
  for (const s of scripts) {
    const code = s.textContent;
    if (cjkCount(code) < 20 && !/\\u[4-9a-f][0-9a-f]{3}/i.test(code)) continue;
    for (const m of code.matchAll(/"((?:[^"\\\n]|\\.)*)"/g)) {
      let v: string;
      try {
        v = JSON.parse(`"${m[1]}"`) as string;
      } catch {
        continue;
      }
      if (cjkCount(v) >= 4) fromScripts.push(...tidy(toPlain(v)));
    }
  }

  const body = parse((root.querySelector('body') ?? root).outerHTML.replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<(br|\/p|\/li|\/tr|\/h\d|\/div)[^>]*>/gi, '$&\n'));
  lines.push(...tidy(body.textContent), ...fromScripts);
  return [...new Set(lines)].join('\n');
}

export interface FactPage {
  url: string;
  title: string;
  text: string;
}

// 把官網切成小段，挑跟這則回答字面最接近的幾段給 AI 對（整頁太長，只取開頭會剛好漏掉成分表）
export function relevantPassages(answer: string, pages: FactPage[], first: Set<string>, maxChars = 9000): string {
  const bigrams = (s: string) => {
    const t = s.toLowerCase().replace(/[\s\p{P}]/gu, '');
    const g = new Set<string>();
    for (let i = 0; i < t.length - 1; i++) g.add(t.slice(i, i + 2));
    return g;
  };
  const want = bigrams(answer);
  const chunks: { page: number; text: string; grams: Set<string>; score: number }[] = [];
  pages.forEach((p, page) => {
    let buf = '';
    const flush = () => {
      if (!buf.trim()) return;
      chunks.push({ page, text: buf.trim(), grams: bigrams(`${p.title}\n${buf}`), score: 0 });
      buf = '';
    };
    for (const line of p.text.split('\n')) {
      for (let i = 0; i < line.length; i += 600) {
        const part = line.slice(i, i + 600);
        if (buf.length + part.length > 600) flush();
        buf += `${part}\n`;
      }
    }
    flush();
  });
  // 越少段落出現的詞越有鑑別度（成分名、商品款式），「建議」「可以」這種到處都有的幾乎不算分；再除以長度，長文才不會靠字多贏
  const df = new Map<string, number>();
  for (const c of chunks) for (const x of c.grams) if (want.has(x)) df.set(x, (df.get(x) ?? 0) + 1);
  for (const c of chunks) {
    let hit = 0;
    for (const x of c.grams) if (want.has(x)) hit += Math.log(1 + chunks.length / df.get(x)!) ** 2;
    c.score = (hit / Math.sqrt(c.grams.size + 60)) * (first.has(pages[c.page].url) ? 1.5 : 1); // 回答自己引用的官網頁優先
  }
  const picked: typeof chunks = [];
  let used = 0;
  for (const c of [...chunks].sort((a, b) => b.score - a.score)) {
    if (c.score === 0 || used + c.text.length > maxChars) break;
    picked.push(c);
    used += c.text.length;
  }
  const byPage = new Map<number, string[]>();
  for (const c of picked) byPage.set(c.page, [...(byPage.get(c.page) ?? []), c.text]);
  return [...byPage].map(([i, t]) => `【${pages[i].title || pages[i].url}】${pages[i].url}\n${t.join('\n…\n')}`).join('\n\n');
}
