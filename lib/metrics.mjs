const DEFAULT_TIMEZONE = 'America/Sao_Paulo';
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function roundTwo(value) {
  return Math.round(value * 100) / 100;
}

function percent(numerator, denominator) {
  if (!denominator) return null;
  return roundTwo((numerator / denominator) * 100);
}

function parseDate(value) {
  if (!value) return null;
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) {
    throw new RangeError('Use datas no formato YYYY-MM-DD.');
  }
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new RangeError(`Data inválida: ${value}`);
  }
  return value;
}

export function localDateFromIso(value, timeZone = DEFAULT_TIMEZONE) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const get = (type) => parts.find((part) => part.type === type)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function listDates(from, to) {
  const dates = [];
  let cursor = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  while (cursor <= end) {
    dates.push(cursor.toISOString().slice(0, 10));
    cursor = new Date(cursor.getTime() + 24 * 60 * 60 * 1000);
  }
  return dates;
}

function getUtmValue(utm, key) {
  if (!utm || typeof utm !== 'object') return '(direto)';
  const value = utm[key];
  return typeof value === 'string' && value.trim() ? value.trim() : '(direto)';
}

function aggregateDimension(events, leads, keyFn) {
  const groups = new Map();
  const getGroup = (label) => {
    if (!groups.has(label)) {
      groups.set(label, {
        label,
        page_views: 0,
        visitors: new Set(),
        sessions: new Set(),
        cta_clicks: 0,
        cta_sessions: new Set(),
        form_starts: 0,
        form_start_sessions: new Set(),
        leads: 0,
        lead_sessions: new Set(),
      });
    }
    return groups.get(label);
  };

  for (const event of events) {
    const group = getGroup(keyFn(event));
    if (event.type === 'page_view') {
      group.page_views += 1;
      if (event.visitor_id) group.visitors.add(event.visitor_id);
      if (event.session_id) group.sessions.add(event.session_id);
    } else if (event.type === 'cta_click') {
      group.cta_clicks += 1;
      if (event.session_id) group.cta_sessions.add(event.session_id);
    } else if (event.type === 'form_start') {
      group.form_starts += 1;
      if (event.session_id) group.form_start_sessions.add(event.session_id);
    }
  }

  for (const lead of leads) {
    const group = getGroup(keyFn(lead));
    group.leads += 1;
    group.lead_sessions.add(lead.session_id || `lead:${lead.id}`);
  }

  return [...groups.values()]
    .map((group) => ({
      label: group.label,
      page_views: group.page_views,
      visitors: group.visitors.size,
      sessions: group.sessions.size,
      cta_clicks: group.cta_clicks,
      form_starts: group.form_starts,
      leads: group.leads,
      conversion_percent: percent(group.lead_sessions.size, group.sessions.size),
    }))
    .sort((a, b) => b.sessions - a.sessions || b.leads - a.leads || a.label.localeCompare(b.label));
}

