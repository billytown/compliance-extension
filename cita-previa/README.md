# Asistente de Cita Previa de Extranjería (extensión de Chrome)

Página oficial del procedimiento:
<https://mptmd.sede.gob.es/pagina?id=Extranjeria-cita-previa-extranjeria>. Su botón
«Acceder al procedimiento» lleva a <https://icp.administracionelectronica.gob.es/icpplus/index.html>,
que es la página donde empieza la extensión.

Vigila la web **oficial** de cita previa (`icp.administracionelectronica.gob.es`) y, en
cuanto aparecen huecos, **rellena los datos de cada persona en segundos** y te deja en la
pantalla final con el botón **CONFIRMAR** marcado. Está pensada para una familia: tú y tus
hijas (o las personas que añadas). Reserva una cita detrás de otra.

## Por qué es más rápido que una web de avisos

Una web de avisos te dice «hay citas» y luego tienes que abrir la web oficial, elegir
provincia, oficina, trámite, escribir el NIE, nombre, país, teléfono, email… Eso son 1–2
minutos y las citas de Madrid desaparecen en segundos.

Esta extensión ya está **dentro** de la web oficial, en tu navegador: cuando detecta citas
hace todo eso sola (unos 5–10 segundos), elige la primera hora libre, marca las casillas y
suena una alarma. Tú solo pulsas **CONFIRMAR** (y metes el código SMS si te lo piden).
Después empieza sola con la siguiente persona en otra pestaña.

## Instalación (5 minutos)

1. Descarga y descomprime la carpeta `cita-previa`.
2. En Chrome abre `chrome://extensions`.
3. Activa **Modo de desarrollador** (arriba a la derecha).
4. Pulsa **Cargar descomprimida** y elige la carpeta `cita-previa`.
5. Se abrirá la página de **Opciones**. Fija el icono en la barra (icono del puzzle → chincheta).

## Configuración

1. **Personas**: nombre y apellidos tal y como están en el documento, tipo de documento
   (NIE / pasaporte), número, país de nacionalidad. Teléfono y email basta con ponerlos en la
   persona 1. Si la web pide año de nacimiento o caducidad de la tarjeta, rellénalos también.
2. **Trámite y oficina** (lo más fiable):
   - Abre la web oficial, elige **Madrid** y pulsa Aceptar.
   - Elige la oficina (o «Cualquier oficina») y tu trámite en los desplegables.
   - Pulsa **«Guardar esta selección»** en el recuadro del asistente (abajo a la derecha).
3. **Avisos**: pulsa «Probar alarma». Opcional: aviso al móvil por Telegram (pasos en Opciones).

## Uso

- Pulsa el icono de la extensión → **Empezar a buscar**. Se abre una pestaña con la web oficial.
- Deja esa pestaña abierta y el ordenador encendido, con sonido. No hace falta mirarla.
- Cuando haya citas: alarma + notificación + la pestaña se pone delante. Revisa los datos y
  pulsa **CONFIRMAR**. La pestaña con el justificante se queda abierta: guárdalo o imprímelo
  (también te llega por email).
- Si algo falla (por ejemplo la web rechaza un NIE), el asistente **se pausa y te avisa** en vez
  de insistir. Corrige el dato en Opciones y pulsa **Reanudar**.

## Lo que hace y lo que no

- Comprueba como mucho cada 45 s (por defecto 60 s), como una persona dándole a recargar. La web
  oficial bloquea temporalmente a quien hace demasiadas peticiones; si eso ocurre, el asistente
  espera 10 minutos solo.
- **No** resuelve captchas ni se salta ninguna protección: si la web te pide un captcha o el
  código SMS, lo haces tú.
- **No** pulsa el botón final «Confirmar»: una cita con datos equivocados no te sirve y puede
  impedirte pedir otra.
- Tus datos se guardan solo en tu ordenador (almacenamiento local de Chrome) y solo se escriben
  en la web oficial. A Telegram solo se envía el nombre de pila y el número de justificante.
- Las citas de extranjería son **gratuitas**. No pagues nunca a nadie por una.

## Aviso importante

Esta extensión se ha probado de principio a fin contra una **copia simulada** de la web oficial
(`test/mock-site.mjs`), con los mismos identificadores de campos que usa la web real. Si la web
oficial cambia algún paso, el asistente se pausará y te avisará; en ese caso puedes seguir a mano
en la misma pestaña.

## Pruebas (para desarrolladores)

```bash
node test/e2e.mjs   # necesita el paquete playwright con Chromium
```
