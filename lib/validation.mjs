const CONTROL_CHARS = /[\u0000-\u001f\u007f]/g;
const MULTILINE_CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const ID_PATTERN = /^[A-Za-z0-9_-]{8,80}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PAGE_PATTERN = /^\/[A-Za-z0-9._~!$&'()*+,;=:@%/-]*$/;
const HOST_PATTERN = /^[A-Za-z0-9.-]+(?::\d{1,5})?$/;

export const CONSENT_VERSION = '2026-12-01';

export const UTM_KEYS = Object.freeze(['source', 'medium', 'campaign', 'content', 'term']);

export const PROJECT_TYPES = Object.freeze([
  'site',
  'ecommerce',
  'plataforma',
  'automacao',
  'webapp',
  'indefinido',
]);

const EVENT_RULES = Object.freeze({
  page_view: {},
  cta_click: {
    placement: { required: true, max: 80 },
    label: { required: true, max: 80 },
    target: { required: false, max: 120 },
  },
  form_start: {
    form: { required: true, max: 60 },
  },
  scroll_depth: {
    percent: { required: true, oneOf: [25, 50, 75, 100] },
  },
  service_view: {
    service: { required: true, max: 80 },
  },
  faq_open: {
    question: { required: true, max: 120 },
  },
  whatsapp_click: {
    placement: { required: true, max: 80 },
  },
  email_click: {
    placement: { required: true, max: 80 },
  },
});

export const CLIENT_EVENT_TYPES = Object.freeze(Object.keys(EVENT_RULES));

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function rejectUnknownKeys(value, allowed, errors) {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      errors[key] = 'campo não permitido';
    }
  }
}

export function cleanText(value, maxLength, { multiline = false } = {}) {
  if (typeof value !== 'string') return '';
  const cleaned = value
    .replace(multiline ? MULTILINE_CONTROL_CHARS : CONTROL_CHARS, ' ')
    .trim();
  if (!multiline) {
    return cleaned.replace(/\s+/g, ' ').slice(0, maxLength);
  }
  return cleaned.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').slice(0, maxLength);
}

