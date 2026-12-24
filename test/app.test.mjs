import assert from 'node:assert/strict';
import test from 'node:test';

import { eventPayload, leadPayload, postJson, startTestServer, TEST_TOKEN } from './helpers.mjs';

function authHeaders(token = TEST_TOKEN) {
  return { Authorization: `Bearer ${token}` };
}

test('servidor entrega site, painel, health e cabeçalhos de segurança', async (t) => {
  const { baseUrl } = await startTestServer(t, { production: true });

  const page = await fetch(`${baseUrl}/`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /^text\/html/);
  assert.match(page.headers.get('content-security-policy'), /default-src 'self'/);
  assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(page.headers.get('x-frame-options'), 'DENY');
  assert.equal(page.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.match(page.headers.get('strict-transport-security'), /max-age=63072000/);
  const html = await page.text();
  assert.match(html, /Software sob medida/);
  assert.doesNotMatch(html, /<script[^>]+src="https?:/i);
  assert.doesNotMatch(html, /<link[^>]+rel="stylesheet"[^>]+href="https?:/i);
  assert.match(html, /<link rel="canonical" href="https:\/\/www\.sitos\.digital\/">/);
  assert.match(html, /property="og:image" content="https:\/\/www\.sitos\.digital\/assets\/og-image\.png"/);

  const dashboard = await fetch(`${baseUrl}/metricas`);
  assert.equal(dashboard.status, 200);
  assert.match(await dashboard.text(), /Painel de métricas — Sitos/);

  const privacy = await fetch(`${baseUrl}/privacidade`);
  assert.equal(privacy.status, 200);
  assert.match(await privacy.text(), /Política de Privacidade/);

  const health = await fetch(`${baseUrl}/api/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), {
    status: 'ok',
    service: 'lp-sitos',
    time: '2026-12-24T12:00:00.000Z',
  });

  const missing = await fetch(`${baseUrl}/pagina-inexistente`);
  assert.equal(missing.status, 404);
  assert.match(await missing.text(), /Página não encontrada/);

  const apiMissing = await fetch(`${baseUrl}/api/inexistente`);
  assert.equal(apiMissing.status, 404);
  assert.deepEqual(await apiMissing.json(), { error: 'not_found' });

  const badMethod = await fetch(`${baseUrl}/`, { method: 'POST' });
  assert.equal(badMethod.status, 405);
  assert.equal(badMethod.headers.get('allow'), 'GET, HEAD');

  const traversal = await fetch(`${baseUrl}/%2e%2e%2fserver.mjs`);
  assert.equal(traversal.status, 404);
  assert.doesNotMatch(await traversal.text(), /createApp/);

  const malformed = await fetch(`${baseUrl}/%E0%A4%A`);
  assert.equal(malformed.status, 400);

  const head = await fetch(`${baseUrl}/assets/base.css`, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assert.ok(Number(head.headers.get('content-length')) > 0);
  assert.match(head.headers.get('cache-control'), /public, max-age=3600/);
});

test('POST /api/events valida, persiste e protege contra origem, tipo e tamanho', async (t) => {
  const { baseUrl, store } = await startTestServer(t);

  const created = await postJson(baseUrl, '/api/events', eventPayload());
  assert.equal(created.status, 202);
  const createdBody = await created.json();
  assert.equal(createdBody.ok, true);
  assert.match(createdBody.id, /^evt_[a-f0-9]{32}$/);
  assert.equal(created.headers.get('cache-control'), 'no-store');

  const { events } = await store.readAll();
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'page_view');
  assert.equal(events[0].device, 'desktop');
  assert.equal(events[0].utm.source, 'instagram');
  assert.equal(events[0].occurred_at, '2026-12-24T12:00:00.000Z');

  const invalid = await postJson(baseUrl, '/api/events', {
    ...eventPayload(),
    type: 'scroll_depth',
    properties: { percent: 33 },
  });
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).error, 'validation_error');

  const badOrigin = await postJson(baseUrl, '/api/events', eventPayload(), {
    Origin: 'https://evil.example',
  });
  assert.equal(badOrigin.status, 403);
  assert.equal((await badOrigin.json()).error, 'origin_not_allowed');

  const sameOrigin = await postJson(baseUrl, '/api/events', eventPayload(), {
    Origin: baseUrl,
  });
  assert.equal(sameOrigin.status, 202);

  const wrongType = await fetch(`${baseUrl}/api/events`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body: JSON.stringify(eventPayload()),
  });
  assert.equal(wrongType.status, 415);

  const malformed = await postJson(baseUrl, '/api/events', '{"type":');
  assert.equal(malformed.status, 400);
  assert.equal((await malformed.json()).error, 'invalid_json');

  const empty = await fetch(`${baseUrl}/api/events`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });
  assert.equal(empty.status, 400);
  assert.equal((await empty.json()).error, 'empty_body');

  const tooLarge = await postJson(baseUrl, '/api/events', {
    ...eventPayload(),
    padding: 'x'.repeat(40_000),
  });
  assert.equal(tooLarge.status, 413);
  assert.equal((await tooLarge.json()).error, 'payload_too_large');

  assert.equal((await store.readEvents()).length, 2);
});

test('POST /api/leads persiste contato, emite evento e mantém agregados sem PII', async (t) => {
  const { baseUrl, store } = await startTestServer(t);

  const response = await postJson(baseUrl, '/api/leads', leadPayload());
  assert.equal(response.status, 201);
  const created = await response.json();
  assert.equal(created.ok, true);
  assert.match(created.id, /^lead_[a-f0-9]{32}$/);

  const { events, leads } = await store.readAll();
  assert.equal(leads.length, 1);
  assert.equal(leads[0].email, 'ana@example.com');
  assert.equal(leads[0].whatsapp, '45998070519');
  assert.equal(leads[0].status, 'novo');
  assert.equal(leads[0].consent_version, '2026-12-01');
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'lead_created');
  assert.equal(events[0].properties.project_type, 'site');
  assert.equal(events[0].properties.lead_id, created.id);

  const unauthorized = await fetch(`${baseUrl}/api/metrics`);
  assert.equal(unauthorized.status, 401);
  assert.match(unauthorized.headers.get('www-authenticate'), /^Bearer /);

  const wrongToken = await fetch(`${baseUrl}/api/metrics`, {
    headers: authHeaders('token-incorreto'),
  });
  assert.equal(wrongToken.status, 401);

  const metricsResponse = await fetch(
    `${baseUrl}/api/metrics?from=2026-12-24&to=2026-12-24`,
    { headers: authHeaders() },
  );
  assert.equal(metricsResponse.status, 200);
  const metrics = await metricsResponse.json();
  assert.equal(metrics.totals.leads, 1);
  assert.equal(metrics.by_source[0].label, 'instagram');
  assert.equal(metrics.leads_by_project_type[0].project_type, 'site');
  assert.doesNotMatch(
    JSON.stringify(metrics),
    /ana@example\.com|Ana Maria|45998070519|Preciso de uma landing/,
  );

  const csvResponse = await fetch(
    `${baseUrl}/api/metrics.csv?from=2026-12-24&to=2026-12-24`,
    { headers: authHeaders() },
  );
  assert.equal(csvResponse.status, 200);
  assert.match(csvResponse.headers.get('content-type'), /^text\/csv/);
  assert.match(csvResponse.headers.get('content-disposition'), /^attachment; filename="sitos-metrics-2026-12-24\.csv"$/);
  const csvBytes = Buffer.from(await csvResponse.arrayBuffer());
  assert.deepEqual([...csvBytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  const csv = csvBytes.toString('utf8');
  assert.match(csv, /by_source,label,instagram,leads/);
  assert.doesNotMatch(csv, /ana@example\.com|Ana Maria|45998070519/);

  const invalidRange = await fetch(
    `${baseUrl}/api/metrics?from=2026-12-25&to=2026-12-24`,
    { headers: authHeaders() },
  );
  assert.equal(invalidRange.status, 400);
  assert.equal((await invalidRange.json()).error, 'invalid_range');

  const invalidDate = await fetch(`${baseUrl}/api/metrics?from=2026-02-30`, {
    headers: authHeaders(),
  });
  assert.equal(invalidDate.status, 400);
});

test('POST /api/leads valida payload, ignora honeypot e bloqueia origem externa', async (t) => {
  const { baseUrl, store } = await startTestServer(t);

  const invalid = await postJson(baseUrl, '/api/leads', leadPayload({
    email: 'invalido',
    consentimento: false,
  }));
  assert.equal(invalid.status, 422);
  const invalidBody = await invalid.json();
  assert.equal(invalidBody.error, 'validation_error');
  assert.ok(invalidBody.fields.email);
  assert.ok(invalidBody.fields.consentimento);

  const honeypot = await postJson(baseUrl, '/api/leads', {
    website: 'https://spam.example',
  });
  assert.equal(honeypot.status, 201);
  assert.equal((await honeypot.json()).ok, true);

  const badOrigin = await postJson(baseUrl, '/api/leads', leadPayload(), {
    Origin: 'https://evil.example',
  });
  assert.equal(badOrigin.status, 403);

  const wrongType = await fetch(`${baseUrl}/api/leads`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body: JSON.stringify(leadPayload()),
  });
  assert.equal(wrongType.status, 415);

  assert.equal((await store.readLeads()).length, 0);
  assert.equal((await store.readEvents()).length, 0);
});

test('limites de requisição retornam 429 sem gravar abuso', async (t) => {
  const { baseUrl, store } = await startTestServer(t, {
    eventLimit: { windowMs: 60_000, max: 2 },
    leadLimit: { windowMs: 60_000, max: 1 },
  });

  assert.equal((await postJson(baseUrl, '/api/events', {})).status, 400);
  assert.equal((await postJson(baseUrl, '/api/events', {})).status, 400);
  const eventBlocked = await postJson(baseUrl, '/api/events', eventPayload());
  assert.equal(eventBlocked.status, 429);
  assert.equal((await eventBlocked.json()).error, 'rate_limited');
  assert.ok(Number(eventBlocked.headers.get('retry-after')) > 0);

  assert.equal((await postJson(baseUrl, '/api/leads', {})).status, 422);
  const leadBlocked = await postJson(baseUrl, '/api/leads', leadPayload());
  assert.equal(leadBlocked.status, 429);
  assert.equal((await leadBlocked.json()).error, 'rate_limited');
  assert.ok(Number(leadBlocked.headers.get('retry-after')) > 0);

  const { events, leads } = await store.readAll();
  assert.equal(events.length, 0);
  assert.equal(leads.length, 0);
});
