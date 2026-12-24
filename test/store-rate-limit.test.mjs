import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { RateLimiter } from '../lib/rate-limit.mjs';
import { JsonlStore } from '../lib/store.mjs';

test('JsonlStore persiste linhas e ignora registros corrompidos', async (t) => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'lp-sitos-store-'));
  t.after(() => rm(dataDir, { recursive: true, force: true }));

  const store = new JsonlStore(dataDir);
  await store.appendEvent({ id: 'evt_1', type: 'page_view' });
  await store.appendEvent({ id: 'evt_2', type: 'cta_click' });
  await store.appendLead({ id: 'lead_1', nome: 'Teste' });

  await writeFile(store.eventsFile, `${await readFile(store.eventsFile, 'utf8')}{linha quebrada\n`, 'utf8');

  const { events, leads } = await store.readAll();
  assert.equal(events.length, 2);
  assert.equal(events[1].type, 'cta_click');
  assert.equal(leads.length, 1);
  assert.equal(leads[0].nome, 'Teste');

  const eventMode = (await stat(store.eventsFile)).mode & 0o777;
  const leadMode = (await stat(store.leadsFile)).mode & 0o777;
  assert.equal(eventMode & 0o077, 0);
  assert.equal(leadMode & 0o077, 0);
});

test('RateLimiter bloqueia após o limite e renova a janela', () => {
  const limiter = new RateLimiter({ windowMs: 1_000, max: 2 });

  assert.deepEqual(limiter.check('ip', 100), {
    allowed: true,
    remaining: 1,
    retryAfterMs: 0,
    resetAt: 1_100,
  });
  assert.equal(limiter.check('ip', 200).remaining, 0);

  const blocked = limiter.check('ip', 300);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterMs, 800);

  const renewed = limiter.check('ip', 1_100);
  assert.equal(renewed.allowed, true);
  assert.equal(renewed.remaining, 1);

  limiter.clear();
  assert.equal(limiter.buckets.size, 0);
});
