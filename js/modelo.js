/*
 * modelo.js — nomes e regras compartilhados entre as telas.
 *
 * Um "objetivo" é qualquer coisa que você está preparando. Há três tipos:
 *   mestrado  — candidatura a mestrado (instituição, linhas, docentes, idioma…)
 *   concurso  — concurso público (edital, cargo, banca, matérias com peso,
 *               simulados, questões erradas com revisão espaçada)
 *   livre     — tema livre (qualquer outro estudo, com data-alvo opcional)
 *
 * Campos comuns a todos:
 *   id, tipo, nome, instituicao, regiao ('brasil'|'exterior'), pais,
 *   prazo ('AAAA-MM-DD'), prazoEstimado, eventos [{titulo, data}], linkEdital,
 *   status, cicloAlvo, aConfirmar, fonte, notas,
 *   checklist [{id, secao, titulo, feito, prazo, nota, …}] (ver checklist.js)
 * Mestrado: area, idioma, proficiencia, linhas [texto], docentes [{nome, tema, link}],
 *   taxas, bolsas, documentos, vagas, requisitos [texto]
 * Concurso: cargo, banca, dataProva, taxas, documentos, vagas, requisitos [texto],
 *   materias [{nome, peso}], simulados [{data, acertos, total, obs}],
 *   erros [{id, materia, assunto, data, revisoes, ultimaRevisao}]
 * Livre: descricao, usaQuestoes (mostra o banco de questões, etapa I)
 * Banco de questões e simulados: coleções próprias (ver questoes.js).
 */
import { lerData, paraTexto, somarDias, hoje } from './datas.js';

export const TIPOS = {
  mestrado: 'Candidatura a mestrado',
  concurso: 'Concurso público',
  livre: 'Tema livre',
};

/** Nome curto do tipo, para etiquetas. */
export const TIPOS_CURTOS = { mestrado: 'Mestrado', concurso: 'Concurso', livre: 'Tema livre' };

/** Status: as chaves são as mesmas para todos os tipos; os nomes mudam conforme o tipo. */
const STATUS_POR_TIPO = {
  mestrado: { interesse: 'Interesse', preparando: 'Preparando', inscrito: 'Inscrito', resultado: 'Resultado' },
  concurso: { interesse: 'Interesse', preparando: 'Estudando', inscrito: 'Inscrito', resultado: 'Resultado' },
  livre: { interesse: 'Planejado', preparando: 'Estudando', resultado: 'Concluído' },
};
export function statusDoTipo(tipo) {
  return STATUS_POR_TIPO[tipo] || STATUS_POR_TIPO.mestrado;
}
/** Todos os status (para o filtro da lista). */
export const STATUS = { interesse: 'Interesse / planejado', preparando: 'Preparando / estudando', inscrito: 'Inscrito', resultado: 'Resultado / concluído' };

export const REGIOES = {
  brasil: 'Brasil',
  exterior: 'Exterior',
};

/** Como o campo principal de data se chama em cada tipo. */
export const ROTULO_PRAZO = {
  mestrado: 'Prazo de inscrição',
  concurso: 'Fim das inscrições',
  livre: 'Data-alvo',
};

/** O que vai no campo "instituição" em cada tipo (o tema livre não usa). */
export const ROTULO_INSTITUICAO = { mestrado: 'Instituição', concurso: 'Órgão', livre: '' };

/** Objetivo vazio do tipo escolhido, usado ao cadastrar um novo. */
export function objetivoEmBranco(tipo = 'mestrado') {
  const comum = {
    tipo, nome: '', instituicao: '', pais: 'Brasil', regiao: 'brasil',
    prazo: '', prazoEstimado: '', eventos: [], linkEdital: '',
    cicloAlvo: '', status: 'interesse', aConfirmar: tipo !== 'livre', fonte: '', notas: '',
    checklist: [],
  };
  if (tipo === 'concurso') {
    return {
      ...comum, cargo: '', banca: '', dataProva: '', taxas: '', documentos: '', vagas: '', requisitos: [],
      materias: [], simulados: [], erros: [],
    };
  }
  if (tipo === 'livre') return { ...comum, descricao: '', usaQuestoes: false };
  return {
    ...comum, area: '', idioma: 'Português', proficiencia: '', linhas: [], docentes: [],
    taxas: '', bolsas: '', documentos: '', vagas: '', requisitos: [],
  };
}

/** Garante que um objetivo antigo (sem "tipo") seja tratado como candidatura a mestrado. */
export function normalizar(o) {
  return { ...objetivoEmBranco(o.tipo || 'mestrado'), ...o, tipo: o.tipo || 'mestrado' };
}

