/*
 * telas/projeto.js — Projeto de pesquisa (etapa E, aba "Projeto" da tela Pesquisa).
 *
 * À esquerda (ou em cima, em telas estreitas) ficam os projetos; ao lado,
 * o projeto escolhido, com quatro partes:
 *   - Objetivos que usam o projeto: um mesmo projeto pode servir a vários
 *     mestrados (ou temas livres), com a adaptação de cada programa, a
 *     situação (a adaptar / pronto / enviado) e a versão usada;
 *   - Versões: nome, data, comentário e, se quiser, o link do arquivo;
 *   - Ideias de recorte: ideia, escolhido ou descartado;
 *   - Feedback: o que cada pessoa disse, com "resolvido".
 *
 * O endereço "#/pesquisa/projeto/<id>" abre direto um projeto.
 * Cada mudança é salva NA HORA. As regras ficam em ../pesquisa.js.
 */
import { listar, salvar, excluir, novoId } from '../db.js';
import { esc, avisar, confirmar, abrirDialogo, linkSeguro, classeAlerta, ICONES } from '../ui.js';
import { diasAte, formatarData, textoContagem, paraTexto, hoje } from '../datas.js';
import { TIPOS_CURTOS, ROTULO_PRAZO, normalizar, nomeCurto, grupoDe } from '../modelo.js';
import {
  temPesquisa, SITUACOES_RECORTE, SITUACOES_VINCULO, CLASSE_VINCULO,
  projetoEmBranco, normalizarProjeto, versoesOrdenadas, versaoAtual, proximoNomeVersao,
} from '../pesquisa.js';

let raiz = null;
let projetos = [];
let objetivos = []; // só mestrado e tema livre
let porId = new Map();
let atual = null;

export async function desenhar(el, id = '') {
  raiz = el;
  objetivos = (await listar('objetivos')).map(normalizar).filter(temPesquisa)
    .sort((a, b) => nomeCurto(a).localeCompare(nomeCurto(b), 'pt-BR'));
  porId = new Map(objetivos.map((o) => [o.id, o]));
  projetos = (await listar('projetos')).map(normalizarProjeto)
    .sort((a, b) => (a.titulo || '').localeCompare(b.titulo || '', 'pt-BR'));

  // Objetivos excluídos (ou que mudaram de tipo) saem dos vínculos.
  for (const p of projetos) {
    const validos = p.vinculos.filter((v) => porId.has(v.objetivoId));
    if (validos.length !== p.vinculos.length) { p.vinculos = validos; Object.assign(p, await salvar('projetos', p)); }
  }

  atual = projetos.find((p) => p.id === id) || null;
  const escolhido = Boolean(atual);
  if (!atual) atual = projetos[0] || null;

  if (!projetos.length) {
    el.innerHTML = comecar();
    el.querySelector('[data-acao="novo-projeto"]').addEventListener('click', () => editarProjeto(null));
    return;
  }
  el.innerHTML = `
    <div class="ck-layout ${escolhido ? 'com-selecao' : ''}" id="pq">
      <nav class="ck-objetivos" id="pq-lista" aria-label="Escolha o projeto"></nav>
      <div class="ck-detalhe" id="pq-detalhe"></div>
    </div>`;
  desenharLista();
  desenharDetalhe();
  ligarEventos(el.querySelector('#pq'));
}

function comecar() {
  return `
    <section class="cartao pl-comecar">
      <h2>Seu projeto de pesquisa</h2>
      <ol class="pl-passos">
        <li><strong>Registre cada versão</strong> do projeto com a data e um comentário sobre o que mudou
          (e, se quiser, o link do arquivo no Drive ou onde você guarda).</li>
        <li>Anote <strong>ideias de recorte</strong> e o <strong>feedback</strong> de quem leu — orientador, colegas, banca.</li>
        <li><strong>Vincule o projeto aos objetivos</strong>: um mesmo projeto pode servir a vários mestrados,
          com o que muda para cada programa e a versão enviada a cada um.</li>
      </ol>
      ${objetivos.length ? '' : `<p class="mudo pequeno">Para vincular, cadastre antes uma candidatura a mestrado ou um tema livre em
        <a href="#/objetivos">Objetivos</a>. Dá para criar o projeto agora e vincular depois.</p>`}
      <div class="botoes"><button type="button" class="botao primario" data-acao="novo-projeto">${ICONES.mais} Criar projeto</button></div>
    </section>`;
}

/* ------------------------------------------------------------------------
 * Pequenas peças
 * ---------------------------------------------------------------------- */

