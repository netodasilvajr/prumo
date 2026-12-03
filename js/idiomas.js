/*
 * idiomas.js — regras de Idiomas e provas de proficiência (etapa G).
 *
 * Coleção "idiomas". Cada idioma:
 *   { id, nome, nivel, nivelAlvo, metaMinutos, foco [habilidade], notas,
 *     provas:  [{ id, nome, data, inscricaoAte, notaAlvo, notaObtida, objetivoId, local, notas,
 *                 planejadoAte }]
 *     sessoes: [{ id, data, minutos, habilidade, nota }] }
 *   metaMinutos  — meta de estudo por semana (minutos). É uma meta leve: a
 *                  tela mostra o que foi feito, nunca o que "faltou".
 *   foco         — habilidades que o plano reveza nas sessões de prática
 *   objetivoId   — objetivo (ex.: mestrado) que pede essa prova (opcional)
 *   planejadoAte — data da prova usada quando as tarefas foram geradas
 *                  (para avisar se a data mudou depois)
 *
 * Ligação com o Planejador: "Planejar até a prova" cria tarefas (origem
 * 'idioma', categoria 'idioma', com idiomaId e provaId) desta semana até a
 * semana da prova: sessões de prática toda semana (a meta semanal dividida
 * em sessões de até 1 h, revezando as habilidades), inscrição, simulados nas
 * semanas −4, −2 e −1 e a revisão do formato da prova. Registrar uma sessão
 * marca uma prática daquela semana como feita.
 */
import { listar, salvarVarios, excluirVarios, lerConfig } from './db.js';
import { lerData, paraTexto, somarDias, hoje } from './datas.js';
import {
  HORAS_PADRAO, encaixar, semanaDe, semanaAtual, somarSemanas, semanasEntre, domingoDe,
} from './planejador.js';

export const HABILIDADES = {
  leitura: 'Leitura', escuta: 'Escuta', escrita: 'Escrita', fala: 'Fala',
  gramatica: 'Gramática', vocabulario: 'Vocabulário', simulado: 'Simulado / prova antiga',
};
/** As quatro habilidades das provas de proficiência (foco padrão). */
export const FOCO_PADRAO = ['leitura', 'escuta', 'escrita', 'fala'];

/** Sugestões para o campo "prova" (dá para escrever qualquer outra). */
export const PROVAS_SUGERIDAS = [
  'IELTS Academic', 'IELTS General', 'TOEFL iBT', 'TOEFL ITP', 'Cambridge C1 Advanced', 'Duolingo English Test',
  'DELF', 'DALF', 'TCF', 'DELE', 'SIELE', 'Goethe-Zertifikat', 'TestDaF', 'CELI', 'CILS', 'JLPT', 'HSK',
  'Prova de proficiência do programa',
];
export const IDIOMAS_SUGERIDOS = ['Inglês', 'Espanhol', 'Francês', 'Alemão', 'Italiano', 'Japonês', 'Mandarim', 'Português'];
export const NIVEIS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

/** Meta padrão: 2 horas por semana. */
export const META_PADRAO = 120;

const valida = (t) => /^\d{4}-\d{2}-\d{2}$/.test(t || '');
const maior = (a, b) => (a > b ? a : b);
const menor = (a, b) => (a < b ? a : b);

export function idiomaEmBranco() {
  return { nome: '', nivel: '', nivelAlvo: '', metaMinutos: META_PADRAO, foco: [...FOCO_PADRAO], notas: '', provas: [], sessoes: [] };
}

export function provaEmBranco() {
  return { id: '', nome: '', data: '', inscricaoAte: '', notaAlvo: '', notaObtida: '', objetivoId: '', local: '', notas: '', planejadoAte: '' };
}

/** Completa campos que faltam (dados antigos ou importados). */
export function normalizarIdioma(i) {
  const base = idiomaEmBranco();
  return {
    ...base, ...i,
    foco: Array.isArray(i.foco) && i.foco.length ? i.foco : base.foco,
    provas: (i.provas || []).map((p) => ({ ...provaEmBranco(), ...p })),
    sessoes: i.sessoes || [],
  };
}

