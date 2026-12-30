// Mock CommonJS module to load app.js without browser globals
var module = { exports: {} };
load('utm.js');
load('app.js');

const {
  createApp,
  parseStrictNumber,
  sanitizeAddress,
  sanitizeNominatimResult
} = module.exports;

let passed = 0;
let failed = 0;

function assertEqual(actual, expected, message) {
  if (actual !== expected) {
    failed++;
    print(`FAIL: ${message} (expected ${expected}, got ${actual})`);
  } else {
    passed++;
  }
}

function assertTrue(cond, message) {
  if (!cond) {
    failed++;
    print(`FAIL: ${message} (expected truthy, got ${cond})`);
  } else {
    passed++;
  }
}

function createClassList(initial = []) {
  const set = new Set(initial);
  return {
    add: (...cls) => cls.forEach((c) => set.add(c)),
    remove: (...cls) => cls.forEach((c) => set.delete(c)),
    toggle: (c, force) => {
      if (force === undefined) {
        if (set.has(c)) {
          set.delete(c);
          return false;
        }
        set.add(c);
        return true;
      }
      if (force) set.add(c);
      else set.delete(c);
      return Boolean(force);
    },
    contains: (c) => set.has(c)
  };
}

function createMockElement(tag, id, initialClasses = [], dataset = {}) {
  const listeners = {};
  const attrs = {};
  const children = [];
  let _innerHTML = '';
  let _textContent = '';

  const el = {
    tagName: tag.toUpperCase(),
    id: id || '',
    value: '',
    disabled: false,
    type: '',
    dataset: { ...dataset },
    classList: createClassList(initialClasses),
    children,
    get innerHTML() {
      return _innerHTML;
    },
    set innerHTML(val) {
      _innerHTML = String(val);
      if (val === '') children.length = 0;
    },
    get textContent() {
      return _textContent;
    },
    set textContent(val) {
      _textContent = String(val);
    },
    setAttribute(name, val) {
      attrs[name] = String(val);
    },
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
    },
    appendChild(child) {
      children.push(child);
      return child;
    },
    addEventListener(type, fn) {
      if (!listeners[type]) listeners[type] = [];
      listeners[type].push(fn);
    },
    dispatchEvent(type, eventObj = {}) {
      const evt = {
        preventDefaultCalled: false,
        preventDefault() {
          this.preventDefaultCalled = true;
        },
        ...eventObj
      };
      (listeners[type] || []).forEach((fn) => fn(evt));
      return evt;
    }
  };
  return el;
}

