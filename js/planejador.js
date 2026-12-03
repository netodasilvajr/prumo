/*
 * planejador.js — regras do Planejador reverso (etapa D).
 *
 * "Reverso" porque o plano é montado DE TRÁS PARA FRENTE: parte da
 * data-limite de cada objetivo-alvo (prazo de inscrição, data da prova…)
 * e distribui as tarefas pelas semanas que faltam até lá.
 *
 * Onde ficam os dados:
 *   config → 'planejador' = { horasSemana, alvos: [{ id, limite, categorias, geradoAte }] }
 *     id          — o objetivo escolhido como alvo
 *     limite      — data-limite escolhida no Planejador ('' = usa a do cadastro)
 *     categorias  — chaves de CATEGORIAS incluídas no plano
 *     geradoAte   — data-limite usada na última geração (para avisar se mudou)
 *   tarefas (coleção) → uma tarefa por registro:
 *     { id, objetivoId, titulo, categoria, minutos, semana, prazo, feito, feitoEm, nota,
 *       origem ('auto'|'manual'), ajustada, chave, cadeia, ordem, serie,
 *       checklistId, marcaChecklist, adiadaDe, adiamentos }
 *     semana     — segunda-feira da semana em que a tarefa está ('AAAA-MM-DD')
 *     prazo      — último dia em que a tarefa ainda serve ('AAAA-MM-DD')
 *     ajustada   — você mexeu nela: "Gerar de novo" não a apaga
 *     chave      — identifica a tarefa gerada (evita repetir ao gerar de novo)
 *     cadeia     — tarefas em sequência (ex.: passos do projeto); ordem = posição
 *     serie      — tarefas que se repetem toda semana (revisões, simulados)
 *     checklistId/marcaChecklist — marcar a tarefa marca o item do checklist
 *
 * Funções principais:
 *   gerarPropostas(objetivo, opções) → tarefas sugeridas (ainda sem semana)
 *   encaixar(propostas, existentes, capacidade) → tarefas com semana escolhida
 *     (todos os alvos são encaixados juntos: o prazo mais próximo escolhe primeiro)
 *   redistribuir(tarefas, capacidade) → move as atrasadas para esta semana e as próximas
 */
import { novoId, obter, salvar, listar, salvarVarios, excluirVarios, lerConfig, gravarConfig } from './db.js';
import { lerData, paraTexto, somarDias, inicioDaSemana, hoje } from './datas.js';
import { ROTULO_PRAZO, normalizar, nomeCurto } from './modelo.js';
import { itensDe, materiasDoChecklist } from './checklist.js';

/** Horas por semana dedicadas ao plano, se você não escolher outra. */
export const HORAS_PADRAO = 5;

/** O que o plano pode incluir, por tipo de objetivo. */
export const CATEGORIAS = {
  mestrado: [
    { chave: 'projeto', titulo: 'Projeto de pesquisa', dica: 'Cinco passos, do tema à versão final, uma semana antes do prazo.' },
    { chave: 'documentos', titulo: 'Documentos e taxas', dica: 'Os itens pendentes do checklist, mais "conferir e enviar a inscrição".' },
    { chave: 'provas', titulo: 'Provas e proficiência', dica: 'Itens de proficiência do checklist e preparação para provas e entrevistas das "Outras datas".' },
    { chave: 'cartas', titulo: 'Cartas de recomendação', dica: 'Pedir com 6 semanas de folga, lembrar com 2 e confirmar o envio.' },
  ],
  concurso: [
    { chave: 'materias', titulo: 'Matérias', dica: 'Os assuntos pendentes do checklist, intercalados e proporcionais ao peso.' },
    { chave: 'revisoes', titulo: 'Revisões', dica: 'Revisão semanal e revisão geral de cada matéria nas duas últimas semanas.' },
    { chave: 'simulados', titulo: 'Simulados', dica: 'A cada duas semanas; toda semana no último mês.' },
    { chave: 'etapas', titulo: 'Etapas do concurso', dica: 'Edital, isenção, inscrição, taxa, documentos e local de prova.' },
  ],
  livre: [
    { chave: 'etapas', titulo: 'Etapas', dica: 'As etapas pendentes do checklist, em ordem, até a data-alvo.' },
    { chave: 'estudo', titulo: 'Sessão semanal de estudo', dica: 'Uma hora por semana reservada para o tema.' },
  ],
};