/** Provas por data (sem data por último). */
export function provasOrdenadas(i) {
  return [...(i.provas || [])].sort((a, b) => (a.data || '9').localeCompare(b.data || '9'));
}

/** A próxima prova (de hoje em diante), ou null. */
export function proximaProva(i) {
  const textoHoje = paraTexto(hoje());
  return provasOrdenadas(i).find((p) => valida(p.data) && p.data >= textoHoje) || null;
}

/** Sessões de uma semana (segunda-feira 'AAAA-MM-DD'). */
export function sessoesDaSemana(i, semana) {
  const fim = domingoDe(semana);
  return (i.sessoes || []).filter((s) => s.data >= semana && s.data <= fim);
}
export const somaMinutos = (lista) => lista.reduce((s, x) => s + (Number(x.minutos) || 0), 0);

/** Minutos das últimas n semanas (a mais antiga primeiro): [{ semana, minutos, sessoes }]. */
export function historicoSemanas(i, n = 8) {
  const atual = semanaAtual();
  const r = [];
  for (let k = n - 1; k >= 0; k--) {
    const semana = somarSemanas(atual, -k);
    const lista = sessoesDaSemana(i, semana);
    r.push({ semana, minutos: somaMinutos(lista), sessoes: lista.length });
  }
  return r;
}

/** Sessões da mais nova para a mais antiga. */
export function sessoesOrdenadas(i) {
  return (i.sessoes || []).map((s, k) => ({ s, k }))
    .sort((a, b) => (b.s.data || '').localeCompare(a.s.data || '') || b.k - a.k)
    .map(({ s }) => s);
}

/* ------------------------------------------------------------------------
 * Ligação com o Planejador
 * ---------------------------------------------------------------------- */

/** Nome curto da prova para os títulos: "IELTS Academic" ou "prova de Inglês". */
export const nomeProva = (i, p) => p.nome || `prova de ${i.nome || 'idioma'}`;

/** Tarefas do plano de uma prova (ainda sem semana: ver encaixar()). */
export function propostasDaProva(i, p) {
  const textoHoje = paraTexto(hoje());
  if (!valida(p.data) || p.data < textoHoje) return [];
  const atual = semanaAtual();
  const ultima = semanaDe(p.data);
  const nSemanas = semanasEntre(atual, ultima) + 1;
  const nome = nomeProva(i, p);
  const base = `idioma|${p.id}`;
  const propostas = [];
  const add = (chave, titulo, minutos, prazo, extra = {}) => propostas.push({
    objetivoId: p.objetivoId || '', chave: `${base}|${chave}`, titulo, categoria: 'idioma', minutos,
    prazo, ideal: atual, fixa: false, ...extra,
  });

  // Prática semanal: a meta dividida em sessões de até 1 hora, revezando as habilidades.
  const meta = Math.max(15, Number(i.metaMinutos) || META_PADRAO);
  const porSemana = Math.max(1, Math.ceil(meta / 60));
  const minutos = Math.max(10, Math.round(meta / porSemana / 5) * 5);
  const foco = (i.foco && i.foco.length ? i.foco : FOCO_PADRAO).filter((h) => HABILIDADES[h]);
  let vez = 0;
  for (let k = 0; k < nSemanas; k++) {
    const sem = somarSemanas(atual, k);
    for (let j = 0; j < porSemana; j++) {
      const h = foco[vez++ % foco.length];
      add(`pratica|${sem}|${j}`, `${i.nome}: praticar ${HABILIDADES[h].toLowerCase()}`, minutos, menor(domingoDe(sem), p.data),
        { ideal: sem, fixa: true, serie: `${base}|pratica|${j}` });
    }
  }

  // Inscrição (se ainda não tem resultado): até a data de inscrição ou 6 semanas antes.
  if (!p.notaObtida) {
    const prazo = valida(p.inscricaoAte) ? maior(p.inscricaoAte, textoHoje)
      : maior(paraTexto(somarDias(lerData(p.data), -42)), textoHoje);
    add('inscricao', `Inscrever-se: ${nome}`, 20, menor(prazo, p.data), { ideal: atual });
  }

  // Simulados completos nas semanas −4, −2 e −1 (as que ainda couberem antes da prova).
  const semanasSimulado = new Set([4, 2, 1].map((d) => somarSemanas(ultima, -d)).filter((s) => s >= atual));
  [...semanasSimulado].forEach((sem) => add(`simulado|${sem}`, `Simulado completo: ${nome}`, 150, menor(domingoDe(sem), p.data),
    { ideal: sem, fixa: true, serie: `${base}|simulado` }));

  // Formato, regras, documento e local da prova, na semana anterior.
  add('formato', `Rever formato, regras, documento e local: ${nome}`, 30, p.data,
    { ideal: maior(somarSemanas(ultima, -1), atual), fixa: true });
  return propostas;
}