const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const cssValor = (v) => (window.CSS && CSS.escape ? CSS.escape(v) : String(v).replace(/["\\]/g, '\\$&'));
const linkProjeto = (p) => `#/pesquisa/projeto/${encodeURIComponent(p.id)}`;

function etiquetaPrazo(o) {
  const dias = diasAte(o.prazo);
  if (dias === null) return '';
  return `<span class="etiqueta ${classeAlerta(dias)}">${esc(ROTULO_PRAZO[o.tipo])}: ${esc(textoContagem(dias))}</span>`;
}

function opcoes(obj, valor) {
  return Object.entries(obj).map(([v, r]) => `<option value="${v}" ${valor === v ? 'selected' : ''}>${esc(r)}</option>`).join('');
}

function opcoesVersao(p, valor) {
  return `<option value="" ${!valor ? 'selected' : ''}>Versão: não definida</option>`
    + versoesOrdenadas(p).map((v) => `<option value="${esc(v.id)}" ${v.id === valor ? 'selected' : ''}>${esc(v.nome)}${v.data ? ` · ${esc(formatarData(v.data))}` : ''}</option>`).join('');
}

/* ------------------------------------------------------------------------
 * Lista de projetos
 * ---------------------------------------------------------------------- */

function desenharLista() {
  raiz.querySelector('#pq-lista').innerHTML = projetos.map((p) => {
    const va = versaoAtual(p);
    const n = p.vinculos.length;
    return `
      <a class="cartao ck-obj pq-proj" href="${linkProjeto(p)}" ${p === atual ? 'aria-current="true"' : ''}>
        <span class="etiquetas">
          ${va ? `<span class="etiqueta acento">${esc(va.nome)}${va.data ? ` · ${esc(formatarData(va.data))}` : ''}</span>` : '<span class="etiqueta">sem versão</span>'}
        </span>
        <strong class="ck-obj-nome">${esc(p.titulo || 'Projeto sem título')}</strong>
        <span class="mudo pequeno">${n ? `Serve a ${plural(n, 'objetivo', 'objetivos')}` : 'Ainda sem objetivo vinculado'}</span>
      </a>`;
  }).join('') + `
    <button type="button" class="botao fantasma pq-novo-projeto" data-acao="novo-projeto">${ICONES.mais} Novo projeto</button>`;
}

/* ------------------------------------------------------------------------
 * Projeto escolhido
 * ---------------------------------------------------------------------- */

function desenharDetalhe(foco = '') {
  const p = atual;
  const va = versaoAtual(p);
  const escolhidos = p.recortes.filter((r) => r.situacao === 'escolhido').length;
  const abertos = p.feedbacks.filter((f) => !f.resolvido).length;
  const alvo = raiz.querySelector('#pq-detalhe');
  alvo.innerHTML = `
    <a class="botao fantasma ck-voltar" href="#/pesquisa/projeto">${ICONES.anterior} Todos os projetos</a>

    <section class="cartao ck-cabeca">
      <div class="etiquetas">
        ${va ? `<span class="etiqueta acento">Versão atual: ${esc(va.nome)}</span>` : '<span class="etiqueta confirmar">nenhuma versão registrada</span>'}
        <span class="etiqueta">${plural(p.vinculos.length, 'objetivo', 'objetivos')}</span>
        ${escolhidos ? `<span class="etiqueta ok">${plural(escolhidos, 'recorte escolhido', 'recortes escolhidos')}</span>` : ''}
        ${abertos ? `<span class="etiqueta alerta">${plural(abertos, 'feedback a resolver', 'feedbacks a resolver')}</span>` : ''}
      </div>
      <div>
        <h2>${esc(p.titulo || 'Projeto sem título')}</h2>
        ${p.pergunta ? `<p class="mudo pq-pergunta">${esc(p.pergunta)}</p>` : ''}
      </div>
      ${p.notas ? `<p class="pequeno ck-nota">${esc(p.notas)}</p>` : ''}
      <div class="botoes">
        <button type="button" class="botao" data-acao="editar-projeto" data-foco="editar-projeto">${ICONES.lapis} Editar projeto</button>
      </div>
    </section>

    <div class="ck-secoes">
      ${secaoVinculos(p)}
      ${secaoVersoes(p)}
      ${secaoRecortes(p)}
      ${secaoFeedback(p)}
    </div>`;

  if (foco) alvo.querySelector(`[data-foco="${cssValor(foco)}"]`)?.focus({ preventScroll: true });
}

function cabecaSecao(id, titulo, contagem, dica) {
  return `
    <header class="ck-secao-topo">
      <h3 id="${id}">${esc(titulo)}</h3>
      ${contagem}
    </header>
    <p class="mudo pequeno ck-dica">${esc(dica)}</p>`;
}

/* Objetivos que usam o projeto -------------------------------------------- */

function secaoVinculos(p) {
  const livres = objetivos.filter((o) => !p.vinculos.some((v) => v.objetivoId === o.id));
  const enviados = p.vinculos.filter((v) => v.situacao === 'enviado').length;
  const blocos = p.vinculos.map((v) => {
    const o = porId.get(v.objetivoId);
    const versao = p.versoes.find((x) => x.id === v.versaoId);
    return `
      <div class="pq-vinculo g-${grupoDe(o)}">
        <div class="pq-vinculo-topo">
          <a class="pq-vinculo-nome" href="#/objetivos/${encodeURIComponent(o.id)}/pesquisa/${encodeURIComponent(p.id)}"
             title="Abrir o cadastro do objetivo">${esc(nomeCurto(o))}</a>
          <button type="button" class="botao icone fantasma" data-vinculo="${esc(o.id)}" data-foco="vinculo|${esc(o.id)}"
            aria-label="Editar a adaptação para ${esc(nomeCurto(o))}">${ICONES.lapis}</button>
        </div>
        <div class="etiquetas">
          <span class="etiqueta tipo-${o.tipo}">${esc(TIPOS_CURTOS[o.tipo])}</span>
          ${etiquetaPrazo(o)}
        </div>
        <div class="pq-vinculo-campos">
          <label class="ck-carta"><span class="oculto-visual">Situação do projeto para ${esc(nomeCurto(o))}</span>
            <select class="pq-sit-${esc(v.situacao)}" data-vinculo-sit="${esc(o.id)}" data-foco="vsit|${esc(o.id)}">${opcoes(SITUACOES_VINCULO, v.situacao)}</select></label>
          <label class="ck-carta"><span class="oculto-visual">Versão usada para ${esc(nomeCurto(o))}</span>
            <select data-vinculo-versao="${esc(o.id)}" data-foco="vver|${esc(o.id)}" ${p.versoes.length ? '' : 'disabled'}>${opcoesVersao(p, versao ? v.versaoId : '')}</select></label>
        </div>
        ${v.adaptacao
          ? `<p class="pequeno ck-nota pq-adaptacao"><strong>O que muda:</strong> ${esc(v.adaptacao)}</p>`
          : `<p class="mudo pequeno">Sem anotação do que muda para este programa. <button type="button" class="botao-texto" data-vinculo="${esc(o.id)}">Anotar</button></p>`}
      </div>`;
  }).join('');

  return `
    <section class="cartao ck-secao larga" aria-labelledby="pq-sec-vinculos">
      ${cabecaSecao('pq-sec-vinculos', 'Objetivos que usam este projeto',
        p.vinculos.length ? `<span class="etiqueta ${enviados === p.vinculos.length ? 'ok' : ''}">${enviados}/${p.vinculos.length} enviados</span>` : '',
        'Um mesmo projeto pode servir a vários programas. Anote o que muda em cada um (linha de pesquisa, tamanho, normas, foco) e qual versão foi enviada.')}
      ${blocos ? `<div class="pq-vinculos">${blocos}</div>` : '<p class="mudo pequeno ck-nada">Nenhum objetivo vinculado ainda.</p>'}
      ${livres.length ? `
        <form class="pq-vincular" novalidate>
          <label class="campo"><span class="oculto-visual">Objetivo para vincular</span>
            <select name="objetivo" data-foco="vincular">
              ${livres.map((o) => `<option value="${esc(o.id)}">${esc(nomeCurto(o))} (${esc(TIPOS_CURTOS[o.tipo])})</option>`).join('')}
            </select></label>
          <button type="submit" class="botao">${ICONES.mais} Vincular</button>
        </form>`
      : `<p class="mudo pequeno">${objetivos.length
        ? 'Todos os seus objetivos de mestrado e tema livre já estão vinculados.'
        : 'Cadastre uma candidatura a mestrado ou um tema livre em <a href="#/objetivos">Objetivos</a> para vincular.'}</p>`}
    </section>`;
}

/* Versões ------------------------------------------------------------------ */

function secaoVersoes(p) {
  const va = versaoAtual(p);
  const itens = versoesOrdenadas(p).map((v) => {
    const link = linkSeguro(v.link);
    const usadaEm = p.vinculos.filter((x) => x.versaoId === v.id).map((x) => nomeCurto(porId.get(x.objetivoId)));
    return `
      <li class="ck-item sem-marca">
        <div class="ck-texto">
          <span class="ck-titulo"><strong>${esc(v.nome)}</strong></span>
          ${v.comentario ? `<span class="ck-nota mudo pequeno">${esc(v.comentario)}</span>` : ''}
          <span class="etiquetas ck-meta">
            ${v.data ? `<span class="etiqueta">${esc(formatarData(v.data))}</span>` : ''}
            ${v === va ? '<span class="etiqueta acento">atual</span>' : ''}
            ${usadaEm.length ? `<span class="etiqueta ok pq-quebra" title="Versão usada em">${esc(usadaEm.join(', '))}</span>` : ''}
          </span>
        </div>
        <div class="pl-acoes">
          ${link ? `<a class="botao icone fantasma" href="${esc(link)}" target="_blank" rel="noopener noreferrer" aria-label="Abrir o arquivo de ${esc(v.nome)}" title="Abrir o arquivo">${ICONES.externo}</a>` : ''}
          <button type="button" class="botao icone fantasma" data-versao="${esc(v.id)}" data-foco="versao|${esc(v.id)}"
            aria-label="Editar ${esc(v.nome)}">${ICONES.lapis}</button>
        </div>
      </li>`;
  }).join('');
  return `
    <section class="cartao ck-secao" aria-labelledby="pq-sec-versoes">
      ${cabecaSecao('pq-sec-versoes', 'Versões', p.versoes.length ? `<span class="etiqueta">${p.versoes.length}</span>` : '',
        'Cada versão com a data e o que mudou. O arquivo fica onde você guarda: cole o link no lápis, se quiser.')}
      ${itens ? `<ul class="ck-itens">${itens}</ul>` : '<p class="mudo pequeno ck-nada">Nenhuma versão registrada ainda.</p>'}
      <form class="ck-novo" data-novo="versao" novalidate>
        <input type="text" name="texto" placeholder="${esc(proximoNomeVersao(p))} — o que mudou…" aria-label="Comentário da nova versão (data de hoje)" data-foco="novo|versao">
        <button type="submit" class="botao icone" aria-label="Registrar nova versão">${ICONES.mais}</button>
      </form>
    </section>`;
}

/* Ideias de recorte -------------------------------------------------------- */

function secaoRecortes(p) {
  const ordem = { escolhido: 0, ideia: 1, descartado: 2 };
  const lista = [...p.recortes].sort((a, b) => (ordem[a.situacao] ?? 1) - (ordem[b.situacao] ?? 1));
  const itens = lista.map((r) => `
    <li class="ck-item sem-marca ${r.situacao === 'descartado' ? 'feito' : ''} ${r.situacao === 'escolhido' ? 'pq-escolhido' : ''}">
      <div class="ck-texto">
        <span class="ck-titulo">${esc(r.texto)}</span>
        ${r.nota ? `<span class="ck-nota mudo pequeno">${esc(r.nota)}</span>` : ''}
        <span class="etiquetas ck-meta">
          <label class="ck-carta"><span class="oculto-visual">Situação do recorte ${esc(r.texto)}</span>
            <select class="pq-rec-${esc(r.situacao)}" data-recorte-sit="${esc(r.id)}" data-foco="rsit|${esc(r.id)}">${opcoes(SITUACOES_RECORTE, r.situacao)}</select></label>
        </span>
      </div>
      <button type="button" class="botao icone fantasma" data-recorte="${esc(r.id)}" data-foco="recorte|${esc(r.id)}"
        aria-label="Editar o recorte ${esc(r.texto)}">${ICONES.lapis}</button>
    </li>`).join('');
  const escolhidos = p.recortes.filter((r) => r.situacao === 'escolhido').length;
  return `
    <section class="cartao ck-secao" aria-labelledby="pq-sec-recortes">
      ${cabecaSecao('pq-sec-recortes', 'Ideias de recorte',
        p.recortes.length ? `<span class="etiqueta ${escolhidos ? 'ok' : ''}">${escolhidos ? `${escolhidos} escolhido${escolhidos === 1 ? '' : 's'}` : p.recortes.length}</span>` : '',
        'Período, lugar, fontes, grupo, abordagem… Marque a que escolheu e as que descartou.')}
      ${itens ? `<ul class="ck-itens">${itens}</ul>` : '<p class="mudo pequeno ck-nada">Nenhuma ideia anotada ainda.</p>'}
      <form class="ck-novo" data-novo="recorte" novalidate>
        <input type="text" name="texto" placeholder="Nova ideia de recorte…" aria-label="Nova ideia de recorte" data-foco="novo|recorte">
        <button type="submit" class="botao icone" aria-label="Adicionar ideia">${ICONES.mais}</button>
      </form>
    </section>`;
}

/* Feedback ----------------------------------------------------------------- */

function secaoFeedback(p) {
  const lista = [...p.feedbacks].sort((a, b) => Number(a.resolvido) - Number(b.resolvido) || (b.data || '').localeCompare(a.data || ''));
  const itens = lista.map((f) => `
    <li class="ck-item ${f.resolvido ? 'feito' : ''}">
      <span class="ck-marca"><input type="checkbox" id="pq-f-${esc(f.id)}" data-feedback-ok="${esc(f.id)}"
        data-foco="fok|${esc(f.id)}" ${f.resolvido ? 'checked' : ''} aria-describedby="pq-f-meta-${esc(f.id)}"></span>
      <div class="ck-texto">
        <label class="ck-titulo" for="pq-f-${esc(f.id)}">${esc(f.texto)}</label>
        <span class="etiquetas ck-meta" id="pq-f-meta-${esc(f.id)}">
          ${f.quem ? `<span class="etiqueta">${esc(f.quem)}</span>` : ''}
          ${f.data ? `<span class="etiqueta">${esc(formatarData(f.data))}</span>` : ''}
          ${f.resolvido ? '<span class="etiqueta ok">resolvido</span>' : ''}
        </span>
      </div>
      <button type="button" class="botao icone fantasma" data-feedback="${esc(f.id)}" data-foco="feedback|${esc(f.id)}"
        aria-label="Editar o feedback">${ICONES.lapis}</button>
    </li>`).join('');
  const abertos = p.feedbacks.filter((f) => !f.resolvido).length;
  return `
    <section class="cartao ck-secao" aria-labelledby="pq-sec-feedback">
      ${cabecaSecao('pq-sec-feedback', 'Feedback',
        p.feedbacks.length ? `<span class="etiqueta ${abertos ? 'alerta' : 'ok'}">${abertos ? `${abertos} a resolver` : 'tudo resolvido'}</span>` : '',
        'O que orientador, colegas ou banca disseram. Marque quando já tiver resolvido no texto.')}
      ${itens ? `<ul class="ck-itens">${itens}</ul>` : '<p class="mudo pequeno ck-nada">Nenhum feedback anotado ainda.</p>'}
      <form class="pq-novo-feedback" data-novo="feedback" novalidate>
        <input type="text" name="texto" placeholder="O que disseram…" aria-label="Novo feedback" data-foco="novo|feedback">
        <input type="text" name="quem" placeholder="Quem" aria-label="Quem deu o feedback">
        <button type="submit" class="botao icone" aria-label="Adicionar feedback">${ICONES.mais}</button>
      </form>
    </section>`;
}

/* ------------------------------------------------------------------------
 * Ações
 * ---------------------------------------------------------------------- */

/** Salva o projeto atual e redesenha, devolvendo o foco ao mesmo lugar. */
async function gravar(foco = '', aviso = '') {
  try {
    Object.assign(atual, await salvar('projetos', atual));
  } catch (e) {
    avisar('Não foi possível salvar: ' + e.message, 5000);
    return;
  }
  if (!raiz.querySelector('#pq-detalhe')) return; // já foi para outra tela
  desenharLista();
  desenharDetalhe(foco);
  if (aviso) avisar(aviso);
}

const acharVinculo = (id) => atual.vinculos.find((v) => v.objetivoId === id);

function ligarEventos(area) {
  area.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.acao === 'novo-projeto') { editarProjeto(null); return; }
    if (b.dataset.acao === 'editar-projeto') { editarProjeto(atual); return; }
    if (b.dataset.versao) { const v = atual.versoes.find((x) => x.id === b.dataset.versao); if (v) editarVersao(v); return; }
    if (b.dataset.recorte) { const r = atual.recortes.find((x) => x.id === b.dataset.recorte); if (r) editarRecorte(r); return; }
    if (b.dataset.feedback) { const f = atual.feedbacks.find((x) => x.id === b.dataset.feedback); if (f) editarFeedback(f); return; }
    if (b.dataset.vinculo) { const v = acharVinculo(b.dataset.vinculo); if (v) editarVinculo(v); }
  });

  area.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.feedbackOk) {
      const f = atual.feedbacks.find((x) => x.id === t.dataset.feedbackOk);
      if (f) { f.resolvido = t.checked; gravar(`fok|${f.id}`); }
    } else if (t.dataset.recorteSit) {
      const r = atual.recortes.find((x) => x.id === t.dataset.recorteSit);
      if (r) { r.situacao = t.value; gravar(`rsit|${r.id}`); }
    } else if (t.dataset.vinculoSit) {
      const v = acharVinculo(t.dataset.vinculoSit);
      if (v) { v.situacao = t.value; gravar(`vsit|${v.objetivoId}`); }
    } else if (t.dataset.vinculoVersao !== undefined && t.dataset.vinculoVersao) {
      const v = acharVinculo(t.dataset.vinculoVersao);
      if (v) { v.versaoId = t.value; gravar(`vver|${v.objetivoId}`); }
    }
  });

  area.addEventListener('submit', (e) => {
    e.preventDefault();
    const form = e.target;
    if (form.matches('.pq-vincular')) {
      const id = form.elements.objetivo.value;
      if (!porId.has(id) || acharVinculo(id)) return;
      atual.vinculos = [...atual.vinculos, { objetivoId: id, situacao: 'adaptar', versaoId: '', adaptacao: '' }];
      gravar('vincular', `Vinculado a ${nomeCurto(porId.get(id))}.`);
      return;
    }
    const tipo = form.dataset.novo;
    const texto = form.elements.texto.value.trim();
    const textoHoje = paraTexto(hoje());
    if (tipo === 'versao') {
      // A versão pode ser registrada sem comentário (só com a data de hoje).
      atual.versoes = [...atual.versoes, { id: novoId(), nome: proximoNomeVersao(atual), data: textoHoje, comentario: texto, link: '' }];
      gravar('novo|versao', 'Versão registrada com a data de hoje. Toque no lápis para colar o link do arquivo.');
      return;
    }
    if (!texto) { avisar('Escreva antes de adicionar.'); form.elements.texto.focus(); return; }
    if (tipo === 'recorte') {
      atual.recortes = [...atual.recortes, { id: novoId(), texto, situacao: 'ideia', nota: '' }];
      gravar('novo|recorte');
    } else if (tipo === 'feedback') {
      atual.feedbacks = [...atual.feedbacks, { id: novoId(), data: textoHoje, quem: form.elements.quem.value.trim(), texto, resolvido: false }];
      gravar('novo|feedback');
    }
  });
}

