/*
 * db.js — banco de dados local (IndexedDB) do app.
 *
 * Tudo fica guardado no navegador deste aparelho. Nada é enviado para fora.
 *
 * "Coleções" (tabelas):
 *   objetivos  — cada objetivo cadastrado (mestrado, concurso, tema livre)
 *   tarefas    — tarefas do planejador (ligadas a um objetivo por objetivoId)
 *   projetos   — projetos de pesquisa (versões, recortes, feedback, vínculos)
 *   contatos   — contatos com possíveis orientadores (ver pesquisa.js)
 *   leituras   — leituras, fichamentos e resumos por matéria (ver leituras.js)
 *   idiomas    — idiomas, provas de proficiência e sessões de estudo (ver idiomas.js)
 *   rotina     — registro de cada dia: metas pequenas e o que foi feito (ver rotina.js)
 *   questoes   — banco de questões, com respostas e revisão espaçada (ver questoes.js)
 *   simulados  — simulados feitos com o banco de questões (ver questoes.js)
 *   config   — preferências e marcações internas ({ chave, valor })
 *
 * Versão 2 do banco: a antiga coleção "programas" (versão 1) é copiada para
 * "objetivos" com tipo "mestrado". A cópia antiga fica guardada, intocada,
 * por segurança — mas o app não a usa mais.
 * Versão 3: acrescenta "projetos" e "contatos" (nada existente é alterado).
 * Versão 4: acrescenta "leituras" (nada existente é alterado).
 * Versão 5: acrescenta "idiomas" e "rotina" (nada existente é alterado).
 * Versão 6: acrescenta "questoes" e "simulados" (nada existente é alterado).
 *
 * O nome do banco continua "app-mestrado" de propósito: trocar o nome faria
 * os dados já cadastrados parecerem sumir.
 *
 * Funções principais:
 *   listar(colecao)          → todos os itens
 *   obter(colecao, id)       → um item
 *   salvar(colecao, item)    → cria ou atualiza (gera id se faltar)
 *   excluir(colecao, id)     / excluirVarios(colecao, ids)
 *   salvarVarios(colecao, itens)
 *   lerConfig(chave, padrao) / gravarConfig(chave, valor)
 *   exportarTudo()           → objeto com todos os dados (para backup)
 *   substituirTudo(dados)    → apaga tudo e grava o conteúdo do backup
 */

// NÃO renomear (nem para "prumo"): é por este nome que o navegador acha os dados
// já cadastrados. Trocar o nome faria o app abrir vazio.
const NOME_BANCO = 'app-mestrado';
const VERSAO = 6;
export const COLECOES = ['objetivos', 'tarefas', 'projetos', 'contatos', 'leituras', 'idiomas', 'rotina', 'questoes', 'simulados', 'config'];

let conexao = null;

/** Abre (ou cria) o banco. Chamado automaticamente pelas outras funções. */
function abrir() {
  if (conexao) return Promise.resolve(conexao);
  return new Promise((resolver, rejeitar) => {
    const pedido = indexedDB.open(NOME_BANCO, VERSAO);
    // Executado só na primeira vez (ou quando a VERSAO aumentar): cria as coleções.
    pedido.onupgradeneeded = (evento) => {
      const db = pedido.result;
      const tx = pedido.transaction;
      // Versão em que o banco estava antes (0 = banco novo). As conversões da
      // versão 1 só rodam uma vez: rodar de novo desfaria edições feitas depois.
      const antiga = evento.oldVersion || 0;
      if (!db.objectStoreNames.contains('objetivos')) db.createObjectStore('objetivos', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('config')) db.createObjectStore('config', { keyPath: 'chave' });
      // Versão 3 (etapa E): projetos de pesquisa e contatos com possíveis orientadores.
      if (!db.objectStoreNames.contains('projetos')) db.createObjectStore('projetos', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('contatos')) db.createObjectStore('contatos', { keyPath: 'id' });
      // Versão 4 (etapa F): leituras e fichamentos.
      if (!db.objectStoreNames.contains('leituras')) db.createObjectStore('leituras', { keyPath: 'id' });
      // Versão 5 (etapa G): idiomas e rotina diária (o id de cada dia é a data 'AAAA-MM-DD').
      if (!db.objectStoreNames.contains('idiomas')) db.createObjectStore('idiomas', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('rotina')) db.createObjectStore('rotina', { keyPath: 'id' });
      // Versão 6 (etapa I): banco de questões e simulados.
      if (!db.objectStoreNames.contains('questoes')) db.createObjectStore('questoes', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('simulados')) db.createObjectStore('simulados', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('tarefas')) {
        db.createObjectStore('tarefas', { keyPath: 'id' }).createIndex('objetivoId', 'objetivoId');
      } else if (antiga < 2) {
        // Banco da versão 1: tarefas ligadas por "programaId" passam a usar "objetivoId".
        const tarefas = tx.objectStore('tarefas');
        if (!tarefas.indexNames.contains('objetivoId')) tarefas.createIndex('objetivoId', 'objetivoId');
        tarefas.openCursor().onsuccess = (e) => {
          const c = e.target.result;
          if (!c) return;
          if (c.value.programaId && !c.value.objetivoId) c.update({ ...c.value, objetivoId: c.value.programaId });
          c.continue();
        };
      }
      // Banco da versão 1: copia os programas para "objetivos" (tipo mestrado).
      if (antiga < 2 && db.objectStoreNames.contains('programas')) {
        const destino = tx.objectStore('objetivos');
        tx.objectStore('programas').openCursor().onsuccess = (e) => {
          const c = e.target.result;
          if (!c) return;
          destino.put({ tipo: 'mestrado', ...c.value });
          c.continue();
        };
      }
    };
    pedido.onsuccess = () => {
      conexao = pedido.result;
      // Se outra aba abrir uma versão mais nova do app, esta solta o banco e recarrega.
      conexao.onversionchange = () => { conexao.close(); location.reload(); };
      resolver(conexao);
    };
    pedido.onerror = () => rejeitar(pedido.error);
    pedido.onblocked = () => rejeitar(new Error('O app está aberto em outra aba ou janela com a versão antiga. Feche-a e recarregue esta página.'));
  });
}