export function computeMetrics({
  events = [],
  leads = [],
  from = null,
  to = null,
  timezone = DEFAULT_TIMEZONE,
  generatedAt = new Date(),
} = {}) {
  const rangeFrom = parseDate(from);
  const rangeTo = parseDate(to);
  if (rangeFrom && rangeTo && rangeFrom > rangeTo) {
    throw new RangeError('A data inicial deve ser anterior ou igual à data final.');
  }

  const eventDates = new Map();
  const leadDates = new Map();
  const filteredEvents = [];
  const filteredLeads = [];

  for (const event of events) {
    const day = localDateFromIso(event.occurred_at || event.received_at, timezone);
    if (!day) continue;
    if (rangeFrom && day < rangeFrom) continue;
    if (rangeTo && day > rangeTo) continue;
    eventDates.set(event, day);
    filteredEvents.push(event);
  }

  for (const lead of leads) {
    const day = localDateFromIso(lead.created_at, timezone);
    if (!day) continue;
    if (rangeFrom && day < rangeFrom) continue;
    if (rangeTo && day > rangeTo) continue;
    leadDates.set(lead, day);
    filteredLeads.push(lead);
  }

  const pageViews = filteredEvents.filter((event) => event.type === 'page_view');
  const ctaClicks = filteredEvents.filter((event) => event.type === 'cta_click');
  const formStarts = filteredEvents.filter((event) => event.type === 'form_start');
  const scrollDepth = filteredEvents.filter((event) => event.type === 'scroll_depth');

  const pageSessions = new Set(pageViews.map((event) => event.session_id).filter(Boolean));
  const visitors = new Set(pageViews.map((event) => event.visitor_id).filter(Boolean));
  const ctaSessions = new Set(ctaClicks.map((event) => event.session_id).filter(Boolean));
  const formStartSessions = new Set(formStarts.map((event) => event.session_id).filter(Boolean));
  const scroll75Sessions = new Set(
    scrollDepth
      .filter((event) => Number(event.properties?.percent) >= 75)
      .map((event) => event.session_id)
      .filter(Boolean),
  );
  const leadSessions = new Set(
    filteredLeads.map((lead) => lead.session_id || `lead:${lead.id}`),
  );

  const eventCounts = {};
  for (const event of filteredEvents) {
    eventCounts[event.type] = (eventCounts[event.type] || 0) + 1;
  }

  const topCtasMap = new Map();
  for (const event of ctaClicks) {
    const placement = event.properties?.placement || '(não informado)';
    const label = event.properties?.label || '(não informado)';
    const key = `${placement}\u0000${label}`;
    if (!topCtasMap.has(key)) {
      topCtasMap.set(key, {
        placement,
        label,
        clicks: 0,
        sessions: new Set(),
      });
    }
    const row = topCtasMap.get(key);
    row.clicks += 1;
    if (event.session_id) row.sessions.add(event.session_id);
  }
  const topCtas = [...topCtasMap.values()]
    .map((row) => ({ ...row, sessions: row.sessions.size }))
    .sort((a, b) => b.clicks - a.clicks || a.label.localeCompare(b.label));

  const projectTypes = new Map();
  for (const lead of filteredLeads) {
    const type = lead.tipo_projeto || 'indefinido';
    projectTypes.set(type, (projectTypes.get(type) || 0) + 1);
  }

  const totalLeads = filteredLeads.length;
  const eventDayList = [...eventDates.values()];
  const leadDayList = [...leadDates.values()];
  const allDays = [...eventDayList, ...leadDayList].sort();
  const effectiveFrom = rangeFrom || allDays[0] || null;
  const effectiveTo = rangeTo || allDays[allDays.length - 1] || null;
  const dayList = effectiveFrom && effectiveTo ? listDates(effectiveFrom, effectiveTo) : [];

  const dailyBuckets = new Map(
    dayList.map((date) => [
      date,
      { date, page_views: 0, sessions: new Set(), cta_clicks: 0, form_starts: 0, leads: 0 },
    ]),
  );
  for (const event of filteredEvents) {
    const bucket = dailyBuckets.get(eventDates.get(event));
    if (!bucket) continue;
    if (event.type === 'page_view') {
      bucket.page_views += 1;
      if (event.session_id) bucket.sessions.add(event.session_id);
    } else if (event.type === 'cta_click') {
      bucket.cta_clicks += 1;
    } else if (event.type === 'form_start') {
      bucket.form_starts += 1;
    }
  }
  for (const lead of filteredLeads) {
    const bucket = dailyBuckets.get(leadDates.get(lead));
    if (bucket) bucket.leads += 1;
  }

  const timestamps = [
    ...filteredEvents.map((event) => event.occurred_at || event.received_at),
    ...filteredLeads.map((lead) => lead.created_at),
  ]
    .filter(Boolean)
    .sort();

  const bySource = aggregateDimension(filteredEvents, filteredLeads, (item) =>
    getUtmValue(item.utm, 'source'),
  );
  const byCampaign = aggregateDimension(filteredEvents, filteredLeads, (item) =>
    getUtmValue(item.utm, 'campaign'),
  );
  const byContent = aggregateDimension(filteredEvents, filteredLeads, (item) =>
    getUtmValue(item.utm, 'content'),
  );
  const byPage = aggregateDimension(filteredEvents, filteredLeads, (item) =>
    item.page || '/',
  );
  const byDevice = aggregateDimension(filteredEvents, filteredLeads, (item) =>
    item.device || 'desktop',
  );

  return {
    generated_at: generatedAt.toISOString(),
    range: {
      from: effectiveFrom,
      to: effectiveTo,
      timezone,
    },
    totals: {
      page_views: pageViews.length,
      visitors: visitors.size,
      sessions: pageSessions.size,
      cta_clicks: ctaClicks.length,
      form_starts: formStarts.length,
      leads: totalLeads,
      whatsapp_clicks: eventCounts.whatsapp_click || 0,
      email_clicks: eventCounts.email_click || 0,
    },
    rates: {
      cta_click: {
        numerator: ctaSessions.size,
        denominator: pageSessions.size,
        percent: percent(ctaSessions.size, pageSessions.size),
      },
      form_start: {
        numerator: formStartSessions.size,
        denominator: pageSessions.size,
        percent: percent(formStartSessions.size, pageSessions.size),
      },
      form_completion: {
        numerator: leadSessions.size,
        denominator: formStartSessions.size,
        percent: percent(leadSessions.size, formStartSessions.size),
      },
      page_to_lead: {
        numerator: leadSessions.size,
        denominator: pageSessions.size,
        percent: percent(leadSessions.size, pageSessions.size),
      },
      scroll_75: {
        numerator: scroll75Sessions.size,
        denominator: pageSessions.size,
        percent: percent(scroll75Sessions.size, pageSessions.size),
      },
    },
    event_counts: eventCounts,
    by_day: [...dailyBuckets.values()].map((bucket) => ({
      date: bucket.date,
      page_views: bucket.page_views,
      sessions: bucket.sessions.size,
      cta_clicks: bucket.cta_clicks,
      form_starts: bucket.form_starts,
      leads: bucket.leads,
    })),
    by_source: bySource,
    by_campaign: byCampaign,
    by_content: byContent,
    by_page: byPage,
    by_device: byDevice,
    top_ctas: topCtas,
    leads_by_project_type: [...projectTypes.entries()]
      .map(([project_type, leads]) => ({ project_type, leads }))
      .sort((a, b) => b.leads - a.leads || a.project_type.localeCompare(b.project_type)),
    latest_activity_at: timestamps.length ? timestamps[timestamps.length - 1] : null,
  };
}

