// 品牌的叫法：哪些寫法出現在文字裡，就確定是在講這一家。
// 12-22 穿透行銷：原本把「Pinpoint 行銷」「ZoomIn Digital」拆成單字比，「行銷」「Digital」全被當成對手標灰底，
// 自己那邊反過來只認全名，AI 只寫「穿透行銷」就沒標黃。叫法一律由 AI 判定後存進報告，這裡只負責比對，不拆字。
// 這支前端也會用，不要 import 會碰到 node:fs 的檔案
import { cleanBrandName, selfShortName } from './geo-self-name';

// 去掉空白和符號再比（「EAT BLISS」↔「EatBLISS」、「X-way」↔「X way」）
export const compact = (s: string) => s.toLowerCase().replace(/[\s\-_.·・]/g, '');

const hostOf = (url: string) => {
  try {
    return new URL(url.startsWith('http') ? url : `https://${url}`).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};

// 網址的主名稱：shop.conas.com.tw → conas、m2.com.tw → m2、foreverrelove.com.tw → foreverrelove（12-04）
// 不抓第一段，免得 shop／tw／m 這種子網域被當成品牌名
export function siteStem(url: string): string {
  const labels = hostOf(url).toLowerCase().split('.').filter(Boolean);
  if (labels.length < 2) return labels[0] ?? '';
  labels.pop();
  if (labels.length >= 2 && /^(com|org|net|edu|gov|co|idv|ac|or|ne|go)$/.test(labels[labels.length - 1])) labels.pop();
  return labels[labels.length - 1] ?? '';
}

// 自家的叫法（已去空白符號）。「有沒有提到你」和回答裡的黃底都用這份，兩邊才不會一個說有、一個沒標
export function selfForms(brandName: string, domain: string, aliases: string[] = []): string[] {
  const b = compact(cleanBrandName(brandName));
  // 品牌短名也算（12-09 Relove：站名是「Relove私密及全身保養 官方網站」，Google 寫「根據 Relove 2026 年私密處清潔整理」沒算到）
  const short = compact(selfShortName(cleanBrandName(brandName)));
  const shortOk = short !== b && ([...short].length >= 3 || /[^\x00-\x7f]{2,}/.test(short));
  const stem = siteStem(domain);
  return [...new Set([...aliases.map(compact), ...(b.length >= 2 ? [b] : []), ...(shortOk ? [short] : []), ...(stem.length >= 4 && !stem.includes('-') ? [stem] : [])])].filter(Boolean);
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const GAP = '[\\s\\-_.·・]*';
const pattern = (form: string) => [...compact(form)].map(esc).join(GAP);
// 對手的英文叫法前後不能再接英數字（「SAT」不能標到「satisfy」）。前面那邊在 splitByBrand 檢查：
// 正則的往前看（lookbehind）舊版 Safari 不支援，整頁會壞掉
const bounded = (form: string) => {
  const c = compact(form);
  return `${pattern(form)}${/[a-z0-9]$/.test(c) ? '(?![a-z0-9])' : ''}`;
};
const longFirst = (xs: string[]) => [...new Set(xs.filter((x) => compact(x).length >= 2))].sort((a, b) => compact(b).length - compact(a).length);

export interface BrandMatcher { re: RegExp | null; hasSelf: boolean }
export function brandMatcher(self: string[], rivals: string[]): BrandMatcher {
  const mine = longFirst(self);
  const others = longFirst(rivals).filter((r) => !mine.some((m) => compact(r).includes(compact(m))));
  const parts = [mine.length ? `(${mine.map(pattern).join('|')})` : '', others.length ? `(${others.map(bounded).join('|')})` : ''].filter(Boolean);
  return { re: parts.length ? new RegExp(parts.join('|'), 'gi') : null, hasSelf: mine.length > 0 };
}

export interface BrandSegment { text: string; who: 'self' | 'rival' | null }
export function splitByBrand(text: string, m: BrandMatcher): BrandSegment[] {
  if (!m.re) return [{ text, who: null }];
  const out: BrandSegment[] = [];
  let last = 0;
  const re = new RegExp(m.re.source, 'gi');
  let hit: RegExpExecArray | null;
  while ((hit = re.exec(text))) {
    const mine = m.hasSelf && hit[1] !== undefined;
    if (!mine && /^[a-z0-9]/i.test(hit[0]) && /[a-z0-9]/i.test(text[hit.index - 1] ?? '')) {
      re.lastIndex = hit.index + 1;
      continue;
    }
    if (hit.index > last) out.push({ text: text.slice(last, hit.index), who: null });
    out.push({ text: hit[0], who: mine ? 'self' : 'rival' });
    last = hit.index + hit[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), who: null });
  return out;
}

// 網域比對用的英文叫法：整段英文連在一起（「ZoomIn Digital」→ zoomindigital、「Summer's Eve」→ summerseve），不拆成 digital。比的時候網域要先拿掉「-」
export function formSlugs(forms: string[]): string[] {
  const latin = forms.map((f) => f.trim().toLowerCase()).filter((f) => /^[\x00-\x7f]+$/.test(f));
  return [...new Set(latin.map((f) => f.replace(/[^a-z0-9]/g, '')))].filter((s) => s.length >= 3);
}
