// 「未被推薦原因」網頁版。11-13 小積木：「這頁的重點是我要知道原因」「不要跟推薦題表現搞混，這就是在講原因（初步）」
// 「這題是哪題，總體還是很不直觀」「怎麼又回到原點」（只是把「最接近的頁」換句話說，不是原因）「最好加一些圖例說明」。
// 每題回答「AI 為什麼推別人」，只用 AI 實際留下的東西：
//   1. 你網站上有沒有在回答這題的頁（lib/geo-diagnosis.ts 的判斷）
//   2. 建議：你那頁具體要補什麼
//   3. AI 自己說的推薦理由：回答原文裡講到第一名對手的一句話，原文照引
// 11-17 小積木：「AI 參考了誰」拿掉比較乾淨；燈號標題（△你有相關的頁…）也拿掉，只在沒有頁時寫一句。
// 推你幾次、AI 推了誰的排名屬於「推薦題表現」，不放這裡。只講現象，不寫解法。

import type { ReactNode } from "react";
import type { QuestionReason } from "@/lib/geo-content-match";
import { type Diagnosis } from "@/lib/geo-diagnosis";
import { LockStrip } from "./LockStrip";
import { shortEngine, type BrandTable, type RecommendLike } from "./ReportOverview";

type Answer = { engine: string; answer?: string };

// 回答原文裡第一句講到這個對手的話（去掉 Markdown 記號、引用編號）
// 頁名：標題「｜」前那段；首頁標「官網首頁」，不然大家不知道是哪一頁
export function pageName(url: string, title: string, brand = ""): string {
  let home = false;
  try {
    home = new URL(url).pathname.replace(/\/$/, "") === "";
  } catch {}
  // 「客服 AI 自動回覆 — LINE/IG 訊息接到 GPT，FAQ 自動處理」只留破折號前那段（11-17 小積木：整串貼出來看不懂）
  // 標題把品牌名放最前面（「穿透行銷X-way｜數位廣告投放」）時取下一段，不然每頁都叫品牌名（12-23）
  const flat = (x: string) => x.replace(/\s/g, "").toLowerCase();
  const parts = title.split(/[｜|]|\s[—–-]\s/).map((x) => x.trim()).filter(Boolean);
  const t = parts.find((x) => flat(x) !== flat(brand)) ?? parts[0] ?? url;
  return home ? `官網首頁「${t}」` : `「${t}」`;
}

// 優先挑有講「為什麼」的句子（主打、適合、特色、成分…），標題列、只有品牌名的那種不要
// 打分：句子裡有品牌名 +4；講別人怎麼看它（推薦、排行、媒體、醫師、口碑）+2；講產品特色 +1；衛教提醒（諮詢、不要、避免）-2
const STRONG = /推薦|排行|No\.?\s?1|第一|媒體|醫師|婦產科|口碑|評價|熱銷|認證|得獎|銷售/i;
const WEAK = /主打|特色|成分|配方|溫和|低敏|弱酸|專為|適合|強調|因為|理由|款式|無皂鹼|不含|添加|標示|擅長|專精|提供|案例/;
const ADVICE = /諮詢|就醫|不要|避免|應該先/;
// 提醒、轉介句不是推薦理由（11-17 Relove：「這個品牌不是台灣品牌…如果你不限定也可以列入比較」
// 「知名品牌通常設有護理指南，例如賽吉兒官網，可從中了解…」被當成 AI 推賽吉兒的理由）
const HEDGE = /不是.{0,8}品牌|如果你|如果您|不限定|也可以列入|可從中|通常設有|可參考|可以參考/;

