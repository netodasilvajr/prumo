/*
 * edital.js — regras do "Importar edital" (etapa H).
 *
 * Caminho dos dados:
 *   1. Você pede ao Claude (fora do app) para ler um edital e responder com
 *      um JSON no formato descrito em instrucoes(). O app NÃO acessa a internet.
 *   2. validar(texto) confere o JSON colado e o transforma numa lista de
 *      "campos" para revisar — um por informação (prazo, vaga, documento…).
 *      Erros que impedem a leitura vêm em "erros"; pequenos consertos feitos
 *      sozinhos (ex.: data 15/03/2027 → 2027-03-15) vêm em "avisos".
 *   3. Na tela, cada campo começa "a confirmar"; você aprova ou ignora.
 *   4. aplicarCampos(campos, objetivo) grava SÓ os aprovados no objetivo
 *      (novo ou existente): cadastro, checklist (etapa C) e datas que vão
 *      para o Calendário (etapa B). As tarefas do Planejador (etapa D) são
 *      refeitas pela tela, com gerarPlanosNoBanco() de planejador.js.
 *
 * Cada campo: { id, tipo, grupo, rotulo, entrada, valor, status, problema, campo }
 *   tipo    — 'escalar' (um valor do cadastro) ou o tipo de item de lista
 *             ('evento', 'requisito', 'taxa', 'documento', 'linha', 'docente', 'materia', 'etapa')
 *   campo   — só nos escalares: nome do campo no objetivo (ver modelo.js)
 *   valor   — texto (escalares) ou objeto com as partes do item (ver PARTES)
 *   status  — 'confirmar' | 'aprovado' | 'ignorado'
 */
import { lerData, paraTexto, somarDias, hoje, formatarData } from './datas.js';
import { TIPOS, ROTULO_PRAZO, objetivoEmBranco, normalizar } from './modelo.js';
import { novoItem, listaSugerida, secoesDoTipo, dividirEmItens, itensDe } from './checklist.js';

const TODOS = ['mestrado', 'concurso', 'livre'];
const MC = ['mestrado', 'concurso'];

/** Grupos da tela de revisão, na ordem em que aparecem. */
export const GRUPOS = [
  ['ident', 'Identificação'],
  ['prazos', 'Prazos e datas'],
  ['vagas', 'Vagas e requisitos'],
  ['taxas', 'Taxas e bolsas'],
  ['docs', 'Documentos'],
  ['prof', 'Proficiência e cartas'],
  ['linhas', 'Linhas de pesquisa e docentes'],
  ['materias', 'Matérias e assuntos'],
  ['etapas', 'Etapas'],
  ['fonte', 'Fonte e notas'],
];
export function tituloGrupo(chave, tipo) {
  if (chave === 'etapas' && tipo === 'concurso') return 'Etapas do concurso';
  return (GRUPOS.find(([c]) => c === chave) || [, chave])[1];
}

/** Campos de um valor só. "rotulo" pode variar por tipo. */
const ESCALARES = [
  { json: 'nome', campo: 'nome', grupo: 'ident', tipos: TODOS, rotulo: { mestrado: 'Programa', concurso: 'Nome do concurso', livre: 'Nome do objetivo' } },
  { json: 'instituicao', aliases: ['orgao', 'universidade'], campo: 'instituicao', grupo: 'ident', tipos: MC, rotulo: { mestrado: 'Instituição', concurso: 'Órgão' } },
  { json: 'cargo', campo: 'cargo', grupo: 'ident', tipos: ['concurso'], rotulo: 'Cargo' },
  { json: 'banca', campo: 'banca', grupo: 'ident', tipos: ['concurso'], rotulo: 'Banca' },
  { json: 'area', campo: 'area', grupo: 'ident', tipos: ['mestrado'], rotulo: 'Área' },
  { json: 'pais', campo: 'pais', grupo: 'ident', tipos: ['mestrado'], rotulo: 'País' },
  { json: 'idioma', campo: 'idioma', grupo: 'ident', tipos: ['mestrado'], rotulo: 'Idioma do programa' },
  { json: 'ciclo', aliases: ['cicloAlvo', 'edicao', 'ano', 'turma'], campo: 'cicloAlvo', grupo: 'ident', tipos: MC, rotulo: { mestrado: 'Ciclo / turma', concurso: 'Ano / edição' } },
  { json: 'descricao', campo: 'descricao', grupo: 'ident', tipos: ['livre'], rotulo: 'Tema e descrição', entrada: 'area' },
  { json: 'prazoInscricao', aliases: ['prazo', 'fimDasInscricoes', 'fimInscricoes', 'inscricoesAte'], campo: 'prazo', grupo: 'prazos', tipos: MC, entrada: 'data', rotulo: ROTULO_PRAZO },
  { json: 'dataAlvo', aliases: ['prazo'], campo: 'prazo', grupo: 'prazos', tipos: ['livre'], entrada: 'data', rotulo: 'Data-alvo' },
  { json: 'dataProva', campo: 'dataProva', grupo: 'prazos', tipos: ['concurso'], entrada: 'data', rotulo: 'Data da prova' },
  { json: 'previsao', aliases: ['prazoEstimado'], campo: 'prazoEstimado', grupo: 'prazos', tipos: TODOS, rotulo: 'Previsão (se ainda não há data)' },
  { json: 'vagas', campo: 'vagas', grupo: 'vagas', tipos: MC, rotulo: 'Vagas' },
  { json: 'bolsas', campo: 'bolsas', grupo: 'taxas', tipos: ['mestrado'], rotulo: 'Bolsas' },
  { json: 'proficiencia', campo: 'proficiencia', grupo: 'prof', tipos: ['mestrado'], rotulo: 'Proficiência exigida' },
  { json: 'cartasDeRecomendacao', aliases: ['cartas', 'cartasRecomendacao'], campo: 'cartas', grupo: 'prof', tipos: ['mestrado'], entrada: 'numero', rotulo: 'Cartas de recomendação (quantas)' },
  { json: 'linkEdital', aliases: ['link', 'url', 'edital'], campo: 'linkEdital', grupo: 'fonte', tipos: TODOS, entrada: 'url', rotulo: { livre: 'Link de referência', mestrado: 'Link do edital', concurso: 'Link do edital' } },
  { json: 'fonte', campo: 'fonte', grupo: 'fonte', tipos: TODOS, rotulo: 'Fonte das informações' },
  { json: 'observacoes', aliases: ['notas', 'obs'], campo: 'notas', grupo: 'fonte', tipos: TODOS, entrada: 'area', rotulo: 'Notas' },
];

