/*
 * telas/questoes.js — Banco de questões e simulados (etapa I).
 *
 *   #/questoes/banco                → as questões, com busca e filtros
 *   #/questoes/importar             → colar ou abrir JSON/CSV, revisar e salvar
 *   #/questoes/simulados[/novo|/id] → montar, fazer e corrigir simulados
 *   #/questoes/revisao              → fila de revisão do dia (revisão espaçada)
 *   #/questoes/desempenho           → desempenho por matéria ao longo do tempo
 *
 * Aparece no menu para concursos e para temas livres com "Usar o banco de
 * questões" ligado (ver main.js). As regras ficam em ../questoes.js.
 * Nada sai do aparelho: as questões entram coladas ou por arquivo.
 */
import { listar, salvar, salvarVarios, excluir, lerConfig, gravarConfig, novoId } from '../db.js';
import { esc, avisar, confirmar, abrirDialogo, copiarTexto, ICONES } from '../ui.js';
import { formatarData, paraTexto, hoje, diasAte, textoContagem, lerData, MESES_CURTOS } from '../datas.js';
import { normalizar, nomeCurto } from '../modelo.js';
import { semanaAtual } from '../planejador.js';
import * as Q from '../questoes.js';

const ABAS = {
  banco: 'Banco',
  simulados: 'Simulados',
  revisao: 'Revisão',
  desempenho: 'Desempenho',
};
const CHAVE_IMPORTACAO = 'importacao-questoes';
const POR_PAGINA = 30;
const POR_PAGINA_REVISAO = 40;

// Escolhas da tela, guardadas enquanto o app está aberto.
// Ficam guardadas ao trocar de aba e voltar; ao recarregar o app, voltam ao início.
const estado = {
  banco: {
    busca: '', materia: '', banca: '', ano: '', situacao: '', limite: POR_PAGINA,
    aberta: '', // matéria aberta no resumo
    assuntos: new Set(), // assuntos abertos dentro da matéria
    limites: {}, // "Carregar mais" de cada assunto
    filtrosAbertos: false,
  },
  modoInstrucoes: 'prova',
  textoColado: '',
  nomeArquivo: '',
  filtroImport: 'todas',
  limiteImport: POR_PAGINA_REVISAO,
  novo: null, // escolhas do "Novo simulado"
  revisao: null, // { id, resposta, resultado } da questão que acabou de ser conferida
  vistaDesempenho: 'grafico',
};

let raiz = null;
let area = null;
let questoes = [];
let porId = new Map();
let simulados = [];
let objetivos = [];
let relogio = null;
let gravarDepois = null;
let rascunho = null; // revisão da importação
let teclasAtuais = null; // atalhos de teclado da prova ou da revisão (um de cada vez)
// "Mostrar gabarito automaticamente" (Ajustes ou menu "Mais"). Desligado = o
// gabarito, o comentário e a situação só entram na tela depois de "Ver resposta".
export const CHAVE_GABARITO = 'gabarito-automatico';
let gabaritoAuto = false;
const reveladasImport = new Set(); // itens da importação com "Ver resposta" aberto

/** Troca os atalhos de teclado ativos (evita ouvir duas vezes ao voltar à tela). */
function usarTeclas(fn) {
  if (teclasAtuais) document.removeEventListener('keydown', teclasAtuais);
  teclasAtuais = fn;
  if (fn) document.addEventListener('keydown', fn);
}

const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const textoHoje = () => paraTexto(hoje());

async function carregar() {
  questoes = (await listar('questoes')).map(Q.normalizarQuestao);
  porId = new Map(questoes.map((q) => [q.id, q]));
  simulados = await listar('simulados');
  objetivos = (await listar('objetivos')).map(normalizar);
  gabaritoAuto = Boolean(await lerConfig(CHAVE_GABARITO));
}

export async function desenhar(el) {
  clearInterval(relogio);
  usarTeclas(null);
  raiz = el;
  await carregar();
  const [, abaBruta, idBruto] = location.hash.replace(/^#\/?/, '').split('/');
  const importar = abaBruta === 'importar';
  const aba = importar ? 'banco' : ABAS[abaBruta] ? abaBruta : 'banco';
  const id = idBruto ? decodeURIComponent(idBruto) : '';
  const fila = Q.filaDoDia(questoes, objetivos).total;

  raiz.innerHTML = `
    <header class="cabecalho bq-cabecalho">
      <div>
        <h1>Questões</h1>
        <p class="mudo">Banco de questões, simulados e revisão espaçada das que você errou.</p>
      </div>
      <nav class="alternador bq-abas" aria-label="Partes do banco de questões">
        ${Object.entries(ABAS).map(([chave, nome]) => `
          <a class="botao" href="#/questoes/${chave}" aria-pressed="${chave === aba && !importar}"
             ${chave === aba ? 'aria-current="page"' : ''}>${esc(nome)}${chave === 'revisao' && fila ? ` <span class="bq-conta">${fila}</span>` : ''}</a>`).join('')}
      </nav>
    </header>
    <div id="bq-aba"></div>`;
  area = raiz.querySelector('#bq-aba');

  if (importar) return desenharImportar();
  if (aba === 'simulados') return desenharSimulados(id);
  if (aba === 'revisao') return desenharRevisao();
  if (aba === 'desempenho') return desenharDesempenho();
  return desenharBanco();
}

/** Redesenha a tela inteira (dados recarregados), sem mudar o endereço. */
async function redesenhar() {
  const y = window.scrollY;
  await desenhar(raiz);
  window.scrollTo(0, y);
}

/* ------------------------------------------------------------------------
 * Gravar e manter o Planejador em dia
 * ---------------------------------------------------------------------- */

async function gravarQuestoes(lista) {
  const agora = new Date().toISOString();
  lista.forEach((q) => { q.atualizadoEm = agora; porId.set(q.id, q); });
  await salvarVarios('questoes', lista);
}

/** Tarefa semanal da fila no Planejador (criar, atualizar, marcar). */
async function sincronizarPlanejador() {
  try {
    const tarefas = await listar('tarefas');
    const r = Q.sincronizarFila(questoes, objetivos, tarefas);
    r.novas.forEach((t) => { t.id = novoId(); });
    const agora = new Date().toISOString();
    r.mudadas.forEach((t) => { t.atualizadoEm = agora; });
    if (r.novas.length || r.mudadas.length) await salvarVarios('tarefas', [...r.novas, ...r.mudadas]);
    for (const t of r.removidas) await excluir('tarefas', t.id);
  } catch (e) { console.error(e); }
}

/** Resultado de cada simulado ligado a um objetivo, recalculado (anuladas, gabarito alterado). */
async function atualizarResultadosNosObjetivos() {
  const mudados = new Map();
  for (const s of simulados) {
    if (s.estado !== 'concluido' || !s.objetivoId) continue;
    const o = mudados.get(s.objetivoId) || objetivos.find((x) => x.id === s.objetivoId);
    if (!o) continue;
    const r = Q.resultadoSimulado(s, porId);
    const linha = (o.simulados || []).find((x) => x.simuladoId === s.id);
    if (linha && (linha.acertos !== r.acertos || linha.total !== r.total)) {
      linha.acertos = r.acertos;
      linha.total = r.total;
      mudados.set(o.id, o);
    }
  }
  for (const o of mudados.values()) await salvar('objetivos', o);
}

/* ------------------------------------------------------------------------
 * Peças comuns
 * ---------------------------------------------------------------------- */

/** Etiquetas da questão. A situação (anulada, gabarito alterado) só aparece com a resposta à mostra. */
function etiquetasQuestao(q, { situacao = true } = {}) {
  const prox = Q.proximaDaQuestao(q);
  return `
    <span class="etiqueta acento">${esc(Q.materiaDe(q))}</span>
    ${q.assunto ? `<span class="etiqueta">${esc(q.assunto)}</span>` : ''}
    ${q.banca || q.ano ? `<span class="etiqueta">${esc([q.banca, q.ano].filter(Boolean).join(' · '))}</span>` : ''}
    ${q.cargo ? `<span class="etiqueta">${esc(q.cargo)}</span>` : ''}
    ${q.certoErrado ? '<span class="etiqueta">certo/errado</span>' : ''}
    ${situacao ? etiquetaSituacao(q) : ''}
    ${prox ? `<span class="etiqueta ${prox <= textoHoje() ? 'alerta' : ''}">${prox <= textoHoje() ? 'revisar hoje' : `revisão ${esc(formatarData(prox))}`}</span>` : ''}`;
}

function etiquetaSituacao(q) {
  if (q.situacao === 'anulada') return '<span class="etiqueta perigo">anulada</span>';
  if (q.situacao === 'alterada') return '<span class="etiqueta confirmar">gabarito alterado</span>';
  return '';
}

/**
 * Parte da resposta de uma questão (alternativas + gabarito + comentário).
 * Oculta: alternativas neutras e nada mais — o gabarito nem entra no HTML.
 * À mostra: a alternativa certa marcada (ou "anulada" / "sem gabarito") e o comentário.
 */
function areaResposta(q, revelada) {
  if (!revelada) return alternativas(q, { modo: 'neutro' });
  const letras = q.alternativas.map((a) => a.letra);
  let aviso = '';
  if (Q.anulada(q)) aviso = '<p class="bq-sem-gabarito"><span class="etiqueta perigo">anulada</span> Esta questão foi anulada: não tem resposta certa.</p>';
  else if (!q.gabarito || !letras.includes(q.gabarito)) aviso = '<p class="bq-sem-gabarito"><span class="etiqueta">sem gabarito</span> Esta questão não tem gabarito cadastrado.</p>';
  return `${aviso}${alternativas(q, { modo: aviso ? 'neutro' : 'ver' })}${comentario(q)}`;
}

function botaoResposta(revelada) {
  return `<button type="button" class="botao bq-ver-resp" data-acao="resposta" aria-expanded="${revelada}">${revelada ? 'Ocultar resposta' : 'Ver resposta'}</button>`;
}

/**
 * Alternativas de uma questão.
 *   modo 'neutro'    → só as alternativas, sem nenhuma pista do gabarito
 *   modo 'ver'       → mostra o gabarito
 *   modo 'responder' → botões de rádio (nome = grupo)
 *   modo 'corrigida' → marca a sua resposta e a certa
 */
function alternativas(q, { modo = 'ver', grupo = 'resp', resposta = '', certa = q.gabarito } = {}) {
  return `
    <div class="bq-alts ${modo}" ${modo === 'responder' ? 'role="radiogroup" aria-label="Alternativas"' : ''}>
      ${q.alternativas.map((a) => {
        const ehCerta = a.letra === certa;
        const ehSua = a.letra === resposta;
        const classe = modo === 'ver' ? (ehCerta ? 'certa' : '')
          : modo === 'corrigida' ? `${ehCerta ? 'certa' : ''} ${ehSua && !ehCerta ? 'errada' : ''} ${ehSua ? 'sua' : ''}` : '';
        const marca = modo === 'corrigida' && (ehCerta || ehSua)
          ? `<span class="bq-alt-nota">${ehCerta && ehSua ? 'sua resposta · certa' : ehCerta ? 'gabarito' : 'sua resposta'}</span>`
          : modo === 'ver' && ehCerta ? '<span class="bq-alt-nota">gabarito</span>' : '';
        if (modo === 'responder') {
          return `<label class="bq-alt ${ehSua ? 'marcada' : ''}">
            <input type="radio" name="${esc(grupo)}" value="${esc(a.letra)}" ${ehSua ? 'checked' : ''}>
            <span class="bq-letra" aria-hidden="true">${esc(a.letra)}</span><span class="bq-alt-texto">${esc(a.texto)}</span></label>`;
        }
        return `<div class="bq-alt ${classe}"><span class="bq-letra">${esc(a.letra)}</span><span class="bq-alt-texto">${esc(a.texto)}${marca}</span></div>`;
      }).join('')}
    </div>`;
}

function comentario(q) {
  if (!q.comentario && !q.notaSituacao && !q.gabaritoOriginal) return '';
  return `<div class="bq-comentario pequeno">
    ${q.comentario ? `<p><strong>Comentário:</strong> ${esc(q.comentario)}</p>` : ''}
    ${q.gabaritoOriginal ? `<p class="mudo">Gabarito original: ${esc(q.gabaritoOriginal)} → atual: ${esc(q.gabarito || '—')}.</p>` : ''}
    ${q.notaSituacao ? `<p class="mudo">${esc(q.notaSituacao)}</p>` : ''}
  </div>`;
}

/** Dialogo "Anulada ou gabarito alterado". Devolve true se algo mudou. */
function dialogoSituacao(q) {
  return new Promise((resolver) => {
    const original = q.gabaritoOriginal || q.gabarito;
    const d = abrirDialogo(`
      <form method="dialog" novalidate>
        <div class="dialogo-corpo">
          <h2>Anulada ou gabarito alterado</h2>
          <p class="mudo pequeno" style="margin:6px 0 12px">Quando a banca anula uma questão ou muda o gabarito, marque aqui.
            Os resultados dos simulados já feitos são recalculados e a fila de revisão é ajustada.</p>
          <div class="bq-opcoes-situacao">
            <label class="marcar"><input type="radio" name="situacao" value="normal" ${q.situacao === 'normal' ? 'checked' : ''}> Válida, gabarito ${esc(q.gabarito || '—')}</label>
            <label class="marcar"><input type="radio" name="situacao" value="anulada" ${q.situacao === 'anulada' ? 'checked' : ''}> Anulada — não conta nos resultados e sai da fila</label>
            <label class="marcar"><input type="radio" name="situacao" value="alterada" ${q.situacao === 'alterada' ? 'checked' : ''}> Gabarito alterado para</label>
          </div>
          <div class="form-grade" style="margin-top:8px">
            <label class="campo"><span>Gabarito novo</span>
              <select name="gabarito">${q.alternativas.map((a) => `<option value="${esc(a.letra)}" ${a.letra === q.gabarito ? 'selected' : ''}>${esc(a.letra)} — ${esc(a.texto.slice(0, 60))}</option>`).join('')}</select>
              <small>Gabarito original: ${esc(original || '—')}</small></label>
            <label class="campo largo"><span>Observação (opcional)</span>
              <input type="text" name="nota" value="${esc(q.notaSituacao)}" placeholder="Ex.: anulada no gabarito definitivo, recurso aceito…"></label>
          </div>
        </div>
        <div class="dialogo-rodape"><div class="botoes">
          <button type="button" class="botao" id="cancelar">Cancelar</button>
          <button type="submit" class="botao primario">Salvar</button>
        </div></div>
      </form>`);
    d.classList.add('pequeno');
    let mudou = false;
    const form = d.querySelector('form');
    const sel = form.elements.gabarito;
    form.addEventListener('change', (e) => {
      if (e.target === sel) form.querySelector('[value="alterada"]').checked = true;
    });
    d.querySelector('#cancelar').addEventListener('click', () => d.close());
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const escolha = form.elements.situacao.value;
      const nota = form.elements.nota.value.trim();
      const msgs = [];
      if (escolha === 'anulada') {
        if (q.situacao !== 'anulada') { Q.marcarAnulada(q, true, nota); msgs.push('Questão anulada: não conta mais nos resultados.'); } else q.notaSituacao = nota;
      } else {
        if (q.situacao === 'anulada') { Q.marcarAnulada(q, false, nota); msgs.push('A questão voltou a valer.'); }
        const nova = escolha === 'normal' ? original : sel.value;
        const efeito = Q.alterarGabarito(q, nova, nota);
        if (nova !== original || escolha === 'normal') {
          if (efeito === 'saiu') msgs.push('Com o gabarito novo, sua última resposta está certa: a questão saiu da fila.');
          if (efeito === 'entrou') msgs.push('Com o gabarito novo, sua última resposta está errada: a questão entrou na fila de revisão.');
        }
        q.notaSituacao = nota;
      }
      mudou = true;
      await gravarQuestoes([q]);
      await atualizarResultadosNosObjetivos();
      await sincronizarPlanejador();
      d.close();
      avisar(msgs.join(' ') || 'Situação salva. Resultados recalculados.', 4500);
    });
    d.addEventListener('close', () => resolver(mudou));
  });
}

