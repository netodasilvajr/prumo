/*
 * rotina.js — regras da Rotina semanal (etapa G).
 *
 * A ideia é ESTIMULAR, não cobrar: metas pequenas por dia, um registro
 * rápido do que foi feito e um histórico que mostra os dias com estudo.
 * Dia sem estudo não "quebra" nada: não há sequência a perder, e dias
 * livres aparecem em cinza neutro, nunca em vermelho.
 *
 * Onde ficam os dados:
 *   config → 'rotina' = { porDia: [[texto…] × 7] (segunda = 0 … domingo = 6), diasMeta }
 *     porDia   — metas pequenas de cada dia da semana (o modelo)
 *     diasMeta — quantos dias de estudo você gostaria por semana (0 = sem meta)
 *   rotina (coleção) → um registro por dia, com id = a data 'AAAA-MM-DD':
 *     { id, data, metas: [{ id, texto, feito }], fiz, minutos }
 *     metas    — copiadas do modelo no primeiro registro do dia (mudar o
 *                modelo depois não mexe nos dias já registrados)
 *     fiz      — o que você fez (texto livre)
 *     minutos  — tempo de outros estudos (as sessões de idioma já contam sozinhas)
 *
 * Também contam como "dia com estudo": tarefas do Planejador marcadas
 * naquele dia, sessões de idioma registradas, leituras terminadas e, no
 * banco de questões, revisões feitas e simulados terminados.
 */
import { lerData, paraTexto, somarDias, hoje, DIAS_SEMANA_CURTOS } from './datas.js';
import { semanaAtual, somarSemanas, domingoDe } from './planejador.js';

export const DIAS_SEMANA = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'];
export { DIAS_SEMANA_CURTOS };

export const CONFIG_PADRAO = { porDia: [[], [], [], [], [], [], []], diasMeta: 0 };

/** Sugestão para quem está começando: metas bem pequenas. */
export const SUGESTAO = [
  ['Uma sessão de 25 minutos de estudo', 'Anotar uma coisa que aprendi'],
  ['Uma sessão de 25 minutos de estudo', 'Ler 5 páginas'],
  ['Uma sessão de 25 minutos de estudo', 'Anotar uma coisa que aprendi'],
  ['Uma sessão de 25 minutos de estudo', 'Ler 5 páginas'],
  ['Uma sessão de 25 minutos de estudo'],
  ['Revisar a semana (20 minutos)'],
  [],
];

export function normalizarConfig(c) {
  const base = { ...CONFIG_PADRAO, ...(c || {}) };
  const porDia = Array.from({ length: 7 }, (_, k) => (Array.isArray(base.porDia?.[k]) ? base.porDia[k].filter(Boolean) : []));
  return { porDia, diasMeta: Math.max(0, Math.min(7, Math.round(Number(base.diasMeta) || 0))) };
}

/** 0 = segunda … 6 = domingo. */
export const indiceDia = (texto) => (lerData(texto).getDay() + 6) % 7;

/** Os 7 dias ('AAAA-MM-DD') da semana que começa na segunda dada. */
export function diasDaSemana(semana) {
  const ini = lerData(semana);
  return Array.from({ length: 7 }, (_, k) => paraTexto(somarDias(ini, k)));
}

/** Registro de um dia ainda não salvo: as metas do modelo para aquele dia da semana. */
export function registroEmBranco(data, config) {
  return {
    id: data, data, fiz: '', minutos: '',
    // Ids fixos (data + posição): a tela e a gravação enxergam as mesmas metas antes do primeiro registro.
    metas: (config.porDia[indiceDia(data)] || []).map((texto, k) => ({ id: `${data}-${k}`, texto, feito: false })),
  };
}

export function normalizarRegistro(r) {
  return { fiz: '', minutos: '', ...r, metas: Array.isArray(r.metas) ? r.metas : [] };
}

/**
 * Tudo o que aconteceu num dia.
 *   fontes = { registros: Map(data → registro), tarefas, idiomas, leituras, questoesPorDia }
 * Devolve { data, registro, metasFeitas, metasTotal, tarefas, sessoes, leituras, questoes, minutos, estudou }
 */