export function sanitizePage(value) {
  if (typeof value !== 'string') return '/';
  const pathOnly = value.split(/[?#]/, 1)[0].trim();
  if (!pathOnly || !PAGE_PATTERN.test(pathOnly) || pathOnly.length > 180) return '/';
  return pathOnly;
}

export function sanitizeHost(value) {
  if (typeof value !== 'string') return undefined;
  const cleaned = value.trim().toLowerCase();
  if (!cleaned || cleaned.length > 120 || !HOST_PATTERN.test(cleaned)) return undefined;
  return cleaned;
}

export function sanitizeUtm(value) {
  if (!isPlainObject(value)) return undefined;
  const result = {};
  for (const key of UTM_KEYS) {
    const raw = value[key];
    if (typeof raw !== 'string') continue;
    const cleaned = cleanText(raw, 120);
    if (!cleaned) continue;
    if (!/^[\p{L}\p{N}][\p{L}\p{N} ._:/+-]*$/u.test(cleaned)) continue;
    result[key] = cleaned;
  }
  return Object.keys(result).length ? result : undefined;
}

export function sanitizeId(value) {
  if (typeof value !== 'string') return undefined;
  const cleaned = value.trim();
  return ID_PATTERN.test(cleaned) ? cleaned : undefined;
}

export function detectDevice(userAgent = '') {
  const ua = String(userAgent).toLowerCase();
  if (/ipad|tablet|playbook|silk/.test(ua)) return 'tablet';
  if (/mobi|iphone|ipod|android.*mobile|windows phone/.test(ua)) return 'mobile';
  return 'desktop';
}

function validateEventProperties(type, props, errors) {
  const rules = EVENT_RULES[type];
  if (!rules) {
    errors.properties = 'evento não permitido';
    return {};
  }
  if (props === undefined || props === null) return {};
  if (!isPlainObject(props)) {
    errors.properties = 'propriedades inválidas';
    return {};
  }

  rejectUnknownKeys(props, Object.keys(rules), errors);
  const clean = {};
  for (const [key, rule] of Object.entries(rules)) {
    const raw = props[key];
    if (rule.oneOf) {
      if (raw === undefined && !rule.required) continue;
      if (!rule.oneOf.includes(raw)) {
        errors[`properties.${key}`] = 'valor inválido';
        continue;
      }
      clean[key] = raw;
      continue;
    }
    const text = cleanText(raw, rule.max);
    if (!text) {
      if (rule.required) errors[`properties.${key}`] = 'campo obrigatório';
      continue;
    }
    clean[key] = text;
  }
  return clean;
}

export function validateEventPayload(payload) {
  const errors = {};
  if (!isPlainObject(payload)) {
    return { ok: false, errors: { body: 'objeto JSON obrigatório' } };
  }

  rejectUnknownKeys(
    payload,
    ['type', 'visitor_id', 'session_id', 'page', 'utm', 'referrer_host', 'properties'],
    errors,
  );

  const type = typeof payload.type === 'string' ? payload.type : '';
  if (!CLIENT_EVENT_TYPES.includes(type)) {
    errors.type = 'tipo de evento inválido';
  }

  const visitorId = sanitizeId(payload.visitor_id);
  if (!visitorId) errors.visitor_id = 'identificador de visitante inválido';

  const sessionId = sanitizeId(payload.session_id);
  if (!sessionId) errors.session_id = 'identificador de sessão inválido';

  const properties = EVENT_RULES[type]
    ? validateEventProperties(type, payload.properties, errors)
    : {};

  if (Object.keys(errors).length) return { ok: false, errors };

  return {
    ok: true,
    value: {
      type,
      visitor_id: visitorId,
      session_id: sessionId,
      page: sanitizePage(payload.page),
      utm: sanitizeUtm(payload.utm),
      referrer_host: sanitizeHost(payload.referrer_host),
      properties,
    },
  };
}

export function validateLeadPayload(payload) {
  const errors = {};
  if (!isPlainObject(payload)) {
    return { ok: false, errors: { body: 'objeto JSON obrigatório' } };
  }

  rejectUnknownKeys(
    payload,
    [
      'nome',
      'email',
      'empresa',
      'whatsapp',
      'tipo_projeto',
      'mensagem',
      'consentimento',
      'consent_version',
      'website',
      'visitor_id',
      'session_id',
      'page',
      'utm',
      'referrer_host',
    ],
    errors,
  );

  if (typeof payload.website === 'string' && payload.website.trim()) {
    return { ok: true, honeypot: true, value: {} };
  }

  const nome = cleanText(payload.nome, 120);
  if (nome.length < 2) errors.nome = 'informe seu nome';

  const email = cleanText(payload.email, 254).toLowerCase();
  if (!EMAIL_PATTERN.test(email)) errors.email = 'informe um e-mail válido';

  const empresa = cleanText(payload.empresa, 120);

  const phoneDigits = cleanText(payload.whatsapp, 30).replace(/\D/g, '');
  if (phoneDigits && (phoneDigits.length < 8 || phoneDigits.length > 15)) {
    errors.whatsapp = 'informe um WhatsApp válido';
  }

  const tipoProjeto = cleanText(payload.tipo_projeto, 40);
  if (!PROJECT_TYPES.includes(tipoProjeto)) {
    errors.tipo_projeto = 'selecione um tipo de projeto';
  }

  const mensagem = cleanText(payload.mensagem, 2000, { multiline: true });
  if (mensagem.length < 10) errors.mensagem = 'conte um pouco mais sobre o projeto';

  if (payload.consentimento !== true) {
    errors.consentimento = 'é necessário autorizar o contato';
  }

  if (
    payload.consent_version !== undefined &&
    payload.consent_version !== CONSENT_VERSION
  ) {
    errors.consent_version = 'versão de consentimento inválida';
  }

  if (Object.keys(errors).length) return { ok: false, errors };

  return {
    ok: true,
    honeypot: false,
    value: {
      nome,
      email,
      empresa,
      whatsapp: phoneDigits,
      tipo_projeto: tipoProjeto,
      mensagem,
      consentimento: true,
      consent_version: CONSENT_VERSION,
      visitor_id: sanitizeId(payload.visitor_id),
      session_id: sanitizeId(payload.session_id),
      page: sanitizePage(payload.page),
      utm: sanitizeUtm(payload.utm),
      referrer_host: sanitizeHost(payload.referrer_host),
    },
  };
}