function csvCell(value) {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text) || /^\s+[=+\-@]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}

function csvRow(cells) {
  return cells.map(csvCell).join(',');
}

export function metricsToCsv(metrics) {
  const windowStart = metrics.range?.from || '';
  const windowEnd = metrics.range?.to || '';
  const timezone = metrics.range?.timezone || DEFAULT_TIMEZONE;
  const generatedAt = metrics.generated_at || '';
  const common = [windowStart, windowEnd, timezone, generatedAt];
  const rows = [[
    'section',
    'dimension',
    'label',
    'metric',
    'numerator',
    'denominator',
    'value',
    'unit',
    'window_start',
    'window_end',
    'timezone',
    'generated_at',
  ]];

  for (const [metric, value] of Object.entries(metrics.totals || {})) {
    rows.push(['totals', '', '', metric, '', '', value, 'count', ...common]);
  }
  for (const [metric, data] of Object.entries(metrics.rates || {})) {
    rows.push([
      'rates',
      '',
      '',
      metric,
      data.numerator,
      data.denominator,
      data.percent ?? '',
      'percent',
      ...common,
    ]);
  }
  for (const row of metrics.by_day || []) {
    rows.push(['by_day', 'date', row.date, 'page_views', '', '', row.page_views, 'count', ...common]);
    rows.push(['by_day', 'date', row.date, 'sessions', '', '', row.sessions, 'count', ...common]);
    rows.push(['by_day', 'date', row.date, 'cta_clicks', '', '', row.cta_clicks, 'count', ...common]);
    rows.push(['by_day', 'date', row.date, 'form_starts', '', '', row.form_starts, 'count', ...common]);
    rows.push(['by_day', 'date', row.date, 'leads', '', '', row.leads, 'count', ...common]);
  }

  const dimensions = [
    ['by_source', metrics.by_source || []],
    ['by_campaign', metrics.by_campaign || []],
    ['by_content', metrics.by_content || []],
    ['by_page', metrics.by_page || []],
    ['by_device', metrics.by_device || []],
  ];
  for (const [section, values] of dimensions) {
    for (const row of values) {
      rows.push([section, 'label', row.label, 'page_views', '', '', row.page_views, 'count', ...common]);
      rows.push([section, 'label', row.label, 'sessions', '', '', row.sessions, 'count', ...common]);
      rows.push([section, 'label', row.label, 'cta_clicks', '', '', row.cta_clicks, 'count', ...common]);
      rows.push([section, 'label', row.label, 'form_starts', '', '', row.form_starts, 'count', ...common]);
      rows.push([section, 'label', row.label, 'leads', '', '', row.leads, 'count', ...common]);
      rows.push([
        section,
        'label',
        row.label,
        'conversion',
        row.leads,
        row.sessions,
        row.conversion_percent ?? '',
        'percent',
        ...common,
      ]);
    }
  }

  for (const row of metrics.top_ctas || []) {
    rows.push([
      'top_ctas',
      'placement',
      `${row.placement} / ${row.label}`,
      'clicks',
      '',
      '',
      row.clicks,
      'count',
      ...common,
    ]);
  }
  for (const row of metrics.leads_by_project_type || []) {
    rows.push([
      'leads_by_project_type',
      'project_type',
      row.project_type,
      'leads',
      '',
      '',
      row.leads,
      'count',
      ...common,
    ]);
  }

  return `${rows.map(csvRow).join('\r\n')}\r\n`;
}
