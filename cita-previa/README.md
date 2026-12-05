# Asistente de Cita Previa de Extranjería (extensión de Chrome)

Página oficial del procedimiento:
<https://mptmd.sede.gob.es/pagina?id=Extranjeria-cita-previa-extranjeria>. Su botón
«Acceder al procedimiento» lleva a <https://icp.administracionelectronica.gob.es/icpplus/index.html>,
que es la página donde empieza la extensión.

La extensión **rellena al instante** cada pantalla de la cita previa con los datos de la persona
que toca (provincia, oficina, trámite, NIE, nombre, país, teléfono, email, primera hora libre) y
**marca en rojo el botón siguiente con el foco puesto**: solo tienes que pulsar **Enter**. Está
pensada para una familia: reserva una cita detrás de otra, una por persona.

## Por qué no navega sola

La web oficial tiene un cortafuegos que rechaza la navegación automática. Muestra este aviso:

> The requested URL was rejected. Please consult with your administrator.

Si se insiste, puede bloquear tu conexión durante horas y entonces tampoco podrías pedir la cita a
mano. Por eso el asistente **no pulsa ningún botón por ti** y no intenta esquivar ese bloqueo. Lo
que ahorra tiempo de verdad es no tener que escribir nada: con el asistente pasas por todas las
pantallas en unos 15 segundos pulsando Enter.

Para saber **cuándo** hay citas, usa una web de avisos (por ejemplo buscacita.es). Cuando te avise,
pulsa «Empezar».

## Instalación

1. Descarga y descomprime la carpeta `cita-previa`.
2. En Chrome abre `chrome://extensions`.
3. Activa **Modo de desarrollador** (arriba a la derecha).
4. Pulsa **Cargar descomprimida** y elige la carpeta `cita-previa` (la que tiene `manifest.json`).
5. Se abre la página de **Opciones**. Fija el icono en la barra (icono del puzle → chincheta).

Para actualizar: copia los archivos nuevos **dentro de la misma carpeta**, reemplazando los viejos,
y pulsa ↻ en la tarjeta de la extensión en `chrome://extensions`. Tus datos se conservan.

## Configuración

1. **Personas**: nombre y apellidos como en el documento, tipo de documento, número y país de
   nacionalidad. Si tu país no sale en la lista, escríbelo a mano (p. ej. `CHILE`). Teléfono y
   email basta con ponerlos en la persona 1.
2. **Trámite**: por ejemplo `TOMA DE HUELLAS`. Lo más seguro es elegirlo en la web oficial y pulsar
   **«Guardar esta selección»** en el recuadro del asistente.
3. **Oficina**: vacía = «Cualquier oficina» (más posibilidades).

## Uso

1. Pulsa **«▶ Empezar»** (abajo en Opciones o en el icono de la extensión).
2. En cada pantalla de la web oficial, pulsa **Enter** (o el botón marcado en rojo).
3. Si no hay citas, el recuadro te ofrece **«Volver a intentar»**. No lo pulses sin parar:
   espera a un aviso o deja pasar un rato.
4. Si hay citas, al final verás oficina, día y hora. Revísalos y pulsa **CONFIRMAR con el ratón**
   (Enter ahí no confirma, para evitar errores). Si te piden código SMS, escríbelo antes.
5. La pestaña con el justificante se queda abierta (también llega por email) y se abre otra para
   la siguiente persona.

Si la web rechaza un dato (por ejemplo un NIE mal escrito), el asistente se pausa y te lo dice.
Corrígelo en Opciones y pulsa **Reanudar**.

## Privacidad

Tus datos se guardan solo en tu ordenador (almacenamiento local de Chrome) y solo se escriben en la
web oficial. La extensión no envía nada a ningún otro sitio.

Las citas de extranjería son **gratuitas**. No pagues nunca a nadie por una.

## Pruebas (para desarrolladores)

```bash
node test/e2e.mjs   # necesita el paquete playwright con Chromium
```

La prueba recorre una copia simulada de la web oficial (`test/mock-site.mjs`): comprueba que el
asistente rellena cada pantalla, que no avanza solo, que la pantalla final no se confirma con
Enter, la pausa ante datos rechazados y el aviso del cortafuegos.
