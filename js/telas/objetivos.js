/*
 * telas/objetivos.js — Objetivos (mestrado, concurso público, tema livre).
 *
 * Lista em cartões, com busca e filtros, e um formulário para
 * cadastrar/editar cada objetivo (abre ao tocar no cartão). Os campos do
 * formulário mudam conforme o tipo (ver modelo.js).
 *
 * O endereço "#/objetivos/<id>" abre direto o formulário daquele objetivo;
 * "#/objetivos/<id>/calendario" volta para o Calendário ao fechar.
 * "#/objetivos/novo" abre direto a escolha do tipo (atalho do Painel).
 */
import { listar, obter, salvar, excluir, novoId } from '../db.js';
import { esc, avisar, confirmar, abrirDialogo, linkSeguro, classeAlerta, ICONES } from '../ui.js';
import { diasAte, formatarData, textoContagem, hoje, paraTexto } from '../datas.js';
import {
  TIPOS, TIPOS_CURTOS, STATUS, REGIOES, ROTULO_PRAZO, ROTULO_INSTITUICAO,
  statusDoTipo, objetivoEmBranco, normalizar, proximaRevisao, revisoesPendentes,
} from '../modelo.js';
import { progressoChecklist } from '../checklist.js';

// Filtros ficam guardados enquanto o app está aberto (voltam ao trocar de tela).
const filtros = { busca: '', tipo: '', regiao: '', status: '', idioma: '', pais: '' };

/** Telas para as quais o formulário pode voltar depois de fechado. */
const TELAS_DE_RETORNO = ['calendario', 'painel', 'planejador', 'checklist', 'pesquisa'];

let raiz = null; // elemento da tela
let projetosPorObjetivo = new Map(); // objetivoId → títulos dos projetos vinculados
let contatosPorObjetivo = new Map(); // objetivoId → contatos com orientadores

export async function desenhar(el) {
  raiz = el;
  el.innerHTML = `
    <header class="cabecalho">
      <div>
        <h1>Objetivos</h1>
        <p class="mudo">Candidaturas, concursos e temas de estudo que você está preparando.</p>
      </div>
      <div class="botoes">
        <a class="botao" href="#/importar">${ICONES.colar} Importar edital</a>
        <button class="botao primario" id="novo">${ICONES.mais} Novo objetivo</button>
      </div>
    </header>
    <div class="filtros" id="filtros"></div>
    <p class="contagem mudo pequeno" id="contagem"></p>
    <div class="grade" id="lista"></div>`;

  el.querySelector('#novo').addEventListener('click', escolherTipo);
  await atualizar();

  // Abre direto um objetivo se o endereço pedir (ex.: vindo do Calendário).
  const [, , id, voltar, detalhe] = location.hash.split('/');
  // "#/objetivos/novo" (atalho do Painel) abre a escolha do tipo de objetivo.
  if (id === 'novo') {
    history.replaceState(null, '', '#/objetivos');
    escolherTipo();
    return;
  }
  if (id) {
    const o = await obter('objetivos', decodeURIComponent(id));
    history.replaceState(null, '', '#/objetivos');
    if (o) {
      const d = abrirFormulario(normalizar(o));
      if (TELAS_DE_RETORNO.includes(voltar)) {
        // O Checklist volta para o mesmo objetivo; as outras telas, para o início delas.
        // A Pesquisa volta para o projeto de onde veio ("#/objetivos/<id>/pesquisa/<projeto>").
        const destino = voltar === 'checklist' ? `#/checklist/${encodeURIComponent(o.id)}`
          : voltar === 'pesquisa' ? `#/pesquisa/projeto${detalhe ? `/${detalhe}` : ''}`
            : '#/' + voltar;
        d.addEventListener('close', () => { if (!d.dataset.indo) location.hash = destino; });
      }
    }
  }
}

/** Redesenha filtros e lista com os dados atuais. */
async function atualizar() {
  const objetivos = (await listar('objetivos')).map(normalizar);
  // Projetos e contatos ligados a cada objetivo (aparecem nos cartões de mestrado e tema livre).
  projetosPorObjetivo = new Map();
  for (const p of await listar('projetos')) {
    for (const v of p.vinculos || []) {
      if (!projetosPorObjetivo.has(v.objetivoId)) projetosPorObjetivo.set(v.objetivoId, []);
      projetosPorObjetivo.get(v.objetivoId).push(p.titulo || 'Projeto sem título');
    }
  }
  contatosPorObjetivo = new Map();
  for (const c of await listar('contatos')) {
    if (!c.objetivoId) continue;
    if (!contatosPorObjetivo.has(c.objetivoId)) contatosPorObjetivo.set(c.objetivoId, []);
    contatosPorObjetivo.get(c.objetivoId).push(c);
  }
  if (!raiz.querySelector('#lista')) return; // o usuário já foi para outra tela
  desenharFiltros(objetivos);
  desenharLista(objetivos);
}

