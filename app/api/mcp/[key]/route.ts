import { AI_INSTRUCTIONS, AI_TOOLS, openAiLink, runAiTool, ToolInputError } from '@/lib/ai-link';
import { takeDaily } from '@/lib/rate-limit';

// AI 助理連接（MCP，Streamable HTTP）：每次請求各自獨立、不留連線狀態，直接回 JSON。權限看網址，見 lib/ai-link.ts
const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const HEADERS = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };
type Rpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };
const send = (body: unknown, status = 200) => Response.json(body, { status, headers: HEADERS });
const fail = (id: Rpc['id'], code: number, message: string, status = 200) => send({ jsonrpc: '2.0', id: id ?? null, error: { code, message } }, status);

export async function POST(req: Request, ctx: { params: Promise<{ key: string }> }) {
  const { key } = await ctx.params;
  const all = await openAiLink(key);
  if (!all) return fail(null, -32001, '這條連結已關閉或不正確，請跟積木行銷拿新的', 404);
  if (takeDaily('ai-link', key, 2000)) return fail(null, -32002, '今天查詢次數太多，明天再試', 429);

  const msg = (await req.json().catch(() => null)) as Rpc | null;
  if (!msg) return fail(null, -32700, 'Parse error', 400);
  if (Array.isArray(msg) || typeof msg !== 'object' || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return fail(null, -32600, 'Invalid Request', 400);
  if (msg.id === undefined) return new Response(null, { status: 202, headers: HEADERS }); // 通知，不用回
  const ok = (result: unknown) => send({ jsonrpc: '2.0', id: msg.id, result });
  const params = msg.params ?? {};

  switch (msg.method) {
    case 'initialize': {
      const want = String(params.protocolVersion ?? '');
      const brand = all[0]?.rv.brandName;
      return ok({
        protocolVersion: VERSIONS.includes(want) ? want : VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'stack-geo-report', title: brand ? `${brand} GEO 健檢` : '積木 GEO 健檢', version: '1.0.0' },
        instructions: AI_INSTRUCTIONS,
      });
    }
    case 'ping':
      return ok({});
    case 'tools/list':
      return ok({ tools: AI_TOOLS });
    case 'tools/call': {
      const name = String(params.name ?? '');
      if (!AI_TOOLS.some((t) => t.name === name)) return fail(msg.id, -32602, `Unknown tool: ${name}`);
      try {
        return ok({ content: [{ type: 'text', text: runAiTool(all, name, (params.arguments ?? {}) as Record<string, unknown>) }] });
      } catch (e) {
        if (!(e instanceof ToolInputError)) console.error('[ai-link]', name, e);
        return ok({ isError: true, content: [{ type: 'text', text: e instanceof ToolInputError ? e.message : '讀取失敗，請再試一次' }] });
      }
    }
    default:
      return fail(msg.id, -32601, 'Method not found');
  }
}

// 不提供伺服器主動推播、也沒有連線要關
const notAllowed = () => new Response(null, { status: 405, headers: { ...HEADERS, Allow: 'POST' } });
export const GET = notAllowed;
export const DELETE = notAllowed;
