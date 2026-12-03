/*
 * telas/ficha.js — painel do fichamento (etapa F), usado pela tela Leituras
 * nas duas vistas (Lista e Semana).
 *
 * O MESMO painel muda de forma conforme a tela (ver estilo.css, "Leituras"):
 *   - tablet deitado e PC: fica à DIREITA, sempre visível, ao lado da lista
 *     ou da semana;
 *   - tablet em pé e celular: vira um PAINEL QUE SOBE sobre a tela. Fecha
 *     pelo X, pela tecla Esc, tocando fora ou arrastando a alça para baixo
 *     (dedo, caneta ou mouse).
 *
 * Tudo é editável ali mesmo: status, prioridade, referência, argumento,
 * citações com página, conexão com o tema e anotações. O texto é salvo
 * sozinho (menos de um segundo depois de parar de escrever).
 * O lápis abre os dados da leitura (título, autor, objetivo, tema…).
 *
 * Uso:
 *   const painel = criarPainel(elementoPainel, elementoFundo, ctx);
 *   painel.abrir(leitura) / painel.fechar() / painel.atual()
 *   editarDados(leitura ou null, ctx) → diálogo de criar/editar
 * ctx = { objetivos, porId, perfil, leituras, tarefas,
 *         semanaParaPlanejar(), aoMudar(leitura, oQue) }
 */
import { salvar, excluir, novoId } from '../db.js';
import { esc, avisar, confirmar, abrirDialogo, classeAlerta, ICONES } from '../ui.js';
import { diasAte, formatarData, textoContagem, lerData, paraTexto, hoje, MESES_CURTOS } from '../datas.js';
import { TIPOS_CURTOS, nomeCurto, grupoDe } from '../modelo.js';
import { materiasDoChecklist } from '../checklist.js';
import { semanaAtual, somarSemanas, semanasEntre } from '../planejador.js';
import {
  PRIORIDADES, MODELOS, statusDoModelo, camposDoModelo, modeloDoTipo, leituraEmBranco,
  normalizarLeitura, dividirPalavras, referenciaSugerida, novaTarefaLeitura, acertarTarefas, excluirTarefasDa,
} from '../leituras.js';

/** Mesma condição do CSS: tela deitada e larga = painel ao lado; senão, painel que sobe. */
const LADO_A_LADO = '(orientation: landscape) and (min-width: 900px)';
const ladoALado = () => window.matchMedia(LADO_A_LADO).matches;

/** Espera depois da última tecla antes de salvar o texto. */
const ESPERA_SALVAR = 700;

const opcoes = (obj, valor) => Object.entries(obj)
  .map(([v, r]) => `<option value="${v}" ${valor === v ? 'selected' : ''}>${esc(r)}</option>`).join('');

