/*
 * telas/calendario.js — Calendário de editais e prazos (etapa B).
 *
 * Mostra as datas cadastradas em cada objetivo — prazo principal (inscrição
 * ou data-alvo), data da prova, "outras datas" e os dias de revisar questões
 * erradas — de três jeitos:
 *   1. Contagem regressiva: a próxima data de cada grupo.
 *   2. Mês: grade mensal + lista das datas do mês (ou do dia tocado).
 *   3. Lista: uma coluna por grupo, com as próximas datas, os objetivos
 *      ainda sem prazo e as datas já passadas.
 *
 * Grupos (ver GRUPOS em modelo.js): mestrado no ciclo brasileiro, mestrado no
 * ciclo estrangeiro, concursos públicos e temas livres. Só aparecem os grupos
 * que têm algum objetivo cadastrado.
 *
 * O calendário só LÊ os objetivos. Para mudar uma data, toque nela:
 * abre o formulário do objetivo e, ao fechar, volta para cá.
 */
import { listar } from '../db.js';
import { esc, classeAlerta, ICONES } from '../ui.js';
import {
  hoje, lerData, paraTexto, somarDias, inicioDaSemana, diasAte, formatarData,
  nomeMes, textoContagem, MESES_CURTOS, DIAS_SEMANA_CURTOS,
} from '../datas.js';
import { GRUPOS, GRUPOS_CURTOS, grupoDe, nomeCurto, siglaInstituicao, datasDosObjetivos, normalizar } from '../modelo.js';

// Escolhas da tela, guardadas enquanto o app está aberto.
const estado = {
  visao: 'mes',   // 'mes' | 'lista'
  grupo: '',      // '' (todos) ou uma chave de GRUPOS
  ano: null,      // mês mostrado na grade
  mes: null,
  dia: '',        // dia tocado na grade ('AAAA-MM-DD'), ou '' para o mês todo
};

let raiz = null;
let objetivos = [];

export async function desenhar(el) {
  raiz = el;
  objetivos = (await listar('objetivos')).map(normalizar);
  if (estado.ano === null) irPara(hoje());
  const presentes = gruposPresentes();
  if (estado.grupo && !presentes.includes(estado.grupo)) estado.grupo = '';

  el.innerHTML = `
    <header class="cabecalho">
      <div>
        <h1>Calendário</h1>
        <p class="mudo">Prazos, provas e revisões, com contagem regressiva.</p>
      </div>
    </header>
    <div class="cal-controles">
      <label class="campo"><span class="oculto-visual">Mostrar</span>
        <select id="f-grupo">
          <option value="">Todos os objetivos</option>
          ${presentes.map((g) => `<option value="${g}" ${estado.grupo === g ? 'selected' : ''}>${esc(GRUPOS[g])}</option>`).join('')}
        </select></label>
      <div class="alternador" role="group" aria-label="Forma de ver">
        ${[['mes', 'Mês'], ['lista', 'Lista']].map(([v, r]) => `
          <button type="button" class="botao" data-visao="${v}" aria-pressed="${estado.visao === v}">${r}</button>`).join('')}
      </div>
    </div>
    <section class="contagens" id="contagens" aria-label="Contagem regressiva"></section>
    <div id="visao"></div>`;

  el.querySelector('#f-grupo').addEventListener('change', (e) => { estado.grupo = e.target.value; atualizar(); });
  el.querySelectorAll('[data-visao]').forEach((b) => b.addEventListener('click', () => mudarVisao(b.dataset.visao)));

  atualizar();
}

