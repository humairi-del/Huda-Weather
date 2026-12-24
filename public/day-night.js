/* Hada Weather — day/night identity, hazard strip and prayer countdown.
   Presentation only: reads the validated weather event, never fetches data,
   never sends notifications and never changes production settings. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.HadaDayNight = factory();
})(typeof window === 'undefined' ? globalThis : window, function () {
  'use strict';
  const ZONE = 'Asia/Aden';
  const PREF_KEY = 'hada-theme-pref';
  const finite = v => typeof v === 'number' && Number.isFinite(v);

  /* ---- theme decision (pure, tested) ---- */
  // Minutes since midnight in Huda. Day runs sunrise..sunset when both are
  // known; otherwise a fixed 06:00-18:00 village window is used.
  function themeForMinutes(minutes, sunrise, sunset) {
    const start = finite(sunrise) ? sunrise : 360;
    const end = finite(sunset) && sunset > start ? sunset : 1080;
    return minutes >= start && minutes < end ? 'day' : 'night';
  }
  function resolveTheme(pref, minutes, sunrise, sunset) {
    if (pref === 'day' || pref === 'night') return pref;
    return themeForMinutes(minutes, sunrise, sunset);
  }
  function nextPref(pref) {
    return pref === 'day' ? 'night' : pref === 'night' ? 'auto' : 'day';
  }
  // Prayer times are rendered as e.g. "5:42 ص" / "6:03 م".
  function parseArabicTime(text) {
    const m = String(text || '').match(/(\d{1,2}):(\d{2})\s*(ص|م)/);
    if (!m) return null;
    let h = Number(m[1]) % 12;
    if (m[3] === 'م') h += 12;
    return h * 60 + Number(m[2]);
  }

  /* ---- hazard strip (pure, tested) ---- */
  // Only real danger reaches the top strip; ordinary weather stays quiet.
  // Thresholds are presentation choices for Shabwa, not official warnings.
  function hazardFromData(d, now) {
    if (!d || !d.hourly || !Array.isArray(d.hourly.time)) return null;
    const at = finite(now) ? now : Date.now();
    const stamp = s => Date.parse(s + '+03:00');
    const h = d.hourly;
    let frost = null, rain24 = 0, rainHour = 0, gust = 0, thunder = false;
    for (let i = 0; i < h.time.length; i++) {
      const t = stamp(h.time[i]);
      if (!Number.isFinite(t) || t + 3600000 <= at || t > at + 24 * 3600000) continue;
      const temp = h.temperature_2m?.[i];
      if (finite(temp) && (frost === null || temp < frost)) frost = temp;
      const rain = h.precipitation?.[i];
      if (finite(rain) && rain > 0) { rain24 += rain; if (rain > rainHour) rainHour = rain; }
      const g = h.wind_gusts_10m?.[i];
      if (finite(g) && g > gust) gust = g;
      if ([95, 96, 99].includes(h.weather_code?.[i])) thunder = true;
    }
    const currentGust = d.current?.wind_gusts_10m;
    if (finite(currentGust) && currentGust > gust) gust = currentGust;
    let dust = null;
    const dustHourly = d.engine?.dust?.hourly;
    if (Array.isArray(dustHourly?.time) && Array.isArray(dustHourly.dust)) {
      for (let i = 0; i < dustHourly.time.length; i++) {
        const t = stamp(dustHourly.time[i]);
        if (!Number.isFinite(t) || t > at || at - t >= 2 * 3600000) continue;
        const v = dustHourly.dust[i];
        if (finite(v) && (dust === null || v > dust)) dust = v;
      }
    }
    const items = [];
    if (dust !== null && dust >= 150) items.push({ kind: 'dust', text: 'غبار صحراوي شديد الآن؛ أغلقوا النوافذ وانتبهوا لمرضى الربو وكبار السن.' });
    if (thunder) items.push({ kind: 'thunder', text: 'أمطار رعدية متوقعة خلال ٢٤ ساعة؛ ابتعدوا عن مجاري السيول والأماكن المفتوحة وقت البرق.' });
    else if (rain24 >= 20 || rainHour >= 10) items.push({ kind: 'rain', text: 'مطر غزير متوقع خلال ٢٤ ساعة؛ انتبهوا لمجاري السيول ولا تعبروها وهي جارية.' });
    if (frost !== null && frost <= 3) items.push({ kind: 'frost', text: 'برد شديد واحتمال صقيع فجرًا؛ احموا المزروعات والحيوانات وانتبهوا لكبار السن والأطفال.' });
    if (gust >= 50) items.push({ kind: 'gust', text: 'هبّات رياح قوية قد تبلغ ' + Math.round(gust) + ' كم/ساعة؛ ثبّتوا ما قد تطيّره الرياح وانتبهوا في الطريق.' });
    return items.length ? items : null;
  }

  /* ---- next prayer (pure, tested) ---- */
  const PRAYERS = [
    ['fajr', 'الفجر'], ['sunrise', 'الشروق'], ['dhuhr', 'الظهر'],
    ['asr', 'العصر'], ['maghrib', 'المغرب'], ['isha', 'العشاء']
  ];
  function nextPrayer(times, minutes) {
    for (const [id, name] of PRAYERS) {
      const t = times ? times[id] : null;
      if (finite(t) && t > minutes) return { id, name, at: t, inMinutes: t - minutes, tomorrow: false };
    }
    const fajr = times ? times.fajr : null;
    if (finite(fajr)) return { id: 'fajr', name: 'الفجر', at: fajr, inMinutes: fajr + 1440 - minutes, tomorrow: true };
    return null;
  }
  function countdownText(inMinutes) {
    if (!finite(inMinutes) || inMinutes < 0) return '';
    const h = Math.floor(inMinutes / 60), m = inMinutes % 60;
    const hours = h === 1 ? 'ساعة' : h === 2 ? 'ساعتين' : h + ' ساعات';
    if (h === 0) return 'بعد ' + m + ' دقيقة';
    if (m === 0) return 'بعد ' + hours;
    return 'بعد ' + hours + ' و' + m + ' دقيقة';
  }

  const api = { ZONE, PREF_KEY, themeForMinutes, resolveTheme, nextPref, parseArabicTime, hazardFromData, nextPrayer, countdownText, PRAYERS };

  /* ---- browser wiring ---- */
  if (typeof document === 'undefined') return api;
  const $ = id => document.getElementById(id);
  function hudaMinutes(now) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now || new Date()).map(x => [x.type, x.value]));
    return Number(p.hour) * 60 + Number(p.minute);
  }
  function readPref() {
    try { const v = localStorage.getItem(PREF_KEY); return v === 'day' || v === 'night' ? v : 'auto'; }
    catch { return 'auto'; }
  }
  function sunMinutes() {
    return {
      sunrise: parseArabicTime($('sunrise')?.textContent),
      sunset: parseArabicTime($('maghrib')?.textContent)
    };
  }
  const LABELS = { auto: 'المظهر: تلقائي', day: 'المظهر: نهاري', night: 'المظهر: ليلي' };
  function applyTheme() {
    const pref = readPref();
    const { sunrise, sunset } = sunMinutes();
    const theme = resolveTheme(pref, hudaMinutes(), sunrise, sunset);
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.themePref = pref;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'day' ? '#f7efdc' : '#0b1e3a');
    const btn = $('themeToggle');
    if (btn) {
      btn.textContent = (theme === 'day' ? '☀️ ' : '🌙 ') + LABELS[pref];
      btn.setAttribute('aria-label', LABELS[pref] + ' — اضغط للتبديل بين التلقائي والنهاري والليلي');
    }
    return theme;
  }
  function wireToggle() {
    const btn = $('themeToggle');
    if (!btn) return;
    btn.addEventListener('click', () => {
      const next = nextPref(readPref());
      try {
        if (next === 'auto') localStorage.removeItem(PREF_KEY);
        else localStorage.setItem(PREF_KEY, next);
      } catch { /* private mode: theme still applies for this visit */ 
        document.documentElement.dataset.themePref = next;
      }
      applyTheme();
    });
  }
  function renderHazard(detail) {
    const bar = $('hazardBar');
    if (!bar) return;
    const items = hazardFromData(detail, Date.now());
    if (!items) { bar.hidden = true; bar.replaceChildren(); return; }
    bar.replaceChildren();
    const title = document.createElement('strong');
    title.textContent = '⚠️ تنبيه مهم لأهل هدى';
    bar.appendChild(title);
    for (const item of items) {
      const p = document.createElement('p');
      p.textContent = item.text;
      bar.appendChild(p);
    }
    bar.hidden = false;
  }
  function renderModels(detail) {
    const el = $('modelAgreement');
    if (!el) return;
    const n = detail?.engine?.availableModels;
    // The client payload carries how many comparison models answered, not an
    // agreement score, so say exactly that instead of inventing confidence.
    el.textContent = finite(n) && n > 0
      ? 'النماذج المقارنة المتاحة لهذه القراءة: ' + n + ' — درجة اتفاقها تُعرض في مرحلة الدقة القادمة.'
      : '';
    el.hidden = !el.textContent;
  }
  function renderCountdown() {
    const el = $('nextPrayer');
    if (!el) return;
    const times = {};
    for (const [id] of PRAYERS) times[id] = parseArabicTime($(id)?.textContent);
    const next = nextPrayer(times, hudaMinutes());
    for (const [id] of PRAYERS) $(id)?.closest('div')?.classList.toggle('next-prayer-cell', !!next && next.id === id && !next.tomorrow);
    el.textContent = next
      ? 'الصلاة التالية: ' + next.name + (next.tomorrow ? ' غدًا' : '') + ' ' + countdownText(next.inMinutes) + ' بتوقيت هدى.'
      : '';
    el.hidden = !next;
  }
  function tick() { applyTheme(); renderCountdown(); }
  wireToggle();
  tick();
  setInterval(() => { if (!document.hidden) tick(); }, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
  window.addEventListener('hada:weather', e => { renderHazard(e.detail); renderModels(e.detail); applyTheme(); });
  // Cached weather may render before this file loads; pick it up directly.
  const existing = window.HadaLiveWeather?.getData?.();
  if (existing) { renderHazard(existing); renderModels(existing); }
  api.applyTheme = applyTheme;
  return api;
});
