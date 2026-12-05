// Documento oculto que solo sirve para hacer sonar la alarma
// (los service workers de Chrome no pueden reproducir audio).
let audio = null;
let stopTimer = null;

// Genera un WAV con pitidos alternos (sin ficheros de audio externos).
function makeAlarmWav() {
  const rate = 22050;
  const pattern = [[880, 0.18], [0, 0.06], [1320, 0.18], [0, 0.06], [880, 0.18], [0, 0.06], [1320, 0.18], [0, 0.4]];
  const total = pattern.reduce((a, [, d]) => a + d, 0);
  const n = Math.floor(rate * total);
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, 'data'); v.setUint32(40, n * 2, true);
  let i = 0;
  for (const [freq, dur] of pattern) {
    const len = Math.floor(rate * dur);
    for (let k = 0; k < len && i < n; k++, i++) {
      const env = Math.min(1, k / 200, (len - k) / 200);
      const s = freq ? Math.sin((2 * Math.PI * freq * k) / rate) * 0.8 * env : 0;
      v.setInt16(44 + i * 2, s * 32767, true);
    }
  }
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
}

const url = makeAlarmWav();

chrome.runtime.onMessage.addListener((msg) => {
  if (!msg || msg.target !== 'offscreen') return;
  if (msg.type === 'PLAY') {
    if (!audio) { audio = new Audio(url); audio.loop = true; audio.volume = 1; }
    audio.currentTime = 0;
    audio.play().catch(() => {});
    clearTimeout(stopTimer);
    stopTimer = setTimeout(() => audio && audio.pause(), (msg.seconds || 20) * 1000);
  } else if (msg.type === 'STOP') {
    clearTimeout(stopTimer);
    if (audio) audio.pause();
  }
});
