import { createHash, timingSafeEqual } from 'node:crypto';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { createBlogServer } from '@/lib/mcp/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const digest = (value: string) => createHash('sha256').update(value).digest();

function rejectUnauthorized(request: Request): Response | null {
  const key = process.env.MCP_API_KEY?.trim();
  if (!key || key.length < 32) {
    return Response.json({ error: 'MCP_API_KEY is missing or shorter than 32 characters.' }, { status: 503 });
  }
  const token = request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  if (!token || !timingSafeEqual(digest(token), digest(key))) {
    return Response.json({ error: 'Unauthorized' }, { status: 401, headers: { 'WWW-Authenticate': 'Bearer' } });
  }
  return null;
}

// Stateless: every request gets its own server, which suits serverless hosting.
export async function POST(request: Request) {
  const rejected = rejectUnauthorized(request);
  if (rejected) return rejected;

  const server = createBlogServer();
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  return transport.handleRequest(request);
}

// No server-initiated stream or sessions to close in stateless mode.
function methodNotAllowed() {
  return new Response(null, { status: 405, headers: { Allow: 'POST' } });
}

export { methodNotAllowed as GET, methodNotAllowed as DELETE };
