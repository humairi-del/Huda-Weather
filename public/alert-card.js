/* Hada Weather — the single alert card at the top of the page.
   One card, calm wording, honest periods. Model estimates are presented
   as expectations, never as confirmed facts, and ordinary dust never
   becomes a red warning. Presentation only: reads the validated weather
   event, never fetches, never sends notifications. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.HadaAlertCard = factory();
})(typeof window === 'undefined' ? globalThis : window, function () {
  'use strict';
  const ZONE = 'Asia/Aden';
  const HOUR = 3600000;
  const HORIZON = 72 * HOUR;
  const LAT = 14.212599, LON = 47.161149;
  const finite = v => typeof v === 'number' && Number.isFinite(v);
  const stamp = s => Date.parse(String(s) + '+03:00');

  /* Calibrated thresholds (presentation choices for Shabwa, not official
     warnings). Dust is deliberately hard to call severe: a model value
     alone never raises an alarm. */
  const T = {
    coolBelow: 15,          // gentle heads-up, never red
    severeColdAt: 5,        // or feels-like at/below 0
    frostAt: 2,             // plus moist air
    frostHumidity: 55,
    stormGust: 60,          // km/h
    rainHour: 2,            // mm in an hour, or likely + measurable below
    rainLikelyProb: 60,
    rainLikelyMm: 0.5,
    rainHeavyTotal: 20,
    rainHeavyHour: 10,
    dustNoteAt: 150,        // calm mention only
    dustRealAt: 1800,       // very high model value …
    dustRealGust: 35        // … together with strong gusts, northerly flow
  };

  function northish(dir) {
    if (!finite(dir)) return false;
    const d = ((dir % 360) + 360) % 360;
    return d >= 315 || d <= 45;
  }

  // Merge consecutive matching hours into periods; bridge gaps up to 2h so
  // one cold night is one period, not five fragments.
  function periods(rows, match, peakOf) {
    const out = [];
    let cur = null;
    for (const row of rows) {
      if (!match(row)) continue;
      if (cur && row.at - cur.endAt <= 3 * HOUR) {
        cur.endAt = row.at + HOUR;
        cur.hours.push(row);
      } else {
        cur = { startAt: row.at, endAt: row.at + HOUR, hours: [row] };
        out.push(cur);
      }
    }
    for (const p of out) {
      p.peak = peakOf(p.hours);
      p.peakAt = p.hours.reduce((best, r) => (peakOf([r]) === p.peak && best === null ? r.at : best), null);
      if (p.peakAt === null) p.peakAt = p.hours[0].at;
    }
    return out;
  }
  const minOf = key => rows => Math.min(...rows.map(r => r[key]).filter(finite));
  const maxOf = key => rows => Math.max(...rows.map(r => r[key]).filter(finite));

  function fmtTime(at) {
    return new Intl.DateTimeFormat('ar-YE', {
      timeZone: ZONE, weekday: 'long', hour: 'numeric', minute: '2-digit', hour12: true
    }).format(new Date(at));
  }
  function periodText(p) {
    return 'من ' + fmtTime(p.startAt) + ' إلى ' + fmtTime(p.endAt) + ' بتوقيت هدى';
  }
  const num = v => new Intl.NumberFormat('ar-YE', { maximumFractionDigits: 0 }).format(v);
  const mm = v => (v < 1 ? 'أقل من ١ ملم' : num(Math.round(v)) + ' ملم');

  function modelAgreement(d) {
    const models = d?.engine?.models;
    if (!Array.isArray(models) || !models.length) return null;
    const ok = models.filter(m => m && m.available).length;
    if (!ok) return null;
    return ok >= 4 ? 'النماذج متفقة غالبًا' : ok >= 2 ? 'النماذج متقاربة' : 'نموذج واحد متاح، فالتوقع أقل ثباتًا';
  }

  function alertsFromData(d, now) {
    if (!d || !d.hourly || !Array.isArray(d.hourly.time)) return null;
    const at = finite(now) ? now : Date.now();
    const h = d.hourly;
    const dustByTime = new Map();
    const dh = d.engine?.dust?.hourly;
    if (Array.isArray(dh?.time) && Array.isArray(dh.dust)) {
      dh.time.forEach((t, i) => { if (finite(dh.dust[i])) dustByTime.set(t, dh.dust[i]); });
    }
    const rows = [];
    for (let i = 0; i < h.time.length; i++) {
      const t = stamp(h.time[i]);
      if (!Number.isFinite(t) || t + HOUR <= at || t > at + HORIZON) continue;
      rows.push({
        at: t,
        temp: h.temperature_2m?.[i],
        feels: h.apparent_temperature?.[i],
        humidity: h.relative_humidity_2m?.[i],
        rain: h.precipitation?.[i],
        prob: h.precipitation_probability?.[i],
        code: h.weather_code?.[i],
        gust: h.wind_gusts_10m?.[i],
        dir: h.wind_direction_10m?.[i],
        dust: dustByTime.get(h.time[i])
      });
    }
    if (!rows.length) return null;

    const isFrost = r => finite(r.temp) && r.temp <= T.frostAt && finite(r.humidity) && r.humidity >= T.frostHumidity;
    const isSevere = r => !isFrost(r) && ((finite(r.temp) && r.temp <= T.severeColdAt) || (finite(r.feels) && r.feels <= 0));
    const isCool = r => finite(r.temp) && r.temp < T.coolBelow && r.temp > T.severeColdAt && !isSevere(r);
    const isThunder = r => [95, 96, 99].includes(r.code);
    const isStorm = r => finite(r.gust) && r.gust >= T.stormGust;
    const isRain = r => finite(r.rain) && (r.rain >= T.rainHour || (finite(r.prob) && r.prob >= T.rainLikelyProb && r.rain >= T.rainLikelyMm));
    const isDustReal = r => finite(r.dust) && r.dust >= T.dustRealAt && finite(r.gust) && r.gust >= T.dustRealGust && northish(r.dir);
    const isDustNote = r => finite(r.dust) && r.dust >= T.dustNoteAt && !isDustReal(r);

    const items = [];
    const add = (kind, severity, list, build) => {
      for (const p of list) items.push(Object.assign({ kind, severity, startAt: p.startAt, endAt: p.endAt, peakAt: p.peakAt, peak: p.peak, period: periodText(p) }, build(p)));
    };

    add('frost', 5, periods(rows, isFrost, minOf('temp')), p => ({
      title: 'احتمال صقيع في الأماكن المكشوفة',
      detail: 'تتوقع النماذج أن تنخفض الحرارة إلى نحو ' + num(Math.round(p.peak)) + '° ' + fmtTime(p.peakAt) + '.',
      advice: 'احموا المزروعات والحيوانات، وانتبهوا لكبار السن والأطفال.'
    }));
    add('severeCold', 4, periods(rows, isSevere, minOf('temp')), p => ({
      title: 'برد شديد متوقع',
      detail: 'تتوقع النماذج حرارة نحو ' + num(Math.round(p.peak)) + '° ' + fmtTime(p.peakAt) + '.',
      advice: 'تدفئة جيدة لكبار السن والأطفال، وحماية المزروعات والحيوانات من البرد.'
    }));
    add('thunder', 5, periods(rows, isThunder, maxOf('rain')), p => ({
      title: 'أمطار رعدية متوقعة',
      detail: 'تتوقع النماذج فرص رعد ومطر خلال هذه الفترة.',
      advice: 'ابتعدوا عن مجاري السيول والأماكن المفتوحة وقت البرق.'
    }));
    add('storm', 4, periods(rows, isStorm, maxOf('gust')), p => ({
      title: 'عواصف رياح متوقعة',
      detail: 'تتوقع النماذج هبّات قد تبلغ ' + num(Math.round(p.peak)) + ' كم/ساعة ' + fmtTime(p.peakAt) + '.',
      advice: 'ثبّتوا ما قد تطيّره الرياح وانتبهوا في الطريق.'
    }));
    add('rain', 3, periods(rows, isRain, maxOf('rain')), p => {
      const total = p.hours.reduce((s, r) => s + (finite(r.rain) ? r.rain : 0), 0);
      const prob = Math.max(...p.hours.map(r => finite(r.prob) ? r.prob : 0));
      const heavy = total >= T.rainHeavyTotal || p.peak >= T.rainHeavyHour;
      return {
        severity: heavy ? 4 : 3,
        title: heavy ? 'مطر غزير متوقع' : 'مطر متوقع على هدى',
        detail: 'تتوقع النماذج نحو ' + mm(total) + ' خلال الفترة، واحتمال المطر يصل إلى ' + num(Math.round(prob)) + '٪.',
        advice: heavy ? 'انتبهوا لمجاري السيول ولا تعبروها وهي جارية.' : 'انتبهوا لانزلاق الطرق الترابية بعد المطر.'
      };
    });
    add('dust', 4, periods(rows, isDustReal, maxOf('dust')), p => ({
      title: 'غبار صحراوي مؤثر متوقع',
      detail: 'تتوقع النماذج غبارًا صحراويًا كثيفًا مع رياح شمالية قوية خلال هذه الفترة، وهو تقدير لا قياس في القرية.',
      advice: 'أغلقوا النوافذ، وانتبهوا لمرضى الربو وكبار السن والأطفال.'
    }));
    add('cool', 2, periods(rows, isCool, minOf('temp')), p => ({
      title: 'انخفاض الحرارة دون ١٥°',
      detail: 'تتوقع النماذج أن تصل الحرارة إلى نحو ' + num(Math.round(p.peak)) + '° ' + fmtTime(p.peakAt) + '.',
      advice: 'ملابس دافئة في الليل والفجر، خصوصًا لكبار السن والأطفال.'
    }));
    // Calm dust mention only when no real dust alert already covers it.
    if (!items.some(x => x.kind === 'dust')) {
      add('dustNote', 1, periods(rows, isDustNote, maxOf('dust')), p => ({
        title: 'قد يثور غبار صحراوي',
        detail: 'تقدير النماذج يشير إلى غبار ' + (p.peak < 400 ? 'خفيف إلى متوسط' : 'متوسط') + ' مع نشاط الرياح، دون إنذار.',
        advice: 'لا إجراء خاص، ومرضى الربو ينتبهون عند الخروج الطويل.'
      }));
    }

    items.sort((a, b) => b.severity - a.severity || a.startAt - b.startAt);
    return { items, agreement: modelAgreement(d), updatedAt: at };
  }

  const MAPS = {
    rain: ['rain', 'خريطة المطر المتوقع حول هدى'],
    thunder: ['rain', 'خريطة المطر والرعد المتوقع حول هدى'],
    storm: ['wind', 'خريطة الرياح وهبّاتها حول هدى'],
    dust: ['wind', 'خريطة الرياح الشمالية التي تحمل الغبار حول هدى'],
    dustNote: ['wind', 'خريطة الرياح حول هدى'],
    frost: ['temp', 'خريطة الحرارة حول هدى'],
    severeCold: ['temp', 'خريطة الحرارة حول هدى'],
    cool: ['temp', 'خريطة الحرارة حول هدى'],
    none: ['clouds', 'خريطة السحب حول هدى']
  };
  function mapFor(kind) {
    const [overlay, caption] = MAPS[kind] || MAPS.none;
    return {
      overlay, caption,
      src: 'https://embed.windy.com/embed.html?type=map&location=coordinates&zoom=8&overlay=' +
        overlay + '&product=ecmwf&level=surface&lat=' + LAT + '&lon=' + LON + '&message=true'
    };
  }

  const api = { T, alertsFromData, mapFor, periodText, fmtTime, northish };

  /* ---- browser wiring ---- */
  if (typeof document === 'undefined') return api;
  const $ = id => document.getElementById(id);
  let mapLoadedFor = '';

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  }

  function render(detail) {
    const card = $('alertCard');
    if (!card) return;
    const result = alertsFromData(detail, Date.now());
    card.replaceChildren();
    if (!result) {
      card.dataset.tone = 'quiet';
      card.append(el('p', 'alert-card-kicker', 'تنبيهات هدى'));
      card.append(el('h2', 'alert-card-title', 'جارٍ فحص التنبيهات…'));
      return;
    }
    const top = result.items[0];
    const tone = !top ? 'quiet' : top.severity >= 4 ? 'danger' : top.severity === 3 ? 'warn' : 'calm';
    card.dataset.tone = tone;
    card.append(el('p', 'alert-card-kicker', 'تنبيهات هدى · فترة كل تنبيه مكتوبة بوقتها'));
    if (!top) {
      card.append(el('h2', 'alert-card-title', 'لا تنبيهات جوية على هدى الآن'));
      card.append(el('p', 'alert-card-detail', 'الأجواء هادئة في التوقعات القادمة، وسنحدّث البطاقة عند أي تغيّر.'));
    } else {
      card.append(el('h2', 'alert-card-title', top.title));
      for (const item of result.items) {
        const row = el('div', 'alert-row');
        row.dataset.severity = String(item.severity);
        const head = el('p', 'alert-row-head');
        head.append(el('strong', null, item.title));
        head.append(el('span', 'alert-period', item.period));
        row.append(head);
        row.append(el('p', 'alert-row-detail', item.detail + ' ' + item.advice));
        card.append(row);
      }
    }
    const foot = el('p', 'alert-card-foot',
      'آخر تحديث: ' + fmtTime(result.updatedAt) + ' بتوقيت هدى' +
      (result.agreement ? ' · ' + result.agreement : '') +
      ' · التوقعات تقديرات قابلة للتغيّر، وتُقدَّم تحذيرات الجهات الرسمية عند الخطر.');
    card.append(foot);

    // Map: lazy, inside the card, layer follows the strongest alert.
    const map = mapFor(top ? top.kind : 'none');
    const details = el('details', 'alert-map');
    const summary = el('summary', null, '🗺️ ' + map.caption);
    details.append(summary);
    const frameWrap = el('div', 'alert-map-frame');
    details.append(frameWrap);
    details.addEventListener('toggle', () => {
      if (!details.open || mapLoadedFor === map.src) return;
      mapLoadedFor = map.src;
      const iframe = document.createElement('iframe');
      iframe.title = map.caption + ' من Windy';
      iframe.src = map.src;
      iframe.loading = 'lazy';
      iframe.referrerPolicy = 'strict-origin-when-cross-origin';
      iframe.allowFullscreen = true;
      frameWrap.replaceChildren(iframe);
    });
    card.append(details);
  }

  window.addEventListener('hada:weather', e => render(e.detail));
  const existing = window.HadaLiveWeather?.getData?.();
  render(existing || null);
  api.render = render;
  return api;
});
