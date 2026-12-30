(function (root) {
  'use strict';

  const _Number = Number;
  const _isFinite = Number.isFinite;
  const _Object = Object;
  const _freeze = Object.freeze;
  const _hasOwn = Object.prototype.hasOwnProperty;
  const _Array = Array;
  const _Math = Math;
  const _encodeURIComponent = encodeURIComponent;

  const OPENFREEMAP_STYLE = 'https://tiles.openfreemap.org/styles/liberty';
  const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
  const NOMINATIM_REVERSE_URL = 'https://nominatim.openstreetmap.org/reverse';
  const FETCH_TIMEOUT_MS = 10000;
  const MAX_QUERY_LENGTH = 200;
  const MAX_PLACE_NAME_LENGTH = 300;
  const MAX_COUNTRY_NAME_LENGTH = 120;
  const STRICT_NUMBER_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;

  /**
   * Parses a string or finite number strictly; rejects trailing garbage, hex, Infinity, or empty strings.
   */
  function parseStrictNumber(value) {
    if (typeof value === 'number') {
      return _isFinite(value) ? value : NaN;
    }
    if (typeof value !== 'string') {
      return NaN;
    }
    const trimmed = value.trim();
    if (!STRICT_NUMBER_RE.test(trimmed)) {
      return NaN;
    }
    const num = _Number(trimmed);
    return _isFinite(num) ? num : NaN;
  }

  /**
   * Sanitizes a Nominatim address object against prototype pollution and unexpected types.
   */
  function sanitizeAddress(addr) {
    if (!addr || typeof addr !== 'object' || _Array.isArray(addr)) {
      return _freeze({ countryCode: '', countryName: '' });
    }
    const rawCode = _hasOwn.call(addr, 'country_code') && typeof addr.country_code === 'string'
      ? addr.country_code.trim().toLowerCase()
      : '';
    const countryCode = /^[a-z]{2}$/.test(rawCode) ? rawCode : '';
    const rawCountry = _hasOwn.call(addr, 'country') && typeof addr.country === 'string'
      ? addr.country.trim().slice(0, MAX_COUNTRY_NAME_LENGTH)
      : '';
    return _freeze({ countryCode, countryName: rawCountry });
  }

  /**
   * Validates and sanitizes a single Nominatim search result entry.
   */
  function sanitizeNominatimResult(item) {
    if (!item || typeof item !== 'object' || _Array.isArray(item)) {
      return null;
    }
    const lat = _hasOwn.call(item, 'lat') ? parseStrictNumber(item.lat) : NaN;
    const lon = _hasOwn.call(item, 'lon') ? parseStrictNumber(item.lon) : NaN;
    if (!_isFinite(lat) || !_isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      return null;
    }
    const rawName = _hasOwn.call(item, 'display_name') && typeof item.display_name === 'string'
      ? item.display_name.trim().slice(0, MAX_PLACE_NAME_LENGTH)
      : '';
    const address = sanitizeAddress(_hasOwn.call(item, 'address') ? item.address : null);
    return _freeze({
      lat,
      lon,
      displayName: rawName || `${lat.toFixed(5)}, ${lon.toFixed(5)}`,
      countryCode: address.countryCode,
      countryName: address.countryName
    });
  }

  function createApp(deps) {
    const doc = deps.document;
    const win = deps.window || root;
    const ml = deps.maplibregl;
    const utmLib = deps.UTM;
    const fetchFn = deps.fetch;
    const AbortCtrl = deps.AbortController !== undefined ? deps.AbortController : root.AbortController;
    const setTimeoutFn = deps.setTimeout || setTimeout;
    const clearTimeoutFn = deps.clearTimeout || clearTimeout;

    const map = new ml.Map({
      container: 'map',
      style: OPENFREEMAP_STYLE,
      center: [0, 20],
      zoom: 1.6
    });

    map.addControl(new ml.NavigationControl(), 'top-right');

    let marker = null;
    let mapReady = false;
    let pendingSelection = null;

    // DOM Elements
    const tabs = doc.querySelectorAll('.tab');
    const modePanels = _freeze({
      place: doc.getElementById('mode-place'),
      latlon: doc.getElementById('mode-latlon')
    });
    const form = doc.getElementById('lookup-form');
    const placeInput = doc.getElementById('place-input');
    const placeSubmit = doc.getElementById('place-submit');
    const placeResults = doc.getElementById('place-results');
    const latInput = doc.getElementById('lat-input');
    const lonInput = doc.getElementById('lon-input');
    const errorMsg = doc.getElementById('error-msg');

    const resultCard = doc.getElementById('result-card');
    const resZoneLabel = doc.getElementById('res-zone-label');
    const resEpsg = doc.getElementById('res-epsg');
    const resPlaceName = doc.getElementById('res-place-name');
    const resHemisphere = doc.getElementById('res-hemisphere');
    const resMeridian = doc.getElementById('res-meridian');
    const resUtmCoords = doc.getElementById('res-utm-coords');
    const resLatLon = doc.getElementById('res-latlon');
    const resNationalDatum = doc.getElementById('res-national-datum');
    const resNationalProj = doc.getElementById('res-national-proj');
    const clearResultBtn = doc.getElementById('clear-result');

    let activeMode = 'place';
    let reverseGeocodeSeq = 0;
    let searchSeq = 0;

    async function fetchJsonWithTimeout(url) {
      const controller = typeof AbortCtrl === 'function' ? new AbortCtrl() : null;
      const timerId = controller
        ? setTimeoutFn(() => controller.abort(), FETCH_TIMEOUT_MS)
        : null;
      try {
        const options = {
          headers: { Accept: 'application/json' }
        };
        if (controller) {
          options.signal = controller.signal;
        }
        const response = await fetchFn(url, options);
        if (!response || !response.ok) {
          const status = response && _isFinite(response.status) ? response.status : 'unknown';
          throw new Error(`Geocoding service returned ${status}.`);
        }
        return await response.json();
      } finally {
        if (timerId !== null) {
          clearTimeoutFn(timerId);
        }
      }
    }

    function showError(msg) {
      errorMsg.textContent = String(msg || 'An unexpected error occurred.');
      errorMsg.classList.remove('hidden');
    }

    function clearError() {
      errorMsg.textContent = '';
      errorMsg.classList.add('hidden');
    }

    function setMode(mode) {
      if (typeof mode !== 'string' || !_hasOwn.call(modePanels, mode)) {
        return;
      }
      activeMode = mode;
      clearError();
      tabs.forEach((tab) => {
        const isSelected = tab.dataset && tab.dataset.mode === mode;
        tab.classList.toggle('active', isSelected);
        tab.setAttribute('aria-selected', String(isSelected));
      });
      _Object.entries(modePanels).forEach(([key, el]) => {
        el.classList.toggle('hidden', key !== mode);
      });
    }

    tabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        if (tab.dataset && tab.dataset.mode) {
          setMode(tab.dataset.mode);
        }
      });
    });

    function ensureZoneLayers() {
      if (map.getSource('utm-zone')) return;

      map.addSource('utm-zone', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] }
      });

      map.addLayer({
        id: 'utm-zone-fill',
        type: 'fill',
        source: 'utm-zone',
        filter: ['==', ['get', 'kind'], 'zone'],
        paint: {
          'fill-color': '#0f766e',
          'fill-opacity': 0.08
        }
      });

      map.addLayer({
        id: 'utm-cell-fill',
        type: 'fill',
        source: 'utm-zone',
        filter: ['==', ['get', 'kind'], 'cell'],
        paint: {
          'fill-color': '#0f766e',
          'fill-opacity': 0.16
        }
      });

      map.addLayer({
        id: 'utm-zone-outline',
        type: 'line',
        source: 'utm-zone',
        filter: ['==', ['get', 'kind'], 'zone'],
        paint: {
          'line-color': '#0f766e',
          'line-width': 1.5,
          'line-dasharray': [4, 3]
        }
      });

      map.addLayer({
        id: 'utm-cell-outline',
        type: 'line',
        source: 'utm-zone',
        filter: ['==', ['get', 'kind'], 'cell'],
        paint: {
          'line-color': '#0a5852',
          'line-width': 2
        }
      });
    }

    map.on('load', () => {
      mapReady = true;
      ensureZoneLayers();
      if (pendingSelection) {
        updateZoneOverlay(pendingSelection.utm);
        pendingSelection = null;
      }
    });

    function updateZoneOverlay(utm) {
      if (!mapReady) {
        pendingSelection = { utm };
        return;
      }
      ensureZoneLayers();
      const bounds = utmLib.getUtmZoneBounds(utm.zone, utm.hemisphere, utm.band);
      const features = [
        {
          type: 'Feature',
          properties: { kind: 'zone' },
          geometry: { type: 'Polygon', coordinates: [bounds.zoneBox] }
        }
      ];

      if (utm.band) {
        features.push({
          type: 'Feature',
          properties: { kind: 'cell' },
          geometry: { type: 'Polygon', coordinates: [bounds.cellBox] }
        });
      }

      map.getSource('utm-zone').setData({
        type: 'FeatureCollection',
        features
      });
    }

    function formatMeridian(lon) {
      if (lon === 0) return '0°';
      return `${_Math.abs(lon)}° ${lon > 0 ? 'E' : 'W'}`;
    }

    function createMarkerElement() {
      const el = doc.createElement('div');
      el.className = 'utm-marker';
      el.innerHTML = `
        <span class="utm-marker-pulse" aria-hidden="true"></span>
        <span class="utm-marker-dot" aria-hidden="true"></span>
      `;
      return el;
    }

    function applyNationalDatum(countryCode, countryName, utm) {
      const info = utmLib.getNationalDatumInfo(countryCode, countryName, utm.zone, utm.hemisphere);
      resNationalDatum.textContent = info.datum;
      resNationalProj.textContent = info.projection;
    }

    async function lookupNationalDatum(lat, lon, utm, seq) {
      resNationalDatum.textContent = 'Looking up…';
      resNationalProj.textContent = 'Looking up…';
      try {
        const url = `${NOMINATIM_REVERSE_URL}?format=json&lat=${_encodeURIComponent(lat)}&lon=${_encodeURIComponent(lon)}&zoom=3&addressdetails=1`;
        const data = await fetchJsonWithTimeout(url);
        if (seq !== reverseGeocodeSeq) return;
        const addr = sanitizeAddress(data && typeof data === 'object' ? data.address : null);
        applyNationalDatum(addr.countryCode, addr.countryName, utm);
      } catch (_err) {
        if (seq !== reverseGeocodeSeq) return;
        resNationalDatum.textContent = 'Unavailable';
        resNationalProj.textContent = `WGS 84 / UTM zone ${utm.zone}${utm.hemisphere}`;
      }
    }

    function selectLocation(lat, lon, options = {}) {
      clearError();
      let utm;
      try {
        utm = utmLib.latLonToUtm(lat, lon);
      } catch (err) {
        showError(err.message);
        return;
      }

      if (!marker) {
        marker = new ml.Marker({
          element: createMarkerElement(),
          anchor: 'center'
        })
          .setLngLat([utm.lon, utm.lat])
          .addTo(map);
      } else {
        marker.setLngLat([utm.lon, utm.lat]);
      }

      updateZoneOverlay(utm);

      if (options.fly) {
        map.flyTo({
          center: [utm.lon, utm.lat],
          zoom: _Math.max(map.getZoom(), 6),
          essential: true
        });
      }

      const hemiName = utm.hemisphere === 'N' ? 'North' : 'South';
      resZoneLabel.textContent = `Zone ${utm.zone}`;
      resEpsg.textContent = utm.epsg;
      resHemisphere.textContent = utm.band
        ? `${utm.label} (${hemiName}, Band ${utm.band})`
        : `${utm.label} (${hemiName})`;
      resMeridian.textContent = formatMeridian(utm.centralMeridian);
      resUtmCoords.textContent = `${utm.easting.toLocaleString()} E, ${utm.northing.toLocaleString()} N`;
      resLatLon.textContent = `${utm.lat.toFixed(5)}, ${utm.lon.toFixed(5)}`;

      if (typeof options.placeName === 'string' && options.placeName.trim()) {
        resPlaceName.textContent = options.placeName.trim().slice(0, MAX_PLACE_NAME_LENGTH);
        resPlaceName.classList.remove('hidden');
      } else {
        resPlaceName.textContent = '';
        resPlaceName.classList.add('hidden');
      }

      resultCard.classList.remove('hidden');

      if (options.syncInputs !== false) {
        latInput.value = utm.lat.toFixed(6);
        lonInput.value = utm.lon.toFixed(6);
      }

      reverseGeocodeSeq += 1;
      if (options.countryCode !== undefined) {
        applyNationalDatum(options.countryCode, options.countryName || '', utm);
      } else {
        lookupNationalDatum(utm.lat, utm.lon, utm, reverseGeocodeSeq);
      }
    }

    function clearSelection() {
      searchSeq += 1;
      reverseGeocodeSeq += 1;
      pendingSelection = null;
      clearError();

      if (marker) {
        marker.remove();
        marker = null;
      }

      if (mapReady && map.getSource('utm-zone')) {
        map.getSource('utm-zone').setData({
          type: 'FeatureCollection',
          features: []
        });
      }

      placeInput.value = '';
      latInput.value = '';
      lonInput.value = '';
      placeResults.innerHTML = '';
      placeResults.classList.add('hidden');
      resultCard.classList.add('hidden');
    }

    clearResultBtn.addEventListener('click', clearSelection);

    map.on('click', (e) => {
      if (!e || !e.lngLat || !_isFinite(e.lngLat.lat) || !_isFinite(e.lngLat.lng)) {
        return;
      }
      searchSeq += 1;
      placeResults.classList.add('hidden');
      selectLocation(e.lngLat.lat, e.lngLat.lng, { fly: false });
    });

    function handlePairPaste(firstInput, secondInput) {
      firstInput.addEventListener('paste', (e) => {
        const clipboard = e.clipboardData || (win && win.clipboardData);
        if (!clipboard || typeof clipboard.getData !== 'function') return;
        const text = clipboard.getData('text');
        if (typeof text !== 'string') return;
        const parts = text.trim().split(/[\s,;]+/);
        if (parts.length === 2) {
          const first = parseStrictNumber(parts[0]);
          const second = parseStrictNumber(parts[1]);
          if (_isFinite(first) && _isFinite(second)) {
            e.preventDefault();
            firstInput.value = parts[0];
            secondInput.value = parts[1];
          }
        }
      });
    }

    handlePairPaste(latInput, lonInput);

    async function searchPlace(query) {
      const trimmed = typeof query === 'string' ? query.trim() : '';
      if (!trimmed) {
        showError('Please enter a place name to search.');
        return;
      }
      if (trimmed.length > MAX_QUERY_LENGTH) {
        showError(`Place name must be ${MAX_QUERY_LENGTH} characters or fewer.`);
        return;
      }

      searchSeq += 1;
      const mySeq = searchSeq;

      placeSubmit.disabled = true;
      placeSubmit.textContent = '...';
      placeResults.innerHTML = '';
      placeResults.classList.add('hidden');

      try {
        const url = `${NOMINATIM_URL}?format=json&addressdetails=1&limit=5&q=${_encodeURIComponent(trimmed)}`;
        const rawResults = await fetchJsonWithTimeout(url);
        if (mySeq !== searchSeq) return;

        if (!_Array.isArray(rawResults)) {
          throw new Error('Unexpected response from geocoding service.');
        }

        const results = rawResults.map(sanitizeNominatimResult).filter(Boolean);
        if (results.length === 0) {
          showError(`No locations found for "${trimmed}".`);
          return;
        }

        const top = results[0];
        selectLocation(top.lat, top.lon, {
          fly: true,
          placeName: top.displayName,
          countryCode: top.countryCode,
          countryName: top.countryName
        });

        if (results.length > 1) {
          results.forEach((item) => {
            const li = doc.createElement('li');
            const btn = doc.createElement('button');
            btn.type = 'button';
            btn.textContent = item.displayName;
            btn.addEventListener('click', () => {
              selectLocation(item.lat, item.lon, {
                fly: true,
                placeName: item.displayName,
                countryCode: item.countryCode,
                countryName: item.countryName
              });
              placeResults.classList.add('hidden');
            });
            li.appendChild(btn);
            placeResults.appendChild(li);
          });
          placeResults.classList.remove('hidden');
        }
      } catch (err) {
        if (mySeq !== searchSeq) return;
        const msg = err && err.name === 'AbortError'
          ? 'Geocoding request timed out.'
          : (err && err.message ? err.message : 'Failed to search for place.');
        showError(msg);
      } finally {
        if (mySeq === searchSeq) {
          placeSubmit.disabled = false;
          placeSubmit.textContent = 'Find';
        }
      }
    }

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      clearError();

      if (activeMode === 'place') {
        searchPlace(placeInput.value);
        return;
      }

      if (activeMode === 'latlon') {
        const lat = parseStrictNumber(latInput.value);
        const lon = parseStrictNumber(lonInput.value);
        if (!_isFinite(lat) || !_isFinite(lon)) {
          showError('Please enter valid numeric Latitude and Longitude values.');
          return;
        }
        if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
          showError('Latitude must be in [-90, 90] and Longitude in [-180, 180].');
          return;
        }
        selectLocation(lat, lon, { fly: true });
      }
    });

    return _freeze({
      getActiveMode: () => activeMode,
      setMode,
      selectLocation,
      clearSelection,
      searchPlace
    });
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = _freeze({
      createApp,
      parseStrictNumber,
      sanitizeAddress,
      sanitizeNominatimResult
    });
  }

  if (typeof document !== 'undefined' && typeof maplibregl !== 'undefined' && typeof UTM !== 'undefined') {
    createApp({
      document,
      window: typeof window !== 'undefined' ? window : root,
      maplibregl,
      UTM,
      fetch: typeof fetch === 'function' ? fetch.bind(root) : undefined
    });
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
