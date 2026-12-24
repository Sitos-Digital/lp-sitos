import { createServer } from 'node:http';
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

import { computeMetrics, localDateFromIso, metricsToCsv } from './metrics.mjs';
import { RateLimiter } from './rate-limit.mjs';
import { JsonlStore } from './store.mjs';
import {
  CLIENT_EVENT_TYPES,
  detectDevice,
  validateEventPayload,
  validateLeadPayload,
} from './validation.mjs';

const MAX_BODY_BYTES = 32 * 1024;

const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
});

function sha256(value) {
  return createHash('sha256').update(value).digest();
}

function tokenMatches(provided, expected) {
  if (!provided || !expected) return false;
  const left = sha256(provided);
  const right = sha256(expected);
  return timingSafeEqual(left, right);
}

function setSecurityHeaders(res, { production = false, https = false } = {}) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; manifest-src 'self'",
  );
  if (production || https) {
    res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
  }
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function sendText(res, status, body, contentType, extraHeaders = {}) {
  res.writeHead(status, {
    'Content-Type': contentType,
    'Content-Length': Buffer.byteLength(body),
    ...extraHeaders,
  });
  res.end(body);
}

async function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;

    req.on('data', (chunk) => {
      if (tooLarge) return;
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (tooLarge) {
        reject(Object.assign(new Error('payload_too_large'), { status: 413 }));
        return;
      }
      if (!size) {
        reject(Object.assign(new Error('empty_body'), { status: 400 }));
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('invalid_json'), { status: 400 }));
      }
    });

    req.on('error', reject);
  });
}

function hasJsonContentType(req) {
  const contentType = req.headers['content-type'] || '';
  return contentType.toLowerCase().startsWith('application/json');
}

function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

function clientAddress(req, trustProxy) {
  if (trustProxy) {
    const forwarded = req.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.trim()) {
      return forwarded.split(',')[0].trim();
    }
  }
  return req.socket.remoteAddress || 'unknown';
}

function newId(prefix) {
  return `${prefix}_${randomUUID().replaceAll('-', '')}`;
}

function getBearerToken(req) {
  const header = req.headers.authorization;
  if (typeof header !== 'string') return '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

async function serveStatic(req, res, { publicDir, pathname, production, https }) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(res, 405, { error: 'method_not_allowed' }, { Allow: 'GET, HEAD' });
    return;
  }

  const aliases = {
    '/': '/index.html',
    '/metricas': '/painel.html',
    '/privacidade': '/privacidade.html',
  };
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    sendText(res, 400, 'Requisição inválida.', 'text/plain; charset=utf-8');
    return;
  }
  const aliased = aliases[decoded] || decoded;
  const root = path.resolve(publicDir);
  const filePath = path.resolve(root, `.${aliased}`);
  if (filePath !== root && !filePath.startsWith(`${root}${path.sep}`)) {
    sendText(res, 404, 'Página não encontrada.', 'text/plain; charset=utf-8');
    return;
  }

  let target = filePath;
  try {
    const info = await stat(target);
    if (info.isDirectory()) target = path.join(target, 'index.html');
  } catch {
    const notFound = path.join(root, '404.html');
    let body = 'Página não encontrada.';
    let contentType = 'text/plain; charset=utf-8';
    try {
      body = await readFile(notFound, 'utf8');
      contentType = MIME_TYPES['.html'];
    } catch {
      // Keep the plain-text 404.
    }
    setSecurityHeaders(res, { production, https });
    sendText(res, 404, body, contentType, { 'Cache-Control': 'no-store' });
    return;
  }

  let body;
  try {
    body = await readFile(target);
  } catch {
    setSecurityHeaders(res, { production, https });
    sendText(res, 404, 'Página não encontrada.', 'text/plain; charset=utf-8', {
      'Cache-Control': 'no-store',
    });
    return;
  }

  const ext = path.extname(target).toLowerCase();
  const isHtml = ext === '.html';
  const isAsset = target.includes(`${path.sep}assets${path.sep}`);
  const headers = {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'Content-Length': body.length,
    'Cache-Control': isHtml
      ? 'no-cache'
      : isAsset
        ? 'public, max-age=3600'
        : 'public, max-age=300',
  };
  res.writeHead(200, headers);
  res.end(req.method === 'HEAD' ? undefined : body);
}

