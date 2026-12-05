// Código compartido entre el service worker, el content script y las páginas
// de la extensión (popup / opciones). Sin dependencias.

/* exported CP */
var CP = (function () {
  const OFFICIAL_HOST = 'icp.administracionelectronica.gob.es';

  const DEFAULT_CONFIG = {
    // Página de entrada oficial (selector de provincia): es a la que lleva el
    // botón «Acceder al procedimiento» de mptmd.sede.gob.es.
    startUrl: 'https://icp.administracionelectronica.gob.es/icpplus/index.html',
    provincia: 'Madrid',
    oficina: '', // vacío = "Cualquier oficina"
    tramite: '', // texto (o parte) del trámite tal y como sale en la web
    autoSelectSlot: true, // marcar la primera hora libre
    motivo: '',
    mode: 'asistido', // asistido | auto
    intervalMin: 5, // modo automático: minutos entre vueltas
    telegramToken: '',
    telegramChatId: '',
  };

  // Modo automático: como mínimo 3 minutos entre vueltas y unos segundos entre
  // pantallas, para no cargar la web oficial.
  const MIN_INTERVAL_MIN = 3;
  const AUTO_STEP_MS = 3000;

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
    MIN_INTERVAL_MIN,
    AUTO_STEP_MS,
    emptyProfile,
    norm,
    cleanDoc,
    isoToEs,
    firstName,
  };
})();
