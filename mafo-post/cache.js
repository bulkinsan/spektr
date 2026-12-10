(() => {
  'use strict';
  const status = document.getElementById('cache-status');
  const retry = document.getElementById('cache-retry');
  const media = [...document.querySelectorAll('[data-media-key]')];
  const urls = new Map();
  let db;
  let busy = false;

  function openDatabase() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('showroom-media-cache', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('media');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('Закройте другие вкладки этой страницы и повторите.'));
    });
  }

  function read(key) {
    return new Promise((resolve, reject) => {
      const request = db.transaction('media').objectStore('media').get(key);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  function save(key, blob) {
    return new Promise((resolve, reject) => {
      const transaction = db.transaction('media', 'readwrite');
      transaction.objectStore('media').put(blob, key);
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error || new Error('Сохранение прервано.'));
    });
  }

  function show(element, blob) {
    const key = element.dataset.mediaKey;
    if (urls.has(key)) URL.revokeObjectURL(urls.get(key));
    const url = URL.createObjectURL(blob);
    urls.set(key, url);
    element.src = url;
    if (element.tagName === 'IMG') element.closest('a').href = url;
  }

  async function load() {
    if (busy) return;
    busy = true;
    retry.disabled = true;
    let saved = 0;
    let failed = 0;
    let loaded = 0;
    status.textContent = 'Проверяем сохранённые материалы…';
    try {
      db ||= await openDatabase();
      // First show every cached item; network failures must never delay cached media.
      const missing = [];
      for (const element of media) {
        const blob = await read(element.dataset.mediaKey);
        if (blob instanceof Blob && blob.size > 0) {
          show(element, blob);
          saved++;
        } else missing.push(element);
      }
      status.textContent = `В кеше: ${saved}/${media.length}.`;
      await Promise.all(missing.map(async element => {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 60000);
        try {
          const response = await fetch(element.dataset.remoteSrc, {
            signal: controller.signal, credentials: 'omit', mode: 'cors'
          });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const blob = await response.blob();
          const expected = element.tagName === 'VIDEO' ? 'video/' : 'image/';
          if (!blob.size || !blob.type.startsWith(expected)) throw new Error('Неожиданный формат медиа.');
          show(element, blob);
          loaded++;
          await save(element.dataset.mediaKey, blob);
          saved++;
        } catch (error) {
          failed++;
          console.warn('Не удалось загрузить или сохранить материал:', element.dataset.mediaKey, error);
        } finally {
          clearTimeout(timeout);
          status.textContent = `Сохранено для просмотра без сети: ${saved}/${media.length}.`;
        }
      }));
      if (saved === media.length) {
        status.textContent = 'Все 3 материала сохранены в браузере. Повторное открытие работает без VPN и интернета.';
      } else {
        status.textContent = `Сохранено: ${saved}/${media.length}. Не удалось загрузить или сохранить: ${failed}. Проверьте VPN и повторите. Материалы, не сохранённые в кеше, без сети недоступны.`;
        if (loaded && saved === 0) status.textContent += ' Разрешите браузеру хранение данных.';
      }
      retry.hidden = saved === media.length;
    } catch (error) {
      status.textContent = 'Кеш браузера недоступен. Откройте страницу в обычном окне Chrome или Edge и разрешите хранение данных. ' + error.message;
      retry.hidden = false;
    } finally {
      busy = false;
      retry.disabled = false;
    }
  }
  retry.addEventListener('click', load);
  load();
})();
