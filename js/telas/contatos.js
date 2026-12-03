/*
 * telas/contatos.js — Contatos com possíveis orientadores (etapa E, aba
 * "Contatos" da tela Pesquisa).
 *
 * Cada contato tem: nome, programa (um objetivo cadastrado ou escrito à mão),
 * tema de interesse, link da página institucional, e-mail, a conversa
 * (e-mails enviados e respostas, com data), a situação e a PRÓXIMA AÇÃO com
 * data. Com "lembrar no Planejador" ligado, a próxima ação vira uma tarefa
 * do Planejador na semana da data — marcar num lugar marca no outro.
 *
 * Atalhos no cartão:
 *   "E-mail enviado hoje" → registra o envio, passa para "aguardando resposta"
 *     e, se não houver ação pendente, cria o lembrete de cobrar a resposta
 *     daqui a 14 dias;
 *   "Registrar resposta" → abre o contato com uma linha de resposta de hoje.
 *
 * "Trazer docentes" copia os docentes de interesse cadastrados nos mestrados.
 * O endereço "#/pesquisa/contatos/<id>" abre direto o contato.
 * As regras ficam em ../pesquisa.js.
 */
import { listar, salvar, salvarVarios, excluir, novoId } from '../db.js';
import { esc, avisar, confirmar, abrirDialogo, linkSeguro, classeAlerta, ICONES } from '../ui.js';
import { diasAte, formatarData, textoContagem, paraTexto, hoje, lerData, MESES_CURTOS } from '../datas.js';
import { TIPOS_CURTOS, normalizar, nomeCurto, grupoDe } from '../modelo.js';
import { somarSemanas, semanasEntre, semanaAtual } from '../planejador.js';
import {
  temPesquisa, SITUACOES_CONTATO, CLASSE_CONTATO, DIRECOES, DIAS_PARA_COBRAR,
  contatoEmBranco, normalizarContato, ultimoRegistro, acaoPendente, registrarEnvio,
  aplicarLembretes, semanaDoLembrete,
} from '../pesquisa.js';

// Filtros, guardados enquanto o app está aberto.
const filtros = { situacao: '', objetivo: '' };

let raiz = null;
let contatos = [];
let objetivos = []; // mestrado e tema livre (para o campo "programa")
let porId = new Map(); // todos os objetivos

export async function desenhar(el, id = '') {
  raiz = el;
  await carregar();
  desenharTela();
  if (id) {
    const c = contatos.find((x) => x.id === id);
    history.replaceState(null, '', '#/pesquisa/contatos');
    if (c) editarContato(c);
  }
}

async function carregar() {
  const todos = (await listar('objetivos')).map(normalizar);
  porId = new Map(todos.map((o) => [o.id, o]));
  objetivos = todos.filter(temPesquisa).sort((a, b) => nomeCurto(a).localeCompare(nomeCurto(b), 'pt-BR'));
  contatos = (await listar('contatos')).map(normalizarContato);
}

/* ------------------------------------------------------------------------
 * Pequenas peças
 * ---------------------------------------------------------------------- */