export function categoriasDoTipo(tipo) {
  return CATEGORIAS[tipo] || CATEGORIAS.mestrado;
}

/** Nome curto de cada categoria, para as etiquetas das tarefas. */
export const NOMES_CATEGORIA = {
  projeto: 'Projeto', documentos: 'Documentos', provas: 'Provas', cartas: 'Cartas',
  materias: 'Matéria', revisoes: 'Revisão', simulados: 'Simulado', etapas: 'Etapa',
  estudo: 'Estudo', manual: 'Minha tarefa', contato: 'Contato', leitura: 'Leitura', idioma: 'Idioma',
  questoes: 'Questões',
};

/**
 * Tarefas que vêm de outras telas (contatos, provas de idioma, fila de revisão
 * do banco de questões): tirar um objetivo do plano não as apaga.
 */
export const ORIGENS_PROPRIAS = ['contato', 'idioma', 'questoes'];

/* ------------------------------------------------------------------------
 * Semanas (sempre identificadas pela segunda-feira, 'AAAA-MM-DD')
 * ---------------------------------------------------------------------- */

const valida = (t) => /^\d{4}-\d{2}-\d{2}$/.test(t || '');
export const semanaDe = (texto) => paraTexto(inicioDaSemana(lerData(texto)));
export const semanaAtual = () => paraTexto(inicioDaSemana(hoje()));
export const somarSemanas = (semana, n) => paraTexto(somarDias(lerData(semana), 7 * n));
export const domingoDe = (semana) => paraTexto(somarDias(lerData(semana), 6));
/** Quantas semanas de a até b (0 = mesma semana). */
export function semanasEntre(a, b) {
  return Math.round((lerData(b) - lerData(a)) / (7 * 86400000));
}
const maior = (a, b) => (a > b ? a : b);
const menor = (a, b) => (a < b ? a : b);

/* ------------------------------------------------------------------------
 * Data-limite do plano
 * ---------------------------------------------------------------------- */

/**
 * Data até a qual o plano de um objetivo vai: a escolhida no Planejador
 * ou, se não houver, a do cadastro (concurso: a prova; senão, o prazo principal).
 * Devolve { data, origem } ou null se não houver nenhuma.
 */
export function limiteDoPlano(o, alvo = {}) {
  if (valida(alvo.limite)) return { data: alvo.limite, origem: 'escolhida no Planejador' };
  return limiteDoCadastro(o);
}

export function limiteDoCadastro(o) {
  if (o.tipo === 'concurso' && valida(o.dataProva)) return { data: o.dataProva, origem: 'Prova' };
  if (valida(o.prazo)) return { data: o.prazo, origem: ROTULO_PRAZO[o.tipo] || 'Prazo' };
  return null;
}

/* ------------------------------------------------------------------------
 * 1. Gerar as tarefas sugeridas de um objetivo
 * ---------------------------------------------------------------------- */

const PASSOS_PROJETO = [
  ['Projeto: definir o tema, a pergunta e os objetivos', 90],
  ['Projeto: levantar e ler a bibliografia principal', 120],
  ['Projeto: escrever a primeira versão', 120],
  ['Projeto: pedir leitura a alguém (orientador, colega) e revisar', 90],
  ['Projeto: fechar a versão final nas normas do edital', 60],
];

const EH_PROJETO = /projeto|proposta|proposal|research plan/i;
const EH_PROVA = /prova|exame|entrevista|argui|defesa|teste|test\b/i;
const ETAPA_ANTES_DA_PROVA = /edital|isen|inscri|taxa|document|confirma|local/i;
/** Fases do concurso (prova, resultado, posse…): são datas para acompanhar, não tarefas de estudo. */
const FASE_DO_CONCURSO = /prova|resultado|gabarito|homolog|convoca|nomea|posse|teste|exame|t[ií]tulos|entrevista|per[ií]cia|avalia|curso de forma|investiga/i;

