/*
 * telas/idiomas.js — Idiomas e provas de proficiência (etapa G).
 *
 *   #/idiomas[/<id>]  → um idioma por vez (abas no topo quando há mais de um)
 *
 * Para cada idioma:
 *   - cartões: próxima prova (contagem regressiva), estudo desta semana
 *     (diante da meta leve) e o total já estudado;
 *   - registrar sessão de estudo (data, minutos, habilidade, nota) e o
 *     histórico das últimas semanas;
 *   - provas (IELTS, TOEFL, DELF, prova do programa…) com data, inscrição,
 *     nota-alvo e nota obtida, cada uma com "Planejar até a prova", que cria
 *     as tarefas no Planejador.
 *
 * Tom: mostra o que foi feito, nunca o que "faltou". As regras ficam em ../idiomas.js.
 */
import { listar, salvar, excluir, novoId } from '../db.js';
import { esc, avisar, confirmar, abrirDialogo, classeAlerta, ICONES } from '../ui.js';
import { lerData, paraTexto, hoje, diasAte, formatarData, textoContagem, MESES_CURTOS } from '../datas.js';
import { normalizar, nomeCurto, TIPOS_CURTOS } from '../modelo.js';
import { semanaAtual, formatarMinutos } from '../planejador.js';
import {
  HABILIDADES, FOCO_PADRAO, PROVAS_SUGERIDAS, IDIOMAS_SUGERIDOS, NIVEIS, META_PADRAO,
  idiomaEmBranco, provaEmBranco, normalizarIdioma, provasOrdenadas, proximaProva, sessoesDaSemana,
  somaMinutos, historicoSemanas, sessoesOrdenadas, nomeProva, planejarProva, tirarDoPlanejador,
  tarefasDaProva, marcarPraticaDaSemana,
} from '../idiomas.js';

// Escolhas da tela, guardadas enquanto o app está aberto.
const estado = { ultimoId: '', minutos: 30, habilidade: '' };

let raiz = null;
let idiomas = [];
let objetivos = [];
let porId = new Map();
let tarefas = [];
let atual = null;