function opcoes(valores, selecionado, rotuloTodos) {
  return `<option value="">${rotuloTodos}</option>` + valores
    .map(([v, r]) => `<option value="${esc(v)}" ${v === selecionado ? 'selected' : ''}>${esc(r)}</option>`)
    .join('');
}

function unicos(objetivos, campo) {
  return [...new Set(objetivos.map((o) => (o[campo] || '').trim()).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'pt-BR'))
    .map((v) => [v, v]);
}

function desenharFiltros(objetivos) {
  const area = raiz.querySelector('#filtros');
  // Idioma e país só fazem sentido para candidaturas a mestrado.
  const temMestrado = objetivos.some((o) => o.tipo === 'mestrado');
  area.innerHTML = `
    <label class="campo busca">
      <span class="oculto-visual">Buscar</span>
      <input type="search" id="f-busca" placeholder="Buscar por nome, instituição, matéria, docente…" value="${esc(filtros.busca)}">
    </label>
    <label class="campo"><span class="oculto-visual">Tipo</span>
      <select id="f-tipo">${opcoes(Object.entries(TIPOS), filtros.tipo, 'Todos os tipos')}</select></label>
    <label class="campo"><span class="oculto-visual">Região</span>
      <select id="f-regiao">${opcoes(Object.entries(REGIOES), filtros.regiao, 'Brasil e exterior')}</select></label>
    <label class="campo"><span class="oculto-visual">Status</span>
      <select id="f-status">${opcoes(Object.entries(STATUS), filtros.status, 'Todos os status')}</select></label>
    ${temMestrado ? `
    <label class="campo"><span class="oculto-visual">Idioma</span>
      <select id="f-idioma">${opcoes(unicos(objetivos, 'idioma'), filtros.idioma, 'Todos os idiomas')}</select></label>
    <label class="campo"><span class="oculto-visual">País</span>
      <select id="f-pais">${opcoes(unicos(objetivos, 'pais'), filtros.pais, 'Todos os países')}</select></label>` : ''}`;
  area.classList.toggle('com-mais', temMestrado);

  const busca = area.querySelector('#f-busca');
  busca.addEventListener('input', () => { filtros.busca = busca.value; desenharLista(objetivos); });
  for (const campo of ['tipo', 'regiao', 'status', 'idioma', 'pais']) {
    area.querySelector('#f-' + campo)?.addEventListener('change', (e) => {
      filtros[campo] = e.target.value;
      desenharLista(objetivos);
    });
  }
}

const semAcento = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Texto onde a busca procura. */
function textoBuscavel(o) {
  return semAcento([o.nome, o.instituicao, o.pais, o.area, o.idioma, o.notas, o.cargo, o.banca, o.descricao,
    ...(o.linhas || []), ...(o.materias || []).map((m) => m.nome),
    ...(o.docentes || []).flatMap((d) => [d.nome, d.tema])].join(' '));
}

/** Ordem: prazos futuros mais próximos primeiro; depois sem data; por último prazos vencidos. */
function ordenar(a, b) {
  const peso = (o) => {
    const d = diasAte(o.prazo);
    if (d === null) return [1, 0];
    return d >= 0 ? [0, d] : [2, -d];
  };
  const [ga, va] = peso(a);
  const [gb, vb] = peso(b);
  return ga - gb || va - vb || (a.instituicao || a.nome).localeCompare(b.instituicao || b.nome, 'pt-BR');
}

function desenharLista(objetivos) {
  const termo = semAcento(filtros.busca).trim();
  const visiveis = objetivos
    .filter((o) => !filtros.tipo || o.tipo === filtros.tipo)
    .filter((o) => !filtros.regiao || o.regiao === filtros.regiao)
    .filter((o) => !filtros.status || o.status === filtros.status)
    .filter((o) => !filtros.idioma || o.idioma === filtros.idioma)
    .filter((o) => !filtros.pais || o.pais === filtros.pais)
    .filter((o) => !termo || textoBuscavel(o).includes(termo))
    .sort(ordenar);

  raiz.querySelector('#contagem').textContent =
    `${visiveis.length} de ${objetivos.length} objetivo${objetivos.length === 1 ? '' : 's'}`;

  const lista = raiz.querySelector('#lista');
  if (visiveis.length === 0) {
    lista.innerHTML = `<div class="vazio" style="grid-column:1/-1">${objetivos.length
      ? 'Nenhum objetivo com esses filtros.'
      : 'Nenhum objetivo cadastrado ainda. Toque em “Novo objetivo” para começar.'}</div>`;
    return;
  }

  lista.innerHTML = visiveis.map(cartao).join('');
  lista.querySelectorAll('[data-id]').forEach((c) => {
    const abrir = () => abrirFormulario(objetivos.find((o) => o.id === c.dataset.id));
    c.addEventListener('click', abrir);
    c.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrir(); } });
  });
}

