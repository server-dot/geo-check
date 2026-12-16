import { isAdmin } from './auth';
import { crawlersOnly, geminiPermission } from './geo-ai-crawlers';
import type { AuditJob } from './geo-audit-jobs';
import { buildCategories5, computeOverallScore } from './geo-score';
import { tallyCitedDomains } from './geo-cited-domains';
import { buildDiagnosis, GATE_SYMBOL, VERDICT_LABEL, VERDICT_STATE } from './geo-diagnosis';
import { sortByOrder } from './geo-audit-rules';
import { SITE_NAME } from '@/lib/site';

// ── GEO：報告的 AI 可讀版（Markdown）─────────────────────
// 這份報告整頁在講「AI 讀不讀得到你的內容」：可讀字數、選單佔比、JS 空殼、
// llms.txt。但報告本身是一個 React 頁面，內容全靠前端渲染出來——AI 爬蟲抓下去
// 只會拿到一坨骨架，等於我們自己就是自己檢測項目的反例。這個模組把同一份
// 結果輸出成純 Markdown，讓報告頁能提供一個「AI 讀得到」的版本。
//
// 刻意不做的事：不吃網域當網址（/md/example.com 那種），只吃 job id。
// job id 是隨機的、一小時就過期，等於只有拿到報告的人看得到自己那一份——
// 別人的健檢結果不該因為知道網域就被翻出來。
//
// 分數算法跟畫面共用 geo-score.ts，不在這裡重算一遍，避免兩邊數字對不上。

const STATUS_LABEL: Record<string, string> = { ok: '正常', warn: '可優化', fail: '需處理' };

const BOT_STATUS_LABEL: Record<string, string> = {
  allowed: '可存取',
  blocked: '被擋',
  unknown: '無法判定',
  mismatch: '政策允許但實測被擋',
};

