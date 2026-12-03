// Mantém a "Data no RP" do cabeçalho atualizada (a data muda a cada 30 minutos reais)
import { dataRP, rotuloRP, avisoRecesso } from './tempo.js';
const faixa = r => {   // faixa de recesso: aparece e some sozinha
  const t = avisoRecesso(r); let el = document.querySelector('[data-rec]');
  if (!t) { if (el) el.remove(); return; }
  if (!el) { el = document.createElement('div'); el.className = 'rec'; el.setAttribute('role', 'status'); el.setAttribute('data-rec', ''); const pg = document.querySelector('.pg'); if (pg) pg.prepend(el); }
  if (el.textContent !== t) el.textContent = t;
};
const poe = () => { const r = dataRP(Date.now()), t = rotuloRP(r); document.querySelectorAll('[data-rp] b').forEach(b => { if (b.textContent !== t) b.textContent = t; }); faixa(r); };
poe(); setInterval(poe, 15000);
