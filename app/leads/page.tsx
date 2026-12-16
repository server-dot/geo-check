import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { decodeSession, isAdmin, SESSION_COOKIE } from "@/lib/auth";
import { listContactClicks } from "@/lib/contact-clicks";
import { CONTACT_SOURCES, type ContactSource } from "@/lib/contact-sources";

export const metadata: Metadata = { title: "誰想聯絡我們", robots: { index: false, follow: false } };

const when = (iso: string) =>
  new Date(iso).toLocaleString("zh-TW", { timeZone: "Asia/Taipei", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
const host = (url: string) => url.replace(/^https?:\/\//, "").replace(/\/$/, "");

// 內部頁：只有公司帳號看得到，其他人看到的是 404
export default async function LeadsPage() {
  const user = decodeSession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!user || !isAdmin(user.email)) notFound();
  const rows = await listContactClicks();
  const people = (s: ContactSource) => new Set(rows.filter((r) => r.source === s).map((r) => r.email)).size;

  return (
    <main className="min-h-screen bg-paper px-5 py-10 md:px-10">
      <div className="mx-auto max-w-[1080px]">
        <Link href="/" className="plain-link text-[14px] text-ink2">← 回首頁</Link>
        <h1 className="mt-4 text-[28px] font-bold text-ink">誰想聯絡我們</h1>
        <p className="mt-1 text-[15px] text-ink2">按過「聯絡積木行銷」的私人帳號</p>

        <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
          {(Object.keys(CONTACT_SOURCES) as ContactSource[]).map((s) => (
            <div key={s} className="rounded-[10px] border border-line bg-card px-5 py-4">
              <p className="text-[14px] font-semibold text-ink2">{CONTACT_SOURCES[s]}</p>
              <p className="mt-1 text-[28px] font-bold text-ink">{people(s)}<span className="ml-1 text-[15px] font-semibold text-ink2">人</span></p>
            </div>
          ))}
        </div>

        <div className="mt-5 overflow-x-auto rounded-[10px] border border-line bg-card">
          {rows.length === 0 ? (
            <p className="px-5 py-12 text-center text-[16px] text-ink2">還沒有人按</p>
          ) : (
            <table className="w-full min-w-[720px] text-left text-[15px]">
              <thead className="border-b border-line text-[14px] text-ink2">
                <tr>{["時間", "誰", "測的網站", "從哪裡按", "次數"].map((t) => <th key={t} className="px-5 py-3 font-semibold">{t}</th>)}</tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={`${r.email}|${r.reportId}|${r.source}`} className="border-b border-line last:border-0">
                    <td className="whitespace-nowrap px-5 py-3 text-ink2">{when(r.lastAt)}</td>
                    <td className="px-5 py-3"><span className="block font-semibold text-ink">{r.name}</span><span className="text-[14px] text-ink2">{r.email}</span></td>
                    <td className="px-5 py-3 font-semibold text-ink">{host(r.url)}</td>
                    <td className="whitespace-nowrap px-5 py-3 text-ink">{CONTACT_SOURCES[r.source] ?? r.source}</td>
                    <td className="px-5 py-3 text-ink">{r.clicks}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </main>
  );
}