/** Editar uma questão inteira (do banco ou da importação). aoSalvar recebe a questão nova. */
function dialogoEditar(q, { titulo = 'Editar questão', aoSalvar }) {
  const materias = [...new Set(questoes.map(Q.materiaDe))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const d = abrirDialogo(`
    <form method="dialog" novalidate>
      <div class="dialogo-corpo">
        <h2>${esc(titulo)}</h2>
        <div class="form-grade" style="margin-top:14px">
          <label class="campo largo"><span>Enunciado *</span>
            <textarea name="enunciado" rows="6">${esc(q.enunciado)}</textarea></label>
          <label class="marcar largo"><input type="checkbox" name="certoErrado" ${q.certoErrado ? 'checked' : ''}> Questão de certo ou errado</label>
          <label class="campo largo" id="bq-ed-alts" ${q.certoErrado ? 'hidden' : ''}><span>Alternativas *</span>
            <textarea name="alternativas" rows="6">${esc(q.certoErrado ? '' : q.alternativas.map((a) => `${a.letra}) ${a.texto}`).join('\n'))}</textarea>
            <small>Uma por linha, na ordem. As letras são postas sozinhas (A, B, C…).</small></label>
          <label class="campo"><span>Gabarito *</span>
            <input type="text" name="gabarito" value="${esc(q.gabarito)}" maxlength="1" autocapitalize="characters" placeholder="Ex.: C"
              aria-describedby="bq-ed-gab"><small id="bq-ed-gab">${q.certoErrado ? 'C (certo) ou E (errado)' : 'A letra da alternativa certa'}</small></label>
          <label class="campo"><span>Matéria</span><input type="text" name="materia" list="bq-materias" value="${esc(q.materia)}"></label>
          <label class="campo"><span>Assunto</span><input type="text" name="assunto" value="${esc(q.assunto)}"></label>
          <label class="campo"><span>Banca</span><input type="text" name="banca" value="${esc(q.banca)}"></label>
          <label class="campo"><span>Ano</span><input type="text" name="ano" inputmode="numeric" value="${esc(q.ano)}"></label>
          <label class="campo"><span>Cargo</span><input type="text" name="cargo" value="${esc(q.cargo)}"></label>
          <label class="campo"><span>Órgão</span><input type="text" name="orgao" value="${esc(q.orgao)}"></label>
          <label class="campo largo"><span>Comentário (opcional)</span>
            <textarea name="comentario" rows="3">${esc(q.comentario)}</textarea></label>
        </div>
        <datalist id="bq-materias">${materias.map((m) => `<option value="${esc(m)}">`).join('')}</datalist>
      </div>
      <div class="dialogo-rodape"><div class="botoes">
        <button type="button" class="botao" id="cancelar">Cancelar</button>
        <button type="submit" class="botao primario">Salvar</button>
      </div></div>
    </form>`);
  const form = d.querySelector('form');
  form.elements.certoErrado.addEventListener('change', (e) => {
    d.querySelector('#bq-ed-alts').hidden = e.target.checked;
    d.querySelector('#bq-ed-gab').textContent = e.target.checked ? 'C (certo) ou E (errado)' : 'A letra da alternativa certa';
  });
  d.querySelector('#cancelar').addEventListener('click', () => d.close());
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(form);
    const ce = f.get('certoErrado') === 'on';
    const alts = ce ? [{ letra: 'C', texto: 'Certo' }, { letra: 'E', texto: 'Errado' }]
      : String(f.get('alternativas') || '').split('\n').map((l) => l.trim()).filter(Boolean)
        .map((l) => l.replace(/^\s*\(?[A-Ga-g]\s*[).:\-–]\s*/, ''))
        .map((t, k) => ({ letra: Q.LETRAS[k] || String(k + 1), texto: t }));
    const nova = {
      ...q,
      enunciado: String(f.get('enunciado') || '').trim(),
      certoErrado: ce,
      alternativas: alts,
      gabarito: String(f.get('gabarito') || '').trim().toUpperCase(),
      ...Object.fromEntries(['materia', 'assunto', 'banca', 'ano', 'cargo', 'orgao', 'comentario'].map((c) => [c, String(f.get(c) || '').trim()])),
    };
    const erro = Q.problemasDa(nova).find((p) => p.nivel === 'erro');
    if (erro) { avisar(erro.texto, 4000); return; }
    await aoSalvar(nova);
    d.close();
  });
}

/** Copiar instruções (com plano B: mostrar o texto). */
async function copiarInstrucoes(modo = estado.modoInstrucoes) {
  if (await copiarTexto(Q.instrucoes(modo))) {
    avisar(modo === 'material'
      ? 'Instruções copiadas. Preencha quantidade, banca e matéria, cole no Claude e envie o material.'
      : 'Instruções copiadas. Cole numa conversa com o Claude e envie o PDF da prova e do gabarito.', 5000);
  } else verInstrucoes(modo);
}

function verInstrucoes(modo = estado.modoInstrucoes) {
  const d = abrirDialogo(`
    <div class="dialogo-corpo">
      <h2>Instruções para o Claude</h2>
      <label class="campo" style="margin:10px 0"><span>Para</span>
        <select id="bq-modo-dialogo">${Object.entries(Q.MODOS_INSTRUCOES).map(([v, r]) => `<option value="${v}" ${v === modo ? 'selected' : ''}>${esc(r)}</option>`).join('')}</select></label>
      <textarea class="im-texto im-instrucoes" readonly aria-label="Instruções">${esc(Q.instrucoes(modo))}</textarea>
    </div>
    <div class="dialogo-rodape"><div class="botoes">
      <button type="button" class="botao" value="fechar">Fechar</button>
      <button type="button" class="botao primario" id="copiar-dialogo">${ICONES.colar} Copiar</button>
    </div></div>`);
  const sel = d.querySelector('#bq-modo-dialogo');
  const area_ = d.querySelector('textarea');
  sel.addEventListener('change', () => { estado.modoInstrucoes = sel.value; area_.value = Q.instrucoes(sel.value); });
  d.querySelector('[value="fechar"]').addEventListener('click', () => d.close());
  d.querySelector('#copiar-dialogo').addEventListener('click', async () => {
    if (await copiarTexto(area_.value)) { avisar('Instruções copiadas.'); d.close(); } else { area_.focus(); area_.select(); avisar('Selecionei o texto: copie com Ctrl+C.'); }
  });
}

/* ------------------------------------------------------------------------
 * Aba Banco
 * ---------------------------------------------------------------------- */

const SITUACOES_FILTRO = {
  '': 'Todas', normal: 'Válidas', anulada: 'Anuladas', alterada: 'Gabarito alterado',
  fila: 'Na fila de revisão', nunca: 'Nunca respondidas', errei: 'Que já errei',
};

function filtrarBanco() {
  const f = estado.banco;
  return questoes.filter((q) => {
    if (f.materia && Q.materiaDe(q) !== f.materia) return false;
    if (f.banca && (q.banca || '') !== f.banca) return false;
    if (f.ano && String(q.ano || '') !== f.ano) return false;
    if (f.situacao === 'fila' && !q.revisao?.ativa) return false;
    if (f.situacao === 'nunca' && q.respostas.length) return false;
    if (f.situacao === 'errei' && !q.respostas.some((r) => r.resposta !== q.gabarito)) return false;
    if (['normal', 'anulada', 'alterada'].includes(f.situacao) && q.situacao !== f.situacao) return false;
    if (f.busca && !Q.contem([q.enunciado, q.assunto, q.materia, q.banca, q.cargo, q.orgao, q.comentario, ...q.alternativas.map((a) => a.texto)].join(' '), f.busca)) return false;
    return true;
  }).sort((a, b) => Q.materiaDe(a).localeCompare(Q.materiaDe(b), 'pt-BR') || String(b.ano).localeCompare(String(a.ano)) || (Number(a.numero) || 0) - (Number(b.numero) || 0));
}

const valoresUnicos = (fn) => [...new Set(questoes.map(fn).filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b), 'pt-BR'));

function opcoes(lista, valor, todos) {
  return `<option value="">${esc(todos)}</option>${lista.map((v) => `<option value="${esc(v)}" ${String(v) === valor ? 'selected' : ''}>${esc(v)}</option>`).join('')}`;
}

function desenharBanco() {
  if (!questoes.length) {
    area.innerHTML = `
      <section class="cartao pl-comecar bq-comecar">
        <h2>Comece pelo banco de questões</h2>
        <ol class="pl-passos">
          <li><strong>Copie as instruções</strong> e cole numa conversa com o Claude, junto com o PDF de uma prova e do gabarito.</li>
          <li><strong>Importe</strong> o JSON que ele responder (ou um CSV de uma planilha). Você revisa tudo antes de salvar; repetidas são avisadas.</li>
          <li><strong>Faça simulados</strong> por matéria, banca, ano ou aleatórios, com cronômetro se quiser. A correção vem no fim.</li>
          <li>As que você <strong>errar</strong> entram sozinhas na <strong>fila de revisão</strong> (1, 3, 7, 15, 30 e 60 dias depois), que aparece na Rotina e no Planejador.</li>
        </ol>
        <div class="botoes">
          <a class="botao primario" href="#/questoes/importar">${ICONES.subir} Importar questões</a>
          <button type="button" class="botao" id="bq-copiar">${ICONES.colar} Copiar instruções</button>
          <button type="button" class="botao fantasma" id="bq-ver">Ver instruções</button>
        </div>
        <p class="mudo pequeno">O app não se conecta à internet: a conversa com o Claude acontece fora dele.</p>
      </section>`;
    area.querySelector('#bq-copiar').addEventListener('click', () => copiarInstrucoes('prova'));
    area.querySelector('#bq-ver').addEventListener('click', () => verInstrucoes('prova'));
    return;
  }
  const f = estado.banco;
  const fila = Q.filaDoDia(questoes, objetivos).total;
  const nMaterias = valoresUnicos(Q.materiaDe).length;
  area.innerHTML = `
    <div class="bq-topo bq-banco-topo">
      <div>
        <h2>Banco de questões</h2>
        <p class="mudo pequeno">${plural(questoes.length, 'questão', 'questões')} · ${plural(nMaterias, 'matéria', 'matérias')}${fila ? ` · <a href="#/questoes/revisao"><strong>${plural(fila, 'para revisar hoje', 'para revisar hoje')}</strong></a>` : ''}</p>
      </div>
      <div class="botoes">
        <a class="botao primario" href="#/questoes/simulados/novo">Novo simulado</a>
        <details class="bq-menu">
          <summary class="botao" aria-label="Mais opções">Mais <span aria-hidden="true">▾</span></summary>
          <div class="bq-menu-lista" role="menu">
            <a class="botao fantasma" role="menuitem" href="#/questoes/importar">${ICONES.subir} Importar questões</a>
            <button type="button" class="botao fantasma" role="menuitem" id="bq-copiar">${ICONES.colar} Copiar instruções</button>
            <label class="marcar bq-menu-opcao"><input type="checkbox" id="bq-auto" ${gabaritoAuto ? 'checked' : ''}> Mostrar gabarito automaticamente</label>
          </div>
        </details>
      </div>
    </div>
    <div class="bq-busca-linha">
      <label class="campo busca"><span class="oculto-visual">Buscar</span>
        <input type="search" id="bq-busca" placeholder="Buscar no enunciado, assunto, alternativas…" value="${esc(f.busca)}"></label>
      <button type="button" class="botao" id="bq-filtros-botao" aria-expanded="${f.filtrosAbertos}" aria-controls="bq-filtros"></button>
    </div>
    <div class="filtros bq-filtros" id="bq-filtros" ${f.filtrosAbertos ? '' : 'hidden'}>
      <label class="campo"><span>Matéria</span><select data-filtro="materia">${opcoes(valoresUnicos(Q.materiaDe), f.materia, 'Todas as matérias')}</select></label>
      <label class="campo"><span>Banca</span><select data-filtro="banca">${opcoes(valoresUnicos((q) => q.banca), f.banca, 'Todas as bancas')}</select></label>
      <label class="campo"><span>Ano</span><select data-filtro="ano">${opcoes(valoresUnicos((q) => String(q.ano || '')).reverse(), f.ano, 'Todos os anos')}</select></label>
      <label class="campo"><span>Situação</span><select data-filtro="situacao">${Object.entries(SITUACOES_FILTRO).map(([v, r]) => `<option value="${v}" ${v === f.situacao ? 'selected' : ''}>${esc(r)}</option>`).join('')}</select></label>
    </div>
    <div id="bq-lista"></div>`;

  const menu = area.querySelector('.bq-menu');
  const fecharMenu = (e) => {
    if (!menu.isConnected) { document.removeEventListener('click', fecharMenu); return; }
    if (menu.open && !menu.contains(e.target)) menu.open = false;
  };
  document.addEventListener('click', fecharMenu);
  menu.addEventListener('keydown', (e) => { if (e.key === 'Escape') { menu.open = false; menu.querySelector('summary').focus(); } });
  area.querySelector('#bq-copiar').addEventListener('click', () => { menu.open = false; copiarInstrucoes('prova'); });
  area.querySelector('#bq-auto').addEventListener('change', async (e) => {
    gabaritoAuto = e.target.checked;
    await gravarConfig(CHAVE_GABARITO, gabaritoAuto);
    avisar(gabaritoAuto ? 'O gabarito vai aparecer junto com as questões.' : 'O gabarito fica oculto até você tocar em “Ver resposta”.', 3500);
    desenharListaBanco();
  });

  const botaoFiltros = area.querySelector('#bq-filtros-botao');
  const painel = area.querySelector('#bq-filtros');
  const atualizarBotaoFiltros = () => {
    const n = filtrosAtivos();
    botaoFiltros.innerHTML = `${ICONES.filtro} Filtros${n ? ` · ${n}` : ''}`;
    botaoFiltros.classList.toggle('ativo', n > 0);
    botaoFiltros.setAttribute('aria-label', n ? `Filtros, ${plural(n, 'ativo', 'ativos')}` : 'Filtros');
  };
  botaoFiltros.addEventListener('click', () => {
    f.filtrosAbertos = !f.filtrosAbertos;
    painel.hidden = !f.filtrosAbertos;
    botaoFiltros.setAttribute('aria-expanded', String(f.filtrosAbertos));
  });
  let tempo = null;
  area.querySelector('#bq-busca').addEventListener('input', (e) => {
    clearTimeout(tempo);
    tempo = setTimeout(() => { f.busca = e.target.value.trim() ? e.target.value : ''; f.limite = POR_PAGINA; desenharListaBanco(); }, 200);
  });
  area.querySelectorAll('[data-filtro]').forEach((s) => s.addEventListener('change', () => {
    f[s.dataset.filtro] = s.value;
    f.limite = POR_PAGINA;
    atualizarBotaoFiltros();
    desenharListaBanco();
  }));
  atualizarBotaoFiltros();
  const lista = area.querySelector('#bq-lista');
  ligarListaBanco(lista);
  lista.addEventListener('click', (e) => {
    if (e.target.closest('[data-limpar]')) {
      Object.assign(f, { busca: '', materia: '', banca: '', ano: '', situacao: '', limite: POR_PAGINA, aberta: '', limites: {} });
      f.assuntos.clear();
      area.querySelector('#bq-busca').value = '';
      area.querySelectorAll('[data-filtro]').forEach((s) => { s.value = ''; });
      atualizarBotaoFiltros();
      desenharListaBanco();
      area.querySelector('.bq-banco-topo').scrollIntoView({ block: 'nearest' });
      return;
    }
    const m = e.target.closest('[data-abrir-materia]');
    if (m) {
      f.aberta = m.dataset.abrirMateria;
      f.assuntos.clear();
      f.limites = {};
      desenharListaBanco();
      return;
    }
    const mais = e.target.closest('[data-mais-assunto]');
    if (mais) {
      const k = mais.dataset.maisAssunto;
      f.limites[k] = (f.limites[k] || POR_PAGINA) + POR_PAGINA;
      desenharAssunto(mais.closest('.bq-assunto'));
    }
  });
  // Abrir/fechar um assunto: as questões só entram na tela quando o grupo abre.
  lista.addEventListener('toggle', (e) => {
    const g = e.target;
    if (g.classList?.contains('bq-assunto')) {
      if (g.open) f.assuntos.add(g.dataset.assunto); else f.assuntos.delete(g.dataset.assunto);
      desenharAssunto(g);
    } else if (g.classList?.contains('bq-questao') && !g.open) {
      mostrarResposta(g, gabaritoAuto); // ao sair da questão, ela volta como estava
    }
  }, true);
  desenharListaBanco();
}

