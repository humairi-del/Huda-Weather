const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const C = require('../public/concise.js');

const day = (over = {}, dust) => ({
  daily: { time: ['2026-12-25'], temperature_2m_max: [23], temperature_2m_min: [9],
    precipitation_sum: [0], precipitation_probability_max: [2], ...over },
  engine: dust === undefined ? {} : { dust: { hourly: { dust: [dust] } } }
});

test('summary sentence: severe desert dust, no raw number', () => {
  const text = C.daySummary(day({}, 2273));
  assert.match(text, /غبار صحراوي شديد/);
  assert.doesNotMatch(text, /2273/);
});
test('summary sentence: frost and heavy rain warnings in plain words', () => {
  assert.match(C.daySummary(day({ temperature_2m_min: [2] })), /صقيع/);
  assert.match(C.daySummary(day({ precipitation_sum: [18], precipitation_probability_max: [90] })), /مطر غزير/);
});
test('summary sentence: calm day and missing data', () => {
  assert.match(C.daySummary(day()), /هادئة/);
  assert.equal(C.daySummary(null), '');
  assert.equal(C.daySummary({}), '');
});
test('concise page: four key cards, folded rest, no clutter', () => {
  const html = fs.readFileSync('public/index.html', 'utf8');
  assert.equal((html.match(/class="key-card"/g) || []).length, 4);
  assert.match(html, /class="key-card" id="bestRain"/);
  for (const id of ['daySummary', 'liveDust', 'liveWind', 'liveGust', 'bestRainValue', 'nextPrayer', 'weekToggle'])
    assert.ok(html.includes('id="' + id + '"'), id);
  assert.match(html, /<details class="card section-disclosure" id="prayer">/);
  assert.match(html, /<details class="card section-disclosure weather-map-hub" id="weatherMapHub">/);
  assert.match(html, /<details class="card section-disclosure" id="earthquakes"/);
  assert.doesNotMatch(html, /id="dailyStarSummary"|ad-banner|class="stats"/);
  assert.match(html, /concise\.css/); assert.match(html, /concise\.js/);
  // map iframe must not load until its folded section opens
  assert.match(html, /id="windyLiveMap"[^>]*data-src=/);
  assert.doesNotMatch(html, /id="windyLiveMap"[^>]* src=/);
  // sponsor stays, stars and install/alerts stay
  assert.match(html, /sponsor-albaqira/);
  assert.match(html, /id="star-thay"/); assert.match(html, /id="installApp"/);
  assert.match(html, /id="activateUnifiedAlerts"/);
});
