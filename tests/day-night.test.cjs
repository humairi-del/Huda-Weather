const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const T = require('../public/day-night.js');

test('auto theme follows sunrise and sunset in Huda', () => {
  const sunrise = 6 * 60 + 20, sunset = 17 * 60 + 55;
  assert.equal(T.themeForMinutes(5 * 60, sunrise, sunset), 'night');
  assert.equal(T.themeForMinutes(sunrise, sunrise, sunset), 'day');
  assert.equal(T.themeForMinutes(12 * 60, sunrise, sunset), 'day');
  assert.equal(T.themeForMinutes(sunset, sunrise, sunset), 'night');
  assert.equal(T.themeForMinutes(23 * 60, sunrise, sunset), 'night');
});

test('auto theme falls back to 06:00-18:00 without sun times', () => {
  assert.equal(T.themeForMinutes(359, null, null), 'night');
  assert.equal(T.themeForMinutes(360, null, null), 'day');
  assert.equal(T.themeForMinutes(1079, null, null), 'day');
  assert.equal(T.themeForMinutes(1080, null, null), 'night');
});

test('manual choice wins over the clock and cycles back to auto', () => {
  assert.equal(T.resolveTheme('day', 2 * 60, 380, 1075), 'day');
  assert.equal(T.resolveTheme('night', 12 * 60, 380, 1075), 'night');
  assert.equal(T.resolveTheme('auto', 12 * 60, 380, 1075), 'day');
  assert.equal(T.resolveTheme('nonsense', 2 * 60, 380, 1075), 'night');
  assert.equal(T.nextPref('auto'), 'day');
  assert.equal(T.nextPref('day'), 'night');
  assert.equal(T.nextPref('night'), 'auto');
});

test('arabic prayer times parse to minutes', () => {
  assert.equal(T.parseArabicTime('5:42 ص'), 342);
  assert.equal(T.parseArabicTime('12:15 م'), 735);
  assert.equal(T.parseArabicTime('6:03 م'), 1083);
  assert.equal(T.parseArabicTime('12:05 ص'), 5);
  assert.equal(T.parseArabicTime('—'), null);
});

function fixture(now) {
  const start = Math.floor(now / 3600000) * 3600000;
  const time = Array.from({ length: 48 }, (_, i) =>
    new Date(start + (i - 1) * 3600000 + 3 * 3600000).toISOString().slice(0, 16));
  return {
    current: { wind_gusts_10m: 20 },
    hourly: {
      time,
      temperature_2m: Array(48).fill(22),
      precipitation: Array(48).fill(0),
      wind_gusts_10m: Array(48).fill(25),
      weather_code: Array(48).fill(0)
    },
    engine: { dust: { hourly: { time: time.slice(0, 24), dust: Array(24).fill(10) } } }
  };
}
const NOW = Date.parse('2026-12-25T01:00:00Z'); // 04:00 in Huda

test('hazard strip stays hidden in ordinary weather', () => {
  assert.equal(T.hazardFromData(fixture(NOW), NOW), null);
  assert.equal(T.hazardFromData(null, NOW), null);
});

test('hazard strip shows severe dust, frost, heavy rain and strong gusts', () => {
  const dusty = fixture(NOW);
  dusty.engine.dust.hourly.dust[1] = 2273;
  assert.ok(T.hazardFromData(dusty, NOW).some(x => x.kind === 'dust'));

  const frosty = fixture(NOW);
  frosty.hourly.temperature_2m[3] = 1;
  assert.ok(T.hazardFromData(frosty, NOW).some(x => x.kind === 'frost'));

  const rainy = fixture(NOW);
  rainy.hourly.precipitation[5] = 12;
  assert.ok(T.hazardFromData(rainy, NOW).some(x => x.kind === 'rain'));

  const thundery = fixture(NOW);
  thundery.hourly.weather_code[5] = 95;
  assert.ok(T.hazardFromData(thundery, NOW).some(x => x.kind === 'thunder'));

  const gusty = fixture(NOW);
  gusty.hourly.wind_gusts_10m[4] = 56;
  const items = T.hazardFromData(gusty, NOW);
  assert.ok(items.some(x => x.kind === 'gust' && /56/.test(x.text)));
});

test('hazards older than a day do not raise the strip', () => {
  const d = fixture(NOW);
  d.hourly.temperature_2m[40] = -2; // beyond the next 24 hours
  d.hourly.wind_gusts_10m[40] = 90;
  assert.equal(T.hazardFromData(d, NOW), null);
});

test('next prayer and countdown wording', () => {
  const times = { fajr: 342, sunrise: 380, dhuhr: 735, asr: 920, maghrib: 1083, isha: 1160 };
  assert.deepEqual(T.nextPrayer(times, 300), { id: 'fajr', name: 'الفجر', at: 342, inMinutes: 42, tomorrow: false });
  assert.equal(T.nextPrayer(times, 1100).id, 'isha');
  const late = T.nextPrayer(times, 1200);
  assert.equal(late.id, 'fajr');
  assert.equal(late.tomorrow, true);
  assert.equal(late.inMinutes, 582);
  assert.equal(T.nextPrayer({}, 300), null);
  assert.equal(T.countdownText(42), 'بعد 42 دقيقة');
  assert.equal(T.countdownText(60), 'بعد ساعة');
  assert.equal(T.countdownText(130), 'بعد ساعتين و10 دقيقة');
});

test('page wires both identities without removing any section', () => {
  const html = fs.readFileSync('public/index.html', 'utf8');
  for (const id of ['themeToggle', 'alertCard', 'nextPrayer', 'modelAgreement',
    'current', 'tracking', 'prayer', 'stars', 'weatherMapHub', 'earthquakes', 'aboutSite']) {
    assert.ok(html.includes('id="' + id + '"'), id);
  }
  assert.match(html, /day-night\.css/);
  assert.match(html, /day-night\.js/);
  assert.match(html, /hada-theme-pref/);
  const css = fs.readFileSync('public/day-night.css', 'utf8');
  assert.match(css, /data-theme="day"/);
  assert.match(css, /data-theme="night"/);
  assert.match(css, /#tracking\{order:2\}/);
  assert.match(css, /#prayer\{order:3\}/);
});

test('desert dust is words and advice, never a raw number', () => {
  const C = require('../public/weather-core.js');
  assert.equal(C.dustLevel(3), 'لا غبار');
  assert.equal(C.dustLevel(10), 'خفيف');
  assert.equal(C.dustLevel(100), 'متوسط');
  assert.equal(C.dustLevel(2273), 'شديد');
  assert.match(C.dustAdvice('شديد'), /أغلقوا النوافذ/);
  assert.match(C.dustAdvice('لا غبار'), /لا غبار صحراوي/);
  const live = fs.readFileSync('public/live-weather.js', 'utf8');
  assert.doesNotMatch(live, /fmt\(dust\.value\)/);
  assert.doesNotMatch(live, /fmt\(uv\)/);
  const html = fs.readFileSync('public/index.html', 'utf8');
  assert.match(html, /<label>الغبار الصحراوي<\/label>/);
  assert.match(html, /من أين تأتي هذه الأرقام؟/);
  // PM2.5/PM10 are not in the current payload and must not be mixed in.
  assert.doesNotMatch(html, /PM2|PM10|الجزيئات الدقيقة/);
});
