/* Content script: se ejecuta solo en icp.administracionelectronica.gob.es.
 * Reconoce en qué pantalla de la cita previa estás y la rellena con los datos
 * de la persona que toca.
 *  - Modo asistido: marca el botón siguiente y le da el foco (basta con Enter).
 *  - Modo automático: lo pulsa él, tras una pausa fija de unos segundos.
 * El botón final CONFIRMAR nunca lo pulsa: eso lo haces tú. */
(function () {
  if (window.__citaPreviaAsistente) return;
  window.__citaPreviaAsistente = true;

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  let unloading = false;
  window.addEventListener('pagehide', () => { unloading = true; });
  window.addEventListener('beforeunload', () => { unloading = true; });

  function send(msg) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(msg, (r) => {
          void chrome.runtime.lastError;
          resolve(r || null);
        });
      } catch (e) {
        resolve(null); // la extensión se ha recargado
      }
    });
  }

  // ------------------------------------------------------------ utilidades DOM

  const bodyText = () => (document.body ? document.body.innerText || '' : '');

  function visible(el) {
    return !!el && !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
  }

  function buttonByText(re) {
    return $$('input[type=button], input[type=submit], button, a').find(
      (b) => visible(b) && re.test(((b.value || b.textContent || '') + '').trim())
    );
  }

  function realOptions(sel) {
    return Array.from(sel.options).filter((o) => {
      const t = CP.norm(o.text);
      return o.value !== '' && o.value !== '-1' && t && !/^(SELECCION|DESPLIEGUE)/.test(t) && !/^-+$/.test(t);
    });
  }

  // Busca una opción por texto: primero exacta, luego "empieza por", luego "contiene".
  function findOption(sel, wanted) {
    const w = CP.norm(wanted);
    if (!sel || !w) return null;
    const opts = realOptions(sel);
    return (
      opts.find((o) => CP.norm(o.text) === w) ||
      opts.find((o) => CP.norm(o.text).startsWith(w)) ||
      opts.find((o) => CP.norm(o.text).includes(w)) ||
      null
    );
  }

  function fire(el, type) {
    el.dispatchEvent(new Event(type, { bubbles: true }));
  }

  function setSelect(sel, opt) {
    sel.value = opt.value;
    opt.selected = true;
    fire(sel, 'input');
    fire(sel, 'change');
  }

  function setInput(el, value) {
    if (!el) return;
    el.focus();
    el.value = value;
    fire(el, 'input');
    el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
    fire(el, 'change');
    fire(el, 'blur');
  }

  function check(el) {
    if (el && !el.checked) el.click();
  }

  // Asistido: marca el botón siguiente y le da el foco (la persona pulsa Enter).
  // Automático: lo pulsa tras una pausa fija, para no ir más rápido que una persona.
  let autoMode = false;
  async function next(el) {
    if (!el || unloading) return false;
    if (autoMode) {
      highlight(el);
      await sleep(CP.AUTO_STEP_MS);
      if (unloading) return false;
      el.click();
      return true;
    }
    highlight(el);
    try { el.focus({ preventScroll: true }); } catch (e) { /* nada */ }
    const label = ((el.value || el.textContent || '') + '').trim();
    showHint(`👉 Pulsa Enter (o el botón «${label}» marcado en rojo).`);
    return true;
  }

  function tramiteSelects() {
    return $$('select').filter((s) => /^tramiteGrupo/i.test(s.id || '') || /^tramiteGrupo/i.test(s.name || ''));
  }

  function slotRadios() {
    return $$('input[type=radio]').filter((r) => /cita/i.test((r.id || '') + ' ' + (r.name || '')) && !/tipodoc/i.test(r.id || ''));
  }

  function errorText() {
    return $$('.error, .errores, .mf-msg__error, .mf-msg__info, .alert, #mensajeError, .msgError, .txtError')
      .filter(visible)
      .map((e) => e.innerText.trim())
      .filter(Boolean)
      .join(' · ')
      .slice(0, 220);
  }

  let styleInjected = false;
  function highlight(el) {
    if (!el) return;
    if (!styleInjected) {
      styleInjected = true;
      const st = document.createElement('style');
      st.textContent = `
        @keyframes cpPulse { 0%,100% { box-shadow: 0 0 0 4px rgba(230,0,80,.55); } 50% { box-shadow: 0 0 0 12px rgba(230,0,80,.15); } }
        .cp-highlight { outline: 3px solid #e60050 !important; outline-offset: 2px !important; animation: cpPulse 1s infinite !important; }`;
      document.documentElement.appendChild(st);
    }
    el.classList.add('cp-highlight');
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  // ------------------------------------------------------------ pantallas

  function detectPage(stage) {
    const text = bodyText();
    if (/requested url was rejected|too many requests|demasiadas (peticiones|solicitudes)|access denied/i.test(text)) return 'BLOCKED';
    if (/sesi[oó]n (ha )?(caducad|expirad)|session (has )?expired/i.test(text)) return 'EXPIRED';
    const hasForm = $('#btnEntrar') || $('#txtIdCitado') || $('select');
    if (/en este momento no hay citas/i.test(text) || (/no hay citas disponibles/i.test(text) && !hasForm)) return 'NO_CITAS';
    if ($('select#form')) return 'PROVINCE';
    if (tramiteSelects().length) return 'TRAMITE';
    if ($('#txtIdCitado')) return 'DATA';
    if ($('#btnConfirmar') || $('#chkTotal')) return 'VERIFY';
    if (slotRadios().length) return 'SLOTS';
    if ($$('[id^="HUECO"]').length) return 'HUECOS';
    if ($('#txtTelefonoCitado') || $('#emailUNO')) return 'CONTACT';
    if ($('select#idSede')) return 'OFFICE';
    if ($('#btnEntrar')) return 'INFO';
    if (stage === 'CONFIRMING' && /justificante|cita confirmada|ha sido (confirmada|reservada)/i.test(text)) return 'DONE';
    const sol = $('#btnEnviar');
    if ((sol && /solicitar/i.test(sol.value || sol.textContent)) || buttonByText(/^solicitar cita/i)) return 'MENU';
    return 'UNKNOWN';
  }

  function collectCatalog() {
    const catalog = {};
    const prov = $('select#form');
    if (prov) catalog.provincias = realOptions(prov).map((o) => o.text.trim());
    const sede = $('select#sede');
    if (sede) catalog.sedes = realOptions(sede).map((o) => o.text.trim());
    const tr = tramiteSelects().flatMap((s) => realOptions(s).map((o) => o.text.trim()));
    if (tr.length) catalog.tramites = tr;
    const pais = $('select#txtPaisNac');
    if (pais) catalog.paises = realOptions(pais).map((o) => o.text.trim());
    if (Object.keys(catalog).length) send({ type: 'CATALOG', catalog });
  }

  function extractDone() {
    const text = bodyText();
    // Primer código (mayúsculas y números, con al menos un dígito) tras la palabra "justificante".
    const j = text.search(/justificante/i);
    const m = j >= 0 ? /\b(?=[A-Z0-9]*\d)[A-Z0-9]{6,}\b/.exec(text.slice(j, j + 160)) : null;
    const i = text.search(/justificante|cita confirmada/i);
    return {
      justificante: m ? m[0] : '',
      summary: text.slice(Math.max(0, i - 200), i + 500).trim(),
    };
  }

  function pauseReq(reason) {
    return send({ type: 'PAUSE', reason });
  }

  // ------------------------------------------------------------ acciones

  async function act(page, ctx) {
    const cfg = ctx.config;
    const p = ctx.profile;
    const fast = ctx.stage !== 'SEARCHING';
    const settle = (ms) => sleep(fast ? Math.min(ms, 250) : ms);

    switch (page) {
      case 'PROVINCE': {
        const sel = $('select#form');
        const opt = findOption(sel, cfg.provincia);
        if (!opt) return pauseReq(`No encuentro la provincia «${cfg.provincia}» en la lista.`);
        setSelect(sel, opt);
        await settle(300);
        return next($('#btnAceptar') || buttonByText(/^aceptar/i));
      }

      case 'TRAMITE': {
        const sede = $('select#sede');
        if (sede) {
          const target = cfg.oficina ? findOption(sede, cfg.oficina) : findOption(sede, 'CUALQUIER OFICINA');
          if (cfg.oficina && !target) {
            return pauseReq(`No encuentro la oficina «${cfg.oficina}». Elige oficina y trámite a mano y pulsa «Guardar esta selección» en el recuadro del asistente.`);
          }
          if (target && sede.value !== target.value) {
            setSelect(sede, target);
            await sleep(1500); // al cambiar de oficina la web puede recargar la lista de trámites
            if (unloading) return;
          }
        }
        let found = null;
        for (const s of tramiteSelects()) {
          const o = findOption(s, cfg.tramite);
          if (o) { found = { s, o }; break; }
        }
        if (!found) {
          return pauseReq(`No encuentro el trámite «${cfg.tramite}» en esta pantalla. Elige oficina y trámite a mano y pulsa «Guardar esta selección» en el recuadro del asistente.`);
        }
        for (const s of tramiteSelects()) {
          if (s !== found.s && s.selectedIndex > 0) { s.selectedIndex = 0; fire(s, 'change'); }
        }
        setSelect(found.s, found.o);
        await settle(400);
        return next($('#btnAceptar') || buttonByText(/^aceptar/i));
      }

      case 'INFO':
        await settle(300);
        return next($('#btnEntrar'));

      case 'DATA': {
        const radioIds = { NIE: 'rdbTipoDocNie', PASAPORTE: 'rdbTipoDocPas', DNI: 'rdbTipoDocDni' };
        const radio = document.getElementById(radioIds[p.tipoDoc] || '');
        if (radio && !radio.checked) { radio.click(); await sleep(150); }

        setInput($('#txtIdCitado'), p.documento);
        setInput($('#txtDesCitado'), p.nombre.trim().toUpperCase());

        const pais = $('select#txtPaisNac');
        if (pais) {
          if (!p.pais) return pauseReq(`Falta el país de nacionalidad de ${CP.firstName(p)} (Opciones).`);
          const o = findOption(pais, p.pais);
          if (!o) return pauseReq(`No encuentro el país «${p.pais}» en la lista de la web. Escríbelo como aparece allí (Opciones).`);
          setSelect(pais, o);
        }
        const anio = $('#txtAnnoCitado');
        if (anio) {
          if (!p.anioNac) return pauseReq(`La web pide el año de nacimiento de ${CP.firstName(p)}. Añádelo en Opciones.`);
          setInput(anio, String(p.anioNac));
        }
        const fecha = $('#txtFecha');
        if (fecha) {
          if (!p.caducidad) return pauseReq(`La web pide la fecha de caducidad de la tarjeta de ${CP.firstName(p)}. Añádela en Opciones.`);
          setInput(fecha, CP.isoToEs(p.caducidad));
        }
        await settle(500);
        return next($('#btnEnviar') || buttonByText(/^aceptar/i));
      }

      case 'MENU':
        await settle(300);
        return next(($('#btnEnviar') && /solicitar/i.test($('#btnEnviar').value || $('#btnEnviar').textContent) && $('#btnEnviar')) || buttonByText(/^solicitar cita/i));

      case 'OFFICE': {
        const sel = $('select#idSede');
        const opt = (cfg.oficina && findOption(sel, cfg.oficina)) || realOptions(sel)[0];
        if (opt) setSelect(sel, opt);
        await settle(200);
        return next($('#btnSiguiente') || buttonByText(/^siguiente/i));
      }

      case 'CONTACT': {
        const tel = String(p.telefono || '').replace(/\D/g, '').replace(/^34(?=\d{9}$)/, '');
        if ($('#txtTelefonoCitado') && !tel) return pauseReq('Falta el teléfono (Opciones). Rellénalo aquí a mano y pulsa Siguiente.');
        setInput($('#txtTelefonoCitado'), tel);
        setInput($('#emailUNO'), p.email);
        setInput($('#emailDOS'), p.email);
        if ($('#txtObservaciones') && cfg.motivo) setInput($('#txtObservaciones'), cfg.motivo);
        await settle(200);
        return next($('#btnSiguiente') || buttonByText(/^siguiente/i));
      }

      case 'SLOTS': {
        const radios = slotRadios();
        if (!cfg.autoSelectSlot) {
          highlight(radios[0]);
          showHint('Elige una hora y pulsa Siguiente.');
          return;
        }
        radios[0].click();
        if (!autoMode) radios[0].scrollIntoView({ block: 'center' });
        return next($('#btnSiguiente') || buttonByText(/^siguiente/i));
      }

      case 'HUECOS':
        highlight($$('[id^="HUECO"]')[0]);
        showHint('Pulsa sobre la hora que quieras (la primera está marcada en rojo).');
        return;

      case 'VERIFY': {
        check($('#chkTotal'));
        check($('#enviarCorreo'));
        const sms = $('#txtCodigoVerificacion');
        // El botón final no recibe el foco: confirmar tiene que ser un clic pensado.
        highlight($('#btnConfirmar') || buttonByText(/^confirmar/i));
        if (sms) { highlight(sms); sms.focus(); }
        showHint(`Revisa oficina, día y hora${sms ? ', escribe el código SMS' : ''} y pulsa CONFIRMAR con el ratón.`);
        return;
      }
    }
  }

  // ------------------------------------------------------------ panel flotante

  let panel = null;
  let panelCtx = null;

  function ensurePanel() {
    if (panel) return panel;
    const host = document.createElement('div');
    host.id = 'cita-previa-asistente';
    host.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;';
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>
        .box { font: 13px/1.4 system-ui, -apple-system, Segoe UI, Roboto, sans-serif; color: #1d1d1f; background: #fff;
               border-radius: 12px; box-shadow: 0 8px 30px rgba(0,0,0,.25); width: 300px; overflow: hidden; border: 1px solid #ddd; }
        .head { background: #c41e3a; color: #fff; padding: 8px 12px; font-weight: 600; display: flex; justify-content: space-between; align-items: center; }
        .head.ok { background: #168c46; } .head.wait { background: #444; } .head.alert { background: #e60050; animation: f 0.8s infinite; }
        @keyframes f { 50% { background: #ff7a00; } }
        .body { padding: 10px 12px; }
        .who { font-weight: 600; margin-bottom: 4px; }
        .msg { margin: 4px 0 8px; white-space: pre-wrap; }
        .cd { color: #666; font-variant-numeric: tabular-nums; }
        .btns { display: flex; gap: 6px; flex-wrap: wrap; }
        button { font: inherit; border: 1px solid #bbb; background: #f6f6f6; border-radius: 8px; padding: 4px 10px; cursor: pointer; }
        button.primary { background: #c41e3a; color: #fff; border-color: #c41e3a; }
        button:hover { filter: brightness(0.95); }
        .x { background: none; border: none; color: #fff; font-size: 16px; padding: 0 4px; }
      </style>
      <div class="box">
        <div class="head"><span class="title">Asistente Cita Previa</span><button class="x" title="Ocultar">×</button></div>
        <div class="body">
          <div class="who"></div>
          <div class="msg"></div>
          <div class="cd" style="color:#666;margin-bottom:6px;font-variant-numeric:tabular-nums"></div>
          <div class="btns"></div>
        </div>
      </div>`;
    root.querySelector('.x').addEventListener('click', () => { host.style.display = 'none'; });
    document.documentElement.appendChild(host);
    panel = { host, root };
    setInterval(updateCountdown, 1000);
    return panel;
  }

  function updateCountdown() {
    if (!panel || !panelCtx) return;
    const el = panel.root.querySelector('.cd');
    if (!el) return;
    if (panelCtx.mode === 'auto' && panelCtx.nextCheckAt > Date.now() && !panelCtx.paused) {
      const s = Math.ceil((panelCtx.nextCheckAt - Date.now()) / 1000);
      el.textContent = `Próxima comprobación en ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} · comprobaciones: ${panelCtx.checks}`;
    } else {
      el.textContent = '';
    }
  }

  let hint = '';
  function showHint(text) {
    hint = text;
    if (panel && panelCtx && !panelCtx.paused) panel.root.querySelector('.msg').textContent = text;
  }

  function button(label, onClick, primary) {
    const b = document.createElement('button');
    b.textContent = label;
    if (primary) b.className = 'primary';
    b.addEventListener('click', onClick);
    return b;
  }

  function renderPanel(ctx, page) {
    panelCtx = ctx;
    const { root } = ensurePanel();
    const head = root.querySelector('.head');
    const btns = root.querySelector('.btns');
    btns.innerHTML = '';
    root.querySelector('.who').textContent = `Persona ${ctx.position}/${ctx.total}: ${ctx.profile.nombre}`;

    let msg = ctx.message || '';
    if (ctx.paused) msg = '⏸ ' + ctx.pauseReason;
    else if (hint) msg = hint;
    root.querySelector('.msg').textContent = msg;

    head.className = 'head ' + (ctx.paused ? 'wait' : ctx.stage === 'SEARCHING' ? '' : 'alert');
    root.querySelector('.title').textContent = ctx.paused
      ? 'Asistente · en pausa'
      : ctx.stage === 'SEARCHING' ? (ctx.mode === 'auto' ? 'Asistente · buscando solo' : 'Asistente · pide cita') : '¡HAY CITAS! Sigue así';

    if (ctx.mode === 'auto' && ctx.stage !== 'SEARCHING' && !ctx.paused) {
      btns.appendChild(button('Silenciar alarma', () => send({ type: 'STOP_SOUND' })));
    }
    if (ctx.mode !== 'auto' && (page === 'NO_CITAS' || page === 'EXPIRED')) {
      btns.appendChild(button('Volver a intentar', () => { location.href = ctx.config.startUrl; }, true));
    }
    if (ctx.paused) btns.appendChild(button('Reanudar', async () => { await send({ type: 'RESUME' }); run(); }, true));
    btns.appendChild(button('Saltar persona', () => send({ type: 'SKIP' })));
    btns.appendChild(button('Parar', async () => { await send({ type: 'STOP' }); panel.host.remove(); panel = null; }));
    updateCountdown();
  }

  // Aviso cuando la web oficial rechaza la petición (cortafuegos), haya o no asistente en marcha.
  function renderBlockedPanel(autoStopped) {
    const { root } = ensurePanel();
    root.querySelector('.head').className = 'head wait';
    root.querySelector('.title').textContent = 'Asistente Cita Previa';
    root.querySelector('.who').textContent = 'La web oficial ha rechazado la petición';
    root.querySelector('.msg').textContent =
      'Es el cortafuegos de la web, no un fallo de tus datos. Suele pasar tras muchos intentos seguidos o al recargar páginas. ' +
      'Espera 30–60 minutos sin entrar y vuelve a empezar desde el icono de la extensión.' +
      (autoStopped ? '\n\nLa búsqueda automática se ha parado. Cuando vuelvas, prueba con más minutos entre vueltas.' : '');
    root.querySelector('.btns').innerHTML = '';
  }

  // Panel cuando el asistente NO está en marcha: en la pantalla de oficina/trámite
  // permite guardar lo que elijas a mano como configuración.
  function renderIdlePanel() {
    if (!tramiteSelects().length) return;
    const { root } = ensurePanel();
    root.querySelector('.head').className = 'head wait';
    root.querySelector('.title').textContent = 'Asistente Cita Previa';
    root.querySelector('.who').textContent = 'Configurar oficina y trámite';
    root.querySelector('.msg').textContent = 'Elige la oficina y el trámite en los desplegables de la web y pulsa el botón para que el asistente los recuerde.';
    const btns = root.querySelector('.btns');
    btns.innerHTML = '';
    btns.appendChild(button('Guardar esta selección', async () => {
      const sede = $('select#sede');
      const sedeOpt = sede && sede.selectedIndex >= 0 ? sede.options[sede.selectedIndex] : null;
      const oficina = sedeOpt && sedeOpt.value !== '' && !/CUALQUIER/.test(CP.norm(sedeOpt.text)) ? sedeOpt.text.trim() : '';
      const trSel = tramiteSelects().find((s) => s.selectedIndex > 0);
      if (!trSel) {
        root.querySelector('.msg').textContent = '⚠️ Primero elige un trámite en el desplegable.';
        return;
      }
      const tramite = trSel.options[trSel.selectedIndex].text.trim();
      await send({ type: 'SAVE_SELECTION', oficina, tramite });
      root.querySelector('.msg').textContent = `✓ Guardado.\nOficina: ${oficina || 'Cualquier oficina'}\nTrámite: ${tramite}\n\nCuando quieras pedir la cita, pulsa «Empezar» en el icono de la extensión.`;
    }, true));
  }

  // ------------------------------------------------------------ bucle principal

  let busy = false;
  async function run() {
    if (busy) return;
    busy = true;
    try {
      await sleep(400); // deja que la página termine de cargar sus scripts
      collectCatalog();
      let ctx = await send({ type: 'CTX' });
      if (!ctx || !ctx.active) {
        if (detectPage('') === 'BLOCKED') renderBlockedPanel();
        else if (!(ctx && ctx.running)) renderIdlePanel();
        return;
      }
      let page = detectPage(ctx.stage);
      if (page === 'UNKNOWN') {
        // Puede ser una pantalla intermedia que redirige sola: esperamos un poco.
        await sleep(3000);
        if (unloading) return;
        page = detectPage(ctx.stage);
      }
      const detail =
        page === 'DONE' ? extractDone()
          : page === 'VERIFY' ? { sms: !!$('#txtCodigoVerificacion') }
            : { pageText: errorText() };
      ctx = await send({ type: 'PAGE', page, detail });
      if (page === 'BLOCKED') return renderBlockedPanel(ctx && ctx.blocked);
      if (!ctx || !ctx.active || ctx.done) return;
      autoMode = ctx.mode === 'auto';
      renderPanel(ctx, page);
      if (ctx.paused) return;
      await act(page, ctx);
    } finally {
      busy = false;
    }
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === 'RERUN') run();
  });

  // Mantener el panel al día (pausas, cambios de estado desde el popup).
  chrome.storage.onChanged.addListener(async (changes) => {
    if (!changes.state || !panel || !panelCtx) return;
    const ctx = await send({ type: 'CTX' });
    if (ctx && ctx.active) {
      renderPanel(ctx, detectPage(ctx.stage));
    } else if (ctx) {
      panel.host.remove();
      panel = null;
      panelCtx = null;
    }
  });

  run();
})();
