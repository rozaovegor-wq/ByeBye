/**
 * Раздача собранных веб-версий с того же адреса, что и сервер (нужно для тестового сервера в интернете):
 * приложение покупателя — по адресу /, админка — по /admin/. Включается настройками WEB_DIR и ADMIN_DIR.
 */
import type { FastifyInstance, FastifyReply } from 'fastify';
import { readFile, stat } from 'node:fs/promises';
import { extname, normalize, resolve, sep } from 'node:path';

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.ttf': 'font/ttf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
  '.webmanifest': 'application/manifest+json',
};

async function sendFile(reply: FastifyReply, root: string, rel: string): Promise<boolean> {
  const full = resolve(root, normalize('.' + sep + rel));
  if (full !== root && !full.startsWith(root + sep)) return false; // попытка выйти за пределы папки
  try {
    if (!(await stat(full)).isFile()) return false;
  } catch {
    return false;
  }
  const isHtml = extname(full) === '.html';
  reply
    .header('content-type', types[extname(full)] ?? 'application/octet-stream')
    // Файлы сборки с хешем в имени не меняются — их можно кэшировать надолго; страницы — нет.
    .header('cache-control', isHtml ? 'no-cache' : 'public, max-age=31536000, immutable');
  await reply.send(await readFile(full));
  return true;
}

export function registerStatic(app: FastifyInstance, opts: { webDir?: string; adminDir?: string }) {
  const web = opts.webDir ? resolve(opts.webDir) : undefined;
  const admin = opts.adminDir ? resolve(opts.adminDir) : undefined;
  if (!web && !admin) return;

  app.get('/admin', (_req, reply) => reply.redirect('/admin/'));

  app.setNotFoundHandler(async (req, reply) => {
    const path = decodeURIComponent(req.url.split('?')[0]);
    const isApi = path.startsWith('/api/') || path === '/ws';
    if (req.method === 'GET' && !isApi) {
      if (admin && path.startsWith('/admin/')) {
        const rel = path.slice('/admin/'.length);
        if (rel && (await sendFile(reply, admin, rel))) return reply;
        // Адреса разделов админки (/admin/orders и т. п.) открывают её главную страницу.
        if (!extname(rel) && (await sendFile(reply, admin, 'index.html'))) return reply;
      } else if (web) {
        const rel = path.slice(1);
        if (rel && (await sendFile(reply, web, rel))) return reply;
        if (!extname(rel) && (await sendFile(reply, web, 'index.html'))) return reply;
      }
    }
    return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Not found' } });
  });
}

