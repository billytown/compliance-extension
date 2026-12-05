/* Service worker: guarda el estado de la reserva (qué persona va ahora, qué
 * pantalla, justificantes), programa las comprobaciones del modo automático y
 * avisa (sonido, notificación, Telegram).
 *
 * Dos modos:
 *  - Asistido: no pulsa nada; rellena cada pantalla y marca el botón siguiente
 *    para que la persona pulse Enter.
 *  - Automático: una vuelta completa cada N minutos (mínimo 3), a un paso cada
 *    pocos segundos. Si la web oficial muestra su página de bloqueo ("The
 *    requested URL was rejected"), se PARA y avisa: no reintenta por su cuenta.
 * En los dos modos el botón final CONFIRMAR lo pulsa la persona. */
importScripts('shared.js');

const RECHECK_ALARM = 'recheck';
const BOOKING_PAGES = ['OFFICE', 'CONTACT', 'SLOTS', 'HUECOS'];

// ---------------------------------------------------------------- almacenamiento

function freshState() {
  return {
    running: false,
    mode: 'asistido',
    paused: false,
    pauseReason: '',
    stage: 'IDLE', // IDLE | SEARCHING | BOOKING | CONFIRMING | FINISHED
    tabId: null,
    profileIdx: -1,
    checks: 0, // vueltas que han terminado en "no hay citas"
    lastCheckAt: 0,
    nextCheckAt: 0,
    lastPage: '',
    samePageCount: 0,
    unknownCount: 0,
    message: '',
    log: [],
  };
}

async function getAll() {
  const d = await chrome.storage.local.get(['config', 'profiles', 'state']);
  return {
    config: { ...CP.DEFAULT_CONFIG, ...(d.config || {}) },
    profiles: Array.isArray(d.profiles) ? d.profiles : [],
    state: { ...freshState(), ...(d.state || {}) },
  };
}

// Serializa las modificaciones del estado (pestaña, popup, opciones y alarmas pueden llegar a la vez).
let queue = Promise.resolve();
function withStore(fn) {
  const run = queue.then(async () => {
    const store = await getAll();
    const before = JSON.stringify(store.profiles);
    const result = await fn(store);
    // Las fichas solo se reescriben si han cambiado aquí, para no pisar lo que
    // se esté editando a la vez en Opciones.
    const changed = JSON.stringify(store.profiles) !== before;
    await chrome.storage.local.set(changed ? { state: store.state, profiles: store.profiles } : { state: store.state });
    return result;
  });
  queue = run.catch(() => {});
  return run;
}

function log(st, msg) {
  st.message = msg;
  st.log = [{ t: Date.now(), msg }, ...(st.log || [])].slice(0, 40);
}

const hhmm = (t) => new Date(t).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });

// ---------------------------------------------------------------- avisos

async function ensureOffscreen() {
  const ctxs = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  if (ctxs.length) return;
  await chrome.offscreen.createDocument({
    url: 'offscreen.html',
    reasons: ['AUDIO_PLAYBACK'],
    justification: 'Alarma sonora cuando aparecen citas disponibles',
  });
}

async function playAlarm(seconds = 25) {
  try {
    await ensureOffscreen();
    await chrome.runtime.sendMessage({ target: 'offscreen', type: 'PLAY', seconds });
  } catch (e) {
    console.warn('No se pudo reproducir la alarma', e);
  }
}

async function stopAlarm() {
  try {
    const ctxs = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
    if (ctxs.length) await chrome.runtime.sendMessage({ target: 'offscreen', type: 'STOP' });
  } catch (e) { /* nada que parar */ }
}

function notify(id, title, message, sticky = false) {
  chrome.notifications.create(id + ':' + Date.now(), {
    type: 'basic',
    iconUrl: 'icons/icon128.png',
    title,
    message,
    priority: 2,
    requireInteraction: sticky,
  });
}

