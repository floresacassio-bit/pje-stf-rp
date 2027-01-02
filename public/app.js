(() => {
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const MAX_ARQ = 10 * 1024 * 1024;

// Tema claro/escuro (botão sol/lua no cabeçalho). A escolha fica salva neste navegador; sem escolha vale o tema do sistema.
{
  const raiz = document.documentElement, sis = window.matchMedia('(prefers-color-scheme: dark)');
  const atual = () => raiz.getAttribute('data-tema') === 'escuro' ? 'escuro' : 'claro';
  const aplica = t => {
    raiz.setAttribute('data-tema', t);
    const bt = $('[data-tema-alt]'), esc = t === 'escuro';
    if (bt) { const r = esc ? 'Mudar para o tema claro' : 'Mudar para o tema escuro'; bt.setAttribute('aria-label', r); bt.title = r; }
    const m = $('meta[name=theme-color]'); if (m) m.setAttribute('content', esc ? '#161d17' : '#ffffff');
  };
  const guarda = t => { try { localStorage.setItem('pje-tema', t); } catch (e) { /* sem armazenamento: vale só nesta página */ } };
  aplica(atual());
  const bt = $('[data-tema-alt]');
  if (bt) bt.addEventListener('click', () => {
    const t = atual() === 'escuro' ? 'claro' : 'escuro';
    raiz.classList.add('tm-troca'); aplica(t); guarda(t); setTimeout(() => raiz.classList.remove('tm-troca'), 450);
  });
  // Sem escolha salva, acompanha o sistema em tempo real; com escolha, a mudança em outra aba também vale aqui
  sis.addEventListener && sis.addEventListener('change', e => { let sv = null; try { sv = localStorage.getItem('pje-tema'); } catch (x) { /* ignora */ } if (sv !== 'claro' && sv !== 'escuro') aplica(e.matches ? 'escuro' : 'claro'); });
  window.addEventListener('storage', e => { if (e.key === 'pje-tema' && (e.newValue === 'claro' || e.newValue === 'escuro')) aplica(e.newValue); });
}

// Painel lateral: o botão do topo abre o menu por cima no celular e recolhe (só ícones) no computador
const side = $('#side');
if (side) {
  const ov = $('[data-ov]'), mb = $('[data-menu]'), cel = window.matchMedia('(max-width:900px)');
  const abre = v => { side.classList.toggle('open', v); ov.hidden = !v; if (cel.matches) mb.setAttribute('aria-expanded', String(v)); };
  const recolhe = v => { side.classList.toggle('mini', v); if (!cel.matches) mb.setAttribute('aria-expanded', String(!v)); };
  const ajusta = () => { abre(false); mb.setAttribute('aria-expanded', String(cel.matches ? false : !side.classList.contains('mini'))); };
  try { if (localStorage.getItem('menu-mini') === '1') recolhe(true); } catch {}
  ajusta();
  (cel.addEventListener ? cel.addEventListener('change', ajusta) : cel.addListener(ajusta));
  mb.onclick = () => {
    if (cel.matches) return abre(!side.classList.contains('open'));
    const v = !side.classList.contains('mini'); recolhe(v);
    try { localStorage.setItem('menu-mini', v ? '1' : '0'); } catch {}
  };
  ov.onclick = () => abre(false);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') abre(false); });
  side.addEventListener('click', e => { if (e.target.closest('a.ni')) abre(false); });

  // Categorias recolhíveis: lembra as que ficaram fechadas; a categoria da página atual nunca começa fechada
  let fechadas = [];
  try { fechadas = JSON.parse(localStorage.getItem('menu-grupos') || '[]'); if (!Array.isArray(fechadas)) fechadas = []; } catch {}
  const grupo = (g, fecha) => { g.classList.toggle('fechado', fecha); const b = $('.sg', g); if (b) b.setAttribute('aria-expanded', String(!fecha)); };
  $$('.sgrp[data-g]', side).forEach(g => grupo(g, fechadas.includes(g.dataset.g) && !$('.ni.on', g)));
  side.addEventListener('click', e => {
    const b = e.target.closest('.sg'); if (!b) return;
    const g = b.closest('.sgrp'), fecha = !g.classList.contains('fechado'); grupo(g, fecha);
    const f = new Set(fechadas); fecha ? f.add(g.dataset.g) : f.delete(g.dataset.g); fechadas = [...f];
    try { localStorage.setItem('menu-grupos', JSON.stringify(fechadas)); } catch {}
  });
}

// Texto colado: mantém só negrito, itálico, sublinhado, listas, parágrafos e alinhamento
const esc = t => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function limpaHtml(h) {
  const doc = new DOMParser().parseFromString(h, 'text/html');
  const peso = v => v === 'bold' || v === 'bolder' || +v >= 600;
  const anda = no => {
    let o = '';
    for (const c of no.childNodes) {
      if (c.nodeType === 3) { o += esc(c.nodeValue); continue; }
      if (c.nodeType !== 1) continue;
      const t = c.tagName, st = c.style, dentro = anda(c);
      if (['STYLE', 'SCRIPT', 'HEAD', 'TITLE', 'META', 'LINK'].includes(t)) continue;
      if (t === 'BR') { o += '<br>'; continue; }
      let tags = [];
      if (t === 'B' || t === 'STRONG') tags = st.fontWeight && !peso(st.fontWeight) ? [] : ['b'];
      else if (t === 'I' || t === 'EM') tags = st.fontStyle === 'normal' ? [] : ['i'];
      else if (t === 'U') tags = ['u'];
      else if (t === 'SPAN') tags = [peso(st.fontWeight) && 'b', st.fontStyle === 'italic' && 'i', /underline/.test(st.textDecoration + st.textDecorationLine) && 'u'].filter(Boolean);
      else if (/^H[1-6]$/.test(t)) tags = ['p', 'b'];
      else if (t === 'P' || t === 'DIV') tags = [/^(left|center|right|justify)$/.test(st.textAlign) ? t.toLowerCase() + ' style="text-align:' + st.textAlign + '"' : t.toLowerCase()];
      else if (['UL', 'OL', 'LI'].includes(t)) tags = [t.toLowerCase()];
      o += tags.map(x => '<' + x + '>').join('') + dentro + tags.reverse().map(x => '</' + x.split(' ')[0] + '>').join('');
    }
    return o;
  }
  return anda(doc.body);
}


// Mostrar/esconder blocos marcados com data-alterna="#id" (ex.: opções avançadas do lançamento de movimentação)
$$('[data-alterna]').forEach(b => {
  const alvo = $(b.dataset.alterna); if (!alvo) return;
  const rot = b.dataset.rotulo ? b.dataset.rotulo.split('|') : null;
  b.addEventListener('click', () => {
    alvo.hidden = !alvo.hidden; b.setAttribute('aria-expanded', String(!alvo.hidden));
    if (rot) { const t = $('.rt', b) || b; t.textContent = alvo.hidden ? rot[0] : rot[1]; }
  });
});
// Resumo "Como … Quando …" do lançamento de movimentação: acompanha o que a administração preencher
(() => {
  const f = $('[data-mv-como]'); if (!f) return;
  const form = f.closest('form'), q = $('[data-mv-quando]', form);
  const atualiza = () => {
    const sel = form.elements.ator, nome = (form.elements.responsavel.value || '').trim(), fn = (form.elements.funcao.value || '').trim();
    f.textContent = sel.value ? sel.options[sel.selectedIndex].text : nome ? nome + (fn ? ', ' + fn : '') : 'SISTEMA PJe';
    const d = (form.elements.data_rp.value || '').trim(), h = (form.elements.hora_rp.value || '').trim();
    q.textContent = d ? d + (h ? ' ' + h : '') + ' (RP, retroativa)' : 'agora';
  };
  ['ator', 'responsavel', 'funcao', 'data_rp', 'hora_rp'].forEach(n => form.elements[n].addEventListener('input', atualiza));
})();

// Editor de texto formatado
$$('[data-rte]').forEach(b => {
  const ed = $('.ed', b), hid = $('input[type=hidden]', b), mn = $('.mn', b), ab = $('[data-al]', b);
  $$('[data-cmd]', b).forEach(x => {
    x.addEventListener('mousedown', e => e.preventDefault());
    x.addEventListener('click', () => { ed.focus(); document.execCommand(x.dataset.cmd, false, null); if (mn) { mn.hidden = true; ab.setAttribute('aria-expanded', 'false'); } });
  });
  if (ab) {
    ab.addEventListener('mousedown', e => e.preventDefault());
    ab.addEventListener('click', () => { mn.hidden = !mn.hidden; ab.setAttribute('aria-expanded', String(!mn.hidden)); });
  }
  ed.addEventListener('paste', e => {
    const cd = e.clipboardData; if (!cd) return;
    e.preventDefault();
    const h = cd.getData('text/html');
    if (h) document.execCommand('insertHTML', false, limpaHtml(h)); else document.execCommand('insertText', false, cd.getData('text/plain'));
  });
  const f = b.closest('form'); if (f) f.addEventListener('submit', () => { hid.value = ed.innerHTML; });
});

// Polo passivo (lista com adicionar/excluir)
const req = $('#req');
if (req) {
  const lista = $('#reqs');
  const add = () => {
    const v = req.value.trim(); if (!v) return;
    const d = document.createElement('div'); d.className = 'lr';
    const s = document.createElement('span'); s.textContent = v;
    const i = document.createElement('input'); i.type = 'hidden'; i.name = 'requerido'; i.value = v;
    const x = document.createElement('button'); x.type = 'button'; x.className = 'bl'; x.textContent = 'Excluir'; x.onclick = () => d.remove();
    d.append(s, i, x); lista.append(d); req.value = '';
  };
  $('#addreq').onclick = add;
  req.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
  req.closest('form').addEventListener('submit', add);
}

// Anexos: link
$$('[data-addlink]').forEach(btn => {
  btn.onclick = () => {
    const d = document.createElement('div'); d.className = 'lk';
    d.innerHTML = '<input name="anexo_titulo" placeholder="Título" aria-label="Título do anexo"><input name="anexo_url" placeholder="Link (https://…)" aria-label="Link do anexo"><button type="button" class="bl">Remover</button>';
    $('button', d).onclick = () => d.remove();
    $(btn.dataset.addlink).append(d);
  };
});

// Anexos: arquivo (enviado em partes; fica pronto antes de protocolar/lançar)
const base64 = f => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = () => no(new Error('Não foi possível ler o arquivo.')); r.readAsDataURL(f); });
const postJson = async (url, body, txt) => {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': txt ? 'text/plain' : 'application/json' }, body: txt ? body : JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erro || 'Falha no envio do arquivo.');
  return j;
};
async function envia(f, d) {
  const st = $('.st', d), url = $('[name=anexo_url]', d), tt = $('[name=anexo_titulo]', d);
  d.dataset.estado = 'enviando'; url.value = '';
  try {
    if (f.size > MAX_ARQ) throw new Error('O arquivo excede o limite de 10 MB.');
    st.textContent = 'Preparando…';
    const ini = await postJson('/upload/iniciar', { nome: f.name, tamanho: f.size });
    const b = await base64(f), n = Math.ceil(b.length / ini.parte);
    for (let i = 0; i < n; i++) {
      st.textContent = 'Enviando… ' + Math.round(i / n * 100) + '%';
      await postJson('/upload/' + ini.id + '/' + i, b.slice(i * ini.parte, (i + 1) * ini.parte), true);
    }
    await postJson('/upload/' + ini.id + '/fim', {});
    url.value = 'arquivo:' + ini.id; d.dataset.estado = 'ok';
    if (!tt.value.trim()) tt.value = f.name.replace(/\.[^.]+$/, '');
    st.textContent = 'Arquivo enviado';
  } catch (e) { d.dataset.estado = 'erro'; st.textContent = e.message; }
}
$$('[data-addfile]').forEach(btn => {
  btn.onclick = () => {
    // data-uno: só um arquivo (ex.: o voto formatado); escolher de novo troca o anterior
    if (btn.hasAttribute('data-uno')) $$('.arq', $(btn.dataset.addfile)).forEach(x => x.remove());
    const d = document.createElement('div'); d.className = 'lk arq'; d.dataset.estado = 'vazio';
    d.innerHTML = '<input name="anexo_titulo" placeholder="Título" aria-label="Título do arquivo"><input type="hidden" name="anexo_url"><span class="st">Nenhum arquivo escolhido</span><button type="button" class="bs sel">Escolher arquivo</button><button type="button" class="bl rm">Remover</button><input type="file" hidden>';
    const fi = $('input[type=file]', d);
    $('.sel', d).onclick = () => fi.click();
    $('.rm', d).onclick = () => d.remove();
    fi.onchange = () => { if (fi.files[0]) envia(fi.files[0], d); };
    $(btn.dataset.addfile).append(d);
    fi.click();
  };
});
$$('form').forEach(f => f.addEventListener('submit', e => {
  const ruim = $$('.arq', f).find(d => d.dataset.estado !== 'ok');
  if (ruim) {
    e.preventDefault();
    $('.st', ruim).textContent = ruim.dataset.estado === 'enviando' ? 'Aguarde o envio terminar.' : 'Escolha o arquivo ou remova esta linha.';
    ruim.scrollIntoView({ block: 'center' });
  }
}));

