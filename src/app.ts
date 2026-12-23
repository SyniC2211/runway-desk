import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createMcpServer } from './mcp.ts';
import type { Desk } from './mcp.ts';

export function sampleDesk(): Desk {
  return {
    finances: {
      currency: 'USD',
      cash: 180_000,
      monthlyRevenue: 9_000,
      monthlyGrowthPct: 4,
      costs: [
        { name: 'Salaries', monthly: 21_000 },
        { name: 'Contractors', monthly: 4_000 },
        { name: 'Cloud and tools', monthly: 1_800 },
        { name: 'Office', monthly: 1_200 },
      ],
    },
    plans: [],
  };
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);
// StackBlitz previews reach the server under this domain.
const PREVIEW_DOMAIN = '.webcontainer.io';

// A hostile domain can be pointed at 127.0.0.1 (DNS rebinding). Its requests still carry its own name in Host, so
// any name this server does not know is refused.
function knownHost({ headers }: IncomingMessage): boolean {
  if (!headers.host || !URL.canParse(`http://${headers.host}`)) {
    return false;
  }
  const { hostname } = new URL(`http://${headers.host}`);
  return LOOPBACK.has(hostname) || hostname.endsWith(PREVIEW_DOMAIN);
}

// Only the page this server serves may call it. The preview's proxy can rewrite Host, so the browser's own
// Sec-Fetch-Site counts too. A client that is not a browser sends no Origin.
function fromOwnPage({ headers }: IncomingMessage): boolean {
  if (!headers.origin || headers['sec-fetch-site'] === 'same-origin') {
    return true;
  }
  return URL.canParse(headers.origin) && new URL(headers.origin).host === headers.host;
}

async function handleMcp(desk: Desk, request: IncomingMessage, response: ServerResponse) {
  if (!fromOwnPage(request)) {
    response.writeHead(403).end();
    return;
  }
  if (request.method !== 'POST') {
    response.writeHead(405, { allow: 'POST' }).end();
    return;
  }
  // Stateless: one MCP server and transport per request.
  const server = createMcpServer(desk);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  response.on('close', () => void server.close());
  await server.connect(transport);
  await transport.handleRequest(request, response);
}

export function createApp(desk: Desk = sampleDesk()): Server {
  return createServer((request, response) => {
    const answer = async () => {
      if (!knownHost(request)) {
        response.writeHead(403).end();
        return;
      }
      const target = request.url ?? '/';
      if (!URL.canParse(target, 'http://localhost')) {
        response.writeHead(400).end();
        return;
      }
      const { pathname } = new URL(target, 'http://localhost');
      if (pathname === '/api/mcp') {
        return handleMcp(desk, request, response);
      }
      if (pathname === '/api/desk') {
        response.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        response.end(JSON.stringify(desk));
        return;
      }
      if (pathname === '/') {
        const page = await readFile(new URL('../index.html', import.meta.url));
        response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(page);
        return;
      }
      response.writeHead(404).end();
    };
    answer().catch((error) => {
      console.error(error);
      if (!response.headersSent) {
        response.writeHead(500);
      }
      response.end();
    });
  });
}