/** Listas: cada elemento vira um campo para aprovar separadamente. */
const LISTAS = [
  { json: 'outrasDatas', aliases: ['datas', 'eventos', 'cronograma'], item: 'evento', grupo: 'prazos', tipos: TODOS },
  { json: 'requisitos', item: 'requisito', grupo: 'vagas', tipos: MC },
  { json: 'taxas', item: 'taxa', grupo: 'taxas', tipos: MC },
  { json: 'documentos', item: 'documento', grupo: 'docs', tipos: MC },
  { json: 'linhasDePesquisa', aliases: ['linhas'], item: 'linha', grupo: 'linhas', tipos: ['mestrado'] },
  { json: 'docentes', aliases: ['orientadores'], item: 'docente', grupo: 'linhas', tipos: ['mestrado'] },
  { json: 'materias', item: 'materia', grupo: 'materias', tipos: ['concurso'] },
  { json: 'etapas', item: 'etapa', grupo: 'etapas', tipos: ['concurso', 'livre'] },
];

/** Partes de cada tipo de item: [chave, rótulo, entrada]. A primeira é a obrigatória. */
export const PARTES = {
  evento: [['titulo', 'O quê', 'texto'], ['prazo', 'Data', 'data']],
  requisito: [['titulo', 'Requisito', 'texto']],
  taxa: [['titulo', 'Taxa', 'texto'], ['valor', 'Valor', 'texto'], ['prazo', 'Pagar até', 'data']],
  documento: [['titulo', 'Documento', 'texto'], ['prazo', 'Entregar até', 'data'], ['nota', 'Observação', 'texto']],
  linha: [['titulo', 'Linha de pesquisa', 'texto']],
  docente: [['nome', 'Nome', 'texto'], ['tema', 'Tema', 'texto'], ['link', 'Página', 'url']],
  materia: [['nome', 'Matéria', 'texto'], ['peso', 'Peso', 'numero'], ['assuntos', 'Assuntos (um por linha)', 'area']],
  etapa: [['titulo', 'Etapa', 'texto'], ['prazo', 'Data', 'data'], ['nota', 'Observação', 'texto']],
};
export const ROTULOS_ITEM = {
  evento: 'Outra data', requisito: 'Requisito', taxa: 'Taxa', documento: 'Documento',
  linha: 'Linha de pesquisa', docente: 'Docente', materia: 'Matéria', etapa: 'Etapa',
};
/** Outros nomes aceitos para as partes dos itens (o Claude às vezes varia). */
const APELIDOS_PARTE = {
  titulo: ['titulo', 'nome', 'descricao', 'texto', 'item', 'requisito', 'documento', 'linha', 'etapa', 'evento'],
  prazo: ['prazo', 'data', 'ate', 'vencimento', 'quando'],
  nota: ['observacao', 'observacoes', 'obs', 'nota', 'detalhe'],
  valor: ['valor', 'preco', 'custo'],
  nome: ['nome', 'titulo', 'materia', 'docente'],
  tema: ['tema', 'area', 'pesquisa'],
  link: ['link', 'url', 'pagina', 'lattes'],
  peso: ['peso', 'pesos'],
  assuntos: ['assuntos', 'conteudo', 'conteudos', 'topicos', 'conteudoProgramatico'],
};
const CHAVES_META = ['tipo', 'formato', 'versao'];

/* ------------------------------------------------------------------------
 * Pequenas ferramentas
 * ---------------------------------------------------------------------- */

const semAcento = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '');
/** "Linhas de Pesquisa" / "linhas_de_pesquisa" / "linhasDePesquisa" → "linhasdepesquisa" */
const chaveSimples = (t) => semAcento(t).toLowerCase().replace(/[^a-z0-9]/g, '');
const comparavel = (t) => semAcento(t).trim().toLowerCase().replace(/\s+/g, ' ');
const valida = (t) => /^\d{4}-\d{2}-\d{2}$/.test(t || '') && Boolean(lerData(t)) && paraTexto(lerData(t)) === t;
const vazio = (v) => v === null || v === undefined || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && !v.length);
const rotuloDe = (def, tipo) => (typeof def.rotulo === 'string' ? def.rotulo : def.rotulo[tipo] || '');

/**
 * Lê uma data do edital. Aceita "2027-03-15", "2027-03-15T10:00" e "15/03/2027".
 * Devolve { data, convertida } ou { data: '', original } se não reconhecer.
 */
export function lerDataEdital(v) {
  if (vazio(v)) return { data: '' };
  const t = String(v).trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/);
  if (m) {
    const d = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    if (valida(d)) return { data: d, convertida: d !== t };
  }
  m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) {
    const d = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    if (valida(d)) return { data: d, convertida: true };
  }
  return { data: '', original: t };
}

/** "2,5" → 2.5; "" → ''; texto que não é número → null. */
function lerNumero(v) {
  if (vazio(v)) return '';
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const n = Number(String(v).trim().replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

/** Texto de um valor simples (número vira texto; lista de textos vira "a; b"). */
function lerTexto(v) {
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v) && v.every((x) => typeof x === 'string' || typeof x === 'number')) return v.join('; ');
  return null;
}

/* ------------------------------------------------------------------------
 * 1. Ler o texto colado
 * ---------------------------------------------------------------------- */

/** Linha, coluna e o trecho com uma setinha embaixo do ponto do erro. */
function localizar(texto, pos) {
  const antes = texto.slice(0, pos);
  const linha = antes.split('\n').length;
  const coluna = pos - antes.lastIndexOf('\n');
  const linhas = texto.split('\n');
  const ini = Math.max(0, linha - 2);
  const trecho = linhas.slice(ini, linha).map((l, i) => `${String(ini + i + 1).padStart(3)} | ${l}`);
  trecho.push(`${' '.repeat(3)} | ${' '.repeat(Math.max(0, coluna - 1))}^`);
  return { linha, coluna, trecho: trecho.join('\n') };
}

