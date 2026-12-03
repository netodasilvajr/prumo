/*
 * lembretes.js — notificações do navegador (etapa G).
 *
 * Três tipos, cada um com horário próprio e podendo ser desligado:
 *   prazos   — inscrições, provas (também as de idioma), itens do checklist
 *              e "ler até", avisados com antecedência (ex.: 7, 3, 1 dia e no dia)
 *   tarefas  — o dia de estudo: metas da Rotina de hoje, tarefas da semana em
 *              aberto no Planejador e questões de concurso para revisar
 *   contatos — próximas ações dos contatos com orientadores que chegaram
 *
 * Como funciona: enquanto o app estiver aberto (pode ficar minimizado ou
 * instalado como aplicativo), ele confere a cada minuto. Passado o horário
 * de um tipo, mostra UMA notificação com o resumo daquele tipo. Se o app só
 * for aberto depois do horário, o aviso do dia aparece assim que abrir.
 * Cada aviso é mostrado uma vez só (marcado em config → 'lembretes-enviados').
 * Com o app fechado não há aviso: não existe servidor na internet mandando nada.
 *
 * Onde ficam as escolhas: config → 'lembretes' =
 *   { ligado, tipos: { prazos: { ligado, hora, antecedencia }, tarefas: { ligado, hora }, contatos: { ligado, hora } } }
 */
import { listar, obter, lerConfig, gravarConfig } from './db.js';
import { paraTexto, hoje, diasAte, formatarData } from './datas.js';
import { normalizar, nomeCurto, datasDosObjetivos, revisoesPendentes } from './modelo.js';
import { semanaAtual } from './planejador.js';
import { normalizarContato, acaoPendente } from './pesquisa.js';
import { normalizarIdioma, nomeProva } from './idiomas.js';
import { normalizarConfig as configRotina, normalizarRegistro, registroEmBranco } from './rotina.js';
import { normalizarQuestao, filaDoDia } from './questoes.js';

export const TIPOS_LEMBRETE = {
  prazos: { nome: 'Prazos', dica: 'Inscrições, provas (também as de idioma), itens do checklist com data e “ler até”.' },
  tarefas: { nome: 'Tarefas do dia', dica: 'Metas da Rotina de hoje, tarefas da semana no Planejador e questões para revisar.' },
  contatos: { nome: 'Acompanhamento de contatos', dica: 'Próximas ações com orientadores que chegaram (ex.: cobrar uma resposta).' },
};
export const ANTECEDENCIAS = { 3: '3 dias antes', 7: '1 semana antes', 14: '2 semanas antes', 30: '1 mês antes' };

export const CONFIG_PADRAO = {
  ligado: false,
  tipos: {
    prazos: { ligado: true, hora: '08:00', antecedencia: 7 },
    tarefas: { ligado: true, hora: '09:00' },
    contatos: { ligado: true, hora: '10:00' },
  },
};

const horaValida = (h) => /^\d{2}:\d{2}$/.test(h || '');
const valida = (t) => /^\d{4}-\d{2}-\d{2}$/.test(t || '');

export function normalizarConfig(c) {
  const r = { ligado: Boolean(c?.ligado), tipos: {} };
  for (const [tipo, padrao] of Object.entries(CONFIG_PADRAO.tipos)) {
    const v = { ...padrao, ...(c?.tipos?.[tipo] || {}) };
    if (!horaValida(v.hora)) v.hora = padrao.hora;
    v.ligado = v.ligado !== false;
    if ('antecedencia' in padrao) v.antecedencia = ANTECEDENCIAS[v.antecedencia] ? Number(v.antecedencia) : padrao.antecedencia;
    r.tipos[tipo] = v;
  }
  return r;
}

export async function lerConfigLembretes() {
  return normalizarConfig(await lerConfig('lembretes'));
}

/* ------------------------------------------------------------------------
 * Permissão
 * ---------------------------------------------------------------------- */

export const suportado = () => typeof window !== 'undefined' && 'Notification' in window;
/** 'granted' | 'denied' | 'default' | 'indisponivel' */
export const permissao = () => (suportado() ? Notification.permission : 'indisponivel');

export async function pedirPermissao() {
  if (!suportado()) return 'indisponivel';
  try { return await Notification.requestPermission(); } catch { return Notification.permission; }
}

/* ------------------------------------------------------------------------
 * O que avisar (funções sem efeito: só montam o texto)
 * ---------------------------------------------------------------------- */

/** Lê do banco o que os lembretes precisam. */
export async function carregarDados() {
  const textoHoje = paraTexto(hoje());
  const registro = await obter('rotina', textoHoje);
  return {
    objetivos: (await listar('objetivos')).map(normalizar),
    idiomas: (await listar('idiomas')).map(normalizarIdioma),
    leituras: await listar('leituras'),
    contatos: (await listar('contatos')).map(normalizarContato),
    tarefas: await listar('tarefas'),
    questoes: (await listar('questoes')).map(normalizarQuestao),
    rotinaHoje: registro ? normalizarRegistro(registro) : registroEmBranco(textoHoje, configRotina(await lerConfig('rotina'))),
  };
}

