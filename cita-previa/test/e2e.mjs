// Prueba de extremo a extremo: carga la extensión en Chromium y la hace
// recorrer una copia simulada de la web de cita previa (test/mock-site.mjs).
// Uso:  node test/e2e.mjs        (requiere el paquete `playwright`)
import { createRequire } from 'node:module';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createMockSite } from './mock-site.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');

const EXT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = process.env.SHOTS_DIR || '';
const site = createMockSite();
const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-e2e-'));

const context = await chromium.launchPersistentContext(userDir, {
  channel: 'chromium',
  headless: true,
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
});
await context.route('https://icp.administracionelectronica.gob.es/**', site.handle);

let [sw] = context.serviceWorkers();
if (!sw) sw = await context.waitForEvent('serviceworker');
const extId = sw.url().split('/')[2];

const getState = () => sw.evaluate(() => chrome.storage.local.get(['state', 'profiles', 'config']));
async function waitFor(desc, pred, timeout = 30000) {
  const t0 = Date.now();
  for (;;) {
    const s = await getState();
    if (pred(s)) return s;
    if (Date.now() - t0 > timeout) {
      throw new Error(`Timeout esperando: ${desc}\nstate=${JSON.stringify(s.state, null, 1)}`);
    }
    await new Promise((r) => setTimeout(r, 200));
  }
}
const tabPage = async (tabIdUrlPart) => {
  for (let i = 0; i < 50; i++) {
    const p = context.pages().filter((pg) => pg.url().includes(tabIdUrlPart)).at(-1);
    if (p) return p;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('No encuentro la pestaña ' + tabIdUrlPart);
};

const step = (m) => console.log('•', m);

// ---------------------------------------------------------------- configuración
// Espera a que onInstalled haya escrito los valores por defecto (si no, los pisaría).
await waitFor('instalación inicial', (x) => Array.isArray(x.profiles) && x.profiles.length === 3 && !!x.config);
// ---------------------------------------------------------------- 0) Opciones guarda lo que se teclea
step('Opciones: lo que se escribe en varios ratos (con guardados automáticos entre medias) se guarda entero');
{
  const o = await context.newPage();
  await o.goto(`chrome-extension://${extId}/options.html`);
  await o.waitForSelector('[data-k="nombre"]');
  const pause = () => o.waitForTimeout(700); // deja que salte el guardado automático (400 ms)
  await o.locator('[data-k="nombre"]').first().pressSequentially('Ana Prueba');
  await pause();
  await o.locator('[data-k="documento"]').first().pressSequentially('Z1234567R');
  await pause();
  await o.locator('[data-k="pais"]').first().pressSequentially('CHILE');
  await pause();
  await o.locator('[data-k="anioNac"]').first().fill('1981');
  await o.locator('[data-k="telefono"]').first().fill('600000000');
  await o.locator('[data-k="nombre"]').nth(1).pressSequentially('Hija Prueba');
  await pause();
  await o.locator('[data-k="documento"]').nth(1).pressSequentially('Y7777777B');
  await o.fill('#tramite', 'TOMA DE HUELLAS');
  await o.click('#startBtn'); // guarda lo último y arranca
  const x = await waitFor('arranque desde Opciones', (y) => !!(y.state && y.state.running));
  assert.equal(x.profiles[0].nombre, 'Ana Prueba');
  assert.equal(x.profiles[0].documento, 'Z1234567R');
  assert.equal(x.profiles[0].pais, 'CHILE');
  assert.equal(x.profiles[0].anioNac, '1981');
  assert.equal(x.profiles[0].telefono, '600000000');
  assert.equal(x.profiles[1].nombre, 'Hija Prueba');
  assert.equal(x.profiles[1].documento, 'Y7777777B');
  assert.equal(x.config.tramite, 'TOMA DE HUELLAS');
  await sw.evaluate(() => stop('fin de la prueba de Opciones'));
  for (const pg of context.pages()) if (pg.url().includes('icp.administracionelectronica')) await pg.close();
  await o.close();
  step('OK · todo guardado');
}

await sw.evaluate(async () => {
  await chrome.storage.local.set({
    state: {},
    config: { ...CP.DEFAULT_CONFIG, tramite: 'toma de huellas' },
    profiles: [
      { ...CP.emptyProfile(0), nombre: 'María Pérez Gómez', documento: 'y-1234567-z', pais: 'Venezuela', telefono: '+34 600 111 222', email: 'maria@example.com' },
      { ...CP.emptyProfile(1), nombre: 'Lucía Pérez', documento: 'Y7654321A', pais: 'Chile' }, // escrito a mano
      { ...CP.emptyProfile(2), nombre: 'Sofía Pérez', documento: 'Y12', pais: 'VENEZUELA' }, // NIE mal escrito a propósito
    ],
  });
});

// ---------------------------------------------------------------- utilidades del modo asistido
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const icpPage = () => context.pages().filter((pg) => pg.url().includes('icp.administracionelectronica')).at(-1);
const panel = (pg) => pg.locator('#cita-previa-asistente');

async function focusedHighlighted(pg) {
  try {
    return await pg.evaluate(() => !!(document.activeElement && document.activeElement.classList.contains('cp-highlight')));
  } catch (e) {
    return false; // la página está cambiando
  }
}

// Hace de persona: en cada pantalla espera a que el asistente marque y enfoque
// el botón siguiente y pulsa Enter, hasta que se cumpla `pred`.
async function enterUntil(desc, pred, timeout = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const s = await getState();
    if (pred(s)) return s;
    const pg = icpPage();
    if (pg && (await focusedHighlighted(pg))) {
      const before = pg.url();
      await pg.keyboard.press('Enter');
      await pg.waitForURL((u) => u.href !== before, { timeout: 5000 }).catch(() => {});
    }
    await sleep(200);
  }
  throw new Error(`Timeout esperando: ${desc}\nstate=${JSON.stringify((await getState()).state, null, 1)}`);
}

