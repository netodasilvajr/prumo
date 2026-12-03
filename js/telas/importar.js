/*
 * telas/importar.js — Importar edital (etapa H).
 *
 * Três passos na mesma tela (#/importar):
 *   1. Colar   — você cola o JSON que o Claude gerou a partir do edital.
 *                "Copiar instruções" copia o pedido a fazer ao Claude, com o
 *                formato exato de cada tipo de objetivo. Nada sai do aparelho.
 *   2. Revisar — cada informação aparece ao lado do campo do app onde vai
 *                entrar (e do valor que ele tem hoje), com a etiqueta
 *                "a confirmar" até você aprovar ou ignorar. Dá para corrigir
 *                o valor antes de aprovar. A revisão fica guardada (config
 *                'importacao') se você sair da tela no meio.
 *   3. Aplicar — cria ou atualiza o objetivo com os campos aprovados; o
 *                checklist e as datas do Calendário saem deles, e as tarefas
 *                do Planejador são refeitas. Campos ainda "a confirmar" ficam
 *                guardados para depois; os ignorados são descartados.
 *
 * As regras (validação, onde cada dado entra) ficam em ../edital.js.
 */
import { listar, salvar, excluir, lerConfig, gravarConfig } from '../db.js';
import { esc, avisar, abrirDialogo, ICONES } from '../ui.js';
import { formatarData, paraTexto, hoje } from '../datas.js';
import { TIPOS, TIPOS_CURTOS, normalizar, nomeCurto, datasDosObjetivos } from '../modelo.js';
import {
  validar, descreverAtual, aplicarCampos, motivoParaNaoAprovar, acharCorrespondente,
  instrucoes, exemplo, GRUPOS, tituloGrupo, PARTES,
} from '../edital.js';
import { gerarPlanosNoBanco, ehAlvoDoPlanejador } from '../planejador.js';

const CHAVE = 'importacao';
const STATUS = { confirmar: 'a confirmar', aprovado: 'aprovado', ignorado: 'ignorado' };

// Escolhas da tela, guardadas enquanto o app está aberto.
const estado = { tipoInstrucoes: 'todos', filtro: 'todos', textoColado: '' };

let raiz = null;
let objetivos = [];
let rascunho = null; // { texto, tipo, nome, instituicao, destino, campos, avisos, criadoEm }
let gravarDepois = null;

export async function desenhar(el) {
  raiz = el;
  objetivos = (await listar('objetivos')).map(normalizar);
  rascunho = await lerConfig(CHAVE);
  // O objetivo de destino pode ter sido excluído enquanto a revisão esperava.
  if (rascunho && rascunho.destino !== 'novo' && !objetivos.some((o) => o.id === rascunho.destino)) rascunho.destino = 'novo';
  if (rascunho) desenharRevisao();
  else desenharColar();
}

const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

/** Guarda a revisão (logo, ou um instante depois de parar de digitar). */
function guardar(agora = true) {
  clearTimeout(gravarDepois);
  const fazer = () => gravarConfig(CHAVE, rascunho).catch((e) => console.error(e));
  if (agora) return fazer();
  gravarDepois = setTimeout(fazer, 500);
  return null;
}

/** Copia um texto para a área de transferência (com plano B para navegadores antigos). */
async function copiarTexto(texto) {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    const t = document.createElement('textarea');
    t.value = texto;
    t.setAttribute('readonly', '');
    t.style.position = 'fixed';
    t.style.opacity = '0';
    document.body.appendChild(t);
    t.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    t.remove();
    return ok;
  }
}

/* ------------------------------------------------------------------------
 * Passo 1: colar
 * ---------------------------------------------------------------------- */