/** Etiqueta colorida com a contagem regressiva do prazo. */
function etiquetaPrazo(o) {
  const dias = diasAte(o.prazo);
  if (dias === null) return '';
  return `<span class="etiqueta ${classeAlerta(dias)}">${esc(textoContagem(dias))}</span>`;
}

function cartao(o) {
  const prazo = o.prazo
    ? `${formatarData(o.prazo)}`
    : `<span class="mudo">${esc(o.prazoEstimado || 'a definir')}</span>`;
  let detalhes = '';
  if (o.tipo === 'mestrado') {
    detalhes = `
      ${o.area ? `<dt>Área</dt><dd>${esc(o.area)}</dd>` : ''}
      <dt>Prazo</dt><dd>${prazo}</dd>
      <dt>Idioma</dt><dd>${esc(o.idioma || '—')}${o.pais && o.pais !== 'Brasil' ? ` · ${esc(o.pais)}` : ''}</dd>
      ${o.linhas?.length ? `<dt>Linhas</dt><dd>${esc(o.linhas.join('; '))}</dd>` : ''}
      ${o.docentes?.length ? `<dt>Docentes</dt><dd>${esc(o.docentes.map((d) => d.nome).join(', '))}</dd>` : ''}`;
  } else if (o.tipo === 'concurso') {
    const pend = revisoesPendentes(o);
    detalhes = `
      ${o.cargo ? `<dt>Cargo</dt><dd>${esc(o.cargo)}</dd>` : ''}
      ${o.banca ? `<dt>Banca</dt><dd>${esc(o.banca)}</dd>` : ''}
      <dt>Inscrição</dt><dd>${prazo}</dd>
      ${o.dataProva ? `<dt>Prova</dt><dd>${formatarData(o.dataProva)}</dd>` : ''}
      ${o.materias?.length ? `<dt>Matérias</dt><dd>${esc(o.materias.map((m) => m.nome).join(', '))}</dd>` : ''}
      ${o.erros?.length ? `<dt>Revisar</dt><dd>${pend ? `<strong>${pend} hoje</strong>` : 'nada hoje'} · ${o.erros.length} questões anotadas</dd>` : ''}`;
  } else {
    detalhes = `
      ${o.descricao ? `<dt>Tema</dt><dd>${esc(o.descricao)}</dd>` : ''}
      <dt>Data-alvo</dt><dd>${prazo}</dd>`;
  }
  if (o.vagas) detalhes += `<dt>Vagas</dt><dd>${esc(o.vagas)}</dd>`;
  const ck = progressoChecklist(o);
  if (ck.total) detalhes += `<dt>Checklist</dt><dd>${ck.feitos} de ${ck.total} ${ck.total === 1 ? 'item' : 'itens'} · ${ck.pct}%</dd>`;
  const projetos = projetosPorObjetivo.get(o.id) || [];
  if (projetos.length) detalhes += `<dt>Projeto</dt><dd>${esc(projetos.join('; '))}</dd>`;
  const contatos = contatosPorObjetivo.get(o.id) || [];
  if (contatos.length) {
    const aguardando = contatos.filter((c) => c.situacao === 'aguardando').length;
    const positivos = contatos.filter((c) => c.situacao === 'positivo').length;
    detalhes += `<dt>Contatos</dt><dd>${contatos.length}${aguardando ? ` · ${aguardando} aguardando` : ''}${positivos ? ` · ${positivos} com interesse` : ''}</dd>`;
  }
  const subtitulo = o.tipo === 'livre' ? '' : o.instituicao;
  return `
    <article class="cartao objetivo" data-id="${esc(o.id)}" tabindex="0" role="button" aria-label="Abrir ${esc(o.nome)}">
      <div class="etiquetas">
        <span class="etiqueta tipo-${o.tipo}">${esc(TIPOS_CURTOS[o.tipo])}</span>
        ${o.tipo === 'mestrado' || o.regiao === 'exterior' ? `<span class="etiqueta">${esc(REGIOES[o.regiao] || o.regiao)}</span>` : ''}
        <span class="etiqueta acento">${esc(statusDoTipo(o.tipo)[o.status] || o.status)}</span>
        ${o.aConfirmar ? '<span class="etiqueta confirmar">a confirmar</span>' : ''}
        ${etiquetaPrazo(o)}
      </div>
      <div>
        <h2>${esc(o.nome)}</h2>
        ${subtitulo ? `<p class="instituicao">${esc(subtitulo)}</p>` : ''}
      </div>
      <dl>${detalhes}</dl>
    </article>`;
}

/* ------------------------------------------------------------------------
 * Escolha do tipo (ao criar um objetivo novo)
 * ---------------------------------------------------------------------- */