// ---------------------------------------------------------------- 1) empieza y NO navega solo
step('Empieza: rellena la provincia y marca «Aceptar», pero no lo pulsa');
const opts = await context.newPage();
await opts.goto(`chrome-extension://${extId}/options.html`);
await opts.waitForSelector('[data-k="documento"]');
await opts.click('#startBtn');
await waitFor('arrancado', (x) => !!(x.state && x.state.running));
let pg = await tabPage('/icpplus/index.html');
await pg.waitForFunction(() => document.activeElement && document.activeElement.id === 'btnAceptar', null, { timeout: 8000 });
assert.equal(await pg.inputValue('#form'), '/icpplustiem/citar?p=28&locale=es', 'Madrid elegida');
await sleep(2500);
assert.ok(pg.url().includes('/icpplus/index.html'), 'sigue en la misma pantalla: no ha pulsado nada');
assert.equal(site.requests.filter((q) => q.path === '/icpplustiem/citar').length, 0);
step('OK · espera a que la persona pulse Enter');

// ---------------------------------------------------------------- 2) Enter, Enter... → no hay citas
step('Pulsando Enter en cada pantalla llega a «no hay citas»');
let s = await enterUntil('sin citas', (x) => x.state.checks >= 1);
const dataReq = site.requests.find((q) => q.path === '/icpplustiem/acValidarEntrada');
assert.equal(dataReq.params.doc, 'Y1234567Z', 'NIE normalizado');
assert.equal(dataReq.params.name, 'MARÍA PÉREZ GÓMEZ');
assert.equal(dataReq.params.pais, '248');
assert.equal(dataReq.params.tramite, '4010', 'trámite de huellas del segundo grupo');
assert.ok(site.requests.some((q) => q.path === '/icpplustiem/citar' && q.params.sede === '99'), 'Cualquier oficina');
pg = await tabPage('acCitar');
await panel(pg).locator('button', { hasText: 'Volver a intentar' }).waitFor();
step(`OK · ${s.state.message}`);
if (SHOTS) {
  await pg.setViewportSize({ width: 1100, height: 700 });
  await pg.screenshot({ path: path.join(SHOTS, '1-sin-citas.png') });
}

// ---------------------------------------------------------------- 3) hay citas → hasta Confirmar
step('Hay citas: «Volver a intentar» y Enter hasta la pantalla de Confirmar');
site.available = true;
await panel(pg).locator('button', { hasText: 'Volver a intentar' }).click();
s = await enterUntil('confirmar persona 1', (x) => x.state.stage === 'CONFIRMING');
const p1 = await tabPage('acVerificarCita');
await p1.waitForSelector('#btnConfirmar.cp-highlight');
assert.equal(await p1.isChecked('#chkTotal'), true);
assert.equal(await p1.isChecked('#enviarCorreo'), true);
assert.equal(await p1.evaluate(() => document.activeElement && document.activeElement.id), '', 'Confirmar NO tiene el foco: un Enter de más no confirma');
const contactReq = site.requests.filter((q) => q.path === '/icpplustiem/acOfertarCita').at(-1);
assert.equal(contactReq.params.tel, '600111222');
assert.equal(contactReq.params.email, 'maria@example.com');
assert.equal(site.requests.filter((q) => q.path === '/icpplustiem/acVerificarCita').at(-1).params.cita, '1', 'primera hora');
assert.equal(site.bookings.length, 0, 'no confirma sola');
await p1.keyboard.press('Enter');
await sleep(800);
assert.equal(site.bookings.length, 0, 'Enter en la pantalla final tampoco confirma');
step('OK · en Confirmar, con casillas marcadas, sin confirmar');
if (SHOTS) {
  await p1.setViewportSize({ width: 1100, height: 700 });
  await p1.screenshot({ path: path.join(SHOTS, '2-confirmar.png') });
}

