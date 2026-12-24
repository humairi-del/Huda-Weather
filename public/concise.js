/* Hada Weather — concise page: one summary sentence, folded week and map.
   Presentation only; reads the validated weather event, fetches nothing,
   sends no notifications. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.HadaConcise = factory();
})(typeof window === 'undefined' ? globalThis : window, function () {
  'use strict';
  const finite = v => typeof v === 'number' && Number.isFinite(v);

  // One plain sentence for today. At most two clauses: the danger or the
  // rain first, then the temperature character. No raw technical numbers.
  function daySummary(d) {
    if (!d || !d.daily || !Array.isArray(d.daily.time) || !d.daily.time.length) return '';
    const max = d.daily.temperature_2m_max?.[0];
    const min = d.daily.temperature_2m_min?.[0];
    const rainMm = d.daily.precipitation_sum?.[0];
    const rainProb = d.daily.precipitation_probability_max?.[0];
    let dust = null;
    const dh = d.engine?.dust?.hourly;
    if (Array.isArray(dh?.dust)) for (const v of dh.dust.slice(0, 24)) if (finite(v) && (dust === null || v > dust)) dust = v;
    const parts = [];
    if (dust !== null && dust >= 150) parts.push('غبار صحراوي شديد اليوم');
    else if (dust !== null && dust >= 50) parts.push('غبار صحراوي متوسط اليوم');
    if (finite(rainMm) && rainMm >= 5) parts.push('مطر غزير متوقع اليوم، انتبهوا لمجاري السيول');
    else if ((finite(rainMm) && rainMm >= 1) || (finite(rainProb) && rainProb >= 50)) parts.push('فرصة مطر واضحة اليوم');
    if (parts.length < 2 && finite(min) && min <= 3) parts.push('ليلة شديدة البرودة واحتمال صقيع فجرًا');
    else if (parts.length < 2 && finite(max) && max >= 40) parts.push('يوم شديد الحرارة');
    else if (parts.length < 2 && finite(max) && max <= 20) parts.push('أجواء باردة اليوم');
    if (!parts.length) parts.push('أجواء هادئة اليوم');
    if (parts.length < 2 && finite(rainMm) && rainMm < 0.5 && !(finite(rainProb) && rainProb >= 50)) parts.push('ولا مطر يذكر');
    return parts.join('، ') + '.';
  }

  const api = { daySummary };
  if (typeof document === 'undefined') return api;
  const $ = id => document.getElementById(id);
  function renderSummary(detail) {
    const el = $('daySummary');
    if (!el) return;
    const text = daySummary(detail);
    if (text) el.textContent = text;
  }
  window.addEventListener('hada:weather', e => renderSummary(e.detail));
  const existing = window.HadaLiveWeather?.getData?.();
  if (existing) renderSummary(existing);

  // Rest of the week stays folded until asked: today and tomorrow first.
  const toggle = $('weekToggle');
  if (toggle) toggle.addEventListener('click', () => {
    const week = document.querySelector('.week');
    if (!week) return;
    const open = week.classList.toggle('show-all');
    toggle.setAttribute('aria-expanded', String(open));
    toggle.textContent = open ? 'إخفاء بقية الأسبوع ↑' : 'بقية الأسبوع ↓';
  });

  // The cloud map loads only when its folded section is opened, so the
  // page stays light on weak card networks.
  const mapBox = $('weatherMapHub');
  const frame = $('windyLiveMap');
  if (mapBox && frame) mapBox.addEventListener('toggle', () => {
    if (mapBox.open && !frame.src && frame.dataset.src) frame.src = frame.dataset.src;
  });
  return api;
});
