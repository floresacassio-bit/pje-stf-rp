// Título de movimentação para o Discord: o site guarda os títulos em CAIXA ALTA ("INFORMAÇÕES PRESTADAS PELA ALERJ");
// aqui ele vira frase ("Informações prestadas pela ALERJ"), sem perder siglas nem nomes próprios.
// Para incluir uma sigla nova, basta acrescentá-la a SIGLAS (e um nome próprio novo a NOMES).
export const SIGLAS = ['ALERJ', 'ALESP', 'ALMG', 'AGU', 'AGE', 'PGR', 'PGE', 'PGJ', 'STF', 'STJ', 'TSE', 'TST', 'TCU', 'TCE', 'TJRJ', 'TRF', 'CGU', 'CNJ', 'CNMP', 'OAB', 'MPF', 'MPE', 'MPU', 'DPU', 'DPE', 'ADPF', 'ADI', 'ADC', 'ADO', 'ARE', 'RISTF', 'CRFB', 'CPC', 'CPP', 'CPE', 'CPI', 'CPMI', 'PEC', 'UF', 'RJ', 'SP', 'MG', 'ONU', 'OEA', 'PF', 'PRF', 'SSP', 'IBGE', 'INSS', 'FGTS', 'BNDES', 'PDT', 'PT', 'PMDB', 'PFL', 'PR', 'PSDB'];
export const NOMES = ['Rio de Janeiro', 'Nova Iguaçu', 'São Paulo', 'Minas Gerais', 'Distrito Federal', 'Brasil', 'Estado do Rio de Janeiro', 'Advogado-Geral da União', 'Advocacia-Geral da União', 'Procurador-Geral da República', 'Procuradoria-Geral da República', 'Supremo Tribunal Federal', 'Ministério Público', 'Assembleia Legislativa', 'Defensoria Pública', 'Polícia Federal', 'União'];
const ESC = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const reSiglas = new RegExp(`(?<![\\p{L}\\p{N}])(${SIGLAS.map(ESC).join('|')})(?![\\p{L}\\p{N}])`, 'giu');
const reNomes = new RegExp(`(?<![\\p{L}\\p{N}])(${NOMES.map(ESC).join('|')})(?![\\p{L}\\p{N}])`, 'giu');
export const tituloAto = t => {
  const x = String(t || '').trim().toLowerCase().replace(reNomes, m => NOMES.find(n => n.toLowerCase() === m.toLowerCase()) || m).replace(reSiglas, m => m.toUpperCase());
  return x.charAt(0).toUpperCase() + x.slice(1);
};