// ---------------------------------------------------------------- 4) confirma → persona 2
step('Clic en Confirmar → justificante guardado y persona 2 en otra pestaña');
await p1.click('#btnConfirmar');
s = await waitFor('persona 1 reservada', (x) => x.profiles[0].status === 'booked');
assert.equal(s.profiles[0].justificante, 'JUS0000001');
s = await enterUntil('confirmar persona 2', (x) => x.state.stage === 'CONFIRMING' && x.state.profileIdx === 1);
const lastData = site.requests.filter((q) => q.path === '/icpplustiem/acValidarEntrada').at(-1);
assert.equal(lastData.params.doc, 'Y7654321A');
assert.equal(lastData.params.pais, '206', 'CHILE escrito a mano encaja con la lista de la web');
assert.equal(site.requests.filter((q) => q.path === '/icpplustiem/acOfertarCita').at(-1).params.tel, '600111222', 'usa el teléfono de la persona 1');
await (await tabPage('acVerificarCita')).click('#btnConfirmar');
await waitFor('persona 2 reservada', (x) => x.profiles[1].status === 'booked');
step('OK · persona 2 reservada');

// ---------------------------------------------------------------- 5) dato erróneo → pausa
step('Persona 3 tiene el NIE mal: se pausa y lo dice');
s = await enterUntil('pausa por dato rechazado', (x) => x.state.paused);
assert.match(s.state.pauseReason, /rechazado/);
assert.match(s.state.pauseReason, /formato del documento/);
step(`OK · ${s.state.pauseReason}`);
const p3 = await tabPage('acEntrada');
await sw.evaluate(async () => {
  const { profiles } = await chrome.storage.local.get('profiles');
  profiles[2].documento = 'Z1111111K';
  await chrome.storage.local.set({ profiles });
});
await panel(p3).locator('button', { hasText: 'Reanudar' }).click();
s = await enterUntil('confirmar persona 3', (x) => x.state.stage === 'CONFIRMING' && x.state.profileIdx === 2);
await (await tabPage('acVerificarCita')).click('#btnConfirmar');
s = await waitFor('terminado', (x) => x.state.stage === 'FINISHED' && !x.state.running);
assert.deepEqual(s.profiles.map((p) => p.status), ['booked', 'booked', 'booked']);
assert.equal(site.bookings.length, 3);
step('OK · las 3 citas reservadas');

// ---------------------------------------------------------------- 6) cortafuegos
step('Si la web devuelve «The requested URL was rejected», lo explica y no reintenta');
site.blocked = true;
const before = site.requests.length;
const pb = await context.newPage();
await pb.goto('https://icp.administracionelectronica.gob.es/icpplus/index.html');
await panel(pb).getByText('La web oficial ha rechazado la petición').waitFor();
await sleep(2000);
assert.equal(site.requests.length, before + 1, 'ninguna petición extra');
if (SHOTS) {
  await pb.setViewportSize({ width: 1100, height: 600 });
  await pb.screenshot({ path: path.join(SHOTS, '3-bloqueo.png') });
}
await pb.close();
site.blocked = false;
step('OK · aviso mostrado, sin reintentos');

// ---------------------------------------------------------------- 7) guardar selección desde la web
step('Panel «Guardar esta selección» con el asistente parado');
const ps = await context.newPage();
await ps.goto('https://icp.administracionelectronica.gob.es/icpplustiem/citar?p=28&locale=es&sede=1');
await ps.selectOption('select[id="tramiteGrupo[1]"]', '4036');
await panel(ps).locator('button', { hasText: 'Guardar esta selección' }).click();
s = await waitFor('config guardada', (x) => /RECOGIDA DE TARJETA/.test(x.config.tramite));
assert.match(s.config.oficina, /CASA CAMPO/);
step(`OK · oficina="${s.config.oficina}" trámite="${s.config.tramite}"`);

