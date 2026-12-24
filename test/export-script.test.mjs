import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import test from 'node:test';

import { PROJECT_DIR } from './helpers.mjs';

const execFileAsync = promisify(execFile);

async function runCli(args) {
  return execFileAsync(process.execPath, ['scripts/export-metrics.mjs', ...args], {
    cwd: PROJECT_DIR,
    encoding: 'utf8',
  });
}

test('CLI exporta CSV com BOM e JSON legível a partir do diretório de dados', async (t) => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'lp-sitos-cli-'));
  const outputDir = await mkdtemp(path.join(tmpdir(), 'lp-sitos-cli-out-'));
  t.after(async () => {
    await rm(dataDir, { recursive: true, force: true });
    await rm(outputDir, { recursive: true, force: true });
  });

  const event = {
    id: 'evt_cli',
    type: 'page_view',
    visitor_id: 'visitor_cli',
    session_id: 'session_cli',
    occurred_at: '2026-12-24T12:00:00.000Z',
    received_at: '2026-12-24T12:00:00.000Z',
    page: '/',
    utm: { source: 'newsletter' },
    device: 'desktop',
  };
  const lead = {
    id: 'lead_cli',
    created_at: '2026-12-24T12:05:00.000Z',
    status: 'novo',
    source: 'landing',
    session_id: 'session_cli',
    visitor_id: 'visitor_cli',
    tipo_projeto: 'site',
    page: '/',
    utm: { source: 'newsletter' },
    device: 'desktop',
    nome: 'Pessoa Privada',
    email: 'privado@example.com',
  };
  await writeFile(path.join(dataDir, 'events.jsonl'), `${JSON.stringify(event)}\n`, 'utf8');
  await writeFile(path.join(dataDir, 'leads.jsonl'), `${JSON.stringify(lead)}\n`, 'utf8');

  const csvPath = path.join(outputDir, 'metricas.csv');
  await runCli([
    '--data-dir',
    dataDir,
    '--from',
    '2026-12-24',
    '--to',
    '2026-12-24',
    '--format',
    'csv',
    '--out',
    csvPath,
  ]);
  const csvBuffer = await readFile(csvPath);
  assert.deepEqual([...csvBuffer.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  const csv = csvBuffer.toString('utf8');
  assert.match(csv, /totals,,,leads,,,1,count/);
  assert.match(csv, /by_source,label,newsletter,leads/);
  assert.doesNotMatch(csv, /Pessoa Privada|privado@example\.com/);
  assert.equal((await stat(csvPath)).mode & 0o077, 0);

  const jsonPath = path.join(outputDir, 'metricas.json');
  await runCli([
    '--data-dir',
    dataDir,
    '--format',
    'json',
    '--out',
    jsonPath,
  ]);
  const exported = JSON.parse(await readFile(jsonPath, 'utf8'));
  assert.equal(exported.totals.page_views, 1);
  assert.equal(exported.totals.leads, 1);
  assert.equal(exported.by_source[0].label, 'newsletter');
  assert.equal((await stat(jsonPath)).mode & 0o077, 0);
});
