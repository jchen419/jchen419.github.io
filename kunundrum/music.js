'use strict';

// The music library is intentionally user-supplied and is never bundled.
// Music tries to autoplay on load. Browsers usually block that until the page
// has been interacted with, so a blocked attempt is retried on the first gesture.
// A manual pause is not remembered: music autoplays on every load.
// On HTTP(S), retain one Blob URL (or in-flight fetch) per track for this page.
(() => {
  const tracks = [
    'ame_en_peine',
    'first_ray',
    'remain_calm',
    'star_gazer',
    'the_peak',
  ];
  const button = document.getElementById('music-toggle');
  const icon = document.getElementById('music-icon');
  const audio = document.getElementById('music-audio');
  if (!button || !icon || !audio) return;

  let index = 0, loadedIndex = -1, attempt = 0;
  let requested = false, unavailable = false;
  const path = name => `./Music/${name}.mp3`;
  const useBlobs = /^https?:$/.test(location.protocol) &&
    typeof fetch === 'function' && typeof URL.createObjectURL === 'function';
  // Values are either an in-flight Promise or its resolved URL. Retain the
  // Blob URLs until the document is destroyed (the browser releases them).
  // Do not revoke on pagehide: this page might be restored from the BFCache.
  const sources = new Map();
  function source(i) {
    const url = path(tracks[i]);
    if (!useBlobs) return url; // Direct playback from file://, without fetch.
    if (sources.has(i)) return sources.get(i);
    const pending = (async () => {
      const response = await fetch(url, {credentials:'same-origin'});
      // We need the entire file, not a partial media response.
      if (!response.ok || response.status !== 200) throw new Error('Music download failed: HTTP ' + response.status);
      const blob = await response.blob();
      if (!blob.size) throw new Error('Empty music file');
      const local = URL.createObjectURL(blob);
      sources.set(i, local);
      return local;
    })().catch(error => {
      sources.delete(i); // A failed download can be retried.
      throw error;
    });
    sources.set(i, pending);
    return pending;
  }
  function preloadNext() {
    if (useBlobs) Promise.resolve(source((index + 1) % tracks.length)).catch(() => {});
  }
  audio.loop = false; // Loop the playlist, not the individual track.

  // Icon geometry, not font glyphs: square-ended, serif-free pause bars.
  const icons = {
    play: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path d="M9 4v11.3A3.5 3.5 0 1 0 11 18.5V8h6V4Z" fill="currentColor"/></svg>',
    pause: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><rect x="6" y="5" width="4" height="14" rx="0.5" fill="currentColor"/><rect x="14" y="5" width="4" height="14" rx="0.5" fill="currentColor"/></svg>',
  };

  function label() {
    // While fetching, the pause control also cancels pending playback.
    icon.innerHTML = requested ? icons.pause : icons.play;
    button.setAttribute('aria-pressed', String(requested));
    const text = `${requested ? 'Pause' : 'Play'} music (M)`;
    button.setAttribute('aria-label', text);
    button.title = unavailable ? 'Music unavailable — check the Music/ folder' : text;
  }


  const gestureEvents = ['pointerdown', 'keydown'];
  let armed = false;
  function onGesture(event) {
    if (button.contains(event.target) || (event.type === 'keydown' && event.key.toLowerCase() === 'm')) return; // The toggle and the M shortcut handle themselves.
    void play();
  }
  function arm() {
    if (armed) return;
    armed = true;
    gestureEvents.forEach(name => document.addEventListener(name, onGesture, true));
  }
  function disarm() {
    if (!armed) return;
    armed = false;
    gestureEvents.forEach(name => document.removeEventListener(name, onGesture, true));
  }

  async function play() {
    const token = ++attempt, i = index;
    requested = true;
    unavailable = false;
    disarm();
    label();
    try {
      const src = source(i);
      // Cached URLs and file:// stay synchronous up to audio.play(), so a
      // user gesture can satisfy autoplay policy without another await.
      const url = typeof src === 'string' ? src : await src;
      if (token !== attempt || !requested) return;
      if (loadedIndex !== i) {
        loadedIndex = i;
        audio.src = url;
      }
      await audio.play();
      if (token !== attempt || !requested) return;
      disarm();
      preloadNext(); // Only preload one ahead, once playback actually begins.
    } catch (error) {
      if (token !== attempt || !requested) return;
      requested = false;
      if (error?.name === 'NotAllowedError') arm();
      else if (error?.name !== 'AbortError') unavailable = true;
    }
    label();
  }

  document.addEventListener('keydown', event => {
    if (event.key.toLowerCase() !== 'm' || event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    if (document.querySelector('dialog[open]') || event.target.isContentEditable || event.target.closest('input,textarea,select')) return;
    event.preventDefault();
    button.click();
  });

  button.addEventListener('click', () => {
    if (requested) {
      requested = false;
      ++attempt; // A pending fetch/play must not restart paused music.
      disarm();
      audio.pause();
      label();
    } else {
      void play();
    }
  });

  audio.addEventListener('ended', () => {
    if (!requested) return;
    index = (index + 1) % tracks.length;
    void play();
  });
  audio.addEventListener('pause', label);
  audio.addEventListener('play', label);
  audio.addEventListener('error', () => {
    if (!audio.error) return; // Ignore an obsolete event after switching source.
    ++attempt;
    requested = false;
    unavailable = true;
    disarm();
    label();
  });
  label();
  void play();
  // A gesture may arrive before the initial download finishes. Share the
  // pending request and attempt playback again; if the browser still denies
  // it, play() re-arms the ordinary first-gesture fallback.
  if (useBlobs) arm();
})();
