/*
 * main.js — ponto de partida do app.
 *
 * 1. No primeiro uso, pergunta o tema de estudo/pesquisa (ver boas-vindas abaixo).
 * 2. Controla a navegação: o endereço "#/objetivos" mostra a tela Objetivos, etc.
 * 3. Registra o service worker (funcionamento offline).
 *
 * O app começa VAZIO: nenhum objetivo vem pré-cadastrado. Dados de exemplo
 * podem ser acrescentados em Ajustes → "Adicionar objetivos de um arquivo".
 *
 * Para adicionar uma tela nova: crie js/telas/nome.js com uma função
 * "desenhar(elemento)" e acrescente uma linha em TELAS abaixo
 * (e um link no menu em index.html).
 */
import { lerConfig, listar, contar } from './db.js';
import { abrirBoasVindas } from './perfil.js';
import { temPesquisa } from './pesquisa.js';
import { mostrarBanco } from './questoes.js';
import { iniciarLembretes } from './lembretes.js';
import { esc, abrirDialogo } from './ui.js';

const TELAS = {
  painel: () => import('./telas/painel.js'),
  objetivos: () => import('./telas/objetivos.js'),
  checklist: () => import('./telas/checklist.js'),
  calendario: () => import('./telas/calendario.js'),
  planejador: () => import('./telas/planejador.js'),
  pesquisa: () => import('./telas/pesquisa.js'),
  leituras: () => import('./telas/leituras.js'),
  rotina: () => import('./telas/rotina.js'),
  idiomas: () => import('./telas/idiomas.js'),
  ajustes: () => import('./telas/ajustes.js'),
  importar: () => import('./telas/importar.js'),
  questoes: () => import('./telas/questoes.js'),
};
const TELA_INICIAL = 'painel';
// Endereços antigos que continuam funcionando.
const APELIDOS = { programas: 'objetivos' };
// Telas sem item próprio no menu: marcam o item de onde se chega a elas.
const ITEM_DO_MENU = { importar: 'objetivos' };

const conteudo = document.getElementById('conteudo');

/** Lê o endereço atual e desenha a tela correspondente. */
async function navegar() {
  const partes = location.hash.replace(/^#\/?/, '').split('/');
  if (APELIDOS[partes[0]]) {
    location.replace('#/' + [APELIDOS[partes[0]], ...partes.slice(1)].join('/'));
    return;
  }
  const rota = partes[0] || TELA_INICIAL;
  const nome = TELAS[rota] ? rota : TELA_INICIAL;

  const item = ITEM_DO_MENU[nome] || nome;
  document.querySelectorAll('.nav-item[data-rota]').forEach((a) => {
    if (a.dataset.rota === item) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  // "Mais" (celular) fica marcado quando a tela aberta é uma das que estão dentro dele.
  const atualFixo = document.querySelector(`.nav-item[data-rota="${item}"]`)?.hasAttribute('data-fixo');
  document.querySelector('.nav-mais')?.classList.toggle('ativo', !atualFixo);

  try {
    const modulo = await TELAS[nome]();
    conteudo.innerHTML = '';
    await modulo.desenhar(conteudo);
    conteudo.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  } catch (erro) {
    console.error(erro);
    conteudo.innerHTML = `<div class="vazio">Algo deu errado ao abrir esta tela.<br><small>${String(erro.message || erro)}</small></div>`;
  }
  atualizarMenu();
}

/**
 * "Pesquisa" (projeto e contatos com orientadores) serve a mestrado e tema
 * livre. Quem só tem concursos cadastrados não vê o item no menu — a menos
 * que já tenha algum projeto ou contato anotado.
 */
async function atualizarMenu() {
  try {
    const objetivos = await listar('objetivos');
    let mostrar = !objetivos.length || objetivos.some(temPesquisa);
    if (!mostrar) mostrar = (await listar('projetos')).length > 0 || (await listar('contatos')).length > 0;
    document.querySelector('.nav-item[data-rota="pesquisa"]').hidden = !mostrar;
    // Banco de questões: concursos e temas livres com a opção ligada (ou se já há questões).
    document.querySelector('.nav-item[data-rota="questoes"]').hidden = !mostrarBanco(objetivos, await contar('questoes'))
      && !location.hash.startsWith('#/questoes');
  } catch (e) { console.error(e); }
}

/**
 * Celular: a barra inferior mostra só as telas mais usadas (data-fixo no
 * index.html) e "Mais", que abre as outras numa folha. Telas escondidas
 * no menu (ex.: Pesquisa para quem só tem concursos) também ficam fora.
 */
function abrirMais() {
  const itens = [...document.querySelectorAll('.nav-item[data-rota]:not([data-fixo])')].filter((a) => !a.hidden);
  const d = abrirDialogo(`
    <div class="dialogo-corpo nav-folha">
      <h2>Mais telas</h2>
      <nav class="nav-folha-grade" aria-label="Mais telas">
        ${itens.map((a) => `
          <a class="nav-folha-item" href="${esc(a.getAttribute('href'))}" ${a.hasAttribute('aria-current') ? 'aria-current="page"' : ''}>
            ${a.querySelector('svg').outerHTML}<span>${esc(a.textContent.trim())}</span></a>`).join('')}
      </nav>
    </div>
    <div class="dialogo-rodape"><div class="botoes"><button type="button" class="botao" value="fechar">Fechar</button></div></div>`);
  d.classList.add('pequeno', 'nav-dialogo');
  d.addEventListener('click', (e) => {
    // Toque num item, no "Fechar" ou fora da folha fecha.
    if (e.target === d || e.target.closest('a, button')) d.close();
  });
}
document.querySelector('.nav-mais')?.addEventListener('click', abrirMais);

/** Pede ao navegador para não apagar os dados quando faltar espaço. */
async function pedirArmazenamentoPersistente() {
  try {
    if (navigator.storage && navigator.storage.persist) await navigator.storage.persist();
  } catch { /* sem problema se não for suportado */ }
}

function registrarServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Service worker não registrado:', e));
  }
}

window.addEventListener('hashchange', navegar);

(async function iniciar() {
  await navegar();
  try {
    if (!(await lerConfig('perfil'))) abrirBoasVindas(navegar);
  } catch (e) { console.error(e); }
  pedirArmazenamentoPersistente();
  registrarServiceWorker();
  iniciarLembretes();
})();
