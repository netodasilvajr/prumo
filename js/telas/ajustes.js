/*
 * telas/ajustes.js — perfil (nome e tema), aparência (claro/escuro),
 * backup (exportar/importar JSON) e "adicionar objetivos de um arquivo".
 */
import { esc, avisar, confirmar, ICONES } from '../ui.js';
import { exportarBackup, lerArquivoBackup, aplicarBackup, resumo, lerArquivoObjetivos } from '../backup.js';
import { lerConfig, gravarConfig, listar, salvarVarios, novoId } from '../db.js';
import { lerPerfil, camposPerfil, lerCampos } from '../perfil.js';
import { normalizar } from '../modelo.js';
import { desenharCartao as desenharLembretes, ligarEventosLembretes } from './lembretes.js';

/** Aplica o tema: 'sistema', 'claro' ou 'escuro'. Guardado também no localStorage para abrir sem piscar. */
export function aplicarTema(tema) {
  if (tema === 'claro' || tema === 'escuro') document.documentElement.dataset.tema = tema;
  else delete document.documentElement.dataset.tema;
  try { localStorage.setItem('tema', tema); } catch { /* ignora */ }
}

export async function desenhar(el) {
  const tema = (() => { try { return localStorage.getItem('tema') || 'sistema'; } catch { return 'sistema'; } })();
  const ultimoBackup = await lerConfig('ultimoBackup');
  const perfil = await lerPerfil();
  const gabaritoAuto = Boolean(await lerConfig('gabarito-automatico'));

  el.innerHTML = `
    <header class="cabecalho">
      <div>
        <h1>Ajustes</h1>
        <p class="mudo">Perfil, lembretes, aparência e cópia de segurança dos seus dados.</p>
      </div>
    </header>

    <div class="grade">
      <section class="cartao">
        <h2>Perfil</h2>
        <form id="form-perfil" novalidate style="margin-top:8px">
          ${camposPerfil(perfil)}
          <div class="botoes" style="margin-top:12px"><button type="submit" class="botao primario">Salvar perfil</button></div>
        </form>
      </section>

      <section class="cartao le-cartao" id="lembretes" aria-label="Lembretes"></section>

      <section class="cartao">
        <h2>Aparência</h2>
        <p class="mudo pequeno" style="margin:4px 0 12px">"Sistema" acompanha o modo claro/escuro do aparelho.</p>
        <div class="botoes" role="radiogroup" aria-label="Tema">
          ${[['sistema', 'Sistema'], ['claro', 'Claro'], ['escuro', 'Escuro']].map(([v, r]) => `
            <button class="botao ${tema === v ? 'primario' : ''}" role="radio" aria-checked="${tema === v}" data-tema="${v}">${r}</button>`).join('')}
        </div>
      </section>

      <section class="cartao">
        <h2>Banco de questões</h2>
        <p class="mudo pequeno" style="margin:4px 0 12px">
          Por padrão, o gabarito e o comentário ficam ocultos até você tocar em “Ver resposta” em cada questão.
        </p>
        <label class="marcar"><input type="checkbox" id="gabarito-auto" ${gabaritoAuto ? 'checked' : ''}> Mostrar gabarito automaticamente</label>
      </section>

      <section class="cartao">
        <h2>Backup e transferência</h2>
        <p class="mudo pequeno" style="margin:4px 0 12px">
          Seus dados ficam só neste aparelho. Para levá-los a outro (PC, celular, tablet),
          exporte aqui, copie o arquivo e importe no outro aparelho.
          No iPhone e no iPad, escolha <strong>Salvar em Arquivos</strong> ao exportar.
          ${ultimoBackup ? `<br>Último backup exportado: <strong>${esc(new Date(ultimoBackup).toLocaleString('pt-BR'))}</strong>.` : ''}
        </p>
        <div class="botoes">
          <button class="botao primario" id="exportar">${ICONES.baixar} Exportar tudo (JSON)</button>
          <button class="botao" id="importar">${ICONES.subir} Importar backup…</button>
          <input type="file" id="arquivo" accept="application/json,.json" hidden>
        </div>
        <p class="pequeno" style="margin-top:12px;color:var(--alerta)">
          Atenção: importar <strong>substitui todos os dados</strong> deste aparelho pelos do arquivo.
        </p>
      </section>

      <section class="cartao">
        <h2>Adicionar objetivos de um arquivo</h2>
        <p class="mudo pequeno" style="margin:4px 0 12px">
          Acrescenta objetivos de um arquivo (de exemplo, de um colega ou de um backup)
          <strong>sem apagar nada</strong>. Objetivos que você já tem são ignorados.
        </p>
        <div class="botoes">
          <button class="botao" id="acrescentar">${ICONES.subir} Escolher arquivo…</button>
          <input type="file" id="arquivo-objetivos" accept="application/json,.json" hidden>
        </div>
      </section>

      <section class="cartao">
        <h2>Sobre o Prumo</h2>
        <p class="mudo pequeno" style="margin-top:4px">
          Funciona sem internet, sem conta e sem enviar nada para fora.
          Os dados ficam guardados no navegador deste aparelho; limpar os dados
          do navegador apaga o app — por isso, exporte backups com frequência.
        </p>
      </section>
    </div>`;

  // Lembretes (notificações do navegador)
  const cartaoLembretes = el.querySelector('#lembretes');
  await desenharLembretes(cartaoLembretes);
  ligarEventosLembretes(cartaoLembretes);
  // "#/ajustes/lembretes" abre Ajustes já no cartão dos lembretes.
  if (location.hash.split('/')[2] === 'lembretes') {
    setTimeout(() => cartaoLembretes.scrollIntoView({ block: 'start' }), 50);
  }

  // Banco de questões (mesma chave de telas/questoes.js)
  el.querySelector('#gabarito-auto').addEventListener('change', async (e) => {
    await gravarConfig('gabarito-automatico', e.target.checked);
    avisar(e.target.checked ? 'O gabarito vai aparecer junto com as questões.' : 'O gabarito fica oculto até você tocar em “Ver resposta”.', 3500);
  });

  // Perfil
  const formPerfil = el.querySelector('#form-perfil');
  formPerfil.addEventListener('submit', async (e) => {
    e.preventDefault();
    await gravarConfig('perfil', lerCampos(formPerfil));
    avisar('Perfil salvo.');
  });

  // Acrescentar objetivos (sem apagar nada)
  const entradaObj = el.querySelector('#arquivo-objetivos');
  el.querySelector('#acrescentar').addEventListener('click', () => entradaObj.click());
  entradaObj.addEventListener('change', async () => {
    const arquivo = entradaObj.files[0];
    entradaObj.value = '';
    if (!arquivo) return;
    try {
      const recebidos = await lerArquivoObjetivos(arquivo);
      const chave = (o) => [o.tipo || 'mestrado', o.nome, o.instituicao].map((x) => String(x || '').trim().toLowerCase()).join('|');
      const existentes = new Set((await listar('objetivos')).map(chave));
      const novos = recebidos.filter((o) => o && o.nome && !existentes.has(chave(o)));
      if (!novos.length) {
        avisar(`Nada a acrescentar: os ${recebidos.length} objetivos do arquivo já estão aqui.`, 4000);
        return;
      }
      const ok = await confirmar({
        titulo: 'Acrescentar objetivos?',
        texto: `${novos.length} objetivo(s) novo(s) serão acrescentados${recebidos.length > novos.length ? ` (${recebidos.length - novos.length} já existentes serão ignorados)` : ''}. Nada será apagado.`,
        botao: 'Acrescentar',
      });
      if (!ok) return;
      const agora = new Date().toISOString();
      await salvarVarios('objetivos', novos.map((o) => ({ ...normalizar(o), id: novoId(), criadoEm: agora, atualizadoEm: agora })));
      avisar(`${novos.length} objetivo(s) acrescentado(s).`);
    } catch (e) {
      avisar(e.message, 5000);
    }
  });

  // Tema
  el.querySelectorAll('[data-tema]').forEach((b) => b.addEventListener('click', () => {
    aplicarTema(b.dataset.tema);
    desenhar(el);
  }));

  // Exportar
  el.querySelector('#exportar').addEventListener('click', async () => {
    try {
      const r = await exportarBackup();
      if (!r) { avisar('Backup cancelado: nenhum arquivo foi salvo.', 3500); return; }
      await gravarConfig('ultimoBackup', new Date().toISOString());
      avisar(r.modo === 'compartilhado'
        ? `Backup pronto (${r.resumo}). Confira se ele ficou salvo onde você escolheu.`
        : `Backup exportado (${r.resumo}).`, 4500);
      desenhar(el);
    } catch (e) {
      avisar('Não foi possível exportar: ' + e.message, 5000);
    }
  });

  // Importar: escolher arquivo → conferir → confirmar → substituir
  const entrada = el.querySelector('#arquivo');
  el.querySelector('#importar').addEventListener('click', () => entrada.click());
  entrada.addEventListener('change', async () => {
    const arquivo = entrada.files[0];
    entrada.value = '';
    if (!arquivo) return;
    try {
      const pacote = await lerArquivoBackup(arquivo);
      const data = pacote.exportadoEm ? new Date(pacote.exportadoEm).toLocaleString('pt-BR') : 'data desconhecida';
      const ok = await confirmar({
        titulo: 'Substituir todos os dados?',
        texto: `O arquivo "${arquivo.name}" (exportado em ${data}) contém ${resumo(pacote.dados)}. `
          + 'Tudo o que está neste aparelho agora será apagado e trocado por ele. Isso não pode ser desfeito.',
        botao: 'Substituir',
        perigo: true,
      });
      if (!ok) return;
      await aplicarBackup(pacote);
      avisar('Backup importado.');
      desenhar(el);
    } catch (e) {
      avisar(e.message, 5000);
    }
  });
}
