/*
 * checklist.js — regras do checklist de cada objetivo (etapa C).
 *
 * O checklist fica guardado DENTRO do objetivo, no campo "checklist"
 * (assim ele vai junto no backup e ao acrescentar objetivos de um arquivo):
 *
 *   checklist: [{ id, secao, titulo, feito, prazo, nota, materia, situacao, sugerido }]
 *     secao     — chave de uma das SECOES do tipo (ex.: 'documentos', 'cartas')
 *     prazo     — 'AAAA-MM-DD' opcional; itens pendentes com prazo aparecem no Calendário
 *     nota      — texto livre (valor da taxa, nota mínima, contato…)
 *     materia   — só na seção 'materias' do concurso: a matéria do assunto
 *     situacao  — só nas cartas de recomendação: 'pedir' | 'pedida' | 'aceita' | 'enviada'
 *     sugerido  — true quando veio da lista sugerida (genérica, a confirmar no edital)
 *
 * Seções por tipo:
 *   mestrado — documentos, taxas, cartas de recomendação, proficiência
 *   concurso — etapas do concurso, matérias do edital (assuntos de cada matéria)
 *   livre    — etapas
 */
import { novoId } from './db.js';

export const SECOES = {
  mestrado: [
    { chave: 'documentos', titulo: 'Documentos', dica: 'Tudo o que o edital pede para anexar ou entregar.' },
    { chave: 'taxas', titulo: 'Taxas', dica: 'Use a nota para o valor e a forma de pagamento.' },
    { chave: 'cartas', titulo: 'Cartas de recomendação', dica: 'Uma linha por pessoa. Acompanhe: a pedir → pedida → aceitou → enviada.' },
    { chave: 'proficiencia', titulo: 'Proficiência em idioma', dica: 'Exame aceito, nota mínima, inscrição e envio do resultado.' },
  ],
  concurso: [
    { chave: 'etapas', titulo: 'Etapas do concurso', dica: 'Da leitura do edital ao resultado final.' },
    { chave: 'materias', titulo: 'Matérias do edital', dica: 'Em cada matéria, anote os assuntos do conteúdo programático e marque os que já estudou.' },
  ],
  livre: [
    { chave: 'etapas', titulo: 'Etapas', dica: 'Divida o objetivo em passos pequenos.' },
  ],
};

export function secoesDoTipo(tipo) {
  return SECOES[tipo] || SECOES.mestrado;
}

/** Situações de uma carta de recomendação, em ordem. */
export const SITUACOES_CARTA = { pedir: 'A pedir', pedida: 'Pedida', aceita: 'Aceitou', enviada: 'Enviada' };

/** Cria um item novo. */
export function novoItem(secao, titulo, extra = {}) {
  const item = { id: novoId(), secao, titulo: String(titulo || '').trim(), feito: false, prazo: '', nota: '', ...extra };
  if (secao === 'cartas' && !item.situacao) item.situacao = 'pedir';
  return item;
}

/** Itens de uma seção (e, nas matérias, de uma matéria). */
export function itensDe(o, secao, materia) {
  return (o.checklist || []).filter((i) => i.secao === secao && (materia === undefined || (i.materia || '') === materia));
}

/** { feitos, total, pct } de uma lista de itens. */
export function contar(itens) {
  const total = itens.length;
  const feitos = itens.filter((i) => i.feito).length;
  return { feitos, total, pct: total ? Math.round((feitos / total) * 100) : 0 };
}

/** Progresso do checklist inteiro de um objetivo (usado nas listas e, depois, no Painel). */
export function progressoChecklist(o) {
  return contar(o.checklist || []);
}

/**
 * Matérias do concurso para o checklist: as cadastradas no objetivo, na ordem,
 * mais as que só aparecem em algum assunto (ex.: matéria renomeada no cadastro).
 */
export function materiasDoChecklist(o) {
  const nomes = (o.materias || []).map((m) => m.nome).filter(Boolean);
  for (const i of itensDe(o, 'materias')) {
    if (i.materia && !nomes.includes(i.materia)) nomes.push(i.materia);
  }
  return nomes.map((nome) => {
    const m = (o.materias || []).find((x) => x.nome === nome);
    return { nome, peso: m ? m.peso : '', cadastrada: Boolean(m) };
  });
}

/**
 * Progresso das matérias ponderado pelo peso: uma matéria de peso 2 conta o
 * dobro. Matérias sem peso contam como peso 1; matérias sem assuntos não contam.
 */