/** Explica, em português, por que o JSON não pôde ser lido. */
function explicarErroJson(texto, erro) {
  const msg = String(erro && erro.message || '');
  let pos = null;
  const mPos = msg.match(/position (\d+)/i);
  const mLinha = msg.match(/line (\d+) column (\d+)/i);
  if (mPos) pos = Number(mPos[1]);
  else if (mLinha) {
    const ls = texto.split('\n');
    pos = ls.slice(0, Number(mLinha[1]) - 1).reduce((s, l) => s + l.length + 1, 0) + Number(mLinha[2]) - 1;
  } else if (/end of (json )?input|unterminated|unexpected end/i.test(msg)) pos = texto.length;
  const dicas = [];
  if (/[“”‘’]/.test(texto)) dicas.push('Há aspas curvas (“ ” ou ‘ ’). O JSON só aceita aspas retas ("). Isso costuma acontecer quando o texto passa por um editor como o Word.');
  if (/,\s*[}\]]/.test(texto)) dicas.push('Há uma vírgula sobrando logo antes de } ou ].');
  if (/^\s*\/\/|\/\*/m.test(texto)) dicas.push('Há comentários (// ou /* */), que o JSON não aceita.');
  if (/'[^'\n]{1,40}'\s*:/.test(texto)) dicas.push('Os nomes dos campos estão entre aspas simples; use aspas duplas (").');
  const abre = (texto.match(/[{[]/g) || []).length;
  const fecha = (texto.match(/[}\]]/g) || []).length;
  if (abre > fecha) dicas.push('O JSON parece estar incompleto (faltam } ou ] no fim). Copie a resposta inteira do Claude — se ela foi cortada, peça “continue”.');
  if (!dicas.length) dicas.push('Confira se falta uma vírgula entre dois campos ou se alguma aspa ficou sem fechar.');
  dicas.push('Se não achar o problema, peça ao Claude: “Corrija o JSON e responda só com ele.”');
  const onde = pos !== null ? localizar(texto, Math.min(pos, texto.length)) : null;
  return {
    titulo: 'O texto colado não é um JSON válido',
    detalhe: onde ? `O problema está perto da linha ${onde.linha}, coluna ${onde.coluna}.` : '',
    trecho: onde ? onde.trecho : '',
    dicas,
  };
}

/**
 * Tira cercas de código (```json … ```) e textos antes/depois do JSON.
 * Devolve { json } ou { erro }.
 */
export function extrairJson(textoColado, avisos) {
  let t = String(textoColado || '').replace(/^﻿/, '').trim();
  if (!t) return { erro: { titulo: 'Nada foi colado', detalhe: 'Cole no campo acima o JSON que o Claude respondeu.', dicas: [] } };
  const cerca = t.match(/```(?:json|JSON)?\s*\n?([\s\S]*?)```/);
  if (cerca) { t = cerca[1].trim(); avisos.push('Tirei as marcas de código (```) que vieram junto com o JSON.'); }
  if (t[0] !== '{' && t[0] !== '[') {
    const ini = t.indexOf('{');
    if (ini < 0) {
      return { erro: { titulo: 'Não encontrei um JSON no texto colado', detalhe: 'O JSON começa com { e termina com }. Confira se você copiou a resposta certa do Claude.', dicas: [] } };
    }
    t = t.slice(ini);
    avisos.push('Ignorei o texto que vinha antes do JSON.');
  }
  const fim = Math.max(t.lastIndexOf('}'), t.lastIndexOf(']'));
  if (fim >= 0 && fim < t.length - 1) { t = t.slice(0, fim + 1); avisos.push('Ignorei o texto que vinha depois do JSON.'); }
  try {
    return { json: JSON.parse(t) };
  } catch (e) {
    return { erro: explicarErroJson(t, e) };
  }
}

/** Reconhece o tipo: "concurso público", "Tema livre", "Mestrado"… */
function lerTipo(v) {
  const k = chaveSimples(v);
  if (!k) return '';
  if (k.startsWith('mestrado') || k.includes('posgraduacao') || k === 'pos') return 'mestrado';
  if (k.startsWith('concurso')) return 'concurso';
  if (k.startsWith('livre') || k.startsWith('temalivre') || k === 'tema' || k === 'outro') return 'livre';
  return null;
}

/* ------------------------------------------------------------------------
 * 2. Validar e montar os campos para revisão
 * ---------------------------------------------------------------------- */

/**
 * Confere o texto colado. Devolve:
 *   { erros: [{ titulo, detalhe, trecho, dicas }], avisos: [texto], tipo, nome, instituicao, campos }
 * Com erros, não há campos (nada a revisar).
 */
