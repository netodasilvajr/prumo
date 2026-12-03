/*
 * questoes.js — regras do Banco de questões e simulados (etapa I).
 *
 * Para objetivos do tipo concurso (e tema livre, se você ligar "Usar o banco
 * de questões" no cadastro). Nada aqui acessa a internet: as questões entram
 * coladas ou por arquivo (JSON ou CSV), geradas, por exemplo, pelo Claude a
 * partir do PDF de uma prova (ver instrucoes()).
 *
 * Onde ficam os dados:
 *   questoes (coleção) → uma questão por registro:
 *     { id, enunciado, alternativas: [{ letra, texto }], certoErrado,
 *       gabarito ('A'…'E', ou 'C'/'E' no certo/errado), gabaritoOriginal,
 *       situacao ('normal'|'anulada'|'alterada'), notaSituacao,
 *       materia, assunto, banca, ano, cargo, orgao, numero, comentario,
 *       impressao (para achar repetidas), importadaEm,
 *       respostas: [{ data, resposta, origem ('simulado'|'revisao'), simuladoId }],
 *       revisao: null | { desde, revisoes, ultimaRevisao, ativa, saiu } }
 *     gabaritoOriginal — o gabarito antes de você (ou a banca) alterar
 *     revisao          — revisão espaçada: entra ao errar; 1, 3, 7, 15, 30 e
 *                        60 dias (os mesmos intervalos das anotações do concurso,
 *                        ver modelo.js). Errou de novo → recomeça. Acertou as
 *                        seis revisões → sai da fila ("dominada").
 *   simulados (coleção) → { id, titulo, criadoEm, data, filtros, questaoIds,
 *       respostas: { questaoId: letra }, marcadas: { questaoId: true }, atual,
 *       cronometro: { ligado, minutos }, gastoSeg, retomadoEm, estado
 *       ('andamento'|'concluido'), concluidoEm, objetivoId, copia }
 *     copia — matéria e gabarito de cada questão no momento do simulado
 *             (se a questão for excluída depois, o resultado continua certo)
 *
 * Questão anulada não conta em nenhum resultado (nem nos simulados já feitos)
 * e sai da fila. Gabarito alterado recalcula os resultados e a fila.
 *
 * Ligações: fila do dia na Rotina (atividadePorDia) e uma tarefa semanal no
 * Planejador (sincronizarFila, origem 'questoes').
 */
import { lerData, paraTexto, somarDias, hoje } from './datas.js';
import { proximaRevisao, INTERVALOS_REVISAO } from './modelo.js';
import { semanaAtual, domingoDe } from './planejador.js';
import { extrairJson } from './edital.js';

export const LETRAS = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
export const SITUACOES = { normal: 'Válida', anulada: 'Anulada', alterada: 'Gabarito alterado' };
export const SEM_MATERIA = 'Sem matéria';
/** Minutos por questão sugeridos para o cronômetro. */
export const MINUTOS_POR_QUESTAO = 3;

/* ------------------------------------------------------------------------
 * Quem vê o banco de questões
 * ---------------------------------------------------------------------- */

/** Concursos sempre; tema livre só se você ligar a opção no cadastro. */
export const usaQuestoes = (o) => o.tipo === 'concurso' || (o.tipo === 'livre' && Boolean(o.usaQuestoes));

export function mostrarBanco(objetivos, totalQuestoes = 0) {
  return totalQuestoes > 0 || objetivos.some(usaQuestoes);
}

/* ------------------------------------------------------------------------
 * Pequenas ferramentas
 * ---------------------------------------------------------------------- */