const filtrosAtivos = () => ['materia', 'banca', 'ano', 'situacao'].filter((c) => estado.banco[c]).length;

/** Mostra ou oculta a resposta de uma questão do banco, só nela. */
function mostrarResposta(cartao, revelada) {
  const q = porId.get(cartao.dataset.id);
  if (!q) return;
  cartao.querySelector('.bq-resposta').innerHTML = areaResposta(q, revelada);
  const b = cartao.querySelector('[data-acao="resposta"]');
  b.outerHTML = botaoResposta(revelada);
  cartao.dataset.revelada = revelada ? 'sim' : 'nao';
  cartao.classList.toggle('anulada', revelada && Q.anulada(q));
  const situ = cartao.querySelector('.bq-situ');
  if (situ) situ.innerHTML = revelada ? etiquetaSituacao(q) : '';
}

/** Taxa de acerto de um grupo de questões (respostas dadas em simulados e revisões). */
function taxaDeAcerto(lista) {
  let total = 0;
  let acertos = 0;
  for (const q of lista) {
    if (Q.anulada(q)) continue;
    for (const r of q.respostas) {
      if (r.resposta === undefined) continue;
      total++;
      if (r.resposta === q.gabarito) acertos++;
    }
  }
  return total ? { pct: Math.round((acertos / total) * 100), total } : null;
}

function cartaoQuestao(q) {
  const resp = q.respostas.filter((r) => r.resposta !== undefined);
  const acertos = resp.filter((r) => r.resposta === q.gabarito).length;
  const historico = resp.length ? `respondida ${resp.length}× · acertou ${acertos}` : 'nunca respondida';
  const revelada = gabaritoAuto;
  return `
    <details class="cartao bq-questao ${revelada && Q.anulada(q) ? 'anulada' : ''}" data-id="${esc(q.id)}" data-revelada="${revelada ? 'sim' : 'nao'}">
      <summary>
        <span class="etiquetas">${etiquetasQuestao(q, { situacao: false })}<span class="bq-situ">${revelada ? etiquetaSituacao(q) : ''}</span></span>
        <span class="bq-previa">${q.numero ? `<span class="mudo">${esc(q.numero)}. </span>` : ''}${esc(q.enunciado)}</span>
        <span class="mudo pequeno">${esc(historico)}</span>
      </summary>
      <div class="bq-corpo">
        <p class="bq-enunciado">${esc(q.enunciado)}</p>
        <div class="bq-resposta">${areaResposta(q, revelada)}</div>
        <div class="botoes bq-acoes">
          ${botaoResposta(revelada)}
          <button type="button" class="botao" data-acao="editar">${ICONES.lapis} Editar</button>
          <button type="button" class="botao" data-acao="situacao">Anulada / gabarito</button>
          ${q.revisao?.ativa
    ? '<button type="button" class="botao fantasma" data-acao="tirar-fila">Tirar da fila de revisão</button>'
    : Q.anulada(q) ? '' : '<button type="button" class="botao fantasma" data-acao="por-fila">Pôr na fila de revisão</button>'}
          <button type="button" class="botao fantasma perigo-texto" data-acao="excluir">${ICONES.lixeira} Excluir</button>
        </div>
      </div>
    </details>`;
}

/**
 * O que aparece abaixo da busca:
 *   busca ou filtro → lista de resultados (30 por vez)
 *   matéria aberta  → os assuntos dela, recolhidos
 *   nada            → resumo por matéria, sem nenhuma questão
 */
function desenharListaBanco() {
  const f = estado.banco;
  const el = area.querySelector('#bq-lista');
  if (!el) return;
  if (f.busca || filtrosAtivos()) return desenharResultados(el);
  if (f.aberta && questoes.some((q) => Q.materiaDe(q) === f.aberta)) return desenharMateria(el);
  f.aberta = '';
  return desenharResumoMaterias(el);
}

const voltarResumo = (texto = 'Voltar ao resumo') => `<button type="button" class="botao fantasma" data-limpar>${ICONES.anterior} ${esc(texto)}</button>`;
const textoTaxa = (t) => (t ? `${t.pct}% de acerto` : 'sem respostas ainda');

function desenharResumoMaterias(el) {
  const grupos = new Map();
  for (const q of questoes) {
    const m = Q.materiaDe(q);
    if (!grupos.has(m)) grupos.set(m, []);
    grupos.get(m).push(q);
  }
  const linhas = [...grupos.entries()]
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], 'pt-BR'));
  el.innerHTML = `
    <h3 class="oculto-visual">Matérias</h3>
    <ul class="bq-resumo" role="list">${linhas.map(([m, lista]) => {
      const t = taxaDeAcerto(lista);
      return `<li><button type="button" class="cartao bq-resumo-mat" data-abrir-materia="${esc(m)}">
        <span class="bq-resumo-nome">${esc(m)}</span>
        <span class="bq-resumo-num"><strong>${plural(lista.length, 'questão', 'questões')}</strong>
          <span class="mudo pequeno">${esc(textoTaxa(t))}</span></span>
        ${t ? barraPct(t.pct, `${m}: ${t.pct}% de acerto`) : '<span class="barra vazia" aria-hidden="true"><span style="width:0"></span></span>'}
        <span class="bq-resumo-seta" aria-hidden="true">${ICONES.proximo}</span>
      </button></li>`;
    }).join('')}</ul>`;
}

const chaveAssunto = (q) => q.assunto?.trim() || '';

function questoesDoAssunto(assunto) {
  return questoes.filter((q) => Q.materiaDe(q) === estado.banco.aberta && chaveAssunto(q) === assunto)
    .sort((a, b) => String(b.ano).localeCompare(String(a.ano)) || (Number(a.numero) || 0) - (Number(b.numero) || 0));
}

function desenharMateria(el) {
  const f = estado.banco;
  const daMateria = questoes.filter((q) => Q.materiaDe(q) === f.aberta);
  const grupos = new Map();
  for (const q of daMateria) {
    const k = chaveAssunto(q);
    grupos.set(k, (grupos.get(k) || 0) + 1);
  }
  const ordem = [...grupos.entries()].sort((a, b) => (!a[0]) - (!b[0]) || b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR'));
  const t = taxaDeAcerto(daMateria);
  el.innerHTML = `
    <div class="bq-materia-topo">
      ${voltarResumo()}
      <div>
        <h3>${esc(f.aberta)}</h3>
        <p class="mudo pequeno">${plural(daMateria.length, 'questão', 'questões')} · ${plural(grupos.size, 'assunto', 'assuntos')} · ${esc(textoTaxa(t))}</p>
      </div>
    </div>
    <div class="ck-materias bq-assuntos">${ordem.map(([a, n]) => `
      <details class="ck-materia bq-assunto" data-assunto="${esc(a)}" ${f.assuntos.has(a) ? 'open' : ''}>
        <summary>
          <span class="ck-materia-nome"><strong>${a ? esc(a) : 'Sem assunto'}</strong></span>
          <span class="ck-materia-conta">${plural(n, 'questão', 'questões')}</span>
        </summary>
        <div class="ck-materia-corpo bq-assunto-corpo"></div>
      </details>`).join('')}</div>`;
  el.querySelectorAll('.bq-assunto[open]').forEach(desenharAssunto);
}

function desenharAssunto(g) {
  const corpo = g.querySelector('.bq-assunto-corpo');
  if (!g.open) { corpo.innerHTML = ''; return; }
  const k = g.dataset.assunto;
  const lista = questoesDoAssunto(k);
  const limite = estado.banco.limites[k] || POR_PAGINA;
  corpo.innerHTML = listaPaginada(lista, limite, `data-mais-assunto="${esc(k)}"`);
}

/** Cartões + "X de Y questões" + "Carregar mais". */
function listaPaginada(lista, limite, atributoMais) {
  const mostrar = lista.slice(0, limite);
  const resto = lista.length - mostrar.length;
  return `
    <p class="mudo pequeno contagem">${mostrar.length} de ${plural(lista.length, 'questão', 'questões')}</p>
    <div class="bq-lista">${mostrar.map(cartaoQuestao).join('')}</div>
    ${resto > 0 ? `<div class="botoes bq-mais"><button type="button" class="botao" ${atributoMais}>Carregar mais ${Math.min(POR_PAGINA, resto)}</button></div>` : ''}`;
}

function desenharResultados(el) {
  const lista = filtrarBanco();
  const topo = `<div class="bq-resultados-topo">${voltarResumo('Limpar e voltar ao resumo')}</div>`;
  if (!lista.length) { el.innerHTML = `${topo}<div class="vazio">Nenhuma questão com essa busca ou esses filtros.</div>`; return; }
  el.innerHTML = topo + listaPaginada(lista, estado.banco.limite, 'data-mais-lista');
  el.querySelector('[data-mais-lista]')?.addEventListener('click', () => { estado.banco.limite += POR_PAGINA; desenharListaBanco(); });
}

function ligarListaBanco(el) {
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-acao]');
    if (!b) return;
    const cartao = b.closest('[data-id]');
    const q = porId.get(cartao.dataset.id);
    if (!q) return;
    if (b.dataset.acao === 'resposta') {
      mostrarResposta(cartao, cartao.dataset.revelada !== 'sim');
      cartao.querySelector('[data-acao="resposta"]').focus();
      return;
    }
    const reabrir = () => {
      const novo = document.createElement('div');
      novo.innerHTML = cartaoQuestao(porId.get(q.id));
      novo.firstElementChild.open = true;
      cartao.replaceWith(novo.firstElementChild);
    };
    if (b.dataset.acao === 'editar') {
      dialogoEditar(q, {
        aoSalvar: async (nova) => {
          nova.impressao = Q.impressao(nova);
          const igual = questoes.find((x) => x.id !== q.id && x.impressao === nova.impressao);
          Object.assign(q, nova);
          await gravarQuestoes([q]);
          await atualizarResultadosNosObjetivos();
          avisar(igual ? 'Salvo. Atenção: ficou igual a outra questão do banco.' : 'Questão salva.', igual ? 4500 : 2600);
          reabrir();
        },
      });
    } else if (b.dataset.acao === 'situacao') {
      if (await dialogoSituacao(q)) reabrir();
    } else if (b.dataset.acao === 'tirar-fila') {
      q.revisao = { ...q.revisao, ativa: false, saiu: 'manual' };
      await gravarQuestoes([q]);
      await sincronizarPlanejador();
      avisar('Saiu da fila de revisão.');
      reabrir();
    } else if (b.dataset.acao === 'por-fila') {
      Q.entrarNaRevisao(q);
      await gravarQuestoes([q]);
      await sincronizarPlanejador();
      avisar('Na fila: primeira revisão amanhã.');
      reabrir();
    } else if (b.dataset.acao === 'excluir') {
      const ok = await confirmar({
        titulo: 'Excluir esta questão?',
        texto: 'Ela sai do banco e da fila. Os simulados já feitos continuam com o resultado que tinham. Isso não pode ser desfeito.',
        botao: 'Excluir', perigo: true,
      });
      if (!ok) return;
      await excluir('questoes', q.id);
      questoes = questoes.filter((x) => x.id !== q.id);
      porId.delete(q.id);
      await sincronizarPlanejador();
      avisar('Questão excluída.');
      desenharListaBanco();
    }
  });
}

