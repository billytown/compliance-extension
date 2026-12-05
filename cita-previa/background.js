/* Service worker: guarda el estado de la reserva (qué persona va ahora, qué
 * pantalla, justificantes) y abre la pestaña de la siguiente persona.
 *
 * Modo asistido: la extensión NO navega sola por la web oficial. Rellena cada
 * pantalla y marca el botón siguiente; quien lo pulsa (o pulsa Enter) eres tú.
 * La web oficial bloquea la navegación automática ("The requested URL was
 * rejected"), y la extensión respeta ese bloqueo. */
importScripts('shared.js');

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
    checks: 0, // intentos que han terminado en "no hay citas"
    lastCheckAt: 0,
    lastPage: '',
    samePageCount: 0,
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

// Serializa las modificaciones del estado (pestaña, popup y opciones pueden llegar a la vez).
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

function notify(id, title, message) {
  chrome.notifications.create(id + ':' + Date.now(), {
    type: 'basic',
    iconUrl: 'icons/icon128.png',
    title,
    message,
    priority: 2,
  });
}

async function focusTab(tabId) {
  try {
    const tab = await chrome.tabs.get(tabId);
    await chrome.windows.update(tab.windowId, { focused: true });
    await chrome.tabs.update(tabId, { active: true });
  } catch (e) { /* pestaña cerrada */ }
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
  };
}

// ---------------------------------------------------------------- acciones

async function start() {
  const { config, profiles } = await getAll();
  if (!CP.norm(config.tramite)) return { ok: false, error: 'Falta el trámite: escríbelo en «2 · Qué cita buscar» (Opciones), p. ej. TOMA DE HUELLAS.' };
  const idx = nextPendingIdx(profiles);
  if (idx < 0) return { ok: false, error: 'Falta al menos una persona con nombre y número de documento (Opciones, sección 1).' };

  const tab = await chrome.tabs.create({ url: 'about:blank', active: true });
  await withStore((store) => {
    store.state = { ...freshState(), log: store.state.log || [], running: true, stage: 'SEARCHING', tabId: tab.id, profileIdx: idx };
    log(store.state, `Empezando con ${CP.firstName(profiles[idx])}. Pulsa Enter en cada pantalla (o el botón marcado en rojo).`);
  });
  await chrome.tabs.update(tab.id, { url: config.startUrl });
  return { ok: true };
}

async function stop(reason = 'Parado.') {
  await withStore(({ state: st }) => {
    st.running = false;
    st.paused = false;
    if (st.stage !== 'FINISHED') st.stage = 'IDLE';
    log(st, reason);
  });
  return { ok: true };
}

function pause(st, reason) {
  st.paused = true;
  st.pauseReason = reason;
  log(st, 'Pausado: ' + reason);
  notify('pausa', 'Cita Previa: revisa un dato', reason);
}

async function resume() {
  const tabId = await withStore(({ state: st }) => {
    st.paused = false;
    st.pauseReason = '';
    st.samePageCount = 0;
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
    log(st, reasonMsg + ' No quedan personas pendientes. ¡Terminado!');
    notify('fin', '¡Terminado!', 'No quedan personas pendientes.');
    return;
  }
  st.profileIdx = next;
  st.stage = 'SEARCHING';
  st.samePageCount = 0;
  st.lastPage = '';
  log(st, `${reasonMsg} Ahora: ${CP.firstName(profiles[next])}. Sigue pulsando Enter.`);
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
    await goToNextPerson(store, `Saltada: ${CP.firstName(p)}.`);
  });
  return { ok: true };
}

