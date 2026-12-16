import { defineConfig } from 'vitest/config';
import { loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const SERVER_ENV_KEYS = [
  'FIREWORKS_API_KEY',
  'FIREWORKS_MODEL',
  'DRAW_MAX_TOKENS',
  'DRAW_GLOBAL_MAX_PER_MIN',
] as const;

/**
 * Mounts the `src/server/draw.ts` handlers (named POST/GET, same as the built
 * api/draw.js) in the Vite dev server so `npm run dev` works without
 * `vercel dev`. Server-only env vars are read from .env via loadEnv() and
 * copied into process.env; they are never exposed to the client bundle.
 */
function devApiPlugin(): Plugin {
  return {
    name: 'doodle-live-dev-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/api/draw', async (req, res) => {
        try {
          const chunks: Buffer[] = [];
          for await (const chunk of req) {
            chunks.push(Buffer.from(chunk as Buffer));
          }

          const headers = new Headers();
          for (const [key, value] of Object.entries(req.headers)) {
            if (typeof value === 'string') headers.set(key, value);
            else if (Array.isArray(value)) headers.set(key, value.join(','));
          }
          if (!headers.has('content-type')) {
            headers.set('content-type', 'application/json');
          }

          const method = req.method === 'POST' ? 'POST' : 'GET';
          const request = new Request('http://localhost/api/draw', {
            method,
            headers,
            body: method === 'POST' ? Buffer.concat(chunks) : undefined,
          });

          const module = await server.ssrLoadModule('/src/server/draw.ts');
          const handler =
            method === 'POST'
              ? (module.POST as (request: Request) => Promise<Response>)
              : (module.GET as (request: Request) => Promise<Response>);
          const response = await handler(request);

          res.statusCode = response.status;
          response.headers.forEach((value, key) => res.setHeader(key, value));

          if (!response.body) {
            res.end();
            return;
          }

          const reader = response.body.getReader();
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            res.write(Buffer.from(value));
          }
          res.end();
        } catch {
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader('content-type', 'application/json');
          }
          res.end(JSON.stringify({ error: 'Request failed.' }));
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  for (const key of SERVER_ENV_KEYS) {
    if (env[key] && !process.env[key]) process.env[key] = env[key];
  }

  return {
    plugins: [react(), devApiPlugin()],
    test: {
      environment: 'node',
      include: ['tests/**/*.test.ts'],
    },
  };
});
