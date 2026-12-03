/*
 * sw.js — service worker: permite abrir o app sem internet e sem o servidor.
 *
 * Estratégia "rede primeiro": quando o servidor está ligado, sempre pega a
 * versão mais nova dos arquivos (e atualiza a cópia guardada). Quando não
 * está, usa a cópia guardada. Os SEUS DADOS não passam por aqui: eles ficam
 * no IndexedDB (ver js/db.js).
 *
 * Ao adicionar um arquivo novo ao app, inclua-o em ARQUIVOS e aumente VERSAO.
 */
const VERSAO = 'prumo-v12';
const ARQUIVOS = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/estilo.css',
  'icones/icone.svg',
  'icones/icone-32.png',
  'icones/icone-192.png',
  'icones/icone-512.png',
  'icones/icone-maskable-192.png',
  'icones/icone-maskable-512.png',
  'icones/apple-touch-icon-180.png',
  'icones/apple-touch-icon-167.png',
  'icones/apple-touch-icon-152.png',
  'js/main.js',
  'js/db.js',
  'js/datas.js',
  'js/ui.js',
  'js/modelo.js',
  'js/checklist.js',
  'js/planejador.js',
  'js/backup.js',
  'js/perfil.js',
  'js/pesquisa.js',
  'js/leituras.js',
  'js/idiomas.js',
  'js/rotina.js',
  'js/lembretes.js',
  'js/edital.js',
  'js/questoes.js',
  'js/telas/questoes.js',
  'js/telas/importar.js',
  'js/telas/idiomas.js',
  'js/telas/rotina.js',
  'js/telas/lembretes.js',
  'js/telas/painel.js',
  'js/telas/leituras.js',
  'js/telas/ficha.js',
  'js/telas/pesquisa.js',
  'js/telas/projeto.js',
  'js/telas/contatos.js',
  'js/telas/objetivos.js',
  'js/telas/checklist.js',
  'js/telas/calendario.js',
  'js/telas/planejador.js',
  'js/telas/ajustes.js',
];

self.addEventListener('install', (evento) => {
  evento.waitUntil(
    caches.open(VERSAO)
      .then((cache) => cache.addAll(ARQUIVOS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (evento) => {
  // Apaga cópias de versões antigas.
  evento.waitUntil(
    caches.keys()
      .then((nomes) => Promise.all(nomes.filter((n) => n !== VERSAO).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

// Toque numa notificação (lembretes): traz o app para a frente na tela certa.
self.addEventListener('notificationclick', (evento) => {
  evento.notification.close();
  const rota = (evento.notification.data && evento.notification.data.rota) || '#/painel';
  evento.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((janelas) => {
      const janela = janelas[0];
      if (janela) {
        janela.postMessage({ tipo: 'abrir', rota });
        return janela.focus();
      }
      return self.clients.openWindow(`./${rota}`);
    }),
  );
});

self.addEventListener('fetch', (evento) => {
  const req = evento.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;

  evento.respondWith(
    fetch(req)
      .then((resposta) => {
        if (resposta.ok) {
          const copia = resposta.clone();
          caches.open(VERSAO).then((cache) => cache.put(req, copia));
        }
        return resposta;
      })
      .catch(() => caches.match(req, { ignoreSearch: true })
        .then((r) => r || caches.match('index.html'))),
  );
});