// forms：這家的叫法（AI 判定）。舊報告還沒補到時才退回拆字
export function rivalQuote(answers: Answer[], rival: string, forms?: string[]): { text: string; engine: string } | null {
  const keys = (forms ? forms : [...(rival.match(/[\u4e00-\u9fff]{2,}/g) ?? []), ...(rival.match(/[A-Za-z][A-Za-z0-9.&'-]{2,}/g) ?? [])]).map((k) => k.toLowerCase());
  if (keys.length === 0) return null;
  let fallback: { text: string; engine: string } | null = null;
  let best: { text: string; engine: string; score: number } | null = null;
  for (const a of answers) {
    // 段落：以 Markdown 標題、或頂層編號（「3. 賽吉兒」）切段——品牌名那行跟底下的說明（就算中間空一行）算同一段
    const paras = (a.answer ?? "")
      .split(/\n(?=#{1,4}\s|\d+[.、]\s|\*\*\d+[.、])/)
      .map((para) =>
        para
          .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
          .replace(/\(\[[^\]]*\]\([^)]*\)\)/g, "")
          .replace(/\[\d+\]/g, "")
          .replace(/[*#>`_]/g, "")
          // Markdown 表格：一列當一句，格子用「；」接起來，分隔線那列丟掉
          .split("\n")
          .map((line) => (line.includes("|") ? line.split("|").map((c) => c.trim()).filter((c) => c && !/^[-:\s]+$/.test(c)).join("；") : line))
          .join("\n"),
      );
    for (const para of paras) {
      if (!keys.some((k) => para.toLowerCase().includes(k))) continue;
      const sentences = para
        .split(/[。！？!?\n]/)
        .map((t) => t.replace(/^\s*(?:[-•]|\d+[.、)])\s*/, "").replace(/^[^：:]{0,20}[：:]\s*$/, "").trim())
        .filter((t) => [...t].length >= 12);
      // 理由句要嘛自己有品牌名，要嘛這段很短、開頭就是這個品牌（品牌名一行、說明下一行的寫法），免得抓到別家的理由
      // 句子主角是別人、對手只是被順帶舉例的不算（「屈臣氏 Watsons：…例如 SUMMER'S EVE 舒摩兒」
      // 「婦產科醫師：常受邀於各品牌（如婦潔、賽吉兒）」）：冒號前的主詞沒有對手，或對手只出現在「例如／如」後面
      const about = (t: string) => {
        const low = t.toLowerCase();
        const at = Math.min(...keys.map((k) => low.indexOf(k)).filter((i) => i >= 0));
        if (!Number.isFinite(at)) return false;
        const colon = t.search(/[：:]/);
        if (colon >= 0 && colon <= 25 && at > colon) return false;
        const eg = t.search(/例如|（如|\(如|包括/);
        return !(eg >= 0 && eg < at);
      };
      const ownPara = para.length <= 700 && about(para.trim().slice(0, 40));
      for (const t of sentences) {
        if (!about(t) && !ownPara) continue;
        // 品牌那段裡的句子（品牌名一行、說明在下面）也算在講它，給 1 分
        const score =
          (about(t) ? 4 : ownPara ? 1 : 0) + (STRONG.test(t) ? 2 : 0) + (WEAK.test(t) ? 1 : 0) - (ADVICE.test(t) ? 2 : 0) - (HEDGE.test(t) ? 3 : 0);
        // 只有品牌名、沒講理由的句子（「賽吉兒 SAUGELLA：菁萃潔浴凝露」）不算
        if (score < (about(t) ? 5 : 2)) continue;
        if (!best || score > best.score) best = { text: t.length > 90 ? `${t.slice(0, 90)}…` : t, engine: a.engine, score };
      }
      // 沒有講理由的句子時退而求其次：品牌名那句；如果那句只是標題（短），把下一句接上去
      const fi = sentences.findIndex(about);
      if (!fallback && fi >= 0) {
        const first = sentences[fi];
        const t = [...first].length <= 30 && sentences[fi + 1] ? `${first}：${sentences[fi + 1]}` : first;
        // 備案也不收提醒、轉介句：寧可寫「只列了名字」，不要把提醒當理由
        if (HEDGE.test(t)) continue;
        fallback = { text: t.length > 90 ? `${t.slice(0, 90)}…` : t, engine: a.engine };
      }
    }
  }
  return best ? { text: best.text, engine: best.engine } : fallback;
}


const q = (words: string[]) => words.map((w) => `「${w}」`).join("");

function PageLink({ url, title, brand }: { url: string; title: string; brand: string }) {
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="report-table-link font-semibold">
      {pageName(url, title, brand)}
    </a>
  );
}

// 七種原因（12-24，判斷在 lib/geo-reasons.ts）：每種一句證據＋一個建議。只寫「可能原因」，不寫「補了就會被推」
const REASON_LABEL: Record<QuestionReason["kind"], string> = {
  misfit: "題目不適合你",
  "no-page": "沒有對應的頁",
  mismatch: "內容不對題",
  thin: "內容不夠具體",
  topic: "網站主題不夠清楚",
  proof: "缺第三方佐證",
  weight: "網站權重不夠",
};
const engineList = (xs: string[]) => [...new Set(xs.map((x) => shortEngine(x)))].join("、");

function reasonText(r: QuestionReason, page: ReactNode): { fact: ReactNode; todo: ReactNode; tags?: string[] } {
  switch (r.kind) {
    case "misfit":
      return { fact: `AI 推的是${r.pushed}，你做的是${r.yours}。`, todo: `換一題，題目直接問「${r.yours}」。` };
    case "no-page":
      return { fact: "你的網站沒有講這件事的頁。", todo: "新增一頁，直接回答這個問題。" };
    case "mismatch":
      return { fact: <>題目問到{q(r.labels)}，{page} 沒有提到。</>, todo: <>有做的話，在 {page} 寫出來：</>, tags: r.labels };
    case "thin":
      return { fact: <>{engineList(r.engines)} 讀過你的網站但沒推你；它講別家時有這些，{page} 沒寫。</>, todo: <>有的話，寫進 {page}：</>, tags: r.items.map((x) => x.label) };
    case "topic":
      return { fact: `直接問 ${r.asked} 家 AI 你是做什麼的，沒有一家提到「${r.service}」。`, todo: `在首頁和服務頁清楚寫出你有做「${r.service}」。` };
    case "proof":
      return { fact: "AI 介紹別家時講到這些，你的網站沒有。", todo: "有類似的就放上網站：", tags: [...new Set(r.items.map((x) => x.label))] };
    case "weight":
      return { fact: `${engineList(r.engines)} 回答時沒讀到你，Google 搜這題前 10 名也沒有你的網站。`, todo: "長期累積：多寫這個主題的內容，並請合作夥伴、客戶的網站連到你。" };
  }
}

function ReasonList({ reasons, page }: { reasons: QuestionReason[]; page: ReactNode }) {
  return (
    <div className="mt-4 grid gap-3 md:grid-cols-2">
      {reasons.map((r) => {
        const { fact, todo, tags } = reasonText(r, page);
        return (
          <div key={r.kind} className="rounded-lg border border-line bg-paper px-4 py-3">
            <p className="text-[17px] font-bold text-ink">{REASON_LABEL[r.kind]}</p>
            <p className="mt-1 text-[15px] leading-7 text-ink2">{fact}</p>
            <div className="mt-2 border-t border-line pt-2">
              <p className="text-[14px] font-semibold text-[var(--goldInk)]">建議</p>
              <p className="text-[16px] font-semibold leading-7 text-ink">{todo}</p>
              {tags && (
                <ul className="mt-1 flex flex-wrap gap-2">
                  {tags.map((t) => (
                    <li key={t} className="rounded-full border border-lime bg-card px-3 py-1 text-[15px] font-semibold text-ink">{t}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// 整頁最上面：每種原因各幾題，先看哪個最多
function ReasonSummary({ all }: { all: QuestionReason[][] }) {
  const counts = (Object.keys(REASON_LABEL) as QuestionReason["kind"][])
    .map((k) => ({ k, n: all.filter((rs) => rs.some((r) => r.kind === k)).length }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n);
  if (!counts.length) return null;
  const max = counts[0].n;
  return (
    <section className="rounded-xl border border-line bg-card p-5">
      <h3 className="text-[18px] font-bold text-ink">可能原因</h3>
      <p className="text-[14px] text-ink3">每題最多列 2 個</p>
      <ul className="mt-3 space-y-2">
        {counts.map(({ k, n }) => (
          <li key={k} className="flex items-center gap-3 text-[16px] text-ink">
            <span className="w-36 shrink-0 font-semibold">{REASON_LABEL[k]}</span>
            <span className="h-2.5 flex-1 rounded-full bg-paper"><span className="block h-full rounded-full bg-lime" style={{ width: `${(n / max) * 100}%` }} /></span>
            <span className="mono w-12 shrink-0 text-right">{n} 題</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

// 11-17 小積木：「最接近的頁：「私密潔淨系列」，介紹私密潔淨系列產品 誰看得懂」「整體排版文字都要調整」
// 每題三段：一句話講為什麼沒推你（直接講缺什麼）→ AI 推對手的原話當證據 → 可以怎麼做（條列）
// table 留在參數型別：呼叫端照傳，之後要再加回參考網站不用改呼叫端
// 12-11 小積木：「盡量圖像化、emoji、字少是大原則，或是細節收合」
// 第一眼：題目 → 各家 ✓✗ → 短原因 → AI 推了誰 → 要改哪頁、寫哪幾類；完整說明、AI 原話、每點怎麼寫收進「看細節」
const ENGINE_HOST: [string, string][] = [
  ["Perplexity", "perplexity.ai"],
  ["ChatGPT", "chatgpt.com"],
  ["Google", "google.com"],
  ["Gemini", "gemini.google.com"],
];
function EngineChip({ name, state }: { name: string; state: "yes" | "no" | "none" }) {
  const host = ENGINE_HOST.find(([k]) => name.startsWith(k))?.[1];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[14px] font-semibold ${state === "yes" ? "border-ok text-ok" : state === "no" ? "border-fail text-fail" : "border-line text-ink2"}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {host && <img src={`https://www.google.com/s2/favicons?domain=${host}&sz=64`} alt="" width={16} height={16} />}
      {name.replace(" AI 摘要", "")} {state === "yes" ? "✓ 有推你" : state === "no" ? "✗ 沒推你" : name === "Google AI 模式" ? "沒查到" : "沒出 AI 摘要"}
    </span>
  );
}

// locked：私人帳號只看一句原因和 AI 推了誰，細節和建議換成聯絡我們（12-16）
export function DiagnosisCards({ d, rec, table, locked }: { d: Diagnosis; rec: RecommendLike; table: BrandTable; locked?: boolean }) {
  const brand = table.rows.find((b) => b.isSelf)?.name.replace(/（你）$/, "") ?? "";
  const items = d.rows
    .map((r, qi) => ({ r, qi }))
    .filter(({ r }) => r.reason.kind !== "recommended")
    .map(({ r, qi }) => {
      const rival = r.rivals[0];
      const results = rec.questions[qi].results;
      const quote = rival ? rivalQuote(results as Answer[], rival, table.rows.find((b) => b.name === rival)?.forms) : null;
      // AI 這題有沒有讀到你：讀到那一頁／讀了網站別頁／完全沒讀——這是看得到的事實，比「有頁但 AI 推了別人」有用
      const norm = (u: string) => u.replace(/^https?:\/\/(www\.)?/, "").replace(/[?#].*$/, "").replace(/\/$/, "").toLowerCase();
      const pageSeen = !!r.match?.pageUrl && results.some((x) => x.citations?.some((c) => norm(c.url) === norm(r.match!.pageUrl)));
      const rivalsText = r.rivals.slice(0, 2).join("、");
      const m = r.match;
      const hasPage = !!m?.pageUrl && r.reason.kind !== "no-page";
      const missing = m?.missing ?? [];

      // 有幾家推了你：卡片只列「不是每家都推你」的題目，有家推過就先講（11-17 aiqkangber 第 1 題 Google 推了你，卡片卻只寫沒讀到）
      const namedBy = [...new Set(results.filter((x) => x.namedSelf).map((x) => shortEngine(x.engine)))];
      const engines: { name: string; state: "yes" | "no" | "none" }[] = [...new Set(results.map((x) => shortEngine(x.engine)))].map((name) => ({ name, state: namedBy.includes(name) ? "yes" : "no" }));
      if (rec.questions[qi].google === "absent" && !engines.some((e) => e.name.startsWith("Google") && e.name !== "Google AI 模式")) engines.push({ name: "Google", state: "none" });
      // 為什麼沒推你：一句話
      let why: ReactNode;
      if (r.reason.kind === "chose-others" && hasPage) {
        // 11-17 小積木：「有在講這個，但 AI 推了大同世界科技」啥屁話——只是重講現象。改講 AI 有沒有讀到你
        const pushed = rivalsText ? <>，推的是 <strong>{rivalsText}</strong></> : null;
        why = pageSeen ? (
          <>
            AI 有讀到你的 <PageLink url={m!.pageUrl} title={m!.pageTitle} brand={brand} />，但推薦時沒有點你的名字{pushed}。
          </>
        ) : (
          <>
            你有一頁 <PageLink url={m!.pageUrl} title={m!.pageTitle} brand={brand} /> 在講這個，但 AI 回答這題時
            {r.selfCited > 0 ? "沒讀到這頁（只讀了你網站的別頁）" : "沒讀到你的網站"}
            {pushed}。
          </>
        );
      } else if (r.reason.kind === "partial-page" && hasPage) {
        why = (
          <>
            你網站上最接近的是 <PageLink url={m!.pageUrl} title={m!.pageTitle} brand={brand} />
            {missing.length ? `，但這頁沒提到${q(missing)}，回答不了這題。` : "，但這頁沒有直接回答這題。"}
          </>
        );
      } else if (r.reason.kind === "no-page") {
        why = "你網站上沒有一頁在講這件事，AI 沒有你的內容可以用。";
      } else {
        why = r.reason.detail;
      }

      // 可以怎麼做：別人的推薦文你控制不了，只給自己網站做得到的事
      // AI 推前兩名對手時講到哪幾類事，換成你網站上可以寫的項目
      const top = r.rivals.slice(0, 2);
      // 補哪幾類內容不列了（12-18：關鍵字表會亂對，AI 列又常列到頁面已經寫的）
      const points: { label: string; todo: string }[] = [];
      const said = points.length ? `AI 推${top.join("、")}時講到${points.map((x) => x.label).join("、")}。` : "";
      let todoLead = "";
      let todos: string[] = [];
      if (r.reason.kind === "chose-others" && hasPage) {
        todoLead = `${said}在${pageName(m!.pageUrl, m!.pageTitle, brand)}這頁：`;
        todos = points.map((x) => x.todo);
      } else if (r.reason.advice && points.length) {
        // 沒有頁／頁沒回答這題：先講要新增或補哪一頁，再講那頁要寫什麼
        todoLead = `${r.reason.advice.replace(/[。.]\s*$/, "")}。${said}這頁可以寫：`;
        todos = points.map((x) => x.todo);
      } else if (r.reason.advice) {
        todos = [r.reason.advice];
      }
      // 第一眼：一句建議（要改哪頁、補什麼）＋一句小字講 AI 這題的情況
      // 12-18 小積木：「原因」「沒讀到你的 X」「改 X 這頁 ＋價格＋案例」看不懂，應該直接給建議
      const choseOthers = r.reason.kind === "chose-others" && hasPage;
      const page = hasPage ? <PageLink url={m!.pageUrl} title={m!.pageTitle} brand={brand} /> : null;
      // 12-18 拿掉「補上價格、案例…」：AI 列的項目常是那頁已經寫了的（「服務方案／價格」頁被叫去補價格），只講要改哪一頁
      // 12-23：只寫「要改的頁」看不出要改什麼。核對過全文、確定沒寫到的才列；核對過都有寫就不給建議，只講現況
      const gaps = hasPage ? (m?.gaps ?? []) : [];
      const shortTodo: ReactNode = choseOthers && gaps.length ? (
        <>這幾項有的話，寫進 {page}：</>
      ) : choseOthers && m?.gaps ? null : choseOthers ? (
        <>要改的頁：{page}。</>
      ) : r.reason.kind === "partial-page" && hasPage ? (
        <>在 {page} 直接回答這個問題{gaps.length ? "，這幾項有的話寫上去：" : "。"}</>
      ) : r.reason.kind === "no-page" ? (
        "新增一頁直接回答這個問題。"
      ) : r.reason.advice ? (
        r.reason.advice.replace(/^可以(先)?/, "")
      ) : null;
      const situation = choseOthers
        ? `AI 回答這題${pageSeen ? "有讀到這頁，但沒推你" : "時沒用到這頁"}`
        : r.reason.kind === "no-page"
          ? "你網站目前沒有講這件事的頁"
          : r.reason.kind === "partial-page" && hasPage
            ? `${pageSeen ? "AI 有讀到這頁，但" : ""}這頁目前沒有直接回答這題`
            : "";
      const shortWhy = [situation, rivalsText ? `${choseOthers ? "" : "AI "}推的是 ${rivalsText}` : ""].filter(Boolean).join("，") + (situation || rivalsText ? "。" : "");
      // 沒有「在哪頁補上」那句時，「這頁」不知道是指哪頁 → 用寫出頁名的那句
      const line: ReactNode = !shortTodo && choseOthers ? why : shortWhy;
      // 沒有 reasons＝舊報告或判斷失敗，照舊版顯示
      const reasons = m?.reasons;
      return { r, reasons, page, gaps, why, line, engines, shortWhy, shortTodo, ownList: m?.ownList, labels: [] as string[], todoLead, todos, rival, quote, rivals: top };
    });
  const allNamed = d.rows.length - items.length;

  return (
    <div className="space-y-4">
      {!locked && <ReasonSummary all={items.map((x) => x.reasons ?? [])} />}
      {items.map(({ r, reasons, page, gaps, why, line, engines, shortWhy, shortTodo, ownList, labels, todoLead, todos, rival, quote }) => (
        <section key={r.question} className="rounded-xl border border-line bg-card p-5">
          <h3 className="text-[18px] font-bold leading-snug text-ink">{r.question}</h3>
          <div className="mt-3 flex flex-wrap gap-2">
            {engines.map((e) => (
              <EngineChip key={e.name} {...e} />
            ))}
          </div>

          {locked && (
            <>
              {shortWhy && <p className="mt-4 text-[16px] leading-7 text-ink">{shortWhy}</p>}
              <div className="mt-4">
                <LockStrip source="why" label="細節與建議" text="AI 為什麼推別人、你該改哪一頁、補什麼內容" />
              </div>
            </>
          )}
          {/* 沒有建議可給時不要掛「建議」框（12-23） */}
          {!locked && !!reasons?.length && <ReasonList reasons={reasons} page={page} />}
          {!locked && reasons?.length === 0 && line && <p className="mt-4 text-[16px] leading-7 text-ink">{line}</p>}
          {!locked && !reasons && !shortTodo && !ownList && line && <p className="mt-4 text-[16px] leading-7 text-ink">{line}</p>}
          {!locked && (reasons ? ownList : shortTodo || ownList) && (
            <div className="mt-4 rounded-lg border border-lime/60 bg-lime/[.08] px-4 py-3">
              <p className="text-[14px] font-semibold text-[var(--goldInk)]">建議</p>
              {!reasons && shortTodo && <p className="text-[16px] font-bold leading-8 text-ink">{shortTodo}</p>}
              {!reasons && gaps.length > 0 && (
                <ul className="my-1 flex flex-wrap gap-2">
                  {gaps.map((g) => (
                    <li key={g.label} className="rounded-full border border-lime bg-card px-3 py-1 text-[15px] font-semibold text-ink">{g.label}</li>
                  ))}
                </ul>
              )}
              {ownList && (
                <p className="text-[16px] font-bold leading-8 text-ink">
                  爭取出現在別的網站（媒體、部落客）的推薦名單上。AI 讀了你自己寫的 <PageLink url={ownList.url} title={ownList.title} brand={brand} />，但沒採用你排的名次。
                </p>
              )}
              {!reasons && line && <p className="mt-1 text-[15px] leading-7 text-ink2">{line}</p>}
            </div>
          )}

          {!locked && <details className="mt-3">
            <summary className="cursor-pointer text-[15px] font-medium text-ink2">看細節</summary>
            <div className="mt-3 space-y-5 text-[16px] leading-relaxed text-ink">
              <div>
                <p className="font-bold">為什麼沒推你</p>
                <p className="mt-1">{why}</p>
              </div>
              {(reasons ?? []).map((x) =>
                x.kind === "proof" ? (
                  <div key={x.kind}>
                    <p className="font-bold">AI 講到別家的佐證</p>
                    <ul className="mt-1 list-disc space-y-1 pl-6">
                      {x.items.map((g) => (
                        <li key={g.quote}>
                          <strong>{g.label}</strong>：講 {g.rival} 時說「{g.quote}」<span className="text-[14px] text-ink2">— {shortEngine(g.engine)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null,
              )}
              {gaps.length > 0 && (
                <div>
                  <p className="font-bold">AI 回答裡講到、你這頁文字裡沒有的</p>
                  <ul className="mt-1 list-disc space-y-1 pl-6">
                    {gaps.map((g) => (
                      <li key={g.label}>
                        <strong>{g.label}</strong>：{g.rival ? `講 ${g.rival} 時說` : "提醒網友"}「{g.quote}」<span className="text-[14px] text-ink2">— {shortEngine(g.engine)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {/* 沒抓到原話、但下面列得出 AI 講到哪幾類時，不要寫「沒寫理由」，兩句會打架 */}
              {rival && (quote || labels.length === 0) && (
                <div>
                  <p className="font-bold">AI 推 {rival} 的理由</p>
                  {quote ? (
                    <blockquote className="mt-1 border-l-4 border-lime pl-3">
                      「{quote.text}」<span className="ml-1 text-[14px] text-ink2">— {shortEngine(quote.engine)}</span>
                    </blockquote>
                  ) : (
                    <p className="mt-1">只列了名字，沒寫理由。</p>
                  )}
                </div>
              )}
              {/* 上面已經說寫進哪一頁、寫什麼；這裡常寫「新增一頁」，兩句會打架 */}
              {!reasons && todos.length > 0 && gaps.length === 0 && (
                <div>
                  <p className="font-bold">可以怎麼寫</p>
                  {todoLead && <p className="mt-1">{todoLead}</p>}
                  <ul className="mt-1 list-disc space-y-1 pl-6">
                    {todos.map((t) => (
                      <li key={t}>{t}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </details>}
        </section>
      ))}
      {allNamed > 0 && <p className="text-[14px] text-ink3">另有 {allNamed} 題，問的每一家 AI 都推了你。</p>}
      <p className="text-[14px] text-ink3">AI 不會說明為什麼沒推你，這些是從回答和引用來源推估的。{d.recencyNote}</p>
    </div>
  );
}
