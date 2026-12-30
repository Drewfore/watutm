load('utm.js');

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

function assertApprox(actual, expected, tolerance, message) {
  if (Math.abs(actual - expected) > tolerance) {
    failed++;
    print(`FAIL: ${message} (expected ~${expected} ±${tolerance}, got ${actual})`);
  } else {
    passed++;
  }
}

function assertThrows(fn, message) {
  try {
    fn();
    failed++;
    print(`FAIL: ${message} (expected error to be thrown)`);
  } catch (e) {
    passed++;
  }
}

// 1. Standard cities
const sydney = UTM.latLonToUtm(-33.8688, 151.2093);
assertEqual(sydney.label, '56H', 'Sydney UTM label');
assertEqual(sydney.epsg, 'EPSG:32756', 'Sydney EPSG');
assertEqual(sydney.centralMeridian, 153, 'Sydney central meridian');
assertApprox(sydney.easting, 334370, 50, 'Sydney easting approx');
assertApprox(sydney.northing, 6250950, 50, 'Sydney northing approx');

const nyc = UTM.latLonToUtm(40.7128, -74.006);
assertEqual(nyc.label, '18T', 'NYC UTM label');
assertEqual(nyc.epsg, 'EPSG:32618', 'NYC EPSG');

const tokyo = UTM.latLonToUtm(35.6762, 139.6503);
assertEqual(tokyo.label, '54S', 'Tokyo UTM label');
assertEqual(tokyo.epsg, 'EPSG:32654', 'Tokyo EPSG');

const london = UTM.latLonToUtm(51.5074, -0.1278);
assertEqual(london.label, '30U', 'London UTM label');
assertEqual(london.epsg, 'EPSG:32630', 'London EPSG');

// 2. Antimeridian boundaries
assertEqual(UTM.latLonToUtm(0, -180).zone, 1, 'Lon -180 is Zone 1');
assertEqual(UTM.latLonToUtm(0, 180).zone, 60, 'Lon 180 is Zone 60');

// 3. Norway & Svalbard exceptions
const bergen = UTM.latLonToUtm(60.3913, 5.3221);
assertEqual(bergen.label, '32V', 'Bergen Norway exception 32V');
assertEqual(bergen.epsg, 'EPSG:32632', 'Bergen EPSG:32632');

const longyearbyen = UTM.latLonToUtm(78.2232, 15.6267);
assertEqual(longyearbyen.label, '33X', 'Svalbard exception 33X');
assertEqual(longyearbyen.epsg, 'EPSG:32633', 'Svalbard EPSG:32633');

// 4. Polar / UPS
const northPole = UTM.latLonToUtm(89.5, 10);
assertEqual(northPole.isPolar, true, 'North pole is polar');
assertEqual(northPole.epsg, 'Polar (UPS)', 'North pole EPSG');
assertEqual(northPole.band, null, 'North pole band is null');

// 5. Web Mercator (EPSG:3857) conversions
const origin = UTM.webMercatorToLatLon(0, 0);
assertApprox(origin.lat, 0, 1e-6, 'Mercator origin lat');
assertApprox(origin.lon, 0, 1e-6, 'Mercator origin lon');

const sydMerc = UTM.latLonToWebMercator(-33.8688, 151.2093);
const sydBack = UTM.webMercatorToLatLon(sydMerc.x, sydMerc.y);
assertApprox(sydBack.lat, -33.8688, 1e-4, 'Sydney Mercator round-trip lat');
assertApprox(sydBack.lon, 151.2093, 1e-4, 'Sydney Mercator round-trip lon');
assertEqual(UTM.latLonToUtm(sydBack.lat, sydBack.lon).label, '56H', 'Sydney Mercator -> UTM 56H');

// 6. Zone bounds
const bounds56H = UTM.getUtmZoneBounds(56, 'S', 'H');
assertEqual(bounds56H.west, 150, 'Zone 56 west');
assertEqual(bounds56H.east, 156, 'Zone 56 east');
assertEqual(bounds56H.cellSouth, -40, 'Band H south');
assertEqual(bounds56H.cellNorth, -32, 'Band H north');