function desenharColar(erros = [], avisos = []) {
  raiz.innerHTML = `
    <header class="cabecalho">
      <div>
        <h1>Importar edital</h1>
        <p class="mudo">Transforme um edital em objetivo, checklist, prazos e tarefas — conferindo cada dado antes.</p>
      </div>
      <a class="botao fantasma" href="#/objetivos">${ICONES.anterior} Objetivos</a>
    </header>

    <div class="im-colar">
      <section class="cartao im-como">
        <h2>Como funciona</h2>
        <ol class="im-passos">
          <li><strong>Copie as instruções</strong> e cole numa conversa com o Claude, junto com o edital (PDF ou texto).</li>
          <li><strong>Copie o JSON</strong> que ele responder e cole ao lado.</li>
          <li><strong>Revise cada campo</strong> ao lado do que já está no app: aprove, corrija ou ignore.</li>
          <li><strong>Aplique</strong>: o objetivo, o checklist, as datas do Calendário e as tarefas do Planejador são atualizados.</li>
        </ol>
        <label class="campo"><span>Tipo de objetivo</span>
          <select id="im-tipo">
            <option value="todos" ${estado.tipoInstrucoes === 'todos' ? 'selected' : ''}>Ainda não sei (o Claude escolhe)</option>
            ${Object.entries(TIPOS).map(([v, r]) => `<option value="${v}" ${estado.tipoInstrucoes === v ? 'selected' : ''}>${esc(r)}</option>`).join('')}
          </select>
          <small>Escolher o tipo deixa as instruções mais curtas.</small></label>
        <div class="botoes">
          <button type="button" class="botao primario" id="copiar">${ICONES.colar} Copiar instruções</button>
          <button type="button" class="botao fantasma" id="ver">Ver instruções</button>
        </div>
        <p class="mudo pequeno">O app não se conecta à internet: a conversa com o Claude acontece fora dele, e aqui só entra o texto que você colar.</p>
      </section>

      <section class="cartao im-entrada">
        <h2><label for="im-texto">JSON do edital</label></h2>
        <textarea id="im-texto" class="im-texto" spellcheck="false" autocomplete="off" autocapitalize="off"
          placeholder='{ "tipo": "concurso", "nome": "…", … }'>${esc(estado.textoColado)}</textarea>
        <div id="im-retorno">${retornoValidacao(erros, avisos)}</div>
        <div class="botoes">
          <button type="button" class="botao primario" id="verificar">Verificar e revisar</button>
          <button type="button" class="botao" id="exemplo">Colar um exemplo</button>
          <button type="button" class="botao fantasma" id="abrir">${ICONES.subir} Abrir arquivo .json</button>
          <input type="file" id="arquivo" accept="application/json,.json,.txt" hidden>
        </div>
      </section>
    </div>`;

  const texto = raiz.querySelector('#im-texto');
  const tipo = raiz.querySelector('#im-tipo');
  texto.addEventListener('input', () => { estado.textoColado = texto.value; });
  tipo.addEventListener('change', () => { estado.tipoInstrucoes = tipo.value; });

  raiz.querySelector('#copiar').addEventListener('click', async () => {
    const ok = await copiarTexto(instrucoes(estado.tipoInstrucoes));
    if (ok) avisar('Instruções copiadas. Cole na conversa com o Claude e envie o edital junto.', 4000);
    else verInstrucoes();
  });
  raiz.querySelector('#ver').addEventListener('click', verInstrucoes);

  raiz.querySelector('#exemplo').addEventListener('click', () => {
    const t = estado.tipoInstrucoes === 'todos' ? 'concurso' : estado.tipoInstrucoes;
    texto.value = exemplo(t);
    estado.textoColado = texto.value;
    raiz.querySelector('#im-retorno').innerHTML = `<p class="mudo pequeno">Exemplo fictício de ${esc(TIPOS[t].toLowerCase())} colado. Toque em “Verificar e revisar”.</p>`;
  });

  const arquivo = raiz.querySelector('#arquivo');
  raiz.querySelector('#abrir').addEventListener('click', () => arquivo.click());
  arquivo.addEventListener('change', async () => {
    const f = arquivo.files[0];
    arquivo.value = '';
    if (!f) return;
    if (f.size > 2 * 1024 * 1024) { avisar('Arquivo grande demais para um edital em JSON (mais de 2 MB).', 5000); return; }
    texto.value = await f.text();
    estado.textoColado = texto.value;
    verificar();
  });

  raiz.querySelector('#verificar').addEventListener('click', verificar);
  if (erros.length) raiz.querySelector('#im-retorno').scrollIntoView({ block: 'nearest' });
}