export function progressoPonderado(o) {
  let soma = 0;
  let pesos = 0;
  for (const m of materiasDoChecklist(o)) {
    const c = contar(itensDe(o, 'materias', m.nome));
    if (!c.total) continue;
    const peso = Number(m.peso) > 0 ? Number(m.peso) : 1;
    soma += (c.feitos / c.total) * peso;
    pesos += peso;
  }
  return pesos ? Math.round((soma / pesos) * 100) : null;
}

/** Divide um texto em itens: um por linha (ou separados por ";" / "•"). */
export function dividirEmItens(texto) {
  return String(texto || '')
    .split(/\r?\n|;|•/)
    .map((s) => s.replace(/^\s*[-–*\d.)]+\s+/, '').trim())
    .filter(Boolean);
}

/**
 * Lista sugerida para o tipo do objetivo. Genérica: cada edital é diferente,
 * por isso os itens vêm marcados como "sugeridos" (a confirmar).
 * Aproveita o que já está no cadastro (documentos, taxas, proficiência).
 */
export function listaSugerida(o) {
  const exterior = o.regiao === 'exterior';
  const s = (secao, titulo, extra = {}) => novoItem(secao, titulo, { sugerido: true, ...extra });

  if (o.tipo === 'concurso') {
    return [
      s('etapas', 'Ler o edital inteiro'),
      s('etapas', 'Pedir isenção da taxa (se tiver direito)'),
      s('etapas', 'Fazer a inscrição'),
      s('etapas', 'Pagar a taxa de inscrição', { nota: o.taxas || '' }),
      s('etapas', 'Conferir a confirmação da inscrição'),
      s('etapas', 'Separar os documentos exigidos', { nota: o.documentos || '' }),
      s('etapas', 'Ver o local de prova'),
      s('etapas', 'Fazer a prova'),
      s('etapas', 'Conferir o gabarito preliminar'),
      s('etapas', 'Entrar com recurso (se for o caso)'),
      s('etapas', 'Acompanhar o resultado e as próximas fases'),
    ];
  }

  if (o.tipo === 'livre') {
    return [
      s('etapas', 'Definir o que estudar (lista de temas)'),
      s('etapas', 'Separar os materiais'),
      s('etapas', 'Fazer um cronograma'),
      s('etapas', 'Revisar o que estudou'),
    ];
  }

  // Mestrado
  const doCadastro = dividirEmItens(o.documentos);
  const documentos = doCadastro.length
    ? doCadastro
    : exterior
      ? ['Diploma e histórico escolar (com tradução, se pedida)', 'Currículo (CV)',
        'Carta de motivação (statement of purpose)', 'Proposta de pesquisa',
        'Amostra de escrita (writing sample), se pedida', 'Passaporte válido']
      : ['Diploma de graduação (ou declaração de provável formando)', 'Histórico escolar da graduação',
        'Currículo Lattes atualizado', 'Comprovantes do currículo', 'Pré-projeto de pesquisa',
        'Documento de identidade e CPF', 'Formulário de inscrição preenchido'];

  const itens = documentos.map((t) => s('documentos', t));
  itens.push(s('taxas', 'Pagar a taxa de inscrição', { nota: o.taxas || '' }));
  itens.push(s('taxas', exterior ? 'Verificar dispensa da taxa (fee waiver)' : 'Verificar isenção da taxa'));
  if (exterior) {
    itens.push(s('taxas', 'Taxa para enviar o resultado do exame de idioma'));
    itens.push(s('cartas', 'Recomendador(a) 1 — troque pelo nome'));
    itens.push(s('cartas', 'Recomendador(a) 2 — troque pelo nome'));
  }
  const prof = o.proficiencia || '';
  if (exterior) {
    itens.push(s('proficiencia', 'Confirmar exame aceito e nota mínima', { nota: prof }));
    itens.push(s('proficiencia', 'Inscrever-se no exame'));
    itens.push(s('proficiencia', 'Fazer o exame'));
    itens.push(s('proficiencia', 'Receber o resultado'));
    itens.push(s('proficiencia', 'Enviar o resultado ao programa'));
  } else {
    itens.push(s('proficiencia', 'Confirmar o idioma exigido e se vale certificado ou prova do programa', { nota: prof }));
    itens.push(s('proficiencia', 'Inscrever-se no exame ou na prova'));
    itens.push(s('proficiencia', 'Fazer a prova'));
    itens.push(s('proficiencia', 'Anexar o certificado ou resultado'));
  }
  return itens;
}

/** Itens sugeridos que ainda não estão no checklist (mesma seção e mesmo título). */
export function sugestoesQueFaltam(o) {
  const chave = (i) => `${i.secao}|${i.titulo.trim().toLowerCase()}`;
  const tem = new Set((o.checklist || []).map(chave));
  return listaSugerida(o).filter((i) => !tem.has(chave(i)));
}