/** Só a sigla da instituição: "UFXX — Universidade Federal de…" → "UFXX". */
export function siglaInstituicao(o) {
  return (o.instituicao || '').split(' — ')[0].trim();
}

/** Nome curto para listas: "Mestrado em História — UFXX". */
export function nomeCurto(o) {
  const sigla = siglaInstituicao(o);
  return sigla ? `${o.nome} — ${sigla}` : o.nome;
}

/**
 * Grupo usado no Calendário para separar os ciclos:
 * mestrado no Brasil, mestrado no exterior, concursos e temas livres.
 */
export const GRUPOS = {
  'mestrado-brasil': 'Mestrado · ciclo brasileiro',
  'mestrado-exterior': 'Mestrado · ciclo estrangeiro',
  concurso: 'Concursos públicos',
  livre: 'Temas livres',
};
/** Nomes curtos dos grupos, para os cartões de contagem regressiva. */
export const GRUPOS_CURTOS = {
  'mestrado-brasil': 'Mestrado · Brasil',
  'mestrado-exterior': 'Mestrado · exterior',
  concurso: 'Concursos',
  livre: 'Temas livres',
};
export function grupoDe(o) {
  if ((o.tipo || 'mestrado') === 'mestrado') return o.regiao === 'exterior' ? 'mestrado-exterior' : 'mestrado-brasil';
  return o.tipo;
}

/* ------------------------------------------------------------------------
 * Revisão espaçada (questões erradas dos concursos)
 * Depois de errar, revise em 1 dia; depois 3, 7, 15, 30 e então a cada 60.
 * ---------------------------------------------------------------------- */
export const INTERVALOS_REVISAO = [1, 3, 7, 15, 30, 60];

/** Data ('AAAA-MM-DD') da próxima revisão de uma questão errada. */
export function proximaRevisao(erro) {
  const base = lerData(erro.ultimaRevisao) || lerData(erro.data) || hoje();
  const n = Math.min(erro.revisoes || 0, INTERVALOS_REVISAO.length - 1);
  return paraTexto(somarDias(base, INTERVALOS_REVISAO[n]));
}

/** Quantas questões de um concurso já estão no dia de revisar (hoje ou atrasadas). */
export function revisoesPendentes(o) {
  const textoHoje = paraTexto(hoje());
  return (o.erros || []).filter((e) => proximaRevisao(e) <= textoHoje).length;
}

/* ------------------------------------------------------------------------
 * Datas para o Calendário
 * ---------------------------------------------------------------------- */

/**
 * Todas as datas cadastradas nos objetivos, em ordem cronológica.
 * Cada item: { data: 'AAAA-MM-DD', titulo, principal, revisao, objetivo }
 *   principal = true → o prazo principal (inscrição / data-alvo)
 *   revisao   = true → dia de revisar questões erradas (as atrasadas aparecem hoje)
 *   checklist = true → prazo de um item pendente do checklist
 * Usado pelo Calendário (e depois pelo Painel e pelo Planejador).
 */
export function datasDosObjetivos(objetivos) {
  const valida = (t) => /^\d{4}-\d{2}-\d{2}$/.test(t || '');
  const textoHoje = paraTexto(hoje());
  const datas = [];
  for (const o of objetivos) {
    const tipo = o.tipo || 'mestrado';
    const item = (data, titulo, extra = {}) => datas.push({ data, titulo, principal: false, revisao: false, objetivo: o, ...extra });
    if (valida(o.prazo)) item(o.prazo, ROTULO_PRAZO[tipo], { principal: true });
    if (tipo === 'concurso' && valida(o.dataProva)) item(o.dataProva, 'Prova');
    for (const ev of o.eventos || []) {
      if (valida(ev.data)) item(ev.data, ev.titulo || 'Data sem descrição');
    }
    // Itens do checklist ainda não feitos que têm prazo.
    for (const c of o.checklist || []) {
      if (!c.feito && valida(c.prazo)) item(c.prazo, `Checklist: ${c.titulo || 'item'}`, { checklist: true });
    }
    // Revisões: uma entrada por dia, somando as questões daquele dia.
    const porDia = new Map();
    for (const e of o.erros || []) {
      const d = proximaRevisao(e);
      const dia = d < textoHoje ? textoHoje : d;
      porDia.set(dia, (porDia.get(dia) || 0) + 1);
    }
    for (const [dia, n] of porDia) item(dia, `Revisar ${n} quest${n === 1 ? 'ão' : 'ões'}`, { revisao: true });
  }
  return datas.sort((a, b) => a.data.localeCompare(b.data) || Number(b.principal) - Number(a.principal));
}