/** Mensagens de erro (impedem seguir) e avisos (consertos feitos sozinhos). */
function retornoValidacao(erros, avisos) {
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
  const texto = raiz.querySelector('#im-texto').value;
  estado.textoColado = texto;
  const r = validar(texto);
  if (r.erros.length) {
    raiz.querySelector('#im-retorno').innerHTML = retornoValidacao(r.erros, r.avisos);
    raiz.querySelector('#im-retorno').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    return;
  }
  const igual = acharCorrespondente(objetivos, r);
  rascunho = {
    texto, tipo: r.tipo, nome: r.nome, instituicao: r.instituicao,
    destino: igual ? igual.id : 'novo', achado: igual ? igual.id : '',
    campos: r.campos, avisos: r.avisos, criadoEm: new Date().toISOString(),
  };
  estado.filtro = 'todos';
  await guardar();
  desenharRevisao();
}

function verInstrucoes() {
  const texto = instrucoes(estado.tipoInstrucoes);
  const d = abrirDialogo(`
    <div class="dialogo-corpo">
      <h2>Instruções para o Claude</h2>
      <p class="mudo pequeno" style="margin:6px 0 10px">Copie este texto, cole numa conversa com o Claude e envie o edital junto (anexo ou texto).</p>
      <textarea class="im-texto im-instrucoes" readonly aria-label="Instruções">${esc(texto)}</textarea>
    </div>
    <div class="dialogo-rodape"><div class="botoes">
      <button type="button" class="botao" value="fechar">Fechar</button>
      <button type="button" class="botao primario" id="copiar-dialogo">${ICONES.colar} Copiar</button>
    </div></div>`);
  d.querySelector('[value="fechar"]').addEventListener('click', () => d.close());
  d.querySelector('#copiar-dialogo').addEventListener('click', async () => {
    const area = d.querySelector('textarea');
    if (await copiarTexto(texto)) { avisar('Instruções copiadas.'); d.close(); } else { area.focus(); area.select(); avisar('Selecionei o texto: copie com Ctrl+C.'); }
  });
}

/* ------------------------------------------------------------------------
 * Passo 2: revisar
 * ---------------------------------------------------------------------- */

const destinoAtual = () => (rascunho.destino === 'novo' ? null : objetivos.find((o) => o.id === rascunho.destino) || null);

function contagem() {
  const c = { confirmar: 0, aprovado: 0, ignorado: 0 };
  rascunho.campos.forEach((x) => { c[x.status]++; });
  return c;
}