const semAcento = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '');
const chaveSimples = (t) => semAcento(t).toLowerCase().replace(/[^a-z0-9]/g, '');
/** Texto para comparar questões: sem acento, sem pontuação, sem espaços duplos. */
const comparavel = (t) => semAcento(t).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const vazio = (v) => v === null || v === undefined || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && !v.length);
const texto = (v) => (v === null || v === undefined ? '' : typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
const valida = (t) => /^\d{4}-\d{2}-\d{2}$/.test(t || '');
export const hojeTexto = () => paraTexto(hoje());

/** Busca sem diferença de acento e maiúsculas. */
export function contem(alvo, busca) {
  return comparavel(alvo).includes(comparavel(busca));
}

/** "Impressão digital" da questão: enunciado + alternativas, para achar repetidas. */
export function impressao(q) {
  return `${comparavel(q.enunciado)}|${(q.alternativas || []).map((a) => comparavel(a.texto)).join('|')}`;
}
const soEnunciado = (q) => comparavel(q.enunciado);

export function questaoEmBranco() {
  return {
    enunciado: '', alternativas: [], certoErrado: false, gabarito: '', gabaritoOriginal: '',
    situacao: 'normal', notaSituacao: '', materia: '', assunto: '', banca: '', ano: '', cargo: '', orgao: '',
    numero: '', comentario: '', respostas: [], revisao: null,
  };
}

export function normalizarQuestao(q) {
  return { ...questaoEmBranco(), ...q, alternativas: Array.isArray(q.alternativas) ? q.alternativas : [], respostas: Array.isArray(q.respostas) ? q.respostas : [] };
}

export const materiaDe = (q) => q.materia || SEM_MATERIA;
export const anulada = (q) => q.situacao === 'anulada';

/** Letra → texto da alternativa ("C) Texto"). */
export function textoAlternativa(q, letra) {
  const a = (q.alternativas || []).find((x) => x.letra === letra);
  return a ? a.texto : '';
}

/* ------------------------------------------------------------------------
 * 1. Ler o que foi colado ou o arquivo (JSON ou CSV)
 * ---------------------------------------------------------------------- */

/** Outros nomes aceitos para cada campo (o Claude e as planilhas variam). */
const APELIDOS = {
  enunciado: ['enunciado', 'pergunta', 'questao', 'comando', 'texto', 'statement', 'question'],
  alternativas: ['alternativas', 'opcoes', 'options', 'itens', 'respostas', 'choices'],
  gabarito: ['gabarito', 'resposta', 'correta', 'respostacorreta', 'alternativacorreta', 'certa', 'answer', 'gabaritodefinitivo'],
  gabaritoOriginal: ['gabaritooriginal', 'gabaritopreliminar', 'gabaritoanterior'],
  materia: ['materia', 'disciplina', 'area'],
  assunto: ['assunto', 'topico', 'tema', 'conteudo'],
  banca: ['banca', 'organizadora'],
  ano: ['ano', 'year'],
  cargo: ['cargo', 'funcao'],
  orgao: ['orgao', 'instituicao', 'concurso'],
  numero: ['numero', 'n', 'num', 'questaonumero', 'nquestao'],
  comentario: ['comentario', 'explicacao', 'justificativa', 'resolucao', 'comentarios'],
  anulada: ['anulada', 'anulado'],
  gabaritoAlterado: ['gabaritoalterado', 'alterada', 'alterado'],
  certoErrado: ['certoerrado', 'tipo', 'formato'],
};
const CAMPOS_COMUNS = ['materia', 'assunto', 'banca', 'ano', 'cargo', 'orgao'];

/** Valor de um campo num objeto, aceitando os apelidos. */
function pegar(obj, campo) {
  const aceitos = APELIDOS[campo];
  for (const [k, v] of Object.entries(obj || {})) {
    if (aceitos.includes(chaveSimples(k))) return v;
  }
  return undefined;
}

const ehSim = (v) => v === true || /^(sim|s|true|verdadeiro|x|1|anulada)$/i.test(String(v ?? '').trim());

/** "A) texto", "(B) texto", "c. texto", "D - texto" → { letra, texto } */
function separarLetra(t) {
  const m = String(t).match(/^\s*\(?([A-Ga-g])\s*[).:\-–]\s*([\s\S]*)$/);
  return m ? { letra: m[1].toUpperCase(), texto: m[2].trim() } : null;
}

const CERTO = /^(c|certo|certa|v|verdadeiro|verdadeira|true)$/i;
const ERRADO = /^(e|errado|errada|f|falso|falsa|false)$/i;

/** Lê as alternativas em qualquer formato comum. Devolve [{ letra, texto }]. */
function lerAlternativas(v, avisos) {
  if (vazio(v)) return [];
  let lista = [];
  if (typeof v === 'string') {
    // Uma coluna só: "A) … | B) …" ou uma por linha.
    const partes = v.split(/\s*\|\s*|\n+/).map((s) => s.trim()).filter(Boolean);
    lista = partes.map((p) => separarLetra(p) || { letra: '', texto: p });
  } else if (Array.isArray(v)) {
    lista = v.map((x) => {
      if (x && typeof x === 'object') {
        const letra = texto(x.letra ?? x.alternativa ?? x.opcao ?? x.id ?? '').toUpperCase().replace(/[^A-G]/g, '');
        const t = texto(x.texto ?? x.descricao ?? x.conteudo ?? x.text ?? '');
        return { letra, texto: t };
      }
      const t = texto(x);
      return separarLetra(t) || { letra: '', texto: t };
    });
  } else if (typeof v === 'object') {
    lista = Object.entries(v).map(([k, t]) => ({ letra: String(k).toUpperCase().replace(/[^A-G]/g, ''), texto: texto(t) }));
  }
  lista = lista.filter((a) => a.texto);
  // Letras: as que vieram (se fizerem sentido) ou A, B, C… na ordem.
  const letrasOk = lista.every((a, k) => a.letra === LETRAS[k]);
  if (!letrasOk) {
    if (lista.some((a) => a.letra) && avisos) avisos.add('letras');
    lista = lista.map((a, k) => ({ letra: LETRAS[k] || String(k + 1), texto: a.texto }));
  }
  return lista;
}

/** Gabarito: letra, "C)", número (1 = A), o texto da alternativa ou Certo/Errado. */
function lerGabarito(v, alternativas, certoErrado) {
  if (vazio(v)) return { letra: '' };
  const t = texto(v).trim();
  if (certoErrado) {
    if (CERTO.test(t)) return { letra: 'C' };
    if (ERRADO.test(t)) return { letra: 'E' };
    return { letra: '', invalido: t };
  }
  const m = t.match(/^\(?([A-Ga-g])\)?[).]?$/);
  if (m) return { letra: m[1].toUpperCase() };
  if (/^\d+$/.test(t)) {
    const n = Number(t);
    if (n >= 1 && n <= alternativas.length) return { letra: LETRAS[n - 1], numero: true };
  }
  const igual = alternativas.find((a) => comparavel(a.texto) === comparavel(t));
  if (igual) return { letra: igual.letra, porTexto: true };
  const comLetra = separarLetra(t);
  if (comLetra) return { letra: comLetra.letra };
  return { letra: '', invalido: t };
}

/**
 * Transforma um objeto lido (do JSON ou de uma linha do CSV) numa questão.
 * comuns: banca, ano, cargo… que valem para todas as questões do arquivo.
 */
function montarQuestao(bruto, comuns, ajustes) {
  const q = questaoEmBranco();
  q.enunciado = texto(pegar(bruto, 'enunciado'));
  const tipoBruto = chaveSimples(pegar(bruto, 'certoErrado'));
  let alternativas = lerAlternativas(pegar(bruto, 'alternativas'), ajustes);
  // Colunas A, B, C… (CSV) ou alternativaA, alternativa_b…
  if (!alternativas.length) {
    const porLetra = [];
    for (const [k, v] of Object.entries(bruto || {})) {
      const m = chaveSimples(k).match(/^(?:alternativa|opcao|alt|letra)?([a-g])$/);
      if (m && texto(v)) porLetra.push({ letra: m[1].toUpperCase(), texto: texto(v) });
    }
    porLetra.sort((a, b) => a.letra.localeCompare(b.letra));
    alternativas = lerAlternativas(porLetra, ajustes);
  }
  const gabBruto = pegar(bruto, 'gabarito');
  const pareceCE = alternativas.length === 2 && CERTO.test(comparavel(alternativas[0].texto)) && ERRADO.test(comparavel(alternativas[1].texto));
  const semAltCE = !alternativas.length && !vazio(gabBruto) && (CERTO.test(texto(gabBruto)) || ERRADO.test(texto(gabBruto)));
  if (pareceCE || semAltCE || /certoerrado|ce|cerrado/.test(tipoBruto)) {
    q.certoErrado = true;
    alternativas = [{ letra: 'C', texto: 'Certo' }, { letra: 'E', texto: 'Errado' }];
  }
  q.alternativas = alternativas;
  const g = lerGabarito(gabBruto, alternativas, q.certoErrado);
  q.gabarito = g.letra;
  if (g.numero) ajustes.add('gabarito-numero');
  if (g.porTexto) ajustes.add('gabarito-texto');
  for (const c of CAMPOS_COMUNS) {
    const v = texto(pegar(bruto, c));
    q[c] = v || texto(comuns[c]) || '';
  }
  if (q.materia && comparavel(q.materia) === comparavel(SEM_MATERIA)) q.materia = '';
  q.numero = texto(pegar(bruto, 'numero'));
  q.comentario = texto(pegar(bruto, 'comentario'));
  if (ehSim(pegar(bruto, 'anulada'))) q.situacao = 'anulada';
  const original = lerGabarito(pegar(bruto, 'gabaritoOriginal'), alternativas, q.certoErrado).letra;
  if (original && original !== q.gabarito && q.situacao !== 'anulada') { q.situacao = 'alterada'; q.gabaritoOriginal = original; }
  else if (ehSim(pegar(bruto, 'gabaritoAlterado')) && q.situacao !== 'anulada') q.situacao = 'alterada';
  return { q, gabaritoInvalido: g.invalido || '' };
}