/* ------------------------------------------------------------------------
 * Importar (JSON ou CSV)
 * ---------------------------------------------------------------------- */

async function desenharImportar() {
  rascunho = await lerConfig(CHAVE_IMPORTACAO);
  if (rascunho) {
    // As questões do banco podem ter mudado enquanto a revisão esperava.
    Q.marcarRepetidas(rascunho.itens, questoes);
    return desenharRevisaoImport();
  }
  return desenharColar();
}

function desenharColar(erros = [], avisos = []) {
  area.innerHTML = `
    <div class="cabecalho bq-sub">
      <h2>Importar questões</h2>
      <a class="botao fantasma" href="#/questoes/banco">${ICONES.anterior} Banco</a>
    </div>
    <div class="im-colar">
      <section class="cartao im-como">
        <h2>Como funciona</h2>
        <ol class="im-passos">
          <li><strong>Copie as instruções</strong> e cole numa conversa com o Claude, junto com o PDF da prova e do gabarito (ou de um material de estudo).</li>
          <li><strong>Copie o JSON</strong> que ele responder e cole ao lado. Também serve um CSV de planilha.</li>
          <li><strong>Revise</strong>: o app confere cada questão, avisa as repetidas e deixa corrigir antes de salvar.</li>
        </ol>
        <label class="campo"><span>Instruções para</span>
          <select id="bq-modo">${Object.entries(Q.MODOS_INSTRUCOES).map(([v, r]) => `<option value="${v}" ${v === estado.modoInstrucoes ? 'selected' : ''}>${esc(r)}</option>`).join('')}</select></label>
        <div class="botoes">
          <button type="button" class="botao primario" id="copiar">${ICONES.colar} Copiar instruções</button>
          <button type="button" class="botao fantasma" id="ver">Ver instruções</button>
        </div>
        <details class="im-avisos">
          <summary>Formato do CSV</summary>
          <p class="pequeno mudo">Primeira linha com os nomes das colunas (separadas por ; , ou tab). Só “enunciado”, as alternativas e “gabarito” são obrigatórias:</p>
          <pre class="im-trecho">${esc(Q.CABECALHO_CSV)}</pre>
          <p class="pequeno mudo">Certo ou errado: deixe as colunas A–E vazias e use C ou E no gabarito. “anulada”: sim ou vazio.</p>
        </details>
        <p class="mudo pequeno">O app não se conecta à internet: aqui só entra o texto que você colar ou o arquivo que abrir.</p>
      </section>
      <section class="cartao im-entrada">
        <h2><label for="bq-texto">Questões em JSON ou CSV</label></h2>
        <textarea id="bq-texto" class="im-texto" spellcheck="false" autocomplete="off" autocapitalize="off"
          placeholder='{ "banca": "…", "ano": 2024, "questoes": [ … ] }'>${esc(estado.textoColado)}</textarea>
        ${estado.nomeArquivo ? `<p class="mudo pequeno">Arquivo: ${esc(estado.nomeArquivo)}</p>` : ''}
        <div id="bq-retorno">${retornoErros(erros, avisos)}</div>
        <div class="botoes">
          <button type="button" class="botao primario" id="verificar">Verificar e revisar</button>
          <button type="button" class="botao" id="exemplo">Colar um exemplo</button>
          <button type="button" class="botao fantasma" id="abrir">${ICONES.subir} Abrir arquivo .json ou .csv</button>
          <input type="file" id="arquivo" accept="application/json,.json,.csv,.tsv,.txt,text/csv" hidden>
        </div>
      </section>
    </div>`;
  const texto = area.querySelector('#bq-texto');
  texto.addEventListener('input', () => { estado.textoColado = texto.value; estado.nomeArquivo = ''; });
  area.querySelector('#bq-modo').addEventListener('change', (e) => { estado.modoInstrucoes = e.target.value; });
  area.querySelector('#copiar').addEventListener('click', () => copiarInstrucoes());
  area.querySelector('#ver').addEventListener('click', () => verInstrucoes());
  area.querySelector('#exemplo').addEventListener('click', () => {
    texto.value = Q.exemplo();
    estado.textoColado = texto.value;
    estado.nomeArquivo = '';
    area.querySelector('#bq-retorno').innerHTML = '<p class="mudo pequeno">Exemplo fictício colado (8 questões). Toque em “Verificar e revisar”.</p>';
  });
  const arquivo = area.querySelector('#arquivo');
  area.querySelector('#abrir').addEventListener('click', () => arquivo.click());
  arquivo.addEventListener('change', async () => {
    const f = arquivo.files[0];
    arquivo.value = '';
    if (!f) return;
    if (f.size > 15 * 1024 * 1024) { avisar('Arquivo grande demais (mais de 15 MB). Divida em partes.', 5000); return; }
    texto.value = await f.text();
    estado.textoColado = texto.value;
    estado.nomeArquivo = f.name;
    verificar();
  });
  area.querySelector('#verificar').addEventListener('click', verificar);
  if (erros.length) area.querySelector('#bq-retorno').scrollIntoView({ block: 'nearest' });
}

function retornoErros(erros, avisos) {
  if (!erros.length) return '';
  return `
    <div class="im-erro" role="alert">
      ${erros.map((e) => `
        <h3>${esc(e.titulo)}</h3>
        ${e.detalhe ? `<p>${esc(e.detalhe)}</p>` : ''}
        ${e.trecho ? `<pre class="im-trecho">${esc(e.trecho)}</pre>` : ''}
        ${e.dicas?.length ? `<ul>${e.dicas.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>` : ''}`).join('')}
      ${avisos.length ? `<p class="mudo pequeno">${avisos.map(esc).join(' ')}</p>` : ''}
    </div>`;
}

async function verificar() {
  const texto = area.querySelector('#bq-texto').value;
  estado.textoColado = texto;
  const lido = Q.lerEntrada(texto, estado.nomeArquivo);
  if (lido.erros.length) {
    area.querySelector('#bq-retorno').innerHTML = retornoErros(lido.erros, lido.avisos);
    area.querySelector('#bq-retorno').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    return;
  }
  rascunho = {
    texto, formato: lido.formato, nomeArquivo: estado.nomeArquivo, avisos: lido.avisos,
    itens: Q.prepararRevisao(lido, questoes), criadoEm: new Date().toISOString(),
  };
  estado.filtroImport = 'todas';
  estado.limiteImport = POR_PAGINA_REVISAO;
  reveladasImport.clear();
  await guardarRascunho();
  desenharRevisaoImport();
}

function guardarRascunho(agora = true) {
  clearTimeout(gravarDepois);
  const fazer = () => gravarConfig(CHAVE_IMPORTACAO, rascunho).catch((e) => console.error(e));
  if (agora) return fazer();
  gravarDepois = setTimeout(fazer, 400);
  return null;
}

const ROTULO_ESTADO = { ok: 'pronta', aviso: 'com aviso', erro: 'com erro', duplicada: 'já está no banco', repetida: 'repetida no arquivo' };
const CLASSE_ESTADO = { ok: 'ok', aviso: 'confirmar', erro: 'perigo', duplicada: 'alerta', repetida: 'alerta' };
const FILTROS_IMPORT = { todas: 'Todas', problemas: 'Com aviso ou erro', repetidas: 'Repetidas', incluidas: 'Que vão ser salvas' };

function contagemImport() {
  const c = { ok: 0, aviso: 0, erro: 0, duplicada: 0, repetida: 0, incluir: 0 };
  for (const it of rascunho.itens) {
    c[Q.estadoDoItem(it)]++;
    if (it.incluir && Q.estadoDoItem(it) !== 'erro') c.incluir++;
  }
  return c;
}

function desenharRevisaoImport() {
  area.innerHTML = `
    <div class="im-revisao">
      <div class="cabecalho bq-sub">
        <div>
          <h2>Revisar questões</h2>
          <p class="mudo pequeno">Nada é gravado até você tocar em “Salvar”. ${rascunho.nomeArquivo ? `Arquivo: ${esc(rascunho.nomeArquivo)}.` : ''} Formato: ${rascunho.formato === 'csv' ? 'CSV' : 'JSON'}.</p>
        </div>
        <div class="botoes">
          <button type="button" class="botao fantasma" id="voltar-texto">${ICONES.anterior} Editar o texto</button>
          <button type="button" class="botao perigo" id="descartar">${ICONES.lixeira} Descartar</button>
        </div>
      </div>
      <section class="cartao bq-import-topo" id="bq-resumo"></section>
      <section class="cartao bq-preencher">
        <h3>Preencher o que está vazio</h3>
        <p class="mudo pequeno">Vale só para as questões que não têm esse dado.</p>
        <div class="bq-preencher-campos">
          <label class="mini"><span>Matéria</span><input type="text" data-preencher="materia" list="bq-mat-import"></label>
          <label class="mini"><span>Banca</span><input type="text" data-preencher="banca"></label>
          <label class="mini"><span>Ano</span><input type="text" data-preencher="ano" inputmode="numeric"></label>
          <label class="mini"><span>Cargo</span><input type="text" data-preencher="cargo"></label>
          <button type="button" class="botao" id="preencher">Preencher</button>
        </div>
        <datalist id="bq-mat-import">${valoresUnicos(Q.materiaDe).map((m) => `<option value="${esc(m)}">`).join('')}</datalist>
      </section>
      <div id="bq-itens" class="bq-itens"></div>
      <div class="im-barra" id="bq-barra"></div>
    </div>`;
  area.querySelector('#voltar-texto').addEventListener('click', () => {
    estado.textoColado = rascunho.texto || '';
    estado.nomeArquivo = rascunho.nomeArquivo || '';
    desenharColar();
    avisar('A revisão continua guardada até você verificar um texto novo ou descartar.', 4000);
  });
  area.querySelector('#descartar').addEventListener('click', async () => {
    await excluir('config', CHAVE_IMPORTACAO);
    rascunho = null;
    reveladasImport.clear();
    estado.textoColado = '';
    estado.nomeArquivo = '';
    avisar('Importação descartada. Nada foi gravado.');
    desenharColar();
  });
  area.querySelector('#preencher').addEventListener('click', async () => {
    const valores = {};
    area.querySelectorAll('[data-preencher]').forEach((i) => { if (i.value.trim()) valores[i.dataset.preencher] = i.value.trim(); });
    if (!Object.keys(valores).length) { avisar('Escreva pelo menos um valor para preencher.'); return; }
    let n = 0;
    for (const it of rascunho.itens) {
      let mudou = false;
      for (const [c, v] of Object.entries(valores)) if (!it.q[c]) { it.q[c] = v; mudou = true; }
      if (mudou) n++;
    }
    await guardarRascunho();
    desenharItensImport();
    avisar(n ? `${plural(n, 'questão preenchida', 'questões preenchidas')}.` : 'Nenhuma questão tinha esses campos vazios.');
  });
  ligarItensImport(area.querySelector('#bq-itens'));
  desenharItensImport();
}

function desenharResumoImport() {
  const c = contagemImport();
  const total = rascunho.itens.length;
  area.querySelector('#bq-resumo').innerHTML = `
    <div class="bq-numeros">
      <div><strong>${total}</strong><span class="mudo pequeno">lidas</span></div>
      <div><strong class="t-ok">${c.ok}</strong><span class="mudo pequeno">prontas</span></div>
      <div><strong class="t-aviso">${c.aviso}</strong><span class="mudo pequeno">com aviso</span></div>
      <div><strong class="t-erro">${c.erro}</strong><span class="mudo pequeno">com erro</span></div>
      <div><strong class="t-rep">${c.duplicada + c.repetida}</strong><span class="mudo pequeno">repetidas</span></div>
    </div>
    ${rascunho.avisos?.length ? `<details class="im-avisos"><summary>${plural(rascunho.avisos.length, 'observação da leitura', 'observações da leitura')}</summary>
      <ul>${rascunho.avisos.map((a) => `<li>${esc(a)}</li>`).join('')}</ul></details>` : ''}
    <div class="im-progresso-linha">
      <div class="alternador" role="group" aria-label="Mostrar">
        ${Object.entries(FILTROS_IMPORT).map(([v, r]) => `<button type="button" class="botao" data-filtro-import="${v}" aria-pressed="${estado.filtroImport === v}">${esc(r)}</button>`).join('')}
      </div>
      <div class="botoes">
        <button type="button" class="botao fantasma" data-todas="1">Incluir todas as válidas</button>
        <button type="button" class="botao fantasma" data-todas="0">Não incluir nenhuma</button>
      </div>
    </div>`;
  area.querySelectorAll('[data-filtro-import]').forEach((b) => b.addEventListener('click', () => {
    estado.filtroImport = b.dataset.filtroImport;
    estado.limiteImport = POR_PAGINA_REVISAO;
    desenharItensImport();
  }));
  area.querySelectorAll('[data-todas]').forEach((b) => b.addEventListener('click', async () => {
    const sim = b.dataset.todas === '1';
    for (const it of rascunho.itens) {
      const e = Q.estadoDoItem(it);
      it.incluir = sim && (e === 'ok' || e === 'aviso');
    }
    await guardarRascunho();
    desenharItensImport();
  }));
  area.querySelector('#bq-barra').innerHTML = `
    <p class="pequeno">${c.incluir ? `<strong>${plural(c.incluir, 'questão vai', 'questões vão')}</strong> para o banco` : 'Marque “Incluir” nas questões que quer salvar.'}${c.erro ? ` · ${plural(c.erro, 'com erro fica', 'com erro ficam')} de fora até ser corrigida${c.erro === 1 ? '' : 's'}` : ''}${c.duplicada + c.repetida ? ` · ${c.duplicada + c.repetida} repetida${c.duplicada + c.repetida === 1 ? '' : 's'}` : ''}</p>
    <button type="button" class="botao primario" id="salvar-import" ${c.incluir ? '' : 'disabled'}>Salvar ${c.incluir || ''}</button>`;
  area.querySelector('#salvar-import').addEventListener('click', salvarImportacao);
}

function itensFiltrados() {
  return rascunho.itens.filter((it) => {
    const e = Q.estadoDoItem(it);
    if (estado.filtroImport === 'problemas') return e === 'aviso' || e === 'erro';
    if (estado.filtroImport === 'repetidas') return e === 'duplicada' || e === 'repetida';
    if (estado.filtroImport === 'incluidas') return it.incluir && e !== 'erro';
    return true;
  });
}