/**
 * Tarefas sugeridas para um objetivo (sem semana ainda: ver encaixar()).
 *   limite        — data-limite do plano ('AAAA-MM-DD', de hoje em diante)
 *   categorias    — chaves de CATEGORIAS a incluir
 *   capacidadeMin — minutos por semana disponíveis para ESTE objetivo
 * Cada proposta: { chave, titulo, categoria, minutos, prazo, ideal, fixa, cadeia, ordem, serie, checklistId, marcaChecklist }
 *   ideal — semana preferida; fixa = true → fica nessa semana (repetições semanais)
 */
export function gerarPropostas(o, { limite, categorias, capacidadeMin = HORAS_PADRAO * 60 }) {
  const quer = new Set(categorias || categoriasDoTipo(o.tipo).map((c) => c.chave));
  const textoHoje = paraTexto(hoje());
  const atual = semanaAtual();
  const ultima = semanaDe(limite);
  const nSemanas = semanasEntre(atual, ultima) + 1;
  const propostas = [];

  /** Data "n dias antes do limite", nunca antes de hoje. */
  const antes = (dias) => maior(paraTexto(somarDias(lerData(limite), -dias)), textoHoje);
  /** Prazo de um item do checklist (se tiver), nunca antes de hoje nem depois do limite. */
  const prazoDoItem = (i, padrao) => (valida(i.prazo) ? menor(maior(i.prazo, textoHoje), limite) : padrao);
  /** Semana do i-ésimo de n itens espalhados por igual entre duas semanas. */
  const espalhar = (i, n, ini = atual, fim = ultima) => {
    const w = Math.max(1, semanasEntre(ini, fim) + 1);
    return somarSemanas(ini, Math.min(w - 1, Math.floor(((i + 0.5) * w) / n)));
  };
  const add = (chave, titulo, categoria, minutos, prazo, extra = {}) => propostas.push({
    objetivoId: o.id, chave: `${o.id}|${chave}`, titulo, categoria, minutos, prazo, ideal: atual, fixa: false, ...extra,
  });
  const pendentes = (secao) => itensDe(o, secao).filter((i) => !i.feito);
  const ligarItem = (i) => ({ checklistId: i.id, marcaChecklist: true });

  if (o.tipo === 'mestrado' || !o.tipo) {
    // Projeto de pesquisa: cinco passos em sequência, terminando uma semana antes do prazo.
    if (quer.has('projeto')) {
      const item = itensDe(o, 'documentos').find((i) => EH_PROJETO.test(i.titulo));
      if (!item || !item.feito) {
        const prazo = item ? prazoDoItem(item, antes(7)) : antes(7);
        PASSOS_PROJETO.forEach(([titulo, min], k) => add(`projeto|${k}`, titulo, 'projeto', min, prazo, {
          ideal: espalhar(k, PASSOS_PROJETO.length, atual, semanaDe(prazo)),
          cadeia: `${o.id}|projeto`, ordem: k,
          ...(k === PASSOS_PROJETO.length - 1 && item ? ligarItem(item) : {}),
        }));
      }
    }
    // Documentos e taxas pendentes, espalhados até uma semana antes do prazo.
    if (quer.has('documentos')) {
      const docs = [...pendentes('documentos').filter((i) => !(quer.has('projeto') && EH_PROJETO.test(i.titulo))), ...pendentes('taxas')];
      docs.forEach((i, k) => {
        const prazo = prazoDoItem(i, antes(i.secao === 'taxas' ? 3 : 7));
        add(`ck|${i.id}`, i.secao === 'documentos' ? `Providenciar: ${i.titulo}` : i.titulo, 'documentos',
          i.secao === 'taxas' ? 20 : 45, prazo, { ideal: espalhar(k, docs.length, atual, semanaDe(prazo)), ...ligarItem(i) });
      });
      add('enviar', 'Conferir tudo e enviar a inscrição', 'documentos', 60, limite, { ideal: semanaDe(antes(3)) });
    }
    // Provas: proficiência (itens do checklist + prática) e provas/entrevistas das "Outras datas".
    if (quer.has('provas')) {
      const prof = pendentes('proficiencia');
      prof.forEach((i, k) => {
        const prazo = prazoDoItem(i, antes(14));
        add(`ck|${i.id}`, i.titulo, 'provas', 45, prazo, {
          ideal: espalhar(k, prof.length, atual, semanaDe(prazo)), cadeia: `${o.id}|proficiencia`, ordem: k, ...ligarItem(i),
        });
      });
      if (prof.some((i) => /fazer|exame|prova|test/i.test(i.titulo))) {
        const fim = semanaDe(antes(14));
        const n = Math.min(6, Math.max(1, semanasEntre(atual, fim) + 1));
        for (let k = 0; k < n; k++) {
          add(`proficiencia|pratica|${k}`, `Praticar para a prova de idioma${o.idioma && o.idioma !== 'Português' ? ` (${o.idioma})` : ''}`,
            'provas', 60, antes(14), { ideal: espalhar(k, n, atual, fim) });
        }
      }
      for (const ev of o.eventos || []) {
        if (!valida(ev.data) || ev.data < textoHoje || !EH_PROVA.test(ev.titulo || '')) continue;
        // Três semanas de preparação antes da data (as que ainda couberem).
        const semanas = new Set([21, 14, 7].map((d) => maior(semanaDe(paraTexto(somarDias(lerData(ev.data), -d))), atual)));
        [...semanas].forEach((sem, k) => add(`evento|${ev.data}|${ev.titulo}|${k}`, `Preparar: ${ev.titulo}`, 'provas', 90, ev.data,
          { ideal: sem, fixa: true, serie: `${o.id}|evento|${ev.data}|${ev.titulo}` }));
      }
    }
    // Cartas de recomendação: pedir → lembrar → confirmar.
    if (quer.has('cartas')) {
      for (const c of itensDe(o, 'cartas').filter((i) => !i.feito)) {
        const nome = c.titulo;
        const passos = [];
        if ((c.situacao || 'pedir') === 'pedir') passos.push(['pedir', `Pedir a carta de recomendação a ${nome}`, 30, antes(42)]);
        passos.push(['lembrar', `Lembrar ${nome} da carta (prazo e instruções)`, 15, antes(14)]);
        passos.push(['confirmar', `Confirmar que ${nome} enviou a carta`, 15, antes(3)]);
        passos.forEach(([ch, titulo, min, prazo], k) => add(`carta|${c.id}|${ch}`, titulo, 'cartas', min, prazo, {
          ideal: ch === 'pedir' ? atual : semanaDe(prazo), cadeia: `${o.id}|carta|${c.id}`, ordem: k,
          ...(ch === 'confirmar' ? ligarItem(c) : {}),
        }));
      }
    }
    return propostas;
  }

  if (o.tipo === 'concurso') {
    // As duas últimas semanas ficam para a revisão geral (se houver tempo para isso).
    const temRetaFinal = nSemanas > 3;
    const fimEstudo = temRetaFinal ? somarSemanas(ultima, -2) : ultima;
    const semanasEstudo = semanasEntre(atual, fimEstudo) + 1;
    const prazoEstudo = menor(domingoDe(fimEstudo), limite);

    if (quer.has('etapas')) {
      pendentes('etapas').forEach((i, k) => {
        if (!ETAPA_ANTES_DA_PROVA.test(i.titulo) && (!valida(i.prazo) || FASE_DO_CONCURSO.test(i.titulo))) return; // prova, gabarito, resultado: não são tarefas de estudo
        const local = /local/i.test(i.titulo);
        const padrao = local ? antes(3) : (valida(o.prazo) && o.prazo >= textoHoje ? menor(o.prazo, limite) : limite);
        const prazo = prazoDoItem(i, padrao);
        add(`ck|${i.id}`, i.titulo, 'etapas', 30, prazo, {
          ideal: local ? semanaDe(prazo) : atual, cadeia: `${o.id}|etapas`, ordem: k, ...ligarItem(i),
        });
      });
    }

    const materias = materiasDoChecklist(o).map((m) => ({ ...m, peso: Number(m.peso) > 0 ? Number(m.peso) : 1 }));

    if (quer.has('materias')) {
      // Cada matéria: os assuntos pendentes do checklist ou, sem assuntos, sessões genéricas.
      const comAssuntos = [];
      const semAssuntos = [];
      for (const m of materias) {
        const todos = itensDe(o, 'materias', m.nome);
        const pend = todos.filter((i) => !i.feito);
        if (pend.length) comAssuntos.push({ m, itens: pend });
        else if (!todos.length) semAssuntos.push(m);
      }
      // Tempo de estudo do período (tirando revisão semanal e simulados), dividido entre TODAS
      // as matérias pelo peso. Matérias com assuntos usam os assuntos; as sem assuntos ganham
      // sessões de 1h na proporção do peso delas.
      const porSemana = Math.max(60, capacidadeMin - (quer.has('revisoes') ? 30 : 0) - (quer.has('simulados') ? 60 : 0));
      const orcamento = semanasEstudo * porSemana;
      const somaPesos = materias.reduce((s, m) => s + m.peso, 0) || 1;

      const fila = [];
      for (const { m, itens } of comAssuntos) {
        itens.forEach((i, j) => fila.push({
          pos: (j + 0.5) / itens.length, peso: m.peso,
          p: [`ck|${i.id}`, `${m.nome}: ${i.titulo}`, ligarItem(i)],
        }));
      }
      for (const m of semAssuntos) {
        const n = Math.min(semanasEstudo * 3, Math.max(1, Math.round((orcamento / 60) * (m.peso / somaPesos))));
        for (let j = 0; j < n; j++) {
          fila.push({ pos: (j + 0.5) / n, peso: m.peso, p: [`materia|${m.nome}|${j}`, `Estudar ${m.nome}`, {}] });
        }
      }
      // Intercala as matérias: cada uma aparece espalhada do começo ao fim; peso maior vem antes no empate.
      fila.sort((a, b) => a.pos - b.pos || b.peso - a.peso);
      fila.forEach(({ p: [chave, titulo, extra] }, k) => add(chave, titulo, 'materias', 60, prazoEstudo, {
        ideal: espalhar(k, fila.length, atual, fimEstudo), ...extra,
      }));
    }

    if (quer.has('revisoes')) {
      for (let k = 0; k < nSemanas; k++) {
        const sem = somarSemanas(atual, k);
        add(`revisao|${sem}`, 'Revisar questões erradas e anotações da semana', 'revisoes', 30, menor(domingoDe(sem), limite),
          { ideal: sem, fixa: true, serie: `${o.id}|revisao` });
      }
      const ordem = [...materias].sort((a, b) => b.peso - a.peso);
      const iniFinal = temRetaFinal ? somarSemanas(fimEstudo, 1) : ultima;
      ordem.forEach((m, k) => add(`revisao-geral|${m.nome}`, `Revisão geral: ${m.nome}`, 'revisoes', 60, limite,
        { ideal: espalhar(k, ordem.length, iniFinal, ultima) }));
    }

    if (quer.has('simulados')) {
      // A cada duas semanas; toda semana no último mês; nunca na semana da prova.
      const ultimoSimulado = nSemanas > 1 ? somarSemanas(ultima, -1) : ultima;
      const inicioMensal = somarSemanas(ultima, -4);
      const semanas = [];
      for (let sem = nSemanas > 2 ? somarSemanas(atual, 1) : atual; sem <= ultimoSimulado; sem = somarSemanas(sem, 1)) {
        const ultimaEscolhida = semanas[semanas.length - 1];
        if (sem >= inicioMensal || !ultimaEscolhida || semanasEntre(ultimaEscolhida, sem) >= 2) semanas.push(sem);
      }
      semanas.forEach((sem) => add(`simulado|${sem}`, 'Fazer um simulado e anotar os acertos', 'simulados', 120, menor(domingoDe(sem), limite),
        { ideal: sem, fixa: true, serie: `${o.id}|simulado` }));
    }
    return propostas;
  }

  // Tema livre
  if (quer.has('etapas')) {
    const etapas = pendentes('etapas');
    etapas.forEach((i, k) => {
      const prazo = prazoDoItem(i, limite);
      add(`ck|${i.id}`, i.titulo, 'etapas', 60, prazo, {
        ideal: espalhar(k, etapas.length, atual, semanaDe(prazo)), cadeia: `${o.id}|etapas`, ordem: k, ...ligarItem(i),
      });
    });
  }
  if (quer.has('estudo')) {
    for (let k = 0; k < nSemanas; k++) {
      const sem = somarSemanas(atual, k);
      add(`estudo|${sem}`, `Estudar: ${o.nome}`, 'estudo', 60, menor(domingoDe(sem), limite),
        { ideal: sem, fixa: true, serie: `${o.id}|estudo` });
    }
  }
  return propostas;
}