/* Diálogos ------------------------------------------------------------------ */

/** Monta um diálogo pequeno de edição com Excluir / Cancelar / Salvar. */
function dialogoEdicao({ titulo, corpo, rotuloExcluir = 'Excluir', aoExcluir, aoSalvar }) {
  const d = abrirDialogo(`
    <form method="dialog" novalidate>
      <div class="dialogo-corpo">
        <h2>${esc(titulo)}</h2>
        <div class="form-grade" style="margin-top:14px">${corpo}</div>
      </div>
      <div class="dialogo-rodape">
        ${aoExcluir ? `<button type="button" class="botao perigo" id="excluir">${ICONES.lixeira} ${esc(rotuloExcluir)}</button>` : ''}
        <div class="botoes">
          <button type="button" class="botao" id="cancelar">Cancelar</button>
          <button type="submit" class="botao primario">Salvar</button>
        </div>
      </div>
    </form>`);
  d.classList.add('pequeno');
  const form = d.querySelector('form');
  d.querySelector('#cancelar').addEventListener('click', () => d.close());
  d.querySelector('#excluir')?.addEventListener('click', () => aoExcluir(d));
  form.addEventListener('submit', (e) => { e.preventDefault(); aoSalvar(new FormData(form), form, d); });
  return d;
}

