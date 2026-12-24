(() => {
  const header = document.querySelector('[data-header]');
  const menuToggle = document.querySelector('[data-menu-toggle]');
  const menuPanel = document.querySelector('[data-menu]');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  function syncHeaderOnScroll() {
    if (!header) return;
    header.classList.toggle('is-scrolled', window.scrollY > 12);
  }

  syncHeaderOnScroll();
  window.addEventListener('scroll', syncHeaderOnScroll, { passive: true });

  function setMenu(open, { restoreFocus = false } = {}) {
    if (!menuToggle || !menuPanel) return;
    menuToggle.setAttribute('aria-expanded', String(open));
    menuToggle.setAttribute('aria-label', open ? 'Fechar menu' : 'Abrir menu');
    menuPanel.hidden = !open;
    document.body.classList.toggle('menu-open', open);
    header?.classList.toggle('is-menu-open', open);
    if (open) {
      menuPanel.querySelector('a')?.focus();
    } else if (restoreFocus) {
      menuToggle.focus();
    }
  }

  if (menuToggle && menuPanel) {
    menuToggle.addEventListener('click', () => {
      const open = menuToggle.getAttribute('aria-expanded') === 'true';
      setMenu(!open);
    });
    menuPanel.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('a')) setMenu(false);
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && menuToggle.getAttribute('aria-expanded') === 'true') {
        setMenu(false, { restoreFocus: true });
      }
    });
    window.addEventListener('resize', () => {
      if (window.innerWidth > 1020 && menuToggle.getAttribute('aria-expanded') === 'true') {
        setMenu(false);
      }
    });
  }

  const form = document.getElementById('lead-form');
  if (!form) return;

  const formWrap = document.getElementById('form-wrap');
  const successPanel = document.getElementById('form-success');
  const summary = document.getElementById('form-summary');
  const submitButton = document.getElementById('submit-button');
  const submitLabel = submitButton?.querySelector('.button-label');
  const successReference = document.getElementById('success-reference');

  const fieldNames = ['nome', 'email', 'empresa', 'whatsapp', 'tipo_projeto', 'mensagem', 'consentimento'];

  function fieldElement(name) {
    return form.elements.namedItem(name);
  }

  function validationMessage(name) {
    const element = fieldElement(name);
    if (!element) return '';
    const value = typeof element.value === 'string' ? element.value.trim() : '';

    if (name === 'nome' && value.length < 2) return 'Informe seu nome.';
    if (name === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)) {
      return 'Informe um e-mail válido.';
    }
    if (name === 'whatsapp' && value) {
      const digits = value.replace(/\D/g, '');
      if (digits.length < 8 || digits.length > 15) return 'Informe um WhatsApp válido ou deixe em branco.';
    }
    if (name === 'tipo_projeto' && !value) return 'Selecione um tipo de projeto.';
    if (name === 'mensagem' && value.length < 10) return 'Conte um pouco mais sobre o projeto (mínimo de 10 caracteres).';
    if (name === 'consentimento' && !element.checked) return 'É necessário autorizar o contato.';
    return '';
  }

  function setFieldError(name, message) {
    const wrapper = form.querySelector(`[data-field="${name}"]`);
    const element = fieldElement(name);
    const error = form.querySelector(`[data-error-for="${name}"]`);
    if (wrapper) wrapper.classList.toggle('has-error', Boolean(message));
    if (element && 'setAttribute' in element) {
      if (message) element.setAttribute('aria-invalid', 'true');
      else element.removeAttribute('aria-invalid');
    }
    if (error) error.textContent = message;
  }

  function clearSummary() {
    if (!summary) return;
    summary.hidden = true;
    summary.textContent = '';
  }

  function showSummary(title, messages) {
    if (!summary) return;
    summary.textContent = '';
    const heading = document.createElement('strong');
    heading.textContent = title;
    summary.appendChild(heading);
    if (messages.length) {
      const list = document.createElement('ul');
      for (const message of messages) {
        const item = document.createElement('li');
        item.textContent = message;
        list.appendChild(item);
      }
      summary.appendChild(list);
    }
    summary.hidden = false;
  }

  function validateAll() {
    const errors = {};
    for (const name of fieldNames) {
      const message = validationMessage(name);
      setFieldError(name, message);
      if (message) errors[name] = message;
    }
    return errors;
  }

  function focusFirstInvalid(errors) {
    const firstName = fieldNames.find((name) => errors[name]);
    const element = firstName ? fieldElement(firstName) : null;
    if (element && typeof element.focus === 'function') element.focus();
  }

  form.addEventListener('input', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const name = target.getAttribute('name');
    if (name && fieldNames.includes(name)) {
      setFieldError(name, validationMessage(name));
    }
    if (summary && !summary.hidden) clearSummary();
  });

  form.addEventListener('change', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const name = target.getAttribute('name');
    if (name && fieldNames.includes(name)) {
      setFieldError(name, validationMessage(name));
    }
  });

  form.addEventListener('focusout', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const name = target.getAttribute('name');
    if (name && fieldNames.includes(name) && (target.value || target.checked)) {
      setFieldError(name, validationMessage(name));
    }
  });

  async function submitLead(payload) {
    const response = await window.fetch('/api/leads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      credentials: 'omit',
    });
    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    return { response, data };
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearSummary();
    const errors = validateAll();
    if (Object.keys(errors).length) {
      showSummary('Revise os campos abaixo antes de enviar.', Object.values(errors));
      focusFirstInvalid(errors);
      return;
    }

    const context = window.sitosAnalytics?.getContext?.() || {};
    const payload = {
      nome: String(fieldElement('nome').value).trim(),
      email: String(fieldElement('email').value).trim(),
      empresa: String(fieldElement('empresa').value).trim(),
      whatsapp: String(fieldElement('whatsapp').value).trim(),
      tipo_projeto: String(fieldElement('tipo_projeto').value).trim(),
      mensagem: String(fieldElement('mensagem').value).trim(),
      consentimento: Boolean(fieldElement('consentimento').checked),
      consent_version: '2026-12-01',
      website: String(fieldElement('website')?.value || ''),
      visitor_id: context.visitor_id,
      session_id: context.session_id,
      page: context.page || window.location.pathname || '/',
      utm: context.utm,
      referrer_host: context.referrer_host,
    };

    if (submitButton) submitButton.disabled = true;
    submitButton?.classList.add('is-loading');
    if (submitLabel) submitLabel.textContent = 'Enviando...';

    try {
      const { response, data } = await submitLead(payload);
      if (response.ok && data?.ok) {
        if (successReference) successReference.textContent = data.id || 'recebido';
        if (formWrap) formWrap.hidden = true;
        if (successPanel) {
          successPanel.hidden = false;
          successPanel.focus({ preventScroll: true });
          successPanel.scrollIntoView({
            behavior: reducedMotion.matches ? 'auto' : 'smooth',
            block: 'center',
          });
        }
        return;
      }

      if (response.status === 422 && data?.fields) {
        const serverErrors = {};
        for (const [name, message] of Object.entries(data.fields)) {
          if (fieldNames.includes(name)) {
            serverErrors[name] = String(message);
            setFieldError(name, String(message));
          }
        }
        const messages = Object.values(serverErrors);
        showSummary('Revise os campos abaixo antes de enviar.', messages.length ? messages : ['Verifique os dados informados.']);
        focusFirstInvalid(serverErrors);
        return;
      }

      if (response.status === 429) {
        showSummary('Muitas tentativas em pouco tempo.', ['Aguarde alguns minutos e tente novamente.']);
        return;
      }

      showSummary('Não foi possível enviar agora.', ['Tente novamente em instantes ou fale diretamente pelo WhatsApp.']);
    } catch {
      showSummary('Não foi possível enviar agora.', ['Verifique sua conexão e tente novamente, ou fale diretamente pelo WhatsApp.']);
    } finally {
      if (submitButton) submitButton.disabled = false;
      submitButton?.classList.remove('is-loading');
      if (submitLabel) submitLabel.textContent = 'Enviar briefing';
    }
  });
})();