/* ------------------------------------------------------------------------
 * 2. Encaixar as tarefas nas semanas
 * ---------------------------------------------------------------------- */

/** Minutos planejados em cada semana (feitas e não feitas). */
export function cargaPorSemana(tarefas) {
  const carga = new Map();
  for (const t of tarefas) carga.set(t.semana, (carga.get(t.semana) || 0) + (Number(t.minutos) || 0));
  return carga;
}

/**
 * Escolhe a semana de uma tarefa entre "ini" e "fim": a ideal se couber;
 * senão, a mais próxima ANTES dela (adiantar é mais seguro que atrasar);
 * senão, a mais próxima depois; se nenhuma couber, a menos carregada.
 */
function escolherSemana(ideal, ini, fim, minutos, carga, capacidade) {
  const cabe = (s) => (carga.get(s) || 0) + minutos <= capacidade;
  for (let s = ideal; s >= ini; s = somarSemanas(s, -1)) if (cabe(s)) return s;
  for (let s = somarSemanas(ideal, 1); s <= fim; s = somarSemanas(s, 1)) if (cabe(s)) return s;
  let melhor = ideal;
  for (let s = ini; s <= fim; s = somarSemanas(s, 1)) if ((carga.get(s) || 0) < (carga.get(melhor) || 0)) melhor = s;
  return melhor;
}

