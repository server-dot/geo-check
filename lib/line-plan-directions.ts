// 作戰清單的「大方向」（3～6 個月）：從這次已存的資料用規則推，不另外問 AI、不花錢。
// 每條都要有看得到的依據（AI 原話、引用來源、Google 名次），沒依據就不出。11-30 小積木看過 Relove 手寫版說「很讚」後做成程式。
import type { LinePlan, PlanDirection } from './line-plan-types';
import type { AuditJob } from './geo-audit-jobs';
import { hostnameOf } from './geo-brand-visibility';
import { mentionsBrand } from './brand-forms';
import { planSelfForms } from './line-plan-view';
import { classifyCited, type SourceType } from './geo-source-type';


const isPost = (u: string) => /\/(blog|posts?|articles?|news|column)\//i.test(u) && !/\/(blog)\/(posts|categories|tags)\/?$/i.test(u);
const shortEngine = (e: string) => (e.startsWith('Google') ? 'Google AI 摘要' : e.split(/[ （(]/)[0]);
const top = (m: Map<string, number>, n: number) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => k);

export function buildDirections(plan: LinePlan, report: Partial<AuditJob> = {}): PlanDirection[] {
  const out: PlanDirection[] = [];
  const brand = plan.brand;
  const a = plan.analysis ?? report.recommendVisibility ?? null;
  const lines = [...new Set(plan.keywords.map((k) => k.line))];
  // 這幾條線的代表字：關鍵字的第一個字（外泌體、PDRN）；線名有「臉」就加「臉部」。比對時線名也算
  const face = lines.some((l) => /臉|面部/.test(l));
  const shown = [...new Set([...plan.keywords.map((k) => k.words[0]).filter(Boolean), ...(face ? ['臉部'] : [])])];
  const lineLabel = face ? '臉部保養' : lines.slice(0, 2).join('、') || '這條線';
  const kw2 = plan.keywords.slice(0, 2).map((k) => `「${k.keyword}」`).join('、');
  // 12-09 小積木：「方略卡字一堆、專業東西一堆」→ 標題講要做什麼、why 一句白話；數字、網域都放 evidence（畫面收在「看依據」裡）
  // 不寫：第三方、KOL、引用、通路頁、網域名稱
  const terms = [...shown, ...lines, ...(face ? ['臉'] : [])];
  const knows = (s: string) => terms.some((t) => s.toLowerCase().includes(t.toLowerCase()));

  // 1. AI 介紹你時沒提到這幾條線
  const pf = a?.profile ?? report.recommendVisibility?.profile;
  const intro = pf?.summaries ?? pf?.intros;
  if (pf && intro?.length) {
    const miss = pf.engines.map((e, i) => ({ e: shortEngine(e), s: intro[i] ?? '' })).filter((x) => x.s && !knows(x.s));
    if (miss.length) {
      const title = report.recommendCandidates?.input?.title ?? '';
      out.push({
        title: `讓 AI 知道 ${brand} 有賣${lineLabel}`,
        why: `問 AI「${brand} 是做什麼的」，${pf.engines.length} 家裡有 ${miss.length} 家沒提到${lineLabel}。官網、購物網站、社群上的介紹要講同一套。`,
        evidence: [...miss.map((x) => `${x.e}：「${x.s.slice(0, 60)}${x.s.length > 60 ? '…' : ''}」`), ...(title && !knows(title) ? [`首頁標題「${title}」沒有這幾個字`] : [])],
        check: `AI 介紹 ${brand} 時提到${lineLabel}`,
      });
    }
  }

  // 引用來源分類（只看這次關鍵字的回答）
  const rivals = (a?.names ?? []).filter((n) => !n.isSelf && n.kind !== 'channel');
  const by: Record<SourceType, Map<string, number>> = { self: new Map(), competitor: new Map(), shop: new Map(), media: new Map(), social: new Map(), other: new Map() };
  let answers = 0, named = 0;
  for (const q of plan.analysis?.questions ?? [])
    for (const r of q.results) {
      answers++;
      if (r.namedSelf) named++;
      for (const c of r.citations) {
        const h = hostnameOf(c.url);
        const m = by[classifyCited(h, c.isSelf, rivals)];
        m.set(h, (m.get(h) ?? 0) + 1);
      }
    }
  const sum = (m: Map<string, number>) => [...m.values()].reduce((s, n) => s + n, 0);

  // 2. AI 推薦時引用的是媒體文章，不是官網
  const mediaN = sum(by.media), selfN = sum(by.self);
  const mediaGap = plan.media.filter((m) => m.type === '媒體文章' && !m.mentions.split('、').includes(brand));
  if (answers && mediaN > selfN * 2 && named < answers / 2)
    out.push({
      title: '請部落客、媒體寫文章介紹你',
      why: `AI 推薦${kw2}時，多半是照部落客和媒體的推薦文在講，很少看你的官網。可以寄試用品、邀請評測。`,
      evidence: [`AI 回答時參考媒體文章 ${mediaN} 次、你的網站 ${selfN} 次`, `最常被參考的：${top(by.media, 5).join('、')}`, ...(mediaGap.length ? [`提到對手、沒提到你的媒體頁：${[...new Set(mediaGap.map((m) => `${m.site}（${m.mentions}）`))].slice(0, 4).join('、')}`] : [])],
      check: '3 個月內至少 3 篇外部文章提到你',
    });

  // 3. 社群、論壇上沒有你的討論
  const social = plan.media.filter((m) => m.type !== '媒體文章');
  const socialSelf = social.filter((m) => m.mentions.split('、').includes(brand)).length;
  const forumSelf = plan.forum.filter((f) => mentionsBrand(f.title, planSelfForms(plan))).length;
  if ((social.length && socialSelf < (social.length - socialSelf) / 2) || (plan.forum.length >= 3 && forumSelf === 0))
    out.push({
      title: '請買過的客人分享心得',
      why: `網友在 Dcard、PTT、Threads 討論${lineLabel}時，很少提到你，AI 也會讀這些討論。可以辦試用、請買過的客人留心得（別用假帳號）。`,
      evidence: [
        ...(social.length ? [`社群貼文標題提到對手 ${social.length - socialSelf} 篇、提到你 ${socialSelf} 篇`] : []),
        ...(plan.forum.length ? [`網友在論壇問這些字的 ${plan.forum.length} 篇討論，${forumSelf ? `${forumSelf} 篇` : '都沒'}提到 ${brand}`] : []),
      ],
      check: '論壇和社群搜得到你這條線的心得',
    });

  // 4. AI 叫客人去通路買
  const shopN = sum(by.shop);
  if (shopN >= 3)
    out.push({
      title: '各大購物網站都要上架',
      why: 'AI 常叫人去 momo、蝦皮這類購物網站買。確認你的商品都有上架，商品名和介紹跟官網一樣。',
      evidence: [`AI 回答時參考購物網站 ${shopN} 次`, `最常被參考的：${top(by.shop, 5).join('、')}`],
      check: '主要購物網站搜得到你的商品，名稱一致',
    });

  // 5. 文章：已經有文章排上去就說這條路有效；排不上的字建議之後補文章
  const byPost = plan.keywords.filter((k) => typeof k.rank === 'number' && k.rank <= 5 && k.top.some((t) => t.isSelf && t.rank === k.rank && isPost(t.url)));
  const unranked = plan.keywords.filter((k) => k.rank === null);
  if (byPost.length || unranked.length)
    out.push({
      title: '在官網寫文章回答客人常問的問題',
      why: `${byPost.length ? `你的文章已經讓「${byPost[0].keyword}」排到 Google 第 ${byPost[0].rank}，這招有效。` : `搜${unranked.slice(0, 2).map((k) => `「${k.keyword}」`).join('、')}時，Google 第一頁沒有你。`}每月寫 2 篇，文章裡連到商品頁。`,
      evidence: [...byPost.map((k) => `「${k.keyword}」Google 第 ${k.rank}（文章）`), ...(unranked.length ? [`Google 第一頁沒有你：${unranked.map((k) => k.keyword).join('、')}`] : [])],
      check: '每月 2 篇，連到商品頁',
    });

  // 6. AI 主動講你的違規或誇大宣稱
  const bad = (a?.sentiment?.themes ?? []).filter((t) => t.polarity === 'negative' && /違規|裁處|罰|誇大|宣稱|不實/.test(t.theme + t.quote));
  if (bad.length)
    out.push({
      title: '廣告用詞保守一點',
      why: `AI 介紹 ${brand} 時會主動提到廣告違規的紀錄。之後文案、廣告避開療效字眼。`,
      evidence: bad.slice(0, 2).map((t) => `${shortEngine(t.quoteEngine)}：「${t.quote.slice(0, 60)}${t.quote.length > 60 ? '…' : ''}」`),
      check: 'AI 回答不再新增這類內容',
    });

  return out;
}
