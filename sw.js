const CACHE_NAME = 'mdp-shell-v28';

const APP_SHELL_FILES = [
  './',
  './index.html',
  './privacy.html',
  './manifest.webmanifest',
  './assets/icons/icon.svg',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/Manuale-My-Digital-Planner.pdf',
  './css/variables.css',
  './css/base.css',
  './css/components.css',
  './css/views.css',
  './js/app.js',
  './js/router.js',
  './js/core/utils.js',
  './js/core/db.js',
  './js/core/store.js',
  './js/core/backup.js',
  './js/core/csv.js',
  './js/core/driveSync.js',
  './js/core/geminiClient.js',
  './js/core/holidays.js',
  './js/core/nlParser.js',
  './js/core/notesImport.js',
  './js/core/speech.js',
  './js/core/recurrence.js',
  './js/core/notifications.js',
  './js/services/plannerService.js',
  './js/components/modal.js',
  './js/components/globalSearch.js',
  './js/components/toast.js',
  './js/components/miniCalendar.js',
  './js/views/dashboardView.js',
  './js/views/agendaView.js',
  './js/views/todoView.js',
  './js/views/shoppingView.js',
  './js/views/projectsView.js',
  './js/views/habitsView.js',
  './js/views/financeView.js',
  './js/views/notesView.js',
  './js/views/tripsView.js',
  './js/views/archiveView.js',
  './js/views/settingsView.js',
  './js/views/guideView.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(
        APP_SHELL_FILES.map((url) =>
          fetch(url, { cache: 'no-cache' }).then((res) => {
            if (res.ok) return cache.put(url, res);
          })
        )
      )
    )
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((oldKey) => caches.delete(oldKey))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(event.request, { cache: 'no-cache' })
      .then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200) {
          const copy = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return networkResponse;
      })
      .catch(() => caches.match(event.request))
  );
});