export function atividadesDoDia(data, fontes) {
  const registro = fontes.registros.get(data) || null;
  const metas = registro ? registro.metas : [];
  const tarefas = (fontes.tarefas || []).filter((t) => t.feito && t.feitoEm === data);
  const sessoes = [];
  for (const i of fontes.idiomas || []) {
    for (const s of i.sessoes || []) if (s.data === data) sessoes.push({ ...s, idioma: i.nome });
  }
  const leituras = (fontes.leituras || []).filter((l) => l.status === 'lida' && l.lidaEm === data);
  // Banco de questões: revisões feitas e simulados terminados (ver questoes.js → atividadePorDia).
  const questoes = fontes.questoesPorDia?.get(data) || null;
  const fezQuestoes = Boolean(questoes && (questoes.revisadas || questoes.anotacoes || questoes.simulados.length));
  const minutosRegistro = Number(registro?.minutos) || 0;
  const minutos = minutosRegistro + sessoes.reduce((s, x) => s + (Number(x.minutos) || 0), 0);
  const metasFeitas = metas.filter((m) => m.feito).length;
  const estudou = Boolean(metasFeitas || minutosRegistro || (registro?.fiz || '').trim() || tarefas.length || sessoes.length || leituras.length || fezQuestoes);
  return { data, registro, metasFeitas, metasTotal: metas.length, tarefas, sessoes, leituras, questoes: fezQuestoes ? questoes : null, minutos, estudou };
}

/** Resumo de uma semana: { semana, dias: [atividades × 7], diasComEstudo, minutos }. */
export function resumoSemana(semana, fontes) {
  const dias = diasDaSemana(semana).map((d) => atividadesDoDia(d, fontes));
  return {
    semana, dias,
    diasComEstudo: dias.filter((d) => d.estudou).length,
    minutos: dias.reduce((s, d) => s + d.minutos, 0),
  };
}

/** As últimas n semanas (a atual primeiro). */
export function historico(fontes, n = 12) {
  const atual = semanaAtual();
  return Array.from({ length: n }, (_, k) => resumoSemana(somarSemanas(atual, -k), fontes));
}

/**
 * Frase da semana, sempre em tom positivo. Nunca fala em "atraso" ou "falha".
 *   n — dias com estudo; meta — dias desejados (0 = sem meta);
 *   restantes — dias que ainda faltam na semana (contando hoje)
 */
export function fraseSemana(n, meta, restantes) {
  if (meta > 0 && n >= meta) return n > meta ? `Você passou da sua meta de ${meta} dias. Que semana!` : 'Meta da semana alcançada. Muito bom!';
  if (meta > 0 && n > 0 && meta - n <= restantes) {
    const falta = meta - n;
    return `${falta === 1 ? 'Mais 1 dia' : `Mais ${falta} dias`} e a meta da semana está feita — sem pressa.`;
  }
  if (n === 0) return restantes > 0 ? 'Semana começando. Uma meta pequena já conta.' : 'Semana de descanso também faz parte.';
  if (n === 1) return '1 dia com estudo nesta semana. Cada dia conta.';
  return `${n} dias com estudo nesta semana. Cada dia conta.`;
}

/** Frase para uma semana do histórico (já terminada). */
export function fraseHistorico(n) {
  if (n === 0) return 'semana de descanso';
  return n === 1 ? '1 dia com estudo' : `${n} dias com estudo`;
}

/** Números para o topo do histórico (só o que soma, nada de sequência a perder). */
export function totaisHistorico(semanas) {
  const comEstudo = semanas.filter((s) => s.diasComEstudo > 0).length;
  const dias = semanas.reduce((s, x) => s + x.diasComEstudo, 0);
  const minutos = semanas.reduce((s, x) => s + x.minutos, 0);
  const melhor = semanas.reduce((m, x) => (x.diasComEstudo > m.diasComEstudo ? x : m), semanas[0] || { diasComEstudo: 0 });
  return { semanas: semanas.length, comEstudo, dias, minutos, melhor };
}

/** Dias que ainda faltam na semana, contando hoje (0 para semanas passadas, 7 para futuras). */
export function diasRestantes(semana) {
  const textoHoje = paraTexto(hoje());
  if (domingoDe(semana) < textoHoje) return 0;
  if (semana > textoHoje) return 7;
  return 7 - indiceDia(textoHoje);
}
