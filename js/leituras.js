/*
 * leituras.js — regras de Leituras e fichamentos (etapa F).
 *
 * Coleção "leituras". Cada leitura:
 *   { id, titulo, autor, ano, prioridade ('alta'|'media'|'baixa'),
 *     status ('aler'|'lendo'|'lida'), objetivoId, tema, palavras [texto], prazo,
 *     modelo ('fichamento'|'resumo'), materia, assunto,
 *     ficha: { referencia, argumento, citacoes: [{ id, texto, pagina }], conexao, anotacoes },
 *     lidaEm }
 *   objetivoId — objetivo ligado (ou '' e só o tema, escrito à mão)
 *   prazo      — "ler até" ('AAAA-MM-DD', opcional): aparece na semana
 *   modelo     — 'fichamento' (mestrado e tema livre) ou 'resumo' (concurso:
 *                resumo por matéria). Os campos da ficha são os mesmos; só os
 *                nomes mudam (ver CAMPOS_FICHA).
 *
 * Ligação com o Planejador: "Planejar nesta semana" cria uma tarefa
 * (origem 'leitura', categoria 'leitura', com leituraId). Marcar a leitura
 * como "lida" marca as tarefas dela ainda abertas.
 */
import { listar, salvarVarios, excluirVarios, novoId } from './db.js';
import { paraTexto, hoje } from './datas.js';

export const PRIORIDADES = { alta: 'Alta', media: 'Média', baixa: 'Baixa' };
export const CLASSE_PRIORIDADE = { alta: 'alerta', media: '', baixa: '' };

/** Status: as chaves são as mesmas; os nomes mudam no resumo de concurso. */
const STATUS_POR_MODELO = {
  fichamento: { aler: 'A ler', lendo: 'Lendo', lida: 'Lida' },
  resumo: { aler: 'A estudar', lendo: 'Estudando', lida: 'Resumo pronto' },
};
export const statusDoModelo = (m) => STATUS_POR_MODELO[m] || STATUS_POR_MODELO.fichamento;
export const STATUS_TODOS = { aler: 'A ler / a estudar', lendo: 'Lendo / estudando', lida: 'Lida / pronto' };
export const CLASSE_STATUS = { aler: '', lendo: 'acento', lida: 'ok' };
export const ORDEM_STATUS = ['lendo', 'aler', 'lida'];

export const MODELOS = { fichamento: 'Fichamento', resumo: 'Resumo por matéria' };

/**
 * Nome e dica de cada campo da ficha, por modelo.
 * Mesmas chaves nos dois modelos: dá para trocar de modelo sem perder nada.
 */
export const CAMPOS_FICHA = {
  fichamento: {
    referencia: { nome: 'Referência', dica: 'Como vai aparecer na bibliografia (ABNT ou a norma do programa).' },
    argumento: { nome: 'Argumento central', dica: 'A tese do texto em poucas frases, com suas palavras.' },
    citacoes: { nome: 'Citações', dica: 'Trechos que você pode citar, cada um com a página.' },
    conexao: { nome: 'Conexão com meu tema', dica: 'Como o texto ajuda (ou contradiz) a sua pesquisa.' },
    anotacoes: { nome: 'Anotações livres', dica: 'Dúvidas, ideias, outros textos para procurar.' },
  },
  resumo: {
    referencia: { nome: 'Material de estudo', dica: 'Livro, apostila, aula, lei ou site, com edição ou link.' },
    argumento: { nome: 'Resumo do assunto', dica: 'O essencial, do jeito que você gostaria de revisar na véspera.' },
    citacoes: { nome: 'Pontos para memorizar', dica: 'Artigos de lei, súmulas, conceitos e números, com a página ou o artigo.' },
    conexao: { nome: 'Como cai na prova', dica: 'Pegadinhas, palavras-chave da banca, questões que errou sobre isso.' },
    anotacoes: { nome: 'Anotações livres', dica: 'Dúvidas e o que revisar de novo.' },
  },
};
export const camposDoModelo = (m) => CAMPOS_FICHA[m] || CAMPOS_FICHA.fichamento;

/** Tipos de objetivo que usam o resumo por matéria como modelo padrão. */
export const modeloDoTipo = (tipo) => (tipo === 'concurso' ? 'resumo' : 'fichamento');

export function fichaEmBranco() {
  return { referencia: '', argumento: '', citacoes: [], conexao: '', anotacoes: '' };
}

export function leituraEmBranco(modelo = 'fichamento') {
  return {
    titulo: '', autor: '', ano: '', prioridade: 'media', status: 'aler', objetivoId: '', tema: '',
    palavras: [], prazo: '', modelo, materia: '', assunto: '', ficha: fichaEmBranco(), lidaEm: '',
  };
}

/** Completa campos que faltam (dados antigos ou importados). */
export function normalizarLeitura(l) {
  const base = leituraEmBranco(l.modelo || 'fichamento');
  const palavras = Array.isArray(l.palavras) ? l.palavras : dividirPalavras(l.palavras);
  return { ...base, ...l, palavras, ficha: { ...base.ficha, ...(l.ficha || {}) } };
}

/** "história, educação; ensino" → ['história', 'educação', 'ensino'] (sem repetir). */
export function dividirPalavras(texto) {
  const vistas = new Set();
  return String(texto || '').split(/[,;\n]/).map((s) => s.trim()).filter((s) => {
    const k = s.toLowerCase();
    if (!s || vistas.has(k)) return false;
    vistas.add(k);
    return true;
  });
}

