/**
 * UTM Zone & Coordinate Conversion Utilities (WGS84 & EPSG:3857)
 */
(function (root) {
  'use strict';

  // Capture built-ins at load time so later global/prototype tampering cannot affect calculations
  const _Math = Math;
  const _Number = Number;
  const _isFinite = Number.isFinite;
  const _isInteger = Number.isInteger;
  const _Object = Object;
  const _freeze = Object.freeze;
  const _defineProperty = Object.defineProperty;
  const _Error = Error;
  const _Set = Set;

  const WGS84_A = 6378137.0;
  const WGS84_F = 1 / 298.257223563;
  const WGS84_E2 = 2 * WGS84_F - WGS84_F * WGS84_F;
  const WGS84_EP2 = WGS84_E2 / (1 - WGS84_E2);
  const UTM_K0 = 0.9996;
  const WEB_MERCATOR_MAX_EXTENT = 20037508.342789244;

  const LAT_BANDS = 'CDEFGHJKLMNPQRSTUVWX';

  function degToRad(deg) {
    return (deg * _Math.PI) / 180;
  }

  function radToDeg(rad) {
    return (rad * 180) / _Math.PI;
  }

  function normalizeLon(lon) {
    if (!_isFinite(lon)) {
      throw new _Error('Longitude must be a finite number.');
    }
    let normalized = ((lon + 180) % 360 + 360) % 360 - 180;
    if (lon === 180 || (lon > 180 && normalized === -180)) {
      normalized = 180;
    }
    return normalized;
  }

  /**
   * Returns the UTM latitude band letter for a given WGS84 latitude,
   * or null if outside standard UTM bounds [-80, 84].
   */
  function getLatitudeBand(lat) {
    if (!_isFinite(lat)) {
      throw new _Error('Latitude must be a finite number.');
    }
    if (lat < -80 || lat > 84) {
      return null;
    }
    if (lat >= 72) {
      return 'X';
    }
    const index = _Math.floor((lat + 80) / 8);
    return LAT_BANDS.charAt(_Math.min(_Math.max(index, 0), LAT_BANDS.length - 1));
  }

  /**
   * Computes the UTM zone number (1-60) for WGS84 lat/lon,
   * including standard Norway and Svalbard exceptions.
   */
  function getUtmZoneNumber(lat, lon) {
    if (!_isFinite(lat) || !_isFinite(lon)) {
      throw new _Error('Latitude and longitude must be finite numbers.');
    }
    if (lat < -90 || lat > 90) {
      throw new _Error('Latitude must be between -90 and 90 degrees.');
    }
    const nLon = normalizeLon(lon);
    let zone = _Math.floor((nLon + 180) / 6) + 1;
    if (zone > 60) zone = 60;
    if (zone < 1) zone = 1;

    // Norway exception (zone 32V)
    if (lat >= 56.0 && lat < 64.0 && nLon >= 3.0 && nLon < 12.0) {
      zone = 32;
    }

    // Svalbard exceptions (zones 31X, 33X, 35X, 37X)
    if (lat >= 72.0 && lat < 84.0) {
      if (nLon >= 0.0 && nLon < 9.0) zone = 31;
      else if (nLon >= 9.0 && nLon < 21.0) zone = 33;
      else if (nLon >= 21.0 && nLon < 33.0) zone = 35;
      else if (nLon >= 33.0 && nLon < 42.0) zone = 37;
    }

    return zone;
  }

  /**
   * Converts WGS84 lat/lon to UTM details (zone, band, hemisphere, epsg, easting, northing).
   */
  function latLonToUtm(lat, lon) {
    if (!_isFinite(lat) || !_isFinite(lon)) {
      throw new _Error('Latitude and longitude must be finite numbers.');
    }
    if (lat < -90 || lat > 90) {
      throw new _Error('Latitude must be between -90 and 90 degrees.');
    }

    const nLon = normalizeLon(lon);
    const zone = getUtmZoneNumber(lat, nLon);
    const band = getLatitudeBand(lat);
    const hemisphere = lat >= 0 ? 'N' : 'S';
    const isPolar = lat < -80 || lat > 84;
    const epsg = isPolar ? null : (hemisphere === 'N' ? 32600 + zone : 32700 + zone);

    // Transverse Mercator projection (Snyder)
    const latRad = degToRad(lat);
    const lonRad = degToRad(nLon);
    const lonOrigin = (zone - 1) * 6 - 180 + 3;
    const lonOriginRad = degToRad(lonOrigin);

    const sinLat = _Math.sin(latRad);
    const cosLat = _Math.cos(latRad);
    const tanLat = _Math.tan(latRad);

    const N = WGS84_A / _Math.sqrt(1 - WGS84_E2 * sinLat * sinLat);
    const T = tanLat * tanLat;
    const C = WGS84_EP2 * cosLat * cosLat;
    const A = cosLat * (lonRad - lonOriginRad);

    const e4 = WGS84_E2 * WGS84_E2;
    const e6 = e4 * WGS84_E2;
    const M =
      WGS84_A *
      ((1 - WGS84_E2 / 4 - (3 * e4) / 64 - (5 * e6) / 256) * latRad -
        ((3 * WGS84_E2) / 8 + (3 * e4) / 32 + (45 * e6) / 1024) * _Math.sin(2 * latRad) +
        ((15 * e4) / 256 + (45 * e6) / 1024) * _Math.sin(4 * latRad) -
        ((35 * e6) / 3072) * _Math.sin(6 * latRad));

    const easting =
      UTM_K0 *
        N *
        (A +
          ((1 - T + C) * _Math.pow(A, 3)) / 6 +
          ((5 - 18 * T + T * T + 72 * C - 58 * WGS84_EP2) * _Math.pow(A, 5)) / 120) +
      500000.0;

    let northing =
      UTM_K0 *
      (M +
        N *
          tanLat *
          ((A * A) / 2 +
            ((5 - T + 9 * C + 4 * C * C) * _Math.pow(A, 4)) / 24 +
            ((61 - 58 * T + T * T + 600 * C - 330 * WGS84_EP2) * _Math.pow(A, 6)) / 720));

    if (lat < 0) {
      northing += 10000000.0;
    }

    return _freeze({
      zone,
      band,
      hemisphere,
      label: band ? `${zone}${band}` : `${zone}${hemisphere}`,
      epsg: epsg ? `EPSG:${epsg}` : 'Polar (UPS)',
      isPolar,
      centralMeridian: lonOrigin,
      easting: _Math.round(easting * 100) / 100,
      northing: _Math.round(northing * 100) / 100,
      lat,
      lon: nLon
    });
  }

  /**
   * Converts Web Mercator (EPSG:3857) X/Y meters to WGS84 lat/lon.
   */
  function webMercatorToLatLon(x, y) {
    if (!_isFinite(x) || !_isFinite(y)) {
      throw new _Error('Web Mercator X and Y must be finite numbers.');
    }
    if (_Math.abs(x) > WEB_MERCATOR_MAX_EXTENT || _Math.abs(y) > WEB_MERCATOR_MAX_EXTENT) {
      throw new _Error(
        `Web Mercator coordinates must be within ±${_Math.round(WEB_MERCATOR_MAX_EXTENT)} m.`
      );
    }

    const lon = radToDeg(x / WGS84_A);
    const lat = radToDeg(2 * _Math.atan(_Math.exp(y / WGS84_A)) - _Math.PI / 2);

    return _freeze({ lat, lon });
  }

  /**
   * Converts WGS84 lat/lon to Web Mercator (EPSG:3857) X/Y meters.
   */
  function latLonToWebMercator(lat, lon) {
    if (!_isFinite(lat) || !_isFinite(lon)) {
      throw new _Error('Latitude and longitude must be finite numbers.');
    }
    if (lat < -90 || lat > 90) {
      throw new _Error('Latitude must be between -90 and 90 degrees.');
    }
    const clampedLat = _Math.max(-85.05112878, _Math.min(85.05112878, lat));
    const nLon = normalizeLon(lon);
    const x = WGS84_A * degToRad(nLon);
    const y = WGS84_A * _Math.log(_Math.tan(_Math.PI / 4 + degToRad(clampedLat) / 2));
    return _freeze({
      x: _Math.round(x * 100) / 100,
      y: _Math.round(y * 100) / 100
    });
  }

  /**
   * Returns GeoJSON Polygon bounds for the UTM zone (and optional latitude band cell).
   */
  function getUtmZoneBounds(zone, hemisphere, band) {
    if (!_isInteger(zone) || zone < 1 || zone > 60) {
      throw new _Error('UTM zone must be an integer between 1 and 60.');
    }
    if (hemisphere !== 'N' && hemisphere !== 'S') {
      throw new _Error('Hemisphere must be "N" or "S".');
    }
    if (band !== undefined && band !== null && (typeof band !== 'string' || band.length !== 1 || LAT_BANDS.indexOf(band) < 0)) {
      throw new _Error('Invalid UTM latitude band.');
    }

    const west = (zone - 1) * 6 - 180;
    const east = west + 6;
    const south = hemisphere === 'N' ? 0 : -80;
    const north = hemisphere === 'N' ? 84 : 0;

    let cellSouth = south;
    let cellNorth = north;
    if (band) {
      if (band === 'X') {
        cellSouth = 72;
        cellNorth = 84;
      } else {
        const idx = LAT_BANDS.indexOf(band);
        if (idx >= 0) {
          cellSouth = -80 + idx * 8;
          cellNorth = cellSouth + 8;
        }
      }
    }

    return _freeze({
      zoneBox: _freeze([
        _freeze([west, south]),
        _freeze([east, south]),
        _freeze([east, north]),
        _freeze([west, north]),
        _freeze([west, south])
      ]),
      cellBox: _freeze([
        _freeze([west, cellSouth]),
        _freeze([east, cellSouth]),
        _freeze([east, cellNorth]),
        _freeze([west, cellNorth]),
        _freeze([west, cellSouth])
      ]),
      west,
      east,
      south,
      north,
      cellSouth,
      cellNorth
    });
  }

  const ETRS89_COUNTRIES = new _Set([
    'at', 'be', 'bg', 'ch', 'cz', 'de', 'dk', 'ee', 'es', 'fi', 'fr',
    'gb', 'gr', 'hr', 'hu', 'ie', 'it', 'lt', 'lu', 'lv', 'nl', 'no',
    'pl', 'pt', 'ro', 'se', 'si', 'sk'
  ]);

  /**
   * Returns nationally recognised datum and UTM-equivalent projection info
   * for a given ISO 3166-1 alpha-2 country code and UTM zone/hemisphere.
   */
  function getNationalDatumInfo(countryCode, countryName, zone, hemisphere) {
    if (!_isInteger(zone) || zone < 1 || zone > 60) {
      throw new _Error('UTM zone must be an integer between 1 and 60.');
    }
    if (hemisphere !== 'N' && hemisphere !== 'S') {
      throw new _Error('Hemisphere must be "N" or "S".');
    }
    const rawCode = typeof countryCode === 'string' ? countryCode.trim().toLowerCase() : '';
    const code = /^[a-z]{2}$/.test(rawCode) ? rawCode : '';
    const label = typeof countryName === 'string' && countryName.trim() ? countryName.trim() : 'Unknown';

    if (!code) {
      return _freeze({
        country: 'International Waters',
        datum: 'WGS 84 (EPSG:4326)',
        projection: `WGS 84 / UTM zone ${zone}${hemisphere}`
      });
    }

    if (code === 'au') {
      const epsg = zone >= 49 && zone <= 56 ? ` (EPSG:${7800 + zone})` : '';
      return _freeze({
        country: label,
        datum: 'GDA2020 (EPSG:7844)',
        projection: `GDA2020 / MGA Zone ${zone}${epsg}`
      });
    }

    if (code === 'us') {
      const epsg = hemisphere === 'N' && zone >= 1 && zone <= 23 ? ` (EPSG:${26900 + zone})` : '';
      return _freeze({
        country: label,
        datum: 'NAD83 (2011)',
        projection: `NAD83 / UTM zone ${zone}${hemisphere}${epsg}`
      });
    }

    if (code === 'ca') {
      const epsg = hemisphere === 'N' && zone >= 7 && zone <= 22 ? ` (EPSG:${26900 + zone})` : '';
      return _freeze({
        country: label,
        datum: 'NAD83(CSRS)',
        projection: `NAD83(CSRS) / UTM zone ${zone}${hemisphere}${epsg}`
      });
    }

    if (ETRS89_COUNTRIES.has(code)) {
      const epsg = zone >= 28 && zone <= 38 ? ` (EPSG:${25800 + zone})` : '';
      const extra = code === 'gb' ? ' · OSGB36 / BNG (EPSG:27700)' : '';
      return _freeze({
        country: label,
        datum: 'ETRS89 (EPSG:4258)',
        projection: `ETRS89 / UTM zone ${zone}N${epsg}${extra}`
      });
    }

    if (code === 'nz') {
      return _freeze({
        country: label,
        datum: 'NZGD2000 (EPSG:4167)',
        projection: `NZGD2000 / UTM zone ${zone}S · NZTM2000 (EPSG:2193)`
      });
    }

    if (code === 'jp') {
      const epsg = zone >= 51 && zone <= 55 ? ` (EPSG:${6637 + zone})` : '';
      return _freeze({
        country: label,
        datum: 'JGD2011 (EPSG:6668)',
        projection: `JGD2011 / UTM zone ${zone}N${epsg}`
      });
    }

    if (code === 'br') {
      return _freeze({
        country: label,
        datum: 'SIRGAS 2000 (EPSG:4674)',
        projection: `SIRGAS 2000 / UTM zone ${zone}${hemisphere}`
      });
    }

    if (code === 'cn') {
      return _freeze({
        country: label,
        datum: 'CGCS2000 (EPSG:4490)',
        projection: `CGCS2000 / Gauss-Kruger (6° zone ${zone})`
      });
    }

    if (code === 'za') {
      return _freeze({
        country: label,
        datum: 'Hartebeesthoek94 (EPSG:4148)',
        projection: `Hartebeesthoek94 / UTM zone ${zone}S`
      });
    }

    if (code === 'kr') {
      return _freeze({
        country: label,
        datum: 'KGD2002 (EPSG:4737)',
        projection: `KGD2002 / UTM zone ${zone}N`
      });
    }

    if (code === 'ar') {
      return _freeze({
        country: label,
        datum: 'POSGAR 2007 (EPSG:5340)',
        projection: `POSGAR 2007 / UTM zone ${zone}S`
      });
    }

    if (code === 'mx') {
      return _freeze({
        country: label,
        datum: 'ITRF2008 (EPSG:5332)',
        projection: `ITRF2008 / UTM zone ${zone}N`
      });
    }

    return _freeze({
      country: label,
      datum: `${label} · WGS 84 (ITRF aligned)`,
      projection: `WGS 84 / UTM zone ${zone}${hemisphere}`
    });
  }

  const api = _freeze({
    getLatitudeBand,
    getUtmZoneNumber,
    latLonToUtm,
    webMercatorToLatLon,
    latLonToWebMercator,
    getUtmZoneBounds,
    getNationalDatumInfo,
    normalizeLon
  });

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }

  const descriptor = _Object.getOwnPropertyDescriptor(root, 'UTM');
  if (!descriptor || descriptor.configurable) {
    _defineProperty(root, 'UTM', {
      value: api,
      writable: false,
      configurable: false,
      enumerable: true
    });
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
