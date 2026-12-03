/*
 * telas/planejador.js — Planejador reverso (etapa D).
 *
 * Você escolhe os OBJETIVOS-ALVO; o app parte da data-limite de cada um
 * (prazo de inscrição, data da prova, data-alvo) e monta, de trás para
 * frente, as tarefas de cada semana até lá:
 *   Mestrado:   projeto de pesquisa, documentos e taxas, provas e proficiência, cartas
 *   Concurso:   matérias (pelo peso), revisões, simulados e etapas do concurso
 *   Tema livre: etapas e uma sessão semanal de estudo
 *
 * Na tela:
 *   - cartões dos objetivos-alvo (data-limite, progresso, "Ajustar plano");
 *   - a semana escolhida, com as tarefas agrupadas por objetivo, o tempo
 *     planejado x o limite de horas e um campo para criar tarefas suas;
 *   - ao lado (ou abaixo), a lista das próximas semanas com a carga de cada uma.
 *
 * Ajuste manual: marque como feita, passe para a semana anterior/seguinte
 * (setas) ou edite (lápis). Tarefas que você mexeu são mantidas ao gerar de novo.
 * Redistribuição: ao abrir a tela, o que ficou para trás em semanas passadas
 * vai sozinho para esta semana e as próximas (até o prazo de cada tarefa).
 *
 * Cada mudança é salva NA HORA. As regras ficam em ../planejador.js.
 */
import { listar, salvar, salvarVarios, excluir, excluirVarios, lerConfig, gravarConfig, novoId } from '../db.js';
import { esc, avisar, confirmar, abrirDialogo, classeAlerta, ICONES } from '../ui.js';
import { lerData, paraTexto, hoje, diasAte, formatarData, textoContagem, MESES_CURTOS } from '../datas.js';
import { TIPOS, TIPOS_CURTOS, normalizar, nomeCurto, grupoDe } from '../modelo.js';
import {
  HORAS_PADRAO, categoriasDoTipo, NOMES_CATEGORIA, limiteDoPlano, limiteDoCadastro,
  gerarPropostas, encaixar, redistribuir, sincronizarComChecklist, cargaPorSemana,
  semanaDe, semanaAtual, somarSemanas, semanasEntre, formatarMinutos, ORIGENS_PROPRIAS,
} from '../planejador.js';
import { sincronizarLembretes, normalizarContato } from '../pesquisa.js';
import { sincronizarFila, normalizarQuestao } from '../questoes.js';

const CONFIG_PADRAO = { horasSemana: HORAS_PADRAO, alvos: [] };
/** Quantas semanas aparecem na lista antes de "Mais semanas". */
const SEMANAS_VISIVEIS = 10;

// Escolhas da tela, guardadas enquanto o app está aberto.
const estado = { semana: null, objetivoNova: '', objetivoNovaEscolhido: false };

let raiz = null;
let objetivos = [];
let porId = new Map();
let tarefas = [];
let contatos = []; // contatos com orientadores (lembretes das próximas ações)
let config = { ...CONFIG_PADRAO };
let avisoRedistribuicao = '';

export async function desenhar(el) {
  raiz = el;
  objetivos = (await listar('objetivos')).map(normalizar).sort((a, b) => nomeCurto(a).localeCompare(nomeCurto(b), 'pt-BR'));
  porId = new Map(objetivos.map((o) => [o.id, o]));
  tarefas = await listar('tarefas');
  contatos = (await listar('contatos')).map(normalizarContato);
  config ={ ...CONFIG_PADRAO, ...((await lerConfig('planejador')) || {}) };

  // Objetivos excluídos saem da lista de alvos.
  const validos = config.alvos.filter((a) => porId.has(a.id));
  if (validos.length !== config.alvos.length) {
    config.alvos = validos;
    await gravarConfig('planejador', config);
  }
  await manutencao();
  if (!estado.semana) estado.semana = semanaAtual();
  desenharTela();
}

/** Minutos por semana dedicados ao plano. */
const capacidade = () => Math.round((Number(config.horasSemana) > 0 ? Number(config.horasSemana) : HORAS_PADRAO) * 60);

