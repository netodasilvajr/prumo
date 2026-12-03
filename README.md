<p align="center">
  <img src="icones/icone-192.png" alt="Ícone do Prumo" width="96" height="96">
</p>

<h1 align="center">Prumo</h1>

<p align="center">
  Organize qualquer objetivo de estudo — <strong>mestrado</strong>, <strong>doutorado</strong>, <strong>concursos</strong>, <strong>provas</strong> ou o que você quiser aprender.<br>
  Sem conta, sem login, funciona sem internet. Seus dados ficam só no seu aparelho.
</p>

<p align="center">
  <a href="https://netodasilvajr.github.io/prumo/"><strong>Abrir o Prumo</strong></a>
</p>

---

## O que é

O Prumo é um app para quem está se preparando para qualquer coisa e precisa enxergar tudo num
lugar só: prazos, documentos, matérias, leituras, questões e o que fazer em cada semana.

Serve para qualquer objetivo de estudo. Alguns exemplos:

| Objetivo | O que o Prumo organiza |
|---|---|
| **Pós-graduação** (mestrado, doutorado, especialização) | Instituição, linhas de pesquisa, docentes, idioma, prazos do edital, projeto de pesquisa e contato com orientadores. |
| **Concursos e provas** (concurso público, vestibular, OAB, certificações) | Edital, cargo, banca, matérias com peso, simulados e revisão espaçada das questões que você errou. |
| **Qualquer outro estudo** (um idioma, um curso, um assunto novo) | Metas, leituras, rotina e uma data-alvo, se você quiser. |

## O que dá para fazer

- **Painel** — a tela de abertura: próximos prazos com contagem regressiva, tarefas de hoje e da
  semana, revisões do dia e o progresso de cada objetivo.
- **Objetivos** — cadastro, busca e filtros. Com **Importar edital**, você pede a uma IA (como o
  Claude) para resumir o edital, cola o resultado no app e confere cada dado antes de gravar.
- **Calendário** — todos os prazos, provas e revisões, por mês, por dia ou em lista.
- **Checklist** — documentos, taxas, cartas e proficiência (pós-graduação); etapas e matérias
  do edital, assunto por assunto (concursos e provas).
- **Planejador** — monta as tarefas de cada semana de trás para frente a partir dos prazos, sem
  passar das horas por semana que você escolher. O que ficar para trás vai para as próximas semanas.
- **Pesquisa** — versões do projeto de pesquisa, ideias de recorte, feedback e os contatos com
  possíveis orientadores (com lembrete para cobrar a resposta).
- **Leituras** — lista do que ler e **fichamento** de cada texto (nos concursos, resumo por matéria).
- **Questões** — banco de questões (importado de arquivo), simulados com cronômetro, revisão
  espaçada e desempenho por matéria.
- **Idiomas** — provas de proficiência, nota-alvo e sessões de estudo.
- **Rotina** — metas pequenas para cada dia, sem tom de cobrança: dia livre não quebra nada.
- **Lembretes** — avisos do navegador para prazos e dias de estudo, no horário que você escolher.
- **Tema claro e escuro**, e telas que se ajustam ao computador, ao tablet (deitado ou em pé) e ao celular.

## Privacidade

- **Não tem conta nem login.** Ninguém além de você vê o que você cadastra.
- **Os dados ficam só no aparelho**, guardados pelo próprio navegador. Nada é enviado para
  servidores, e o app não usa análise de uso, anúncios nem fontes ou arquivos de outros sites.
- O site acima só **entrega o programa**. Depois da primeira abertura, o Prumo funciona sem internet.
- Cada aparelho tem os seus próprios dados. Para levar de um para outro, use o backup (veja abaixo).

## Como usar

### No celular, tablet ou computador (pelo site)

1. Abra **https://netodasilvajr.github.io/prumo/**.
2. Se quiser um ícone na tela de início, instale o app:
   - **Android (Chrome):** menu **⋮** → **Instalar app**.
   - **iPhone e iPad (Safari):** botão **Compartilhar** → **Adicionar à Tela de Início**.
   - **Computador (Chrome ou Edge):** ícone de instalar na barra de endereço.
3. Na primeira vez, o app pergunta seu nome e seu tema de estudo (os dois são opcionais).

No iPhone e no iPad, abra o Prumo sempre pelo ícone da Tela de Início: o app instalado e o
Safari guardam dados separados.

### No computador, sem depender do site

Também dá para rodar o Prumo inteiro no próprio computador:

1. Instale o [Node.js](https://nodejs.org) (versão **LTS**).
2. Peça o pacote `Prumo.zip` a quem compartilhou o app com você e descompacte numa pasta.
3. Dê dois cliques em `Abrir App.bat`. O navegador abre em `http://127.0.0.1:4817`.

Esse servidor só atende o próprio computador: nada fica exposto na rede.

## Backup

Como os dados ficam no navegador, **limpar os dados de navegação ou apagar o app instalado
apaga tudo**. Faça uma cópia de vez em quando:

- **Salvar:** Ajustes → **Exportar tudo (JSON)**. Sai um arquivo como `prumo-backup_2026-12-05_18h30.json`.
- **Restaurar:** Ajustes → **Importar backup…** e escolha o arquivo (isso substitui o que está no aparelho).
- **Juntar objetivos de outro arquivo sem apagar os seus:** Ajustes → **Adicionar objetivos de um arquivo**.

## Como é feito

Para quem tiver curiosidade:

- HTML, CSS e JavaScript puros, sem bibliotecas externas e sem etapa de compilação.
- Os dados ficam no **IndexedDB** do navegador.
- É um **PWA**: o `sw.js` guarda uma cópia do app para funcionar offline e busca a versão nova
  quando há internet.

```
index.html             página principal
manifest.webmanifest   nome, ícones e cores para instalar como app
sw.js                  funcionamento offline
css/                   visual (tema claro e escuro)
js/                    as telas e a lógica do app
icones/                ícones do app
```