function desenharItensImport() {
  desenharResumoImport();
  const el = area.querySelector('#bq-itens');
  const lista = itensFiltrados();
  if (!lista.length) { el.innerHTML = '<div class="vazio">Nenhuma questão neste filtro.</div>'; return; }
  const mostrar = lista.slice(0, estado.limiteImport);
  el.innerHTML = mostrar.map(itemImport).join('')
    + (lista.length > mostrar.length ? `<div class="botoes bq-mais"><button type="button" class="botao" id="bq-mais-import">Mostrar mais ${Math.min(POR_PAGINA_REVISAO, lista.length - mostrar.length)} de ${lista.length - mostrar.length}</button></div>` : '');
  el.querySelector('#bq-mais-import')?.addEventListener('click', () => { estado.limiteImport += POR_PAGINA_REVISAO; desenharItensImport(); });
}

function itemImport(it) {
  const q = it.q;
  const e = Q.estadoDoItem(it);
  const problemas = Q.problemasDa(q, it.gabaritoInvalido);
  if (it.duplicada) problemas.unshift({ nivel: 'aviso', texto: 'Já existe uma questão igual no banco (mesmo enunciado e alternativas).' });
  if (it.repetidaDe) problemas.unshift({ nivel: 'aviso', texto: `Igual à questão da ${rascunho.formato === 'csv' ? 'linha' : 'posição'} ${it.repetidaDe} deste mesmo texto.` });
  if (it.parecida) problemas.push({ nivel: 'aviso', texto: 'Há no banco uma questão com o mesmo enunciado e alternativas diferentes.' });
  const onde = rascunho.formato === 'csv' ? `Linha ${it.linha}` : `Nº ${it.linha}`;
  const sel = (campo, rotulo, extra = '') => `<label class="mini"><span>${rotulo}</span><input type="text" data-campo="${campo}" value="${esc(q[campo])}" ${extra}></label>`;
  // Sem "cola": o gabarito só aparece com "Ver resposta" — a não ser que falte
  // ou não sirva (aí não há resposta a esconder e é preciso escolher uma).
  const semGabaritoValido = !q.gabarito || !q.alternativas.some((a) => a.letra === q.gabarito);
  const revelada = gabaritoAuto || reveladasImport.has(it.id);
  const campoGabarito = revelada || (semGabaritoValido && q.situacao !== 'anulada');
  return `
    <article class="bq-item s-${e}" data-item="${esc(it.id)}">
      <div class="bq-item-topo">
        <label class="marcar"><input type="checkbox" data-incluir ${it.incluir && e !== 'erro' ? 'checked' : ''} ${e === 'erro' ? 'disabled' : ''}> Incluir</label>
        <span class="mudo pequeno">${esc(onde)}${q.numero && String(q.numero) !== String(it.linha) ? ` · questão ${esc(q.numero)}` : ''}</span>
        <span class="etiqueta ${CLASSE_ESTADO[e]}">${esc(ROTULO_ESTADO[e])}</span>
        ${revelada && q.situacao === 'anulada' ? '<span class="etiqueta perigo">anulada</span>' : ''}
        ${revelada && q.situacao === 'alterada' ? `<span class="etiqueta confirmar">gabarito alterado${q.gabaritoOriginal ? ` (era ${esc(q.gabaritoOriginal)})` : ''}</span>` : ''}
        <button type="button" class="botao fantasma bq-editar-item" data-editar>${ICONES.lapis} Editar tudo</button>
      </div>
      ${problemas.length ? `<ul class="bq-problemas pequeno">${problemas.map((p) => `<li class="${p.nivel}">${esc(p.texto)}</li>`).join('')}</ul>` : ''}
      <p class="bq-enunciado bq-enunciado-curto">${esc(q.enunciado) || '<em class="mudo">(sem enunciado)</em>'}</p>
      ${q.alternativas.length ? alternativas(q, { modo: revelada && !semGabaritoValido && q.situacao !== 'anulada' ? 'ver' : 'neutro' }) : ''}
      <div class="bq-item-campos">
        ${sel('materia', 'Matéria', 'list="bq-mat-import"')}
        ${sel('assunto', 'Assunto')}
        ${sel('banca', 'Banca')}
        ${sel('ano', 'Ano', 'inputmode="numeric"')}
        ${sel('cargo', 'Cargo')}
        ${campoGabarito ? `<label class="mini"><span>Gabarito</span>
          <select data-campo="gabarito"><option value="">—</option>${q.alternativas.map((a) => `<option value="${esc(a.letra)}" ${a.letra === q.gabarito ? 'selected' : ''}>${esc(a.letra)}</option>`).join('')}</select></label>` : ''}
        ${revelada ? `<label class="marcar bq-anulada"><input type="checkbox" data-anulada ${q.situacao === 'anulada' ? 'checked' : ''}> Anulada</label>` : ''}
        <button type="button" class="botao fantasma bq-ver-resp" data-ver-item aria-expanded="${revelada}" ${gabaritoAuto ? 'hidden' : ''}>${revelada ? 'Ocultar resposta' : 'Ver resposta'}</button>
      </div>
    </article>`;
}

function ligarItensImport(el) {
  const itemDe = (alvo) => {
    const art = alvo.closest('[data-item]');
    return art ? [art, rascunho.itens.find((x) => x.id === art.dataset.item)] : [null, null];
  };
  const trocar = (art, it) => {
    const novo = document.createElement('div');
    novo.innerHTML = itemImport(it);
    art.replaceWith(novo.firstElementChild);
    desenharResumoImport();
  };
  // Atualiza situação, avisos e alternativas sem redesenhar os campos (o foco não pula).
  const atualizarNoLugar = (art, it) => {
    const novo = document.createElement('div');
    novo.innerHTML = itemImport(it);
    const n = novo.firstElementChild;
    art.className = n.className;
    art.querySelector('.bq-item-topo').replaceWith(n.querySelector('.bq-item-topo'));
    art.querySelector('.bq-problemas')?.remove();
    const prob = n.querySelector('.bq-problemas');
    if (prob) art.querySelector('.bq-item-topo').after(prob);
    const alts = art.querySelector('.bq-alts');
    if (alts && n.querySelector('.bq-alts')) alts.replaceWith(n.querySelector('.bq-alts'));
    desenharResumoImport();
  };
  el.addEventListener('input', (e) => {
    const [art, it] = itemDe(e.target);
    if (!it || !e.target.dataset.campo || e.target.tagName === 'SELECT') return;
    it.q[e.target.dataset.campo] = e.target.value.trim();
    guardarRascunho(false);
  });
  el.addEventListener('change', async (e) => {
    const [art, it] = itemDe(e.target);
    if (!it) return;
    if (e.target.matches('[data-incluir]')) {
      it.incluir = e.target.checked;
      if (it.incluir && (it.duplicada || it.repetidaDe)) avisar('Atenção: esta questão é repetida. Ela será salva mesmo assim.', 4000);
    } else if (e.target.matches('[data-anulada]')) {
      it.q.situacao = e.target.checked ? 'anulada' : (it.q.gabaritoOriginal ? 'alterada' : 'normal');
    } else if (e.target.dataset.campo === 'gabarito') {
      it.q.gabarito = e.target.value;
      it.gabaritoInvalido = '';
    } else if (e.target.dataset.campo) {
      it.q[e.target.dataset.campo] = e.target.value.trim();
    } else return;
    const antes = Q.estadoDoItem(it);
    if (antes !== 'erro' && e.target.dataset.campo === 'gabarito' && !it.incluir && !it.duplicada && !it.repetidaDe) it.incluir = true;
    await guardarRascunho();
    if (e.target.matches('[data-incluir]')) desenharResumoImport();
    else atualizarNoLugar(art, it);
  });
  el.addEventListener('click', (e) => {
    const ver = e.target.closest('[data-ver-item]');
    if (ver) {
      const [art, it] = itemDe(ver);
      if (reveladasImport.has(it.id)) reveladasImport.delete(it.id); else reveladasImport.add(it.id);
      trocar(art, it);
      el.querySelector(`[data-item="${CSS.escape(it.id)}"] [data-ver-item]`)?.focus();
      return;
    }
    const b = e.target.closest('[data-editar]');
    if (!b) return;
    const [art, it] = itemDe(b);
    dialogoEditar(it.q, {
      titulo: 'Corrigir questão antes de salvar',
      aoSalvar: async (nova) => {
        it.q = nova;
        it.gabaritoInvalido = '';
        Q.marcarRepetidas(rascunho.itens, questoes);
        const es = Q.estadoDoItem(it);
        it.incluir = es === 'ok' || es === 'aviso';
        await guardarRascunho();
        trocar(art, it);
      },
    });
  });
}

async function salvarImportacao() {
  const escolhidas = rascunho.itens.filter((it) => it.incluir && Q.estadoDoItem(it) !== 'erro');
  if (!escolhidas.length) return;
  const agora = new Date().toISOString();
  const novas = escolhidas.map((it) => ({ ...Q.questaoParaSalvar(it), id: novoId(), criadoEm: agora, atualizadoEm: agora }));
  try {
    await salvarVarios('questoes', novas);
  } catch (e) {
    console.error(e);
    avisar('Não foi possível salvar: ' + e.message, 6000);
    return;
  }
  // Resumo sem respostas: só quantas entraram e quantas foram puladas.
  const c = contagemImport();
  const ficaram = rascunho.itens.length - escolhidas.length;
  await excluir('config', CHAVE_IMPORTACAO);
  rascunho = null;
  reveladasImport.clear();
  estado.textoColado = '';
  estado.nomeArquivo = '';
  await carregar();
  area.innerHTML = `
    <section class="cartao im-resultado" role="status">
      <div class="etiquetas"><span class="etiqueta ok">importado</span></div>
      <h2>${plural(novas.length, 'questão importada', 'questões importadas')}</h2>
      <ul>
        <li>${ficaram ? `${plural(ficaram, 'questão pulada', 'questões puladas')} (${[c.erro ? `${c.erro} com erro` : '', c.duplicada + c.repetida ? `${c.duplicada + c.repetida} repetida${c.duplicada + c.repetida === 1 ? '' : 's'}` : '', ficaram - c.erro - (c.duplicada + c.repetida) > 0 ? 'desmarcadas por você' : ''].filter(Boolean).join(', ')}).` : 'Nenhuma questão pulada.'}</li>
      </ul>
      <div class="botoes">
        <a class="botao primario" href="#/questoes/simulados/novo">Fazer um simulado</a>
        <a class="botao" href="#/questoes/banco">Ver o banco</a>
        <button type="button" class="botao fantasma" id="outro">Importar mais</button>
      </div>
    </section>`;
  area.querySelector('#outro').addEventListener('click', () => desenharColar());
  avisar(`${plural(novas.length, 'questão salva', 'questões salvas')}.`);
}

/* ------------------------------------------------------------------------
 * Aba Simulados
 * ---------------------------------------------------------------------- */

const objetivosComQuestoes = () => objetivos.filter(Q.usaQuestoes).sort((a, b) => nomeCurto(a).localeCompare(nomeCurto(b), 'pt-BR'));

function desenharSimulados(id) {
  if (id === 'novo') return desenharNovoSimulado();
  const s = simulados.find((x) => x.id === id);
  if (s) return s.estado === 'concluido' ? desenharResultado(s) : desenharProva(s);
  if (id) avisar('Simulado não encontrado.');

  const andamento = simulados.filter((x) => x.estado !== 'concluido').sort((a, b) => b.criadoEm.localeCompare(a.criadoEm));
  const feitos = simulados.filter((x) => x.estado === 'concluido').sort((a, b) => (b.concluidoEm || '').localeCompare(a.concluidoEm || ''));
  area.innerHTML = `
    <div class="bq-topo">
      <p class="mudo">${feitos.length ? plural(feitos.length, 'simulado feito', 'simulados feitos') : 'Nenhum simulado feito ainda.'}</p>
      <div class="botoes"><a class="botao primario" href="#/questoes/simulados/novo">${ICONES.mais} Novo simulado</a></div>
    </div>
    ${andamento.length ? `
      <section class="bq-bloco">
        <h2>Em andamento</h2>
        <div class="bq-sims">${andamento.map((s) => {
          const respondidas = Object.values(s.respostas || {}).filter(Boolean).length;
          const rest = Q.segundosRestantes(s);
          return `<a class="cartao bq-sim" href="#/questoes/simulados/${encodeURIComponent(s.id)}">
            <strong>${esc(s.titulo)}</strong>
            <span class="mudo pequeno">${respondidas} de ${s.questaoIds.length} respondidas${rest !== null ? ` · ${s.retomadoEm ? 'cronômetro correndo' : 'pausado'}: faltam ${esc(Q.formatarTempo(rest))}` : ''}</span>
            <span class="etiqueta acento">Continuar</span></a>`;
        }).join('')}</div>
      </section>` : ''}
    ${feitos.length ? `
      <section class="bq-bloco">
        <h2>Feitos</h2>
        <div class="bq-sims">${feitos.map((s) => {
          const r = Q.resultadoSimulado(s, porId);
          return `<a class="cartao bq-sim" href="#/questoes/simulados/${encodeURIComponent(s.id)}">
            <span class="bq-sim-pct">${r.pct}%</span>
            <span class="bq-sim-texto"><strong>${esc(s.titulo)}</strong>
              <span class="mudo pequeno">${esc(formatarData((s.concluidoEm || '').slice(0, 10) ? paraTexto(new Date(s.concluidoEm)) : s.data))} · ${r.acertos} de ${r.total}${r.anuladas ? ` · ${plural(r.anuladas, 'anulada', 'anuladas')}` : ''} · ${esc(Q.formatarTempo(s.gastoSeg || 0))}</span></span></a>`;
        }).join('')}</div>
      </section>` : `<div class="vazio">${questoes.length ? 'Monte o primeiro simulado em “Novo simulado”.' : 'Importe questões primeiro: <a href="#/questoes/importar">Importar questões</a>.'}</div>`}`;
}

