/*
 * telas/lembretes.js — cartão "Lembretes" dentro de Ajustes (etapa G).
 *
 *   #/ajustes/lembretes → abre Ajustes já neste cartão
 *
 * Permissão do navegador, liga/desliga geral e por tipo (prazos, tarefas do
 * dia, contatos), horário de cada tipo, antecedência dos prazos, prévia do
 * que seria avisado hoje e um aviso de teste. As regras ficam em ../lembretes.js.
 */
import { gravarConfig } from '../db.js';
import { esc, avisar } from '../ui.js';
import {
  TIPOS_LEMBRETE, ANTECEDENCIAS, lerConfigLembretes, normalizarConfig, permissao, pedirPermissao,
  carregarDados, montarAviso, mostrar, conferir,
} from '../lembretes.js';

let area = null;
let config = null;

export async function desenharCartao(el) {
  area = el;
  config = await lerConfigLembretes();
  desenhar();
}

function textoPermissao(p) {
  if (p === 'indisponivel') return '<p class="pequeno pl-alerta">Este navegador não mostra notificações. Use o Chrome ou o Edge.</p>';
  if (p === 'denied') {
    return `<p class="pequeno pl-alerta">As notificações estão bloqueadas para este app. Para liberar: clique no cadeado (ou no ícone de
      ajustes) ao lado do endereço → <strong>Notificações → Permitir</strong> e recarregue a página.</p>`;
  }
  if (p === 'default') {
    return `<div class="botoes"><button type="button" class="botao primario" data-acao="permitir">Permitir notificações</button></div>
      <p class="mudo pequeno">O navegador vai perguntar se pode mostrar notificações: responda “Permitir”.</p>`;
  }
  return '';
}

function desenhar(foco = '') {
  const p = permissao();
  const pode = p === 'granted';
  area.innerHTML = `
    <h2>Lembretes</h2>
    <p class="mudo pequeno" style="margin:4px 0 12px">Notificações do navegador para prazos, o dia de estudo e contatos.
      Aparecem enquanto o app estiver aberto (pode ficar minimizado). Se você abrir o app depois do horário, o aviso do dia aparece na hora.</p>
    ${textoPermissao(p)}
    ${pode ? `
      <label class="marcar le-geral"><input type="checkbox" data-geral ${config.ligado ? 'checked' : ''} data-foco="geral"> <strong>Lembretes ligados</strong></label>` : ''}
    <div class="le-tipos ${pode && config.ligado ? '' : 'desligado'}">
      ${Object.entries(TIPOS_LEMBRETE).map(([tipo, t]) => {
        const c = config.tipos[tipo];
        return `
          <div class="le-tipo">
            <label class="marcar le-nome"><input type="checkbox" data-tipo="${tipo}" data-campo="ligado" data-foco="${tipo}|ligado" ${c.ligado ? 'checked' : ''}>
              <span><strong>${esc(t.nome)}</strong><span class="mudo pequeno le-dica">${esc(t.dica)}</span></span></label>
            <div class="le-campos">
              <label class="mini"><span>Horário</span>
                <input type="time" value="${esc(c.hora)}" data-tipo="${tipo}" data-campo="hora" ${c.ligado ? '' : 'disabled'}></label>
              ${tipo === 'prazos' ? `
                <label class="mini"><span>Avisar a partir de</span>
                  <select data-tipo="${tipo}" data-campo="antecedencia" ${c.ligado ? '' : 'disabled'}>
                    ${Object.entries(ANTECEDENCIAS).map(([v, n]) => `<option value="${v}" ${Number(v) === c.antecedencia ? 'selected' : ''}>${esc(n)}</option>`).join('')}
                  </select></label>` : ''}
            </div>
          </div>`;
      }).join('')}
    </div>
    <p class="mudo pequeno le-explica">Prazos: um aviso na antecedência escolhida e de novo com 7, 3 e 1 dia e no próprio dia.
      Cada coisa é avisada uma vez só — nada de repetir o dia todo.</p>
    <div class="botoes" style="margin-top:12px">
      <button type="button" class="botao" data-acao="previa">Ver o que seria avisado hoje</button>
      ${pode ? '<button type="button" class="botao" data-acao="teste">Mandar um aviso de teste</button>' : ''}
    </div>
    <div class="le-previa" id="le-previa" aria-live="polite"></div>`;
  if (foco) area.querySelector(`[data-foco="${foco}"]`)?.focus({ preventScroll: true });
}

async function gravar(foco = '') {
  config = normalizarConfig(config);
  await gravarConfig('lembretes', config);
  desenhar(foco);
}

export function ligarEventosLembretes(el) {
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b || !area.contains(b)) return;
    if (b.dataset.acao === 'permitir') {
      const r = await pedirPermissao();
      if (r === 'granted') {
        config.ligado = true;
        await gravar('geral');
        avisar('Notificações permitidas. Lembretes ligados.');
        conferir();
      } else {
        desenhar();
        avisar(r === 'denied' ? 'O navegador bloqueou as notificações.' : 'Sem permissão por enquanto.');
      }
      return;
    }
    if (b.dataset.acao === 'teste') {
      try {
        await mostrar({ titulo: 'Prumo', corpo: 'Os lembretes estão funcionando. Toque para abrir a Rotina.', rota: '#/rotina' });
        avisar('Aviso de teste enviado. Se não apareceu, confira as notificações do Windows.', 4000);
      } catch (erro) {
        avisar('Não foi possível mostrar: ' + erro.message, 5000);
      }
      return;
    }
    if (b.dataset.acao === 'previa') previa();
  });
  el.addEventListener('change', async (e) => {
    const t = e.target;
    if (!area.contains(t)) return;
    if (t.dataset.geral !== undefined) {
      config.ligado = t.checked;
      await gravar('geral');
      avisar(t.checked ? 'Lembretes ligados.' : 'Lembretes desligados.');
      if (t.checked) conferir();
      return;
    }
    const tipo = t.dataset.tipo;
    if (!tipo) return;
    const c = config.tipos[tipo];
    if (t.dataset.campo === 'ligado') c.ligado = t.checked;
    else if (t.dataset.campo === 'hora') { if (!t.value) return; c.hora = t.value; }
    else if (t.dataset.campo === 'antecedencia') c.antecedencia = Number(t.value);
    await gravar(`${tipo}|ligado`);
    avisar(t.dataset.campo === 'ligado' ? `${TIPOS_LEMBRETE[tipo].nome}: ${c.ligado ? 'ligado' : 'desligado'}.` : 'Lembrete salvo.');
  });
}

async function previa() {
  const caixa = area.querySelector('#le-previa');
  const dados = await carregarDados();
  const avisos = Object.keys(TIPOS_LEMBRETE).map((tipo) => ({ tipo, aviso: montarAviso(tipo, dados, config, {}) }));
  caixa.innerHTML = `
    <ul class="le-lista">
      ${avisos.map(({ tipo, aviso }) => `
        <li class="${config.tipos[tipo].ligado ? '' : 'desligado'}">
          <span class="etiqueta">${esc(TIPOS_LEMBRETE[tipo].nome)} · ${esc(config.tipos[tipo].ligado ? config.tipos[tipo].hora : 'desligado')}</span>
          ${aviso ? `<strong>${esc(aviso.titulo)}</strong><span class="mudo pequeno le-corpo">${esc(aviso.corpo)}</span>`
            : '<span class="mudo pequeno">Nada a avisar hoje.</span>'}
        </li>`).join('')}
    </ul>`;
}
