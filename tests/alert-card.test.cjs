'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const A = require('../public/alert-card.js');

// 2026-12-25 04:00 in Huda.
const NOW = Date.parse('2026-12-25T01:00:00Z');
function fixture() {
  const time = [];
  for (let i = 0; i < 72; i++) {
    const d = new Date(Date.parse('2026-12-25T00:00:00+03:00') + i * 3600000);
    time.push(new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Aden', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    }).format(d).replace(', ', 'T'));
  }
  return {
    hourly: {
      time,
      temperature_2m: Array(72).fill(20),
      apparent_temperature: Array(72).fill(19),
      relative_humidity_2m: Array(72).fill(30),
      precipitation: Array(72).fill(0),
      precipitation_probability: Array(72).fill(0),
      weather_code: Array(72).fill(0),
      wind_gusts_10m: Array(72).fill(20),
      wind_direction_10m: Array(72).fill(340)
    },
    engine: {
      dust: { hourly: { time: time.slice(), dust: Array(72).fill(5) } },
      models: [{ available: true }, { available: true }, { available: true }, { available: true }, { available: true }]
    }
  };
}
const kinds = r => r.items.map(x => x.kind);

test('quiet weather gives an empty, calm card', () => {
  const r = A.alertsFromData(fixture(), NOW);
  assert.deepEqual(r.items, []);
  assert.equal(A.alertsFromData(null, NOW), null);
});

test('cool below 15 is a gentle period with start, end and peak', () => {
  const d = fixture();
  d.hourly.temperature_2m[5] = 14; d.hourly.temperature_2m[6] = 12; d.hourly.temperature_2m[7] = 13;
  const r = A.alertsFromData(d, NOW);
  assert.deepEqual(kinds(r), ['cool']);
  assert.equal(r.items[0].severity, 2);
  assert.equal(r.items[0].peak, 12);
  assert.match(r.items[0].period, /من .* إلى .* بتوقيت هدى/);
  assert.ok(r.items[0].endAt > r.items[0].startAt);
});

test('short gaps merge into one cold period', () => {
  const d = fixture();
  d.hourly.temperature_2m[5] = 10; d.hourly.temperature_2m[8] = 9;
  const r = A.alertsFromData(d, NOW);
  assert.equal(r.items.filter(x => x.kind === 'cool').length, 1);
});

test('frost needs cold plus moist air; dry cold is severe cold, not frost', () => {
  const moist = fixture();
  moist.hourly.temperature_2m[6] = 1; moist.hourly.relative_humidity_2m[6] = 80;
  assert.ok(kinds(A.alertsFromData(moist, NOW)).includes('frost'));

  const dry = fixture();
  dry.hourly.temperature_2m[6] = 1; dry.hourly.relative_humidity_2m[6] = 20;
  const r = A.alertsFromData(dry, NOW);
  assert.ok(!kinds(r).includes('frost'));
  assert.ok(kinds(r).includes('severeCold'));
});

test('moderate model dust alone never raises an alarm', () => {
  const d = fixture();
  // Like the morning the owner rejected: high model value, ordinary wind.
  for (let i = 8; i < 14; i++) d.engine.dust.hourly.dust[i] = 1600;
  const r = A.alertsFromData(d, NOW);
  assert.ok(!kinds(r).includes('dust'));
  const note = r.items.find(x => x.kind === 'dustNote');
  assert.ok(note);
  assert.equal(note.severity, 1);
  assert.doesNotMatch(note.title + note.detail, /شديد|إنذار أحمر/);
});

test('real dust needs a very high value with strong northerly gusts', () => {
  const d = fixture();
  for (let i = 8; i < 11; i++) {
    d.engine.dust.hourly.dust[i] = 2200;
    d.hourly.wind_gusts_10m[i] = 45;
    d.hourly.wind_direction_10m[i] = 340;
  }
  const r = A.alertsFromData(d, NOW);
  const dust = r.items.find(x => x.kind === 'dust');
  assert.ok(dust);
  assert.match(dust.detail, /تتوقع النماذج/);
  assert.ok(!kinds(r).includes('dustNote'));

  const southerly = fixture();
  for (let i = 8; i < 11; i++) {
    southerly.engine.dust.hourly.dust[i] = 2200;
    southerly.hourly.wind_gusts_10m[i] = 45;
    southerly.hourly.wind_direction_10m[i] = 180;
  }
  assert.ok(!kinds(A.alertsFromData(southerly, NOW)).includes('dust'));
});

test('rain needs amount and probability together; drizzle stays quiet', () => {
  const d = fixture();
  d.hourly.precipitation[10] = 0.2; d.hourly.precipitation_probability[10] = 90;
  assert.ok(!kinds(A.alertsFromData(d, NOW)).includes('rain'));

  d.hourly.precipitation[10] = 3; d.hourly.precipitation[11] = 4;
  const r = A.alertsFromData(d, NOW);
  const rain = r.items.find(x => x.kind === 'rain');
  assert.ok(rain);
  assert.match(rain.detail, /ملم/);
  assert.match(rain.detail, /٪/);
});

test('storm gusts and thunder outrank a cool night', () => {
  const d = fixture();
  d.hourly.temperature_2m[6] = 12;
  d.hourly.wind_gusts_10m[9] = 65;
  d.hourly.weather_code[12] = 95;
  const r = A.alertsFromData(d, NOW);
  assert.equal(r.items[0].kind, 'thunder');
  assert.ok(kinds(r).includes('storm'));
  assert.ok(kinds(r).includes('cool'));
});

test('map layer follows the strongest alert and centres on Huda', () => {
  assert.equal(A.mapFor('rain').overlay, 'rain');
  assert.equal(A.mapFor('dust').overlay, 'wind');
  assert.equal(A.mapFor('frost').overlay, 'temp');
  assert.match(A.mapFor('none').src, /lat=14\.212599&lon=47\.161149/);
});

test('page has one alert card and no duplicate alert strip or list', () => {
  const html = fs.readFileSync('public/index.html', 'utf8');
  assert.equal((html.match(/id="alertCard"/g) || []).length, 1);
  assert.ok(!html.includes('id="hazardBar"'));
  assert.ok(!html.includes('id="weatherAlerts"'));
  assert.ok(!html.includes('id="smartWeatherAlerts"'));
  assert.match(html, /alert-card\.css/);
  assert.match(html, /alert-card\.js/);
  // The rest of the sections stay as they were.
  for (const id of ['current', 'tracking', 'prayer', 'stars', 'weatherMapHub', 'earthquakes', 'bestRain', 'dailyCalendar']) {
    assert.ok(html.includes('id="' + id + '"'), id);
  }
});