const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const quando = (dias) => (dias === 0 ? 'Hoje' : dias === 1 ? 'Amanhã' : `Em ${dias} dias`);

/** Junta linhas num corpo curto: no máximo 4 linhas + "e mais N". */
function corpo(linhas) {
  const max = 4;
  return linhas.length <= max ? linhas.join('\n') : `${linhas.slice(0, max).join('\n')}\ne mais ${linhas.length - max}`;
}

/** Dias antes do prazo em que se avisa: a antecedência escolhida, 7, 3, 1 e o próprio dia. */
export function marcosDeAviso(antecedencia) {
  return new Set([antecedencia, 7, 3, 1, 0].filter((d) => d <= antecedencia));
}

/** Todos os prazos futuros, com a tela que abre ao tocar. */
export function listaDePrazos(d) {
  const itens = [];
  for (const x of datasDosObjetivos(d.objetivos)) {
    if (x.revisao) continue; // revisões entram em "tarefas do dia"
    itens.push({ data: x.data, titulo: `${x.titulo} — ${nomeCurto(x.objetivo)}`, rota: '#/calendario' });
  }
  for (const i of d.idiomas) {
    for (const p of i.provas || []) {
      if (valida(p.data)) itens.push({ data: p.data, titulo: `Prova: ${nomeProva(i, p)}`, rota: `#/idiomas/${encodeURIComponent(i.id)}` });
      if (valida(p.inscricaoAte) && !p.notaObtida) itens.push({ data: p.inscricaoAte, titulo: `Inscrição: ${nomeProva(i, p)}`, rota: `#/idiomas/${encodeURIComponent(i.id)}` });
    }
  }
  for (const l of d.leituras) {
    if (valida(l.prazo) && l.status !== 'lida') itens.push({ data: l.prazo, titulo: `Ler até: ${l.titulo || 'leitura'}`, rota: `#/leituras/lista/${encodeURIComponent(l.id)}` });
  }
  return itens.sort((a, b) => a.data.localeCompare(b.data));
}

/**
 * Monta o aviso de um tipo para hoje. Devolve null se não houver nada, ou
 * { tipo, titulo, corpo, rota, chaves } — chaves: o que marcar como avisado.
 *   enviados — { chave: data } (o que já foi avisado; {} para ver tudo)
 */
export function montarAviso(tipo, d, config, enviados = {}) {
  const textoHoje = paraTexto(hoje());
  const novo = (chave) => !enviados[chave];

  if (tipo === 'prazos') {
    const marcos = marcosDeAviso(config.tipos.prazos.antecedencia);
    const itens = listaDePrazos(d)
      .map((x) => ({ ...x, dias: diasAte(x.data) }))
      .filter((x) => x.dias >= 0 && marcos.has(x.dias))
      .map((x) => ({ ...x, chave: `prazo|${x.data}|${x.titulo}|${x.dias}` }))
      .filter((x) => novo(x.chave));
    if (!itens.length) return null;
    return {
      tipo,
      titulo: itens.length === 1 ? `${quando(itens[0].dias)}: ${itens[0].titulo}` : `${plural(itens.length, 'prazo chegando', 'prazos chegando')}`,
      corpo: itens.length === 1 ? `${formatarData(itens[0].data)} — toque para ver.` : corpo(itens.map((x) => `${quando(x.dias)}: ${x.titulo}`)),
      rota: itens.length === 1 ? itens[0].rota : '#/calendario',
      chaves: itens.map((x) => x.chave),
    };
  }

  if (tipo === 'tarefas') {
    const chave = `tarefas|${textoHoje}`;
    if (!novo(chave)) return null;
    const metas = (d.rotinaHoje?.metas || []).filter((m) => !m.feito);
    const semana = semanaAtual();
    const abertas = d.tarefas.filter((t) => t.semana === semana && !t.feito);
    // Lembretes de contatos têm aviso próprio (e podem estar desligados): não entram aqui.
    const hojePrazo = abertas.filter((t) => t.prazo === textoHoje && t.origem !== 'contato');
    // Fila de revisão: questões do banco + anotações dos concursos (filaDoDia já soma as duas).
    const revisar = d.questoes ? filaDoDia(d.questoes, d.objetivos).total : d.objetivos.reduce((s, o) => s + (o.tipo === 'concurso' ? revisoesPendentes(o) : 0), 0);
    const linhas = [];
    if (metas.length) linhas.push(metas.length === 1 ? `Meta de hoje: ${metas[0].texto}` : `${plural(metas.length, 'meta pequena', 'metas pequenas')} para hoje: ${metas.map((m) => m.texto).join('; ')}`);
    if (hojePrazo.length) linhas.push(`Com prazo hoje: ${hojePrazo.map((t) => t.titulo).join('; ')}`);
    if (abertas.length) linhas.push(`${plural(abertas.length, 'tarefa aberta', 'tarefas abertas')} nesta semana no Planejador`);
    if (revisar) linhas.push(`${plural(revisar, 'questão para revisar', 'questões para revisar')}`);
    if (!linhas.length) return null;
    return {
      tipo, titulo: 'Seu dia de estudo', corpo: corpo(linhas),
      rota: revisar && !metas.length ? '#/questoes/revisao' : metas.length || !abertas.length ? '#/rotina' : '#/planejador', chaves: [chave],
    };
  }

  if (tipo === 'contatos') {
    const itens = d.contatos
      .filter((c) => acaoPendente(c) && c.acao.lembrete !== false && valida(c.acao.data) && c.acao.data <= textoHoje)
      .map((c) => ({ c, chave: `contato|${c.id}|${c.acao.id}` }))
      .filter((x) => novo(x.chave));
    if (!itens.length) return null;
    const linha = ({ c }) => `${c.acao.texto} — ${c.nome || 'contato'}`;
    return {
      tipo,
      titulo: itens.length === 1 ? `Acompanhar: ${itens[0].c.nome || 'contato'}` : `${plural(itens.length, 'contato para acompanhar', 'contatos para acompanhar')}`,
      corpo: itens.length === 1 ? itens[0].c.acao.texto : corpo(itens.map(linha)),
      rota: itens.length === 1 ? `#/pesquisa/contatos/${encodeURIComponent(itens[0].c.id)}` : '#/pesquisa/contatos',
      chaves: itens.map((x) => x.chave),
    };
  }
  return null;
}

