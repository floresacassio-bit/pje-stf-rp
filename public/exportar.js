// Exportar processo: abre cada PDF anexado e põe as páginas, abertas, no lugar do anexo (para sair no PDF final).
// Cada página vira uma imagem (JPEG) nítida; o leitor de PDF (pdf.js) é o mesmo que fica em /pdfjs.
(() => {
const alvos = [...document.querySelectorAll('[data-pdf]')];
if (!alvos.length) return;
const st = document.getElementById('xp-st'), btn = document.querySelector('[data-print][data-espera]');
const msg = t => { if (st) st.textContent = t; };
const libera = () => { if (btn) { btn.disabled = false; btn.removeAttribute('data-espera'); } };
const falha = (el, t) => { el.innerHTML = ''; const p = document.createElement('p'); p.className = 'xs-a xp-er'; p.textContent = t + ' '; const a = document.createElement('a'); a.href = el.dataset.pdf; a.textContent = 'Abrir o arquivo'; p.append(a); el.append(p); };
// O leitor de PDF (pdf.js) é um módulo ES: carregado aqui, só quando há PDF na exportação
let pdfjsLib = null;
(async () => {
try { pdfjsLib = await import('/pdfjs/pdf.min.js'); pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.js'; } catch { pdfjsLib = null; }
if (!pdfjsLib) {
  alvos.forEach(el => falha(el, 'Não foi possível carregar o leitor de PDF.'));
  msg('Não foi possível carregar o leitor de PDF. Os arquivos ficaram como link.'); libera(); return;
}
const LARGURA = 1500;   // pixels de largura de cada página (≈ 220 dpi numa folha A4)
const jpeg = cv => new Promise(ok => cv.toBlob(b => ok(b), 'image/jpeg', 0.88));
  let feitos = 0, paginas = 0, erros = 0;
  for (const el of alvos) {
    const num = el.dataset.ax;
    msg(`Preparando os arquivos em PDF: ${feitos} de ${alvos.length}…`);
    try {
      const r = await fetch(el.dataset.pdf, { credentials: 'same-origin' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const tarefa = pdfjsLib.getDocument({ data: new Uint8Array(await r.arrayBuffer()) }), doc = await tarefa.promise;
      el.innerHTML = '';
      for (let n = 1; n <= doc.numPages; n++) {
        msg(`Preparando os arquivos em PDF: ${feitos} de ${alvos.length} (página ${n} de ${doc.numPages})…`);
        const pg = await doc.getPage(n), v1 = pg.getViewport({ scale: 1 });
        const vp = pg.getViewport({ scale: Math.min(4, LARGURA / Math.max(1, Math.max(v1.width, v1.height * 0.7))) });
        const cv = document.createElement('canvas'); cv.width = Math.ceil(vp.width); cv.height = Math.ceil(vp.height);
        const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
        await pg.render({ canvasContext: ctx, canvas: cv, viewport: vp }).promise;
        const b = await jpeg(cv); cv.width = cv.height = 0; pg.cleanup();
        const img = document.createElement('img'); img.className = 'xp-pg'; img.alt = `Página ${n} de ${doc.numPages}`; img.src = URL.createObjectURL(b);
        el.append(img); paginas++;
      }
      const t = document.querySelector(`[data-pgs="${num}"]`); if (t) t.textContent = `(${doc.numPages} pág.)`;
      try { await tarefa.destroy(); } catch {}   // libera a memória; um erro aqui não invalida as páginas já feitas
    } catch (e) { console.error('exportar:', e); erros++; falha(el, 'Não foi possível abrir este PDF.'); }
    feitos++;
  }
  msg(erros ? `Pronto, com ${erros} arquivo(s) que não abriram (ficaram como link). ${paginas} página(s) incluída(s).` : `Pronto: ${alvos.length} arquivo(s) em PDF, ${paginas} página(s). Já pode imprimir / salvar em PDF.`);
  libera();
})();
})();
