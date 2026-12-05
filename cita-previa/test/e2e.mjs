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
await context.route('https://api.telegram.org/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }));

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
    config: { ...CP.DEFAULT_CONFIG, tramite: 'toma de huellas', intervalSec: 45 },
    profiles: [
      { ...CP.emptyProfile(0), nombre: 'María Pérez Gómez', documento: 'y-1234567-z', pais: 'Venezuela', telefono: '+34 600 111 222', email: 'maria@example.com' },
      { ...CP.emptyProfile(1), nombre: 'Lucía Pérez', documento: 'Y7654321A', pais: 'Chile' }, // escrito a mano
      { ...CP.emptyProfile(2), nombre: 'Sofía Pérez', documento: 'Y12', pais: 'VENEZUELA' }, // NIE mal escrito a propósito
    ],
  });
});

// ---------------------------------------------------------------- 1) sin citas
step('Empieza: debe recorrer provincia → oficina/trámite → info → datos → solicitar → "no hay citas"');
// Se empieza desde el botón de la barra de Opciones, como lo hará la usuaria.
const opts = await context.newPage();
await opts.goto(`chrome-extension://${extId}/options.html`);
await opts.waitForSelector('[data-k="documento"]');
await opts.click('#startBtn');
await waitFor('arrancado', (x) => !!(x.state && x.state.running));
let s = await waitFor('primera comprobación sin citas', (x) => x.state.checks >= 1);
assert.equal(s.state.stage, 'SEARCHING');
assert.ok(s.state.nextCheckAt > Date.now() + 40000, 'la siguiente comprobación se programa a ~45 s');
const sedeReq = site.requests.find((q) => q.path === '/icpplustiem/citar' && q.params.sede === '99');
assert.ok(sedeReq, 'eligió "Cualquier oficina" (y sobrevivió a la recarga de la página)');
const dataReq = site.requests.find((q) => q.path === '/icpplustiem/acValidarEntrada');
assert.equal(dataReq.params.doc, 'Y1234567Z', 'NIE normalizado');
assert.equal(dataReq.params.name, 'MARÍA PÉREZ GÓMEZ');
assert.equal(dataReq.params.pais, '248');
assert.equal(dataReq.params.tramite, '4010', 'trámite de huellas del segundo grupo');
step(`OK · ${s.state.message}`);

const searchPage = await tabPage('acCitar');
if (SHOTS) {
  await searchPage.setViewportSize({ width: 1100, height: 700 });
  await searchPage.screenshot({ path: path.join(SHOTS, '1-buscando.png') });
}

// ---------------------------------------------------------------- 2) aparecen citas
step('Aparecen citas: la siguiente comprobación debe llegar hasta "Confirmar" sola');
site.available = true;
await sw.evaluate(() => self.__test.onRecheck());
s = await waitFor('pantalla de confirmar (persona 1)', (x) => x.state.stage === 'CONFIRMING');
let p1 = await tabPage('acVerificarCita');
assert.equal(await p1.isChecked('#chkTotal'), true);
assert.equal(await p1.isChecked('#enviarCorreo'), true);
assert.ok((await p1.getAttribute('#btnConfirmar', 'class')).includes('cp-highlight'));
const contactReq = site.requests.filter((q) => q.path === '/icpplustiem/acOfertarCita').at(-1);
assert.equal(contactReq.params.tel, '600111222');
assert.equal(contactReq.params.email, 'maria@example.com');
assert.equal(site.requests.filter((q) => q.path === '/icpplustiem/acVerificarCita').at(-1).params.cita, '1', 'eligió la primera hora');
assert.equal(site.bookings.length, 0, 'NO confirma sola');
step('OK · parada en Confirmar, casillas marcadas, botón resaltado, sin confirmar');
if (SHOTS) {
  await p1.setViewportSize({ width: 1100, height: 700 });
  await p1.screenshot({ path: path.join(SHOTS, '2-confirmar.png') });
}

// ---------------------------------------------------------------- 3) el usuario confirma → persona 2
step('El usuario pulsa Confirmar → se guarda el justificante y empieza la persona 2 en otra pestaña');
await p1.click('#btnConfirmar');
s = await waitFor('persona 1 reservada', (x) => x.profiles[0].status === 'booked');
assert.equal(s.profiles[0].justificante, 'JUS0000001');
s = await waitFor('persona 2 en confirmar', (x) => x.state.stage === 'CONFIRMING' && x.state.profileIdx === 1);
const lastData = site.requests.filter((q) => q.path === '/icpplustiem/acValidarEntrada').at(-1);
assert.equal(lastData.params.doc, 'Y7654321A');
assert.equal(lastData.params.pais, '206', 'CHILE escrito a mano encaja con la lista de la web');
assert.equal(site.requests.filter((q) => q.path === '/icpplustiem/acOfertarCita').at(-1).params.tel, '600111222', 'usa el teléfono de la persona 1');
const p2 = context.pages().filter((pg) => pg.url().includes('acVerificarCita')).at(-1);
await p2.click('#btnConfirmar');
s = await waitFor('persona 2 reservada', (x) => x.profiles[1].status === 'booked');
step('OK · persona 2 reservada');

// ---------------------------------------------------------------- 4) datos erróneos → pausa
step('Persona 3 tiene el NIE mal: debe pausarse y avisar en vez de insistir');
s = await waitFor('pausa por datos rechazados', (x) => x.state.paused);
assert.match(s.state.pauseReason, /rechazado/);
assert.match(s.state.pauseReason, /formato del documento/);
step(`OK · ${s.state.pauseReason}`);
const p3 = await tabPage('acEntrada');
if (SHOTS) {
  await p3.setViewportSize({ width: 1100, height: 700 });
  await p3.screenshot({ path: path.join(SHOTS, '3-pausa.png') });
}

step('Corrige el NIE y pulsa Reanudar en el panel');
await sw.evaluate(async () => {
  const { profiles } = await chrome.storage.local.get('profiles');
  profiles[2].documento = 'Z1111111K';
  await chrome.storage.local.set({ profiles });
});
await p3.locator('#cita-previa-asistente').locator('button', { hasText: 'Reanudar' }).click();
s = await waitFor('persona 3 en confirmar', (x) => x.state.stage === 'CONFIRMING' && x.state.profileIdx === 2);
const p3c = context.pages().filter((pg) => pg.url().includes('acVerificarCita')).at(-1);
await p3c.click('#btnConfirmar');
s = await waitFor('terminado', (x) => x.state.stage === 'FINISHED' && !x.state.running);
assert.deepEqual(s.profiles.map((p) => p.status), ['booked', 'booked', 'booked']);
assert.equal(site.bookings.length, 3);
step('OK · las 3 citas reservadas');

// ---------------------------------------------------------------- 5) guardar selección desde la web
step('Panel "Guardar esta selección" con el asistente parado');
const pg = await context.newPage();
await pg.goto('https://icp.administracionelectronica.gob.es/icpplustiem/citar?p=28&locale=es&sede=1');
await pg.selectOption('select[id="tramiteGrupo[1]"]', '4036');
await pg.locator('#cita-previa-asistente').locator('button', { hasText: 'Guardar esta selección' }).click();
s = await waitFor('config guardada', (x) => /RECOGIDA DE TARJETA/.test(x.config.tramite));
assert.match(s.config.oficina, /CASA CAMPO/);
step(`OK · oficina="${s.config.oficina}" trámite="${s.config.tramite}"`);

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
