#!/usr/bin/env node
/**
 * Smoke test for the dsh-zoom-ui browser half.
 *
 * Runs the shipped client bundle against a minimal DOM stub: no browser, no
 * DeepSeek Harness, no dependencies. It pins the observable contract that the
 * shell relies on — the module registers under the package name, exposes
 * `apply`/`inject`, walks the zoom ladder on the documented chords, persists the
 * level, ignores unrelated chords, and cleans everything up on disposal.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const bundlePath = path.join(__dirname, '..', 'lib', 'client.js');
const source = fs.readFileSync(bundlePath, 'utf8');
const pkg = require('../package.json');

// --- DOM stub -------------------------------------------------------------
let registered;
const listeners = [];
const styleTags = [];
const rootStyle = new Map();

globalThis.window = {};
const window = globalThis.window;
window.addEventListener = (type, fn, capture) => listeners.push({ type, fn, capture });
window.removeEventListener = (type, fn, capture) => {
  const index = listeners.findIndex((l) => l.type === type && l.fn === fn && l.capture === capture);
  if (index >= 0) listeners.splice(index, 1);
};
window.dispatchEvent = () => {};

const store = new Map();
window.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => store.set(key, String(value)),
};

// Scheduled hide-timer of the zoom indicator; tests fire or flush it by hand.
let hideTimer;
window.setTimeout = (fn, _delay) => {
  hideTimer = fn;
  return 1;
};
window.clearTimeout = () => {
  hideTimer = undefined;
};
/** Fire the pending indicator hide-timer, if any. */
const fireHideTimer = () => {
  const fn = hideTimer;
  hideTimer = undefined;
  if (fn) fn();
};

const element = () => ({
  dataset: {},
  style: {},
  cssText: '',
  textContent: '',
  isConnected: false,
  remove() {
    this.isConnected = false;
  },
});

// Selectors the viewport patch asks about; tests mutate this set to model
// app surfaces mounting before or after the plugin attaches.
const present = new Set();

const rootChildren = [];
globalThis.document = {
  documentElement: {
    dataset: {},
    style: {
      setProperty: (name, value) => rootStyle.set(name, value),
      removeProperty: (name) => rootStyle.delete(name),
    },
    appendChild(child) {
      child.isConnected = true;
      rootChildren.push(child);
    },
  },
  head: {
    appendChild(tag) {
      tag.isConnected = true;
      styleTags.push(tag);
    },
  },
  createElement: element,
  querySelector: (selector) => (present.has(selector) ? {} : null),
};

// Minimal MutationObserver stub; tests fire the callback by hand.
const observers = [];
globalThis.MutationObserver = class {
  constructor(callback) {
    this.callback = callback;
    this.observing = false;
    this.disconnected = false;
    observers.push(this);
  }
  observe() {
    this.observing = true;
  }
  disconnect() {
    this.disconnected = true;
  }
};

window.__ModuleLoader__ = {
  load(entry) {
    registered = {
      id: entry.id,
      exports: entry.factory(() => {
        throw new Error('dsh-zoom-ui must not require another module');
      }),
    };
  },
};

// --- helpers --------------------------------------------------------------
/** The attached zoom-indicator element, if mounted (the stub array keeps dead nodes). */
const indicator = () =>
  rootChildren.find((child) => child.dataset?.pluginZoomUi === 'indicator' && child.isConnected);
/** Build a keydown-like event; `code` is what the handler matches on. */
const chord = (code, overrides = {}) => ({
  code,
  key: code,
  metaKey: true,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  defaultPrevented: false,
  stopImmediatePropagation() {
    this.propagationStopped = true;
  },
  preventDefault() {
    this.defaultPrevented = true;
  },
  ...overrides,
});

const press = (event) =>
  listeners
    .filter((listener) => listener.type === 'keydown')
    .forEach((listener) => listener.fn(event));

const zoom = () => window.__dshZoomUi.get();

// --- assertions -----------------------------------------------------------
eval(source);

assert.equal(registered.id, pkg.name, 'registration id must equal the package name');
assert.equal(typeof registered.exports.apply, 'function', 'client half must export apply()');
assert.ok(Array.isArray(registered.exports.inject), 'client half must export an inject array');

let dispose;
registered.exports.apply({
  effect(run) {
    dispose = run();
  },
});