/* --- CSV ----------------------------------------------------------------- */

/** Separador mais provável (; , ou tab), contando fora das aspas na primeira linha. */
function separadorCsv(t) {
  const conta = { ';': 0, ',': 0, '\t': 0 };
  let aspas = false;
  for (const ch of t) {
    if (ch === '"') aspas = !aspas;
    else if (!aspas && ch === '\n') break;
    else if (!aspas && ch in conta) conta[ch]++;
  }
  return Object.entries(conta).sort((a, b) => b[1] - a[1])[0][1] ? Object.entries(conta).sort((a, b) => b[1] - a[1])[0][0] : ';';
}

/** Lê um CSV (aspas e quebras de linha dentro das células). Devolve { linhas: [[célula]], inicio: [nº da linha] }. */
export function lerCsv(t) {
  const sep = separadorCsv(t);
  const linhas = [];
  const inicio = [];
  let linha = [];
  let celula = '';
  let aspas = false;
  let numLinha = 1;
  let comeco = 1;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (aspas) {
      if (ch === '"' && t[i + 1] === '"') { celula += '"'; i++; } else if (ch === '"') aspas = false;
      else { if (ch === '\n') numLinha++; celula += ch; }
    } else if (ch === '"' && !celula.trim()) { aspas = true; celula = ''; }
    else if (ch === sep) { linha.push(celula); celula = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && t[i + 1] === '\n') i++;
      linha.push(celula);
      if (linha.some((c) => c.trim())) { linhas.push(linha); inicio.push(comeco); }
      linha = []; celula = '';
      numLinha++;
      comeco = numLinha;
    } else celula += ch;
  }
  linha.push(celula);
  if (linha.some((c) => c.trim())) { linhas.push(linha); inicio.push(comeco); }
  return { linhas, inicio, sep, aspasAbertas: aspas };
}

/* --- Entrada geral --------------------------------------------------------- */

const AJUSTES_TEXTO = {
  letras: 'As alternativas vieram com letras fora de ordem ou repetidas: renomeei para A, B, C… na ordem em que estavam.',
  'gabarito-numero': 'Alguns gabaritos vieram como número (1, 2, 3…): li 1 como A, 2 como B, e assim por diante.',
  'gabarito-texto': 'Alguns gabaritos vieram com o texto da alternativa: troquei pela letra correspondente.',
};

/**
 * Lê o texto colado (ou de um arquivo). Devolve:
 *   { erros: [{ titulo, detalhe, trecho, dicas }], avisos: [texto], formato: 'json'|'csv', itens: [{ q, linha, gabaritoInvalido }] }
 */
