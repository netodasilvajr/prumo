/*
 * pesquisa.js — regras dos módulos de pesquisa (etapa E).
 *
 * PROJETO DE PESQUISA (coleção "projetos"), para objetivos do tipo
 * mestrado e tema livre. Um mesmo projeto pode servir a vários objetivos,
 * com uma adaptação para cada programa:
 *   { id, titulo, pergunta, notas,
 *     versoes:   [{ id, nome, data, comentario, link }]
 *     recortes:  [{ id, texto, situacao ('ideia'|'escolhido'|'descartado'), nota }]
 *     feedbacks: [{ id, data, quem, texto, resolvido }]
 *     vinculos:  [{ objetivoId, situacao ('adaptar'|'pronto'|'enviado'), versaoId, adaptacao }] }
 *
 * CONTATOS COM POSSÍVEIS ORIENTADORES (coleção "contatos"):
 *   { id, nome, objetivoId, programa, tema, link, email, situacao, notas,
 *     conversa: [{ id, data, direcao ('enviado'|'recebido'), resumo }]
 *     acao:     { id, texto, data, feita, lembrete } }
 *   objetivoId — o programa cadastrado em Objetivos (ou '' e o nome em "programa")
 *   acao       — a próxima ação (ex.: "cobrar resposta"), com data.
 *                Com "lembrete" ligado, vira uma tarefa no Planejador.
 *
 * Ligação com o Planejador: sincronizarLembretes() cria, atualiza ou tira
 * as tarefas dos lembretes. Marcar a tarefa como feita no Planejador marca
 * a ação como feita no contato, e vice-versa.
 */
import { listar, salvarVarios, excluirVarios, novoId } from './db.js';
import { paraTexto, somarDias, hoje } from './datas.js';
import { semanaDe, semanaAtual } from './planejador.js';

/** Tipos de objetivo que podem ter projeto de pesquisa e contatos. */
export const TIPOS_COM_PESQUISA = ['mestrado', 'livre'];
export const temPesquisa = (o) => TIPOS_COM_PESQUISA.includes(o.tipo || 'mestrado');

export const SITUACOES_RECORTE = { ideia: 'Ideia', escolhido: 'Escolhido', descartado: 'Descartado' };
export const SITUACOES_VINCULO = { adaptar: 'A adaptar', pronto: 'Pronto para enviar', enviado: 'Enviado' };
/** Cor da etiqueta de cada situação do vínculo. */
export const CLASSE_VINCULO = { adaptar: 'confirmar', pronto: 'acento', enviado: 'ok' };

export const SITUACOES_CONTATO = {
  contatar: 'A contatar',
  aguardando: 'Aguardando resposta',
  positivo: 'Respondeu com interesse',
  negativo: 'Não pode orientar',
  semResposta: 'Sem resposta',
};
export const CLASSE_CONTATO = { contatar: '', aguardando: 'confirmar', positivo: 'ok', negativo: 'perigo', semResposta: '' };

export const DIRECOES = { enviado: 'Enviei', recebido: 'Recebi' };

/** Quantos dias esperar antes de cobrar uma resposta. */
export const DIAS_PARA_COBRAR = 14;

export function projetoEmBranco() {
  return { titulo: '', pergunta: '', notas: '', versoes: [], recortes: [], feedbacks: [], vinculos: [] };
}

export function contatoEmBranco() {
  return {
    nome: '', objetivoId: '', programa: '', tema: '', link: '', email: '', situacao: 'contatar', notas: '',
    conversa: [], acao: { id: '', texto: '', data: '', feita: false, lembrete: true },
  };
}

/** Completa campos que faltam (dados antigos ou importados). */
export function normalizarProjeto(p) {
  return { ...projetoEmBranco(), ...p };
}
export function normalizarContato(c) {
  const base = contatoEmBranco();
  return { ...base, ...c, acao: { ...base.acao, ...(c.acao || {}) } };
}

/** Versões da mais nova para a mais antiga (pela data; empate: a cadastrada depois). */
export function versoesOrdenadas(p) {
  return (p.versoes || []).map((v, i) => ({ v, i }))
    .sort((a, b) => (b.v.data || '').localeCompare(a.v.data || '') || b.i - a.i)
    .map(({ v }) => v);
}
export const versaoAtual = (p) => versoesOrdenadas(p)[0] || null;

/** Nome sugerido para a próxima versão: "Versão 3". */
export function proximoNomeVersao(p) {
  return `Versão ${(p.versoes || []).length + 1}`;
}

/** Último registro enviado / recebido da conversa. */
export function ultimoRegistro(c, direcao) {
  return (c.conversa || []).filter((r) => r.direcao === direcao && r.data)
    .sort((a, b) => b.data.localeCompare(a.data))[0] || null;
}

/** A ação está pendente (tem texto e não foi feita)? */
export const acaoPendente = (c) => Boolean(c.acao && c.acao.texto && !c.acao.feita);

/**
 * Registra "e-mail enviado hoje": acrescenta à conversa, passa para
 * "aguardando resposta" e, se não houver ação pendente, cria o lembrete de
 * cobrar a resposta daqui a DIAS_PARA_COBRAR dias. Altera o contato recebido.
 * Devolve true se criou o lembrete.
 */
export function registrarEnvio(c) {
  const textoHoje = paraTexto(hoje());
  c.conversa = [...(c.conversa || []), { id: novoId(), data: textoHoje, direcao: 'enviado', resumo: 'E-mail enviado' }];
  if (['contatar', 'semResposta'].includes(c.situacao)) c.situacao = 'aguardando';
  if (acaoPendente(c)) return false;
  c.acao = {
    id: novoId(), texto: 'Cobrar resposta (se não tiver respondido)',
    data: paraTexto(somarDias(hoje(), DIAS_PARA_COBRAR)), feita: false, lembrete: true,
  };
  return true;
}

