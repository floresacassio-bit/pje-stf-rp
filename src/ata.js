import { html, raw, limpa, limpaDoc } from './util.js';
import { dataRP } from '../public/tempo.js';
import { pagina, voltar, NUM, generoMin, nomeClasse } from './layout.js';
import { tc, lista, dadosProcesso, cabecalhoPadrao, esc } from './despacho.js';

// ---------- Ata da sessão virtual ----------
// Gerada dos próprios dados da sessão (pauta, votos, placar), no padrão das atas do Plenário Virtual do STF:
// título com número e período, "Ata da Nª (por extenso) sessão virtual…", composição com o Presidente,
// JULGAMENTOS agrupados por relator (MIN. NOME) e, em cada processo, identificação, partes e "Decisão:".
// Não há tabela própria: a composição é congelada em sessoes.composicao quando a sessão é encerrada,
// e o placar de cada item já fica guardado em pauta.placar.

const UN = ['', 'primeira', 'segunda', 'terceira', 'quarta', 'quinta', 'sexta', 'sétima', 'oitava', 'nona'];
const DZ = ['', 'décima', 'vigésima', 'trigésima', 'quadragésima', 'quinquagésima', 'sexagésima', 'septuagésima', 'octogésima', 'nonagésima'];
export const ordinalF = n => n >= 1 && n <= 99 ? (DZ[Math.floor(n / 10)] + (n % 10 && n >= 10 ? ' ' : '') + UN[n % 10]).trim() : String(n);

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const dd = n => n === 1 ? '1º' : String(n);
const dmy = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ''); return m ? { a: +m[1], m: +m[2], d: +m[3] } : null; };
// "3 a 10 de outubro de 2025" / "30 de novembro a 7 de dezembro de 2026" / com anos diferentes por extenso
export function periodoExtenso(ini, fim) {
  const a = dmy(ini), b = dmy(fim);
  if (!a && !b) return '';
  if (!a || !b) { const x = a || b; return `${dd(x.d)} de ${MESES[x.m - 1]} de ${x.a}`; }
  if (a.a === b.a && a.m === b.m) return a.d === b.d ? `${dd(a.d)} de ${MESES[a.m - 1]} de ${a.a}` : `${dd(a.d)} a ${dd(b.d)} de ${MESES[a.m - 1]} de ${a.a}`;
  if (a.a === b.a) return `${dd(a.d)} de ${MESES[a.m - 1]} a ${dd(b.d)} de ${MESES[b.m - 1]} de ${a.a}`;
  return `${dd(a.d)} de ${MESES[a.m - 1]} de ${a.a} a ${dd(b.d)} de ${MESES[b.m - 1]} de ${b.a}`;
}
// A ata é um documento do RP: o período é o da sessão de fato (da abertura da votação ao encerramento) e vira data de RP.
// Enquanto a sessão não for encerrada, o término é a previsão cadastrada (23:59 do último dia). Se uma ponta cair numa pausa do relógio, fica a data real.
const isoRP = r => `${r.ano}-${String(r.mes).padStart(2, '0')}-${String(r.dia).padStart(2, '0')}`;
const z2 = n => String(n).padStart(2, '0');
export function sessaoRP(s) {
  const conv = (ms, real) => { const r = Number.isFinite(ms) ? dataRP(ms) : null; return r ? { iso: isoRP(r), ano: r.ano, hora: `${z2(r.h)}:${z2(r.m)}` } : { iso: real || null, ano: null, hora: '' }; };
  const t0 = s.aberta_em ? Date.parse(s.aberta_em) : s.inicio ? Date.parse(`${s.inicio}T00:00:00-03:00`) : NaN;
  const t1 = s.encerrada_em ? Date.parse(s.encerrada_em) : s.fim ? Date.parse(`${s.fim}T23:59:00-03:00`) : NaN;
  const a = conv(t0, s.inicio), b = conv(t1, s.fim);
  return { ...s, inicio: a.iso, fim: b.iso, hIni: a.hora, hFim: b.hora, ano: a.ano || b.ano || s.ano };
}
const dataCurta = s => { const x = dmy(s); return x ? `${x.d}.${x.m}.${x.a}` : ''; };
const dataBR = s => { const x = dmy(s); return x ? `${String(x.d).padStart(2, '0')}/${String(x.m).padStart(2, '0')}/${x.a}` : ''; };