export function lerEntrada(textoColado, nomeArquivo = '') {
  const avisos = [];
  const bruto = String(textoColado || '').replace(/^﻿/, '').trim();
  if (!bruto) return { erros: [{ titulo: 'Nada foi colado', detalhe: 'Cole as questões em JSON ou CSV, ou abra um arquivo.', dicas: [] }], avisos, itens: [] };
  const ehCsv = /\.(csv|tsv|txt)$/i.test(nomeArquivo) && !/^[\s`]*[[{]/.test(bruto)
    || (!/[[{]/.test(bruto.slice(0, 400)) && /[;\t,]/.test(bruto.split('\n')[0]));
  const ajustes = new Set();
  if (ehCsv) return { ...lerEntradaCsv(bruto, avisos, ajustes), avisos: [...avisos, ...[...ajustes].map((a) => AJUSTES_TEXTO[a])], formato: 'csv' };

  const lido = extrairJson(bruto, avisos);
  if (lido.erro) return { erros: [lido.erro], avisos, itens: [] };
  let json = lido.json;
  let comuns = {};
  let lista;
  if (Array.isArray(json)) lista = json;
  else if (json && typeof json === 'object') {
    const chave = Object.keys(json).find((k) => ['questoes', 'questions', 'itens', 'lista'].includes(chaveSimples(k)));
    if (chave) {
      lista = json[chave];
      for (const c of CAMPOS_COMUNS) { const v = pegar(json, c); if (!vazio(v)) comuns[c] = v; }
      const comum = json.comum || json.padrao || json.dadosComuns;
      if (comum && typeof comum === 'object') for (const c of CAMPOS_COMUNS) { const v = pegar(comum, c); if (!vazio(v)) comuns[c] = v; }
      const puladas = json.puladas || json.naoIncluidas;
      if (Array.isArray(puladas) && puladas.length) {
        avisos.push(`O Claude deixou ${puladas.length === 1 ? '1 questão' : `${puladas.length} questões`} de fora: ${puladas.map((p) => (typeof p === 'object' ? [p.numero, p.motivo].filter(Boolean).join(' — ') : String(p))).join('; ')}.`);
      }
      const continuar = json.continuarDe ?? json.continuar;
      if (!vazio(continuar)) avisos.push(`A resposta parou antes do fim da prova: peça ao Claude “continue a partir da questão ${continuar}” e importe o resto depois.`);
    } else if (pegar(json, 'enunciado') !== undefined) lista = [json];
  }
  if (!Array.isArray(lista)) {
    return { erros: [{ titulo: 'Formato inesperado', detalhe: 'Esperava uma lista de questões: { "questoes": [ … ] } ou [ … ].', dicas: ['Use “Copiar instruções” para pedir ao Claude o formato certo.'] }], avisos, itens: [] };
  }
  if (!lista.length) return { erros: [{ titulo: 'A lista de questões está vazia', detalhe: '"questoes" não tem nenhum item.', dicas: [] }], avisos, itens: [] };
  const itens = lista.map((b, k) => {
    if (!b || typeof b !== 'object' || Array.isArray(b)) return { q: { ...questaoEmBranco(), enunciado: typeof b === 'string' ? b : '' }, linha: k + 1, gabaritoInvalido: '' };
    return { ...montarQuestao(b, comuns, ajustes), linha: k + 1 };
  });
  return { erros: [], avisos: [...avisos, ...[...ajustes].map((a) => AJUSTES_TEXTO[a])], formato: 'json', itens };
}

function lerEntradaCsv(t, avisos, ajustes) {
  const { linhas, inicio, sep, aspasAbertas } = lerCsv(t);
  if (aspasAbertas) avisos.push('Uma célula abriu aspas (") e não fechou: confira a última questão.');
  if (linhas.length < 2) return { erros: [{ titulo: 'O CSV precisa de um cabeçalho e pelo menos uma questão', detalhe: 'A primeira linha diz o nome de cada coluna (enunciado;A;B;C;D;E;gabarito;materia…).', dicas: [] }], itens: [] };
  const cab = linhas[0].map((c) => c.trim());
  const reconhecidas = cab.filter((c) => Object.values(APELIDOS).some((a) => a.includes(chaveSimples(c))) || /^(?:alternativa|opcao|alt|letra)?[a-g]$/.test(chaveSimples(c)));
  if (!cab.some((c) => APELIDOS.enunciado.includes(chaveSimples(c)))) {
    return {
      erros: [{
        titulo: 'Não encontrei a coluna “enunciado”',
        detalhe: `Li o cabeçalho com o separador “${sep === '\t' ? 'tab' : sep}”: ${cab.slice(0, 8).join(' | ')}${cab.length > 8 ? '…' : ''}`,
        dicas: ['A primeira linha precisa ter os nomes das colunas: enunciado; A; B; C; D; E; gabarito; materia; assunto; banca; ano; cargo; comentario.'],
      }],
      itens: [],
    };
  }
  if (reconhecidas.length < cab.length) avisos.push(`Colunas ignoradas: ${cab.filter((c) => !reconhecidas.includes(c)).join(', ')}.`);
  const itens = linhas.slice(1).map((cel, k) => {
    const obj = {};
    cab.forEach((nome, i) => { obj[nome] = (cel[i] ?? '').trim(); });
    return { ...montarQuestao(obj, {}, ajustes), linha: inicio[k + 1] };
  });
  return { erros: [], itens };
}

/* ------------------------------------------------------------------------
 * 2. Conferir cada questão e achar repetidas
 * ---------------------------------------------------------------------- */

/**
 * Problemas de uma questão. { nivel: 'erro' | 'aviso', texto }.
 * Com "erro", a questão não pode ser salva até ser corrigida.
 */
export function problemasDa(q, gabaritoInvalido = '') {
  const p = [];
  const erro = (t) => p.push({ nivel: 'erro', texto: t });
  const aviso = (t) => p.push({ nivel: 'aviso', texto: t });
  if (!q.enunciado.trim()) erro('Sem enunciado.');
  else if (q.enunciado.trim().length < 15) aviso('Enunciado muito curto: confira se veio inteiro.');
  if (q.alternativas.length < 2) erro(q.alternativas.length ? 'Só uma alternativa: são precisas pelo menos duas.' : 'Sem alternativas.');
  const letras = q.alternativas.map((a) => a.letra);
  if (!q.gabarito) {
    if (q.situacao !== 'anulada') erro(gabaritoInvalido ? `Gabarito “${gabaritoInvalido}” não corresponde a nenhuma alternativa.` : 'Sem gabarito: escolha a alternativa certa.');
  } else if (!letras.includes(q.gabarito)) erro(`O gabarito “${q.gabarito}” não está entre as alternativas (${letras.join(', ')}).`);
  const textos = q.alternativas.map((a) => comparavel(a.texto));
  if (new Set(textos).size < textos.length) aviso('Há alternativas com o mesmo texto.');
  if (!q.materia) aviso(`Sem matéria: vai como “${SEM_MATERIA}”.`);
  if (q.ano && !/^(19|20)\d{2}$/.test(String(q.ano))) aviso(`Ano “${q.ano}” estranho (esperava 4 dígitos, como 2024).`);
  return p;
}

/**
 * Marca as questões repetidas: já no banco ("duplicada") ou duas vezes no
 * mesmo arquivo ("repetida"). Questões com o mesmo enunciado e alternativas
 * diferentes ganham só um aviso ("parecida").
 * Recebe e altera a lista de itens de revisão ({ q, … }).
 */
export function marcarRepetidas(itens, banco) {
  const noBanco = new Map(banco.map((q) => [impressao(q), q]));
  const enunciadosBanco = new Set(banco.map(soEnunciado));
  const vistas = new Map();
  for (const it of itens) {
    const imp = impressao(it.q);
    it.q.impressao = imp;
    it.duplicada = noBanco.has(imp) ? noBanco.get(imp).id : '';
    it.repetidaDe = !it.duplicada && vistas.has(imp) ? vistas.get(imp) : 0;
    it.parecida = !it.duplicada && !it.repetidaDe && enunciadosBanco.has(soEnunciado(it.q)) && soEnunciado(it.q).length > 20;
    if (!vistas.has(imp)) vistas.set(imp, it.linha);
  }
  return itens;
}

/** Situação de um item da revisão de importação: 'erro' | 'duplicada' | 'repetida' | 'aviso' | 'ok'. */
export function estadoDoItem(it) {
  const p = problemasDa(it.q, it.gabaritoInvalido);
  if (p.some((x) => x.nivel === 'erro')) return 'erro';
  if (it.duplicada) return 'duplicada';
  if (it.repetidaDe) return 'repetida';
  if (p.length || it.parecida) return 'aviso';
  return 'ok';
}

/** Monta a revisão da importação (o que vai para a tela). */
export function prepararRevisao(lido, banco) {
  const itens = lido.itens.map((x, k) => ({ id: `i${k}`, q: normalizarQuestao(x.q), linha: x.linha, gabaritoInvalido: x.gabaritoInvalido || '' }));
  marcarRepetidas(itens, banco);
  for (const it of itens) {
    const e = estadoDoItem(it);
    it.incluir = e === 'ok' || e === 'aviso';
  }
  return itens;
}

/** Questão pronta para gravar a partir de um item aprovado. */
export function questaoParaSalvar(it) {
  const q = normalizarQuestao(it.q);
  return {
    ...q,
    ano: q.ano ? String(q.ano) : '',
    impressao: impressao(q),
    importadaEm: new Date().toISOString(),
    respostas: [],
    revisao: null,
  };
}

/* ------------------------------------------------------------------------
 * 3. Simulados: escolher as questões e corrigir
 * ---------------------------------------------------------------------- */

function embaralhar(lista) {
  const a = [...lista];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Questões que passam nos filtros (anuladas nunca entram). */
export function filtrarParaSimulado(questoes, f = {}) {
  const tem = (lista, v) => !lista?.length || lista.includes(v);
  return questoes.filter((q) => !anulada(q)
    && tem(f.materias, materiaDe(q)) && tem(f.bancas, q.banca || '') && tem(f.anos, String(q.ano || '')) && tem(f.cargos, q.cargo || ''));
}

/** Taxa de erro de uma questão (respostas já dadas), para priorizar as que mais errou. */
function taxaErro(q) {
  const r = q.respostas.filter((x) => x.resposta !== undefined);
  if (!r.length) return -1;
  return r.filter((x) => x.resposta !== q.gabarito).length / r.length;
}

/**
 * Escolhe as questões do simulado.
 *   prioridade: 'aleatorio' | 'novas' (nunca respondidas primeiro) | 'erradas' (as que mais errou primeiro)
 * Com várias matérias escolhidas, elas se revezam (o simulado fica equilibrado).
 */
export function escolherQuestoes(questoes, f, quantidade, prioridade = 'aleatorio') {
  let pool = embaralhar(filtrarParaSimulado(questoes, f));
  if (prioridade === 'novas') pool.sort((a, b) => Number(a.respostas.length > 0) - Number(b.respostas.length > 0));
  if (prioridade === 'erradas') pool.sort((a, b) => taxaErro(b) - taxaErro(a));
  if ((f.materias || []).length > 1) {
    const porMateria = new Map();
    for (const q of pool) {
      if (!porMateria.has(materiaDe(q))) porMateria.set(materiaDe(q), []);
      porMateria.get(materiaDe(q)).push(q);
    }
    const filas = [...porMateria.values()];
    const intercalada = [];
    while (filas.some((x) => x.length)) for (const fila of filas) if (fila.length) intercalada.push(fila.shift());
    pool = intercalada;
  }
  return pool.slice(0, Math.max(1, quantidade));
}

/** Título automático: "Português e Direito · 20 questões". */
export function tituloSimulado(f, n) {
  const partes = [];
  if (f.materias?.length) partes.push(f.materias.length <= 2 ? f.materias.join(' e ') : `${f.materias.length} matérias`);
  if (f.bancas?.length) partes.push(f.bancas.length === 1 ? f.bancas[0] : `${f.bancas.length} bancas`);
  if (f.anos?.length) partes.push(f.anos.length === 1 ? f.anos[0] : `${f.anos.length} anos`);
  if (f.cargos?.length === 1) partes.push(f.cargos[0]);
  return `${partes.length ? partes.join(' · ') : 'Aleatório'} · ${n} ${n === 1 ? 'questão' : 'questões'}`;
}

export function novoSimulado({ questoes, filtros, prioridade, cronometro, objetivoId }) {
  const ids = questoes.map((q) => q.id);
  return {
    titulo: tituloSimulado(filtros, ids.length), criadoEm: new Date().toISOString(), data: hojeTexto(),
    filtros, prioridade, questaoIds: ids, respostas: {}, marcadas: {}, atual: 0,
    cronometro: { ligado: Boolean(cronometro?.ligado), minutos: Number(cronometro?.minutos) || 0 },
    gastoSeg: 0, retomadoEm: Date.now(), estado: 'andamento', concluidoEm: '', objetivoId: objetivoId || '',
    copia: Object.fromEntries(questoes.map((q) => [q.id, { materia: materiaDe(q), gabarito: q.gabarito, situacao: q.situacao }])),
  };
}

/** Segundos usados até agora (o cronômetro corre enquanto o simulado está aberto ou fora da tela, até você pausar). */
export function segundosGastos(s, agora = Date.now()) {
  return (Number(s.gastoSeg) || 0) + (s.retomadoEm && s.estado === 'andamento' ? Math.max(0, (agora - s.retomadoEm) / 1000) : 0);
}

/** Segundos que faltam no cronômetro (null se desligado). */
export function segundosRestantes(s, agora = Date.now()) {
  if (!s.cronometro?.ligado || !s.cronometro.minutos) return null;
  return Math.max(0, s.cronometro.minutos * 60 - segundosGastos(s, agora));
}

/** "1:05:09" ou "12:04" */
export function formatarTempo(seg) {
  const s = Math.max(0, Math.round(seg));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
}

/**
 * Resultado de um simulado, calculado na hora com o gabarito ATUAL de cada
 * questão (anuladas não contam). Devolve
 *   { total, acertos, erros, brancos, anuladas, pct, porMateria: [{ materia, total, acertos, pct }], itens: [{ id, q, resposta, certa, acertou, anulada }] }
 */
export function resultadoSimulado(s, porId) {
  const r = { total: 0, acertos: 0, erros: 0, brancos: 0, anuladas: 0, itens: [] };
  const materias = new Map();
  for (const id of s.questaoIds) {
    const q = porId.get(id);
    const copia = s.copia?.[id] || {};
    const materia = q ? materiaDe(q) : copia.materia || SEM_MATERIA;
    const gab = q ? q.gabarito : copia.gabarito;
    const anul = q ? anulada(q) : copia.situacao === 'anulada';
    const resposta = s.respostas?.[id] || '';
    if (anul) { r.anuladas++; r.itens.push({ id, q, resposta, certa: gab, acertou: null, anulada: true, materia }); continue; }
    const acertou = Boolean(resposta) && resposta === gab;
    r.total++;
    if (acertou) r.acertos++; else if (!resposta) r.brancos++; else r.erros++;
    if (!materias.has(materia)) materias.set(materia, { materia, total: 0, acertos: 0 });
    const m = materias.get(materia);
    m.total++;
    if (acertou) m.acertos++;
    r.itens.push({ id, q, resposta, certa: gab, acertou, anulada: false, materia });
  }
  r.pct = r.total ? Math.round((r.acertos / r.total) * 100) : 0;
  r.porMateria = [...materias.values()].map((m) => ({ ...m, pct: m.total ? Math.round((m.acertos / m.total) * 100) : 0 }))
    .sort((a, b) => a.materia.localeCompare(b.materia, 'pt-BR'));
  return r;
}

/**
 * Ao terminar um simulado: grava a resposta de cada questão e põe na fila
 * de revisão as erradas e as deixadas em branco. Altera as questões
 * recebidas e devolve as que mudaram, e quantas entraram na fila.
 */
export function registrarConclusao(s, porId, data = hojeTexto()) {
  const mudadas = [];
  let naFila = 0;
  for (const id of s.questaoIds) {
    const q = porId.get(id);
    if (!q) continue;
    const resposta = s.respostas?.[id] || '';
    q.respostas = [...q.respostas.filter((x) => x.simuladoId !== s.id), { data, resposta, origem: 'simulado', simuladoId: s.id }];
    if (!anulada(q) && resposta !== q.gabarito) { entrarNaRevisao(q, data); naFila++; }
    mudadas.push(q);
  }
  return { mudadas, naFila };
}

/* ------------------------------------------------------------------------
 * 4. Revisão espaçada e fila do dia
 * ---------------------------------------------------------------------- */

/** Errou (no simulado ou na revisão): entra na fila (ou recomeça) com revisão amanhã. */
export function entrarNaRevisao(q, data = hojeTexto()) {
  q.revisao = { desde: data, revisoes: 0, ultimaRevisao: '', ativa: true, saiu: '' };
  return q;
}

/** Data da próxima revisão ('AAAA-MM-DD') ou '' se a questão não está na fila. */
export function proximaDaQuestao(q) {
  if (!q.revisao?.ativa) return '';
  return proximaRevisao({ data: q.revisao.desde, revisoes: q.revisao.revisoes, ultimaRevisao: q.revisao.ultimaRevisao });
}

/**
 * Resposta dada na revisão. Acertou → próximo intervalo (1, 3, 7, 15, 30, 60 dias);
 * depois de acertar as seis, sai da fila. Errou → recomeça amanhã.
 * Devolve { acertou, saiu, proxima }.
 */
export function responderRevisao(q, resposta, data = hojeTexto()) {
  const acertou = resposta === q.gabarito;
  q.respostas = [...q.respostas, { data, resposta, origem: 'revisao' }];
  if (!q.revisao) entrarNaRevisao(q, data);
  if (acertou) {
    q.revisao = { ...q.revisao, revisoes: (q.revisao.revisoes || 0) + 1, ultimaRevisao: data };
    if (q.revisao.revisoes >= INTERVALOS_REVISAO.length) {
      q.revisao = { ...q.revisao, ativa: false, saiu: 'dominada' };
      return { acertou, saiu: true, proxima: '' };
    }
  } else {
    q.revisao = { desde: data, revisoes: 0, ultimaRevisao: data, ativa: true, saiu: '' };
  }
  return { acertou, saiu: false, proxima: proximaDaQuestao(q) };
}

/** Anotações de questões erradas feitas à mão no cadastro do concurso (Objetivos). */
function anotacoes(objetivos) {
  const r = [];
  for (const o of objetivos) {
    if (o.tipo !== 'concurso') continue;
    for (const e of o.erros || []) r.push({ objetivo: o, erro: e, proxima: proximaRevisao(e) });
  }
  return r;
}

/**
 * A fila de um dia: questões do banco e anotações do concurso com revisão
 * marcada até aquela data (as atrasadas também). Ordem: as mais antigas primeiro.
 *   { questoes: [q], anotacoes: [{ objetivo, erro, proxima }], total }
 */
export function filaDoDia(questoes, objetivos, data = hojeTexto()) {
  const qs = questoes.filter((q) => !anulada(q) && q.revisao?.ativa && proximaDaQuestao(q) <= data)
    .sort((a, b) => proximaDaQuestao(a).localeCompare(proximaDaQuestao(b)) || materiaDe(a).localeCompare(materiaDe(b), 'pt-BR'));
  const an = anotacoes(objetivos).filter((x) => x.proxima <= data).sort((a, b) => a.proxima.localeCompare(b.proxima));
  return { questoes: qs, anotacoes: an, total: qs.length + an.length };
}

/** Quantas revisões em cada um dos próximos dias (para "o que vem por aí"). */
export function proximosDias(questoes, objetivos, n = 7) {
  const base = hoje();
  return Array.from({ length: n }, (_, k) => {
    const dia = paraTexto(somarDias(base, k + 1));
    const qtd = questoes.filter((q) => !anulada(q) && proximaDaQuestao(q) === dia).length
      + anotacoes(objetivos).filter((x) => x.proxima === dia).length;
    return { dia, qtd };
  });
}

/**
 * Marca ou desmarca "anulada". Anulada sai da fila e deixa de contar nos
 * resultados; ao voltar a valer, volta para a fila se estava nela.
 */
export function marcarAnulada(q, anular, nota = '') {
  if (anular) {
    q.situacao = 'anulada';
    q.notaSituacao = nota;
    if (q.revisao?.ativa) q.revisao = { ...q.revisao, ativa: false, saiu: 'anulada' };
  } else {
    q.situacao = q.gabaritoOriginal && q.gabaritoOriginal !== q.gabarito ? 'alterada' : 'normal';
    q.notaSituacao = nota;
    if (q.revisao?.saiu === 'anulada') q.revisao = { ...q.revisao, ativa: true, saiu: '' };
  }
  return q;
}

/**
 * Troca o gabarito (guarda o original na primeira troca). Os resultados
 * dos simulados são recalculados sozinhos. A fila é reavaliada pela sua
 * última resposta: se agora ela está certa, a questão sai da fila (se ainda
 * não tinha revisões); se agora está errada, entra.
 * Devolve 'saiu' | 'entrou' | ''.
 */
export function alterarGabarito(q, nova, nota = '') {
  if (!nova || nova === q.gabarito) return '';
  if (!q.gabaritoOriginal) q.gabaritoOriginal = q.gabarito;
  q.gabarito = nova;
  if (q.situacao !== 'anulada') q.situacao = q.gabarito === q.gabaritoOriginal ? 'normal' : 'alterada';
  if (q.gabarito === q.gabaritoOriginal) q.gabaritoOriginal = '';
  q.notaSituacao = nota || q.notaSituacao;
  const ultima = [...q.respostas].reverse().find((r) => r.resposta);
  if (!ultima || anulada(q)) return '';
  if (ultima.resposta === q.gabarito && q.revisao?.ativa && !q.revisao.revisoes) {
    q.revisao = { ...q.revisao, ativa: false, saiu: 'gabarito' };
    return 'saiu';
  }
  if (ultima.resposta !== q.gabarito && !q.revisao?.ativa) {
    entrarNaRevisao(q, hojeTexto());
    return 'entrou';
  }
  return '';
}

/* ------------------------------------------------------------------------
 * 5. Desempenho por matéria ao longo do tempo
 * ---------------------------------------------------------------------- */

/**
 * Para cada matéria, um ponto por simulado concluído (data, % de acerto,
 * questões), em ordem de data. Também o geral.
 *   { geral: [ponto], materias: [{ materia, pontos: [ponto], total, acertos, pct }] }
 */
export function desempenho(simulados, porId) {
  const concluidos = simulados.filter((s) => s.estado === 'concluido')
    .sort((a, b) => (a.concluidoEm || a.data).localeCompare(b.concluidoEm || b.data));
  const geral = [];
  const materias = new Map();
  for (const s of concluidos) {
    const r = resultadoSimulado(s, porId);
    if (!r.total) continue;
    const data = (s.concluidoEm || '').slice(0, 10) || s.data;
    geral.push({ data, pct: r.pct, total: r.total, acertos: r.acertos, titulo: s.titulo, id: s.id });
    for (const m of r.porMateria) {
      if (!materias.has(m.materia)) materias.set(m.materia, { materia: m.materia, pontos: [], total: 0, acertos: 0 });
      const x = materias.get(m.materia);
      x.pontos.push({ data, pct: m.pct, total: m.total, acertos: m.acertos, titulo: s.titulo, id: s.id });
      x.total += m.total;
      x.acertos += m.acertos;
    }
  }
  return {
    geral,
    materias: [...materias.values()].map((m) => ({ ...m, pct: m.total ? Math.round((m.acertos / m.total) * 100) : 0 }))
      .sort((a, b) => a.materia.localeCompare(b.materia, 'pt-BR')),
  };
}

/** Acerto nas revisões (todas as respostas dadas na fila). */
export function acertoNasRevisoes(questoes) {
  let total = 0;
  let acertos = 0;
  for (const q of questoes) {
    if (anulada(q)) continue;
    for (const r of q.respostas) if (r.origem === 'revisao') { total++; if (r.resposta === q.gabarito) acertos++; }
  }
  return { total, acertos, pct: total ? Math.round((acertos / total) * 100) : 0 };
}

/* ------------------------------------------------------------------------
 * 6. Rotina e Planejador
 * ---------------------------------------------------------------------- */

/**
 * O que foi feito no banco em cada dia (para a Rotina contar como dia de estudo):
 * Map(data → { revisadas, simulados: [titulo], anotacoes })
 */
export function atividadePorDia(questoes, simulados, objetivos) {
  const dias = new Map();
  const dia = (d) => {
    if (!dias.has(d)) dias.set(d, { revisadas: 0, simulados: [], anotacoes: 0 });
    return dias.get(d);
  };
  for (const q of questoes) for (const r of q.respostas) if (r.origem === 'revisao' && valida(r.data)) dia(r.data).revisadas++;
  for (const s of simulados) if (s.estado === 'concluido' && s.concluidoEm) dia(paraTexto(new Date(s.concluidoEm))).simulados.push(s.titulo);
  for (const o of objetivos) for (const e of o.erros || []) if (valida(e.ultimaRevisao)) dia(e.ultimaRevisao).anotacoes++;
  return dias;
}

/**
 * Tarefa semanal "Revisar a fila de questões" no Planejador (origem 'questoes').
 * Uma por semana: mostra quantas já foram revisadas e fica feita quando não
 * sobra nenhuma revisão marcada até domingo. Semanas passadas não feitas saem
 * (a fila em si continua no banco).
 * Devolve { novas, mudadas, removidas } (as tarefas recebidas são alteradas).
 */
export function sincronizarFila(questoes, objetivos, tarefas) {
  const semana = semanaAtual();
  const domingo = domingoDe(semana);
  const novas = [];
  const mudadas = [];
  const removidas = tarefas.filter((t) => t.origem === 'questoes' && !t.feito && t.semana < semana);

  const pendentes = new Set();
  const revisadas = new Set();
  let ultimaData = '';
  for (const q of questoes) {
    if (anulada(q)) continue;
    const p = proximaDaQuestao(q);
    if (p && p <= domingo) pendentes.add(q.id);
    for (const r of q.respostas) {
      if (r.origem === 'revisao' && r.data >= semana && r.data <= domingo) { revisadas.add(q.id); if (r.data > ultimaData) ultimaData = r.data; }
    }
  }
  for (const x of anotacoes(objetivos)) {
    const id = `${x.objetivo.id}|${x.erro.id}`;
    if (x.proxima <= domingo) pendentes.add(id);
    const u = x.erro.ultimaRevisao;
    if (valida(u) && u >= semana && u <= domingo) { revisadas.add(id); if (u > ultimaData) ultimaData = u; }
  }
  const total = new Set([...pendentes, ...revisadas]).size;
  const feitas = [...revisadas].filter((id) => !pendentes.has(id)).length;
  const existente = tarefas.find((t) => t.origem === 'questoes' && t.semana === semana && !removidas.includes(t));
  if (!total) {
    if (existente && !existente.feito && !existente.ajustada) removidas.push(existente);
    return { novas, mudadas, removidas };
  }
  const concursos = objetivos.filter(usaQuestoes);
  const titulo = pendentes.size
    ? `Revisar a fila de questões (${feitas} de ${total} nesta semana)`
    : `Fila de questões em dia (${feitas} ${feitas === 1 ? 'revisada' : 'revisadas'} nesta semana)`;
  const minutos = Math.max(15, Math.min(120, Math.round((total * 2) / 5) * 5));
  const pronta = !pendentes.size && feitas > 0;
  if (!existente) {
    const agora = new Date().toISOString();
    novas.push({
      id: '', objetivoId: concursos.length === 1 ? concursos[0].id : '', titulo, categoria: 'questoes', minutos,
      semana, prazo: domingo, feito: pronta, feitoEm: pronta ? ultimaData : '', feitoAuto: pronta, nota: '', origem: 'questoes',
      ajustada: false, chave: `questoes|${semana}`, cadeia: '', ordem: 0, serie: 'questoes', checklistId: '', marcaChecklist: false,
      criadoEm: agora, atualizadoEm: agora,
    });
    return { novas, mudadas, removidas };
  }
  const antes = JSON.stringify([existente.titulo, existente.minutos, existente.feito]);
  if (!existente.ajustada) { existente.titulo = titulo; existente.minutos = minutos; }
  if (pronta && !existente.feito) { existente.feito = true; existente.feitoEm = ultimaData || hojeTexto(); existente.feitoAuto = true; }
  if (!pronta && existente.feito && existente.feitoAuto) { existente.feito = false; existente.feitoEm = ''; existente.feitoAuto = false; }
  if (JSON.stringify([existente.titulo, existente.minutos, existente.feito]) !== antes) mudadas.push(existente);
  return { novas, mudadas, removidas };
}

/* ------------------------------------------------------------------------
 * 7. Instruções para o Claude e exemplo
 * ---------------------------------------------------------------------- */

const MODELO_JSON = {
  banca: 'Nome da banca (ex.: FGV)',
  ano: 2024,
  orgao: 'Órgão do concurso',
  cargo: 'Cargo',
  questoes: [
    {
      numero: 1,
      materia: 'Língua Portuguesa',
      assunto: 'Concordância verbal',
      enunciado: 'Texto completo da questão, com o texto de apoio quando houver.',
      alternativas: ['Texto da alternativa A', 'Texto da alternativa B', 'Texto da alternativa C', 'Texto da alternativa D', 'Texto da alternativa E'],
      gabarito: 'C',
      comentario: 'Por que a C está certa (1 a 3 frases) ou null.',
    },
    {
      numero: 2,
      materia: 'Direito Administrativo',
      assunto: 'Atos administrativos',
      enunciado: 'Item de certo ou errado (estilo Cebraspe).',
      alternativas: ['Certo', 'Errado'],
      gabarito: 'E',
      comentario: null,
    },
  ],
  puladas: [{ numero: 37, motivo: 'depende de uma imagem' }],
  continuarDe: null,
};

export const MODOS_INSTRUCOES = {
  prova: 'Extrair de uma prova (PDF da prova e do gabarito)',
  material: 'Criar questões a partir de um material (PDF de estudo)',
};

export function instrucoes(modo = 'prova') {
  const comum = [
    'REGRAS DO FORMATO',
    '1. Responda APENAS com o JSON: sem texto antes ou depois e sem ``` em volta.',
    '2. Use aspas retas ("), sem comentários e sem vírgula depois do último item de uma lista.',
    '3. "alternativas": lista com o texto de cada alternativa, na ordem (A, B, C…), SEM a letra no começo.',
    '4. "gabarito": só a LETRA da alternativa correta ("A" a "E"). Questões de certo ou errado: "alternativas": ["Certo", "Errado"] e "gabarito": "C" (certo) ou "E" (errado).',
    '5. "materia" e "assunto" em toda questão. Use os nomes de matéria do edital quando eu informar; mantenha sempre o mesmo nome para a mesma matéria.',
    '6. "banca", "ano", "orgao" e "cargo" no topo valem para todas as questões (pode repetir dentro de uma questão se for diferente).',
    '7. Se a resposta for ficar longa demais, pare numa questão completa, feche o JSON e ponha em "continuarDe" o número da próxima questão; eu vou pedir “continue”.',
  ];
  const corpo = modo === 'material'
    ? [
      'Vou te enviar um material de estudo (PDF ou texto). Crie questões INÉDITAS de múltipla escolha a partir dele, no estilo de concurso público, para eu importar no meu app de estudos "Prumo" (Banco de questões).',
      '',
      'O QUE EU QUERO',
      '- Quantidade: [ESCREVA AQUI, ex.: 20 questões].',
      '- Estilo da banca: [ESCREVA AQUI, ex.: FGV, Cebraspe (certo ou errado), FCC — ou "qualquer"].',
      '- Matéria: [ESCREVA AQUI o nome da matéria como está no edital].',
      '- Cada questão com 5 alternativas (ou certo/errado, se a banca for assim), uma só correta, distratores plausíveis e sem pegadinhas sem base no material.',
      '- Baseie-se SÓ no material enviado. Nada de informação de fora que possa estar desatualizada.',
      '- "comentario" obrigatório: explique em 1 a 3 frases por que a correta está certa, citando a página ou o trecho do material.',
      '- Em "banca", escreva "Inédita (estilo X)"; em "ano", null; em "puladas", [].',
      '- Varie os assuntos e a dificuldade; não repita a mesma ideia em duas questões.',
    ]
    : [
      'Vou te enviar o PDF (ou o texto) de uma prova de concurso e, se houver, o gabarito. Transforme as questões num JSON para eu importar no meu app de estudos "Prumo" (Banco de questões).',
      '',
      'COMO LER A PROVA',
      '- Copie o enunciado e as alternativas exatamente como estão (só junte palavras quebradas pelo PDF e tire números de página e cabeçalhos).',
      '- Texto de apoio ("Leia o texto a seguir para responder às questões 1 a 5"): repita o texto no começo do enunciado de CADA questão que depende dele.',
      '- Use o gabarito DEFINITIVO, se eu enviar. Questão anulada: acrescente "anulada": true. Gabarito que mudou do preliminar para o definitivo: "gabarito" = definitivo e "gabaritoOriginal" = preliminar.',
      '- Não invente. Sem gabarito no material, use "gabarito": null (eu vou conferir). "comentario" só se tiver segurança; senão null.',
      '- Questão que depende de imagem, gráfico ou tabela impossível de transcrever: deixe de fora e anote em "puladas" com o número e o motivo.',
      '- Se a prova tiver vários cargos, pergunte antes qual eu quero.',
    ];
  return [
    ...corpo,
    '',
    ...comum,
    '',
    'FORMATO (exemplo com uma questão de múltipla escolha e uma de certo ou errado):',
    JSON.stringify(MODELO_JSON, null, 2),
    '',
    modo === 'material' ? 'Agora leia o material que vou enviar e responda só com o JSON.' : 'Agora leia a prova que vou enviar e responda só com o JSON.',
  ].join('\n');
}

