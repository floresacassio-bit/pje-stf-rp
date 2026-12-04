// Leitor de PDF da página: abre o PDF e põe as páginas, abertas, no próprio lugar (sem outra guia).
// Cada página vira uma imagem (JPEG) nítida. Usa o pdf.js que já fica em /pdfjs (módulo ES, carregado só quando há PDF).
// Uso: PJeLeitor.abre(elemento, url, aoPagina) → número de páginas.  Elementos com data-leitor="url" abrem sozinhos.
(() => {
let lib = null;
const carrega = () => lib || (lib = import('/pdfjs/pdf.min.js').then(m => { m.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.js'; return m; }));
const LARGURA = 1500;   // pixels de largura de cada página (≈ 220 dpi numa folha A4)
const jpeg = cv => new Promise(ok => cv.toBlob(b => ok(b), 'image/jpeg', 0.88));
async function abre(el, url, aoPagina) {
  const pdfjs = await carrega();
  const r = await fetch(url, { credentials: 'same-origin' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const tarefa = pdfjs.getDocument({ data: new Uint8Array(await r.arrayBuffer()) }), doc = await tarefa.promise;
  el.innerHTML = '';
  for (let n = 1; n <= doc.numPages; n++) {
    if (aoPagina) aoPagina(n, doc.numPages);
    const pg = await doc.getPage(n), v1 = pg.getViewport({ scale: 1 });
    const vp = pg.getViewport({ scale: Math.min(4, LARGURA / Math.max(1, Math.max(v1.width, v1.height * 0.7))) });
    const cv = document.createElement('canvas'); cv.width = Math.ceil(vp.width); cv.height = Math.ceil(vp.height);
    const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
    await pg.render({ canvasContext: ctx, canvas: cv, viewport: vp }).promise;
    const b = await jpeg(cv); cv.width = cv.height = 0; pg.cleanup();
    const img = document.createElement('img'); img.className = 'xp-pg'; img.alt = `Página ${n} de ${doc.numPages}`; img.src = URL.createObjectURL(b);
    el.append(img);
  }
  const total = doc.numPages;
  try { await tarefa.destroy(); } catch {}   // libera a memória; um erro aqui não invalida as páginas já feitas
  return total;
}
const falha = (el, texto, url) => { el.innerHTML = ''; const p = document.createElement('p'); p.className = 'xs-a xp-er'; p.textContent = texto + ' '; const a = document.createElement('a'); a.href = url; a.textContent = 'Abrir o arquivo'; p.append(a); el.append(p); };
window.PJeLeitor = { abre, falha };
document.querySelectorAll('[data-leitor]').forEach(el => abre(el, el.dataset.leitor).catch(e => { console.error('leitor:', e); falha(el, 'Não foi possível abrir este PDF aqui.', el.dataset.leitor); }));
})();
