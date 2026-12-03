/*
 * backup.js — exportar e importar todos os dados em um arquivo JSON.
 *
 * É assim que você leva os dados do PC para o tablet (e vice-versa):
 * exporta num aparelho, copia o arquivo e importa no outro.
 * A importação SUBSTITUI tudo o que existe no aparelho (com confirmação antes).
 */
import { exportarTudo, substituirTudo, COLECOES } from './db.js';

// NÃO mudar com o nome "Prumo": backups antigos têm este formato e precisam continuar abrindo.
const FORMATO = 'app-mestrado-backup';
const VERSAO_FORMATO = 1;

/** Celular e tablet (tela de toque): usam a folha "Compartilhar" (→ "Salvar em Arquivos" no iPhone/iPad). */
function telaDeToque() {
  return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
}

/**
 * Gera o arquivo de backup.
 * - No PC: baixa o arquivo (pasta Downloads).
 * - No celular/tablet: abre a folha "Compartilhar", onde dá para escolher
 *   "Salvar em Arquivos" (iPhone/iPad) ou um app/pasta (Android). Se o aparelho
 *   não tiver essa folha, baixa o arquivo como no PC.
 * Devolve { resumo, modo: 'baixado' | 'compartilhado' } ou null se a pessoa cancelar.
 */
export async function exportarBackup() {
  const dados = await exportarTudo();
  const pacote = {
    formato: FORMATO,
    versao: VERSAO_FORMATO,
    exportadoEm: new Date().toISOString(),
    dados,
  };
  const texto = JSON.stringify(pacote, null, 2);
  const agora = new Date();
  const carimbo = `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, '0')}-${String(agora.getDate()).padStart(2, '0')}_${String(agora.getHours()).padStart(2, '0')}h${String(agora.getMinutes()).padStart(2, '0')}`;
  const nome = `prumo-backup_${carimbo}.json`;

  if (telaDeToque() && typeof File === 'function' && navigator.canShare) {
    const arquivo = new File([texto], nome, { type: 'application/json' });
    if (navigator.canShare({ files: [arquivo] })) {
      try {
        await navigator.share({ files: [arquivo], title: 'Backup do Prumo' });
        return { resumo: resumo(dados), modo: 'compartilhado' };
      } catch (e) {
        if (e?.name === 'AbortError') return null; // a pessoa fechou a folha sem salvar
        // Qualquer outro problema: cai no download normal, logo abaixo.
      }
    }
  }

  const blob = new Blob([texto], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return { resumo: resumo(dados), modo: 'baixado' };
}

/** Lê o arquivo escolhido e confere se é um backup válido. Não grava nada ainda. */
export async function lerArquivoBackup(arquivo) {
  const texto = await arquivo.text();
  let pacote;
  try {
    pacote = JSON.parse(texto);
  } catch {
    throw new Error('O arquivo não é um JSON válido.');
  }
  if (!pacote || pacote.formato !== FORMATO || typeof pacote.dados !== 'object') {
    throw new Error('Este arquivo não parece ser um backup deste app.');
  }
  converterVersaoAntiga(pacote.dados);
  for (const c of COLECOES) {
    if (pacote.dados[c] !== undefined && !Array.isArray(pacote.dados[c])) {
      throw new Error(`Backup corrompido: a parte "${c}" está em formato inesperado.`);
    }
  }
  return pacote;
}

/** Backups antigos (versão 1) tinham "programas" em vez de "objetivos". */
function converterVersaoAntiga(dados) {
  if (Array.isArray(dados.programas) && !dados.objetivos) {
    dados.objetivos = dados.programas.map((p) => ({ tipo: 'mestrado', ...p }));
  }
  delete dados.programas;
  for (const t of dados.tarefas || []) {
    if (t.programaId && !t.objetivoId) t.objetivoId = t.programaId;
  }
}

/** Grava o backup, apagando os dados atuais. */
export function aplicarBackup(pacote) {
  return substituirTudo(pacote.dados);
}

/**
 * Lê um arquivo com objetivos para ACRESCENTAR (sem apagar nada).
 * Aceita um backup completo ou um arquivo de objetivos:
 *   { "formato": "objetivos", "objetivos": [ … ] }
 */
export async function lerArquivoObjetivos(arquivo) {
  let pacote;
  try {
    pacote = JSON.parse(await arquivo.text());
  } catch {
    throw new Error('O arquivo não é um JSON válido.');
  }
  if (pacote?.formato === FORMATO && pacote.dados) {
    converterVersaoAntiga(pacote.dados);
    return pacote.dados.objetivos || [];
  }
  if (pacote?.formato === 'objetivos' && Array.isArray(pacote.objetivos)) return pacote.objetivos;
  throw new Error('Este arquivo não tem objetivos no formato esperado.');
}

/** "11 objetivos, 0 tarefas, 1 projeto, 3 contatos" */
export function resumo(dados) {
  const p = (dados.objetivos || dados.programas || []).length;
  const t = (dados.tarefas || []).length;
  const pr = (dados.projetos || []).length;
  const c = (dados.contatos || []).length;
  const l = (dados.leituras || []).length;
  const i = (dados.idiomas || []).length;
  const r = (dados.rotina || []).length;
  const q = (dados.questoes || []).length;
  const s = (dados.simulados || []).length;
  return `${p} objetivo${p === 1 ? '' : 's'}, ${t} tarefa${t === 1 ? '' : 's'}, `
    + `${pr} projeto${pr === 1 ? '' : 's'}, ${c} contato${c === 1 ? '' : 's'}, ${l} leitura${l === 1 ? '' : 's'}, `
    + `${i} idioma${i === 1 ? '' : 's'}, ${r} dia${r === 1 ? '' : 's'} na rotina, `
    + `${q} quest${q === 1 ? 'ão' : 'ões'}, ${s} simulado${s === 1 ? '' : 's'}`;
}
