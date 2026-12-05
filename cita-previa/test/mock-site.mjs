// Simulación de las pantallas de la cita previa (icp.administracionelectronica.gob.es)
// con los mismos ids de elementos que usa la web real, para probar la extensión
// sin tocar el servicio oficial.

export function createMockSite() {
  const site = {
    available: false, // ¿hay citas?
    smsRequired: false,
    reloadOnSedeChange: true,
    requests: [], // { path, params }
    bookings: [], // datos confirmados
  };

  const page = (title, body, script = '') => `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>${title}</title></head>
<body><h1>Cita Previa Extranjería</h1>${body}<script>
function go(path, extra) {
  const q = new URLSearchParams(location.search);
  for (const [k, v] of Object.entries(extra || {})) q.set(k, v);
  location.href = path + '?' + q.toString();
}
${script}
</script></body></html>`;

  const routes = {
    '/icpplus/index.html': () =>
      page('Cita previa', `
        <label>Provincias disponibles</label>
        <select id="form" name="form">
          <option value="">Seleccione</option>
          <option value="/icpplus/citar?p=2&locale=es">Albacete</option>
          <option value="/icpplustieb/citar?p=8&locale=es">Barcelona</option>
          <option value="/icpplustiem/citar?p=28&locale=es">Madrid</option>
        </select>
        <input type="button" id="btnAceptar" value="Aceptar" onclick="if(document.getElementById('form').value) location.href=document.getElementById('form').value;">`),

    '/icpplustiem/citar': (q) => {
      const sede = q.get('sede') || '';
      return page('Madrid', `
        <label>Oficinas</label>
        <select id="sede" name="sede" onchange="${site.reloadOnSedeChange ? "go('/icpplustiem/citar', {sede: this.value})" : ''}">
          <option value="">Seleccione</option>
          <option value="99" ${sede === '99' ? 'selected' : ''}>Cualquier oficina</option>
          <option value="1" ${sede === '1' ? 'selected' : ''}>CNP-CASA CAMPO, Avda. de Portugal, s/n, Madrid</option>
          <option value="2" ${sede === '2' ? 'selected' : ''}>CNP-COMISARIA ALCALA DE HENARES, Avda. Meco, s/n</option>
        </select>
        <h2>TRÁMITES OFICINAS DE EXTRANJERÍA</h2>
        <select id="tramiteGrupo[0]" name="tramiteGrupo[0]">
          <option value="-1">Despliegue para ver trámites disponibles en esta provincia</option>
          <option value="4031">ASIGNACIÓN DE NIE</option>
        </select>
        <h2>TRÁMITES CUERPO NACIONAL DE POLICÍA</h2>
        <select id="tramiteGrupo[1]" name="tramiteGrupo[1]">
          <option value="-1">Despliegue para ver trámites disponibles en esta provincia</option>
          <option value="4036">POLICIA - RECOGIDA DE TARJETA DE IDENTIDAD DE EXTRANJERO (TIE)</option>
          <option value="4010">POLICIA-TOMA DE HUELLAS (EXPEDICIÓN DE TARJETA) Y RENOVACIÓN DE TARJETA DE LARGA DURACIÓN</option>
        </select>
        <input type="button" id="btnAceptar" value="Aceptar" onclick="send()">`,
        `function send() {
           const s0 = document.getElementById('tramiteGrupo[0]').value, s1 = document.getElementById('tramiteGrupo[1]').value;
           const t = s0 !== '-1' ? s0 : s1;
           if (t === '-1') { alert('Seleccione un trámite'); return; }
           go('/icpplustiem/acInfo', { tramite: t, sede: document.getElementById('sede').value });
         }`);
    },

    '/icpplustiem/acInfo': () =>
      page('Info', `<p>INFORMACIÓN: Para la tramitación de esta cita deberá presentar...</p>
        <input type="button" id="btnEntrar" value="Entrar" onclick="go('/icpplustiem/acEntrada')">`),

    '/icpplustiem/acEntrada': (q) =>
      page('Datos', `
        ${q.get('err') ? '<div class="mf-msg__error">El formato del documento no es correcto</div>' : ''}
        <input type="radio" id="rdbTipoDocNie" name="rdbTipoDoc" value="N.I.E." checked> N.I.E.
        <input type="radio" id="rdbTipoDocPas" name="rdbTipoDoc" value="PASAPORTE"> PASAPORTE
        <label>N.I.E.</label><input type="text" id="txtIdCitado" maxlength="9">
        <label>Nombre y apellidos</label><input type="text" id="txtDesCitado">
        <label>País de nacionalidad</label>
        <select id="txtPaisNac"><option value="">Seleccionar</option><option value="248">VENEZUELA</option><option value="239">COLOMBIA</option><option value="263">MARRUECOS</option><option value="206">CHILE</option></select>
        <input type="button" id="btnEnviar" value="Aceptar" onclick="send()">
        <input type="button" id="btnSalir" value="Salir" onclick="location.href='/icpplus/index.html'">`,
        `function send() {
           const tipo = document.getElementById('rdbTipoDocPas').checked ? 'PAS' : 'NIE';
           const doc = document.getElementById('txtIdCitado').value, name = document.getElementById('txtDesCitado').value;
           const pais = document.getElementById('txtPaisNac').value;
           if ((tipo === 'NIE' && !/^[XYZ]\\d{7}[A-Z]$/.test(doc)) || !name || !pais) { go('/icpplustiem/acEntrada', { err: 1 }); return; }
           const q = new URLSearchParams(location.search); q.delete('err');
           q.set('tipo', tipo); q.set('doc', doc); q.set('name', name); q.set('pais', pais);
           location.href = '/icpplustiem/acValidarEntrada?' + q;
         }`),

    '/icpplustiem/acValidarEntrada': () =>
      page('Menú', `
        <input type="button" id="btnEnviar" value="Solicitar Cita" onclick="go('/icpplustiem/acCitar')">
        <input type="button" id="btnConsultar" value="Consultar Citas Confirmadas">
        <input type="button" id="btnSalir" value="Salir">`),

    '/icpplustiem/acCitar': () =>
      site.available
        ? page('Oficina', `<label>Seleccione la oficina</label>
            <select id="idSede"><option value="1">CNP-CASA CAMPO, Avda. de Portugal, s/n</option></select>
            <input type="button" id="btnSiguiente" value="Siguiente" onclick="go('/icpplustiem/acVerFormulario', {idSede: document.getElementById('idSede').value})">`)
        : page('Sin citas', `<p class="mf-msg__info">En este momento no hay citas disponibles.</p>
            <p>En breve, la Oficina pondrá a su disposición nuevas citas.</p>
            <input type="button" id="btnSalir" value="Salir" onclick="location.href='/icpplus/index.html'">`),

    '/icpplustiem/acVerFormulario': () =>
      page('Contacto', `
        <label>Teléfono</label><input type="text" id="txtTelefonoCitado">
        <label>Email</label><input type="text" id="emailUNO">
        <label>Repita email</label><input type="text" id="emailDOS">
        <input type="button" id="btnSiguiente" value="Siguiente" onclick="go('/icpplustiem/acOfertarCita', {tel: txtTelefonoCitado.value, email: emailUNO.value, email2: emailDOS.value})">`),

    '/icpplustiem/acOfertarCita': () =>
      page('Citas', `<p>Seleccione una de las siguientes citas disponibles</p>
        ${[1, 2, 3].map((i) => `<div><span id="lCita_${i}">CITA ${i} Día: 1${i}/01/2027 Hora: 09:${i}0</span>
          <input type="radio" id="cita${i}" name="rdbCita" value="${i}"></div>`).join('')}
        <input type="button" id="btnSiguiente" value="Siguiente" onclick="send()">`,
        `function send() { const r = document.querySelector('input[name=rdbCita]:checked'); if (!r) { alert('Seleccione una cita'); return; } go('/icpplustiem/acVerificarCita', {cita: r.value}); }`),

    '/icpplustiem/acVerificarCita': () =>
      page('Verificar', `<p>Compruebe los datos de su cita. Se le enviará el justificante por correo.</p>
        <input type="checkbox" id="chkTotal"> Acepto
        <input type="checkbox" id="enviarCorreo"> Deseo recibir un correo
        ${site.smsRequired ? '<label>Código SMS</label><input type="text" id="txtCodigoVerificacion">' : ''}
        <input type="button" id="btnConfirmar" value="Confirmar" onclick="send()">`,
        `function send() { if (!chkTotal.checked) { alert('Debe aceptar'); return; } go('/icpplustiem/acGrabarCita', {correo: enviarCorreo.checked ? 1 : 0}); }`),

    '/icpplustiem/acGrabarCita': (q) => {
      site.bookings.push(Object.fromEntries(q));
      return page('Confirmada', `<h2>CITA CONFIRMADA</h2>
        <p>Número de justificante de cita: JUS${String(site.bookings.length).padStart(7, '0')}</p>
        <p>Nombre: ${q.get('name')}</p>`);
    },
  };

  site.handle = async (route) => {
    const url = new URL(route.request().url());
    site.requests.push({ path: url.pathname, params: Object.fromEntries(url.searchParams), t: Date.now() });
    if (site.blocked) {
      // Página del cortafuegos de la web real cuando rechaza una petición.
      return route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: '<html><head><title>Request Rejected</title></head><body>The requested URL was rejected. Please consult with your administrator.<br><br>Your support ID is: 14541277779789425132<br><br><a href="javascript:history.back();">[Go Back]</a></body></html>',
      });
    }
    const fn = routes[url.pathname];
    if (!fn) return route.fulfill({ status: 404, contentType: 'text/html', body: '<h1>404</h1>' });
    return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fn(url.searchParams) });
  };

  return site;
}