function desenharNovoSimulado() {
  if (!questoes.some((q) => !Q.anulada(q))) {
    area.innerHTML = `<div class="vazio">Ainda não há questões válidas no banco. <a href="#/questoes/importar">Importar questões</a></div>`;
    return;
  }
  const alvos = objetivosComQuestoes();
  const n = estado.novo || {
    materias: [], bancas: [], anos: [], cargos: [], quantidade: 20, prioridade: 'aleatorio',
    cronometro: false, minutos: 60, minutosMexido: false, objetivoId: alvos.length === 1 ? alvos[0].id : '',
  };
  estado.novo = n;
  const contar = (fn) => {
    const m = new Map();
    for (const q of questoes) if (!Q.anulada(q)) { const v = fn(q); if (v) m.set(v, (m.get(v) || 0) + 1); }
    return [...m.entries()].sort((a, b) => String(a[0]).localeCompare(String(b[0]), 'pt-BR'));
  };
  const grupos = [
    ['materias', 'Matérias', contar(Q.materiaDe)],
    ['bancas', 'Bancas', contar((q) => q.banca)],
    ['anos', 'Anos', contar((q) => String(q.ano || '')).reverse()],
    ['cargos', 'Cargos', contar((q) => q.cargo)],
  ].filter(([, , lista]) => lista.length);
  area.innerHTML = `
    <div class="cabecalho bq-sub">
      <h2>Novo simulado</h2>
      <a class="botao fantasma" href="#/questoes/simulados">${ICONES.anterior} Simulados</a>
    </div>
    <form class="bq-novo" novalidate>
      <section class="cartao bq-novo-filtros">
        <h3>Quais questões</h3>
        <p class="mudo pequeno">Nada marcado num grupo = todas. Anuladas nunca entram.</p>
        ${grupos.map(([chave, rotulo, lista]) => `
          <fieldset class="bq-chips-grupo">
            <legend>${esc(rotulo)}</legend>
            <div class="bq-chips">${lista.map(([v, qtd]) => `
              <label class="bq-chip"><input type="checkbox" data-grupo="${chave}" value="${esc(v)}" ${n[chave].includes(String(v)) ? 'checked' : ''}>
                <span>${esc(v)} <span class="mudo">${qtd}</span></span></label>`).join('')}</div>
          </fieldset>`).join('')}
      </section>
      <section class="cartao bq-novo-opcoes">
        <h3>Como</h3>
        <div class="form-grade">
          <label class="campo"><span>Quantidade</span>
            <input type="number" name="quantidade" min="1" max="500" inputmode="numeric" value="${esc(n.quantidade)}">
            <small id="bq-disponiveis"></small></label>
          <label class="campo"><span>Escolher</span>
            <select name="prioridade">
              <option value="aleatorio" ${n.prioridade === 'aleatorio' ? 'selected' : ''}>Aleatórias</option>
              <option value="novas" ${n.prioridade === 'novas' ? 'selected' : ''}>Nunca respondidas primeiro</option>
              <option value="erradas" ${n.prioridade === 'erradas' ? 'selected' : ''}>As que mais errei primeiro</option>
            </select></label>
          <label class="marcar largo"><input type="checkbox" name="cronometro" ${n.cronometro ? 'checked' : ''}> Cronômetro (tempo de prova)</label>
          <label class="campo" id="bq-minutos" ${n.cronometro ? '' : 'hidden'}><span>Minutos</span>
            <input type="number" name="minutos" min="1" max="600" inputmode="numeric" value="${esc(n.minutos)}">
            <small>Sugestão: ${Q.MINUTOS_POR_QUESTAO} min por questão. O tempo corre até você pausar.</small></label>
          ${alvos.length ? `<label class="campo largo"><span>Anotar o resultado em</span>
            <select name="objetivoId"><option value="">Nenhum objetivo</option>
              ${alvos.map((o) => `<option value="${esc(o.id)}" ${o.id === n.objetivoId ? 'selected' : ''}>${esc(nomeCurto(o))}</option>`).join('')}</select>
            <small>O resultado aparece nos simulados do objetivo e marca o simulado da semana no Planejador.</small></label>` : ''}
        </div>
        <div class="botoes"><button type="submit" class="botao primario" id="comecar">Começar</button></div>
      </section>
    </form>`;
  const form = area.querySelector('form');
  const atualizar = () => {
    const f = { materias: n.materias, bancas: n.bancas, anos: n.anos, cargos: n.cargos };
    const disp = Q.filtrarParaSimulado(questoes, f).length;
    const qtd = Math.max(1, Math.min(Number(form.elements.quantidade.value) || 1, disp || 1));
    area.querySelector('#bq-disponiveis').textContent = disp ? `${plural(disp, 'questão disponível', 'questões disponíveis')} com esses filtros` : 'Nenhuma questão com esses filtros';
    if (!n.minutosMexido) { n.minutos = qtd * Q.MINUTOS_POR_QUESTAO; form.elements.minutos.value = n.minutos; }
    area.querySelector('#comecar').disabled = !disp;
    area.querySelector('#comecar').textContent = disp ? `Começar (${qtd} ${qtd === 1 ? 'questão' : 'questões'})` : 'Começar';
  };
  form.addEventListener('change', (e) => {
    const g = e.target.dataset.grupo;
    if (g) n[g] = [...form.querySelectorAll(`[data-grupo="${g}"]:checked`)].map((i) => i.value);
    if (e.target.name === 'cronometro') { n.cronometro = e.target.checked; area.querySelector('#bq-minutos').hidden = !n.cronometro; }
    if (e.target.name === 'prioridade') n.prioridade = e.target.value;
    if (e.target.name === 'objetivoId') n.objetivoId = e.target.value;
    atualizar();
  });
  form.addEventListener('input', (e) => {
    if (e.target.name === 'quantidade') n.quantidade = Number(e.target.value) || 1;
    if (e.target.name === 'minutos') { n.minutos = Number(e.target.value) || 1; n.minutosMexido = true; }
    atualizar();
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const filtros = { materias: n.materias, bancas: n.bancas, anos: n.anos, cargos: n.cargos };
    const escolhidas = Q.escolherQuestoes(questoes, filtros, Number(form.elements.quantidade.value) || 1, n.prioridade);
    if (!escolhidas.length) { avisar('Nenhuma questão com esses filtros.'); return; }
    const s = await salvar('simulados', Q.novoSimulado({
      questoes: escolhidas, filtros, prioridade: n.prioridade,
      cronometro: { ligado: n.cronometro, minutos: n.minutos }, objetivoId: n.objetivoId,
    }));
    simulados.push(s);
    location.hash = `#/questoes/simulados/${encodeURIComponent(s.id)}`;
  });
  atualizar();
}

/* --- Fazer o simulado ---------------------------------------------------- */

let gravarSimDepois = null;
function guardarSimulado(s, agora = false) {
  clearTimeout(gravarSimDepois);
  const fazer = () => salvar('simulados', s).catch((e) => console.error(e));
  if (agora) return fazer();
  gravarSimDepois = setTimeout(fazer, 300);
  return null;
}

function desenharProva(s) {
  // Tempo esgotado enquanto você estava fora: corrige direto.
  const rest = Q.segundosRestantes(s);
  if (rest !== null && rest <= 0) { finalizar(s, { automatico: true }); return; }
  const n = s.questaoIds.length;
  s.atual = Math.min(Math.max(0, s.atual || 0), n - 1);
  raiz.querySelector('.bq-cabecalho')?.classList.add('em-prova');
  area.innerHTML = `
    <div class="bq-prova">
      <div class="bq-prova-barra cartao">
        <div class="bq-prova-titulo"><strong>${esc(s.titulo)}</strong><span class="mudo pequeno" id="bq-posicao"></span></div>
        <div class="bq-relogio ${s.cronometro?.ligado ? 'contagem' : ''}" id="bq-relogio" aria-live="off" title="${s.cronometro?.ligado ? 'Tempo restante' : 'Tempo usado'}"></div>
        <div class="botoes">
          <button type="button" class="botao" id="bq-pausar"></button>
          <button type="button" class="botao primario" id="bq-finalizar">Finalizar e corrigir</button>
        </div>
      </div>
      <div class="bq-prova-corpo">
        <section class="cartao bq-prova-questao" id="bq-questao" aria-live="polite"></section>
        <aside class="cartao bq-mapa-cartao">
          <h3 class="ro-sub">Questões</h3>
          <div class="bq-mapa" id="bq-mapa" role="group" aria-label="Ir para a questão"></div>
          <p class="mudo pequeno bq-legenda"><span class="bq-mapa-n respondida" aria-hidden="true">1</span> respondida
            <span class="bq-mapa-n marcada" aria-hidden="true">2</span> para rever</p>
          <p class="mudo pequeno">A correção aparece só no fim. Teclas: A–E escolhem, ← → mudam de questão.</p>
        </aside>
      </div>
    </div>`;

  const pausado = () => !s.retomadoEm;
  const tick = () => {
    const el = area.querySelector('#bq-relogio');
    if (!el || !raiz.isConnected) { clearInterval(relogio); return; }
    const restante = Q.segundosRestantes(s);
    if (restante !== null) {
      el.textContent = Q.formatarTempo(restante);
      el.classList.toggle('pouco', restante <= 300);
      if (restante <= 0) { clearInterval(relogio); finalizar(s, { automatico: true }); }
    } else el.textContent = Q.formatarTempo(Q.segundosGastos(s));
  };
  const desenharPausa = () => {
    area.querySelector('#bq-pausar').textContent = pausado() ? 'Continuar' : 'Pausar';
    if (pausado()) {
      area.querySelector('#bq-questao').innerHTML = `
        <div class="bq-pausado">
          <h2>Simulado pausado</h2>
          <p class="mudo">${s.cronometro?.ligado ? 'O cronômetro está parado.' : 'O tempo está parado.'} As respostas estão guardadas.</p>
          <button type="button" class="botao primario" id="bq-continuar">Continuar</button>
        </div>`;
      area.querySelector('#bq-continuar').addEventListener('click', alternarPausa);
    } else desenharQuestao();
  };
  const alternarPausa = () => {
    if (pausado()) s.retomadoEm = Date.now();
    else { s.gastoSeg = Q.segundosGastos(s); s.retomadoEm = null; }
    guardarSimulado(s, true);
    desenharPausa();
    tick();
  };

  function desenharMapa() {
    area.querySelector('#bq-mapa').innerHTML = s.questaoIds.map((id, k) => `
      <button type="button" class="bq-mapa-n ${s.respostas[id] ? 'respondida' : ''} ${s.marcadas?.[id] ? 'marcada' : ''}" data-ir="${k}"
        ${k === s.atual ? 'aria-current="true"' : ''} aria-label="Questão ${k + 1}${s.respostas[id] ? ', respondida' : ''}${s.marcadas?.[id] ? ', para rever' : ''}">${k + 1}</button>`).join('');
    const respondidas = s.questaoIds.filter((id) => s.respostas[id]).length;
    area.querySelector('#bq-posicao').textContent = `Questão ${s.atual + 1} de ${n} · ${respondidas} respondida${respondidas === 1 ? '' : 's'}`;
  }

  function desenharQuestao() {
    const id = s.questaoIds[s.atual];
    const q = porId.get(id);
    const el = area.querySelector('#bq-questao');
    if (!q) {
      el.innerHTML = `<p class="mudo">Esta questão foi excluída do banco.</p>${navegacao()}`;
    } else {
      el.innerHTML = `
        <div class="bq-q-topo">
          <span class="bq-q-num">${s.atual + 1}</span>
          <span class="etiquetas">${etiquetasQuestao(q, { situacao: false }).replace(/<span class="etiqueta (alerta|)">revis[^<]*<\/span>/g, '')}</span>
        </div>
        <p class="bq-enunciado">${esc(q.enunciado)}</p>
        ${alternativas(q, { modo: 'responder', grupo: `r-${id}`, resposta: s.respostas[id] || '' })}
        <div class="bq-q-extras">
          <label class="marcar"><input type="checkbox" id="bq-marcar" ${s.marcadas?.[id] ? 'checked' : ''}> Marcar para rever antes de finalizar</label>
          ${s.respostas[id] ? '<button type="button" class="botao fantasma" id="bq-limpar">Apagar resposta</button>' : ''}
        </div>
        ${navegacao()}`;
    }
    desenharMapa();
  }
  const navegacao = () => `
    <div class="bq-q-nav">
      <button type="button" class="botao" data-passo="-1" ${s.atual === 0 ? 'disabled' : ''}>${ICONES.anterior} Anterior</button>
      ${s.atual < n - 1 ? `<button type="button" class="botao primario" data-passo="1">Próxima ${ICONES.proximo}</button>`
    : '<button type="button" class="botao primario" data-fim>Finalizar e corrigir</button>'}
    </div>`;

  const ir = (k) => {
    s.atual = Math.min(Math.max(0, k), n - 1);
    guardarSimulado(s);
    desenharQuestao();
    area.querySelector('#bq-questao').scrollIntoView({ block: 'nearest' });
  };
  const responder = (letra) => {
    const id = s.questaoIds[s.atual];
    s.respostas = { ...s.respostas, [id]: letra };
    guardarSimulado(s);
    area.querySelectorAll('#bq-questao .bq-alt').forEach((l) => l.classList.toggle('marcada', l.querySelector('input').value === letra));
    if (!area.querySelector('#bq-limpar')) {
      area.querySelector('.bq-q-extras').insertAdjacentHTML('beforeend', '<button type="button" class="botao fantasma" id="bq-limpar">Apagar resposta</button>');
    }
    desenharMapa();
  };

  const prova = area.querySelector('.bq-prova');
  prova.addEventListener('change', (e) => {
    if (e.target.type === 'radio') responder(e.target.value);
    if (e.target.id === 'bq-marcar') {
      const id = s.questaoIds[s.atual];
      s.marcadas = { ...(s.marcadas || {}), [id]: e.target.checked };
      guardarSimulado(s);
      desenharMapa();
    }
  });
  prova.addEventListener('click', (e) => {
    const passo = e.target.closest('[data-passo]');
    if (passo) { ir(s.atual + Number(passo.dataset.passo)); return; }
    const alvo = e.target.closest('[data-ir]');
    if (alvo) { if (!pausado()) ir(Number(alvo.dataset.ir)); return; }
    if (e.target.closest('#bq-limpar')) {
      const id = s.questaoIds[s.atual];
      const r = { ...s.respostas };
      delete r[id];
      s.respostas = r;
      guardarSimulado(s);
      desenharQuestao();
      return;
    }
    if (e.target.closest('[data-fim]')) finalizar(s);
  });
  area.querySelector('#bq-pausar').addEventListener('click', alternarPausa);
  area.querySelector('#bq-finalizar').addEventListener('click', () => finalizar(s));

  // Teclado: A–E escolhem, setas mudam de questão (fora de campos de texto).
  const teclas = (e) => {
    if (!area.isConnected || !area.querySelector('.bq-prova')) { usarTeclas(null); return; }
    if (pausado() || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
    if (e.target.matches?.('input[type="text"], input[type="number"], textarea, select')) return;
    const q = porId.get(s.questaoIds[s.atual]);
    const letra = e.key.toUpperCase();
    if (q && q.alternativas.some((a) => a.letra === letra) && e.key.length === 1) {
      e.preventDefault();
      const radio = area.querySelector(`#bq-questao input[value="${letra}"]`);
      if (radio) { radio.checked = true; responder(letra); }
    } else if (e.key === 'ArrowRight' && !e.target.matches?.('input[type="radio"]')) { e.preventDefault(); ir(s.atual + 1); }
    else if (e.key === 'ArrowLeft' && !e.target.matches?.('input[type="radio"]')) { e.preventDefault(); ir(s.atual - 1); }
  };
  usarTeclas(teclas);

  desenharPausa();
  tick();
  relogio = setInterval(tick, 1000);
}

async function finalizar(s, { automatico = false } = {}) {
  if (s.estado === 'concluido') return;
  const brancos = s.questaoIds.filter((id) => !s.respostas[id]).length;
  const revisar = s.questaoIds.filter((id) => s.marcadas?.[id]).length;
  if (!automatico && (brancos || revisar)) {
    const ok = await confirmar({
      titulo: 'Finalizar o simulado?',
      texto: [brancos ? `${plural(brancos, 'questão está', 'questões estão')} em branco (conta${brancos === 1 ? '' : 'm'} como erro e vai${brancos === 1 ? '' : 'o'} para a revisão).` : '',
        revisar ? `${plural(revisar, 'questão marcada', 'questões marcadas')} para rever.` : ''].filter(Boolean).join(' '),
      botao: 'Finalizar e corrigir',
    });
    if (!ok) return;
  }
  clearInterval(relogio);
  clearTimeout(gravarSimDepois);
  s.gastoSeg = Q.segundosGastos(s);
  if (s.cronometro?.ligado && s.cronometro.minutos) s.gastoSeg = Math.min(s.gastoSeg, s.cronometro.minutos * 60);
  s.retomadoEm = null;
  s.estado = 'concluido';
  s.concluidoEm = new Date().toISOString();
  const data = paraTexto(new Date());
  const { mudadas, naFila } = Q.registrarConclusao(s, porId, data);
  s.foramParaFila = naFila;
  await gravarQuestoes(mudadas);
  await salvar('simulados', s);
  const r = Q.resultadoSimulado(s, porId);

  // Objetivo: resultado nos simulados do cadastro + simulado da semana no Planejador.
  try {
    const tarefas = await listar('tarefas');
    const semana = semanaAtual();
    const daSemana = tarefas.find((t) => t.categoria === 'simulados' && t.semana === semana && !t.feito && (!s.objetivoId || t.objetivoId === s.objetivoId));
    if (daSemana) await salvar('tarefas', { ...daSemana, feito: true, feitoEm: data, nota: daSemana.nota || `Banco de questões: ${r.acertos} de ${r.total}` });
    if (s.objetivoId) {
      const o = objetivos.find((x) => x.id === s.objetivoId);
      if (o) {
        o.simulados = [...(o.simulados || []).filter((x) => x.simuladoId !== s.id), { data, acertos: r.acertos, total: r.total, obs: `Banco de questões: ${s.titulo}`, simuladoId: s.id }];
        await salvar('objetivos', o);
      }
    }
  } catch (e) { console.error(e); }
  await sincronizarPlanejador();
  if (automatico) avisar('Tempo esgotado: o simulado foi corrigido.', 4500);
  const destino = `#/questoes/simulados/${encodeURIComponent(s.id)}`;
  if (location.hash === destino) redesenhar(); else location.hash = destino;
}

/* --- Resultado ----------------------------------------------------------- */

function frasePositiva(pct) {
  if (pct >= 85) return 'Excelente resultado!';
  if (pct >= 70) return 'Muito bom — você está no caminho.';
  if (pct >= 50) return 'Boa base. A revisão das erradas faz a diferença.';
  return 'Cada erro agora é uma questão a menos para errar na prova.';
}

function barraPct(pct, rotulo) {
  return `<div class="barra" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="${esc(rotulo)}"><span style="width:${pct}%"></span></div>`;
}

function desenharResultado(s) {
  const r = Q.resultadoSimulado(s, porId);
  const naFila = r.itens.filter((x) => x.q && !x.acertou && !x.anulada && x.q.revisao?.ativa).length;
  const o = objetivos.find((x) => x.id === s.objetivoId);
  area.innerHTML = `
    <div class="cabecalho bq-sub">
      <div>
        <h2>${esc(s.titulo)}</h2>
        <p class="mudo pequeno">${esc(formatarData(paraTexto(new Date(s.concluidoEm || s.criadoEm))))} · ${esc(Q.formatarTempo(s.gastoSeg || 0))}${s.cronometro?.ligado ? ` de ${s.cronometro.minutos} min` : ''}${o ? ` · ${esc(nomeCurto(o))}` : ''}</p>
      </div>
      <a class="botao fantasma" href="#/questoes/simulados">${ICONES.anterior} Simulados</a>
    </div>
    <div class="bq-resultado">
      <section class="cartao bq-placar">
        <div class="bq-placar-num"><span class="id-grande">${r.pct}%</span><span class="mudo">${r.acertos} de ${plural(r.total, 'questão', 'questões')}</span></div>
        <p><strong>${esc(frasePositiva(r.pct))}</strong></p>
        <p class="mudo pequeno">${r.erros} errada${r.erros === 1 ? '' : 's'} · ${r.brancos} em branco${r.anuladas ? ` · ${plural(r.anuladas, 'anulada não conta', 'anuladas não contam')}` : ''}</p>
        ${naFila ? `<p class="pequeno">${plural(naFila, 'questão foi', 'questões foram')} para a <a href="#/questoes/revisao">fila de revisão</a> (primeira revisão amanhã).</p>` : ''}
        <div class="botoes">
          <button type="button" class="botao" id="refazer">Refazer estas questões</button>
          <button type="button" class="botao fantasma perigo-texto" id="excluir-sim">${ICONES.lixeira} Excluir simulado</button>
        </div>
      </section>
      <section class="cartao bq-por-materia">
        <h3>Por matéria</h3>
        <ul class="bq-materias">${r.porMateria.map((m) => `
          <li><span class="bq-materia-nome">${esc(m.materia)}</span>
            ${barraPct(m.pct, `${m.materia}: ${m.pct}%`)}
            <span class="pequeno bq-materia-num"><strong>${m.pct}%</strong> <span class="mudo">${m.acertos}/${m.total}</span></span></li>`).join('')}</ul>
      </section>
    </div>
    <section class="bq-bloco">
      <div class="bq-topo"><h2>Correção</h2>
        <div class="alternador" role="group" aria-label="Mostrar">
          <button type="button" class="botao" data-ver="todas" aria-pressed="true">Todas</button>
          <button type="button" class="botao" data-ver="erradas" aria-pressed="false">Erradas e em branco</button>
        </div></div>
      <div class="bq-lista" id="bq-correcao">${r.itens.map((x, k) => itemCorrecao(x, k)).join('')}</div>
    </section>`;

  area.querySelectorAll('[data-ver]').forEach((b) => b.addEventListener('click', () => {
    area.querySelectorAll('[data-ver]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    area.querySelectorAll('#bq-correcao [data-acertou]').forEach((el) => { el.hidden = b.dataset.ver === 'erradas' && el.dataset.acertou !== 'nao'; });
  }));
  area.querySelector('#refazer').addEventListener('click', async () => {
    const qs = s.questaoIds.map((id) => porId.get(id)).filter((q) => q && !Q.anulada(q));
    if (!qs.length) { avisar('As questões deste simulado não estão mais disponíveis.'); return; }
    const novo = await salvar('simulados', { ...Q.novoSimulado({ questoes: qs, filtros: s.filtros || {}, prioridade: 'aleatorio', cronometro: s.cronometro, objetivoId: s.objetivoId }), titulo: `${s.titulo} (de novo)` });
    location.hash = `#/questoes/simulados/${encodeURIComponent(novo.id)}`;
  });
  area.querySelector('#excluir-sim').addEventListener('click', async () => {
    const ok = await confirmar({ titulo: 'Excluir este simulado?', texto: 'O resultado sai do histórico e do desempenho. As questões e a fila de revisão não mudam.', botao: 'Excluir', perigo: true });
    if (!ok) return;
    await excluir('simulados', s.id);
    if (o) { o.simulados = (o.simulados || []).filter((x) => x.simuladoId !== s.id); await salvar('objetivos', o); }
    avisar('Simulado excluído.');
    location.hash = '#/questoes/simulados';
  });
  area.querySelector('#bq-correcao').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-acao]');
    if (!b) return;
    const q = porId.get(b.closest('[data-id]').dataset.id);
    if (!q) return;
    if (b.dataset.acao === 'situacao' && await dialogoSituacao(q)) redesenhar();
    if (b.dataset.acao === 'editar') {
      dialogoEditar(q, { aoSalvar: async (nova) => { Object.assign(q, nova, { impressao: Q.impressao(nova) }); await gravarQuestoes([q]); await atualizarResultadosNosObjetivos(); avisar('Questão salva.'); redesenhar(); } });
    }
  });
}