/** Semana mínima de um passo de cadeia: a do passo anterior ainda não feito. */
function minimoDaCadeia(t, tarefas) {
  if (!t.cadeia) return '';
  let min = '';
  for (const x of tarefas) {
    if (x !== t && x.cadeia === t.cadeia && !x.feito && (x.ordem ?? 0) < (t.ordem ?? 0) && x.semana > min) min = x.semana;
  }
  return min;
}

/**
 * Transforma propostas (de um ou de vários objetivos) em tarefas, cada uma numa semana.
 * As fixas (repetições semanais) entram primeiro; as outras ocupam o tempo
 * que sobra, a de prazo mais próximo primeiro, respeitando a ordem das cadeias.
 */
export function encaixar(propostas, existentes, capacidadeMin) {
  const atual = semanaAtual();
  const carga = cargaPorSemana(existentes);
  const todas = [...existentes];
  const agora = new Date().toISOString();
  const ordenadas = [...propostas].sort((a, b) => Number(b.fixa) - Number(a.fixa)
    || (a.cadeia && a.cadeia === b.cadeia ? (a.ordem ?? 0) - (b.ordem ?? 0) : 0)
    || a.prazo.localeCompare(b.prazo));
  const novas = [];
  for (const p of ordenadas) {
    const t = {
      id: novoId(), objetivoId: p.objetivoId, titulo: p.titulo, categoria: p.categoria, minutos: p.minutos,
      semana: '', prazo: p.prazo, feito: false, nota: '', origem: 'auto', ajustada: false,
      chave: p.chave, cadeia: p.cadeia || '', ordem: p.ordem ?? 0, serie: p.serie || '',
      checklistId: p.checklistId || '', marcaChecklist: Boolean(p.marcaChecklist),
      criadoEm: agora, atualizadoEm: agora,
    };
    const fim = maior(semanaDe(p.prazo), atual);
    const ini = maior(atual, minimoDaCadeia(t, todas));
    const ideal = menor(maior(p.ideal, ini), maior(fim, ini));
    t.semana = p.fixa ? ideal : escolherSemana(ideal, ini, maior(fim, ini), t.minutos, carga, capacidadeMin);
    carga.set(t.semana, (carga.get(t.semana) || 0) + t.minutos);
    todas.push(t);
    novas.push(t);
  }
  return novas;
}

