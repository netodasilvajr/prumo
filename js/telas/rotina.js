/*
 * telas/rotina.js — Rotina semanal (etapa G).
 *
 *   #/rotina  → a semana (sete dias), o dia escolhido e o histórico de constância
 *
 * No dia escolhido: as metas pequenas do dia (do modelo da semana, mais as
 * que você acrescentar só para aquele dia), "o que fiz" (salvo sozinho) e o
 * que também contou: tarefas do Planejador marcadas, sessões de idioma e
 * leituras terminadas naquele dia.
 *
 * Tom: só soma. Não há sequência a perder; dia livre fica em cinza neutro.
 * As regras ficam em ../rotina.js.
 */
import { listar, salvar, lerConfig, gravarConfig, novoId } from '../db.js';
import { esc, avisar, abrirDialogo, ICONES } from '../ui.js';
import { lerData, paraTexto, hoje, MESES_CURTOS } from '../datas.js';
import { semanaAtual, semanaDe, somarSemanas, semanasEntre, domingoDe, formatarMinutos } from '../planejador.js';
import { normalizarIdioma } from '../idiomas.js';
import { normalizar } from '../modelo.js';
import { normalizarQuestao, atividadePorDia, filaDoDia, mostrarBanco } from '../questoes.js';
import {
  DIAS_SEMANA, DIAS_SEMANA_CURTOS, SUGESTAO, normalizarConfig, normalizarRegistro, registroEmBranco, indiceDia,
  atividadesDoDia, resumoSemana, historico, fraseSemana, fraseHistorico, totaisHistorico, diasRestantes,
} from '../rotina.js';

/** Quantas semanas o histórico mostra. */
const SEMANAS_HISTORICO = 12;

// Escolhas da tela, guardadas enquanto o app está aberto.
const estado = { semana: null, dia: null };

let raiz = null;
let config = normalizarConfig(null);
let fontes = { registros: new Map(), tarefas: [], idiomas: [], leituras: [], questoesPorDia: new Map() };
let filaHoje = -1; // revisões do banco de questões para hoje (-1 = banco não usado)