assert.equal(zoom(), 1, 'default level is 100%');
assert.equal(rootStyle.has('zoom'), false, '100% must not set a zoom override');
assert.equal(styleTags.length, 1, 'one viewport-patch style tag is created');
assert.equal(document.documentElement.dataset.dshZoom, '1');

const zoomIn = chord('Equal');
press(zoomIn);
assert.equal(zoom(), 1.05, 'Cmd+= steps up in 5% steps');
assert.equal(store.get('dsh-zoom-ui:level'), '1.05', 'level is persisted');
assert.equal(zoomIn.defaultPrevented, true, 'the chord is consumed');
assert.equal(rootStyle.get('zoom'), '1.05', 'the root element carries the zoom');

press(chord('Equal'));
press(chord('Equal'));
assert.equal(zoom(), 1.15, 'the ladder keeps stepping');

press(chord('Minus'));
assert.equal(zoom(), 1.1, 'Cmd+- steps down');

press(chord('Digit0'));
assert.equal(zoom(), 1, 'Cmd+0 resets');
assert.equal(rootStyle.has('zoom'), false, 'reset removes the override');

press(chord('Equal', { altKey: true }));
assert.equal(zoom(), 1, 'Option+Cmd+= is ignored');

press(chord('KeyA'));
assert.equal(zoom(), 1, 'unrelated chords are ignored');

assert.deepEqual(
  window.__dshZoomUi.levels,
  Array.from({ length: 51 }, (_, i) => Number((0.5 + i * 0.05).toFixed(2))),
  'ladder walks 50–300% in 5% steps',
);
window.__dshZoomUi.set(1);
assert.equal(window.__dshZoomUi.step(1), 1.05, 'one chord press from 100% gives 105%');
assert.equal(window.__dshZoomUi.step(-2), 0.95, 'two presses back give 95%');

// A toast mounted lazily (after apply and the last level change) must receive
// its viewport patch on the next DOM mutation, without a manual chord press.
window.__dshZoomUi.set(1.5);
assert.equal(styleTags[0].textContent, '', 'no patch while no overlay surfaces exist');
present.add('._toast_l6cvn_6');
observers[0].callback([], observers[0]);
assert.ok(
  styleTags[0].textContent.includes('._toast_l6cvn_6'),
  'lazy-mounted overlay gets its patch from the mutation observer',
);
assert.ok(styleTags[0].textContent.includes('1.5'), 'the patch matches the active level');

dispose();
assert.equal(observers[0].disconnected, true, 'disposal disconnects the mutation observer');
assert.equal(rootStyle.has('zoom'), false, 'disposal drops the override');
assert.equal(rootStyle.has('--dsh-ui-zoom'), false, 'disposal drops the exposed scale');
assert.equal(styleTags[0].isConnected, false, 'disposal removes the patch tag');
assert.equal(window.__dshZoomUi, undefined, 'disposal removes the debug handle');

// --- zoom indicator -------------------------------------------------------
// Re-mount the client (the previous section disposed it): restoring the
// persisted level alone must NOT flash the pill.
registered.exports.apply({
  effect(run) {
    dispose = run();
  },
});
assert.equal(indicator(), undefined, 'no indicator flash on restore at startup');

// Normalize: jump to 100% (this flash arms a timer; let it elapse).
window.__dshZoomUi.set(1);
fireHideTimer();
assert.equal(indicator().style.opacity, '0', 'pill idle before the next press');

// A chord press flashes the pill with the new percentage…
press(chord('Equal'));
const pill = indicator();
assert.ok(pill, 'chord press mounts the indicator');
assert.equal(pill.textContent, '105%', 'the pill shows the new percentage');
assert.equal(pill.isConnected, true, 'the pill is attached to the document root');

// …a second press updates the pill in place…
press(chord('Minus'));
assert.equal(pill.textContent, '100%', 'a second press updates the pill in place');
assert.equal(pill.isConnected, true, 'the pill stays attached until the timer fires');

// …the hide timer fades it out…
fireHideTimer();
assert.equal(pill.style.opacity, '0', 'the hide timer fades the pill out');

// …and disposal removes the pill and cancels a pending timer.
press(chord('Equal'));
assert.ok(indicator(), 'pill is back after the next press');
dispose();
assert.equal(indicator(), undefined, 'disposal removes the pill');
assert.equal(
  rootChildren.filter((child) => child.isConnected).length,
  0,
  'disposal leaves no attached root children',
);

console.log('dsh-zoom-ui smoke test: ok');
