/*
 * telas/leituras.js — Leituras e fichamentos (etapa F).
 *
 *   #/leituras[/lista][/<id>]  → LISTA: busca por autor, palavra-chave e tema;
 *                                 filtros de status, prioridade e objetivo
 *   #/leituras/semana[/<id>]   → SEMANA: tarefas e prazos da semana, com o
 *                                 fichamento aberto ao lado (feita para o
 *                                 tablet deitado; ver telas/ficha.js)
 *
 * Nas duas vistas, a tela é dividida em duas partes:
 *   à esquerda, a lista (ou a semana); à direita, o fichamento da leitura
 *   escolhida, editável ali mesmo. No tablet em pé e no celular, o
 *   fichamento abre como um painel que sobe sobre a tela.
 *
 * Concursos: com um concurso escolhido no filtro, a lista é agrupada por
 * matéria e as leituras novas usam o modelo "resumo por matéria".
 * As regras ficam em ../leituras.js.
 */
import { listar, salvar } from '../db.js';
import { esc, avisar, ICONES } from '../ui.js';
import { lerData, paraTexto, hoje, DIAS_SEMANA_CURTOS, MESES_CURTOS } from '../datas.js';
import { TIPOS_CURTOS, normalizar, nomeCurto, grupoDe, datasDosObjetivos } from '../modelo.js';
import { lerPerfil } from '../perfil.js';
import {
  semanaAtual, somarSemanas, semanasEntre, domingoDe, NOMES_CATEGORIA, formatarMinutos, refletirMarcacao,
} from '../planejador.js';
import {
  PRIORIDADES, STATUS_TODOS, CLASSE_STATUS, ORDEM_STATUS, CAMPOS_BUSCA, statusDoModelo,
  normalizarLeitura, combinaBusca, ordenarLeituras, fichaPreenchida,
} from '../leituras.js';
import { criarPainel, editarDados, etiquetaPrazo, subtitulo } from './ficha.js';

const VISTAS = { lista: 'Lista', semana: 'Semana' };
const LADO_A_LADO = '(orientation: landscape) and (min-width: 900px)';

// Escolhas da tela, guardadas enquanto o app está aberto.
const filtros = { busca: '', campo: 'tudo', status: '', prioridade: '', objetivo: '' };
const estado = { vista: 'lista', semana: null, ultimoId: '' };

let raiz = null;
let esquerda = null;
let painel = null;
let leituras = [];
let objetivos = [];
let porId = new Map();
let tarefas = [];
let perfil = { nome: '', tema: '' };
let ctx = null;

