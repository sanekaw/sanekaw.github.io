/* ============================================================
   Детейлинг-студия «Пример 2» — script.js
   Без зависимостей. Аналитика, чаты и рекламные скрипты не подключены.
   Перед добавлением любого стороннего SDK пройдите чек-лист
   в комментарии <head> файла index.html.
   ============================================================ */
(function () {
  'use strict';

  /* ---------- Настройки ---------- */

  // Адрес обработчика форм: бэкенд, CRM или сервис приёма заявок.
  // Пустая строка — демо-режим: валидация и подтверждение работают,
  // но данные никуда не отправляются (лог в консоли браузера).
  var FORM_ENDPOINT = '';

  // Ключ хранения выбора по cookie (localStorage).
  var COOKIE_KEY = 'primer2-cookie-consent';

  /* ---------- Утилиты ---------- */

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- 1. Мобильное меню ---------- */

  var burger = $('.burger');
  var nav = $('#site-nav');

  function setMenu(open) {
    nav.classList.toggle('open', open);
    burger.setAttribute('aria-expanded', String(open));
    burger.setAttribute('aria-label', open ? 'Закрыть меню' : 'Открыть меню');
  }

  if (burger && nav) {
    burger.addEventListener('click', function () {
      setMenu(!nav.classList.contains('open'));
    });
    nav.addEventListener('click', function (e) {
      if (e.target.closest('a, button')) setMenu(false);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && nav.classList.contains('open')) {
        setMenu(false);
        burger.focus();
      }
    });
    document.addEventListener('click', function (e) {
      if (nav.classList.contains('open') && !e.target.closest('.site-header')) setMenu(false);
    });
  }

  /* ---------- 2. Диалоги (модальные окна, Esc закрывает нативно) ---------- */

  var lastFocused = null;

  // Блокировка прокрутки фона при открытой модалке.
  // Компенсируем ширину скроллбара через CSS-переменную --scrollbar-comp:
  // контент страницы не «прыгает», правая полоса страницы не дублируется.
  function syncScrollLock() {
    var anyOpen = $$('dialog').some(function (d) { return d.hasAttribute('open'); });
    if (anyOpen) {
      var comp = window.innerWidth - document.documentElement.clientWidth;
      document.documentElement.style.setProperty('--scrollbar-comp', comp + 'px');
    }
    document.body.classList.toggle('no-scroll', anyOpen);
  }

  function openDialog(id) {
    var dlg = document.getElementById(id);
    if (!dlg) return;
    lastFocused = document.activeElement;
    if (typeof dlg.showModal === 'function') dlg.showModal();
    else dlg.setAttribute('open', '');
    syncScrollLock();
  }

  function closeDialog(dlg) {
    if (typeof dlg.close === 'function') dlg.close();
    else dlg.removeAttribute('open');
  }

  $$('[data-open-dialog]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      openDialog(btn.getAttribute('data-open-dialog'));
    });
  });

  $$('dialog').forEach(function (dlg) {
    // Клик по подложке закрывает окно.
    dlg.addEventListener('click', function (e) {
      if (e.target === dlg) closeDialog(dlg);
    });
    dlg.addEventListener('close', function () {
      syncScrollLock();
      if (lastFocused && document.contains(lastFocused)) lastFocused.focus();
    });
    $$('[data-close-dialog]', dlg).forEach(function (btn) {
      btn.addEventListener('click', function () { closeDialog(dlg); });
    });
  });

  /* ---------- 3. Мягкое появление блоков при скролле ---------- */

  var revealEls = $$('.reveal');
  if (reduceMotion || !('IntersectionObserver' in window)) {
    revealEls.forEach(function (el) { el.classList.add('is-visible'); });
  } else {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          io.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
    revealEls.forEach(function (el) { io.observe(el); });
  }

  /* ---------- 4. Cookie-баннер (выбор сохраняется, кнопки равнозначны) ---------- */

  var banner = $('#cookie-banner');

  function showBanner() { if (banner) banner.hidden = false; }
  function hideBanner() { if (banner) banner.hidden = true; }
  function saveConsent(value) {
    try { localStorage.setItem(COOKIE_KEY, value); } catch (e) { /* приватный режим браузера */ }
  }

  var stored = null;
  try { stored = localStorage.getItem(COOKIE_KEY); } catch (e) { /* приватный режим браузера */ }
  if (!stored) window.setTimeout(showBanner, 500);

  var acceptBtn = $('#cookie-accept');
  var declineBtn = $('#cookie-decline');
  if (acceptBtn) acceptBtn.addEventListener('click', function () { saveConsent('accepted'); hideBanner(); });
  if (declineBtn) declineBtn.addEventListener('click', function () { saveConsent('declined'); hideBanner(); });

  // «Настройки cookie» в футере — показать запрос заново в любой момент.
  $$('[data-open-cookie-settings]').forEach(function (btn) {
    btn.addEventListener('click', showBanner);
  });

  /* ---------- 5. Валидация и отправка форм ---------- */

  var rules = {
    name: function (value) {
      return value.trim().length >= 2 ? true : 'Укажите имя (минимум 2 символа).';
    },
    contact: function (value) {
      var t = value.trim();
      var digits = t.replace(/\D/g, '');
      var isPhone = /^\+?[\d\s\-()]{7,18}$/.test(t) && digits.length >= 7;
      var isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(t);
      return (isPhone || isEmail) ? true : 'Укажите корректный телефон или e-mail.';
    },
    email: function (value) {
      return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim()) ? true : 'Укажите корректный e-mail.';
    },
    message: function (value) {
      return value.trim().length >= 10 ? true : 'Расскажите чуть подробнее (минимум 10 символов).';
    },
    consent: function (value, field) {
      return field.checked ? true : 'Без согласия на обработку данных мы не можем принять обращение.';
    }
  };

  function validateField(field) {
    var rule = rules[field.getAttribute('data-rule')];
    if (!rule) return true;
    var wrap = field.closest('.field') || field.closest('.checkbox');
    var errorEl = wrap ? wrap.querySelector('.error') : null;
    var result = rule(field.value, field);
    var ok = result === true;
    field.setAttribute('aria-invalid', ok ? 'false' : 'true');
    if (wrap) wrap.classList.toggle('invalid', !ok);
    if (errorEl) errorEl.textContent = ok ? '' : result;
    return ok;
  }

  function showSuccess(form, status) {
    var base = form.getAttribute('data-success') || 'Готово! Мы свяжемся с вами.';
    status.textContent = FORM_ENDPOINT ? base : base + ' (Демо-режим: подключите обработчик форм — FORM_ENDPOINT в script.js.)';
    status.className = 'form-status ok';
    form.reset();
  }

  function sendForm(form, data, status) {
    if (FORM_ENDPOINT) {
      fetch(FORM_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      }).then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        showSuccess(form, status);
      }).catch(function () {
        status.textContent = 'Не удалось отправить форму. Позвоните нам или напишите на e-mail из раздела «Контакты».';
        status.className = 'form-status error';
      });
    } else {
      // Демо-режим: данные остаются в браузере и выводятся в консоль.
      console.info('[демо-режим] Форма «' + (form.getAttribute('data-form-name') || 'без имени') + '», данные не отправлены:', data);
      showSuccess(form, status);
    }
  }

  $$('form[data-form]').forEach(function (form) {
    var fields = $$('[data-rule]', form);
    var status = $('.form-status', form);

    fields.forEach(function (field) {
      field.addEventListener('blur', function () { validateField(field); });
      field.addEventListener('input', function () {
        if (field.getAttribute('aria-invalid') === 'true') validateField(field);
      });
      if (field.type === 'checkbox') {
        field.addEventListener('change', function () { validateField(field); });
      }
    });

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var results = fields.map(validateField);
      var firstInvalid = fields[results.indexOf(false)];
      if (firstInvalid) { firstInvalid.focus(); return; }
      var data = {};
      new FormData(form).forEach(function (value, key) { data[key] = value; });
      if (status) sendForm(form, data, status);
    });
  });

  /* ---------- 6. Год в футере ---------- */

  var yearEl = $('#year');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());
})();