/** A ficha tem algo escrito? (para a etiqueta "fichamento começado") */
export function fichaPreenchida(l) {
  const f = l.ficha || {};
  return Boolean(f.argumento || f.conexao || f.anotacoes || (f.citacoes || []).some((c) => c.texto));
}

/**
 * Referência montada a partir dos dados: "SOBRENOME, Nome. Título. Ano."
 * Só um ponto de partida: confira a norma (editora, cidade, páginas…).
 */
export function referenciaSugerida(l) {
  const autores = String(l.autor || '').split(/;| e /).map((a) => a.trim()).filter(Boolean).map((a) => {
    if (a.includes(',')) return a.replace(/^([^,]+)/, (s) => s.toUpperCase());
    const partes = a.split(/\s+/);
    if (partes.length < 2) return a.toUpperCase();
    const sobrenome = partes.pop();
    return `${sobrenome.toUpperCase()}, ${partes.join(' ')}`;
  });
  return [autores.join('; '), l.titulo, l.ano].map((s) => String(s || '').trim()).filter(Boolean)
    .map((s) => (/[.!?]$/.test(s) ? s : `${s}.`)).join(' ');
}

const semAcento = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Onde a busca procura, conforme o "buscar em" escolhido. */
export const CAMPOS_BUSCA = { tudo: 'Em tudo', autor: 'Só autor', palavra: 'Só palavra-chave', tema: 'Só tema' };

/**
 * A leitura combina com a busca? Vários termos separados por espaço:
 * todos precisam aparecer. Sem acento e sem diferença de maiúsculas.
 *   temaDoObjetivo — nome do objetivo ligado (conta como tema)
 */
export function combinaBusca(l, termo, campo = 'tudo', temaDoObjetivo = '') {
  const termos = semAcento(termo).split(/\s+/).filter(Boolean);
  if (!termos.length) return true;
  const f = l.ficha || {};
  const textos = {
    autor: [l.autor],
    palavra: l.palavras || [],
    tema: [l.tema, temaDoObjetivo, l.materia, l.assunto],
  };
  const alvo = campo === 'tudo'
    ? [l.titulo, l.autor, l.ano, ...textos.palavra, ...textos.tema, f.referencia, f.argumento, f.conexao, f.anotacoes,
      ...(f.citacoes || []).map((c) => c.texto)]
    : textos[campo] || [];
  const texto = semAcento(alvo.join(' \n '));
  return termos.every((t) => texto.includes(t));
}

/** Ordem da lista: lendo, a ler, lidas; depois prioridade, prazo e título. */
export function ordenarLeituras(a, b) {
  const p = { alta: 0, media: 1, baixa: 2 };
  return ORDEM_STATUS.indexOf(a.status) - ORDEM_STATUS.indexOf(b.status)
    || (p[a.prioridade] ?? 1) - (p[b.prioridade] ?? 1)
    || (a.prazo || '9').localeCompare(b.prazo || '9')
    || (a.titulo || '').localeCompare(b.titulo || '', 'pt-BR');
}

/* ------------------------------------------------------------------------
 * Ligação com o Planejador
 * ---------------------------------------------------------------------- */

/** Título da tarefa: "Ler: …" ou "Resumir: …". */
export const tituloTarefa = (l) => `${l.modelo === 'resumo' ? 'Resumir' : 'Ler'}: ${l.titulo || 'leitura'}`;

/** Tarefa nova no Planejador para a leitura, na semana dada (segunda-feira). */
export function novaTarefaLeitura(l, semana) {
  const agora = new Date().toISOString();
  return {
    id: novoId(), objetivoId: l.objetivoId || '', titulo: tituloTarefa(l), categoria: 'leitura', minutos: 60,
    semana, prazo: l.prazo || '', feito: false, nota: '', origem: 'leitura', ajustada: true,
    chave: '', cadeia: '', ordem: 0, serie: '', checklistId: '', marcaChecklist: false,
    leituraId: l.id, criadoEm: agora, atualizadoEm: agora,
  };
}

/**
 * Depois de a leitura mudar: tarefas abertas dela acompanham o título e o
 * objetivo; se ficou "lida", são marcadas como feitas. Devolve quantas foram marcadas.
 */
export async function acertarTarefas(l) {
  const tarefas = (await listar('tarefas')).filter((t) => t.leituraId === l.id && !t.feito);
  const agora = new Date().toISOString();
  const mudadas = [];
  let marcadas = 0;
  for (const t of tarefas) {
    let mudou = false;
    if (t.titulo !== tituloTarefa(l)) { t.titulo = tituloTarefa(l); mudou = true; }
    if ((t.objetivoId || '') !== (l.objetivoId || '')) { t.objetivoId = l.objetivoId || ''; mudou = true; }
    if (l.status === 'lida') { t.feito = true; t.feitoEm = paraTexto(hoje()); marcadas++; mudou = true; }
    if (mudou) { t.atualizadoEm = agora; mudadas.push(t); }
  }
  if (mudadas.length) await salvarVarios('tarefas', mudadas);
  return marcadas;
}

/** Ao excluir uma leitura: as tarefas dela ainda não feitas saem do Planejador. */
export async function excluirTarefasDa(id) {
  const ids = (await listar('tarefas')).filter((t) => t.leituraId === id && !t.feito).map((t) => t.id);
  await excluirVarios('tarefas', ids);
  return ids.length;
}
