import { NextRequest, NextResponse } from 'next/server';
import { STATE_COOKIE, getSessionUser, googleConfigured, isAdmin, newState, redirectUri, safeNext } from '@/lib/auth';
import { GSC_SCOPE } from '@/lib/gsc';

// 連接 Search Console（只給公司帳號）：跟登入共用同一個 callback 網址（GCP 不用另外登記），
// state cookie 多帶 gsc:true，callback 看到就把 refresh token 存起來，不動目前登入的 session。
// 同意畫面要選「有那個網站 Search Console 權限的帳號」，不一定是現在登入的帳號。
export async function GET(req: NextRequest) {
  if (!googleConfigured()) return NextResponse.json({ error: '缺 GOOGLE_CLIENT_ID／GOOGLE_CLIENT_SECRET' }, { status: 503 });
  const me = getSessionUser(req);
  if (!me || !isAdmin(me.email)) return NextResponse.json({ error: '只有公司帳號能連接 Search Console' }, { status: 403 });
  const state = newState();
  const next = safeNext(req.nextUrl.searchParams.get('next'));
  const google = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  google.search = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID ?? '',
    redirect_uri: redirectUri(req),
    response_type: 'code',
    scope: `openid email ${GSC_SCOPE}`,
    state,
    access_type: 'offline', // 要 refresh token，之後每月抓數字不用再按
    prompt: 'consent select_account', // 沒有 consent 的話第二次連不會再給 refresh token
  }).toString();
  const res = NextResponse.redirect(google);
  res.cookies.set(STATE_COOKIE, JSON.stringify({ state, next, gsc: true, by: me.email }), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 600,
  });
  return res;
}