function escolherTipo() {
  const descricoes = {
    mestrado: 'Instituição, linhas de pesquisa, docentes, idioma e prazos de edital.',
    concurso: 'Edital, cargo, banca, matérias com peso, simulados e revisão das questões erradas.',
    livre: 'Qualquer outro estudo: um tema, uma descrição e, se quiser, uma data-alvo.',
  };
  const d = abrirDialogo(`
    <div class="dialogo-corpo">
      <h2>Que tipo de objetivo?</h2>
      <div class="escolha-tipo">
        ${Object.entries(TIPOS).map(([v, r]) => `
          <button type="button" class="botao escolha" data-tipo="${v}">
            <strong>${esc(r)}</strong><span class="mudo pequeno">${esc(descricoes[v])}</span>
          </button>`).join('')}
      </div>
    </div>
    <div class="dialogo-rodape">
      <div class="botoes esquerda"><a class="botao fantasma" href="#/importar" id="ir-importar">${ICONES.colar} Importar de um edital</a></div>
      <div class="botoes"><button type="button" class="botao" id="cancelar">Cancelar</button></div>
    </div>`);
  d.classList.add('pequeno');
  d.querySelector('#ir-importar').addEventListener('click', () => d.close());
  d.querySelector('#cancelar').addEventListener('click', () => d.close());
  d.querySelectorAll('[data-tipo]').forEach((b) => b.addEventListener('click', () => {
    d.close();
    abrirFormulario(objetivoEmBranco(b.dataset.tipo));
  }));
}

/* ------------------------------------------------------------------------
 * Formulário de cadastro/edição
 * ---------------------------------------------------------------------- */

function campoTexto(nome, rotulo, valor, { tipo = 'text', largo = false, dica = '', obrigatorio = false, extra = '' } = {}) {
  return `<label class="campo ${largo ? 'largo' : ''}"><span>${rotulo}${obrigatorio ? ' *' : ''}</span>
    <input type="${tipo}" name="${nome}" value="${esc(valor)}" ${obrigatorio ? 'required' : ''} ${extra}>
    ${dica ? `<small>${dica}</small>` : ''}</label>`;
}

function campoArea(nome, rotulo, valor, dica = '') {
  return `<label class="campo largo"><span>${rotulo}</span>
    <textarea name="${nome}" rows="3">${esc(valor)}</textarea>
    ${dica ? `<small>${dica}</small>` : ''}</label>`;
}

function campoSelect(nome, rotulo, opcoesObj, valor) {
  return `<label class="campo"><span>${rotulo}</span>
    <select name="${nome}">${Object.entries(opcoesObj).map(([v, r]) => `<option value="${v}" ${valor === v ? 'selected' : ''}>${esc(r)}</option>`).join('')}</select></label>`;
}

const botaoRemover = (rotulo) => `<button type="button" class="botao icone fantasma remover" aria-label="${rotulo}">${ICONES.lixeira}</button>`;

function linhaDocente(d = {}) {
  return `<div class="linha-repetida" data-linha data-docente style="--colunas:3">
    <input type="text" data-c="nome" placeholder="Nome" aria-label="Nome do docente" value="${esc(d.nome)}">
    <input type="text" data-c="tema" placeholder="Tema de pesquisa" aria-label="Tema de pesquisa" value="${esc(d.tema)}">
    <input type="url" data-c="link" placeholder="https://… (página institucional)" aria-label="Link da página institucional" value="${esc(d.link)}">
    ${botaoRemover('Remover docente')}
  </div>`;
}

function linhaEvento(ev = {}) {
  return `<div class="linha-repetida" data-linha data-evento>
    <input type="text" data-c="titulo" placeholder="O quê (ex.: prova, resultado, matrícula)" aria-label="Descrição da data" value="${esc(ev.titulo)}">
    <input type="date" data-c="data" aria-label="Data" value="${esc(ev.data)}">
    ${botaoRemover('Remover data')}
  </div>`;
}

function linhaMateria(m = {}) {
  return `<div class="linha-repetida compacta" data-linha data-materia style="--modelo: minmax(0, 1fr) 84px">
    <label class="mini"><span>Matéria</span>
      <input type="text" data-c="nome" placeholder="Ex.: Português" value="${esc(m.nome)}"></label>
    <label class="mini"><span>Peso</span>
      <input type="number" data-c="peso" min="0" step="any" inputmode="decimal" value="${esc(m.peso)}"></label>
    ${botaoRemover('Remover matéria')}
  </div>`;
}

