import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createApp } from '../lib/app.mjs';

export const PUBLIC_DIR = fileURLToPath(new URL('../public', import.meta.url));
export const PROJECT_DIR = fileURLToPath(new URL('..', import.meta.url));
export const FIXED_NOW = new Date('2026-12-24T12:00:00.000Z');
export const TEST_TOKEN = 'test-metrics-token-only';

export async function startTestServer(t, options = {}) {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'lp-sitos-test-'));
  const app = createApp({
    publicDir: PUBLIC_DIR,
    dataDir,
    metricsToken: TEST_TOKEN,
    now: () => new Date(FIXED_NOW),
    ...options,
  });

  await new Promise((resolve, reject) => {
    app.server.once('error', reject);
    app.server.listen(0, '127.0.0.1', resolve);
  });

  const address = app.server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  t.after(async () => {
    await new Promise((resolve) => {
      app.server.close(resolve);
      app.server.closeAllConnections?.();
    });
    await rm(dataDir, { recursive: true, force: true });
  });

  return { baseUrl, dataDir, metricsToken: TEST_TOKEN, ...app };
}

export function eventPayload(overrides = {}) {
  return {
    type: 'page_view',
    visitor_id: 'visitor_12345678',
    session_id: 'session_12345678',
    page: '/',
    utm: { source: 'instagram', campaign: 'institucional' },
    referrer_host: 'instagram.com',
    properties: {},
    ...overrides,
  };
}

export function leadPayload(overrides = {}) {
  return {
    nome: 'Ana Maria',
    email: 'ana@example.com',
    empresa: 'Empresa Exemplo',
    whatsapp: '(45) 99807-0519',
    tipo_projeto: 'site',
    mensagem: 'Preciso de uma landing page para lançar um novo serviço.',
    consentimento: true,
    consent_version: '2026-12-01',
    website: '',
    visitor_id: 'visitor_12345678',
    session_id: 'session_12345678',
    page: '/',
    utm: { source: 'instagram', campaign: 'institucional' },
    referrer_host: 'instagram.com',
    ...overrides,
  };
}

export async function postJson(baseUrl, pathname, payload, headers = {}) {
  return fetch(`${baseUrl}${pathname}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: typeof payload === 'string' ? payload : JSON.stringify(payload),
  });
}