const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const cssValor = (v) => (window.CSS && CSS.escape ? CSS.escape(v) : String(v).replace(/["\\]/g, '\\$&'));

export async function desenhar(el) {
  raiz = el;
  config = normalizarConfig(await lerConfig('rotina'));
  const registros = (await listar('rotina')).map(normalizarRegistro);
  fontes = {
    registros: new Map(registros.map((r) => [r.id, r])),
    tarefas: await listar('tarefas'),
    idiomas: (await listar('idiomas')).map(normalizarIdioma),
    leituras: await listar('leituras'),
  };
  // Banco de questões: o que foi feito em cada dia e a fila de revisão de hoje.
  const questoes = (await listar('questoes')).map(normalizarQuestao);
  const objetivos = (await listar('objetivos')).map(normalizar);
  fontes.questoesPorDia = atividadePorDia(questoes, await listar('simulados'), objetivos);
  filaHoje = mostrarBanco(objetivos, questoes.length) ? filaDoDia(questoes, objetivos).total : -1;
  const textoHoje = paraTexto(hoje());
  // Ao voltar para a tela num dia novo, abre em hoje.
  if (!estado.dia || estado.diaAberto !== textoHoje) { estado.dia = textoHoje; estado.diaAberto = textoHoje; }
  estado.semana = semanaDe(estado.dia);
  desenharTela();
}

const temModelo = () => config.porDia.some((l) => l.length);

/* ------------------------------------------------------------------------
 * Tela
 * ---------------------------------------------------------------------- */

function desenharTela(foco = '') {
  const vazio = !temModelo() && !fontes.registros.size;
  raiz.innerHTML = `
    <div id="ro-tela">
      <header class="cabecalho">
        <div>
          <h1>Rotina</h1>
          <p class="mudo">Metas pequenas por dia e o que você fez. Dia livre não quebra nada.</p>
        </div>
        <button type="button" class="botao" data-acao="modelo" data-foco="modelo">${ICONES.lapis} Metas da semana</button>
      </header>
      ${vazio ? comecar() : ''}
      <div class="ro-layout">
        <div class="ro-coluna">
          <section class="cartao ro-semana" aria-label="Semana">${conteudoSemana()}</section>
          <section class="cartao ro-dia" id="ro-dia" aria-label="Dia escolhido">${conteudoDia()}</section>
        </div>
        <aside class="cartao ro-historico" aria-labelledby="ro-h-hist">${conteudoHistorico()}</aside>
      </div>
    </div>`;
  ligarEventos(raiz.querySelector('#ro-tela'));
  if (foco) raiz.querySelector(`[data-foco="${cssValor(foco)}"]`)?.focus({ preventScroll: true });
}

function comecar() {
  return `
    <section class="cartao pl-comecar ro-comecar">
      <h2>Como funciona</h2>
      <ol class="pl-passos">
        <li><strong>Escolha metas pequenas</strong> para cada dia da semana — tão pequenas que dê para cumprir num dia cansado.</li>
        <li>No fim do dia, <strong>marque o que fez</strong> e escreva uma linha sobre o estudo. Tarefas do Planejador,
          sessões de idioma e leituras terminadas contam sozinhas.</li>
        <li>O histórico mostra os <strong>dias com estudo</strong> de cada semana. Não há sequência a perder:
          um dia livre não apaga nada do que você já fez.</li>
      </ol>
      <div class="botoes">
        <button type="button" class="botao primario" data-acao="sugestao">Usar metas sugeridas</button>
        <button type="button" class="botao" data-acao="modelo">Escrever as minhas</button>
      </div>
    </section>`;
}

function rotuloSemana(sem) {
  const ini = lerData(sem);
  const fim = lerData(domingoDe(sem));
  if (ini.getMonth() === fim.getMonth()) return `${ini.getDate()}–${fim.getDate()} ${MESES_CURTOS[fim.getMonth()]}`;
  return `${ini.getDate()} ${MESES_CURTOS[ini.getMonth()]} – ${fim.getDate()} ${MESES_CURTOS[fim.getMonth()]}`;
}

function tituloSemana(sem) {
  const d = semanasEntre(semanaAtual(), sem);
  if (d === 0) return 'Esta semana';
  if (d === -1) return 'Semana passada';
  if (d === 1) return 'Próxima semana';
  return `Semana de ${rotuloSemana(sem)}`;
}

function conteudoSemana() {
  const sem = estado.semana;
  const atual = semanaAtual();
  const textoHoje = paraTexto(hoje());
  const r = resumoSemana(sem, fontes);
  const meta = config.diasMeta;
  const frase = sem > atual ? 'Semana que vem: as metas de cada dia já estão aqui.' : fraseSemana(r.diasComEstudo, meta, diasRestantes(sem));
  return `
    <div class="pl-semana-topo">
      <div>
        <h2>${esc(tituloSemana(sem))}</h2>
        <p class="mudo pequeno">${esc(rotuloSemana(sem))}</p>
      </div>
      <div class="botoes">
        <button type="button" class="botao icone" data-semana-delta="-1" data-foco="semana|-1" aria-label="Semana anterior">${ICONES.anterior}</button>
        <button type="button" class="botao" data-ir-hoje ${sem === atual ? 'aria-pressed="true"' : ''}>Hoje</button>
        <button type="button" class="botao icone" data-semana-delta="1" data-foco="semana|1" aria-label="Próxima semana">${ICONES.proximo}</button>
      </div>
    </div>
    <div class="ro-dias" role="group" aria-label="Dias da semana">
      ${r.dias.map((a, k) => {
        const futuro = a.data > textoHoje;
        const metas = a.registro ? a.registro.metas.length : config.porDia[k].length;
        const conta = a.registro && a.metasTotal ? `${a.metasFeitas}/${a.metasTotal}` : futuro && metas ? plural(metas, 'meta', 'metas') : '';
        const estado_ = a.estudou ? 'estudou' : futuro ? 'futuro' : 'livre';
        return `
          <button type="button" class="ro-dia-botao ${estado_} ${a.data === textoHoje ? 'hoje' : ''}" data-dia="${a.data}" data-foco="dia|${a.data}"
            ${a.data === estado.dia ? 'aria-current="true"' : ''}
            aria-label="${esc(DIAS_SEMANA[k])}, ${lerData(a.data).getDate()}${a.estudou ? ', com estudo' : ''}${conta ? `, ${conta}` : ''}">
            <span class="ro-dia-nome">${esc(DIAS_SEMANA_CURTOS[k])}</span>
            <span class="ro-dia-num">${lerData(a.data).getDate()}</span>
            <span class="ro-marca" aria-hidden="true"></span>
            <span class="ro-dia-conta">${esc(conta)}</span>
          </button>`;
      }).join('')}
    </div>
    <div class="ro-frase">
      <p><strong>${esc(frase)}</strong></p>
      <p class="mudo pequeno">${plural(r.diasComEstudo, 'dia com estudo', 'dias com estudo')}${meta ? ` · sua meta: ${plural(meta, 'dia', 'dias')} por semana` : ''}${r.minutos ? ` · ${esc(formatarMinutos(r.minutos))} anotados` : ''}</p>
    </div>`;
}

function nomeDoDia(data) {
  const d = lerData(data);
  const textoHoje = paraTexto(hoje());
  const ontem = paraTexto(new Date(hoje().getTime() - 86400000));
  const base = `${DIAS_SEMANA[indiceDia(data)].toLowerCase()}, ${d.getDate()} de ${MESES_CURTOS[d.getMonth()]}`;
  if (data === textoHoje) return `Hoje · ${base}`;
  if (data === ontem) return `Ontem · ${base}`;
  return base.charAt(0).toUpperCase() + base.slice(1);
}

function conteudoDia() {
  const data = estado.dia;
  const textoHoje = paraTexto(hoje());
  const futuro = data > textoHoje;
  const a = atividadesDoDia(data, fontes);
  const r = a.registro || registroEmBranco(data, config);
  const contou = [
    ...a.tarefas.map((t) => `<li>${esc(t.titulo)} <span class="mudo">· Planejador</span></li>`),
    ...a.sessoes.map((s) => `<li>${esc(formatarMinutos(s.minutos))} de ${esc(s.idioma)} <span class="mudo">· Idiomas</span></li>`),
    ...a.leituras.map((l) => `<li>Terminou: ${esc(l.titulo)} <span class="mudo">· Leituras</span></li>`),
    ...(a.questoes?.revisadas || a.questoes?.anotacoes ? [`<li>${plural(a.questoes.revisadas + a.questoes.anotacoes, 'revisão', 'revisões')} da fila <span class="mudo">· Questões</span></li>`] : []),
    ...(a.questoes?.simulados || []).map((t) => `<li>Simulado: ${esc(t)} <span class="mudo">· Questões</span></li>`),
  ];
  const fila = data === textoHoje && filaHoje >= 0 ? `
    <div class="ro-fila ${filaHoje ? '' : 'em-dia'}">
      <p><strong>${filaHoje ? `${plural(filaHoje, 'questão', 'questões')} na fila de revisão de hoje` : 'Fila de revisão de questões em dia'}</strong></p>
      ${filaHoje ? '<a class="botao" href="#/questoes/revisao">Revisar agora</a>' : ''}
    </div>` : '';
  return `
    <div class="ck-secao-topo">
      <h2>${esc(nomeDoDia(data))}</h2>
      ${a.estudou ? '<span class="etiqueta ok">dia com estudo</span>' : ''}
    </div>
    ${fila}
    <h3 class="ro-sub">${futuro ? 'Metas planejadas' : 'Metas do dia'}</h3>
    ${r.metas.length ? `
      <ul class="ck-itens ro-metas">
        ${r.metas.map((m) => `
          <li class="ck-item ${m.feito ? 'feito' : ''}">
            <span class="ck-marca"><input type="checkbox" id="ro-m-${esc(m.id)}" data-meta="${esc(m.id)}" data-foco="meta|${esc(m.id)}"
              ${m.feito ? 'checked' : ''} ${futuro ? 'disabled' : ''}></span>
            <div class="ck-texto"><label class="ck-titulo" for="ro-m-${esc(m.id)}">${esc(m.texto)}</label></div>
            <button type="button" class="botao icone fantasma" data-tirar-meta="${esc(m.id)}" aria-label="Tirar a meta ${esc(m.texto)} deste dia">${ICONES.lixeira}</button>
          </li>`).join('')}
      </ul>`
      : `<p class="mudo pequeno ro-nada">Nenhuma meta para este dia${temModelo() ? '' : '. Escolha as da semana em “Metas da semana”'}.</p>`}
    <form class="ck-novo ro-nova-meta" novalidate>
      <input type="text" name="texto" placeholder="Meta só para este dia…" aria-label="Nova meta só para este dia" data-foco="nova-meta">
      <button type="submit" class="botao icone" aria-label="Acrescentar meta">${ICONES.mais}</button>
    </form>
    ${futuro ? '' : `
      <label class="campo ro-fiz"><span>O que fiz</span>
        <textarea name="fiz" rows="3" data-fiz placeholder="Uma linha basta: o que estudou, o que entendeu, o que ficou para depois.">${esc(r.fiz)}</textarea></label>
      <div class="ro-linha">
        <label class="campo ro-minutos"><span>Outros estudos (minutos)</span>
          <input type="number" name="minutos" min="0" max="1440" step="5" inputmode="numeric" value="${esc(r.minutos)}" data-minutos-dia></label>
        <p class="mudo pequeno ro-dica">As sessões de idioma já contam sozinhas. Tudo é salvo na hora.</p>
        <span class="lf-salvo mudo" id="ro-salvo" aria-live="polite"></span>
      </div>`}
    ${contou.length ? `
      <div class="ro-contou">
        <h3 class="ro-sub">Também contou neste dia</h3>
        <ul>${contou.join('')}</ul>
      </div>` : ''}`;
}

function conteudoHistorico() {
  const semanas = historico(fontes, SEMANAS_HISTORICO);
  const tot = totaisHistorico(semanas);
  const textoHoje = paraTexto(hoje());
  return `
    <div class="pl-semanas-topo"><h2 id="ro-h-hist">Constância</h2><span class="mudo pequeno">últimas ${SEMANAS_HISTORICO} semanas</span></div>
    <div class="ro-totais">
      <div><strong>${tot.dias}</strong><span class="mudo pequeno">${tot.dias === 1 ? 'dia com estudo' : 'dias com estudo'}</span></div>
      <div><strong>${tot.comEstudo}</strong><span class="mudo pequeno">${tot.comEstudo === 1 ? 'semana com estudo' : 'semanas com estudo'}</span></div>
      <div><strong>${tot.minutos ? esc(formatarMinutos(tot.minutos)) : '—'}</strong><span class="mudo pequeno">anotados</span></div>
    </div>
    ${tot.melhor && tot.melhor.diasComEstudo ? `<p class="pequeno ro-melhor">Sua melhor semana: <strong>${plural(tot.melhor.diasComEstudo, 'dia', 'dias')}</strong> (${esc(rotuloSemana(tot.melhor.semana))}).</p>` : ''}
    <div class="ro-hist-lista">
      ${semanas.map((s) => `
        <button type="button" class="ro-hist-linha" data-ir-semana="${s.semana}" ${s.semana === estado.semana ? 'aria-current="true"' : ''}
          aria-label="${esc(tituloSemana(s.semana))}: ${esc(fraseHistorico(s.diasComEstudo))}">
          <span class="ro-hist-nome">${esc(s.semana === semanaAtual() ? 'Esta semana' : rotuloSemana(s.semana))}</span>
          <span class="ro-quadros" aria-hidden="true">
            ${s.dias.map((a) => `<i class="${a.estudou ? 'estudou' : a.data > textoHoje ? 'futuro' : ''}"></i>`).join('')}
          </span>
          <span class="ro-hist-conta mudo pequeno">${esc(fraseHistorico(s.diasComEstudo))}</span>
        </button>`).join('')}
    </div>
    <p class="mudo pequeno pl-dica">Quadrado cheio = dia com estudo. Toque numa semana para vê-la.</p>`;
}

/* ------------------------------------------------------------------------
 * Ações
 * ---------------------------------------------------------------------- */

let esperaTexto = null;

function ligarEventos(area) {
  area.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.acao === 'modelo') { editarModelo(); return; }
    if (b.dataset.acao === 'sugestao') { usarSugestao(); return; }
    if (b.dataset.dia) { escolherDia(b.dataset.dia, `dia|${b.dataset.dia}`); return; }
    if (b.dataset.semanaDelta) {
      const sem = somarSemanas(estado.semana, Number(b.dataset.semanaDelta));
      // Mantém o mesmo dia da semana ao trocar de semana.
      const k = indiceDia(estado.dia);
      escolherDia(paraTexto(new Date(lerData(sem).getTime() + k * 86400000 + 3600000)), `semana|${b.dataset.semanaDelta}`);
      return;
    }
    if (b.dataset.irHoje !== undefined) { escolherDia(paraTexto(hoje())); return; }
    if (b.dataset.irSemana) {
      const sem = b.dataset.irSemana;
      const textoHoje = paraTexto(hoje());
      escolherDia(sem === semanaAtual() ? textoHoje : domingoDe(sem));
      if (window.matchMedia('(max-width: 1099px)').matches) raiz.querySelector('.ro-semana')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    if (b.dataset.tirarMeta) tirarMeta(b.dataset.tirarMeta);
  });

  area.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.meta) { marcarMeta(t.dataset.meta, t.checked); return; }
    if (t.dataset.minutosDia !== undefined) {
      const v = t.value === '' ? '' : Math.max(0, Math.round(Number(t.value) || 0));
      mudarRegistro((r) => { r.minutos = v; }, { redesenhar: true, foco: '' });
    }
  });

  area.addEventListener('input', (e) => {
    if (e.target.dataset.fiz === undefined) return;
    const valor = e.target.value;
    const salvo = raiz.querySelector('#ro-salvo');
    if (salvo) salvo.textContent = 'salvando…';
    clearTimeout(esperaTexto);
    esperaTexto = setTimeout(() => mudarRegistro((r) => { r.fiz = valor; }, { redesenhar: false }), 600);
  });
  // Ao sair do campo, atualiza a semana (o dia pode ter virado "dia com estudo").
  area.addEventListener('focusout', (e) => {
    if (e.target.dataset.fiz === undefined) return;
    clearTimeout(esperaTexto);
    const valor = e.target.value;
    mudarRegistro((r) => { r.fiz = valor; }, { redesenhar: 'parcial' });
  });

  area.addEventListener('submit', (e) => {
    e.preventDefault();
    if (e.target.matches('.ro-nova-meta')) novaMeta(e.target);
  });
}

