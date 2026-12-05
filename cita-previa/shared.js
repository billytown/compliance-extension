// Código compartido entre el service worker, el content script y las páginas
// de la extensión (popup / opciones). Sin dependencias.

/* exported CP */
var CP = (function () {
  const OFFICIAL_HOST = 'icp.administracionelectronica.gob.es';

  const DEFAULT_CONFIG = {
    // Página de entrada oficial (selector de provincia). Se pasa por ella en
    // cada comprobación para que la sesión siempre sea válida.
    startUrl: 'https://icp.administracionelectronica.gob.es/icpplus/index.html',
    provincia: 'Madrid',
    oficina: '', // vacío = "Cualquier oficina"
    tramite: '', // texto (o parte) del trámite tal y como sale en la web
    intervalSec: 60,
    autoSelectSlot: true, // elegir automáticamente la primera hora libre
    motivo: '',
    telegramToken: '',
    telegramChatId: '',
  };

  const MIN_INTERVAL_SEC = 45; // no martillear la web oficial
  const BLOCKED_BACKOFF_SEC = 10 * 60;

  function emptyProfile(i) {
    return {
      id: 'p' + Date.now().toString(36) + i,
      nombre: '',
      tipoDoc: 'NIE', // NIE | PASAPORTE | DNI
      documento: '',
      pais: '',
      anioNac: '',
      caducidad: '', // yyyy-mm-dd (input date)
      telefono: '',
      email: '',
      status: 'pending', // pending | booked | skipped
      justificante: '',
      bookedAt: 0,
      bookedText: '',
    };
  }

  // Quita tildes, pasa a mayúsculas y compacta espacios: "Toma de  huellas" -> "TOMA DE HUELLAS"
  function norm(s) {
    return String(s || '')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toUpperCase();
  }

  function cleanDoc(s) {
    return String(s || '').replace(/[\s.\-_/]/g, '').toUpperCase();
  }

  function isoToEs(iso) {
    // 2027-03-09 -> 09/03/2027
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso || '');
  }

  function firstName(p) {
    return (p && p.nombre ? p.nombre.trim().split(/\s+/)[0] : '') || 'Persona';
  }

  return {
    OFFICIAL_HOST,
    DEFAULT_CONFIG,
    MIN_INTERVAL_SEC,
    BLOCKED_BACKOFF_SEC,
    emptyProfile,
    norm,
    cleanDoc,
    isoToEs,
    firstName,
  };
})();