function editarProjeto(p) {
  const novo = !p;
  const base = p || projetoEmBranco();
  const d = dialogoEdicao({
    titulo: novo ? 'Novo projeto de pesquisa' : 'Editar projeto',
    corpo: `
      <label class="campo largo"><span>Título (provisório serve) *</span>
        <input type="text" name="titulo" value="${esc(base.titulo)}" required></label>
      <label class="campo largo"><span>Tema e pergunta de pesquisa</span>
        <textarea name="pergunta" rows="3">${esc(base.pergunta)}</textarea>
        <small>Em uma ou duas frases: o que você quer saber e por quê.</small></label>
      <label class="campo largo"><span>Notas</span>
        <textarea name="notas" rows="3">${esc(base.notas)}</textarea></label>
      ${novo && objetivos.length ? `
        <fieldset class="pl-escolha largo">
          <legend>Objetivos que vão usar este projeto</legend>
          ${objetivos.map((o) => `
            <label class="pl-opcao g-${grupoDe(o)}">
              <input type="checkbox" name="objetivo" value="${esc(o.id)}">
              <span class="pl-opcao-texto"><strong>${esc(nomeCurto(o))}</strong>
                <span class="etiquetas"><span class="etiqueta tipo-${o.tipo}">${esc(TIPOS_CURTOS[o.tipo])}</span>${etiquetaPrazo(o)}</span></span>
            </label>`).join('')}
        </fieldset>` : ''}`,
    aoExcluir: novo ? null : async (dlg) => {
      const ok = await confirmar({
        titulo: 'Excluir este projeto?',
        texto: `"${base.titulo}", com as versões, recortes e feedbacks anotados, será apagado. Isso não pode ser desfeito.`,
        botao: 'Excluir', perigo: true,
      });
      if (!ok) return;
      await excluir('projetos', base.id);
      dlg.close();
      avisar('Projeto excluído.');
      if (location.hash === '#/pesquisa/projeto') desenhar(raiz); else location.hash = '#/pesquisa/projeto';
    },
    aoSalvar: async (f, form, dlg) => {
      const titulo = String(f.get('titulo') || '').trim();
      if (!titulo) { avisar('Dê um título ao projeto.'); form.elements.titulo.focus(); return; }
      const dados = { titulo, pergunta: String(f.get('pergunta') || '').trim(), notas: String(f.get('notas') || '').trim() };
      dlg.close();
      if (novo) {
        const vinculos = f.getAll('objetivo').map((id) => ({ objetivoId: String(id), situacao: 'adaptar', versaoId: '', adaptacao: '' }));
        try {
          const salvo = await salvar('projetos', { ...projetoEmBranco(), ...dados, vinculos });
          avisar('Projeto criado.');
          const destino = linkProjeto(salvo);
          if (location.hash === destino) desenhar(raiz, salvo.id); else location.hash = destino;
        } catch (erro) {
          avisar('Não foi possível salvar: ' + erro.message, 5000);
        }
        return;
      }
      Object.assign(atual, dados);
      gravar('editar-projeto', 'Projeto salvo.');
    },
  });
  return d;
}