const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const cssValor = (v) => (window.CSS && CSS.escape ? CSS.escape(v) : String(v).replace(/["\\]/g, '\\$&'));
const semAcento = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Nome do programa: o objetivo cadastrado ou o texto escrito. */
function nomePrograma(c) {
  const o = porId.get(c.objetivoId);
  return o ? nomeCurto(o) : c.programa;
}

/** "a semana de 14–20 dez" / "esta semana" */
function textoSemana(sem) {
  const d = semanasEntre(semanaAtual(), sem);
  if (d === 0) return 'esta semana';
  if (d === 1) return 'a próxima semana';
  const ini = lerData(sem);
  const fim = lerData(somarSemanas(sem, 1));
  fim.setDate(fim.getDate() - 1);
  return ini.getMonth() === fim.getMonth()
    ? `a semana de ${ini.getDate()}–${fim.getDate()} ${MESES_CURTOS[fim.getMonth()]}`
    : `a semana de ${ini.getDate()} ${MESES_CURTOS[ini.getMonth()]} – ${fim.getDate()} ${MESES_CURTOS[fim.getMonth()]}`;
}

/** "em 5 dias", "hoje", "atrasada há 2 dias" */
function quandoAcao(dias) {
  if (dias >= 0) return textoContagem(dias);
  return `atrasada há ${-dias} dia${dias === -1 ? '' : 's'}`;
}

function etiquetaAcao(c) {
  if (!acaoPendente(c)) return '';
  const dias = diasAte(c.acao.data);
  if (dias === null) return '<span class="etiqueta">próxima ação sem data</span>';
  return `<span class="etiqueta ${dias < 0 ? 'perigo' : classeAlerta(dias)}">${dias < 0 ? 'ação atrasada' : `ação ${esc(textoContagem(dias))}`}</span>`;
}

/** Docentes cadastrados nos mestrados que ainda não viraram contato. */
function docentesNovos() {
  const ja = new Set(contatos.map((c) => `${c.objetivoId}|${semAcento(c.nome)}`));
  const lista = [];
  for (const o of objetivos) {
    for (const d of o.docentes || []) {
      if (!d.nome || ja.has(`${o.id}|${semAcento(d.nome)}`)) continue;
      ja.add(`${o.id}|${semAcento(d.nome)}`);
      lista.push({ o, d });
    }
  }
  return lista;
}

/* ------------------------------------------------------------------------
 * Tela
 * ---------------------------------------------------------------------- */

function desenharTela(foco = '') {
  const novos = docentesNovos();
  const botaoDocentes = novos.length
    ? `<button type="button" class="botao" data-acao="docentes">${ICONES.subir} Trazer docentes dos objetivos (${novos.length})</button>` : '';

  if (!contatos.length) {
    raiz.innerHTML = `
      <div id="ct">
        <section class="cartao pl-comecar">
          <h2>Contatos com possíveis orientadores</h2>
          <ol class="pl-passos">
            <li><strong>Cadastre cada docente</strong>: nome, programa, tema de interesse e o link da página institucional.</li>
            <li>Ao mandar o e-mail, toque em <strong>E-mail enviado hoje</strong>: o app anota a data e cria um lembrete
              no <a href="#/planejador">Planejador</a> para cobrar a resposta em ${DIAS_PARA_COBRAR} dias.</li>
            <li>Anote a <strong>resposta</strong> e a <strong>próxima ação</strong> com data — ela também vira lembrete.</li>
          </ol>
          <div class="botoes">
            <button type="button" class="botao primario" data-acao="novo">${ICONES.mais} Novo contato</button>
            ${botaoDocentes}
          </div>
          ${novos.length ? `<p class="mudo pequeno">“Trazer docentes” copia os docentes de interesse que você anotou nos mestrados, em Objetivos.</p>` : ''}
        </section>
      </div>`;
    ligarEventos(raiz.querySelector('#ct'));
    return;
  }

  const usados = objetivos.filter((o) => contatos.some((c) => c.objetivoId === o.id));
  const visiveis = contatos
    .filter((c) => !filtros.situacao || c.situacao === filtros.situacao)
    .filter((c) => !filtros.objetivo || (filtros.objetivo === '-' ? !porId.has(c.objetivoId) : c.objetivoId === filtros.objetivo))
    .sort(ordenar);

  raiz.innerHTML = `
    <div id="ct">
      <div class="cal-controles pq-controles">
        <div class="pq-filtros">
          <label class="campo"><span class="oculto-visual">Situação</span>
            <select data-filtro="situacao">
              <option value="">Todas as situações</option>
              ${Object.entries(SITUACOES_CONTATO).map(([v, r]) => `<option value="${v}" ${filtros.situacao === v ? 'selected' : ''}>${esc(r)}</option>`).join('')}
            </select></label>
          ${usados.length ? `
          <label class="campo"><span class="oculto-visual">Programa</span>
            <select data-filtro="objetivo">
              <option value="">Todos os programas</option>
              ${usados.map((o) => `<option value="${esc(o.id)}" ${filtros.objetivo === o.id ? 'selected' : ''}>${esc(nomeCurto(o))}</option>`).join('')}
              <option value="-" ${filtros.objetivo === '-' ? 'selected' : ''}>Programa não cadastrado</option>
            </select></label>` : ''}
        </div>
        <div class="botoes">
          ${botaoDocentes}
          <button type="button" class="botao primario" data-acao="novo">${ICONES.mais} Novo contato</button>
        </div>
      </div>
      ${proximasAcoes()}
      <p class="contagem mudo pequeno">${visiveis.length} de ${plural(contatos.length, 'contato', 'contatos')}</p>
      <div class="grade">${visiveis.length ? visiveis.map(cartao).join('')
        : '<div class="vazio" style="grid-column:1/-1">Nenhum contato com esses filtros.</div>'}</div>
    </div>`;
  ligarEventos(raiz.querySelector('#ct'));
  if (foco) raiz.querySelector(`[data-foco="${cssValor(foco)}"]`)?.focus({ preventScroll: true });
}

/** Com ação pendente primeiro (a mais próxima antes); depois por situação e nome. */
function ordenar(a, b) {
  const ordem = Object.keys(SITUACOES_CONTATO);
  const pa = acaoPendente(a) && a.acao.data ? a.acao.data : '9';
  const pb = acaoPendente(b) && b.acao.data ? b.acao.data : '9';
  return pa.localeCompare(pb)
    || ordem.indexOf(a.situacao) - ordem.indexOf(b.situacao)
    || a.nome.localeCompare(b.nome, 'pt-BR');
}

/** Cartão com as próximas ações pendentes, da mais urgente para a mais distante. */
function proximasAcoes() {
  const lista = contatos.filter(acaoPendente)
    .sort((a, b) => (a.acao.data || '9').localeCompare(b.acao.data || '9'));
  if (!lista.length) return '';
  const itens = lista.map((c) => {
    const dias = diasAte(c.acao.data);
    const sem = semanaDoLembrete(c);
    return `
      <li class="ck-item">
        <span class="ck-marca"><input type="checkbox" id="ct-a-${esc(c.id)}" data-acao-feita="${esc(c.id)}" data-foco="feita|${esc(c.id)}"></span>
        <div class="ck-texto">
          <label class="ck-titulo" for="ct-a-${esc(c.id)}">${esc(c.acao.texto)} — <strong>${esc(c.nome)}</strong></label>
          <span class="etiquetas ck-meta">
            ${dias === null ? '<span class="etiqueta">sem data</span>'
              : `<span class="etiqueta ${dias < 0 ? 'perigo' : classeAlerta(dias)}">${esc(formatarData(c.acao.data))} · ${esc(quandoAcao(dias))}</span>`}
            ${sem ? `<a class="etiqueta acento pq-etiqueta-link" href="#/planejador" title="Lembrete no Planejador em ${esc(textoSemana(sem))}">no Planejador</a>`
              : '<span class="etiqueta" title="Sem lembrete no Planejador">sem lembrete</span>'}
          </span>
        </div>
        <button type="button" class="botao icone fantasma" data-editar="${esc(c.id)}" aria-label="Abrir o contato ${esc(c.nome)}">${ICONES.lapis}</button>
      </li>`;
  }).join('');
  return `
    <section class="cartao pq-acoes" aria-labelledby="ct-acoes">
      <div class="ck-secao-topo"><h2 id="ct-acoes">Próximas ações</h2><span class="etiqueta">${lista.length}</span></div>
      <ul class="ck-itens">${itens}</ul>
    </section>`;
}

function cartao(c) {
  const o = porId.get(c.objetivoId);
  const enviado = ultimoRegistro(c, 'enviado');
  const recebido = ultimoRegistro(c, 'recebido');
  const nEnviados = (c.conversa || []).filter((r) => r.direcao === 'enviado').length;
  const link = linkSeguro(c.link);
  const programa = nomePrograma(c);
  return `
    <article class="cartao pq-contato ${o ? `g-${grupoDe(o)}` : ''}" aria-labelledby="ct-nome-${esc(c.id)}">
      <div class="etiquetas">
        <span class="etiqueta ${CLASSE_CONTATO[c.situacao] || ''}">${esc(SITUACOES_CONTATO[c.situacao] || c.situacao)}</span>
        ${o ? `<span class="etiqueta tipo-${o.tipo}">${esc(TIPOS_CURTOS[o.tipo])}</span>` : ''}
        ${etiquetaAcao(c)}
      </div>
      <div>
        <h2 id="ct-nome-${esc(c.id)}">${esc(c.nome)}</h2>
        ${programa ? `<p class="instituicao">${esc(programa)}</p>` : ''}
      </div>
      <dl>
        ${c.tema ? `<dt>Tema</dt><dd>${esc(c.tema)}</dd>` : ''}
        <dt>E-mail</dt><dd>${enviado ? `enviado em ${esc(formatarData(enviado.data))}${nEnviados > 1 ? ` (${nEnviados} no total)` : ''}` : '<span class="mudo">ainda não enviado</span>'}</dd>
        ${enviado || recebido ? `<dt>Resposta</dt><dd>${recebido ? `${esc(formatarData(recebido.data))}${recebido.resumo ? ` — ${esc(recebido.resumo)}` : ''}` : '<span class="mudo">ainda não</span>'}</dd>` : ''}
        ${acaoPendente(c) ? `<dt>Próxima</dt><dd>${esc(c.acao.texto)}${c.acao.data ? ` · ${esc(formatarData(c.acao.data))}` : ''}</dd>` : ''}
      </dl>
      <div class="pq-contato-acoes">
        <button type="button" class="botao" data-enviado="${esc(c.id)}" data-foco="enviado|${esc(c.id)}">${ICONES.envelope} E-mail enviado hoje</button>
        <button type="button" class="botao fantasma" data-resposta="${esc(c.id)}">${ICONES.resposta} Registrar resposta</button>
        <span class="pq-contato-icones">
          ${link ? `<a class="botao icone fantasma" href="${esc(link)}" target="_blank" rel="noopener noreferrer" aria-label="Página institucional de ${esc(c.nome)}" title="Página institucional">${ICONES.externo}</a>` : ''}
          <button type="button" class="botao icone fantasma" data-editar="${esc(c.id)}" data-foco="editar|${esc(c.id)}" aria-label="Editar ${esc(c.nome)}">${ICONES.lapis}</button>
        </span>
      </div>
    </article>`;
}

/* ------------------------------------------------------------------------
 * Ações
 * ---------------------------------------------------------------------- */

const acharContato = (id) => contatos.find((c) => c.id === id);

/** Grava contatos, acerta os lembretes do Planejador e redesenha. */
async function gravar(lista, foco = '', aviso = '') {
  try {
    for (const c of lista) Object.assign(c, await salvar('contatos', c));
    await aplicarLembretes();
    await carregar();
  } catch (e) {
    avisar('Não foi possível salvar: ' + e.message, 5000);
    return;
  }
  if (!raiz.isConnected || !raiz.querySelector('#ct')) return; // já foi para outra tela
  desenharTela(foco);
  if (aviso) avisar(aviso, aviso.length > 70 ? 4500 : 2600);
}

function ligarEventos(area) {
  area.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.acao === 'novo') { editarContato(null); return; }
    if (b.dataset.acao === 'docentes') { trazerDocentes(); return; }
    if (b.dataset.editar) { const c = acharContato(b.dataset.editar); if (c) editarContato(c); return; }
    if (b.dataset.resposta) { const c = acharContato(b.dataset.resposta); if (c) editarContato(c, { novaResposta: true }); return; }
    if (b.dataset.enviado) {
      const c = acharContato(b.dataset.enviado);
      if (!c) return;
      const criou = registrarEnvio(c);
      gravar([c], `enviado|${c.id}`, criou
        ? `E-mail anotado. Lembrete para cobrar a resposta em ${formatarData(c.acao.data)}, no Planejador.`
        : 'E-mail anotado.');
    }
  });

  area.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.filtro) { filtros[t.dataset.filtro] = t.value; desenharTela(); return; }
    if (t.dataset.acaoFeita) {
      const c = acharContato(t.dataset.acaoFeita);
      if (!c) return;
      c.acao.feita = t.checked;
      gravar([c], '', `Feito: ${c.acao.texto}. Defina a próxima ação no contato, se houver.`);
    }
  });
}

