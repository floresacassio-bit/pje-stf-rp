// Tema claro/escuro: roda no <head>, antes da página aparecer, para não piscar.
// Vale a escolha salva no navegador; sem escolha, segue o tema do sistema.
(function () {
  var t = null;
  try { t = localStorage.getItem('pje-tema'); } catch (e) { /* armazenamento bloqueado */ }
  if (t !== 'claro' && t !== 'escuro') t = window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'escuro' : 'claro';
  document.documentElement.setAttribute('data-tema', t);
})();
