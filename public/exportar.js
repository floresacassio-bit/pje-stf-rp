// Exportar processo: abre cada PDF anexado e põe as páginas, abertas, no lugar do anexo (para sair no PDF final).
// Quem abre os PDFs é o /leitor.js (carregado antes deste).
(() => {
const alvos = [...document.querySelectorAll('[data-pdf]')];
if (!alvos.length) return;
const st = document.getElementById('xp-st'), btn = document.querySelector('[data-print][data-espera]');
const msg = t => { if (st) st.textContent = t; };
const libera = () => { if (btn) { btn.disabled = false; btn.removeAttribute('data-espera'); } };
(async () => {
  let feitos = 0, paginas = 0, erros = 0;
  for (const el of alvos) {
    msg(`Preparando os arquivos em PDF: ${feitos} de ${alvos.length}…`);
    try {
      const total = await PJeLeitor.abre(el, el.dataset.pdf, (n, t) => msg(`Preparando os arquivos em PDF: ${feitos} de ${alvos.length} (página ${n} de ${t})…`));
      paginas += total;
      const t = document.querySelector(`[data-pgs="${el.dataset.ax}"]`); if (t) t.textContent = `(${total} pág.)`;
    } catch (e) { console.error('exportar:', e); erros++; PJeLeitor.falha(el, 'Não foi possível abrir este PDF.', el.dataset.pdf); }
    feitos++;
  }
  msg(erros ? `Pronto, com ${erros} arquivo(s) que não abriram (ficaram como link). ${paginas} página(s) incluída(s).` : `Pronto: ${alvos.length} arquivo(s) em PDF, ${paginas} página(s). Já pode imprimir / salvar em PDF.`);
  libera();
})();
})();
