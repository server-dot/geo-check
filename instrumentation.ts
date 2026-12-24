// 伺服器啟動時跑一次。每月自動更新只在正式站跑：本機開著測試也會花錢
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || process.env.NODE_ENV !== 'production') return;
  const { runDue } = await import('./lib/auto-ask');
  const tick = () => void runDue().catch((e) => console.error('[auto-ask]', e));
  setTimeout(tick, 5 * 60_000);
  setInterval(tick, 60 * 60_000);
}