function escolherDia(data, foco = '') {
  estado.dia = data;
  estado.semana = semanaDe(data);
  desenharTela(foco);
}

/**
 * Altera o registro do dia escolhido (criando-o a partir do modelo, se ainda
 * não existir) e grava.
 *   redesenhar: true (tela toda) | 'parcial' (só a semana e o histórico) | false
 */
async function mudarRegistro(mudar, { redesenhar = true, foco = '' } = {}) {
  const data = estado.dia;
  const r = normalizarRegistro(fontes.registros.get(data) || registroEmBranco(data, config));
  const antes = JSON.stringify([r.metas, r.fiz, r.minutos]);
  mudar(r);
  if (JSON.stringify([r.metas, r.fiz, r.minutos]) === antes) {
    const salvo = raiz.querySelector('#ro-salvo');
    if (salvo && salvo.textContent) salvo.textContent = 'salvo';
    return;
  }
  try {
    const gravado = await salvar('rotina', r);
    fontes.registros.set(data, normalizarRegistro(gravado));
  } catch (e) {
    avisar('Não foi possível salvar: ' + e.message, 5000);
    return;
  }
  if (redesenhar === true) { desenharTela(foco); return; }
  const salvo = raiz.querySelector('#ro-salvo');
  if (salvo) salvo.textContent = 'salvo';
  if (redesenhar === 'parcial') {
    raiz.querySelector('.ro-semana').innerHTML = conteudoSemana();
    raiz.querySelector('.ro-historico').innerHTML = conteudoHistorico();
    const topo = raiz.querySelector('#ro-dia .ck-secao-topo');
    if (topo) topo.outerHTML = conteudoDia().match(/<div class="ck-secao-topo">[\s\S]*?<\/div>/)[0];
  }
}