// ---------- Nomes ----------
const fem = m => generoMin(m.nome) === 'f';
const nomeM = m => tc(m.nome);
const titulo = m => (fem(m) ? 'Ministra ' : 'Ministro ') + nomeM(m);
// "o Ministro A" / "a Ministra B" / "os Ministros A e B" / "as Ministras A e B"
function artigo(arr, prep = '') {
  if (!arr.length) return '';
  const f = arr.every(fem), pl = arr.length > 1;
  const art = prep === 'de' ? (pl ? (f ? 'das' : 'dos') : (f ? 'da' : 'do')) : prep === 'pelo' ? (pl ? (f ? 'pelas' : 'pelos') : (f ? 'pela' : 'pelo')) : (pl ? (f ? 'as' : 'os') : (f ? 'a' : 'o'));
  return `${art} ${pl ? (f ? 'Ministras' : 'Ministros') : (f ? 'Ministra' : 'Ministro')} ${lista(arr.map(nomeM))}`;
}
// Concorda o particípio com o grupo: Vencido / Vencida / Vencidos / Vencidas
const flex = (base, arr) => base + (arr.length > 1 ? (arr.every(fem) ? 'as' : 'os') : (arr[0] && fem(arr[0]) ? 'a' : 'o'));
const relTxt = rel => rel && fem(rel) ? 'Relatora' : 'Relator';
const doRel = rel => rel && fem(rel) ? 'da Relatora' : 'do Relator';
const orgaoDe = o => o === 'Plenário' ? { de: 'do Plenário', nome: 'Plenário', a: 'o' } : { de: 'da ' + o, nome: o, a: 'a' };