export function validar(textoColado) {
  const avisos = [];
  const lido = extrairJson(textoColado, avisos);
  if (lido.erro) return { erros: [lido.erro], avisos, campos: [] };
  let dados = lido.json;

  if (Array.isArray(dados)) {
    if (dados.length === 1 && dados[0] && typeof dados[0] === 'object') {
      dados = dados[0];
      avisos.push('O JSON veio dentro de uma lista [ ]; usei o único objetivo que havia nela.');
    } else {
      return {
        erros: [{
          titulo: 'O JSON tem mais de um objetivo',
          detalhe: `Encontrei uma lista com ${dados.length} itens. Importe um edital por vez: peça ao Claude um JSON para cada objetivo.`,
          dicas: [],
        }],
        avisos, campos: [],
      };
    }
  }
  if (!dados || typeof dados !== 'object' || Array.isArray(dados)) {
    return { erros: [{ titulo: 'Formato inesperado', detalhe: 'O JSON precisa ser um objeto, entre { e }, com campos como "tipo" e "nome".', dicas: [] }], avisos, campos: [] };
  }

  // Chaves do JSON por nome simplificado (aceita acentos, maiúsculas, _ e espaços).
  const porChave = new Map();
  for (const [k, v] of Object.entries(dados)) porChave.set(chaveSimples(k), { original: k, valor: v });

  const erros = [];
  const tipoBruto = porChave.get('tipo');
  const tipo = tipoBruto ? lerTipo(tipoBruto.valor) : '';
  if (!tipoBruto || !tipo) {
    erros.push({
      titulo: tipoBruto ? `Tipo “${String(tipoBruto.valor)}” não reconhecido` : 'Falta o campo "tipo"',
      detalhe: 'Use "tipo": "mestrado", "concurso" ou "livre" (tema livre).',
      dicas: [],
    });
  }
  const nomeBruto = porChave.get('nome');
  const nome = nomeBruto ? lerTexto(nomeBruto.valor) : '';
  if (!nome) {
    erros.push({ titulo: 'Falta o campo "nome"', detalhe: 'Todo objetivo precisa de um nome (ex.: "Mestrado em História" ou "Concurso do Tribunal X — Analista").', dicas: [] });
  }
  if (erros.length) return { erros, avisos, campos: [] };

  const campos = [];
  let seq = 0;
  const novo = (extra) => campos.push({ id: `c${++seq}`, status: 'confirmar', problema: '', ...extra });
  const usadas = new Set(CHAVES_META);
  const pegar = (def) => {
    for (const k of [def.json, ...(def.aliases || [])].map(chaveSimples)) {
      if (porChave.has(k) && !usadas.has(k)) { usadas.add(k); return porChave.get(k); }
    }
    return null;
  };

  // Escalares
  for (const def of ESCALARES.filter((d) => d.tipos.includes(tipo))) {
    const achado = pegar(def);
    if (!achado || vazio(achado.valor)) continue;
    const base = { tipo: 'escalar', campo: def.campo, grupo: def.grupo, rotulo: rotuloDe(def, tipo), entrada: def.entrada || 'texto' };
    const v = achado.valor;
    if (def.entrada === 'data') {
      const d = lerDataEdital(v);
      if (d.data) {
        if (d.convertida) avisos.push(`“${achado.original}”: converti “${v}” para ${formatarData(d.data)}.`);
        novo({ ...base, valor: d.data });
      } else if (def.campo === 'prazo' && !porChave.has('previsao')) {
        // "2º semestre de 2027" não é uma data: vai para a previsão.
        novo({ tipo: 'escalar', campo: 'prazoEstimado', grupo: 'prazos', rotulo: 'Previsão (se ainda não há data)', entrada: 'texto', valor: d.original });
        avisos.push(`“${achado.original}”: “${d.original}” não é uma data exata, então foi para “Previsão”.`);
      } else {
        novo({ ...base, valor: '', problema: `Não reconheci a data “${d.original ?? v}”. Escolha a data certa ou ignore este campo.` });
      }
      continue;
    }
    if (def.entrada === 'numero') {
      const n = lerNumero(v);
      if (n === null || n < 0) novo({ ...base, valor: '', problema: `“${lerTexto(v) ?? '?'}” não é um número. Escreva a quantidade ou ignore.` });
      else novo({ ...base, valor: String(Math.round(n)) });
      continue;
    }
    const t = lerTexto(v);
    if (t === null) { avisos.push(`Ignorei “${achado.original}”: era esperado um texto.`); continue; }
    if (def.entrada === 'url' && !/^https?:\/\//i.test(t)) {
      novo({ ...base, valor: t, problema: 'O link precisa começar com http:// ou https://. Corrija ou ignore.' });
      continue;
    }
    novo({ ...base, valor: t });
  }

  // Listas
  for (const def of LISTAS.filter((d) => d.tipos.includes(tipo))) {
    const achado = pegar(def);
    if (!achado || vazio(achado.valor)) continue;
    let lista = achado.valor;
    if (typeof lista === 'string') {
      lista = dividirEmItens(lista);
      avisos.push(`“${achado.original}” veio como texto; separei em ${lista.length} ${lista.length === 1 ? 'item' : 'itens'}.`);
    } else if (!Array.isArray(lista)) {
      if (lista && typeof lista === 'object') lista = [lista];
      else { avisos.push(`Ignorei “${achado.original}”: era esperada uma lista [ ].`); continue; }
    }
    const partes = PARTES[def.item];
    const principal = partes[0][0];
    let pulados = 0;
    lista.forEach((bruto, i) => {
      const item = {};
      partes.forEach(([p]) => { item[p] = ''; });
      if (typeof bruto === 'string' || typeof bruto === 'number') {
        item[principal] = String(bruto).trim();
      } else if (bruto && typeof bruto === 'object') {
        const doItem = new Map(Object.entries(bruto).map(([k, v]) => [chaveSimples(k), v]));
        for (const [p] of partes) {
          const k = (APELIDOS_PARTE[p] || [p]).map(chaveSimples).find((a) => doItem.has(a) && !vazio(doItem.get(a)));
          if (k) { item[p] = doItem.get(k); doItem.delete(k); }
        }
      }
      if (vazio(item[principal]) || lerTexto(item[principal]) === null) { pulados++; return; }
      item[principal] = lerTexto(item[principal]);
      const problemas = [];
      for (const [p, rot, entrada] of partes.slice(1)) {
        const v = item[p];
        if (vazio(v)) { item[p] = ''; continue; }
        if (entrada === 'data') {
          const d = lerDataEdital(v);
          item[p] = d.data;
          if (!d.data) problemas.push(`${rot}: não reconheci a data “${d.original}”.`);
          else if (d.convertida) avisos.push(`${ROTULOS_ITEM[def.item]} “${item[principal]}”: converti “${v}” para ${formatarData(d.data)}.`);
        } else if (entrada === 'numero') {
          const n = lerNumero(v);
          item[p] = n === null ? '' : String(n);
          if (n === null) problemas.push(`${rot}: “${lerTexto(v) ?? '?'}” não é um número.`);
        } else if (p === 'assuntos') {
          const lst = Array.isArray(v) ? v.map(lerTexto).filter(Boolean) : dividirEmItens(lerTexto(v) || '');
          item[p] = lst.join('\n');
        } else {
          item[p] = lerTexto(v) ?? '';
        }
      }
      if (def.item === 'docente' && item.link && !/^https?:\/\//i.test(item.link)) problemas.push('Página: o link precisa começar com http:// ou https://.');
      novo({ tipo: def.item, grupo: def.grupo, rotulo: ROTULOS_ITEM[def.item], valor: item, problema: problemas.join(' '), ordem: i });
    });
    if (pulados) avisos.push(`“${achado.original}”: ${pulados} ${pulados === 1 ? 'item sem nome foi ignorado' : 'itens sem nome foram ignorados'}.`);
  }

  // Chaves que sobraram: de outro tipo ou desconhecidas.
  const deOutroTipo = new Set([...ESCALARES, ...LISTAS].flatMap((d) => [d.json, ...(d.aliases || [])].map(chaveSimples)));
  for (const [k, { original, valor }] of porChave) {
    if (usadas.has(k) || vazio(valor)) continue;
    if (deOutroTipo.has(k)) avisos.push(`Ignorei “${original}”: esse campo não é usado em ${TIPOS[tipo].toLowerCase()}.`);
    else avisos.push(`Ignorei “${original}”: o app não conhece esse campo.`);
  }

  if (campos.length <= 1) avisos.push('O JSON quase não tem informações além do nome. Confira se o Claude recebeu o edital inteiro.');

  const inst = campos.find((c) => c.campo === 'instituicao');
  return { erros: [], avisos, tipo, nome, instituicao: inst ? inst.valor : '', campos: ordenarCampos(campos) };
}

/** Ordem da tela: pelos grupos e, dentro deles, escalares primeiro e itens na ordem do JSON. */
function ordenarCampos(campos) {
  const pos = new Map(GRUPOS.map(([g], i) => [g, i]));
  return [...campos].sort((a, b) => pos.get(a.grupo) - pos.get(b.grupo)
    || Number(a.tipo !== 'escalar') - Number(b.tipo !== 'escalar')
    || (a.ordem ?? 0) - (b.ordem ?? 0));
}

/** Um campo está pronto para ser aprovado? Devolve o motivo se não estiver. */
export function motivoParaNaoAprovar(c) {
  if (c.tipo === 'escalar') {
    const v = String(c.valor ?? '').trim();
    if (c.campo === 'nome' && !v) return 'O nome não pode ficar vazio.';
    if (c.entrada === 'data' && !valida(v)) return 'Escolha uma data válida ou ignore este campo.';
    if (c.entrada === 'numero' && (v === '' || !(Number(v) >= 0))) return 'Escreva um número ou ignore este campo.';
    if (c.entrada === 'url' && v && !/^https?:\/\//i.test(v)) return 'O link precisa começar com http:// ou https://.';
    if (!v) return 'O campo está vazio: preencha ou ignore.';
    return '';
  }
  const [principal, rotulo] = PARTES[c.tipo][0];
  if (!String(c.valor[principal] || '').trim()) return `Preencha “${rotulo}” ou ignore este item.`;
  for (const [p, rot, entrada] of PARTES[c.tipo]) {
    const v = String(c.valor[p] || '').trim();
    if (entrada === 'data' && v && !valida(v)) return `${rot}: escolha uma data válida ou deixe em branco.`;
    if (entrada === 'numero' && v && !(Number(v.replace(',', '.')) >= 0)) return `${rot}: escreva um número ou deixe em branco.`;
    if (entrada === 'url' && v && !/^https?:\/\//i.test(v)) return `${rot}: o link precisa começar com http:// ou https://.`;
  }
  return '';
}

/* ------------------------------------------------------------------------
 * 3. O que já existe no objetivo (coluna "No app")
 * ---------------------------------------------------------------------- */

/** Seção do checklist onde vai cada tipo de item. */
const secaoTaxa = (tipo) => (tipo === 'mestrado' ? 'taxas' : 'etapas');
const tituloTaxa = (t) => `Pagar: ${String(t || '').trim()}`;
export const TITULO_DOCS_CONCURSO = 'Separar os documentos exigidos';

function acharItem(o, secao, titulo, materia) {
  return (o.checklist || []).find((i) => i.secao === secao && comparavel(i.titulo) === comparavel(titulo)
    && (materia === undefined || comparavel(i.materia) === comparavel(materia)));
}

function descreverItem(i) {
  if (i.feito) return 'Já está no checklist, marcado como feito';
  return ['Já está no checklist', i.prazo ? `até ${formatarData(i.prazo)}` : '', i.nota || ''].filter(Boolean).join(' · ');
}

/**
 * Como esse dado está hoje no objetivo escolhido.
 * Devolve { texto, estado } — estado: 'novo' | 'igual' | 'diferente'.
 */
export function descreverAtual(c, o) {
  if (!o) return { texto: c.tipo === 'escalar' ? 'vazio — objetivo novo' : 'novo — objetivo novo', estado: 'novo' };
  const tipo = o.tipo || 'mestrado';
  if (c.tipo === 'escalar') {
    if (c.campo === 'cartas') {
      const n = itensDe(o, 'cartas').length;
      return { texto: n ? `${n} no checklist` : 'nenhuma no checklist', estado: String(n) === String(c.valor) ? 'igual' : (n ? 'diferente' : 'novo') };
    }
    const atual = String(o[c.campo] ?? '').trim();
    if (!atual) return { texto: 'vazio', estado: 'novo' };
    const igual = comparavel(atual) === comparavel(c.valor);
    if (c.campo === 'notas') return { texto: atual, estado: atual.includes(String(c.valor).trim()) ? 'igual' : 'diferente' };
    return { texto: c.entrada === 'data' ? formatarData(atual) : atual, estado: igual ? 'igual' : 'diferente' };
  }
  const v = c.valor;
  const novo = (texto = 'não está no objetivo') => ({ texto, estado: 'novo' });
  switch (c.tipo) {
    case 'evento': {
      const ev = (o.eventos || []).find((e) => comparavel(e.titulo) === comparavel(v.titulo));
      if (!ev) return novo('não está no Calendário');
      return ev.data === v.prazo ? { texto: `Já no Calendário: ${formatarData(ev.data)}`, estado: 'igual' }
        : { texto: `No Calendário com outra data: ${formatarData(ev.data) || 'sem data'}`, estado: 'diferente' };
    }
    case 'requisito':
      return (o.requisitos || []).some((r) => comparavel(r) === comparavel(v.titulo)) ? { texto: 'Já anotado', estado: 'igual' } : novo();
    case 'linha':
      return (o.linhas || []).some((r) => comparavel(r) === comparavel(v.titulo)) ? { texto: 'Já anotada', estado: 'igual' } : novo();
    case 'docente': {
      const d = (o.docentes || []).find((x) => comparavel(x.nome) === comparavel(v.nome));
      return d ? { texto: `Já anotado${d.tema ? ` · ${d.tema}` : ''}`, estado: 'igual' } : novo();
    }
    case 'taxa': {
      const i = acharItem(o, secaoTaxa(tipo), tituloTaxa(v.titulo));
      return i ? { texto: descreverItem(i), estado: 'diferente' } : novo('não está no checklist');
    }
    case 'documento': {
      if (tipo === 'mestrado') {
        const i = acharItem(o, 'documentos', v.titulo);
        return i ? { texto: descreverItem(i), estado: 'diferente' } : novo('não está no checklist');
      }
      return dividirEmItens(o.documentos).some((d) => comparavel(d) === comparavel(v.titulo))
        ? { texto: 'Já está na lista de documentos', estado: 'igual' } : novo('não está na lista de documentos');
    }
    case 'etapa': {
      const i = acharItem(o, 'etapas', v.titulo);
      return i ? { texto: descreverItem(i), estado: 'diferente' } : novo('não está no checklist');
    }
    case 'materia': {
      const m = (o.materias || []).find((x) => comparavel(x.nome) === comparavel(v.nome));
      if (!m) return novo('matéria nova');
      const n = itensDe(o, 'materias').filter((i) => comparavel(i.materia) === comparavel(m.nome)).length;
      return { texto: `Já cadastrada · peso ${m.peso === '' || m.peso == null ? '—' : m.peso} · ${n} ${n === 1 ? 'assunto' : 'assuntos'} no checklist`, estado: 'diferente' };
    }
    default:
      return novo();
  }
}

/** Objetivo do mesmo tipo com o mesmo nome (e instituição, se as duas tiverem). */
export function acharCorrespondente(objetivos, { tipo, nome, instituicao }) {
  return objetivos.find((o) => (o.tipo || 'mestrado') === tipo && comparavel(o.nome) === comparavel(nome)
    && (!instituicao || !o.instituicao || comparavel(o.instituicao) === comparavel(instituicao))) || null;
}

/* ------------------------------------------------------------------------
 * 4. Aplicar os campos aprovados
 * ---------------------------------------------------------------------- */

/**
 * Grava os campos APROVADOS num objetivo (sem salvar no banco).
 *   base — objetivo existente a atualizar, ou null para criar um novo do "tipo".
 * Nunca apaga nada: itens do checklist já existentes só ganham prazo/nota
 * (e só se ainda não foram feitos); listas recebem o que falta.
 * Devolve { objetivo, resumo: { campos, novos, atualizados, sugeridos } }.
 */
export function aplicarCampos(campos, base, tipo) {
  const o = base ? normalizar(JSON.parse(JSON.stringify(base))) : objetivoEmBranco(tipo);
  o.checklist = o.checklist || [];
  const resumo = { campos: 0, novos: 0, atualizados: 0, sugeridos: 0 };
  const aprovados = campos.filter((c) => c.status === 'aprovado');
  const unir = (lista, valor) => {
    if (!lista.some((x) => comparavel(x) === comparavel(valor))) lista.push(valor);
    return lista;
  };

  /** Acrescenta um item ao checklist ou atualiza o que já existe. */
  const noChecklist = (secao, titulo, { prazo = '', nota = '', materia } = {}) => {
    const atual = acharItem(o, secao, titulo, materia);
    if (atual) {
      if (atual.feito) return;
      let mudou = false;
      if (valida(prazo) && atual.prazo !== prazo) { atual.prazo = prazo; mudou = true; }
      if (nota && atual.nota !== nota) { atual.nota = nota; mudou = true; }
      if (mudou) resumo.atualizados++;
      return;
    }
    o.checklist.push(novoItem(secao, titulo, {
      importado: true, prazo: valida(prazo) ? prazo : '', nota: nota || '', ...(materia !== undefined ? { materia } : {}),
    }));
    resumo.novos++;
  };

  // Escalares primeiro (as notas dos itens sugeridos usam taxas/documentos/proficiência).
  let cartas = null;
  for (const c of aprovados.filter((x) => x.tipo === 'escalar')) {
    const v = String(c.valor ?? '').trim();
    resumo.campos++;
    if (c.campo === 'cartas') cartas = Math.max(0, Math.min(10, Math.round(Number(v) || 0)));
    else if (c.campo === 'notas') { if (!String(o.notas || '').includes(v)) o.notas = o.notas ? `${o.notas}\n${v}` : v; } else if (c.campo === 'pais') { o.pais = v; o.regiao = comparavel(v) === 'brasil' ? 'brasil' : 'exterior'; } else o[c.campo] = v;
  }

  const taxasTexto = [];
  const docsConcurso = [];
  for (const c of aprovados.filter((x) => x.tipo !== 'escalar')) {
    const v = c.valor;
    resumo.campos++;
    switch (c.tipo) {
      case 'evento': {
        o.eventos = o.eventos || [];
        const ev = o.eventos.find((e) => comparavel(e.titulo) === comparavel(v.titulo));
        if (ev) { if (valida(v.prazo)) ev.data = v.prazo; } else o.eventos.push({ titulo: v.titulo.trim(), data: valida(v.prazo) ? v.prazo : '' });
        break;
      }
      case 'requisito': o.requisitos = unir(o.requisitos || [], v.titulo.trim()); break;
      case 'linha': o.linhas = unir(o.linhas || [], v.titulo.trim()); break;
      case 'docente': {
        o.docentes = o.docentes || [];
        const d = o.docentes.find((x) => comparavel(x.nome) === comparavel(v.nome));
        if (d) { if (v.tema) d.tema = v.tema; if (v.link) d.link = v.link; } else o.docentes.push({ nome: v.nome.trim(), tema: v.tema || '', link: v.link || '' });
        break;
      }
      case 'taxa':
        noChecklist(secaoTaxa(tipo), tituloTaxa(v.titulo), { prazo: v.prazo, nota: v.valor });
        taxasTexto.push(v.valor ? `${v.titulo.trim()}: ${v.valor}` : v.titulo.trim());
        break;
      case 'documento':
        if (tipo === 'mestrado') noChecklist('documentos', v.titulo.trim(), { prazo: v.prazo, nota: v.nota });
        else docsConcurso.push(v);
        o.documentos = unir(dividirEmItens(o.documentos), v.titulo.trim()).join('\n');
        break;
      case 'etapa': noChecklist('etapas', v.titulo.trim(), { prazo: v.prazo, nota: v.nota }); break;
      case 'materia': {
        o.materias = o.materias || [];
        const nome = v.nome.trim();
        const peso = v.peso === '' ? '' : Number(String(v.peso).replace(',', '.'));
        const m = o.materias.find((x) => comparavel(x.nome) === comparavel(nome));
        if (m) { if (peso !== '') m.peso = peso; } else o.materias.push({ nome, peso });
        const nomeNoApp = m ? m.nome : nome;
        for (const assunto of String(v.assuntos || '').split('\n').map((s) => s.trim()).filter(Boolean)) {
          noChecklist('materias', assunto, { materia: nomeNoApp });
        }
        break;
      }
      default: resumo.campos--;
    }
  }

  // Texto de taxas no cadastro (o que já havia continua).
  if (taxasTexto.length) {
    const atuais = String(o.taxas || '').split(';').map((s) => s.trim()).filter(Boolean);
    taxasTexto.forEach((t) => unir(atuais, t));
    o.taxas = atuais.join('; ');
  }
  // Concurso: os documentos viram um passo das etapas, com a lista na nota.
  if (docsConcurso.length) {
    const prazos = docsConcurso.map((d) => d.prazo).filter(valida).sort();
    noChecklist('etapas', TITULO_DOCS_CONCURSO, { prazo: prazos[0] || '', nota: docsConcurso.map((d) => d.titulo.trim()).join('; ') });
  }
  // Mestrado: uma linha por carta pedida no edital (troque pelo nome de quem vai escrever).
  if (cartas !== null && tipo === 'mestrado') {
    for (let k = itensDe(o, 'cartas').length + 1; k <= cartas; k++) {
      o.checklist.push(novoItem('cartas', `Recomendador(a) ${k} — troque pelo nome`, { importado: true }));
      resumo.novos++;
    }
  }
  // Mestrado com proficiência aprovada e sem nada no checklist: os passos de sempre.
  if (tipo === 'mestrado' && aprovados.some((c) => c.campo === 'proficiencia') && !itensDe(o, 'proficiencia').length) {
    for (const i of listaSugerida(o).filter((x) => x.secao === 'proficiencia')) { o.checklist.push(i); resumo.sugeridos++; }
  }
  // Objetivo novo: seções que ficaram vazias recebem a lista sugerida (genérica, a confirmar).
  if (!base) {
    const sugestoes = listaSugerida(o);
    for (const s of secoesDoTipo(tipo)) {
      if (itensDe(o, s.chave).length) continue;
      for (const i of sugestoes.filter((x) => x.secao === s.chave)) { o.checklist.push(i); resumo.sugeridos++; }
    }
  }
  return { objetivo: o, resumo };
}

/* ------------------------------------------------------------------------
 * 5. Instruções para o Claude e exemplos
 * ---------------------------------------------------------------------- */

const MODELOS = {
  mestrado: {
    tipo: 'mestrado',
    nome: 'Mestrado em … (nome do programa)',
    instituicao: 'SIGLA — Nome da universidade',
    area: 'área de concentração, ou null',
    pais: 'Brasil',
    idioma: 'idioma em que o curso é dado',
    ciclo: 'turma ou ano de ingresso (ex.: 2027.1), ou null',
    prazoInscricao: 'AAAA-MM-DD',
    previsao: null,
    outrasDatas: [{ titulo: 'Prova escrita', data: 'AAAA-MM-DD' }],
    vagas: 'quantas vagas e como se dividem (texto), ou null',
    requisitos: ['requisito para se inscrever'],
    documentos: [{ titulo: 'Diploma de graduação', prazo: null, observacao: 'detalhe importante, ou null' }],
    taxas: [{ descricao: 'Taxa de inscrição', valor: 'R$ 0,00', prazo: 'AAAA-MM-DD' }],
    bolsas: 'bolsas oferecidas (texto), ou null',
    proficiencia: 'idioma e exame/nota exigidos, ou null',
    cartasDeRecomendacao: 0,
    linhasDePesquisa: ['nome da linha de pesquisa'],
    docentes: [{ nome: 'Nome do(a) docente', tema: 'tema de pesquisa', link: null }],
    linkEdital: 'https://…',
    fonte: 'Edital nº …, de DD/MM/AAAA',
    observacoes: null,
  },
  concurso: {
    tipo: 'concurso',
    nome: 'Concurso … — Cargo',
    instituicao: 'Órgão que abre o concurso',
    cargo: 'nome do cargo',
    banca: 'banca organizadora',
    ciclo: 'ano ou edição, ou null',
    prazoInscricao: 'AAAA-MM-DD',
    dataProva: 'AAAA-MM-DD',
    previsao: null,
    outrasDatas: [{ titulo: 'Resultado do pedido de isenção', data: 'AAAA-MM-DD' }],
    vagas: 'quantas vagas e como se dividem (texto), ou null',
    requisitos: ['escolaridade, registro profissional, idade…'],
    documentos: [{ titulo: 'documento exigido', prazo: null, observacao: 'quando e para quê, ou null' }],
    taxas: [{ descricao: 'Taxa de inscrição', valor: 'R$ 0,00', prazo: 'AAAA-MM-DD' }],
    materias: [{ nome: 'Língua Portuguesa', peso: 1, assuntos: ['assunto 1 do conteúdo programático', 'assunto 2'] }],
    etapas: [{ titulo: 'Prova objetiva', data: 'AAAA-MM-DD', observacao: 'eliminatória e classificatória, ou null' }],
    linkEdital: 'https://…',
    fonte: 'Edital nº …, de DD/MM/AAAA',
    observacoes: null,
  },
  livre: {
    tipo: 'livre',
    nome: 'nome curto do objetivo',
    descricao: 'o que estudar e por quê',
    dataAlvo: 'AAAA-MM-DD',
    previsao: null,
    outrasDatas: [{ titulo: 'Prova do curso', data: 'AAAA-MM-DD' }],
    etapas: [{ titulo: 'primeiro passo', data: 'AAAA-MM-DD', observacao: null }],
    linkEdital: 'https://… (página do curso ou da certificação)',
    fonte: 'de onde vieram as informações',
    observacoes: null,
  },
};

const EXPLICACOES = {
  comum: [
    '"prazoInscricao": último dia para se inscrever.',
    '"previsao": use só quando o edital não traz o dia exato (ex.: "inscrições previstas para março de 2027"). Nesse caso, a data fica null.',
    '"outrasDatas": datas avulsas do cronograma (resultado, recursos, matrícula, divulgação do local de prova…).',
    '"linkEdital": endereço do edital, se aparecer no documento; senão null.',
    '"fonte": nome e número do edital, data de publicação e, se possível, as páginas.',
    '"observacoes": algo importante que não coube nos outros campos.',
  ],
  mestrado: [
    '"documentos": tudo o que precisa ser enviado na inscrição, um item por documento. "prazo" só se o edital der uma data diferente da inscrição.',
    '"taxas": cada taxa com valor e data de pagamento.',
    '"cartasDeRecomendacao": quantas cartas o edital pede (0 se não pede).',
    '"linhasDePesquisa" e "docentes": como aparecem no edital (os docentes só se o edital listar).',
  ],
  concurso: [
    '"dataProva": data da primeira prova (normalmente a objetiva).',
    '"materias": todas as disciplinas do conteúdo programático. "peso" é um número: o peso da matéria na nota; se o edital não der peso, use o número de questões; se não der nenhum dos dois, use 1. "assuntos": os tópicos da matéria, um por item, resumidos.',
    '"etapas": as fases do concurso (prova objetiva, discursiva, títulos, teste físico, resultado final…), cada uma com a data, se houver.',
    '"documentos": documentos exigidos (na inscrição, na prova de títulos ou na posse).',
    '"taxas": cada taxa com valor e data-limite de pagamento.',
  ],
  livre: [
    '"dataAlvo": quando você quer (ou precisa) ter terminado.',
    '"etapas": passos pequenos e em ordem, cada um com data se houver.',
  ],
};

/**
 * Texto para colar numa conversa com o Claude, junto com o edital.
 *   tipo — 'mestrado' | 'concurso' | 'livre' | 'todos'
 */
export function instrucoes(tipo = 'todos') {
  const tipos = tipo === 'todos' ? TODOS : [tipo];
  const blocos = tipos.map((t) => [
    `FORMATO PARA ${TIPOS[t].toUpperCase()} ("tipo": "${t}"):`,
    JSON.stringify(MODELOS[t], null, 2),
    '',
    'O que vai em cada campo:',
    ...[...EXPLICACOES.comum.filter((e) => t !== 'livre' || !e.startsWith('"prazoInscricao"')), ...EXPLICACOES[t]].map((e) => `- ${e}`),
  ].join('\n'));
  return [
    'Vou te enviar um edital (ou o texto dele). Leia com atenção e transforme as informações num JSON para eu importar no meu app de estudos "Prumo".',
    '',
    'REGRAS',
    '1. Responda APENAS com o JSON: sem texto antes ou depois e sem ``` em volta.',
    '2. Use aspas retas ("), sem comentários e sem vírgula depois do último item de uma lista.',
    '3. Datas sempre no formato "AAAA-MM-DD" (ex.: "2027-03-15").',
    '4. Não invente nada. Se uma informação não estiver no edital, use null (ou [] nas listas).',
    '5. Resuma os textos, mas mantenha nomes, valores e números exatamente como no edital.',
    '6. Um objetivo por JSON. Se o edital tiver vários cargos ou programas, pergunte qual eu quero antes de responder.',
    tipo === 'todos'
      ? '7. Escolha o "tipo" pelo edital: "mestrado" (seleção de mestrado ou outra pós-graduação), "concurso" (concurso público) ou "livre" (qualquer outro estudo: curso, certificação, prova).'
      : `7. O "tipo" deve ser "${tipo}".`,
    '',
    ...blocos.flatMap((b) => [b, '']),
    'Agora leia o edital que vou enviar e responda só com o JSON.',
  ].join('\n');
}

/** JSON de exemplo (fictício), com datas a partir de hoje — para conhecer a tela. */
export function exemplo(tipo = 'concurso') {
  const d = (dias) => paraTexto(somarDias(hoje(), dias));
  const ex = {
    mestrado: {
      tipo: 'mestrado',
      nome: 'Mestrado em Estudos de Exemplo',
      instituicao: 'UEX — Universidade Exemplo',
      area: 'Ciências Humanas',
      pais: 'Brasil',
      idioma: 'Português',
      ciclo: `${new Date().getFullYear() + 1}.1`,
      prazoInscricao: d(60),
      outrasDatas: [{ titulo: 'Prova escrita', data: d(80) }, { titulo: 'Entrevista', data: d(95) }, { titulo: 'Resultado final', data: d(110) }],
      vagas: '15 vagas (3 reservadas para ações afirmativas)',
      requisitos: ['Graduação concluída até a matrícula'],
      documentos: [
        { titulo: 'Diploma de graduação', observacao: 'ou declaração de provável formando' },
        { titulo: 'Histórico escolar da graduação' },
        { titulo: 'Currículo Lattes atualizado' },
        { titulo: 'Pré-projeto de pesquisa', observacao: 'até 15 páginas' },
      ],
      taxas: [{ descricao: 'Taxa de inscrição', valor: 'R$ 100,00', prazo: d(61) }],
      bolsas: 'Bolsas de agências de fomento, conforme disponibilidade',
      proficiencia: 'Inglês — prova do programa ou certificado',
      cartasDeRecomendacao: 2,
      linhasDePesquisa: ['Linha 1 — Exemplo de linha', 'Linha 2 — Outra linha de exemplo'],
      docentes: [{ nome: 'Docente Exemplo', tema: 'Tema de exemplo', link: null }],
      linkEdital: 'https://www.exemplo.org/edital-mestrado',
      fonte: 'Edital de exemplo nº 1 (fictício)',
    },
    concurso: {
      tipo: 'concurso',
      nome: 'Concurso Exemplo — Analista',
      instituicao: 'Órgão Exemplo',
      cargo: 'Analista',
      banca: 'Banca Exemplo',
      ciclo: String(new Date().getFullYear() + 1),
      prazoInscricao: d(40),
      dataProva: d(110),
      outrasDatas: [{ titulo: 'Resultado do pedido de isenção', data: d(20) }],
      vagas: '12 vagas + cadastro de reserva',
      requisitos: ['Nível superior completo', 'Idade mínima de 18 anos'],
      documentos: [{ titulo: 'Documento de identidade com foto', observacao: 'no dia da prova' }, { titulo: 'Diploma de nível superior', observacao: 'na posse' }],
      taxas: [{ descricao: 'Taxa de inscrição', valor: 'R$ 120,00', prazo: d(41) }],
      materias: [
        { nome: 'Língua Portuguesa', peso: 2, assuntos: ['Interpretação de texto', 'Concordância verbal e nominal', 'Crase'] },
        { nome: 'Raciocínio Lógico', peso: 1, assuntos: ['Proposições e conectivos', 'Porcentagem'] },
        { nome: 'Conhecimentos Específicos', peso: 3, assuntos: ['Assunto específico 1', 'Assunto específico 2', 'Assunto específico 3'] },
      ],
      etapas: [
        { titulo: 'Prova objetiva', data: d(110), observacao: 'eliminatória e classificatória' },
        { titulo: 'Prova discursiva', data: d(110) },
        { titulo: 'Resultado final', data: d(170) },
      ],
      linkEdital: 'https://www.exemplo.org/edital-concurso',
      fonte: 'Edital de exemplo nº 1 (fictício)',
    },
    livre: {
      tipo: 'livre',
      nome: 'Certificação de exemplo',
      descricao: 'Preparar-me para uma certificação básica na área.',
      dataAlvo: d(90),
      outrasDatas: [{ titulo: 'Prova da certificação', data: d(90) }],
      etapas: [
        { titulo: 'Ler o guia oficial da prova', data: d(14) },
        { titulo: 'Fazer o curso preparatório', data: d(50) },
        { titulo: 'Fazer dois simulados', data: d(80) },
      ],
      linkEdital: 'https://www.exemplo.org/certificacao',
      fonte: 'Página da certificação (fictícia)',
    },
  };
  return JSON.stringify(ex[tipo] || ex.concurso, null, 2);
}
