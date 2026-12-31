// Sorteio de relator com compensação de carga entre ministros JOGADORES.
// Carga = processos que o ministro relata e que lhe foram distribuídos (ou redistribuídos) dentro da janela (padrão 7 dias reais).
// Cada processo a mais que o jogador mais leve reduz o peso do jogador por `fator` (padrão 0,5). NPCs têm peso fixo e não entram na conta.
export const FATOR_PADRAO = 0.5, DIAS_PADRAO = 7, DEGRAUS_MAX = 6;   // com fator 0,5, no máximo 6 degraus: o peso nunca cai abaixo de 1/64

// cargas: Map(ministro_id -> n). Devolve Map(ministro_id -> { carga, peso, base }) só dos ativos.
export function calculaPesos(ministros, cargas, pesos, fator = FATOR_PADRAO) {
  const ativos = ministros.filter(m => m.status === 'ativo'), jog = ativos.filter(m => m.tipo === 'jogador');
  const carga = m => cargas.get(m.id) || 0, min = jog.length ? Math.min(...jog.map(carga)) : 0;
  const f = Number.isFinite(fator) && fator > 0 && fator <= 1 ? fator : FATOR_PADRAO;
  return new Map(ativos.map(m => {
    const base = m.tipo === 'jogador' ? pesos.jogador : pesos.npc;
    const peso = m.tipo === 'jogador' ? base * Math.pow(f, Math.min(carga(m) - min, DEGRAUS_MAX)) : base;
    return [m.id, { carga: carga(m), peso, base }];
  }));
}

// Processos distribuídos a cada ministro dentro da janela. A data da distribuição é a da autuação, ou a da última REDISTRIBUÍDO.
export async function cargasRecentes(db, dias = DIAS_PADRAO, agora = Date.now()) {
  const desde = new Date(agora - dias * 864e5).toISOString();
  const r = await db.prepare("SELECT p.relator_id id, COUNT(*) n FROM processos p WHERE p.relator_id IS NOT NULL AND COALESCE((SELECT MAX(a.quando) FROM andamentos a WHERE a.processo_id=p.id AND a.titulo='REDISTRIBUÍDO'), p.autuado_em) >= ? GROUP BY p.relator_id").bind(desde).all();
  return new Map(r.results.map(x => [x.id, x.n]));
}