// Classe: caixa de busca (digite e a lista vai diminuindo); "Outro" libera a escrita livre
$$('[data-cb]').forEach(cb => {
  const inp = $('.cbi', cb), lst = $('.cbl', cb), btn = $('.cba', cb), opts = $$('li', lst);
  const [hv, ho] = $$('input[type=hidden]', cb);
  let outro = cb.hasAttribute('data-livre'), ativo = -1;
  const vis = () => opts.filter(o => !o.hidden);
  const marca = i => { opts.forEach(o => o.classList.remove('on')); ativo = i; const o = vis()[i]; if (o) { o.classList.add('on'); o.scrollIntoView({ block: 'nearest' }); } };
  const abre = () => { lst.hidden = false; inp.setAttribute('aria-expanded', 'true'); };
  const fecha = () => { lst.hidden = true; inp.setAttribute('aria-expanded', 'false'); marca(-1); };
  const todos = () => opts.forEach(o => { o.hidden = false; });
  const filtra = () => { const q = norm(inp.value.trim()); opts.forEach(o => { o.hidden = !!q && o.dataset.v !== 'Outro' && !norm(o.textContent).includes(q); }); marca(-1); };
  const valida = () => inp.setCustomValidity(inp.value.trim() && !outro && !hv.value ? 'Escolha uma classe da lista.' : '');
  const avisa = () => cb.dispatchEvent(new CustomEvent('classe', { bubbles: true, detail: hv.value }));
  const escolhe = li => {
    if (li.dataset.v === 'Outro') { outro = true; hv.value = 'Outro'; ho.value = ''; inp.value = ''; fecha(); inp.focus(); }
    else { outro = false; hv.value = li.dataset.v; ho.value = ''; inp.value = li.textContent; fecha(); }
    valida(); avisa();
  };
  inp.addEventListener('input', () => {
    if (outro) { ho.value = inp.value; valida(); return; }
    hv.value = ''; filtra(); abre(); valida(); avisa();
  });
  btn.addEventListener('mousedown', e => e.preventDefault());
  btn.addEventListener('click', () => {
    if (!lst.hidden) { fecha(); return; }
    todos(); marca(-1); abre(); inp.focus();
  });
  lst.addEventListener('mousedown', e => e.preventDefault());
  lst.addEventListener('click', e => { const li = e.target.closest('li'); if (li) escolhe(li); });
  inp.addEventListener('keydown', e => {
    const v = vis();
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (outro) return;
      e.preventDefault(); if (lst.hidden) { filtra(); abre(); }
      marca(e.key === 'ArrowDown' ? Math.min(ativo + 1, vis().length - 1) : Math.max(ativo - 1, 0));
    } else if (e.key === 'Enter' && !lst.hidden) {
      e.preventDefault();
      const so = v.filter(o => o.dataset.v !== 'Outro');
      if (v[ativo]) escolhe(v[ativo]); else if (so.length === 1) escolhe(so[0]);
    } else if (e.key === 'Escape') fecha();
  });
  inp.addEventListener('blur', () => {
    fecha();
    const t = norm(inp.value.trim());
    if (!outro && t && !hv.value) { const o = opts.find(o => o.dataset.v !== 'Outro' && (norm(o.dataset.v) === t || norm(o.dataset.n) === t)); if (o) escolhe(o); }
    valida();
  });
  valida();
});

