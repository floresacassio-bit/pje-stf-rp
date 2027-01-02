// Galeria de autos acautelados: desenha a 1ª página de cada PDF como capa do cartão (pdf.js em /pdfjs, carregado só quando há PDF).
// Elementos com data-capa="url-do-pdf" recebem um <canvas>; feito um de cada vez, só quando o cartão aparece na tela.
(() => {
const alvos = [...document.querySelectorAll('[data-capa]')]; if (!alvos.length) return;
let lib = null;
const carrega = () => lib || (lib = import('/pdfjs/pdf.min.js').then(m => { m.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.js'; return m; }));
const LARGURA = 480;
const fila = []; let rodando = false;
async function capa(el) {
  const pdfjs = await carrega();
  const r = await fetch(el.dataset.capa, { credentials: 'same-origin' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const tarefa = pdfjs.getDocument({ data: new Uint8Array(await r.arrayBuffer()) }), doc = await tarefa.promise;
  const pg = await doc.getPage(1), v1 = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: LARGURA / v1.width });
  const cv = document.createElement('canvas'); cv.width = Math.ceil(vp.width); cv.height = Math.ceil(vp.height);
  const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
  await pg.render({ canvasContext: ctx, canvas: cv, viewport: vp }).promise;
  pg.cleanup(); const n = doc.numPages; try { await tarefa.destroy(); } catch {}
  el.innerHTML = ''; el.append(cv);
  if (n > 1) { const b = document.createElement('i'); b.className = 'gc-n'; b.textContent = n + ' págs.'; el.append(b); }
}
async function roda() {
  if (rodando) return; rodando = true;
  while (fila.length) { const el = fila.shift(); try { await capa(el); } catch (e) { console.error('capa:', e); } }
  rodando = false;
}
const ver = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { ver.unobserve(e.target); fila.push(e.target); } roda(); }, { rootMargin: '200px' });
alvos.forEach(el => ver.observe(el));
})();