function linhaSimulado(s = {}) {
  return `<div class="linha-repetida simulado" data-linha data-simulado style="--modelo: 170px 96px 96px minmax(0, 1fr)">
    <label class="mini mini-data"><span>Data</span>
      <input type="date" data-c="data" value="${esc(s.data)}"></label>
    <label class="mini mini-acertos"><span>Acertos</span>
      <input type="number" data-c="acertos" min="0" inputmode="numeric" value="${esc(s.acertos)}"></label>
    <label class="mini mini-total"><span>Total</span>
      <input type="number" data-c="total" min="0" inputmode="numeric" value="${esc(s.total)}"></label>
    <label class="mini mini-obs"><span>Observação</span>
      <input type="text" data-c="obs" placeholder="Banca, prova…" value="${esc(s.obs)}"></label>
    ${botaoRemover('Remover simulado')}
  </div>`;
}

/** Texto "próxima revisão" de uma questão errada. */
function textoRevisao(e) {
  const proxima = proximaRevisao(e);
  const dias = diasAte(proxima);
  const quando = dias <= 0 ? (dias < 0 ? `atrasada (era ${formatarData(proxima)})` : 'revisar hoje') : `próxima revisão ${textoContagem(dias)} (${formatarData(proxima)})`;
  const feitas = e.revisoes || 0;
  return `<span class="etiqueta ${dias <= 0 ? 'alerta' : ''}">${esc(quando)}</span>
    <span class="mudo pequeno">${feitas} revis${feitas === 1 ? 'ão feita' : 'ões feitas'}</span>`;
}

function linhaErro(e = {}) {
  const erro = { id: e.id || novoId(), materia: '', assunto: '', data: e.data || paraTexto(hoje()), revisoes: 0, ultimaRevisao: '', ...e };
  return `<div class="erro-bloco" data-linha data-erro data-id="${esc(erro.id)}"
      data-revisoes="${Number(erro.revisoes) || 0}" data-ultima="${esc(erro.ultimaRevisao)}">
    <div class="linha-repetida" style="--colunas:3">
      <input type="text" data-c="materia" list="lista-materias" placeholder="Matéria" aria-label="Matéria" value="${esc(erro.materia)}">
      <input type="text" data-c="assunto" placeholder="Assunto / o que errou" aria-label="Assunto ou o que errou" value="${esc(erro.assunto)}">
      <input type="date" data-c="data" aria-label="Data em que errou" value="${esc(erro.data)}">
      ${botaoRemover('Remover questão')}
    </div>
    <div class="erro-revisao">
      <span class="erro-situacao">${textoRevisao(erro)}</span>
      <button type="button" class="botao fantasma revisei">Revisei hoje</button>
    </div>
  </div>`;
}

/** Lê uma lista de linhas repetidas do formulário. */
function lerLinhas(d, seletor, campos) {
  return [...d.querySelectorAll(seletor)].map((linha) => {
    const item = {};
    for (const c of campos) item[c] = linha.querySelector(`[data-c="${c}"]`).value.trim();
    return item;
  }).filter((x) => campos.some((c) => x[c]));
}

const num = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? '' : Number(v));

/** Média dos simulados, ex.: "Média 72% em 3 simulados". */
function resumoSimulados(simulados) {
  const validos = simulados.filter((s) => Number(s.total) > 0 && s.acertos !== '');
  if (!validos.length) return '';
  const media = validos.reduce((soma, s) => soma + Number(s.acertos) / Number(s.total), 0) / validos.length;
  return `Média ${Math.round(media * 100)}% em ${validos.length} simulado${validos.length === 1 ? '' : 's'}`;
}

/** Vagas e requisitos (mestrado e concurso; preenchidos à mão ou pelo "Importar edital"). */
function secaoVagas(o) {
  return `
      <section class="secao-form">
        <h3>Vagas e requisitos</h3>
        <div class="form-grade">
          ${campoTexto('vagas', 'Vagas', o.vagas, { largo: true, dica: 'Ex.: 20 vagas (4 para cotas)' })}
          ${campoArea('requisitos', 'Requisitos', (o.requisitos || []).join('\n'), 'Um requisito por linha (formação, experiência, idade…).')}
        </div>
      </section>`;
}