// Nomes dos polos (ativo/passivo) mudam conforme a classe escolhida
$$('form[data-polos]').forEach(f => {
  const mapa = JSON.parse(f.dataset.polos), hv = $('[data-cb] input[type=hidden]', f);
  const aplica = () => {
    const [a, p] = mapa[hv.value] || ['Requerente', 'Requerido'];
    [['a', a], ['p', p]].forEach(([k, nome]) => {
      const bloco = $('[data-polo-' + k + ']', f), lab = $('[data-lab-' + k + ']', f);
      if (lab && nome) lab.textContent = nome;
      if (bloco) { bloco.hidden = !nome; $$('input,textarea,button', bloco).forEach(x => { x.disabled = !nome; }); }
    });
  };
  f.addEventListener('classe', aplica); aplica();
});

// Barra de pesquisa
const tp = $('#tipo');
if (tp) {
  const fx = () => { $('#cls').hidden = tp.value !== 'classe_numero'; $('#q').placeholder = { classe_numero: 'Digite o número do processo (ex: 01)', numero_unico: 'Digite o número do processo', parte: 'Digite o nome da parte', advogado: 'Digite o nome do advogado' }[tp.value]; };
  tp.onchange = fx; fx();
}
$$('[data-back]').forEach(b => b.onclick = () => history.back());