function marcarMeta(id, feito) {
  mudarRegistro((r) => {
    const m = r.metas.find((x) => x.id === id);
    if (m) m.feito = feito;
  }, { foco: `meta|${id}` });
  if (feito) avisar('Feito. Cada passo conta.');
}

function tirarMeta(id) {
  mudarRegistro((r) => { r.metas = r.metas.filter((x) => x.id !== id); }, { foco: 'nova-meta' });
}

function novaMeta(form) {
  const texto = form.elements.texto.value.trim();
  if (!texto) { avisar('Escreva a meta antes de acrescentar.'); form.elements.texto.focus(); return; }
  mudarRegistro((r) => { r.metas = [...r.metas, { id: novoId(), texto, feito: false }]; }, { foco: 'nova-meta' });
}

async function usarSugestao() {
  config.porDia = SUGESTAO.map((l) => [...l]);
  await gravarConfig('rotina', config);
  desenharTela();
  avisar('Metas sugeridas aplicadas. Mude quando quiser em “Metas da semana”.', 3600);
}

function editarModelo() {
  const d = abrirDialogo(`
    <form method="dialog" novalidate>
      <div class="dialogo-corpo">
        <h2>Metas da semana</h2>
        <p class="mudo pequeno" style="margin:6px 0 12px">Uma meta por linha. Prefira metas pequenas, que caibam num dia cansado
          (“25 minutos de estudo”, “ler 5 páginas”). Os dias já registrados não mudam; vale dos próximos em diante.</p>
        <div class="ro-modelo">
          ${DIAS_SEMANA.map((nome, k) => `
            <label class="campo"><span>${esc(nome)}</span>
              <textarea name="dia${k}" rows="2" placeholder="Dia livre">${esc(config.porDia[k].join('\n'))}</textarea></label>`).join('')}
        </div>
        <label class="campo ro-dias-meta"><span>Quantos dias de estudo você gostaria por semana?</span>
          <select name="diasMeta">
            <option value="0" ${config.diasMeta === 0 ? 'selected' : ''}>Sem meta de dias</option>
            ${[1, 2, 3, 4, 5, 6, 7].map((n) => `<option value="${n}" ${config.diasMeta === n ? 'selected' : ''}>${plural(n, 'dia', 'dias')}</option>`).join('')}
          </select>
          <small>Qualquer dia vale: não precisa ser em sequência.</small></label>
      </div>
      <div class="dialogo-rodape">
        <button type="button" class="botao" id="sugestao">Usar as sugeridas</button>
        <div class="botoes">
          <button type="button" class="botao" id="cancelar">Cancelar</button>
          <button type="submit" class="botao primario">Salvar</button>
        </div>
      </div>
    </form>`);
  const form = d.querySelector('form');
  d.querySelector('#cancelar').addEventListener('click', () => d.close());
  d.querySelector('#sugestao').addEventListener('click', () => {
    SUGESTAO.forEach((l, k) => { form.elements[`dia${k}`].value = l.join('\n'); });
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(form);
    config = normalizarConfig({
      porDia: DIAS_SEMANA.map((_, k) => String(f.get(`dia${k}`) || '').split('\n').map((s) => s.trim()).filter(Boolean)),
      diasMeta: Number(f.get('diasMeta')),
    });
    await gravarConfig('rotina', config);
    // Hoje (e dias futuros) ainda sem nada marcado acompanham o modelo novo.
    const textoHoje = paraTexto(hoje());
    for (const [data, r] of fontes.registros) {
      if (data >= textoHoje && !r.metas.some((m) => m.feito) && !r.fiz && !r.minutos) {
        const novo = { ...r, metas: registroEmBranco(data, config).metas };
        fontes.registros.set(data, normalizarRegistro(await salvar('rotina', novo)));
      }
    }
    d.close();
    desenharTela('modelo');
    avisar('Metas da semana salvas.');
  });
}