function editarVersao(v) {
  const link = linkSeguro(v.link);
  dialogoEdicao({
    titulo: 'Editar versão',
    corpo: `
      <label class="campo"><span>Nome *</span>
        <input type="text" name="nome" value="${esc(v.nome)}" required></label>
      <label class="campo"><span>Data</span>
        <input type="date" name="data" value="${esc(v.data)}"></label>
      <label class="campo largo"><span>Comentário</span>
        <textarea name="comentario" rows="3">${esc(v.comentario)}</textarea>
        <small>O que mudou, para quem foi enviada, o que falta.</small></label>
      <div class="campo largo"><span>Link do arquivo (opcional)</span>
        <div style="display:flex;gap:8px">
          <input type="url" name="link" value="${esc(v.link)}" placeholder="https://… (Drive, OneDrive…)" style="flex:1" aria-label="Link do arquivo">
          ${link ? `<a class="botao icone" href="${esc(link)}" target="_blank" rel="noopener noreferrer" aria-label="Abrir link">${ICONES.externo}</a>` : ''}
        </div>
        <small>O app não guarda o arquivo em si, só o link para ele.</small></div>`,
    aoExcluir: async (dlg) => {
      const ok = await confirmar({ titulo: 'Excluir esta versão?', texto: `"${v.nome}" sairá da lista (o arquivo em si não é apagado).`, botao: 'Excluir', perigo: true });
      if (!ok) return;
      atual.versoes = atual.versoes.filter((x) => x.id !== v.id);
      atual.vinculos.forEach((x) => { if (x.versaoId === v.id) x.versaoId = ''; });
      dlg.close();
      gravar('', 'Versão excluída.');
    },
    aoSalvar: (f, form, dlg) => {
      const nome = String(f.get('nome') || '').trim();
      if (!nome) { avisar('Dê um nome à versão.'); form.elements.nome.focus(); return; }
      const novoLink = String(f.get('link') || '').trim();
      if (novoLink && !linkSeguro(novoLink)) { avisar('O link precisa começar com http:// ou https://'); form.elements.link.focus(); return; }
      Object.assign(v, { nome, data: String(f.get('data') || ''), comentario: String(f.get('comentario') || '').trim(), link: novoLink });
      dlg.close();
      gravar(`versao|${v.id}`, 'Versão salva.');
    },
  });
}

