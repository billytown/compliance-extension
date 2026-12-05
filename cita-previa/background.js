/* Service worker: guarda el estado, programa las comprobaciones y avisa
 * (sonido, notificación, Telegram) cuando aparecen citas. */
importScripts('shared.js');

const RECHECK_ALARM = 'recheck';
const BOOKING_PAGES = ['OFFICE', 'CONTACT', 'SLOTS', 'HUECOS'];

// ---------------------------------------------------------------- almacenamiento

function freshState() {
  return {
    running: false,
    paused: false,
    pauseReason: '',
    stage: 'IDLE', // IDLE | SEARCHING | BOOKING | CONFIRMING | FINISHED
    tabId: null,
    profileIdx: -1,
    checks: 0,
    lastCheckAt: 0,
    nextCheckAt: 0,
    lastPage: '',
    samePageCount: 0,
    unknownCount: 0,
    fastRetries: 0,
    blockedNotified: false,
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

// Serializa las modificaciones del estado: el content script, el popup y las
// alarmas pueden llegar a la vez.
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

function notify(id, title, message) {
  chrome.notifications.create(id + ':' + Date.now(), {
    type: 'basic',
    iconUrl: 'icons/icon128.png',
    title,
    message,
    priority: 2,
    requireInteraction: true,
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
  const p = profiles[st.profileIdx];
  const who = CP.firstName(p);
  log(st, `¡HAY CITAS! Rellenando los datos de ${who}…`);
  playAlarm(30);
  focusTab(st.tabId);
  notify('citas', '¡Hay citas disponibles!', `Rellenando los datos de ${who}. Ve al ordenador: tendrás que pulsar CONFIRMAR.`);
  telegram(config, `🔔 ¡Hay citas de extranjería! Reservando para ${who}. Ve al ordenador: tienes que pulsar CONFIRMAR (y meter el código SMS si lo pide).`);
}

// ---------------------------------------------------------------- navegación

async function navigate(st, url) {
  try {
    await chrome.tabs.update(st.tabId, { url });
  } catch (e) {
    const tab = await chrome.tabs.create({ url, active: true });
    st.tabId = tab.id;
  }
}

function schedule(st, seconds) {
  st.nextCheckAt = Date.now() + seconds * 1000;
  chrome.alarms.create(RECHECK_ALARM, { when: st.nextCheckAt });
}

function nextPendingIdx(profiles, from = 0) {
  for (let i = from; i < profiles.length; i++) {
    const p = profiles[i];
    if (p.status === 'pending' && p.nombre && p.documento) return i;
  }
  return -1;
}

function profileForPage(profiles, idx) {
  const p = { ...profiles[idx] };
  // Teléfono y email: si una persona no tiene, se usan los de la primera (la madre/padre).
  const first = profiles.find((x) => x.telefono || x.email) || {};
  p.telefono = p.telefono || first.telefono || '';
  p.email = p.email || first.email || '';
  p.documento = CP.cleanDoc(p.documento);
  return p;
}

function ctxFor(store) {
  const { state: st, config, profiles } = store;
  return {
    active: true,
    paused: st.paused,
    pauseReason: st.pauseReason,
    stage: st.stage,
    message: st.message,
    profileIdx: st.profileIdx,
    total: profiles.filter((p) => p.nombre && p.documento).length,
    position: profiles.slice(0, st.profileIdx + 1).filter((p) => p.nombre && p.documento).length,
    profile: profileForPage(profiles, st.profileIdx),
    config,
    nextCheckAt: st.nextCheckAt,
    checks: st.checks,
  };
}

// ---------------------------------------------------------------- acciones

async function start() {
  const { config, profiles } = await getAll();
  if (!CP.norm(config.tramite)) return { ok: false, error: 'Falta el trámite: escríbelo en «2 · Qué cita buscar» (Opciones), p. ej. TOMA DE HUELLAS.' };
  const idx = nextPendingIdx(profiles);
  if (idx < 0) return { ok: false, error: 'Falta al menos una persona con nombre y número de documento (Opciones, sección 1).' };

  await chrome.alarms.clear(RECHECK_ALARM);
  const tab = await chrome.tabs.create({ url: 'about:blank', active: true });
  await withStore((store) => {
    store.state = {
      ...freshState(),
      log: store.state.log || [],
      running: true,
      stage: 'SEARCHING',
      tabId: tab.id,
      profileIdx: idx,
    };
    log(store.state, `Empezando. Buscando cita para ${CP.firstName(profiles[idx])}.`);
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
  log(st, 'Pausado: ' + reason);
  chrome.alarms.clear(RECHECK_ALARM);
  st.nextCheckAt = 0;
  playAlarm(8);
  notify('pausa', 'Cita Previa: necesito tu ayuda', reason);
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
  const next = nextPendingIdx(profiles, 0);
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
  st.fastRetries = 0;
  st.lastPage = '';
  log(st, `${reasonMsg} Ahora: ${CP.firstName(profiles[next])}.`);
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
    chrome.alarms.clear(RECHECK_ALARM);
    st.paused = false;
    await goToNextPerson(store, `Saltada: ${CP.firstName(p)}.`);
  });
  return { ok: true };
}

async function onPage(tabId, page, detail = {}) {
  return withStore(async (store) => {
    const { state: st, profiles, config } = store;
    if (!st.running || tabId !== st.tabId) return { active: false };
    if (st.paused) return ctxFor(store);

    // Detección de bucles (p. ej. la web rechaza los datos y vuelve al formulario).
    st.samePageCount = page === st.lastPage ? st.samePageCount + 1 : 1;
    st.lastPage = page;
    const limit = page === 'DATA' ? 1 : 3;
    if (!['NO_CITAS', 'UNKNOWN', 'HUECOS', 'VERIFY'].includes(page) && st.samePageCount > limit) {
      const extra = detail.pageText ? ` Mensaje de la web: «${detail.pageText}».` : '';
      pause(st, `La web vuelve a mostrar la misma pantalla (${page}). Puede que haya rechazado algún dato de ${CP.firstName(profiles[st.profileIdx])}.${extra} Corrige y pulsa Reanudar.`);
      return ctxFor(store);
    }
    if (page !== 'UNKNOWN') st.unknownCount = 0;

    const intervalSec = Math.max(CP.MIN_INTERVAL_SEC, Number(config.intervalSec) || CP.DEFAULT_CONFIG.intervalSec);

    switch (page) {
      case 'NO_CITAS': {
        st.checks += 1;
        st.lastCheckAt = Date.now();
        st.blockedNotified = false;
        if (st.stage !== 'SEARCHING' && st.fastRetries < 3) {
          // Había citas hace un momento: se han ido mientras rellenábamos. Reintento rápido.
          st.fastRetries += 1;
          st.stage = 'SEARCHING';
          schedule(st, 8);
          log(st, 'Las citas se han agotado mientras se rellenaba. Reintentando en 8 s…');
        } else {
          st.fastRetries = st.stage === 'SEARCHING' ? st.fastRetries : 0;
          st.stage = 'SEARCHING';
          schedule(st, intervalSec);
          log(st, `Sin citas (comprobación nº ${st.checks}). Próxima en ${intervalSec} s.`);
        }
        break;
      }
      case 'BLOCKED': {
        schedule(st, CP.BLOCKED_BACKOFF_SEC);
        log(st, `La web ha bloqueado temporalmente las peticiones. Espero ${CP.BLOCKED_BACKOFF_SEC / 60} min.`);
        if (!st.blockedNotified) {
          st.blockedNotified = true;
          notify('bloqueo', 'La web oficial ha bloqueado las peticiones', `Se reintentará en ${CP.BLOCKED_BACKOFF_SEC / 60} minutos. Si pasa a menudo, sube el intervalo en Opciones.`);
        }
        break;
      }
      case 'EXPIRED': {
        schedule(st, 5);
        log(st, 'Sesión caducada. Reiniciando…');
        break;
      }
      case 'UNKNOWN': {
        if (st.stage === 'SEARCHING') {
          st.unknownCount += 1;
          if (st.unknownCount > 3) {
            pause(st, 'Varias pantallas seguidas que no reconozco. Mira la pestaña y continúa a mano, o pulsa Reanudar.');
          } else {
            schedule(st, 20);
            log(st, 'Pantalla no reconocida. Reintentando en 20 s…');
          }
        } else {
          log(st, 'Pantalla no reconocida durante la reserva: continúa tú a mano en la pestaña.');
        }
        break;
      }
      case 'VERIFY': {
        if (st.stage === 'SEARCHING') citasFound(store);
        st.stage = 'CONFIRMING';
        log(st, `Revisa los datos y pulsa CONFIRMAR para ${CP.firstName(profiles[st.profileIdx])}${detail.sms ? ' (mete antes el código SMS)' : ''}.`);
        notify('confirmar', 'Pulsa CONFIRMAR', `Cita preparada para ${CP.firstName(profiles[st.profileIdx])}${detail.sms ? '. Introduce el código SMS que te ha llegado' : ''}.`);
        break;
      }
      case 'DONE': {
        const p = profiles[st.profileIdx];
        p.status = 'booked';
        p.justificante = detail.justificante || '';
        p.bookedText = detail.summary || '';
        p.bookedAt = Date.now();
        await stopAlarm();
        notify('reservada', `✅ Cita reservada: ${CP.firstName(p)}`, p.justificante ? `Justificante: ${p.justificante}` : 'Guarda o imprime el justificante.');
        telegram(config, `✅ Cita reservada para ${CP.firstName(p)}.${p.justificante ? ' Justificante: ' + p.justificante : ''}`);
        await goToNextPerson(store, `✅ Reservada la cita de ${CP.firstName(p)}.`);
        return { active: true, done: true };
      }
      default: {
        if (BOOKING_PAGES.includes(page)) {
          if (st.stage === 'SEARCHING') {
            citasFound(store);
            st.stage = 'BOOKING';
          }
          if (page === 'HUECOS') log(st, 'Elige una hora pulsando sobre ella en la pantalla.');
        }
      }
    }
    return ctxFor(store);
  });
}

// ---------------------------------------------------------------- eventos

async function onRecheck() {
  await withStore(async ({ state: st, config }) => {
    if (!st.running || st.paused) return;
    st.nextCheckAt = 0;
    await navigate(st, config.startUrl);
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
  const d = await chrome.storage.local.get(['config', 'profiles']);
  if (!d.config) await chrome.storage.local.set({ config: { ...CP.DEFAULT_CONFIG } });
  if (!Array.isArray(d.profiles) || !d.profiles.length) {
    await chrome.storage.local.set({ profiles: [0, 1, 2].map((i) => CP.emptyProfile(i)) });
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