// Arquivo: abre sempre em outra guia, nunca na guia atual (a guia aberta pela própria página, antes de carregar o arquivo)
document.addEventListener('click', e => {
  const a = e.target.closest && e.target.closest('a[data-arq]');
  if (!a || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  const w = window.open('about:blank', '_blank');
  if (!w) return; // bloqueado: deixa o link abrir normalmente (target="_blank")
  e.preventDefault();
  try { w.opener = null; } catch {}
  w.location.replace(a.href);
});

// Foto do ministro: recorta em quadrado, reduz para 256 px e envia como JPEG
$$('input[data-foto]').forEach(inp => inp.addEventListener('change', async () => {
  const f = inp.files[0], msg = $('.fe', inp.closest('td')); if (!f) return;
  const erro = t => { if (msg) msg.textContent = t; inp.value = ''; };
  try {
    if (msg) msg.textContent = 'Enviando…';
    const bmp = await createImageBitmap(f), lado = Math.min(bmp.width, bmp.height), N = 256;
    const cv = document.createElement('canvas'); cv.width = cv.height = N;
    const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, N, N);
    const sx = (bmp.width - lado) / 2, sy = (bmp.height - lado) * 0.15; // rosto costuma ficar no alto da foto
    cx.drawImage(bmp, sx, sy, lado, lado, 0, 0, N, N);
    const blob = await new Promise(ok => cv.toBlob(ok, 'image/jpeg', 0.88));
    const b64 = await base64(blob);
    await postJson('/admin/ministros/' + inp.dataset.foto + '/foto', b64, true);
    location.href = '/admin/ministros?ok=' + encodeURIComponent('Foto atualizada.');
  } catch (e) { erro(e && e.message && !/createImageBitmap|decode|source/i.test(e.message) ? e.message : 'Não foi possível usar esta imagem. Tente JPG ou PNG.'); }
}));

