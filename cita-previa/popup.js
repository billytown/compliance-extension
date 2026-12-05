const $ = (id) => document.getElementById(id);
const send = (msg) => chrome.runtime.sendMessage(msg);
let data = null;

function fmtTime(t) {
  return t ? new Date(t).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—';
}

function render() {
  if (!data) return;
  const st = data.state || {};
  const cfg = { ...CP.DEFAULT_CONFIG, ...(data.config || {}) };
  const profiles = (data.profiles || []).filter((p) => p.nombre || p.documento);

  const box = $('status');
  let cls = '';
  let big = 'Parado';
  if (st.running && st.paused) { cls = 'paused'; big = '⏸ En pausa: necesito tu ayuda'; }
  else if (st.running && st.stage === 'SEARCHING' && st.mode === 'auto') { cls = 'searching'; big = '🔎 Buscando citas sola…'; }
  else if (st.running && st.stage === 'SEARCHING') { cls = 'searching'; big = '🟢 En marcha: pulsa Enter en la web'; }
  else if (st.running && st.stage === 'BOOKING') { cls = 'alert'; big = '🔔 ¡HAY CITAS! Sigue pulsando Enter'; }
  else if (st.running && st.stage === 'CONFIRMING') { cls = 'alert'; big = '👉 Pulsa CONFIRMAR en la web'; }
  else if (st.stage === 'FINISHED') { cls = 'ok'; big = '✅ ¡Todas las citas reservadas!'; }
  box.className = 'status ' + cls;
  $('big').textContent = big;
  $('msg').textContent = st.paused ? st.pauseReason : st.message || 'Configura las personas y el trámite en Opciones y pulsa Empezar.';
  const left = st.nextCheckAt && st.nextCheckAt > Date.now() ? Math.ceil((st.nextCheckAt - Date.now()) / 1000) : null;
  $('meta').textContent = st.running && st.checks
    ? `Comprobaciones: ${st.checks} · última: ${fmtTime(st.lastCheckAt)}${left != null && !st.paused ? ` · próxima en ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : ''}`
    : '';
  $('silence').hidden = !(st.running && st.mode === 'auto' && (st.stage === 'BOOKING' || st.stage === 'CONFIRMING'));

  $('start').hidden = !!st.running;
  $('stop').hidden = !st.running;
  $('resume').hidden = !(st.running && st.paused);
  $('skip').hidden = !st.running;
  $('tab').hidden = !st.running;

  const ul = $('people');
  ul.innerHTML = '';
  if (!profiles.length) ul.innerHTML = '<li class="muted">Aún no hay personas. Añádelas en Opciones.</li>';
  (data.profiles || []).forEach((p, i) => {
    if (!p.nombre && !p.documento) return;
    const li = document.createElement('li');
    const name = document.createElement('div');
    name.textContent = p.nombre || '(sin nombre)';
    if (p.justificante) {
      const j = document.createElement('div');
      j.className = 'jus';
      j.textContent = 'Justificante: ' + p.justificante;
      name.appendChild(j);
    }
    const chip = document.createElement('span');
    const current = st.running && st.profileIdx === i;
    if (p.status === 'booked') { chip.className = 'chip ok'; chip.textContent = 'Reservada ✓'; }
    else if (p.status === 'skipped') { chip.className = 'chip skip'; chip.textContent = 'Saltada'; }
    else if (current) { chip.className = 'chip now'; chip.textContent = 'Ahora'; }
    else { chip.className = 'chip pend'; chip.textContent = 'Pendiente'; }
    li.append(name, chip);
    ul.appendChild(li);
  });

  $('cfg').innerHTML = '';
  const add = (k, v) => {
    const d = document.createElement('div');
    const b = document.createElement('b');
    b.textContent = v;
    d.append(k + ': ', b);
    $('cfg').appendChild(d);
  };
  add('Provincia', cfg.provincia);
  add('Oficina', cfg.oficina || 'Cualquier oficina');
  add('Trámite', cfg.tramite || '⚠️ sin elegir');
  add('Modo', cfg.mode === 'auto' ? `automático, cada ${Math.max(CP.MIN_INTERVAL_MIN, cfg.intervalMin)} min` : 'asistido (tú pulsas Enter)');

  const log = $('log');
  log.innerHTML = '';
  (st.log || []).slice(0, 12).forEach((e) => {
    const li = document.createElement('li');
    li.textContent = `${fmtTime(e.t)} · ${e.msg}`;
    log.appendChild(li);
  });
}

async function load() {
  data = await chrome.storage.local.get(['config', 'profiles', 'state']);
  render();
}

$('start').onclick = async () => {
  $('error').hidden = true;
  const r = await send({ type: 'START' });
  if (r && !r.ok) { $('error').textContent = r.error; $('error').hidden = false; }
};
$('stop').onclick = () => send({ type: 'STOP' });
$('resume').onclick = () => send({ type: 'RESUME' });
$('skip').onclick = () => { if (confirm('¿Saltar a la siguiente persona?')) send({ type: 'SKIP' }); };
$('silence').onclick = () => send({ type: 'STOP_SOUND' });
$('opts').onclick = () => chrome.runtime.openOptionsPage();
$('tab').onclick = async () => {
  const { state } = await chrome.storage.local.get('state');
  if (state && state.tabId != null) {
    const tab = await chrome.tabs.get(state.tabId).catch(() => null);
    if (tab) { await chrome.windows.update(tab.windowId, { focused: true }); await chrome.tabs.update(tab.id, { active: true }); }
  }
};

chrome.storage.onChanged.addListener(load);
setInterval(render, 1000);
load();