/** Executa uma operação e devolve uma Promise com o resultado. */
async function operar(colecao, modo, fazer) {
  const db = await abrir();
  return new Promise((resolver, rejeitar) => {
    const tx = db.transaction(colecao, modo);
    const pedido = fazer(tx.objectStore(colecao));
    tx.oncomplete = () => resolver(pedido ? pedido.result : undefined);
    tx.onerror = () => rejeitar(tx.error);
    tx.onabort = () => rejeitar(tx.error);
  });
}

/** Gera um identificador único curto. */
export function novoId() {
  return (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
}

export function listar(colecao) {
  return operar(colecao, 'readonly', (s) => s.getAll());
}

/** Quantos itens há na coleção (sem carregar todos). */
export function contar(colecao) {
  return operar(colecao, 'readonly', (s) => s.count());
}

export function obter(colecao, id) {
  return operar(colecao, 'readonly', (s) => s.get(id));
}

export async function salvar(colecao, item) {
  const agora = new Date().toISOString();
  const registro = { ...item };
  if (colecao !== 'config') {
    if (!registro.id) { registro.id = novoId(); registro.criadoEm = agora; }
    registro.atualizadoEm = agora;
  }
  await operar(colecao, 'readwrite', (s) => s.put(registro));
  return registro;
}

/** Grava vários itens de uma vez (mais rápido que um por um). */
export async function salvarVarios(colecao, itens) {
  const db = await abrir();
  return new Promise((resolver, rejeitar) => {
    const tx = db.transaction(colecao, 'readwrite');
    const s = tx.objectStore(colecao);
    itens.forEach((i) => s.put(i));
    tx.oncomplete = () => resolver();
    tx.onerror = () => rejeitar(tx.error);
  });
}

export function excluir(colecao, id) {
  return operar(colecao, 'readwrite', (s) => s.delete(id));
}

/** Exclui vários itens de uma vez (pela lista de ids). */
export async function excluirVarios(colecao, ids) {
  if (!ids.length) return;
  const db = await abrir();
  return new Promise((resolver, rejeitar) => {
    const tx = db.transaction(colecao, 'readwrite');
    const s = tx.objectStore(colecao);
    ids.forEach((id) => s.delete(id));
    tx.oncomplete = () => resolver();
    tx.onerror = () => rejeitar(tx.error);
  });
}

export async function lerConfig(chave, padrao = null) {
  const r = await obter('config', chave);
  return r ? r.valor : padrao;
}

export function gravarConfig(chave, valor) {
  return salvar('config', { chave, valor });
}

/** Junta todos os dados num único objeto (usado no backup). */
export async function exportarTudo() {
  const dados = {};
  for (const c of COLECOES) dados[c] = await listar(c);
  return dados;
}

/** Apaga TUDO e grava os dados recebidos, numa única operação. */
export async function substituirTudo(dados) {
  const db = await abrir();
  return new Promise((resolver, rejeitar) => {
    const tx = db.transaction(COLECOES, 'readwrite');
    for (const c of COLECOES) {
      const s = tx.objectStore(c);
      s.clear();
      (dados[c] || []).forEach((item) => s.put(item));
    }
    tx.oncomplete = () => resolver();
    tx.onerror = () => rejeitar(tx.error);
    tx.onabort = () => rejeitar(tx.error);
  });
}
