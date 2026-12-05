# Asistente de Cita Previa de Extranjería (extensión de Chrome)

Página oficial del procedimiento:
<https://mptmd.sede.gob.es/pagina?id=Extranjeria-cita-previa-extranjeria>. Su botón
«Acceder al procedimiento» lleva a <https://icp.administracionelectronica.gob.es/icpplus/index.html>,
que es la página donde empieza la extensión.

La extensión **rellena al instante** cada pantalla de la cita previa con los datos de la persona
que toca (provincia, oficina, trámite, NIE, nombre, país, teléfono, email, primera hora libre).
Está pensada para una familia: reserva una cita detrás de otra, una por persona. El botón final
**CONFIRMAR** lo pulsas siempre tú.

## Dos modos (se eligen en Opciones → «3 · Cómo buscar»)

- **Asistido**: no pulsa nada. Marca en rojo el botón siguiente con el foco puesto y tú pulsas
  **Enter**. Unos 15 segundos hasta CONFIRMAR. Úsalo cuando te avise una web de alertas
  (por ejemplo buscacita.es).
- **Automático**: da una vuelta completa él solo cada pocos minutos (3, 5, 10, 15 o 30; por
  defecto 5), a una pantalla cada 3 segundos. Cuando encuentra citas, rellena todo, suena una
  alarma (y te avisa por Telegram si lo configuras) y te deja en CONFIRMAR.

La web oficial tiene un cortafuegos que a veces responde:

> The requested URL was rejected. Please consult with your administrator.

Si eso pasa en modo automático, **la búsqueda se para y te avisa; no insiste**. Si se insiste, la
web puede bloquear tu conexión durante horas y entonces tampoco podrías pedir la cita a mano.
Espera al menos 1 hora y vuelve a empezar con más minutos entre vueltas, o usa el modo asistido.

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
2. Modo asistido: en cada pantalla de la web oficial pulsa **Enter** (o el botón marcado en rojo).
   Si no hay citas, el recuadro te ofrece **«Volver a intentar»**; no lo pulses sin parar.
3. Modo automático: deja la pestaña abierta y el ordenador encendido, con sonido y sin que entre
   en reposo. El recuadro muestra cuándo será la próxima comprobación.
4. Si hay citas, al final verás oficina, día y hora. Revísalos y pulsa **CONFIRMAR con el ratón**
   (Enter ahí no confirma, para evitar errores). Si te piden código SMS, escríbelo antes.
5. La pestaña con el justificante se queda abierta (también llega por email) y se abre otra para
   la siguiente persona.

Si la web rechaza un dato (por ejemplo un NIE mal escrito), el asistente se pausa y te lo dice.
Corrígelo en Opciones y pulsa **Reanudar**.

## Privacidad

Tus datos se guardan solo en tu ordenador (almacenamiento local de Chrome) y solo se escriben en la
web oficial. Si configuras Telegram, a Telegram solo se envía el nombre de pila y el número de
justificante.

Las citas de extranjería son **gratuitas**. No pagues nunca a nadie por una.

## Pruebas (para desarrolladores)

```bash
node test/e2e.mjs   # necesita el paquete playwright con Chromium
```

La prueba recorre una copia simulada de la web oficial (`test/mock-site.mjs`): comprueba que el
asistente rellena cada pantalla; en modo asistido, que no avanza solo y que la pantalla final no
se confirma con Enter; en modo automático, la pausa de 3 s entre pantallas, la siguiente vuelta a
los 5 minutos y que se para ante el cortafuegos; y la pausa ante datos rechazados.