// ---------- Texto da decisão de um item ----------
// it: linha da pauta; p: placar; votos: votos do item; mapa: id → ministro; ms: todos os ministros; s: sessão
const COM_REL = ['acompanho', 'ressalvas'], DIV = ['diverjo', 'acompanho_div'];
const frase = t => { const x = String(t || '').trim(); return /[.!?…]$/.test(x) ? x : x + '.'; };
export function decisao({ it, p, votos, mapa, ms, s }) {
  const rel = mapa.get(it.relator_id), ref = it.tipo === 'referendo';
  const por = it.por_id ? mapa.get(it.por_id) : null;
  const ordenados = votos.filter(v => mapa.has(v.ministro_id)).sort((x, y) => x.id - y.id);
  const quem = tipos => ordenados.filter(v => tipos.includes(v.tipo)).map(v => mapa.get(v.ministro_id));
  const impedidos = ordenados.filter(v => v.tipo === 'impedido').map(v => mapa.get(v.ministro_id)), suspeitos = ordenados.filter(v => v.tipo === 'suspeito').map(v => mapa.get(v.ministro_id));
  const ress = quem(['ressalvas']);
  const abre = ordenados.find(v => v.tipo === 'diverjo'), abridor = abre && mapa.get(abre.ministro_id);
  const unan = p.d === 0 ? 'por unanimidade' : 'por maioria';
  const impTxt = [impedidos.length ? `${flex('Impedid', impedidos)} ${artigo(impedidos)}.` : '', suspeitos.length ? `${flex('Suspeit', suspeitos)} ${artigo(suspeitos)}.` : ''].filter(Boolean);
  const periodo = `${orgaoDe(s.orgao).nome}, Sessão Virtual de ${dataCurta(s.inicio)}${s.fim ? ' a ' + dataCurta(s.fim) : ''}.`;
  const fecha = (partes, comPeriodo = true) => [...partes, ...impTxt, comPeriodo && s.inicio ? periodo : ''].filter(Boolean).join(' ');

  if (it.status === 'julgado') {
    const res = it.resultado;
    if (res === 'relator') {
      const venc = quem(DIV), oRel = rel && fem(rel) ? 'a Relatora' : 'o Relator';
      return fecha([
        ref ? `O Tribunal, ${unan}, referendou a medida cautelar, nos termos ${doRel(rel)}, que propôs: “${frase(it.proposta)}”` : `O Tribunal, ${unan}, acompanhou ${oRel}, que propôs: “${frase(it.proposta)}”`,
        venc.length ? `${flex('Vencid', venc)} ${artigo(venc)}.` : '',
        ress.length ? `Com ressalvas de entendimento ${artigo(ress, 'de')}.` : '',
      ]);
    }
    if (res === 'divergencia') {
      const outros = quem(COM_REL), venc = [rel, ...outros].filter(Boolean), oRel = rel && fem(rel) ? 'a Relatora' : 'o Relator';
      return fecha([
        `O Tribunal, por maioria, ${ref ? 'não referendou a medida cautelar, ' : ''}nos termos do voto ${artigo(abridor ? [abridor] : [], 'de')}, que inaugurou a divergência. ${flex('Vencid', venc)} ${oRel}${outros.length ? ' e ' + artigo(outros) : ''}.`,
        abridor ? `Redator${fem(abridor) ? 'a' : ''} para o acórdão: ${titulo(abridor)}.` : '',
        ref ? 'Cessa a eficácia da medida a partir desta decisão, preservados os atos praticados.' : '',
      ]);
    }
    if (res === 'sem_quorum') {
      return fecha([`O Tribunal não alcançou a maioria absoluta de ${p.maioria} votos exigida (${p.a} × ${p.d}). ${ref ? 'A medida cautelar não foi ratificada e cessa a sua eficácia a partir desta decisão.' : 'Proclama-se a não declaração, sem eficácia vinculante, permanecendo a norma em vigor.'}`]);
    }
    if (res === 'empate') return fecha([`Empate na votação (${p.a} × ${p.d}). Proclamada a decisão mais favorável ao réu ou ao paciente.`]);
    return fecha(['Julgamento concluído.']);
  }
  if (it.status === 'adiado') {
    if (it.resultado === 'adiado') return fecha([`O julgamento não foi concluído: ${rel && fem(rel) ? 'a Relatora' : 'o Relator'} não apresentou proposta de voto. O processo continua liberado para nova pauta.`]);
    if (it.resultado === 'aguardando') return fecha([`A maioria absoluta de ${p.maioria} votos exigida não foi alcançada (${p.a} × ${p.d}) e ainda havia ministros sem voto. O julgamento aguarda a composição plena, e o processo continua liberado para nova pauta.`]);
    if (it.resultado === 'empate') return fecha([`Empate na votação (${p.a} × ${p.d}). O julgamento fica adiado para a sessão ordinária seguinte, convocados os ministros ausentes.`]);
    return fecha(['Julgamento adiado.']);
  }
  if (it.status === 'vista') return fecha([por ? `Pediu vista dos autos ${artigo([por])}.` : 'Pedido de vista.', 'Aguardam os demais Ministros.']);
  if (it.status === 'destacado') return fecha([por ? `Destacado ${artigo([por], 'pelo')}, o julgamento foi retirado do ambiente virtual e prosseguirá em sessão presencial.` : 'Destacado, o julgamento foi retirado do ambiente virtual.']);
  if (it.status === 'retirado') return fecha(['Retirado de pauta pela Presidência.']);
  // em julgamento (sessão ainda aberta ou agendada)
  if (!it.proposta) return fecha([`Julgamento em andamento. Aguarda-se a proposta de voto ${doRel(rel)}.`], false);
  const pend = ms.filter(m => (m.status === 'ativo') && m.id !== it.relator_id && !ordenados.some(v => v.ministro_id === m.id));
  return fecha([`Julgamento em andamento (${p.a} × ${p.d}).`, pend.length ? `Aguardam o voto ${artigo(pend, 'de')}.` : 'Votaram todos os Ministros; a sessão ainda não foi encerrada.'], false);
}