const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const cssValor = (v) => (window.CSS && CSS.escape ? CSS.escape(v) : String(v).replace(/["\\]/g, '\\$&'));
const acharLeitura = (id) => leituras.find((l) => l.id === id);

export async function desenhar(el) {
  raiz = el;
  const [, vistaBruta, idBruto] = location.hash.replace(/^#\/?/, '').split('/');
  // "#/leituras/<id>" (sem a vista) também abre a leitura, na última vista usada.
  let id = idBruto ? decodeURIComponent(idBruto) : '';
  if (vistaBruta && !VISTAS[vistaBruta]) id = decodeURIComponent(vistaBruta);
  else if (vistaBruta) estado.vista = vistaBruta;
  if (!estado.semana) estado.semana = semanaAtual();

  objetivos = (await listar('objetivos')).map(normalizar).sort((a, b) => nomeCurto(a).localeCompare(nomeCurto(b), 'pt-BR'));
  porId = new Map(objetivos.map((o) => [o.id, o]));
  leituras = (await listar('leituras')).map(normalizarLeitura);
  tarefas = await listar('tarefas');
  perfil = await lerPerfil();
  if (filtros.objetivo && filtros.objetivo !== '-' && !porId.has(filtros.objetivo)) filtros.objetivo = '';

  ctx = {
    objetivos, porId, perfil, leituras, tarefas,
    semanaParaPlanejar: () => (estado.vista === 'semana' && estado.semana > semanaAtual() ? estado.semana : semanaAtual()),
    aoMudar,
    aoFechar: () => { estado.ultimoId = ''; marcarEscolhida(''); trocarEndereco(''); },
  };

  el.innerHTML = `
    <header class="cabecalho lf-cabecalho">
      <div>
        <h1>Leituras</h1>
        <p class="mudo">Lista de leituras, fichamentos e resumos por matéria.</p>
      </div>
      <div class="botoes">
        <nav class="alternador" aria-label="Vistas de Leituras">
          ${Object.entries(VISTAS).map(([v, nome]) => `
            <a class="botao" href="#/leituras/${v}" aria-pressed="${v === estado.vista}" ${v === estado.vista ? 'aria-current="page"' : ''}>${esc(nome)}</a>`).join('')}
        </nav>
        <button type="button" class="botao primario" data-acao="nova">${ICONES.mais} Nova leitura</button>
      </div>
    </header>
    <div class="lf-mesa lf-vista-${estado.vista}" id="lf">
      <div class="lf-esquerda" id="lf-esq"></div>
      <aside class="cartao lf-ficha" id="lf-ficha" aria-label="Fichamento" tabindex="-1"></aside>
    </div>
    <div class="lf-fundo" id="lf-fundo" aria-hidden="true"></div>`;

  esquerda = el.querySelector('#lf-esq');
  painel = criarPainel(el.querySelector('#lf-ficha'), el.querySelector('#lf-fundo'), ctx);
  el.querySelector('[data-acao="nova"]').addEventListener('click', novaLeitura);
  // Troca de vista leva junto a leitura aberta.
  el.querySelector('.alternador').addEventListener('click', (e) => {
    const a = e.target.closest('a');
    const aberta = painel.atual();
    if (a && aberta) a.href = `${a.getAttribute('href').split('/').slice(0, 3).join('/')}/${encodeURIComponent(aberta.id)}`;
  });
  ligarEventos(esquerda);
  desenharEsquerda();

  // Leitura a abrir: a do endereço; senão (deitado), a última aberta ou, na semana, a que está em andamento.
  let abrir = id ? acharLeitura(id) : null;
  if (id && !abrir) { avisar('Essa leitura não existe mais.'); trocarEndereco(''); }
  if (!abrir && window.matchMedia(LADO_A_LADO).matches) {
    abrir = acharLeitura(estado.ultimoId)
      || (estado.vista === 'semana' ? leiturasDaSemana()[0] : null);
  }
  if (abrir) escolher(abrir, { foco: Boolean(id) });
}

/* ------------------------------------------------------------------------
 * Ligação com o painel
 * ---------------------------------------------------------------------- */

function trocarEndereco(id) {
  history.replaceState(null, '', `#/leituras/${estado.vista}${id ? `/${encodeURIComponent(id)}` : ''}`);
}

function marcarEscolhida(id) {
  esquerda.querySelectorAll('[data-abrir]').forEach((b) => {
    if (b.dataset.abrir === id) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
  });
}

function escolher(l, { foco = true } = {}) {
  estado.ultimoId = l.id;
  painel.abrir(l, { foco });
  marcarEscolhida(l.id);
  trocarEndereco(l.id);
}

/** Chamado pelo painel e pelo diálogo quando uma leitura muda. */
function aoMudar(l, oQue) {
  const i = leituras.findIndex((x) => x.id === l.id);
  if (oQue === 'excluida') {
    if (i >= 0) leituras.splice(i, 1);
    estado.ultimoId = '';
    trocarEndereco('');
  } else if (i >= 0) {
    leituras[i] = normalizarLeitura(l);
  } else {
    leituras.push(normalizarLeitura(l));
  }
  // Enquanto você escreve, a lista fica parada (só os dados mudam).
  if (oQue === 'texto') return;
  desenharEsquerda();
  const aberta = painel.atual();
  marcarEscolhida(aberta ? aberta.id : '');
  if (oQue === 'nova') escolher(acharLeitura(l.id));
}

async function novaLeitura() {
  // Com um objetivo no filtro, a leitura nova já vem ligada a ele.
  const padrao = {};
  if (filtros.objetivo && porId.has(filtros.objetivo)) padrao.objetivoId = filtros.objetivo;
  else if (perfil.tema) padrao.tema = perfil.tema;
  await editarDados(null, ctx, padrao);
}

/* ------------------------------------------------------------------------
 * Pequenas peças
 * ---------------------------------------------------------------------- */

/** Uma leitura na lista (botão que abre o fichamento). */
function itemLeitura(l, { mostrarStatus = false } = {}) {
  const o = porId.get(l.objetivoId);
  const nCit = l.ficha.citacoes.filter((c) => c.texto).length;
  return `
    <button type="button" class="lf-item ${o ? `g-${grupoDe(o)}` : ''} ${l.status === 'lida' ? 'lida' : ''}" data-abrir="${esc(l.id)}"
      data-foco="abrir|${esc(l.id)}">
      <span class="lf-item-titulo">${esc(l.titulo || 'Leitura sem título')}</span>
      ${subtitulo(l) ? `<span class="mudo pequeno">${esc(subtitulo(l))}</span>` : ''}
      <span class="etiquetas">
        ${mostrarStatus ? `<span class="etiqueta ${CLASSE_STATUS[l.status]}">${esc(statusDoModelo(l.modelo)[l.status])}</span>` : ''}
        ${l.prioridade === 'alta' && l.status !== 'lida' ? '<span class="etiqueta alerta">prioridade alta</span>' : ''}
        ${etiquetaPrazo(l)}
        ${o ? `<span class="etiqueta tipo-${o.tipo} lf-etq-obj" title="${esc(nomeCurto(o))}">${esc(nomeCurto(o))}</span>`
          : l.tema ? `<span class="etiqueta lf-etq-obj" title="Tema">${esc(l.tema)}</span>` : ''}
        ${fichaPreenchida(l) ? `<span class="etiqueta ok">${l.modelo === 'resumo' ? 'resumo' : 'fichamento'}${nCit ? ` · ${nCit} ${l.modelo === 'resumo' ? (nCit === 1 ? 'ponto' : 'pontos') : (nCit === 1 ? 'citação' : 'citações')}` : ''}</span>` : ''}
      </span>
    </button>`;
}

function desenharEsquerda(foco = '') {
  esquerda.innerHTML = estado.vista === 'semana' ? conteudoSemana() : conteudoLista();
  const aberta = painel?.atual();
  if (aberta) marcarEscolhida(aberta.id);
  if (foco) esquerda.querySelector(`[data-foco="${cssValor(foco)}"]`)?.focus({ preventScroll: true });
}

/* ------------------------------------------------------------------------
 * Vista LISTA
 * ---------------------------------------------------------------------- */

function comecar() {
  return `
    <section class="cartao pl-comecar">
      <h2>Suas leituras</h2>
      <ol class="pl-passos">
        <li><strong>Cadastre o que precisa ler</strong> — livro, artigo, capítulo, lei, aula — com a prioridade
          e o objetivo ou tema a que serve.</li>
        <li>Abra a leitura e escreva o <strong>fichamento</strong>: referência, argumento central, citações com página,
          conexão com o seu tema e anotações. Nos concursos, o modelo vira <strong>resumo por matéria</strong>.</li>
        <li>Na vista <strong>Semana</strong>, veja as tarefas e prazos da semana com o fichamento aberto ao lado —
          pensada para o tablet deitado.</li>
      </ol>
      <div class="botoes"><button type="button" class="botao primario" data-acao="nova">${ICONES.mais} Nova leitura</button></div>
    </section>`;
}

function conteudoLista() {
  if (!leituras.length) return comecar();
  const usados = objetivos.filter((o) => leituras.some((l) => l.objetivoId === o.id));
  const temaDe = (l) => (porId.get(l.objetivoId) ? nomeCurto(porId.get(l.objetivoId)) : '');
  const visiveis = leituras
    .filter((l) => combinaBusca(l, filtros.busca, filtros.campo, temaDe(l)))
    .filter((l) => !filtros.status || l.status === filtros.status)
    .filter((l) => !filtros.prioridade || l.prioridade === filtros.prioridade)
    .filter((l) => !filtros.objetivo || (filtros.objetivo === '-' ? !porId.has(l.objetivoId) : l.objetivoId === filtros.objetivo))
    .sort(ordenarLeituras);

  // Concurso escolhido no filtro: agrupa por matéria (resumos por matéria). Senão, por status.
  const concurso = porId.get(filtros.objetivo)?.tipo === 'concurso';
  let grupos;
  if (concurso) {
    const mapa = new Map();
    for (const l of visiveis) {
      const m = l.materia || 'Sem matéria';
      if (!mapa.has(m)) mapa.set(m, []);
      mapa.get(m).push(l);
    }
    grupos = [...mapa].sort(([a], [b]) => (a === 'Sem matéria') - (b === 'Sem matéria') || a.localeCompare(b, 'pt-BR'))
      .map(([nome, lista]) => ({ nome, lista, status: true }));
  } else {
    const nomes = { lendo: 'Lendo agora', aler: 'A ler', lida: 'Lidas' };
    grupos = ORDEM_STATUS.map((s) => ({ nome: nomes[s], lista: visiveis.filter((l) => l.status === s), status: false }))
      .filter((g) => g.lista.length);
  }

  const op = (obj, valor, todos) => `<option value="">${esc(todos)}</option>`
    + Object.entries(obj).map(([v, n]) => `<option value="${v}" ${valor === v ? 'selected' : ''}>${esc(n)}</option>`).join('');

  return `
    <div class="lf-filtros">
      <label class="campo lf-busca"><span class="oculto-visual">Buscar</span>
        <input type="search" data-filtro="busca" value="${esc(filtros.busca)}" placeholder="Buscar por autor, palavra-chave, tema…" enterkeyhint="search"></label>
      <label class="campo"><span class="oculto-visual">Buscar em</span>
        <select data-filtro="campo" data-foco="filtro|campo">${Object.entries(CAMPOS_BUSCA).map(([v, n]) => `<option value="${v}" ${filtros.campo === v ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
      <label class="campo"><span class="oculto-visual">Status</span>
        <select data-filtro="status" data-foco="filtro|status">${op(STATUS_TODOS, filtros.status, 'Status')}</select></label>
      <label class="campo"><span class="oculto-visual">Prioridade</span>
        <select data-filtro="prioridade" data-foco="filtro|prioridade">${op(PRIORIDADES, filtros.prioridade, 'Prioridade')}</select></label>
      ${usados.length ? `
      <label class="campo"><span class="oculto-visual">Objetivo</span>
        <select data-filtro="objetivo" data-foco="filtro|objetivo">
          <option value="">Objetivo</option>
          ${usados.map((o) => `<option value="${esc(o.id)}" ${filtros.objetivo === o.id ? 'selected' : ''}>${esc(nomeCurto(o))} (${esc(TIPOS_CURTOS[o.tipo])})</option>`).join('')}
          <option value="-" ${filtros.objetivo === '-' ? 'selected' : ''}>Sem objetivo (só tema)</option>
        </select></label>` : ''}
    </div>
    <p class="contagem mudo pequeno" id="lf-contagem">${visiveis.length} de ${plural(leituras.length, 'leitura', 'leituras')}${concurso ? ' · agrupadas por matéria' : ''}</p>
    <div class="lf-grupos" id="lf-resultado">
      ${grupos.length ? grupos.map((g) => `
        <section class="lf-grupo" aria-label="${esc(g.nome)}">
          <h2 class="pl-grupo-titulo">${esc(g.nome)} <span class="etiqueta">${g.lista.length}</span></h2>
          <div class="lf-lista">${g.lista.map((l) => itemLeitura(l, { mostrarStatus: g.status })).join('')}</div>
        </section>`).join('')
        : '<div class="vazio">Nenhuma leitura com essa busca e esses filtros.</div>'}
    </div>`;
}

/* ------------------------------------------------------------------------
 * Vista SEMANA
 * ---------------------------------------------------------------------- */

function rotuloSemana(sem) {
  const ini = lerData(sem);
  const fim = lerData(domingoDe(sem));
  if (ini.getMonth() === fim.getMonth()) return `${ini.getDate()}–${fim.getDate()} ${MESES_CURTOS[fim.getMonth()]} ${fim.getFullYear()}`;
  return `${ini.getDate()} ${MESES_CURTOS[ini.getMonth()]} – ${fim.getDate()} ${MESES_CURTOS[fim.getMonth()]} ${fim.getFullYear()}`;
}

function tituloSemana(sem) {
  const d = semanasEntre(semanaAtual(), sem);
  if (d === 0) return 'Esta semana';
  if (d === 1) return 'Próxima semana';
  if (d === -1) return 'Semana passada';
  return `Semana de ${rotuloSemana(sem).replace(/ \d{4}$/, '')}`;
}

const dentro = (data, sem) => data >= sem && data <= domingoDe(sem);

/** Leituras desta semana: em andamento, com tarefa na semana ou com "ler até" na semana. */
function leiturasDaSemana() {
  const sem = estado.semana;
  const comTarefa = new Set(tarefas.filter((t) => t.semana === sem && t.leituraId).map((t) => t.leituraId));
  return leituras
    .filter((l) => (l.status === 'lendo' && sem >= semanaAtual()) || comTarefa.has(l.id) || (l.prazo && dentro(l.prazo, sem) && l.status !== 'lida'))
    .sort(ordenarLeituras);
}

function diaDaSemana(data) {
  const d = lerData(data);
  return { dia: d.getDate(), nome: DIAS_SEMANA_CURTOS[(d.getDay() + 6) % 7] };
}

function conteudoSemana() {
  const sem = estado.semana;
  const atual = semanaAtual();
  const textoHoje = paraTexto(hoje());

  // Prazos: datas dos objetivos (inscrições, provas, checklist, revisões) e "ler até" das leituras.
  const prazos = datasDosObjetivos(objetivos).filter((x) => dentro(x.data, sem))
    .map((x) => ({ data: x.data, titulo: x.titulo, sub: nomeCurto(x.objetivo), classe: `g-${grupoDe(x.objetivo)}`, principal: x.principal, leitura: null }));
  for (const l of leituras) {
    if (l.prazo && l.status !== 'lida' && dentro(l.prazo, sem)) {
      const o = porId.get(l.objetivoId);
      prazos.push({ data: l.prazo, titulo: `Ler até: ${l.titulo}`, sub: o ? nomeCurto(o) : l.tema, classe: o ? `g-${grupoDe(o)}` : '', leitura: l });
    }
  }
  prazos.sort((a, b) => a.data.localeCompare(b.data) || Number(b.principal) - Number(a.principal));

  const linhaPrazo = (p) => {
    const { dia, nome } = diaDaSemana(p.data);
    const passou = p.data < textoHoje;
    const corpo = `
      <span class="cal-data"><strong>${dia}</strong><span>${esc(nome)}</span></span>
      <span class="cal-info">
        <span class="cal-titulo">${esc(p.titulo)}</span>
        ${p.sub ? `<span class="mudo pequeno">${esc(p.sub)}</span>` : ''}
        ${p.data === textoHoje ? '<span class="etiquetas"><span class="etiqueta perigo">hoje</span></span>' : ''}
      </span>`;
    return p.leitura
      ? `<button type="button" class="cal-linha lf-prazo ${p.classe} ${passou ? 'passou' : ''}" data-abrir="${esc(p.leitura.id)}">${corpo}</button>`
      : `<div class="cal-linha ${p.classe} ${passou ? 'passou' : ''}">${corpo}</div>`;
  };

  // Tarefas do Planejador nesta semana, agrupadas por objetivo.
  const daSemana = tarefas.filter((t) => t.semana === sem)
    .sort((a, b) => Number(a.feito) - Number(b.feito) || (a.prazo || '9').localeCompare(b.prazo || '9') || a.titulo.localeCompare(b.titulo, 'pt-BR'));
  const grupos = new Map();
  for (const t of daSemana) {
    const id = porId.has(t.objetivoId) ? t.objetivoId : '';
    if (!grupos.has(id)) grupos.set(id, []);
    grupos.get(id).push(t);
  }
  const feitas = daSemana.filter((t) => t.feito).length;
  const minutos = daSemana.reduce((s, t) => s + (Number(t.minutos) || 0), 0);
  const blocos = [...grupos].sort(([a], [b]) => (a === '') - (b === '')).map(([id, lista]) => {
    const o = porId.get(id);
    return `
      <div class="pl-grupo ${o ? `g-${grupoDe(o)}` : ''}">
        <h3 class="pl-grupo-titulo"><i class="ponto" aria-hidden="true"></i>${esc(o ? nomeCurto(o) : 'Sem objetivo')}</h3>
        <ul class="ck-itens pl-itens">${lista.map(linhaTarefa).join('')}</ul>
      </div>`;
  }).join('');

  const daLeitura = leiturasDaSemana();
  const outras = leituras.filter((l) => !daLeitura.includes(l)).sort(ordenarLeituras);

  return `
    <section class="cartao lf-sem-topo" aria-label="Semana escolhida">
      <div class="pl-semana-topo">
        <div>
          <h2>${esc(tituloSemana(sem))}</h2>
          <p class="mudo pequeno">${esc(rotuloSemana(sem))}${sem < atual ? ' · já passou' : ''}</p>
        </div>
        <div class="botoes lf-sem-botoes">
          <button type="button" class="botao icone" data-semana-delta="-1" data-foco="semana|-1" aria-label="Semana anterior">${ICONES.anterior}</button>
          <button type="button" class="botao" data-semana-ir="${atual}" ${sem === atual ? 'aria-pressed="true"' : ''}>Hoje</button>
          <button type="button" class="botao icone" data-semana-delta="1" data-foco="semana|1" aria-label="Próxima semana">${ICONES.proximo}</button>
        </div>
      </div>
    </section>

    <section class="cartao lf-bloco" aria-labelledby="lf-h-leituras">
      <div class="ck-secao-topo"><h2 id="lf-h-leituras">Leituras da semana</h2>${daLeitura.length ? `<span class="etiqueta">${daLeitura.length}</span>` : ''}</div>
      ${daLeitura.length ? `<div class="lf-lista">${daLeitura.map((l) => itemLeitura(l, { mostrarStatus: true })).join('')}</div>`
        : `<p class="mudo pequeno lf-nada">Nenhuma leitura em andamento${sem > atual ? ' planejada para esta semana' : ''}.
            Abra uma leitura e toque em “Planejar”, ou mude o status para “Lendo”.</p>`}
      ${outras.length ? `
        <label class="campo lf-outra"><span class="oculto-visual">Abrir outra leitura</span>
          <select data-abrir-outra>
            <option value="">Abrir outra leitura…</option>
            ${ORDEM_STATUS.map((s) => {
              const lista = outras.filter((l) => l.status === s);
              return lista.length ? `<optgroup label="${esc({ lendo: 'Lendo', aler: 'A ler', lida: 'Lidas' }[s])}">${lista.map((l) => `<option value="${esc(l.id)}">${esc(l.titulo)}${l.autor ? ` — ${esc(l.autor)}` : ''}</option>`).join('')}</optgroup>` : '';
            }).join('')}
          </select></label>` : ''}
      ${leituras.length ? '' : `<div class="botoes"><button type="button" class="botao" data-acao="nova">${ICONES.mais} Nova leitura</button></div>`}
    </section>

    <section class="cartao lf-bloco" aria-labelledby="lf-h-prazos">
      <div class="ck-secao-topo"><h2 id="lf-h-prazos">Prazos da semana</h2>${prazos.length ? `<span class="etiqueta">${prazos.length}</span>` : ''}</div>
      ${prazos.length ? `<div class="cal-lista">${prazos.map(linhaPrazo).join('')}</div>`
        : '<p class="mudo pequeno lf-nada">Nenhum prazo nesta semana.</p>'}
    </section>

    <section class="cartao lf-bloco" aria-labelledby="lf-h-tarefas">
      <div class="ck-secao-topo">
        <h2 id="lf-h-tarefas">Tarefas da semana</h2>
        ${daSemana.length ? `<span class="etiqueta">${feitas}/${daSemana.length} · ${esc(formatarMinutos(minutos))}</span>` : ''}
      </div>
      ${blocos || `<p class="mudo pequeno lf-nada">Nenhuma tarefa do <a href="#/planejador">Planejador</a> nesta semana.</p>`}
      ${daSemana.length ? '<p class="pequeno lf-ir-planejador"><a href="#/planejador">Mover, editar ou criar tarefas no Planejador</a></p>' : ''}
    </section>`;
}

function linhaTarefa(t) {
  const l = t.leituraId ? acharLeitura(t.leituraId) : null;
  const prazo = t.prazo && !t.feito ? lerData(t.prazo) : null;
  return `
    <li class="ck-item pl-item ${t.feito ? 'feito' : ''}">
      <span class="ck-marca"><input type="checkbox" id="lf-t-${esc(t.id)}" data-marcar="${esc(t.id)}"
        data-foco="marcar|${esc(t.id)}" ${t.feito ? 'checked' : ''}></span>
      <div class="ck-texto">
        <label class="ck-titulo" for="lf-t-${esc(t.id)}">${esc(t.titulo)}</label>
        <span class="etiquetas ck-meta">
          <span class="etiqueta">${esc(NOMES_CATEGORIA[t.categoria] || 'Tarefa')}</span>
          <span class="etiqueta">${esc(formatarMinutos(t.minutos))}</span>
          ${prazo ? `<span class="etiqueta ${t.prazo < paraTexto(hoje()) ? 'perigo' : ''}">até ${prazo.getDate()} ${MESES_CURTOS[prazo.getMonth()]}</span>` : ''}
        </span>
      </div>
      ${l ? `<button type="button" class="botao lf-abrir-ficha" data-abrir="${esc(l.id)}" aria-label="Abrir o fichamento de ${esc(l.titulo)}">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 12h7M9 16h7"/></svg><span>Fichamento</span></button>` : ''}
    </li>`;
}

/* ------------------------------------------------------------------------
 * Ações
 * ---------------------------------------------------------------------- */

let esperaBusca = null;

function ligarEventos(area) {
  area.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.acao === 'nova') { novaLeitura(); return; }
    if (b.dataset.abrir) { const l = acharLeitura(b.dataset.abrir); if (l) escolher(l); return; }
    if (b.dataset.semanaDelta) { irParaSemana(somarSemanas(estado.semana, Number(b.dataset.semanaDelta)), `semana|${b.dataset.semanaDelta}`); return; }
    if (b.dataset.semanaIr) irParaSemana(b.dataset.semanaIr);
  });

  area.addEventListener('input', (e) => {
    if (e.target.dataset.filtro !== 'busca') return;
    filtros.busca = e.target.value;
    // Redesenha só o resultado, para o campo de busca não perder o foco.
    clearTimeout(esperaBusca);
    esperaBusca = setTimeout(atualizarResultado, 150);
  });

  area.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.filtro && t.dataset.filtro !== 'busca') { filtros[t.dataset.filtro] = t.value; desenharEsquerda(`filtro|${t.dataset.filtro}`); return; }
    if (t.dataset.abrirOutra !== undefined && t.value) { const l = acharLeitura(t.value); if (l) escolher(l); return; }
    if (t.dataset.marcar) { const tarefa = tarefas.find((x) => x.id === t.dataset.marcar); if (tarefa) marcarTarefa(tarefa, t.checked); }
  });
}

function atualizarResultado() {
  const temp = document.createElement('div');
  temp.innerHTML = conteudoLista();
  const novo = temp.querySelector('#lf-resultado');
  const antigo = esquerda.querySelector('#lf-resultado');
  if (novo && antigo) {
    antigo.replaceWith(novo);
    esquerda.querySelector('#lf-contagem').replaceWith(temp.querySelector('#lf-contagem'));
    const aberta = painel.atual();
    if (aberta) marcarEscolhida(aberta.id);
  }
}

function irParaSemana(sem, foco = '') {
  estado.semana = sem;
  desenharEsquerda(foco);
  painel.redesenhar(); // o botão "Planejar em…" acompanha a semana escolhida
}

async function marcarTarefa(t, feito) {
  t.feito = feito;
  t.feitoEm = feito ? paraTexto(hoje()) : '';
  try {
    Object.assign(t, await salvar('tarefas', t));
    await refletirMarcacao(t); // item do Checklist e ação do contato, se houver
  } catch (e) {
    avisar('Não foi possível salvar: ' + e.message, 5000);
    return;
  }
  desenharEsquerda(`marcar|${t.id}`);
}