function mudarVisao(visao) {
  estado.visao = visao;
  raiz.querySelectorAll('[data-visao]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.visao === visao)));
  atualizar();
}

/** Muda o mês mostrado na grade. */
function irPara(data, dia = '') {
  estado.ano = data.getFullYear();
  estado.mes = data.getMonth();
  estado.dia = dia;
}

/** Grupos que têm pelo menos um objetivo, na ordem de GRUPOS. */
function gruposPresentes() {
  const tem = new Set(objetivos.map(grupoDe));
  return Object.keys(GRUPOS).filter((g) => tem.has(g));
}

/** Grupos visíveis conforme o filtro. */
function gruposVisiveis() {
  return estado.grupo ? [estado.grupo] : gruposPresentes();
}

function atualizar() {
  const grupos = gruposVisiveis();
  const datas = datasDosObjetivos(objetivos).filter((d) => grupos.includes(grupoDe(d.objetivo)));
  desenharContagens(datas);
  const alvo = raiz.querySelector('#visao');
  if (estado.visao === 'lista') desenharLista(alvo, datas);
  else desenharMes(alvo, datas);
}

/* ------------------------------------------------------------------------
 * Pequenas peças
 * ---------------------------------------------------------------------- */

const maiuscula = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

/** "quarta-feira, 29 de dezembro" */
function diaPorExtenso(texto, comAno = false) {
  return lerData(texto).toLocaleDateString('pt-BR', {
    weekday: 'long', day: 'numeric', month: 'long', ...(comAno ? { year: 'numeric' } : {}),
  });
}

/** Endereço que abre o objetivo e volta para o Calendário ao fechar. */
function linkObjetivo(o) {
  return `#/objetivos/${encodeURIComponent(o.id)}/calendario`;
}

/** Texto curto de um objetivo, para caber num dia da grade. */
function rotuloCurto(o) {
  return siglaInstituicao(o) || o.nome;
}

/** Uma data numa lista: bloco com o dia + descrição + etiquetas. Abre o objetivo ao tocar. */
function linhaData(d, { mostrarGrupo = true } = {}) {
  const data = lerData(d.data);
  const dias = diasAte(d.data);
  const o = d.objetivo;
  return `
    <a class="cal-linha g-${grupoDe(o)} ${dias < 0 ? 'passou' : ''}" href="${linkObjetivo(o)}"
       aria-label="${esc(`${d.titulo}: ${nomeCurto(o)}, ${formatarData(d.data)}, ${textoContagem(dias)}`)}">
      <div class="cal-data" aria-hidden="true">
        <strong>${data.getDate()}</strong>
        <span>${MESES_CURTOS[data.getMonth()]}</span>
      </div>
      <div class="cal-info">
        <div class="cal-titulo">${esc(d.titulo)}</div>
        <div class="mudo pequeno">${esc(nomeCurto(o))}</div>
        <div class="etiquetas">
          <span class="etiqueta ${classeAlerta(dias)}">${esc(textoContagem(dias))}</span>
          ${mostrarGrupo ? `<span class="etiqueta">${esc(GRUPOS[grupoDe(o)])}</span>` : ''}
          ${o.cicloAlvo ? `<span class="etiqueta">${esc(o.cicloAlvo)}</span>` : ''}
          ${o.aConfirmar && !d.revisao ? '<span class="etiqueta confirmar">a confirmar</span>' : ''}
        </div>
      </div>
    </a>`;
}

/* ------------------------------------------------------------------------
 * 1. Contagem regressiva por grupo
 * ---------------------------------------------------------------------- */

function desenharContagens(datas) {
  const area = raiz.querySelector('#contagens');
  const grupos = gruposVisiveis();
  area.hidden = grupos.length === 0;
  area.innerHTML = grupos.map((g) => cartaoContagem(g, datas)).join('');
  area.querySelectorAll('[data-ver]').forEach((b) => b.addEventListener('click', () => {
    irPara(lerData(b.dataset.ver), b.dataset.ver);
    mudarVisao('mes');
    raiz.querySelector('#visao').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
}

function numeroContagem(dias) {
  if (dias === 0) return '<span class="contagem-palavra">Hoje</span>';
  if (dias === 1) return '<span class="contagem-palavra">Amanhã</span>';
  return `<span class="contagem-numero">${dias}</span><span class="contagem-unidade">dias</span>`;
}

/** "sáb., 12 de dez." */
function dataCurta(texto) {
  return lerData(texto).toLocaleDateString('pt-BR', { weekday: 'short', day: 'numeric', month: 'short' });
}

function cartaoContagem(grupo, datas) {
  const doGrupo = objetivos.filter((o) => grupoDe(o) === grupo);
  const futuras = datas.filter((d) => grupoDe(d.objetivo) === grupo && !d.revisao && diasAte(d.data) >= 0);
  // A data em destaque é o próximo prazo principal; sem ele, a próxima data qualquer (ex.: prova).
  const destaque = futuras.find((d) => d.principal) || futuras[0];
  const antes = destaque && futuras.find((d) => d !== destaque && d.data <= destaque.data);
  const semPrazo = doGrupo.filter((o) => !lerData(o.prazo)).length;

  let corpo;
  if (destaque) {
    const dias = diasAte(destaque.data);
    corpo = `
      <div class="contagem-corpo">
        <p class="contagem-valor ${classeAlerta(dias)}">${numeroContagem(dias)}</p>
        <div class="contagem-texto">
          <a href="${linkObjetivo(destaque.objetivo)}" title="${esc(nomeCurto(destaque.objetivo))}"><strong>${esc(nomeCurto(destaque.objetivo))}</strong></a>
          <p class="mudo pequeno">${esc(destaque.titulo)} · ${esc(dataCurta(destaque.data))}</p>
        </div>
      </div>`;
  } else {
    corpo = '<p class="contagem-vazia mudo pequeno">Nenhuma data futura cadastrada.</p>';
  }

  const antesTexto = antes
    ? `<p class="pequeno contagem-antes">Antes: ${esc(antes.titulo)} — ${esc(rotuloCurto(antes.objetivo))},
         <span class="mudo">${esc(textoContagem(diasAte(antes.data)))}</span></p>`
    : '';

  return `
    <article class="cartao contagem-cartao g-${grupo}" aria-label="${esc(GRUPOS[grupo])}: próxima data">
      <div class="contagem-topo">
        <h2 class="contagem-titulo">${esc(GRUPOS_CURTOS[grupo])}</h2>
        ${destaque ? `<button type="button" class="botao fantasma contagem-ver" data-ver="${destaque.data}">Ver no mês</button>` : ''}
      </div>
      ${corpo}
      ${antesTexto}
      ${semPrazo ? `<p class="mudo pequeno">${semPrazo} de ${plural(doGrupo.length, 'objetivo', 'objetivos')} sem prazo definido</p>` : ''}
    </article>`;
}

/* ------------------------------------------------------------------------
 * 2. Visão por mês
 * ---------------------------------------------------------------------- */

function desenharMes(alvo, datas) {
  const { ano, mes } = estado;
  const primeiro = new Date(ano, mes, 1);
  const ultimo = new Date(ano, mes + 1, 0);
  const inicio = inicioDaSemana(primeiro);
  const fim = somarDias(inicioDaSemana(ultimo), 6);
  const textoHoje = paraTexto(hoje());

  // Agrupa as datas por dia.
  const porDia = new Map();
  for (const d of datas) {
    if (!porDia.has(d.data)) porDia.set(d.data, []);
    porDia.get(d.data).push(d);
  }

  let celulas = '';
  for (let dia = inicio; dia <= fim; dia = somarDias(dia, 1)) {
    const texto = paraTexto(dia);
    const doDia = porDia.get(texto) || [];
    const classes = [
      'cal-dia',
      dia.getMonth() !== mes ? 'fora' : '',
      texto === textoHoje ? 'hoje' : '',
      texto === estado.dia ? 'selecionado' : '',
    ].join(' ');
    const rotulo = `${diaPorExtenso(texto)}${doDia.length ? `, ${plural(doDia.length, 'data', 'datas')}` : ''}`;
    celulas += `
      <button type="button" class="${classes}" data-dia="${texto}" aria-label="${esc(rotulo)}"
        aria-pressed="${texto === estado.dia}">
        <span class="cal-num">${dia.getDate()}</span>
        <span class="cal-itens" aria-hidden="true">
          ${doDia.map((d) => `<span class="cal-chip g-${grupoDe(d.objetivo)} ${d.principal ? 'principal' : ''} ${d.revisao ? 'revisao' : ''} ${texto < textoHoje ? 'passou' : ''}"
            title="${esc(`${d.titulo} — ${nomeCurto(d.objetivo)}`)}">${esc(d.revisao ? 'Revisão' : rotuloCurto(d.objetivo))}</span>`).join('')}
        </span>
      </button>`;
  }

  // Lista ao lado/abaixo: o dia tocado ou o mês inteiro.
  const doMes = datas.filter((d) => d.data.startsWith(`${ano}-${String(mes + 1).padStart(2, '0')}`));
  const listadas = estado.dia ? (porDia.get(estado.dia) || []) : doMes;
  const tituloLista = estado.dia ? maiuscula(diaPorExtenso(estado.dia)) : `Datas de ${nomeMes(ano, mes)}`;

  alvo.innerHTML = `
    <div class="cal-layout">
      <section class="cartao cal-mes" aria-label="Mês">
        <div class="cal-mes-topo">
          <h2>${esc(maiuscula(nomeMes(ano, mes)))}</h2>
          <div class="botoes">
            <button type="button" class="botao icone" id="mes-anterior" aria-label="Mês anterior">${ICONES.anterior}</button>
            <button type="button" class="botao" id="mes-hoje">Hoje</button>
            <button type="button" class="botao icone" id="mes-proximo" aria-label="Próximo mês">${ICONES.proximo}</button>
          </div>
        </div>
        <div class="cal-grade" role="group" aria-label="Dias de ${esc(nomeMes(ano, mes))}">
          ${DIAS_SEMANA_CURTOS.map((s) => `<div class="cal-semana" aria-hidden="true">${s}</div>`).join('')}
          ${celulas}
        </div>
        <p class="legenda pequeno mudo">
          ${gruposVisiveis().map((g) => `<span><i class="ponto g-${g}"></i>${esc(GRUPOS[g])}</span>`).join('')}
          <span>Toque num dia para ver só as datas dele.</span>
        </p>
      </section>

      <section class="cartao cal-agenda" aria-live="polite">
        <div class="cal-agenda-topo">
          <h2>${esc(tituloLista)}</h2>
          ${estado.dia ? '<button type="button" class="botao fantasma" id="mes-todo">Ver o mês todo</button>' : ''}
        </div>
        ${listadas.length
          ? `<div class="cal-lista">${listadas.map((d) => linhaData(d)).join('')}</div>`
          : `<p class="mudo pequeno cal-nada">${estado.dia ? 'Nenhuma data neste dia.' : 'Nenhuma data neste mês.'}</p>`}
        ${datas.length === 0 ? dicaSemDatas() : ''}
      </section>
    </div>`;

  const mudarMes = (delta) => { irPara(new Date(ano, mes + delta, 1)); atualizar(); };
  alvo.querySelector('#mes-anterior').addEventListener('click', () => mudarMes(-1));
  alvo.querySelector('#mes-proximo').addEventListener('click', () => mudarMes(1));
  alvo.querySelector('#mes-hoje').addEventListener('click', () => { irPara(hoje()); atualizar(); });
  alvo.querySelector('#mes-todo')?.addEventListener('click', () => { estado.dia = ''; atualizar(); });
  alvo.querySelectorAll('[data-dia]').forEach((b) => b.addEventListener('click', () => {
    const texto = b.dataset.dia;
    if (texto === estado.dia) estado.dia = '';
    else irPara(lerData(texto), texto); // um dia de outro mês também troca o mês
    atualizar();
  }));
}

function dicaSemDatas() {
  return `<p class="pequeno cal-dica">${objetivos.length ? 'Ainda não há datas cadastradas.' : 'Nenhum objetivo cadastrado ainda.'}
    Em <a href="#/objetivos">Objetivos</a>, ${objetivos.length ? 'abra um objetivo e preencha o prazo ou “Outras datas”' : 'cadastre o primeiro e preencha o prazo'}.</p>`;
}

/* ------------------------------------------------------------------------
 * 3. Lista por grupo
 * ---------------------------------------------------------------------- */

function desenharLista(alvo, datas) {
  const grupos = gruposVisiveis();
  alvo.innerHTML = grupos.length
    ? `<div class="cal-colunas">${grupos.map((g) => colunaGrupo(g, datas)).join('')}</div>`
    : `<div class="vazio">${dicaSemDatas()}</div>`;
}

function colunaGrupo(grupo, datas) {
  const doGrupo = objetivos.filter((o) => grupoDe(o) === grupo);
  const minhas = datas.filter((d) => grupoDe(d.objetivo) === grupo);
  const futuras = minhas.filter((d) => diasAte(d.data) >= 0);
  const passadas = minhas.filter((d) => diasAte(d.data) < 0).reverse(); // mais recentes primeiro
  const semPrazo = doGrupo
    .filter((o) => !lerData(o.prazo))
    .sort((a, b) => (a.instituicao || a.nome).localeCompare(b.instituicao || b.nome, 'pt-BR'));

  // Próximas datas agrupadas por mês.
  const meses = new Map();
  for (const d of futuras) {
    const chave = d.data.slice(0, 7);
    if (!meses.has(chave)) meses.set(chave, []);
    meses.get(chave).push(d);
  }
  const blocosFuturos = [...meses].map(([chave, itens]) => {
    const [a, m] = chave.split('-').map(Number);
    return `<h3 class="cal-mes-titulo">${esc(maiuscula(nomeMes(a, m - 1)))}</h3>
      <div class="cal-lista">${itens.map((d) => linhaData(d, { mostrarGrupo: false })).join('')}</div>`;
  }).join('');

  return `
    <section class="cartao cal-ciclo g-${grupo}">
      <header class="cal-ciclo-topo">
        <h2>${esc(GRUPOS[grupo])}</h2>
        <span class="mudo pequeno">${plural(doGrupo.length, 'objetivo', 'objetivos')}</span>
      </header>

      ${blocosFuturos || '<p class="mudo pequeno cal-nada">Nenhuma data futura cadastrada.</p>'}

      ${semPrazo.length ? `
        <h3 class="cal-mes-titulo">Sem prazo definido (${semPrazo.length})</h3>
        <ul class="cal-sem-prazo">
          ${semPrazo.map((o) => `
            <li><a href="${linkObjetivo(o)}">
              <strong>${esc(nomeCurto(o))}</strong>
              <span class="mudo pequeno">${esc(o.prazoEstimado || 'Previsão não informada')}${o.cicloAlvo ? ` · ${esc(o.cicloAlvo)}` : ''}</span>
            </a></li>`).join('')}
        </ul>` : ''}

      ${passadas.length ? `
        <details class="cal-passadas">
          <summary>Datas que já passaram (${passadas.length})</summary>
          <div class="cal-lista">${passadas.map((d) => linhaData(d, { mostrarGrupo: false })).join('')}</div>
        </details>` : ''}
    </section>`;
}