/* ------------------------------------------------------------------------
 * 3. Redistribuir as tarefas atrasadas
 * ---------------------------------------------------------------------- */

/**
 * Tarefas não feitas de semanas que já passaram vão para esta semana ou as
 * próximas (até o prazo delas), onde houver tempo livre. Uma repetição
 * semanal atrasada (revisão, simulado) é descartada se já houver outra da
 * mesma série por vir. Depois, os passos de cada cadeia são reordenados.
 * Altera as tarefas recebidas e devolve { mudadas, removidas }.
 */
export function redistribuir(tarefas, capacidadeMin) {
  const atual = semanaAtual();
  const atrasadas = tarefas.filter((t) => !t.feito && t.semana && t.semana < atual)
    .sort((a, b) => (a.prazo || '9').localeCompare(b.prazo || '9') || (a.ordem ?? 0) - (b.ordem ?? 0));
  const mudadas = new Set();
  const removidas = [];
  if (atrasadas.length) {
    const ficam = tarefas.filter((t) => !atrasadas.includes(t));
    const carga = cargaPorSemana(ficam);
    for (const t of atrasadas) {
      if (t.serie && ficam.some((x) => x.serie === t.serie && !x.feito && x.semana >= atual)) {
        removidas.push(t);
        continue;
      }
      const ini = maior(atual, minimoDaCadeia(t, ficam));
      const fim = maior(valida(t.prazo) ? semanaDe(t.prazo) : atual, ini);
      t.adiadaDe = t.adiadaDe || t.semana;
      t.adiamentos = (t.adiamentos || 0) + 1;
      t.semana = escolherSemana(ini, ini, fim, Number(t.minutos) || 0, carga, capacidadeMin);
      carga.set(t.semana, (carga.get(t.semana) || 0) + (Number(t.minutos) || 0));
      ficam.push(t);
      mudadas.add(t);
    }
  }
  // Cadeias: um passo nunca fica antes do passo anterior (exceto os que você ajustou à mão).
  const cadeias = new Map();
  for (const t of tarefas) {
    if (!t.cadeia || t.feito || removidas.includes(t)) continue;
    if (!cadeias.has(t.cadeia)) cadeias.set(t.cadeia, []);
    cadeias.get(t.cadeia).push(t);
  }
  for (const passos of cadeias.values()) {
    passos.sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0));
    let min = '';
    for (const t of passos) {
      if (t.semana < min && !t.ajustada) { t.semana = min; mudadas.add(t); }
      min = t.semana;
    }
  }
  return { mudadas: [...mudadas], removidas };
}