/** "esta semana", "a próxima semana", "a semana de 14–20 dez" */
export function paraSemana(sem) {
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

/** "nesta semana", "na próxima semana", "na semana de 14–20 dez" */
export function naSemana(sem) {
  const d = semanasEntre(semanaAtual(), sem);
  if (d === 0) return 'nesta semana';
  if (d === 1) return 'na próxima semana';
  return `n${paraSemana(sem).slice(1)}`;
}

/** Etiqueta do "ler até". */
export function etiquetaPrazo(l) {
  const dias = diasAte(l.prazo);
  if (dias === null || l.status === 'lida') return '';
  return `<span class="etiqueta ${dias < 0 ? 'perigo' : classeAlerta(dias)}" title="Ler até ${esc(formatarData(l.prazo))}">${dias < 0 ? 'prazo passou' : `até ${esc(formatarData(l.prazo).slice(0, 5))} · ${esc(textoContagem(dias))}`}</span>`;
}

/** Linha "Autor · ano" (ou matéria · assunto no resumo). */
export function subtitulo(l) {
  const partes = [l.autor, l.ano].filter(Boolean).join(' · ');
  const materia = l.modelo === 'resumo' ? [l.materia, l.assunto].filter(Boolean).join(' — ') : '';
  return [materia, partes].filter(Boolean).join(' · ');
}

/** O navegador já faz a caixa crescer sozinha? (CSS field-sizing) */
const CRESCE_SOZINHA = Boolean(window.CSS && CSS.supports && CSS.supports('field-sizing', 'content'));

/** Faz a caixa de texto crescer com o conteúdo (sem barra de rolagem interna). */
function ajustarAltura(t) {
  if (CRESCE_SOZINHA || !t || t.tagName !== 'TEXTAREA') return;
  t.style.height = 'auto';
  t.style.height = `${t.scrollHeight + 2}px`;
}

function linhaCitacao(c, campos) {
  return `
    <div class="lf-citacao" data-cit="${esc(c.id)}">
      <label class="lf-cit-texto"><span class="oculto-visual">${esc(campos.citacoes.nome)}: texto</span>
        <textarea rows="2" data-c="texto" spellcheck="true" lang="pt-BR" autocapitalize="sentences"
          placeholder="${esc(campos === camposDoModelo('resumo') ? 'Ex.: art. 37, caput — princípios da administração' : '“Trecho exato do texto…”')}">${esc(c.texto)}</textarea></label>
      <label class="lf-cit-pagina"><span>${campos === camposDoModelo('resumo') ? 'Pág./art.' : 'Página'}</span>
        <input type="text" data-c="pagina" value="${esc(c.pagina)}" inputmode="text" placeholder="${campos === camposDoModelo('resumo') ? 'p. 12' : 'p. 45'}"></label>
      <button type="button" class="botao icone fantasma" data-remover-cit="${esc(c.id)}" aria-label="Remover este item">${ICONES.lixeira}</button>
    </div>`;
}

/* ------------------------------------------------------------------------
 * O painel
 * ---------------------------------------------------------------------- */

export function criarPainel(painel, fundo, ctx) {
  let leitura = null;
  let timer = null;
  let pendente = false;
  let voltarFoco = null;

  const indicador = (texto) => {
    const el = painel.querySelector('.lf-salvo');
    if (el) el.textContent = texto;
  };

  function vazio() {
    painel.innerHTML = `
      <div class="lf-ficha-vazia">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 12h7M9 16h7"/></svg>
        <p><strong>Nenhuma leitura aberta</strong></p>
        <p class="mudo pequeno">Toque numa leitura para abrir o fichamento aqui, ao lado.
          Dá para escrever enquanto vê a semana.</p>
      </div>`;
  }

  function desenhar() {
    const l = leitura;
    const o = ctx.porId.get(l.objetivoId);
    const campos = camposDoModelo(l.modelo);
    const status = statusDoModelo(l.modelo);
    const sem = ctx.semanaParaPlanejar();
    const jaNaSemana = ctx.tarefas.some((t) => t.leituraId === l.id && t.semana === sem && !t.feito);
    const texto = (chave, linhas = 4) => `
      <section class="lf-campo">
        <div class="lf-campo-topo">
          <label for="lf-c-${chave}"><h3>${esc(campos[chave].nome)}</h3></label>
          ${chave === 'referencia' && (l.autor || l.titulo) ? `<button type="button" class="botao fantasma lf-mini" data-acao="montar-ref">Montar dos dados</button>` : ''}
        </div>
        <p class="mudo pequeno" id="lf-d-${chave}">${esc(chave === 'conexao' && l.modelo !== 'resumo' && ctx.perfil.tema
          ? `Seu tema: ${ctx.perfil.tema}` : campos[chave].dica)}</p>
        <textarea id="lf-c-${chave}" data-campo="${chave}" rows="${linhas}" aria-describedby="lf-d-${chave}"
          spellcheck="true" lang="pt-BR" autocapitalize="sentences">${esc(l.ficha[chave])}</textarea>
      </section>`;

    painel.innerHTML = `
      <div class="lf-ficha-topo">
        <div class="lf-alca" data-alca title="Arraste para baixo para fechar"><span></span></div>
        <div class="lf-ficha-cabeca">
          <div class="lf-ficha-titulos">
            <div class="etiquetas">
              <span class="etiqueta ${l.modelo === 'resumo' ? 'tipo-concurso' : 'acento'}">${esc(MODELOS[l.modelo])}</span>
              ${o ? `<span class="etiqueta tipo-${o.tipo}" title="${esc(nomeCurto(o))}">${esc(TIPOS_CURTOS[o.tipo])}</span>` : ''}
              ${etiquetaPrazo(l)}
            </div>
            <h2 id="lf-ficha-titulo" tabindex="-1">${esc(l.titulo || 'Leitura sem título')}</h2>
            ${subtitulo(l) ? `<p class="mudo pequeno">${esc(subtitulo(l))}</p>` : ''}
            ${o || l.tema ? `<p class="mudo pequeno lf-vinculo">${o ? esc(nomeCurto(o)) : ''}${o && l.tema ? ' · ' : ''}${l.tema ? `Tema: ${esc(l.tema)}` : ''}</p>` : ''}
          </div>
          <div class="lf-ficha-lado">
            <div class="lf-ficha-botoes">
              <button type="button" class="botao icone" data-acao="dados" aria-label="Editar os dados da leitura" title="Dados da leitura">${ICONES.lapis}</button>
              <button type="button" class="botao icone lf-fechar" data-acao="fechar" aria-label="Fechar o fichamento" title="Fechar">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
            </div>
            <p class="lf-salvo mudo pequeno" role="status" aria-live="polite"></p>
          </div>
        </div>
      </div>
      <div class="lf-ficha-corpo">
        <div class="lf-ficha-linha">
          <label class="campo"><span>Status</span>
            <select data-meta="status">${opcoes(status, l.status)}</select></label>
          <label class="campo"><span>Prioridade</span>
            <select data-meta="prioridade" class="lf-pri-${esc(l.prioridade)}">${opcoes(PRIORIDADES, l.prioridade)}</select></label>
          ${l.status === 'lida' ? '' : jaNaSemana
            ? `<span class="etiqueta ok lf-na-semana" title="Há uma tarefa desta leitura no Planejador em ${esc(paraSemana(sem))}">No Planejador: ${esc(paraSemana(sem))}</span>`
            : `<button type="button" class="botao" data-acao="planejar">${ICONES.mais} Planejar ${esc(naSemana(sem))}</button>`}
        </div>
        ${l.palavras.length ? `<div class="etiquetas lf-palavras">${l.palavras.map((p) => `<span class="etiqueta">#${esc(p)}</span>`).join('')}</div>` : ''}
        ${texto('referencia', 2)}
        ${texto('argumento', 5)}

        <section class="lf-campo">
          <div class="lf-campo-topo"><h3>${esc(campos.citacoes.nome)}</h3>
            ${l.ficha.citacoes.length ? `<span class="etiqueta">${l.ficha.citacoes.length}</span>` : ''}</div>
          <p class="mudo pequeno">${esc(campos.citacoes.dica)}</p>
          <div class="lf-citacoes" id="lf-citacoes">${l.ficha.citacoes.map((c) => linhaCitacao(c, campos)).join('')}</div>
          <button type="button" class="botao lf-nova-cit" data-acao="nova-cit">${ICONES.mais} ${l.modelo === 'resumo' ? 'Novo ponto' : 'Nova citação'}</button>
        </section>

        ${texto('conexao', 4)}
        ${texto('anotacoes', 5)}
        <p class="mudo pequeno lf-rodape-ficha">O texto é salvo sozinho enquanto você escreve.</p>
      </div>`;
    requestAnimationFrame(() => painel.querySelectorAll('textarea').forEach(ajustarAltura));
  }

  /** Lê o que está escrito no painel para dentro da leitura. */
  function coletar() {
    if (!leitura) return;
    painel.querySelectorAll('[data-campo]').forEach((t) => { leitura.ficha[t.dataset.campo] = t.value; });
    leitura.ficha.citacoes = [...painel.querySelectorAll('[data-cit]')].map((linha) => ({
      id: linha.dataset.cit,
      texto: linha.querySelector('[data-c="texto"]').value,
      pagina: linha.querySelector('[data-c="pagina"]').value.trim(),
    }));
  }

  async function salvarAgora() {
    clearTimeout(timer);
    if (!leitura || !pendente) return;
    pendente = false;
    coletar();
    // Citações totalmente vazias não são guardadas (mas continuam na tela até sair).
    const copia = { ...leitura, ficha: { ...leitura.ficha, citacoes: leitura.ficha.citacoes.filter((c) => c.texto.trim() || c.pagina) } };
    try {
      const salvo = await salvar('leituras', copia);
      leitura.atualizadoEm = salvo.atualizadoEm;
      leitura.criadoEm = salvo.criadoEm;
      const hora = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      indicador(`Salvo às ${hora}`);
      ctx.aoMudar(leitura, 'texto');
    } catch (e) {
      pendente = true;
      indicador('Não foi possível salvar.');
      avisar('Não foi possível salvar: ' + e.message, 5000);
    }
  }

  function agendar() {
    pendente = true;
    indicador('Salvando…');
    clearTimeout(timer);
    timer = setTimeout(salvarAgora, ESPERA_SALVAR);
  }

  /* Painel que sobe (tablet em pé e celular) -------------------------------- */

  function travarFundo(travar) {
    document.documentElement.classList.toggle('lf-travado', travar && !ladoALado());
  }

  function mostrar() {
    painel.classList.add('aberta');
    fundo.classList.add('aberta');
    painel.style.transform = '';
    travarFundo(true);
  }

  async function fechar({ devolverFoco = true } = {}) {
    await salvarAgora();
    leitura = null;
    painel.classList.remove('aberta');
    fundo.classList.remove('aberta');
    travarFundo(false);
    ctx.aoFechar?.();
    // Deitado, o painel continua visível: mostra o aviso de "nenhuma leitura aberta".
    setTimeout(() => { if (!leitura) vazio(); }, ladoALado() ? 0 : 250);
    if (devolverFoco && voltarFoco?.isConnected) voltarFoco.focus({ preventScroll: true });
  }

  async function abrir(l, { foco = true } = {}) {
    if (leitura && leitura.id !== l.id) await salvarAgora();
    voltarFoco = document.activeElement;
    leitura = normalizarLeitura(l);
    pendente = false;
    desenhar();
    mostrar();
    painel.querySelector('.lf-ficha-corpo').scrollTop = 0;
    if (foco) painel.querySelector('#lf-ficha-titulo')?.focus({ preventScroll: true });
  }

  /** Grava uma mudança de status/prioridade/dados e avisa a tela. */
  async function gravarMeta(oQue, aviso = '') {
    coletar();
    try {
      Object.assign(leitura, await salvar('leituras', leitura));
      pendente = false;
      const marcadas = await acertarTarefas(leitura);
      ctx.aoMudar(leitura, oQue);
      desenhar();
      const extra = marcadas ? ` ${marcadas === 1 ? 'A tarefa dela no Planejador foi marcada' : `${marcadas} tarefas dela no Planejador foram marcadas`} como feita${marcadas === 1 ? '' : 's'}.` : '';
      if (aviso || extra) avisar(`${aviso}${extra}`.trim(), extra ? 4000 : 2600);
    } catch (e) {
      avisar('Não foi possível salvar: ' + e.message, 5000);
    }
  }

  /* Eventos ------------------------------------------------------------------ */

  painel.addEventListener('input', (e) => {
    if (!leitura) return;
    if (e.target.matches('textarea')) ajustarAltura(e.target);
    if (e.target.closest('[data-campo], [data-cit]')) agendar();
  });

  painel.addEventListener('change', (e) => {
    const t = e.target;
    if (!leitura || !t.dataset.meta) return;
    leitura[t.dataset.meta] = t.value;
    if (t.dataset.meta === 'status') {
      leitura.lidaEm = t.value === 'lida' ? paraTexto(hoje()) : '';
      gravarMeta('status', `Status: ${statusDoModelo(leitura.modelo)[t.value]}.`);
    } else {
      gravarMeta('prioridade');
    }
  });

  painel.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b || !leitura) return;
    const acao = b.dataset.acao;
    if (acao === 'fechar') { fechar(); return; }
    if (acao === 'dados') {
      await salvarAgora();
      const r = await editarDados(leitura, ctx);
      if (r === 'excluida') { leitura = null; fechar({ devolverFoco: false }); return; }
      if (r) { leitura = normalizarLeitura(r); desenhar(); }
      return;
    }
    if (acao === 'montar-ref') {
      const campo = painel.querySelector('[data-campo="referencia"]');
      const sugestao = referenciaSugerida(leitura);
      if (campo.value.trim() && !(await confirmar({
        titulo: 'Trocar a referência?', texto: `A referência escrita será trocada por: ${sugestao}`, botao: 'Trocar',
      }))) return;
      campo.value = sugestao;
      ajustarAltura(campo);
      agendar();
      campo.focus();
      avisar('Referência montada a partir do autor, título e ano. Complete com editora, cidade e páginas.', 4500);
      return;
    }
    if (acao === 'nova-cit') {
      const lista = painel.querySelector('#lf-citacoes');
      lista.insertAdjacentHTML('beforeend', linhaCitacao({ id: novoId(), texto: '', pagina: '' }, camposDoModelo(leitura.modelo)));
      const t = lista.lastElementChild.querySelector('textarea');
      ajustarAltura(t);
      t.focus();
      t.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      return;
    }
    if (b.dataset.removerCit) {
      const linha = b.closest('[data-cit]');
      const temTexto = linha.querySelector('[data-c="texto"]').value.trim();
      if (temTexto && !(await confirmar({ titulo: 'Remover este item?', texto: temTexto.slice(0, 140), botao: 'Remover', perigo: true }))) return;
      linha.remove();
      agendar();
      return;
    }
    if (acao === 'planejar') {
      await salvarAgora();
      const sem = ctx.semanaParaPlanejar();
      const t = novaTarefaLeitura(leitura, sem);
      try {
        await salvar('tarefas', t);
        ctx.tarefas.push(t);
        if (leitura.status === 'aler') { leitura.status = 'lendo'; Object.assign(leitura, await salvar('leituras', leitura)); }
      } catch (erro) {
        avisar('Não foi possível salvar: ' + erro.message, 5000);
        return;
      }
      ctx.aoMudar(leitura, 'tarefa');
      desenhar();
      avisar(`Tarefa “${t.titulo}” (1h) criada no Planejador ${naSemana(sem)}.`, 3500);
    }
  });

  // Esc fecha o painel que sobe.
  painel.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !ladoALado() && leitura) { e.preventDefault(); fechar(); }
  });
  fundo.addEventListener('click', () => fechar());

  // Arrastar a alça para baixo fecha (dedo, caneta ou mouse).
  let inicioY = null;
  painel.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('[data-alca]') || ladoALado()) return;
    inicioY = e.clientY;
    e.target.closest('[data-alca]').setPointerCapture(e.pointerId);
    painel.classList.add('arrastando');
  });
  painel.addEventListener('pointermove', (e) => {
    if (inicioY === null) return;
    const dy = Math.max(0, e.clientY - inicioY);
    painel.style.transform = `translateY(${dy}px)`;
  });
  const soltar = (e) => {
    if (inicioY === null) return;
    const dy = e.clientY - inicioY;
    inicioY = null;
    painel.classList.remove('arrastando');
    if (dy > 90) fechar(); else painel.style.transform = '';
  };
  painel.addEventListener('pointerup', soltar);
  painel.addEventListener('pointercancel', soltar);

  // Girar o tablet: o painel troca de forma; destrava o fundo quando fica ao lado.
  const mq = window.matchMedia(LADO_A_LADO);
  const aoGirar = () => {
    travarFundo(Boolean(leitura));
    requestAnimationFrame(() => painel.querySelectorAll('textarea').forEach(ajustarAltura));
  };
  mq.addEventListener('change', aoGirar);
  // Painel mudou de largura (girar, redimensionar a janela): as caixas de texto se reajustam.
  if (!CRESCE_SOZINHA && window.ResizeObserver) {
    let largura = 0;
    new ResizeObserver(([e]) => {
      const w = Math.round(e.contentRect.width);
      if (w && w !== largura) { largura = w; painel.querySelectorAll('textarea').forEach(ajustarAltura); }
    }).observe(painel);
  }

  // Não perder texto ao trocar de tela, fechar a aba ou mandar o app para o fundo.
  const aoSair = () => { salvarAgora(); };
  window.addEventListener('pagehide', aoSair);
  document.addEventListener('visibilitychange', aoSair);
  // Qualquer mudança de endereço redesenha a tela inteira (ver main.js):
  // salva o que falta e solta os ouvintes deste painel.
  const aoNavegar = () => {
    salvarAgora();
    document.documentElement.classList.remove('lf-travado');
    window.removeEventListener('hashchange', aoNavegar);
    window.removeEventListener('pagehide', aoSair);
    document.removeEventListener('visibilitychange', aoSair);
    mq.removeEventListener('change', aoGirar);
  };
  window.addEventListener('hashchange', aoNavegar);

  vazio();
  return {
    abrir,
    fechar,
    salvarAgora,
    atual: () => leitura,
    /** Redesenha a leitura aberta (ex.: depois de mudar a semana escolhida). */
    redesenhar: () => { if (leitura) { coletar(); desenhar(); } },
  };
}