function itemCorrecao(x, k) {
  const estadoTxt = x.anulada ? ['anulada', 'não conta'] : x.acertou ? ['ok', 'acertou'] : x.resposta ? ['perigo', 'errou'] : ['alerta', 'em branco'];
  if (!x.q) {
    return `<div class="cartao bq-questao" data-acertou="${x.acertou ? 'sim' : 'nao'}"><p class="mudo">${k + 1}. Questão excluída do banco · sua resposta ${esc(x.resposta || '—')}, gabarito ${esc(x.certa || '—')}</p></div>`;
  }
  return `
    <details class="cartao bq-questao correcao" data-id="${esc(x.id)}" data-acertou="${x.acertou || x.anulada ? 'sim' : 'nao'}" ${!x.acertou && !x.anulada ? 'open' : ''}>
      <summary>
        <span class="etiquetas"><span class="bq-q-num pequeno">${k + 1}</span><span class="etiqueta ${estadoTxt[0]}">${estadoTxt[1]}</span>${etiquetasQuestao(x.q)}</span>
        <span class="bq-previa">${esc(x.q.enunciado)}</span>
      </summary>
      <div class="bq-corpo">
        <p class="bq-enunciado">${esc(x.q.enunciado)}</p>
        ${alternativas(x.q, { modo: 'corrigida', resposta: x.resposta, certa: x.certa })}
        ${comentario(x.q)}
        <div class="botoes bq-acoes">
          <button type="button" class="botao" data-acao="situacao">Anulada / gabarito</button>
          <button type="button" class="botao fantasma" data-acao="editar">${ICONES.lapis} Editar</button>
        </div>
      </div>
    </details>`;
}

/* ------------------------------------------------------------------------
 * Aba Revisão (fila do dia)
 * ---------------------------------------------------------------------- */

function desenharRevisao() {
  const fila = Q.filaDoDia(questoes, objetivos);
  const r = estado.revisao;
  const proximos = Q.proximosDias(questoes, objetivos);
  const naFila = questoes.filter((q) => q.revisao?.ativa && !Q.anulada(q));
  const topo = `
    <section class="cartao bq-fila-topo">
      <div>
        <h2>${fila.total ? `${plural(fila.total, 'revisão', 'revisões')} para hoje` : 'Fila em dia'}</h2>
        <p class="mudo pequeno">Cada questão errada volta 1, 3, 7, 15, 30 e 60 dias depois. Acertou: o intervalo aumenta. Errou: recomeça amanhã.
          Depois de acertar as seis revisões, ela sai da fila.</p>
      </div>
      <div class="bq-proximos" aria-label="Próximos 7 dias">
        ${proximos.map((p) => {
          const d = lerData(p.dia);
          return `<div class="bq-proximo ${p.qtd ? 'tem' : ''}" title="${esc(formatarData(p.dia))}: ${plural(p.qtd, 'revisão', 'revisões')}">
            <span class="pequeno mudo">${esc(['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'][d.getDay()])}</span><strong>${p.qtd}</strong></div>`;
        }).join('')}
      </div>
    </section>`;

  let corpo;
  // Questão que acabou de ser conferida (mostra a correção até tocar em "Próxima").
  const atual = r && r.resultado ? porId.get(r.id) : null;
  if (atual) corpo = cartaoRevisao(atual, r);
  else if (fila.questoes.length) corpo = cartaoRevisao(fila.questoes[0], null);
  else if (fila.anotacoes.length) corpo = cartaoAnotacao(fila.anotacoes[0]);
  else {
    corpo = `<div class="vazio bq-em-dia">
      <p><strong>Nada para revisar hoje.</strong></p>
      <p class="pequeno">${naFila.length ? `${plural(naFila.length, 'questão continua', 'questões continuam')} na fila para os próximos dias.` : 'As questões que você errar nos simulados aparecem aqui.'}</p>
      ${questoes.length ? '<p><a class="botao" href="#/questoes/simulados/novo">Fazer um simulado</a></p>' : '<p><a class="botao" href="#/questoes/importar">Importar questões</a></p>'}
    </div>`;
  }
  area.innerHTML = `
    ${topo}
    <div id="bq-revisao-corpo">${corpo}</div>
    ${naFila.length ? `
      <details class="cartao bq-toda-fila">
        <summary><strong>Toda a fila</strong> <span class="mudo pequeno">${plural(naFila.length, 'questão', 'questões')}</span></summary>
        <ul class="ck-itens">${naFila.sort((a, b) => Q.proximaDaQuestao(a).localeCompare(Q.proximaDaQuestao(b))).map((q) => `
          <li class="ck-item sem-marca" data-id="${esc(q.id)}">
            <div class="ck-texto"><span class="ck-titulo">${esc(q.enunciado.slice(0, 120))}${q.enunciado.length > 120 ? '…' : ''}</span>
              <span class="etiquetas ck-meta"><span class="etiqueta acento">${esc(Q.materiaDe(q))}</span>
              <span class="etiqueta">${Q.proximaDaQuestao(q) <= textoHoje() ? 'hoje' : esc(formatarData(Q.proximaDaQuestao(q)))}</span>
              <span class="etiqueta">${q.revisao.revisoes || 0} de 6 revisões</span></span></div>
            <button type="button" class="botao fantasma" data-tirar="${esc(q.id)}">Tirar</button>
          </li>`).join('')}</ul>
      </details>` : ''}`;
  ligarRevisao();
}