const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const maiuscula = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const cssValor = (v) => (window.CSS && CSS.escape ? CSS.escape(v) : String(v).replace(/["\\]/g, '\\$&'));

/** Marca a hora da alteração (salvarVarios grava como está). */
function carimbar(lista) {
  const agora = new Date().toISOString();
  lista.forEach((t) => { t.atualizadoEm = agora; });
  return lista;
}

/**
 * Ao abrir a tela: os lembretes dos contatos (Pesquisa → Contatos) são
 * conferidos, tarefas cujo item já foi marcado no Checklist viram "feitas"
 * e as atrasadas são redistribuídas.
 */
async function manutencao() {
  const lembretes = sincronizarLembretes(contatos, tarefas);
  if (lembretes.removidas.length) {
    await excluirVarios('tarefas', lembretes.removidas.map((t) => t.id));
    tarefas = tarefas.filter((t) => !lembretes.removidas.includes(t));
  }
  if (lembretes.novas.length || lembretes.mudadas.length) {
    await salvarVarios('tarefas', [...lembretes.novas, ...carimbar(lembretes.mudadas)]);
    tarefas.push(...lembretes.novas);
  }
  if (lembretes.contatosMudados.length) await salvarVarios('contatos', carimbar(lembretes.contatosMudados));

  // Fila de revisão do banco de questões: uma tarefa por semana, atualizada sozinha.
  const fila = sincronizarFila((await listar('questoes')).map(normalizarQuestao), objetivos, tarefas);
  if (fila.removidas.length) {
    await excluirVarios('tarefas', fila.removidas.map((t) => t.id));
    tarefas = tarefas.filter((t) => !fila.removidas.includes(t));
  }
  fila.novas.forEach((t) => { t.id = novoId(); });
  if (fila.novas.length || fila.mudadas.length) {
    await salvarVarios('tarefas', [...fila.novas, ...carimbar(fila.mudadas)]);
    tarefas.push(...fila.novas);
  }

  const atual = semanaAtual();
  const atrasadas = tarefas.filter((t) => !t.feito && t.semana && t.semana < atual).length;
  const sincronizadas = sincronizarComChecklist(tarefas, porId);
  const { mudadas, removidas } = redistribuir(tarefas, capacidade());
  if (removidas.length) {
    await excluirVarios('tarefas', removidas.map((t) => t.id));
    tarefas = tarefas.filter((t) => !removidas.includes(t));
  }
  const gravar = [...new Set([...sincronizadas, ...mudadas])];
  if (gravar.length) await salvarVarios('tarefas', carimbar(gravar));
  if (atrasadas) {
    const movidas = atrasadas - removidas.length;
    avisoRedistribuicao = [
      `${plural(atrasadas, 'tarefa tinha ficado', 'tarefas tinham ficado')} para trás.`,
      movidas ? `${plural(movidas, 'foi redistribuída', 'foram redistribuídas')} entre esta semana e as próximas, antes do prazo de cada uma.` : '',
      removidas.length ? `${plural(removidas.length, 'repetição semanal (revisão, simulado…) foi juntada', 'repetições semanais (revisões, simulados…) foram juntadas')} à próxima da mesma série.` : '',
    ].filter(Boolean).join(' ');
  }
}

/* ------------------------------------------------------------------------
 * Pequenas peças
 * ---------------------------------------------------------------------- */

function barra(pct, rotulo, classe = '') {
  const p = Math.max(0, Math.min(100, Math.round(pct)));
  return `<div class="barra ${classe}" role="progressbar" aria-valuemin="0" aria-valuemax="100"
    aria-valuenow="${p}" aria-label="${esc(rotulo)}"><span style="width:${p}%"></span></div>`;
}

/** "30 nov – 6 dez" ou "7–13 dez" (com o ano, se pedido). */
function rotuloSemana(sem, comAno = false) {
  const ini = lerData(sem);
  const fim = lerData(somarSemanas(sem, 1));
  fim.setDate(fim.getDate() - 1);
  const ano = comAno ? ` ${fim.getFullYear()}` : '';
  if (ini.getMonth() === fim.getMonth()) return `${ini.getDate()}–${fim.getDate()} ${MESES_CURTOS[fim.getMonth()]}${ano}`;
  return `${ini.getDate()} ${MESES_CURTOS[ini.getMonth()]} – ${fim.getDate()} ${MESES_CURTOS[fim.getMonth()]}${ano}`;
}

function tituloSemana(sem) {
  const d = semanasEntre(semanaAtual(), sem);
  if (d === 0) return 'Esta semana';
  if (d === 1) return 'Próxima semana';
  if (d === -1) return 'Semana passada';
  return `Semana de ${rotuloSemana(sem)}`;
}

/** "esta semana", "a próxima semana", "a semana de 14–20 dez" (para os avisos). */
function paraSemana(sem) {
  const d = semanasEntre(semanaAtual(), sem);
  if (d === 0) return 'esta semana';
  if (d === 1) return 'a próxima semana';
  return `a semana de ${rotuloSemana(sem)}`;
}

/** "sáb., 12 de dez." */
function dataCurta(texto) {
  return lerData(texto).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' });
}

const alvoDe = (id) => config.alvos.find((a) => a.id === id);
const tarefaDe = (id) => tarefas.find((t) => t.id === id);

/** Não feitas primeiro; depois pelo prazo. */
function ordemTarefas(a, b) {
  return Number(a.feito) - Number(b.feito)
    || (a.prazo || '9').localeCompare(b.prazo || '9')
    || a.titulo.localeCompare(b.titulo, 'pt-BR');
}

/** Opções de objetivo para uma tarefa: os alvos primeiro, depois os outros. */
function opcoesObjetivo(selecionado) {
  const alvos = config.alvos.map((a) => porId.get(a.id)).filter(Boolean);
  const outros = objetivos.filter((o) => !alvoDe(o.id));
  const op = (o) => `<option value="${esc(o.id)}" ${o.id === selecionado ? 'selected' : ''}>${esc(nomeCurto(o))}</option>`;
  return `
    ${alvos.length ? `<optgroup label="Objetivos-alvo">${alvos.map(op).join('')}</optgroup>` : ''}
    ${outros.length ? `<optgroup label="Outros objetivos">${outros.map(op).join('')}</optgroup>` : ''}
    <option value="" ${!selecionado ? 'selected' : ''}>Sem objetivo</option>`;
}

/* ------------------------------------------------------------------------
 * Tela
 * ---------------------------------------------------------------------- */

function desenharTela(foco = '') {
  const temAlvos = config.alvos.length > 0;
  raiz.innerHTML = `
    <div class="pl" id="pl">
      <header class="cabecalho">
        <div>
          <h1>Planejador</h1>
          <p class="mudo">Tarefas semanais montadas de trás para frente, a partir dos prazos.</p>
        </div>
        ${objetivos.length ? `<button type="button" class="botao ${temAlvos ? '' : 'primario'}" data-acao="alvos">${ICONES.alvo} Objetivos-alvo</button>` : ''}
      </header>
      ${!objetivos.length && !tarefas.length ? `
        <div class="vazio">Nenhum objetivo cadastrado ainda.<br>
          Em <a href="#/objetivos">Objetivos</a>, cadastre o primeiro — depois escolha-o aqui como objetivo-alvo.</div>`
      : !temAlvos && !tarefas.length ? comoFunciona() : `
        ${avisoRedistribuicao ? `
          <div class="cartao pl-aviso" role="status">
            <p>${esc(avisoRedistribuicao)}</p>
            <button type="button" class="botao fantasma" data-acao="fechar-aviso">Entendi</button>
          </div>` : ''}
        ${temAlvos ? `<section class="contagens pl-alvos" aria-label="Objetivos-alvo">${config.alvos.map(cartaoAlvo).join('')}</section>` : `
          <div class="cartao pl-aviso pl-sem-alvos">
            <p>Ainda não há objetivos-alvo: por enquanto aparecem só as suas tarefas e os lembretes dos
              <a href="#/pesquisa/contatos">contatos</a>. ${objetivos.length ? 'Toque em “Objetivos-alvo” para o app montar o plano semanal.' : ''}</p>
          </div>`}
        <div class="pl-layout">
          <section class="cartao pl-semana" id="pl-semana" aria-label="Tarefas da semana">${conteudoSemana()}</section>
          <aside class="cartao pl-semanas" aria-label="Semanas">${conteudoSemanas()}</aside>
        </div>`}
    </div>`;
  ligarEventos(raiz.querySelector('#pl'));
  if (foco) raiz.querySelector(`[data-foco="${cssValor(foco)}"]`)?.focus({ preventScroll: true });
}

function comoFunciona() {
  return `
    <section class="cartao pl-comecar">
      <h2>Como funciona</h2>
      <ol class="pl-passos">
        <li><strong>Escolha os objetivos-alvo</strong> — as candidaturas, concursos ou temas que quer preparar agora.</li>
        <li>O app parte da <strong>data-limite</strong> de cada um (prazo de inscrição, data da prova, data-alvo)
          e monta, de trás para frente, as <strong>tarefas de cada semana</strong> até lá: projeto, documentos, provas e
          cartas nos mestrados; matérias, revisões e simulados nos concursos.</li>
        <li>Marque o que fizer. Pode mover, editar ou criar tarefas. O que ficar para trás
          <strong>vai sozinho para as próximas semanas</strong>.</li>
      </ol>
      <p class="mudo pequeno">Dica: preencha antes o <a href="#/checklist">Checklist</a> de cada objetivo — documentos, cartas e
        assuntos das matérias viram tarefas.</p>
      <div class="botoes"><button type="button" class="botao primario" data-acao="alvos">${ICONES.alvo} Escolher objetivos-alvo</button></div>
    </section>`;
}

function cartaoAlvo(a) {
  const o = porId.get(a.id);
  const lim = limiteDoPlano(o, a);
  const dias = lim ? diasAte(lim.data) : null;
  const minhas = tarefas.filter((t) => t.objetivoId === o.id);
  const feitas = minhas.filter((t) => t.feito).length;
  const pct = minhas.length ? Math.round((feitas / minhas.length) * 100) : 0;
  const mudou = lim && a.geradoAte && a.geradoAte !== lim.data;
  let situacao = '';
  if (!lim) situacao = '<p class="pequeno pl-alerta">Sem data-limite: toque em “Ajustar plano” e escolha uma.</p>';
  else if (dias < 0) situacao = '<p class="pequeno pl-alerta">A data-limite já passou: escolha outra ou tire do planejador.</p>';
  else if (mudou) situacao = '<p class="pequeno pl-alerta">A data mudou desde que o plano foi feito: gere de novo em “Ajustar plano”.</p>';
  else if (!minhas.length) situacao = '<p class="pequeno pl-alerta">Nenhuma tarefa ainda: toque em “Ajustar plano” e gere.</p>';

  return `
    <article class="cartao pl-alvo g-${grupoDe(o)}" aria-label="${esc(nomeCurto(o))}">
      <div class="pl-alvo-topo">
        <span class="etiqueta tipo-${o.tipo}">${esc(TIPOS_CURTOS[o.tipo])}</span>
        <button type="button" class="botao fantasma pl-alvo-ajustar" data-ajustar="${esc(o.id)}" data-foco="ajustar|${esc(o.id)}">${ICONES.lapis} Ajustar plano</button>
      </div>
      <strong class="pl-alvo-nome" title="${esc(nomeCurto(o))}">${esc(nomeCurto(o))}</strong>
      ${lim ? `<p class="pequeno"><span class="etiqueta ${classeAlerta(dias)}">${esc(maiuscula(lim.origem))}: ${esc(formatarData(lim.data))} · ${esc(textoContagem(dias))}</span></p>` : ''}
      ${situacao}
      ${minhas.length ? `
        ${barra(pct, `Tarefas feitas de ${nomeCurto(o)}`)}
        <span class="mudo pequeno">${feitas} de ${plural(minhas.length, 'tarefa feita', 'tarefas feitas')} · ${pct}%</span>` : ''}
    </article>`;
}

/* Semana escolhida -------------------------------------------------------- */

function conteudoSemana() {
  const sem = estado.semana;
  const atual = semanaAtual();
  const passada = sem < atual;
  const daSemana = tarefas.filter((t) => t.semana === sem).sort(ordemTarefas);
  const carga = daSemana.reduce((s, t) => s + (Number(t.minutos) || 0), 0);
  const cap = capacidade();
  const cheia = carga > cap;
  const feitas = daSemana.filter((t) => t.feito).length;

  // Agrupa por objetivo: alvos na ordem dos cartões, depois os outros, depois "sem objetivo".
  const ordemIds = [...config.alvos.map((a) => a.id), ...objetivos.map((o) => o.id).filter((id) => !alvoDe(id)), ''];
  const grupos = new Map(ordemIds.map((id) => [id, []]));
  for (const t of daSemana) {
    const id = porId.has(t.objetivoId) ? t.objetivoId : '';
    grupos.get(id).push(t);
  }
  const blocos = [...grupos].filter(([, lista]) => lista.length).map(([id, lista]) => {
    const o = porId.get(id);
    return `
      <div class="pl-grupo ${o ? `g-${grupoDe(o)}` : ''}">
        <h3 class="pl-grupo-titulo"><i class="ponto" aria-hidden="true"></i>${esc(o ? nomeCurto(o) : 'Sem objetivo')}</h3>
        <ul class="ck-itens pl-itens">${lista.map(linhaTarefa).join('')}</ul>
      </div>`;
  }).join('');

  return `
    <div class="pl-semana-topo">
      <div>
        <h2>${esc(tituloSemana(sem))}</h2>
        <p class="mudo pequeno">${esc(rotuloSemana(sem, true))}${passada ? ' · já passou' : ''}</p>
      </div>
      <div class="botoes">
        <button type="button" class="botao icone" data-semana-delta="-1" data-foco="semana|-1" aria-label="Semana anterior">${ICONES.anterior}</button>
        <button type="button" class="botao" data-semana-ir="${atual}" ${sem === atual ? 'aria-pressed="true"' : ''}>Hoje</button>
        <button type="button" class="botao icone" data-semana-delta="1" data-foco="semana|1" aria-label="Próxima semana">${ICONES.proximo}</button>
      </div>
    </div>
    <div class="pl-carga">
      ${barra((carga / cap) * 100, 'Tempo planejado na semana', cheia ? 'cheia' : '')}
      <p class="pequeno"><strong>${esc(formatarMinutos(carga))}</strong>
        <span class="mudo">de ${esc(formatarMinutos(cap))} por semana${daSemana.length ? ` · ${feitas} de ${plural(daSemana.length, 'feita', 'feitas')}` : ''}</span>
        ${cheia ? '<span class="etiqueta alerta">acima do seu limite</span>' : ''}</p>
    </div>
    ${blocos || `<p class="mudo pequeno pl-nada">${passada ? 'Nenhuma tarefa ficou nesta semana.' : 'Nenhuma tarefa nesta semana.'}</p>`}
    ${passada ? '' : formNova()}`;
}

function linhaTarefa(t) {
  const atual = semanaAtual();
  const dias = diasAte(t.prazo);
  const prazo = t.feito || dias === null ? ''
    : `<span class="etiqueta ${dias < 0 ? 'perigo' : dias <= 14 ? classeAlerta(dias) : ''}" title="Prazo: ${esc(formatarData(t.prazo))}">${dias < 0 ? 'prazo passou' : `até ${esc(dataCurta(t.prazo))}`}</span>`;
  const meta = `
    <span class="etiqueta">${esc(NOMES_CATEGORIA[t.categoria] || 'Tarefa')}</span>
    <span class="etiqueta">${esc(formatarMinutos(t.minutos))}</span>
    ${prazo}
    ${t.adiadaDe && !t.feito ? `<span class="etiqueta confirmar" title="Estava na semana de ${esc(rotuloSemana(t.adiadaDe))}">adiada${t.adiamentos > 1 ? ` ${t.adiamentos}×` : ''}</span>` : ''}
    ${t.marcaChecklist && t.checklistId ? '<span class="etiqueta" title="Marcar esta tarefa também marca o item no Checklist">checklist</span>' : ''}
    ${t.origem === 'contato' && t.contatoId ? `<a class="etiqueta acento pq-etiqueta-link" href="#/pesquisa/contatos/${encodeURIComponent(t.contatoId)}"
      title="Lembrete de um contato: marcar aqui marca a ação no contato">ver contato</a>` : ''}
    ${t.leituraId ? `<a class="etiqueta acento pq-etiqueta-link" href="#/leituras/semana/${encodeURIComponent(t.leituraId)}"
      title="Abrir o fichamento ao lado da semana">abrir fichamento</a>` : ''}
    ${t.origem === 'idioma' && t.idiomaId ? `<a class="etiqueta acento pq-etiqueta-link" href="#/idiomas/${encodeURIComponent(t.idiomaId)}"
      title="Tarefa do plano de uma prova de idioma">ver idioma</a>` : ''}
    ${t.origem === 'questoes' ? `<a class="etiqueta acento pq-etiqueta-link" href="#/questoes/revisao"
      title="Fila de revisão do banco de questões: fica feita sozinha quando a fila da semana zera">abrir a fila</a>` : ''}`;
  const podeVoltar = !t.feito && t.semana > atual;
  return `
    <li class="ck-item pl-item ${t.feito ? 'feito' : ''}">
      <span class="ck-marca"><input type="checkbox" id="pl-${esc(t.id)}" data-marcar="${esc(t.id)}"
        data-foco="marcar|${esc(t.id)}" ${t.feito ? 'checked' : ''}></span>
      <div class="ck-texto">
        <label class="ck-titulo" for="pl-${esc(t.id)}">${esc(t.titulo)}</label>
        ${t.nota ? `<span class="ck-nota mudo pequeno">${esc(t.nota)}</span>` : ''}
        <span class="etiquetas ck-meta">${meta}</span>
      </div>
      <div class="pl-acoes">
        ${t.feito ? '' : `
          <button type="button" class="botao icone fantasma pl-mover" data-mover="-1" data-id="${esc(t.id)}"
            aria-label="Passar ${esc(t.titulo)} para a semana anterior" title="Semana anterior" ${podeVoltar ? '' : 'disabled'}>${ICONES.anterior}</button>
          <button type="button" class="botao icone fantasma pl-mover" data-mover="1" data-id="${esc(t.id)}"
            aria-label="Passar ${esc(t.titulo)} para a semana seguinte" title="Semana seguinte">${ICONES.proximo}</button>`}
        <button type="button" class="botao icone fantasma" data-editar="${esc(t.id)}" data-foco="editar|${esc(t.id)}"
          aria-label="Editar ${esc(t.titulo)}">${ICONES.lapis}</button>
      </div>
    </li>`;
}

function formNova() {
  const padrao = porId.has(estado.objetivoNova) || estado.objetivoNova === '' && estado.objetivoNovaEscolhido
    ? estado.objetivoNova : (config.alvos[0]?.id || '');
  return `
    <form class="pl-nova" novalidate>
      <input type="text" name="titulo" placeholder="Nova tarefa nesta semana…" aria-label="Nova tarefa nesta semana" data-foco="nova">
      <select name="objetivo" aria-label="Objetivo da nova tarefa">${opcoesObjetivo(padrao)}</select>
      <button type="submit" class="botao icone" aria-label="Adicionar tarefa">${ICONES.mais}</button>
    </form>`;
}

/* Lista de semanas ---------------------------------------------------------- */

function conteudoSemanas() {
  const atual = semanaAtual();
  const cap = capacidade();
  const carga = cargaPorSemana(tarefas);
  const ultimaComTarefa = tarefas.reduce((m, t) => (t.semana > m ? t.semana : m), atual);
  const fim = ultimaComTarefa > somarSemanas(atual, 3) ? ultimaComTarefa : somarSemanas(atual, 3);

  // Datas-limite dos alvos, para marcar a semana de cada uma.
  const limites = new Map();
  for (const a of config.alvos) {
    const lim = limiteDoPlano(porId.get(a.id), a);
    if (!lim) continue;
    const s = semanaDe(lim.data);
    if (!limites.has(s)) limites.set(s, []);
    limites.get(s).push(`${maiuscula(lim.origem)}: ${nomeCurto(porId.get(a.id))}`);
  }

  const linhas = [];
  for (let s = atual; s <= fim; s = somarSemanas(s, 1)) {
    const daSemana = tarefas.filter((t) => t.semana === s);
    const n = daSemana.length;
    const feitas = daSemana.filter((t) => t.feito).length;
    const min = carga.get(s) || 0;
    const marcas = limites.get(s) || [];
    linhas.push(`
      <button type="button" class="pl-sem-linha ${min > cap ? 'cheia' : ''}" data-semana-ir="${s}" data-foco="ir|${s}"
        ${s === estado.semana ? 'aria-current="true"' : ''}>
        <span class="pl-sem-nome">
          <strong>${esc(s === atual ? 'Esta semana' : rotuloSemana(s))}</strong>
          <span class="mudo pequeno">${n ? `${feitas ? `${feitas}/` : ''}${plural(n, 'tarefa', 'tarefas')} · ${esc(formatarMinutos(min))}` : 'livre'}</span>
        </span>
        ${barra((min / cap) * 100, `Tempo planejado na semana de ${rotuloSemana(s)}`, min > cap ? 'cheia' : '')}
        ${marcas.length ? `<span class="etiquetas">${marcas.map((m) => `<span class="etiqueta perigo pl-marca" title="${esc(m)}">${esc(m)}</span>`).join('')}</span>` : ''}
      </button>`);
  }
  let cheias = 0;
  for (const [s, min] of carga) if (s >= atual && min > cap) cheias++;
  const visiveis = linhas.slice(0, SEMANAS_VISIVEIS).join('');
  const resto = linhas.slice(SEMANAS_VISIVEIS);
  const escolhidaNoResto = semanasEntre(atual, estado.semana) >= SEMANAS_VISIVEIS;
  return `
    <div class="pl-semanas-topo">
      <h2>Semanas</h2>
      <span class="mudo pequeno">limite: ${esc(formatarMinutos(cap))}</span>
    </div>
    ${cheias ? `<p class="pequeno pl-alerta pl-cheias">${plural(cheias, 'semana passa', 'semanas passam')} do seu limite.
      Aumente as horas em “Objetivos-alvo”, tire partes do plano em “Ajustar plano” ou passe tarefas para semanas mais leves.</p>` : ''}
    <div class="pl-sem-lista">${visiveis}</div>
    ${resto.length ? `
      <details class="cal-passadas" ${escolhidaNoResto ? 'open' : ''}>
        <summary>Mais ${plural(resto.length, 'semana', 'semanas')}</summary>
        <div class="pl-sem-lista">${resto.join('')}</div>
      </details>` : ''}
    <p class="mudo pequeno pl-dica">Toque numa semana para ver as tarefas dela.</p>`;
}

/* ------------------------------------------------------------------------
 * Ações
 * ---------------------------------------------------------------------- */

function ligarEventos(area) {
  area.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.acao === 'alvos') { escolherAlvos(); return; }
    if (b.dataset.acao === 'fechar-aviso') { avisoRedistribuicao = ''; b.closest('.pl-aviso').remove(); return; }
    if (b.dataset.ajustar) { ajustarPlano(b.dataset.ajustar); return; }
    if (b.dataset.semanaDelta) { irParaSemana(somarSemanas(estado.semana, Number(b.dataset.semanaDelta)), `semana|${b.dataset.semanaDelta}`); return; }
    if (b.dataset.semanaIr) {
      const lateral = Boolean(b.closest('.pl-semanas'));
      irParaSemana(b.dataset.semanaIr, lateral ? `ir|${b.dataset.semanaIr}` : '');
      // Em telas estreitas a semana fica acima da lista: leva até ela.
      if (lateral && window.matchMedia('(max-width: 1099px)').matches) {
        raiz.querySelector('#pl-semana')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      return;
    }
    if (b.dataset.mover) { const t = tarefaDe(b.dataset.id); if (t) moverTarefa(t, Number(b.dataset.mover)); return; }
    if (b.dataset.editar) { const t = tarefaDe(b.dataset.editar); if (t) editarTarefa(t); }
  });

  area.addEventListener('change', (e) => {
    const marcar = e.target.closest('[data-marcar]');
    if (marcar) { const t = tarefaDe(marcar.dataset.marcar); if (t) marcarTarefa(t, marcar.checked); return; }
    if (e.target.matches('.pl-nova select')) { estado.objetivoNova = e.target.value; estado.objetivoNovaEscolhido = true; }
  });

  area.addEventListener('submit', (e) => {
    e.preventDefault();
    if (e.target.matches('.pl-nova')) novaTarefa(e.target);
  });
}

function irParaSemana(sem, foco = '') {
  estado.semana = sem;
  desenharTela(foco);
}

/** Salva tarefas e corrige a ordem das cadeias (um passo nunca antes do anterior). */
async function gravarTarefas(lista) {
  const { mudadas } = redistribuir(tarefas, capacidade());
  const todas = [...new Set([...lista, ...mudadas])];
  await salvarVarios('tarefas', carimbar(todas));
  return mudadas.filter((t) => !lista.includes(t)).length;
}

/** Marca o item ligado no Checklist (documento, carta, assunto…). */
async function refletirNoChecklist(t) {
  if (!t.marcaChecklist || !t.checklistId) return;
  const o = porId.get(t.objetivoId);
  const item = o && (o.checklist || []).find((i) => i.id === t.checklistId);
  if (!item || item.feito === t.feito) return;
  item.feito = t.feito;
  if (item.secao === 'cartas') item.situacao = t.feito ? 'enviada' : 'aceita';
  Object.assign(o, await salvar('objetivos', o));
}

/** Lembrete de contato: marca (ou desmarca) a próxima ação no contato. */
async function refletirNoContato(t, mudar = {}) {
  if (t.origem !== 'contato' || !t.contatoId) return;
  const c = contatos.find((x) => x.id === t.contatoId);
  if (!c || !c.acao || `contato|${c.id}|${c.acao.id}` !== t.chave) return;
  Object.assign(c.acao, { feita: Boolean(t.feito), ...mudar });
  Object.assign(c, await salvar('contatos', c));
}

async function marcarTarefa(t, feito) {
  t.feito = feito;
  t.feitoEm = feito ? paraTexto(hoje()) : '';
  try {
    await gravarTarefas([t]);
    await refletirNoChecklist(t);
    await refletirNoContato(t);
  } catch (e) {
    avisar('Não foi possível salvar: ' + e.message, 5000);
    return;
  }
  desenharTela(`marcar|${t.id}`);
}

async function moverTarefa(t, delta) {
  const nova = somarSemanas(t.semana, delta);
  if (nova < semanaAtual()) { avisar('Não dá para passar uma tarefa para uma semana que já passou.'); return; }
  t.semana = nova;
  t.ajustada = true;
  const empurradas = await gravarTarefas([t]);
  desenharTela(`semana|${delta}`);
  avisar(`Passada para ${paraSemana(nova)}${empurradas ? ` (e ${plural(empurradas, 'passo seguinte', 'passos seguintes')} também)` : ''}.`);
}

async function novaTarefa(form) {
  const titulo = form.elements.titulo.value.trim();
  if (!titulo) { avisar('Escreva a tarefa antes de adicionar.'); form.elements.titulo.focus(); return; }
  const objetivoId = form.elements.objetivo.value;
  estado.objetivoNova = objetivoId;
  estado.objetivoNovaEscolhido = true;
  const t = {
    id: novoId(), objetivoId, titulo, categoria: 'manual', minutos: 60, semana: estado.semana, prazo: '',
    feito: false, nota: '', origem: 'manual', ajustada: true, chave: '', cadeia: '', ordem: 0, serie: '',
    checklistId: '', marcaChecklist: false,
  };
  try {
    Object.assign(t, await salvar('tarefas', t));
  } catch (e) {
    avisar('Não foi possível salvar: ' + e.message, 5000);
    return;
  }
  tarefas.push(t);
  desenharTela('nova');
  avisar('Tarefa adicionada (1h). Toque no lápis para mudar o tempo.');
}

function editarTarefa(t) {
  const atual = semanaAtual();
  const d = abrirDialogo(`
    <form method="dialog" novalidate>
      <div class="dialogo-corpo">
        <h2>Editar tarefa</h2>
        <div class="form-grade" style="margin-top:14px">
          <label class="campo largo"><span>Tarefa *</span>
            <input type="text" name="titulo" value="${esc(t.titulo)}" required></label>
          <label class="campo largo"><span>Objetivo</span>
            <select name="objetivo">${opcoesObjetivo(porId.has(t.objetivoId) ? t.objetivoId : '')}</select></label>
          <label class="campo"><span>Fazer na semana de</span>
            <input type="date" name="semana" value="${esc(t.semana)}" ${t.feito ? '' : `min="${atual}"`}>
            <small>Qualquer dia serve: a tarefa vai para a semana (seg. a dom.) desse dia.</small></label>
          <label class="campo"><span>Tempo estimado (minutos)</span>
            <input type="number" name="minutos" min="5" step="5" inputmode="numeric" value="${esc(t.minutos)}"></label>
          <label class="campo"><span>Prazo (opcional)</span>
            <input type="date" name="prazo" value="${esc(t.prazo)}">
            <small>Se atrasar, a tarefa é redistribuída até essa data.</small></label>
          <label class="marcar"><input type="checkbox" name="feito" ${t.feito ? 'checked' : ''}> Feita</label>
          <label class="campo largo"><span>Nota</span>
            <textarea name="nota" rows="3">${esc(t.nota)}</textarea></label>
          ${t.origem === 'auto' ? '<p class="mudo pequeno largo">Esta tarefa foi gerada pelo plano. Depois de editada, ela é mantida quando você gerar o plano de novo.</p>' : ''}
        </div>
      </div>
      <div class="dialogo-rodape">
        <button type="button" class="botao perigo" id="excluir">${ICONES.lixeira} Excluir</button>
        <div class="botoes">
          <button type="button" class="botao" id="cancelar">Cancelar</button>
          <button type="submit" class="botao primario">Salvar</button>
        </div>
      </div>
    </form>`);
  d.classList.add('pequeno');
  const form = d.querySelector('form');
  d.querySelector('#cancelar').addEventListener('click', () => d.close());

  d.querySelector('#excluir').addEventListener('click', async () => {
    const ok = await confirmar({
      titulo: 'Excluir esta tarefa?',
      texto: `"${t.titulo}" sairá do plano.${t.origem === 'auto' ? ' Se você gerar o plano deste objetivo de novo, ela pode voltar.' : ''}${t.origem === 'contato' ? ' O lembrete é desligado no contato (a próxima ação continua anotada lá).' : ''}`,
      botao: 'Excluir', perigo: true,
    });
    if (!ok) return;
    await excluir('tarefas', t.id);
    // Sem isso, o lembrete voltaria na próxima vez que a tela abrir.
    if (t.origem === 'contato') await refletirNoContato(t, { lembrete: false });
    tarefas = tarefas.filter((x) => x !== t);
    d.close();
    desenharTela();
    avisar('Tarefa excluída.');
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(form);
    const titulo = String(f.get('titulo') || '').trim();
    if (!titulo) { avisar('A tarefa precisa de um nome.'); form.elements.titulo.focus(); return; }
    const feito = f.get('feito') === 'on';
    const data = String(f.get('semana') || '');
    const semana = lerData(data) ? semanaDe(data) : t.semana;
    if (!feito && semana < atual) { avisar('Escolha esta semana ou uma futura.'); form.elements.semana.focus(); return; }
    const minutos = Math.round(Number(f.get('minutos')));
    if (!(minutos > 0)) { avisar('Informe o tempo em minutos.'); form.elements.minutos.focus(); return; }
    const novo = {
      titulo, objetivoId: String(f.get('objetivo') || ''), semana, minutos,
      prazo: String(f.get('prazo') || ''), nota: String(f.get('nota') || '').trim(), feito,
    };
    const mexeu = ['titulo', 'objetivoId', 'semana', 'minutos', 'prazo'].some((c) => String(novo[c]) !== String(t[c] ?? ''));
    const mudouFeito = feito !== Boolean(t.feito);
    const mudouSemana = semana !== t.semana;
    Object.assign(t, novo);
    if (mexeu) t.ajustada = true;
    if (mudouFeito) t.feitoEm = feito ? paraTexto(hoje()) : '';
    if (mudouSemana && t.adiadaDe) { delete t.adiadaDe; t.adiamentos = 0; }
    d.close();
    try {
      await gravarTarefas([t]);
      if (mudouFeito) { await refletirNoChecklist(t); await refletirNoContato(t); }
    } catch (erro) {
      avisar('Não foi possível salvar: ' + erro.message, 5000);
      return;
    }
    desenharTela(mudouSemana ? '' : `editar|${t.id}`);
    avisar(mudouSemana ? `Tarefa salva e passada para ${paraSemana(semana)}.` : 'Tarefa salva.');
  });
}

/* Objetivos-alvo e geração do plano --------------------------------------- */

/** Texto da data-limite de um objetivo, para as listas de escolha. */
function textoLimite(o, a) {
  const lim = limiteDoPlano(o, a);
  if (!lim) return '<span class="etiqueta confirmar">sem data-limite</span>';
  const dias = diasAte(lim.data);
  return `<span class="etiqueta ${classeAlerta(dias)}">${esc(maiuscula(lim.origem))}: ${esc(formatarData(lim.data))} · ${esc(textoContagem(dias))}</span>`;
}

/**
 * (Re)gera as tarefas automáticas de TODOS os alvos de uma vez, para as
 * semanas ficarem equilibradas entre eles (o prazo mais próximo escolhe
 * primeiro). Mantém as tarefas que você criou, ajustou ou concluiu.
 * Devolve { novas, semData } — semData: alvos sem data-limite de hoje em diante.
 */
async function gerarPlanos() {
  const textoHoje = paraTexto(hoje());
  const ids = new Set(config.alvos.map((a) => a.id));
  const remover = tarefas.filter((t) => ids.has(t.objetivoId) && t.origem === 'auto' && !t.feito && !t.ajustada);
  const ficam = tarefas.filter((t) => !remover.includes(t));
  const chaves = new Set(ficam.map((t) => t.chave).filter(Boolean));
  const porObjetivo = capacidade() / Math.max(1, config.alvos.length);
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
  const novas = encaixar(propostas, ficam, capacidade());
  await excluirVarios('tarefas', remover.map((t) => t.id));
  await salvarVarios('tarefas', novas);
  tarefas = [...ficam, ...novas];
  return { novas: novas.length, semData };
}

function escolherAlvos() {
  const d = abrirDialogo(`
    <form method="dialog" novalidate>
      <div class="dialogo-corpo">
        <h2>Objetivos-alvo</h2>
        <p class="mudo pequeno" style="margin:6px 0 12px">Escolha para quais objetivos o app monta tarefas semanais.
          O plano vai desta semana até a data-limite de cada um. Ao salvar, as tarefas automáticas ainda não feitas
          são refeitas para equilibrar as semanas; as que você criou, mexeu ou concluiu ficam.</p>
        <fieldset class="pl-escolha">
          <legend class="oculto-visual">Objetivos</legend>
          ${objetivos.map((o) => `
            <label class="pl-opcao g-${grupoDe(o)}">
              <input type="checkbox" name="alvo" value="${esc(o.id)}" ${alvoDe(o.id) ? 'checked' : ''}>
              <span class="pl-opcao-texto">
                <strong>${esc(nomeCurto(o))}</strong>
                <span class="etiquetas"><span class="etiqueta tipo-${o.tipo}">${esc(TIPOS_CURTOS[o.tipo])}</span>${textoLimite(o, alvoDe(o.id))}</span>
              </span>
            </label>`).join('')}
        </fieldset>
        <label class="campo pl-horas"><span>Horas por semana para o plano</span>
          <input type="number" name="horas" min="1" max="80" step="0.5" inputmode="decimal" value="${esc(config.horasSemana)}">
          <small>O app evita passar disso em cada semana (vale para os próximos planos e redistribuições).</small></label>
      </div>
      <div class="dialogo-rodape">
        <div class="botoes">
          <button type="button" class="botao" id="cancelar">Cancelar</button>
          <button type="submit" class="botao primario">Salvar e gerar</button>
        </div>
      </div>
    </form>`);
  const form = d.querySelector('form');
  d.querySelector('#cancelar').addEventListener('click', () => d.close());
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(form);
    const escolhidos = f.getAll('alvo').map(String);
    const horas = Number(String(f.get('horas')).replace(',', '.'));
    if (!(horas > 0 && horas <= 80)) { avisar('Informe as horas por semana (de 1 a 80).'); form.elements.horas.focus(); return; }

    const saem = config.alvos.filter((a) => !escolhidos.includes(a.id));
    // Lembretes de contatos e planos de provas de idioma ficam (dependem de outras telas, não do plano).
    const apagar = tarefas.filter((t) => !t.feito && !ORIGENS_PROPRIAS.includes(t.origem) && saem.some((a) => a.id === t.objetivoId));
    if (apagar.length) {
      const ok = await confirmar({
        titulo: 'Tirar do planejador?',
        texto: `${plural(saem.length, 'objetivo sai', 'objetivos saem')} do planejador e ${plural(apagar.length, 'tarefa não feita será apagada', 'tarefas não feitas serão apagadas')}. As já feitas continuam guardadas.`,
        botao: 'Tirar', perigo: true,
      });
      if (!ok) return;
    }
    d.close();

    const novos = escolhidos.filter((id) => !alvoDe(id));
    config.horasSemana = horas;
    config.alvos = [
      ...config.alvos.filter((a) => escolhidos.includes(a.id)),
      ...novos.map((id) => ({ id, limite: '', categorias: categoriasDoTipo(porId.get(id).tipo).map((c) => c.chave), geradoAte: '' })),
    ];
    try {
      await excluirVarios('tarefas', apagar.map((t) => t.id));
      tarefas = tarefas.filter((t) => !apagar.includes(t));
      const { novas: geradas, semData } = await gerarPlanos();
      await gravarConfig('planejador', config);
      desenharTela();
      avisar(`Plano gerado: ${plural(geradas, 'tarefa', 'tarefas')}.${semData.length ? ` Sem data-limite futura: ${semData.join(', ')} — escolha uma em “Ajustar plano”.` : ''}`, semData.length ? 6000 : 3000);
    } catch (erro) {
      avisar('Não foi possível salvar: ' + erro.message, 5000);
    }
  });
}