function editarRecorte(r) {
  dialogoEdicao({
    titulo: 'Editar ideia de recorte',
    corpo: `
      <label class="campo largo"><span>Recorte *</span>
        <input type="text" name="texto" value="${esc(r.texto)}" required></label>
      <label class="campo"><span>Situação</span>
        <select name="situacao">${opcoes(SITUACOES_RECORTE, r.situacao)}</select></label>
      <label class="campo largo"><span>Nota</span>
        <textarea name="nota" rows="3">${esc(r.nota)}</textarea>
        <small>Prós e contras, fontes disponíveis, por que escolheu ou descartou.</small></label>`,
    aoExcluir: async (dlg) => {
      const ok = await confirmar({ titulo: 'Excluir esta ideia?', texto: `"${r.texto}" sairá da lista.`, botao: 'Excluir', perigo: true });
      if (!ok) return;
      atual.recortes = atual.recortes.filter((x) => x.id !== r.id);
      dlg.close();
      gravar('', 'Ideia excluída.');
    },
    aoSalvar: (f, form, dlg) => {
      const texto = String(f.get('texto') || '').trim();
      if (!texto) { avisar('Escreva o recorte.'); form.elements.texto.focus(); return; }
      Object.assign(r, { texto, situacao: String(f.get('situacao')), nota: String(f.get('nota') || '').trim() });
      dlg.close();
      gravar(`recorte|${r.id}`, 'Ideia salva.');
    },
  });
}

