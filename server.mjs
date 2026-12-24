import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { createApp } from './lib/app.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const production = process.env.NODE_ENV === 'production';
const port = Number(process.env.PORT || 4173);
const host = process.env.HOST || '0.0.0.0';
const publicDir = path.join(ROOT, 'public');
const dataDir = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'var'));

let metricsToken = process.env.METRICS_TOKEN;
if (!metricsToken) {
  if (production) {
    console.error('[sitos] METRICS_TOKEN é obrigatório em produção.');
    process.exit(1);
  }
  metricsToken = randomBytes(24).toString('base64url');
  console.log(`[sitos] Token local de métricas (apenas desenvolvimento): ${metricsToken}`);
}

const { server } = createApp({
  publicDir,
  dataDir,
  metricsToken,
  production,
  trustProxy: process.env.TRUST_PROXY === '1',
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`[sitos] A porta ${port} já está em uso.`);
  } else {
    console.error('[sitos] Falha ao iniciar o servidor.', error.message);
  }
  process.exit(1);
});

server.listen(port, host, () => {
  console.log(`[sitos] Landing disponível em http://localhost:${port}`);
  console.log(`[sitos] Painel de métricas em http://localhost:${port}/metricas`);
  console.log(`[sitos] Dados persistidos em ${dataDir}`);
});

function shutdown(signal) {
  console.log(`[sitos] Encerrando (${signal})...`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5_000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
