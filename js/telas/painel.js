/*
 * telas/painel.js — Painel inicial (etapa J): a tela de abertura do app.
 *
 * Um resumo do que importa hoje, montado com os dados das outras telas
 * (nada novo é guardado aqui):
 *   1. Próximos prazos de todos os objetivos, com contagem regressiva e a cor
 *      do tipo (mesmas cores do Calendário).
 *   2. Tarefas do Planejador: as de hoje (prazo até amanhã, feitas hoje ou,
 *      se ainda não houve nenhuma, uma sugestão) e o resto da semana.
 *      Dá para marcar aqui mesmo (marca também o Checklist e o contato ligados).
 *   3. Fila de revisão de questões do dia, com atalho para começar.
 *      O Painel não mostra questões nem gabaritos.
 *   4. Progresso por objetivo: checklist, leituras e simulados, em barras.
 *   5. Constância da semana (da Rotina), só em tom positivo.
 *   6. Atalhos: novo objetivo, importar edital, simulado, fichamento.
 *   7. No primeiro uso (sem objetivos), uma tela de boas-vindas (com os dois
 *      atalhos que fazem sentido no começo: novo objetivo e importar edital).
 *
 * Carregamento leve: as coleções são lidas de uma vez, em paralelo; as
 * questões e os simulados só são lidos se o banco de questões estiver em uso.
 * Tarefas de semanas anteriores aparecem aqui, mas só o Planejador as
 * redistribui (ao ser aberto) — o Painel não reorganiza nada sozinho.
 */
import { listar, contar, salvar, lerConfig } from '../db.js';
import { esc, avisar, classeAlerta, ICONES } from '../ui.js';
import { lerData, paraTexto, hoje, somarDias, diasAte, formatarData, MESES_CURTOS } from '../datas.js';
import { TIPOS_CURTOS, normalizar, nomeCurto, grupoDe, datasDosObjetivos } from '../modelo.js';
import { lerPerfil } from '../perfil.js';
import { progressoChecklist, progressoPonderado } from '../checklist.js';
import { semanaAtual, limiteDoCadastro, NOMES_CATEGORIA, formatarMinutos, refletirMarcacao } from '../planejador.js';
import { normalizarIdioma } from '../idiomas.js';
import { normalizarQuestao, filaDoDia, proximosDias, atividadePorDia, mostrarBanco, usaQuestoes } from '../questoes.js';
import {
  DIAS_SEMANA, DIAS_SEMANA_CURTOS, normalizarConfig, normalizarRegistro, resumoSemana, fraseSemana, diasRestantes,
} from '../rotina.js';

/** Quantos prazos e quantas tarefas do resto da semana aparecem antes do "ver mais". */
const MAX_PRAZOS = 6;
const MAX_SEMANA = 6;

const ICONE_LIVRO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 12h7M9 16h7"/></svg>';
const ICONE_RELOGIO = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M9 2h6"/></svg>';

let raiz = null;
let d = null; // dados lidos do banco (ver carregar)