async function telegram(config, text) {
  if (!config.telegramToken || !config.telegramChatId) return { ok: false, error: 'Telegram no configurado' };
  try {
    const r = await fetch(`https://api.telegram.org/bot${config.telegramToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: config.telegramChatId, text }),
    });
    const j = await r.json();
    return j.ok ? { ok: true } : { ok: false, error: j.description || 'Error de Telegram' };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}

async function focusTab(tabId) {
  try {
    const tab = await chrome.tabs.get(tabId);
    await chrome.windows.update(tab.windowId, { focused: true, drawAttention: true });
    await chrome.tabs.update(tabId, { active: true });
  } catch (e) { /* pestaña cerrada */ }
}

function citasFound(store) {
  const { state: st, config, profiles } = store;
  const who = CP.firstName(profiles[st.profileIdx]);
  if (st.mode !== 'auto') {
    log(st, `¡Hay citas! Sigue pulsando Enter para ${who}.`);
    return;
  }
  log(st, `¡HAY CITAS! Rellenando los datos de ${who}…`);
  playAlarm(30);
  focusTab(st.tabId);
  notify('citas', '¡Hay citas disponibles!', `Rellenando los datos de ${who}. Ve al ordenador: tendrás que pulsar CONFIRMAR.`, true);
  telegram(config, `🔔 ¡Hay citas de extranjería! Reservando para ${who}. Ve al ordenador: tienes que pulsar CONFIRMAR (y meter el código SMS si lo pide).`);
}

// ---------------------------------------------------------------- fichas

function nextPendingIdx(profiles) {
  return profiles.findIndex((p) => p.status === 'pending' && p.nombre && p.documento);
}

function profileForPage(profiles, idx) {
  const p = { ...profiles[idx] };
  // Teléfono y email: si una persona no tiene, se usan los de la primera que los tenga.
  const first = profiles.find((x) => x.telefono || x.email) || {};
  p.telefono = p.telefono || first.telefono || '';
  p.email = p.email || first.email || '';
  p.documento = CP.cleanDoc(p.documento);
  return p;
}

function ctxFor(store) {
  const { state: st, config, profiles } = store;
  const valid = (p) => p.nombre && p.documento;
  return {
    active: true,
    mode: st.mode,
    paused: st.paused,
    pauseReason: st.pauseReason,
    stage: st.stage,
    message: st.message,
    profileIdx: st.profileIdx,
    total: profiles.filter(valid).length,
    position: profiles.slice(0, st.profileIdx + 1).filter(valid).length,
    profile: profileForPage(profiles, st.profileIdx),
    config,
    checks: st.checks,
    nextCheckAt: st.nextCheckAt,
  };
}

function intervalMinutes(config) {
  return Math.max(CP.MIN_INTERVAL_MIN, Number(config.intervalMin) || CP.DEFAULT_CONFIG.intervalMin);
}

function schedule(st, seconds) {
  st.nextCheckAt = Date.now() + seconds * 1000;
  chrome.alarms.create(RECHECK_ALARM, { when: st.nextCheckAt });
}

// ---------------------------------------------------------------- acciones

async function start() {
  const { config, profiles } = await getAll();
  if (!CP.norm(config.tramite)) return { ok: false, error: 'Falta el trámite: escríbelo en «2 · Qué cita buscar» (Opciones), p. ej. TOMA DE HUELLAS.' };
  const idx = nextPendingIdx(profiles);
  if (idx < 0) return { ok: false, error: 'Falta al menos una persona con nombre y número de documento (Opciones, sección 1).' };

  await chrome.alarms.clear(RECHECK_ALARM);
  const mode = config.mode === 'auto' ? 'auto' : 'asistido';
  const tab = await chrome.tabs.create({ url: 'about:blank', active: true });
  await withStore((store) => {
    store.state = { ...freshState(), log: store.state.log || [], running: true, mode, stage: 'SEARCHING', tabId: tab.id, profileIdx: idx };
    log(store.state, mode === 'auto'
      ? `Modo automático: buscando cita para ${CP.firstName(profiles[idx])}. Deja esta pestaña abierta.`
      : `Empezando con ${CP.firstName(profiles[idx])}. Pulsa Enter en cada pantalla (o el botón marcado en rojo).`);
  });
  await chrome.tabs.update(tab.id, { url: config.startUrl });
  return { ok: true };
}

async function stop(reason = 'Parado.') {
  await chrome.alarms.clear(RECHECK_ALARM);
  await stopAlarm();
  await withStore(({ state: st }) => {
    st.running = false;
    st.paused = false;
    st.nextCheckAt = 0;
    if (st.stage !== 'FINISHED') st.stage = 'IDLE';
    log(st, reason);
  });
  return { ok: true };
}

function pause(st, reason) {
  st.paused = true;
  st.pauseReason = reason;
  st.nextCheckAt = 0;
  chrome.alarms.clear(RECHECK_ALARM);
  log(st, 'Pausado: ' + reason);
  notify('pausa', 'Cita Previa: revisa un dato', reason, true);
}

async function resume() {
  const tabId = await withStore(({ state: st }) => {
    st.paused = false;
    st.pauseReason = '';
    st.samePageCount = 0;
    st.unknownCount = 0;
    log(st, 'Reanudado.');
    return st.running ? st.tabId : null;
  });
  if (tabId != null) chrome.tabs.sendMessage(tabId, { type: 'RERUN' }).catch(() => {});
  return { ok: true };
}

async function goToNextPerson(store, reasonMsg) {
  const { state: st, profiles, config } = store;
  const next = nextPendingIdx(profiles);
  if (next < 0) {
    st.running = false;
    st.stage = 'FINISHED';
    st.nextCheckAt = 0;
    chrome.alarms.clear(RECHECK_ALARM);
    log(st, reasonMsg + ' No quedan personas pendientes. ¡Terminado!');
    notify('fin', '¡Terminado!', 'No quedan personas pendientes.');
    telegram(config, '✅ Terminado: no quedan personas pendientes.');
    return;
  }
  st.profileIdx = next;
  st.stage = 'SEARCHING';
  st.samePageCount = 0;
  st.unknownCount = 0;
  st.lastPage = '';
  log(st, `${reasonMsg} Ahora: ${CP.firstName(profiles[next])}.${st.mode === 'auto' ? '' : ' Sigue pulsando Enter.'}`);
  // Pestaña nueva: la del justificante se queda abierta para que la guardes.
  const tab = await chrome.tabs.create({ url: config.startUrl, active: true });
  st.tabId = tab.id;
}

async function skipCurrent() {
  await withStore(async (store) => {
    const { state: st, profiles } = store;
    if (!st.running || st.profileIdx < 0) return;
    const p = profiles[st.profileIdx];
    p.status = 'skipped';
    st.paused = false;
    chrome.alarms.clear(RECHECK_ALARM);
    await goToNextPerson(store, `Saltada: ${CP.firstName(p)}.`);
  });
  return { ok: true };
}

async function onPage(tabId, page, detail = {}) {
  return withStore(async (store) => {
    const { state: st, profiles, config } = store;
    if (!st.running || tabId !== st.tabId) return { active: false };
    if (st.paused) return ctxFor(store);
    const who = CP.firstName(profiles[st.profileIdx]);
    const auto = st.mode === 'auto';

    // Si la web vuelve a mostrar el formulario de datos, es que ha rechazado alguno.
    st.samePageCount = page === st.lastPage ? st.samePageCount + 1 : 1;
    st.lastPage = page;
    if (page === 'DATA' && st.samePageCount > 1) {
      const extra = detail.pageText ? ` Mensaje de la web: «${detail.pageText}».` : '';
      pause(st, `La web ha rechazado algún dato de ${who}.${extra} Corrígelo en Opciones y pulsa Reanudar.`);
      return ctxFor(store);
    }
    if (page !== 'UNKNOWN') st.unknownCount = 0;

    switch (page) {
      case 'NO_CITAS': {
        st.checks += 1;
        st.lastCheckAt = Date.now();
        st.stage = 'SEARCHING';
        if (auto) {
          schedule(st, intervalMinutes(config) * 60);
          log(st, `Sin citas (comprobación nº ${st.checks}). Próxima a las ${hhmm(st.nextCheckAt)}.`);
        } else {
          log(st, `No hay citas ahora mismo (intento nº ${st.checks}). Vuelve a intentarlo más tarde, por ejemplo cuando te llegue un aviso.`);
        }
        break;
      }
      case 'BLOCKED': {
        if (auto) {
          // La web ha dicho que no: el modo automático se para y no insiste.
          st.running = false;
          st.stage = 'IDLE';
          st.nextCheckAt = 0;
          chrome.alarms.clear(RECHECK_ALARM);
          log(st, 'La web oficial ha bloqueado la búsqueda automática y se ha parado. Espera al menos 1 hora; después prueba con un intervalo más largo o con el modo asistido.');
          notify('bloqueo', 'Búsqueda automática parada', 'La web oficial la ha bloqueado. Espera al menos 1 hora antes de volver a empezar.', true);
          telegram(config, '⛔ La web oficial ha bloqueado la búsqueda automática y se ha parado. Espera al menos 1 hora.');
          return { active: false, blocked: true };
        }
        log(st, 'La web oficial ha rechazado la petición. Espera 30–60 minutos antes de volver a intentarlo.');
        notify('bloqueo', 'La web oficial ha rechazado la petición', 'Espera 30–60 minutos antes de volver a intentarlo.');
        break;
      }
      case 'EXPIRED':
        if (auto) {
          schedule(st, intervalMinutes(config) * 60);
          log(st, `La sesión ha caducado. Siguiente vuelta a las ${hhmm(st.nextCheckAt)}.`);
        } else {
          log(st, 'La sesión ha caducado. Pulsa «Volver a intentar».');
        }
        break;
      case 'UNKNOWN':
        if (auto && st.stage === 'SEARCHING') {
          st.unknownCount += 1;
          if (st.unknownCount > 2) {
            pause(st, 'Varias pantallas seguidas que no reconozco. Mira la pestaña y continúa a mano, o pulsa Reanudar.');
          } else {
            schedule(st, intervalMinutes(config) * 60);
            log(st, `Pantalla no reconocida. Siguiente vuelta a las ${hhmm(st.nextCheckAt)}.`);
          }
        } else {
          log(st, 'No reconozco esta pantalla: sigue tú a mano.');
        }
        break;
      case 'VERIFY':
        if (st.stage === 'SEARCHING') citasFound(store);
        st.stage = 'CONFIRMING';
        log(st, `Revisa oficina, día y hora y pulsa CONFIRMAR para ${who}${detail.sms ? ' (mete antes el código SMS)' : ''}.`);
        if (auto) notify('confirmar', 'Pulsa CONFIRMAR', `Cita preparada para ${who}${detail.sms ? '. Introduce el código SMS que te ha llegado' : ''}.`, true);
        break;
      case 'DONE': {
        const p = profiles[st.profileIdx];
        p.status = 'booked';
        p.justificante = detail.justificante || '';
        p.bookedText = detail.summary || '';
        p.bookedAt = Date.now();
        await stopAlarm();
        notify('reservada', `✅ Cita reservada: ${CP.firstName(p)}`, p.justificante ? `Justificante: ${p.justificante}` : 'Guarda o imprime el justificante.');
        if (auto) telegram(config, `✅ Cita reservada para ${CP.firstName(p)}.${p.justificante ? ' Justificante: ' + p.justificante : ''}`);
        await goToNextPerson(store, `✅ Reservada la cita de ${CP.firstName(p)}.`);
        return { active: true, done: true };
      }
      default:
        if (BOOKING_PAGES.includes(page) && st.stage === 'SEARCHING') {
          citasFound(store);
          st.stage = 'BOOKING';
        }
    }
    return ctxFor(store);
  });
}

// ---------------------------------------------------------------- eventos

async function onRecheck() {
  await withStore(async ({ state: st, config }) => {
    if (!st.running || st.paused || st.mode !== 'auto') return;
    st.nextCheckAt = 0;
    try {
      await chrome.tabs.update(st.tabId, { url: config.startUrl });
    } catch (e) {
      const tab = await chrome.tabs.create({ url: config.startUrl, active: false });
      st.tabId = tab.id;
    }
  });
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === RECHECK_ALARM) return onRecheck();
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const { state } = await getAll();
  if (state.running && state.tabId === tabId) await stop('Se cerró la pestaña de la cita. Parado.');
});

chrome.notifications.onClicked.addListener(async () => {
  const { state } = await getAll();
  stopAlarm();
  if (state.tabId != null) focusTab(state.tabId);
});

chrome.runtime.onInstalled.addListener(async (details) => {
  const d = await chrome.storage.local.get(['config', 'profiles', 'state']);
  if (!d.config) await chrome.storage.local.set({ config: { ...CP.DEFAULT_CONFIG } });
  if (!Array.isArray(d.profiles) || !d.profiles.length) {
    await chrome.storage.local.set({ profiles: [0, 1, 2].map((i) => CP.emptyProfile(i)) });
  }
  // Tras actualizar la extensión, empezar siempre parada.
  if (details.reason === 'update' && d.state && d.state.running) {
    await chrome.alarms.clear(RECHECK_ALARM);
    await chrome.storage.local.set({ state: { ...d.state, running: false, paused: false, stage: 'IDLE', nextCheckAt: 0, message: 'Extensión actualizada. Pulsa Empezar cuando quieras.' } });
  }
  if (details.reason === 'install') chrome.runtime.openOptionsPage();
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.target === 'offscreen') return false;
  const tabId = sender.tab ? sender.tab.id : null;

  const handlers = {
    // --- desde la página oficial (content script)
    CTX: async () => {
      const store = await getAll();
      if (!store.state.running || store.state.tabId !== tabId) {
        return { active: false, running: store.state.running, config: store.config };
      }
      return ctxFor(store);
    },
    PAGE: () => onPage(tabId, msg.page, msg.detail),
    PAUSE: () => withStore((store) => {
      const st = store.state;
      if (!st.running || st.tabId !== tabId) return { active: false };
      if (!st.paused) pause(st, msg.reason);
      return ctxFor(store);
    }),
    CATALOG: async () => {
      const { catalog = {} } = await chrome.storage.local.get('catalog');
      for (const k of ['provincias', 'sedes', 'tramites', 'paises']) {
        if (Array.isArray(msg.catalog[k]) && msg.catalog[k].length) catalog[k] = msg.catalog[k];
      }
      await chrome.storage.local.set({ catalog });
      return { ok: true };
    },
    SAVE_SELECTION: async () => {
      const { config } = await getAll();
      if (msg.oficina !== undefined) config.oficina = msg.oficina;
      if (msg.tramite) config.tramite = msg.tramite;
      await chrome.storage.local.set({ config });
      return { ok: true };
    },
    // --- desde el popup / opciones / panel
    START: start,
    STOP: () => stop('Parado por ti.'),
    RESUME: resume,
    SKIP: skipCurrent,
    STOP_SOUND: async () => { await stopAlarm(); return { ok: true }; },
    TEST_ALARM: async () => { await playAlarm(4); return { ok: true }; },
    TEST_NOTIFY: async () => { notify('test', 'Prueba de aviso', 'Así te avisaré cuando haya citas.'); return { ok: true }; },
    TEST_TELEGRAM: async () => telegram((await getAll()).config, '👋 Prueba: así te avisaré cuando haya citas de extranjería.'),
    DETECT_CHAT_ID: async () => {
      try {
        const r = await fetch(`https://api.telegram.org/bot${msg.token}/getUpdates`);
        const j = await r.json();
        if (!j.ok) return { ok: false, error: j.description || 'Token no válido' };
        const last = [...j.result].reverse().find((u) => u.message || u.my_chat_member);
        const chat = last && (last.message || last.my_chat_member).chat;
        return chat ? { ok: true, chatId: String(chat.id) } : { ok: false, error: 'Escribe primero cualquier mensaje a tu bot en Telegram y vuelve a pulsar.' };
      } catch (e) {
        return { ok: false, error: String(e) };
      }
    },
  };

  const h = handlers[msg.type];
  if (!h) return false;
  Promise.resolve()
    .then(h)
    .then(sendResponse, (e) => sendResponse({ ok: false, error: String(e) }));
  return true;
});

// Para las pruebas automáticas (test/e2e.mjs): adelantar la siguiente comprobación.
self.__test = { onRecheck };
