const $ = (id) => document.getElementById(id);
const CFG_FIELDS = ['provincia', 'oficina', 'tramite', 'motivo', 'intervalMin', 'telegramToken', 'telegramChatId'];
const STATUS_FIELDS = ['status', 'justificante', 'bookedAt', 'bookedText'];

const DEFAULT_TRAMITES = [
  'TOMA DE HUELLAS',
  'RECOGIDA DE TARJETA',
  'ASIGNACION DE NIE',
  'CERTIFICADO DE REGISTRO DE CIUDADANO',
  'CERTIFICADOS (DE RESIDENCIA',
  'AUTORIZACION DE REGRESO',
  'CARTA DE INVITACION',
  'ASILO',
];
// Solo son sugerencias: la lista exacta de la web oficial se carga sola la primera vez
// que el asistente pasa por el formulario de datos. Cualquier país escrito a mano vale.
const DEFAULT_PAISES = [
  'ARGENTINA', 'BOLIVIA', 'BRASIL', 'CHILE', 'COLOMBIA', 'COSTA RICA', 'CUBA', 'ECUADOR', 'EL SALVADOR',
  'ESTADOS UNIDOS DE AMERICA', 'GUATEMALA', 'HONDURAS', 'MEXICO', 'NICARAGUA', 'PANAMA', 'PARAGUAY', 'PERU',
  'REPUBLICA DOMINICANA', 'URUGUAY', 'VENEZUELA', 'MARRUECOS', 'ARGELIA', 'SENEGAL', 'NIGERIA', 'UCRANIA',
  'RUSIA', 'GEORGIA', 'CHINA', 'INDIA', 'PAKISTAN', 'BANGLADESH', 'FILIPINAS', 'REINO UNIDO',
];

let profiles = [];
let config = {};

function fillDatalist(id, items) {
  const dl = $(id);
  dl.innerHTML = '';
  [...new Set(items)].forEach((t) => {
    const o = document.createElement('option');
    o.value = t;
    dl.appendChild(o);
  });
}

let savedTimer = null;
function flashSaved() {
  $('saved').classList.add('show');
  clearTimeout(savedTimer);
  savedTimer = setTimeout(() => $('saved').classList.remove('show'), 1200);
}

let saveTimer = null;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 400);
}

async function save() {
  // No pisar el estado (reservada/justificante) que haya escrito el asistente mientras tanto.
  const cur = (await chrome.storage.local.get('profiles')).profiles || [];
  const byId = Object.fromEntries(cur.map((p) => [p.id, p]));
  // Importante: modificar las MISMAS fichas (no copias). Los campos del formulario
  // escriben en estos objetos; si se sustituyen, lo que se teclee después se pierde.
  for (const p of profiles) {
    const live = byId[p.id];
    if (live) STATUS_FIELDS.forEach((k) => { p[k] = live[k]; });
  }
  const cfg = { ...config };
  CFG_FIELDS.forEach((k) => { cfg[k] = $(k).value.trim(); });
  cfg.autoSelectSlot = $('autoSelectSlot').checked;
  cfg.intervalMin = Math.max(CP.MIN_INTERVAL_MIN, parseInt(cfg.intervalMin, 10) || CP.DEFAULT_CONFIG.intervalMin);
  cfg.mode = (document.querySelector('input[name=mode]:checked') || {}).value === 'auto' ? 'auto' : 'asistido';
  config = cfg;
  await chrome.storage.local.set({ config: cfg, profiles });
  flashSaved();
}

function statusChip(chip, p) {
  if (p.status === 'booked') { chip.className = 'chip ok status'; chip.textContent = 'Reservada ✓'; }
  else if (p.status === 'skipped') { chip.className = 'chip skip status'; chip.textContent = 'Saltada'; }
  else { chip.className = 'chip pend status'; chip.textContent = 'Pendiente'; }
}