const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const cssValor = (v) => (window.CSS && CSS.escape ? CSS.escape(v) : String(v).replace(/["\\]/g, '\\$&'));
const valida = (t) => /^\d{4}-\d{2}-\d{2}$/.test(t || '');

export async function desenhar(el) {
  raiz = el;
  const [, idBruto] = location.hash.replace(/^#\/?/, '').split('/');
  const id = idBruto ? decodeURIComponent(idBruto) : '';
  await carregar();
  atual = idiomas.find((i) => i.id === id) || null;
  if (id && !atual) { avisar('Esse idioma não existe mais.'); }
  if (!atual) atual = idiomas.find((i) => i.id === estado.ultimoId) || idiomas[0] || null;
  if (atual) { estado.ultimoId = atual.id; trocarEndereco(atual.id); }
  desenharTela();
}

async function carregar() {
  idiomas = (await listar('idiomas')).map(normalizarIdioma)
    .sort((a, b) => (a.criadoEm || '').localeCompare(b.criadoEm || '') || a.nome.localeCompare(b.nome, 'pt-BR'));
  objetivos = (await listar('objetivos')).map(normalizar).sort((a, b) => nomeCurto(a).localeCompare(nomeCurto(b), 'pt-BR'));
  porId = new Map(objetivos.map((o) => [o.id, o]));
  tarefas = await listar('tarefas');
}

function trocarEndereco(id) {
  history.replaceState(null, '', `#/idiomas${id ? `/${encodeURIComponent(id)}` : ''}`);
}

/* ------------------------------------------------------------------------
 * Tela
 * ---------------------------------------------------------------------- */

function desenharTela(foco = '') {
  raiz.innerHTML = `
    <div id="id-tela">
      <header class="cabecalho">
        <div>
          <h1>Idiomas</h1>
          <p class="mudo">Provas de proficiência, metas semanais e sessões de estudo.</p>
        </div>
        <div class="botoes id-topo-botoes">
          ${idiomas.length > 1 ? `
            <nav class="alternador id-abas" aria-label="Idiomas">
              ${idiomas.map((i) => `<a class="botao" href="#/idiomas/${encodeURIComponent(i.id)}" aria-pressed="${i === atual}"
                ${i === atual ? 'aria-current="page"' : ''}>${esc(i.nome || 'Idioma')}</a>`).join('')}
            </nav>` : ''}
          <button type="button" class="botao ${idiomas.length ? '' : 'primario'}" data-acao="novo-idioma">${ICONES.mais} Novo idioma</button>
        </div>
      </header>
      ${atual ? conteudoIdioma(atual) : comecar()}
    </div>`;
  ligarEventos(raiz.querySelector('#id-tela'));
  if (foco) raiz.querySelector(`[data-foco="${cssValor(foco)}"]`)?.focus({ preventScroll: true });
}

function comecar() {
  return `
    <section class="cartao pl-comecar">
      <h2>Seus idiomas</h2>
      <ol class="pl-passos">
        <li><strong>Cadastre o idioma</strong> — o nível em que está, aonde quer chegar e uma meta leve de estudo por semana.</li>
        <li><strong>Marque a prova</strong> (IELTS, TOEFL, DELF, DELE, prova do programa…) com a data e a nota-alvo.
          “Planejar até a prova” põe as sessões de prática, a inscrição e os simulados no <a href="#/planejador">Planejador</a>.</li>
        <li><strong>Registre as sessões</strong> de estudo. Elas contam na sua <a href="#/rotina">Rotina</a> e marcam a prática da semana.</li>
      </ol>
      <div class="botoes"><button type="button" class="botao primario" data-acao="novo-idioma">${ICONES.mais} Cadastrar um idioma</button></div>
    </section>`;
}

function conteudoIdioma(i) {
  return `
    <section class="contagens id-resumo" aria-label="Resumo de ${esc(i.nome)}">
      ${cartaoProva(i)}${cartaoSemana(i)}${cartaoTotal(i)}
    </section>
    <div class="id-layout">
      <div class="id-coluna">
        <section class="cartao id-bloco" aria-labelledby="id-h-sessao">
          <div class="ck-secao-topo"><h2 id="id-h-sessao">Registrar sessão de estudo</h2></div>
          ${formSessao(i)}
        </section>
        <section class="cartao id-bloco" aria-labelledby="id-h-hist">
          <div class="ck-secao-topo"><h2 id="id-h-hist">Histórico</h2><span class="mudo pequeno">últimas 8 semanas</span></div>
          ${historico(i)}
        </section>
      </div>
      <div class="id-coluna">
        <section class="cartao id-bloco" aria-labelledby="id-h-provas">
          <div class="ck-secao-topo">
            <h2 id="id-h-provas">Provas de proficiência</h2>
            <button type="button" class="botao fantasma lf-mini" data-acao="nova-prova" data-foco="nova-prova">${ICONES.mais} Nova prova</button>
          </div>
          ${listaProvas(i)}
        </section>
        <section class="cartao id-bloco" aria-labelledby="id-h-sobre">
          <div class="ck-secao-topo">
            <h2 id="id-h-sobre">${esc(i.nome || 'Idioma')}</h2>
            <button type="button" class="botao fantasma lf-mini" data-acao="editar-idioma" data-foco="editar-idioma">${ICONES.lapis} Editar</button>
          </div>
          <dl class="id-dados">
            <dt>Nível</dt><dd>${esc(i.nivel || '—')}${i.nivelAlvo ? ` → <strong>${esc(i.nivelAlvo)}</strong>` : ''}</dd>
            <dt>Meta semanal</dt><dd>${esc(formatarMinutos(i.metaMinutos || META_PADRAO))}</dd>
            <dt>Foco</dt><dd>${esc(i.foco.map((h) => HABILIDADES[h]).filter(Boolean).join(', '))}</dd>
          </dl>
          ${i.notas ? `<p class="ck-nota pequeno id-notas">${esc(i.notas)}</p>` : ''}
        </section>
      </div>
    </div>`;
}

/* Cartões do topo ------------------------------------------------------------ */

function cartaoProva(i) {
  const p = proximaProva(i);
  if (!p) {
    return `
      <article class="cartao contagem-cartao id-cartao">
        <div class="contagem-topo"><span class="contagem-titulo">Próxima prova</span></div>
        <div class="contagem-corpo contagem-vazia">
          <p class="mudo pequeno">Nenhuma prova marcada. <button type="button" class="botao-texto" data-acao="nova-prova">Marcar a data</button></p>
        </div>
      </article>`;
  }
  const dias = diasAte(p.data);
  const classe = dias <= 14 ? 'perigo' : dias <= 30 ? 'alerta' : '';
  return `
    <article class="cartao contagem-cartao id-cartao">
      <div class="contagem-topo"><span class="contagem-titulo">Próxima prova</span></div>
      <div class="contagem-corpo">
        <span class="contagem-valor ${classe}">
          ${dias === 0 ? '<span class="contagem-palavra">Hoje</span>' : `<span class="contagem-numero">${dias}</span><span class="contagem-unidade">${dias === 1 ? 'dia' : 'dias'}</span>`}
        </span>
        <span class="contagem-texto">
          <strong>${esc(nomeProva(i, p))}</strong>
          <p class="mudo pequeno">${esc(formatarData(p.data))}${p.notaAlvo ? ` · nota-alvo ${esc(p.notaAlvo)}` : ''}</p>
        </span>
      </div>
    </article>`;
}

function cartaoSemana(i) {
  const lista = sessoesDaSemana(i, semanaAtual());
  const min = somaMinutos(lista);
  const meta = Number(i.metaMinutos) || META_PADRAO;
  const pct = Math.min(100, Math.round((min / meta) * 100));
  const frase = !min ? 'Nenhuma sessão ainda — 15 minutos já contam.'
    : min >= meta ? 'Meta da semana alcançada. Muito bom!'
      : `${plural(lista.length, 'sessão', 'sessões')} · meta leve de ${formatarMinutos(meta)}`;
  return `
    <article class="cartao contagem-cartao id-cartao">
      <div class="contagem-topo"><span class="contagem-titulo">Esta semana</span></div>
      <div class="id-semana-corpo">
        <span class="id-grande">${esc(formatarMinutos(min))}</span>
        <div class="barra ${min >= meta ? 'id-cheia' : ''}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"
          aria-label="Estudo desta semana diante da meta"><span style="width:${pct}%"></span></div>
        <p class="mudo pequeno">${esc(frase)}</p>
      </div>
    </article>`;
}

function cartaoTotal(i) {
  const total = somaMinutos(i.sessoes);
  return `
    <article class="cartao contagem-cartao id-cartao">
      <div class="contagem-topo"><span class="contagem-titulo">No total</span></div>
      <div class="id-semana-corpo">
        <span class="id-grande">${esc(total ? formatarMinutos(total) : '0 min')}</span>
        <p class="mudo pequeno">${total ? `em ${plural(i.sessoes.length, 'sessão registrada', 'sessões registradas')}` : 'As sessões que você registrar aparecem aqui.'}</p>
        ${i.nivel || i.nivelAlvo ? `<p class="pequeno">Nível: ${esc(i.nivel || '—')}${i.nivelAlvo ? ` → ${esc(i.nivelAlvo)}` : ''}</p>` : ''}
      </div>
    </article>`;
}

/* Sessões ---------------------------------------------------------------------- */

function formSessao(i) {
  const textoHoje = paraTexto(hoje());
  const hab = HABILIDADES[estado.habilidade] ? estado.habilidade : (i.foco[0] || 'leitura');
  return `
    <form class="id-sessao" novalidate>
      <label class="campo"><span>Dia</span>
        <input type="date" name="data" value="${textoHoje}" max="${textoHoje}"></label>
      <label class="campo"><span>Minutos</span>
        <input type="number" name="minutos" min="1" max="600" step="5" inputmode="numeric" value="${esc(estado.minutos)}" data-foco="minutos"></label>
      <label class="campo"><span>Habilidade</span>
        <select name="habilidade">${Object.entries(HABILIDADES).map(([v, n]) => `<option value="${v}" ${v === hab ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
      <div class="id-rapidos" role="group" aria-label="Tempo rápido">
        ${[15, 30, 45, 60].map((m) => `<button type="button" class="botao id-rapido" data-minutos="${m}">${m} min</button>`).join('')}
      </div>
      <label class="campo id-sessao-nota"><span>O que fez (opcional)</span>
        <input type="text" name="nota" placeholder="Ex.: listening do teste 3; 20 palavras novas…"></label>
      <button type="submit" class="botao primario id-sessao-enviar">${ICONES.mais} Registrar</button>
    </form>`;
}

function rotuloCurto(texto) {
  const d = lerData(texto);
  return `${d.getDate()} ${MESES_CURTOS[d.getMonth()]}`;
}

function historico(i) {
  const semanas = historicoSemanas(i, 8);
  const maximo = Math.max(Number(i.metaMinutos) || META_PADRAO, ...semanas.map((s) => s.minutos));
  const recentes = sessoesOrdenadas(i);
  const linhaSessao = (s) => `
    <li class="ck-item sem-marca id-sessao-linha">
      <div class="ck-texto">
        <span class="ck-titulo"><strong>${esc(formatarMinutos(s.minutos))}</strong> · ${esc(HABILIDADES[s.habilidade] || 'Estudo')}</span>
        <span class="mudo pequeno">${esc(formatarData(s.data))}${s.nota ? ` · ${esc(s.nota)}` : ''}</span>
      </div>
      <button type="button" class="botao icone fantasma" data-apagar-sessao="${esc(s.id)}" aria-label="Apagar a sessão de ${esc(formatarData(s.data))}">${ICONES.lixeira}</button>
    </li>`;
  return `
    <div class="id-grafico" role="img" aria-label="Minutos estudados por semana nas últimas 8 semanas: ${esc(semanas.map((s) => formatarMinutos(s.minutos)).join(', '))}">
      ${semanas.map((s) => `
        <div class="id-coluna-grafico ${s.semana === semanaAtual() ? 'atual' : ''}">
          <span class="id-valor">${s.minutos ? esc(formatarMinutos(s.minutos)) : ''}</span>
          <span class="id-barra-v"><span style="height:${Math.round((s.minutos / maximo) * 100)}%"></span></span>
          <span class="id-rotulo">${s.semana === semanaAtual() ? 'esta' : esc(rotuloCurto(s.semana))}</span>
        </div>`).join('')}
    </div>
    ${recentes.length ? `
      <ul class="ck-itens id-sessoes">${recentes.slice(0, 6).map(linhaSessao).join('')}</ul>
      ${recentes.length > 6 ? `
        <details class="cal-passadas"><summary>Mais ${plural(recentes.length - 6, 'sessão', 'sessões')}</summary>
          <ul class="ck-itens id-sessoes">${recentes.slice(6).map(linhaSessao).join('')}</ul></details>` : ''}`
      : '<p class="mudo pequeno">Nenhuma sessão registrada ainda.</p>'}`;
}

/* Provas ----------------------------------------------------------------------- */

function listaProvas(i) {
  const provas = provasOrdenadas(i);
  if (!provas.length) {
    return `<p class="mudo pequeno">Marque a prova (IELTS, TOEFL, DELF, prova do programa…) para ver a contagem regressiva
      e gerar o plano de estudo até ela.</p>`;
  }
  const textoHoje = paraTexto(hoje());
  return `<div class="id-provas">${provas.map((p) => {
    const dias = diasAte(p.data);
    const o = porId.get(p.objetivoId);
    const { total, feitas } = tarefasDaProva(tarefas, p.id);
    const passou = valida(p.data) && p.data < textoHoje;
    const mudou = total && p.planejadoAte && p.planejadoAte !== p.data;
    const inscr = valida(p.inscricaoAte) && !passou ? diasAte(p.inscricaoAte) : null;
    return `
      <article class="id-prova ${passou ? 'passou' : ''}">
        <div class="id-prova-topo">
          <strong class="id-prova-nome">${esc(nomeProva(i, p))}</strong>
          <button type="button" class="botao icone fantasma" data-editar-prova="${esc(p.id)}" data-foco="prova|${esc(p.id)}"
            aria-label="Editar ${esc(nomeProva(i, p))}">${ICONES.lapis}</button>
        </div>
        <span class="etiquetas">
          ${valida(p.data) ? `<span class="etiqueta ${passou ? '' : classeAlerta(dias)}">${esc(formatarData(p.data))} · ${esc(textoContagem(dias))}</span>`
            : '<span class="etiqueta confirmar">sem data</span>'}
          ${inscr !== null && inscr >= 0 ? `<span class="etiqueta ${inscr <= 14 ? 'alerta' : ''}">inscrição até ${esc(formatarData(p.inscricaoAte))}</span>` : ''}
          ${p.notaAlvo ? `<span class="etiqueta acento">alvo: ${esc(p.notaAlvo)}</span>` : ''}
          ${p.notaObtida ? `<span class="etiqueta ok">obtida: ${esc(p.notaObtida)}</span>` : ''}
          ${o ? `<a class="etiqueta tipo-${o.tipo} pq-etiqueta-link lf-etq-obj" href="#/objetivos" title="${esc(TIPOS_CURTOS[o.tipo])}">${esc(nomeCurto(o))}</a>` : ''}
        </span>
        ${p.local ? `<span class="mudo pequeno id-quebra">${esc(p.local)}</span>` : ''}
        ${passou ? '' : `
          <div class="id-prova-plano">
            ${total ? `<span class="pequeno">No Planejador: ${feitas} de ${plural(total, 'tarefa feita', 'tarefas feitas')}</span>` : ''}
            ${mudou ? '<span class="pequeno pl-alerta">A data mudou desde o plano: gere de novo.</span>' : ''}
            ${valida(p.data) ? `
              <div class="botoes">
                <button type="button" class="botao ${total ? '' : 'primario'}" data-planejar="${esc(p.id)}" data-foco="planejar|${esc(p.id)}">${ICONES.alvo} ${total ? 'Gerar de novo' : 'Planejar até a prova'}</button>
                ${total ? `<a class="botao fantasma" href="#/planejador">Ver no Planejador</a>` : ''}
              </div>` : '<span class="mudo pequeno">Marque a data para planejar.</span>'}
          </div>`}
      </article>`;
  }).join('')}</div>`;
}

/* ------------------------------------------------------------------------
 * Ações
 * ---------------------------------------------------------------------- */

function ligarEventos(area) {
  area.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const acao = b.dataset.acao;
    if (acao === 'novo-idioma') { editarIdioma(null); return; }
    if (acao === 'editar-idioma') { editarIdioma(atual); return; }
    if (acao === 'nova-prova') { editarProva(atual, null); return; }
    if (b.dataset.editarProva) { editarProva(atual, atual.provas.find((p) => p.id === b.dataset.editarProva)); return; }
    if (b.dataset.planejar) { planejar(atual.provas.find((p) => p.id === b.dataset.planejar)); return; }
    if (b.dataset.apagarSessao) { apagarSessao(b.dataset.apagarSessao); return; }
    if (b.dataset.minutos) {
      const campo = b.closest('form').elements.minutos;
      campo.value = b.dataset.minutos;
      estado.minutos = Number(b.dataset.minutos);
    }
  });
  area.addEventListener('change', (e) => {
    if (e.target.name === 'habilidade') estado.habilidade = e.target.value;
    if (e.target.name === 'minutos' && Number(e.target.value) > 0) estado.minutos = Number(e.target.value);
  });
  area.addEventListener('submit', (e) => {
    e.preventDefault();
    if (e.target.matches('.id-sessao')) registrarSessao(e.target);
  });
}

async function gravarIdioma(i) {
  Object.assign(i, await salvar('idiomas', i));
  const k = idiomas.findIndex((x) => x.id === i.id);
  if (k >= 0) idiomas[k] = i; else idiomas.push(i);
}

async function registrarSessao(form) {
  const f = new FormData(form);
  const data = String(f.get('data') || '');
  const minutos = Math.round(Number(f.get('minutos')));
  if (!lerData(data)) { avisar('Escolha o dia da sessão.'); form.elements.data.focus(); return; }
  if (data > paraTexto(hoje())) { avisar('Escolha hoje ou um dia que já passou.'); form.elements.data.focus(); return; }
  if (!(minutos > 0)) { avisar('Informe quantos minutos estudou.'); form.elements.minutos.focus(); return; }
  const sessao = { id: novoId(), data, minutos, habilidade: String(f.get('habilidade') || ''), nota: String(f.get('nota') || '').trim() };
  const i = atual;
  i.sessoes = [...i.sessoes, sessao];
  let marcada = null;
  try {
    await gravarIdioma(i);
    marcada = await marcarPraticaDaSemana(i, sessao);
    tarefas = await listar('tarefas');
  } catch (e) {
    avisar('Não foi possível salvar: ' + e.message, 5000);
    return;
  }
  desenharTela('minutos');
  avisar(`Sessão registrada: ${formatarMinutos(minutos)}.${marcada ? ' Uma prática da semana foi marcada no Planejador.' : ''}`, marcada ? 4000 : 2600);
}

async function apagarSessao(id) {
  const s = atual.sessoes.find((x) => x.id === id);
  if (!s) return;
  const ok = await confirmar({
    titulo: 'Apagar esta sessão?',
    texto: `${formatarMinutos(s.minutos)} de ${HABILIDADES[s.habilidade] || 'estudo'} em ${formatarData(s.data)}.`,
    botao: 'Apagar', perigo: true,
  });
  if (!ok) return;
  atual.sessoes = atual.sessoes.filter((x) => x.id !== id);
  await gravarIdioma(atual);
  desenharTela();
  avisar('Sessão apagada.');
}

async function planejar(p) {
  if (!p) return;
  try {
    const { novas, removidas } = await planejarProva(atual, p);
    await gravarIdioma(atual);
    tarefas = await listar('tarefas');
    desenharTela(`planejar|${p.id}`);
    avisar(`${removidas ? 'Plano refeito' : 'Plano criado'}: ${plural(novas, 'tarefa', 'tarefas')} no Planejador até ${formatarData(p.data)}.`, 4000);
  } catch (e) {
    avisar('Não foi possível planejar: ' + e.message, 5000);
  }
}

/* Diálogos ---------------------------------------------------------------------- */

function editarIdioma(i) {
  const novo = !i;
  const dados = i ? { ...i } : idiomaEmBranco();
  const d = abrirDialogo(`
    <form method="dialog" novalidate>
      <div class="dialogo-corpo">
        <h2>${novo ? 'Novo idioma' : `Editar: ${esc(dados.nome)}`}</h2>
        <div class="form-grade" style="margin-top:14px">
          <label class="campo largo"><span>Idioma *</span>
            <input type="text" name="nome" value="${esc(dados.nome)}" list="id-lista-idiomas" required placeholder="Ex.: Inglês">
            <datalist id="id-lista-idiomas">${IDIOMAS_SUGERIDOS.map((n) => `<option value="${esc(n)}">`).join('')}</datalist></label>
          <label class="campo"><span>Nível atual</span>
            <input type="text" name="nivel" value="${esc(dados.nivel)}" list="id-lista-niveis" placeholder="Ex.: B1">
            <datalist id="id-lista-niveis">${NIVEIS.map((n) => `<option value="${n}">`).join('')}</datalist></label>
          <label class="campo"><span>Aonde quer chegar</span>
            <input type="text" name="nivelAlvo" value="${esc(dados.nivelAlvo)}" list="id-lista-niveis" placeholder="Ex.: C1"></label>
          <label class="campo"><span>Meta de estudo por semana (minutos)</span>
            <input type="number" name="metaMinutos" min="15" max="2400" step="15" inputmode="numeric" value="${esc(dados.metaMinutos)}">
            <small>Uma meta leve: o plano divide em sessões de até 1 h. Semana com menos não “atrasa” nada.</small></label>
        </div>
        <fieldset class="pl-escolha id-foco">
          <legend>Habilidades em foco (o plano reveza entre elas)</legend>
          <div class="id-foco-opcoes">
            ${Object.entries(HABILIDADES).filter(([h]) => h !== 'simulado').map(([h, n]) => `
              <label class="marcar"><input type="checkbox" name="foco" value="${h}" ${dados.foco.includes(h) ? 'checked' : ''}> ${esc(n)}</label>`).join('')}
          </div>
        </fieldset>
        <label class="campo" style="margin-top:14px"><span>Notas</span>
          <textarea name="notas" rows="3" placeholder="Materiais, aplicativos, professor, grupo de conversa…">${esc(dados.notas)}</textarea></label>
      </div>
      <div class="dialogo-rodape">
        ${novo ? '' : `<button type="button" class="botao perigo" id="excluir">${ICONES.lixeira} Excluir</button>`}
        <div class="botoes">
          <button type="button" class="botao" id="cancelar">Cancelar</button>
          <button type="submit" class="botao primario">Salvar</button>
        </div>
      </div>
    </form>`);
  d.classList.add('pequeno');
  const form = d.querySelector('form');
  d.querySelector('#cancelar').addEventListener('click', () => d.close());

  d.querySelector('#excluir')?.addEventListener('click', async () => {
    const ok = await confirmar({
      titulo: `Excluir ${dados.nome}?`,
      texto: `O idioma, ${plural(dados.provas.length, 'prova', 'provas')} e ${plural(dados.sessoes.length, 'sessão registrada', 'sessões registradas')} serão apagados. As tarefas ainda não feitas saem do Planejador.`,
      botao: 'Excluir', perigo: true,
    });
    if (!ok) return;
    await tirarDoPlanejador({ idiomaId: i.id });
    await excluir('idiomas', i.id);
    idiomas = idiomas.filter((x) => x.id !== i.id);
    tarefas = await listar('tarefas');
    d.close();
    atual = idiomas[0] || null;
    estado.ultimoId = atual ? atual.id : '';
    trocarEndereco(estado.ultimoId);
    desenharTela();
    avisar('Idioma excluído.');
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(form);
    const nome = String(f.get('nome') || '').trim();
    if (!nome) { avisar('Escreva o nome do idioma.'); form.elements.nome.focus(); return; }
    const meta = Math.round(Number(f.get('metaMinutos')));
    if (!(meta >= 15)) { avisar('A meta semanal precisa ter pelo menos 15 minutos.'); form.elements.metaMinutos.focus(); return; }
    const foco = f.getAll('foco').map(String);
    const registro = {
      ...dados, nome, nivel: String(f.get('nivel') || '').trim(), nivelAlvo: String(f.get('nivelAlvo') || '').trim(),
      metaMinutos: meta, foco: foco.length ? foco : [...FOCO_PADRAO], notas: String(f.get('notas') || '').trim(),
    };
    try {
      await gravarIdioma(registro);
    } catch (erro) {
      avisar('Não foi possível salvar: ' + erro.message, 5000);
      return;
    }
    d.close();
    atual = registro;
    estado.ultimoId = registro.id;
    trocarEndereco(registro.id);
    desenharTela(novo ? 'nova-prova' : 'editar-idioma');
    avisar(novo ? 'Idioma cadastrado. Agora marque a prova, se tiver uma.' : 'Idioma salvo.');
  });
}

function editarProva(i, p) {
  if (!i) return;
  const nova = !p;
  const dados = p ? { ...p } : provaEmBranco();
  // Objetivos que pedem prova de idioma primeiro (mestrados), depois os outros.
  const ordem = [...objetivos].sort((a, b) => Number(b.tipo === 'mestrado') - Number(a.tipo === 'mestrado'));
  const d = abrirDialogo(`
    <form method="dialog" novalidate>
      <div class="dialogo-corpo">
        <h2>${nova ? 'Nova prova' : 'Editar prova'} <span class="etiqueta">${esc(i.nome)}</span></h2>
        <div class="form-grade" style="margin-top:14px">
          <label class="campo largo"><span>Prova *</span>
            <input type="text" name="nome" value="${esc(dados.nome)}" list="id-lista-provas" required placeholder="Ex.: IELTS Academic, DELF B2, prova do programa">
            <datalist id="id-lista-provas">${PROVAS_SUGERIDAS.map((n) => `<option value="${esc(n)}">`).join('')}</datalist></label>
          <label class="campo"><span>Data da prova</span>
            <input type="date" name="data" value="${esc(dados.data)}"></label>
          <label class="campo"><span>Inscrição até (opcional)</span>
            <input type="date" name="inscricaoAte" value="${esc(dados.inscricaoAte)}"></label>
          <label class="campo"><span>Nota-alvo</span>
            <input type="text" name="notaAlvo" value="${esc(dados.notaAlvo)}" placeholder="Ex.: 7.0; 100; B2"></label>
          <label class="campo"><span>Nota obtida</span>
            <input type="text" name="notaObtida" value="${esc(dados.notaObtida)}" placeholder="Depois do resultado"></label>
          <label class="campo largo"><span>Para qual objetivo (opcional)</span>
            <select name="objetivo">
              <option value="">Nenhum em especial</option>
              ${ordem.map((o) => `<option value="${esc(o.id)}" ${o.id === dados.objetivoId ? 'selected' : ''}>${esc(nomeCurto(o))} (${esc(TIPOS_CURTOS[o.tipo])})</option>`).join('')}
            </select>
            <small>As tarefas da prova aparecem no Planejador junto com esse objetivo.</small></label>
          <label class="campo largo"><span>Local ou link</span>
            <input type="text" name="local" value="${esc(dados.local)}" placeholder="Centro aplicador, endereço ou página da inscrição"></label>
          <label class="campo largo"><span>Notas</span>
            <textarea name="notas" rows="2" placeholder="Validade do resultado, documentos, envio da nota ao programa…">${esc(dados.notas)}</textarea></label>
          ${nova ? `<label class="marcar largo"><input type="checkbox" name="planejar" checked> Criar as tarefas no Planejador até a prova</label>` : ''}
        </div>
      </div>
      <div class="dialogo-rodape">
        ${nova ? '' : `<button type="button" class="botao perigo" id="excluir">${ICONES.lixeira} Excluir</button>`}
        <div class="botoes">
          <button type="button" class="botao" id="cancelar">Cancelar</button>
          <button type="submit" class="botao primario">Salvar</button>
        </div>
      </div>
    </form>`);
  d.classList.add('pequeno');
  const form = d.querySelector('form');
  d.querySelector('#cancelar').addEventListener('click', () => d.close());

  d.querySelector('#excluir')?.addEventListener('click', async () => {
    const ok = await confirmar({
      titulo: 'Excluir esta prova?',
      texto: `${nomeProva(i, p)} sai da lista e as tarefas dela ainda não feitas saem do Planejador.`,
      botao: 'Excluir', perigo: true,
    });
    if (!ok) return;
    await tirarDoPlanejador({ provaId: p.id });
    i.provas = i.provas.filter((x) => x.id !== p.id);
    await gravarIdioma(i);
    tarefas = await listar('tarefas');
    d.close();
    desenharTela('nova-prova');
    avisar('Prova excluída.');
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(form);
    const nome = String(f.get('nome') || '').trim();
    if (!nome) { avisar('Escreva o nome da prova.'); form.elements.nome.focus(); return; }
    const data = String(f.get('data') || '');
    const registro = {
      ...dados, id: dados.id || novoId(), nome, data,
      inscricaoAte: String(f.get('inscricaoAte') || ''), notaAlvo: String(f.get('notaAlvo') || '').trim(),
      notaObtida: String(f.get('notaObtida') || '').trim(), objetivoId: String(f.get('objetivo') || ''),
      local: String(f.get('local') || '').trim(), notas: String(f.get('notas') || '').trim(),
    };
    const querPlanejar = nova && f.get('planejar') === 'on' && valida(data) && data >= paraTexto(hoje());
    i.provas = nova ? [...i.provas, registro] : i.provas.map((x) => (x.id === registro.id ? registro : x));
    d.close();
    try {
      // Objetivo mudou: as tarefas abertas da prova acompanham.
      if (!nova && registro.objetivoId !== (p.objetivoId || '')) {
        const mudar = tarefas.filter((t) => t.origem === 'idioma' && t.provaId === registro.id && !t.feito);
        for (const t of mudar) { t.objetivoId = registro.objetivoId; await salvar('tarefas', t); }
      }
      if (querPlanejar) await planejarProva(i, registro);
      await gravarIdioma(i);
      tarefas = await listar('tarefas');
    } catch (erro) {
      avisar('Não foi possível salvar: ' + erro.message, 5000);
      return;
    }
    desenharTela(`prova|${registro.id}`);
    if (querPlanejar) {
      const { total } = tarefasDaProva(tarefas, registro.id);
      avisar(`Prova salva e ${plural(total, 'tarefa criada', 'tarefas criadas')} no Planejador.`, 4000);
    } else {
      avisar('Prova salva.');
    }
  });
}