async function onPage(tabId, page, detail = {}) {
  return withStore(async (store) => {
    const { state: st, profiles } = store;
    if (!st.running || tabId !== st.tabId) return { active: false };
    if (st.paused) return ctxFor(store);
    const who = CP.firstName(profiles[st.profileIdx]);

    // Si la web vuelve a mostrar el formulario de datos, es que ha rechazado alguno.
    st.samePageCount = page === st.lastPage ? st.samePageCount + 1 : 1;
    st.lastPage = page;
    if (page === 'DATA' && st.samePageCount > 1) {
      const extra = detail.pageText ? ` Mensaje de la web: «${detail.pageText}».` : '';
      pause(st, `La web ha rechazado algún dato de ${who}.${extra} Corrígelo en Opciones y pulsa Reanudar.`);
      return ctxFor(store);
    }

    switch (page) {
      case 'NO_CITAS':
        st.checks += 1;
        st.lastCheckAt = Date.now();
        st.stage = 'SEARCHING';
        log(st, `No hay citas ahora mismo (intento nº ${st.checks}). Vuelve a intentarlo más tarde, por ejemplo cuando te llegue un aviso.`);
        break;
      case 'BLOCKED':
        log(st, 'La web oficial ha rechazado la petición. Espera 30–60 minutos antes de volver a intentarlo.');
        notify('bloqueo', 'La web oficial ha rechazado la petición', 'Espera 30–60 minutos antes de volver a intentarlo.');
        break;
      case 'EXPIRED':
        log(st, 'La sesión ha caducado. Pulsa «Volver a intentar».');
        break;
      case 'UNKNOWN':
        log(st, 'No reconozco esta pantalla: sigue tú a mano.');
        break;
      case 'VERIFY':
        st.stage = 'CONFIRMING';
        log(st, `Revisa oficina, día y hora y pulsa CONFIRMAR para ${who}${detail.sms ? ' (mete antes el código SMS)' : ''}.`);
        break;
      case 'DONE': {
        const p = profiles[st.profileIdx];
        p.status = 'booked';
        p.justificante = detail.justificante || '';
        p.bookedText = detail.summary || '';
        p.bookedAt = Date.now();
        notify('reservada', `✅ Cita reservada: ${CP.firstName(p)}`, p.justificante ? `Justificante: ${p.justificante}` : 'Guarda o imprime el justificante.');
        await goToNextPerson(store, `✅ Reservada la cita de ${CP.firstName(p)}.`);
        return { active: true, done: true };
      }
      default:
        if (BOOKING_PAGES.includes(page) && st.stage === 'SEARCHING') {
          st.stage = 'BOOKING';
          log(st, `¡Hay citas! Sigue pulsando Enter para ${who}.`);
        }
    }
    return ctxFor(store);
  });
}

// ---------------------------------------------------------------- eventos

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const { state } = await getAll();
  if (state.running && state.tabId === tabId) await stop('Se cerró la pestaña de la cita. Parado.');
});

chrome.notifications.onClicked.addListener(async () => {
  const { state } = await getAll();
  if (state.tabId != null) focusTab(state.tabId);
});

chrome.runtime.onInstalled.addListener(async (details) => {
  const d = await chrome.storage.local.get(['config', 'profiles', 'state']);
  if (!d.config) await chrome.storage.local.set({ config: { ...CP.DEFAULT_CONFIG } });
  if (!Array.isArray(d.profiles) || !d.profiles.length) {
    await chrome.storage.local.set({ profiles: [0, 1, 2].map((i) => CP.emptyProfile(i)) });
  }
  // Al actualizar desde la versión automática, dejarla parada.
  if (details.reason === 'update' && d.state && d.state.running) {
    await chrome.storage.local.set({ state: { ...d.state, running: false, paused: false, stage: 'IDLE', message: 'Extensión actualizada al modo asistido.' } });
  }
  chrome.alarms?.clearAll?.();
  if (details.reason === 'install') chrome.runtime.openOptionsPage();
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg) return false;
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
  };

  const h = handlers[msg.type];
  if (!h) return false;
  Promise.resolve()
    .then(h)
    .then(sendResponse, (e) => sendResponse({ ok: false, error: String(e) }));
  return true;
});