function cartaoRevisao(q, r) {
  const respondido = Boolean(r && r.resultado);
  const prox = respondido ? r.resultado.proxima : '';
  let retorno = '';
  if (respondido) {
    const dias = prox ? diasAte(prox) : null;
    retorno = r.resultado.acertou
      ? `<div class="bq-retorno ok"><strong>Acertou!</strong> ${r.resultado.saiu ? 'Seis revisões certas: a questão saiu da fila. Muito bem!' : `Próxima revisão ${esc(textoContagem(dias))} (${esc(formatarData(prox))}).`}</div>`
      : `<div class="bq-retorno erro"><strong>Ainda não.</strong> O gabarito é ${esc(q.gabarito)}. Ela volta amanhã e a contagem recomeça.</div>`;
  }
  return `
    <section class="cartao bq-prova-questao bq-revisando" data-id="${esc(q.id)}">
      <div class="bq-q-topo"><span class="etiquetas">${etiquetasQuestao(q, { situacao: false }).replace(/<span class="etiqueta (alerta|)">revis[^<]*<\/span>/g, '')}
        <span class="etiqueta">${q.revisao?.revisoes || 0} de 6 revisões</span></span></div>
      <p class="bq-enunciado">${esc(q.enunciado)}</p>
      <div class="bq-resposta">${respondido ? alternativas(q, { modo: 'corrigida', resposta: r.resposta }) : alternativas(q, { modo: 'responder', grupo: 'rev', resposta: r?.resposta || '' })}</div>
      ${respondido ? retorno + comentario(q) : ''}
      <div class="bq-q-nav">
        ${respondido
    ? '<button type="button" class="botao primario" id="bq-proxima">Próxima</button>'
    : `<button type="button" class="botao primario" id="bq-conferir" ${r?.resposta ? '' : 'disabled'}>Conferir</button>`}
        <div class="botoes">
          ${respondido ? '' : botaoResposta(false)}
          <button type="button" class="botao fantasma" id="bq-situacao">Anulada / gabarito</button>
          ${respondido ? '' : '<button type="button" class="botao fantasma" id="bq-pular">Tirar da fila</button>'}
        </div>
      </div>
    </section>`;
}

function cartaoAnotacao(x) {
  const e = x.erro;
  return `
    <section class="cartao bq-prova-questao bq-anotacao">
      <div class="bq-q-topo"><span class="etiquetas"><span class="etiqueta tipo-concurso">Anotação</span>
        <span class="etiqueta">${esc(nomeCurto(x.objetivo))}</span>
        <span class="etiqueta">${e.revisoes || 0} revisões feitas</span></span></div>
      <p class="bq-enunciado"><strong>${esc(e.materia || 'Matéria')}</strong>${e.assunto ? ` — ${esc(e.assunto)}` : ''}</p>
      <p class="mudo pequeno">Anotada em ${esc(formatarData(e.data))} no cadastro do concurso. Releia o assunto e toque em “Revisei”.</p>
      <div class="bq-q-nav"><button type="button" class="botao primario" id="bq-revisei" data-objetivo="${esc(x.objetivo.id)}" data-erro="${esc(e.id)}">Revisei</button></div>
    </section>`;
}

function ligarRevisao() {
  const corpo = area.querySelector('#bq-revisao-corpo');
  const cartao = corpo.querySelector('.bq-revisando');
  if (cartao) {
    const q = porId.get(cartao.dataset.id);
    cartao.addEventListener('change', (e) => {
      if (e.target.type !== 'radio') return;
      estado.revisao = { id: q.id, resposta: e.target.value, resultado: null };
      cartao.querySelectorAll('.bq-alt').forEach((l) => l.classList.toggle('marcada', l.querySelector('input').checked));
      cartao.querySelector('#bq-conferir').disabled = false;
    });
    cartao.querySelector('#bq-conferir')?.addEventListener('click', async () => {
      const resposta = estado.revisao?.id === q.id ? estado.revisao.resposta : '';
      if (!resposta) return;
      const resultado = Q.responderRevisao(q, resposta);
      estado.revisao = { id: q.id, resposta, resultado };
      await gravarQuestoes([q]);
      await sincronizarPlanejador();
      desenharRevisao();
      area.querySelector('#bq-proxima')?.focus({ preventScroll: true });
    });
    // "Ver resposta" antes de responder: mostra o gabarito sem registrar nada.
    cartao.addEventListener('click', (e) => {
      const b = e.target.closest('[data-acao="resposta"]');
      if (!b) return;
      const revelar = cartao.dataset.revelada !== 'sim';
      cartao.dataset.revelada = revelar ? 'sim' : 'nao';
      const resposta = estado.revisao?.id === q.id ? estado.revisao.resposta : '';
      cartao.querySelector('.bq-resposta').innerHTML = revelar ? areaResposta(q, true) : alternativas(q, { modo: 'responder', grupo: 'rev', resposta });
      const conferir = cartao.querySelector('#bq-conferir');
      if (conferir) conferir.disabled = revelar || !resposta;
      b.outerHTML = botaoResposta(revelar);
      cartao.querySelector('[data-acao="resposta"]').focus();
    });
    cartao.querySelector('#bq-proxima')?.addEventListener('click', () => { estado.revisao = null; redesenhar(); });
    cartao.querySelector('#bq-pular')?.addEventListener('click', async () => {
      q.revisao = { ...q.revisao, ativa: false, saiu: 'manual' };
      estado.revisao = null;
      await gravarQuestoes([q]);
      await sincronizarPlanejador();
      avisar('Saiu da fila. Você pode pôr de volta pelo Banco.');
      redesenhar();
    });
    cartao.querySelector('#bq-situacao').addEventListener('click', async () => {
      if (await dialogoSituacao(q)) { if (Q.anulada(q)) estado.revisao = null; redesenhar(); }
    });
    // Teclas A–E e Enter.
    const teclas = (e) => {
      if (!cartao.isConnected) { usarTeclas(null); return; }
      if (document.querySelector('dialog[open]') || e.ctrlKey || e.metaKey || e.altKey) return;
      const letra = e.key.toUpperCase();
      const radio = e.key.length === 1 && cartao.querySelector(`input[type="radio"][value="${letra}"]`);
      if (radio) { e.preventDefault(); radio.checked = true; radio.dispatchEvent(new Event('change', { bubbles: true })); }
      else if (e.key === 'Enter' && !e.target.closest('button, a, summary')) {
        const b = cartao.querySelector('#bq-conferir:not([disabled]), #bq-proxima');
        if (b) { e.preventDefault(); b.click(); }
      }
    };
    usarTeclas(teclas);
  }
  corpo.querySelector('#bq-revisei')?.addEventListener('click', async (e) => {
    const o = objetivos.find((x) => x.id === e.currentTarget.dataset.objetivo);
    const erro = o && (o.erros || []).find((x) => x.id === e.currentTarget.dataset.erro);
    if (!erro) return;
    erro.revisoes = (Number(erro.revisoes) || 0) + 1;
    erro.ultimaRevisao = textoHoje();
    await salvar('objetivos', o);
    await sincronizarPlanejador();
    avisar('Revisão anotada.');
    redesenhar();
  });
  area.querySelector('.bq-toda-fila')?.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-tirar]');
    if (!b) return;
    const q = porId.get(b.dataset.tirar);
    q.revisao = { ...q.revisao, ativa: false, saiu: 'manual' };
    await gravarQuestoes([q]);
    await sincronizarPlanejador();
    b.closest('li').remove();
    avisar('Saiu da fila.');
  });
}

/* ------------------------------------------------------------------------
 * Aba Desempenho
 * ---------------------------------------------------------------------- */

const dataCurta = (t) => { const d = lerData(t); return d ? `${d.getDate()} ${MESES_CURTOS[d.getMonth()]}` : ''; };

/**
 * Gráfico de linha (% de acerto por simulado). Uma série só, eixo de 0 a 100%,
 * linhas de grade discretas, rótulo direto no último ponto e dica ao passar o
 * mouse ou tocar em cada ponto.
 */
function grafico(pontos, rotulo, { alto = false } = {}) {
  const L = 320;
  const A = alto ? 150 : 96;
  const m = { e: 30, d: 34, c: 10, b: 20 };
  const w = L - m.e - m.d;
  const h = A - m.c - m.b;
  const ult = pontos.slice(-12);
  const x = (k) => m.e + (ult.length === 1 ? w / 2 : (k * w) / (ult.length - 1));
  const y = (p) => m.c + h - (p / 100) * h;
  const linhas = [0, 50, 100].map((v) => `<line x1="${m.e}" x2="${L - m.d}" y1="${y(v)}" y2="${y(v)}" class="bq-g-grade"/><text x="${m.e - 6}" y="${y(v) + 3.5}" class="bq-g-eixo" text-anchor="end">${v}%</text>`).join('');
  const caminho = ult.map((p, k) => `${k ? 'L' : 'M'}${x(k).toFixed(1)},${y(p.pct).toFixed(1)}`).join(' ');
  const ultimo = ult[ult.length - 1];
  return `
    <svg class="bq-grafico" viewBox="0 0 ${L} ${A}" role="img" aria-label="${esc(rotulo)}: ${ult.map((p) => `${dataCurta(p.data)} ${p.pct}%`).join(', ')}">
      ${linhas}
      ${ult.length > 1 ? `<path d="${caminho}" class="bq-g-linha"/>` : ''}
      ${ult.map((p, k) => `<g class="bq-g-ponto" tabindex="0"><circle cx="${x(k)}" cy="${y(p.pct)}" r="9" class="bq-g-alvo"/><circle cx="${x(k)}" cy="${y(p.pct)}" r="4"/>
        <title>${esc(formatarData(p.data))}: ${p.pct}% (${p.acertos} de ${p.total}) — ${esc(p.titulo)}</title></g>`).join('')}
      <text x="${x(ult.length - 1) + 8}" y="${y(ultimo.pct) + 4}" class="bq-g-valor">${ultimo.pct}%</text>
      ${ult.length > 1 ? `<text x="${x(0)}" y="${A - 4}" class="bq-g-eixo" text-anchor="start">${esc(dataCurta(ult[0].data))}</text>
        <text x="${x(ult.length - 1)}" y="${A - 4}" class="bq-g-eixo" text-anchor="end">${esc(dataCurta(ultimo.data))}</text>` : `<text x="${x(0)}" y="${A - 4}" class="bq-g-eixo" text-anchor="middle">${esc(dataCurta(ultimo.data))}</text>`}
    </svg>`;
}

function tendencia(pontos, geral = false) {
  if (pontos.length < 2) return 'Primeiro registro. O gráfico cresce a cada simulado.';
  const primeiro = pontos[0].pct;
  const ultimo = pontos[pontos.length - 1].pct;
  const dif = ultimo - primeiro;
  if (dif > 0) return `Subiu ${dif} ponto${dif === 1 ? '' : 's'} desde o primeiro simulado.`;
  if (dif === 0) return 'Estável desde o primeiro simulado.';
  return `${-dif} ponto${dif === -1 ? '' : 's'} abaixo do primeiro — ${geral ? 'as matérias abaixo mostram onde revisar' : 'vale revisar os assuntos desta matéria'}.`;
}

function desenharDesempenho() {
  const d = Q.desempenho(simulados, porId);
  const rev = Q.acertoNasRevisoes(questoes);
  if (!d.geral.length) {
    area.innerHTML = `<div class="vazio">Faça um simulado para ver o desempenho por matéria ao longo do tempo.
      <p style="margin-top:12px"><a class="botao primario" href="#/questoes/simulados/novo">Novo simulado</a></p></div>`;
    return;
  }
  const total = d.geral.reduce((s, p) => s + p.total, 0);
  const acertos = d.geral.reduce((s, p) => s + p.acertos, 0);
  const tabela = estado.vistaDesempenho === 'tabela';
  area.innerHTML = `
    <div class="bq-totais">
      <div><strong>${d.geral.length}</strong><span class="mudo pequeno">simulado${d.geral.length === 1 ? '' : 's'}</span></div>
      <div><strong>${total}</strong><span class="mudo pequeno">questões respondidas</span></div>
      <div><strong>${total ? Math.round((acertos / total) * 100) : 0}%</strong><span class="mudo pequeno">de acerto geral</span></div>
      <div><strong>${rev.total ? `${rev.pct}%` : '—'}</strong><span class="mudo pequeno">${rev.total ? `de acerto em ${plural(rev.total, 'revisão', 'revisões')}` : 'nas revisões'}</span></div>
    </div>
    <div class="bq-topo">
      <h2>Ao longo do tempo</h2>
      <div class="alternador" role="group" aria-label="Ver como">
        <button type="button" class="botao" data-vista="grafico" aria-pressed="${!tabela}">Gráficos</button>
        <button type="button" class="botao" data-vista="tabela" aria-pressed="${tabela}">Tabela</button>
      </div>
    </div>
    ${tabela ? tabelaDesempenho(d) : `
      <section class="cartao bq-geral">
        <h3>Geral <span class="mudo pequeno">% de acerto em cada simulado</span></h3>
        ${grafico(d.geral, 'Acerto geral por simulado', { alto: true })}
        <p class="mudo pequeno">${esc(tendencia(d.geral, true))}</p>
      </section>
      <div class="bq-multiplos">
        ${d.materias.map((m) => `
          <section class="cartao bq-mat">
            <div class="bq-mat-topo"><h3>${esc(m.materia)}</h3><span class="bq-mat-pct">${m.pct}%</span></div>
            <p class="mudo pequeno">${m.acertos} de ${plural(m.total, 'questão', 'questões')} em ${plural(m.pontos.length, 'simulado', 'simulados')}</p>
            ${grafico(m.pontos, `Acerto em ${m.materia}`)}
            <p class="pequeno">${esc(tendencia(m.pontos))}</p>
          </section>`).join('')}
      </div>`}`;
  area.querySelectorAll('[data-vista]').forEach((b) => b.addEventListener('click', () => { estado.vistaDesempenho = b.dataset.vista; desenharDesempenho(); }));
}

function tabelaDesempenho(d) {
  const linha = (nome, m) => {
    const p = m.pontos || m;
    return `<tr><th scope="row">${esc(nome)}</th><td>${m.total ?? p.reduce((s, x) => s + x.total, 0)}</td><td>${m.pct ?? '—'}%</td>
      <td>${p.length ? `${p[0].pct}%` : '—'}</td><td>${p.length ? `${p[p.length - 1].pct}%` : '—'}</td>
      <td class="bq-hist">${p.slice(-8).map((x) => `<span title="${esc(formatarData(x.data))}">${x.pct}</span>`).join(' · ')}</td></tr>`;
  };
  const geralTotal = d.geral.reduce((s, x) => s + x.total, 0);
  const geralAc = d.geral.reduce((s, x) => s + x.acertos, 0);
  return `
    <div class="cartao bq-tabela-cartao">
      <table class="bq-tabela">
        <thead><tr><th scope="col">Matéria</th><th scope="col">Questões</th><th scope="col">Acerto</th><th scope="col">Primeiro</th><th scope="col">Último</th><th scope="col">Últimos simulados (%)</th></tr></thead>
        <tbody>
          ${linha('Geral', { pontos: d.geral, total: geralTotal, pct: geralTotal ? Math.round((geralAc / geralTotal) * 100) : 0 })}
          ${d.materias.map((m) => linha(m.materia, m)).join('')}
        </tbody>
      </table>
    </div>`;
}