/* ------------------------------------------------------------------------
 * 3b. Gerar de novo FORA da tela do Planejador (usado pelo "Importar edital")
 * ---------------------------------------------------------------------- */

/**
 * Lê o banco, (re)gera as tarefas automáticas de TODOS os objetivos-alvo de
 * uma vez e grava — as mesmas regras do botão "Salvar e gerar" do Planejador:
 * tarefas que você criou, ajustou ou concluiu ficam.
 *   incluirId — objetivo a acrescentar como alvo, se ainda não for.
 * Devolve { novas, semData, limiteEscolhido } — limiteEscolhido: data-limite
 * escolhida à mão no Planejador para o objetivo incluído (ela vale mais que a do cadastro).
 */
export async function gerarPlanosNoBanco({ incluirId = '' } = {}) {
  const config = { horasSemana: HORAS_PADRAO, alvos: [], ...((await lerConfig('planejador')) || {}) };
  const objetivos = (await listar('objetivos')).map(normalizar);
  const porId = new Map(objetivos.map((o) => [o.id, o]));
  config.alvos = (config.alvos || []).filter((a) => porId.has(a.id));
  if (incluirId && porId.has(incluirId) && !config.alvos.some((a) => a.id === incluirId)) {
    config.alvos.push({ id: incluirId, limite: '', categorias: categoriasDoTipo(porId.get(incluirId).tipo).map((c) => c.chave), geradoAte: '' });
  }
  const capacidade = Math.round((Number(config.horasSemana) > 0 ? Number(config.horasSemana) : HORAS_PADRAO) * 60);
  const tarefas = await listar('tarefas');
  const textoHoje = paraTexto(hoje());
  const ids = new Set(config.alvos.map((a) => a.id));
  const remover = tarefas.filter((t) => ids.has(t.objetivoId) && t.origem === 'auto' && !t.feito && !t.ajustada);
  const ficam = tarefas.filter((t) => !remover.includes(t));
  const chaves = new Set(ficam.map((t) => t.chave).filter(Boolean));
  const porObjetivo = capacidade / Math.max(1, config.alvos.length);
  const propostas = [];
  const semData = [];
  for (const alvo of config.alvos) {
    const o = porId.get(alvo.id);
    const lim = limiteDoPlano(o, alvo);
    if (!lim || lim.data < textoHoje) { semData.push(nomeCurto(o)); continue; }
    propostas.push(...gerarPropostas(o, { limite: lim.data, categorias: alvo.categorias, capacidadeMin: porObjetivo })
      .filter((p) => !chaves.has(p.chave)));
    alvo.geradoAte = lim.data;
  }
  const novas = encaixar(propostas, ficam, capacidade);
  await excluirVarios('tarefas', remover.map((t) => t.id));
  await salvarVarios('tarefas', novas);
  await gravarConfig('planejador', config);
  const alvoIncluido = config.alvos.find((a) => a.id === incluirId);
  return {
    novas: novas.filter((t) => !incluirId || t.objetivoId === incluirId).length,
    total: novas.length,
    semData,
    limiteEscolhido: alvoIncluido && valida(alvoIncluido.limite) ? alvoIncluido.limite : '',
  };
}