/** A tarefa veio do plano desta prova e ainda pode ser refeita? */
const refazivel = (t, provaId) => t.origem === 'idioma' && t.provaId === provaId && !t.feito && !t.ajustada;

/**
 * (Re)gera as tarefas de uma prova no Planejador. Mantém as feitas e as que
 * você mexeu no Planejador. Grava e devolve { novas, removidas }.
 * Altera a prova recebida (planejadoAte) — grave o idioma depois.
 */
export async function planejarProva(i, p) {
  const tarefas = await listar('tarefas');
  const remover = tarefas.filter((t) => refazivel(t, p.id));
  const ficam = tarefas.filter((t) => !remover.includes(t));
  const chaves = new Set(ficam.map((t) => t.chave).filter(Boolean));
  const config = (await lerConfig('planejador')) || {};
  const capacidade = Math.round((Number(config.horasSemana) > 0 ? Number(config.horasSemana) : HORAS_PADRAO) * 60);
  const propostas = propostasDaProva(i, p).filter((x) => !chaves.has(x.chave));
  const novas = encaixar(propostas, ficam, capacidade).map((t) => ({
    ...t, origem: 'idioma', idiomaId: i.id, provaId: p.id,
  }));
  await excluirVarios('tarefas', remover.map((t) => t.id));
  await salvarVarios('tarefas', novas);
  p.planejadoAte = p.data;
  return { novas: novas.length, removidas: remover.length };
}

/** Tira do Planejador as tarefas ainda não feitas de uma prova (ou de todas as provas do idioma). */
export async function tirarDoPlanejador({ provaId = '', idiomaId = '' }) {
  const ids = (await listar('tarefas'))
    .filter((t) => t.origem === 'idioma' && !t.feito && (provaId ? t.provaId === provaId : t.idiomaId === idiomaId))
    .map((t) => t.id);
  await excluirVarios('tarefas', ids);
  return ids.length;
}

/** Quantas tarefas (feitas e não feitas) a prova tem no Planejador. */
export function tarefasDaProva(tarefas, provaId) {
  const lista = tarefas.filter((t) => t.origem === 'idioma' && t.provaId === provaId);
  return { total: lista.length, feitas: lista.filter((t) => t.feito).length };
}

/**
 * Depois de registrar uma sessão: marca como feita uma prática ainda aberta
 * do mesmo idioma na semana da sessão (de preferência a da mesma habilidade).
 * Devolve a tarefa marcada, ou null.
 */
export async function marcarPraticaDaSemana(i, sessao) {
  const semana = semanaDe(sessao.data);
  const abertas = (await listar('tarefas'))
    .filter((t) => t.origem === 'idioma' && t.idiomaId === i.id && t.semana === semana && !t.feito && /\|pratica\|/.test(t.chave || ''));
  if (!abertas.length) return null;
  const nomeH = (HABILIDADES[sessao.habilidade] || '').toLowerCase();
  const t = abertas.find((x) => nomeH && x.titulo.endsWith(nomeH)) || abertas[0];
  t.feito = true;
  t.feitoEm = sessao.data;
  t.atualizadoEm = new Date().toISOString();
  await salvarVarios('tarefas', [t]);
  return t;
}
