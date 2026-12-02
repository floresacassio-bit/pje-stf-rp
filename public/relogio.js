// Mantém a "Data no RP" do cabeçalho atualizada (a data muda a cada 30 minutos reais)
import { dataRP, fmtRP } from './tempo.js';
const poe = () => { const r = dataRP(Date.now()), t = r ? fmtRP(r) : 'tempo parado'; document.querySelectorAll('[data-rp] b').forEach(b => { if (b.textContent !== t) b.textContent = t; }); };
poe(); setInterval(poe, 15000);