function createTestHarness(fetchImpl) {
  const tabPlace = createMockElement('button', 'tab-place', ['tab', 'active'], { mode: 'place' });
  const tabLatLon = createMockElement('button', 'tab-latlon', ['tab'], { mode: 'latlon' });
  const tabEvil = createMockElement('button', 'tab-evil', ['tab'], { mode: '__proto__' });

  const elementsById = {
    'mode-place': createMockElement('div', 'mode-place', ['mode-fields']),
    'mode-latlon': createMockElement('div', 'mode-latlon', ['mode-fields', 'hidden']),
    'lookup-form': createMockElement('form', 'lookup-form'),
    'place-input': createMockElement('input', 'place-input'),
    'place-submit': createMockElement('button', 'place-submit'),
    'place-results': createMockElement('ul', 'place-results', ['place-results', 'hidden']),
    'lat-input': createMockElement('input', 'lat-input'),
    'lon-input': createMockElement('input', 'lon-input'),
    'error-msg': createMockElement('p', 'error-msg', ['error-msg', 'hidden']),
    'result-card': createMockElement('section', 'result-card', ['result-card', 'hidden']),
    'res-zone-label': createMockElement('div', 'res-zone-label'),
    'res-epsg': createMockElement('div', 'res-epsg'),
    'res-place-name': createMockElement('p', 'res-place-name', ['res-place-name', 'hidden']),
    'res-hemisphere': createMockElement('dd', 'res-hemisphere'),
    'res-meridian': createMockElement('dd', 'res-meridian'),
    'res-utm-coords': createMockElement('dd', 'res-utm-coords'),
    'res-latlon': createMockElement('dd', 'res-latlon'),
    'res-national-datum': createMockElement('dd', 'res-national-datum'),
    'res-national-proj': createMockElement('dd', 'res-national-proj'),
    'clear-result': createMockElement('button', 'clear-result')
  };

  const mockDocument = {
    querySelectorAll(selector) {
      if (selector === '.tab') return [tabPlace, tabLatLon, tabEvil];
      return [];
    },
    getElementById(id) {
      return elementsById[id] || null;
    },
    createElement(tag) {
      return createMockElement(tag, '');
    }
  };

  const mapListeners = {};
  const sources = {};
  const layers = [];
  const flyToCalls = [];
  let currentZoom = 1.6;
  const markers = [];

  const mockMapInstance = {
    addControl() {},
    on(event, fn) {
      if (!mapListeners[event]) mapListeners[event] = [];
      mapListeners[event].push(fn);
    },
    emit(event, payload) {
      (mapListeners[event] || []).forEach((fn) => fn(payload));
    },
    getSource(id) {
      return sources[id] || null;
    },
    addSource(id, spec) {
      sources[id] = {
        spec,
        data: spec.data,
        setData(nextData) {
          this.data = nextData;
        }
      };
    },
    addLayer(layer) {
      layers.push(layer);
    },
    getZoom() {
      return currentZoom;
    },
    flyTo(opts) {
      flyToCalls.push(opts);
      currentZoom = opts.zoom;
    }
  };

  const mockMapLibre = {
    Map: function () {
      return mockMapInstance;
    },
    NavigationControl: function () {},
    Marker: function (opts) {
      const m = {
        opts,
        lngLat: null,
        removed: false,
        added: false,
        setLngLat(ll) {
          this.lngLat = ll;
          return this;
        },
        addTo() {
          this.added = true;
          markers.push(this);
          return this;
        },
        remove() {
          this.removed = true;
        }
      };
      return m;
    }
  };

  const timers = [];
  class MockAbortController {
    constructor() {
      this.signal = { aborted: false };
    }
    abort() {
      this.signal.aborted = true;
    }
  }

  const app = createApp({
    document: mockDocument,
    window: {},
    maplibregl: mockMapLibre,
    UTM,
    fetch: fetchImpl,
    AbortController: MockAbortController,
    setTimeout: (fn, ms) => {
      const id = timers.length + 1;
      timers.push({ id, fn, ms, cleared: false });
      return id;
    },
    clearTimeout: (id) => {
      const t = timers.find((x) => x.id === id);
      if (t) t.cleared = true;
    }
  });

  return {
    app,
    tabPlace,
    tabLatLon,
    tabEvil,
    elementsById,
    map: mockMapInstance,
    sources,
    layers,
    flyToCalls,
    markers,
    timers
  };
}

// 1. No global leakage from app.js
assertEqual(typeof globalThis.createApp, 'undefined', 'app.js does not leak createApp to globalThis');

// 2. parseStrictNumber tests
assertEqual(parseStrictNumber('-33.8688'), -33.8688, 'parseStrictNumber negative decimal');
assertEqual(parseStrictNumber(' 151.2093 '), 151.2093, 'parseStrictNumber trimmed decimal');
assertEqual(parseStrictNumber('.5'), 0.5, 'parseStrictNumber leading dot');
assertTrue(Number.isNaN(parseStrictNumber('12.34abc')), 'parseStrictNumber rejects trailing letters');
assertTrue(Number.isNaN(parseStrictNumber('0x10')), 'parseStrictNumber rejects hex');
assertTrue(Number.isNaN(parseStrictNumber('Infinity')), 'parseStrictNumber rejects Infinity');
assertTrue(Number.isNaN(parseStrictNumber('')), 'parseStrictNumber rejects empty string');
assertTrue(Number.isNaN(parseStrictNumber(null)), 'parseStrictNumber rejects null');

// 3. sanitizeAddress & sanitizeNominatimResult tests
const cleanAddr = sanitizeAddress({ country_code: ' AU ', country: 'Australia' });
assertEqual(cleanAddr.countryCode, 'au', 'sanitizeAddress normalizes country_code');
assertEqual(cleanAddr.countryName, 'Australia', 'sanitizeAddress preserves country');
assertEqual(Object.isFrozen(cleanAddr), true, 'sanitizeAddress freezes result');