// 7. National datum & UTM-equivalent projections
const auDatum = UTM.getNationalDatumInfo('au', 'Australia', 55, 'S');
assertEqual(auDatum.datum, 'GDA2020 (EPSG:7844)', 'Australia datum');
assertEqual(auDatum.projection, 'GDA2020 / MGA Zone 55 (EPSG:7855)', 'Australia MGA2020 projection');

const usDatum = UTM.getNationalDatumInfo('us', 'United States', 18, 'N');
assertEqual(usDatum.datum, 'NAD83 (2011)', 'US datum');
assertEqual(usDatum.projection, 'NAD83 / UTM zone 18N (EPSG:26918)', 'US NAD83 UTM projection');

const deDatum = UTM.getNationalDatumInfo('de', 'Germany', 32, 'N');
assertEqual(deDatum.datum, 'ETRS89 (EPSG:4258)', 'Germany ETRS89 datum');
assertEqual(deDatum.projection, 'ETRS89 / UTM zone 32N (EPSG:25832)', 'Germany ETRS89 UTM projection');

const jpDatum = UTM.getNationalDatumInfo('jp', 'Japan', 54, 'N');
assertEqual(jpDatum.datum, 'JGD2011 (EPSG:6668)', 'Japan JGD2011 datum');
assertEqual(jpDatum.projection, 'JGD2011 / UTM zone 54N (EPSG:6691)', 'Japan JGD2011 UTM projection');

const oceanDatum = UTM.getNationalDatumInfo('', '', 1, 'N');
assertEqual(oceanDatum.country, 'International Waters', 'Offshore fallback');

// 8. Validation errors
assertThrows(() => UTM.latLonToUtm(95, 0), 'Lat > 90 throws');
assertThrows(() => UTM.latLonToUtm(-91, 0), 'Lat < -90 throws');
assertThrows(() => UTM.latLonToUtm(NaN, 0), 'NaN lat throws');
assertThrows(() => UTM.latLonToUtm(0, Infinity), 'Infinity lon throws');
assertThrows(() => UTM.latLonToUtm('0', 0), 'String lat throws');
assertThrows(() => UTM.getLatitudeBand(NaN), 'getLatitudeBand(NaN) throws');
assertThrows(() => UTM.getLatitudeBand(null), 'getLatitudeBand(null) throws');
assertThrows(() => UTM.getLatitudeBand(Infinity), 'getLatitudeBand(Infinity) throws');
assertThrows(() => UTM.getUtmZoneNumber(NaN, 0), 'getUtmZoneNumber(NaN, 0) throws');
assertThrows(() => UTM.getUtmZoneNumber(91, 0), 'getUtmZoneNumber(91, 0) throws');
assertThrows(() => UTM.normalizeLon(NaN), 'normalizeLon(NaN) throws');
assertThrows(() => UTM.normalizeLon(Infinity), 'normalizeLon(Infinity) throws');
assertThrows(() => UTM.webMercatorToLatLon(30000000, 0), 'Out-of-bounds Mercator X throws');
assertThrows(() => UTM.latLonToWebMercator(91, 0), 'Out-of-bounds latLonToWebMercator throws');
assertThrows(() => UTM.getUtmZoneBounds(0, 'N'), 'Zone 0 bounds throws');
assertThrows(() => UTM.getUtmZoneBounds(61, 'N'), 'Zone 61 bounds throws');
assertThrows(() => UTM.getUtmZoneBounds(1.5, 'N'), 'Non-integer zone bounds throws');
assertThrows(() => UTM.getUtmZoneBounds(56, 'X'), 'Invalid hemisphere bounds throws');
assertThrows(() => UTM.getUtmZoneBounds(56, 'S', 'I'), 'Invalid band I throws');
assertThrows(() => UTM.getNationalDatumInfo('au', 'Australia', 0, 'S'), 'Invalid zone in datum throws');
assertThrows(() => UTM.getNationalDatumInfo('au', 'Australia', 55, 'Z'), 'Invalid hemisphere in datum throws');

