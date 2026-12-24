(() => {
  const authPanel = document.getElementById('dash-auth');
  const authForm = document.getElementById('dash-auth-form');
  const authInput = document.getElementById('metrics-token');
  const authError = document.getElementById('dash-auth-error');
  const app = document.getElementById('dash-app');
  const controls = document.getElementById('dash-controls');
  const fromInput = document.getElementById('dash-from');
  const toInput = document.getElementById('dash-to');
  const message = document.getElementById('dash-message');
  const logoutButton = document.getElementById('logout-button');
  const exportCsvButton = document.getElementById('export-csv');
  const exportJsonButton = document.getElementById('export-json');

  const numberFormatter = new Intl.NumberFormat('pt-BR');
  const percentFormatter = new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });

  let currentToken = '';
  let currentMetrics = null;

  function isoDate(date) {
    return date.toISOString().slice(0, 10);
  }

  function localToday() {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const get = (type) => parts.find((part) => part.type === type)?.value;
    return `${get('year')}-${get('month')}-${get('day')}`;
  }

  function setRange(days) {
    const today = new Date(`${localToday()}T00:00:00Z`);
    const start = new Date(today.getTime() - (days - 1) * 24 * 60 * 60 * 1000);
    fromInput.value = isoDate(start);
    toInput.value = isoDate(today);
    document.querySelectorAll('.dash-preset').forEach((button) => {
      button.classList.toggle('is-active', Number(button.dataset.days) === days);
    });
  }

  function showMessage(text, type = 'info') {
    message.textContent = text;
    message.classList.toggle('is-error', type === 'error');
    message.hidden = !text;
  }

  function showAuthError(text) {
    authError.textContent = text;
    authError.hidden = !text;
  }

  function showAuth() {
    app.hidden = true;
    authPanel.hidden = false;
    authInput.focus();
  }

  function showApp() {
    authPanel.hidden = true;
    app.hidden = false;
  }

  function tokenFromStorage() {
    try {
      return sessionStorage.getItem('sitos_metrics_token') || '';
    } catch {
      return '';
    }
  }

  function storeToken(token) {
    try {
      if (token) sessionStorage.setItem('sitos_metrics_token', token);
      else sessionStorage.removeItem('sitos_metrics_token');
    } catch {
      // Token still works for this page load if sessionStorage is unavailable.
    }
  }

  function apiUrl(path, includeRange = true) {
    const url = new URL(path, window.location.origin);
    if (includeRange) {
      if (fromInput.value) url.searchParams.set('from', fromInput.value);
      if (toInput.value) url.searchParams.set('to', toInput.value);
    }
    return url.toString();
  }

  async function request(path, { includeRange = true, asText = false } = {}) {
    const response = await fetch(apiUrl(path, includeRange), {
      headers: { Authorization: `Bearer ${currentToken}` },
      credentials: 'omit',
    });
    if (response.status === 401) {
      const error = new Error('unauthorized');
      error.status = 401;
      throw error;
    }
    if (!response.ok) {
      let detail = '';
      try {
        const body = await response.json();
        detail = body.message || body.error || '';
      } catch {
        detail = '';
      }
      const error = new Error(detail || `Falha ao carregar (${response.status})`);
      error.status = response.status;
      throw error;
    }
    return asText ? response.text() : response.json();
  }

  function formatNumber(value) {
    return numberFormatter.format(Number(value) || 0);
  }

  function formatPercent(value) {
    if (value === null || value === undefined) return '—';
    return `${percentFormatter.format(value)}%`;
  }

  function setKpi(id, text) {
    const element = document.getElementById(id);
    if (element) element.textContent = text;
  }

  function svgElement(name, attributes = {}) {
    const element = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const [key, value] of Object.entries(attributes)) {
      element.setAttribute(key, String(value));
    }
    return element;
  }

  function renderChart(metrics) {
    const wrap = document.getElementById('dash-chart-wrap');
    wrap.textContent = '';
    const rows = metrics.by_day || [];
    if (!rows.length) {
      const empty = document.createElement('p');
      empty.className = 'dash-message';
      empty.textContent = 'Sem eventos no período. Navegue pela landing com o servidor rodando para gerar dados.';
      wrap.appendChild(empty);
      return;
    }

    const width = 760;
    const height = 280;
    const padding = { top: 20, right: 18, bottom: 36, left: 40 };
    const plotWidth = width - padding.left - padding.right;
    const plotHeight = height - padding.top - padding.bottom;
    const maxVisits = Math.max(1, ...rows.map((row) => row.page_views));
    const maxLeads = Math.max(1, ...rows.map((row) => row.leads), Math.ceil(maxVisits / 4));
    const slot = plotWidth / rows.length;
    const barWidth = Math.min(18, Math.max(5, slot * 0.28));

    const svg = svgElement('svg', {
      class: 'dash-chart',
      viewBox: `0 0 ${width} ${height}`,
      role: 'img',
      'aria-label': 'Gráfico de visitas e leads por dia no período selecionado',
    });

    for (let index = 0; index <= 4; index += 1) {
      const y = padding.top + (plotHeight / 4) * index;
      svg.appendChild(
        svgElement('line', {
          class: 'chart-grid-line',
          x1: padding.left,
          x2: width - padding.right,
          y1: y,
          y2: y,
        }),
      );
      const label = svgElement('text', {
        class: 'chart-axis',
        x: padding.left - 8,
        y: y + 4,
        'text-anchor': 'end',
      });
      label.textContent = formatNumber(Math.round(maxVisits * (1 - index / 4)));
      svg.appendChild(label);
    }

    rows.forEach((row, index) => {
      const center = padding.left + slot * index + slot / 2;
      const visitHeight = (row.page_views / maxVisits) * plotHeight;
      const leadHeight = (row.leads / maxLeads) * plotHeight;
      const baseY = padding.top + plotHeight;

      svg.appendChild(
        svgElement('rect', {
          class: 'chart-bar-visit',
          x: center - barWidth - 2,
          y: baseY - visitHeight,
          width: barWidth,
          height: Math.max(visitHeight, 1),
          rx: 4,
        }),
      );
      svg.appendChild(
        svgElement('rect', {
          class: 'chart-bar-lead',
          x: center + 2,
          y: baseY - leadHeight,
          width: barWidth,
          height: Math.max(leadHeight, 1),
          rx: 4,
        }),
      );

      const labelEvery = rows.length > 18 ? Math.ceil(rows.length / 10) : 1;
      if (index % labelEvery === 0) {
        const text = svgElement('text', {
          class: 'chart-axis',
          x: center,
          y: height - 12,
          'text-anchor': 'middle',
        });
        text.textContent = row.date.slice(5).replace('-', '/');
        svg.appendChild(text);
      }
    });

    wrap.appendChild(svg);
  }

  function renderRates(metrics) {
    const container = document.getElementById('dash-rates');
    container.textContent = '';
    const labels = {
      cta_click: 'Clique em CTA / sessões',
      form_start: 'Início de formulário / sessões',
      form_completion: 'Leads / início de formulário',
      page_to_lead: 'Landing → lead',
      scroll_75: 'Scroll ≥ 75% / sessões',
    };
    for (const [key, label] of Object.entries(labels)) {
      const data = metrics.rates?.[key] || { numerator: 0, denominator: 0, percent: null };
      const row = document.createElement('div');
      row.className = 'rate-row';
      const name = document.createElement('span');
      name.textContent = label;
      const value = document.createElement('strong');
      value.textContent = formatPercent(data.percent);
      const detail = document.createElement('small');
      detail.textContent = `${formatNumber(data.numerator)} / ${formatNumber(data.denominator)}`;
      row.append(name, value, detail);
      container.appendChild(row);
    }

    const events = document.getElementById('dash-events');
    events.textContent = '';
    const counts = Object.entries(metrics.event_counts || {}).sort((a, b) => b[1] - a[1]);
    if (!counts.length) {
      const empty = document.createElement('span');
      empty.className = 'dash-event-pill';
      empty.textContent = 'sem eventos';
      events.appendChild(empty);
      return;
    }
    for (const [name, count] of counts) {
      const pill = document.createElement('span');
      pill.className = 'dash-event-pill';
      const code = document.createElement('code');
      code.textContent = name;
      const value = document.createElement('strong');
      value.textContent = formatNumber(count);
      pill.append(code, value);
      events.appendChild(pill);
    }
  }

  function renderTable(id, rows, columns) {
    const tbody = document.getElementById(id);
    tbody.textContent = '';
    if (!rows || !rows.length) {
      const tr = document.createElement('tr');
      tr.className = 'empty-row';
      const td = document.createElement('td');
      td.colSpan = columns.length;
      td.textContent = 'Sem dados no período.';
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }
    for (const row of rows) {
      const tr = document.createElement('tr');
      for (const column of columns) {
        const td = document.createElement('td');
        td.textContent = column.format ? column.format(row[column.key], row) : row[column.key] ?? '—';
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
  }

  function renderTables(metrics) {
    const conversionColumns = [
      { key: 'label', format: (value, row) => row.label ?? value ?? '—' },
      { key: 'sessions', format: (value) => formatNumber(value) },
      { key: 'leads', format: (value) => formatNumber(value) },
      { key: 'conversion_percent', format: (value) => formatPercent(value) },
    ];
    const pageColumns = [
      { key: 'label' },
      { key: 'page_views', format: (value) => formatNumber(value) },
      { key: 'leads', format: (value) => formatNumber(value) },
      { key: 'conversion_percent', format: (value) => formatPercent(value) },
    ];
    renderTable('table-sources', metrics.by_source, conversionColumns);
    renderTable('table-campaigns', metrics.by_campaign, conversionColumns);
    renderTable('table-pages', metrics.by_page, pageColumns);
    renderTable('table-devices', metrics.by_device, conversionColumns);
    renderTable(
      'table-ctas',
      (metrics.top_ctas || []).map((row) => ({
        label: `${row.placement} / ${row.label}`,
        clicks: row.clicks,
        sessions: row.sessions,
      })),
      [
        { key: 'label' },
        { key: 'clicks', format: (value) => formatNumber(value) },
        { key: 'sessions', format: (value) => formatNumber(value) },
      ],
    );
    renderTable(
      'table-projects',
      metrics.leads_by_project_type,
      [
        { key: 'project_type' },
        { key: 'leads', format: (value) => formatNumber(value) },
      ],
    );
  }

  function renderMetrics(metrics) {
    currentMetrics = metrics;
    setKpi('kpi-page-views', formatNumber(metrics.totals?.page_views));
    setKpi('kpi-sessions', formatNumber(metrics.totals?.sessions));
    setKpi('kpi-conversion', formatPercent(metrics.rates?.page_to_lead?.percent));
    setKpi('kpi-leads', formatNumber(metrics.totals?.leads));
    setKpi('kpi-cta', formatNumber(metrics.totals?.cta_clicks));
    setKpi('kpi-form', formatNumber(metrics.totals?.form_starts));
    renderChart(metrics);
    renderRates(metrics);
    renderTables(metrics);
    const range = metrics.range?.from && metrics.range?.to
      ? `Período: ${metrics.range.from} a ${metrics.range.to} (${metrics.range.timezone}). `
      : '';
    showMessage(`${range}${metrics.totals?.page_views || 0} visitas e ${metrics.totals?.leads || 0} leads no período.`);
  }

  async function loadMetrics() {
    if (!currentToken) {
      showAuth();
      return;
    }
    showMessage('Carregando métricas...');
    try {
      const metrics = await request('/api/metrics');
      showApp();
      renderMetrics(metrics);
    } catch (error) {
      if (error.status === 401) {
        currentToken = '';
        storeToken('');
        showAuthError('Token inválido ou expirado. Tente novamente.');
        showAuth();
        return;
      }
      showMessage(`Não foi possível carregar as métricas: ${error.message || 'erro inesperado'}.`, 'error');
    }
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  authForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const token = authInput.value.trim();
    showAuthError('');
    if (!token) {
      showAuthError('Informe o token de métricas.');
      return;
    }
    currentToken = token;
    await loadMetrics();
    if (currentToken) {
      storeToken(token);
      authInput.value = '';
    }
  });

  controls.addEventListener('submit', (event) => {
    event.preventDefault();
    loadMetrics();
  });

  document.querySelectorAll('.dash-preset').forEach((button) => {
    button.addEventListener('click', () => {
      setRange(Number(button.dataset.days));
      loadMetrics();
    });
  });

  logoutButton.addEventListener('click', () => {
    currentToken = '';
    currentMetrics = null;
    storeToken('');
    showMessage('');
    showAuthError('');
    showAuth();
  });

  exportCsvButton.addEventListener('click', async () => {
    try {
      const csv = await request('/api/metrics.csv', { asText: true });
      downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `sitos-metrics-${localToday()}.csv`);
      showMessage('CSV exportado.');
    } catch (error) {
      showMessage(`Não foi possível exportar o CSV: ${error.message || 'erro inesperado'}.`, 'error');
    }
  });

  exportJsonButton.addEventListener('click', () => {
    if (!currentMetrics) {
      showMessage('Carregue as métricas antes de exportar o JSON.', 'error');
      return;
    }
    downloadBlob(
      new Blob([`${JSON.stringify(currentMetrics, null, 2)}\n`], { type: 'application/json;charset=utf-8' }),
      `sitos-metrics-${localToday()}.json`,
    );
    showMessage('JSON exportado.');
  });

  setRange(30);
  currentToken = tokenFromStorage();
  if (currentToken) loadMetrics();
  else showAuth();
})();
