#!/usr/bin/env node
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { computeMetrics, localDateFromIso, metricsToCsv } from '../lib/metrics.mjs';
import { JsonlStore } from '../lib/store.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

function usage() {
  return `Uso: npm run metrics:export -- [opções]

Opções:
  --from YYYY-MM-DD   Data inicial (inclusiva, America/Sao_Paulo)
  --to YYYY-MM-DD     Data final (inclusiva, America/Sao_Paulo)
  --format csv|json   Formato de saída (padrão: csv)
  --out CAMINHO       Arquivo de saída; use - para stdout
  --data-dir CAMINHO  Diretório com events.jsonl e leads.jsonl (padrão: ./var)
  --help              Mostra esta ajuda

Exemplos:
  npm run metrics:export
  npm run metrics:export -- --from 2026-12-01 --to 2026-12-31 --format json
  npm run metrics:export -- --out - --format csv
`;
}

function parseArgs(argv) {
  const options = { format: 'csv', out: null, dataDir: path.join(ROOT, 'var'), from: null, to: null };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') {
      options.help = true;
      continue;
    }
    const next = argv[index + 1];
    if (!next || next.startsWith('--')) {
      throw new Error(`Valor ausente para ${arg}`);
    }
    if (arg === '--from') options.from = next;
    else if (arg === '--to') options.to = next;
    else if (arg === '--format') options.format = next.toLowerCase();
    else if (arg === '--out') options.out = next;
    else if (arg === '--data-dir') options.dataDir = path.resolve(next);
    else throw new Error(`Opção desconhecida: ${arg}`);
    index += 1;
  }
  if (!['csv', 'json'].includes(options.format)) {
    throw new Error('--format deve ser csv ou json');
  }
  return options;
}

let options;
try {
  options = parseArgs(process.argv.slice(2));
} catch (error) {
  console.error(`Erro: ${error.message}\n`);
  console.error(usage());
  process.exit(1);
}

if (options.help) {
  console.log(usage());
  process.exit(0);
}

const store = new JsonlStore(options.dataDir);
const { events, leads } = await store.readAll();
let metrics;
try {
  metrics = computeMetrics({
    events,
    leads,
    from: options.from,
    to: options.to,
  });
} catch (error) {
  console.error(`Erro: ${error.message}`);
  process.exit(1);
}

const extension = options.format === 'csv' ? 'csv' : 'json';
const dateStamp = localDateFromIso(new Date().toISOString()) || new Date().toISOString().slice(0, 10);
const outputPath = options.out === '-' ? '-' : options.out || path.join(ROOT, 'exports', `sitos-metrics-${dateStamp}.${extension}`);
const content = options.format === 'csv' ? `\uFEFF${metricsToCsv(metrics)}` : `${JSON.stringify(metrics, null, 2)}\n`;

if (outputPath === '-') {
  process.stdout.write(content);
  console.error(
    `[sitos] ${metrics.totals.page_views} page views, ${metrics.totals.sessions} sessões, ${metrics.totals.leads} leads (${metrics.range.from || 'início'} → ${metrics.range.to || 'agora'}).`,
  );
} else {
  await mkdir(path.dirname(outputPath), { recursive: true });
  await writeFile(outputPath, content, { encoding: 'utf8', mode: 0o600 });
  console.log(`Métricas exportadas para ${outputPath}`);
  console.log(
    `${metrics.totals.page_views} page views · ${metrics.totals.sessions} sessões · ${metrics.totals.cta_clicks} cliques em CTA · ${metrics.totals.leads} leads`,
  );
  if (!events.length && !leads.length) {
    console.log('Nenhum evento ou lead encontrado no diretório de dados informado.');
  }
}
