(() => {
  const UTM_MAP = {
    utm_source: 'source',
    utm_medium: 'medium',
    utm_campaign: 'campaign',
    utm_content: 'content',
    utm_term: 'term',
  };
  const EVENT_ALLOWLIST = new Set([
    'page_view',
    'cta_click',
    'form_start',
    'scroll_depth',
    'service_view',
    'faq_open',
    'whatsapp_click',
    'email_click',
  ]);

  const params = new URLSearchParams(window.location.search);
  const disabledByQuery = params.get('no_track') === '1';
  const disabledByDnt = navigator.doNotTrack === '1' || window.doNotTrack === '1';
  const enabled = !disabledByQuery && !disabledByDnt;

  function storageArea(name) {
    try {
      return window[name] || null;
    } catch {
      return null;
    }
  }

  const localArea = storageArea('localStorage');
  const sessionArea = storageArea('sessionStorage');

  const safeStorage = {
    get(storage, key) {
      if (!storage) return null;
      try {
        return storage.getItem(key);
      } catch {
        return null;
      }
    },
    set(storage, key, value) {
      if (!storage) return;
      try {
        storage.setItem(key, value);
      } catch {
        // Storage can be unavailable in private contexts; IDs remain ephemeral.
      }
    },
  };

  function randomId(prefix) {
    if (window.crypto?.randomUUID) return `${prefix}_${window.crypto.randomUUID()}`;
    const random = Math.random().toString(36).slice(2);
    return `${prefix}_${Date.now().toString(36)}${random}`;
  }

  const visitorId = safeStorage.get(localArea, 'sitos_visitor_id') || randomId('v');
  safeStorage.set(localArea, 'sitos_visitor_id', visitorId);

  const sessionId = safeStorage.get(sessionArea, 'sitos_session_id') || randomId('s');
  safeStorage.set(sessionArea, 'sitos_session_id', sessionId);

  function captureUtm() {
    let utm = {};
    try {
      const stored = safeStorage.get(sessionArea, 'sitos_utm');
      if (stored) utm = JSON.parse(stored) || {};
    } catch {
      utm = {};
    }

    let changed = false;
    for (const [queryKey, key] of Object.entries(UTM_MAP)) {
      const value = params.get(queryKey);
      if (value && value.trim()) {
        utm[key] = value.trim().slice(0, 120);
        changed = true;
      }
    }

    if (changed && enabled) {
      safeStorage.set(sessionArea, 'sitos_utm', JSON.stringify(utm));
    }
    return utm;
  }

  const utm = captureUtm();

  function referrerHost() {
    if (!document.referrer) return undefined;
    try {
      const url = new URL(document.referrer);
      return url.host === window.location.host ? undefined : url.host;
    } catch {
      return undefined;
    }
  }

  function track(type, properties = {}) {
    if (!enabled || !EVENT_ALLOWLIST.has(type)) return;
    const payload = {
      type,
      visitor_id: visitorId,
      session_id: sessionId,
      page: window.location.pathname || '/',
      utm: Object.keys(utm).length ? utm : undefined,
      referrer_host: referrerHost(),
      properties,
    };

    window
      .fetch('/api/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        keepalive: true,
        credentials: 'omit',
      })
      .catch(() => {
        // Analytics must never interrupt the page or the lead form.
      });
  }

  function once(key) {
    const storageKey = `sitos_once_${key}`;
    if (safeStorage.get(sessionArea, storageKey)) return false;
    safeStorage.set(sessionArea, storageKey, '1');
    return true;
  }

  function getContext() {
    return {
      visitor_id: visitorId,
      session_id: sessionId,
      utm: Object.keys(utm).length ? utm : undefined,
      page: window.location.pathname || '/',
      referrer_host: referrerHost(),
    };
  }

  window.sitosAnalytics = { track, getContext, enabled };

  function initPageView() {
    if (!enabled) return;
    if (once(`page_view_${window.location.pathname}`)) {
      track('page_view', {});
    }
  }

  function initCtas() {
    if (!enabled) return;
    document.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;

      const cta = target.closest('[data-track-cta]');
      if (cta) {
        const label = cta.getAttribute('data-label') || cta.textContent.trim().slice(0, 80);
        const placement = cta.getAttribute('data-placement') || 'page';
        const href = cta.getAttribute('href') || '';
        track('cta_click', { placement, label, target: href.slice(0, 120) });
        return;
      }

      const trackedLink = target.closest('[data-track]');
      if (!trackedLink) return;
      const type = trackedLink.getAttribute('data-track');
      if (type === 'whatsapp_click' || type === 'email_click') {
        track(type, {
          placement: trackedLink.getAttribute('data-placement') || 'page',
        });
      }
    });
  }

  function initFormStart() {
    if (!enabled) return;
    const form = document.getElementById('lead-form');
    if (!form) return;
    form.addEventListener('focusin', () => {
      if (once(`form_start_${window.location.pathname}`)) {
        track('form_start', { form: 'briefing' });
      }
    });
  }

  function initScrollDepth() {
    if (!enabled) return;
    const milestones = [25, 50, 75, 100];
    let scheduled = false;

    function measure() {
      scheduled = false;
      const root = document.documentElement;
      const available = root.scrollHeight - window.innerHeight;
      const progress = available <= 0 ? 100 : Math.min(100, Math.max(0, (window.scrollY / available) * 100));
      for (const milestone of milestones) {
        if (progress >= milestone && once(`scroll_${window.location.pathname}_${milestone}`)) {
          track('scroll_depth', { percent: milestone });
        }
      }
    }

    window.addEventListener(
      'scroll',
      () => {
        if (scheduled) return;
        scheduled = true;
        window.requestAnimationFrame(measure);
      },
      { passive: true },
    );
    measure();
  }

  function initServiceViews() {
    if (!enabled || !('IntersectionObserver' in window)) return;
    const cards = document.querySelectorAll('[data-service]');
    if (!cards.length) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const service = entry.target.getAttribute('data-service');
          if (service && once(`service_${service}`)) {
            track('service_view', { service: service.slice(0, 80) });
          }
          observer.unobserve(entry.target);
        }
      },
      { threshold: 0.55 },
    );
    cards.forEach((card) => observer.observe(card));
  }

  function initFaq() {
    if (!enabled) return;
    const items = document.querySelectorAll('details[data-faq]');
    items.forEach((item) => {
      item.addEventListener('toggle', () => {
        if (!item.open) return;
        const summary = item.querySelector('summary');
        const question = summary ? summary.textContent.trim().slice(0, 120) : 'pergunta';
        track('faq_open', { question });
      });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      initPageView();
      initCtas();
      initFormStart();
      initScrollDepth();
      initServiceViews();
      initFaq();
    });
  } else {
    initPageView();
    initCtas();
    initFormStart();
    initScrollDepth();
    initServiceViews();
    initFaq();
  }
})();