/* ------------------------------------------------------------------------
 * Lembretes no Planejador
 * ---------------------------------------------------------------------- */

const valida = (t) => /^\d{4}-\d{2}-\d{2}$/.test(t || '');
const chaveLembrete = (c) => `contato|${c.id}|${c.acao.id}`;
const tituloLembrete = (c) => `${c.acao.texto} — ${c.nome || 'contato'}`;
const quer = (c) => Boolean(c.acao && c.acao.id && c.acao.texto && valida(c.acao.data) && c.acao.lembrete !== false && !c.acao.feita);

/**
 * Confere as tarefas de lembrete com os contatos. Não grava nada: altera os
 * objetos recebidos e devolve o que mudou.
 *   { novas, mudadas, removidas, contatosMudados }
 * Regras:
 *   - ação pendente com data e lembrete ligado → uma tarefa na semana da data
 *     (ou nesta semana, se a data já passou), prazo = a data;
 *   - mudou o texto ou a data no contato → a tarefa acompanha;
 *   - tarefa marcada no Planejador → ação marcada no contato (e vice-versa);
 *   - ação apagada, feita fora do app ou sem lembrete → a tarefa não feita sai.
 *   Mudanças feitas na tarefa pelo Planejador (semana, tempo, nota) são mantidas.
 */
export function sincronizarLembretes(contatos, tarefas) {
  const agora = new Date().toISOString();
  const textoHoje = paraTexto(hoje());
  const novas = [];
  const mudadas = new Set();
  const contatosMudados = new Set();
  const desejadas = new Set();

  for (const c of contatos) {
    if (!c.acao || !c.acao.id) continue;
    const chave = chaveLembrete(c);
    const t = tarefas.find((x) => x.origem === 'contato' && x.chave === chave);
    if (t) {
      // Marcada num lugar e não no outro: vale a mudança mais recente.
      if (Boolean(t.feito) !== Boolean(c.acao.feita)) {
        if ((c.atualizadoEm || '') > (t.atualizadoEm || '')) {
          t.feito = Boolean(c.acao.feita); t.feitoEm = t.feito ? textoHoje : ''; mudadas.add(t);
        } else {
          c.acao.feita = Boolean(t.feito); contatosMudados.add(c);
        }
      }
      if (t.feito) { desejadas.add(chave); continue; }
      if (!quer(c)) continue; // a tarefa não feita sai (ver "removidas")
      desejadas.add(chave);
      if (t.acaoTexto !== c.acao.texto || t.contatoNome !== c.nome) {
        t.titulo = tituloLembrete(c); t.acaoTexto = c.acao.texto; t.contatoNome = c.nome; mudadas.add(t);
      }
      if (t.acaoData !== c.acao.data) {
        t.acaoData = c.acao.data; t.prazo = c.acao.data;
        const s = semanaDe(c.acao.data);
        t.semana = s < semanaAtual() ? semanaAtual() : s;
        delete t.adiadaDe; t.adiamentos = 0;
        mudadas.add(t);
      }
      if ((t.objetivoId || '') !== (c.objetivoId || '')) { t.objetivoId = c.objetivoId || ''; mudadas.add(t); }
      continue;
    }
    if (!quer(c)) continue;
    desejadas.add(chave);
    const s = semanaDe(c.acao.data);
    novas.push({
      id: novoId(), objetivoId: c.objetivoId || '', titulo: tituloLembrete(c), categoria: 'contato', minutos: 15,
      semana: s < semanaAtual() ? semanaAtual() : s, prazo: c.acao.data, feito: false, nota: '',
      origem: 'contato', ajustada: false, chave, cadeia: '', ordem: 0, serie: '',
      checklistId: '', marcaChecklist: false,
      contatoId: c.id, acaoTexto: c.acao.texto, acaoData: c.acao.data, contatoNome: c.nome,
      criadoEm: agora, atualizadoEm: agora,
    });
  }
  const removidas = tarefas.filter((t) => t.origem === 'contato' && !t.feito && !desejadas.has(t.chave));
  return { novas, mudadas: [...mudadas], removidas, contatosMudados: [...contatosMudados] };
}

/**
 * Lê contatos e tarefas, sincroniza e grava. Usado pela tela Contatos
 * depois de cada mudança. Devolve o resultado de sincronizarLembretes().
 */
export async function aplicarLembretes() {
  const contatos = (await listar('contatos')).map(normalizarContato);
  const tarefas = await listar('tarefas');
  const r = sincronizarLembretes(contatos, tarefas);
  const agora = new Date().toISOString();
  r.mudadas.forEach((t) => { t.atualizadoEm = agora; });
  r.contatosMudados.forEach((c) => { c.atualizadoEm = agora; });
  if (r.removidas.length) await excluirVarios('tarefas', r.removidas.map((t) => t.id));
  if (r.novas.length || r.mudadas.length) await salvarVarios('tarefas', [...r.novas, ...r.mudadas]);
  if (r.contatosMudados.length) await salvarVarios('contatos', r.contatosMudados);
  return r;
}

/** Semana (segunda-feira) em que o lembrete de um contato aparece no Planejador. */
export function semanaDoLembrete(c) {
  if (!quer(c)) return '';
  const s = semanaDe(c.acao.data);
  return s < semanaAtual() ? semanaAtual() : s;
}
