import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CONSENT_VERSION,
  cleanText,
  detectDevice,
  sanitizeHost,
  sanitizePage,
  sanitizeUtm,
  validateEventPayload,
  validateLeadPayload,
} from '../lib/validation.mjs';

test('cleanText remove controles, normaliza espaços e respeita o limite', () => {
  assert.equal(cleanText('  Ana\tMaria\nSilva  ', 20), 'Ana Maria Silva');
  assert.equal(cleanText('  primeira\r\n\r\n\r\nsegunda  ', 100, { multiline: true }), 'primeira\n\nsegunda');
  assert.equal(cleanText('x'.repeat(50), 10), 'x'.repeat(10));
  assert.equal(cleanText(null, 10), '');
});

test('sanitizers aceitam apenas caminhos, hosts e UTMs permitidos', () => {
  assert.equal(sanitizePage('/servicos?utm_source=x#contato'), '/servicos');
  assert.equal(sanitizePage('https://evil.example/roubo'), '/');
  assert.equal(sanitizeHost(' WWW.Example.com:443 '), 'www.example.com:443');
  assert.equal(sanitizeHost('example.com/fora'), undefined);
  assert.deepEqual(
    sanitizeUtm({
      source: ' Instagram ',
      medium: 'paid social',
      campaign: 'lançamento 2026',
      term: 'site sob medida',
      evil: 'descartar',
    }),
    {
      source: 'Instagram',
      medium: 'paid social',
      campaign: 'lançamento 2026',
      term: 'site sob medida',
    },
  );
  assert.equal(sanitizeUtm({ source: '<script>' }), undefined);
});

test('validateEventPayload normaliza o evento e aceita somente propriedades permitidas', () => {
  const result = validateEventPayload({
    type: 'cta_click',
    visitor_id: ' visitor_12345678 ',
    session_id: 'session_12345678',
    page: '/?utm_source=instagram#contato',
    utm: { source: ' Instagram ', medium: 'social', campaign: 'lançamento 2026' },
    referrer_host: 'WWW.Example.com',
    properties: { placement: ' hero ', label: ' Quero\n começar ', target: ' #contato ' },
  });

  assert.equal(result.ok, true);
  assert.deepEqual(result.value, {
    type: 'cta_click',
    visitor_id: 'visitor_12345678',
    session_id: 'session_12345678',
    page: '/',
    utm: { source: 'Instagram', medium: 'social', campaign: 'lançamento 2026' },
    referrer_host: 'www.example.com',
    properties: { placement: 'hero', label: 'Quero começar', target: '#contato' },
  });
});

test('validateEventPayload rejeita tipo, ids, propriedades e campos desconhecidos', () => {
  const result = validateEventPayload({
    type: 'compra',
    visitor_id: 'x',
    session_id: 'curto',
    extra: 'não permitido',
    properties: { email: 'ana@example.com' },
  });

  assert.equal(result.ok, false);
  assert.match(result.errors.type, /inválido/);
  assert.match(result.errors.visitor_id, /inválido/);
  assert.match(result.errors.session_id, /inválido/);
  assert.equal(result.errors.extra, 'campo não permitido');

  const badScroll = validateEventPayload({
    type: 'scroll_depth',
    visitor_id: 'visitor_12345678',
    session_id: 'session_12345678',
    properties: { percent: 33, outro: 'x' },
  });
  assert.equal(badScroll.ok, false);
  assert.match(badScroll.errors['properties.percent'], /inválido/);
  assert.equal(badScroll.errors.outro, 'campo não permitido');
  assert.equal(validateEventPayload(null).ok, false);
});

test('validateLeadPayload normaliza dados e versão de consentimento', () => {
  const result = validateLeadPayload({
    nome: '  Ana\tMaria  ',
    email: ' ANA@EXAMPLE.COM ',
    empresa: ' Sitos ',
    whatsapp: '(45) 99807-0519',
    tipo_projeto: 'site',
    mensagem: '  Preciso de um novo site\r\n\r\n\r\npara a operação.  ',
    consentimento: true,
    consent_version: CONSENT_VERSION,
    visitor_id: 'visitor_12345678',
    session_id: 'session_12345678',
    page: '/?origem=form#contato',
    utm: { source: 'google', campaign: 'busca' },
    referrer_host: 'google.com',
  });

  assert.equal(result.ok, true);
  assert.equal(result.honeypot, false);
  assert.deepEqual(result.value, {
    nome: 'Ana Maria',
    email: 'ana@example.com',
    empresa: 'Sitos',
    whatsapp: '45998070519',
    tipo_projeto: 'site',
    mensagem: 'Preciso de um novo site\n\npara a operação.',
    consentimento: true,
    consent_version: CONSENT_VERSION,
    visitor_id: 'visitor_12345678',
    session_id: 'session_12345678',
    page: '/',
    utm: { source: 'google', campaign: 'busca' },
    referrer_host: 'google.com',
  });
});

test('validateLeadPayload rejeita campos inválidos e captura honeypot', () => {
  const invalid = validateLeadPayload({
    nome: 'A',
    email: 'invalido',
    whatsapp: '123',
    tipo_projeto: 'outro',
    mensagem: 'curta',
    consentimento: false,
    consent_version: 'antiga',
    campo_extra: 'x',
  });

  assert.equal(invalid.ok, false);
  for (const field of [
    'nome',
    'email',
    'whatsapp',
    'tipo_projeto',
    'mensagem',
    'consentimento',
    'consent_version',
    'campo_extra',
  ]) {
    assert.ok(invalid.errors[field], `esperava erro em ${field}`);
  }

  const honeypot = validateLeadPayload({ website: 'https://spam.example', nome: 'Bot' });
  assert.deepEqual(honeypot, { ok: true, honeypot: true, value: {} });
});

test('detectDevice diferencia desktop, celular e tablet', () => {
  assert.equal(detectDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile'), 'mobile');
  assert.equal(detectDevice('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)'), 'tablet');
  assert.equal(detectDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)'), 'desktop');
});