function renderPeople() {
  const wrap = $('people');
  wrap.innerHTML = '';
  profiles.forEach((p, i) => {
    const node = $('tplPerson').content.firstElementChild.cloneNode(true);
    node.querySelector('.ptitle').textContent = `Persona ${i + 1}${i === 0 ? ' (tú)' : ''}`;
    statusChip(node.querySelector('.status'), p);
    if (p.justificante || p.bookedText) node.querySelector('.jus').textContent = p.justificante ? `Justificante: ${p.justificante}` : '';
    const reset = node.querySelector('.reset');
    reset.hidden = p.status === 'pending';
    reset.onclick = async () => {
      Object.assign(p, { status: 'pending', justificante: '', bookedAt: 0, bookedText: '' });
      const cur = (await chrome.storage.local.get('profiles')).profiles || [];
      await chrome.storage.local.set({ profiles: cur.map((x) => (x.id === p.id ? { ...x, status: 'pending', justificante: '', bookedAt: 0, bookedText: '' } : x)) });
      renderPeople();
    };
    node.querySelector('.remove').onclick = () => {
      if (!confirm(`¿Quitar a la persona ${i + 1}?`)) return;
      profiles.splice(i, 1);
      renderPeople();
      save();
    };
    node.querySelectorAll('[data-k]').forEach((el) => {
      el.value = p[el.dataset.k] || (el.tagName === 'SELECT' ? 'NIE' : '');
      el.addEventListener('input', () => { p[el.dataset.k] = el.value; scheduleSave(); });
      el.addEventListener('change', () => { p[el.dataset.k] = el.value; scheduleSave(); });
    });
    if (i > 0) {
      node.querySelector('[data-k="telefono"]').placeholder = 'Vacío = el de la persona 1';
      node.querySelector('[data-k="email"]').placeholder = 'Vacío = el de la persona 1';
    }
    const docInput = node.querySelector('[data-k="documento"]');
    docInput.addEventListener('blur', () => { docInput.value = CP.cleanDoc(docInput.value); p.documento = docInput.value; scheduleSave(); });
    wrap.appendChild(node);
  });
}

async function load() {
  const d = await chrome.storage.local.get(['config', 'profiles', 'catalog']);
  config = { ...CP.DEFAULT_CONFIG, ...(d.config || {}) };
  profiles = Array.isArray(d.profiles) && d.profiles.length ? d.profiles : [0, 1, 2].map((i) => CP.emptyProfile(i));
  CFG_FIELDS.forEach((k) => { $(k).value = config[k] ?? ''; });
  $('autoSelectSlot').checked = !!config.autoSelectSlot;
  document.querySelectorAll('input[name=mode]').forEach((r) => { r.checked = r.value === (config.mode === 'auto' ? 'auto' : 'asistido'); });
  fillCatalog(d.catalog || {});
  renderPeople();
}

function fillCatalog(cat) {
  fillDatalist('dlProvincias', cat.provincias || ['Madrid']);
  fillDatalist('dlSedes', cat.sedes || []);
  fillDatalist('dlTramites', [...(cat.tramites || []), ...DEFAULT_TRAMITES]);
  fillDatalist('dlPaises', cat.paises || DEFAULT_PAISES);
}

CFG_FIELDS.forEach((k) => $(k).addEventListener('input', scheduleSave));
$('autoSelectSlot').addEventListener('change', scheduleSave);
document.querySelectorAll('input[name=mode]').forEach((r) => r.addEventListener('change', scheduleSave));
$('intervalMin').addEventListener('change', scheduleSave);
$('addPerson').onclick = () => { profiles.push(CP.emptyProfile(profiles.length)); renderPeople(); save(); };
$('testAlarm').onclick = () => chrome.runtime.sendMessage({ type: 'TEST_ALARM' });
$('testNotify').onclick = () => chrome.runtime.sendMessage({ type: 'TEST_NOTIFY' });

