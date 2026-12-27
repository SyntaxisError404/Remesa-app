/**
 * RemesApp Contable — Controlador de Interfaz, Vistas, Recibos y Arqueo
 */
(function () {
  const Store = window.RemesApp.Store;

  // Contraseña única predeterminada (acepta cualquier nombre de usuario)
  const PREDETERMINED_PASSWORD = 'Torres$29';
  const AUTH_SESSION_KEY = 'remesastorres_auth_session_v1';
  const THEME_STORAGE_KEY = 'remesastorres_theme_v1';

  function applyTheme(isDark) {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, isDark ? 'dark' : 'light');
    } catch (_) {}
    document.querySelectorAll('.theme-toggle-icon').forEach((el) => {
      el.textContent = isDark ? 'light_mode' : 'dark_mode';
    });
    document.querySelectorAll('.theme-toggle-label').forEach((el) => {
      el.textContent = isDark ? 'Modo claro' : 'Modo oscuro';
    });
  }

  function initTheme() {
    let saved = 'light';
    try {
      saved = localStorage.getItem(THEME_STORAGE_KEY) || 'light';
    } catch (_) {}
    applyTheme(saved === 'dark');
  }

  const UIState = {
    currentView: 'inicio',
    previousView: 'inicio',
    period: 'today',
    regStep: 1,
    selectedClientId: null,
    cuentasSubtab: 'saldos',
    historyFilter: 'todos',
    historyQuery: '',
    clientsQuery: '',
    activeTxId: null,
    activeHistoryAccId: null,
    activeHistoryFilter: 'todos',
    auditStep: 1,
    auditRealBalances: {} // { [accountId]: number }
  };

  // ---- Formateadores (Miles con '.' y Decimales con ',') ----
  function fmtNum(n) {
    const num = Number(n) || 0;
    const fixed = Math.abs(num).toFixed(2);
    const [intPart, decPart] = fixed.split('.');
    const withDots = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return `${num < 0 ? '-' : ''}${withDots},${decPart}`;
  }

  function parseMoney(val) {
    if (typeof val === 'number') return isNaN(val) ? 0 : val;
    let str = String(val || '').trim();
    if (!str) return 0;
    if (str.includes(',')) {
      str = str.replace(/\./g, '').replace(',', '.');
      if (str.startsWith('.')) str = '0' + str;
    } else {
      const dotParts = str.split('.');
      if (dotParts.length > 2 || (dotParts.length === 2 && dotParts[1].length === 3)) {
        str = str.replace(/\./g, '');
      }
    }
    const num = parseFloat(str.replace(/[^\d.-]/g, ''));
    return isNaN(num) ? 0 : num;
  }

  function setMoneyInput(el, num) {
    if (!el) return;
    el.value = fmtNum(Number(num) || 0);
  }

  function setupMoneyInputs() {
    let justFocusedZero = null;
    const getMaxIntDigits = (el) => parseInt(el.dataset.maxInt, 10) || 9;

    const enterDecimals = (el) => {
      const maxInt = getMaxIntDigits(el);
      const val = el.value || '';
      const cIdx = val.indexOf(',');
      const before = cIdx >= 0 ? val.slice(0, cIdx) : val;
      const after = cIdx >= 0 ? val.slice(cIdx + 1).replace(/\D/g, '').slice(0, 2) : '';
      const intDigits = (before.replace(/\D/g, '').replace(/^0+(?=\d)/, '') || '0').slice(0, maxInt);
      const intFmt = intDigits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
      const decKeep = after === '00' ? '' : after;
      el.value = `${intFmt},${decKeep}`;
      el.dataset.inDecimals = '1';
      const pos = intFmt.length + 1 + decKeep.length;
      el.setSelectionRange(pos, pos);
    };

    document.addEventListener('focusin', (e) => {
      const el = e.target.closest('[data-money-input]');
      if (!el || el.readOnly) return;
      el.dataset.inDecimals = '0';
      if (!el.value.trim() || parseMoney(el.value) === 0) {
        el.value = ',00';
        justFocusedZero = el;
        requestAnimationFrame(() => {
          if (document.activeElement === el) el.setSelectionRange(0, 0);
        });
      } else {
        el.value = fmtNum(parseMoney(el.value));
        const commaIdx = el.value.indexOf(',');
        requestAnimationFrame(() => {
          if (document.activeElement === el && commaIdx >= 0) {
            el.setSelectionRange(commaIdx, commaIdx);
          }
        });
      }
    });

    document.addEventListener('mouseup', (e) => {
      const el = e.target.closest('[data-money-input]');
      if (!el || el.readOnly) return;
      if (justFocusedZero === el) {
        e.preventDefault();
        el.setSelectionRange(0, 0);
        justFocusedZero = null;
        return;
      }
      const commaIdx = el.value.indexOf(',');
      if (commaIdx >= 0 && (el.selectionStart ?? 0) > commaIdx) {
        if (el.dataset.inDecimals !== '1' && el.value.slice(commaIdx + 1) === '00') {
          enterDecimals(el);
        } else {
          el.dataset.inDecimals = '1';
        }
      } else {
        el.dataset.inDecimals = '0';
      }
    });

    document.addEventListener('keydown', (e) => {
      const el = e.target.closest('[data-money-input]');
      if (!el || el.readOnly) return;
      justFocusedZero = null;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const allowedNav = ['Delete', 'Tab', 'Escape', 'Enter', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'];
      if (allowedNav.includes(e.key)) return;

      if (e.key === ',' || e.key === '.') {
        e.preventDefault();
        enterDecimals(el);
        return;
      }

      if (/^\d$/.test(e.key)) {
        const maxInt = getMaxIntDigits(el);
        const commaIdx = el.value.indexOf(',');
        const selStart = el.selectionStart ?? 0;
        const selEnd = el.selectionEnd ?? 0;
        if (selStart === selEnd) {
          if (commaIdx >= 0 && selStart > commaIdx) {
            const afterDigits = el.value.slice(commaIdx + 1).replace(/\D/g, '');
            if (el.dataset.inDecimals !== '1' && afterDigits === '00') {
              enterDecimals(el);
            } else if (afterDigits.length >= 2) {
              e.preventDefault();
              return;
            }
          } else {
            const beforeStr = commaIdx >= 0 ? el.value.slice(0, commaIdx) : el.value;
            const beforeDigits = beforeStr.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
            if (beforeDigits !== '0' && beforeDigits.length >= maxInt) {
              e.preventDefault();
              return;
            }
          }
        }
        return;
      }

      if (e.key !== 'Backspace') {
        e.preventDefault();
      }
    }, true);

    document.addEventListener('input', (e) => {
      const el = e.target.closest('[data-money-input]');
      if (!el || el.readOnly) return;
      justFocusedZero = null;

      let raw = el.value;
      let sel = el.selectionStart ?? raw.length;

      // Compatibilidad con teclado móvil donde '.' o ',' llega directo en input
      if (e.inputType === 'insertText' && (e.data === ',' || e.data === '.') && sel > 0 && raw[sel - 1] === e.data) {
        el.value = raw.slice(0, sel - 1) + raw.slice(sel);
        enterDecimals(el);
        return;
      }

      const maxInt = getMaxIntDigits(el);
      const commaIdx = raw.indexOf(',');
      if (commaIdx === -1) {
        const intDigits = raw.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, maxInt);
        el.dataset.inDecimals = '0';
        if (!intDigits) {
          el.value = ',00';
          el.setSelectionRange(0, 0);
          return;
        }
        const intFmt = intDigits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
        el.value = `${intFmt},00`;
        el.setSelectionRange(intFmt.length, intFmt.length);
        return;
      }

      const before = raw.slice(0, commaIdx);
      const after = raw.slice(commaIdx + 1);
      const editingDecimals = el.dataset.inDecimals === '1' || sel > commaIdx;

      if (editingDecimals) {
        el.dataset.inDecimals = '1';
        const intDigits = (before.replace(/\D/g, '').replace(/^0+(?=\d)/, '') || '0').slice(0, maxInt);
        const decDigits = after.replace(/\D/g, '').slice(0, 2);
        const intFmt = intDigits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
        el.value = `${intFmt},${decDigits}`;

        if (sel <= commaIdx) {
          const digitsBeforeCursor = before.slice(0, sel).replace(/\D/g, '').length;
          let pos = 0;
          let seen = 0;
          while (pos < intFmt.length && seen < digitsBeforeCursor) {
            if (/\d/.test(intFmt[pos])) seen++;
            pos++;
          }
          el.setSelectionRange(pos, pos);
        } else {
          const decBeforeCursor = after.slice(0, sel - commaIdx - 1).replace(/\D/g, '').length;
          const nextPos = intFmt.length + 1 + Math.min(decDigits.length, decBeforeCursor);
          el.setSelectionRange(nextPos, nextPos);
        }
        return;
      }

      const intDigits = before.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, maxInt);
      const decDigits = (after.replace(/\D/g, '') + '00').slice(0, 2);
      const intFmt = intDigits ? intDigits.replace(/\B(?=(\d{3})+(?!\d))/g, '.') : '';
      el.value = `${intFmt},${decDigits}`;

      const digitsBeforeCursor = before.slice(0, sel).replace(/\D/g, '').length;
      let pos = 0;
      let seen = 0;
      while (pos < intFmt.length && seen < digitsBeforeCursor) {
        if (/\d/.test(intFmt[pos])) seen++;
        pos++;
      }
      el.setSelectionRange(pos, pos);
    }, true);

    document.addEventListener('focusout', (e) => {
      const el = e.target.closest('[data-money-input]');
      if (!el) return;
      justFocusedZero = null;
      el.dataset.inDecimals = '0';
      el.value = fmtNum(parseMoney(el.value));
    }, true);
  }

  function setupDigitsOnlyInputs() {
    document.addEventListener('keydown', (e) => {
      const el = e.target.closest('[data-digits-only]');
      if (!el) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const allowedNav = ['Backspace', 'Delete', 'Tab', 'Escape', 'Enter', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'];
      if (allowedNav.includes(e.key)) return;
      if (!/^\d$/.test(e.key)) {
        e.preventDefault();
        return;
      }
      const limit = parseInt(el.dataset.digitsOnly, 10) || 0;
      const selLen = Math.abs((el.selectionEnd ?? 0) - (el.selectionStart ?? 0));
      if (limit > 0 && el.value.length >= limit && selLen === 0) {
        e.preventDefault();
      }
    }, true);

    document.addEventListener('input', (e) => {
      const el = e.target.closest('[data-digits-only]');
      if (!el) return;
      const limit = parseInt(el.dataset.digitsOnly, 10) || 0;
      let clean = el.value.replace(/\D/g, '');
      if (limit > 0) clean = clean.slice(0, limit);
      if (el.value !== clean) {
        el.value = clean;
      }
    }, true);
  }

  function syncClientAccountRules() {
    const method = document.getElementById('cli-method')?.value || 'Pago Móvil';
    const accInp = document.getElementById('cli-account');
    const accLbl = document.getElementById('cli-account-label');
    if (!accInp || !accLbl) return;

    if (method === 'Pago Móvil') {
      accLbl.textContent = 'Teléfono PM (11 dígitos)';
      accInp.dataset.digitsOnly = '11';
      accInp.maxLength = 11;
      accInp.inputMode = 'numeric';
      accInp.placeholder = 'Ej. 04145550192';
      accInp.value = accInp.value.replace(/\D/g, '').slice(0, 11);
    } else if (method === 'Yape / Plin' || method === 'Bizum') {
      accLbl.textContent = method === 'Bizum' ? 'Móvil Bizum (9 dígitos)' : 'Celular Yape/Plin (9 dígitos)';
      accInp.dataset.digitsOnly = '9';
      accInp.maxLength = 9;
      accInp.inputMode = 'numeric';
      accInp.placeholder = method === 'Bizum' ? 'Ej. 612345678' : 'Ej. 987654321';
      accInp.value = accInp.value.replace(/\D/g, '').slice(0, 9);
    } else if (method === 'Nequi / Daviplata') {
      accLbl.textContent = 'Celular Nequi/Daviplata (10 dígitos)';
      accInp.dataset.digitsOnly = '10';
      accInp.maxLength = 10;
      accInp.inputMode = 'numeric';
      accInp.placeholder = 'Ej. 3001234567';
      accInp.value = accInp.value.replace(/\D/g, '').slice(0, 10);
    } else if (method === 'SINPE Móvil (CR)') {
      accLbl.textContent = 'Celular SINPE Móvil (8 dígitos)';
      accInp.dataset.digitsOnly = '8';
      accInp.maxLength = 8;
      accInp.inputMode = 'numeric';
      accInp.placeholder = 'Ej. 88112233';
      accInp.value = accInp.value.replace(/\D/g, '').slice(0, 8);
    } else if (method === 'CuentaRUT (Chile)') {
      accLbl.textContent = 'CuentaRUT / RUT sin guion (7-10 dígitos)';
      accInp.dataset.digitsOnly = '10';
      accInp.maxLength = 10;
      accInp.inputMode = 'numeric';
      accInp.placeholder = 'Ej. 19482310';
      accInp.value = accInp.value.replace(/\D/g, '').slice(0, 10);
    } else if (method === 'Transferencia') {
      accLbl.textContent = 'Nro. Cuenta (hasta 20 dígitos)';
      accInp.dataset.digitsOnly = '20';
      accInp.maxLength = 20;
      accInp.inputMode = 'numeric';
      accInp.placeholder = 'Ej. 01340000112233445566';
      accInp.value = accInp.value.replace(/\D/g, '').slice(0, 20);
    } else if (method === 'IBAN / SEPA') {
      accLbl.textContent = 'Código IBAN / SEPA';
      delete accInp.dataset.digitsOnly;
      accInp.maxLength = 34;
      accInp.inputMode = 'text';
      accInp.placeholder = 'Ej. ES9121000418450200051332';
    } else {
      accLbl.textContent = 'Correo, usuario o detalle';
      delete accInp.dataset.digitsOnly;
      accInp.removeAttribute('maxlength');
      accInp.inputMode = 'text';
      accInp.placeholder = method === 'Efectivo' ? 'Ej. Entrega en efectivo' : 'Ej. correo@zelle.com';
    }
  }

  function fmtCurrency(amount, currency) {
    const val = Number(amount) || 0;
    const sign = val < 0 ? '-' : '';
    const absFmt = fmtNum(Math.abs(val));
    if (currency === 'VES') return `${fmtNum(val)} VES`;
    if (currency === 'PEN') return `${sign}S/ ${absFmt} PEN`;
    if (currency === 'EUR') return `${sign}€ ${absFmt} EUR`;
    if (currency === 'CRC') return `${sign}₡ ${absFmt} CRC`;
    if (currency === 'COP' || currency === 'CLP') return `${sign}$${absFmt} ${currency}`;
    return `${sign}$${absFmt} ${currency || 'USD'}`;
  }

  const PAIR_DOT_COLORS = {
    USD: 'bg-info',
    USDT: 'bg-success',
    PEN: 'bg-success',
    EUR: 'bg-warning',
    COP: 'bg-warning',
    CRC: 'bg-info',
    CLP: 'bg-info',
    VES: 'bg-brand-orange'
  };

  function getPairMeta(direction) {
    const [inCurr = 'USD', outCurr = 'VES'] = String(direction || 'USD_TO_VES').split('_TO_');
    const spec = Store.getPairSpec(inCurr, outCurr);
    return {
      inUnit: inCurr,
      inRegUnit: inCurr,
      outUnit: outCurr,
      inFilter: inCurr,
      outFilter: outCurr,
      sellLabel: `Tasa al cliente (${spec.unit})`,
      costLabel: `Costo reposición (${spec.unit})`,
      regSellLabel: `Cliente (${spec.unit})`,
      regCostLabel: `Costo (${spec.unit})`,
      defaultSell: spec.defaultSell,
      defaultCost: spec.defaultCost
    };
  }

  function applyPairControls(prefix, direction) {
    const [inCurr = 'USD', outCurr = 'VES'] = String(direction || 'USD_TO_VES').split('_TO_');
    const dirEl = document.getElementById(`${prefix}-direction`);
    const inSel = document.getElementById(`${prefix}-curr-in`);
    const outSel = document.getElementById(`${prefix}-curr-out`);
    const dotIn = document.getElementById(`${prefix}-dot-in`);
    const dotOut = document.getElementById(`${prefix}-dot-out`);

    if (dirEl) dirEl.value = `${inCurr}_TO_${outCurr}`;
    if (inSel) inSel.value = inCurr;
    if (outSel) outSel.value = outCurr;
    if (dotIn) dotIn.className = `w-2.5 h-2.5 rounded-full ${PAIR_DOT_COLORS[inCurr] || 'bg-info'} shrink-0`;
    if (dotOut) dotOut.className = `w-2.5 h-2.5 rounded-full ${PAIR_DOT_COLORS[outCurr] || 'bg-brand-orange'} shrink-0`;
  }

  function bindCurrencyPairSelectors(prefix, onDirectionChange) {
    const inSel = document.getElementById(`${prefix}-curr-in`);
    const outSel = document.getElementById(`${prefix}-curr-out`);
    const dirEl = document.getElementById(`${prefix}-direction`);
    if (!inSel || !outSel || !dirEl) return;

    const handleChange = (changedSide) => {
      const [prevIn = 'USD', prevOut = 'VES'] = (dirEl.value || 'USD_TO_VES').split('_TO_');
      let nextIn = inSel.value;
      let nextOut = outSel.value;

      // Si elige la misma moneda en ambos lados, intercambia automáticamente con la otra
      if (nextIn === nextOut) {
        if (changedSide === 'in') nextOut = prevIn;
        else nextIn = prevOut;
      }

      const nextDir = `${nextIn}_TO_${nextOut}`;
      applyPairControls(prefix, nextDir);
      onDirectionChange(nextDir);
    };

    inSel.addEventListener('change', () => handleChange('in'));
    outSel.addEventListener('change', () => handleChange('out'));
  }

  function fmtSignedUsd(amount) {
    const val = Number(amount) || 0;
    const sign = val > 0 ? '+' : val < 0 ? '-' : '';
    return `${sign}$${fmtNum(Math.abs(val))} USD`;
  }

  function fmtDateTime(isoStr) {
    if (!isoStr) return '';
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return isoStr;
    const todayStr = new Date().toISOString().slice(0, 10);
    const datePart = isoStr.slice(0, 10);
    const timeStr = d.toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit' });
    if (datePart === todayStr) return `Hoy, ${timeStr}`;
    const months = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
    return `${d.getDate()} ${months[d.getMonth()]} · ${timeStr}`;
  }

  function fmtGroupDate(dateKey) {
    const todayStr = new Date().toISOString().slice(0, 10);
    if (dateKey === todayStr) return 'Hoy · Movimientos del día';
    const parts = dateKey.split('-');
    if (parts.length !== 3) return dateKey;
    const months = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
    return `${parseInt(parts[2], 10)} de ${months[parseInt(parts[1], 10) - 1]} ${parts[0]}`;
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getInitials(name) {
    const parts = String(name || 'OP').trim().split(/\s+/);
    return ((parts[0]?.[0] || 'O') + (parts[1]?.[0] || parts[0]?.[1] || 'P')).toUpperCase();
  }

  function statusBadgeHtml(tx) {
    if (tx.status !== 'anulado' && tx.expenseCategory === 'gasto_personal') {
      return `
        <span class="inline-flex items-center gap-1 bg-warning-bg text-warning px-2 py-0.5 rounded-full">
          <span class="w-1.5 h-1.5 rounded-full bg-warning"></span>
          <span class="font-label text-label-sm">Gasto personal</span>
        </span>
      `;
    }
    const map = {
      cuadrado: { bg: 'bg-success-bg', text: 'text-success', dot: 'bg-success', label: 'Cuadrado' },
      por_cobrar: { bg: 'bg-warning-bg', text: 'text-warning', dot: 'bg-warning', label: 'Por cobrar' },
      por_pagar: { bg: 'bg-info-bg', text: 'text-info', dot: 'bg-info', label: 'Por pagar' },
      pendiente_ambos: { bg: 'bg-brand-orange-tint', text: 'text-brand-orange-text', dot: 'bg-brand-orange-text', label: 'Pendiente' },
      anulado: { bg: 'bg-error-bg', text: 'text-error', dot: 'bg-error', label: 'Anulado' }
    };
    const st = map[tx.status] || map.cuadrado;
    return `
      <span class="inline-flex items-center gap-1 ${st.bg} ${st.text} px-2 py-0.5 rounded-full">
        <span class="w-1.5 h-1.5 rounded-full ${st.dot}"></span>
        <span class="font-label text-label-sm">${st.label}</span>
      </span>
    `;
  }

  // ---- Toast ----
  let toastTimer = null;
  function showToast(message) {
    const toast = document.getElementById('app-toast');
    const msgEl = document.getElementById('app-toast-msg');
    if (!toast || !msgEl) return;
    msgEl.textContent = message;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.hidden = true;
    }, 3200);
  }

  // ---- Navegación SPA ----
  function navigateTo(view, opts = {}) {
    if (view !== UIState.currentView && UIState.currentView !== 'detalle') {
      UIState.previousView = UIState.currentView;
    }
    UIState.currentView = view;

    document.querySelectorAll('.app-view').forEach((el) => {
      el.hidden = el.id !== `view-${view}`;
    });

    // Actualizar barra inferior móvil
    document.querySelectorAll('.mobile-nav-btn').forEach((btn) => {
      const active = btn.dataset.nav === view;
      const icon = btn.querySelector('.material-symbols-outlined');
      btn.classList.toggle('text-brand-orange-text', active);
      btn.classList.toggle('text-light-on-surface-muted', !active);
      if (icon) icon.classList.toggle('icon-filled', active);
    });

    // Actualizar sidebar escritorio
    document.querySelectorAll('.desktop-nav-btn').forEach((btn) => {
      const active = btn.dataset.nav === view;
      const icon = btn.querySelector('.material-symbols-outlined');
      btn.classList.toggle('bg-brand-orange-tint', active);
      btn.classList.toggle('text-brand-orange-text', active);
      btn.classList.toggle('text-light-on-surface-muted', !active);
      btn.classList.toggle('hover:bg-light-surface', !active);
      if (icon) icon.classList.toggle('icon-filled', active);
    });

    if (view === 'cuentas' && opts.subtab) {
      setCuentasSubtab(opts.subtab);
    }
    if (view === 'registrar') {
      if (opts.resetForm) initRegisterForm(opts.prefill);
      else syncRegisterAccountOptions();
      setRegisterStep(opts.step || 1);
    }
    if (view === 'detalle' && opts.txId) {
      UIState.activeTxId = opts.txId;
      renderTransactionDetail();
    }
    if (view === 'cierre') {
      populateSettingsForm();
      initAuditBalances();
      setAuditStep(1);
    }

    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function formatBrandHtml(name) {
    const raw = String(name || 'REMESAS TORRES').trim();
    if (/^remesas\s*torres$/i.test(raw)) {
      return 'REMESAS <span class="text-brand-orange">TORRES</span>';
    }
    return escapeHtml(raw);
  }

  // ---- Render Global (Cabeceras, Indicadores, Vistas) ----
  function renderAll() {
    const { settings } = Store.state;
    const metrics = Store.getMetrics(UIState.period);

    // Cabecera y Sidebar
    const upperOperator = String(settings.operatorName || 'OPERADOR').toUpperCase();
    const loginBizEl = document.getElementById('login-biz-title');
    if (loginBizEl) loginBizEl.innerHTML = formatBrandHtml(settings.businessName);
    document.getElementById('sidebar-biz-name').innerHTML = formatBrandHtml(settings.businessName);
    document.getElementById('header-operator-name').textContent = upperOperator;
    document.getElementById('header-biz-subtitle').innerHTML =
      `${escapeHtml(settings.businessName)}<span class="hidden sm:inline"> · Control Contable</span>`;
    document.getElementById('header-avatar-initials').textContent = getInitials(upperOperator);

    const spread = (Number(settings.costRate) - Number(settings.sellRate)).toFixed(2);
    document.getElementById('sidebar-rates-pill').textContent = `${fmtNum(settings.sellRate)} / ${fmtNum(settings.costRate)} VES`;
    document.getElementById('sidebar-spread-pill').textContent = `Spread: ${spread >= 0 ? '+' : ''}${spread} VES/USD`;

    // Badges de pendientes
    const hasPending = metrics.pendingCount > 0;
    document.getElementById('header-pending-dot').hidden = !hasPending;
    document.getElementById('mobile-nav-pending-dot').hidden = !hasPending;
    const sideBadge = document.getElementById('sidebar-pending-badge');
    sideBadge.hidden = !hasPending;
    sideBadge.textContent = metrics.pendingCount;
    document.getElementById('cuentas-pending-count').textContent = metrics.pendingCount;

    renderMarketRatesWidget();
    renderDashboard(metrics);
    renderAccountsView(metrics);
    renderHistoryView();
    renderClientsDirectory();
    if (UIState.currentView === 'detalle' && UIState.activeTxId) {
      renderTransactionDetail();
    }
    const accHistModal = document.getElementById('modal-account-history');
    if (accHistModal && !accHistModal.hidden && UIState.activeHistoryAccId) {
      renderAccountHistoryModal();
    }
  }

  // ---- Monitor en Vivo DolarApi Venezuela / Tasas Editables ----
  function updateQuickRatesGap(sellVal, costVal) {
    const gapEl = document.getElementById('dolarapi-gap-val');
    if (!gapEl) return;
    if (sellVal > 0 && costVal > 0) {
      const diff = costVal - sellVal;
      const pct = ((diff / sellVal) * 100).toFixed(1);
      const sign = diff >= 0 ? '+' : '';
      gapEl.textContent = `${sign}${pct}%`;
      gapEl.title = `Diferencia: ${sign}${fmtNum(diff)} Bs (${sign}${pct}%)`;
    } else {
      gapEl.textContent = '--';
      gapEl.title = '';
    }
  }

  function renderMarketRatesWidget() {
    const { marketRates: mr = {}, settings } = Store.state;
    const dot = document.getElementById('dolarapi-status-dot');
    const lbl = document.getElementById('dolarapi-updated-label');
    const icon = document.getElementById('icon-refresh-dolarapi');
    const bcvEl = document.getElementById('dolarapi-bcv-val');
    const parEl = document.getElementById('dolarapi-par-val');
    const quickSellInp = document.getElementById('quick-rate-sell');
    const quickCostInp = document.getElementById('quick-rate-cost');
    const useLiveBtn = document.getElementById('btn-rates-use-live');
    const settingsInfo = document.getElementById('settings-dolarapi-info');

    const bcv = Number(mr.oficial) || 0;
    const binance = Number(mr.binance) || Number(mr.paralelo) || 0;
    const activeSell = Number(settings.sellRate) || bcv;
    const activeCost = Number(settings.costRate) || binance;
    const isManual = settings.autoRateMode === 'manual';

    if (quickSellInp && document.activeElement !== quickSellInp) {
      setMoneyInput(quickSellInp, activeSell);
    }
    if (quickCostInp && document.activeElement !== quickCostInp) {
      setMoneyInput(quickCostInp, activeCost);
    }
    if (useLiveBtn) {
      useLiveBtn.hidden = !isManual;
    }

    if (bcvEl) bcvEl.textContent = bcv > 0 ? `${fmtNum(bcv)} Bs` : '-- Bs';
    if (parEl) {
      parEl.textContent = binance > 0 ? `${fmtNum(binance)} Bs` : '-- Bs';
      parEl.title = mr.binanceAsk ? `Binance P2P Venta: ${fmtNum(binance)} Bs · Compra: ${fmtNum(mr.binanceAsk)} Bs` : '';
    }

    updateQuickRatesGap(activeSell, activeCost);

    if (icon) {
      icon.classList.toggle('animate-spin', mr.status === 'loading');
    }

    if (dot && lbl) {
      if (mr.status === 'loading') {
        dot.className = 'w-2 h-2 rounded-full bg-warning animate-pulse shrink-0';
        lbl.textContent = 'Actualizando...';
      } else if (isManual) {
        dot.className = 'w-2 h-2 rounded-full bg-brand-orange shrink-0';
        lbl.textContent = 'Manual';
      } else if (mr.status === 'live') {
        dot.className = 'w-2 h-2 rounded-full bg-success animate-pulse shrink-0';
        const refDate = mr.lastSyncAt || mr.paraleloDate || mr.oficialDate;
        lbl.textContent = refDate ? `En vivo · ${fmtDateTime(refDate)}` : 'En vivo';
      } else if (mr.status === 'cached' && bcv > 0) {
        dot.className = 'w-2 h-2 rounded-full bg-info shrink-0';
        lbl.textContent = `Última tasa · ${fmtDateTime(mr.lastSyncAt || mr.oficialDate)}`;
      } else {
        dot.className = 'w-2 h-2 rounded-full bg-error shrink-0';
        lbl.textContent = 'Sin conexión';
      }
    }

    if (settingsInfo) {
      if (bcv > 0 || binance > 0) {
        const eurStr = mr.eurBcv > 0 ? ` · Euro BCV: ${fmtNum(mr.eurBcv)} Bs` : '';
        settingsInfo.textContent = `Referencia del día — BCV: ${fmtNum(bcv)} Bs · Binance P2P: ${fmtNum(binance)} Bs${eurStr}`;
      } else {
        settingsInfo.textContent = 'Consultando tasa BCV y Binance P2P del día...';
      }
    }
  }

  let isSyncingRates = false;
  async function refreshRatesFromApi({ showNotice = false } = {}) {
    if (isSyncingRates) return;
    isSyncingRates = true;
    try {
      const updated = await Store.syncDolarApi();
      const { settings } = Store.state;

      if (settings.autoRateMode !== 'manual') {
        const calcDir = document.getElementById('calc-direction')?.value || 'USD_TO_VES';
        const calcMeta = getPairMeta(calcDir);
        setMoneyInput(document.getElementById('calc-sell-rate'), calcMeta.defaultSell);
        setMoneyInput(document.getElementById('calc-cost-rate'), calcMeta.defaultCost);
        updateDashboardCalculator();

        if (UIState.currentView !== 'registrar' || UIState.regStep === 1) {
          const regDir = document.getElementById('reg-direction')?.value || 'USD_TO_VES';
          const regMeta = getPairMeta(regDir);
          setMoneyInput(document.getElementById('reg-sell-rate'), regMeta.defaultSell);
          setMoneyInput(document.getElementById('reg-cost-rate'), regMeta.defaultCost);
          updateRegisterCalculation();
        }

        if (UIState.currentView === 'cierre') {
          populateSettingsForm();
        }
      }

      if (showNotice) {
        if (updated) {
          const binanceRate = updated.binance || updated.paralelo;
          showToast(`Tasas actualizadas: BCV ${fmtNum(updated.oficial)} · Binance P2P ${fmtNum(binanceRate)} Bs`);
        } else {
          showToast('No se pudieron actualizar las tasas en este momento.');
        }
      }
    } finally {
      isSyncingRates = false;
    }
  }

  // ---- VISTA 1: Dashboard ----
  function renderDashboard(metrics) {
    const { settings, transactions } = Store.state;

    // Chips de periodo
    document.querySelectorAll('.period-chip').forEach((chip) => {
      const active = chip.dataset.period === UIState.period;
      chip.classList.toggle('bg-brand-orange', active);
      chip.classList.toggle('text-light-on-primary', active);
      chip.classList.toggle('text-on-surface-dark-muted', !active);
    });

    document.getElementById('metric-profit-usd').textContent = fmtSignedUsd(metrics.periodProfitUsd);
    const signVes = metrics.periodProfitVes >= 0 ? '+' : '-';
    document.getElementById('metric-profit-sub').textContent =
      `Equiv. ${signVes}${fmtNum(Math.abs(metrics.periodProfitVes))} VES · ${metrics.periodOpsCount} remesas`;
    document.getElementById('metric-volume-usd').textContent = `$${fmtNum(metrics.periodVolumeUsd)} USD`;
    document.getElementById('metric-patrimony-usd').textContent = `$${fmtNum(metrics.estimatedPatrimonyUsd)} USD`;

    document.getElementById('metric-liquidity-usd').textContent = `$${fmtNum(metrics.totalUsdOnly)}`;
    document.getElementById('metric-liquidity-usdt').textContent = `$${fmtNum(metrics.totalUsdtOnly)}`;
    document.getElementById('metric-liquidity-ves').textContent = `${fmtNum(metrics.totalVesLiquidity)} Bs`;
    document.getElementById('metric-liquidity-ves-eq').textContent = `≈ $${fmtNum(metrics.vesInUsdEquivalent)} USD`;
    document.getElementById('metric-liquidity-pen').textContent = `S/ ${fmtNum(metrics.totalPenLiquidity)}`;
    document.getElementById('metric-liquidity-pen-eq').textContent = `≈ $${fmtNum(metrics.penInUsdEquivalent)} USD`;
    document.getElementById('metric-liquidity-eur').textContent = `€ ${fmtNum(metrics.totalEurLiquidity)}`;
    document.getElementById('metric-liquidity-eur-eq').textContent = `≈ $${fmtNum(metrics.eurInUsdEquivalent)} USD`;
    document.getElementById('metric-liquidity-cop').textContent = `$${fmtNum(metrics.totalCopLiquidity)} COP`;
    document.getElementById('metric-liquidity-cop-eq').textContent = `≈ $${fmtNum(metrics.copInUsdEquivalent)} USD`;
    document.getElementById('metric-liquidity-crc').textContent = `₡ ${fmtNum(metrics.totalCrcLiquidity)}`;
    document.getElementById('metric-liquidity-crc-eq').textContent = `≈ $${fmtNum(metrics.crcInUsdEquivalent)} USD`;
    document.getElementById('metric-liquidity-clp').textContent = `$${fmtNum(metrics.totalClpLiquidity)} CLP`;
    document.getElementById('metric-liquidity-clp-eq').textContent = `≈ $${fmtNum(metrics.clpInUsdEquivalent)} USD`;

    // Banner de primeros pasos cuando aún no hay cuentas registradas
    const onboardingBanner = document.getElementById('dashboard-onboarding-banner');
    if (onboardingBanner) onboardingBanner.hidden = Store.state.accounts.length > 0;

    // Mostrar siempre USD/USDT/VES; mostrar otras monedas solo si tienen cuenta o saldo
    const optionalLiquidityMap = [
      ['EUR', metrics.totalEurLiquidity],
      ['PEN', metrics.totalPenLiquidity],
      ['COP', metrics.totalCopLiquidity],
      ['CRC', metrics.totalCrcLiquidity],
      ['CLP', metrics.totalClpLiquidity]
    ];
    const visibleLiqCards = ['USD', 'USDT', 'VES']
      .map((c) => document.querySelector(`[data-liq-card="${c}"]`))
      .filter(Boolean);
    optionalLiquidityMap.forEach(([code, bal]) => {
      const card = document.querySelector(`[data-liq-card="${code}"]`);
      if (!card) return;
      const hasAcc = Store.state.accounts.some((a) => a.currency === code);
      const show = hasAcc || Math.abs(bal || 0) >= 0.005;
      card.hidden = !show;
      if (show) visibleLiqCards.push(card);
    });
    visibleLiqCards.forEach((card, idx) => {
      const spanTwo = visibleLiqCards.length % 2 === 1 && idx === visibleLiqCards.length - 1;
      card.classList.toggle('col-span-2', spanTwo);
    });

    const firstPending = (byCurr, fallback) => {
      for (const c of ['USD', 'USDT', 'EUR', 'PEN', 'COP', 'CRC', 'CLP', 'VES']) {
        if ((byCurr?.[c] || 0) > 0) return fmtCurrency(byCurr[c], c);
      }
      return fallback;
    };
    const recText = firstPending(metrics.receivablesByCurrency, '$0,00 USD');
    const payText = firstPending(
      { VES: metrics.payableVes, ...metrics.payablesByCurrency },
      '0,00 VES'
    );

    document.getElementById('metric-receivable').textContent = recText;
    document.getElementById('metric-payable').textContent = payText;

    document.getElementById('calc-rate-badge').textContent =
      `${fmtNum(settings.sellRate)} / ${fmtNum(settings.costRate)} Bs`;

    // Últimos 5 movimientos
    const recentContainer = document.getElementById('dashboard-recent-list');
    const recent = transactions.slice(0, 5);
    if (!recent.length) {
      recentContainer.innerHTML = `
        <div class="bg-light-surface-card border border-light-outline rounded-lg p-gutter-xl text-center text-light-on-surface-muted font-body text-body-md">
          Aún no hay asientos registrados. Haz clic en "Registrar remesa" para empezar tu libro.
        </div>`;
    } else {
      recentContainer.innerHTML = recent.map((tx) => renderTxCardHtml(tx)).join('');
    }
  }

  function renderTxCardHtml(tx) {
    const accIn = Store.getAccount(tx.accountInId);
    const accOut = Store.getAccount(tx.accountOutId);

    let iconOrInitials = '';
    if (tx.kind === 'fondeo') {
      iconOrInitials = `<div class="w-10 h-10 rounded-full bg-info-bg text-info flex items-center justify-center shrink-0"><span class="material-symbols-outlined text-[20px]">currency_exchange</span></div>`;
    } else if (tx.kind === 'ajuste') {
      iconOrInitials = `<div class="w-10 h-10 rounded-full bg-light-surface text-light-on-surface flex items-center justify-center shrink-0"><span class="material-symbols-outlined text-[20px]">swap_vert</span></div>`;
    } else {
      iconOrInitials = `<div class="w-10 h-10 rounded-full bg-brand-orange-tint text-brand-orange-text flex items-center justify-center font-title text-title-md shrink-0">${escapeHtml(getInitials(tx.clientName))}</div>`;
    }

    let primaryAmount = '';
    let subRoute = '';
    if (tx.kind === 'fondeo') {
      primaryAmount = `-${fmtCurrency(tx.amountOut, tx.currencyOut)}`;
      subRoute = `${fmtDateTime(tx.createdAt)} · +${fmtCurrency(tx.amountIn, tx.currencyIn)}`;
    } else if (tx.kind === 'ajuste') {
      const isPos = tx.amountIn > 0;
      const reasonTxt = tx.recipientInfo ? ` · ${escapeHtml(tx.recipientInfo)}` : '';
      primaryAmount = isPos
        ? `+${fmtCurrency(tx.amountIn, tx.currencyIn)}`
        : `-${fmtCurrency(tx.amountOut, tx.currencyOut)}`;
      subRoute = `${fmtDateTime(tx.createdAt)}${reasonTxt}`;
    } else {
      const inTotal = (tx.currencyIn === 'USD' || tx.currencyIn === 'USDT') ? tx.amountIn + (tx.feeUsd || 0) : tx.amountIn;
      primaryAmount = fmtCurrency(inTotal, tx.currencyIn);
      const outName = accOut ? accOut.name.split(' ')[0] : tx.currencyOut;
      subRoute = `${fmtDateTime(tx.createdAt)} · Sale ${fmtNum(tx.amountOut)} ${tx.currencyOut} (${escapeHtml(outName)})`;
    }

    const profitTag = tx.kind === 'remesa' && tx.status !== 'anulado'
      ? `<span class="font-mono text-[11px] text-success tabular-nums">${tx.profitUsd >= 0 ? '+' : ''}$${fmtNum(tx.profitUsd)}</span>`
      : '';

    return `
      <button type="button" data-open-tx="${escapeHtml(tx.id)}" class="w-full text-left bg-light-surface-card border border-light-outline hover:border-brand-orange rounded-lg p-gutter-md flex items-center justify-between gap-gutter-md transition-colors">
        <div class="flex items-center gap-gutter-md min-w-0">
          ${iconOrInitials}
          <div class="flex flex-col min-w-0">
            <h3 class="font-title text-title-md text-light-on-surface truncate ${tx.status === 'anulado' ? 'line-through opacity-60' : ''}">${escapeHtml(tx.clientName)}</h3>
            <p class="font-body text-body-sm text-light-on-surface-muted truncate">${subRoute}</p>
          </div>
        </div>
        <div class="flex flex-col items-end gap-1 shrink-0">
          <div class="flex items-center gap-1.5">
            ${profitTag}
            <span class="font-title text-title-md text-light-on-surface tabular-nums">${primaryAmount}</span>
          </div>
          ${statusBadgeHtml(tx)}
        </div>
      </button>
    `;
  }

  // ---- Simulador de Margen en Dashboard ----
  function syncDashboardCalculatorUI() {
    const dir = document.getElementById('calc-direction')?.value || 'USD_TO_VES';
    applyPairControls('calc', dir);
    const meta = getPairMeta(dir);
    document.getElementById('calc-sell-rate-label').textContent = meta.sellLabel;
    document.getElementById('calc-cost-rate-label').textContent = meta.costLabel;

    setMoneyInput(document.getElementById('calc-sell-rate'), meta.defaultSell);
    setMoneyInput(document.getElementById('calc-cost-rate'), meta.defaultCost);
    updateDashboardCalculator();
  }

  function updateDashboardCalculator() {
    const direction = document.getElementById('calc-direction')?.value || 'USD_TO_VES';
    const amount = parseMoney(document.getElementById('calc-send').value);
    const sellRate = parseMoney(document.getElementById('calc-sell-rate').value);
    const costRate = parseMoney(document.getElementById('calc-cost-rate').value);

    const res = Store.calculateRemittance({
      direction,
      amountIn: amount,
      feeUsd: Store.state.settings.defaultFeeUsd || 0,
      sellRate,
      costRate
    });

    document.getElementById('calc-receive').textContent = fmtNum(res.amountOut);
    const profitEl = document.getElementById('calc-profit-result');
    const sign = res.profitUsd >= 0 ? '+' : '-';
    const penExtra = res.profitPen !== undefined ? ` / S/ ${fmtNum(Math.abs(res.profitPen))}` : '';
    const eurExtra = res.profitEur !== undefined ? ` / € ${fmtNum(Math.abs(res.profitEur))}` : '';
    profitEl.textContent = `${sign}$${fmtNum(Math.abs(res.profitUsd))} USD (${sign}${fmtNum(Math.abs(res.profitVes))} Bs${penExtra}${eurExtra})`;
    profitEl.className = `font-headline text-title-md tabular-nums ${res.profitUsd >= 0 ? 'text-success' : 'text-error'}`;
  }

  // ---- VISTA 2: Flujo de Registro Contable (4 Pasos) ----
  const regStepLabels = [
    'Continuar al cliente',
    'Seleccionar cuentas y estado',
    'Revisar y agregar referencias',
    'Guardar asiento en libro'
  ];

  function initRegisterForm(prefill = {}) {
    const { settings } = Store.state;
    const dir = prefill.direction || 'USD_TO_VES';
    const meta = getPairMeta(dir);
    applyPairControls('reg', dir);
    setMoneyInput(document.getElementById('reg-amount-in'), prefill.amountIn !== undefined && prefill.amountIn > 0 ? prefill.amountIn : 0);
    setMoneyInput(document.getElementById('reg-sell-rate'), prefill.sellRate !== undefined ? prefill.sellRate : meta.defaultSell);
    setMoneyInput(document.getElementById('reg-cost-rate'), prefill.costRate !== undefined ? prefill.costRate : meta.defaultCost);
    setMoneyInput(document.getElementById('reg-fee-usd'), prefill.feeUsd !== undefined ? prefill.feeUsd : (settings.defaultFeeUsd || 0));

    UIState.selectedClientId = prefill.clientId || null;
    if (prefill.clientId) {
      const cli = Store.getClient(prefill.clientId);
      if (cli) {
        document.getElementById('reg-client-name').value = cli.name;
        document.getElementById('reg-recipient-info').value = `${cli.recipientName} · ${cli.bank} ${cli.paymentMethod} (${cli.accountDetail})`;
      }
    } else {
      document.getElementById('reg-client-name').value = '';
      document.getElementById('reg-recipient-info').value = '';
    }

    document.getElementById('reg-collected').checked = true;
    document.getElementById('reg-paid-out').checked = true;
    document.getElementById('reg-ref-in').value = '';
    document.getElementById('reg-ref-out').value = '';
    document.getElementById('reg-notes').value = '';
    document.getElementById('reg-client-search').value = '';
    const saveCliChk = document.getElementById('reg-save-client');
    if (saveCliChk) saveCliChk.checked = false;

    syncRegisterAccountOptions();
    renderRegisterClientsList();
    syncRegSaveClientToggle();
    updateRegisterCalculation();
  }

  function syncRegisterAccountOptions() {
    const dir = document.getElementById('reg-direction').value;
    const meta = getPairMeta(dir);
    const inSelect = document.getElementById('reg-account-in');
    const outSelect = document.getElementById('reg-account-out');
    const prevIn = inSelect.value;
    const prevOut = outSelect.value;

    const matchGroup = (acc, grp) => acc.currency === grp;

    const accounts = Store.state.accounts;
    const inAccounts = accounts.filter((a) => matchGroup(a, meta.inFilter));
    const outAccounts = accounts.filter((a) => matchGroup(a, meta.outFilter));

    inSelect.innerHTML = inAccounts.length
      ? inAccounts
          .map((a) => `<option value="${a.id}">${escapeHtml(a.name)} — Saldo: ${fmtCurrency(a.balance, a.currency)}</option>`)
          .join('')
      : `<option value="">-- Sin cuentas en ${meta.inUnit} (crea una abajo) --</option>`;
    outSelect.innerHTML = outAccounts.length
      ? outAccounts
          .map((a) => `<option value="${a.id}">${escapeHtml(a.name)} — Saldo: ${fmtCurrency(a.balance, a.currency)}</option>`)
          .join('')
      : `<option value="">-- Sin cuentas en ${meta.outUnit} (crea una abajo) --</option>`;

    const inMissEl = document.getElementById('reg-account-in-missing');
    const outMissEl = document.getElementById('reg-account-out-missing');
    const btnInMiss = document.getElementById('btn-reg-create-in-acc');
    const btnOutMiss = document.getElementById('btn-reg-create-out-acc');
    const btnStep3New = document.getElementById('btn-reg-step3-new-acc');

    if (inMissEl) inMissEl.hidden = inAccounts.length > 0;
    if (outMissEl) outMissEl.hidden = outAccounts.length > 0;
    if (btnInMiss) {
      btnInMiss.dataset.openNewAcc = meta.inUnit;
      btnInMiss.textContent = `+ Crear cuenta ${meta.inUnit}`;
    }
    if (btnOutMiss) {
      btnOutMiss.dataset.openNewAcc = meta.outUnit;
      btnOutMiss.textContent = `+ Crear cuenta ${meta.outUnit}`;
    }
    if (btnStep3New) {
      btnStep3New.dataset.openNewAcc = !inAccounts.length ? meta.inUnit : (!outAccounts.length ? meta.outUnit : meta.inUnit);
    }

    if (inAccounts.some((a) => a.id === prevIn)) inSelect.value = prevIn;
    if (outAccounts.some((a) => a.id === prevOut)) outSelect.value = prevOut;
  }

  function updateRegisterCalculation() {
    const direction = document.getElementById('reg-direction').value;
    const meta = getPairMeta(direction);
    const amountIn = parseMoney(document.getElementById('reg-amount-in').value);
    const sellRate = parseMoney(document.getElementById('reg-sell-rate').value);
    const costRate = parseMoney(document.getElementById('reg-cost-rate').value);
    const feeUsd = parseMoney(document.getElementById('reg-fee-usd').value);

    applyPairControls('reg', direction);
    const sellLbl = document.getElementById('reg-sell-rate-label');
    const costLbl = document.getElementById('reg-cost-rate-label');
    if (sellLbl) sellLbl.textContent = meta.regSellLabel;
    if (costLbl) costLbl.textContent = meta.regCostLabel;

    const inHeading = document.getElementById('reg-account-in-heading');
    const outHeading = document.getElementById('reg-account-out-heading');
    if (inHeading) inHeading.textContent = `1. Donde recibes (${meta.inUnit})`;
    if (outHeading) outHeading.textContent = `2. De donde pagas (${meta.outUnit})`;

    const calc = Store.calculateRemittance({ direction, amountIn, feeUsd, sellRate, costRate });

    document.getElementById('reg-amount-out').textContent = fmtNum(calc.amountOut);
    document.getElementById('reg-total-client').textContent = fmtCurrency(calc.totalClientPays, meta.inUnit);

    const sign = calc.profitUsd >= 0 ? '+' : '-';
    const profEl = document.getElementById('reg-profit-preview');
    profEl.textContent = `${sign}$${fmtNum(Math.abs(calc.profitUsd))} USD (${sign}${fmtNum(Math.abs(calc.profitVes))} Bs)`;
    profEl.className = `font-title text-title-md tabular-nums ${calc.profitUsd >= 0 ? 'text-success' : 'text-error'}`;

    document.getElementById('reg-live-margin-badge').textContent = `Margen: ${calc.marginPct >= 0 ? '+' : ''}${calc.marginPct}%`;

    const accOut = Store.getAccount(document.getElementById('reg-account-out').value);
    const paidOut = document.getElementById('reg-paid-out').checked;
    const warnEl = document.getElementById('reg-balance-warning');
    if (accOut && paidOut && calc.amountOut > accOut.balance) {
      warnEl.hidden = false;
    } else {
      warnEl.hidden = true;
    }

    const clientName = document.getElementById('reg-client-name').value.trim() || 'Cliente sin especificar';
    const collected = document.getElementById('reg-collected').checked;
    const accIn = Store.getAccount(document.getElementById('reg-account-in').value);
    const status = Store.computeStatus(collected, paidOut);

    const statusLabels = {
      cuadrado: { text: 'Cuadrado', cls: 'bg-success-bg text-success' },
      por_cobrar: { text: 'Por cobrar', cls: 'bg-warning-bg text-warning' },
      por_pagar: { text: 'Por pagar', cls: 'bg-info-bg text-info' },
      pendiente_ambos: { text: 'Pendiente cobro y pago', cls: 'bg-brand-orange-tint text-brand-orange-text' }
    };
    const stObj = statusLabels[status];

    document.getElementById('reg-summary-client').textContent = `Cliente: ${clientName}`;
    const badge = document.getElementById('reg-summary-status-badge');
    badge.textContent = stObj.text;
    badge.className = `${stObj.cls} font-label text-label-sm px-2.5 py-0.5 rounded-full`;

    const inCurr = accIn ? accIn.currency : meta.inUnit;
    const outCurr = accOut ? accOut.currency : meta.outUnit;
    const isDollarDir = meta.inUnit === 'USD' || meta.inUnit === 'USDT';
    const inAmt = isDollarDir ? calc.totalClientPays : amountIn;

    document.getElementById('reg-summary-amounts').textContent =
      `${fmtCurrency(inAmt, inCurr)} → ${fmtCurrency(calc.amountOut, outCurr)}`;
    document.getElementById('reg-summary-accounts').textContent =
      `Entra: ${accIn ? accIn.name : '-'} · Sale: ${accOut ? accOut.name : '-'} · Ganancia: ${sign}$${fmtNum(Math.abs(calc.profitUsd))}`;

    const refInLbl = document.getElementById('reg-ref-in-label');
    const refOutLbl = document.getElementById('reg-ref-out-label');
    if (refInLbl) refInLbl.textContent = collected ? 'Referencia cobro (requerida)' : 'Referencia cobro (opcional · por cobrar)';
    if (refOutLbl) refOutLbl.textContent = paidOut ? 'Referencia pago (requerida)' : 'Referencia pago (opcional · por pagar)';
  }

  function syncRegSaveClientToggle() {
    const wrap = document.getElementById('wrap-reg-save-client');
    const chk = document.getElementById('reg-save-client');
    if (!wrap || !chk) return;
    const typedName = (document.getElementById('reg-client-name')?.value || '').trim().toLowerCase();
    const alreadyExists = typedName && Store.state.clients.some((c) => c.name.trim().toLowerCase() === typedName);
    const shouldShow = !UIState.selectedClientId && !alreadyExists;
    wrap.hidden = !shouldShow;
    if (!shouldShow) chk.checked = false;
  }

  function renderRegisterClientsList() {
    const q = (document.getElementById('reg-client-search').value || '').toLowerCase().trim();
    const list = Store.state.clients.filter((c) => {
      if (!q) return true;
      return `${c.name} ${c.recipientName} ${c.bank} ${c.accountDetail}`.toLowerCase().includes(q);
    });

    const container = document.getElementById('reg-clients-list');
    if (!list.length) {
      container.innerHTML = `<p class="font-body text-body-sm text-light-on-surface-muted py-2">No hay coincidencias guardadas. Puedes escribir los datos manualmente abajo.</p>`;
      return;
    }

    container.innerHTML = list
      .map((c) => {
        const selected = UIState.selectedClientId === c.id;
        return `
          <button type="button" data-pick-client="${escapeHtml(c.id)}" class="w-full text-left bg-light-surface-card ${selected ? 'border-2 border-brand-orange' : 'border border-light-outline'} rounded-lg p-gutter-md flex items-center justify-between gap-gutter-md transition-colors">
            <div class="flex items-center gap-gutter-md min-w-0">
              <div class="w-10 h-10 rounded-full bg-brand-orange-tint text-brand-orange-text flex items-center justify-center font-title text-title-md shrink-0">${escapeHtml(c.initials)}</div>
              <div class="flex flex-col min-w-0">
                <span class="font-title text-title-md text-light-on-surface truncate">${escapeHtml(c.name)}</span>
                <span class="font-body text-body-sm text-light-on-surface-muted truncate">Recibe: ${escapeHtml(c.recipientName)} · ${escapeHtml(c.bank)} (${escapeHtml(c.accountDetail)})</span>
              </div>
            </div>
            <span class="material-symbols-outlined ${selected ? 'text-brand-orange' : 'text-light-outline'} text-[20px]">
              ${selected ? 'radio_button_checked' : 'radio_button_unchecked'}
            </span>
          </button>
        `;
      })
      .join('');
  }

  function validateRegisterUpTo(maxStep) {
    const fail = (stepToShow, fieldId, msg) => {
      showRegisterPanel(stepToShow);
      showToast(msg);
      const el = document.getElementById(fieldId);
      if (el) {
        el.focus();
        el.classList.add('ring-2', 'ring-error');
        setTimeout(() => el.classList.remove('ring-2', 'ring-error'), 1800);
      }
      return false;
    };

    if (maxStep >= 1) {
      const amt = parseMoney(document.getElementById('reg-amount-in').value);
      if (amt <= 0) return fail(1, 'reg-amount-in', 'Ingresa un monto recibido mayor a cero.');
      const sellRate = parseMoney(document.getElementById('reg-sell-rate').value);
      if (sellRate <= 0) return fail(1, 'reg-sell-rate', 'Ingresa la tasa al cliente mayor a cero.');
      const costRate = parseMoney(document.getElementById('reg-cost-rate').value);
      if (costRate <= 0) return fail(1, 'reg-cost-rate', 'Ingresa la tasa de costo mayor a cero.');
    }

    if (maxStep >= 2) {
      const cname = document.getElementById('reg-client-name').value.trim();
      if (!cname) return fail(2, 'reg-client-name', 'Completa el nombre del cliente.');
      const rinfo = document.getElementById('reg-recipient-info').value.trim();
      if (!rinfo) return fail(2, 'reg-recipient-info', 'Completa los datos del destinatario y cuenta de entrega.');
    }

    if (maxStep >= 3) {
      const meta = getPairMeta(document.getElementById('reg-direction').value);
      const accInId = document.getElementById('reg-account-in').value;
      const accOutId = document.getElementById('reg-account-out').value;
      const accIn = Store.getAccount(accInId);
      const accOut = Store.getAccount(accOutId);
      if (!accIn || accIn.currency !== meta.inUnit) {
        return fail(3, 'reg-account-in', `Selecciona o crea una cuenta de entrada en ${meta.inUnit}.`);
      }
      if (!accOut || accOut.currency !== meta.outUnit) {
        return fail(3, 'reg-account-out', `Selecciona o crea una cuenta de salida en ${meta.outUnit}.`);
      }
    }

    if (maxStep >= 4) {
      const collected = document.getElementById('reg-collected').checked;
      const paidOut = document.getElementById('reg-paid-out').checked;
      const refIn = document.getElementById('reg-ref-in').value.trim();
      const refOut = document.getElementById('reg-ref-out').value.trim();
      if (collected && !refIn) {
        return fail(4, 'reg-ref-in', 'Ingresa la referencia del cobro (o desmarca "¿Ya recibiste este cobro?").');
      }
      if (paidOut && !refOut) {
        return fail(4, 'reg-ref-out', 'Ingresa la referencia del pago (o desmarca "¿Ya enviaste el pago?").');
      }
    }

    return true;
  }

  function showRegisterPanel(step) {
    UIState.regStep = Math.max(1, Math.min(4, step));
    document.querySelectorAll('.reg-panel').forEach((panel, idx) => {
      panel.hidden = idx + 1 !== UIState.regStep;
    });
    document.querySelectorAll('.reg-step-bar').forEach((bar, idx) => {
      const doneOrActive = idx + 1 <= UIState.regStep;
      const track = bar.querySelector('.reg-step-track');
      const lbl = bar.querySelector('.reg-step-label');
      if (track) {
        track.classList.toggle('bg-brand-orange', doneOrActive);
        track.classList.toggle('bg-light-outline', !doneOrActive);
      }
      if (lbl) {
        lbl.classList.toggle('text-brand-orange-text', doneOrActive);
        lbl.classList.toggle('text-light-on-surface-muted', !doneOrActive);
      }
    });

    document.getElementById('reg-step-counter').textContent = `Paso ${UIState.regStep} de 4`;
    document.getElementById('btn-reg-prev').hidden = UIState.regStep === 1;
    document.getElementById('btn-reg-next').hidden = UIState.regStep === 4;
    document.getElementById('btn-reg-submit').hidden = UIState.regStep !== 4;
    document.getElementById('btn-reg-next-label').textContent = regStepLabels[UIState.regStep - 1];
    updateRegisterCalculation();
  }

  function setRegisterStep(step) {
    const target = Math.max(1, Math.min(4, step));
    if (target > 1 && !validateRegisterUpTo(target - 1)) {
      return;
    }
    showRegisterPanel(target);
  }

  // ---- VISTA 3: Cajas, Bancos y Cuentas por Cobrar / Pagar ----
  function setCuentasSubtab(subtab) {
    UIState.cuentasSubtab = subtab;
    document.getElementById('cuentas-panel-saldos').hidden = subtab !== 'saldos';
    document.getElementById('cuentas-panel-pendientes').hidden = subtab !== 'pendientes';

    document.querySelectorAll('.cuentas-subtab-btn').forEach((btn) => {
      const active = btn.dataset.subtab === subtab;
      btn.classList.toggle('bg-surface-dark', active);
      btn.classList.toggle('text-white', active);
      btn.classList.toggle('text-on-surface-dark', active);
      btn.classList.toggle('text-light-on-surface-muted', !active);
    });
  }

  function renderAccountsView(metrics) {
    const groupsContainer = document.getElementById('accounts-groups-container');

    const renderAccCard = (acc) => {
      const isNeg = acc.balance < 0;
      const hist = Store.getAccountHistory(acc.id);
      const movLabel = hist.activeCount === 1 ? '1 movimiento' : `${hist.activeCount} movimientos`;
      const badgeColor = acc.currency === 'VES'
        ? 'bg-brand-orange-tint text-brand-orange-text'
        : acc.currency === 'USDT' || acc.currency === 'PEN'
          ? 'bg-success-bg text-success'
          : acc.currency === 'EUR' || acc.currency === 'COP'
            ? 'bg-warning-bg text-warning'
            : 'bg-info-bg text-info';

      return `
        <article class="bg-light-surface-card border border-light-outline rounded-lg p-gutter-md sm:p-gutter-lg shadow-sm flex flex-col gap-3">
          <div class="flex items-start justify-between gap-2">
            <div class="flex flex-col gap-0.5 min-w-0">
              <div class="flex items-center gap-2 flex-wrap">
                <h3 class="font-title text-title-md text-light-on-surface">${escapeHtml(acc.name)}</h3>
                <span class="font-mono text-[11px] px-2 py-0.5 rounded-full shrink-0 ${badgeColor}">${escapeHtml(acc.currency)}</span>
              </div>
              <span class="font-body text-body-sm text-light-on-surface-muted truncate">${escapeHtml(acc.holder || acc.type)} · ${movLabel}</span>
            </div>
            <button type="button" data-delete-acc="${escapeHtml(acc.id)}" title="Eliminar cuenta" aria-label="Eliminar cuenta" class="w-8 h-8 rounded-md hover:bg-error-bg text-light-on-surface-muted hover:text-error flex items-center justify-center shrink-0 transition-colors">
              <span class="material-symbols-outlined text-[18px]">delete</span>
            </button>
          </div>
          <div class="flex items-baseline justify-between gap-2 pt-2 border-t border-light-outline">
            <span class="font-label text-label-sm text-light-on-surface-muted shrink-0">Saldo contable</span>
            <span class="font-headline text-headline-md tabular-nums text-right ${isNeg ? 'text-error' : 'text-light-on-surface'}">${fmtCurrency(acc.balance, acc.currency)}</span>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <button type="button" data-account-history="${escapeHtml(acc.id)}" class="inline-flex items-center justify-center gap-1.5 font-label text-label-sm text-light-on-surface bg-light-surface hover:bg-light-outline/60 border border-light-outline py-2 px-3 rounded-lg transition-colors">
              <span class="material-symbols-outlined text-[16px]">history</span>
              <span>Historial</span>
            </button>
            <button type="button" data-adjust-acc="${escapeHtml(acc.id)}" class="inline-flex items-center justify-center gap-1.5 font-label text-label-sm text-brand-orange-text bg-brand-orange-tint hover:bg-brand-orange hover:text-light-on-primary py-2 px-3 rounded-lg transition-colors">
              <span class="material-symbols-outlined text-[16px]">receipt_long</span>
              <span>Gasto / Ajuste</span>
            </button>
          </div>
        </article>
      `;
    };

    const groupDefs = [
      { code: 'USD', title: 'Cuentas en Dólares (USD)', total: metrics.totalUsdOnly, color: 'text-info' },
      { code: 'USDT', title: 'Cuentas en Tether (USDT)', total: metrics.totalUsdtOnly, color: 'text-success' },
      { code: 'VES', title: 'Cuentas en Bolívares (VES)', total: metrics.totalVesLiquidity, color: 'text-brand-orange-text' },
      { code: 'EUR', title: 'Cuentas en Euros (EUR)', total: metrics.totalEurLiquidity, color: 'text-warning' },
      { code: 'PEN', title: 'Cuentas en Soles (PEN)', total: metrics.totalPenLiquidity, color: 'text-success' },
      { code: 'COP', title: 'Cuentas en Pesos Col. (COP)', total: metrics.totalCopLiquidity, color: 'text-warning' },
      { code: 'CRC', title: 'Cuentas en Colones CR (CRC)', total: metrics.totalCrcLiquidity, color: 'text-info' },
      { code: 'CLP', title: 'Cuentas en Pesos Chilenos (CLP)', total: metrics.totalClpLiquidity, color: 'text-info' }
    ];

    const activeGroups = groupDefs
      .map((def) => ({
        ...def,
        items: Store.state.accounts.filter((a) => a.currency === def.code)
      }))
      .filter((g) => g.items.length > 0);

    if (groupsContainer) {
      if (!activeGroups.length) {
        groupsContainer.innerHTML = `
          <div class="col-span-full bg-light-surface-card border border-light-outline rounded-xl p-gutter-xl text-center flex flex-col items-center gap-2">
            <div class="w-11 h-11 rounded-full bg-brand-orange-tint text-brand-orange-text flex items-center justify-center">
              <span class="material-symbols-outlined text-[24px]">account_balance_wallet</span>
            </div>
            <h2 class="font-title text-title-md text-light-on-surface">Todavía no tienes cuentas registradas</h2>
            <p class="font-body text-body-sm text-light-on-surface-muted max-w-sm">
              Toca una moneda abajo para agregar tu primer banco, Zelle, Binance o efectivo y empezar a llevar el saldo.
            </p>
          </div>`;
      } else {
        groupsContainer.innerHTML = activeGroups
          .map((g, idx) => {
            const spanTwo = activeGroups.length % 2 === 1 && idx === activeGroups.length - 1;
            const listClass = spanTwo ? 'grid grid-cols-1 lg:grid-cols-2 gap-gutter-sm' : 'flex flex-col gap-gutter-sm';
            return `
              <div class="flex flex-col gap-gutter-sm ${spanTwo ? 'lg:col-span-2' : ''}">
                <div class="flex items-center justify-between gap-2">
                  <h2 class="font-label text-label-md text-light-on-surface-muted">${g.title}</h2>
                  <span class="font-mono text-mono-md ${g.color} font-semibold tabular-nums">${fmtCurrency(g.total, g.code)}</span>
                </div>
                <div class="${listClass}">${g.items.map(renderAccCard).join('')}</div>
              </div>`;
          })
          .join('');
      }
    }

    // Cuentas por Cobrar y Por Pagar
    const activeTxs = Store.state.transactions.filter((t) => t.kind === 'remesa' && t.status !== 'anulado');
    const receivables = activeTxs.filter((t) => !t.collected);
    const payables = activeTxs.filter((t) => !t.paidOut);

    const recEl = document.getElementById('list-receivables');
    if (!receivables.length) {
      recEl.innerHTML = `<div class="bg-light-surface-card border border-light-outline rounded-lg p-gutter-lg text-body-sm text-light-on-surface-muted">Excelente: ningún cliente tiene pagos pendientes por cobrar.</div>`;
    } else {
      recEl.innerHTML = receivables.map((tx) => {
        const dueAmt = (tx.currencyIn === 'USD' || tx.currencyIn === 'USDT') ? tx.amountIn + (tx.feeUsd || 0) : tx.amountIn;
        return `
          <article class="bg-light-surface-card border border-light-outline rounded-lg p-gutter-md flex flex-col gap-gutter-sm">
            <div class="flex items-start justify-between gap-2">
              <button type="button" data-open-tx="${escapeHtml(tx.id)}" class="text-left flex flex-col min-w-0 hover:underline">
                <span class="font-title text-title-md text-light-on-surface">${escapeHtml(tx.clientName)}</span>
                <span class="font-body text-body-sm text-light-on-surface-muted">${fmtDateTime(tx.createdAt)} · #${escapeHtml(tx.id)}</span>
              </button>
              <span class="font-headline text-title-md text-warning tabular-nums">${fmtCurrency(dueAmt, tx.currencyIn)}</span>
            </div>
            <div class="flex items-center justify-between pt-2 border-t border-light-outline">
              <span class="font-body text-body-sm text-light-on-surface-muted truncate">Entregado: ${fmtCurrency(tx.amountOut, tx.currencyOut)}</span>
              <button type="button" data-settle-tx="${escapeHtml(tx.id)}" data-settle-mode="collect" class="bg-brand-orange hover:bg-brand-orange-soft text-light-on-primary font-label text-label-sm px-3 py-1.5 rounded-md transition-colors shrink-0">
                Registrar cobro
              </button>
            </div>
          </article>
        `;
      }).join('');
    }

    const payEl = document.getElementById('list-payables');
    if (!payables.length) {
      payEl.innerHTML = `<div class="bg-light-surface-card border border-light-outline rounded-lg p-gutter-lg text-body-sm text-light-on-surface-muted">Al día: no tienes transferencias pendientes por pagar en destino.</div>`;
    } else {
      payEl.innerHTML = payables.map((tx) => {
        return `
          <article class="bg-light-surface-card border border-light-outline rounded-lg p-gutter-md flex flex-col gap-gutter-sm">
            <div class="flex items-start justify-between gap-2">
              <button type="button" data-open-tx="${escapeHtml(tx.id)}" class="text-left flex flex-col min-w-0 hover:underline">
                <span class="font-title text-title-md text-light-on-surface">${escapeHtml(tx.clientName)}</span>
                <span class="font-body text-body-sm text-light-on-surface-muted truncate">${escapeHtml(tx.recipientInfo)}</span>
              </button>
              <span class="font-headline text-title-md text-info tabular-nums">${fmtCurrency(tx.amountOut, tx.currencyOut)}</span>
            </div>
            <div class="flex items-center justify-between pt-2 border-t border-light-outline">
              <span class="font-body text-body-sm text-light-on-surface-muted">${fmtDateTime(tx.createdAt)} · #${escapeHtml(tx.id)}</span>
              <button type="button" data-settle-tx="${escapeHtml(tx.id)}" data-settle-mode="payout" class="bg-surface-dark hover:opacity-90 text-on-surface-dark font-label text-label-sm px-3 py-1.5 rounded-md transition-colors shrink-0">
                Marcar pagado
              </button>
            </div>
          </article>
        `;
      }).join('');
    }
  }

  // ---- VISTA 4: Libro Diario / Historial ----
  function renderHistoryView() {
    const q = UIState.historyQuery.toLowerCase().trim();
    const filter = UIState.historyFilter;

    document.querySelectorAll('.tx-filter-chip').forEach((chip) => {
      const active = chip.dataset.txFilter === filter;
      chip.classList.toggle('bg-surface-dark', active);
      chip.classList.toggle('text-on-surface-dark', active);
      chip.classList.toggle('bg-light-surface-card', !active);
      chip.classList.toggle('border', !active);
      chip.classList.toggle('border-light-outline', !active);
      chip.classList.toggle('text-light-on-surface', !active);
    });

    const filtered = Store.state.transactions.filter((tx) => {
      let matchFilter = true;
      if (filter === 'cuadrado') matchFilter = tx.status === 'cuadrado' && tx.kind === 'remesa';
      else if (filter === 'por_cobrar') matchFilter = !tx.collected && tx.status !== 'anulado';
      else if (filter === 'por_pagar') matchFilter = !tx.paidOut && tx.status !== 'anulado';
      else if (filter === 'fondeo') matchFilter = tx.kind === 'fondeo';
      else if (filter === 'ajuste') matchFilter = tx.kind === 'ajuste';

      if (!matchFilter) return false;
      if (!q) return true;
      const haystack = `${tx.id} ${tx.clientName} ${tx.recipientInfo} ${tx.refIn} ${tx.refOut} ${tx.notes}`.toLowerCase();
      return haystack.includes(q);
    });

    let sumProfit = 0;
    filtered.forEach((t) => {
      if (t.status !== 'anulado') sumProfit += Number(t.profitUsd) || 0;
    });

    document.getElementById('hist-count').textContent = filtered.length;
    const profEl = document.getElementById('hist-profit');
    profEl.textContent = fmtSignedUsd(sumProfit);
    profEl.className = `tabular-nums ${sumProfit >= 0 ? 'text-success' : 'text-error'}`;

    const container = document.getElementById('history-grouped-list');
    if (!filtered.length) {
      container.innerHTML = `
        <div class="bg-light-surface-card border border-light-outline rounded-lg p-gutter-xl text-center text-light-on-surface-muted">
          No se encontraron asientos para este filtro.
        </div>`;
      return;
    }

    // Agrupar por fecha YYYY-MM-DD
    const groups = {};
    filtered.forEach((tx) => {
      const key = (tx.createdAt || '').slice(0, 10) || 'Sin fecha';
      if (!groups[key]) groups[key] = [];
      groups[key].push(tx);
    });

    container.innerHTML = Object.keys(groups)
      .map((dateKey) => {
        return `
          <section class="flex flex-col gap-gutter-sm">
            <h2 class="font-label text-label-md text-light-on-surface-muted">${escapeHtml(fmtGroupDate(dateKey))}</h2>
            <div class="flex flex-col gap-gutter-sm">
              ${groups[dateKey].map((tx) => renderTxCardHtml(tx)).join('')}
            </div>
          </section>
        `;
      })
      .join('');
  }

  // ---- VISTA 5: Clientes y Destinos ----
  function renderClientsDirectory() {
    const q = UIState.clientsQuery.toLowerCase().trim();
    const clients = Store.state.clients.filter((c) => {
      if (!q) return true;
      return `${c.name} ${c.recipientName} ${c.bank} ${c.docId} ${c.accountDetail} ${c.phone}`.toLowerCase().includes(q);
    });

    document.getElementById('clients-count-label').textContent =
      `${Store.state.clients.length} clientes en directorio`;

    const container = document.getElementById('clients-directory-list');
    if (!clients.length) {
      container.innerHTML = `
        <div class="col-span-full bg-light-surface-card border border-light-outline rounded-lg p-gutter-xl text-center text-light-on-surface-muted">
          No se encontraron clientes con ese criterio.
        </div>`;
      return;
    }

    const usdRates = Store.getUsdRateMap();

    container.innerHTML = clients.map((c) => {
      // Calcular volumen y deuda del cliente
      let ops = 0;
      let volUsd = 0;
      let debtUsd = 0;

      Store.state.transactions.forEach((tx) => {
        if (tx.status === 'anulado' || tx.kind !== 'remesa') return;
        if (tx.clientId === c.id || tx.clientName.toLowerCase() === c.name.toLowerCase()) {
          ops++;
          const divRate = usdRates[tx.currencyIn] || 1;
          if (tx.currencyIn === 'VES' && (tx.currencyOut === 'USD' || tx.currencyOut === 'USDT')) {
            volUsd += tx.amountOut;
          } else {
            volUsd += (tx.amountIn || 0) / divRate;
          }
          if (!tx.collected) {
            const isDollarIn = tx.currencyIn === 'USD' || tx.currencyIn === 'USDT';
            const rawDue = isDollarIn ? (tx.amountIn + (tx.feeUsd || 0)) : (tx.amountIn || 0);
            debtUsd += rawDue / divRate;
          }
        }
      });

      const debtBadge = debtUsd > 0
        ? `<span class="bg-warning-bg text-warning font-label text-[11px] px-2 py-0.5 rounded-full tabular-nums">Debe $${fmtNum(debtUsd)}</span>`
        : '';

      return `
        <article class="bg-light-surface-card border border-light-outline rounded-lg p-gutter-md shadow-sm flex flex-col justify-between gap-gutter-md">
          <div class="flex items-start justify-between gap-gutter-md">
            <div class="flex items-center gap-gutter-md min-w-0">
              <div class="w-11 h-11 rounded-full bg-brand-orange-tint text-brand-orange-text flex items-center justify-center font-title text-title-md shrink-0">${escapeHtml(c.initials)}</div>
              <div class="flex flex-col min-w-0">
                <div class="flex items-center gap-2 flex-wrap">
                  <h2 class="font-title text-title-md text-light-on-surface truncate">${escapeHtml(c.name)}</h2>
                  ${debtBadge}
                </div>
                <p class="font-body text-body-sm text-light-on-surface-muted truncate">Recibe: ${escapeHtml(c.recipientName)}</p>
                <p class="font-mono text-[12px] text-light-on-surface-muted truncate">${escapeHtml(c.bank)} · ${escapeHtml(c.paymentMethod)} ${escapeHtml(c.accountDetail)}</p>
              </div>
            </div>
            <div class="flex items-center gap-1 shrink-0">
              <button type="button" data-edit-client="${escapeHtml(c.id)}" aria-label="Editar cliente" class="w-8 h-8 rounded-full hover:bg-light-surface flex items-center justify-center text-light-on-surface-muted">
                <span class="material-symbols-outlined text-[18px]">edit</span>
              </button>
              <button type="button" data-delete-client="${escapeHtml(c.id)}" aria-label="Eliminar cliente" class="w-8 h-8 rounded-full hover:bg-error-bg flex items-center justify-center text-light-on-surface-muted hover:text-error">
                <span class="material-symbols-outlined text-[18px]">delete</span>
              </button>
            </div>
          </div>

          <div class="flex items-center justify-between pt-2 border-t border-light-outline">
            <span class="font-body text-body-sm text-light-on-surface-muted tabular-nums">${ops} ops · Vol. $${fmtNum(volUsd)} USD</span>
            <button type="button" data-start-client-tx="${escapeHtml(c.id)}" class="bg-brand-orange-tint hover:bg-brand-orange text-brand-orange-text hover:text-light-on-primary font-label text-label-md px-3.5 py-1.5 rounded-full transition-colors">
              Asentar remesa
            </button>
          </div>
        </article>
      `;
    }).join('');
  }

  // ---- VISTA 6: Detalle del Asiento + Comprobante Limpio para WhatsApp / PDF ----
  function renderTransactionDetail() {
    const tx = Store.getTransaction(UIState.activeTxId);
    const container = document.getElementById('detail-content');
    if (!tx) {
      container.innerHTML = `<p class="p-4 text-light-on-surface-muted">Asiento no encontrado.</p>`;
      return;
    }

    document.getElementById('detail-tx-id').textContent = `#${tx.id}`;
    const accIn = Store.getAccount(tx.accountInId);
    const accOut = Store.getAccount(tx.accountOutId);
    const bizName = Store.state.settings.businessName;

    const totalClientPaid = tx.kind === 'remesa' && (tx.currencyIn === 'USD' || tx.currencyIn === 'USDT')
      ? tx.amountIn + (tx.feeUsd || 0)
      : tx.amountIn;

    const cIn = tx.currencyIn || 'USD';
    const cOut = tx.currencyOut || 'VES';
    const rateUnitLabel = cIn === cOut
      ? cOut
      : Store.getPairSpec(cIn, cOut).unit;

    // Acciones pendientes si falta cobrar o falta pagar
    let pendingActionsHtml = '';
    if (tx.kind === 'remesa' && tx.status !== 'anulado' && (!tx.collected || !tx.paidOut)) {
      pendingActionsHtml = `
        <div class="bg-brand-orange-tint border border-brand-orange-soft rounded-lg p-gutter-md flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-sm">
          <div class="flex items-center gap-2">
            <span class="material-symbols-outlined text-brand-orange-text text-[20px]">pending_actions</span>
            <span class="font-body text-body-md text-brand-orange-text font-semibold">Este asiento tiene movimientos pendientes por cuadrar</span>
          </div>
          <div class="flex items-center gap-2">
            ${!tx.collected ? `<button type="button" data-settle-tx="${escapeHtml(tx.id)}" data-settle-mode="collect" class="bg-brand-orange text-light-on-primary font-label text-label-sm px-3 py-2 rounded-md">Confirmar cobro</button>` : ''}
            ${!tx.paidOut ? `<button type="button" data-settle-tx="${escapeHtml(tx.id)}" data-settle-mode="payout" class="bg-surface-dark text-on-surface-dark font-label text-label-sm px-3 py-2 rounded-md">Confirmar pago</button>` : ''}
          </div>
        </div>
      `;
    }

    container.innerHTML = `
      <!-- Hero Card Oscura -->
      <article class="bg-surface-dark text-on-surface-dark rounded-lg p-gutter-xl flex flex-col gap-2">
        <div class="flex items-center justify-between">
          <span class="font-label text-label-sm text-on-surface-dark-muted">${escapeHtml(tx.clientName)}</span>
          ${statusBadgeHtml(tx)}
        </div>
        <p class="font-display text-display-lg-mobile text-on-surface-dark tabular-nums">
          ${tx.kind === 'ajuste' && tx.amountIn > 0
            ? `+${fmtCurrency(tx.amountIn, tx.currencyIn)}`
            : fmtCurrency(tx.amountOut, tx.currencyOut)}
        </p>
        <span class="font-body text-body-sm text-on-surface-dark-muted tabular-nums">
          Entrada: ${fmtCurrency(totalClientPaid, tx.currencyIn)} · ${fmtDateTime(tx.createdAt)}
        </span>
      </article>

      ${pendingActionsHtml}

      <!-- Grid: Contabilidad Interna del Operador + Recibo Limpio para Cliente -->
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-gutter-lg items-start">

        <!-- Panel 1: Desglose Interno Contable (Privado) -->
        <section class="bg-light-surface-card border border-light-outline rounded-lg p-gutter-lg shadow-sm flex flex-col gap-2.5">
          <div class="flex items-center justify-between mb-1">
            <h2 class="font-title text-title-md text-light-on-surface">Auditoría interna (Privado)</h2>
            <span class="font-label text-[11px] bg-light-surface px-2 py-0.5 rounded text-light-on-surface-muted">Solo operador</span>
          </div>

          <div class="flex justify-between text-body-md">
            <span class="text-light-on-surface-muted">Cuenta de entrada</span>
            <span class="font-semibold text-light-on-surface">${escapeHtml(accIn ? accIn.name : '—')} (${tx.collected ? 'Cobrado' : 'Por cobrar'})</span>
          </div>
          <div class="flex justify-between text-body-md">
            <span class="text-light-on-surface-muted">Ref. entrada</span>
            <span class="font-mono text-mono-md text-light-on-surface">${escapeHtml(tx.refIn || '—')}</span>
          </div>

          <div class="border-t border-light-outline my-1"></div>

          <div class="flex justify-between text-body-md">
            <span class="text-light-on-surface-muted">Cuenta de salida</span>
            <span class="font-semibold text-light-on-surface">${escapeHtml(accOut ? accOut.name : '—')} (${tx.paidOut ? 'Pagado' : 'Por pagar'})</span>
          </div>
          <div class="flex justify-between text-body-md">
            <span class="text-light-on-surface-muted">Ref. salida</span>
            <span class="font-mono text-mono-md text-light-on-surface">${escapeHtml(tx.refOut || '—')}</span>
          </div>

          <div class="border-t border-light-outline my-1"></div>

          <div class="flex justify-between text-body-md">
            <span class="text-light-on-surface-muted">Tasa Cliente vs Costo</span>
            <span class="font-mono text-mono-md text-light-on-surface tabular-nums">${fmtNum(tx.sellRate)} / ${fmtNum(tx.costRate)}</span>
          </div>
          <div class="flex justify-between text-body-md">
            <span class="text-light-on-surface-muted">Ganancia neta asiento</span>
            <span class="font-headline text-title-md ${tx.profitUsd >= 0 ? 'text-success' : 'text-error'} tabular-nums">
              ${fmtSignedUsd(tx.profitUsd)} (${tx.profitVes >= 0 ? '+' : '-'}${fmtNum(Math.abs(tx.profitVes))} Bs)
            </span>
          </div>

          ${tx.notes ? `
            <div class="bg-light-surface rounded-md p-2.5 mt-1 font-body text-body-sm text-light-on-surface-muted">
              <strong class="text-light-on-surface">Nota:</strong> ${escapeHtml(tx.notes)}
            </div>
          ` : ''}

          ${tx.status !== 'anulado' ? `
            <button type="button" data-void-tx="${escapeHtml(tx.id)}" class="mt-2 w-full border border-light-outline text-error hover:bg-error-bg font-label text-label-md py-2.5 rounded-lg transition-colors">
              Anular asiento y revertir saldos
            </button>
          ` : `
            <div class="mt-2 bg-error-bg text-error font-label text-label-sm p-2.5 rounded-md text-center">
              Este asiento fue anulado y sus saldos fueron revertidos.
            </div>
          `}
        </section>

        <!-- Panel 2: Comprobante Limpio para enviar al Cliente (Sin ganancias internas) -->
        <section class="flex flex-col gap-gutter-sm">
          <div id="printable-receipt" class="bg-light-surface-card border border-light-outline rounded-lg p-gutter-lg shadow-sm flex flex-col gap-3">
            <div class="flex items-center justify-between border-b border-light-outline pb-2.5">
              <div class="flex items-center gap-2.5">
                <img src="assets/logo.png?v=2" alt="" class="w-9 h-9 rounded-md object-cover shrink-0">
                <div>
                  <span class="font-headline text-title-md text-light-on-surface">${escapeHtml(bizName)}</span>
                  <p class="font-body text-body-sm text-light-on-surface-muted">Comprobante de operación</p>
                </div>
              </div>
              <span class="font-mono text-mono-md text-brand-orange-text bg-brand-orange-tint px-2.5 py-1 rounded-full">#${escapeHtml(tx.id)}</span>
            </div>

            <div class="flex flex-col gap-2 text-body-md">
              <div class="flex justify-between">
                <span class="text-light-on-surface-muted">Fecha</span>
                <span class="text-light-on-surface tabular-nums">${fmtDateTime(tx.createdAt)}</span>
              </div>
              <div class="flex justify-between">
                <span class="text-light-on-surface-muted">Remitente</span>
                <span class="font-semibold text-light-on-surface">${escapeHtml(tx.clientName)}</span>
              </div>
              <div class="flex justify-between gap-4">
                <span class="text-light-on-surface-muted shrink-0">Destino</span>
                <span class="text-light-on-surface text-right">${escapeHtml(tx.recipientInfo)}</span>
              </div>
              <div class="flex justify-between">
                <span class="text-light-on-surface-muted">Monto enviado</span>
                <span class="text-light-on-surface tabular-nums">${fmtCurrency(tx.amountIn, tx.currencyIn)}</span>
              </div>
              ${tx.feeUsd ? `
              <div class="flex justify-between">
                <span class="text-light-on-surface-muted">Comisión</span>
                <span class="text-light-on-surface tabular-nums">$${fmtNum(tx.feeUsd)} USD</span>
              </div>` : ''}
              <div class="flex justify-between">
                <span class="text-light-on-surface-muted">Tasa aplicada</span>
                <span class="font-mono text-mono-md text-light-on-surface tabular-nums">${fmtNum(tx.sellRate)} ${escapeHtml(rateUnitLabel)}</span>
              </div>
              <div class="flex justify-between pt-2 border-t border-light-outline">
                <span class="font-title text-title-md text-light-on-surface">Monto acreditado</span>
                <span class="font-headline text-headline-md text-brand-orange-text tabular-nums">${fmtCurrency(tx.amountOut, tx.currencyOut)}</span>
              </div>
              <div class="flex justify-between">
                <span class="text-light-on-surface-muted">Referencia bancaria</span>
                <span class="font-mono text-mono-md text-light-on-surface">${escapeHtml(tx.refOut || 'EN PROCESO')}</span>
              </div>
            </div>
          </div>

          <!-- Botones Compartir Recibo -->
          <div class="grid grid-cols-2 gap-gutter-sm">
            <button type="button" id="btn-print-receipt" class="inline-flex items-center justify-center gap-1.5 bg-light-surface-card hover:bg-light-surface border border-light-outline text-light-on-surface font-label text-label-md py-3 px-3 rounded-lg transition-colors">
              <span class="material-symbols-outlined text-[18px]">print</span>
              <span>Imprimir / PDF</span>
            </button>
            <button type="button" id="btn-copy-whatsapp" class="inline-flex items-center justify-center gap-1.5 bg-brand-orange hover:bg-brand-orange-soft text-light-on-primary font-label text-label-md py-3 px-3 rounded-lg shadow-sm transition-colors">
              <span class="material-symbols-outlined text-[18px]">content_copy</span>
              <span>Copiar WhatsApp</span>
            </button>
          </div>
        </section>

      </div>
    `;

    // Listeners botones de recibo
    document.getElementById('btn-print-receipt')?.addEventListener('click', () => window.print());
    document.getElementById('btn-copy-whatsapp')?.addEventListener('click', () => {
      const text = [
        `*${bizName.toUpperCase()} — COMPROBANTE*`,
        `Operación: *#${tx.id}*`,
        `Fecha: ${fmtDateTime(tx.createdAt)}`,
        `--------------------------`,
        `Cliente: ${tx.clientName}`,
        `Destino: ${tx.recipientInfo}`,
        `Monto recibido: *${fmtCurrency(totalClientPaid, tx.currencyIn)}*`,
        `Tasa aplicada: ${fmtNum(tx.sellRate)} ${rateUnitLabel}`,
        `Total acreditado: *${fmtCurrency(tx.amountOut, tx.currencyOut)}*`,
        `Referencia pago: *${tx.refOut || 'En proceso'}*`,
        `Estado: ${tx.paidOut ? 'Pagado / Completado' : 'En proceso de dispersión'}`
      ].join('\n');

      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(() => {
          showToast('Comprobante copiado listo para pegar en WhatsApp.');
        }).catch(() => {
          prompt('Copia el comprobante:', text);
        });
      } else {
        prompt('Copia el comprobante:', text);
      }
    });
  }

  // ---- VISTA 7: Tasas, Arqueo de Caja (3 Pasos) y Configuración ----
  function toggleSettingsRateInputsByMode(mode) {
    const wrapSpread = document.getElementById('wrap-auto-spread');
    const sellInp = document.getElementById('set-sell-rate');
    const costInp = document.getElementById('set-cost-rate');
    if (wrapSpread) wrapSpread.hidden = mode !== 'paralelo_spread';
    const isAuto = mode !== 'manual';
    if (sellInp) {
      sellInp.readOnly = isAuto;
      sellInp.classList.toggle('opacity-70', isAuto);
    }
    if (costInp) {
      costInp.readOnly = isAuto;
      costInp.classList.toggle('opacity-70', isAuto);
    }
  }

  function populateSettingsForm() {
    const { settings } = Store.state;
    const mode = settings.autoRateMode || 'bcv_paralelo';
    const modeSel = document.getElementById('set-auto-rate-mode');
    const spreadInp = document.getElementById('set-auto-spread');
    if (modeSel) modeSel.value = mode;
    if (spreadInp) spreadInp.value = Number(settings.autoSpreadPct ?? 5).toFixed(1);
    toggleSettingsRateInputsByMode(mode);

    setMoneyInput(document.getElementById('set-sell-rate'), settings.sellRate);
    setMoneyInput(document.getElementById('set-cost-rate'), settings.costRate);
    setMoneyInput(document.getElementById('set-default-fee'), settings.defaultFeeUsd || 0);
    setMoneyInput(document.getElementById('set-daily-goal'), settings.dailyGoalUsd || 150);
    document.getElementById('set-biz-name').value = settings.businessName;
    document.getElementById('set-op-name').value = settings.operatorName;
  }

  function initAuditBalances() {
    UIState.auditRealBalances = {};
    Store.state.accounts.forEach((acc) => {
      UIState.auditRealBalances[acc.id] = acc.balance;
    });
    renderAuditInputs();
  }

  function renderAuditInputs() {
    const usdAccs = Store.state.accounts.filter((a) => a.currency !== 'VES');
    const vesAccs = Store.state.accounts.filter((a) => a.currency === 'VES');

    const buildRow = (acc) => {
      const realVal = UIState.auditRealBalances[acc.id] ?? acc.balance;
      const diff = Math.round((realVal - acc.balance) * 100) / 100;
      const diffText = diff === 0
        ? 'Cuadrado exacto'
        : diff > 0
          ? `Sobrante: +${fmtCurrency(diff, acc.currency)}`
          : `Faltante: ${fmtCurrency(diff, acc.currency)}`;
      const diffCls = diff === 0 ? 'text-success' : diff > 0 ? 'text-info' : 'text-error';

      return `
        <div class="bg-light-surface border border-light-outline rounded-lg p-gutter-md flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div class="flex flex-col">
            <span class="font-title text-title-md text-light-on-surface">${escapeHtml(acc.name)}</span>
            <span class="font-body text-body-sm text-light-on-surface-muted tabular-nums">Sistema: ${fmtCurrency(acc.balance, acc.currency)}</span>
            <span id="audit-diff-${escapeHtml(acc.id)}" class="font-label text-label-sm ${diffCls} tabular-nums">${diffText}</span>
          </div>
          <div class="flex items-center gap-2 sm:w-44">
            <input type="text" inputmode="decimal" data-money-input="2" data-audit-acc="${escapeHtml(acc.id)}" value="${fmtNum(realVal)}" class="w-full bg-light-surface-card border border-light-outline rounded-md px-3 py-2 font-mono text-mono-md text-right tabular-nums focus:border-brand-orange focus:ring-1 focus:ring-brand-orange">
            <span class="font-mono text-label-sm text-light-on-surface-muted w-10">${escapeHtml(acc.currency)}</span>
          </div>
        </div>
      `;
    };

    document.getElementById('audit-inputs-usd').innerHTML = usdAccs.length
      ? usdAccs.map(buildRow).join('')
      : `<div class="bg-light-surface border border-light-outline rounded-lg p-gutter-md text-body-sm text-light-on-surface-muted">No hay cuentas en USD, USDT, EUR, PEN, COP, CRC ni CLP registradas para arquear.</div>`;
    document.getElementById('audit-inputs-ves').innerHTML = vesAccs.length
      ? vesAccs.map(buildRow).join('')
      : `<div class="bg-light-surface border border-light-outline rounded-lg p-gutter-md text-body-sm text-light-on-surface-muted">No hay cuentas VES registradas para arquear.</div>`;
  }

  function renderAuditSummary() {
    const metrics = Store.getMetrics('today');
    const goal = Number(Store.state.settings.dailyGoalUsd) || 150;
    const pct = Math.min(100, Math.max(0, Math.round((metrics.periodProfitUsd / goal) * 100)));

    const diffs = [];
    Store.state.accounts.forEach((acc) => {
      const realVal = Number(UIState.auditRealBalances[acc.id] ?? acc.balance);
      const diff = Math.round((realVal - acc.balance) * 100) / 100;
      if (diff !== 0) {
        diffs.push({ acc, realVal, diff });
      }
    });

    const diffsHtml = diffs.length === 0
      ? `<div class="bg-success-bg/15 border border-success/40 rounded-md p-3 flex items-center gap-2 text-on-surface-dark">
           <span class="material-symbols-outlined text-brand-orange-soft text-[20px]">verified</span>
           <span class="font-body text-body-sm">¡Cuadre perfecto! Todas tus cajas USD/USDT y bancos VES coinciden al centavo.</span>
         </div>`
      : `<div class="flex flex-col gap-1.5">
           <span class="font-label text-label-sm text-brand-orange-soft">Diferencias detectadas (${diffs.length} cuentas se ajustarán):</span>
           ${diffs.map((d) => `
             <div class="flex justify-between text-body-sm bg-light-on-surface px-3 py-2 rounded">
               <span>${escapeHtml(d.acc.name)}</span>
               <span class="font-mono tabular-nums ${d.diff > 0 ? 'text-brand-orange-soft' : 'text-error-bg'}">${d.diff > 0 ? '+' : ''}${fmtCurrency(d.diff, d.acc.currency)}</span>
             </div>
           `).join('')}
         </div>`;

    document.getElementById('audit-summary-box').innerHTML = `
      <div class="flex items-center justify-between">
        <div>
          <span class="font-label text-label-sm text-on-surface-dark-muted">Resultado contable del día</span>
          <p class="font-display text-headline-lg text-on-surface-dark tabular-nums">${fmtSignedUsd(metrics.periodProfitUsd)}</p>
        </div>
        <span class="font-mono text-mono-md text-brand-orange-soft tabular-nums">${metrics.periodOpsCount} ops hoy</span>
      </div>

      <div class="flex flex-col gap-1 pt-2 border-t border-white/10">
        <div class="flex items-center justify-between text-body-sm">
          <span class="text-on-surface-dark-muted">Progreso meta diaria ($${fmtNum(goal)} USD)</span>
          <span class="font-mono text-on-surface-dark tabular-nums">${pct}%</span>
        </div>
        <div class="w-full h-2 rounded-full bg-light-on-surface overflow-hidden">
          <div class="h-full bg-brand-orange rounded-full" style="width: ${pct}%"></div>
        </div>
      </div>

      <div class="grid grid-cols-2 gap-2 pt-1 text-body-sm">
        <div class="bg-light-on-surface p-2.5 rounded">
          <span class="text-on-surface-dark-muted block text-[11px]">Por cobrar pendiente</span>
          <span class="font-mono text-on-surface-dark tabular-nums">$${fmtNum(metrics.receivableUsd)} USD</span>
        </div>
        <div class="bg-light-on-surface p-2.5 rounded">
          <span class="text-on-surface-dark-muted block text-[11px]">Por pagar pendiente</span>
          <span class="font-mono text-on-surface-dark tabular-nums">${fmtNum(metrics.payableVes)} VES</span>
        </div>
      </div>

      ${diffsHtml}
    `;
  }

  function setAuditStep(step) {
    UIState.auditStep = Math.max(1, Math.min(3, step));
    document.querySelectorAll('.audit-panel').forEach((p, idx) => {
      p.hidden = idx + 1 !== UIState.auditStep;
    });
    document.querySelectorAll('.audit-bar').forEach((bar, idx) => {
      const track = bar.querySelector('.audit-track');
      const label = bar.querySelector('span:last-child');
      const active = idx + 1 <= UIState.auditStep;
      track.classList.toggle('bg-brand-orange', active);
      track.classList.toggle('bg-light-outline', !active);
      label.classList.toggle('text-brand-orange-text', active);
      label.classList.toggle('text-light-on-surface-muted', !active);
    });

    document.getElementById('audit-step-counter').textContent = `Paso ${UIState.auditStep} de 3`;
    document.getElementById('btn-audit-prev').hidden = UIState.auditStep === 1;
    document.getElementById('btn-audit-next').hidden = UIState.auditStep === 3;
    document.getElementById('btn-audit-apply').hidden = UIState.auditStep !== 3;
    document.getElementById('btn-audit-next-label').textContent =
      UIState.auditStep === 1 ? 'Continuar a bancos VES' : 'Ver acta de cuadre';

    if (UIState.auditStep === 3) {
      renderAuditSummary();
    }
  }

  // ---- Modales ----
  function openModal(id) {
    const el = document.getElementById(id);
    if (el) el.hidden = false;
  }

  function closeModal(id) {
    const el = document.getElementById(id);
    if (el) el.hidden = true;
  }

  function openExchangeModal() {
    const accounts = Store.state.accounts;
    if (accounts.length < 2) {
      showToast('Crea al menos 2 cuentas (ej. Binance USDT y un banco VES) para registrar un fondeo.');
      openModal('modal-account');
      return;
    }
    const outSel = document.getElementById('ex-account-out');
    const inSel = document.getElementById('ex-account-in');

    const opts = accounts
      .map((a) => `<option value="${a.id}">${escapeHtml(a.name)} (${fmtCurrency(a.balance, a.currency)})</option>`)
      .join('');
    outSel.innerHTML = opts;
    inSel.innerHTML = opts;

    const firstUsdt = accounts.find((a) => a.currency === 'USDT' || a.currency === 'USD');
    const firstVes = accounts.find((a) => a.currency === 'VES');
    if (firstUsdt) outSel.value = firstUsdt.id;
    if (firstVes) inSel.value = firstVes.id;

    setMoneyInput(document.getElementById('ex-amount-out'), 0);
    setMoneyInput(document.getElementById('ex-amount-in'), 0);
    document.getElementById('ex-ref').value = '';
    document.getElementById('ex-implied-rate').textContent = 'Tasa: --';
    openModal('modal-exchange');
  }

  function openAccountHistoryModal(accId) {
    UIState.activeHistoryAccId = accId;
    UIState.activeHistoryFilter = 'todos';
    renderAccountHistoryModal();
    openModal('modal-account-history');
  }

  function renderAccountHistoryModal() {
    const acc = Store.getAccount(UIState.activeHistoryAccId);
    if (!acc) return;

    const hist = Store.getAccountHistory(acc.id);
    document.getElementById('acc-hist-title').textContent = acc.name;
    document.getElementById('acc-hist-subtitle').textContent =
      `${acc.currency} · ${acc.holder || acc.type || 'Cuenta'} · ${hist.activeCount} movimientos`;
    document.getElementById('acc-hist-balance').textContent = fmtCurrency(acc.balance, acc.currency);
    document.getElementById('acc-hist-total-in').textContent = `+${fmtCurrency(hist.totalIn, acc.currency)}`;
    document.getElementById('acc-hist-total-out').textContent = `-${fmtCurrency(hist.totalOut, acc.currency)}`;
    document.getElementById('acc-hist-total-personal').textContent = `-${fmtCurrency(hist.totalPersonalOut, acc.currency)}`;

    document.querySelectorAll('.acc-hist-chip').forEach((chip) => {
      const active = chip.dataset.accHistFilter === UIState.activeHistoryFilter;
      chip.classList.toggle('bg-surface-dark', active);
      chip.classList.toggle('text-on-surface-dark', active);
      chip.classList.toggle('bg-light-surface', !active);
      chip.classList.toggle('border', !active);
      chip.classList.toggle('border-light-outline', !active);
      chip.classList.toggle('text-light-on-surface', !active);
    });

    const filtered = hist.transactions.filter((tx) => {
      if (UIState.activeHistoryFilter === 'gastos') return tx.kind === 'ajuste';
      if (UIState.activeHistoryFilter === 'remesas') return tx.kind === 'remesa';
      if (UIState.activeHistoryFilter === 'fondeos') return tx.kind === 'fondeo';
      return true;
    });

    const listEl = document.getElementById('acc-hist-list');
    if (!filtered.length) {
      listEl.innerHTML = `
        <div class="bg-light-surface border border-dashed border-light-outline rounded-lg p-6 text-center text-body-sm text-light-on-surface-muted">
          Sin movimientos registrados en esta cuenta todavía. Puedes anotar un gasto personal o remesa cuando quieras.
        </div>`;
      return;
    }

    listEl.innerHTML = filtered.map((tx) => {
      const isIn = tx.accountInId === acc.id;
      const isVoid = tx.status === 'anulado';
      const isDollarIn = tx.currencyIn === 'USD' || tx.currencyIn === 'USDT';
      const amt = isIn
        ? (tx.kind === 'remesa' && isDollarIn ? (tx.amountIn + (tx.feeUsd || 0)) : tx.amountIn)
        : tx.amountOut;
      const pendingNote = tx.kind === 'remesa' && ((isIn && !tx.collected) || (!isIn && !tx.paidOut))
        ? ' (Pendiente)'
        : '';

      let typeBadge = `<span class="bg-info-bg text-info font-label text-[11px] px-2 py-0.5 rounded-full">Remesa</span>`;
      if (isVoid) {
        typeBadge = `<span class="bg-error-bg text-error font-label text-[11px] px-2 py-0.5 rounded-full">Anulado</span>`;
      } else if (tx.kind === 'fondeo') {
        typeBadge = `<span class="bg-brand-orange-tint text-brand-orange-text font-label text-[11px] px-2 py-0.5 rounded-full">Fondeo</span>`;
      } else if (tx.expenseCategory === 'gasto_personal') {
        typeBadge = `<span class="bg-warning-bg text-warning font-label text-[11px] px-2 py-0.5 rounded-full">Gasto personal</span>`;
      } else if (tx.expenseCategory === 'gasto_operativo') {
        typeBadge = `<span class="bg-error-bg text-error font-label text-[11px] px-2 py-0.5 rounded-full">Gasto remesas</span>`;
      } else if (tx.kind === 'ajuste') {
        typeBadge = `<span class="bg-success-bg text-success font-label text-[11px] px-2 py-0.5 rounded-full">${isIn ? 'Abono' : 'Ajuste'}</span>`;
      }

      const desc = tx.kind === 'ajuste'
        ? (tx.recipientInfo || tx.clientName)
        : `${tx.clientName}${tx.refOut || tx.refIn ? ` · Ref. ${isIn ? tx.refIn : tx.refOut}` : ''}`;

      return `
        <button type="button" data-open-tx-from-acc="${escapeHtml(tx.id)}" class="w-full text-left bg-light-surface border border-light-outline hover:border-brand-orange rounded-lg p-3 flex items-center justify-between gap-2 transition-colors">
          <div class="flex flex-col gap-0.5 min-w-0">
            <div class="flex items-center gap-1.5 flex-wrap">
              ${typeBadge}
              <span class="font-body text-[11px] text-light-on-surface-muted tabular-nums">${fmtDateTime(tx.createdAt)}${pendingNote}</span>
            </div>
            <span class="font-title text-body-md font-semibold text-light-on-surface truncate ${isVoid ? 'line-through opacity-60' : ''}">${escapeHtml(desc)}</span>
          </div>
          <span class="font-mono text-mono-md font-semibold tabular-nums shrink-0 ${isVoid ? 'line-through text-light-on-surface-muted' : isIn ? 'text-success' : 'text-error'}">
            ${isIn ? '+' : '-'}${fmtCurrency(amt, acc.currency)}
          </span>
        </button>
      `;
    }).join('');
  }

  function syncAdjustModeCheckbox(mode) {
    const chk = document.getElementById('adj-is-profit');
    if (chk) chk.checked = mode === 'gasto';
  }

  function openAdjustModal(preselectedAccId, defaultMode = 'gasto_personal') {
    if (!Store.state.accounts.length) {
      showToast('Primero crea una caja o banco para poder ajustar su saldo.');
      openModal('modal-account');
      return;
    }
    const sel = document.getElementById('adj-account');
    sel.innerHTML = Store.state.accounts
      .map((a) => `<option value="${a.id}">${escapeHtml(a.name)} (Actual: ${fmtCurrency(a.balance, a.currency)})</option>`)
      .join('');
    if (preselectedAccId) sel.value = preselectedAccId;
    document.getElementById('adj-mode').value = defaultMode;
    document.getElementById('adj-amount').value = '';
    document.getElementById('adj-reason').value = '';
    syncAdjustModeCheckbox(defaultMode);
    openModal('modal-adjust');
  }

  function openSettleModal(txId, mode) {
    const tx = Store.getTransaction(txId);
    if (!tx) return;

    document.getElementById('settle-tx-id').value = tx.id;
    document.getElementById('settle-type').value = mode;
    document.getElementById('settle-ref').value = '';

    const sel = document.getElementById('settle-account');
    const filterByCurr = (a, c) => a.currency === c;
    if (mode === 'collect') {
      const amt = (tx.currencyIn === 'USD' || tx.currencyIn === 'USDT') ? tx.amountIn + (tx.feeUsd || 0) : tx.amountIn;
      document.getElementById('settle-title').textContent = 'Registrar cobro de cliente';
      document.getElementById('settle-desc').textContent =
        `Confirmar entrada de ${fmtCurrency(amt, tx.currencyIn)} de ${tx.clientName} (#${tx.id}).`;
      const accs = Store.state.accounts.filter((a) => filterByCurr(a, tx.currencyIn));
      sel.innerHTML = accs.length
        ? accs.map((a) => `<option value="${a.id}">${escapeHtml(a.name)} (${fmtCurrency(a.balance, a.currency)})</option>`).join('')
        : `<option value="">-- Sin cuentas en ${escapeHtml(tx.currencyIn)} --</option>`;
      if (accs.some((a) => a.id === tx.accountInId)) sel.value = tx.accountInId;
    } else {
      document.getElementById('settle-title').textContent = 'Confirmar pago en destino';
      document.getElementById('settle-desc').textContent =
        `Descontar ${fmtCurrency(tx.amountOut, tx.currencyOut)} pagados a ${tx.recipientInfo} (#${tx.id}).`;
      const accs = Store.state.accounts.filter((a) => filterByCurr(a, tx.currencyOut));
      sel.innerHTML = accs.length
        ? accs.map((a) => `<option value="${a.id}">${escapeHtml(a.name)} (${fmtCurrency(a.balance, a.currency)})</option>`).join('')
        : `<option value="">-- Sin cuentas en ${escapeHtml(tx.currencyOut)} --</option>`;
      if (accs.some((a) => a.id === tx.accountOutId)) sel.value = tx.accountOutId;
    }
    openModal('modal-settle');
  }

  function openClientModal(clientId = null) {
    const cli = clientId ? Store.getClient(clientId) : null;
    document.getElementById('modal-client-title').textContent = cli ? 'Editar cliente' : 'Nuevo cliente / destino';
    document.getElementById('cli-id').value = cli ? cli.id : '';
    document.getElementById('cli-name').value = cli ? cli.name : '';
    document.getElementById('cli-phone').value = cli ? String(cli.phone || '').replace(/\D/g, '').slice(0, 11) : '';
    document.getElementById('cli-recipient').value = cli ? cli.recipientName : '';
    document.getElementById('cli-bank').value = cli ? cli.bank : 'Banesco';
    document.getElementById('cli-method').value = cli ? cli.paymentMethod : 'Pago Móvil';
    document.getElementById('cli-doc').value = cli ? String(cli.docId || '').replace(/\D/g, '').slice(0, 9) : '';
    document.getElementById('cli-account').value = cli ? cli.accountDetail : '';
    syncClientAccountRules();
    openModal('modal-client');
  }

  // ---- Autenticación (Cualquier Usuario + Contraseña Predeterminada) ----
  function getActiveSession() {
    try {
      const raw = sessionStorage.getItem(AUTH_SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function setAuthenticatedUI(isAuthenticated) {
    const loginScreen = document.getElementById('login-screen');
    const appShell = document.getElementById('app-shell');
    const mobileNav = document.getElementById('mobile-bottom-nav');

    if (loginScreen) loginScreen.hidden = isAuthenticated;
    if (appShell) appShell.hidden = !isAuthenticated;
    if (mobileNav) mobileNav.hidden = !isAuthenticated;
  }

  function loginWithCredentials(username, password) {
    const cleanUser = String(username || '').trim().toUpperCase();
    const errorBox = document.getElementById('login-error');
    const errorText = document.getElementById('login-error-text');

    if (!cleanUser) {
      if (errorText) errorText.textContent = 'Por favor escribe un nombre de usuario.';
      if (errorBox) errorBox.hidden = false;
      document.getElementById('login-username')?.focus();
      return false;
    }

    if (password !== PREDETERMINED_PASSWORD) {
      if (errorText) errorText.textContent = 'Contraseña incorrecta. Intenta nuevamente.';
      if (errorBox) errorBox.hidden = false;
      const passInput = document.getElementById('login-password');
      if (passInput) {
        passInput.value = '';
        passInput.focus();
      }
      return false;
    }

    if (errorBox) errorBox.hidden = true;
    try {
      sessionStorage.setItem(AUTH_SESSION_KEY, JSON.stringify({ username: cleanUser }));
    } catch (_) {}

    Store.updateSettings({ operatorName: cleanUser });
    setAuthenticatedUI(true);
    navigateTo('inicio');
    showToast(`Bienvenido, ${cleanUser}`);
    maybeOpenTutorialOnFirstRun();
    return true;
  }

  // ---- Tutorial Interactivo Paso a Paso ----
  const TUTORIAL_SEEN_KEY = 'remesastorres_tutorial_seen_v1';
  let currentTutStep = 1;

  const TUTORIAL_STEPS = [
    {
      title: '1. Crea tus Cajas y Bancos reales',
      desc: 'Esta app no mueve dinero real por internet: es tu libro contable. Empieza agregando tus cuentas (Zelle, Binance USDT, Efectivo o bancos en Bolívares) con su saldo actual.',
      tryLabel: 'Ir a crear mi primera cuenta',
      visual: `
        <div class="bg-surface-dark text-on-surface-dark rounded-lg p-3.5 flex flex-col gap-2">
          <div class="flex items-center justify-between">
            <span class="font-label text-label-sm text-brand-orange-soft">Ejemplo de cuenta creada</span>
            <span class="font-mono text-[11px] bg-white/10 px-2 py-0.5 rounded-full">VES</span>
          </div>
          <div class="flex items-baseline justify-between">
            <span class="font-title text-body-md font-semibold">Banesco Venezuela</span>
            <span class="font-headline text-title-md tabular-nums">500.000,00 VES</span>
          </div>
          <span class="font-body text-[11px] text-on-surface-dark-muted">Tip: Al escribir montos, los miles con "." y ",00" se ponen solos.</span>
        </div>
      `,
      onTry: () => {
        navigateTo('cuentas', { subtab: 'saldos' });
        openModal('modal-account');
      }
    },
    {
      title: '2. Tasas en vivo y Simulador de margen',
      desc: 'En Inicio ves las tasas del día (BCV Oficial y Binance P2P) actualizadas automáticamente. Usa el Simulador de margen para cotizarle al cliente antes de cerrar la operación.',
      tryLabel: 'Probar el Simulador de margen',
      visual: `
        <div class="bg-light-surface border border-light-outline rounded-lg p-3.5 flex flex-col gap-2">
          <div class="flex justify-between text-body-sm">
            <span class="text-light-on-surface-muted">Cliente entrega</span>
            <span class="font-semibold text-light-on-surface tabular-nums">$100,00 USD</span>
          </div>
          <div class="flex justify-between text-body-sm">
            <span class="text-light-on-surface-muted">Transfieres en destino</span>
            <span class="font-semibold text-light-on-surface tabular-nums">94.897,00 VES</span>
          </div>
          <div class="flex justify-between pt-1.5 border-t border-light-outline text-body-sm">
            <span class="font-semibold text-light-on-surface">Tu ganancia neta</span>
            <span class="font-bold text-success tabular-nums">+$13,71 USD</span>
          </div>
        </div>
      `,
      onTry: () => {
        navigateTo('inicio');
        setTimeout(() => document.getElementById('calc-send')?.focus(), 200);
      }
    },
    {
      title: '3. Anota una remesa en 4 pasos (Asentar)',
      desc: 'Cuando cierres un envío, toca Asentar. Elige monto, cliente y cuentas: la app suma la entrada, resta la salida, calcula tu ganancia privada y genera un recibo limpio para WhatsApp.',
      tryLabel: 'Ir a Asentar una remesa',
      visual: `
        <div class="bg-light-surface border border-light-outline rounded-lg p-3.5 flex flex-col gap-2.5">
          <div class="grid grid-cols-4 gap-1.5 text-center">
            <div class="flex flex-col gap-1">
              <div class="h-1.5 rounded-full bg-brand-orange"></div>
              <span class="font-label text-[10px] text-light-on-surface-muted truncate">1. Monto</span>
            </div>
            <div class="flex flex-col gap-1">
              <div class="h-1.5 rounded-full bg-brand-orange"></div>
              <span class="font-label text-[10px] text-light-on-surface-muted truncate">2. Cliente</span>
            </div>
            <div class="flex flex-col gap-1">
              <div class="h-1.5 rounded-full bg-brand-orange"></div>
              <span class="font-label text-[10px] text-light-on-surface-muted truncate">3. Cuentas</span>
            </div>
            <div class="flex flex-col gap-1">
              <div class="h-1.5 rounded-full bg-brand-orange"></div>
              <span class="font-label text-[10px] text-light-on-surface-muted truncate">4. Ref.</span>
            </div>
          </div>
          <div class="flex items-center justify-between gap-2 pt-2 border-t border-light-outline">
            <span class="font-body text-body-sm text-light-on-surface truncate">Al guardar genera recibo</span>
            <span class="bg-success-bg text-success font-label text-[11px] px-2.5 py-0.5 rounded-full whitespace-nowrap shrink-0">WhatsApp / PDF</span>
          </div>
        </div>
      `,
      onTry: () => navigateTo('registrar', { resetForm: true, step: 1 })
    },
    {
      title: '4. Controla lo Fiado y lo Pendiente',
      desc: '¿El cliente te paga después? Desmarca "¿Ya recibiste este cobro?" en el Paso 3 y quedará en Por Cobrar. ¿Falta transferir los Bs? Desmarca "¿Ya enviaste el pago?" y quedará en Por Pagar.',
      tryLabel: 'Ver Cuentas Por Cobrar / Pagar',
      visual: `
        <div class="bg-light-surface border border-light-outline rounded-lg p-3.5 flex flex-col gap-2">
          <div class="flex items-center justify-between">
            <span class="font-body text-body-sm font-semibold text-light-on-surface">Cliente debe (Fiado)</span>
            <span class="bg-warning-bg text-warning font-label text-[11px] px-2.5 py-0.5 rounded-full">Por cobrar</span>
          </div>
          <div class="flex items-center justify-between">
            <span class="font-body text-body-sm font-semibold text-light-on-surface">Falta transferir en Bs</span>
            <span class="bg-info-bg text-info font-label text-[11px] px-2.5 py-0.5 rounded-full">Por pagar</span>
          </div>
          <span class="font-body text-[11px] text-light-on-surface-muted">Cuando se pague, tócala y marca "Registrar cobro" o "Marcar pagado".</span>
        </div>
      `,
      onTry: () => navigateTo('cuentas', { subtab: 'pendientes' })
    },
    {
      title: '5. Fondeos Binance P2P y Gastos',
      desc: 'Si vendes USDT en Binance para recargar Bolívares en tu banco, usa el botón "Fondear" para pasar saldo de una cuenta a otra sin alterar tus ganancias. Para gastos o ingresos usa "Ajuste/Gasto".',
      tryLabel: 'Ir a Cajas y Fondeos',
      visual: `
        <div class="bg-light-surface border border-light-outline rounded-lg p-3.5 flex items-center justify-between gap-2">
          <div class="flex flex-col min-w-0">
            <span class="font-label text-[11px] text-error truncate">Sale: Binance USDT</span>
            <span class="font-mono text-[12px] sm:text-body-sm font-semibold text-light-on-surface tabular-nums whitespace-nowrap">-$500,00 USDT</span>
          </div>
          <span class="material-symbols-outlined text-brand-orange-text text-[18px] shrink-0">arrow_forward</span>
          <div class="flex flex-col text-right min-w-0">
            <span class="font-label text-[11px] text-success truncate">Entra: Banco VES</span>
            <span class="font-mono text-[12px] sm:text-body-sm font-semibold text-light-on-surface tabular-nums whitespace-nowrap">+549.900,00 Bs</span>
          </div>
        </div>
      `,
      onTry: () => navigateTo('cuentas', { subtab: 'saldos' })
    },
    {
      title: '6. Arqueo del día y Copia de seguridad',
      desc: 'Al final del día entra a Arqueo (ícono de ajustes) para verificar que el saldo real de tus bancos coincida con la app, comparte tu Resumen del día por WhatsApp y guarda una copia de seguridad.',
      tryLabel: 'Ir a Tasas, Arqueo y Copia',
      visual: `
        <div class="bg-surface-dark text-on-surface-dark rounded-lg p-3.5 flex flex-col gap-1.5">
          <div class="flex items-center gap-2 text-brand-orange-soft">
            <span class="material-symbols-outlined text-[18px]">share</span>
            <span class="font-label text-label-sm">Enviar copia por WhatsApp / Drive</span>
          </div>
          <span class="font-body text-[11px] text-on-surface-dark-muted">Importante: tus cuentas se guardan en este navegador. Envía una copia semanal a tu WhatsApp para no perder nada si cambias de celular.</span>
        </div>
      `,
      onTry: () => navigateTo('cierre')
    }
  ];

  function renderTutorialStep() {
    const step = TUTORIAL_STEPS[currentTutStep - 1];
    if (!step) return;

    document.getElementById('tut-step-counter').textContent = `Paso ${currentTutStep} de ${TUTORIAL_STEPS.length}`;
    document.querySelectorAll('.tut-step-bar').forEach((bar, idx) => {
      bar.classList.toggle('bg-brand-orange', idx + 1 <= currentTutStep);
      bar.classList.toggle('bg-light-outline', idx + 1 > currentTutStep);
    });

    document.getElementById('tut-content').innerHTML = `
      <h3 class="font-headline text-headline-md text-light-on-surface">${escapeHtml(step.title)}</h3>
      <p class="font-body text-body-md text-light-on-surface-muted leading-relaxed">${escapeHtml(step.desc)}</p>
      ${step.visual}
    `;

    document.getElementById('btn-tut-try-label').textContent = step.tryLabel;
    document.getElementById('btn-tut-prev').hidden = currentTutStep === 1;
    document.getElementById('btn-tut-next-label').textContent =
      currentTutStep === TUTORIAL_STEPS.length ? 'Finalizar guía' : 'Siguiente';
  }

  function openTutorial(startStep = 1) {
    currentTutStep = Math.max(1, Math.min(TUTORIAL_STEPS.length, startStep));
    renderTutorialStep();
    openModal('modal-tutorial');
  }

  function closeTutorial() {
    try {
      localStorage.setItem(TUTORIAL_SEEN_KEY, '1');
    } catch (_) {}
    closeModal('modal-tutorial');
  }

  function maybeOpenTutorialOnFirstRun() {
    try {
      if (!localStorage.getItem(TUTORIAL_SEEN_KEY) && Store.state.accounts.length === 0) {
        setTimeout(() => openTutorial(1), 350);
      }
    } catch (_) {}
  }

  function logoutSession() {
    try {
      sessionStorage.removeItem(AUTH_SESSION_KEY);
    } catch (_) {}
    const passInput = document.getElementById('login-password');
    const errorBox = document.getElementById('login-error');
    if (passInput) passInput.value = '';
    if (errorBox) errorBox.hidden = true;
    setAuthenticatedUI(false);
    document.getElementById('login-username')?.focus();
  }

  // ---- Inicialización de Eventos ----
  function bindEvents() {
    Store.subscribe(() => renderAll());

    document.getElementById('btn-close-tutorial')?.addEventListener('click', closeTutorial);
    document.getElementById('btn-tut-prev')?.addEventListener('click', () => {
      if (currentTutStep > 1) {
        currentTutStep--;
        renderTutorialStep();
      }
    });
    document.getElementById('btn-tut-next')?.addEventListener('click', () => {
      if (currentTutStep < TUTORIAL_STEPS.length) {
        currentTutStep++;
        renderTutorialStep();
      } else {
        closeTutorial();
      }
    });
    document.getElementById('btn-tut-try')?.addEventListener('click', () => {
      const step = TUTORIAL_STEPS[currentTutStep - 1];
      closeTutorial();
      if (step && typeof step.onTry === 'function') {
        step.onTry();
      }
    });

    // Formulario de Login (permite escribir en minúsculas; al entrar se guarda y muestra en mayúsculas)
    document.getElementById('form-login')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const userVal = document.getElementById('login-username')?.value || '';
      const passVal = document.getElementById('login-password')?.value || '';
      loginWithCredentials(userVal, passVal);
    });

    // Mostrar / Ocultar Contraseña
    document.getElementById('btn-toggle-password')?.addEventListener('click', () => {
      const passInput = document.getElementById('login-password');
      const icon = document.getElementById('icon-toggle-password');
      if (!passInput || !icon) return;
      const isHidden = passInput.type === 'password';
      passInput.type = isHidden ? 'text' : 'password';
      icon.textContent = isHidden ? 'visibility_off' : 'visibility';
    });

    // Delegación global de clicks
    document.body.addEventListener('click', (e) => {
      const logoutBtn = e.target.closest('[data-action="logout"]');
      if (logoutBtn) {
        logoutSession();
        return;
      }

      const themeBtn = e.target.closest('[data-action="toggle-theme"]');
      if (themeBtn) {
        const isCurrentlyDark = document.documentElement.classList.contains('dark');
        applyTheme(!isCurrentlyDark);
        return;
      }

      const tutorialBtn = e.target.closest('[data-action="open-tutorial"]');
      if (tutorialBtn) {
        openTutorial(1);
        return;
      }

      const focusRateBtn = e.target.closest('[data-action="focus-quick-rate"]');
      if (focusRateBtn) {
        const rateInput = document.getElementById('quick-rate-sell');
        if (rateInput) {
          rateInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
          setTimeout(() => {
            rateInput.focus();
            rateInput.select();
          }, 220);
        }
        return;
      }

      const tutStepBtn = e.target.closest('[data-tut-step]');
      if (tutStepBtn) {
        currentTutStep = parseInt(tutStepBtn.dataset.tutStep, 10) || 1;
        renderTutorialStep();
        return;
      }

      const syncRatesBtn = e.target.closest('[data-action="sync-rates"]');
      if (syncRatesBtn) {
        refreshRatesFromApi({ showNotice: true });
        return;
      }

      const navBtn = e.target.closest('[data-nav]');
      if (navBtn) {
        const targetView = navBtn.dataset.nav;
        const subtab = navBtn.dataset.cuentasTab;
        navigateTo(targetView, {
          subtab,
          resetForm: targetView === 'registrar' && UIState.currentView !== 'registrar'
        });
        return;
      }

      const periodBtn = e.target.closest('[data-period]');
      if (periodBtn) {
        UIState.period = periodBtn.dataset.period;
        renderAll();
        return;
      }

      const openTxBtn = e.target.closest('[data-open-tx]');
      if (openTxBtn) {
        navigateTo('detalle', { txId: openTxBtn.dataset.openTx });
        return;
      }

      const pickClientBtn = e.target.closest('[data-pick-client]');
      if (pickClientBtn) {
        const cli = Store.getClient(pickClientBtn.dataset.pickClient);
        if (cli) {
          UIState.selectedClientId = cli.id;
          document.getElementById('reg-client-name').value = cli.name;
          document.getElementById('reg-recipient-info').value =
            `${cli.recipientName} · ${cli.bank} ${cli.paymentMethod} (${cli.accountDetail})`;
          renderRegisterClientsList();
          syncRegSaveClientToggle();
          updateRegisterCalculation();
        }
        return;
      }

      const regStepBtn = e.target.closest('[data-reg-step]');
      if (regStepBtn) {
        setRegisterStep(parseInt(regStepBtn.dataset.regStep, 10));
        return;
      }

      const subtabBtn = e.target.closest('[data-subtab]');
      if (subtabBtn) {
        setCuentasSubtab(subtabBtn.dataset.subtab);
        return;
      }

      const accHistBtn = e.target.closest('[data-account-history]');
      if (accHistBtn) {
        openAccountHistoryModal(accHistBtn.dataset.accountHistory);
        return;
      }

      const accHistFilterBtn = e.target.closest('[data-acc-hist-filter]');
      if (accHistFilterBtn) {
        UIState.activeHistoryFilter = accHistFilterBtn.dataset.accHistFilter;
        renderAccountHistoryModal();
        return;
      }

      const openTxFromAccBtn = e.target.closest('[data-open-tx-from-acc]');
      if (openTxFromAccBtn) {
        closeModal('modal-account-history');
        navigateTo('detalle', { txId: openTxFromAccBtn.dataset.openTxFromAcc });
        return;
      }

      const adjustAccBtn = e.target.closest('[data-adjust-acc]');
      if (adjustAccBtn) {
        openAdjustModal(adjustAccBtn.dataset.adjustAcc);
        return;
      }

      const openNewAccBtn = e.target.closest('[data-open-new-acc]');
      if (openNewAccBtn) {
        const curr = openNewAccBtn.dataset.openNewAcc;
        const currSel = document.getElementById('acc-currency');
        if (currSel && curr) currSel.value = curr;
        openModal('modal-account');
        return;
      }

      const deleteAccBtn = e.target.closest('[data-delete-acc]');
      if (deleteAccBtn) {
        const acc = Store.getAccount(deleteAccBtn.dataset.deleteAcc);
        if (acc && confirm(`¿Eliminar la cuenta "${acc.name}"?`)) {
          Store.deleteAccount(acc.id);
          if (UIState.activeHistoryAccId === acc.id) {
            UIState.activeHistoryAccId = null;
            closeModal('modal-account-history');
          }
          syncRegisterAccountOptions();
          showToast(`Cuenta ${acc.name} eliminada.`);
        }
        return;
      }

      const deleteCliBtn = e.target.closest('[data-delete-client]');
      if (deleteCliBtn) {
        const cli = Store.getClient(deleteCliBtn.dataset.deleteClient);
        if (cli && confirm(`¿Eliminar al cliente "${cli.name}" del directorio?`)) {
          Store.deleteClient(cli.id);
          renderRegisterClientsList();
          showToast(`Cliente ${cli.name} eliminado.`);
        }
        return;
      }

      const settleBtn = e.target.closest('[data-settle-tx]');
      if (settleBtn) {
        openSettleModal(settleBtn.dataset.settleTx, settleBtn.dataset.settleMode);
        return;
      }

      const voidBtn = e.target.closest('[data-void-tx]');
      if (voidBtn) {
        if (confirm('¿Seguro que deseas anular este asiento? Se revertirán automáticamente los saldos en las cuentas afectadas.')) {
          Store.voidTransaction(voidBtn.dataset.voidTx);
          showToast('Asiento anulado y saldos revertidos.');
        }
        return;
      }

      const txFilterBtn = e.target.closest('[data-tx-filter]');
      if (txFilterBtn) {
        UIState.historyFilter = txFilterBtn.dataset.txFilter;
        renderHistoryView();
        return;
      }

      const editCliBtn = e.target.closest('[data-edit-client]');
      if (editCliBtn) {
        openClientModal(editCliBtn.dataset.editClient);
        return;
      }

      const startCliTxBtn = e.target.closest('[data-start-client-tx]');
      if (startCliTxBtn) {
        navigateTo('registrar', {
          resetForm: true,
          prefill: { clientId: startCliTxBtn.dataset.startClientTx },
          step: 1
        });
        return;
      }

      const auditTabBtn = e.target.closest('[data-audit-tab]');
      if (auditTabBtn) {
        setAuditStep(parseInt(auditTabBtn.dataset.auditTab, 10));
        return;
      }

      const closeModalBtn = e.target.closest('[data-close-modal]');
      if (closeModalBtn) {
        closeModal(closeModalBtn.dataset.closeModal);
      }
    });

    // Simulador de Dashboard y Tasas Editables del Día en Inicio
    const quickSellEl = document.getElementById('quick-rate-sell');
    const quickCostEl = document.getElementById('quick-rate-cost');
    const onQuickRateInput = () => {
      const sVal = parseMoney(quickSellEl?.value || 0);
      const cVal = parseMoney(quickCostEl?.value || 0);
      updateQuickRatesGap(sVal, cVal);
      const calcDir = document.getElementById('calc-direction')?.value || 'USD_TO_VES';
      if (calcDir === 'USD_TO_VES' && sVal > 0 && cVal > 0) {
        setMoneyInput(document.getElementById('calc-sell-rate'), sVal);
        setMoneyInput(document.getElementById('calc-cost-rate'), cVal);
        updateDashboardCalculator();
      }
    };
    const commitQuickRates = () => {
      const sVal = parseMoney(quickSellEl?.value || 0);
      const cVal = parseMoney(quickCostEl?.value || 0);
      if (sVal <= 0 || cVal <= 0) {
        if (sVal <= 0) setMoneyInput(quickSellEl, Store.state.settings.sellRate);
        if (cVal <= 0) setMoneyInput(quickCostEl, Store.state.settings.costRate);
        showToast('Las tasas deben ser mayores a cero.');
        return;
      }
      const prevSell = Number(Store.state.settings.sellRate) || 0;
      const prevCost = Number(Store.state.settings.costRate) || 0;
      if (sVal === prevSell && cVal === prevCost && Store.state.settings.autoRateMode === 'manual') return;

      Store.updateSettings({
        autoRateMode: 'manual',
        sellRate: sVal,
        costRate: cVal
      });
      const calcDir = document.getElementById('calc-direction')?.value || 'USD_TO_VES';
      const calcMeta = getPairMeta(calcDir);
      setMoneyInput(document.getElementById('calc-sell-rate'), calcMeta.defaultSell);
      setMoneyInput(document.getElementById('calc-cost-rate'), calcMeta.defaultCost);
      updateDashboardCalculator();
      if (UIState.currentView === 'cierre') populateSettingsForm();
      showToast(`Tasas fijadas: Remesas Torres ${fmtNum(sVal)} · Binance P2P ${fmtNum(cVal)} Bs`);
    };

    [quickSellEl, quickCostEl].forEach((el) => {
      el?.addEventListener('input', onQuickRateInput);
      el?.addEventListener('blur', commitQuickRates);
      el?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          el.blur();
        }
      });
    });

    document.getElementById('btn-rates-use-live')?.addEventListener('click', () => {
      Store.updateSettings({ autoRateMode: 'bcv_paralelo' });
      const calcDir = document.getElementById('calc-direction')?.value || 'USD_TO_VES';
      const calcMeta = getPairMeta(calcDir);
      setMoneyInput(document.getElementById('calc-sell-rate'), calcMeta.defaultSell);
      setMoneyInput(document.getElementById('calc-cost-rate'), calcMeta.defaultCost);
      updateDashboardCalculator();
      if (UIState.currentView === 'cierre') populateSettingsForm();
      refreshRatesFromApi({ showNotice: true });
    });

    bindCurrencyPairSelectors('calc', syncDashboardCalculatorUI);
    ['calc-send', 'calc-sell-rate', 'calc-cost-rate'].forEach((id) => {
      document.getElementById(id)?.addEventListener('input', updateDashboardCalculator);
    });

    document.getElementById('btn-calc-to-form')?.addEventListener('click', () => {
      const direction = document.getElementById('calc-direction')?.value || 'USD_TO_VES';
      const meta = getPairMeta(direction);
      const amountIn = parseMoney(document.getElementById('calc-send').value);
      const sellRate = parseMoney(document.getElementById('calc-sell-rate').value) || meta.defaultSell;
      const costRate = parseMoney(document.getElementById('calc-cost-rate').value) || meta.defaultCost;
      if (amountIn <= 0) {
        showToast('Ingresa un monto en el simulador antes de asentar.');
        document.getElementById('calc-send')?.focus();
        return;
      }
      if (sellRate <= 0 || costRate <= 0) {
        showToast('Completa la tasa al cliente y de costo antes de asentar.');
        return;
      }
      navigateTo('registrar', {
        resetForm: true,
        prefill: { direction, amountIn, sellRate, costRate },
        step: 2
      });
    });

    // Accesos rápidos Fondeo / Ajuste
    document.getElementById('btn-quick-exchange')?.addEventListener('click', openExchangeModal);
    document.getElementById('btn-open-exchange-modal')?.addEventListener('click', openExchangeModal);
    document.getElementById('btn-quick-expense')?.addEventListener('click', () => openAdjustModal());
    document.getElementById('btn-open-account-modal')?.addEventListener('click', () => openModal('modal-account'));
    document.getElementById('btn-open-client-modal')?.addEventListener('click', () => openClientModal(null));
    document.getElementById('btn-reg-new-client')?.addEventListener('click', () => openClientModal(null));

    // Flujo de registro de remesa
    bindCurrencyPairSelectors('reg', (dir) => {
      const meta = getPairMeta(dir);
      setMoneyInput(document.getElementById('reg-sell-rate'), meta.defaultSell);
      setMoneyInput(document.getElementById('reg-cost-rate'), meta.defaultCost);
      syncRegisterAccountOptions();
      updateRegisterCalculation();
    });
    ['reg-amount-in', 'reg-sell-rate', 'reg-cost-rate', 'reg-fee-usd', 'reg-client-name', 'reg-account-in', 'reg-account-out', 'reg-collected', 'reg-paid-out'].forEach((id) => {
      document.getElementById(id)?.addEventListener('input', updateRegisterCalculation);
      document.getElementById(id)?.addEventListener('change', updateRegisterCalculation);
    });
    document.getElementById('reg-client-name')?.addEventListener('input', () => {
      const cli = UIState.selectedClientId ? Store.getClient(UIState.selectedClientId) : null;
      if (cli && document.getElementById('reg-client-name').value.trim() !== cli.name) {
        UIState.selectedClientId = null;
      }
      syncRegSaveClientToggle();
    });
    document.getElementById('reg-client-search')?.addEventListener('input', renderRegisterClientsList);

    document.getElementById('btn-reg-prev')?.addEventListener('click', () => setRegisterStep(UIState.regStep - 1));
    document.getElementById('btn-reg-next')?.addEventListener('click', () => setRegisterStep(UIState.regStep + 1));

    document.getElementById('form-remittance')?.addEventListener('submit', (e) => {
      e.preventDefault();
      if (UIState.regStep < 4) {
        setRegisterStep(UIState.regStep + 1);
        return;
      }
      if (!validateRegisterUpTo(4)) {
        return;
      }
      try {
        let clientIdToUse = UIState.selectedClientId;
        let savedNewClient = false;
        const clientNameVal = document.getElementById('reg-client-name').value.trim();
        const recipientInfoVal = document.getElementById('reg-recipient-info').value.trim();
        const wantSaveClient = document.getElementById('reg-save-client')?.checked;

        if (!clientIdToUse && wantSaveClient && clientNameVal) {
          const existingByName = Store.state.clients.find((c) => c.name.trim().toLowerCase() === clientNameVal.toLowerCase());
          if (existingByName) {
            clientIdToUse = existingByName.id;
          } else {
            const parts = recipientInfoVal.split('·').map((s) => s.trim()).filter(Boolean);
            const recName = parts.length > 1 ? parts[0] : (recipientInfoVal || clientNameVal);
            const recDetail = parts.length > 1 ? parts.slice(1).join(' · ') : recipientInfoVal;
            const lowerInfo = recipientInfoVal.toLowerCase();
            const bankOpts = Array.from(document.querySelectorAll('#cli-bank option')).map((o) => o.value);
            const methodOpts = Array.from(document.querySelectorAll('#cli-method option')).map((o) => o.value);
            const matchedBank = bankOpts.find((b) => lowerInfo.includes(b.toLowerCase())) || 'Zelle / Otro';
            const matchedMethod = methodOpts.find((m) => lowerInfo.includes(m.toLowerCase())) || 'Zelle / USDT';
            let cleanDetail = recDetail;
            if (matchedBank !== 'Zelle / Otro') {
              cleanDetail = cleanDetail.replace(new RegExp(matchedBank.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig'), '');
            }
            if (matchedMethod !== 'Zelle / USDT') {
              cleanDetail = cleanDetail.replace(new RegExp(matchedMethod.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig'), '');
            }
            cleanDetail = cleanDetail.replace(/^[\s·,\-()]+|[\s·,\-()]+$/g, '').trim() || recDetail;
            const createdCli = Store.addOrUpdateClient({
              name: clientNameVal,
              recipientName: recName,
              bank: matchedBank,
              paymentMethod: matchedMethod,
              accountDetail: cleanDetail
            });
            clientIdToUse = createdCli.id;
            UIState.selectedClientId = createdCli.id;
            savedNewClient = true;
          }
          const saveChk = document.getElementById('reg-save-client');
          if (saveChk) saveChk.checked = false;
          syncRegSaveClientToggle();
        }

        const tx = Store.recordRemittance({
          direction: document.getElementById('reg-direction').value,
          clientId: clientIdToUse,
          clientName: clientNameVal,
          recipientInfo: recipientInfoVal,
          amountIn: parseMoney(document.getElementById('reg-amount-in').value),
          feeUsd: parseMoney(document.getElementById('reg-fee-usd').value),
          sellRate: parseMoney(document.getElementById('reg-sell-rate').value),
          costRate: parseMoney(document.getElementById('reg-cost-rate').value),
          accountInId: document.getElementById('reg-account-in').value,
          collected: document.getElementById('reg-collected').checked,
          refIn: document.getElementById('reg-ref-in').value,
          accountOutId: document.getElementById('reg-account-out').value,
          paidOut: document.getElementById('reg-paid-out').checked,
          refOut: document.getElementById('reg-ref-out').value,
          notes: document.getElementById('reg-notes').value
        });
        showToast(savedNewClient
          ? `Asiento #${tx.id} guardado y cliente "${clientNameVal}" añadido al directorio.`
          : `Asiento #${tx.id} guardado y saldos actualizados.`);
        UIState.previousView = 'inicio';
        navigateTo('detalle', { txId: tx.id });
      } catch (err) {
        showToast(err.message);
      }
    });

    // Botón volver desde detalle
    document.getElementById('btn-detail-back')?.addEventListener('click', () => {
      navigateTo(UIState.previousView || 'inicio');
    });

    // Buscadores Libro y Clientes
    document.getElementById('history-search')?.addEventListener('input', (e) => {
      UIState.historyQuery = e.target.value;
      renderHistoryView();
    });
    document.getElementById('clients-search')?.addEventListener('input', (e) => {
      UIState.clientsQuery = e.target.value;
      renderClientsDirectory();
    });

    document.getElementById('cli-method')?.addEventListener('change', syncClientAccountRules);

    // Modal Cliente Submit
    document.getElementById('form-client')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const phoneVal = document.getElementById('cli-phone').value.trim();
      const docVal = document.getElementById('cli-doc').value.trim();
      const methodVal = document.getElementById('cli-method').value;
      const accountVal = document.getElementById('cli-account').value.trim();

      if (phoneVal && phoneVal.length !== 11) {
        showToast('El teléfono debe tener exactamente 11 dígitos.');
        document.getElementById('cli-phone')?.focus();
        return;
      }
      if (docVal && docVal.length < 6) {
        showToast('La cédula debe tener entre 6 y 9 dígitos.');
        document.getElementById('cli-doc')?.focus();
        return;
      }
      if (methodVal === 'Pago Móvil' && accountVal.length !== 11) {
        showToast('El teléfono de Pago Móvil debe tener 11 dígitos.');
        document.getElementById('cli-account')?.focus();
        return;
      }
      if (methodVal === 'Yape / Plin' && accountVal.length !== 9) {
        showToast('El celular de Yape/Plin debe tener 9 dígitos.');
        document.getElementById('cli-account')?.focus();
        return;
      }
      if (methodVal === 'Bizum' && accountVal.length !== 9) {
        showToast('El móvil de Bizum debe tener 9 dígitos.');
        document.getElementById('cli-account')?.focus();
        return;
      }
      if (methodVal === 'Nequi / Daviplata' && accountVal.length !== 10) {
        showToast('El celular de Nequi/Daviplata debe tener 10 dígitos.');
        document.getElementById('cli-account')?.focus();
        return;
      }
      if (methodVal === 'SINPE Móvil (CR)' && accountVal.length !== 8) {
        showToast('El número SINPE Móvil debe tener 8 dígitos.');
        document.getElementById('cli-account')?.focus();
        return;
      }
      if (methodVal === 'CuentaRUT (Chile)' && accountVal.length < 7) {
        showToast('La CuentaRUT / RUT debe tener entre 7 y 10 dígitos.');
        document.getElementById('cli-account')?.focus();
        return;
      }
      if (methodVal === 'Transferencia' && accountVal.length < 13) {
        showToast('El número de cuenta debe tener entre 13 y 20 dígitos.');
        document.getElementById('cli-account')?.focus();
        return;
      }

      const saved = Store.addOrUpdateClient({
        id: document.getElementById('cli-id').value || null,
        name: document.getElementById('cli-name').value,
        phone: phoneVal,
        recipientName: document.getElementById('cli-recipient').value,
        bank: document.getElementById('cli-bank').value,
        paymentMethod: methodVal,
        docId: docVal,
        accountDetail: accountVal
      });
      closeModal('modal-client');
      showToast(`Cliente ${saved.name} guardado.`);

      if (UIState.currentView === 'registrar') {
        UIState.selectedClientId = saved.id;
        document.getElementById('reg-client-name').value = saved.name;
        document.getElementById('reg-recipient-info').value =
          `${saved.recipientName} · ${saved.bank} ${saved.paymentMethod} (${saved.accountDetail})`;
        renderRegisterClientsList();
        syncRegSaveClientToggle();
      }
    });

    // Modal Nueva Cuenta Submit
    document.getElementById('form-account')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const accName = document.getElementById('acc-name').value.trim();
      if (!accName) {
        showToast('Escribe el nombre de la cuenta.');
        document.getElementById('acc-name')?.focus();
        return;
      }
      const acc = Store.addAccount({
        name: accName,
        currency: document.getElementById('acc-currency').value,
        balance: parseMoney(document.getElementById('acc-balance').value),
        holder: document.getElementById('acc-holder').value,
        type: 'Cuenta registrada'
      });
      closeModal('modal-account');
      e.target.reset();
      setMoneyInput(document.getElementById('acc-balance'), 0);
      syncRegisterAccountOptions();
      const inSel = document.getElementById('reg-account-in');
      const outSel = document.getElementById('reg-account-out');
      if (inSel && [...inSel.options].some((o) => o.value === acc.id)) inSel.value = acc.id;
      if (outSel && [...outSel.options].some((o) => o.value === acc.id)) outSel.value = acc.id;
      updateRegisterCalculation();
      showToast(`Cuenta ${acc.name} (${acc.currency}) creada.`);
    });

    // Modal Fondeo / Cambio Tasa Implícita + Submit
    const calcImpliedExchange = () => {
      const outVal = parseMoney(document.getElementById('ex-amount-out').value);
      const inVal = parseMoney(document.getElementById('ex-amount-in').value);
      const accOut = Store.getAccount(document.getElementById('ex-account-out').value);
      const accIn = Store.getAccount(document.getElementById('ex-account-in').value);
      const el = document.getElementById('ex-implied-rate');
      if (outVal > 0 && inVal > 0 && accOut && accIn) {
        if (accOut.currency !== accIn.currency) {
          const spec = Store.getPairSpec(accOut.currency, accIn.currency);
          const rate = spec.mode === 'mul' ? (inVal / outVal) : (outVal / inVal);
          el.textContent = `Tasa: ${fmtNum(rate)} ${spec.unit}`;
        } else {
          el.textContent = 'Traspaso misma divisa';
        }
      } else {
        el.textContent = 'Tasa: --';
      }
    };
    ['ex-amount-out', 'ex-amount-in', 'ex-account-out', 'ex-account-in'].forEach((id) => {
      document.getElementById(id)?.addEventListener('input', calcImpliedExchange);
      document.getElementById(id)?.addEventListener('change', calcImpliedExchange);
    });

    document.getElementById('form-exchange')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const outId = document.getElementById('ex-account-out').value;
      const inId = document.getElementById('ex-account-in').value;
      const outVal = parseMoney(document.getElementById('ex-amount-out').value);
      const inVal = parseMoney(document.getElementById('ex-amount-in').value);
      if (outId === inId) {
        showToast('La cuenta de origen y destino deben ser distintas.');
        return;
      }
      if (outVal <= 0 || inVal <= 0) {
        showToast('Ingresa montos mayores a cero en ambas cuentas.');
        return;
      }
      try {
        Store.recordExchange({
          accountOutId: outId,
          amountOut: outVal,
          accountInId: inId,
          amountIn: inVal,
          reference: document.getElementById('ex-ref').value
        });
        closeModal('modal-exchange');
        showToast('Fondeo registrado y saldos actualizados.');
      } catch (err) {
        showToast(err.message);
      }
    });

    // Modal Ajuste / Gasto Submit + botón rápido desde Historial de Cuenta
    document.getElementById('adj-mode')?.addEventListener('change', (e) => {
      syncAdjustModeCheckbox(e.target.value);
    });

    document.getElementById('btn-acc-hist-add-expense')?.addEventListener('click', () => {
      openAdjustModal(UIState.activeHistoryAccId, 'gasto_personal');
    });

    document.getElementById('form-adjust')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const acc = Store.getAccount(document.getElementById('adj-account').value);
      if (!acc) return;
      const mode = document.getElementById('adj-mode').value;
      const amt = parseMoney(document.getElementById('adj-amount').value);
      const reason = document.getElementById('adj-reason').value.trim();
      if (mode !== 'fijar' && amt <= 0) {
        showToast('Ingresa un monto mayor a cero.');
        document.getElementById('adj-amount')?.focus();
        return;
      }
      if (!reason) {
        showToast('Escribe el motivo o detalle del movimiento.');
        document.getElementById('adj-reason')?.focus();
        return;
      }
      let newBalance = acc.balance;
      let category = 'ajuste';
      if (mode === 'gasto_personal') {
        newBalance = acc.balance - Math.abs(amt);
        category = 'gasto_personal';
      } else if (mode === 'gasto') {
        newBalance = acc.balance - Math.abs(amt);
        category = 'gasto_operativo';
      } else if (mode === 'ingreso') {
        newBalance = acc.balance + Math.abs(amt);
        category = 'ingreso';
      } else {
        newBalance = amt;
        category = 'ajuste';
      }

      const tx = Store.adjustAccountBalance({
        accountId: acc.id,
        newBalance,
        reason,
        isOperationalExpense: document.getElementById('adj-is-profit').checked,
        category
      });
      closeModal('modal-adjust');
      if (tx) {
        showToast(mode === 'gasto_personal'
          ? `Gasto personal anotado en ${acc.name}.`
          : `Saldo de ${acc.name} actualizado.`);
      } else {
        showToast('El saldo indicado ya coincide con el saldo actual.');
      }
    });

    // Modal Liquidar Cobro o Pago Pendiente
    document.getElementById('form-settle')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const txId = document.getElementById('settle-tx-id').value;
      const mode = document.getElementById('settle-type').value;
      const accId = document.getElementById('settle-account').value;
      const ref = document.getElementById('settle-ref').value.trim();
      if (!accId) {
        showToast('Primero crea una cuenta en la moneda de esta operación.');
        return;
      }
      if (!ref) {
        showToast('Ingresa el número de referencia del pago.');
        document.getElementById('settle-ref')?.focus();
        return;
      }

      try {
        if (mode === 'collect') {
          Store.settleCollection(txId, accId, ref);
          showToast('Cobro confirmado y sumado a tu cuenta.');
        } else {
          Store.settlePayout(txId, accId, ref);
          showToast('Pago confirmado y descontado de tu cuenta.');
        }
        closeModal('modal-settle');
      } catch (err) {
        showToast(err.message);
      }
    });

    // Configuración de Tasas y Negocio
    document.getElementById('set-auto-rate-mode')?.addEventListener('change', (e) => {
      const mode = e.target.value;
      toggleSettingsRateInputsByMode(mode);
      const mr = Store.state.marketRates || {};
      const bcv = Number(mr.oficial) || 0;
      const binance = Number(mr.binance) || Number(mr.paralelo) || 0;
      const pct = parseFloat(document.getElementById('set-auto-spread')?.value) || 5;

      if (mode === 'bcv_paralelo') {
        if (bcv > 0) setMoneyInput(document.getElementById('set-sell-rate'), bcv);
        if (binance > 0) setMoneyInput(document.getElementById('set-cost-rate'), binance);
      } else if (mode === 'paralelo_spread' && binance > 0) {
        setMoneyInput(document.getElementById('set-cost-rate'), binance);
        setMoneyInput(document.getElementById('set-sell-rate'), binance * (1 - pct / 100));
      }
    });

    document.getElementById('set-auto-spread')?.addEventListener('input', (e) => {
      const mr = Store.state.marketRates || {};
      const binance = Number(mr.binance) || Number(mr.paralelo) || 0;
      const pct = Math.max(0, Math.min(80, parseFloat(e.target.value) || 0));
      if (binance > 0 && document.getElementById('set-auto-rate-mode')?.value === 'paralelo_spread') {
        setMoneyInput(document.getElementById('set-cost-rate'), binance);
        setMoneyInput(document.getElementById('set-sell-rate'), binance * (1 - pct / 100));
      }
    });

    document.getElementById('form-settings')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const autoRateMode = document.getElementById('set-auto-rate-mode')?.value || 'bcv_paralelo';
      const autoSpreadPct = parseFloat(document.getElementById('set-auto-spread')?.value) || 5;
      const sellRate = parseMoney(document.getElementById('set-sell-rate').value) || 55.4;
      const costRate = parseMoney(document.getElementById('set-cost-rate').value) || 58.2;
      const defaultFeeUsd = parseMoney(document.getElementById('set-default-fee').value);
      const dailyGoalUsd = parseMoney(document.getElementById('set-daily-goal').value) || 150;

      Store.updateSettings({
        autoRateMode,
        autoSpreadPct,
        sellRate,
        costRate,
        defaultFeeUsd,
        dailyGoalUsd,
        businessName: document.getElementById('set-biz-name').value.trim() || 'REMESAS TORRES',
        operatorName: (document.getElementById('set-op-name').value.trim() || 'OPERADOR').toUpperCase()
      });

      const activeSell = Number(Store.state.settings.sellRate);
      const activeCost = Number(Store.state.settings.costRate);
      setMoneyInput(document.getElementById('calc-sell-rate'), activeSell);
      setMoneyInput(document.getElementById('calc-cost-rate'), activeCost);
      populateSettingsForm();
      updateDashboardCalculator();
      showToast('Tasas del día y configuración actualizadas.');
    });

    // Arqueo de Caja (3 pasos)
    document.getElementById('view-cierre')?.addEventListener('input', (e) => {
      const inp = e.target.closest('[data-audit-acc]');
      if (!inp) return;
      const accId = inp.dataset.auditAcc;
      const acc = Store.getAccount(accId);
      if (!acc) return;
      const realVal = parseMoney(inp.value);
      UIState.auditRealBalances[accId] = realVal;

      const diff = Math.round((realVal - acc.balance) * 100) / 100;
      const diffEl = document.getElementById(`audit-diff-${accId}`);
      if (diffEl) {
        diffEl.textContent = diff === 0
          ? 'Cuadrado exacto'
          : diff > 0
            ? `Sobrante: +${fmtCurrency(diff, acc.currency)}`
            : `Faltante: ${fmtCurrency(diff, acc.currency)}`;
        diffEl.className = `font-label text-label-sm tabular-nums ${diff === 0 ? 'text-success' : diff > 0 ? 'text-info' : 'text-error'}`;
      }
    });

    document.getElementById('btn-audit-prev')?.addEventListener('click', () => setAuditStep(UIState.auditStep - 1));
    document.getElementById('btn-audit-next')?.addEventListener('click', () => setAuditStep(UIState.auditStep + 1));
    document.getElementById('btn-audit-apply')?.addEventListener('click', () => {
      let adjustedCount = 0;
      Store.state.accounts.forEach((acc) => {
        const realVal = Number(UIState.auditRealBalances[acc.id] ?? acc.balance);
        const diff = Math.round((realVal - acc.balance) * 100) / 100;
        if (diff !== 0) {
          Store.adjustAccountBalance({
            accountId: acc.id,
            newBalance: realVal,
            reason: 'Ajuste automático por arqueo de cierre de caja',
            isOperationalExpense: true,
            category: 'ajuste'
          });
          adjustedCount++;
        }
      });

      const metrics = Store.getMetrics('today');
      Store.saveDailyClosure({
        opsCount: metrics.periodOpsCount,
        profitUsd: metrics.periodProfitUsd,
        adjustedAccounts: adjustedCount
      });

      initAuditBalances();
      setAuditStep(1);
      showToast(adjustedCount > 0
        ? `Arqueo aplicado: ${adjustedCount} cuentas cuadradas al saldo real.`
        : 'Acta de cierre diario guardada sin descuadres.');
    });

    // Copia de seguridad (Guardar / Compartir / Restaurar / Resumen del día / Borrado protegido)
    const buildBackupFilename = () => `Copia-Remesas-Torres-${new Date().toISOString().slice(0, 10)}.remesas`;

    const downloadBackupFile = () => {
      const dataStr = JSON.stringify(Store.state, null, 2);
      const blob = new Blob([dataStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = buildBackupFilename();
      a.click();
      URL.revokeObjectURL(url);
      showToast('Copia de seguridad guardada en tus descargas.');
    };

    document.getElementById('btn-backup-json')?.addEventListener('click', downloadBackupFile);

    document.getElementById('btn-share-backup')?.addEventListener('click', async () => {
      const dataStr = JSON.stringify(Store.state, null, 2);
      const fileName = buildBackupFilename();
      const file = new File([dataStr], fileName, { type: 'application/json' });

      if (navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
        try {
          await navigator.share({
            title: 'Copia de seguridad — REMESAS TORRES',
            text: `Copia de mis cuentas y clientes (${new Date().toLocaleDateString('es-VE')})`,
            files: [file]
          });
          showToast('Copia compartida correctamente.');
          return;
        } catch (err) {
          if (err && err.name === 'AbortError') return;
        }
      }
      downloadBackupFile();
    });

    document.getElementById('btn-share-daily-summary')?.addEventListener('click', async () => {
      const metrics = Store.getMetrics('today');
      const { settings, accounts } = Store.state;
      const lines = [
        `*${String(settings.businessName || 'REMESAS TORRES').toUpperCase()} — RESUMEN DEL DÍA*`,
        `Fecha: ${new Date().toLocaleDateString('es-VE')}`,
        `Operador: ${String(settings.operatorName || 'OPERADOR').toUpperCase()}`,
        `--------------------------`,
        `Operaciones hoy: ${metrics.periodOpsCount}`,
        `Volumen operado: $${fmtNum(metrics.periodVolumeUsd)} USD`,
        `Ganancia estimada: ${fmtSignedUsd(metrics.periodProfitUsd)}`,
        ...Object.entries(metrics.receivablesByCurrency || {}).filter(([, v]) => v > 0).map(([c, v]) => `Por cobrar (${c}): ${fmtCurrency(v, c)}`),
        ...Object.entries(metrics.payablesByCurrency || {}).filter(([, v]) => v > 0).map(([c, v]) => `Por pagar (${c}): ${fmtCurrency(v, c)}`),
        `--------------------------`,
        `Saldos en cuentas:`
      ];
      accounts.forEach((a) => {
        lines.push(`• ${a.name}: ${fmtCurrency(a.balance, a.currency)}`);
      });
      const summaryText = lines.join('\n');

      if (navigator.share) {
        try {
          await navigator.share({
            title: 'Resumen del día — REMESAS TORRES',
            text: summaryText
          });
          return;
        } catch (err) {
          if (err && err.name === 'AbortError') return;
        }
      }
      navigator.clipboard.writeText(summaryText).then(() => {
        showToast('Resumen del día copiado para pegar en WhatsApp.');
      });
    });

    document.getElementById('input-restore-json')?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(reader.result);
          Store.importBackup(parsed);
          showToast('Tus cuentas y datos fueron restaurados.');
        } catch (err) {
          alert('El archivo seleccionado no es una copia válida de Remesas Torres.');
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    });

    document.getElementById('btn-reset-demo')?.addEventListener('click', () => {
      const passCheck = prompt('Para borrar todas tus cuentas, clientes y movimientos, ingresa tu contraseña de acceso:');
      if (passCheck === null) return;
      if (passCheck !== PREDETERMINED_PASSWORD) {
        showToast('Contraseña incorrecta. No se borró ningún dato.');
        return;
      }
      Store.clearAllData();
      syncRegisterAccountOptions();
      updateDashboardCalculator();
      showToast('Todos los registros fueron borrados.');
    });
  }

  // ---- Arranque ----
  document.addEventListener('DOMContentLoaded', () => {
    initTheme();
    setupMoneyInputs();
    setupDigitsOnlyInputs();
    document.getElementById('login-biz-title').innerHTML = formatBrandHtml(Store.state.settings.businessName);
    setMoneyInput(document.getElementById('calc-sell-rate'), Store.state.settings.sellRate);
    setMoneyInput(document.getElementById('calc-cost-rate'), Store.state.settings.costRate);
    bindEvents();
    initRegisterForm();
    renderAll();
    updateDashboardCalculator();

    const session = getActiveSession();
    if (session && session.username) {
      const upperSessionUser = String(session.username).toUpperCase();
      if (Store.state.settings.operatorName !== upperSessionUser) {
        Store.updateSettings({ operatorName: upperSessionUser });
      }
      setAuthenticatedUI(true);
      navigateTo('inicio');
      maybeOpenTutorialOnFirstRun();
    } else {
      setAuthenticatedUI(false);
    }

    // Sincronización continua y automática con DolarApi Venezuela:
    // 1. Al abrir la aplicación
    refreshRatesFromApi({ showNotice: false });
    // 2. Cada 3 minutos en segundo plano
    setInterval(() => refreshRatesFromApi({ showNotice: false }), 3 * 60 * 1000);
    // 3. Al volver a la pestaña o recuperar conexión a internet
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        refreshRatesFromApi({ showNotice: false });
      }
    });
    window.addEventListener('focus', () => refreshRatesFromApi({ showNotice: false }));
    window.addEventListener('online', () => refreshRatesFromApi({ showNotice: true }));
  });
})();