/** O objetivo já é um alvo do Planejador? */
export async function ehAlvoDoPlanejador(id) {
  const config = (await lerConfig('planejador')) || {};
  return (config.alvos || []).some((a) => a.id === id);
}

/* ------------------------------------------------------------------------
 * 4. Ligação com o checklist
 * ---------------------------------------------------------------------- */

/** Tarefas ligadas a itens que já foram marcados no Checklist passam a "feitas". */
export function sincronizarComChecklist(tarefas, objetivosPorId) {
  const mudadas = [];
  for (const t of tarefas) {
    if (t.feito || !t.marcaChecklist || !t.checklistId) continue;
    const o = objetivosPorId.get(t.objetivoId);
    const item = o && (o.checklist || []).find((i) => i.id === t.checklistId);
    if (item && item.feito) {
      t.feito = true;
      t.feitoEm = paraTexto(hoje());
      mudadas.push(t);
    }
  }
  return mudadas;
}

/**
 * Depois de marcar (ou desmarcar) uma tarefa FORA da tela do Planejador
 * (ex.: na semana de Leituras): marca o item ligado no Checklist e a
 * próxima ação ligada no contato, lendo e gravando direto no banco.
 */
export async function refletirMarcacao(t) {
  if (t.marcaChecklist && t.checklistId && t.objetivoId) {
    const o = await obter('objetivos', t.objetivoId);
    const item = o && (o.checklist || []).find((i) => i.id === t.checklistId);
    if (item && Boolean(item.feito) !== Boolean(t.feito)) {
      item.feito = Boolean(t.feito);
      if (item.secao === 'cartas') item.situacao = t.feito ? 'enviada' : 'aceita';
      await salvar('objetivos', o);
    }
  }
  if (t.origem === 'contato' && t.contatoId) {
    const c = await obter('contatos', t.contatoId);
    if (c && c.acao && `contato|${c.id}|${c.acao.id}` === t.chave && Boolean(c.acao.feita) !== Boolean(t.feito)) {
      c.acao.feita = Boolean(t.feito);
      await salvar('contatos', c);
    }
  }
}

/** "45 min", "1h", "2h30" */
export function formatarMinutos(min) {
  const m = Math.round(Number(min) || 0);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h}h${String(r).padStart(2, '0')}` : `${h}h`;
}