function editarFeedback(fb) {
  dialogoEdicao({
    titulo: 'Editar feedback',
    corpo: `
      <label class="campo largo"><span>O que disseram *</span>
        <textarea name="texto" rows="4" required>${esc(fb.texto)}</textarea></label>
      <label class="campo"><span>Quem</span>
        <input type="text" name="quem" value="${esc(fb.quem)}" placeholder="Ex.: orientador, colega"></label>
      <label class="campo"><span>Data</span>
        <input type="date" name="data" value="${esc(fb.data)}"></label>
      <label class="marcar"><input type="checkbox" name="resolvido" ${fb.resolvido ? 'checked' : ''}> Já resolvido no texto</label>`,
    aoExcluir: async (dlg) => {
      const ok = await confirmar({ titulo: 'Excluir este feedback?', texto: 'Ele sairá da lista.', botao: 'Excluir', perigo: true });
      if (!ok) return;
      atual.feedbacks = atual.feedbacks.filter((x) => x.id !== fb.id);
      dlg.close();
      gravar('', 'Feedback excluído.');
    },
    aoSalvar: (f, form, dlg) => {
      const texto = String(f.get('texto') || '').trim();
      if (!texto) { avisar('Escreva o feedback.'); form.elements.texto.focus(); return; }
      Object.assign(fb, { texto, quem: String(f.get('quem') || '').trim(), data: String(f.get('data') || ''), resolvido: f.get('resolvido') === 'on' });
      dlg.close();
      gravar(`feedback|${fb.id}`, 'Feedback salvo.');
    },
  });
}