// ---------- Rotas ----------
const TIPOS_PRES = { determinacao: 'Determinação da Presidência', retificacao: 'Correção de erro material', providencia: 'Outra providência da Presidência' };
// Data e hora de RP de um instante real (sem data real: se o relógio do RP estiver parado, diz isso em vez de mostrar outra data)
const rpHora = iso => { const r = iso ? dataRP(Date.parse(iso)) : null; return r ? `${z2(r.dia)}/${z2(r.mes)}/${r.ano} às ${z2(r.h)}:${z2(r.m)}` : ''; };
const paras = t => String(t).split(/\n+/).filter(Boolean).map(l => html`<p class="at-ptx">${l}</p>`);
export function registraAta(app, d) {
  const { ministrosTodos, verItem, nomeSessao, garanteSessoes, placarDe, STSESSAO, tag, falha, volta, log, agora } = d;
  // Só a Presidência do STF (ministro presidente) registra determinações na ata; nem a administração faz isso
  const presidente = u => !!(u && u.ministro && u.ministro.presidente);
  const sigla = c => String(c).replace(/[^A-Za-z0-9 .\-]/g, '').toUpperCase();

  app.post('/sessoes/:id/ata/presidencia', async c => {
    const u = c.get('u'), db = c.env.DB; if (!presidente(u)) return c.text('Acesso negado: só a Presidência do Tribunal registra determinações na ata.', 403);
    await garanteSessoes(db); const sid = parseInt(c.req.param('id'), 10), url = `/sessoes/${sid}/ata`;
    const s = await db.prepare('SELECT * FROM sessoes WHERE id=?').bind(sid).first(); if (!s) return falha(c, 'Sessão não encontrada.');
    const b = await c.req.parseBody(), tipo = Object.hasOwn(TIPOS_PRES, b.tipo) ? b.tipo : 'determinacao';
    const texto = String(b.texto || '').replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    if (texto.length < 5) return falha(c, 'Escreva o texto da determinação.');
    if (texto.length > 2000) return falha(c, 'O texto passou de 2000 caracteres. Resuma ou divida em mais de um registro.');
    let pid = null; if (b.pauta_id) { const it = await db.prepare('SELECT id FROM pauta WHERE id=? AND sessao_id=?').bind(parseInt(b.pauta_id, 10), sid).first(); if (!it) return falha(c, 'O processo escolhido não está na pauta desta sessão.'); pid = it.id; }
    await db.prepare('INSERT INTO ata_pres(sessao_id,pauta_id,tipo,texto,autor_id,autor_nome,quando) VALUES(?,?,?,?,?,?,?)').bind(sid, pid, tipo, texto, u.ministro.id, u.ministro.nome, agora()).run();
    await log(c, 'ata: ' + TIPOS_PRES[tipo].toLowerCase(), `sessão ${s.numero}-${s.ano}${pid ? ' · item ' + pid : ''}: ${texto.slice(0, 120)}`);
    return volta(c, url, 'Registrado na ata, com o seu nome e a data. O registro não pode ser editado; se for preciso, torne-o sem efeito.');
  });
  app.post('/sessoes/:id/ata/presidencia/:rid/anular', async c => {
    const u = c.get('u'), db = c.env.DB; if (!presidente(u)) return c.text('Acesso negado: só a Presidência do Tribunal mexe nos registros da ata.', 403);
    await garanteSessoes(db); const sid = parseInt(c.req.param('id'), 10), url = `/sessoes/${sid}/ata`, rid = parseInt(c.req.param('rid'), 10);
    const r = await db.prepare('SELECT * FROM ata_pres WHERE id=? AND sessao_id=?').bind(rid, sid).first(); if (!r) return falha(c, 'Registro não encontrado.');
    if (r.anulada_em) return volta(c, url, '', 'Este registro já foi tornado sem efeito.');
    const b = await c.req.parseBody(), motivo = String(b.motivo || '').trim().slice(0, 300);
    await db.prepare('UPDATE ata_pres SET anulada_em=?, anulada_por=?, anulada_motivo=? WHERE id=?').bind(agora(), u.ministro.nome, motivo, rid).run();
    await log(c, 'ata: registro tornado sem efeito', `sessão ${sid} · registro ${rid}${motivo ? ': ' + motivo : ''}`);
    return volta(c, url, 'Registro tornado sem efeito. Ele continua aparecendo na ata, riscado, com a data e o seu nome.');
  });

  app.get('/sessoes/:id/ata', async c => {
    const u = c.get('u'), db = c.env.DB; await garanteSessoes(db);
    const s = await db.prepare('SELECT * FROM sessoes WHERE id=?').bind(parseInt(c.req.param('id'), 10)).first();
    if (!s) return pagina(c, 'Sessão não encontrada', 'Sessões virtuais', html`<div class="cd">Sessão não encontrada.</div>`, 404);
    const itens = (await db.prepare('SELECT i.*, p.numero, p.classe, p.assunto, p.sigilo, p.relator_id, p.perfil_id, p.liminar FROM pauta i JOIN processos p ON p.id=i.processo_id WHERE i.sessao_id=? ORDER BY i.ordem').bind(s.id).all()).results;
    const votos = (await db.prepare('SELECT v.* FROM votos v JOIN pauta i ON i.id=v.pauta_id WHERE i.sessao_id=? ORDER BY v.id').bind(s.id).all()).results;
    const ms = await ministrosTodos(db), mapa = new Map(ms.map(m => [m.id, m]));
    const enc = s.status === 'encerrada', org = orgaoDe(s.orgao), sx = sessaoRP(s);

    // Composição: congelada no encerramento; antes disso, os ministros ativos e quem já votou
    let comp = null; try { comp = s.composicao ? JSON.parse(s.composicao) : null; } catch { comp = null; }
    if (!Array.isArray(comp)) comp = ms.filter(m => m.status === 'ativo' || votos.some(v => v.ministro_id === m.id) || itens.some(i => i.relator_id === m.id)).map(m => ({ id: m.id, nome: m.nome, presidente: m.presidente ? 1 : 0 }));
    comp = comp.slice().sort((a, b) => (b.presidente ? 1 : 0) - (a.presidente ? 1 : 0) || a.id - b.id);
    const compTxt = comp.map(m => tc(m.nome) + (m.presidente ? ' (Presidente)' : ''));

    // Itens por relator (como os separadores "MIN. NOME" da ata do STF)
    const ordemRel = comp.map(m => m.id); for (const i of itens) if (!ordemRel.includes(i.relator_id)) ordemRel.push(i.relator_id);
    const grupos = ordemRel.map(rid => ({ rid, its: itens.filter(i => i.relator_id === rid) })).filter(g => g.its.length);

    // Íntegra dos votos: o que o ministro apresentou (documento formatado no editor ou texto digitado) vai na ata, como lido em sessão
    const chave = (pid, mid) => pid + ':' + mid;
    const docs = new Map((await db.prepare('SELECT d.* FROM voto_docs d JOIN pauta i ON i.id=d.pauta_id WHERE i.sessao_id=?').bind(s.id).all()).results.map(x => [chave(x.pauta_id, x.ministro_id), x]));
    const anexos = new Map((await db.prepare('SELECT a.*, f.mime FROM voto_anexos a JOIN pauta i ON i.id=a.pauta_id LEFT JOIN arquivos f ON f.id=a.arquivo_id WHERE i.sessao_id=?').bind(s.id).all()).results.map(x => [chave(x.pauta_id, x.ministro_id), x]));
    const corpoDoc = j => { try { return limpaDoc(String(JSON.parse(j).corpo || '')).replace(/<p class="d-vt">[^]*?<\/p>/, ''); } catch { return ''; } };
    const TIPO_V = { acompanho: 'acompanha o Relator', ressalvas: 'acompanha o Relator com ressalvas', diverjo: 'divergência', acompanho_div: 'acompanha a divergência' };
    // Voto em arquivo: entra na ata a íntegra (PDF em páginas, imagem aberta), não um link
    let nPdf = 0;
    const anexoAta = a => {
      const url = '/arquivo/' + a.arquivo_id, pdf = a.mime === 'application/pdf', img = /^image\/(jpeg|png|gif|webp)$/.test(a.mime || '');
      const corpo = pdf ? (nPdf++, `<div class="at-pdf" data-pdf="${url}" data-ax="a${a.id}"><p class="xs-a no-print">Carregando o voto em arquivo…</p></div><noscript><p class="xs-a">O voto em arquivo só abre aqui com o JavaScript ligado. <a href="${url}">Abrir o PDF</a></p></noscript>`)
        : img ? `<img class="xp-img" src="${url}" alt="${esc(a.titulo)}">`
        : `<p class="at-anx">Voto juntado em arquivo (${esc(a.titulo)}), em formato que não pode ser aberto aqui.</p>`;
      return `<div class="at-ax">${corpo}</div>`;
    };
    const semTexto = (v, m, relId) => {
      const rel = mapa.get(relId), oRel = rel && fem(rel) ? 'a Relatora' : 'o Relator', ele = titulo(m);
      const f = v.tipo === 'acompanho' ? `acompanha ${oRel}`
        : v.tipo === 'ressalvas' ? `acompanha ${oRel}, com ressalvas`
        : v.tipo === 'diverjo' ? `diverge d${oRel}`
        : (() => { const a = mapa.get(v.acompanha_id); return a ? `acompanha a divergência inaugurada ${fem(a) ? 'pela' : 'pelo'} ${titulo(a)}` : 'acompanha a divergência'; })();
      return `<p>${esc(ele)} ${f}.</p>`;
    };
    const integraDe = (it, vs, relM) => {
      const L = [], conteudo = (pid, mid, texto) => {
        const d = docs.get(chave(pid, mid)), a = anexos.get(chave(pid, mid));
        const h = d ? corpoDoc(d.estado) : texto ? limpa(texto) : '';
        return (h || '') + (a ? anexoAta(a) : '');
      };
      if (relM) {
        const rel = limpa(it.relatorio || ''), vt = conteudo(it.id, relM.id, it.voto);
        if (!rel.trim() && !vt.trim() && it.proposta) L.push({ tit: `Voto ${doRel(relM)}, ${titulo(relM)}`, h: `<p>${esc(titulo(relM))} propõe: “${esc(frase(it.proposta))}”</p>` });
        if (rel.trim() || vt.trim()) L.push({ tit: `${rel.trim() ? 'Relatório e voto' : 'Voto'} ${doRel(relM)}, ${titulo(relM)}`, h: (rel.trim() ? '<p class="at-sub">Relatório</p>' + rel : '') + (vt.trim() ? (rel.trim() ? '<p class="at-sub">Voto</p>' : '') + vt : '') });
      }
      for (const v of vs.slice().sort((x, y) => x.id - y.id)) {
        const m = mapa.get(v.ministro_id); if (!m || m.id === it.relator_id) continue;
        if (!TIPO_V[v.tipo]) continue;   // impedido/suspeito não votam: já constam na decisão
        // Voto só no botão (sem texto) também vai para a ata, com a frase padrão do que foi votado: é voto igual aos demais
        const h = conteudo(it.id, m.id, v.texto) || semTexto(v, m, it.relator_id);
        L.push({ tit: `Voto d${fem(m) ? 'a' : 'o'} ${titulo(m)} (${TIPO_V[v.tipo] || v.tipo})`, h });
      }
      return L;
    };
    const integra = (it, vs, relM) => { const L = integraDe(it, vs, relM); return L.length ? html`<div class="at-int"><p class="at-ih">Íntegra dos votos</p>${L.map(e => html`<p class="at-vh">${e.tit}</p><div class="d-corpo at-vt">${raw(e.h)}</div>`)}</div>` : ''; };
    const blocos = [];
    for (const g of grupos) {
      const relM = mapa.get(g.rid);
      const itensHtml = [];
      for (const it of g.its) {
        const vs = votos.filter(v => v.pauta_id === it.id && mapa.has(v.ministro_id));
        const p = placarDe(it, vs, ms), ver = verItem(u, it);
        const tit = `${nomeClasse(it.classe)} ${NUM(it.numero)}`;
        const refTxt = it.tipo === 'referendo' ? html`<p class="at-ref">Referendo de medida cautelar</p>` : '';
        if (!ver) {
          itensHtml.push(html`<div class="at-it"><p class="at-tit">${tit}</p>${refTxt}<div class="d-lin"><span class="d-rot">Proced.</span><span class="d-val">Distrito Federal</span></div><p class="at-dec"><b>Decisão:</b> Processo sob segredo de justiça. O conteúdo da decisão é restrito aos ministros, às partes e à administração.</p></div>`);
          continue;
        }
        const proc = await db.prepare('SELECT p.*, m.nome AS relator FROM processos p LEFT JOIN ministros m ON m.id=p.relator_id WHERE p.id=?').bind(it.processo_id).first();
        const dp = await dadosProcesso(db, proc);
        const linhas = [{ k: 'Proced.', v: 'Distrito Federal' }, ...cabecalhoPadrao(proc, dp, proc.relator || '', relM && fem(relM) ? 'f' : 'm')];
        itensHtml.push(html`<div class="at-it"><p class="at-tit">${tit}</p>${refTxt}${linhas.map(l => html`<div class="d-lin"><span class="d-rot">${l.k}</span><span class="d-val">${l.v}</span></div>`)}<p class="at-dec"><b>Decisão:</b> ${decisao({ it, p, votos: vs, mapa, ms, s: sx })}</p>
${integra(it, vs, relM)}</div>`);
      }
      blocos.push(html`<div class="at-rel"><span>MIN. ${relM ? tc(relM.nome) : '–'}</span></div>${itensHtml}`);
    }

    // Determinações da Presidência: acréscimos separados do texto gerado, com autoria e data; quem não vê o processo (segredo) não vê o texto
    const pres = (await db.prepare('SELECT * FROM ata_pres WHERE sessao_id=? ORDER BY id').bind(s.id).all()).results, ehPres = presidente(u);
    const rotItem = r => { const it = r.pauta_id && itens.find(i => i.id === r.pauta_id); return it ? `${nomeClasse(it.classe)} ${NUM(it.numero)}` : ''; };
    const blocoPres = pres.length ? html`<div class="at-pres"><p class="at-jul">Determinações da Presidência</p><p class="at-pnota">Acréscimos registrados pela Presidência do Tribunal. Não fazem parte do texto gerado pelo sistema a partir dos votos e do resultado.</p>${pres.map(r => {
      const it = r.pauta_id && itens.find(i => i.id === r.pauta_id), vis = !it || verItem(u, it), onde = rotItem(r), quando = rpHora(r.quando), qa = rpHora(r.anulada_em);
      return html`<div class="at-pe${r.anulada_em ? ' anul' : ''}"><p class="at-pt"><b>${TIPOS_PRES[r.tipo] || r.tipo}</b>${onde ? html` · ${onde}` : ''}${r.anulada_em ? html` <span class="at-pa">(tornada sem efeito)</span>` : ''}</p>${vis ? paras(r.texto) : html`<p class="at-ptx">Registro sobre processo sob segredo de justiça. O conteúdo é restrito.</p>`}<p class="at-pm">Registrada por ${titulo({ nome: r.autor_nome })}, Presidente do Tribunal${quando ? ' em ' + quando : ''}.${r.anulada_em ? html` Tornada sem efeito por ${titulo({ nome: r.anulada_por || r.autor_nome })}${qa ? ' em ' + qa : ''}${r.anulada_motivo && vis ? ': ' + r.anulada_motivo : ''}.` : ''}</p>${ehPres && !r.anulada_em ? html`<form class="no-print at-an" method="post" action="/sessoes/${s.id}/ata/presidencia/${r.id}/anular" data-confirma="Tornar este registro sem efeito? Ele continua aparecendo na ata, riscado, com o seu nome e a data."><input name="motivo" maxlength="300" placeholder="Motivo (opcional)" aria-label="Motivo"><button class="bs">Tornar sem efeito</button></form>` : ''}</div>`;
    })}</div>` : '';
    const formPres = ehPres ? html`<details class="cd no-print at-form"><summary>Registrar determinação da Presidência</summary><form method="post" action="/sessoes/${s.id}/ata/presidencia" style="margin-top:12px" data-confirma="Registrar na ata? O registro não poderá ser editado nem apagado, só tornado sem efeito."><label>Tipo<select name="tipo">${Object.entries(TIPOS_PRES).map(([k, v]) => html`<option value="${k}">${v}</option>`)}</select></label><label>Processo (opcional)<select name="pauta_id"><option value="">Toda a sessão</option>${itens.map(i => html`<option value="${i.id}">${nomeClasse(i.classe)} ${NUM(i.numero)}</option>`)}</select></label><label>Texto<textarea name="texto" rows="4" maxlength="2000" required placeholder="Ex.: Comunique-se imediatamente ao Presidente da República e ao Presidente da Assembleia Nacional, independentemente da publicação do acórdão."></textarea></label><p class="nt">Fica registrado na ata com o seu nome e a data, separado do texto gerado pelo sistema. O registro não pode ser editado nem apagado: só pode ser tornado sem efeito, e continua aparecendo riscado. Vale para ata provisória e definitiva e não reabre a sessão.</p><button class="btn">Registrar na ata</button></form></details>` : '';
    const num = `${sx.numero}-${sx.ano}`, per = periodoExtenso(sx.inicio, sx.fim);
    const cabHtml = html`<div class="at-cab"><p class="at-t1">Sessão virtual ${org.de} ${num}</p>${sx.inicio || sx.fim ? html`<p class="at-t2">Do período de ${dataBR(sx.inicio)}${sx.hIni ? ' ' + sx.hIni : ''}${sx.fim ? ' a ' + dataBR(sx.fim) + (sx.hFim ? ' ' + sx.hFim : '') : ''}</p>` : ''}<p class="at-t3">Ata de julgamento</p><p class="at-t4">${org.nome} · Sessão virtual</p>${enc ? '' : html`<p class="at-prov">Ata provisória: a sessão ainda não foi encerrada</p>`}</div>`;
    const abertura = `Ata da ${sx.numero}ª (${ordinalF(sx.numero)}) sessão virtual ${org.de} do Supremo Tribunal Federal${per ? ', realizada no período de ' + per : ''}.`;
    const corpo = html`<style>@page{size:A4;margin:3.9cm 2cm 2.5cm 4cm;@top-left{content:"SESSÃO VIRTUAL ${raw(org.nome === 'Plenário' ? 'DO PLENÁRIO' : 'DA ' + sigla(org.nome).toUpperCase())} ${raw(num)}";font:700 10.4pt 'PJe Pagella',serif;vertical-align:top;padding-top:2.2cm}@bottom-right{content:counter(page);font:10.4pt 'PJe Pagella',serif;vertical-align:top;padding-top:.5cm}}@page :first{margin-top:3.5cm;@top-left{content:none}@bottom-right{content:none}}</style>
<div class="edr ata-pg"><div class="eb-acoes no-print">${voltar(`/sessoes/${s.id}`, 'Voltar à sessão', `${s.numero}-${s.ano}`)}<span class="sp"></span><span class="eb-st">${nomeSessao(s)} · ${s.orgao} · ${tag(...STSESSAO[s.status])}</span><button type="button" class="btn" data-print ${nPdf ? raw('data-espera disabled') : ''}>Imprimir / salvar em PDF</button></div>
${nPdf ? html`<p class="xp-st no-print" id="xp-st" role="status">Abrindo os votos em arquivo (${nPdf})… o botão de imprimir libera quando terminar.</p>` : ''}
${enc ? '' : html`<p class="nt no-print">A ata é montada com o que já foi votado e é atualizada até o encerramento. Depois que a presidência encerra a sessão, ela passa a ser definitiva.</p>`}
<p class="nt no-print">Para gerar o PDF: clique em “Imprimir / salvar em PDF”, escolha “Salvar como PDF” e desmarque “Cabeçalhos e rodapés”.</p>
<div class="folha-wrap"><div class="folha"><div class="doc ata">${cabHtml}
<p class="at-ab">${abertura}</p>
<p class="at-comp"><b>Composição:</b> Ministros ${lista(compTxt)}.</p>
<p class="at-jul">Julgamentos</p>
${blocos.length ? blocos : html`<p class="at-vazio">Nenhum processo foi incluído em pauta nesta sessão.</p>`}
${blocoPres}</div></div>${formPres}</div></div>`;
    return pagina(c, `Ata – ${nomeSessao(s)}`, 'Ata da sessão', corpo, 200, { h1: '', crumb: html`<a href="/sessoes">Sessões virtuais</a> › <a href="/sessoes/${s.id}">${nomeSessao(s)}</a> › Ata`, css: ['/editor.css'], js: nPdf ? ['/editor.js', '/leitor.js', '/exportar.js'] : ['/editor.js'], wide: true });
  });
}
