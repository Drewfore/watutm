(function () {
  'use strict';

  const OPENFREEMAP_STYLE = 'https://tiles.openfreemap.org/styles/liberty';
  const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
  const NOMINATIM_REVERSE_URL = 'https://nominatim.openstreetmap.org/reverse';

  const map = new maplibregl.Map({
    container: 'map',
    style: OPENFREEMAP_STYLE,
    center: [0, 20],
    zoom: 1.6
  });

  map.addControl(new maplibregl.NavigationControl(), 'top-right');

  let marker = null;
  let mapReady = false;
  let pendingSelection = null;

  // DOM Elements
  const tabs = document.querySelectorAll('.tab');
  const modePanels = {
    place: document.getElementById('mode-place'),
    latlon: document.getElementById('mode-latlon')
  };
  const form = document.getElementById('lookup-form');
  const placeInput = document.getElementById('place-input');
  const placeSubmit = document.getElementById('place-submit');
  const placeResults = document.getElementById('place-results');
  const latInput = document.getElementById('lat-input');
  const lonInput = document.getElementById('lon-input');
  const errorMsg = document.getElementById('error-msg');

  const resultCard = document.getElementById('result-card');
  const resZoneLabel = document.getElementById('res-zone-label');
  const resEpsg = document.getElementById('res-epsg');
  const resPlaceName = document.getElementById('res-place-name');
  const resHemisphere = document.getElementById('res-hemisphere');
  const resMeridian = document.getElementById('res-meridian');
  const resUtmCoords = document.getElementById('res-utm-coords');
  const resLatLon = document.getElementById('res-latlon');
  const resNationalDatum = document.getElementById('res-national-datum');
  const resNationalProj = document.getElementById('res-national-proj');
  const clearResultBtn = document.getElementById('clear-result');

  let activeMode = 'place';
  let reverseGeocodeSeq = 0;

  function showError(msg) {
    errorMsg.textContent = msg;
    errorMsg.classList.remove('hidden');
  }

  function clearError() {
    errorMsg.textContent = '';
    errorMsg.classList.add('hidden');
  }

  function setMode(mode) {
    activeMode = mode;
    clearError();
    tabs.forEach((tab) => {
      const isSelected = tab.dataset.mode === mode;
      tab.classList.toggle('active', isSelected);
      tab.setAttribute('aria-selected', String(isSelected));
    });
    Object.entries(modePanels).forEach(([key, el]) => {
      el.classList.toggle('hidden', key !== mode);
    });
  }

  tabs.forEach((tab) => {
    tab.addEventListener('click', () => setMode(tab.dataset.mode));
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
    const bounds = UTM.getUtmZoneBounds(utm.zone, utm.hemisphere, utm.band);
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
    return `${Math.abs(lon)}° ${lon > 0 ? 'E' : 'W'}`;
  }

  function createMarkerElement() {
    const el = document.createElement('div');
    el.className = 'utm-marker';
    el.innerHTML = `
      <span class="utm-marker-pulse" aria-hidden="true"></span>
      <span class="utm-marker-dot" aria-hidden="true"></span>
    `;
    return el;
  }

  function applyNationalDatum(countryCode, countryName, utm) {
    const info = UTM.getNationalDatumInfo(countryCode, countryName, utm.zone, utm.hemisphere);
    resNationalDatum.textContent = info.datum;
    resNationalProj.textContent = info.projection;
  }

  async function lookupNationalDatum(lat, lon, utm, seq) {
    resNationalDatum.textContent = 'Looking up…';
    resNationalProj.textContent = 'Looking up…';
    try {
      const url = `${NOMINATIM_REVERSE_URL}?format=json&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&zoom=3&addressdetails=1`;
      const response = await fetch(url, {
        headers: { Accept: 'application/json' }
      });
      if (seq !== reverseGeocodeSeq) return;
      if (!response.ok) {
        throw new Error('Reverse geocode failed');
      }
      const data = await response.json();
      if (seq !== reverseGeocodeSeq) return;
      const addr = data && data.address ? data.address : {};
      applyNationalDatum(addr.country_code || '', addr.country || '', utm);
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
      utm = UTM.latLonToUtm(lat, lon);
    } catch (err) {
      showError(err.message);
      return;
    }

    // Update marker
    if (!marker) {
      marker = new maplibregl.Marker({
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
        zoom: Math.max(map.getZoom(), 6),
        essential: true
      });
    }

    // Update result card
    const hemiName = utm.hemisphere === 'N' ? 'North' : 'South';
    resZoneLabel.textContent = `Zone ${utm.zone}`;
    resEpsg.textContent = utm.epsg;
    resHemisphere.textContent = utm.band
      ? `${utm.label} (${hemiName}, Band ${utm.band})`
      : `${utm.label} (${hemiName})`;
    resMeridian.textContent = formatMeridian(utm.centralMeridian);
    resUtmCoords.textContent = `${utm.easting.toLocaleString()} E, ${utm.northing.toLocaleString()} N`;
    resLatLon.textContent = `${utm.lat.toFixed(5)}, ${utm.lon.toFixed(5)}`;

    if (options.placeName) {
      resPlaceName.textContent = options.placeName;
      resPlaceName.classList.remove('hidden');
    } else {
      resPlaceName.textContent = '';
      resPlaceName.classList.add('hidden');
    }

    resultCard.classList.remove('hidden');

    // Keep coordinate inputs synced for convenience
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

  // Click on map
  map.on('click', (e) => {
    placeResults.classList.add('hidden');
    selectLocation(e.lngLat.lat, e.lngLat.lng, { fly: false });
  });

  // Support pasting "val1, val2" into first coordinate input
  function handlePairPaste(firstInput, secondInput) {
    firstInput.addEventListener('paste', (e) => {
      const text = (e.clipboardData || window.clipboardData).getData('text');
      const parts = text.trim().split(/[\s,;]+/);
      if (parts.length === 2 && !Number.isNaN(Number(parts[0])) && !Number.isNaN(Number(parts[1]))) {
        e.preventDefault();
        firstInput.value = parts[0];
        secondInput.value = parts[1];
      }
    });
  }

  handlePairPaste(latInput, lonInput);

  async function searchPlace(query) {
    const trimmed = query.trim();
    if (!trimmed) {
      showError('Please enter a place name to search.');
      return;
    }

    placeSubmit.disabled = true;
    placeSubmit.textContent = '...';
    placeResults.innerHTML = '';
    placeResults.classList.add('hidden');

    try {
      const url = `${NOMINATIM_URL}?format=json&addressdetails=1&limit=5&q=${encodeURIComponent(trimmed)}`;
      const response = await fetch(url, {
        headers: { Accept: 'application/json' }
      });

      if (!response.ok) {
        throw new Error(`Geocoding service returned ${response.status}.`);
      }

      const results = await response.json();
      if (!Array.isArray(results) || results.length === 0) {
        showError(`No locations found for "${trimmed}".`);
        return;
      }

      // Select top result immediately
      const top = results[0];
      const topAddr = top.address || {};
      selectLocation(parseFloat(top.lat), parseFloat(top.lon), {
        fly: true,
        placeName: top.display_name,
        countryCode: topAddr.country_code || '',
        countryName: topAddr.country || ''
      });

      // If multiple results, show list to let user pick another match
      if (results.length > 1) {
        results.forEach((item) => {
          const li = document.createElement('li');
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.textContent = item.display_name;
          btn.addEventListener('click', () => {
            const addr = item.address || {};
            selectLocation(parseFloat(item.lat), parseFloat(item.lon), {
              fly: true,
              placeName: item.display_name,
              countryCode: addr.country_code || '',
              countryName: addr.country || ''
            });
            placeResults.classList.add('hidden');
          });
          li.appendChild(btn);
          placeResults.appendChild(li);
        });
        placeResults.classList.remove('hidden');
      }
    } catch (err) {
      showError(err.message || 'Failed to search for place.');
    } finally {
      placeSubmit.disabled = false;
      placeSubmit.textContent = 'Find';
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
      const lat = parseFloat(latInput.value.trim());
      const lon = parseFloat(lonInput.value.trim());
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        showError('Please enter valid numeric Latitude and Longitude values.');
        return;
      }
      if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
        showError('Latitude must be in [-90, 90] and Longitude in [-180, 180].');
        return;
      }
      selectLocation(lat, lon, { fly: true });
      return;
    }
  });
})();