function editarVinculo(v) {
  const o = porId.get(v.objetivoId);
  dialogoEdicao({
    titulo: `Projeto para ${nomeCurto(o)}`,
    rotuloExcluir: 'Desvincular',
    corpo: `
      <label class="campo"><span>Situação</span>
        <select name="situacao">${opcoes(SITUACOES_VINCULO, v.situacao)}</select></label>
      <label class="campo"><span>Versão usada</span>
        <select name="versao">${opcoesVersao(atual, v.versaoId)}</select></label>
      <label class="campo largo"><span>O que muda para este programa</span>
        <textarea name="adaptacao" rows="5">${esc(v.adaptacao)}</textarea>
        <small>Ex.: encaixar na linha de pesquisa X, limite de 10 páginas, citar docentes do programa, normas do edital.</small></label>`,
    aoExcluir: async (dlg) => {
      const ok = await confirmar({ titulo: 'Desvincular?', texto: `O projeto deixa de aparecer como usado em ${nomeCurto(o)}. A anotação de adaptação será apagada.`, botao: 'Desvincular', perigo: true });
      if (!ok) return;
      atual.vinculos = atual.vinculos.filter((x) => x !== v);
      dlg.close();
      gravar('vincular', 'Objetivo desvinculado.');
    },
    aoSalvar: (f, form, dlg) => {
      Object.assign(v, { situacao: String(f.get('situacao')), versaoId: String(f.get('versao') || ''), adaptacao: String(f.get('adaptacao') || '').trim() });
      dlg.close();
      gravar(`vinculo|${v.objetivoId}`, 'Adaptação salva.');
    },
  });
}
