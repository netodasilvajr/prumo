/*
 * perfil.js — dados da pessoa que usa o app (nome e tema de estudo/pesquisa).
 *
 * Pedidos uma única vez, no primeiro uso (boas-vindas), e editáveis depois
 * em Ajustes. Ficam em config → 'perfil' = { nome, tema }.
 * Nada aqui é fixo: o app serve para qualquer área e qualquer objetivo.
 */
import { lerConfig, gravarConfig } from './db.js';
import { esc, abrirDialogo, avisar } from './ui.js';

export const PERFIL_VAZIO = { nome: '', tema: '' };

export async function lerPerfil() {
  return { ...PERFIL_VAZIO, ...((await lerConfig('perfil')) || {}) };
}

/** Campos do perfil (usados nas boas-vindas e em Ajustes). */
export function camposPerfil(perfil) {
  return `
    <div class="form-grade">
      <label class="campo largo"><span>Como quer ser chamado(a)? (opcional)</span>
        <input type="text" name="nome" value="${esc(perfil.nome)}" autocomplete="given-name"></label>
      <label class="campo largo"><span>Seu tema de estudo ou de pesquisa (opcional)</span>
        <textarea name="tema" rows="2" placeholder="Ex.: direito administrativo; história da educação; aprendizado de máquina…">${esc(perfil.tema)}</textarea>
        <small>Aparece no Painel para lembrar o foco. Dá para mudar depois em Ajustes.</small></label>
    </div>`;
}

export function lerCampos(form) {
  const f = new FormData(form);
  return { nome: String(f.get('nome') || '').trim(), tema: String(f.get('tema') || '').trim() };
}

/** Diálogo do primeiro uso. Ao terminar, chama aoTerminar() (para redesenhar a tela). */
export async function abrirBoasVindas(aoTerminar) {
  const perfil = await lerPerfil();
  const d = abrirDialogo(`
    <form method="dialog" novalidate>
      <div class="dialogo-corpo">
        <h2>Boas-vindas ao Prumo</h2>
        <p class="mudo" style="margin:8px 0 4px">
          O Prumo ajuda a organizar seus objetivos de estudo — candidaturas a mestrado,
          concursos públicos ou qualquer tema livre — com prazos, calendário e plano de estudos.
          Tudo fica guardado só neste aparelho.
        </p>
        <section class="secao-form">${camposPerfil(perfil)}</section>
      </div>
      <div class="dialogo-rodape">
        <div class="botoes"><button type="submit" class="botao primario">Começar</button></div>
      </div>
    </form>`);
  d.classList.add('pequeno');
  const form = d.querySelector('form');
  let salvo = false;
  const salvar = async (dados) => {
    if (salvo) return;
    salvo = true;
    await gravarConfig('perfil', dados);
    aoTerminar?.();
  };
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    await salvar(lerCampos(form));
    d.close();
    avisar('Pronto! Comece cadastrando um objetivo.');
  });
  // Fechar com Esc também conta como "pular": não pergunta de novo.
  d.addEventListener('close', () => salvar(perfil));
}
