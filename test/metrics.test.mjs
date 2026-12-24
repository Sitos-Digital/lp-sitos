import assert from 'node:assert/strict';
import test from 'node:test';

import { computeMetrics, localDateFromIso, metricsToCsv } from '../lib/metrics.mjs';

const events = [
  {
    type: 'page_view',
    visitor_id: 'v1',
    session_id: 's1',
    occurred_at: '2026-12-02T01:30:00.000Z',
    page: '/',
    utm: { source: 'instagram', campaign: 'launch' },
    device: 'mobile',
  },
  {
    type: 'cta_click',
    visitor_id: 'v1',
    session_id: 's1',
    occurred_at: '2026-12-02T01:31:00.000Z',
    page: '/',
    utm: { source: 'instagram', campaign: 'launch' },
    device: 'mobile',
    properties: { placement: 'hero', label: 'Quero começar' },
  },
  {
    type: 'form_start',
    visitor_id: 'v1',
    session_id: 's1',
    occurred_at: '2026-12-02T01:32:00.000Z',
    page: '/',
    utm: { source: 'instagram', campaign: 'launch' },
    device: 'mobile',
    properties: { form: 'briefing' },
  },
  {
    type: 'scroll_depth',
    visitor_id: 'v1',
    session_id: 's1',
    occurred_at: '2026-12-02T01:33:00.000Z',
    page: '/',
    utm: { source: 'instagram', campaign: 'launch' },
    device: 'mobile',
    properties: { percent: 75 },
  },
  {
    type: 'page_view',
    visitor_id: 'v2',
    session_id: 's2',
    occurred_at: '2026-12-02T15:00:00.000Z',
    page: '/servicos',
    utm: { source: 'google' },
    device: 'desktop',
  },
  {
    type: 'cta_click',
    visitor_id: 'v2',
    session_id: 's2',
    occurred_at: '2026-12-02T15:01:00.000Z',
    page: '/servicos',
    utm: { source: 'google' },
    device: 'desktop',
    properties: { placement: 'header', label: 'Falar com a Sitos' },
  },
  {
    type: 'cta_click',
    visitor_id: 'v2',
    session_id: 's2',
    occurred_at: '2026-12-02T15:02:00.000Z',
    page: '/servicos',
    utm: { source: 'google' },
    device: 'desktop',
    properties: { placement: 'header', label: 'Falar com a Sitos' },
  },
  {
    type: 'form_start',
    visitor_id: 'v2',
    session_id: 's2',
    occurred_at: '2026-12-02T15:03:00.000Z',
    page: '/servicos',
    utm: { source: 'google' },
    device: 'desktop',
    properties: { form: 'briefing' },
  },
  {
    type: 'page_view',
    visitor_id: 'v3',
    session_id: 's3',
    occurred_at: '2026-12-03T12:00:00.000Z',
    page: '/',
    utm: { source: 'google' },
    device: 'tablet',
  },
];

const leads = [
  {
    id: 'lead1',
    session_id: 's1',
    tipo_projeto: 'site',
    created_at: '2026-12-02T01:35:00.000Z',
    page: '/',
    utm: { source: 'instagram', campaign: 'launch' },
    device: 'mobile',
    nome: 'Ana Confidencial',
    email: 'ana@example.com',
    mensagem: 'Informação privada do briefing',
  },
  {
    id: 'lead2',
    session_id: 's2',
    tipo_projeto: 'plataforma',
    created_at: '2026-12-02T15:05:00.000Z',
    page: '/servicos',
    utm: { source: 'google' },
    device: 'desktop',
    nome: 'Bruno Confidencial',
    email: 'bruno@example.com',
    mensagem: 'Outra informação privada',
  },
];

const generatedAt = new Date('2026-12-04T12:00:00.000Z');

test('localDateFromIso usa o fuso de São Paulo', () => {
  assert.equal(localDateFromIso('2026-12-02T01:30:00.000Z'), '2026-12-01');
  assert.equal(localDateFromIso('2026-12-02T03:00:00.000Z'), '2026-12-02');
  assert.equal(localDateFromIso('data inválida'), null);
});

