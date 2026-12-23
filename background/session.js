'use strict';

// Chrome shares extension storage.session even in split mode. In a private
// context use the browser's off-the-record IndexedDB partition instead.
// This survives worker suspension, never falls back to the normal profile,
// and disappears with the last private window.
const DownloadSession = (() => {
  const isPrivate = chrome.extension?.inIncognitoContext === true;
  let database;
  async function access(mode, operation) {
    database ??= new Promise((resolve, reject) => {
      const request = indexedDB.open('private-download-session', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('entries');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result);
    });
    const db = await database;
    return new Promise((resolve, reject) => {
      const tx = db.transaction('entries', mode);
      const request = operation(tx.objectStore('entries'));
      tx.oncomplete = () => resolve(request?.result);
      tx.onabort = () => reject(tx.error);
    });
  }

  async function get(key) {
    return isPrivate ? access('readonly', store => store.get(key)) :
      (await chrome.storage.session.get(key))[key];
  }

  async function set(key, value) {
    if (!isPrivate) return chrome.storage.session.set({ [key]: value });
    await access('readwrite', store => store.put(value, key));
    if (key.startsWith('preview:')) {
      const channel = new BroadcastChannel(key);
      channel.postMessage(value);
      channel.close();
    }
  }

  function remove(...keys) {
    if (!isPrivate) return chrome.storage.session.remove(keys);
    return access('readwrite', store => keys.forEach(key => store.delete(key)));
  }

  function watchPreview(key, receive) {
    if (isPrivate) {
      const channel = new BroadcastChannel(key);
      channel.onmessage = event => receive(event.data);
      return () => channel.close();
    }
    const listener = (changes, area) => {
      if (area === 'session' && Object.hasOwn(changes, key)) receive(changes[key].newValue);
    };
    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
  }

  return { isPrivate, get, set, remove, watchPreview };
})();