// 9. Boundary & additional country datum coverage
assertEqual(UTM.getLatitudeBand(-80), 'C', 'Southmost band C');
assertEqual(UTM.getLatitudeBand(84), 'X', 'Northmost band X');
assertEqual(UTM.getLatitudeBand(-80.01), null, 'South polar band is null');
assertEqual(UTM.getLatitudeBand(84.01), null, 'North polar band is null');
assertEqual(UTM.normalizeLon(540), 180, 'normalizeLon(540) === 180');
assertEqual(UTM.normalizeLon(-180), -180, 'normalizeLon(-180) === -180');

const gbDatum = UTM.getNationalDatumInfo('GB', 'United Kingdom', 30, 'N');
assertEqual(gbDatum.datum, 'ETRS89 (EPSG:4258)', 'UK ETRS89 datum');
assertEqual(gbDatum.projection, 'ETRS89 / UTM zone 30N (EPSG:25830) · OSGB36 / BNG (EPSG:27700)', 'UK projection');

const nzDatum = UTM.getNationalDatumInfo('nz', 'New Zealand', 60, 'S');
assertEqual(nzDatum.datum, 'NZGD2000 (EPSG:4167)', 'NZ datum');

const badCodeDatum = UTM.getNationalDatumInfo({ evil: true }, 12345, 10, 'N');
assertEqual(badCodeDatum.country, 'International Waters', 'Non-string countryCode falls back safely');

// 10. Tamper-proofing checks
assertEqual(Object.isFrozen(UTM), true, 'UTM API object is frozen');
const utmDesc = Object.getOwnPropertyDescriptor(globalThis, 'UTM');
assertEqual(utmDesc.writable, false, 'globalThis.UTM is non-writable');
assertEqual(utmDesc.configurable, false, 'globalThis.UTM is non-configurable');

const origLatLonToUtm = UTM.latLonToUtm;
try {
  UTM.latLonToUtm = () => 'tampered';
} catch (_e) {
  // strict mode may throw
}
assertEqual(UTM.latLonToUtm, origLatLonToUtm, 'UTM.latLonToUtm cannot be overwritten');

try {
  globalThis.UTM = { hacked: true };
} catch (_e) {
  // strict mode may throw
}
assertEqual(UTM.latLonToUtm, origLatLonToUtm, 'globalThis.UTM cannot be reassigned');

assertEqual(Object.isFrozen(sydney), true, 'latLonToUtm result is frozen');
assertEqual(Object.isFrozen(bounds56H), true, 'getUtmZoneBounds result is frozen');
assertEqual(Object.isFrozen(bounds56H.zoneBox), true, 'zoneBox array is frozen');
assertEqual(Object.isFrozen(bounds56H.zoneBox[0]), true, 'zoneBox coordinate tuple is frozen');
assertEqual(Object.isFrozen(auDatum), true, 'getNationalDatumInfo result is frozen');

// Verify monkey-patching built-ins after load does not affect UTM
const origSin = Math.sin;
const origIsFinite = Number.isFinite;
try {
  Math.sin = () => 999999;
  Number.isFinite = () => false;
  const sydneyAfterTamper = UTM.latLonToUtm(-33.8688, 151.2093);
  assertEqual(sydneyAfterTamper.label, '56H', 'UTM unaffected by Math.sin / Number.isFinite tampering');
  assertApprox(sydneyAfterTamper.easting, 334370, 50, 'Sydney easting unaffected by Math.sin tampering');
} finally {
  Math.sin = origSin;
  Number.isFinite = origIsFinite;
}

print(`Tests finished: ${passed} passed, ${failed} failed.`);
if (failed > 0) {
  throw new Error(`${failed} test(s) failed.`);
}