/* ------------------------------------------------------------------------
 * Mostrar a notificação
 * ---------------------------------------------------------------------- */

export async function mostrar({ titulo, corpo: texto, rota = '#/painel', tipo = 'teste' }) {
  const opcoes = {
    body: texto, tag: `plano-${tipo}`, icon: 'icones/icone-192.png', badge: 'icones/icone-192.png',
    data: { rota }, lang: 'pt-BR',
  };
  // Pelo service worker funciona também com o app instalado e em segundo plano.
  try {
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
    if (reg && reg.active) { await reg.showNotification(titulo, opcoes); return true; }
  } catch { /* tenta do jeito simples */ }
  const n = new Notification(titulo, opcoes);
  n.onclick = () => { window.focus(); location.hash = rota; n.close(); };
  return true;
}

/* ------------------------------------------------------------------------
 * Conferência periódica
 * ---------------------------------------------------------------------- */

const horaAgora = () => {
  const a = new Date();
  return `${String(a.getHours()).padStart(2, '0')}:${String(a.getMinutes()).padStart(2, '0')}`;
};

/** Esquece avisos com mais de 60 dias. */
function limpar(enviados) {
  const limite = paraTexto(new Date(Date.now() - 60 * 86400000));
  for (const [k, data] of Object.entries(enviados)) if (data < limite) delete enviados[k];
  return enviados;
}

/**
 * Confere agora e mostra o que já passou do horário e ainda não foi avisado.
 * Devolve a lista de avisos mostrados.
 */
export async function conferir() {
  if (permissao() !== 'granted') return [];
  const config = await lerConfigLembretes();
  if (!config.ligado) return [];
  const agora = horaAgora();
  const devidos = Object.keys(TIPOS_LEMBRETE).filter((t) => config.tipos[t].ligado && config.tipos[t].hora <= agora);
  if (!devidos.length) return [];

  const executar = async () => {
    const enviados = limpar({ ...((await lerConfig('lembretes-enviados')) || {}) });
    const dados = await carregarDados();
    const textoHoje = paraTexto(hoje());
    const mostrados = [];
    for (const tipo of devidos) {
      const aviso = montarAviso(tipo, dados, config, enviados);
      if (!aviso) continue;
      aviso.chaves.forEach((k) => { enviados[k] = textoHoje; });
      // Marca antes de mostrar: se duas janelas conferirem juntas, só uma avisa.
      await gravarConfig('lembretes-enviados', enviados);
      try { await mostrar(aviso); mostrados.push(aviso); } catch (e) { console.warn('Lembrete não mostrado:', e); }
    }
    return mostrados;
  };
  // Com o app aberto em mais de uma janela, só uma confere de cada vez.
  if (navigator.locks?.request) return navigator.locks.request('plano-lembretes', executar);
  return executar();
}

let relogio = null;

/** Começa a conferir a cada minuto e sempre que o app volta a ficar visível. */
export function iniciarLembretes() {
  if (relogio || !suportado()) return;
  const tentar = () => conferir().catch((e) => console.warn('Lembretes:', e));
  relogio = setInterval(tentar, 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tentar(); });
  // Clique numa notificação mostrada pelo service worker: abre a tela certa.
  navigator.serviceWorker?.addEventListener('message', (e) => {
    if (e.data && e.data.tipo === 'abrir' && typeof e.data.rota === 'string' && e.data.rota.startsWith('#/')) location.hash = e.data.rota;
  });
  setTimeout(tentar, 3000);
}