/** Cabeçalho do CSV aceito (para mostrar na tela). */
export const CABECALHO_CSV = 'numero;materia;assunto;enunciado;A;B;C;D;E;gabarito;banca;ano;cargo;orgao;comentario;anulada';

/** Questões fictícias para conhecer a tela. */
export function exemplo() {
  const ano = new Date().getFullYear() - 1;
  return JSON.stringify({
    banca: 'Banca Exemplo',
    ano,
    orgao: 'Tribunal Fictício',
    cargo: 'Analista',
    questoes: [
      { numero: 1, materia: 'Língua Portuguesa', assunto: 'Concordância verbal', enunciado: 'Assinale a alternativa em que a concordância verbal está de acordo com a norma-padrão.', alternativas: ['Fazem dois anos que estudo para concursos.', 'Houveram muitas dúvidas na prova.', 'Faz dois anos que estudo para concursos.', 'Existe muitas questões repetidas.', 'Deve haver muitas questões e devem haver revisões.'], gabarito: 'C', comentario: 'O verbo "fazer" indicando tempo decorrido é impessoal e fica no singular.' },
      { numero: 2, materia: 'Língua Portuguesa', assunto: 'Crase', enunciado: 'Em qual frase o acento grave indicativo de crase está empregado corretamente?', alternativas: ['Fui à pé até o fórum.', 'Entreguei o recurso à banca.', 'Começou à chover durante a prova.', 'Referiu-se à todos os candidatos.', 'Estudou de segunda à sexta.'], gabarito: 'B', comentario: '"Entregar algo a alguém" + artigo "a" de "a banca" = à.' },
      { numero: 3, materia: 'Direito Administrativo', assunto: 'Princípios', enunciado: 'O princípio que exige que a administração pública atue de forma neutra, sem favorecer ou prejudicar pessoas determinadas, é o da', alternativas: ['legalidade.', 'impessoalidade.', 'moralidade.', 'publicidade.', 'eficiência.'], gabarito: 'B', comentario: 'Impessoalidade: a atuação visa ao interesse público, não a pessoas determinadas.' },
      { numero: 4, materia: 'Direito Administrativo', assunto: 'Atos administrativos', enunciado: 'A revogação de um ato administrativo ocorre por razões de conveniência e oportunidade e produz efeitos retroativos (ex tunc).', alternativas: ['Certo', 'Errado'], gabarito: 'E', comentario: 'A revogação produz efeitos dali para a frente (ex nunc).' },
      { numero: 5, materia: 'Direito Administrativo', assunto: 'Licitações', enunciado: 'Questão anulada pela banca no gabarito definitivo (exemplo).', alternativas: ['Primeira opção', 'Segunda opção', 'Terceira opção', 'Quarta opção', 'Quinta opção'], gabarito: 'A', anulada: true, comentario: null },
      { numero: 6, materia: 'Raciocínio Lógico', assunto: 'Proposições', enunciado: 'A negação de "Todo candidato estudou" é:', alternativas: ['Nenhum candidato estudou.', 'Algum candidato não estudou.', 'Todo candidato não estudou.', 'Algum candidato estudou.', 'Nenhum candidato deixou de estudar.'], gabarito: 'B', gabaritoOriginal: 'A', comentario: 'Gabarito alterado no definitivo: a negação de "todo A é B" é "algum A não é B".' },
      { numero: 7, materia: 'Raciocínio Lógico', assunto: 'Porcentagem', enunciado: 'Um candidato acertou 45 de 60 questões. Qual foi o seu percentual de acerto?', alternativas: ['65%', '70%', '75%', '80%', '85%'], gabarito: 'C', comentario: '45 ÷ 60 = 0,75 = 75%.' },
      { numero: 8, materia: '', assunto: 'Ética', enunciado: 'Questão de exemplo sem matéria informada: o app avisa e permite preencher antes de salvar. Qual alternativa é a correta?', alternativas: ['Esta', 'Aquela', 'Nenhuma'], gabarito: 'A', comentario: null },
    ],
    puladas: [],
    continuarDe: null,
  }, null, 2);
}
