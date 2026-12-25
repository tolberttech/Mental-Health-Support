// Everything works without this file. It only adds extras.
(function () {
  'use strict';
  var $ = function (s, el) { return (el || document).querySelector(s); };
  var each = function (s, fn) { Array.prototype.forEach.call(document.querySelectorAll(s), fn); };

  // Leave fast: go now, log out in the background.
  each('.leave', function (a) {
    a.addEventListener('click', function (e) {
      if (!navigator.sendBeacon || !navigator.sendBeacon('/leave')) return;
      e.preventDefault();
      document.documentElement.style.display = 'none';
      location.replace('https://www.google.com/');
    });
  });
  // Do not show private pages from memory when someone presses Back.
  window.addEventListener('pageshow', function (e) { if (e.persisted) location.reload(); });

  var bar = $('.offline');
  function online() { bar.hidden = navigator.onLine; }
  window.addEventListener('online', online); window.addEventListener('offline', online); online();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').then(function () { return navigator.serviceWorker.ready; }).then(function (r) {
      var c = navigator.connection;
      if (!(c && c.saveData)) r.active.postMessage('save');
    }).catch(function () {});
  }

  // Do not lose a filled form when there is no internet.
  each('form[data-keep]', function (f) {
    f.addEventListener('submit', function (e) {
      if (navigator.onLine) return;
      e.preventDefault();
      var p = $('.problem', f) || f.appendChild(document.createElement('p'));
      p.className = 'problem'; p.setAttribute('role', 'alert');
      p.textContent = 'No internet right now. Your answers are still here. Try again when you are connected.';
    });
  });

  // Listen to a lesson with the phone's own voice. Uses no data on most phones.
  var article = $('[data-listen]');
  if (article && 'speechSynthesis' in window) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'plain'; b.textContent = 'Listen';
    var stop = function () { speechSynthesis.cancel(); b.textContent = 'Listen'; };
    b.addEventListener('click', function () {
      if (b.textContent !== 'Listen') return stop();
      b.textContent = 'Stop';
      var parts = article.querySelectorAll('h1,h2,p,li');
      Array.prototype.forEach.call(parts, function (el, i) {
        var u = new SpeechSynthesisUtterance(el.textContent);
        u.lang = 'en'; u.rate = 0.9;
        if (i === parts.length - 1) u.onend = stop;
        speechSynthesis.speak(u);
      });
    });
    article.parentNode.insertBefore(b, article);
    window.addEventListener('pagehide', stop); stop();
  }

  // Staff inbox refreshes itself.
  var refresh = $('[data-refresh]');
  if (refresh) setInterval(function () { if (!document.hidden && navigator.onLine) location.replace('/inbox?auto=1'); }, refresh.dataset.refresh * 1000);

  // Chat: fetch new messages quietly, and never lose words on a failed send.
  var chat = $('.chat');
  if (!chat || !window.fetch) return;
  function lastId() { var l = chat.lastElementChild; return l ? l.dataset.id : 0; }
  var busy = false;
  function poll() {
    if (busy) return Promise.resolve();
    busy = true;
    return fetch(chat.dataset.poll + '?after=' + lastId(), { credentials: 'same-origin' }).then(function (r) {
      if (r.status === 401) { location.href = '/login'; return ''; }
      return r.ok ? r.text() : '';
    }).then(function (t) { if (t) chat.insertAdjacentHTML('beforeend', t); }).catch(function () {}).then(function () { busy = false; });
  }
  setInterval(function () { if (!document.hidden && navigator.onLine) poll(); }, 20000);
  var form = $('form[data-chat]');
  if (!form) return;
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var button = $('button', form), box = $('textarea', form), fail = $('.problem', form);
    if (!box.value.trim()) return;
    button.disabled = true; button.textContent = 'Sending…'; fail.hidden = true;
    fetch(form.action, { method: 'POST', credentials: 'same-origin', headers: { 'X-Fragment': '1' }, body: new URLSearchParams([['nonce', form.nonce.value], ['text', box.value]]) }).then(function (r) {
      if (r.status === 401) { fail.textContent = 'You were logged out. Copy your words, then log in again.'; throw 0; }
      if (!r.ok) throw 0;
      // Following the redirect shows the message, and the emergency steps if they are needed.
      box.value = '';
      location.replace(r.url);
    }).catch(function () { fail.hidden = false; }).then(function () { button.disabled = false; button.textContent = 'Send'; });
  });
}());