export function createApp({
  publicDir,
  dataDir,
  metricsToken,
  now = () => new Date(),
  production = process.env.NODE_ENV === 'production',
  trustProxy = process.env.TRUST_PROXY === '1',
  eventLimit = { windowMs: 10 * 60 * 1000, max: 180 },
  leadLimit = { windowMs: 60 * 60 * 1000, max: 10 },
} = {}) {
  if (!publicDir) throw new Error('publicDir é obrigatório');
  if (!dataDir) throw new Error('dataDir é obrigatório');
  if (!metricsToken) throw new Error('metricsToken é obrigatório');

  const store = new JsonlStore(dataDir);
  const eventLimiter = new RateLimiter(eventLimit);
  const leadLimiter = new RateLimiter(leadLimit);
  const ipSalt = randomBytes(32);

  const server = createServer(async (req, res) => {
    const isHttps = req.headers['x-forwarded-proto'] === 'https';
    setSecurityHeaders(res, { production, https: isHttps });

    let pathname = '/';
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      pathname = url.pathname;
      const query = url.searchParams;
      const method = req.method || 'GET';

      if (pathname === '/api/health' && method === 'GET') {
        sendJson(res, 200, { status: 'ok', service: 'lp-sitos', time: now().toISOString() });
        return;
      }

      if (pathname === '/api/events' && method === 'POST') {
        if (!sameOrigin(req)) {
          sendJson(res, 403, { error: 'origin_not_allowed' });
          return;
        }
        if (!hasJsonContentType(req)) {
          sendJson(res, 415, { error: 'content_type_must_be_json' });
          return;
        }
        const ipKey = createHmac('sha256', ipSalt)
          .update(clientAddress(req, trustProxy))
          .digest('hex');
        const limit = eventLimiter.check(ipKey, now().getTime());
        if (!limit.allowed) {
          sendJson(
            res,
            429,
            { error: 'rate_limited' },
            { 'Retry-After': String(Math.ceil(limit.retryAfterMs / 1000)) },
          );
          return;
        }

        let body;
        try {
          body = await readJsonBody(req);
        } catch (error) {
          sendJson(res, error.status || 400, { error: error.message || 'invalid_body' });
          return;
        }

        const validation = validateEventPayload(body);
        if (!validation.ok) {
          sendJson(res, 400, { error: 'validation_error', fields: validation.errors });
          return;
        }

        const timestamp = now().toISOString();
        const event = {
          id: newId('evt'),
          occurred_at: timestamp,
          received_at: timestamp,
          device: detectDevice(req.headers['user-agent']),
          ...validation.value,
        };
        await store.appendEvent(event);
        sendJson(res, 202, { ok: true, id: event.id });
        return;
      }

      if (pathname === '/api/leads' && method === 'POST') {
        if (!sameOrigin(req)) {
          sendJson(res, 403, { error: 'origin_not_allowed' });
          return;
        }
        if (!hasJsonContentType(req)) {
          sendJson(res, 415, { error: 'content_type_must_be_json' });
          return;
        }
        const ipKey = createHmac('sha256', ipSalt)
          .update(clientAddress(req, trustProxy))
          .digest('hex');
        const limit = leadLimiter.check(ipKey, now().getTime());
        if (!limit.allowed) {
          sendJson(
            res,
            429,
            { error: 'rate_limited' },
            { 'Retry-After': String(Math.ceil(limit.retryAfterMs / 1000)) },
          );
          return;
        }

        let body;
        try {
          body = await readJsonBody(req);
        } catch (error) {
          sendJson(res, error.status || 400, { error: error.message || 'invalid_body' });
          return;
        }

        const validation = validateLeadPayload(body);
        if (!validation.ok) {
          sendJson(res, 422, { error: 'validation_error', fields: validation.errors });
          return;
        }

        const leadId = newId('lead');
        if (validation.honeypot) {
          sendJson(res, 201, { ok: true, id: leadId });
          return;
        }

        const timestamp = now().toISOString();
        const lead = {
          id: leadId,
          created_at: timestamp,
          status: 'novo',
          source: 'landing',
          ...validation.value,
          session_id: validation.value.session_id || newId('sess'),
          visitor_id: validation.value.visitor_id || newId('visitor'),
        };
        await store.appendLead(lead);

        await store.appendEvent({
          id: newId('evt'),
          type: 'lead_created',
          occurred_at: timestamp,
          received_at: timestamp,
          visitor_id: lead.visitor_id,
          session_id: lead.session_id,
          page: lead.page,
          utm: lead.utm,
          referrer_host: lead.referrer_host,
          device: detectDevice(req.headers['user-agent']),
          properties: {
            lead_id: lead.id,
            project_type: lead.tipo_projeto,
            form: 'briefing',
          },
        });

        sendJson(res, 201, { ok: true, id: lead.id });
        return;
      }

      if ((pathname === '/api/metrics' || pathname === '/api/metrics.csv') && method === 'GET') {
        const token = getBearerToken(req);
        if (!tokenMatches(token, metricsToken)) {
          sendJson(
            res,
            401,
            { error: 'unauthorized' },
            { 'WWW-Authenticate': 'Bearer realm="sitos-metrics"' },
          );
          return;
        }

        let from = null;
        let to = null;
        try {
          from = query.get('from');
          to = query.get('to');
          const metrics = computeMetrics({
            ...(await store.readAll()),
            from,
            to,
            generatedAt: now(),
          });
          if (pathname === '/api/metrics.csv') {
            const csv = metricsToCsv(metrics);
            const date = localDateFromIso(now().toISOString()) || now().toISOString().slice(0, 10);
            sendText(
              res,
              200,
              `\uFEFF${csv}`,
              'text/csv; charset=utf-8',
              {
                'Content-Disposition': `attachment; filename="sitos-metrics-${date}.csv"`,
                'Cache-Control': 'no-store',
              },
            );
          } else {
            sendJson(res, 200, metrics);
          }
        } catch (error) {
          if (error instanceof RangeError) {
            sendJson(res, 400, { error: 'invalid_range', message: error.message });
            return;
          }
          throw error;
        }
        return;
      }

      if (pathname.startsWith('/api/')) {
        sendJson(res, 404, { error: 'not_found' });
        return;
      }

      await serveStatic(req, res, { publicDir, pathname, production, https: isHttps });
    } catch (error) {
      console.error('[sitos] request failed', {
        method: req.method,
        pathname,
        message: error?.message || 'unknown_error',
      });
      if (!res.headersSent) {
        sendJson(res, 500, { error: 'internal_error' });
      } else {
        res.end();
      }
    }
  });

  server.headersTimeout = 10_000;
  server.requestTimeout = 15_000;

  return { server, store, eventLimiter, leadLimiter, eventTypes: CLIENT_EVENT_TYPES };
}