function desenharRevisao() {
  const tipo = rascunho.tipo;
  const mesmos = objetivos.filter((o) => o.tipo === tipo).sort((a, b) => nomeCurto(a).localeCompare(nomeCurto(b), 'pt-BR'));
  raiz.innerHTML = `
    <div class="im-revisao">
      <header class="cabecalho">
        <div>
          <h1>Revisar dados do edital</h1>
          <p class="mudo">Confira cada campo com o edital. Nada é gravado até você tocar em “Aplicar”.</p>
        </div>
        <div class="botoes">
          <button type="button" class="botao fantasma" id="editar-json">${ICONES.anterior} Editar o JSON</button>
          <button type="button" class="botao perigo" id="descartar">${ICONES.lixeira} Descartar</button>
        </div>
      </header>

      <section class="cartao im-topo">
        <div class="im-topo-titulo">
          <div class="etiquetas"><span class="etiqueta tipo-${tipo}">${esc(TIPOS_CURTOS[tipo])}</span></div>
          <h2>${esc(rascunho.nome)}</h2>
          ${rascunho.instituicao ? `<p class="mudo">${esc(rascunho.instituicao)}</p>` : ''}
        </div>
        <label class="campo im-destino"><span>Aplicar em</span>
          <select id="im-destino">
            <option value="novo" ${rascunho.destino === 'novo' ? 'selected' : ''}>Criar um objetivo novo</option>
            ${mesmos.length ? `<optgroup label="Atualizar um objetivo existente (${esc(TIPOS_CURTOS[tipo].toLowerCase())})">
              ${mesmos.map((o) => `<option value="${esc(o.id)}" ${rascunho.destino === o.id ? 'selected' : ''}>${esc(nomeCurto(o))}</option>`).join('')}
            </optgroup>` : ''}
          </select>
          <small id="im-destino-dica">${dicaDestino()}</small></label>
        <div class="im-progresso" id="im-progresso"></div>
        ${rascunho.avisos?.length ? `
          <details class="im-avisos">
            <summary>${plural(rascunho.avisos.length, 'ajuste feito na leitura', 'ajustes feitos na leitura')}</summary>
            <ul>${rascunho.avisos.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>
          </details>` : ''}
      </section>

      <div class="im-grupos" id="im-grupos"></div>

      <div class="im-barra" id="im-barra"></div>
    </div>`;

  raiz.querySelector('#im-destino').addEventListener('change', async (e) => {
    rascunho.destino = e.target.value;
    raiz.querySelector('#im-destino-dica').innerHTML = dicaDestino();
    await guardar();
    desenharGrupos();
  });
  raiz.querySelector('#editar-json').addEventListener('click', () => {
    estado.textoColado = rascunho.texto || '';
    desenharColar();
    avisar('A revisão continua guardada até você verificar um JSON novo ou descartar.', 4000);
  });
  raiz.querySelector('#descartar').addEventListener('click', async () => {
    await excluir('config', CHAVE);
    rascunho = null;
    estado.textoColado = '';
    avisar('Importação descartada. Nada foi alterado.');
    desenharColar();
  });
  ligarCampos(raiz.querySelector('#im-grupos'));
  desenharGrupos();
}

function dicaDestino() {
  const o = destinoAtual();
  if (!o) return 'Os campos aprovados formam um objetivo novo (aprove pelo menos o nome).';
  const achado = rascunho.achado === o.id ? 'Encontrei um objetivo com o mesmo nome. ' : '';
  return `${achado}Os campos aprovados atualizam “${esc(nomeCurto(o))}”. Nada do que já existe é apagado.`;
}

function desenharProgresso() {
  const c = contagem();
  const total = rascunho.campos.length;
  const pctA = total ? (c.aprovado / total) * 100 : 0;
  const pctI = total ? (c.ignorado / total) * 100 : 0;
  raiz.querySelector('#im-progresso').innerHTML = `
    <div class="im-barra-progresso" role="img" aria-label="${c.aprovado} aprovados, ${c.ignorado} ignorados e ${c.confirmar} a confirmar, de ${total}">
      <span class="aprovado" style="width:${pctA}%"></span><span class="ignorado" style="width:${pctI}%"></span>
    </div>
    <div class="im-progresso-linha">
      <span class="pequeno"><strong>${c.aprovado}</strong> aprovado${c.aprovado === 1 ? '' : 's'} ·
        ${c.ignorado} ignorado${c.ignorado === 1 ? '' : 's'} ·
        <strong class="im-falta">${c.confirmar} a confirmar</strong> de ${total}</span>
      <div class="alternador" role="group" aria-label="Mostrar">
        <button type="button" class="botao" data-filtro="todos" aria-pressed="${estado.filtro === 'todos'}">Todos</button>
        <button type="button" class="botao" data-filtro="confirmar" aria-pressed="${estado.filtro === 'confirmar'}">Só a confirmar</button>
      </div>
    </div>`;
  raiz.querySelectorAll('[data-filtro]').forEach((b) => b.addEventListener('click', () => {
    estado.filtro = b.dataset.filtro;
    desenharGrupos();
  }));

  const o = destinoAtual();
  raiz.querySelector('#im-barra').innerHTML = `
    <p class="pequeno">${c.aprovado
      ? `${plural(c.aprovado, 'campo aprovado', 'campos aprovados')} ${o ? `para “${esc(nomeCurto(o))}”` : 'para o objetivo novo'}${c.confirmar ? ` · ${c.confirmar} a confirmar ficam guardados` : ''}`
      : 'Aprove os campos que conferem com o edital.'}</p>
    <button type="button" class="botao primario" id="aplicar" ${c.aprovado ? '' : 'disabled'}>Aplicar ${c.aprovado ? `(${c.aprovado})` : ''}</button>`;
  raiz.querySelector('#aplicar').addEventListener('click', confirmarAplicacao);
}

function desenharGrupos() {
  desenharProgresso();
  const o = destinoAtual();
  const tipo = rascunho.tipo;
  const area = raiz.querySelector('#im-grupos');
  const visiveis = rascunho.campos.filter((c) => estado.filtro === 'todos' || c.status === 'confirmar');
  if (!visiveis.length) {
    area.innerHTML = `<div class="vazio">${estado.filtro === 'confirmar' ? 'Nenhum campo a confirmar. Confira os aprovados em “Todos” ou toque em Aplicar.' : 'Nenhum campo para revisar.'}</div>`;
    return;
  }
  area.innerHTML = GRUPOS.map(([g]) => {
    const doGrupo = visiveis.filter((c) => c.grupo === g);
    if (!doGrupo.length) return '';
    return `
      <section class="im-grupo" aria-label="${esc(tituloGrupo(g, tipo))}">
        <h2>${esc(tituloGrupo(g, tipo))} <span class="mudo pequeno">${doGrupo.length}</span></h2>
        <div class="im-cabecas" aria-hidden="true"><span>No app</span><span>Do edital</span><span>Situação</span></div>
        ${doGrupo.map((c) => linhaCampo(c, o)).join('')}
      </section>`;
  }).join('');
}

/** Uma entrada de um campo (ou de uma parte de um item). */
function entrada(id, parte, rotulo, tipoEntrada, valor) {
  const dado = `data-campo="${esc(id)}" ${parte ? `data-parte="${esc(parte)}"` : ''}`;
  const comum = `${dado} aria-label="${esc(rotulo)} (do edital)"`;
  if (tipoEntrada === 'area') return `<textarea ${comum} rows="${Math.min(8, Math.max(2, String(valor || '').split('\n').length))}">${esc(valor)}</textarea>`;
  const tipoInput = { data: 'date', numero: 'number', url: 'url' }[tipoEntrada] || 'text';
  const extra = tipoEntrada === 'numero' ? 'min="0" step="any" inputmode="decimal"' : '';
  return `<input type="${tipoInput}" ${comum} ${extra} value="${esc(valor)}">`;
}

function linhaCampo(c, o) {
  const atual = descreverAtual(c, o);
  const partes = c.tipo === 'escalar'
    ? entrada(c.id, '', c.rotulo, c.entrada, c.valor)
    : `<div class="im-partes im-partes-${c.tipo}">${PARTES[c.tipo].map(([p, rot, ent]) => `
        <label class="mini ${ent === 'area' ? 'im-parte-larga' : ''}"><span>${esc(rot)}</span>${entrada(c.id, p, rot, ent, c.valor[p])}</label>`).join('')}</div>`;
  const etiquetaAtual = { novo: '', igual: '<span class="etiqueta ok">igual</span>', diferente: '<span class="etiqueta alerta">muda</span>' }[atual.estado] || '';
  const etiquetaStatus = { confirmar: 'confirmar', aprovado: 'ok', ignorado: '' }[c.status];
  return `
    <article class="im-campo s-${c.status}" data-id="${esc(c.id)}">
      <div class="im-app">
        <span class="im-rotulo">${esc(c.rotulo)}</span>
        <span class="im-atual pequeno"><span class="mudo">No app:</span> ${esc(atual.texto)} ${etiquetaAtual}</span>
      </div>
      <div class="im-extraido">
        <span class="im-rotulo-mobile mudo pequeno">Do edital</span>
        ${partes}
        ${c.problema && c.status === 'confirmar' ? `<p class="im-problema pequeno">${esc(c.problema)}</p>` : ''}
      </div>
      <div class="im-status">
        <span class="etiqueta ${etiquetaStatus}">${esc(STATUS[c.status])}</span>
        <div class="botoes">
          ${c.status === 'confirmar' ? `
            <button type="button" class="botao" data-acao="aprovar" aria-label="Aprovar ${esc(c.rotulo)}">✓ Aprovar</button>
            <button type="button" class="botao fantasma" data-acao="ignorar" aria-label="Ignorar ${esc(c.rotulo)}">Ignorar</button>`
    : `<button type="button" class="botao fantasma" data-acao="desfazer" aria-label="Desfazer: ${esc(c.rotulo)} volta a ficar a confirmar">Desfazer</button>`}
        </div>
      </div>
    </article>`;
}

function ligarCampos(area) {
  area.addEventListener('input', (e) => {
    const alvo = e.target.closest('[data-campo]');
    if (!alvo) return;
    const c = rascunho.campos.find((x) => x.id === alvo.dataset.campo);
    if (!c) return;
    if (alvo.dataset.parte) c.valor[alvo.dataset.parte] = alvo.value;
    else c.valor = alvo.value;
    guardar(false);
  });
  area.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-acao]');
    if (!b) return;
    const linha = b.closest('[data-id]');
    const c = rascunho.campos.find((x) => x.id === linha.dataset.id);
    if (!c) return;
    if (b.dataset.acao === 'aprovar') {
      const motivo = motivoParaNaoAprovar(c);
      if (motivo) {
        avisar(motivo, 4000);
        linha.querySelector('[data-campo]')?.focus();
        return;
      }
      c.status = 'aprovado';
      c.problema = '';
    } else if (b.dataset.acao === 'ignorar') c.status = 'ignorado';
    else c.status = 'confirmar';
    await guardar();
    // Redesenha só esta linha (e a contagem), para a tela não pular.
    const nova = document.createElement('div');
    nova.innerHTML = linhaCampo(c, destinoAtual());
    const el = nova.firstElementChild;
    if (estado.filtro === 'confirmar' && c.status !== 'confirmar') {
      const proxima = linha.nextElementSibling?.querySelector?.('[data-acao="aprovar"]')
        || linha.parentElement.nextElementSibling?.querySelector('[data-acao="aprovar"]');
      linha.remove();
      area.querySelectorAll('.im-grupo').forEach((g) => { if (!g.querySelector('.im-campo')) g.remove(); });
      desenharProgresso();
      if (!area.querySelector('.im-campo')) desenharGrupos();
      else proxima?.focus({ preventScroll: false });
      return;
    }
    linha.replaceWith(el);
    desenharProgresso();
    el.querySelector('[data-acao]')?.focus({ preventScroll: true });
  });
}

