/*
 * ui.js — pequenas ferramentas de interface reutilizadas pelas telas.
 *
 *   esc(texto)              → protege texto antes de colocá-lo no HTML
 *   avisar(mensagem)        → mostra um aviso rápido no rodapé
 *   confirmar({...})        → caixa de confirmação; devolve true/false
 *   abrirDialogo(html)      → abre um diálogo grande e devolve o elemento
 *   copiarTexto(texto)      → copia para a área de transferência (true/false)
 *   linkSeguro(url)         → só aceita links http/https
 *   classeAlerta(dias)      → cor da etiqueta de contagem regressiva
 */

import { nivelAlerta } from './datas.js';

/** Cor da etiqueta de contagem regressiva conforme a proximidade do prazo. */
export function classeAlerta(dias) {
  return { urgente: 'perigo', proximo: 'alerta', tranquilo: 'acento' }[nivelAlerta(dias)] || '';
}

/** Escapa caracteres especiais para exibir texto do usuário com segurança. */
export function esc(texto) {
  return String(texto ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** Devolve a URL só se for http(s); caso contrário, string vazia. */
export function linkSeguro(url) {
  const u = String(url || '').trim();
  return /^https?:\/\//i.test(u) ? u : '';
}

/** Aviso rápido que some sozinho. */
export function avisar(mensagem, duracao = 2600) {
  const area = document.getElementById('avisos');
  const el = document.createElement('div');
  el.className = 'aviso';
  el.textContent = mensagem;
  area.appendChild(el);
  setTimeout(() => el.remove(), duracao);
}

/**
 * Pergunta antes de uma ação importante.
 * Uso: if (await confirmar({ titulo, texto, botao: 'Excluir', perigo: true })) { ... }
 */
export function confirmar({ titulo, texto, botao = 'Confirmar', perigo = false }) {
  return new Promise((resolver) => {
    const d = document.createElement('dialog');
    d.className = 'pequeno';
    d.innerHTML = `
      <div class="dialogo-corpo">
        <h2>${esc(titulo)}</h2>
        <p class="mudo" style="margin-top:8px">${esc(texto)}</p>
      </div>
      <div class="dialogo-rodape">
        <div class="botoes">
          <button class="botao" value="nao">Cancelar</button>
          <button class="botao ${perigo ? 'perigo' : 'primario'}" value="sim">${esc(botao)}</button>
        </div>
      </div>`;
    let resposta = false;
    d.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (b) { resposta = b.value === 'sim'; d.close(); }
    });
    d.addEventListener('close', () => { d.remove(); resolver(resposta); });
    document.body.appendChild(d);
    d.showModal();
  });
}

/** Copia um texto para a área de transferência (com plano B para navegadores antigos). */
export async function copiarTexto(texto) {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    const t = document.createElement('textarea');
    t.value = texto;
    t.setAttribute('readonly', '');
    t.style.position = 'fixed';
    t.style.opacity = '0';
    document.body.appendChild(t);
    t.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    t.remove();
    return ok;
  }
}

/** Abre um diálogo com o HTML dado. Ele é removido da página ao fechar. */
export function abrirDialogo(html) {
  const d = document.createElement('dialog');
  d.innerHTML = html;
  d.addEventListener('close', () => d.remove());
  document.body.appendChild(d);
  d.showModal();
  return d;
}

/** Ícones simples usados em botões (traço, sem preenchimento). */
export const ICONES = {
  mais: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  lixeira: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
  externo: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/></svg>',
  baixar: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
  subir: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20V9M7 14l5-5 5 5M5 4h14"/></svg>',
  anterior: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg>',
  proximo: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>',
  lapis: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4"/></svg>',
  alvo: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r=".5"/></svg>',
  envelope: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>',
  resposta: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 8 5 12l5 4"/><path d="M5 12h9a5 5 0 0 1 5 5v1"/></svg>',
  colar: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4V3h6v1M9 10h6M9 14h6M9 18h3"/></svg>',
  filtro: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4"/></svg>',
};