async function trazerDocentes() {
  const novos = docentesNovos();
  if (!novos.length) return;
  const ok = await confirmar({
    titulo: 'Trazer docentes dos objetivos?',
    texto: `${plural(novos.length, 'docente anotado nos mestrados vira contato', 'docentes anotados nos mestrados viram contatos')} (situação "a contatar"). Nada é apagado nem alterado em Objetivos.`,
    botao: 'Trazer',
  });
  if (!ok) return;
  const agora = new Date().toISOString();
  const lista = novos.map(({ o, d }) => ({
    ...contatoEmBranco(), id: novoId(), nome: d.nome, objetivoId: o.id, tema: d.tema || '', link: d.link || '',
    criadoEm: agora, atualizadoEm: agora,
  }));
  try {
    await salvarVarios('contatos', lista);
    await carregar();
  } catch (e) {
    avisar('Não foi possível salvar: ' + e.message, 5000);
    return;
  }
  desenharTela();
  avisar(`${plural(lista.length, 'contato criado', 'contatos criados')}.`);
}

/* Formulário do contato ------------------------------------------------------ */

function linhaConversa(r = {}) {
  const registro = { id: r.id || novoId(), data: r.data || paraTexto(hoje()), direcao: r.direcao || 'enviado', resumo: r.resumo || '' };
  return `<div class="linha-repetida pq-conversa" data-linha data-conversa data-id="${esc(registro.id)}" style="--modelo: 160px 120px minmax(0, 1fr)">
    <label class="mini"><span>Data</span>
      <input type="date" data-c="data" value="${esc(registro.data)}"></label>
    <label class="mini"><span>E-mail</span>
      <select data-c="direcao">${Object.entries(DIRECOES).map(([v, n]) => `<option value="${v}" ${registro.direcao === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <label class="mini"><span>Resumo</span>
      <input type="text" data-c="resumo" value="${esc(registro.resumo)}" placeholder="${registro.direcao === 'recebido' ? 'O que respondeu…' : 'Apresentação, projeto anexo…'}"></label>
    <button type="button" class="botao icone fantasma remover" aria-label="Remover registro">${ICONES.lixeira}</button>
  </div>`;
}

function editarContato(c, { novaResposta = false } = {}) {
  const novo = !c;
  const base = c ? normalizarContato(c) : contatoEmBranco();
  const conversa = [...base.conversa].sort((a, b) => (a.data || '').localeCompare(b.data || ''));
  const link = linkSeguro(base.link);
  const a = base.acao;
  const d = abrirDialogo(`
    <form method="dialog" novalidate>
      <div class="dialogo-corpo">
        <h2>${novo ? 'Novo contato' : esc(base.nome)}</h2>

        <section class="secao-form">
          <h3>Quem é</h3>
          <div class="form-grade">
            <label class="campo largo"><span>Nome *</span>
              <input type="text" name="nome" value="${esc(base.nome)}" required placeholder="Ex.: Profa. Fulana de Tal"></label>
            <label class="campo"><span>Programa</span>
              <select name="objetivo">
                <option value="" ${objetivos.some((o) => o.id === base.objetivoId) ? '' : 'selected'}>Não cadastrado (escrever ao lado)</option>
                ${objetivos.map((o) => `<option value="${esc(o.id)}" ${o.id === base.objetivoId ? 'selected' : ''}>${esc(nomeCurto(o))} (${esc(TIPOS_CURTOS[o.tipo])})</option>`).join('')}
              </select>
              <small>Os programas vêm de Objetivos (mestrado e tema livre).</small></label>
            <label class="campo" id="campo-programa" ${objetivos.some((o) => o.id === base.objetivoId) ? 'hidden' : ''}><span>Nome do programa</span>
              <input type="text" name="programa" value="${esc(base.programa)}" placeholder="Ex.: PPG em História — UFXX"></label>
            <label class="campo largo"><span>Tema de interesse</span>
              <input type="text" name="tema" value="${esc(base.tema)}" placeholder="Em que essa pessoa pesquisa e onde encaixa seu projeto"></label>
            <div class="campo"><span>Página institucional</span>
              <div style="display:flex;gap:8px">
                <input type="url" name="link" value="${esc(base.link)}" placeholder="https://…" style="flex:1" aria-label="Link da página institucional">
                ${link ? `<a class="botao icone" href="${esc(link)}" target="_blank" rel="noopener noreferrer" aria-label="Abrir a página">${ICONES.externo}</a>` : ''}
              </div></div>
            <label class="campo"><span>E-mail</span>
              <input type="email" name="email" value="${esc(base.email)}" placeholder="nome@universidade.br"></label>
          </div>
        </section>

        <section class="secao-form">
          <h3>Conversa</h3>
          <div class="form-grade">
            <label class="campo"><span>Situação</span>
              <select name="situacao">${Object.entries(SITUACOES_CONTATO).map(([v, r]) => `<option value="${v}" ${base.situacao === v ? 'selected' : ''}>${esc(r)}</option>`).join('')}</select></label>
          </div>
          <div class="campo" style="margin-top:14px">
            <span>E-mails enviados e respostas</span>
            <div id="conversa">${conversa.map(linhaConversa).join('')}</div>
            <div class="botoes">
              <button type="button" class="botao fantasma" data-mais="enviado">${ICONES.envelope} E-mail enviado</button>
              <button type="button" class="botao fantasma" data-mais="recebido">${ICONES.resposta} Resposta recebida</button>
            </div>
          </div>
        </section>

        <section class="secao-form">
          <h3>Próxima ação</h3>
          <div class="form-grade">
            <label class="campo largo"><span>O que fazer</span>
              <input type="text" name="acaoTexto" value="${esc(a.texto)}" placeholder="Ex.: cobrar resposta, mandar projeto revisado, marcar conversa"></label>
            <label class="campo"><span>Quando</span>
              <input type="date" name="acaoData" value="${esc(a.data)}"></label>
            <div class="campo pq-acao-marcas">
              <label class="marcar"><input type="checkbox" name="lembrete" ${a.lembrete !== false ? 'checked' : ''}> Lembrar no Planejador</label>
              <label class="marcar"><input type="checkbox" name="feita" ${a.feita ? 'checked' : ''}> Já feita</label>
            </div>
          </div>
          <p class="mudo pequeno" style="margin-top:8px">Com data e “Lembrar no Planejador”, a ação vira uma tarefa na semana da data.
            Para uma ação nova depois de feita, é só escrever por cima.</p>
        </section>

        <section class="secao-form">
          <h3>Notas</h3>
          <label class="campo"><span class="oculto-visual">Notas</span>
            <textarea name="notas" rows="3">${esc(base.notas)}</textarea></label>
        </section>
      </div>

      <div class="dialogo-rodape">
        ${novo ? '' : `<button type="button" class="botao perigo" id="excluir">${ICONES.lixeira} Excluir</button>`}
        <div class="botoes">
          <button type="button" class="botao" id="cancelar">Cancelar</button>
          <button type="submit" class="botao primario">Salvar</button>
        </div>
      </div>
    </form>`);
  const form = d.querySelector('form');
  const areaConversa = d.querySelector('#conversa');

  const acrescentar = (direcao) => {
    areaConversa.insertAdjacentHTML('beforeend', linhaConversa({ direcao }));
    areaConversa.lastElementChild.querySelector('[data-c="resumo"]').focus();
  };
  if (novaResposta) {
    acrescentar('recebido');
    if (['contatar', 'aguardando', 'semResposta'].includes(base.situacao)) form.elements.situacao.value = 'positivo';
  }

  d.addEventListener('click', (e) => {
    const mais = e.target.closest('[data-mais]');
    if (mais) { acrescentar(mais.dataset.mais); return; }
    const remover = e.target.closest('.remover');
    if (remover) remover.closest('[data-linha]').remove();
  });
  // O exemplo do resumo acompanha a direção escolhida; o nome do programa só
  // aparece quando ele não está cadastrado em Objetivos.
  d.addEventListener('change', (e) => {
    if (e.target.name === 'objetivo') {
      d.querySelector('#campo-programa').hidden = Boolean(e.target.value);
      if (!e.target.value) form.elements.programa.focus();
    }
    if (e.target.matches('[data-c="direcao"]')) {
      e.target.closest('[data-conversa]').querySelector('[data-c="resumo"]').placeholder =
        e.target.value === 'recebido' ? 'O que respondeu…' : 'Apresentação, projeto anexo…';
    }
  });
  d.querySelector('#cancelar').addEventListener('click', () => d.close());

  d.querySelector('#excluir')?.addEventListener('click', async () => {
    const ok = await confirmar({
      titulo: 'Excluir este contato?',
      texto: `"${base.nome}" e a conversa anotada serão apagados, junto com o lembrete pendente no Planejador. Isso não pode ser desfeito.`,
      botao: 'Excluir', perigo: true,
    });
    if (!ok) return;
    try {
      await excluir('contatos', base.id);
      await aplicarLembretes();
      await carregar();
    } catch (erro) {
      avisar('Não foi possível excluir: ' + erro.message, 5000);
      return;
    }
    d.close();
    desenharTela();
    avisar('Contato excluído.');
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const f = new FormData(form);
    const nome = String(f.get('nome') || '').trim();
    if (!nome) { avisar('Escreva o nome do contato.'); form.elements.nome.focus(); return; }
    const linkNovo = String(f.get('link') || '').trim();
    if (linkNovo && !linkSeguro(linkNovo)) { avisar('O link precisa começar com http:// ou https://'); form.elements.link.focus(); return; }

    const texto = String(f.get('acaoTexto') || '').trim();
    const data = String(f.get('acaoData') || '');
    const lembrete = f.get('lembrete') === 'on';
    let feita = f.get('feita') === 'on';
    let idAcao = a.id;
    if (!texto) {
      idAcao = '';
      feita = false;
    } else {
      const mudou = texto !== a.texto || data !== a.data;
      // Ação já feita que recebeu texto ou data novos = uma ação nova, ainda por fazer.
      if (a.feita && mudou) { idAcao = novoId(); feita = false; }
      if (!idAcao) idAcao = novoId();
    }
    if (texto && lembrete && !feita && !data) {
      avisar('Sem data, a ação não vira lembrete no Planejador. Escolha uma data, se quiser o lembrete.', 4500);
    }

    const conversaNova = [...d.querySelectorAll('[data-conversa]')].map((linha) => ({
      id: linha.dataset.id,
      data: linha.querySelector('[data-c="data"]').value,
      direcao: linha.querySelector('[data-c="direcao"]').value,
      resumo: linha.querySelector('[data-c="resumo"]').value.trim(),
    })).filter((r) => r.data || r.resumo);

    const atualizado = {
      ...base,
      nome,
      objetivoId: String(f.get('objetivo') || ''),
      programa: String(f.get('programa') || '').trim(),
      tema: String(f.get('tema') || '').trim(),
      link: linkNovo,
      email: String(f.get('email') || '').trim(),
      situacao: String(f.get('situacao')),
      notas: String(f.get('notas') || '').trim(),
      conversa: conversaNova,
      acao: { id: idAcao, texto, data, feita, lembrete },
    };
    d.close();
    const sem = semanaDoLembrete(atualizado);
    gravar([atualizado], novo ? '' : `editar|${atualizado.id}`,
      `${novo ? 'Contato cadastrado.' : 'Contato salvo.'}${sem ? ` Lembrete no Planejador em ${textoSemana(sem)}.` : ''}`);
  });
}