function esc(text: string): string {
  // 表格欄位裡的 | 會把欄位切開，換行會把列切開
  return text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

export function buildReportMarkdown(job: AuditJob): string {
  const engine = job.engine;
  const audit = job.result;
  const locked = !job.email || !isAdmin(job.email); // 私人帳號不給建議，跟網頁版一致（lib/report-lock.ts）
  const host = job.url.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const out: string[] = [];

  out.push(`# ${host}｜AI 搜尋能見度健檢報告`);
  out.push('');
  out.push(`> 檢測網址：${job.url}　·　檢測時間：${new Date(job.createdAt).toISOString()}　·　工具：${SITE_NAME}（geo.stack.com.tw）`);
  out.push('');
  out.push(
    '_這是同一份報告的純文字版，給 AI 與其他程式讀。內容與畫面上的報告一致，' +
      '數值都是這次實際量到的；AI 引擎的回答會隨時間與問法變動，屬於當下快照，不是趨勢。_',
  );
  out.push('');

  if (!engine) {
    out.push('這份健檢還沒跑完，暫時沒有結果可以輸出。');
    return out.join('\n');
  }

  // ── 總分 ──
  // 11-04 GEO／SEO 拆開後，內容、結構化、技術、品牌四類只在 SEO 健檢跑；GEO 報告畫面不出總分，
  // 這裡照算會變成 (100＋0＋0＋0＋0)÷5＝20 分 F 級（11-17 aiqkangber），所以只有 SEO 報告才輸出。
  if (job.kind === 'seo') {
    const categories = buildCategories5(engine, audit);
    const overall = computeOverallScore(categories);
    const counts = { ok: 0, warn: 0, fail: 0 };
    for (const c of categories) {
      counts.ok += c.ok;
      counts.warn += c.warn;
      counts.fail += c.fail;
    }

    out.push('## 總分');
    out.push('');
    out.push(`- 總分：${overall.score} / 100（${overall.grade} 級・${overall.gradeLabel}）`);
    out.push(`- 項目統計：正常 ${counts.ok} 項、可優化 ${counts.warn} 項、需處理 ${counts.fail} 項`);
    out.push(`- 算法：五個分類各自的通過率平均（${categories.map((c) => c.passRate).join('＋')}）÷ ${categories.length}`);
    out.push('');
    out.push('| 分類 | 通過率 | 正常 | 可優化 | 需處理 |');
    out.push('| --- | --- | --- | --- | --- |');
    for (const c of categories) out.push(`| ${c.name} | ${c.passRate} | ${c.ok} | ${c.warn} | ${c.fail} |`);
    out.push('');
  }

  // ── AI 爬蟲存取（實測，不是只讀 robots.txt）──
  out.push('## AI 爬蟲存取權限');
  out.push('');
  out.push(`規則來源：${engine.robotsUrl}${engine.robotsNote ? `（${esc(engine.robotsNote)}）` : ''}`);
  out.push('');
  out.push('判定方式：先讀 robots.txt 的規則，政策允許的再用該爬蟲的 User-Agent 實際發一次請求對照。「政策允許但實測被擋」代表 robots.txt 寫允許、但 WAF／CDN 實際擋下了。');
  out.push('');
  out.push('| 爬蟲 | User-Agent | 判定 | 依據 |');
  out.push('| --- | --- | --- | --- |');
  for (const b of crawlersOnly(engine.results)) {
    out.push(`| ${esc(b.label)} | ${esc(b.ua)} | ${BOT_STATUS_LABEL[b.status] ?? b.status} | ${esc(b.matchedRule)} |`);
  }
  out.push('');

  const gemini = geminiPermission(engine.results);
  if (gemini) out.push(gemini, '');

  // ── 內容使用授權 ──
  if (engine.contentSignals) {
    const cs = engine.contentSignals;
    const yn = (v: string) => (v === 'yes' ? '允許' : v === 'no' ? '不允許' : '未表態');
    out.push('## 內容使用授權（Content Signals）');
    out.push('');
    for (const i of cs.items) out.push(`- ${i.label}：${yn(i.value)}（${i.meaning}）`);
    if (cs.raw) out.push(`- 原始宣告：\`${esc(cs.raw)}\``);
    if (!cs.declared) out.push('- 這個網站三項都還沒表態，等於留給各家 AI 引擎自己認定要不要這樣用你的內容。');
    out.push('');
  }

  // ── llms.txt ──
  out.push('## llms.txt');
  out.push('');
  if (engine.llmsTxt.exists === null) out.push('讀不到（可能被 WAF 擋下），無法判定有沒有部署。');
  else if (!engine.llmsTxt.exists) out.push('沒有部署 llms.txt。');
  else {
    const q = engine.llmsTxt.quality;
    out.push(`已部署，${q?.status === 'ok' ? '格式完整' : '內容單薄'}，共 ${q?.links.length ?? 0} 個連結、${q?.charCount ?? 0} 字。`);
    if (q?.advice) out.push('', esc(q.advice));
  }
  out.push('');

  // ── AI 讀到的內容 ──
  if (engine.visibility) {
    const v = engine.visibility;
    out.push('## AI 讀到的內容');
    out.push('');
    out.push(`- 可讀字數：${v.textLength} 字（正文 ${v.substantiveChars} 字、選單／標籤 ${v.furnitureChars} 字）`);
    out.push(`- 原始 HTML 長度：${v.htmlLength}、\`<script>\` 數量：${v.scriptCount}`);
    out.push(`- 頁面標題：${esc(v.title)}`);
    if (v.description) out.push(`- 頁面描述：${esc(v.description)}`);
    if (v.h1.length > 0) out.push(`- H1：${v.h1.map(esc).join('／')}`);
    if (v.jsonLdTypes.length > 0) out.push(`- 結構化資料型別：${v.jsonLdTypes.join('、')}`);
    out.push('', esc(v.summary));
    out.push('');
  }

  // ── AI 認不認得你 ──
  if (engine.brandVisibility.length > 0) {
    out.push('## AI 認不認得你（實際去問）');
    out.push('');
    for (const r of engine.brandVisibility) {
      out.push(`### ${r.engine}`);
      out.push('');
      out.push(`- 判定：${r.wrongEntity ? `AI 認成別人（${esc(r.wrongEntity)}）` : r.citedSelf ? '引用了你自己的網站' : '沒有引用你自己的網站'}`);
      out.push(`- 問題：${esc(r.query)}`);
      out.push('');
      out.push('回答原文：');
      out.push('');
      out.push(r.answer.split('\n').map((l) => `> ${l}`).join('\n'));
      if (r.truncated) out.push('', '（回答太長，只收到這裡）');
      out.push('');
      if (r.citations.length > 0) {
        out.push('引用來源：');
        out.push('');
        for (const c of r.citations) out.push(`- ${c.isSelf ? '★ ' : ''}[${esc(c.title)}](${c.url})`);
        out.push('');
      }
    }
  }

  // ── 推薦題（AI 推不推你）──
  const rec = job.recommendVisibility;
  if (!rec && job.recommendCandidates) {
    out.push('## AI 推不推薦你（推薦題）');
    out.push('');
    out.push('推薦題還沒問：要在網頁版報告的「推薦題表現」選題目問 AI，才會有推薦排名、競爭對手和未被推薦原因。');
    out.push('');
  }
  if (rec) {
    out.push('## AI 推不推薦你（推薦題）');
    out.push('');

    // 未被推薦原因，跟網頁版同一套（lib/geo-diagnosis.ts）
    const d = buildDiagnosis(job.engine?.brandVisibility ?? [], rec, rec.profile ?? job.brandInsights?.profile);
    out.push(`### 未被推薦原因：${d.conclusion}`);
    out.push('');
    out.push(`${GATE_SYMBOL[d.recognition.state]} ${d.recognition.line}`);
    out.push('');
    out.push('| 推薦題 | 原因 | AI 推你 | 你網站上最接近的頁 | AI 推了誰 |');
    out.push('|---|---|---|---|---|');
    for (const r of d.rows) {
      const page = r.match
        ? `${GATE_SYMBOL[VERDICT_STATE[r.match.verdict]]} ${VERDICT_LABEL[r.match.verdict]}${r.match.pageUrl ? `：${esc(r.match.pageTitle || r.match.pageUrl)} ${r.match.pageUrl}` : ''}`
        : '? 沒比對出來';
      out.push(`| ${esc(r.question)} | ${GATE_SYMBOL[r.reason.state]} ${r.reason.title}：${esc(r.reason.detail)}${r.reason.said ? `最接近的頁${esc(r.match?.pageTitle ? `「${r.match.pageTitle.split(/[｜|]/)[0].trim()}」` : '')}：${esc(r.reason.said)}。` : ''}${!locked && r.reason.advice ? `**建議**：${esc(r.reason.advice)}` : ''} | ${r.named > 0 ? '✓' : '✗'} ${r.named}/${r.total} 次 | ${page} | ${r.rivals.join('、') || '—'} |`);
    }
    out.push('');
    out.push(d.thirdPartyNote);
    out.push(d.recencyNote);
    out.push('');
    out.push(
      `這 ${rec.questions.length} 題是使用者從候選題勾的：附出處的是網友在論壇問過的問題，其他是 AI 讀首頁產生的或使用者自己寫的；題目裡沒有品牌名。` +
        `知道有人這樣問，不代表很多人這樣問，不是搜尋量。提問時間：${rec.askedAt}。`,
    );
    out.push('');
    out.push(`- ${rec.totalAnswers} 次回答中，有 ${rec.namedSelfCount} 次把你寫進答案。`);
    out.push(
      `- 另有 ${rec.citedSelfCount - rec.namedSelfCount} 次，你的網址只出現在引用清單裡、答案正文沒提到你` +
        `（「被引用」不等於「被推薦」——搜尋型模型一個回答會列十幾筆查過的來源）。`,
    );
    if (rec.names.length > 0) {
      out.push('');
      out.push('AI 在回答裡點名推薦的對象（依被點名次數排序）：');
      out.push('');
      out.push('| 名稱 | 次數 | 引擎 | 是不是你 |');
      out.push('| --- | --- | --- | --- |');
      for (const n of rec.names) out.push(`| ${esc(n.name)} | ${n.count} | ${n.engines.join('、')} | ${n.isSelf ? '是' : '' } |`);
    }
    out.push('');
    for (const q of rec.questions) {
      out.push(`### 「${esc(q.question)}」`);
      out.push('');
      if (q.source) {
        out.push(`出自 ${q.source.site} 網友：[「${esc(q.source.title)}」](${q.source.link})`);
        out.push('');
      }
      for (const r of q.results) {
        out.push(
          `**${r.engine}**：推薦 ${r.namedSelf ? '🟢 答案裡推薦了你' : '🔴 答案裡沒推薦你'}｜引用 ${r.citedSelf ? '有你的網站' : '沒有你的網站'}`,
        );
        out.push('');
        out.push(r.answer.split('\n').map((l) => `> ${l}`).join('\n'));
      if (r.truncated) out.push('', '（回答太長，只收到這裡）');
        out.push('');
        if (r.citations.length > 0) {
          out.push('引用來源：' + r.citations.map((c) => `${c.isSelf ? '★ ' : ''}${c.url}`).join('、'));
          out.push('');
        }
      }
    }

    const cited = tallyCitedDomains(
      rec.questions.flatMap((q) => q.results.map((r) => ({ keyword: q.question, citations: r.citations }))),
    );
    if (cited.length > 0) {
      out.push('### 這些題目底下，AI 引用了哪些網站');
      out.push('');
      out.push('| 網域 | 被引用次數 | 出現在幾題 | 是不是你 |');
      out.push('| --- | --- | --- | --- |');
      for (const d of cited.slice(0, 20)) out.push(`| ${d.domain} | ${d.count} | ${d.keywords.length} | ${d.isSelf ? '是' : ''} |`);
      out.push('');
    }
  }

  // ── 深度健檢 ──
  if (audit && audit.length > 0) {
    out.push('## 深度健檢逐項結果');
    out.push('');
    out.push(`爬取 ${job.progress.crawled} 頁，共 ${audit.length} 項。`);
    out.push('');
    for (const c of sortByOrder(audit)) {
      out.push(`### ${STATUS_LABEL[c.status] ?? c.status}｜${esc(c.item)}`);
      out.push('');
      out.push(`- 分類：${c.category}｜影響層級：${c.level}`);
      out.push(`- 現況：${esc(c.advice)}`);
      if (c.impact) out.push(`- 影響：${esc(c.impact)}`);
      if (c.evidence) out.push(`- 量到的值：${esc(c.evidence)}`);
      if (c.technical && !locked) out.push(`- 技術細節：${esc(c.technical)}`);
      if (c.details && c.details.length > 0) {
        out.push(`- 有問題的頁面（共 ${c.details.length} 頁，列前 10 筆）：`);
        for (const d of c.details.slice(0, 10)) out.push(`  - ${d.url}：${esc(d.note)}`);
      }
      out.push('');
    }
  }

  out.push('---');
  out.push('');
  out.push(`報告由 ${SITE_NAME} 產出：https://geo.stack.com.tw`);
  out.push('');
  return out.join('\n');
}