/* ------------------------------------------------------------------------
 * Passo 3: aplicar
 * ---------------------------------------------------------------------- */

async function confirmarAplicacao() {
  const c = contagem();
  const base = destinoAtual();
  if (!c.aprovado) { avisar('Aprove pelo menos um campo antes de aplicar.'); return; }
  if (!base && !rascunho.campos.some((x) => x.campo === 'nome' && x.status === 'aprovado')) {
    avisar('Para criar um objetivo novo, aprove o nome dele (em Identificação).', 4500);
    const nome = rascunho.campos.find((x) => x.campo === 'nome');
    if (nome) {
      if (estado.filtro !== 'todos' && nome.status !== 'confirmar') { estado.filtro = 'todos'; desenharGrupos(); }
      raiz.querySelector(`[data-id="${nome.id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
    return;
  }
  const jaAlvo = base ? await ehAlvoDoPlanejador(base.id) : false;
  const d = abrirDialogo(`
    <form method="dialog" novalidate>
      <div class="dialogo-corpo">
        <h2>${base ? 'Atualizar o objetivo?' : 'Criar o objetivo?'}</h2>
        <ul class="im-lista-confirmar">
          <li><strong>${plural(c.aprovado, 'campo aprovado', 'campos aprovados')}</strong> ${base ? `vão para “${esc(nomeCurto(base))}”` : `criam “${esc(rascunho.campos.find((x) => x.campo === 'nome').valor)}”`}, com o checklist e as datas do Calendário.</li>
          ${c.confirmar ? `<li>${plural(c.confirmar, 'campo ainda a confirmar fica guardado', 'campos ainda a confirmar ficam guardados')} para você revisar depois.</li>` : ''}
          ${c.ignorado ? `<li>${plural(c.ignorado, 'campo ignorado é descartado', 'campos ignorados são descartados')}.</li>` : ''}
          ${base ? '<li>Nada do que já existe no objetivo é apagado; itens já feitos no checklist não mudam.</li>' : ''}
        </ul>
        ${jaAlvo
    ? '<p class="mudo pequeno" style="margin-top:12px">Este objetivo já está no Planejador: as tarefas automáticas ainda não feitas serão recalculadas. As que você criou, mexeu ou concluiu ficam.</p>'
    : `<label class="marcar" style="margin-top:8px"><input type="checkbox" name="planejar" checked>
            Incluir no Planejador e calcular as tarefas semanais</label>
          <p class="mudo pequeno">As tarefas de todos os objetivos-alvo são recalculadas juntas, para as semanas ficarem equilibradas.</p>`}
      </div>
      <div class="dialogo-rodape"><div class="botoes">
        <button type="button" class="botao" id="cancelar">Cancelar</button>
        <button type="submit" class="botao primario">${base ? 'Atualizar' : 'Criar objetivo'}</button>
      </div></div>
    </form>`);
  d.classList.add('pequeno');
  d.querySelector('#cancelar').addEventListener('click', () => d.close());
  d.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const planejar = jaAlvo || Boolean(d.querySelector('[name="planejar"]')?.checked);
    d.close();
    await aplicar(base, planejar);
  });
}

async function aplicar(base, planejar) {
  const c = contagem();
  let salvo;
  let resumo;
  let plano = null;
  try {
    const r = aplicarCampos(rascunho.campos, base, rascunho.tipo);
    resumo = r.resumo;
    // "A confirmar" no cadastro: some quando todos os campos deste edital foram revisados.
    r.objetivo.aConfirmar = c.confirmar > 0;
    if (!r.objetivo.fonte && rascunho.campos.every((x) => x.campo !== 'fonte')) r.objetivo.fonte = `Importado de edital em ${formatarData(paraTexto(hoje()))}`;
    salvo = await salvar('objetivos', r.objetivo);
    if (planejar) plano = await gerarPlanosNoBanco({ incluirId: salvo.id });
  } catch (erro) {
    console.error(erro);
    avisar('Não foi possível aplicar: ' + erro.message, 6000);
    return;
  }

  // O que ainda está "a confirmar" fica guardado, agora apontando para o objetivo salvo.
  const pendentes = rascunho.campos.filter((x) => x.status === 'confirmar');
  if (pendentes.length) {
    rascunho = { ...rascunho, campos: pendentes, destino: salvo.id, achado: salvo.id };
    await guardar();
  } else {
    await excluir('config', CHAVE);
    rascunho = null;
  }
  estado.textoColado = '';
  objetivos = (await listar('objetivos')).map(normalizar);
  desenharResultado(salvo, Boolean(base), resumo, plano, pendentes.length);
}

function desenharResultado(o, atualizado, resumo, plano, pendentes) {
  const textoHoje = paraTexto(hoje());
  const datas = datasDosObjetivos([normalizar(o)]).filter((x) => x.data >= textoHoje && !x.revisao);
  const id = encodeURIComponent(o.id);
  const linhas = [
    `${plural(resumo.campos, 'campo aplicado', 'campos aplicados')} no cadastro.`,
    `Checklist: ${plural(resumo.novos, 'item novo', 'itens novos')}${resumo.atualizados ? `, ${plural(resumo.atualizados, 'item atualizado', 'itens atualizados')}` : ''}${resumo.sugeridos ? ` e ${plural(resumo.sugeridos, 'item sugerido', 'itens sugeridos')} (genéricos, a confirmar)` : ''}.`,
    `Calendário: ${plural(datas.length, 'data daqui para frente', 'datas daqui para frente')}${datas.length ? ` — a próxima é ${esc(datas[0].titulo)} em ${formatarData(datas[0].data)}` : ''}.`,
  ];
  if (plano) {
    linhas.push(`Planejador: ${plural(plano.novas, 'tarefa nova', 'tarefas novas')} para este objetivo${plano.total > plano.novas ? ` (${plano.total} no total, recalculando os outros alvos)` : ''}.`);
    if (plano.limiteEscolhido) linhas.push(`O Planejador continua usando a data-limite que você escolheu lá (${formatarData(plano.limiteEscolhido)}). Para usar a do edital, abra “Ajustar plano”.`);
    if (plano.semData.includes(nomeCurto(o))) linhas.push('Este objetivo ainda não tem uma data-limite futura, então o Planejador não montou tarefas para ele.');
  } else {
    linhas.push('Planejador: não incluído. Você pode incluir depois em Planejador → Objetivos-alvo.');
  }
  raiz.innerHTML = `
    <header class="cabecalho">
      <div>
        <h1>Importar edital</h1>
        <p class="mudo">Pronto.</p>
      </div>
    </header>
    <section class="cartao im-resultado" role="status">
      <div class="etiquetas"><span class="etiqueta tipo-${o.tipo}">${esc(TIPOS_CURTOS[o.tipo])}</span>
        ${o.aConfirmar ? '<span class="etiqueta confirmar">a confirmar</span>' : '<span class="etiqueta ok">conferido</span>'}</div>
      <h2>${atualizado ? 'Objetivo atualizado' : 'Objetivo criado'}: ${esc(nomeCurto(o))}</h2>
      <ul>${linhas.map((l) => `<li>${l}</li>`).join('')}</ul>
      ${pendentes ? `<p class="im-falta">${plural(pendentes, 'campo continua a confirmar', 'campos continuam a confirmar')}. A revisão ficou guardada.</p>` : ''}
      <div class="botoes">
        ${pendentes ? '<button type="button" class="botao primario" id="continuar">Continuar a revisão</button>' : ''}
        <a class="botao ${pendentes ? '' : 'primario'}" href="#/checklist/${id}">Ver checklist</a>
        <a class="botao" href="#/calendario">Calendário</a>
        <a class="botao" href="#/planejador">Planejador</a>
        <a class="botao fantasma" href="#/objetivos/${id}">Abrir o cadastro</a>
        ${pendentes ? '' : '<button type="button" class="botao fantasma" id="outro">Importar outro edital</button>'}
      </div>
    </section>`;
  raiz.querySelector('#continuar')?.addEventListener('click', () => { estado.filtro = 'confirmar'; desenharRevisao(); });
  raiz.querySelector('#outro')?.addEventListener('click', () => desenharColar());
  avisar(atualizado ? 'Objetivo atualizado.' : 'Objetivo criado.');
}
