/*
 * telas/checklist.js — Checklist de cada objetivo (etapa C).
 *
 *   Mestrado: documentos, taxas, cartas de recomendação e proficiência.
 *   Concurso: etapas do concurso e matérias do edital (assuntos de cada
 *             matéria, com progresso ponderado pelo peso).
 *   Tema livre: etapas.
 *
 * À esquerda (ou em cima, em telas estreitas) fica a lista de objetivos com
 * o progresso de cada um; ao lado, o checklist do objetivo escolhido.
 * O endereço "#/checklist/<id>" abre direto o checklist daquele objetivo.
 *
 * Cada marcação é salva NA HORA (não há botão Salvar nesta tela).
 * As regras (seções, lista sugerida, progresso) ficam em ../checklist.js.
 */
import { listar, salvar } from '../db.js';
import { esc, avisar, confirmar, abrirDialogo, classeAlerta, ICONES } from '../ui.js';
import { diasAte, formatarData, textoContagem } from '../datas.js';
import { TIPOS, TIPOS_CURTOS, ROTULO_PRAZO, normalizar, nomeCurto, grupoDe } from '../modelo.js';
import {
  secoesDoTipo, SITUACOES_CARTA, novoItem, itensDe, contar, progressoChecklist,
  materiasDoChecklist, progressoPonderado, dividirEmItens, sugestoesQueFaltam,
} from '../checklist.js';

// Matérias abertas (concursos), guardadas enquanto o app está aberto.
const abertas = new Set();

/** Texto de exemplo do campo "novo item" de cada seção. */
const EXEMPLOS = {
  documentos: 'Novo documento…',
  taxas: 'Nova taxa…',
  cartas: 'Nome de quem vai recomendar…',
  proficiencia: 'Novo passo…',
  etapas: 'Nova etapa…',
  materias: 'Novo assunto…',
};

/** Dica do campo "nota" no diálogo de edição. */
const DICAS_NOTA = {
  documentos: 'Ex.: autenticar em cartório, enviar em PDF, onde está guardado.',
  taxas: 'Ex.: valor, forma de pagamento, vencimento do boleto.',
  cartas: 'Ex.: e-mail, quando pediu, se o programa manda o link para a pessoa.',
  proficiencia: 'Ex.: exame aceito, nota mínima, validade do resultado.',
  etapas: 'Ex.: o que fazer, onde, links.',
  materias: 'Ex.: material usado, dúvidas, o que revisar.',
};

let raiz = null;
let objetivos = [];
let atual = null;

export async function desenhar(el) {
  raiz = el;
  objetivos = (await listar('objetivos')).map(normalizar).sort(ordenar);
  const [, , idBruto] = location.hash.split('/');
  const id = idBruto ? decodeURIComponent(idBruto) : '';
  atual = objetivos.find((o) => o.id === id) || null;
  const escolhido = Boolean(atual);
  // Em telas largas, sem escolha, mostra o primeiro objetivo ao lado da lista.
  if (!atual) atual = objetivos[0] || null;

  el.innerHTML = `
    <header class="cabecalho">
      <div>
        <h1>Checklist</h1>
        <p class="mudo">Documentos, taxas, cartas e proficiência dos mestrados; etapas e matérias dos concursos.</p>
      </div>
    </header>
    ${objetivos.length ? `
      <div class="ck-layout ${escolhido ? 'com-selecao' : ''}" id="ck">
        <nav class="ck-objetivos" id="ck-objetivos" aria-label="Escolha o objetivo"></nav>
        <div class="ck-detalhe" id="ck-detalhe"></div>
      </div>` : `
      <div class="vazio">Nenhum objetivo cadastrado ainda.<br>
        Em <a href="#/objetivos">Objetivos</a>, cadastre o primeiro — o checklist dele aparece aqui.</div>`}`;
  if (!objetivos.length) return;

  desenharLista();
  desenharDetalhe();
  ligarEventos(el.querySelector('#ck'));
}

/** Mesma ordem da tela Objetivos: prazos futuros mais próximos primeiro. */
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