function tgMsg(text, ok) {
  $('tgMsg').textContent = text;
  $('tgMsg').style.color = ok ? 'var(--green)' : 'var(--red)';
}
$('detectChat').onclick = async () => {
  const token = $('telegramToken').value.trim();
  if (!token) return tgMsg('Primero pega el token del bot.', false);
  const r = await chrome.runtime.sendMessage({ type: 'DETECT_CHAT_ID', token });
  if (r && r.ok) { $('telegramChatId').value = r.chatId; await save(); tgMsg('Chat detectado ✓. Pulsa «Probar».', true); }
  else tgMsg((r && r.error) || 'No se pudo detectar.', false);
};
$('testTelegram').onclick = async () => {
  await save();
  const r = await chrome.runtime.sendMessage({ type: 'TEST_TELEGRAM' });
  tgMsg(r && r.ok ? 'Mensaje enviado ✓. Míralo en Telegram.' : (r && r.error) || 'No se pudo enviar.', !!(r && r.ok));
};

// Si el asistente guarda oficina/trámite desde la web o marca una cita como reservada, refrescar.
chrome.storage.onChanged.addListener((changes) => {
  if (changes.config && document.activeElement.tagName !== 'INPUT') {
    config = { ...CP.DEFAULT_CONFIG, ...changes.config.newValue };
    CFG_FIELDS.forEach((k) => { $(k).value = config[k] ?? ''; });
  }
  if (changes.profiles) {
    const live = changes.profiles.newValue || [];
    const byId = Object.fromEntries(live.map((p) => [p.id, p]));
    let changed = false;
    profiles.forEach((p) => {
      const l = byId[p.id];
      if (l && STATUS_FIELDS.some((k) => l[k] !== p[k])) { STATUS_FIELDS.forEach((k) => { p[k] = l[k]; }); changed = true; }
    });
    if (changed) renderPeople();
  }
  if (changes.catalog) fillCatalog(changes.catalog.newValue || {});
});

// ---------------------------------------------------------------- barra de abajo: empezar / parar
function renderBar(st) {
  st = st || {};
  let title = 'Parado';
  let msg = 'Rellena los datos y pulsa «Empezar».';
  if (st.running && st.paused) { title = '⏸ En pausa: necesito tu ayuda'; msg = st.pauseReason; }
  else if (st.running && st.stage === 'SEARCHING' && st.mode === 'auto') { title = `🔎 Buscando sola (comprobaciones: ${st.checks || 0})`; msg = st.message || 'Deja abierta la pestaña de la web oficial.'; }
  else if (st.running && st.stage === 'SEARCHING') { title = '🟢 En marcha: ve a la pestaña de la web oficial y pulsa Enter'; msg = st.message || ''; }
  else if (st.running) { title = '🔔 ¡HAY CITAS! Sigue en la pestaña de la web oficial'; msg = st.message || ''; }
  else if (st.stage === 'FINISHED') { title = '✅ ¡Todas las citas reservadas!'; msg = st.message || ''; }
  else if (st.message) msg = st.message;
  $('barTitle').textContent = title;
  $('barMsg').textContent = msg;
  $('barMsg').className = 'muted';
  $('startBtn').hidden = !!st.running;
  $('stopBtn').hidden = !st.running;
  $('resumeBtn').hidden = !(st.running && st.paused);
}

function barError(text) {
  $('barTitle').textContent = '⚠️ No puedo empezar todavía';
  $('barMsg').textContent = text;
  $('barMsg').className = 'err';
}

$('startBtn').onclick = async () => {
  clearTimeout(saveTimer);
  await save(); // usar lo último que hayas escrito
  const r = await chrome.runtime.sendMessage({ type: 'START' });
  if (r && !r.ok) barError(r.error);
};
$('stopBtn').onclick = () => chrome.runtime.sendMessage({ type: 'STOP' });
$('resumeBtn').onclick = () => chrome.runtime.sendMessage({ type: 'RESUME' });
chrome.storage.onChanged.addListener((changes) => { if (changes.state) renderBar(changes.state.newValue); });
chrome.storage.local.get('state').then((d) => renderBar(d.state));

load();