const badAddr = sanitizeAddress({ country_code: '123', country: ['array'] });
assertEqual(badAddr.countryCode, '', 'sanitizeAddress rejects non-alpha country_code');
assertEqual(badAddr.countryName, '', 'sanitizeAddress rejects non-string country');

assertEqual(sanitizeNominatimResult(null), null, 'sanitizeNominatimResult rejects null');
assertEqual(sanitizeNominatimResult([]), null, 'sanitizeNominatimResult rejects array');
assertEqual(sanitizeNominatimResult({ lat: '95', lon: '0' }), null, 'sanitizeNominatimResult rejects lat > 90');
assertEqual(sanitizeNominatimResult({ lat: '0', lon: '181' }), null, 'sanitizeNominatimResult rejects lon > 180');
assertEqual(sanitizeNominatimResult({ lat: '12abc', lon: '0' }), null, 'sanitizeNominatimResult rejects non-strict lat');

const validNom = sanitizeNominatimResult({
  lat: '-33.8688',
  lon: '151.2093',
  display_name: '<script>alert(1)</script>',
  address: { country_code: 'au', country: 'Australia' }
});
assertTrue(validNom !== null, 'sanitizeNominatimResult accepts valid entry');
assertEqual(validNom.lat, -33.8688, 'sanitizeNominatimResult parses lat');
assertEqual(validNom.countryCode, 'au', 'sanitizeNominatimResult extracts countryCode');

// 4. UI Mode switching & tamper protection
const h1 = createTestHarness(async () => ({
  ok: true,
  json: async () => ({ address: { country_code: 'au', country: 'Australia' } })
}));
h1.map.emit('load');
assertEqual(h1.app.getActiveMode(), 'place', 'Initial mode is place');

h1.tabLatLon.dispatchEvent('click');
assertEqual(h1.app.getActiveMode(), 'latlon', 'Clicking latlon tab switches mode');
assertEqual(h1.elementsById['mode-place'].classList.contains('hidden'), true, 'place panel hidden');
assertEqual(h1.elementsById['mode-latlon'].classList.contains('hidden'), false, 'latlon panel visible');

h1.tabEvil.dispatchEvent('click');
assertEqual(h1.app.getActiveMode(), 'latlon', 'Tampered __proto__ tab mode is ignored');

// 5. Lat/Lon validation & submission
h1.elementsById['lat-input'].value = '12.34abc';
h1.elementsById['lon-input'].value = '151.2093';
h1.elementsById['lookup-form'].dispatchEvent('submit');
assertEqual(h1.elementsById['error-msg'].classList.contains('hidden'), false, 'Invalid numeric lat shows error');
assertEqual(h1.markers.length, 0, 'Invalid lat does not create marker');

h1.elementsById['lat-input'].value = '95';
h1.elementsById['lon-input'].value = '0';
h1.elementsById['lookup-form'].dispatchEvent('submit');
assertEqual(h1.elementsById['error-msg'].classList.contains('hidden'), false, 'Out-of-range lat shows error');

// 6. Pair paste validation
const badPaste = h1.elementsById['lat-input'].dispatchEvent('paste', {
  clipboardData: { getData: () => '12abc, 34' }
});
assertEqual(badPaste.preventDefaultCalled, false, 'Invalid pair paste is ignored');

const goodPaste = h1.elementsById['lat-input'].dispatchEvent('paste', {
  clipboardData: { getData: () => '-33.8688, 151.2093' }
});
assertEqual(goodPaste.preventDefaultCalled, true, 'Valid pair paste calls preventDefault');
assertEqual(h1.elementsById['lat-input'].value, '-33.8688', 'Pair paste populates lat');
assertEqual(h1.elementsById['lon-input'].value, '151.2093', 'Pair paste populates lon');