/* ------------------------------------------------------------------------
 * Pequenas peças
 * ---------------------------------------------------------------------- */

function barra(pct, rotulo, classe = '') {
  return `<div class="barra ${classe}" role="progressbar" aria-valuemin="0" aria-valuemax="100"
    aria-valuenow="${pct}" aria-label="${esc(rotulo)}"><span style="width:${pct}%"></span></div>`;
}

const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

/** Seletor CSS seguro para um valor qualquer (nomes de matéria podem ter aspas). */
const cssValor = (v) => (window.CSS && CSS.escape ? CSS.escape(v) : String(v).replace(/["\\]/g, '\\$&'));

/* ------------------------------------------------------------------------
 * Lista de objetivos
 * ---------------------------------------------------------------------- */

function desenharLista() {
  const area = raiz.querySelector('#ck-objetivos');
  area.innerHTML = objetivos.map((o) => {
    const p = progressoChecklist(o);
    return `
      <a class="cartao ck-obj g-${grupoDe(o)}" href="#/checklist/${encodeURIComponent(o.id)}"
         ${o === atual ? 'aria-current="true"' : ''}>
        <span class="etiquetas">
          <span class="etiqueta tipo-${o.tipo}">${esc(TIPOS_CURTOS[o.tipo])}</span>
          ${p.total && p.feitos === p.total ? '<span class="etiqueta ok">completo</span>' : ''}
        </span>
        <strong class="ck-obj-nome">${esc(nomeCurto(o))}</strong>
        ${barra(p.pct, `Progresso do checklist de ${nomeCurto(o)}`)}
        <span class="mudo pequeno">${p.total ? `${p.feitos} de ${plural(p.total, 'item', 'itens')} · ${p.pct}%` : 'Checklist vazio'}</span>
      </a>`;
  }).join('');
}

/* ------------------------------------------------------------------------
 * Checklist do objetivo escolhido
 * ---------------------------------------------------------------------- */

function desenharDetalhe(foco = '') {
  const o = atual;
  const alvo = raiz.querySelector('#ck-detalhe');
  const p = progressoChecklist(o);
  const vazio = !(o.checklist || []).length;
  const faltam = sugestoesQueFaltam(o).length;
  const temSugerido = (o.checklist || []).some((i) => i.sugerido);
  const dias = diasAte(o.prazo);
  const subtitulo = o.tipo === 'livre' ? '' : o.instituicao;

  alvo.innerHTML = `
    <a class="botao fantasma ck-voltar" href="#/checklist">${ICONES.anterior} Todos os objetivos</a>

    <section class="cartao ck-cabeca">
      <div class="etiquetas">
        <span class="etiqueta tipo-${o.tipo}">${esc(TIPOS[o.tipo])}</span>
        ${o.aConfirmar ? '<span class="etiqueta confirmar">a confirmar</span>' : ''}
        ${dias !== null ? `<span class="etiqueta ${classeAlerta(dias)}">${esc(ROTULO_PRAZO[o.tipo])}: ${esc(textoContagem(dias))}</span>` : ''}
      </div>
      <div>
        <h2>${esc(o.nome)}</h2>
        ${subtitulo ? `<p class="mudo">${esc(subtitulo)}</p>` : ''}
      </div>
      <div class="ck-progresso">
        ${barra(p.pct, 'Progresso do checklist', 'grande')}
        <p class="pequeno"><strong>${p.pct}%</strong>
          <span class="mudo">· ${p.total ? `${p.feitos} de ${plural(p.total, 'item feito', 'itens feitos')}` : 'nenhum item ainda'}</span></p>
      </div>
      ${temSugerido ? '<p class="pequeno ck-aviso">Os itens sugeridos são genéricos: confira cada um no edital e apague o que não se aplica.</p>' : ''}
      <div class="botoes">
        ${faltam && !vazio ? `<button type="button" class="botao" data-acao="sugeridas">${ICONES.mais} Itens sugeridos (${faltam})</button>` : ''}
        <a class="botao fantasma" href="#/objetivos/${encodeURIComponent(o.id)}/checklist">${ICONES.lapis} Editar objetivo</a>
      </div>
    </section>

    ${vazio && faltam ? `
      <section class="cartao ck-comecar">
        <h3>Começar com a lista sugerida?</h3>
        <p class="mudo pequeno">São ${faltam} itens comuns em ${esc(TIPOS[o.tipo].toLowerCase())}${o.tipo === 'mestrado' ? (o.regiao === 'exterior' ? ' no exterior' : ' no Brasil') : ''}.
          Dá para editar ou apagar cada um depois. Ou adicione seus próprios itens ${secoesDoTipo(o.tipo).length > 1 ? 'nas seções abaixo' : 'na seção abaixo'}.</p>
        <div class="botoes"><button type="button" class="botao primario" data-acao="sugeridas">Usar a lista sugerida</button></div>
      </section>` : ''}

    <div class="ck-secoes">
      ${secoesDoTipo(o.tipo).map((s) => (s.chave === 'materias' ? secaoMaterias(o, s) : secao(o, s))).join('')}
    </div>`;

  if (foco) {
    const el = alvo.querySelector(`[data-foco="${cssValor(foco)}"]`);
    el?.focus({ preventScroll: true });
  }
}

function secao(o, s) {
  const itens = itensDe(o, s.chave);
  const c = contar(itens);
  return `
    <section class="cartao ck-secao" aria-labelledby="sec-${s.chave}">
      <header class="ck-secao-topo">
        <h3 id="sec-${s.chave}">${esc(s.titulo)}</h3>
        ${c.total ? `<span class="etiqueta ${c.feitos === c.total ? 'ok' : ''}">${c.feitos}/${c.total}</span>` : ''}
      </header>
      <p class="mudo pequeno ck-dica">${esc(s.dica)}</p>
      ${listaItens(itens)}
      ${formNovo(s.chave)}
    </section>`;
}

function listaItens(itens) {
  if (!itens.length) return '<p class="mudo pequeno ck-nada">Nenhum item ainda.</p>';
  return `<ul class="ck-itens">${itens.map(linhaItem).join('')}</ul>`;
}

function linhaItem(i) {
  const carta = i.secao === 'cartas';
  const dias = diasAte(i.prazo);
  const prazo = dias === null ? ''
    : i.feito
      ? `<span class="etiqueta">${esc(formatarData(i.prazo))}</span>`
      : `<span class="etiqueta ${classeAlerta(dias)}">${esc(formatarData(i.prazo))} · ${esc(textoContagem(dias))}</span>`;
  const meta = `
    ${carta ? `
      <label class="ck-carta"><span class="oculto-visual">Situação da carta de ${esc(i.titulo)}</span>
        <select data-situacao="${esc(i.id)}" data-foco="sit|${esc(i.id)}">
          ${Object.entries(SITUACOES_CARTA).map(([v, r]) => `<option value="${v}" ${i.situacao === v ? 'selected' : ''}>${r}</option>`).join('')}
        </select></label>` : ''}
    ${prazo}
    ${i.sugerido ? '<span class="etiqueta confirmar">sugerido</span>' : ''}`;
  return `
    <li class="ck-item ${i.feito ? 'feito' : ''} ${carta ? 'carta' : ''}">
      ${carta ? '' : `
        <span class="ck-marca"><input type="checkbox" id="ck-${esc(i.id)}" data-marcar="${esc(i.id)}"
          data-foco="marcar|${esc(i.id)}" ${i.feito ? 'checked' : ''}></span>`}
      <div class="ck-texto">
        ${carta ? `<span class="ck-titulo">${esc(i.titulo)}</span>` : `<label class="ck-titulo" for="ck-${esc(i.id)}">${esc(i.titulo)}</label>`}
        ${i.nota ? `<span class="ck-nota mudo pequeno">${esc(i.nota)}</span>` : ''}
        ${meta.trim() ? `<span class="etiquetas ck-meta">${meta}</span>` : ''}
      </div>
      <button type="button" class="botao icone fantasma" data-editar="${esc(i.id)}" data-foco="editar|${esc(i.id)}"
        aria-label="Editar ${esc(i.titulo)}">${ICONES.lapis}</button>
    </li>`;
}

function formNovo(secaoChave, materia = '') {
  const foco = `novo|${secaoChave}|${materia}`;
  const rotulo = materia ? `Novo assunto de ${materia}` : EXEMPLOS[secaoChave].replace('…', '');
  return `
    <form class="ck-novo" data-secao="${esc(secaoChave)}" data-materia="${esc(materia)}" novalidate>
      <input type="text" name="titulo" placeholder="${esc(EXEMPLOS[secaoChave])}" aria-label="${esc(rotulo)}" data-foco="${esc(foco)}">
      <button type="submit" class="botao icone" aria-label="Adicionar">${ICONES.mais}</button>
      <button type="button" class="botao icone fantasma" data-colar aria-label="Colar vários de uma vez" title="Colar vários de uma vez">${ICONES.colar}</button>
    </form>`;
}

/** Concurso: um bloco que abre e fecha por matéria, com os assuntos dela. */
function secaoMaterias(o, s) {
  const materias = materiasDoChecklist(o);
  const ponderado = progressoPonderado(o);
  const blocos = materias.map((m) => {
    const itens = itensDe(o, 'materias', m.nome);
    const c = contar(itens);
    const aberta = abertas.has(`${o.id}|${m.nome}`);
    return `
      <details class="ck-materia" data-materia="${esc(m.nome)}" ${aberta ? 'open' : ''}>
        <summary>
          <span class="ck-materia-nome"><strong>${esc(m.nome)}</strong>
            <span class="mudo pequeno">${m.peso !== '' && m.peso != null ? `peso ${esc(m.peso)}` : 'sem peso'}${m.cadastrada ? '' : ' · fora do cadastro'}</span></span>
          ${barra(c.pct, `Assuntos estudados de ${m.nome}`)}
          <span class="pequeno ck-materia-conta ${c.total && c.feitos === c.total ? 'completo' : ''}">${c.total ? `${c.feitos}/${c.total}` : 'sem assuntos'}</span>
        </summary>
        <div class="ck-materia-corpo">
          ${listaItens(itens)}
          ${formNovo('materias', m.nome)}
        </div>
      </details>`;
  }).join('');

  return `
    <section class="cartao ck-secao larga" aria-labelledby="sec-materias">
      <header class="ck-secao-topo">
        <h3 id="sec-materias">${esc(s.titulo)}</h3>
        ${ponderado !== null ? `<span class="etiqueta acento" title="Matérias de peso maior contam mais">${ponderado}% ponderado pelo peso</span>` : ''}
      </header>
      <p class="mudo pequeno ck-dica">${esc(s.dica)} Toque numa matéria para abrir.</p>
      ${materias.length ? `<div class="ck-materias">${blocos}</div>` : '<p class="mudo pequeno ck-nada">Nenhuma matéria cadastrada ainda.</p>'}
      <form class="ck-nova-materia" novalidate>
        <label class="mini"><span>Nova matéria</span>
          <input type="text" name="nome" placeholder="Ex.: Direito Constitucional" data-foco="nova-materia"></label>
        <label class="mini"><span>Peso</span>
          <input type="number" name="peso" min="0" step="any" inputmode="decimal"></label>
        <button type="submit" class="botao">${ICONES.mais} Adicionar matéria</button>
      </form>
    </section>`;
}

/* ------------------------------------------------------------------------
 * Ações
 * ---------------------------------------------------------------------- */

/** Salva o objetivo atual e redesenha, devolvendo o foco ao mesmo lugar. */
async function gravar(foco = '', aviso = '') {
  try {
    const salvo = await salvar('objetivos', atual);
    Object.assign(atual, salvo);
  } catch (e) {
    avisar('Não foi possível salvar: ' + e.message, 5000);
    return;
  }
  if (!raiz.querySelector('#ck-detalhe')) return; // já foi para outra tela
  desenharLista();
  desenharDetalhe(foco);
  if (aviso) avisar(aviso);
}

const acharItem = (id) => (atual.checklist || []).find((i) => i.id === id);

function ligarEventos(area) {
  area.addEventListener('change', (e) => {
    const marcar = e.target.closest('[data-marcar]');
    if (marcar) {
      const item = acharItem(marcar.dataset.marcar);
      if (!item) return;
      item.feito = marcar.checked;
      gravar(`marcar|${item.id}`);
      return;
    }
    const sit = e.target.closest('[data-situacao]');
    if (sit) {
      const item = acharItem(sit.dataset.situacao);
      if (!item) return;
      item.situacao = sit.value;
      item.feito = sit.value === 'enviada';
      gravar(`sit|${item.id}`);
    }
  });

  area.addEventListener('click', (e) => {
    const editar = e.target.closest('[data-editar]');
    if (editar) { const item = acharItem(editar.dataset.editar); if (item) editarItem(item); return; }
    if (e.target.closest('[data-acao="sugeridas"]')) { usarSugeridas(); return; }
    const colar = e.target.closest('[data-colar]');
    if (colar) {
      const form = colar.closest('form');
      colarVarios(form.dataset.secao, form.dataset.materia);
    }
  });

  area.addEventListener('submit', (e) => {
    e.preventDefault();
    const form = e.target;
    if (form.classList.contains('ck-novo')) {
      const titulo = form.elements.titulo.value.trim();
      if (!titulo) { avisar('Escreva o item antes de adicionar.'); form.elements.titulo.focus(); return; }
      const { secao: s, materia } = form.dataset;
      atual.checklist = [...(atual.checklist || []), novoItem(s, titulo, s === 'materias' ? { materia } : {})];
      gravar(`novo|${s}|${materia}`);
    } else if (form.classList.contains('ck-nova-materia')) {
      adicionarMateria(form);
    }
  });

  // Lembra quais matérias estão abertas ("toggle" não sobe, por isso a captura).
  area.addEventListener('toggle', (e) => {
    const d = e.target;
    if (!d.matches?.('.ck-materia')) return;
    const chave = `${atual.id}|${d.dataset.materia}`;
    if (d.open) abertas.add(chave); else abertas.delete(chave);
  }, true);
}

async function usarSugeridas() {
  const novos = sugestoesQueFaltam(atual);
  if (!novos.length) return;
  if ((atual.checklist || []).length) {
    const ok = await confirmar({
      titulo: 'Acrescentar itens sugeridos?',
      texto: `${plural(novos.length, 'item sugerido será acrescentado', 'itens sugeridos serão acrescentados')} ao checklist. Nada será apagado.`,
      botao: 'Acrescentar',
    });
    if (!ok) return;
  }
  atual.checklist = [...(atual.checklist || []), ...novos];
  gravar('', `${plural(novos.length, 'item adicionado', 'itens adicionados')}.`);
}

function adicionarMateria(form) {
  const nome = form.elements.nome.value.trim();
  if (!nome) { avisar('Escreva o nome da matéria.'); form.elements.nome.focus(); return; }
  if (materiasDoChecklist(atual).some((m) => m.nome.toLowerCase() === nome.toLowerCase())) {
    avisar('Essa matéria já está na lista.');
    return;
  }
  const peso = form.elements.peso.value;
  atual.materias = [...(atual.materias || []), { nome, peso: peso === '' ? '' : Number(peso) }];
  abertas.add(`${atual.id}|${nome}`);
  gravar('nova-materia', 'Matéria adicionada (também aparece no cadastro do concurso).');
}

/** Diálogo para colar uma lista (ex.: o conteúdo programático do edital), um item por linha. */
function colarVarios(secaoChave, materia) {
  const onde = materia ? `em ${materia}` : `em ${secoesDoTipo(atual.tipo).find((s) => s.chave === secaoChave)?.titulo || 'esta seção'}`;
  const d = abrirDialogo(`
    <form method="dialog" novalidate>
      <div class="dialogo-corpo">
        <h2>Colar vários itens</h2>
        <p class="mudo pequeno" style="margin:6px 0 12px">Um item por linha (ou separados por ponto e vírgula). Serão adicionados ${esc(onde)}.</p>
        <label class="campo"><span class="oculto-visual">Itens</span>
          <textarea name="texto" rows="8" placeholder="${secaoChave === 'materias' ? 'Ex.: Concordância verbal\nCrase\nInterpretação de texto' : 'Um item por linha'}"></textarea></label>
      </div>
      <div class="dialogo-rodape">
        <div class="botoes">
          <button type="button" class="botao" id="cancelar">Cancelar</button>
          <button type="submit" class="botao primario">Adicionar</button>
        </div>
      </div>
    </form>`);
  d.classList.add('pequeno');
  d.querySelector('#cancelar').addEventListener('click', () => d.close());
  d.querySelector('form').addEventListener('submit', (e) => {
    e.preventDefault();
    const titulos = dividirEmItens(d.querySelector('textarea').value);
    if (!titulos.length) { avisar('Nada para adicionar.'); return; }
    const extra = secaoChave === 'materias' ? { materia } : {};
    atual.checklist = [...(atual.checklist || []), ...titulos.map((t) => novoItem(secaoChave, t, extra))];
    if (materia) abertas.add(`${atual.id}|${materia}`);
    d.close();
    gravar(`novo|${secaoChave}|${materia}`, `${plural(titulos.length, 'item adicionado', 'itens adicionados')}.`);
  });
}

function editarItem(item) {
  const carta = item.secao === 'cartas';
  const materias = item.secao === 'materias' ? materiasDoChecklist(atual) : [];
  const d = abrirDialogo(`
    <form method="dialog" novalidate>
      <div class="dialogo-corpo">
        <h2>Editar item</h2>
        <div class="form-grade" style="margin-top:14px">
          <label class="campo largo"><span>${carta ? 'Quem vai recomendar' : item.secao === 'materias' ? 'Assunto' : 'Item'} *</span>
            <input type="text" name="titulo" value="${esc(item.titulo)}" required></label>
          ${carta ? `
            <label class="campo"><span>Situação</span>
              <select name="situacao">${Object.entries(SITUACOES_CARTA).map(([v, r]) => `<option value="${v}" ${item.situacao === v ? 'selected' : ''}>${r}</option>`).join('')}</select></label>`
            : `<label class="marcar"><input type="checkbox" name="feito" ${item.feito ? 'checked' : ''}> Feito</label>`}
          ${materias.length ? `
            <label class="campo"><span>Matéria</span>
              <select name="materia">${materias.map((m) => `<option value="${esc(m.nome)}" ${m.nome === item.materia ? 'selected' : ''}>${esc(m.nome)}</option>`).join('')}</select></label>` : ''}
          <label class="campo"><span>Prazo (opcional)</span>
            <input type="date" name="prazo" value="${esc(item.prazo)}">
            <small>Aparece no Calendário enquanto não estiver feito.</small></label>
          <label class="campo largo"><span>Nota</span>
            <textarea name="nota" rows="3">${esc(item.nota)}</textarea>
            <small>${esc(DICAS_NOTA[item.secao] || '')}</small></label>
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
    const ok = await confirmar({ titulo: 'Excluir este item?', texto: `"${item.titulo}" sairá do checklist.`, botao: 'Excluir', perigo: true });
    if (!ok) return;
    atual.checklist = atual.checklist.filter((i) => i.id !== item.id);
    d.close();
    gravar('', 'Item excluído.');
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const f = new FormData(form);
    const titulo = String(f.get('titulo') || '').trim();
    if (!titulo) { avisar('O item precisa de um nome.'); form.elements.titulo.focus(); return; }
    if (titulo !== item.titulo) item.sugerido = false;
    item.titulo = titulo;
    item.prazo = String(f.get('prazo') || '');
    item.nota = String(f.get('nota') || '').trim();
    if (carta) {
      item.situacao = String(f.get('situacao'));
      item.feito = item.situacao === 'enviada';
    } else {
      item.feito = f.get('feito') === 'on';
    }
    if (f.has('materia')) item.materia = String(f.get('materia'));
    d.close();
    gravar(`editar|${item.id}`, 'Item salvo.');
  });
}
