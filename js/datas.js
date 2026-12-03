/*
 * datas.js — funções de data usadas em todo o app.
 *
 * As datas são guardadas como texto "AAAA-MM-DD" (ex.: "2027-03-15"),
 * sempre no fuso local, para evitar erros de um dia por causa de fuso horário.
 */

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho',
  'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
export const DIAS_SEMANA_CURTOS = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'];

/** Converte "AAAA-MM-DD" em Date (meia-noite local). Devolve null se vazio/ inválido. */
export function lerData(texto) {
  if (!texto || !/^\d{4}-\d{2}-\d{2}$/.test(texto)) return null;
  const [a, m, d] = texto.split('-').map(Number);
  return new Date(a, m - 1, d);
}

/** Converte Date em "AAAA-MM-DD". */
export function paraTexto(data) {
  const a = data.getFullYear();
  const m = String(data.getMonth() + 1).padStart(2, '0');
  const d = String(data.getDate()).padStart(2, '0');
  return `${a}-${m}-${d}`;
}

/** Hoje à meia-noite. */
export function hoje() {
  const h = new Date();
  return new Date(h.getFullYear(), h.getMonth(), h.getDate());
}

export function somarDias(data, dias) {
  const r = new Date(data);
  r.setDate(r.getDate() + dias);
  return r;
}

/** Segunda-feira da semana da data informada. */
export function inicioDaSemana(data) {
  const dia = (data.getDay() + 6) % 7; // segunda = 0
  return somarDias(data, -dia);
}

/** Dias inteiros entre hoje e a data (negativo = já passou). */
export function diasAte(texto) {
  const d = lerData(texto);
  if (!d) return null;
  return Math.round((d - hoje()) / 86400000);
}

/** "15/03/2027" */
export function formatarData(texto) {
  const d = lerData(texto);
  if (!d) return '';
  return d.toLocaleDateString('pt-BR');
}

/** "15 mar 2027" */
export function formatarDataCurta(texto) {
  const d = lerData(texto);
  if (!d) return '';
  return `${d.getDate()} ${MESES_CURTOS[d.getMonth()]} ${d.getFullYear()}`;
}

/** "março de 2027" */
export function nomeMes(ano, mes) {
  return `${MESES[mes]} de ${ano}`;
}

/** Texto amigável da contagem regressiva. */
export function textoContagem(dias) {
  if (dias === null) return 'sem data';
  if (dias < 0) return dias === -1 ? 'encerrou ontem' : `encerrou há ${-dias} dias`;
  if (dias === 0) return 'é hoje';
  if (dias === 1) return 'amanhã';
  return `em ${dias} dias`;
}

/**
 * Nível de alerta de um prazo, usado nas cores:
 *   'passado' (já foi), 'urgente' (até 14 dias), 'proximo' (até 30), 'tranquilo', ou null.
 */
export function nivelAlerta(dias) {
  if (dias === null) return null;
  if (dias < 0) return 'passado';
  if (dias <= 14) return 'urgente';
  if (dias <= 30) return 'proximo';
  return 'tranquilo';
}
