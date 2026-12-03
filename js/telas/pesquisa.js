/*
 * telas/pesquisa.js — Pesquisa (etapa E): duas abas na mesma tela.
 *
 *   #/pesquisa/projeto[/<id>]   → Projeto de pesquisa (telas/projeto.js)
 *   #/pesquisa/contatos[/<id>]  → Contatos com possíveis orientadores (telas/contatos.js)
 *
 * Para objetivos do tipo mestrado e tema livre. O item "Pesquisa" do menu
 * some quando só há concursos cadastrados (ver main.js).
 */
import { esc } from '../ui.js';

const ABAS = {
  projeto: { nome: 'Projeto', modulo: () => import('./projeto.js') },
  contatos: { nome: 'Contatos', modulo: () => import('./contatos.js') },
};

export async function desenhar(el) {
  const [, abaBruta, idBruto] = location.hash.replace(/^#\/?/, '').split('/');
  const aba = ABAS[abaBruta] ? abaBruta : 'projeto';
  const id = idBruto ? decodeURIComponent(idBruto) : '';

  el.innerHTML = `
    <header class="cabecalho">
      <div>
        <h1>Pesquisa</h1>
        <p class="mudo">Projeto de pesquisa e contatos com possíveis orientadores (mestrado e tema livre).</p>
      </div>
      <nav class="alternador" aria-label="Partes da pesquisa">
        ${Object.entries(ABAS).map(([chave, a]) => `
          <a class="botao" href="#/pesquisa/${chave}" aria-pressed="${chave === aba}"
             ${chave === aba ? 'aria-current="page"' : ''}>${esc(a.nome)}</a>`).join('')}
      </nav>
    </header>
    <div id="pq-aba"></div>`;

  const modulo = await ABAS[aba].modulo();
  await modulo.desenhar(el.querySelector('#pq-aba'), id);
}