// 7. Valid Lat/Lon submit
h1.elementsById['lookup-form'].dispatchEvent('submit');
assertEqual(h1.elementsById['error-msg'].classList.contains('hidden'), true, 'Valid lat/lon clears error');
assertEqual(h1.elementsById['result-card'].classList.contains('hidden'), false, 'Result card shown');
assertEqual(h1.elementsById['res-zone-label'].textContent, 'Zone 56', 'Zone 56 displayed');
assertEqual(h1.elementsById['res-epsg'].textContent, 'EPSG:32756', 'EPSG:32756 displayed');
assertEqual(h1.markers.length, 1, 'Marker created');
assertEqual(h1.sources['utm-zone'].data.features.length, 2, 'Zone and cell polygons updated');

// 8. Map click validation & Clear
h1.map.emit('click', { lngLat: { lat: NaN, lng: 0 } });
assertEqual(h1.elementsById['res-zone-label'].textContent, 'Zone 56', 'Invalid map click ignored');

h1.elementsById['clear-result'].dispatchEvent('click');
assertEqual(h1.elementsById['result-card'].classList.contains('hidden'), true, 'Clear hides result card');
assertEqual(h1.markers[0].removed, true, 'Clear removes marker');
assertEqual(h1.sources['utm-zone'].data.features.length, 0, 'Clear empties zone features');

// 9. Async Place Search, XSS safety, and Race Condition tests
async function runAsyncTests() {
  // 9a. Valid multi-result search with XSS payload in display_name
  const h2 = createTestHarness(async () => ({
    ok: true,
    json: async () => [
      {
        lat: '-33.8688',
        lon: '151.2093',
        display_name: '<img src=x onerror=alert(1)>',
        address: { country_code: 'au', country: 'Australia' }
      },
      {
        lat: '35.6762',
        lon: '139.6503',
        display_name: 'Tokyo, Japan',
        address: { country_code: 'jp', country: 'Japan' }
      }
    ]
  }));
  h2.map.emit('load');
  await h2.app.searchPlace('Sydney');

  assertEqual(h2.elementsById['res-zone-label'].textContent, 'Zone 56', 'Search selects top result');
  assertEqual(h2.elementsById['res-place-name'].textContent, '<img src=x onerror=alert(1)>', 'XSS string set as textContent');
  assertEqual(h2.elementsById['place-results'].classList.contains('hidden'), false, 'Multiple results list shown');
  assertEqual(h2.elementsById['place-results'].children.length, 2, 'Two result list items rendered');
  assertEqual(h2.elementsById['place-submit'].disabled, false, 'Submit button re-enabled');
  assertEqual(h2.elementsById['place-submit'].textContent, 'Find', 'Submit button text restored');

  // Click second result
  const secondBtn = h2.elementsById['place-results'].children[1].children[0];
  secondBtn.dispatchEvent('click');
  assertEqual(h2.elementsById['res-zone-label'].textContent, 'Zone 54', 'Clicking second result updates to Tokyo Zone 54');
  assertEqual(h2.elementsById['place-results'].classList.contains('hidden'), true, 'Results list hidden after click');

  // 9b. Query length limit
  await h2.app.searchPlace('a'.repeat(201));
  assertEqual(h2.elementsById['error-msg'].classList.contains('hidden'), false, 'Overlong query shows error');

  // 9c. Race condition: clearSelection() cancels in-flight searchPlace
  let resolveSlowFetch;
  const h3 = createTestHarness(() => new Promise((resolve) => {
    resolveSlowFetch = resolve;
  }));
  h3.map.emit('load');
  const pendingSearch = h3.app.searchPlace('SlowPlace');
  h3.app.clearSelection();
  resolveSlowFetch({
    ok: true,
    json: async () => [{ lat: '40.7128', lon: '-74.006', display_name: 'NYC' }]
  });
  await pendingSearch;
  assertEqual(h3.elementsById['result-card'].classList.contains('hidden'), true, 'Stale search response ignored after clearSelection');

  print(`App tests finished: ${passed} passed, ${failed} failed.`);
  if (failed > 0) {
    throw new Error(`${failed} app test(s) failed.`);
  }
}

runAsyncTests().catch((err) => {
  print(`FATAL: ${err && err.message ? err.message : err}`);
  throw err;
});