test('computeMetrics agrega funil, atribuição, dispositivos e série diária', () => {
  const metrics = computeMetrics({ events, leads, generatedAt });

  assert.deepEqual(metrics.range, {
    from: '2026-12-01',
    to: '2026-12-03',
    timezone: 'America/Sao_Paulo',
  });
  assert.deepEqual(metrics.totals, {
    page_views: 3,
    visitors: 3,
    sessions: 3,
    cta_clicks: 3,
    form_starts: 2,
    leads: 2,
    whatsapp_clicks: 0,
    email_clicks: 0,
  });
  assert.deepEqual(metrics.rates, {
    cta_click: { numerator: 2, denominator: 3, percent: 66.67 },
    form_start: { numerator: 2, denominator: 3, percent: 66.67 },
    form_completion: { numerator: 2, denominator: 2, percent: 100 },
    page_to_lead: { numerator: 2, denominator: 3, percent: 66.67 },
    scroll_75: { numerator: 1, denominator: 3, percent: 33.33 },
  });
  assert.deepEqual(metrics.by_day, [
    { date: '2026-12-01', page_views: 1, sessions: 1, cta_clicks: 1, form_starts: 1, leads: 1 },
    { date: '2026-12-02', page_views: 1, sessions: 1, cta_clicks: 2, form_starts: 1, leads: 1 },
    { date: '2026-12-03', page_views: 1, sessions: 1, cta_clicks: 0, form_starts: 0, leads: 0 },
  ]);
  assert.deepEqual(metrics.by_source, [
    {
      label: 'google',
      page_views: 2,
      visitors: 2,
      sessions: 2,
      cta_clicks: 2,
      form_starts: 1,
      leads: 1,
      conversion_percent: 50,
    },
    {
      label: 'instagram',
      page_views: 1,
      visitors: 1,
      sessions: 1,
      cta_clicks: 1,
      form_starts: 1,
      leads: 1,
      conversion_percent: 100,
    },
  ]);
  assert.equal(metrics.by_page.find((row) => row.label === '/').conversion_percent, 50);
  assert.equal(metrics.by_page.find((row) => row.label === '/servicos').conversion_percent, 100);
  assert.deepEqual(metrics.top_ctas, [
    { placement: 'header', label: 'Falar com a Sitos', clicks: 2, sessions: 1 },
    { placement: 'hero', label: 'Quero começar', clicks: 1, sessions: 1 },
  ]);
  assert.deepEqual(metrics.leads_by_project_type, [
    { project_type: 'plataforma', leads: 1 },
    { project_type: 'site', leads: 1 },
  ]);
  assert.equal(metrics.event_counts.lead_created, undefined);
  assert.equal(metrics.latest_activity_at, '2026-12-03T12:00:00.000Z');
  assert.equal(metrics.generated_at, generatedAt.toISOString());
});

test('computeMetrics aplica filtros inclusivos no fuso local', () => {
  const firstDay = computeMetrics({
    events,
    leads,
    from: '2026-12-01',
    to: '2026-12-01',
    generatedAt,
  });
  assert.equal(firstDay.totals.page_views, 1);
  assert.equal(firstDay.totals.leads, 1);
  assert.equal(firstDay.totals.sessions, 1);

  const secondDay = computeMetrics({
    events,
    leads,
    from: '2026-12-02',
    to: '2026-12-02',
    generatedAt,
  });
  assert.equal(secondDay.totals.page_views, 1);
  assert.equal(secondDay.totals.leads, 1);
  assert.equal(secondDay.totals.cta_clicks, 2);

  const empty = computeMetrics({
    events,
    leads,
    from: '2026-12-10',
    to: '2026-12-12',
    generatedAt,
  });
  assert.equal(empty.totals.page_views, 0);
  assert.equal(empty.totals.leads, 0);
  assert.deepEqual(empty.by_day.map((row) => row.date), ['2026-12-10', '2026-12-11', '2026-12-12']);
});

test('computeMetrics rejeita datas inválidas e intervalos invertidos', () => {
  assert.throws(() => computeMetrics({ from: '2026-02-30' }), RangeError);
  assert.throws(() => computeMetrics({ from: '2026-12-20', to: '2026-12-01' }), RangeError);
  assert.throws(() => computeMetrics({ from: '20/12/2026' }), RangeError);
});

test('métricas agregadas não expõem dados pessoais dos leads', () => {
  const serialized = JSON.stringify(computeMetrics({ events, leads, generatedAt }));
  assert.doesNotMatch(serialized, /Ana Confidencial|ana@example\.com|Bruno Confidencial/);
  assert.doesNotMatch(serialized, /Informação privada|Outra informação privada/);
});

test('metricsToCsv escapa células e neutraliza fórmulas', () => {
  const metrics = computeMetrics({ events, leads, generatedAt });
  metrics.by_source = [
    {
      label: '=SUM(A1:A2)',
      page_views: 1,
      sessions: 1,
      cta_clicks: 0,
      form_starts: 0,
      leads: 0,
      conversion_percent: 0,
    },
    {
      label: 'a,b "c"',
      page_views: 2,
      sessions: 2,
      cta_clicks: 0,
      form_starts: 0,
      leads: 1,
      conversion_percent: 50,
    },
  ];
  metrics.top_ctas = [
    { placement: '\t=1+1', label: 'hero', clicks: 1, sessions: 1 },
    { placement: '  +cmd', label: 'header', clicks: 1, sessions: 1 },
  ];

  const csv = metricsToCsv(metrics);
  assert.match(csv, /^section,dimension,label,metric,numerator,denominator,value,unit,window_start,window_end,timezone,generated_at\r\n/);
  assert.match(csv, /\r\nby_source,label,'=SUM\(A1:A2\),page_views,/);
  assert.match(csv, /\r\nby_source,label,"a,b ""c""",page_views,/);
  assert.match(csv, /\r\ntop_ctas,placement,'\t=1\+1 \/ hero,clicks,/);
  assert.match(csv, /\r\ntop_ctas,placement,'  \+cmd \/ header,clicks,/);
  assert.match(csv, /\r\nrates,,,page_to_lead,2,3,66\.67,percent,/);
  assert.ok(csv.endsWith('\r\n'));
});