/** Seções do formulário que dependem do tipo. */
function secoesDoTipo(o) {
  if (o.tipo === 'concurso') {
    return `
      <section class="secao-form">
        <h3>Matérias e pesos</h3>
        <div id="materias">${(o.materias || []).map(linhaMateria).join('')}</div>
        <div><button type="button" class="botao fantasma" data-mais="materia">${ICONES.mais} Adicionar matéria</button></div>
        <datalist id="lista-materias">${(o.materias || []).map((m) => `<option value="${esc(m.nome)}">`).join('')}</datalist>
      </section>

      <section class="secao-form">
        <h3>Simulados <span class="mudo pequeno" id="resumo-simulados">${esc(resumoSimulados(o.simulados || []))}</span></h3>
        <div id="simulados">${(o.simulados || []).map(linhaSimulado).join('')}</div>
        <div><button type="button" class="botao fantasma" data-mais="simulado">${ICONES.mais} Adicionar simulado</button></div>
      </section>

      <section class="secao-form">
        <h3>Questões erradas — revisão espaçada</h3>
        <p class="mudo pequeno" style="margin-bottom:10px">Anote cada questão que errar. O app marca quando revisar:
          1, 3, 7, 15 e 30 dias depois, e então a cada 60 dias. Toque em “Revisei hoje” e depois em Salvar.
          Estas anotações também entram na fila do dia em <a href="#/questoes/revisao">Questões → Revisão</a>; questões com
          alternativas ficam melhor no <a href="#/questoes/banco">banco de questões</a>, que corrige e agenda sozinho.</p>
        <div id="erros">${(o.erros || []).map(linhaErro).join('')}</div>
        <div><button type="button" class="botao fantasma" data-mais="erro">${ICONES.mais} Adicionar questão errada</button></div>
      </section>

      ${secaoVagas(o)}

      <section class="secao-form">
        <h3>Custos e documentos</h3>
        <div class="form-grade">
          ${campoTexto('taxas', 'Taxa de inscrição', o.taxas)}
          ${campoArea('documentos', 'Documentos exigidos', o.documentos)}
        </div>
      </section>`;
  }
  if (o.tipo === 'mestrado') {
    return `
      <section class="secao-form">
        <h3>Idioma e proficiência</h3>
        <div class="form-grade">
          ${campoTexto('idioma', 'Idioma do programa', o.idioma)}
          ${campoTexto('proficiencia', 'Proficiência exigida', o.proficiencia, { dica: 'Ex.: inglês (prova própria) ou TOEFL 100' })}
        </div>
      </section>

      <section class="secao-form">
        <h3>Pesquisa</h3>
        <div class="form-grade">
          ${campoArea('linhas', 'Linhas de pesquisa', (o.linhas || []).join('\n'), 'Uma linha por linha de texto.')}
        </div>
        <div class="campo" style="margin-top:14px">
          <span>Docentes de interesse</span>
          <div id="docentes">${(o.docentes || []).map(linhaDocente).join('')}</div>
          <div><button type="button" class="botao fantasma" data-mais="docente">${ICONES.mais} Adicionar docente</button></div>
        </div>
      </section>

      ${secaoVagas(o)}

      <section class="secao-form">
        <h3>Custos e documentos</h3>
        <div class="form-grade">
          ${campoTexto('taxas', 'Taxas', o.taxas, { dica: 'Inscrição, mensalidade…' })}
          ${campoTexto('bolsas', 'Bolsas', o.bolsas, { dica: 'Agências de fomento, bolsa do programa…' })}
          ${campoArea('documentos', 'Documentos exigidos', o.documentos)}
        </div>
      </section>`;
  }
  return '';
}

/** Campos de identificação, que mudam conforme o tipo. */
function identificacao(o) {
  const status = campoSelect('status', 'Status', statusDoTipo(o.tipo), o.status);
  const regiao = campoSelect('regiao', 'Região', REGIOES, o.regiao);
  if (o.tipo === 'concurso') {
    return `
      ${campoTexto('nome', 'Nome do concurso', o.nome, { largo: true, obrigatorio: true })}
      ${campoTexto('instituicao', ROTULO_INSTITUICAO.concurso, o.instituicao, { largo: true })}
      ${campoTexto('cargo', 'Cargo', o.cargo)}
      ${campoTexto('banca', 'Banca', o.banca)}
      ${status}
      ${campoTexto('cicloAlvo', 'Ano / edição', o.cicloAlvo, { dica: 'Ex.: 2027' })}`;
  }
  if (o.tipo === 'livre') {
    return `
      ${campoTexto('nome', 'Nome do objetivo', o.nome, { largo: true, obrigatorio: true })}
      ${campoArea('descricao', 'Tema e descrição', o.descricao, 'O que você quer estudar e por quê.')}
      ${status}
      <label class="marcar largo"><input type="checkbox" name="usaQuestoes" ${o.usaQuestoes ? 'checked' : ''}>
        Usar o banco de questões e simulados (menu “Questões”)</label>`;
  }
  return `
    ${campoTexto('nome', 'Programa', o.nome, { largo: true, obrigatorio: true })}
    ${campoTexto('instituicao', ROTULO_INSTITUICAO.mestrado, o.instituicao, { largo: true })}
    ${campoTexto('area', 'Área', o.area)}
    ${campoTexto('pais', 'País', o.pais)}
    ${regiao}
    ${status}
    ${campoTexto('cicloAlvo', 'Ciclo / turma', o.cicloAlvo, { dica: 'Ex.: 2027.2, 2028.1, Turma 2027' })}`;
}