const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const maiuscula = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const cssValor = (v) => (window.CSS && CSS.escape ? CSS.escape(v) : String(v).replace(/["\\]/g, '\\$&'));

/* ------------------------------------------------------------------------
 * Dados
 * ---------------------------------------------------------------------- */

async function carregar() {
  const [objetivosBrutos, tarefas, leituras, idiomas, registros, configRotina, configPlanejador, perfil, nQuestoes] = await Promise.all([
    listar('objetivos'), listar('tarefas'), listar('leituras'), listar('idiomas'), listar('rotina'),
    lerConfig('rotina'), lerConfig('planejador'), lerPerfil(), contar('questoes'),
  ]);
  const objetivos = objetivosBrutos.map(normalizar);
  const banco = mostrarBanco(objetivos, nQuestoes);
  const [questoes, simulados] = banco
    ? await Promise.all([listar('questoes').then((l) => l.map(normalizarQuestao)), listar('simulados')])
    : [[], []];
  return {
    perfil, objetivos, porId: new Map(objetivos.map((o) => [o.id, o])), tarefas, leituras, simulados, questoes, banco,
    alvos: (configPlanejador?.alvos || []).map((a) => a.id),
    configRotina: normalizarConfig(configRotina),
    fontes: {
      registros: new Map(registros.map(normalizarRegistro).map((r) => [r.id, r])),
      tarefas,
      idiomas: idiomas.map(normalizarIdioma),
      leituras,
      questoesPorDia: banco ? atividadePorDia(questoes, simulados, objetivos) : new Map(),
    },
  };
}

export async function desenhar(el) {
  raiz = el;
  d = await carregar();
  desenharTela();
}

/* ------------------------------------------------------------------------
 * Tela
 * ---------------------------------------------------------------------- */

function desenharTela(foco = '') {
  const primeiroUso = !d.objetivos.length && !d.tarefas.length;
  raiz.innerHTML = `
    <div class="pn" id="pn">
      <header class="cabecalho pn-cabecalho">
        <div>
          <h1>${d.perfil.nome ? `Olá, ${esc(d.perfil.nome)}` : 'Painel'}</h1>
          <p class="mudo">${esc(hojePorExtenso())}${d.perfil.tema ? ` · ${esc(d.perfil.tema)}` : ''}</p>
        </div>
      </header>
      ${primeiroUso ? boasVindas() : `
        <nav class="pn-atalhos" aria-label="Atalhos">${atalhos()}</nav>
        <div class="pn-layout">
          <div class="pn-coluna">
            <section class="cartao pn-cartao" id="pn-tarefas" aria-labelledby="pn-h-tarefas">${conteudoTarefas()}</section>
            ${d.banco ? `<section class="cartao pn-cartao pn-fila-cartao" id="pn-fila" aria-labelledby="pn-h-fila">${conteudoFila()}</section>` : ''}
            <section class="cartao pn-cartao" id="pn-constancia" aria-labelledby="pn-h-constancia">${conteudoConstancia()}</section>
          </div>
          <div class="pn-coluna">
            <section class="cartao pn-cartao" id="pn-prazos" aria-labelledby="pn-h-prazos">${conteudoPrazos()}</section>
            <section class="cartao pn-cartao" id="pn-progresso" aria-labelledby="pn-h-progresso">${conteudoProgresso()}</section>
          </div>
        </div>`}
    </div>`;
  ligarEventos(raiz.querySelector('#pn'));
  if (foco) raiz.querySelector(`[data-foco="${cssValor(foco)}"]`)?.focus({ preventScroll: true });
}

function hojePorExtenso() {
  const h = hoje();
  const k = (h.getDay() + 6) % 7;
  return `${DIAS_SEMANA[k]}, ${h.getDate()} de ${h.toLocaleDateString('pt-BR', { month: 'long' })}`;
}

/* Atalhos --------------------------------------------------------------- */

function atalhos() {
  // Simulado: só para quem usa o banco de questões. Se houver um em andamento, o atalho continua esse.
  const andamento = d.simulados.filter((s) => s.estado !== 'concluido').sort((a, b) => (b.criadoEm || '').localeCompare(a.criadoEm || ''))[0];
  const simulado = !d.banco ? ''
    : andamento
      ? `<a class="botao pn-atalho" href="#/questoes/simulados/${encodeURIComponent(andamento.id)}">${ICONE_RELOGIO}<span>Continuar simulado</span></a>`
      : `<a class="botao pn-atalho" href="#/questoes/simulados/novo">${ICONE_RELOGIO}<span>Iniciar simulado</span></a>`;
  // Fichamento: abre a leitura em andamento (a mais recente) na vista Semana; sem leituras, abre a lista.
  const lendo = d.leituras.filter((l) => l.status === 'lendo').sort((a, b) => (b.atualizadoEm || '').localeCompare(a.atualizadoEm || ''))[0];
  const ficha = lendo ? `#/leituras/semana/${encodeURIComponent(lendo.id)}` : d.leituras.length ? '#/leituras/semana' : '#/leituras/lista';
  return `
    <a class="botao pn-atalho" href="#/objetivos/novo">${ICONES.mais}<span>Novo objetivo</span></a>
    <a class="botao pn-atalho" href="#/importar">${ICONES.colar}<span>Importar edital</span></a>
    ${simulado}
    <a class="botao pn-atalho" href="${ficha}" ${lendo ? `title="${esc(lendo.titulo || 'Leitura')}"` : ''}>${ICONE_LIVRO}<span>Abrir fichamento</span></a>`;
}

/* Primeiro uso ------------------------------------------------------------ */

function boasVindas() {
  return `
    <section class="cartao pn-boas-vindas">
      <h2>Que bom ter você aqui</h2>
      <p class="mudo">Este painel vai reunir seus prazos, as tarefas da semana e o seu progresso.
        Ele se enche sozinho conforme você usa o app — comece pelo primeiro passo.</p>
      <ol class="pl-passos">
        <li><strong>Cadastre um objetivo</strong> — uma candidatura a mestrado, um concurso público ou qualquer
          tema que queira estudar. Se tiver o edital, o Claude pode transformá-lo em dados para importar.</li>
        <li><strong>Escolha-o no Planejador</strong>: o app monta as tarefas de cada semana até o prazo.</li>
        <li><strong>Escolha metas pequenas na Rotina</strong>. Cada dia com estudo aparece aqui, sem cobrança.</li>
      </ol>
      <div class="botoes">
        <a class="botao primario" href="#/objetivos/novo">${ICONES.mais} Cadastrar o primeiro objetivo</a>
        <a class="botao" href="#/importar">${ICONES.colar} Importar edital</a>
      </div>
    </section>`;
}

/* 1. Próximos prazos ----------------------------------------------------- */

function conteudoPrazos() {
  const textoHoje = paraTexto(hoje());
  // Revisões ficam no cartão da fila; o resto (prazos, provas, outras datas, checklist) entra aqui.
  const futuras = datasDosObjetivos(d.objetivos).filter((x) => !x.revisao && x.data >= textoHoje);
  const lista = futuras.slice(0, MAX_PRAZOS);
  const tipos = [...new Set(lista.map((x) => grupoDe(x.objetivo)))];
  return `
    <div class="pn-topo">
      <h2 id="pn-h-prazos">Próximos prazos</h2>
      <a class="botao fantasma pn-ver" href="#/calendario">Calendário ${ICONES.proximo}</a>
    </div>
    ${lista.length ? `
      <ul class="pn-prazos">
        ${lista.map((x) => {
          const dias = diasAte(x.data);
          const o = x.objetivo;
          return `
            <li>
              <a class="pn-prazo g-${grupoDe(o)}" href="#/objetivos/${encodeURIComponent(o.id)}/painel"
                 aria-label="${esc(x.titulo)}, ${esc(nomeCurto(o))}: ${esc(formatarData(x.data))}, ${esc(rotuloDias(dias))}">
                <span class="pn-dias ${classeAlerta(dias)}">${numeroDias(dias)}</span>
                <span class="pn-prazo-texto">
                  <strong>${esc(x.titulo)}</strong>
                  <span class="mudo pequeno">${esc(nomeCurto(o))} · ${esc(formatarData(x.data))}</span>
                </span>
                <span class="etiqueta tipo-${o.tipo}">${esc(TIPOS_CURTOS[o.tipo])}</span>
              </a>
            </li>`;
        }).join('')}
      </ul>
      ${futuras.length > lista.length ? `<p class="mudo pequeno pn-mais">E mais ${plural(futuras.length - lista.length, 'data', 'datas')} no <a href="#/calendario">Calendário</a>.</p>` : ''}
      ${tipos.length > 1 ? `<p class="pn-legenda mudo pequeno">${tipos.map((g) => `<span><i class="ponto g-${g}"></i>${esc(legendaGrupo(g))}</span>`).join('')}</p>` : ''}`
    : `<p class="mudo pequeno pn-nada">${d.objetivos.length
      ? 'Nenhuma data futura cadastrada. Acrescente prazos e datas de prova nos seus <a href="#/objetivos">objetivos</a>.'
      : 'Cadastre um objetivo para ver os prazos aqui.'}</p>`}`;
}

function legendaGrupo(g) {
  return { 'mestrado-brasil': 'Mestrado · Brasil', 'mestrado-exterior': 'Mestrado · exterior', concurso: 'Concurso', livre: 'Tema livre' }[g] || g;
}

function numeroDias(dias) {
  if (dias === 0) return '<span class="pn-dias-palavra">Hoje</span>';
  if (dias === 1) return '<span class="pn-dias-palavra">Amanhã</span>';
  return `<span class="pn-dias-num">${dias}</span><span class="pn-dias-un">dias</span>`;
}
const rotuloDias = (dias) => (dias === 0 ? 'é hoje' : dias === 1 ? 'amanhã' : `faltam ${dias} dias`);

/* 2. Tarefas de hoje e da semana ------------------------------------------ */

/** Separa as tarefas da semana em "hoje" e "resto da semana". */
function tarefasDaSemana() {
  const atual = semanaAtual();
  const textoHoje = paraTexto(hoje());
  const amanha = paraTexto(somarDias(hoje(), 1));
  const ordem = (a, b) => (a.prazo || '9').localeCompare(b.prazo || '9') || (a.ordem ?? 0) - (b.ordem ?? 0) || a.titulo.localeCompare(b.titulo, 'pt-BR');
  // Desta semana, mais as que ficaram de semanas anteriores (o Planejador as redistribui ao ser aberto).
  const daSemana = d.tarefas.filter((t) => t.semana === atual || (t.semana && t.semana < atual && !t.feito));
  const pendentes = daSemana.filter((t) => !t.feito).sort(ordem);
  const feitasHoje = d.tarefas.filter((t) => t.feito && t.feitoEm === textoHoje);
  const urgentes = pendentes.filter((t) => t.prazo && t.prazo <= amanha);
  // Nada urgente e nada feito hoje: sugere as duas próximas (só uma sugestão, sem cobrança).
  const sugeridas = !urgentes.length && !feitasHoje.length ? pendentes.slice(0, 2) : [];
  const hojeIds = new Set([...urgentes, ...sugeridas].map((t) => t.id));
  return {
    hoje: [...urgentes, ...sugeridas],
    sugestao: sugeridas.length > 0,
    feitasHoje,
    resto: pendentes.filter((t) => !hojeIds.has(t.id)),
    total: daSemana.length,
    feitas: daSemana.filter((t) => t.feito).length,
  };
}

function conteudoTarefas() {
  const s = tarefasDaSemana();
  const pct = s.total ? Math.round((s.feitas / s.total) * 100) : 0;
  let corpo;
  if (!s.total && !s.feitasHoje.length) {
    corpo = `<p class="mudo pequeno pn-nada">${d.alvos.length
      ? 'Nenhuma tarefa nesta semana. Aproveite para revisar ou adiantar algo — ou crie uma tarefa no <a href="#/planejador">Planejador</a>.'
      : 'Ainda não há tarefas. No <a href="#/planejador">Planejador</a>, escolha os objetivos-alvo e o app monta as tarefas de cada semana até o prazo.'}</p>`;
  } else {
    const resto = s.resto.slice(0, MAX_SEMANA);
    corpo = `
      <h3 class="pn-sub">${s.sugestao ? 'Sugestão para hoje' : 'Hoje'}</h3>
      ${s.hoje.length || s.feitasHoje.length ? `
        <ul class="ck-itens pn-itens">${[...s.hoje, ...s.feitasHoje].map(linhaTarefa).join('')}</ul>`
        : '<p class="mudo pequeno pn-nada">Nada marcado para hoje. Que tal uma das tarefas abaixo?</p>'}
      ${s.feitasHoje.length ? `<p class="pn-elogio pequeno">${esc(fraseFeitasHoje(s.feitasHoje.length))}</p>` : ''}
      ${s.resto.length ? `
        <h3 class="pn-sub">No resto da semana</h3>
        <ul class="ck-itens pn-itens">${resto.map(linhaTarefa).join('')}</ul>
        ${s.resto.length > resto.length ? `<p class="mudo pequeno pn-mais">E mais ${plural(s.resto.length - resto.length, 'tarefa', 'tarefas')} no <a href="#/planejador">Planejador</a>.</p>` : ''}`
        : s.total ? '<p class="mudo pequeno pn-nada">O resto da semana está livre.</p>' : ''}`;
  }
  return `
    <div class="pn-topo">
      <h2 id="pn-h-tarefas">Tarefas da semana</h2>
      <a class="botao fantasma pn-ver" href="#/planejador">Planejador ${ICONES.proximo}</a>
    </div>
    ${s.total ? `
      <div class="pn-carga">
        ${barra(pct, 'Tarefas feitas nesta semana')}
        <span class="mudo pequeno">${s.feitas} de ${plural(s.total, 'feita', 'feitas')}</span>
      </div>` : ''}
    ${corpo}`;
}

function fraseFeitasHoje(n) {
  return n === 1 ? '1 tarefa feita hoje. Bom passo!' : `${n} tarefas feitas hoje. Belo dia de estudo!`;
}

function linhaTarefa(t) {
  const o = d.porId.get(t.objetivoId);
  const dias = diasAte(t.prazo);
  const anterior = !t.feito && t.semana < semanaAtual();
  const prazo = t.feito || dias === null ? ''
    : `<span class="etiqueta ${dias <= 1 ? 'alerta' : ''}" title="Prazo: ${esc(formatarData(t.prazo))}">${dias < 0 ? 'prazo passou' : dias === 0 ? 'até hoje' : dias === 1 ? 'até amanhã' : `até ${esc(dataCurta(t.prazo))}`}</span>`;
  return `
    <li class="ck-item pn-item ${t.feito ? 'feito' : ''} ${o ? `g-${grupoDe(o)}` : ''}">
      <span class="ck-marca"><input type="checkbox" id="pn-${esc(t.id)}" data-marcar="${esc(t.id)}" data-foco="marcar|${esc(t.id)}" ${t.feito ? 'checked' : ''}></span>
      <div class="ck-texto">
        <label class="ck-titulo" for="pn-${esc(t.id)}">${esc(t.titulo)}</label>
        <span class="etiquetas ck-meta">
          ${o ? `<span class="pn-obj"><i class="ponto" aria-hidden="true"></i>${esc(nomeCurto(o))}</span>` : ''}
          <span class="etiqueta">${esc(NOMES_CATEGORIA[t.categoria] || 'Tarefa')}</span>
          ${t.minutos ? `<span class="etiqueta">${esc(formatarMinutos(t.minutos))}</span>` : ''}
          ${prazo}
          ${anterior ? '<span class="etiqueta confirmar" title="O Planejador encaixa de novo quando for aberto">de semanas anteriores</span>' : ''}
          ${t.origem === 'questoes' ? '<a class="etiqueta acento pq-etiqueta-link" href="#/questoes/revisao">abrir a fila</a>' : ''}
          ${t.leituraId ? `<a class="etiqueta acento pq-etiqueta-link" href="#/leituras/semana/${encodeURIComponent(t.leituraId)}">abrir fichamento</a>` : ''}
        </span>
      </div>
    </li>`;
}

/** "12 de dez." */
function dataCurta(texto) {
  const x = lerData(texto);
  return `${x.getDate()} ${MESES_CURTOS[x.getMonth()]}`;
}

/* 3. Fila de revisão ----------------------------------------------------- */

function conteudoFila() {
  const fila = filaDoDia(d.questoes, d.objetivos);
  const proxima = fila.total ? null : proximosDias(d.questoes, d.objetivos, 30).find((p) => p.qtd);
  return `
    <div class="pn-fila ${fila.total ? '' : 'em-dia'}">
      <div class="pn-fila-numero" aria-hidden="true">${fila.total || '✓'}</div>
      <div class="pn-fila-texto">
        <h2 id="pn-h-fila">${fila.total ? `${plural(fila.total, 'questão', 'questões')} para revisar hoje` : 'Fila de revisão em dia'}</h2>
        <p class="mudo pequeno">${fila.total
          ? 'Questões que você errou voltando no dia certo. Uma de cada vez, no seu ritmo.'
          : proxima ? `Próxima revisão: ${esc(quando(proxima.dia))} (${plural(proxima.qtd, 'questão', 'questões')}).`
            : 'As questões que você errar nos simulados voltam aqui no dia de revisar.'}</p>
      </div>
      ${fila.total ? '<a class="botao primario" href="#/questoes/revisao">Iniciar revisão</a>' : '<a class="botao" href="#/questoes/revisao">Ver a fila</a>'}
    </div>`;
}

function quando(dia) {
  const n = diasAte(dia);
  if (n === 1) return 'amanhã';
  return `${DIAS_SEMANA[(lerData(dia).getDay() + 6) % 7].toLowerCase()}, ${dataCurta(dia)}`;
}

/* 4. Progresso por objetivo ----------------------------------------------- */

function conteudoProgresso() {
  // Os que ainda estão em andamento, do prazo mais próximo ao mais distante.
  const ativos = d.objetivos.filter((o) => o.status !== 'resultado').sort((a, b) => {
    const la = limiteDoCadastro(a)?.data || '9';
    const lb = limiteDoCadastro(b)?.data || '9';
    return la.localeCompare(lb) || nomeCurto(a).localeCompare(nomeCurto(b), 'pt-BR');
  });
  return `
    <div class="pn-topo">
      <h2 id="pn-h-progresso">Progresso por objetivo</h2>
      <a class="botao fantasma pn-ver" href="#/objetivos">Objetivos ${ICONES.proximo}</a>
    </div>
    ${ativos.length ? `<div class="pn-objetivos">${ativos.map(progressoDe).join('')}</div>`
      : `<p class="mudo pequeno pn-nada">${d.objetivos.length ? 'Todos os objetivos estão com resultado. Parabéns pelo caminho!' : 'Cadastre um objetivo para acompanhar o progresso.'}</p>`}`;
}

function progressoDe(o) {
  const linhas = [];
  const ck = progressoChecklist(o);
  if (ck.total) linhas.push(linhaProgresso('Checklist', ck.pct, `${ck.feitos} de ${ck.total}`, `/checklist/${encodeURIComponent(o.id)}`));
  if (o.tipo === 'concurso') {
    const pond = progressoPonderado(o);
    if (pond !== null) linhas.push(linhaProgresso('Matérias (pelo peso)', pond, `${pond}%`, `/checklist/${encodeURIComponent(o.id)}`));
  }
  const leituras = d.leituras.filter((l) => l.objetivoId === o.id);
  if (leituras.length) {
    const lidas = leituras.filter((l) => l.status === 'lida').length;
    linhas.push(linhaProgresso(o.tipo === 'concurso' ? 'Resumos' : 'Leituras', (lidas / leituras.length) * 100, `${lidas} de ${leituras.length}`, '/leituras/lista'));
  }
  const sims = (o.simulados || []).filter((s) => Number(s.total) > 0).sort((a, b) => (a.data || '').localeCompare(b.data || ''));
  if (sims.length) {
    const ultimo = sims[sims.length - 1];
    const pct = Math.round((Number(ultimo.acertos) / Number(ultimo.total)) * 100);
    linhas.push(linhaProgresso('Simulados', pct, `${plural(sims.length, 'feito', 'feitos')} · último ${pct}%`, usaQuestoes(o) && d.banco ? '/questoes/desempenho' : ''));
  }
  const lim = limiteDoCadastro(o);
  const dias = lim ? diasAte(lim.data) : null;
  return `
    <article class="pn-objetivo g-${grupoDe(o)}">
      <div class="pn-objetivo-topo">
        <a class="pn-objetivo-nome" href="#/objetivos/${encodeURIComponent(o.id)}/painel"><i class="ponto" aria-hidden="true"></i>${esc(nomeCurto(o))}</a>
        <span class="etiqueta tipo-${o.tipo}">${esc(TIPOS_CURTOS[o.tipo])}</span>
      </div>
      ${lim && dias >= 0 ? `<p class="mudo pequeno">${esc(maiuscula(lim.origem))}: ${esc(formatarData(lim.data))}</p>` : ''}
      ${linhas.length ? `<div class="pn-barras">${linhas.join('')}</div>`
        : `<p class="mudo pequeno">Nada para medir ainda. Comece pelo <a href="#/checklist/${encodeURIComponent(o.id)}">Checklist</a>.</p>`}
    </article>`;
}

function linhaProgresso(nome, pct, valor, rota) {
  const p = Math.max(0, Math.min(100, Math.round(pct)));
  const rotulo = rota ? `<a href="#${rota}">${esc(nome)}</a>` : esc(nome);
  return `
    <div class="pn-barra-linha">
      <span class="pn-barra-nome pequeno">${rotulo}</span>
      ${barra(p, `${nome}: ${valor}`)}
      <span class="pn-barra-valor mudo pequeno">${esc(valor)}</span>
    </div>`;
}

function barra(pct, rotulo) {
  const p = Math.max(0, Math.min(100, Math.round(pct)));
  return `<div class="barra" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${p}" aria-label="${esc(rotulo)}"><span style="width:${p}%"></span></div>`;
}

/* 5. Constância da semana ------------------------------------------------- */

function conteudoConstancia() {
  const sem = semanaAtual();
  const textoHoje = paraTexto(hoje());
  const r = resumoSemana(sem, d.fontes);
  const meta = d.configRotina.diasMeta;
  const hojeReg = r.dias.find((a) => a.data === textoHoje);
  return `
    <div class="pn-topo">
      <h2 id="pn-h-constancia">Constância da semana</h2>
      <a class="botao fantasma pn-ver" href="#/rotina">Rotina ${ICONES.proximo}</a>
    </div>
    <div class="pn-semana" role="list" aria-label="Dias desta semana">
      ${r.dias.map((a, k) => {
        const futuro = a.data > textoHoje;
        return `<div class="pn-dia ${a.estudou ? 'estudou' : futuro ? 'futuro' : ''} ${a.data === textoHoje ? 'hoje' : ''}" role="listitem"
          aria-label="${esc(DIAS_SEMANA[k])}${a.estudou ? ': dia com estudo' : futuro ? '' : ': dia livre'}">
          <span class="pn-dia-nome">${esc(DIAS_SEMANA_CURTOS[k])}</span><i aria-hidden="true"></i></div>`;
      }).join('')}
    </div>
    <p class="pn-frase"><strong>${esc(fraseSemana(r.diasComEstudo, meta, diasRestantes(sem)))}</strong></p>
    <p class="mudo pequeno">${plural(r.diasComEstudo, 'dia com estudo', 'dias com estudo')}${meta ? ` · sua meta: ${plural(meta, 'dia', 'dias')}` : ''}${r.minutos ? ` · ${esc(formatarMinutos(r.minutos))} anotados` : ''}${hojeReg?.metasTotal ? ` · metas de hoje: ${hojeReg.metasFeitas} de ${hojeReg.metasTotal}` : ''}</p>`;
}

/* ------------------------------------------------------------------------
 * Ações
 * ---------------------------------------------------------------------- */

function ligarEventos(area) {
  area.addEventListener('change', (e) => {
    const id = e.target.dataset.marcar;
    if (id) marcarTarefa(id, e.target.checked);
  });
}

/** Marca (ou desmarca) uma tarefa do Planejador aqui mesmo. */
async function marcarTarefa(id, feito) {
  const t = d.tarefas.find((x) => x.id === id);
  if (!t) return;
  t.feito = feito;
  t.feitoEm = feito ? paraTexto(hoje()) : '';
  if (!feito) t.feitoAuto = false;
  try {
    Object.assign(t, await salvar('tarefas', t));
    await refletirMarcacao(t); // item do Checklist e ação do contato, se houver
    // O checklist do objetivo pode ter mudado: relê só os objetivos para o progresso.
    if (t.marcaChecklist && t.checklistId) {
      d.objetivos = (await listar('objetivos')).map(normalizar);
      d.porId = new Map(d.objetivos.map((o) => [o.id, o]));
    }
  } catch (e) {
    avisar('Não foi possível salvar: ' + e.message, 5000);
    return;
  }
  // Redesenha só o que muda: tarefas, constância (dia com estudo) e progresso.
  const foco = `marcar|${id}`;
  raiz.querySelector('#pn-tarefas').innerHTML = conteudoTarefas();
  raiz.querySelector('#pn-constancia').innerHTML = conteudoConstancia();
  raiz.querySelector('#pn-progresso').innerHTML = conteudoProgresso();
  raiz.querySelector(`[data-foco="${cssValor(foco)}"]`)?.focus({ preventScroll: true });
  if (feito) avisar('Feito. Cada passo conta.');
}