/* ------------------------------------------------------------------------
 * Dados da leitura (criar / editar)
 * ---------------------------------------------------------------------- */

/** Temas já usados nas leituras e o tema do perfil (sugestões do campo). */
function temasConhecidos(ctx) {
  const set = new Set([ctx.perfil.tema, ...ctx.leituras.map((l) => l.tema)].map((t) => String(t || '').trim()).filter(Boolean));
  return [...set].sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

/** Matérias de um concurso (do cadastro e do checklist) + as já usadas nas leituras dele. */
function materiasDe(ctx, objetivoId) {
  const o = ctx.porId.get(objetivoId);
  const set = new Set(o ? materiasDoChecklist(o).map((m) => m.nome) : []);
  ctx.leituras.filter((l) => l.objetivoId === objetivoId && l.materia).forEach((l) => set.add(l.materia));
  return [...set];
}

/**
 * Diálogo de criar/editar os dados da leitura. Devolve a leitura salva,
 * 'excluida' ou null (cancelado). Ao criar, padrao pode trazer
 * { objetivoId, materia, tema } já escolhidos pelos filtros.
 */
export function editarDados(l, ctx, padrao = {}) {
  return new Promise((resolver) => {
    const novo = !l;
    const base = l ? normalizarLeitura(l) : { ...leituraEmBranco(), ...padrao };
    if (novo && padrao.objetivoId && ctx.porId.get(padrao.objetivoId)) base.modelo = modeloDoTipo(ctx.porId.get(padrao.objetivoId).tipo);
    let resultado = null;
    let modeloTocado = !novo;

    const opcoesObjetivo = () => {
      const grupos = { mestrado: [], concurso: [], livre: [] };
      ctx.objetivos.forEach((o) => (grupos[o.tipo] || grupos.livre).push(o));
      const op = (o) => `<option value="${esc(o.id)}" ${o.id === base.objetivoId ? 'selected' : ''}>${esc(nomeCurto(o))}</option>`;
      return `<option value="" ${!ctx.porId.has(base.objetivoId) ? 'selected' : ''}>Nenhum (só o tema)</option>`
        + Object.entries(grupos).filter(([, lista]) => lista.length)
          .map(([tipo, lista]) => `<optgroup label="${esc(TIPOS_CURTOS[tipo])}">${lista.map(op).join('')}</optgroup>`).join('');
    };

    const d = abrirDialogo(`
      <form method="dialog" novalidate>
        <div class="dialogo-corpo">
          <h2>${novo ? 'Nova leitura' : 'Dados da leitura'}</h2>
          <div class="form-grade" style="margin-top:14px">
            <label class="campo largo"><span>Título *</span>
              <input type="text" name="titulo" value="${esc(base.titulo)}" required placeholder="Livro, artigo, capítulo, lei, aula…"></label>
            <label class="campo"><span>Autor(es)</span>
              <input type="text" name="autor" value="${esc(base.autor)}" placeholder="Nome Sobrenome; Outro Autor"></label>
            <label class="campo"><span>Ano</span>
              <input type="text" name="ano" value="${esc(base.ano)}" inputmode="numeric" maxlength="12"></label>
            <label class="campo"><span>Objetivo</span>
              <select name="objetivo">${opcoesObjetivo()}</select></label>
            <label class="campo"><span>Tema</span>
              <input type="text" name="tema" value="${esc(base.tema)}" list="lf-temas" placeholder="Ex.: o seu tema de pesquisa">
              <datalist id="lf-temas">${temasConhecidos(ctx).map((t) => `<option value="${esc(t)}"></option>`).join('')}</datalist></label>
            <fieldset class="pl-escolha largo lf-modelos">
              <legend>Modelo</legend>
              <div class="lf-modelos-opcoes">
                ${Object.entries(MODELOS).map(([v, nome]) => `
                  <label class="pl-opcao">
                    <input type="radio" name="modelo" value="${v}" ${base.modelo === v ? 'checked' : ''}>
                    <span class="pl-opcao-texto"><strong>${esc(nome)}</strong>
                      <span class="mudo pequeno">${v === 'resumo' ? 'Para concursos: matéria, assunto, resumo e pontos para memorizar.'
                        : 'Referência, argumento central, citações com página e conexão com o tema.'}</span></span>
                  </label>`).join('')}
              </div>
            </fieldset>
            <label class="campo lf-so-resumo"><span>Matéria</span>
              <input type="text" name="materia" value="${esc(base.materia)}" list="lf-materias" placeholder="Ex.: Direito Constitucional">
              <datalist id="lf-materias"></datalist></label>
            <label class="campo lf-so-resumo"><span>Assunto</span>
              <input type="text" name="assunto" value="${esc(base.assunto)}" placeholder="Ex.: Direitos fundamentais"></label>
            <label class="campo largo"><span>Palavras-chave</span>
              <input type="text" name="palavras" value="${esc(base.palavras.join(', '))}" placeholder="Separadas por vírgula">
              <small>Ajudam a achar a leitura depois na busca.</small></label>
            <label class="campo"><span>Prioridade</span>
              <select name="prioridade">${opcoes(PRIORIDADES, base.prioridade)}</select></label>
            <label class="campo"><span>Status</span>
              <select name="status">${opcoes(statusDoModelo(base.modelo), base.status)}</select></label>
            <label class="campo"><span>Ler até (opcional)</span>
              <input type="date" name="prazo" value="${esc(base.prazo)}">
              <small>Aparece nos prazos da semana.</small></label>
          </div>
        </div>
        <div class="dialogo-rodape">
          ${novo ? '' : `<button type="button" class="botao perigo" id="excluir">${ICONES.lixeira} Excluir</button>`}
          <div class="botoes">
            <button type="button" class="botao" id="cancelar">Cancelar</button>
            <button type="submit" class="botao primario">${novo ? 'Criar e abrir o fichamento' : 'Salvar'}</button>
          </div>
        </div>
      </form>`);
    const form = d.querySelector('form');

    const acertarModelo = () => {
      const modelo = form.elements.modelo.value || 'fichamento';
      d.querySelectorAll('.lf-so-resumo').forEach((c) => { c.hidden = modelo !== 'resumo'; });
      d.querySelector('#lf-materias').innerHTML = materiasDe(ctx, form.elements.objetivo.value).map((m) => `<option value="${esc(m)}"></option>`).join('');
      const st = form.elements.status;
      const valor = st.value;
      st.innerHTML = opcoes(statusDoModelo(modelo), valor);
    };
    acertarModelo();

    d.addEventListener('change', (e) => {
      if (e.target.name === 'modelo') modeloTocado = true;
      // Ao escolher um concurso numa leitura nova, o modelo passa a "resumo por matéria" (e vice-versa).
      if (e.target.name === 'objetivo' && !modeloTocado) {
        const o = ctx.porId.get(e.target.value);
        const m = o ? modeloDoTipo(o.tipo) : 'fichamento';
        form.querySelector(`[name="modelo"][value="${m}"]`).checked = true;
      }
      if (['modelo', 'objetivo'].includes(e.target.name)) acertarModelo();
    });
    d.querySelector('#cancelar').addEventListener('click', () => d.close());
    d.addEventListener('close', () => resolver(resultado));

    d.querySelector('#excluir')?.addEventListener('click', async () => {
      const ok = await confirmar({
        titulo: 'Excluir esta leitura?',
        texto: `"${base.titulo}" e o fichamento serão apagados, junto com as tarefas dela ainda não feitas no Planejador. Isso não pode ser desfeito.`,
        botao: 'Excluir', perigo: true,
      });
      if (!ok) return;
      try {
        await excluir('leituras', base.id);
        await excluirTarefasDa(base.id);
      } catch (erro) {
        avisar('Não foi possível excluir: ' + erro.message, 5000);
        return;
      }
      resultado = 'excluida';
      ctx.aoMudar({ ...base }, 'excluida');
      d.close();
      avisar('Leitura excluída.');
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = new FormData(form);
      const titulo = String(f.get('titulo') || '').trim();
      if (!titulo) { avisar('Escreva o título da leitura.'); form.elements.titulo.focus(); return; }
      const modelo = String(f.get('modelo') || 'fichamento');
      const status = String(f.get('status'));
      const atualizado = {
        ...base,
        titulo,
        autor: String(f.get('autor') || '').trim(),
        ano: String(f.get('ano') || '').trim(),
        objetivoId: String(f.get('objetivo') || ''),
        tema: String(f.get('tema') || '').trim(),
        modelo,
        materia: modelo === 'resumo' ? String(f.get('materia') || '').trim() : base.materia,
        assunto: modelo === 'resumo' ? String(f.get('assunto') || '').trim() : base.assunto,
        palavras: dividirPalavras(f.get('palavras')),
        prioridade: String(f.get('prioridade')),
        status,
        prazo: String(f.get('prazo') || ''),
        lidaEm: status === 'lida' ? (base.lidaEm || paraTexto(hoje())) : '',
      };
      try {
        resultado = await salvar('leituras', atualizado);
        const marcadas = novo ? 0 : await acertarTarefas(resultado);
        ctx.aoMudar(resultado, novo ? 'nova' : 'dados');
        avisar(novo ? 'Leitura criada.' : `Dados salvos.${marcadas ? ' Tarefa no Planejador marcada como feita.' : ''}`);
      } catch (erro) {
        avisar('Não foi possível salvar: ' + erro.message, 5000);
        return;
      }
      d.close();
    });
  });
}
