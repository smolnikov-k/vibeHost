/**
 * VibeHosting Forms — тихая пересылка данных форм в Telegram
 *
 * Авто-режим (инжектится при деплое):
 *   <script src="https://hostingvibe.ru/api/vibe-forms.js" data-vibe-auto data-slug="my-site"></script>
 *   Перехватывает ВСЕ формы на странице, тихо отправляет данные на сервер.
 *   Сайт работает как обычно — ничего не ломается.
 *
 * Ручной режим:
 *   <form data-vibe-form data-vibe-slug="my-site">
 *   Перехватывает только формы с data-vibe-form, показывает "Отправлено".
 */
(function () {
  'use strict';

  // Guard against double initialization (auto-injection + manual include)
  if (window.__vibeFormsInit) return;
  window.__vibeFormsInit = true;

  var API_BASE = 'https://hostingvibe.ru/api';
  var API = API_BASE + '/forms/';
  var script = document.currentScript;
  var autoMode = script && script.hasAttribute('data-vibe-auto');
  var globalSlug = script && script.getAttribute('data-slug');
  var globalMetrikaId = sanitizeCounterId(script && script.getAttribute('data-metrika-id'));
  var siteContextPromise = null;

  function normalizeHost(value) {
    return String(value || '').toLowerCase().replace(/:\d+$/, '');
  }

  function sanitizeSlug(value) {
    var slug = String(value || '').toLowerCase().trim();
    return /^[a-z0-9][-a-z0-9]*$/.test(slug) ? slug : null;
  }

  function sanitizeCounterId(value) {
    var id = String(value || '').replace(/\D/g, '');
    return id || null;
  }

  function getSlugFromHost() {
    var match = normalizeHost(location.hostname).match(/^([a-z0-9-]+)\.hostingvibe\.ru$/);
    return match ? sanitizeSlug(match[1]) : null;
  }

  function getSlugFromMeta() {
    var meta = document.querySelector('meta[name="vibe-slug"]');
    return sanitizeSlug(meta && meta.getAttribute('content'));
  }

  function detectMetrikaIdFromPage() {
    for (var i = 0; i < document.scripts.length; i++) {
      var text = document.scripts[i].textContent || '';
      var match = text.match(/ym\((\d+),\s*["']init["']/);
      if (match) return sanitizeCounterId(match[1]);
    }
    return null;
  }

  function getLocalContext() {
    return {
      slug: sanitizeSlug(globalSlug) || getSlugFromHost() || getSlugFromMeta(),
      metrikaId: globalMetrikaId || detectMetrikaIdFromPage(),
    };
  }

  function ensureSiteContext() {
    if (siteContextPromise) return siteContextPromise;

    siteContextPromise = Promise.resolve().then(function () {
      var local = getLocalContext();
      if ((local.slug && local.metrikaId) || typeof fetch !== 'function') {
        return local;
      }

      var host = normalizeHost(location.hostname);
      if (!host) return local;

      return fetch(API_BASE + '/site-context?host=' + encodeURIComponent(host), {
        method: 'GET',
        mode: 'cors',
        credentials: 'omit',
        cache: 'no-store',
        keepalive: true,
        headers: { 'Accept': 'application/json' },
      })
        .then(function (res) {
          if (!res.ok) throw new Error('site-context ' + res.status);
          return res.json();
        })
        .then(function (payload) {
          return {
            slug: local.slug || sanitizeSlug(payload && payload.slug),
            metrikaId: local.metrikaId || sanitizeCounterId(payload && payload.metrikaId),
          };
        })
        .catch(function () {
          return local;
        });
    });

    return siteContextPromise;
  }

  // Яндекс.Метрика: отправить цель при отправке формы
  function sendMetrikaGoal(formName) {
    ensureSiteContext().then(function (context) {
      if (context && context.metrikaId && window.ym) {
        try {
          window.ym(Number(context.metrikaId), 'reachGoal', 'form_submit', { form_name: formName || 'unknown' });
        } catch (e) { /* ignore */ }
      }
    });
  }

  // Определяем имя формы по контексту
  function detectFormName(form) {
    // 1. Явно указано через data-vibe-form-name
    var explicit = form.getAttribute('data-vibe-form-name');
    if (explicit) return explicit;

    // 2. По id или name формы (getAttribute avoids DOM clobbering by <input name="id">)
    var formId = form.getAttribute('id');
    if (formId) return formId;
    var formNameAttr = form.getAttribute('name');
    if (formNameAttr) return formNameAttr;

    // 3. Ищем заголовок внутри формы или в родительском блоке
    var heading = form.querySelector('h1, h2, h3, h4, h5, h6');
    if (!heading) {
      var parent = form.closest('section, .modal, [class*="popup"], [class*="modal"], [id]');
      if (parent) {
        heading = parent.querySelector('h1, h2, h3, h4, h5, h6');
      }
    }
    if (heading && heading.textContent.trim()) {
      return heading.textContent.trim().substring(0, 60);
    }

    // 4. По кнопке submit
    var btn = form.querySelector('[type="submit"], button:not([type])');
    if (btn && btn.textContent.trim()) {
      return 'Форма: ' + btn.textContent.trim().substring(0, 40);
    }

    // 5. По контейнеру (modal, popup, section id)
    var container = form.closest('[id]');
    if (container && container.id) return container.id;

    // 6. Порядковый номер формы на странице
    var allForms = document.querySelectorAll('form');
    for (var i = 0; i < allForms.length; i++) {
      if (allForms[i] === form) return 'Форма #' + (i + 1);
    }

    return 'Форма';
  }

  function sendData(form) {
    ensureSiteContext().then(function (context) {
      var slug = sanitizeSlug(form.getAttribute('data-vibe-slug')) || (context && context.slug) || getLocalContext().slug;
      if (!slug) return;

      var data = new FormData(form);
      var json = {};
      data.forEach(function (value, key) {
        json[key] = value;
      });

      // Добавляем имя формы
      json['_vibe_form_name'] = detectFormName(form);

      // Тихо отправляем — не мешаем сайту
      fetch(API + slug, {
        method: 'POST',
        mode: 'cors',
        keepalive: true,
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'VibeForm',
        },
        body: JSON.stringify(json),
      }).catch(function () {});
    });
  }

  function initAuto() {
    // Перехватываем submit на всех формах через capture phase
    // Это срабатывает ДО обработчиков сайта — мы просто копируем данные
    // Пропускаем формы с data-vibe-form — их обрабатывает initManual()
    document.addEventListener('submit', function (e) {
      var form = e.target;
      if (form && form.tagName === 'FORM' && !form.hasAttribute('data-vibe-form')) {
        // Skip forms that natively submit to our forms API (prevents double lead)
        var action = form.getAttribute('action') || '';
        if (action.indexOf('/api/forms/') !== -1) return;

        // Dedup: skip if this form was already captured in this submit cycle
        if (form.__vibeSending) return;
        form.__vibeSending = true;
        setTimeout(function () { form.__vibeSending = false; }, 3000);

        sendData(form);
        sendMetrikaGoal(detectFormName(form));
      }
    }, true);
  }

  function initManual() {
    var forms = document.querySelectorAll('[data-vibe-form]');
    for (var i = 0; i < forms.length; i++) {
      bindManualForm(forms[i]);
    }
  }

  function bindManualForm(form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var btn = form.querySelector('[type="submit"]');
      if (btn) {
        btn.disabled = true;
        btn.dataset.vibeOrigText = btn.textContent;
        btn.textContent = 'Отправка...';
      }

      ensureSiteContext().then(function (context) {
        var slug = sanitizeSlug(form.getAttribute('data-vibe-slug')) || (context && context.slug) || getLocalContext().slug;
        if (!slug) {
          if (btn) { btn.disabled = false; btn.textContent = btn.dataset.vibeOrigText || 'Отправить'; }
          return;
        }

        var data = new FormData(form);
        var json = {};
        data.forEach(function (value, key) {
          json[key] = value;
        });

        json['_vibe_form_name'] = detectFormName(form);

        fetch(API + slug, {
          method: 'POST',
          mode: 'cors',
          keepalive: true,
          headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'VibeForm' },
          body: JSON.stringify(json),
        })
        .then(function (res) { return res.json(); })
        .then(function (result) {
          if (result.success) {
            sendMetrikaGoal(detectFormName(form));
            var redirect = form.getAttribute('data-vibe-redirect');
            if (redirect) { location.href = redirect; return; }
            var msg = form.getAttribute('data-vibe-success') || 'Заявка отправлена!';
            var div = document.createElement('div');
            div.className = 'vibe-form-success';
            div.style.cssText = 'padding:20px;text-align:center;color:#059669;font-size:16px;font-weight:600;';
            div.textContent = msg;
            form.replaceWith(div);
          } else {
            if (btn) { btn.disabled = false; btn.textContent = btn.dataset.vibeOrigText || 'Отправить'; }
          }
        })
        .catch(function () {
          if (btn) { btn.disabled = false; btn.textContent = btn.dataset.vibeOrigText || 'Отправить'; }
        });
      });
    });
  }

  function init() {
    // Resolve slug/counter early so submit handlers don't race page navigation on custom domains.
    ensureSiteContext();
    if (autoMode) {
      initAuto();
    }
    initManual();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