function abrirFormulario(o) {
  const novo = !o.id;
  const edital = linkSeguro(o.linkEdital);
  const rotuloLink = o.tipo === 'livre' ? 'Link de referência' : 'Link do edital';
  const d = abrirDialogo(`
    <form method="dialog" id="form-objetivo" novalidate>
      <div class="dialogo-corpo">
        <h2>${novo ? 'Novo objetivo' : 'Editar objetivo'} <span class="etiqueta tipo-${o.tipo}">${esc(TIPOS[o.tipo])}</span></h2>

        <section class="secao-form">
          <h3>Identificação</h3>
          <div class="form-grade">${identificacao(o)}</div>
        </section>

        <section class="secao-form">
          <h3>Prazos</h3>
          <div class="form-grade">
            ${campoTexto('prazo', ROTULO_PRAZO[o.tipo], o.prazo, { tipo: 'date' })}
            ${o.tipo === 'concurso' ? campoTexto('dataProva', 'Data da prova', o.dataProva, { tipo: 'date' }) : ''}
            ${campoTexto('prazoEstimado', 'Previsão (se ainda não há data)', o.prazoEstimado, { dica: 'Ex.: edital costuma sair no 2º semestre' })}
            <div class="campo largo">
              <span>${rotuloLink}</span>
              <div style="display:flex;gap:8px">
                <input type="url" name="linkEdital" value="${esc(o.linkEdital)}" placeholder="https://…" style="flex:1" aria-label="${rotuloLink}">
                ${edital ? `<a class="botao icone" href="${esc(edital)}" target="_blank" rel="noopener noreferrer" aria-label="Abrir link">${ICONES.externo}</a>` : ''}
              </div>
            </div>
          </div>
          <div class="campo" style="margin-top:14px">
            <span>Outras datas (provas, resultado, matrícula…)</span>
            <div id="eventos">${(o.eventos || []).map(linhaEvento).join('')}</div>
            <div><button type="button" class="botao fantasma" data-mais="evento">${ICONES.mais} Adicionar data</button></div>
          </div>
        </section>

        ${secoesDoTipo(o)}

        <section class="secao-form">
          <h3>Verificação e notas</h3>
          <div class="form-grade">
            <label class="marcar largo"><input type="checkbox" name="aConfirmar" ${o.aConfirmar ? 'checked' : ''}>
              Dados ainda a confirmar na fonte oficial</label>
            ${campoTexto('fonte', 'Fonte das informações', o.fonte, { largo: true, dica: 'Link ou descrição de onde veio cada dado.' })}
            ${campoArea('notas', 'Notas', o.notas)}
          </div>
        </section>
      </div>

      <div class="dialogo-rodape">
        ${novo ? '' : `<div class="botoes esquerda">
          <button type="button" class="botao perigo" id="excluir">${ICONES.lixeira} Excluir</button>
          <a class="botao fantasma" id="ir-checklist" href="#/checklist/${encodeURIComponent(o.id)}">Checklist</a>
        </div>`}
        <div class="botoes">
          <button type="button" class="botao" id="cancelar">Cancelar</button>
          <button type="submit" class="botao primario">Salvar</button>
        </div>
      </div>
    </form>`);

  const form = d.querySelector('form');

  // Linhas repetidas: adicionar e remover
  const novasLinhas = {
    evento: ['#eventos', linhaEvento],
    docente: ['#docentes', linhaDocente],
    materia: ['#materias', linhaMateria],
    simulado: ['#simulados', linhaSimulado],
    erro: ['#erros', linhaErro],
  };
  d.addEventListener('click', (e) => {
    // Links para outras telas (ex.: Questões) fecham o formulário (como o "Checklist").
    if (e.target.closest('.secao-form a[href^="#/"]')) { d.close(); return; }
    const mais = e.target.closest('[data-mais]');
    if (mais) {
      const [alvo, linha] = novasLinhas[mais.dataset.mais];
      const area = d.querySelector(alvo);
      area.insertAdjacentHTML('beforeend', linha());
      area.lastElementChild.querySelector('input').focus();
      return;
    }
    const remover = e.target.closest('.remover');
    if (remover) { remover.closest('[data-linha]').remove(); return; }

    // Revisão espaçada: marca a revisão de hoje (gravada ao salvar).
    const revisei = e.target.closest('.revisei');
    if (revisei) {
      const bloco = revisei.closest('[data-erro]');
      bloco.dataset.revisoes = String(Number(bloco.dataset.revisoes || 0) + 1);
      bloco.dataset.ultima = paraTexto(hoje());
      bloco.querySelector('.erro-situacao').innerHTML = textoRevisao({ revisoes: Number(bloco.dataset.revisoes), ultimaRevisao: bloco.dataset.ultima });
      avisar('Revisão marcada. Toque em Salvar para guardar.');
    }
  });

  // Atualiza a média dos simulados enquanto digita, e as sugestões de matéria.
  d.addEventListener('input', (e) => {
    if (e.target.closest('[data-simulado]')) {
      d.querySelector('#resumo-simulados').textContent = resumoSimulados(lerLinhas(d, '[data-simulado]', ['data', 'acertos', 'total', 'obs']));
    }
    if (e.target.closest('[data-materia]')) {
      d.querySelector('#lista-materias').innerHTML = lerLinhas(d, '[data-materia]', ['nome', 'peso'])
        .map((m) => `<option value="${esc(m.nome)}">`).join('');
    }
  });

  d.querySelector('#cancelar').addEventListener('click', () => d.close());

  // Ir para o checklist deste objetivo (alterações não salvas no formulário são descartadas).
  d.querySelector('#ir-checklist')?.addEventListener('click', (e) => {
    e.preventDefault();
    d.dataset.indo = '1';
    d.close();
    location.hash = e.currentTarget.getAttribute('href');
  });

  d.querySelector('#excluir')?.addEventListener('click', async () => {
    const ok = await confirmar({
      titulo: 'Excluir este objetivo?',
      texto: `"${o.nome}"${o.instituicao ? ` (${o.instituicao})` : ''} e as tarefas ligadas a ele serão apagados. Isso não pode ser desfeito.`,
      botao: 'Excluir', perigo: true,
    });
    if (!ok) return;
    await excluir('objetivos', o.id);
    // Lembretes de contatos ficam: eles seguem o contato (que continua existindo).
    const tarefas = (await listar('tarefas')).filter((t) => (t.objetivoId || t.programaId) === o.id && t.origem !== 'contato');
    for (const t of tarefas) await excluir('tarefas', t.id);
    d.close();
    avisar('Objetivo excluído.');
    atualizar();
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(form);
    const nome = String(f.get('nome') || '').trim();
    if (!nome) {
      avisar('Dê um nome ao objetivo.');
      form.elements.nome.focus();
      return;
    }
    // Só lê os campos que existem no formulário deste tipo; os outros ficam como estavam.
    const valor = (k) => String(f.get(k) ?? o[k] ?? '').trim();
    const atualizado = {
      ...o,
      nome,
      instituicao: valor('instituicao'),
      regiao: valor('regiao') || 'brasil',
      status: valor('status'),
      cicloAlvo: valor('cicloAlvo'),
      prazo: valor('prazo'),
      prazoEstimado: valor('prazoEstimado'),
      linkEdital: valor('linkEdital'),
      aConfirmar: f.get('aConfirmar') === 'on',
      fonte: valor('fonte'),
      notas: valor('notas'),
      eventos: lerLinhas(d, '[data-evento]', ['titulo', 'data']),
    };
    if (o.tipo === 'mestrado' || o.tipo === 'concurso') {
      atualizado.vagas = valor('vagas');
      atualizado.requisitos = String(f.get('requisitos') ?? (o.requisitos || []).join('\n')).split('\n').map((s) => s.trim()).filter(Boolean);
    }
    if (o.tipo === 'mestrado') {
      Object.assign(atualizado, {
        area: valor('area'),
        pais: valor('pais'),
        idioma: valor('idioma'),
        proficiencia: valor('proficiencia'),
        linhas: valor('linhas').split('\n').map((s) => s.trim()).filter(Boolean),
        taxas: valor('taxas'),
        bolsas: valor('bolsas'),
        documentos: valor('documentos'),
        docentes: lerLinhas(d, '[data-docente]', ['nome', 'tema', 'link']),
      });
    } else if (o.tipo === 'concurso') {
      Object.assign(atualizado, {
        cargo: valor('cargo'),
        banca: valor('banca'),
        dataProva: valor('dataProva'),
        taxas: valor('taxas'),
        documentos: valor('documentos'),
        materias: lerLinhas(d, '[data-materia]', ['nome', 'peso']).map((m) => ({ ...m, peso: num(m.peso) })),
        simulados: lerLinhas(d, '[data-simulado]', ['data', 'acertos', 'total', 'obs'])
          .map((s) => ({ ...s, acertos: num(s.acertos), total: num(s.total) })),
        erros: [...d.querySelectorAll('[data-erro]')].map((b) => ({
          id: b.dataset.id,
          materia: b.querySelector('[data-c="materia"]').value.trim(),
          assunto: b.querySelector('[data-c="assunto"]').value.trim(),
          data: b.querySelector('[data-c="data"]').value || paraTexto(hoje()),
          revisoes: Number(b.dataset.revisoes) || 0,
          ultimaRevisao: b.dataset.ultima || '',
        })).filter((x) => x.materia || x.assunto),
      });
    } else {
      atualizado.descricao = valor('descricao');
      atualizado.usaQuestoes = f.get('usaQuestoes') === 'on';
    }
    await salvar('objetivos', atualizado);
    d.close();
    avisar(novo ? 'Objetivo cadastrado.' : 'Alterações salvas.');
    atualizar();
  });

  return d;
}