// ---------------------------------------------------------------- 8) modo automático
step('Modo automático: una vuelta sola, a una pantalla cada 3 s, y la siguiente a los 5 min');
site.available = false;
await sw.evaluate(async () => {
  const { profiles, config } = await chrome.storage.local.get(['profiles', 'config']);
  profiles[0].status = 'pending';
  await chrome.storage.local.set({ profiles, config: { ...config, mode: 'auto', intervalMin: 5, tramite: 'toma de huellas', oficina: '' } });
});
const reqStart = site.requests.length;
let ra = await sw.evaluate(() => start());
assert.equal(ra.ok, true, JSON.stringify(ra));
s = await waitFor('primera vuelta automática sin citas', (x) => x.state.checks >= 1 && x.state.mode === 'auto', 60000);
const cycle = site.requests.slice(reqStart);
for (const path of ['/icpplustiem/acInfo', '/icpplustiem/acEntrada', '/icpplustiem/acValidarEntrada', '/icpplustiem/acCitar']) {
  const i = cycle.findIndex((q) => q.path === path);
  assert.ok(i > 0, 'ha pasado por ' + path);
  const gap = cycle[i].t - cycle[i - 1].t;
  assert.ok(gap >= 2500, `pausa antes de ${path}: ${gap} ms (mínimo ~3 s)`);
}
const wait = s.state.nextCheckAt - Date.now();
assert.ok(wait > 4.5 * 60000 && wait <= 5 * 60000, `siguiente vuelta en ~5 min (${Math.round(wait / 1000)} s)`);
assert.ok(await sw.evaluate(async () => !!(await chrome.alarms.get('recheck'))), 'alarma programada');
step(`OK · ${s.state.message}`);

step('Modo automático: aparecen citas → llega solo hasta Confirmar y no confirma');
site.available = true;
await sw.evaluate(() => self.__test.onRecheck());
s = await waitFor('confirmar (automático)', (x) => x.state.stage === 'CONFIRMING', 60000);
const pa = await tabPage('acVerificarCita');
await pa.waitForSelector('#btnConfirmar.cp-highlight');
assert.equal(await pa.isChecked('#chkTotal'), true);
const nBookings = site.bookings.length;
await sleep(4000);
assert.equal(site.bookings.length, nBookings, 'no confirma sola');
await pa.click('#btnConfirmar');
s = await waitFor('reservada (automático)', (x) => x.profiles[0].status === 'booked' && x.state.stage === 'FINISHED');
step('OK · reservada tras el clic en Confirmar');

step('Modo automático: si la web bloquea, se para y no programa más vueltas');
await sw.evaluate(async () => {
  const { profiles } = await chrome.storage.local.get('profiles');
  profiles[1].status = 'pending';
  await chrome.storage.local.set({ profiles });
});
site.blocked = true;
ra = await sw.evaluate(() => start());
assert.equal(ra.ok, true);
s = await waitFor('parada por bloqueo', (x) => !x.state.running && /bloqueado/.test(x.state.message), 30000);
assert.equal(await sw.evaluate(async () => !!(await chrome.alarms.get('recheck'))), false, 'sin más vueltas programadas');
const pblk = await tabPage('/icpplus/index.html');
await panel(pblk).getByText('La búsqueda automática se ha parado', { exact: false }).waitFor();
const nReq = site.requests.length;
await sleep(5000);
assert.equal(site.requests.length, nReq, 'no reintenta');
site.blocked = false;
step(`OK · ${s.state.message}`);

// ---------------------------------------------------------------- capturas del popup y opciones
if (SHOTS) {
  const ui = await context.newPage();
  await ui.setViewportSize({ width: 900, height: 1400 });
  await ui.goto(`chrome-extension://${extId}/options.html`);
  await ui.waitForTimeout(500);
  assert.equal(await ui.isVisible('#startBtn'), true, 'botón Empezar visible en Opciones');
  await ui.screenshot({ path: path.join(SHOTS, '4-opciones.png'), fullPage: true });
  await ui.setViewportSize({ width: 384, height: 760 });
  await ui.goto(`chrome-extension://${extId}/popup.html`);
  await ui.waitForTimeout(500);
  await ui.screenshot({ path: path.join(SHOTS, '5-popup.png'), fullPage: true });
}

await context.close();
console.log('\n✅ Todas las pruebas pasan');
