// La cuenta regresiva de la página de sala llena. Va en su propio archivo porque
// la política de seguridad (public/_headers) no permite scripts en línea.
import { svgReverso } from './cartas.js';
const p = new URLSearchParams(location.search);
const razon = p.get('razon');
const ms = Math.min(24 * 3600 * 1000, Math.max(5000, Number(p.get('ms')) || 30000));
const hora = Date.now() + ms;
if (razon === 'cuota') {
  document.getElementById('titulo').textContent = 'La sala descansa por hoy';
  document.getElementById('explicacion').textContent =
    'El juego corre gratis y hoy ya se jugó todo lo que el plan gratuito permite. Las entradas se abren otra vez a las 18:00, hora de Guadalajara.';
  document.title = 'La sala descansa por hoy · Lotería';
}
const carta = document.getElementById('carta');
const cuenta = document.getElementById('cuenta');
// Una sola cuenta: la carta muestra el número grande y la línea de texto dice lo mismo con su unidad.
// La línea se reescribe solo cuando cambia lo que dice en voz alta (cada minuto, o cada 10 s al final).
const partes = (seg) => (seg >= 3600 ? [Math.ceil(seg / 3600), Math.ceil(seg / 3600) === 1 ? 'hora' : 'horas']
  : seg >= 60 ? [Math.ceil(seg / 60), Math.ceil(seg / 60) === 1 ? 'minuto' : 'minutos']
    : [seg, seg === 1 ? 'segundo' : 'segundos']);
let dicho = '';
const tic = () => {
  const seg = Math.max(0, Math.ceil((hora - Date.now()) / 1000));
  if (seg === 0) { location.assign('/'); return; }
  const [n, unidad] = partes(seg);
  carta.innerHTML = svgReverso(String(n));
  const redondeo = seg < 60 ? Math.ceil(seg / 10) * 10 : n;
  const frase = seg < 60 ? `Volvemos a intentar en menos de ${redondeo} segundos.` : `Volvemos a intentar en ${n} ${unidad}.`;
  if (frase !== dicho) { dicho = frase; cuenta.textContent = frase; }
};
tic();
setInterval(tic, 1000);