// Voto: o campo "acompanhar a divergência de" só aparece quando essa opção está marcada
$$('form[data-voto]').forEach(f => {
  const caixa = $('[data-div]', f);
  const atualiza = () => { const r = $('input[name=tipo]:checked', f); caixa.hidden = !(r && r.value === 'acompanho_div'); };
  f.addEventListener('change', atualiza); atualiza();
});

// Mostrar/ocultar os arquivos (submovimentações) de uma movimentação
$$('[data-sub]').forEach(b => b.onclick = () => {
  const abre = b.getAttribute('aria-expanded') !== 'true';
  b.setAttribute('aria-expanded', String(abre));
  $$('tr[data-m="' + b.dataset.sub + '"]').forEach(r => { r.hidden = !abre; });
});
// Confirmação antes de enviar formulários marcados com data-confirma (ex.: excluir movimentação)
$$('form[data-confirma]').forEach(f => f.addEventListener('submit', e => { if (!confirm(f.dataset.confirma)) e.preventDefault(); }));
// Protocolo em nome de autoridade: ao trocar quem protocola, o polo ativo acompanha (PGR, AGU…), se o campo não foi editado à mão
$$('select[data-autosel]').forEach(sel => {
  const f = sel.closest('form'), a = f && $('input[name=autor]', f); if (!a) return;
  let auto = a.value;
  sel.addEventListener('change', () => {
    const o = sel.selectedOptions[0], v = (o && o.dataset.autor) || '';
    if (!a.value || a.value === auto) { a.value = v; auto = v; }
  });
});
// Exportar processo: o menu fecha ao clicar fora, ao escolher uma opção ou com Esc; "Marcar todas / Limpar" na seleção
$$('details.xp').forEach(d => {
  document.addEventListener('click', e => { if (d.open && !d.contains(e.target)) d.open = false; });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && d.open) { d.open = false; $('summary', d).focus(); } });
});
$$('[data-marca]').forEach(b => { b.onclick = () => $$('input[name=seq]', b.closest('form')).forEach(i => { i.checked = b.dataset.marca === '1'; }); });
})();