function ajustarPlano(id) {
  const alvo = alvoDe(id);
  const o = porId.get(id);
  if (!alvo || !o) return;
  const cad = limiteDoCadastro(o);
  const valor = alvo.limite || cad?.data || '';
  const checklistVazio = !(o.checklist || []).length;
  const d = abrirDialogo(`
    <form method="dialog" novalidate>
      <div class="dialogo-corpo">
        <h2>Plano: ${esc(nomeCurto(o))}</h2>
        <p class="mudo pequeno" style="margin-top:4px">${esc(TIPOS[o.tipo])}</p>
        <div class="form-grade" style="margin-top:14px">
          <label class="campo largo"><span>Data-limite do plano</span>
            <input type="date" name="limite" value="${esc(valor)}" min="${paraTexto(hoje())}">
            <small>${cad ? `No cadastro: ${esc(cad.origem.toLowerCase())}, ${esc(formatarData(cad.data))}. Deixe essa data para o plano acompanhar o cadastro.`
              : 'O objetivo não tem prazo no cadastro: escolha até quando o plano vai.'}</small></label>
        </div>
        <fieldset class="pl-escolha pl-categorias">
          <legend>O que entra no plano</legend>
          ${categoriasDoTipo(o.tipo).map((c) => `
            <label class="pl-opcao">
              <input type="checkbox" name="cat" value="${c.chave}" ${(alvo.categorias || []).includes(c.chave) ? 'checked' : ''}>
              <span class="pl-opcao-texto"><strong>${esc(c.titulo)}</strong><span class="mudo pequeno">${esc(c.dica)}</span></span>
            </label>`).join('')}
        </fieldset>
        ${checklistVazio ? `<p class="pequeno pl-alerta" style="margin-top:12px">O checklist deste objetivo está vazio. Preencha-o em
          <a href="#/checklist/${encodeURIComponent(o.id)}">Checklist</a> para o plano incluir ${o.tipo === 'concurso' ? 'os assuntos de cada matéria e as etapas' : o.tipo === 'livre' ? 'as etapas' : 'documentos, cartas e proficiência'}.</p>` : ''}
        <p class="mudo pequeno" style="margin-top:12px">“Gerar de novo” refaz as tarefas automáticas ainda não feitas
          de todos os objetivos-alvo, para equilibrar as semanas. As que você criou, editou, moveu ou concluiu são mantidas.</p>
      </div>
      <div class="dialogo-rodape">
        <button type="button" class="botao perigo" id="tirar">Tirar do planejador</button>
        <div class="botoes">
          <button type="button" class="botao" id="cancelar">Cancelar</button>
          <button type="submit" class="botao primario">Gerar de novo</button>
        </div>
      </div>
    </form>`);
  d.classList.add('pequeno');
  const form = d.querySelector('form');
  d.querySelector('#cancelar').addEventListener('click', () => d.close());
  // O link para o Checklist fecha o diálogo antes de trocar de tela.
  d.querySelector('a[href^="#/checklist"]')?.addEventListener('click', () => d.close());

  d.querySelector('#tirar').addEventListener('click', async () => {
    const apagar = tarefas.filter((t) => t.objetivoId === id && !t.feito && !ORIGENS_PROPRIAS.includes(t.origem));
    const ok = await confirmar({
      titulo: 'Tirar do planejador?',
      texto: `${nomeCurto(o)} deixa de ser objetivo-alvo${apagar.length ? ` e ${plural(apagar.length, 'tarefa não feita será apagada', 'tarefas não feitas serão apagadas')}` : ''}. O objetivo continua cadastrado.`,
      botao: 'Tirar', perigo: true,
    });
    if (!ok) return;
    await excluirVarios('tarefas', apagar.map((t) => t.id));
    tarefas = tarefas.filter((t) => !apagar.includes(t));
    config.alvos = config.alvos.filter((a) => a.id !== id);
    await gravarConfig('planejador', config);
    d.close();
    desenharTela();
    avisar('Objetivo tirado do planejador.');
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(form);
    const limite = String(f.get('limite') || '');
    const categorias = f.getAll('cat').map(String);
    if (!lerData(limite)) { avisar('Escolha a data-limite do plano.'); form.elements.limite.focus(); return; }
    if (limite < paraTexto(hoje())) { avisar('Essa data já passou. Escolha hoje ou uma data futura.'); form.elements.limite.focus(); return; }
    if (!categorias.length) { avisar('Marque pelo menos uma parte para entrar no plano.'); return; }
    alvo.limite = cad && cad.data === limite ? '' : limite;
    alvo.categorias = categorias;
    d.close();
    try {
      const { novas } = await gerarPlanos();
      await gravarConfig('planejador', config);
      desenharTela(`ajustar|${id}`);
      avisar(`Plano gerado de novo: ${plural(novas, 'tarefa automática', 'tarefas automáticas')}.`);
    } catch (erro) {
      avisar('Não foi possível gerar: ' + erro.message, 5000);
    }
  });
}
