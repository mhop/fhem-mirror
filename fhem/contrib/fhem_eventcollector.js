/*****************************************************************************
 *
 *  fhem_eventcollector.js
 *
 *  $Id: fhem_eventcollector.js 0456 2026-12-16 00:00:00Z schwatter $
 *
 *  Frontend for 73_EventCollector.pm (FHEMWEB):
 *   card  : Mini-Card (Live-Sparkline, pulsierender Punkt, Tooltip)
 *   gauge : Rundinstrument je Serie (bricht bei Platzmangel um), optional Verlaufslinie
 *   donut : Donut / Halbring / Torte (Anteile der aktuellen Werte) oder Ringe je Serie
 *   chart : Vollständiges Diagramm mit Verlauf / Stunden / Tage / Monate / Jahre
 *  Alle Serien liegen auf einer echten Zeitachse ([Zeitstempel, Wert]) -> unterschiedliche
 *  Event-Zeitpunkte mehrerer Devices passen ohne Ausrichtung zusammen.
 *
 *     This file is part of fhem.
 *
 *     Fhem is free software: you can redistribute it and/or modify
 *     it under the terms of the GNU General Public License as published by
 *     the Free Software Foundation, either version 2 of the License, or
 *     (at your option) any later version.
 *
 *     Fhem is distributed in the hope that it will be useful,
 *     but WITHOUT ANY WARRANTY; without even the implied warranty of
 *     MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 *     GNU General Public License for more details.
 *
 *     You should have received a copy of the GNU General Public License
 *     along with fhem.  If not, see <http://www.gnu.org/licenses/>.
 *
 *  (c) 2026 by schwatter
 *
 *****************************************************************************/
(function () {
  'use strict';

  var VERSION = '4.56';
  if (window.eventCollector && window.eventCollector.version === VERSION) {
    window.eventCollector.init();
    return;
  }

  var DEFAULT_ECHARTS = 'https://cdn.jsdelivr.net/npm/echarts@5/dist/echarts.min.js';

  var PALETTES = {
    def:    ['#03a9f4', '#ff9800', '#00c853', '#e91e63', '#ab47bc', '#26a69a', '#ffc107', '#5c6bc0'],
    neon:   ['#00e676', '#00e5ff', '#ffea00', '#ff1744', '#d500f9', '#76ff03'],
    pastel: ['#64b5f6', '#ffb74d', '#81c784', '#f06292', '#ba68c8', '#4db6ac'],
    bar:    ['#4caf50', '#03a9f4', '#ff9800', '#e91e63', '#ab47bc', '#26a69a'],
    sunset: ['#ff7043', '#ec407a', '#ffa726', '#ab47bc', '#ffca28', '#ef5350'],
    ocean:  ['#0288d1', '#26c6da', '#00897b', '#5c6bc0', '#4dd0e1', '#1de9b6'],
    mono:   ['#1e88e5', '#90caf9', '#0d47a1', '#64b5f6', '#1565c0', '#bbdefb']
  };

  // Gemeinsame Stile für cardStyle (Mini-Card) und chartStyle (großes Diagramm).
  //   bg/fg: eigener Hintergrund/Text (sonst FHEM-Theme), area: Flächen-Deckkraft [1. Serie, weitere],
  //   glow: Leuchten, width: Linienstärke, border: Rahmen, bar: Mini-Card als Balken (nur cardStyle)
  var STYLES = {
    gradient: { pal: 'def',    area: [0.45, 0.15] },
    line:     { pal: 'def',    area: null, width: 2.5 },
    neon:     { pal: 'neon',   bg: '#0b0f14', fg: '#e6f1ff', area: [0.35, 0.12], glow: 10 },
    dark:     { pal: 'def',    bg: '#1e2228', fg: '#e3e6ea', area: [0.35, 0.12] },
    pastel:   { pal: 'pastel', area: [0.30, 0.12] },
    sunset:   { pal: 'sunset', area: [0.45, 0.15] },
    ocean:    { pal: 'ocean',  area: [0.45, 0.15] },
    mono:     { pal: 'mono',   area: [0.20, 0.06], width: 1.5 },
    glass:    { pal: 'def',    bg: 'transparent', area: [0.30, 0.10], border: true },
    bars:     { pal: 'bar',    area: [0.45, 0.15], bar: true }
  };
  var CARD_BG = 'rgba(127,127,127,0.08)';
  function styleOf(name) { return STYLES[name] || STYLES.gradient; }

  var PERIODS = [
    { id: 'raw',   label: 'Verlauf', title: 'Rohdaten (heute: letzte 24 h)' },
    { id: 'hour',  label: 'Stunden', title: 'Stundenwerte eines Tages' },
    { id: 'day',   label: 'Tage',    title: 'Tageswerte eines Monats' },
    { id: 'month', label: 'Monate',  title: 'Monatswerte eines Jahres' },
    { id: 'year',  label: 'Jahre',   title: 'Jahreswerte' }
  ];

  var AGG_OPTS = [
    ['mean', 'Mittelwert'], ['min', 'Minimum'], ['max', 'Maximum'],
    ['last', 'Letzter Wert'], ['sum', 'Summe'], ['delta', 'Zähler → Verbrauch'],
    ['balance', 'Plus/Minus getrennt (W → Wh)'], ['balancek', 'Plus/Minus getrennt (W → kWh)']
  ];

  var WD    = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
  var MON   = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
  var MON_S = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];

  var INSTANCES = [];

  /* ------------------------------------------------------------------ */
  /* Hilfsfunktionen                                                     */
  /* ------------------------------------------------------------------ */
  var echartsQueue = null;
  function loadECharts(src, cb) {
    if (window.echarts) { cb(); return; }
    if (echartsQueue) { echartsQueue.push(cb); return; }
    echartsQueue = [cb];
    var s = document.createElement('script');
    s.src = src || DEFAULT_ECHARTS;
    function flush(err) {
      var q = echartsQueue || [];
      echartsQueue = null;
      q.forEach(function (f) { try { f(err); } catch (e) { console.error('[EventCollector]', e); } });
    }
    s.onload = function () { flush(); };
    s.onerror = function () { console.error('[EventCollector] ECharts nicht ladbar: ' + s.src); flush(new Error('load')); };
    document.head.appendChild(s);
  }

  function fhemCmd(fw, cmd, cb) {
    var csrf = window.FW_csrfToken || (document.body && document.body.getAttribute('fwcsrf')) || '';
    var url = (fw || '/fhem') + '?cmd=' + encodeURIComponent(cmd) + '&XHR=1' + (csrf ? '&fwcsrf=' + encodeURIComponent(csrf) : '');
    var x = new XMLHttpRequest();
    x.open('GET', url, true);
    x.onreadystatechange = function () {
      if (x.readyState === 4 && cb) cb(x.status === 200 ? (x.responseText || '') : null, x.status);
    };
    x.send();
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmtNum(v) {
    if (v === null || v === undefined || !isFinite(v)) return '–';
    var a = Math.abs(v);
    var dig = a >= 1000 ? 0 : (a >= 100 ? 1 : 2);
    try { return Number(v).toLocaleString('de-DE', { maximumFractionDigits: dig, useGrouping: false }); }
    catch (e) { return String(Math.round(v * 100) / 100); }
  }
  function withUnit(v, u) { var s = fmtNum(v); return (u && s !== '–') ? s + ' ' + u : s; }
  function fmtTime(ts, sec) { var d = new Date(ts); return pad(d.getHours()) + ':' + pad(d.getMinutes()) + (sec ? ':' + pad(d.getSeconds()) : ''); }
  function fmtDate(ts) { var d = new Date(ts); return pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + '.' + d.getFullYear(); }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function sameDay(a, b) { return ymd(a) === ymd(b); }

  function fmtSlot(ts, period) {
    var d = new Date(ts);
    switch (period) {
      case 'raw':   return WD[d.getDay()] + ', ' + fmtDate(ts) + ' ' + fmtTime(ts, true);
      case 'hour':  return WD[d.getDay()] + ', ' + fmtDate(ts) + '  ' + pad(d.getHours()) + ':00–' + pad(new Date(ts + 3600000).getHours()) + ':00';
      case 'day':   return WD[d.getDay()] + ', ' + fmtDate(ts);
      case 'month': return MON[d.getMonth()] + ' ' + d.getFullYear();
      default:      return String(d.getFullYear());
    }
  }

  function axisFmt(v, period, multiDay) {
    var d = new Date(v);
    if (multiDay && d.getHours() === 0 && d.getMinutes() === 0) return WD[d.getDay()] + ' ' + d.getDate() + '.' + (d.getMonth() + 1) + '.';
    if (period === 'raw' || period === 'hour') return fmtTime(v);
    if (period === 'day') return d.getDate() + '.';
    if (period === 'month') return MON_S[d.getMonth()];
    return String(d.getFullYear());
  }

  function slotEnd(ts, period) {
    var d = new Date(ts);
    if (period === 'hour') return ts + 3600000;
    if (period === 'day') { d.setDate(d.getDate() + 1); return d.getTime(); }
    if (period === 'month') { d.setMonth(d.getMonth() + 1); return d.getTime(); }
    d.setFullYear(d.getFullYear() + 1); return d.getTime();
  }

  // mode: reading (Standard) | device | full (Attribut seriesLabel)
  function buildNames(series, mode) {
    var used = {}, names = {};
    mode = mode || 'reading';
    series.forEach(function (s) {
      var own = s.label, dev = s.dev, n;
      if (own) n = own;
      else if (mode === 'device') n = dev;
      else if (mode === 'full') n = dev + ' · ' + s.reading;
      else n = s.reading;   // reading: nie mit Gerätename
      var base = n, i = 2;
      while (used[n]) n = base + ' (' + (i++) + ')';
      used[n] = true;
      names[s.key] = n;
    });
    return names;
  }

  function hiddenSet(str) {
    var h = {};
    (str || '').split(/[\s,]+/).forEach(function (s) { if (s) h[s] = true; });
    return h;
  }


  function textColorOf(node) {
    var c = '';
    try { c = getComputedStyle(node).color; } catch (e) { /* ignore */ }
    return c || '#888';
  }

  function alpha(color, a) {
    var m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(color);
    if (m) return 'rgba(' + m[1] + ',' + m[2] + ',' + m[3] + ',' + a + ')';
    if (/^#[0-9a-f]{6}$/i.test(color)) {
      var n = parseInt(color.slice(1), 16);
      return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
    }
    return color;
  }

  function gradient(color, top) {
    return new window.echarts.graphic.LinearGradient(0, 0, 0, 1, [
      { offset: 0, color: alpha(color, top) },
      { offset: 1, color: alpha(color, 0) }
    ]);
  }

  // Fläche einer Linie: beginnt an der Nulllinie, nach oben für positive, nach unten für negative Werte, und blendet zur Null hin aus.
  // origin 'auto': 0, wenn die Achse 0 enthält, sonst der Achsenrand, der näher an 0 liegt (z.B. Temperatur 20..25: unten)
  function zeroArea(data, color, top) {
    var lo = 0, hi = 0;
    (data || []).forEach(function (d) {
      var v = Array.isArray(d) ? d[1] : (d && d.value ? d.value[1] : null);
      if (typeof v !== 'number' || !isFinite(v)) return;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    });
    if (lo >= 0) return { origin: 'auto', color: gradient(color, top) };
    var f = hi / (hi - lo), m = Math.max(hi, -lo);      // Lage der Null im Verlauf; gleiche Deckkraft bei gleichem Abstand zur Null
    return { origin: 'auto', color: new window.echarts.graphic.LinearGradient(0, 0, 0, 1, [
      { offset: 0, color: alpha(color, top * hi / m) },
      { offset: f, color: alpha(color, 0) },
      { offset: 1, color: alpha(color, top * -lo / m) }
    ]) };
  }

  // Maßstab: Breite des Widgets / Bezugsbreite (= Standard graphWidth), begrenzt
  var ZOOM_BASE = 360;
  function autoZoom(el) {
    var w = el.clientWidth || (el.getBoundingClientRect ? el.getBoundingClientRect().width : 0);
    return w > 0 ? Math.max(0.4, Math.min(2.5, Math.round(w / ZOOM_BASE * 100) / 100)) : 1;
  }

  // alle "<zahl>px" in einem CSS-Text mit k multiplizieren
  function scalePx(css, k) {
    if (k === 1) return css;
    // auf ganze Pixel runden (halbe Pixel machen Text und Kanten unscharf); was vorher >0 war, bleibt mindestens 1px
    return String(css).replace(/(-?\d*\.?\d+)px/g, function (m, n) {
      var v = Number(n), r = Math.round(v * k);
      if (v !== 0 && r === 0) r = v < 0 ? -1 : 1;
      return r + 'px';
    });
  }

  function mk(tag, css, text) {
    var e = document.createElement(tag);
    if (css) e.style.cssText = css;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function store(key, val) {
    try {
      if (val === undefined) return window.localStorage.getItem(key);
      window.localStorage.setItem(key, val);
    } catch (e) { /* ignore */ }
    return null;
  }

  function attached(node) { return document.documentElement.contains(node); }

  function throttle(fn, ms) {
    var t = null;
    return function () {
      if (t) return;
      t = setTimeout(function () { t = null; fn(); }, ms);
    };
  }

  // FHEMWEB würde unseren Container beim State-Update überschreiben
  function protect(box, dev) {
    var n = box;
    while (n && n.nodeType === 1) {
      if (n.getAttribute('informId') === dev && !n.__ecProtected) {
        n.__ecProtected = true;
        n.setValueFn = function () { };
      }
      n = n.parentElement;
    }
  }

  // Live-Werte kommen als Event "tick_<key>: <ts>|<wert>" per Longpoll
  function registerInforms(box, dev, keys, onTick, infoCount, onInfo) {
    var old = box.querySelector('.ecInform');
    if (old) old.parentNode.removeChild(old);
    var holder = mk('div', 'display:none');
    holder.className = 'ecInform';
    keys.forEach(function (k) {
      var d = document.createElement('div');
      d.setAttribute('informId', dev + '-tick_' + k);
      d.setValueFn = function (val) {
        var p = String(val).split('|');
        if (p.length < 2) return;
        var ts = Number(p[0]), v = Number(p[1]);
        if (isFinite(ts) && isFinite(v)) onTick(k, ts, v);
      };
      holder.appendChild(d);
    });
    for (var i = 0; i < (infoCount || 0); i++) {
      (function (idx) {
        var d = document.createElement('div');
        d.setAttribute('informId', dev + '-info_' + idx);
        d.setValueFn = function (val) { onInfo(idx, val); };
        holder.appendChild(d);
      })(i);
    }
    box.appendChild(holder);
  }

  // Sichtbarer Bereich eines Elements: Fenster, beschnitten durch Vorfahren mit overflow != visible (Kacheln, Skins, Dashboards)
  function visibleBox(el) {
    var b = { l: 0, t: 0, r: window.innerWidth || document.documentElement.clientWidth, b: window.innerHeight || document.documentElement.clientHeight };
    for (var n = el.parentElement; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
      var cs;
      try { cs = getComputedStyle(n); } catch (e) { continue; }
      if (!/(hidden|auto|scroll|clip)/.test(cs.overflow + cs.overflowX + cs.overflowY)) continue;
      var q = n.getBoundingClientRect();
      b.l = Math.max(b.l, q.left); b.t = Math.max(b.t, q.top); b.r = Math.min(b.r, q.right); b.b = Math.min(b.b, q.bottom);
    }
    return b;
  }

  // outsideEl: Tooltip darf über das (flache) Diagramm hinausragen. Bleibt im Widget (nicht an <body>, das zeigen manche
  // FHEM-Seiten nicht an); die Card hat dafür kein overflow:hidden. Position im Fenster halten: über dem Zeiger,
  // an Rändern auf die andere Seite klappen.
  function tooltipBase(outsideEl, k) {
    if (outsideEl) {
      var t = tooltipBase();
      k = k || 1;                       // Tooltip mit dem Widget-Zoom skalieren
      if (k !== 1) {
        t.textStyle.fontSize = Math.max(8, Math.round(12 * k));
        t.padding = [Math.round(6 * k), Math.round(10 * k)];
        t.extraCssText = scalePx(t.extraCssText, k);
      }
      t.confine = false;
      t.position = function (pt, params, dom, rect, size) {
        var r = outsideEl.getBoundingClientRect(), tw = size.contentSize[0], th = size.contentSize[1];
        var b = visibleBox(outsideEl);       // sichtbarer Bereich: Fenster ∩ alle abschneidenden Vorfahren (z.B. Kachel)
        var x = pt[0] + 14, y = pt[1] - th - 12;
        if (r.left + x + tw > b.r - 4) x = pt[0] - tw - 14;   // rechts kein Platz: links vom Zeiger
        if (r.left + x < b.l + 4) x = b.l + 4 - r.left;
        if (r.left + x + tw > b.r - 4) x = Math.max(b.l + 4, b.r - 4 - tw) - r.left;
        if (r.top + y < b.t + 4) y = pt[1] + 16;              // oben kein Platz: unter den Zeiger
        if (r.top + y + th > b.b - 4) y = b.b - 4 - th - r.top;
        if (r.top + y < b.t + 4) y = b.t + 4 - r.top;         // höher als der Bereich: oben bündig
        return [x, y];
      };
      return t;
    }
    return {
      trigger: 'axis',
      triggerOn: 'mousemove|click',
      confine: true,
      backgroundColor: 'rgba(33,33,33,0.92)',
      borderWidth: 0,
      padding: [6, 10],
      textStyle: { color: '#fff', fontSize: 12 },
      extraCssText: 'border-radius:8px;box-shadow:0 4px 14px rgba(0,0,0,.25);'
    };
  }

  // seriesColors: "dev:reading=#rrggbb[|#rrggbb] ..." (zweite Farbe = negative Werte)
  function parseColors(str) {
    var m = {};
    (str || '').split(/\s+/).forEach(function (e) {
      var x = /^(.+?)=(#[0-9a-fA-F]{3,8})(?:\|(#[0-9a-fA-F]{3,8}))?$/.exec(e);
      if (x) m[x[1]] = { pos: x[2], neg: x[3] || '' };
    });
    return m;
  }

  function applyColors(series, pal, str) {
    var cm = parseColors(str);
    series.forEach(function (s, i) {
      var c = cm[s.dev + ':' + s.reading];
      s.color = (c && c.pos) || pal[i % pal.length];
      s.neg = (c && c.neg) || '';
    });
  }

  // visualMaps für Serien mit Negativ-Farbe (seriesColors "pos|neg")
  function colorVisualMaps(series) {
    var vms = [];
    series.forEach(function (s, i) {
      if (s.neg) vms.push({ show: false, type: 'piecewise', dimension: 1, seriesIndex: i,
                           pieces: pnPieces(s.color, s.neg) });
    });
    return vms;
  }

  // Balken mit Rundung "oben": ECharts rundet negative Balken an der Nulllinie. Für Werte < 0 Rundung spiegeln (unten statt oben).
  function flipNegRadius(data, r, negColor) {
    var fl = [r[2], r[3], r[0], r[1]];
    return data.map(function (d) {
      var v = Array.isArray(d) ? d[1] : (d && d.value ? d.value[1] : null);
      if (v === null || v === undefined || !(v < 0)) return d;
      var is = { borderRadius: fl };
      if (negColor) is.color = negColor;
      if (Array.isArray(d)) return { value: d, itemStyle: is };
      var o = {}; for (var k in d) o[k] = d[k];
      o.itemStyle = is;
      return o;
    });
  }

  // Plus/Minus-Stufen mit endlichen Grenzen (offene Grenzen gte/lt -> ECharts-5-Fehler 'coord')
  var PN_BIG = 1e15;
  function pnPieces(pos, neg) {
    return [{ min: 0, max: PN_BIG, color: pos }, { min: -PN_BIG, max: 0, maxOpen: true, color: neg }];
  }

  // Nulllinie als eigene Serie (markLine auf Zeitachse wirft in ECharts 5 'coord'-Fehler)
  function zeroSeries(key, yi, x0, x1, tc, w) {
    return { id: 'zero_' + key, type: 'line', yAxisIndex: yi || 0, data: [[x0, 0], [x1, 0]],
             symbol: 'none', silent: true, tooltip: { show: false }, animation: false, z: 2,
             lineStyle: { type: 'dotted', width: w || 1, color: alpha(tc, 0.6) } };
  }

  // Größenbeobachter für Flex-Skins mit vielen kleinen Größenänderungen:
  //  - gesammelt: erst wenn ms lang Ruhe ist (mehrere Mini-Resizes beim Umbrechen = 1 Neuzeichnen)
  //  - außerhalb des Beobachters (nächster Frame): kein "ResizeObserver loop"
  //  - nur bei echter Änderung (ganze Pixel) der beobachteten Elemente
  function observeSize(els, cb, ms) {
    if (!window.ResizeObserver) return null;
    var last = els.map(function () { return ''; }), t = null;
    var ro = new window.ResizeObserver(function () {
      clearTimeout(t);
      t = setTimeout(function () {
        (window.requestAnimationFrame || setTimeout)(function () {
          var changed = [];
          els.forEach(function (el, i) {
            var k = el.clientWidth + 'x' + el.clientHeight;
            if (k !== last[i] && el.clientWidth > 0) { last[i] = k; changed.push(i); }
          });
          if (changed.length) cb(changed);
        });
      }, ms);
    });
    els.forEach(function (el) { ro.observe(el); });
    return ro;
  }

  function track(inst) {
    INSTANCES.push(inst);
    if (inst.el) {
      try {
        inst.ro = observeSize([inst.el], function () {
          if (!inst.chart) return;
          inst.chart.resize();
          if (inst.onResize) inst.onResize();
        }, 120);
      } catch (e) { /* ignore */ }
    }
  }

  // Nebeneinander stehende Wertelisten (Card side, Donut-Legende, Chart-Header links/rechts): Breite wächst nur.
  // Sonst ändert jeder neue Wert ("998 W" -> "1002 W") die Breite des Diagramms daneben -> Resize bei jedem Event.
  var GROW = [];
  function growOnly(el) {
    var w = el.offsetWidth;
    if (!w) return;
    if (w > (el.__ecMinW || 0)) { el.__ecMinW = w; el.style.minWidth = w + 'px'; }
    if (GROW.indexOf(el) < 0) GROW.push(el);
  }
  // echte Fenstergröße geändert (Drehen, Fenster): Sperre lösen, damit die Liste wieder schmaler werden darf
  var growReset = null;
  window.addEventListener('resize', function () {
    clearTimeout(growReset);
    growReset = setTimeout(function () {
      GROW = GROW.filter(function (el) { return attached(el); });
      GROW.forEach(function (el) { el.__ecMinW = 0; el.style.minWidth = ''; });
      GROW.forEach(function (el) { growOnly(el); });
    }, 300);
  });

  // Widget aus der Seite entfernt: Diagramme und Beobachter freigeben (sonst wachsen Speicher und Timer mit jedem Seitenwechsel)
  function dispose(inst) {
    (inst.ros || []).concat(inst.ro ? [inst.ro] : []).forEach(function (o) { try { o.disconnect(); } catch (e) { /* ignore */ } });
    inst.ro = null; inst.ros = [];
    if (inst.chart) { try { inst.chart.dispose(); } catch (e) { /* ignore */ } }
    inst.chart = null;
    (inst.extra || []).forEach(function (c) { try { c.dispose(); } catch (e) { /* ignore */ } });
    inst.extra = [];
    INSTANCES = INSTANCES.filter(function (i) { return i !== inst; });
  }

  // Hintergrund-Tab: nicht zeichnen, nur merken; beim Zurückkehren einmal nachholen
  function hiddenNow(inst) {
    if (!document.hidden) return false;
    inst.stale = true;
    return true;
  }

  /* ------------------------------------------------------------------ */
  /* fast-Modus: Mini-Card                                               */
  /* ------------------------------------------------------------------ */
  function FastWidget(box, cfg) {
    // Größe nach Breite: alle px-Angaben im Widget und die Schriften im Diagramm mit k skalieren
    // Maßstab folgt der tatsächlichen Breite (graphWidth / Kachel): ZOOM_BASE px = 1
    var k = autoZoom(box);
    function mkz(tag, css, text) { return mk(tag, css ? scalePx(css, k) : css, text); }
    function z(n) { return Math.max(0.5, Math.round(n * k * 2) / 2); }      // Linien, Punkte: halbe Pixel genau
    function zi(n) { return Math.max(1, Math.round(n * k)); }               // Schriften, Abstände: ganze Pixel
    // scharf auch bei kleinem Zoom: Zeichenfläche mindestens in doppelter Auflösung (dünne Linien, kleine Schrift)
    var CRISP = { renderer: 'canvas', devicePixelRatio: Math.max(2, window.devicePixelRatio || 1) };
    var dev = cfg.dev;
    var cs = styleOf(cfg.cardStyle);
    var pal = PALETTES[cs.pal];
    var maxLen = cfg.maxLen || 60;
    var hidden = hiddenSet(cfg.hideSeries);
    var series = (cfg.series || []).filter(function (s) { return !hidden[s.key] && !hidden[s.dev]; });
    var gaugeMode = cfg.display === 'gauge';
    var donutMode = cfg.display === 'donut';
    var dType = /^(donut|half|pie|rings|radial)$/.test(cfg.donutType) ? cfg.donutType : 'donut';
    // gauge/donut: ohne gaugeScale/donutScale automatisch ("on"), "off" blendet eine Serie aus
    var gattr = parseGaugeAttr(gaugeMode || donutMode ? cfg.gauge : ''), gspecs = {};
    series.forEach(function (s) { gspecs[s.key] = parseGaugeSpec(gaugeSpecFor(gattr, s) || 'on'); });
    var gSeries = gaugeMode || donutMode ? series.filter(function (s) { return gspecs[s.key].on; }) : [];
    var roundMode = gaugeMode || donutMode;      // eigenes Rundinstrument, Verlaufslinie nur optional
    var side = cfg.cardLayout === 'side' && !roundMode;
    var names = buildNames(series, cfg.seriesLabel);
    // Zusatzwerte: eigene Beschriftung, sonst nach seriesLabel (reading = Reading, device = Gerät, full = Gerät · Reading)
    var info = (cfg.info || []).map(function (x) {
      var m = cfg.seriesLabel, lab = x.label;
      if (!lab) lab = m === 'full' ? x.dev + ' · ' + x.reading : m === 'device' ? x.dev : x.reading;
      return { label: lab || x.reading || '', unit: x.unit || '', value: x.value };
    });
    var buf = {}, muted = cfg._muted || {};
    applyColors(series, pal, cfg.seriesColors);
    series.forEach(function (s) { buf[s.key] = ((cfg.buffer || {})[s.key] || []).slice(-maxLen); });

    var card = mkz('div', 'position:relative;box-sizing:border-box;padding:10px 12px ' + (side ? '10px' : '0') + ' 12px;border-radius:12px;overflow:visible;'
      + 'background:' + (cs.bg !== undefined ? cs.bg : (cfg.cardBg ? CARD_BG : 'transparent')) + ';'   // Kachel nur mit cardBackground on
      + (cs.fg ? 'color:' + cs.fg + ';' : '')
      + (cs.border ? 'border:1px solid rgba(127,127,127,0.25);' : ''));
    box.appendChild(card);

    // Titelzeile (Icon + Titel): immer im side-Layout, sonst nur wenn gesetzt
    if (cfg.iconHtml || (!cfg.hideTitle && (side || cfg.cardTitle))) {
      var tRow = mkz('div', 'display:flex;align-items:center;gap:10px;font-size:14px;font-weight:600;margin-bottom:' + (side ? '10px' : '4px') + ';');
      if (cfg.iconHtml) {
        var ic = mkz('span', 'display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;flex-shrink:0;');
        ic.innerHTML = cfg.iconHtml;
        Array.prototype.forEach.call(ic.querySelectorAll('svg,img'), function (e) { e.style.width = zi(28) + 'px'; e.style.height = zi(28) + 'px'; });
        tRow.appendChild(ic);
      }
      if (!cfg.hideTitle) tRow.appendChild(mkz('span', 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;', cfg.cardTitle || (series[0] ? series[0].dev : dev)));
      card.appendChild(tRow);
    }

    var chartEl, title, big, unitEl, trendEl, extEl, right, list, gaugeRow, gaugeEls = [], gauges = [], donutEl, donutList;
    if (donutMode) {
      // Diagramm links, Legende mit Wert und Anteil rechts (bei wenig Platz darunter)
      var dh = Math.max(100, Math.min(400, cfg.height || 170));
      gaugeRow = mkz('div', 'display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:6px 16px;');
      var radialT = dType === 'radial';      // radial: Namen stehen an den Ringen, keine Legende daneben
      donutEl = mkz('div', 'contain:inline-size;flex:1 1 ' + Math.round(dh * (dType === 'half' ? 1.6 : radialT ? 1.4 : 1)) + 'px;min-width:120px;max-width:'
                   + (radialT ? '100%' : Math.round(dh * (dType === 'half' ? 2.2 : 1.6)) + 'px') + ';height:' + dh + 'px;');
      donutList = mkz('div', 'display:grid;grid-template-columns:auto auto auto;column-gap:12px;row-gap:5px;font-size:12px;flex:0 1 auto;align-content:center;');
      if (radialT && gSeries.length) donutList.style.display = 'none';
      if (!gSeries.length) donutList.appendChild(mkz('div', 'font-size:12px;opacity:.7;padding:8px 0;',
        series.length ? 'Alle Serien in donutScale auf off' : 'Keine Serien – Attribut watchList setzen'));
      else gaugeEls.push(donutEl);
      gaugeRow.appendChild(donutEl); gaugeRow.appendChild(donutList);
      extEl = mkz('div', 'font-size:11px;opacity:.65;margin-top:2px;');
      card.appendChild(gaugeRow); card.appendChild(extEl);
      if (cfg.gaugeTrend) {
        chartEl = mkz('div', 'contain:inline-size;height:50px;margin:2px -12px 0 -12px;');
        card.appendChild(chartEl);
      } else {
        chartEl = mkz('div', 'display:none;');
        card.style.paddingBottom = zi(8) + 'px';
      }
    } else if (gaugeMode) {
      // Gauges nebeneinander, darunter Zusatzwerte und optional die Verlaufslinie
      var gh = Math.max(80, Math.min(400, cfg.height || 150));
      gaugeRow = mkz('div', 'display:flex;flex-wrap:wrap;justify-content:center;gap:6px;');   // zu wenig Platz: nächste Zeile
      if (!gSeries.length) gaugeRow.appendChild(mkz('div', 'font-size:12px;opacity:.7;padding:8px 0;',
        series.length ? 'Alle Serien in gaugeScale auf off' : 'Keine Serien – Attribut watchList setzen'));
      gSeries.forEach(function (s) {
        var g = mkz('div', 'contain:inline-size;flex:1 1 ' + GAUGE_MINW + 'px;min-width:' + GAUGE_MINW + 'px;height:' + gh + 'px;cursor:pointer;');
        g.title = 'Klicken zum Ein-/Ausblenden im Verlauf';
        g.onclick = function () { muted[s.key] = !muted[s.key]; render(); };
        gaugeEls.push(g); gaugeRow.appendChild(g);
      });
      extEl = mkz('div', 'font-size:11px;opacity:.65;margin-top:2px;');
      card.appendChild(gaugeRow); card.appendChild(extEl);
      if (cfg.gaugeTrend) {
        chartEl = mkz('div', 'contain:inline-size;height:50px;margin:2px -12px 0 -12px;');
        card.appendChild(chartEl);
      } else {
        chartEl = mkz('div', 'display:none;');
        card.style.paddingBottom = zi(8) + 'px';
      }
    } else if (side) {
      var body = mkz('div', 'display:flex;align-items:center;gap:16px;');
      list = mkz('div', 'display:grid;grid-template-columns:auto auto;column-gap:18px;row-gap:5px;font-size:12px;flex:0 0 auto;align-content:center;');
      chartEl = mkz('div', 'contain:inline-size;flex:1 1 auto;min-width:0;height:' + (cfg.height || 110) + 'px;');
      body.appendChild(list); body.appendChild(chartEl);
      card.appendChild(body);
    } else {
      var head = mkz('div', 'display:flex;align-items:flex-start;justify-content:space-between;gap:10px;');
      var left = mkz('div', 'min-width:0;flex:1 1 auto;');
      title = mkz('div', 'font-size:12px;opacity:.75;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;');
      // Feste Höhen/Zeilenhöhen: Skins (span-Regeln, Ersatzschrift für ▲▼) dürfen die Zeile nicht verschieben
      var valRow = mkz('div', 'display:flex;align-items:baseline;gap:5px;margin-top:2px;height:32px;overflow:visible;');
      big = mkz('span', 'font-size:28px;font-weight:600;line-height:32px;font-variant-numeric:tabular-nums;white-space:nowrap;');
      unitEl = mkz('span', 'font-size:14px;line-height:16px;opacity:.7;white-space:nowrap;');
      trendEl = mkz('span', 'display:inline-block;width:1.2em;font-size:12px;line-height:12px;opacity:.7;margin-left:4px;text-align:center;');
      extEl = mkz('div', 'font-size:11px;opacity:.65;margin-top:2px;');
      right = mkz('div', 'display:flex;flex-direction:column;align-items:flex-end;gap:3px;font-size:11px;flex:0 1 auto;min-width:0;');
      valRow.appendChild(big); valRow.appendChild(unitEl); valRow.appendChild(trendEl);
      left.appendChild(title); left.appendChild(valRow); left.appendChild(extEl);
      head.appendChild(left); head.appendChild(right);
      chartEl = mkz('div', 'contain:inline-size;height:' + (cfg.height || 110) + 'px;margin:4px -12px 0 -12px;');
      card.appendChild(head); card.appendChild(chartEl);
    }

    var inst = { el: chartEl, chart: null, box: box, ros: [], extra: [] };

    function lastOf(k) { var a = buf[k]; return a && a.length ? a[a.length - 1] : null; }

    function infoText(x) {
      var v = x.value;
      if (v === undefined || v === null || v === '') return '–';
      var m = /^\s*(-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)(.*)$/.exec(String(v));
      if (m) { var u = x.unit || m[2].trim(); return m[1] + (u ? ' ' + u : ''); }
      return String(v) + (x.unit ? ' ' + x.unit : '');
    }

    // Name wie überall (Beschriftung / seriesLabel), kein fester Text
    function seriesLabel(s) { return names[s.key]; }

    // In gleich breite Zeitabschnitte mitteln -> saubere Kurve.
    // Die Abschnitte liegen auf einem festen Zeitraster (Vielfache der Schrittweite, grob gestuft), nicht am Fensteranfang:
    // dieselben Werte landen immer im selben Abschnitt, die Kurve wandert nur nach links statt sich zu verformen.
    // Leere Abschnitte halten den letzten Wert, der Endpunkt ist exakt der aktuelle Wert.
    var STEPS = [1, 2, 5, 10, 15, 20, 30, 60, 120, 300, 600, 900, 1200, 1800, 3600, 7200, 14400, 21600, 43200, 86400];
    function resample(a, t0, now, n) {
      if (!a.length) return [];
      var last = a[a.length - 1], i = 0, held = a[0][1];
      while (i < a.length && a[i][0] < t0) { held = a[i][1]; i++; }     // Wert vor dem Fenster = Startwert
      if (i === 0) t0 = Math.max(t0, a[0][0]);                          // Serie beginnt erst im Fenster
      var t1 = Math.max(now, last[0]);
      if (t1 <= t0) return [[t1, last[1]]];
      var raw = (t1 - t0) / n / 1000, step = STEPS[STEPS.length - 1];
      for (var q = 0; q < STEPS.length; q++) { if (STEPS[q] >= raw) { step = STEPS[q]; break; } }
      step *= 1000;
      var g0 = Math.floor(t0 / step) * step, out = [[t0, held]];
      for (var bs = g0; bs < t1; bs += step) {
        var be = bs + step, sum = 0, cnt = 0;
        while (i < a.length && a[i][0] < be) { sum += a[i][1]; cnt++; held = a[i][1]; i++; }
        out.push([Math.min(t1, Math.max(t0, bs + step / 2)), cnt ? sum / cnt : held]);
      }
      out.push([t1, last[1]]);
      return out;
    }

    function updateSide() {
      list.innerHTML = '';
      series.forEach(function (s) {
        var lab = mkz('span', 'display:flex;align-items:center;gap:6px;opacity:' + (muted[s.key] ? '.35' : '.8') + ';white-space:nowrap;cursor:pointer;');
        if (series.length > 1) lab.appendChild(mkz('span', 'width:8px;height:8px;border-radius:50%;flex-shrink:0;background:' + s.color));
        lab.appendChild(mkz('span', '', seriesLabel(s)));
        var l = lastOf(s.key);
        var val = mkz('b', 'white-space:nowrap;cursor:pointer;font-variant-numeric:tabular-nums;' + (muted[s.key] ? 'opacity:.35;' : ''), l ? withUnit(l[1], s.unit) : '–');
        lab.title = val.title = 'Klicken zum Ein-/Ausblenden';
        lab.onclick = val.onclick = function () { muted[s.key] = !muted[s.key]; render(); };
        list.appendChild(lab); list.appendChild(val);
      });
      info.forEach(function (x) {
        list.appendChild(mkz('span', 'opacity:.8;white-space:nowrap;', x.label));
        list.appendChild(mkz('b', 'white-space:nowrap;', infoText(x)));
      });
      growOnly(list);
    }

    function updateGauges() {
      var tc = cs.fg || textColorOf(box);
      gSeries.forEach(function (s, i) {
        var ch = gauges[i];
        if (!ch) return;
        var a = buf[s.key] || [], l = lastOf(s.key);
        var g = gaugeScale(gspecs[s.key], s, a.map(function (x) { return x[1]; }));
        var v = l ? l[1] : null;
        var vc = v === null ? alpha(tc, 0.4) : (g.auto && s.neg && v < 0) ? s.neg : gaugeColorAt(g, Math.max(g.min, Math.min(g.max, v)));
        var w = ch.getWidth() || 150, h = ch.getHeight() || 150;
        var R = Math.max(40 * k, Math.min(w * 0.46, h * 0.5)), aw = Math.max(6 * k, Math.round(R * 0.14));
        var base = { type: 'gauge', startAngle: 215, endAngle: -35, min: g.min, max: g.max,
                     radius: R, center: [w / 2, h * 0.5 + R * 0.12], splitNumber: 1, animationDurationUpdate: 700 };
        var main = Object.assign({}, base, {
          id: 'g_main',
          // Skala blass, darüber der Bogen bis zum aktuellen Wert in dessen Farbe
          // kein progress: ECharts stürzt ab, wenn progress.show umschaltet; Füllung daher über die Skalenfarben
          axisLine: { roundCap: false, lineStyle: { width: aw, color: gaugeLine(g, v, g.auto && s.neg ? s.neg : '', 0.22, vc),
                                                     shadowBlur: cs.glow || 0, shadowColor: cs.glow ? vc : 'transparent' } },
          progress: { show: false },
          pointer: { show: false }, anchor: { show: false },
          axisTick: { show: false }, splitLine: { show: false },
          axisLabel: { show: R >= 55 * k, distance: aw + zi(3), color: alpha(tc, 0.55), fontSize: zi(9), formatter: function (x) { return fmtNum(x); } },
          title: { show: !cfg.hideTitle, offsetCenter: [0, Math.round(R * 0.62)], color: alpha(tc, 0.8), fontSize: zi(11), overflow: 'truncate', width: R * 1.1 },
          detail: { offsetCenter: [0, 0], valueAnimation: true,
                    formatter: function (x) { return '{v|' + fmtNum(x) + '}' + (s.unit ? '{u| ' + s.unit + '}' : ''); },
                    rich: { v: { fontSize: Math.max(zi(14), Math.min(zi(34), Math.round(R * 0.4))), fontWeight: 600, color: tc },
                            u: { fontSize: Math.max(zi(10), Math.round(R * 0.16)), color: alpha(tc, 0.7) } } },
          data: [{ value: v === null ? g.min : v, name: names[s.key] }]
        });
        if (v === null) main.detail.formatter = function () { return '{v|–}'; };
        var opt = { series: [main] };
        if (cfg.showExtremes && a.length) {      // Min/Max der Puffer-Werte als Markierungen am Bogen
          var mn = Infinity, mx = -Infinity;
          a.forEach(function (x) { if (x[1] < mn) mn = x[1]; if (x[1] > mx) mx = x[1]; });
          opt.series.push(Object.assign({}, base, {
            id: 'g_ext', axisLine: { show: false }, axisTick: { show: false }, splitLine: { show: false }, axisLabel: { show: false },
            progress: { show: false }, anchor: { show: false }, title: { show: false }, detail: { show: false },
            pointer: { icon: 'triangle', length: Math.round(aw * 0.7), width: Math.round(aw * 0.8), offsetCenter: [0, -Math.round(R - aw - 3)] },
            tooltip: { show: false }, silent: true,
            data: [{ value: mn, itemStyle: { color: alpha(tc, 0.6) } }, { value: mx, itemStyle: { color: alpha(tc, 0.6) } }]
          }));
        }
        ch.setOption(opt, { replaceMerge: ['series'] });
      });
    }

    // Donut / Halbring / Torte: Anteile der aktuellen Werte (Betrag, negativ in Negativfarbe). Ringe: je Serie ein Ring über ihre Skala.
    function donutRows() {
      return gSeries.map(function (s) {
        var l = lastOf(s.key), v = l ? l[1] : null;
        return { s: s, v: v, a: v === null ? 0 : Math.abs(v), col: (s.neg && v !== null && v < 0) ? s.neg : s.color, off: !!muted[s.key] };
      });
    }
    function updateDonutList(rows, total, rings) {
      donutList.innerHTML = '';
      rows.forEach(function (r) {
        var op = r.off ? '.35' : '1';
        var lab = mkz('span', 'display:flex;align-items:center;gap:6px;white-space:nowrap;cursor:pointer;opacity:' + (r.off ? '.35' : '.8') + ';');
        lab.appendChild(mkz('span', 'width:8px;height:8px;border-radius:50%;flex-shrink:0;background:' + r.col));
        lab.appendChild(mkz('span', 'overflow:hidden;text-overflow:ellipsis;max-width:12em;', names[r.s.key]));
        var val = mkz('b', 'white-space:nowrap;text-align:right;cursor:pointer;font-variant-numeric:tabular-nums;opacity:' + op + ';', r.v === null ? '–' : withUnit(r.v, r.s.unit));
        var pc = rings ? r.pct : (total > 0 && !r.off ? r.a / total * 100 : null);
        var pct = mkz('span', 'white-space:nowrap;text-align:right;opacity:' + (r.off ? '.35' : '.6') + ';', pc === null || pc === undefined ? '' : fmtNum(pc) + ' %');
        lab.title = val.title = pct.title = 'Klicken zum Ein-/Ausblenden';
        lab.onclick = val.onclick = pct.onclick = function () { muted[r.s.key] = !muted[r.s.key]; render(); };
        donutList.appendChild(lab); donutList.appendChild(val); donutList.appendChild(pct);
      });
      growOnly(donutList);
    }
    // Umrechnung zwischen Einheiten mit SI-Vorsatz (W <-> kW, Wh <-> kWh, kW -> MW ...); sonst 1
    function unitFactor(from, to) {
      var P = { m: 1e-3, k: 1e3, M: 1e6, G: 1e9 };
      function split(u) { var m = /^([mkMG])(.+)$/.exec(u); return m ? [P[m[1]], m[2]] : [1, u]; }
      var a = split(from), b = split(to);
      if (a[1] === b[1] && a[1] !== '') return a[0] / b[0];
      if (from === b[1] && b[0] !== 1) return 1 / b[0];
      if (to === a[1] && a[0] !== 1) return a[0];
      return 1;
    }
    var measureCtx = null;
    function textW(t, fs, ff) {
      try {
        measureCtx = measureCtx || document.createElement('canvas').getContext('2d');
        measureCtx.font = '600 ' + fs + 'px ' + ff;
        return Math.ceil(measureCtx.measureText(t).width);
      } catch (e) { return String(t).length * fs * 0.6; }
    }
    function ringScale(rows) {
      rows.forEach(function (r) {
        var g = gaugeScale(gspecs[r.s.key], r.s, (buf[r.s.key] || []).map(function (x) { return x[1]; }));
        r.g = g;
        r.pct = r.v === null ? null : Math.max(0, Math.min(1, (r.v - g.min) / (g.max - g.min))) * 100;
        // Farbe nach Wert nur bei eigener Skala (Vorlage, Verlauf, Abschnitte), sonst Serienfarbe
        if (r.v !== null && gspecs[r.s.key].kind !== 'auto') r.col = gaugeColorAt(g, Math.max(g.min, Math.min(g.max, r.v)));
      });
    }
    function ringTip(list) {
      return Object.assign(tooltipBase(donutEl, k), { trigger: 'item', formatter: function (p) {
        var r = list[p.dataIndex]; if (!r || p.seriesId !== 'rings') return '';
        return '<div>' + p.marker + esc(names[r.s.key]) + ': <b>' + esc(r.v === null ? '–' : withUnit(r.v, r.s.unit)) + '</b>'
             + (r.pct === null ? '' : ' <span style="opacity:.7">(' + esc(fmtNum(r.pct)) + ' %)</span>') + '</div>'
             + '<div style="opacity:.7">Skala ' + esc(fmtNum(r.g.min)) + ' … ' + esc(withUnit(r.g.max, r.s.unit)) + '</div>';
      } });
    }
    // radial: Ringe über 270° (oben beginnend im Uhrzeigersinn), Name + Wert links am Ringanfang, Prozentskala außen
    function updateRadial(rows, ch, tc) {
      ringScale(rows);
      if (!ch) return;
      var n = rows.length, w = ch.getWidth() || 200, h = ch.getHeight() || 200;
      var axOff = cfg.donutAxis === 'off';
      // Skala außen: percent (Standard) | value (Werte der Skala der ersten Serie) | off; Einheit über donutAxisUnit (none = ohne)
      var axMode = /^(percent|value|off)$/.test(cfg.donutAxis) ? cfg.donutAxis : 'percent';
      var g0 = rows[0].g, span0 = g0.max - g0.min;
      var axUnit = cfg.donutAxisUnit === 'none' ? '' : (cfg.donutAxisUnit || (axMode === 'value' ? (rows[0].s.unit || '') : '%'));
      var axF = unitFactor(rows[0].s.unit || '', axUnit);      // z.B. W -> kW: Werte durch 1000
      var axLabel = function (v) {
        if (v > 100.001) return '';
        if (axMode === 'value') { var x = (g0.min + v / 100 * span0) * axF; return fmtNum(Math.abs(x) < 1e-9 ? 0 : x) + (axUnit ? ' ' + axUnit : ''); }
        return Math.round(v) + (axUnit === '%' ? '%' : axUnit ? ' ' + axUnit : '');
      };
      function stepFor(R) {
        if (axMode === 'value' && span0 > 0) {      // runde Werte als Teilung (je nach Größe etwa 3 bis 10 Striche)
          var vs = niceCeil(span0 * axF / (R >= 110 * k ? 10 : R >= 70 * k ? 5 : 3)) / axF;
          return vs / span0 * 100;
        }
        return R >= 110 * k ? 10 : R >= 70 * k ? 25 : 50;
      }
      function sideFor(R) {          // Platz links/rechts für die Skalenbeschriftung (breitestes Label)
        if (axOff) return 4;
        var st = stepFor(R), mw = 0;
        for (var v = 0; v <= 100.001; v += st) mw = Math.max(mw, textW(axLabel(v), zi(10), 'sans-serif'));
        return mw + zi(12);
      }
      var R = Math.max(30 * k, axOff ? Math.min(h / 2 - zi(4), w / 2 - zi(4)) : Math.min(h / 2 - zi(16), w / 2 - zi(34)));
      if (!axOff) R = Math.max(30 * k, Math.min(h / 2 - zi(16), w / 2 - sideFor(R)));
      var side = sideFor(R), step = stepFor(R);
      var inner = Math.max(R * 0.22, R - n * Math.max(10 * k, Math.min(17 * k, R * 0.78 / n)) * 1.2);
      var band = (R - inner) / n, bw = Math.max(4 * k, band * 0.5);      // schmale Ringe, halber Ringabstand
      var cx = w / 2, cy = h / 2;
      var rev = rows.slice().reverse();      // Kategorie 0 = innen -> erste Serie außen
      var fs = Math.max(zi(10), Math.min(zi(14), Math.round(band * 0.6))), FF = 'sans-serif', GAP = zi(8);
      // Beschriftung links oben: Wert + Einheit immer vollständig, nur der Name wird gekürzt.
      // Reicht der Platz links nicht, rückt das Diagramm nach rechts (soweit die Skala rechts noch passt).
      var txt = rows.map(function (r) {
        var val = r.v === null ? '–' : withUnit(r.v, r.s.unit), nm = cfg.hideTitle ? '' : names[r.s.key];
        return { val: val, nm: nm, wv: textW(val, fs, FF), wn: nm ? textW(nm, fs, FF) : 0 };
      });
      var need = 0;
      txt.forEach(function (t) { need = Math.max(need, t.wv + (t.nm ? GAP + t.wn : 0)); });
      var cxMax = w - R - side;
      cx = Math.max(w / 2, Math.min(cxMax, need + bw / 2 + zi(10)));
      var labels = [];
      rows.forEach(function (r, i) {
        var rr = inner + (n - 1 - i + 0.5) * band, x = cx - bw / 2 - zi(6), y = cy - rr, t = txt[i];
        labels.push({ id: 'val_' + i, type: 'text', silent: true, x: x, y: y,
                      style: { text: t.val, align: 'right', verticalAlign: 'middle', fill: r.col, fontSize: fs, fontWeight: 600, fontFamily: FF } });
        var room = x - t.wv - GAP - 2;
        if (t.nm && room >= 16) labels.push({ id: 'nam_' + i, type: 'text', silent: true, x: x - t.wv - GAP, y: y,
                      style: { text: t.nm, align: 'right', verticalAlign: 'middle', fill: r.col, fontSize: fs, fontWeight: 600, fontFamily: FF,
                               opacity: 0.85, width: room, overflow: 'truncate' } });
      });
      ch.setOption({
        tooltip: ringTip(rev),
        polar: { radius: [inner, R], center: [cx, cy] },
        angleAxis: { type: 'value', min: 0, max: 400 / 3, startAngle: 90, clockwise: true, interval: step,      // 100 % = 270°
                     axisLine: { show: false }, axisTick: { show: false }, splitLine: { show: false },
                     axisLabel: { show: R >= 50 * k && axMode !== 'off', color: alpha(tc, 0.6), fontSize: zi(10), margin: zi(6), formatter: axLabel } },
        radiusAxis: { type: 'category', data: rev.map(function (r) { return r.s.key; }), show: false },
        series: [
          { id: 'rings', type: 'bar', coordinateSystem: 'polar', roundCap: true, barWidth: bw, z: 2, animationDurationUpdate: 700,
            data: rev.map(function (r) {
              return { value: r.pct || 0, itemStyle: { color: r.col, shadowBlur: cs.glow || 0, shadowColor: cs.glow ? r.col : 'transparent' } };
            }) }],
        graphic: labels
      }, { replaceMerge: ['series', 'graphic'] });
      // Spur (grau, 270°) als Grafik unter den Balken: eine zweite Balkenserie mit barGap -100% wird im Polar-Koordinatensystem zu schmal
      var tracks = [];
      try {
        var d = ch.getModel().getSeriesByIndex(0).getData();
        for (var ti = 0; ti < d.count(); ti++) {
          var l = d.getItemLayout(ti);
          if (!l) continue;
          tracks.push({ id: 'trk_' + ti, type: 'sector', silent: true, z: 0,
                        shape: { cx: cx, cy: cy, r0: l.r0, r: l.r, startAngle: -Math.PI / 2, endAngle: Math.PI, clockwise: true, cornerRadius: (l.r - l.r0) / 2 },
                        style: { fill: alpha(tc, 0.1) } });
        }
      } catch (e) { /* ignore */ }
      ch.setOption({ graphic: labels.concat(tracks) }, { replaceMerge: ['graphic'] });
    }

    function updateDonut() {
      var ch = gauges[0];
      var rows = donutRows();
      var tc = cs.fg || textColorOf(box);
      if (!rows.length) return;
      if (dType === 'radial') { updateRadial(rows, ch, tc); return; }
      if (dType === 'rings') {
        ringScale(rows);
        updateDonutList(rows, 0, true);
        if (!ch) return;
        var vis = rows.filter(function (r) { return !r.off; }), n = vis.length || 1;
        var w = ch.getWidth() || 150, h = ch.getHeight() || 150, R = Math.max(30 * k, Math.min(w, h) / 2 - zi(4));
        var inner = Math.max(R * 0.28, R - n * Math.max(9 * k, Math.min(22 * k, R * 0.7 / n)) * 1.25);
        var bw = Math.max(5 * k, (R - inner) / n * 0.78);
        var rev = vis.slice().reverse();      // Kategorie 0 = innen -> erste Serie außen
        ch.setOption({
          tooltip: ringTip(rev),
          polar: { radius: [inner, R], center: ['50%', '50%'] },
          angleAxis: { type: 'value', min: 0, max: 100, startAngle: 90, clockwise: true, show: false },
          radiusAxis: { type: 'category', data: rev.map(function (r) { return r.s.key; }), show: false },
          series: [{ id: 'rings', type: 'bar', coordinateSystem: 'polar', roundCap: true, barWidth: bw, barCategoryGap: '0%',
                     showBackground: true, backgroundStyle: { color: alpha(tc, 0.1) }, animationDurationUpdate: 700,
                     data: rev.map(function (r) {
                       return { value: r.pct || 0, itemStyle: { color: r.col, shadowBlur: cs.glow || 0, shadowColor: cs.glow ? r.col : 'transparent' } };
                     }) }],
          graphic: [{ id: 'ctr', type: 'text', left: 'center', top: 'middle', silent: true, style: { text: '' } }]
        }, { replaceMerge: ['series'] });
        return;
      }
      var total = 0, units = {};
      rows.forEach(function (r) { if (!r.off) { total += r.a; units[r.s.unit || ''] = 1; } });
      updateDonutList(rows, total, false);
      if (!ch) return;
      var half = dType === 'half', pie = dType === 'pie';
      var w2 = ch.getWidth() || 150, h2 = ch.getHeight() || 150;
      var Rr = half ? Math.max(30 * k, Math.min(w2 / 2 - zi(4), h2 - zi(12))) : Math.max(30 * k, Math.min(w2, h2) / 2 - zi(4));
      var cy = half ? (h2 + Rr) / 2 : h2 / 2;      // Halbring senkrecht mittig
      var data = rows.filter(function (r) { return !r.off && r.a > 0; }).map(function (r) {
        return { name: names[r.s.key], value: r.a, key: r.s.key, itemStyle: { color: r.col, shadowBlur: cs.glow || 0, shadowColor: cs.glow ? r.col : 'transparent' } };
      });
      if (!data.length) data.push({ name: '', value: 1, itemStyle: { color: alpha(tc, 0.12) }, tooltip: { show: false }, emphasis: { disabled: true }, silent: true });
      if (half) data.push({ name: '', value: data.reduce(function (a, d) { return a + d.value; }, 0),   // unsichtbare untere Hälfte
                            itemStyle: { color: 'none' }, tooltip: { show: false }, emphasis: { disabled: true }, label: { show: false }, silent: true });
      var uk = Object.keys(units), ctr = '';
      if (!pie && uk.length === 1 && total > 0) ctr = '{v|' + fmtNum(total) + '}' + (uk[0] ? '{u| ' + uk[0] + '}' : '') + (cfg.hideTitle ? '' : '\n{t|Gesamt}');
      var fs = Math.max(z(13), Math.min(z(30), Math.round(Rr * (half ? 0.3 : 0.26))));
      ch.setOption({
        tooltip: Object.assign(tooltipBase(donutEl, k), { trigger: 'item', formatter: function (p) {
          if (!p.data || !p.data.key) return '';
          var r = rows.filter(function (x) { return x.s.key === p.data.key; })[0];
          return '<div>' + p.marker + esc(p.name) + ': <b>' + esc(withUnit(r.v, r.s.unit)) + '</b> <span style="opacity:.7">('
               + esc(fmtNum(total > 0 ? r.a / total * 100 : 0)) + ' %)</span></div>';
        } }),
        series: [{ id: 'donut', type: 'pie', radius: pie ? [0, Rr] : [Rr * (half ? 0.62 : 0.64), Rr], center: [w2 / 2, cy],
                   startAngle: half ? 180 : 90, clockwise: true, avoidLabelOverlap: false, label: { show: false }, labelLine: { show: false },
                   padAngle: data.length > 1 ? (pie ? 1 : 2) : 0,      // Lücke zwischen den Segmenten (ECharts >= 5.5)
                   itemStyle: { borderRadius: 0 },
                   emphasis: { scale: true, scaleSize: 4 }, animationDurationUpdate: 700, data: data }],
        graphic: [{ id: 'ctr', type: 'text', silent: true, x: w2 / 2, y: half ? cy - fs * 0.35 : cy,
                    style: { text: ctr, align: 'center', verticalAlign: half ? 'bottom' : 'middle',
                             rich: { v: { fontSize: fs, fontWeight: 600, fill: tc }, u: { fontSize: Math.max(zi(10), Math.round(fs * 0.5)), fill: alpha(tc, 0.7) },
                                     t: { fontSize: zi(11), fill: alpha(tc, 0.6), lineHeight: zi(16) } } } }]
      }, { replaceMerge: ['series'] });
    }

    function updateHead() {
      if (donutMode) {
        updateDonut();
        extEl.innerHTML = '';
        info.forEach(function (x) {
          var r = mkz('div', 'text-align:center;');
          r.appendChild(mkz('span', '', x.label + ': '));
          r.appendChild(mkz('b', '', infoText(x)));
          extEl.appendChild(r);
        });
        return;
      }
      if (gaugeMode) {
        updateGauges();
        extEl.innerHTML = '';
        if (cfg.showExtremes && series.length === 1 && buf[series[0].key].length) {
          var a0 = buf[series[0].key], mn0 = Infinity, mx0 = -Infinity;
          a0.forEach(function (x) { if (x[1] < mn0) mn0 = x[1]; if (x[1] > mx0) mx0 = x[1]; });
          extEl.appendChild(mkz('div', 'text-align:center;', '↓ ' + withUnit(mn0, series[0].unit) + '   ↑ ' + withUnit(mx0, series[0].unit)));
        }
        info.forEach(function (x) {
          var r = mkz('div', 'text-align:center;');
          r.appendChild(mkz('span', '', x.label + ': '));
          r.appendChild(mkz('b', '', infoText(x)));
          extEl.appendChild(r);
        });
        return;
      }
      if (side) { updateSide(); return; }
      var p = series[0];
      if (!p) { title.textContent = 'Keine Serien – Attribut watchList setzen'; big.textContent = '–'; return; }
      title.textContent = names[p.key];
      title.style.display = cfg.hideTitle ? 'none' : '';
      var l = lastOf(p.key), a = buf[p.key];
      big.textContent = l ? fmtNum(l[1]) : '–';
      unitEl.textContent = p.unit || '';
      trendEl.textContent = '\u00a0';      // nie leer: leeres Feld hat keine Grundlinie
      if (a.length > 1) {
        var d = a[a.length - 1][1] - a[a.length - 2][1];
        trendEl.textContent = d > 0 ? '▲' : (d < 0 ? '▼' : '\u00a0');
      }
      extEl.innerHTML = '';
      if (cfg.showExtremes && a.length) {
        var mn = Infinity, mx = -Infinity;
        a.forEach(function (x) { if (x[1] < mn) mn = x[1]; if (x[1] > mx) mx = x[1]; });
        extEl.appendChild(mkz('div', '', '↓ ' + withUnit(mn, p.unit) + '   ↑ ' + withUnit(mx, p.unit)));
      }
      info.forEach(function (x) {
        var r = mkz('div', '');
        r.appendChild(mkz('span', '', x.label + ': '));
        r.appendChild(mkz('b', '', infoText(x)));
        extEl.appendChild(r);
      });
      right.innerHTML = '';
      if (series.length < 2) return;
      series.forEach(function (s) {
        var row = mkz('div', 'display:flex;align-items:center;gap:5px;cursor:pointer;white-space:nowrap;max-width:100%;' + (muted[s.key] ? 'opacity:.35;' : ''));
        row.title = 'Klicken zum Ein-/Ausblenden';
        row.appendChild(mkz('span', 'width:8px;height:8px;border-radius:50%;flex-shrink:0;background:' + s.color));
        row.appendChild(mkz('span', 'opacity:.75;overflow:hidden;text-overflow:ellipsis;', names[s.key]));
        var lv = lastOf(s.key);
        row.appendChild(mkz('b', '', lv ? withUnit(lv[1], s.unit) : '–'));
        row.onclick = function () { muted[s.key] = !muted[s.key]; render(); };
        right.appendChild(row);
      });
    }

    function render() {
      if (hiddenNow(inst)) return;
      updateHead();
      var chart = inst.chart;
      if (!chart) return;
      var now = Date.now();
      var tc = cs.fg || textColorOf(box);
      // Zeitfenster: fest (cardHours) oder Beginn der Serie mit der kürzesten Historie
      var winStart = 0;
      if (cfg.cardHours > 0) winStart = now - cfg.cardHours * 3600000;
      else series.forEach(function (s) {
        var a = buf[s.key];
        if (a && a.length && !muted[s.key] && a[0][0] > winStart) winStart = a[0][0];
      });
      if (!winStart) winStart = now - 3600000;
      var units = [], axisOf = {};
      series.forEach(function (s) {
        var u = s.unit || '';
        if (units.indexOf(u) < 0) units.push(u);
        axisOf[s.key] = units.indexOf(u);   // jede Einheit eigene (unsichtbare) Skala
      });
      var opt = {
        animationDurationUpdate: 700,
        animationEasingUpdate: 'cubicOut',
        grid: { left: side ? zi(4) : 0, right: zi(14), top: zi(roundMode ? 8 : 14), bottom: side ? zi(4) : 0 },   // Platz für den Puls
        xAxis: { type: 'time', show: false, min: winStart, max: now },
        yAxis: (units.length ? units : ['']).map(function () {
          return { type: 'value', show: false, scale: true,
                   min: function (v) { return v.min - (v.max - v.min || 1) * 0.15; },
                   max: function (v) { return v.max + (v.max - v.min || 1) * 0.12; } };
        }),
        tooltip: tooltipBase(chartEl, k),      // Card/Verlaufslinie ist flach: Tooltip darf über das Widget hinausragen
        series: []
      };
      opt.tooltip.formatter = function (ps) {
        // ausgeblendete Serien (leere Daten) liefern Einträge ohne Wert -> überspringen
        ps = (ps || []).filter(function (p) {
          return String(p.seriesId).indexOf('ser_') === 0 && Array.isArray(p.value) && series[p.seriesIndex] && !muted[series[p.seriesIndex].key];
        });
        if (!ps.length) return '';
        var ts = ps[0].value[0];
        var h = '<div style="opacity:.75;margin-bottom:3px">' + (sameDay(new Date(ts), new Date()) ? '' : fmtDate(ts) + ' ') + fmtTime(ts, true) + '</div>';
        ps.forEach(function (p) {
          var s = series[p.seriesIndex];
          h += '<div>' + p.marker + esc(names[s.key]) + ': <b>' + esc(withUnit(p.value[1], s.unit)) + '</b></div>';
        });
        return h;
      };
      var nb = Math.max(8, Math.round((chartEl.clientWidth || 300) / ((cs.bar ? 9 * series.length : 12) * k)));
      var rs = {}, negAx = {};      // Achsen mit negativen Werten: Fläche ab der Nulllinie, sonst wie bisher ab dem unteren Rand
      series.forEach(function (s) {
        rs[s.key] = muted[s.key] ? [] : resample(buf[s.key] || [], winStart, now, nb);
        if (rs[s.key].some(function (d) { return d[1] < 0; })) negAx[axisOf[s.key]] = true;
      });
      series.forEach(function (s, i) {
        var data = rs[s.key], nax = negAx[axisOf[s.key]];
        if (cs.bar && data.length > 2) {   // Balken: nur die Zeitabschnitte, keine halben Randbalken; letzter = aktueller Wert
          data = data.slice(1, -1);
          data[data.length - 1] = [data[data.length - 1][0], data.length ? lastOf(s.key)[1] : 0];
        }
        var line = {
          id: 'ser_' + s.key, name: names[s.key], type: cs.bar ? 'bar' : 'line', barMaxWidth: z(10), barGap: '20%',
          yAxisIndex: axisOf[s.key], data: data, smooth: 0.35, smoothMonotone: 'x', showSymbol: false, symbol: 'circle', symbolSize: z(6),
          lineStyle: { width: z(i === 0 ? (cs.width || 2.5) : 1.6), color: s.color }, itemStyle: { color: s.color }, z: 10 - i
        };
        if (s.neg) {   // Plus/Minus-Farben: Farbe kommt aus visualMap, Nulllinie gepunktet
          delete line.lineStyle.color; delete line.itemStyle.color;
          if (!cs.bar && cs.area) line.areaStyle = { origin: nax ? 'auto' : 'start', opacity: 0.25 };
        } else if (!cs.bar && cs.area) {
          var top = i === 0 ? cs.area[0] : cs.area[1];
          line.areaStyle = nax ? zeroArea(data, s.color, top) : { origin: 'start', color: gradient(s.color, top) };
        }
        if (cs.bar) { var br = z(2); line.itemStyle.borderRadius = [br, br, 0, 0]; line.itemStyle.opacity = i === 0 ? 0.9 : 0.75; line.data = flipNegRadius(line.data, [br, br, 0, 0]); }
        if (cs.glow) { line.lineStyle.shadowBlur = z(cs.glow); line.lineStyle.shadowColor = s.color; }
        opt.series.push(line);
      });
      series.forEach(function (s, i) {      // pulsierender Punkt je Serie
        var l = lastOf(s.key);
        var pc = (s.neg && l && l[1] < 0) ? s.neg : s.color;
        opt.series.push({
          id: 'pulse_' + s.key, type: 'effectScatter', yAxisIndex: axisOf[s.key],
          data: (l && !muted[s.key]) ? [[Math.max(now, l[0]), l[1]]] : [],
          symbolSize: z(i === 0 ? 7 : 5), rippleEffect: { scale: 3, brushType: 'stroke', period: 3 },
          itemStyle: { color: pc }, silent: true, tooltip: { show: false }, z: 20
        });
      });
      series.forEach(function (s) {
        if (s.neg && !muted[s.key]) opt.series.push(zeroSeries(s.key, axisOf[s.key], winStart, now, tc, z(1)));
      });
      opt.visualMap = colorVisualMaps(series);
      chart.setOption(opt, { replaceMerge: ['visualMap', 'series'] });
      if (cs.bar) alignPulses();
    }

    // Balken mehrerer Serien stehen versetzt nebeneinander: Punkt auf die Spitze des letzten Balkens setzen
    function alignPulses() {
      var chart = inst.chart, upd = [];
      series.forEach(function (s, i) {
        if (muted[s.key]) return;
        var sm = chart.getModel().getSeriesByIndex(i);
        var d = sm && sm.getData(), n = d ? d.count() : 0;
        if (!n) return;
        var r = d.getItemLayout(n - 1), v = d.get(d.mapDimension('y'), n - 1);
        if (!r || !isFinite(v)) return;
        var x = chart.convertFromPixel({ xAxisIndex: 0 }, r.x + r.width / 2);
        upd.push({ id: 'pulse_' + s.key, data: [[x, v]] });
      });
      if (upd.length) chart.setOption({ series: upd });
    }
    if (cs.bar) inst.onResize = function () { renderSoon(); };

    var renderSoon = throttle(render, 250);

    function onTick(k, ts, v) {
      if (!buf[k]) return;
      buf[k].push([ts, v]);
      while (buf[k].length > maxLen) buf[k].shift();
      renderSoon();
    }

    function onInfo(i, v) {
      if (!info[i]) return;
      info[i].value = v;
      updateHead();
    }

    updateHead();
    registerInforms(box, dev, series.map(function (s) { return s.key; }), onTick, info.length, onInfo);
    loadECharts(cfg.echarts, function (err) {
      if (err) { chartEl.innerHTML = '<div style="' + scalePx('font-size:11px;opacity:.6;padding:8px 12px', k) + '">ECharts konnte nicht geladen werden</div>'; return; }
      gaugeEls.forEach(function (el) { gauges.push(window.echarts.init(el, null, CRISP)); });
      inst.extra = gauges;
      if (gaugeEls.length) {
        // nur Instrumente mit geänderter Größe neu skalieren, gesammelt nach kurzer Ruhe
        var gResize = function (idx) {
          (idx || gauges.map(function (c, i) { return i; })).forEach(function (i) { if (gauges[i]) gauges[i].resize(); });
          if (donutMode) updateDonut(); else updateGauges();
        };
        var gro = null;
        try { gro = observeSize(gaugeEls, gResize, 120); } catch (e) { gro = null; }
        if (gro) inst.ros.push(gro); else window.addEventListener('resize', throttle(gResize, 150));
      }
      if (!roundMode || cfg.gaugeTrend) {
        inst.chart = window.echarts.init(chartEl, null, CRISP);
        // Ecken der Card: nur die Zeichenfläche abrunden (die Card selbst schneidet nicht mehr ab, sonst wäre der Tooltip weg)
        var vp = chartEl.firstChild;
        if (vp && vp.style && !side) { vp.style.borderRadius = '0 0 ' + zi(12) + 'px ' + zi(12) + 'px'; vp.style.overflow = 'hidden'; }
      }
      inst.refresh = render;
      track(inst);
      render();
    });

    var iv = setInterval(function () {      // Kante "jetzt" mitwandern lassen
      if (!attached(box)) { clearInterval(iv); dispose(inst); gauges = []; return; }
      render();
    }, 30000);

    // ändert sich die Breite deutlich (> 8 %), Widget im neuen Maßstab neu aufbauen (Werte und Ausblendungen bleiben)
    {
      var zro = observeSize([box], function () {
        var nk = autoZoom(box);
        if (Math.abs(nk - k) / k <= 0.08 || !attached(box)) return;
        clearInterval(iv); dispose(inst);
        var c2 = {}; for (var x in cfg) c2[x] = cfg[x];
        c2.buffer = buf; c2._muted = muted;
        box.innerHTML = '';
        FastWidget(box, c2);
      }, 250);
      if (zro) inst.ros.push(zro);
    }
    return { card: card, chart: chartEl };
  }


  /* ------------------------------------------------------------------ */
  /* Gauge (gaugeScale): Bereich und Farben                               */
  /*   on | [min max] [vorlage | farbe,farbe,... | bis:farbe ...]         */
  /* ------------------------------------------------------------------ */
  var GAUGE_PRESETS = {
    temp:     { label: 'Temperatur', min: -10, max: 40,
                stops: [[0, '#1e88e5'], [18, '#29b6f6'], [22, '#43a047'], [26, '#fb8c00'], [40, '#e53935']] },
    humidity: { label: 'Feuchte', min: 0, max: 100,
                stops: [[30, '#fb8c00'], [40, '#fdd835'], [60, '#43a047'], [70, '#29b6f6'], [100, '#1e88e5']] },
    power:    { label: 'Leistung', min: 0, max: null, colors: ['#43a047', '#fdd835', '#e53935'] },
    co2:      { label: 'CO₂', min: 400, max: 2000,
                stops: [[800, '#43a047'], [1000, '#c0ca33'], [1400, '#fb8c00'], [2000, '#e53935']] }
  };
  var GAUGE_MINW = 120;     // Mindestbreite je Gauge, darunter Umbruch in die nächste Zeile

  function presetForUnit(u) {
    u = (u || '').replace(/\s/g, '');
    if (/^°?[CF]$|^°$/.test(u)) return 'temp';
    if (/^%/.test(u)) return 'humidity';
    if (/^ppm$/i.test(u)) return 'co2';
    if (/^(k|M)?(W|VA|A)$/.test(u)) return 'power';
    return '';
  }

  // Rohe Zerlegung (auch für den Editor)
  function parseGaugeSpec(str) {
    var t = String(str || '').trim().split(/\s+/).filter(Boolean);
    var r = { on: false, min: null, max: null, kind: 'auto', preset: '', colors: [], stops: [] };
    if (!t.length || (t.length === 1 && t[0] === 'off')) return r;
    r.on = true;
    if (t.length === 1 && t[0] === 'on') return r;
    var num = /^-?\d+(\.\d+)?$/;
    if (t.length >= 2 && num.test(t[0]) && num.test(t[1])) { r.min = Number(t[0]); r.max = Number(t[1]); t = t.slice(2); }
    if (!t.length) return r;
    if (t.length === 1 && GAUGE_PRESETS[t[0]]) { r.kind = 'preset'; r.preset = t[0]; return r; }
    if (t.length === 1 && t[0].indexOf(',') > -1) { r.kind = 'gradient'; r.colors = t[0].split(',').filter(Boolean); return r; }
    t.forEach(function (x) {
      var m = /^(-?\d+(?:\.\d+)?):(.+)$/.exec(x);
      if (m) r.stops.push([Number(m[1]), m[2]]);
    });
    r.stops.sort(function (a, b) { return a[0] - b[0]; });
    if (r.stops.length) r.kind = 'sections';
    return r;
  }

  // gaugeScale mit mehreren Einträgen (Zeilen oder |): "spec" = für alle, "dev:reading=spec" = nur diese Serie
  function parseGaugeAttr(str) {
    var r = { def: '', per: {}, order: [] };
    String(str || '').split(/\s*(?:\n|\|)\s*/).forEach(function (line) {
      line = line.trim();
      if (!line) return;
      var m = /^([^\s=]+)\s*=\s*(.*)$/.exec(line);
      if (m) { if (!(m[1] in r.per)) r.order.push(m[1]); r.per[m[1]] = m[2].trim(); }
      else r.def = line;
    });
    return r;
  }
  function gaugeSpecFor(ga, s) {
    var k = [s.dev + ':' + s.reading, s.key, s.dev].filter(function (x) { return x in ga.per; })[0];
    return k !== undefined ? ga.per[k] : ga.def;
  }

  function niceCeil(v) {
    if (!(v > 0)) return 1;
    var p = Math.pow(10, Math.floor(Math.log(v) / Math.LN10)), f = v / p;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
  }

  // Fertige Skala für eine Serie: {min, max, stops|colors}
  function gaugeScale(spec, s, values) {
    var p = spec.kind === 'preset' ? GAUGE_PRESETS[spec.preset]
          : spec.kind === 'auto' ? GAUGE_PRESETS[presetForUnit(s.unit)] : null;
    var g = { min: 0, max: null, stops: null, colors: null };
    if (p) { g.min = p.min; g.max = p.max; g.stops = p.stops || null; g.colors = p.colors || null; }
    if (spec.kind === 'gradient') g.colors = spec.colors;
    if (spec.kind === 'sections') g.stops = spec.stops;
    if (!g.stops && !g.colors) g.colors = [alpha(s.color, 0.55), s.color];
    g.auto = spec.kind === 'auto' && !g.stops && !p;
    if (spec.min !== null) { g.min = spec.min; g.max = spec.max; return g; }
    // ohne festes Min/Max: Bereich wächst mit den gesehenen Werten (auch ins Negative)
    var mx = -Infinity, mn = Infinity;
    values.forEach(function (v) { if (v > mx) mx = v; if (v < mn) mn = v; });
    if (isFinite(mn) && mn < g.min) g.min = mn < 0 ? -niceCeil(-mn * 1.15) : 0;
    if (g.max === null) g.max = isFinite(mx) && mx > 0 ? niceCeil(mx * 1.15) : (g.min < 0 ? 0 : g.min + 100);
    else if (isFinite(mx) && mx > g.max) g.max = mx > 0 ? niceCeil(mx * 1.15) : 0;
    if (g.max <= g.min) g.max = g.min + 100;
    return g;
  }

  var colorCtx = null;
  function toHex(c) {          // beliebige CSS-Farbe -> #rrggbb
    try {
      colorCtx = colorCtx || document.createElement('canvas').getContext('2d');
      colorCtx.fillStyle = '#000'; colorCtx.fillStyle = c;
      var v = colorCtx.fillStyle;
      if (v.charAt(0) === '#') return v;
      var m = /(\d+),\s*(\d+),\s*(\d+)/.exec(v);
      return m ? '#' + [m[1], m[2], m[3]].map(function (x) { return ('0' + Number(x).toString(16)).slice(-2); }).join('') : '#888888';
    } catch (e) { return '#888888'; }
  }
  function mixHex(a, b, f) {
    a = toHex(a); b = toHex(b);
    var o = '#';
    for (var i = 1; i < 7; i += 2) {
      var x = parseInt(a.substr(i, 2), 16), y = parseInt(b.substr(i, 2), 16);
      o += ('0' + Math.round(x + (y - x) * f).toString(16)).slice(-2);
    }
    return o;
  }
  function gradAt(colors, f) {
    if (colors.length === 1) return colors[0];
    f = Math.max(0, Math.min(1, f)) * (colors.length - 1);
    var i = Math.min(Math.floor(f), colors.length - 2);
    return mixHex(colors[i], colors[i + 1], f - i);
  }
  function gaugeColorAt(g, v) {
    if (g.stops) {
      for (var i = 0; i < g.stops.length; i++) if (v <= g.stops[i][0]) return g.stops[i][1];
      return g.stops[g.stops.length - 1][1];
    }
    return gradAt(g.colors, (v - g.min) / (g.max - g.min));
  }
  // Skala blass, Bereich zwischen Nullpunkt und Wert in voller Farbe.
  // Nullpunkt: 0 wenn im Bereich, sonst das nähere Ende -> negative Werte füllen nach links.
  function gaugeLine(g, v, negColor, fade, vc) {
    var span = g.max - g.min, bands = gaugeBands(g), segs = [], prev = 0;
    bands.forEach(function (b) { if (b[0] > prev) segs.push([prev, b[0], b[1]]); prev = b[0]; });
    var z = g.min < 0 && g.max > 0 ? 0 : (g.max <= 0 ? g.max : g.min);
    var fz = (z - g.min) / span, fv = v === null ? fz : (Math.max(g.min, Math.min(g.max, v)) - g.min) / span;
    var fa = Math.min(fz, fv), fb = Math.max(fz, fv), out = [];
    function push(e, c) {
      if (out.length && out[out.length - 1][1] === c) out[out.length - 1][0] = e; else out.push([e, c]);
    }
    segs.forEach(function (sg) {
      var a = sg[0], b = sg[1], full = (negColor && fv < fz) ? negColor : (g.colors ? vc : sg[2]);   // Verlauf: Füllung in Wertfarbe (keine Streifen)
      if (b <= fa || a >= fb) { push(b, alpha(sg[2], fade)); return; }
      if (a < fa) push(fa, alpha(sg[2], fade));
      push(Math.min(b, fb), full);
      if (b > fb) push(b, alpha(sg[2], fade));
    });
    return out;
  }

  function gaugeBands(g) {     // Farbverlauf/Abschnitte für axisLine
    var out = [], span = g.max - g.min;
    if (g.stops) {
      g.stops.forEach(function (st) {
        var f = (st[0] - g.min) / span;
        if (f > 0 && f < 1) out.push([f, st[1]]);
      });
      out.push([1, gaugeColorAt(g, g.max)]);
      return out;
    }
    for (var i = 1; i <= 24; i++) out.push([i / 24, gradAt(g.colors, (i - 0.5) / 24)]);
    return out;
  }

  /* ------------------------------------------------------------------ */
  /* log-Modus: vollständiges Diagramm                                   */
  /* ------------------------------------------------------------------ */
  function FullWidget(box, cfg) {
    var dev = cfg.dev;
    var st = styleOf(cfg.chartStyle);
    var pal = PALETTES[st.pal];
    var hidden = hiddenSet(cfg.hideSeries);
    var allSeries = cfg.series || [];
    var names = buildNames(allSeries, cfg.seriesLabel);
    var meta = {};
    applyColors(allSeries, pal, cfg.seriesColors);
    allSeries.forEach(function (s) { meta[s.key] = s; });
    var visible = allSeries.filter(function (s) { return !hidden[s.key] && !hidden[s.dev]; });
    var last = {};
    Object.keys(cfg.last || {}).forEach(function (k) { last[k] = cfg.last[k]; });

    var storeKey = 'ec_' + dev + '_period';
    var hoursKey = 'ec_' + dev + '_hours';     // Zeitfenster des Verlaufs (heute), im Browser gemerkt
    var hours = Number(store(hoursKey)) || cfg.chartHours || 24;
    var period = store(storeKey) || cfg.defaultView || 'raw';
    if (!PERIODS.some(function (p) { return p.id === period; })) period = 'raw';
    // Ansichten (kommen aus den Vorlagen chartPresetRaw / chartPresetPeriod)
    var VIEWS = ['auto', 'line', 'area', 'band', 'range', 'rangeLine', 'bar', 'barRange', 'stacked', 'lollipop', 'box', 'ticks', 'stripes', 'layers'];
    // Aussehen je Ansicht (Verlauf / Stunden bis Jahre): kommt fertig aufgelöst aus Perl (Vorlage chartPresetRaw / chartPresetPeriod)
    var LOOKD = { view: 'auto', lineMode: 'step', grid: 'y', lw: 0, fill: -1, colorBy: 'series', dash: 'solid', points: 0, barW: 28, radius: 3,
                  tick: 1, halo: 0, shadow: 0, fillFrom: 'start', track: 0, bandOp: 0, netLine: 0 };
    var HEAT = ['#1e88e5', '#26c6da', '#43a047', '#fdd835', '#fb8c00', '#e53935'];     // colorBy value: kalt -> warm
    var curLook = LOOKD;
    function lookOf(per) {
      var l = {}, src = per === 'raw' ? cfg.lookRaw : cfg.lookPeriod, k;
      for (k in LOOKD) l[k] = LOOKD[k];
      for (k in (src || {})) l[k] = src[k];
      if (VIEWS.indexOf(l.view) < 0) l.view = 'auto';
      return l;
    }
    function viewOf(per) { return lookOf(per).view; }
    var anchor = new Date(); anchor.setHours(12, 0, 0, 0);
    var data = null, reqId = 0, refetchTimer = null, partialTimer = null, legendSel = {}, freshLoad = true;

    /* ---- DOM ---- */
    // Container: bei Stilen mit eigenem Hintergrund/Rahmen als Karte
    var panel = mk('div', (st.bg || st.border)
      ? 'box-sizing:border-box;padding:10px 12px;border-radius:12px;'
        + (st.bg ? 'background:' + st.bg + ';' : '') + (st.fg ? 'color:' + st.fg + ';' : '')
        + (st.border ? 'border:1px solid rgba(127,127,127,0.25);' : '')
      : '');
    box.appendChild(panel);
    var tc0 = textColorOf(panel);
    var bar = mk('div', 'display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px;font-size:13px;line-height:1.3;');
    var seg = mk('div', 'display:inline-flex;border:1px solid ' + alpha(tc0, 0.25) + ';border-radius:8px;overflow:hidden;');
    var btns = {};
    PERIODS.forEach(function (p, i) {
      var b = mk('span', 'padding:4px 8px;cursor:pointer;user-select:none;' + (i ? 'border-left:1px solid ' + alpha(tc0, 0.25) + ';' : ''), p.label);
      b.title = p.title;
      b.onclick = function () { if (period === p.id) return; period = p.id; store(storeKey, period); freshLoad = true; load(); };
      btns[p.id] = b;
      seg.appendChild(b);
    });
    var nav = mk('div', 'display:inline-flex;align-items:center;gap:2px;');
    var bPrev = mk('span', 'cursor:pointer;padding:3px 5px;border-radius:6px;user-select:none;', '◀');
    var lbl = mk('span', 'min-width:6.5em;text-align:center;font-weight:600;white-space:nowrap;');
    var bNext = mk('span', 'cursor:pointer;padding:3px 5px;border-radius:6px;user-select:none;', '▶');
    var bNow = mk('span', 'cursor:pointer;padding:3px 7px;margin-left:2px;border-radius:6px;user-select:none;border:1px solid ' + alpha(tc0, 0.25) + ';', 'Heute');
    bPrev.title = 'Zurück'; bNext.title = 'Weiter'; bNow.title = 'Zum aktuellen Zeitraum';
    bPrev.onclick = function () { shift(-1); };
    bNext.onclick = function () { if (!isCurrent()) shift(1); };
    bNow.onclick = function () { anchor = new Date(); anchor.setHours(12, 0, 0, 0); freshLoad = true; load(); };
    nav.appendChild(bPrev); nav.appendChild(lbl); nav.appendChild(bNext); nav.appendChild(bNow);

    // Zoom-Buttons in der Leiste (nicht im Diagramm, damit nichts mit Achsen-Einheiten kollidiert)
    // SVG-Größe inline (in em, wächst mit der Schrift): FHEM-Themes setzen global svg { width:32px; height:32px }
    var ICON_ZOOM = '<svg viewBox="0 0 24 24" width="12" height="12" style="width:1.15em;height:1.15em;margin:0;display:block" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">'
                  + '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21M10.5 7.5v6M7.5 10.5h6"/></svg>';
    var ICON_BACK = '<svg viewBox="0 0 24 24" width="12" height="12" style="width:1.15em;height:1.15em;margin:0;display:block" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'
                  + '<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/></svg>';
    var zoomGrp = mk('div', 'display:inline-flex;border:1px solid ' + alpha(tc0, 0.25) + ';border-radius:8px;overflow:hidden;margin-left:6px;');
    var bZoom = mk('span', 'display:inline-flex;align-items:center;padding:4px 7px;cursor:pointer;user-select:none;');
    var bReset = mk('span', 'display:inline-flex;align-items:center;padding:4px 7px;cursor:pointer;user-select:none;border-left:1px solid ' + alpha(tc0, 0.25) + ';');
    bZoom.innerHTML = ICON_ZOOM; bReset.innerHTML = ICON_BACK;
    bZoom.title = 'Bereich zoomen: aktivieren und im Diagramm einen Bereich aufziehen';
    bReset.title = 'Zoom zurücksetzen';
    zoomGrp.appendChild(bZoom); zoomGrp.appendChild(bReset);
    nav.appendChild(zoomGrp);
    var zoomOn = false, zoomed = false, resetting = false;

    function zoomCursor() {
      if (inst.chart) inst.chart.dispatchAction({ type: 'takeGlobalCursor', key: 'dataZoomSelect', dataZoomSelectActive: zoomOn });
    }
    function updateZoomBtns() {
      var tc = textColorOf(panel);
      bZoom.style.background = zoomOn ? alpha(tc, 0.16) : 'transparent';
      bReset.style.opacity = zoomed ? '1' : '0.35';
      bReset.style.cursor = zoomed ? 'pointer' : 'default';
    }
    bZoom.onclick = function () { zoomOn = !zoomOn; zoomCursor(); updateZoomBtns(); };
    bReset.onclick = function () {
      if (!zoomed || !inst.chart) return;
      resetting = true;
      inst.chart.dispatchAction({ type: 'dataZoom', start: 0, end: 100 });
      resetting = false;
      zoomed = false; updateZoomBtns();
    };
    bar.appendChild(seg); bar.appendChild(nav);

    var headerLeft = cfg.showHeader === 'left' || cfg.showHeader === 'right';   // Werte neben dem Diagramm statt darüber
    var header = mk('div', headerLeft
      ? 'display:grid;grid-template-columns:auto auto;column-gap:14px;row-gap:6px;align-content:center;flex:0 1 auto;max-width:45%;padding:0 2px;'
      : 'display:flex;flex-wrap:wrap;gap:4px 16px;margin:0 2px 6px 2px;');
    var wrap = mk('div', 'position:relative;' + (headerLeft ? 'flex:1 1 240px;min-width:0;' : ''));
    var chartEl = mk('div', 'contain:inline-size;width:100%;height:' + (cfg.height || 280) + 'px;');
    var status = mk('div', 'position:absolute;top:4px;left:50%;transform:translateX(-50%);font-size:11px;padding:2px 8px;border-radius:6px;background:rgba(33,33,33,.75);color:#fff;display:none;pointer-events:none;');
    wrap.appendChild(chartEl); wrap.appendChild(status);
    panel.appendChild(bar);
    if (headerLeft) {
      var row = mk('div', 'display:flex;flex-wrap:wrap;align-items:stretch;gap:8px 14px;');
      if (cfg.showHeader === 'right') { row.appendChild(wrap); row.appendChild(header); }
      else { row.appendChild(header); row.appendChild(wrap); }
      panel.appendChild(row);
    } else {
      if (cfg.showHeader) panel.appendChild(header);
      panel.appendChild(wrap);
    }

    var inst = { el: chartEl, chart: null, box: box };
    var parts = { panel: panel, bar: bar, header: header, wrap: wrap, chart: chartEl };
    function dbg(t) { if (parts.log) parts.log(t); }

    function setStatus(t) { status.textContent = t || ''; status.style.display = t ? 'block' : 'none'; }

    function isCurrent() {
      var t = new Date();
      if (period === 'raw' || period === 'hour') return sameDay(anchor, t);
      if (period === 'day') return anchor.getFullYear() === t.getFullYear() && anchor.getMonth() === t.getMonth();
      if (period === 'month') return anchor.getFullYear() === t.getFullYear();
      return true;
    }

    function shift(dir) {
      var d = new Date(anchor);
      if (period === 'raw' || period === 'hour') d.setDate(d.getDate() + dir);
      else if (period === 'day') { d.setDate(1); d.setMonth(d.getMonth() + dir); }
      else if (period === 'month') { d.setDate(1); d.setFullYear(d.getFullYear() + dir); }
      anchor = d;
      freshLoad = true;
      load();
    }

    function fmtHours(h) {
      if (h >= 48 && h % 24 === 0) return (h / 24) + ' Tage';
      return String(h).replace('.', ',') + ' h';
    }

    // Auswahl "Letzte … h" anstelle des Datums (nur Verlauf, aktueller Zeitraum)
    var HOUR_OPTS = [1, 2, 4, 8, 12, 24, 48, 72, 168];
    var hourSel = mk('select', 'font:inherit;font-weight:600;color:inherit;background:transparent;border:none;'
      + 'margin:0;padding:0 2px;cursor:pointer;text-align:center;max-width:100%;');
    hourSel.title = 'Zeitraum des Verlaufs';
    function fillHours() {
      var opts = HOUR_OPTS.slice();
      if (opts.indexOf(hours) < 0) { opts.push(hours); opts.sort(function (a, b) { return a - b; }); }
      hourSel.innerHTML = '';
      opts.forEach(function (h) {
        var o = document.createElement('option');
        o.value = String(h); o.textContent = 'Letzte ' + fmtHours(h);
        o.style.color = '#222'; o.style.background = '#fff';   // Liste auch bei dunklem Theme lesbar
        hourSel.appendChild(o);
      });
      hourSel.value = String(hours);
    }
    fillHours();
    hourSel.onchange = function () {
      hours = Number(hourSel.value) || 24;
      store(hoursKey, String(hours));
      freshLoad = true; load();
    };

    function rangeLabel() {
      var t = anchor.getTime();
      if (period === 'raw' && isCurrent()) return 'Letzte ' + fmtHours(hours);
      if (period === 'raw' || period === 'hour') return (isCurrent() ? 'Heute, ' : WD[anchor.getDay()] + ', ') + fmtDate(t);
      if (period === 'day') return MON[anchor.getMonth()] + ' ' + anchor.getFullYear();
      if (period === 'month') return String(anchor.getFullYear());
      return 'Alle Jahre';
    }

    function updateBar() {
      var tc = textColorOf(panel);
      PERIODS.forEach(function (p) {
        var on = p.id === period;
        btns[p.id].style.background = on ? alpha(tc, 0.16) : 'transparent';
        btns[p.id].style.fontWeight = on ? '600' : 'normal';
      });
      if (period === 'raw' && isCurrent()) {
        if (hourSel.parentNode !== lbl) { lbl.textContent = ''; lbl.appendChild(hourSel); }   // nicht neu einhängen: Liste bleibt offen
      } else {
        lbl.textContent = rangeLabel();
      }
      var showNav = period !== 'year';
      bPrev.style.visibility = showNav ? 'visible' : 'hidden';
      bNext.style.visibility = showNav ? 'visible' : 'hidden';
      bNext.style.opacity = isCurrent() ? '0.25' : '1';
      bNext.style.cursor = isCurrent() ? 'default' : 'pointer';
      bNow.style.display = isCurrent() ? 'none' : 'inline-block';
    }

    function updateHeader() {
      if (!cfg.showHeader) return;
      header.innerHTML = '';
      visible.forEach(function (s) {
        if (headerLeft) {
          var lab = mk('span', 'display:flex;align-items:center;gap:6px;font-size:12px;opacity:.8;white-space:nowrap;');
          lab.appendChild(mk('span', 'width:8px;height:8px;border-radius:50%;flex-shrink:0;background:' + s.color));
          lab.appendChild(mk('span', 'overflow:hidden;text-overflow:ellipsis;', names[s.key]));
          var lv = last[s.key];
          var val = mk('b', 'font-size:14px;white-space:nowrap;', lv ? withUnit(lv[1], s.unit) : '–');
          if (lv) val.title = 'Stand: ' + fmtDate(lv[0]) + ' ' + fmtTime(lv[0], true);
          header.appendChild(lab); header.appendChild(val);
          return;
        }
        var item = mk('div', 'display:inline-flex;align-items:baseline;gap:6px;');
        item.appendChild(mk('span', 'width:8px;height:8px;border-radius:50%;align-self:center;background:' + s.color));
        item.appendChild(mk('span', 'font-size:12px;opacity:.75;', names[s.key]));
        var l = last[s.key];
        var v = mk('b', 'font-size:15px;', l ? withUnit(l[1], s.unit) : '–');
        if (l) v.title = 'Stand: ' + fmtDate(l[0]) + ' ' + fmtTime(l[0], true);
        item.appendChild(v);
        header.appendChild(item);
      });
      if (headerLeft) growOnly(header);      // Werte neben dem Diagramm: Breite nur wachsen lassen
    }

    // Linienansichten im Verlauf: Server dünnt auf ~4 Punkte je Pixel aus (gleiches Bild, viel weniger Daten).
    // Ansichten mit Zeitraster (Balken, Spannen …) brauchen alle Rohwerte für korrekte Mittelwerte.
    function rawMaxPts() {
      var v = viewOf('raw');
      if (v !== 'auto' && v !== 'line' && v !== 'area') return 0;
      return Math.max(200, Math.round((chartEl.clientWidth || cfg.refWidth || 600) * Math.min(2, window.devicePixelRatio || 1)));
    }

    function load(silent) {
      updateBar();
      clearTimeout(partialTimer); partialTimer = null;
      var my = ++reqId;
      dbg('load ' + period + ' ' + ymd(anchor) + (silent ? ' (still)' : ''));
      if (!silent) setStatus('lädt …');
      fhemCmd(cfg.fw, 'get ' + dev + ' chartData ' + period + ' ' + ymd(anchor) + (period === 'raw' ? ' ' + hours + ' ' + rawMaxPts() : ''), function (txt, code) {
        if (my !== reqId) return;
        if (txt === null) { setStatus('Fehler beim Laden (HTTP ' + code + ')'); return; }
        var res;
        try { res = JSON.parse(txt); } catch (e) { setStatus('Ungültige Antwort: ' + String(txt).slice(0, 100)); return; }
        if (res.error) { setStatus('Fehler: ' + res.error); return; }
        data = res;
        dbg('geladen ' + res.period + ', ' + txt.length + ' Bytes' + (res.partial ? ', partial' : ''));
        setStatus(res.partial ? 'Statistik wird aufgebaut …' : '');
        render();
        if (res.partial) partialTimer = setTimeout(function () { partialTimer = null; load(true); }, 2500);   // Rest kommt nach
      });
    }

    // Ansicht: auto (Verlauf: Linie; sonst delta/sum = Balken, alles andere Linie + Min/Max-Band) | line | area | range | bar | stacked
    // Aggregation balance/balancek: je Zeitabschnitt Energie (Wert*Zeit) getrennt für positive und negative Werte
    // Beschriftung der Seiten (Attribut chartBalanceLabels "Bezug,Einspeisung"): erste = positive Werte, zweite = negative
    var BL = String(cfg.balanceLabels || '').split(/\s*,\s*/);
    var lblP = BL[0] || 'positiv', lblN = BL[1] || 'negativ';
    function isBalance(s) { return s.agg === 'balance' || s.agg === 'balancek'; }
    function isBarSeries(s, per) {
      if (per !== 'raw' && isBalance(s)) return true;
      var v = viewOf(per);
      if (v === 'bar' || v === 'stacked' || v === 'barRange') return true;
      if (v === 'line' || v === 'area') return false;
      return per !== 'raw' && (s.agg === 'delta' || s.agg === 'sum');       // auto, dots, range: Zähler/Summen als Balken
    }

    // Rohdaten auf ein festes Zeitraster bringen (Balken): zeitgewichteter Mittelwert je Intervall
    var STEPS_F = [60, 120, 300, 600, 900, 1800, 3600, 7200, 14400, 21600, 43200, 86400];
    function bucketRaw(a, t0, t1, n) {
      if (!a.length || t1 <= t0) return [];
      var raw = (t1 - t0) / n / 1000, step = STEPS_F[STEPS_F.length - 1];
      for (var q = 0; q < STEPS_F.length; q++) { if (STEPS_F[q] >= raw) { step = STEPS_F[q]; break; } }
      step *= 1000;
      var out = [], i = 0, held = null;
      while (i < a.length && a[i][0] <= t0) { held = a[i][1]; i++; }
      for (var bs = Math.floor(t0 / step) * step; bs < t1; bs += step) {
        var be = bs + step, cur = Math.max(bs, t0), acc = 0, dur = 0, h = held, mn = h, mx = h;
        while (i < a.length && a[i][0] < be) {
          if (h !== null) { acc += h * (a[i][0] - cur); dur += a[i][0] - cur; }
          cur = a[i][0]; h = a[i][1]; held = h; i++;
          if (mn === null || h < mn) mn = h;
          if (mx === null || h > mx) mx = h;
        }
        var end = Math.min(be, t1);
        if (h !== null && end > cur) { acc += h * (end - cur); dur += end - cur; }
        out.push([bs + step / 2, dur ? acc / dur : null, mn, mx, bs, bs + step, bs + step / 2]);
      }
      return out;
    }

    function bad(v) { return v === null || v === undefined || v !== v; }
    function notNull(r) { return r[1] !== null && r[1] !== undefined; }

    // Zeilen je Zeitabschnitt: [Mitte, Mittelwert, Min, Max, Beginn, Ende, Zeit für den Tooltip]
    function rowsOf(s, per, wMin, wMax) {
      if (per === 'raw') return bucketRaw(s.data, wMin, wMax, 72);
      var mean = s.agg === 'mean';
      return s.data.map(function (d) {
        var e = slotEnd(d[0], per);
        return [d[0] + (e - d[0]) / 2, d[1], mean && d[2] !== undefined ? d[2] : null, mean && d[3] !== undefined ? d[3] : null, d[0], e, d[0]];
      });
    }
    function pointsOf(rows) {
      return rows.map(function (r) { return { value: [r[0], r[1]], ts: r[6], min: r[2], max: r[3] }; });
    }

    // Ansicht "range": senkrechter Strich von Min bis Max je Intervall, darauf der Mittelwert als Punkt
    function pushRange(out, s, c, yi, name, rows) {
      out.push({ id: 'range_' + s.key, name: name, type: 'custom', yAxisIndex: yi, silent: true, z: 4, tooltip: { show: false },
                 itemStyle: { color: c }, encode: { x: 0, y: [2, 3] }, data: rows,
                 renderItem: function (params, api) {
                   if (bad(api.value(2)) || bad(api.value(3))) return null;
                   var lo = api.coord([api.value(0), api.value(2)]), hi = api.coord([api.value(0), api.value(3)]);
                   var ng = meta[s.key] && meta[s.key].neg;
                   return { type: 'line', shape: { x1: lo[0], y1: lo[1], x2: hi[0], y2: hi[1] },
                            style: { stroke: (ng && api.value(1) < 0) ? ng : c, lineWidth: 3, opacity: 0.45, lineCap: 'round' } };
                 } });
      out.push({ id: 'ser_' + s.key, name: name, type: 'scatter', yAxisIndex: yi, symbolSize: curLook.points || 7, z: 5, itemStyle: { color: c },
                 data: pointsOf(rows) });
    }

    // Ansicht "rangeLine": dünne Linie durch die Mittelwerte (zusätzlich zu pushRange)
    function pushMeanLine(out, s, c, yi, name, rows, lineMode, lw, stepMid) {
      out.push({ id: 'mline_' + s.key, name: name, type: 'line', yAxisIndex: yi, silent: true, tooltip: { show: false }, z: 4,
                 data: rows.map(function (r) { return [r[0], r[1]]; }), showSymbol: false, connectNulls: false,
                 step: stepMid ? 'middle' : false, smooth: (!stepMid && lineMode === 'smooth') ? 0.25 : false, smoothMonotone: 'x',
                 lineStyle: { width: Math.max(1, lw - 0.5), color: c, opacity: 0.85 }, itemStyle: { color: c } });
    }

    // Min/Max-Band um die Mittelwertlinie. Band = Minimum + (Maximum-Minimum) gestapelt. Bei negativen Werten stapelt ECharts je
    // Vorzeichen getrennt -> stackStrategy 'all' (ab 5.4); ältere Versionen: Band nur ohne negative Werte
    function pushBand(out, s, c, yi, name, rows, op) {
      var ev = String((window.echarts && window.echarts.version) || '0').split('.'), evOk = (+ev[0] > 5) || (+ev[0] === 5 && +ev[1] >= 4);
      var neg = rows.some(function (r) { return r[2] !== null && r[2] !== undefined && r[2] < 0; });
      if (!evOk && neg) return;
      out.push({ id: 'band_lo_' + s.key, name: name, type: 'line', yAxisIndex: yi, stack: 'band_' + s.key, stackStrategy: 'all',
                 data: rows.map(function (r) { return [r[0], r[2] === undefined ? null : r[2]]; }),
                 lineStyle: { opacity: 0 }, symbol: 'none', silent: true, z: 1 });
      out.push({ id: 'band_hi_' + s.key, name: name, type: 'line', yAxisIndex: yi, stack: 'band_' + s.key, stackStrategy: 'all',
                 data: rows.map(function (r) { return [r[0], (r[2] === null || r[3] === null || r[2] === undefined) ? null : r[3] - r[2]]; }),
                 lineStyle: { opacity: 0 }, symbol: 'none', silent: true, areaStyle: { color: alpha(c, op || 0.14) }, z: 1 });
    }

    // Ansicht "barRange": Balken (Mittelwert bzw. Summe/Verbrauch) mit Min/Max-Strich samt Kappen.
    // Balken selbst gezeichnet, damit der Strich mittig auf dem Balken sitzt (auch bei mehreren Serien nebeneinander)
    function pushBarRange(out, s, c, yi, name, rows, idx, cnt) {
      var wc = alpha(textColorOf(panel), 0.8);
      out.push({ id: 'barr_' + s.key, name: name, type: 'custom', yAxisIndex: yi, silent: true, z: 5, tooltip: { show: false },
                 itemStyle: { color: c }, encode: { x: [4, 5], y: [1, 2, 3] }, data: rows,
                 renderItem: function (params, api) {
                   var m = api.value(1);
                   if (bad(m)) return null;
                   var t0 = api.value(4), t1 = api.value(5), lo = api.value(2), hi = api.value(3);
                   var a = api.coord([t0, m]), b = api.coord([t1, m]), base = api.coord([t0, 0])[1];
                   var slot = b[0] - a[0], bw = Math.max(2, Math.min(curLook.barW, slot * 0.8 / cnt));
                   var x = a[0] + (slot - bw * cnt) / 2 + bw * idx, w = bw * 0.92, cx = x + bw / 2;
                   var ng = meta[s.key] && meta[s.key].neg, col = (ng && m < 0) ? ng : c;
                   var kids = [{ type: 'rect', shape: { x: x + bw * 0.04, y: Math.min(a[1], base), width: w, height: Math.abs(base - a[1]), r: m >= 0 ? [curLook.radius, curLook.radius, 0, 0] : [0, 0, curLook.radius, curLook.radius] },
                                 style: { fill: col, opacity: 0.88 } }];
                   if (!bad(lo) && !bad(hi)) {
                     var yl = api.coord([t0, lo])[1], yh = api.coord([t0, hi])[1], cap = Math.min(w * 0.35, 6);
                     var ls = { stroke: wc, lineWidth: 1.5 };
                     kids.push({ type: 'line', shape: { x1: cx, y1: yh, x2: cx, y2: yl }, style: ls });
                     kids.push({ type: 'line', shape: { x1: cx - cap, y1: yh, x2: cx + cap, y2: yh }, style: ls });
                     kids.push({ type: 'line', shape: { x1: cx - cap, y1: yl, x2: cx + cap, y2: yl }, style: ls });
                   }
                   return { type: 'group', children: kids };
                 } });
      out.push({ id: 'ser_' + s.key, name: name, type: 'scatter', yAxisIndex: yi, symbolSize: 1, z: 5, itemStyle: { color: c, opacity: 0 },
                 emphasis: { disabled: true }, data: pointsOf(rows) });
    }

    // unsichtbare Punkte: liefern Tooltip und Legende für selbst gezeichnete Ansichten
    function pushTip(out, s, c, yi, name, rows) {
      out.push({ id: 'ser_' + s.key, name: name, type: 'scatter', yAxisIndex: yi, symbolSize: 1, z: 5, itemStyle: { color: c, opacity: 0 },
                 emphasis: { disabled: true }, data: pointsOf(rows) });
    }

    // Ansicht "lollipop": dünner Stiel von der Nulllinie, oben ein Punkt
    function pushLolli(out, s, c, yi, name, rows) {
      var r = curLook.points || 5, ng = meta[s.key] && meta[s.key].neg;
      out.push({ id: 'lolli_' + s.key, name: name, type: 'custom', yAxisIndex: yi, silent: true, z: 5, tooltip: { show: false },
                 itemStyle: { color: c }, encode: { x: 0, y: 1 }, data: rows,
                 renderItem: function (params, api) {
                   var m = api.value(1);
                   if (bad(m)) return null;
                   var p = api.coord([api.value(0), m]), b = api.coord([api.value(0), 0]), col = (ng && m < 0) ? ng : c;
                   return { type: 'group', children: [
                     { type: 'line', shape: { x1: p[0], y1: b[1], x2: p[0], y2: p[1] }, style: { stroke: col, lineWidth: 2, opacity: 0.6 } },
                     { type: 'circle', shape: { cx: p[0], cy: p[1], r: r }, style: { fill: col } } ] };
                 } });
      pushTip(out, s, c, yi, name, rows);
    }

    // Ansicht "box": schwebender Balken von Min bis Max (leicht gefüllt, farbiger Rand), darin ein dicker Strich beim Mittelwert
    function pushBox(out, s, c, yi, name, rows, idx, cnt) {
      var ng = meta[s.key] && meta[s.key].neg;
      out.push({ id: 'box_' + s.key, name: name, type: 'custom', yAxisIndex: yi, silent: true, z: 5, tooltip: { show: false },
                 itemStyle: { color: c }, encode: { x: [4, 5], y: [1, 2, 3] }, data: rows,
                 renderItem: function (params, api) {
                   var m = api.value(1);
                   if (bad(m)) return null;
                   var t0 = api.value(4), t1 = api.value(5), lo = api.value(2), hi = api.value(3);
                   var a = api.coord([t0, m]), b = api.coord([t1, m]), slot = b[0] - a[0];
                   var bw = Math.max(3, Math.min(curLook.barW, slot * 0.7 / cnt)), x = a[0] + (slot - bw * cnt) / 2 + bw * idx + bw * 0.04, w = bw * 0.92;
                   var col = (ng && m < 0) ? ng : c, kids = [];
                   if (!bad(lo) && !bad(hi)) {
                     var yl = api.coord([t0, lo])[1], yh = api.coord([t0, hi])[1];
                     kids.push({ type: 'rect', shape: { x: x, y: yh, width: w, height: Math.max(2, yl - yh), r: Math.min(curLook.radius, w / 2, Math.max(2, yl - yh) / 2) },
                                 style: { fill: alpha(col, 0.28), stroke: col, lineWidth: 1.2 } });
                   }
                   if (curLook.tick) kids.push({ type: 'line', shape: { x1: x, y1: a[1], x2: x + w, y2: a[1] }, style: { stroke: col, lineWidth: 3, lineCap: 'round' } });
                   return { type: 'group', children: kids };
                 } });
      pushTip(out, s, c, yi, name, rows);
    }

    // Ansicht "ticks": nur ein waagerechter Strich je Zeitabschnitt auf Höhe des Mittelwerts
    function pushTicks(out, s, c, yi, name, rows) {
      var ng = meta[s.key] && meta[s.key].neg, tw = curLook.lw || 4;
      out.push({ id: 'tick_' + s.key, name: name, type: 'custom', yAxisIndex: yi, silent: true, z: 5, tooltip: { show: false },
                 itemStyle: { color: c }, encode: { x: [4, 5], y: 1 }, data: rows,
                 renderItem: function (params, api) {
                   var m = api.value(1);
                   if (bad(m)) return null;
                   var a = api.coord([api.value(4), m]), b = api.coord([api.value(5), m]), gap = Math.min(3, (b[0] - a[0]) * 0.1);
                   return { type: 'line', shape: { x1: a[0] + gap, y1: a[1], x2: b[0] - gap, y2: a[1] },
                            style: { stroke: (ng && m < 0) ? ng : c, lineWidth: tw, lineCap: 'round' } };
                 } });
      pushTip(out, s, c, yi, name, rows);
    }

    // Ansicht "stripes": Wärmestreifen. Je Zeitabschnitt ein farbiger Streifen (kalt blau -> warm rot), jede Serie in einer eigenen Spur
    function pushStripes(out, s, c, yi, name, rows, idx, cnt) {
      var vals = rows.map(function (r) { return r[1]; }), lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
      var cols = rows.map(function (r) { return gradAt(HEAT, hi > lo ? (r[1] - lo) / (hi - lo) : 0.5); });
      out.push({ id: 'strp_' + s.key, name: name, type: 'custom', yAxisIndex: yi, silent: true, z: 5, tooltip: { show: false },
                 itemStyle: { color: c }, encode: { x: [4, 5], y: 1 }, data: rows,
                 renderItem: function (params, api) {
                   var m = api.value(1);
                   if (bad(m)) return null;
                   var a = api.coord([api.value(4), m]), b = api.coord([api.value(5), m]);
                   var cs = params.coordSys, h = cs.height / cnt, y = cs.y + h * idx;
                   return { type: 'rect', shape: { x: a[0], y: y + 1, width: Math.max(1, b[0] - a[0] + 0.5), height: Math.max(1, h - 2) },
                            style: { fill: cols[params.dataIndex] } };
                 } });
      pushTip(out, s, c, yi, name, rows);
    }

    function render() {
      if (hiddenNow(inst)) return;
      updateBar();
      updateHeader();
      var chart = inst.chart;
      if (!chart || !data) return;

      var tc = textColorOf(panel), gridC = alpha(tc, 0.12);
      var per = data.period;
      var lk = lookOf(per), vw = lk.view, lineMode = lk.lineMode, gl = lk.grid;
      curLook = lk;
      var srs = (data.series || []).filter(function (s) { return meta[s.key] && !hidden[s.key] && !hidden[s.dev]; });

      // Y-Achsen nach Einheit: 1. links, weitere rechts nebeneinander (max. 4 sichtbar, danach eigene unsichtbare Skala)
      var MAX_AX = 4, AX_GAP = 50;
      var units = [], axisOf = {}, barAxis = {}, axisCol = {};
      srs.forEach(function (s) {
        var u = s.unit || '', i = units.indexOf(u);
        if (i < 0) { units.push(u); i = units.length - 1; }
        axisOf[s.key] = i;
        if (!axisCol[i]) axisCol[i] = meta[s.key].color;
        if (isBarSeries(s, per) || vw === 'lollipop' || vw === 'layers') barAxis[i] = true;
      });
      if (!units.length) units.push('');
      var multiAx = units.length > 2;          // ab 3 Achsen: Skalen in Serienfarbe, damit die Zuordnung klar ist
      var yAxis = units.map(function (u, i) {
        var vis = i < MAX_AX && vw !== 'stripes', col = multiAx ? (axisCol[i] || tc) : tc;
        return {
          type: 'value', name: vis ? u : '', show: vis, position: i ? 'right' : 'left',
          offset: i > 1 ? (i - 1) * AX_GAP : 0, scale: !barAxis[i],
          nameTextStyle: { color: col, fontSize: 10, align: i ? 'right' : 'left' },
          axisLine: { show: multiAx && i > 0, lineStyle: { color: alpha(col, 0.5) } }, axisTick: { show: false },
          axisLabel: { color: col, fontSize: 10, formatter: function (v) { return fmtNum(v); } },
          splitLine: { show: vis && i === 0 && (gl === 'y' || gl === 'both'), lineStyle: { color: gridC, type: 'dashed' } }
        };
      });

      var out = [], legendNames = [], mainIdx = [], hasData = false, netMap = null, netYi = 0, netPos = {}, netNeg = {}, netTop = {};
      var brIdx = {}, brCnt = {}, stIdx = {};      // barRange / box: Position der Serie innerhalb ihrer Y-Achse; stripes: Spur
      if (vw === 'barRange' || vw === 'box') srs.forEach(function (s) { var a = axisOf[s.key]; brIdx[s.key] = brCnt[a] || 0; brCnt[a] = (brCnt[a] || 0) + 1; });
      srs.forEach(function (s, i) { stIdx[s.key] = i; });
      var center = function (ts) { return ts + (slotEnd(ts, per) - ts) / 2; };
      var lw = lk.lw || st.width || 2;
      var rad = lk.radius;
      function deco(ser, c, top) {      // Stil auf Linie anwenden: Fläche + Leuchten
        if (st.area && top) ser.areaStyle = zeroArea(ser.data, c, top);
        if (st.glow) { ser.lineStyle.shadowBlur = st.glow; ser.lineStyle.shadowColor = c; }
        return ser;
      }
      function lineBase(id, name, yi, data, c, step) {
        var o = { id: id, name: name, type: 'line', yAxisIndex: yi, data: data, connectNulls: false,
                  step: step || false, smooth: (!step && lineMode === 'smooth') ? 0.25 : false, smoothMonotone: 'x',
                  showSymbol: lk.points > 0, symbolSize: lk.points > 0 ? lk.points : 5,
                  lineStyle: { width: lw, color: c, type: lk.dash }, itemStyle: { color: c }, z: 5 };
        if (lk.shadow) { o.lineStyle.shadowBlur = 10; o.lineStyle.shadowColor = alpha(c, 0.55); o.lineStyle.shadowOffsetY = 6; }
        return o;
      }
      function fillOf(ser, c, dflt) {   // Ansicht area: kräftige Fläche, sonst nur wenn die Vorlage eine Füllung verlangt
        var op = lk.fill > 0 ? lk.fill : (vw === 'area' ? dflt : 0);
        if (op > 0) ser.areaStyle = lk.fillFrom === 'end' ? { origin: 'end', color: alpha(c, op * 0.45) } : zeroArea(ser.data, c, op);
        return ser;
      }
      function addLine(ser) {           // Linie ablegen, bei halo mit breitem, blassem Schein darunter
        out.push(ser);
        if (lk.halo) out.push({ id: 'halo_' + ser.id, name: ser.name, type: 'line', yAxisIndex: ser.yAxisIndex, data: ser.data, step: ser.step,
                                smooth: ser.smooth, smoothMonotone: 'x', showSymbol: false, silent: true, tooltip: { show: false }, z: 3,
                                connectNulls: false, lineStyle: { width: lw * 5, color: ser.lineStyle.color, opacity: 0.14 }, itemStyle: { color: ser.lineStyle.color } });
      }
      // gestapelte Balken: nur das äußerste Segment je Vorzeichen bekommt die Rundung (positiv oben, negativ unten)
      var stkTop = {};
      function stackKey(yi, x, v) { return yi + '|' + x + '|' + (v < 0 ? 'n' : 'p'); }
      var hasBal = per !== 'raw' && (data.series || []).some(function (s) { return isBalance(s) && meta[s.key] && !hidden[s.key] && !hidden[s.dev]; });
      var stackedMode = vw === 'stacked' || hasBal;
      if (stackedMode && lk.radius > 0) {
        var sMax = data.live ? Date.now() : data.end, sMin = data.live ? sMax - (data.end - data.start) : data.start;
        srs.forEach(function (s) {
          if (!isBarSeries(s, per)) return;
          if (per !== 'raw' && isBalance(s)) {
            s.data.forEach(function (d) {
              if (d[1] === null || d[1] === undefined) return;
              [d[2], d[3]].forEach(function (v) { if (v) stkTop[stackKey(axisOf[s.key], center(d[0]), v)] = s.key; });
            });
            return;
          }
          var pr = per === 'raw' ? rowsOf(s, per, sMin, sMax).filter(notNull).map(function (r) { return [r[0], r[1]]; })
                                 : s.data.map(function (d) { return [center(d[0]), d[1]]; });
          pr.forEach(function (q) { if (q[1] !== null && q[1] !== undefined && q[1] !== 0) stkTop[stackKey(axisOf[s.key], q[0], q[1])] = s.key; });
        });
      }
      function stackRound(s, yi, data) {
        return data.map(function (d) {
          var x = d.value[0], v = d.value[1];
          if (v === null || v === undefined || v === 0 || stkTop[stackKey(yi, x, v)] !== s.key) return d;
          var o = {}; for (var k in d) o[k] = d[k];
          o.itemStyle = { borderRadius: v < 0 ? [0, 0, rad, rad] : [rad, rad, 0, 0] };
          return o;
        });
      }
      function barOf(s, c, yi, name, data, extra) {
        var o = Object.assign({ id: 'ser_' + s.key, name: name, type: 'bar', yAxisIndex: yi, data: data, barMaxWidth: lk.barW, barGap: '15%',
                                showBackground: lk.track > 0, backgroundStyle: { color: alpha(tc, 0.09), borderRadius: rad } }, extra);
        if (o.itemStyle && Array.isArray(o.itemStyle.borderRadius)) o.data = flipNegRadius(o.data, o.itemStyle.borderRadius, extra && extra.negColor);
        delete o.negColor;
        if (stackedMode && lk.radius > 0) o.data = stackRound(s, yi, o.data);
        return o;
      }

      srs.forEach(function (s) {
        var m = meta[s.key], c = m.color, name = names[s.key], yi = axisOf[s.key];
        legendNames.push(name);
        s.data.forEach(function (d) { if (d[1] !== null && d[1] !== undefined) hasData = true; });
        mainIdx.push(out.length);

        if (per === 'raw') {
          var wMax = data.live ? Date.now() : data.end, wMin = data.live ? wMax - (data.end - data.start) : data.start;
          var rows = function () { return rowsOf(s, per, wMin, wMax); };
          if (vw === 'barRange') { pushBarRange(out, s, c, yi, name, rows().filter(notNull), brIdx[s.key], brCnt[yi]); return; }
          if (vw === 'box')      { pushBox(out, s, c, yi, name, rows().filter(notNull), brIdx[s.key], brCnt[yi]); return; }
          if (vw === 'lollipop') { pushLolli(out, s, c, yi, name, rows().filter(notNull)); return; }
          if (vw === 'ticks')    { pushTicks(out, s, c, yi, name, rows().filter(notNull)); return; }
          if (vw === 'stripes')  { pushStripes(out, s, c, yi, name, rows().filter(notNull), stIdx[s.key], srs.length); return; }
          if (vw === 'layers') {
            var lsr = lineBase('ser_' + s.key, name, yi, pointsOf(rows()), c, false);
            lsr.stack = 'stk_' + yi; lsr.stackStrategy = 'all'; lsr.showSymbol = false;
            lsr.areaStyle = { color: gradient(c, lk.fill > 0 ? lk.fill : 0.7) };
            out.push(lsr);
            return;
          }
          if (isBarSeries(s, per)) {      // Balken: Rohwerte auf Zeitraster
            var rb = rows().filter(notNull).map(function (r) { return { value: [r[0], r[1]], ts: r[0], min: r[2], max: r[3] }; });
            out.push(barOf(s, c, yi, name, rb, { stack: vw === 'stacked' ? 'stk_' + yi : undefined,
                                                 itemStyle: { color: c, borderRadius: vw === 'stacked' ? 0 : [rad, rad, 0, 0] }, z: 5 }));
            return;
          }
          if (vw === 'range' || vw === 'rangeLine') {
            var rr = rows().filter(notNull);
            pushRange(out, s, c, yi, name, rr);
            if (vw === 'rangeLine') pushMeanLine(out, s, c, yi, name, rr, lineMode, lw, lineMode === 'step');
            return;
          }
          if (vw === 'band') {
            var rbd = rows();
            out.push(deco(lineBase('ser_' + s.key, name, yi, pointsOf(rbd), c, lineMode === 'step' ? 'middle' : false), c, 0));
            pushBand(out, s, c, yi, name, rbd, lk.bandOp || 0.24);
            return;
          }
          var ser = lineBase('ser_' + s.key, name, yi, s.data, c, lineMode === 'step' ? 'end' : false);
          ser.sampling = 'lttb';
          deco(ser, c, (vw === 'auto' && st.area) ? st.area[0] * 0.7 : 0);
          fillOf(ser, c, 0.5);
          addLine(ser);
          return;
        }

        if (isBalance(s)) {      // positive und negative Energie gestapelt (Einheit kommt vom Server, z.B. Wh)
          var bp = [], bn = [];
          s.data.forEach(function (d) {
            if (d[1] === null || d[1] === undefined) return;
            var x = center(d[0]), bal = { pos: d[2], neg: d[3], net: d[1], unit: s.unit };
            bp.push({ value: [x, d[2]], ts: d[0], bal: bal });
            bn.push({ value: [x, d[3]], ts: d[0], bal: bal });
          });
          var tp = 0, tn = 0;       // Gesamt über den angezeigten Zeitraum (Jahr bei Monaten, Monat bei Tagen, Tag bei Stunden)
          bp.forEach(function (d) { tp += d.bal.pos || 0; tn += d.bal.neg || 0; });
          bp.forEach(function (d) { d.bal.totPos = tp; d.bal.totNeg = tn; });
          out.push(barOf(s, c, yi, name, bp, { stack: 'stk_' + yi, itemStyle: { color: c, borderRadius: 0 }, z: 5 }));
          var nbc = m.neg || '#43a047';
          var nbs = barOf(s, nbc, yi, name, bn, { stack: 'stk_' + yi, itemStyle: { color: nbc, borderRadius: 0 }, z: 5 });
          nbs.id = 'bneg_' + s.key; nbs.tooltip = { show: false };
          out.push(nbs);
          return;
        }
        var pts = s.data.map(function (d) { return { value: [center(d[0]), d[1]], ts: d[0], min: d[2], max: d[3] }; });
        if (vw === 'barRange') { pushBarRange(out, s, c, yi, name, rowsOf(s, per).filter(notNull), brIdx[s.key], brCnt[yi]); return; }
        if (vw === 'box')      { pushBox(out, s, c, yi, name, rowsOf(s, per).filter(notNull), brIdx[s.key], brCnt[yi]); return; }
        if (vw === 'lollipop') { pushLolli(out, s, c, yi, name, rowsOf(s, per).filter(notNull)); return; }
        if (vw === 'ticks')    { pushTicks(out, s, c, yi, name, rowsOf(s, per).filter(notNull)); return; }
        if (vw === 'stripes')  { pushStripes(out, s, c, yi, name, rowsOf(s, per).filter(notNull), stIdx[s.key], srs.length); return; }
        if (vw === 'layers') {
          var lsp = lineBase('ser_' + s.key, name, yi, pts, c, false);
          lsp.stack = 'stk_' + yi; lsp.stackStrategy = 'all'; lsp.showSymbol = false;
          lsp.areaStyle = { color: gradient(c, lk.fill > 0 ? lk.fill : 0.7) };
          out.push(lsp);
          return;
        }
        if (isBarSeries(s, per)) {
          var stacked = vw === 'stacked';
          out.push(barOf(s, c, yi, name, pts, { stack: stacked ? 'stk_' + yi : undefined,
                     negColor: st.area ? new window.echarts.graphic.LinearGradient(0, 0, 0, 1,
                                    [{ offset: 0, color: alpha(c, 0.55) }, { offset: 1, color: c }]) : null,
                     itemStyle: { color: st.area ? new window.echarts.graphic.LinearGradient(0, 0, 0, 1,
                                    [{ offset: 0, color: c }, { offset: 1, color: alpha(c, 0.55) }]) : c,
                                  borderRadius: stacked ? 0 : [rad, rad, 0, 0],
                                  shadowBlur: st.glow || 0, shadowColor: st.glow ? c : 'transparent' }, z: 5 }));
          return;
        }
        if ((vw === 'range' || vw === 'rangeLine') && s.agg === 'mean') {
          var rp = rowsOf(s, per).filter(notNull);
          pushRange(out, s, c, yi, name, rp);
          if (vw === 'rangeLine') pushMeanLine(out, s, c, yi, name, rp, lineMode, lw, lineMode === 'step');
          return;
        }
        var hasBand = s.agg === 'mean' && (vw === 'auto' || vw === 'band');
        var lineSer = deco(lineBase('ser_' + s.key, name, yi, pts, c, lineMode === 'step' ? 'middle' : false),
                           c, (vw === 'auto' && !hasBand && st.area) ? st.area[1] : 0);
        lineSer.showSymbol = lk.points > 0 ? true : (lk.points < 0 ? false : pts.length <= 62);
        fillOf(lineSer, c, 0.5);
        addLine(lineSer);
        if (hasBand) pushBand(out, s, c, yi, name, rowsOf(s, per), lk.bandOp || (vw === 'band' ? 0.24 : 0.14));
      });

      if ((vw === 'stacked' || hasBal) && lk.netLine) {       // Saldo-Linie: Summe aller gestapelten Balken je Zeitabschnitt
        var nsum = {}, nyi = null, nkey = null, ncnt = 0;
        out.forEach(function (o) {
          var id = String(o.id);
          if (o.type !== 'bar' || !(id.indexOf('ser_') === 0 || id.indexOf('bneg_') === 0)) return;
          if (nyi === null) { nyi = o.yAxisIndex; nkey = id.slice(id.indexOf('_') + 1); }
          if (o.yAxisIndex !== nyi) return;
          ncnt++;
          (o.data || []).forEach(function (d) {
            var x = d.value ? d.value[0] : d[0], v = d.value ? d.value[1] : d[1];
            if (v === null || v === undefined) return;
            nsum[x] = (nsum[x] || 0) + v;
            var t = netTop[x] = netTop[x] || { p: null, n: null };
            if (v > 0) { netPos[x] = (netPos[x] || 0) + v; if (!t.p || v > t.p.v) t.p = { v: v, name: o.name }; }
            if (v < 0) { netNeg[x] = (netNeg[x] || 0) + v; if (!t.n || v < t.n.v) t.n = { v: v, name: o.name }; }
          });
        });
        var nd = Object.keys(nsum).map(function (k) { return [Number(k), nsum[k]]; }).sort(function (a, b) { return a[0] - b[0]; });
        if (nd.length) {
          if (ncnt > 1) netMap = nsum;     // Summen-Text im Tooltip nur bei mindestens zwei Balkenserien auf derselben Achse
          netYi = srs.filter(function (x) { return x.key === nkey; })[0] || {};
          out.push({ id: 'net_all', name: 'Saldo', type: 'line', yAxisIndex: nyi, data: nd, showSymbol: nd.length <= 40, symbolSize: 5, silent: true,
                     tooltip: { show: false }, z: 8, smooth: lineMode === 'smooth' ? 0.25 : false, smoothMonotone: 'x',
                     lineStyle: { width: Math.max(2, lw), color: '#1e88e5' }, itemStyle: { color: '#1e88e5' } });
          legendNames.push('Saldo');
        }
      }

      var xMin = data.start, xMax = data.end;
      if (data.live) { xMax = Date.now(); xMin = xMax - (data.end - data.start); }   // gleitendes Fenster
      var minIv = { raw: 60000, hour: 3600000, day: 86400000, month: 28 * 86400000, year: 365 * 86400000 }[per];

      var opt = {
        animation: freshLoad,
        color: allSeries.map(function (s) { return s.color; }),
        tooltip: tooltipBase(),
        // scroll: Legende bleibt einzeilig (blättert bei Platzmangel) und überdeckt die Zeitachse nicht
        legend: { show: srs.length > 1, type: 'scroll', bottom: 0, left: 6, right: 6, data: legendNames, selected: legendSel, icon: 'roundRect',
                  itemWidth: 12, itemHeight: 8, itemGap: 14, textStyle: { color: tc, fontSize: 11 },
                  pageIconColor: tc, pageIconInactiveColor: alpha(tc, 0.3), pageIconSize: 10, pageTextStyle: { color: tc, fontSize: 10 } },
        // containLabel berücksichtigt den Versatz (offset) zusätzlicher Achsen nicht -> Platz selbst reservieren
        grid: { left: 6, right: Math.min(units.length, MAX_AX) > 2 ? (Math.min(units.length, MAX_AX) - 2) * AX_GAP + 6 : (units.length > 1 ? 6 : 14),
                top: units.some(function (u) { return u; }) ? 30 : 16,
                bottom: srs.length > 1 ? 28 : 6, containLabel: true },
        // Toolbox muss existieren (sonst kein Bereichs-Zoom), liegt aber unsichtbar außerhalb; bedient über eigene Buttons
        toolbox: { show: true, left: -200, top: -200, itemSize: 1, iconStyle: { opacity: 0 }, emphasis: { iconStyle: { opacity: 0 } },
                   feature: { dataZoom: { yAxisIndex: 'none', title: { zoom: '', back: '' } } } },
        dataZoom: [{ type: 'inside', filterMode: 'none', zoomOnMouseWheel: 'ctrl', moveOnMouseWheel: false, moveOnMouseMove: 'ctrl' }],
        xAxis: {
          type: 'time', min: xMin, max: xMax, minInterval: minIv,
          axisLine: { lineStyle: { color: alpha(tc, 0.3) } }, axisTick: { show: false },
          axisLabel: { color: tc, fontSize: 10, hideOverlap: true, formatter: function (v) { return axisFmt(v, per, per === 'raw' && xMax - xMin > 26 * 3600000); } },
          splitLine: { show: gl === 'x' || gl === 'both', lineStyle: { color: gridC, type: 'dashed' } }
        },
        yAxis: yAxis,
        series: out,
        graphic: [{ id: 'empty', type: 'text', left: 'center', top: 'middle', silent: true,
                    style: { text: hasData ? '' : (!allSeries.length ? (cfg.fileLog ? 'Noch keine Serien – unten die Readings aus dem FileLog auswählen' : 'Noch keine Serien – unten Device und Reading hinzufügen')
                                                    : data.archived ? 'Rohdaten archiviert – Tage / Monate / Jahre verfügbar' : 'Keine Daten im Zeitraum'), fill: alpha(tc, 0.55), fontSize: 13 } }]
      };
      opt.tooltip.formatter = function (ps) {
        ps = (ps || []).filter(function (p) { return String(p.seriesId).indexOf('ser_') === 0; });
        if (!ps.length) return '';
        var d0 = ps[0].data;
        var ts = (d0 && d0.ts !== undefined) ? d0.ts : (Array.isArray(ps[0].value) ? ps[0].value[0] : ps[0].axisValue);
        var h = '<div style="opacity:.75;margin-bottom:4px">' + esc(fmtSlot(ts, per)) + '</div>';
        ps.forEach(function (p) {
          var k = String(p.seriesId).slice(4), m = meta[k];
          if (p.data && p.data.bal) {       // Bilanz: Anteil positiv/negativ, Saldo und was überwiegt
            var bl = p.data.bal, bs = function (x) { return (x > 0 ? '+' : '') + withUnit(x, bl.unit); };
            h += '<div>' + p.marker + esc(names[k]) + '</div>';
            h += '<div style="padding-left:14px">' + esc(lblP) + ': <b>' + esc(bs(bl.pos)) + '</b></div>';
            h += '<div style="padding-left:14px">' + esc(lblN) + ': <b>' + esc(bs(bl.neg)) + '</b></div>';
            h += '<div style="padding-left:14px;margin-top:2px;border-top:1px solid rgba(127,127,127,.35)">Saldo: <b>' + esc(bs(bl.net)) + '</b>'
               + (bl.net > 0 ? ' <span style="opacity:.75">&rarr; mehr ' + esc(lblP) + '</span>' : bl.net < 0 ? ' <span style="opacity:.75">&rarr; mehr ' + esc(lblN) + '</span>' : '') + '</div>';
            var tl = { hour: 'Tag', day: 'Monat', month: 'Jahr', year: 'alle Jahre' }[per] || 'Zeitraum';
            h += '<div style="padding-left:14px;margin-top:4px;opacity:.85">Gesamt ' + esc(tl) + ': ' + esc(lblP) + ' <b>' + esc(bs(bl.totPos)) + '</b> · ' + esc(lblN) + ' <b>' + esc(bs(bl.totNeg))
               + '</b> · Saldo <b>' + esc(bs(bl.totPos + bl.totNeg)) + '</b></div>';
            return;
          }
          var v = p.data && p.data.value ? p.data.value[1] : (Array.isArray(p.value) ? p.value[1] : p.value);
          var extra = '';
          if ((per === 'raw' || m.agg === 'mean') && p.data && p.data.min !== null && p.data.min !== undefined && p.data.max !== null && p.data.max !== undefined) {
            extra = ' <span style="opacity:.65">(' + 'min ' + esc(fmtNum(p.data.min)) + ' · max ' + esc(fmtNum(p.data.max)) + ')</span>';
          }
          var pre = per === 'raw' ? '' : ({ mean: 'Ø ', min: 'Minimum ', max: 'Maximum ', delta: 'Verbrauch ', sum: 'Summe ' }[m.agg] || '');
          h += '<div>' + p.marker + esc(names[k]) + ': <b>' + pre + esc(withUnit(v, m.unit)) + '</b>' + extra + '</div>';
        });
        if (netMap && !hasBal && d0 && d0.value && netMap[d0.value[0]] !== undefined) {
          var nx = d0.value[0], nv = netMap[nx], tp = netTop[nx] || {};
          var sg = function (v) { return (v > 0 ? '+' : '') + withUnit(v, netYi.unit); };
          h += '<div style="margin-top:4px;padding-top:4px;border-top:1px solid rgba(127,127,127,.35)">';
          h += '<div style="opacity:.8">Summe ' + esc(lblP) + ': <b>' + esc(sg(netPos[nx] || 0)) + '</b></div>';
          h += '<div style="opacity:.8">Summe ' + esc(lblN) + ': <b>' + esc(sg(netNeg[nx] || 0)) + '</b></div>';
          h += '<div><span style="display:inline-block;margin-right:4px;border-radius:10px;width:10px;height:10px;background:#1e88e5"></span>Saldo: <b>' + esc(sg(nv)) + '</b>';
          var who = nv > 0 ? (tp.p && tp.p.name) : (nv < 0 ? (tp.n && tp.n.name) : '');
          if (who) h += ' <span style="opacity:.75">&rarr; mehr ' + esc(who) + '</span>';
          h += '</div></div>';
        }
        return h;
      };
      var vms = [], zeros = [];
      srs.forEach(function (s, j) {
        var m = meta[s.key];
        var ng = m.neg;
        if (ng) {
          var o = out[mainIdx[j]], pcs = pnPieces(m.color, ng);
          if (lk.colorBy === 'value' && o && String(o.id).indexOf('ser_') === 0 && (o.type === 'line' || o.type === 'bar')) {
            // Farbe nach Wert + eigene Farbe für negative Werte: negativ = Negativfarbe, positiv = Skala von 0 bis zum Maximum in Stufen
            var hi2 = -Infinity, N = 10;
            (s.data || []).forEach(function (d) { if (d[1] !== null && d[1] !== undefined && d[1] > hi2) hi2 = d[1]; });
            if (hi2 > 0) {
              var rmp = srs.length > 1 ? [mixHex(m.color, '#ffffff', 0.6), m.color, mixHex(m.color, '#000000', 0.4)] : HEAT;
              pcs = [{ min: -PN_BIG, max: 0, maxOpen: true, color: ng }];
              for (var q = 0; q < N; q++) {
                var pc = { min: hi2 * q / N, color: gradAt(rmp, (q + 0.5) / N) };
                if (q < N - 1) { pc.max = hi2 * (q + 1) / N; pc.maxOpen = true; } else pc.max = PN_BIG;
                pcs.push(pc);
              }
            }
          }
          vms.push({ show: false, type: 'piecewise', dimension: 1, seriesIndex: mainIdx[j], pieces: pcs });
          zeros.push(zeroSeries(s.key, o.yAxisIndex, xMin, xMax, tc));
          if (o.lineStyle) delete o.lineStyle.color;
          if (o.itemStyle) delete o.itemStyle.color;
          if (o.areaStyle) o.areaStyle = { opacity: 0.2 };
        } else if (lk.colorBy === 'value') {        // Linie/Balken färben sich nach dem Wert (Skala je Serie)
          var o2 = out[mainIdx[j]];
          if (o2 && String(o2.id).indexOf('ser_') === 0 && (o2.type === 'line' || o2.type === 'bar')) {
            var lo = Infinity, hi = -Infinity;
            (s.data || []).forEach(function (d) { var v = d[1]; if (v !== null && v !== undefined) { if (v < lo) lo = v; if (v > hi) hi = v; } });
            if (isFinite(lo) && hi > lo) {
              // eine Serie: kalt -> warm; mehrere Serien: hell -> dunkel in der Serienfarbe (sonst nicht mehr zu unterscheiden)
              var ramp = srs.length > 1 ? [mixHex(m.color, '#ffffff', 0.6), m.color, mixHex(m.color, '#000000', 0.4)] : HEAT;
              vms.push({ show: false, type: 'continuous', dimension: 1, seriesIndex: mainIdx[j], min: lo, max: hi, inRange: { color: ramp } });
              if (o2.lineStyle) delete o2.lineStyle.color;
              if (o2.itemStyle) delete o2.itemStyle.color;
              if (o2.areaStyle) o2.areaStyle = { opacity: 0.22 };
            }
          }
        }
      });
      opt.visualMap = vms;
      zeros.forEach(function (z) { out.push(z); });

      if (freshLoad) { zoomed = false; dbg('render neu (notMerge)'); }          // neuer Zeitraum: Zoom ist weg
      chart.setOption(opt, { notMerge: freshLoad, replaceMerge: ['visualMap', 'series'] });
      if (freshLoad && zoomOn) zoomCursor();
      freshLoad = false;
      updateZoomBtns();
    }

    var renderSoon = throttle(render, 500);

    function onTick(k, ts, v) {
      last[k] = [ts, v];
      if (!data || !isCurrent()) { updateHeader(); return; }
      if (data.period === 'raw') {
        var s = null;
        (data.series || []).forEach(function (x) { if (x.key === k) s = x; });
        if (!s) return;
        if (s.ext && s.data.length) s.data.pop();
        s.data.push([ts, v]);
        s.data.push([Math.max(Date.now(), ts), v]);
        s.ext = 1;
        pruneRaw(s);
        renderSoon();
      } else {
        updateHeader();
        if (!refetchTimer) refetchTimer = setTimeout(function () { refetchTimer = null; load(true); }, 60000);
      }
    }

    // gleitendes Fenster: Punkte links außerhalb verwerfen (einer bleibt als Startwert), sonst wächst das Array den ganzen Tag
    function pruneRaw(s) {
      if (!data || !data.live || s.data.length < 3) return;
      var wMin = Date.now() - (data.end - data.start), i = 0;
      while (i + 1 < s.data.length && s.data[i + 1][0] <= wMin) i++;
      if (i > 0) { s.data.splice(0, i); s.data[0] = [wMin, s.data[0][1]]; }
    }

    registerInforms(box, dev, visible.map(function (s) { return s.key; }), onTick);
    updateBar();
    updateHeader();
    loadECharts(cfg.echarts, function (err) {
      if (err) { setStatus('ECharts konnte nicht geladen werden (Attribut echartsUrl prüfen)'); return; }
      inst.chart = window.echarts.init(chartEl, null, { renderer: 'canvas' });
      inst.chart.on('legendselectchanged', function (e) { legendSel = e.selected; });
      inst.chart.on('datazoom', function () {     // nach dem Aufziehen: Zoom-Modus beenden, Zurück aktiv
        if (resetting) return;
        zoomed = true;
        if (zoomOn) { zoomOn = false; zoomCursor(); }
        updateZoomBtns();
      });
      inst.refresh = render;
      track(inst);
      load();
    });

    var iv = setInterval(function () {       // "jetzt"-Kante / 24h-Fenster nachziehen
      if (!attached(box)) { clearInterval(iv); clearTimeout(refetchTimer); clearTimeout(partialTimer); dispose(inst); return; }
      if (data && data.period === 'raw' && isCurrent()) {
        (data.series || []).forEach(function (s) {
          if (s.ext && s.data.length) s.data[s.data.length - 1][0] = Date.now();
          pruneRaw(s);
        });
        render();
      }
    }, 60000);
    return parts;
  }

  /* ------------------------------------------------------------------ */
  /* Debug (ecDebug on): Layout-/Scroll-Protokoll zum Kopieren           */
  /*   Modul-Teile (box, bar, header …) und Elemente außen herum (Skin)  */
  /*   werden getrennt protokolliert -> wer verursacht einen Sprung?     */
  /* ------------------------------------------------------------------ */
  // Scroll-Aufrufe von Skripten (Skin, FHEMWEB, jQuery) mit Aufrufer protokollieren. Einmal je Seite, an alle Debug-Leisten.
  var DBG = [];
  function dbgAll(t) { DBG.forEach(function (f) { try { f(t); } catch (e) { /* ignore */ } }); }
  function callerOf() {
    return (new Error().stack || '').split('\n').slice(3, 7).map(function (x) {
      return x.trim().replace(/^at /, '').replace(/https?:\/\/[^\/]+/g, '').replace(/\?[^:)\s]*/g, '');
    }).filter(Boolean).join(' < ') || '?';
  }
  function hookScrollApis() {
    if (window.__ecScrollHook) return;
    window.__ecScrollHook = true;
    function nm(el) {
      if (!el || el === window) return 'window';
      if (el === document.documentElement) return 'html';
      if (el === document.body) return 'body';
      return (el.tagName || '?').toLowerCase() + (el.id ? '#' + el.id : '') + (el.getAttribute && el.getAttribute('informId') ? '[' + el.getAttribute('informId') + ']' : '');
    }
    function wrap(obj, fn, label) {
      var orig = obj && obj[fn];
      if (typeof orig !== 'function') return;
      obj[fn] = function () {
        var a = Array.prototype.slice.call(arguments).map(function (x) { return typeof x === 'object' ? JSON.stringify(x) : String(x); }).join(',');
        dbgAll('API ' + label + ' ' + nm(this) + '(' + a.slice(0, 60) + ') von ' + callerOf());
        return orig.apply(this, arguments);
      };
    }
    wrap(window, 'scrollTo', 'scrollTo'); wrap(window, 'scroll', 'scroll'); wrap(window, 'scrollBy', 'scrollBy');
    wrap(Element.prototype, 'scrollIntoView', 'scrollIntoView');
    wrap(Element.prototype, 'scrollTo', 'el.scrollTo'); wrap(Element.prototype, 'scrollBy', 'el.scrollBy');
    wrap(HTMLElement.prototype, 'focus', 'focus');
    try {
      var d = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop');
      if (d && d.set) Object.defineProperty(Element.prototype, 'scrollTop', { configurable: true, enumerable: d.enumerable, get: d.get,
        set: function (v) {
          if (this === document.documentElement || this === document.body) dbgAll('API scrollTop= ' + nm(this) + ' ' + v + ' von ' + callerOf());
          d.set.call(this, v);
        } });
    } catch (e) { /* ignore */ }
  }

  function buildDebug(box, cfg, parts) {
    var t0 = Date.now(), lines = [], MAX = 600;
    var row = mk('div', 'font:11px monospace;margin-top:4px;padding:3px 6px;border-radius:6px;background:rgba(127,127,127,.12);'
      + 'display:flex;flex-wrap:wrap;align-items:center;gap:6px;');
    var info = mk('span', 'opacity:.8;', '');
    var bCopy = mk('button', 'font:inherit;', 'Kopieren'); bCopy.type = 'button';
    var bMark = mk('button', 'font:inherit;', 'Sprung!'); bMark.type = 'button';
    var bShow = mk('button', 'font:inherit;', 'Log'); bShow.type = 'button';
    var bClr  = mk('button', 'font:inherit;', 'Leeren'); bClr.type = 'button';
    // A/B-Tests: verschwindet der Sprung damit, ist die Ursache eingegrenzt
    var bAnc  = mk('button', 'font:inherit;', 'Anker: an'); bAnc.type = 'button';
    var bPad  = mk('button', 'font:inherit;', 'Puffer: aus'); bPad.type = 'button';
    bAnc.title = 'Scroll-Anchoring des Browsers abschalten (overflow-anchor:none)';
    bPad.title = '300 px Leerraum unter der Seite: Seite kann beim Neuaufbau eines Elements nicht kürzer werden';
    bMark.title = 'Drücken, sobald ein Sprung zu sehen war: setzt eine Markierung mit dem aktuellen Stand';
    // Log eingeklappt: die Leiste hat feste Höhe und verändert die Seite nicht beim Protokollieren
    var ta = mk('textarea', 'display:none;width:100%;box-sizing:border-box;height:180px;font:10px monospace;');
    ta.readOnly = true;
    [info, bCopy, bMark, bShow, bClr, bAnc, bPad].forEach(function (e) { row.appendChild(e); });
    box.appendChild(row); box.appendChild(ta);

    function r(n) { return Math.round(n * 10) / 10; }
    function h(el) { return el ? r(el.getBoundingClientRect().height) : '-'; }
    function snap() {
      var de = document.documentElement, vv = window.visualViewport, b = box.getBoundingClientRect();
      var maxY = de.scrollHeight - window.innerHeight;
      var s = 'y=' + r(window.scrollY) + '/' + r(maxY) + ' docH=' + de.scrollHeight + ' winH=' + window.innerHeight
            + (vv ? ' vvH=' + r(vv.height) + ' vvTop=' + r(vv.offsetTop) : '')
            + ' boxTop=' + r(b.top + window.scrollY) + ' boxH=' + r(b.height)
            + ' unterBox=' + r(de.scrollHeight - (b.bottom + window.scrollY));
      Object.keys(parts).forEach(function (k) { if (parts[k] && parts[k].nodeType === 1) s += ' ' + k + '=' + h(parts[k]); });
      return s;
    }
    function log(t) {
      lines.push('+' + ((Date.now() - t0) / 1000).toFixed(3) + 's ' + t);
      if (lines.length > MAX) lines.splice(0, lines.length - MAX);
      info.textContent = 'EC ' + VERSION + ' | ' + lines.length + ' Zeilen';
      if (ta.style.display !== 'none') { ta.value = lines.join('\n'); ta.scrollTop = ta.scrollHeight; }
    }
    parts.log = function (t) { log('[modul] ' + t + ' | ' + snap()); };
    DBG.push(function (t) { if (attached(box)) log(t + ' | ' + snap()); });
    hookScrollApis();

    // Finger auf dem Display? Scrollt die Seite ohne Finger, war es ein Skript oder der Browser
    var touching = false, lastTouch = 0;
    document.addEventListener('touchstart', function () { touching = true; lastTouch = Date.now(); }, { capture: true, passive: true });
    document.addEventListener('touchend', function () { touching = false; lastTouch = Date.now(); }, { capture: true, passive: true });
    function finger() { return touching ? ' [Finger]' : (Date.now() - lastTouch < 400 ? ' [Finger los]' : ' [OHNE Finger ' + ((Date.now() - lastTouch) / 1000).toFixed(1) + 's nach Tipp]'); }

    function nameOf(el) {
      if (el === document.documentElement) return 'html';
      if (el === document.body) return 'body';
      var inf = el.getAttribute && el.getAttribute('informId');
      return el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (inf ? '[' + inf + ']' : '')
           + (el.className && typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '');
    }

    // Kopf: Umgebung und Skin
    var css = Array.prototype.map.call(document.querySelectorAll('link[rel=stylesheet]'), function (l) { return (l.getAttribute('href') || '').split('/').pop(); });
    log('Start | ' + navigator.userAgent);
    log('dpr=' + (window.devicePixelRatio || 1) + ' display=' + cfg.display + ' mode=' + cfg.mode + ' detail=' + cfg.isDetail
        + ' css=' + css.join(',') + ' scrollRestoration=' + (history.scrollRestoration || '-')
        + ' overflowAnchor(body)=' + (getComputedStyle(document.body).overflowAnchor || '-'));
    var js = Array.prototype.map.call(document.querySelectorAll('script[src]'), function (x) { return (x.getAttribute('src') || '').split('/').pop().replace(/\?.*$/, ''); });
    log('js=' + js.join(','));
    // Wer hört auf Klicks der ganzen Seite? (nur jQuery-Handler sind auslesbar)
    try {
      var jq = window.jQuery, ev = jq && jq._data && jq._data(document, 'events');
      if (ev) log('jQuery-Handler auf document: ' + Object.keys(ev).map(function (k) { return k + '×' + ev[k].length; }).join(', '));
    } catch (e) { /* ignore */ }
    log('Stand | ' + snap());

    // Größenänderungen: Modul-Teile und alle Vorfahren bis html (Vorfahre wächst, Modul nicht -> Ursache außerhalb)
    var watched = [], last = new WeakMap();
    Object.keys(parts).forEach(function (k) { if (parts[k] && parts[k].nodeType === 1) watched.push([parts[k], 'modul:' + k]); });
    watched.push([box, 'modul:box']);
    for (var n = box.parentElement; n; n = n.parentElement) watched.push([n, 'aussen:' + nameOf(n)]);
    if (window.ResizeObserver) {
      var ro = new window.ResizeObserver(function (ents) {
        var ch = [];
        ents.forEach(function (e) {
          var el = e.target, nh = r(el.getBoundingClientRect().height), oh = last.get(el);
          last.set(el, nh);
          if (oh !== undefined && oh !== nh) {
            var lab = watched.filter(function (w) { return w[0] === el; })[0];
            ch.push((lab ? lab[1] : nameOf(el)) + ' ' + oh + '→' + nh);
          }
        });
        if (ch.length) log('GROESSE ' + ch.join(', ') + ' | ' + snap());
      });
      watched.forEach(function (w) { last.set(w[0], r(w[0].getBoundingClientRect().height)); ro.observe(w[0]); });
    }

    // Seiteninhalt außerhalb des Widgets verändert (FHEMWEB-Longpoll, Skin-Skripte)
    // je Schub: welche Elemente, wie oft, Knoten entfernt/eingefügt (FHEMWEB-informId wird mitgenannt)
    var muT = null, muN = 0, muMap = {}, muY = window.scrollY;
    function holderOf(n) {           // nächstes Element mit informId oder id, sonst das Element selbst
      for (var e = n.nodeType === 1 ? n : n.parentElement, i = 0; e && i < 6; e = e.parentElement, i++) {
        if (e.getAttribute && (e.getAttribute('informId') || e.id)) return e;
      }
      return n.nodeType === 1 ? n : n.parentElement;
    }
    if (window.MutationObserver) new MutationObserver(function (ms) {
      ms.forEach(function (m) {
        if (box.contains(m.target)) return;
        muN++;
        var el = holderOf(m.target), k = el ? nameOf(el) : '?';
        var o = muMap[k] = muMap[k] || { n: 0, add: 0, rem: 0, attr: 0 };
        o.n++; o.add += m.addedNodes ? m.addedNodes.length : 0; o.rem += m.removedNodes ? m.removedNodes.length : 0;
        if (m.type === 'attributes') o.attr++;
      });
      if (muN && !muT) muT = setTimeout(function () {
        var top = Object.keys(muMap).sort(function (a, b) { return muMap[b].n - muMap[a].n; }).slice(0, 5).map(function (k) {
          var o = muMap[k]; return k + ' ' + o.n + 'x' + (o.rem ? ' -' + o.rem : '') + (o.add ? ' +' + o.add : '') + (o.attr ? ' attr' + o.attr : '');
        });
        var moved = Math.abs(window.scrollY - muY) > 1;
        log((moved ? 'DOM außerhalb + SCROLL ' + r(muY) + '→' + r(window.scrollY) : 'DOM außerhalb') + ' (' + muN + 'x): ' + top.join('; ') + ' | ' + snap());
        muN = 0; muMap = {}; muT = null; muY = window.scrollY;
      }, 300);
    }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['style', 'class'] });

    // Scroll, Viewport (mobile Adressleiste!), Fokus
    var lastY = window.scrollY, sT = null;
    window.addEventListener('scroll', function () {
      if (sT) return;
      sT = setTimeout(function () { sT = null; if (Math.abs(window.scrollY - lastY) > 1) { log('scroll ' + r(lastY) + '→' + r(window.scrollY) + finger() + ' | ' + snap()); lastY = window.scrollY; } }, 150);
    }, { passive: true });
    window.addEventListener('resize', function () { log('window resize | ' + snap()); });
    if (window.visualViewport) window.visualViewport.addEventListener('resize', function () { log('visualViewport resize | ' + snap()); });
    document.addEventListener('focusin', function (e) { log('focus ' + nameOf(e.target) + (box.contains(e.target) ? ' (modul)' : '') + ' | ' + snap()); });

    // Klicks im Widget: Stand davor und danach (sofort, nächster Frame, 0,3 s, 1 s)
    function onAct(ev) {
      if (row.contains(ev.target) || ta.contains(ev.target)) return;
      var t = ev.target, lab = (t.title || t.textContent || nameOf(t) || '').trim().slice(0, 30);
      log(ev.type.toUpperCase() + ' "' + lab + '" | vorher ' + snap());
      if (ev.type !== 'click') return;
      requestAnimationFrame(function () { log('  +frame | ' + snap()); });
      setTimeout(function () { log('  +0,3s | ' + snap()); }, 300);
      setTimeout(function () { log('  +1s   | ' + snap()); }, 1000);
    }
    box.addEventListener('touchstart', onAct, { capture: true, passive: true });
    box.addEventListener('click', onAct, true);

    bMark.onclick = function () { log('===== SPRUNG GESEHEN ===== | ' + snap()); };
    bAnc.onclick = function () {
      var off = document.documentElement.style.overflowAnchor !== 'none';
      document.documentElement.style.overflowAnchor = document.body.style.overflowAnchor = off ? 'none' : '';
      bAnc.textContent = 'Anker: ' + (off ? 'aus' : 'an');
      log('TEST Scroll-Anchoring ' + (off ? 'AUS' : 'AN') + ' | ' + snap());
    };
    bPad.onclick = function () {
      var sp = document.getElementById('ecDbgPad');
      if (sp) sp.parentNode.removeChild(sp);
      else { sp = mk('div', 'height:300px;'); sp.id = 'ecDbgPad'; document.body.appendChild(sp); }
      bPad.textContent = 'Puffer: ' + (sp.parentNode ? 'an' : 'aus');
      log('TEST Puffer unten ' + (sp.parentNode ? 'AN' : 'AUS') + ' | ' + snap());
    };
    bClr.onclick = function () { lines = []; t0 = Date.now(); log('geleert | ' + snap()); };
    bShow.onclick = function () {
      var on = ta.style.display === 'none';
      ta.style.display = on ? 'block' : 'none';
      if (on) { ta.value = lines.join('\n'); ta.scrollTop = ta.scrollHeight; }
    };
    bCopy.onclick = function () {
      var txt = lines.join('\n');
      function fallback() {          // http ohne TLS: Clipboard-API fehlt
        var tmp = mk('textarea', 'position:fixed;top:0;left:0;opacity:0;');
        tmp.value = txt; document.body.appendChild(tmp); tmp.focus(); tmp.select();
        var ok = false; try { ok = document.execCommand('copy'); } catch (e) { /* ignore */ }
        document.body.removeChild(tmp);
        bCopy.textContent = ok ? 'Kopiert ✓' : 'Log öffnen + markieren';
        if (!ok) { ta.style.display = 'block'; ta.value = txt; ta.focus(); ta.select(); }
      }
      if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(txt).then(function () { bCopy.textContent = 'Kopiert ✓'; }, fallback);
      else fallback();
      setTimeout(function () { bCopy.textContent = 'Kopieren'; }, 2500);
    };
  }

  /* ------------------------------------------------------------------ */
  /* Detailansicht: watchList, Farben und Info-Readings bearbeiten       */
  /* ------------------------------------------------------------------ */
  function buildWatchMenu(box, cfg) {
    var dev = cfg.dev;
    var tc = textColorOf(box);
    var items = (cfg.watchList || '').split(/\s+/).filter(Boolean);
    var infos = (cfg.cardReadings || '').split(/\s+/).filter(Boolean);
    var colors = parseColors(cfg.seriesColors);
    var pal = PALETTES[styleOf(cfg.mode === 'log' ? cfg.chartStyle : cfg.cardStyle).pal];
    var pfx = cfg.display === 'gauge' || cfg.display === 'donut' ? cfg.display : 'card';      // cardReadings, gaugeReadings bzw. donutReadings
    var chipCss = 'display:inline-flex;align-items:center;gap:6px;padding:2px 4px 2px 8px;border-radius:10px;background:' + alpha(tc, 0.1) + ';';
    var pickCss = 'width:22px;height:18px;padding:0;border:none;background:none;cursor:pointer;';

    var wrap = mk('div', 'margin-top:10px;padding:8px 4px;border-top:1px solid ' + alpha(tc, 0.2) + ';font-size:12px;');
    var statusSpan = mk('span', 'margin-left:6px;opacity:.8;');

    function run(cmds) {   // Befehle nacheinander, dann neu laden
      statusSpan.textContent = 'Speichere …';
      var i = 0;
      (function next() {
        if (i >= cmds.length) { window.location.reload(); return; }
        fhemCmd(cfg.fw, cmds[i++], function (res) {
          if (res === null || (res && res.trim())) { statusSpan.textContent = 'Fehler: ' + (res ? res.trim() : 'HTTP'); return; }
          next();
        });
      })();
    }
    function attrCmd(name, list) {
      return list.length ? 'attr ' + dev + ' ' + name + ' ' + list.join(' ') : 'deleteattr ' + dev + ' ' + name;
    }
    function colorsCmd() {
      var list = Object.keys(colors).map(function (k) { return k + '=' + colors[k].pos + (colors[k].neg ? '|' + colors[k].neg : ''); });
      return attrCmd('seriesColors', list);
    }
    function section(t) { wrap.appendChild(mk('div', 'font-weight:600;opacity:.8;margin:8px 0 6px 0;', t)); }

    // mit fileLog: Devices und Readings nur aus der Datei (einmal laden, dann aus dem Speicher)
    var flData = null, flQ = null;
    function flGet(cb) {
      if (flData) { cb(flData); return; }
      if (flQ) { flQ.push(cb); return; }
      flQ = [cb];
      fhemCmd(cfg.fw, 'get ' + dev + ' fileLogReadings ' + cfg.fileLog, function (txt) {
        var r; try { r = JSON.parse(txt); } catch (e) { r = { error: 'Ungültige Antwort' }; }
        flData = { list: r.list || [], error: r.error || '' };
        var q = flQ; flQ = null;
        q.forEach(function (f) { f(flData); });
      });
    }

    function readingInputs(suffix) {
      var d = mk('input', 'width:160px;'); d.placeholder = 'Device …'; d.setAttribute('list', 'ec_devs_' + dev);
      var r = mk('input', 'width:130px;'); r.placeholder = 'Reading'; r.setAttribute('list', 'ec_reads_' + dev + suffix);
      var rl = mk('datalist'); rl.id = 'ec_reads_' + dev + suffix;
      var loadedFor = '';      // Liste nur einmal je Device laden: Austausch bei offener Liste schließt sie wieder
      function load() {
        var dv = d.value.trim();
        if (!dv || dv === loadedFor) return;
        loadedFor = dv;
        if (cfg.fileLog) {
          flGet(function (fd) {
            if (d.value.trim() !== dv) return;
            rl.innerHTML = '';
            fd.list.forEach(function (x) {
              if (x.dev !== dv) return;
              var o = document.createElement('option'); o.value = x.reading; rl.appendChild(o);
            });
          });
          return;
        }
        fhemCmd(cfg.fw, 'get ' + dev + ' readings ' + dv, function (res) {
          if (d.value.trim() !== dv) return;       // Device inzwischen gewechselt
          rl.innerHTML = '';
          (res || '').trim().split(/\s+/).forEach(function (x) {
            if (!x) return;
            var o = document.createElement('option'); o.value = x; rl.appendChild(o);
          });
        });
      }
      d.addEventListener('change', load);
      d.addEventListener('input', function () {      // nur bei Eingabe des Nutzers (nicht beim Befüllen aus "Bearbeiten")
        if (cfg.fileLog) return;
        r.value = ''; rl.innerHTML = ''; loadedFor = '';     // anderes Device: altes Reading und Liste verwerfen
        if (d.value.trim() in devSet) load();                // Auswahl aus der Liste: sofort laden
      });
      r.addEventListener('focus', load);

      if (cfg.fileLog) {
        // FileLog: nur die Reading-Namen aus der Datei anbieten, das Device ergibt sich daraus
        d.style.display = 'none'; d.placeholder = 'Device (mehrdeutig) …';
        r.style.width = '210px'; r.placeholder = 'Reading aus dem FileLog';
        var byRd = {};
        flGet(function (fd) {
          fd.list.forEach(function (x) { (byRd[x.reading] = byRd[x.reading] || []).push(x.dev); });
          rl.innerHTML = '';
          Object.keys(byRd).sort().forEach(function (k) {
            var o = document.createElement('option'); o.value = k;
            if (byRd[k].length === 1) o.label = byRd[k][0];      // Device als Zusatz
            rl.appendChild(o);
          });
        });
        r.addEventListener('input', function () {
          var devs = byRd[r.value.trim()] || [];
          if (devs.length === 1) { d.value = devs[0]; d.style.display = 'none'; }
          else if (devs.length > 1) {                           // gleiches Reading bei mehreren Devices: Device wählen lassen
            d.value = ''; d.style.display = '';
            devList.innerHTML = ''; devSet = {};
            devs.forEach(addDevOption);
          } else { d.value = ''; d.style.display = 'none'; }
        });
      }
      return { dev: d, rd: r, list: rl };
    }

    var devSet = {};
    var devList = mk('datalist');
    devList.id = 'ec_devs_' + dev;
    function addDevOption(n) { if (devSet[n]) return; devSet[n] = 1; var o = document.createElement('option'); o.value = n; devList.appendChild(o); }
    if (!cfg.fileLog) (cfg.devices || []).forEach(addDevOption);      // mit FileLog: Devices ergeben sich aus dem Reading
    wrap.appendChild(devList);

    // watchList-Eintrag zerlegen / zusammensetzen: dev:reading[:unit[:agg[:label]]]
    function splitEntry(it) {
      var p = it.split(':');
      return { dev: p[0], rd: p[1] || '', unit: p[2] || '', agg: p[3] || 'mean', label: (p.slice(4).join(':') || '').replace(/_/g, ' ') };
    }
    function joinEntry(e) {
      var lab = (e.label || '').trim().replace(/[\s]+/g, '_').replace(/:/g, '');
      // Aggregation immer ausschreiben (mean, min, max, last, sum, delta), Beschriftung nur wenn gesetzt
      return e.dev + ':' + e.rd + ':' + (e.unit || '') + ':' + (e.agg || 'mean') + (lab ? ':' + lab : '');
    }

    /* ---- Serien mit Farben ---- */
    section('Serien im Diagramm');
    var chips = mk('div', 'display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px;');
    items.forEach(function (it, i) {
      var key = it.split(':').slice(0, 2).join(':');
      var c = colors[key] || { pos: '', neg: '' };
      var chip = mk('span', chipCss);

      var pos = mk('input', pickCss); pos.type = 'color'; pos.title = 'Farbe';
      pos.value = c.pos || pal[i % pal.length];
      var negOn = mk('input', 'margin:0 0 0 4px;cursor:pointer;'); negOn.type = 'checkbox'; negOn.checked = !!c.neg;
      negOn.title = 'Eigene Farbe für negative Werte (z.B. Einspeisung)';
      var neg = mk('input', pickCss + (c.neg ? '' : 'display:none;')); neg.type = 'color'; neg.title = 'Farbe für negative Werte';
      neg.value = c.neg || '#43a047';
      function store() { colors[key] = { pos: pos.value, neg: negOn.checked ? neg.value : '' }; run([colorsCmd()]); }
      pos.addEventListener('change', store);
      neg.addEventListener('change', store);
      negOn.addEventListener('change', function () { neg.style.display = negOn.checked ? '' : 'none'; store(); });

      chip.appendChild(pos);
      var pe = splitEntry(it);
      var txt = mk('span', 'cursor:pointer;text-decoration:underline dotted;text-underline-offset:3px;',
                   pe.dev + ':' + pe.rd + (pe.unit ? ':' + pe.unit : '') + (pe.agg !== 'mean' ? ' (' + pe.agg + ')' : '')
                   + (pe.label ? ' – ' + pe.label : ''));
      txt.title = 'Klicken zum Bearbeiten';
      txt.onclick = function () { editSeries(i, chip); };
      chip.appendChild(txt);
      chip.appendChild(negOn);
      chip.appendChild(mk('span', 'opacity:.6;', '±'));
      chip.appendChild(neg);
      var x = mk('span', 'cursor:pointer;opacity:.6;padding:0 4px;', '✕');
      x.title = 'Entfernen';
      x.onclick = function () {
        delete colors[key];
        run([attrCmd('watchList', items.filter(function (_, j) { return j !== i; })), colorsCmd()]);
      };
      chip.appendChild(x);
      chips.appendChild(chip);
    });
    wrap.appendChild(chips);

    var form = mk('div', 'display:flex;flex-wrap:wrap;align-items:center;gap:6px;');
    var ri = readingInputs('');
    var unitInput = mk('input', 'width:70px;'); unitInput.placeholder = 'Einheit';
    var labelInput = mk('input', 'width:120px;'); labelInput.placeholder = 'Beschriftung';
    var aggSel = mk('select');
    AGG_OPTS.forEach(function (a) { var o = document.createElement('option'); o.value = a[0]; o.textContent = a[1]; aggSel.appendChild(o); });
    aggSel.title = 'Aggregation für Stunden/Tage/Monate/Jahre (log-Modus)';
    var newColor = mk('input', pickCss); newColor.type = 'color'; newColor.title = 'Farbe (optional)';
    newColor.value = pal[items.length % pal.length];
    var colorTouched = false;
    newColor.addEventListener('input', function () { colorTouched = true; });
    var addBtn = mk('button', '', 'Hinzufügen'); addBtn.type = 'button';
    var cancelBtn = mk('button', 'display:none;', 'Abbrechen'); cancelBtn.type = 'button';
    var editIdx = -1, editChip = null;
    function markChip(c) {
      if (editChip) editChip.style.outline = '';
      editChip = c;
      if (c) c.style.outline = '2px solid ' + alpha(tc, 0.5);
    }
    // Vorhandene Serie in die Felder laden; Speichern ersetzt sie an derselben Stelle
    function editSeries(i, chip) {
      var e = splitEntry(items[i]), k = e.dev + ':' + e.rd;
      editIdx = i; markChip(chip);
      ri.dev.value = e.dev; ri.rd.value = e.rd; unitInput.value = e.unit; labelInput.value = e.label;
      aggSel.value = e.agg || 'mean';
      newColor.value = (colors[k] && colors[k].pos) || pal[i % pal.length]; colorTouched = false;
      addBtn.textContent = 'Speichern'; cancelBtn.style.display = '';
      ri.dev.dispatchEvent(new Event('change'));
      ri.dev.focus();
    }
    cancelBtn.onclick = function () {
      editIdx = -1; markChip(null);
      [ri.dev, ri.rd, unitInput, labelInput].forEach(function (x) { x.value = ''; });
      aggSel.value = 'mean'; newColor.value = pal[items.length % pal.length]; colorTouched = false;
      addBtn.textContent = 'Hinzufügen'; cancelBtn.style.display = 'none';
    };
    addBtn.onclick = function () {
      var d = ri.dev.value.trim(), r = ri.rd.value.trim(), u = unitInput.value.trim().replace(/[\s:]/g, ''), a = aggSel.value;
      if (!d || !r) { statusSpan.textContent = 'Device und Reading angeben'; return; }
      if (cfg.fileLog && flData && flData.list.length && !flData.list.some(function (x) { return x.dev === d && x.reading === r; })) {
        statusSpan.textContent = d + ':' + r + ' steht nicht im FileLog ' + cfg.fileLog; return;
      }
      var entry = joinEntry({ dev: d, rd: r, unit: u, agg: a, label: labelInput.value });
      var prefix = d + ':' + r;
      var same = function (it) { return it === prefix || it.indexOf(prefix + ':') === 0; };
      var list, cmds;
      if (editIdx >= 0) {
        var old = splitEntry(items[editIdx]), oldKey = old.dev + ':' + old.rd;
        list = items.map(function (it, j) { return j === editIdx ? entry : it; })
                    .filter(function (it, j) { return j === editIdx || !same(it); });
        if (oldKey !== prefix && colors[oldKey] && !colorTouched) colors[prefix] = colors[oldKey];
        if (oldKey !== prefix) delete colors[oldKey];
      } else {
        list = items.filter(function (it) { return !same(it); });
        list.push(entry);
      }
      cmds = [attrCmd('watchList', list)];
      if (colorTouched) colors[prefix] = { pos: newColor.value, neg: (colors[prefix] || {}).neg || '' };
      if (colorTouched || editIdx >= 0) cmds.push(colorsCmd());
      run(cmds);
    };
    [newColor, ri.dev, ri.rd, ri.list, unitInput, labelInput, aggSel, addBtn, cancelBtn].forEach(function (e) { form.appendChild(e); });
    wrap.appendChild(form);

    /* ---- Readings aus dem FileLog wählen (nur mit fileLog) ---- */
    if (cfg.fileLog) {
      section('Readings aus dem FileLog ' + cfg.fileLog);
      var flBox = mk('div', 'margin-bottom:8px;');
      var flBtn = mk('button', '', 'Readings aus dem FileLog anzeigen'); flBtn.type = 'button';
      var flList = mk('div', 'display:none;margin-top:6px;max-height:220px;overflow:auto;padding:4px 6px;border-radius:8px;border:1px solid ' + alpha(tc, 0.2) + ';');
      var flAdd = mk('button', 'display:none;margin-top:6px;', 'Ausgewählte übernehmen'); flAdd.type = 'button';
      var flBoxes = [];
      function flLoad() {
        flBtn.textContent = 'lädt …';
        flData = null;                       // neu von der Datei holen
        flGet(function (r) {
          flBtn.textContent = 'Readings neu laden';
          if (r.error) { flList.innerHTML = ''; flList.appendChild(mk('span', '', 'Fehler: ' + r.error)); flList.style.display = ''; flAdd.style.display = 'none'; return; }
          flList.innerHTML = ''; flBoxes = [];
          var have = {};
          items.forEach(function (it) { var p = it.split(':'); have[p[0] + ':' + p[1]] = 1; });
          (r.list || []).forEach(function (x) {
            var key = x.dev + ':' + x.reading;
            var lab = mk('label', 'display:flex;align-items:center;gap:6px;padding:1px 0;cursor:pointer;');
            var cb = mk('input', 'margin:0;cursor:pointer;'); cb.type = 'checkbox';
            if (have[key]) { cb.checked = true; cb.disabled = true; }
            lab.appendChild(cb);
            lab.appendChild(mk('span', have[key] ? 'opacity:.55;' : '', key));
            lab.appendChild(mk('span', 'opacity:.5;font-size:11px;', '(' + x.n + ')'));
            flList.appendChild(lab);
            if (!have[key]) flBoxes.push({ cb: cb, dev: x.dev, rd: x.reading });
          });
          if (!(r.list || []).length) flList.appendChild(mk('span', 'opacity:.7;', 'Keine Werte in der Datei gefunden'));
          flList.style.display = ''; flAdd.style.display = flBoxes.length ? '' : 'none';
        });
      }
      flBtn.onclick = flLoad;
      flAdd.onclick = function () {
        var list = items.slice();
        flBoxes.forEach(function (b) { if (b.cb.checked) list.push(joinEntry({ dev: b.dev, rd: b.rd, unit: '', agg: 'mean', label: '' })); });
        if (list.length === items.length) { statusSpan.textContent = 'Nichts ausgewählt'; return; }
        run([attrCmd('watchList', list)]);
      };
      flBox.appendChild(flBtn); flBox.appendChild(flList); flBox.appendChild(flAdd);
      wrap.appendChild(flBox);
      if (!items.length) {              // noch keine Serien: Auswahl gleich anbieten und ins Bild holen
        flLoad();
        setTimeout(function () { if (flBox.scrollIntoView) flBox.scrollIntoView({ block: 'nearest' }); }, 400);
      }
    }

    /* ---- Info-Readings (nur Anzeige, Mini-Card) ---- */
    if (cfg.mode !== 'log') {
      section(pfx === 'gauge' ? 'Zusätzliche Werte unter der Gauge' : pfx === 'donut' ? 'Zusätzliche Werte unter dem Donut'
              : 'Zusätzliche Werte in der Karte (ohne Diagramm)');
      var ichips = mk('div', 'display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px;');
      var iEdit = -1, iChip = null;
      infos.forEach(function (it, i) {
        var chip = mk('span', chipCss);
        var txt = mk('span', 'cursor:pointer;text-decoration:underline dotted;text-underline-offset:3px;', it.replace(/_/g, ' '));
        txt.title = 'Klicken zum Bearbeiten';
        txt.onclick = function () {
          var p = it.split(':');
          iEdit = i;
          if (iChip) iChip.style.outline = '';
          iChip = chip; chip.style.outline = '2px solid ' + alpha(tc, 0.5);
          ri2.dev.value = p[0] || ''; ri2.rd.value = p[1] || ''; iu.value = p[2] || '';
          il.value = (p.slice(3).join(':') || '').replace(/_/g, ' ');
          ibtn.textContent = 'Speichern'; icancel.style.display = '';
          ri2.dev.dispatchEvent(new Event('change'));
          ri2.dev.focus();
        };
        chip.appendChild(txt);
        var x = mk('span', 'cursor:pointer;opacity:.6;padding:0 4px;', '✕');
        x.title = 'Entfernen';
        x.onclick = function () { run([attrCmd(pfx + 'Readings', infos.filter(function (_, j) { return j !== i; }))]); };
        chip.appendChild(x);
        ichips.appendChild(chip);
      });
      wrap.appendChild(ichips);
      var iform = mk('div', 'display:flex;flex-wrap:wrap;align-items:center;gap:6px;');
      var ri2 = readingInputs('_info');
      var iu = mk('input', 'width:70px;'); iu.placeholder = 'Einheit';
      var il = mk('input', 'width:120px;'); il.placeholder = 'Beschriftung';
      var ibtn = mk('button', '', 'Wert hinzufügen'); ibtn.type = 'button';
      var icancel = mk('button', 'display:none;', 'Abbrechen'); icancel.type = 'button';
      icancel.onclick = function () {
        iEdit = -1; if (iChip) iChip.style.outline = ''; iChip = null;
        [ri2.dev, ri2.rd, iu, il].forEach(function (x) { x.value = ''; });
        ibtn.textContent = 'Wert hinzufügen'; icancel.style.display = 'none';
      };
      ibtn.onclick = function () {
        var d = ri2.dev.value.trim(), r = ri2.rd.value.trim();
        var u = iu.value.trim().replace(/[\s:]/g, ''), l = il.value.trim().replace(/:/g, '').replace(/\s+/g, '_');
        if (!d || !r) { statusSpan.textContent = 'Device und Reading angeben'; return; }
        var entry = d + ':' + r + ((u || l) ? ':' + u : '') + (l ? ':' + l : '');
        var list = infos.slice();
        if (iEdit >= 0) list[iEdit] = entry; else list.push(entry);
        run([attrCmd(pfx + 'Readings', list)]);
      };
      [ri2.dev, ri2.rd, ri2.list, iu, il, ibtn, icancel].forEach(function (e) { iform.appendChild(e); });
      wrap.appendChild(iform);
    }

    /* ---- Gauge-/Donut-Skala (gauge, donut), für alle oder je Serie ---- */
    if (cfg.display === 'gauge' || cfg.display === 'donut') {
      var isDonut = cfg.display === 'donut';
      var scaleAttr = isDonut ? 'donutScale' : 'gaugeScale', trendAttr = isDonut ? 'donutTrend' : 'gaugeTrend';
      section(isDonut ? (/^(rings|radial)$/.test(cfg.donutType) ? 'Ring-Skala' : 'Serien im Donut (Skala nur bei donutType rings / radial)') : 'Gauge-Skala');
      var ga = parseGaugeAttr(cfg.gauge);
      var eSeries = cfg.series || [];
      var gBox = mk('div', 'display:flex;flex-direction:column;gap:6px;');
      var row1 = mk('div', 'display:flex;flex-wrap:wrap;align-items:center;gap:6px;');
      var tgtSel = mk('select'); tgtSel.title = 'Für welche Serie gilt die Einstellung';
      tgtSel.style.minWidth = '0';
      var tgtOpt = function (v, t) { var e = document.createElement('option'); e.value = v; e.textContent = t; tgtSel.appendChild(e); };
      tgtOpt('', 'Gilt für: alle Serien (ersetzt Einzelwerte)');
      eSeries.forEach(function (x) { tgtOpt(x.dev + ':' + x.reading, 'Gilt für: ' + x.dev + ':' + x.reading); });
      var typeSel = mk('select');
      var gOpts = mk('div', 'display:flex;flex-direction:column;gap:6px;');
      var row2 = mk('div', 'display:flex;flex-wrap:wrap;align-items:center;gap:6px;');
      var minIn = mk('input', 'width:84px;'); minIn.type = 'number'; minIn.step = 'any'; minIn.placeholder = 'Min auto';
      var maxIn = mk('input', 'width:84px;'); maxIn.type = 'number'; maxIn.step = 'any'; maxIn.placeholder = 'Max auto';
      var colSel = mk('select');
      var trendOn = mk('input', 'margin:0 4px 0 8px;cursor:pointer;'); trendOn.type = 'checkbox';
      trendOn.checked = cfg.gaugeTrend !== false && cfg.gaugeTrend !== 0;
      var trendLab = mk('label', 'display:inline-flex;align-items:center;cursor:pointer;');
      trendLab.appendChild(trendOn); trendLab.appendChild(document.createTextNode('Verlaufslinie darunter'));
      // Donut-Art direkt hier umschaltbar
      var dtSel = null;
      if (isDonut) {
        dtSel = mk('select'); dtSel.title = 'Art des Diagramms (Attribut donutType)';
        [['donut', 'Donut'], ['half', 'Halbring'], ['pie', 'Torte'], ['rings', 'Ringe je Serie'], ['radial', 'Ringe 270° mit Beschriftung']].forEach(function (x) {
          var e = document.createElement('option'); e.value = x[0]; e.textContent = x[1]; dtSel.appendChild(e);
        });
        dtSel.value = cfg.donutType || 'donut';
        var axSel = mk('select'); axSel.title = 'Skala außen bei radial (Attribut donutAxis)';
        [['percent', 'Skala: Prozent'], ['value', 'Skala: Werte'], ['off', 'Skala: aus']].forEach(function (x) {
          var e = document.createElement('option'); e.value = x[0]; e.textContent = x[1]; axSel.appendChild(e);
        });
        axSel.value = cfg.donutAxis || 'percent';
        var axUnitIn = mk('input', 'width:70px;'); axUnitIn.placeholder = 'Einheit'; axUnitIn.value = cfg.donutAxisUnit || '';
        axUnitIn.title = 'Einheit der Skala (leer = automatisch, none = ohne)';
        var axShow = function () { var on = dtSel.value === 'radial'; axSel.style.display = on ? '' : 'none'; axUnitIn.style.display = on && axSel.value !== 'off' ? '' : 'none'; };
        dtSel.addEventListener('change', axShow); axSel.addEventListener('change', axShow); axShow();
      }
      var gradColors = [], secStops = [];
      var gradRow = mk('div', 'display:flex;flex-wrap:wrap;align-items:center;gap:4px;');
      var secRow = mk('div', 'display:flex;flex-wrap:wrap;align-items:center;gap:4px;');

      function tgtSeries() {
        var t = tgtSel.value;
        return eSeries.filter(function (x) { return x.dev + ':' + x.reading === t; })[0] || eSeries[0] || {};
      }
      function fillTypes() {      // nur je Serie: übernehmen, eigene Skala oder ausblenden
        typeSel.innerHTML = '';
        [['inherit', 'wie alle Serien'], ['gauge', 'eigene Skala'], ['off', isDonut ? 'nicht im Donut' : 'keine Gauge']]
          .forEach(function (x) { var e = document.createElement('option'); e.value = x[0]; e.textContent = x[1]; typeSel.appendChild(e); });
        typeSel.style.display = tgtSel.value ? '' : 'none';
      }
      function fillColSel() {
        var ap = presetForUnit(tgtSeries().unit), keep = colSel.value;
        colSel.innerHTML = '';
        [['auto', 'Farben automatisch' + (ap ? ' (' + GAUGE_PRESETS[ap].label + ')' : '')]]
          .concat(Object.keys(GAUGE_PRESETS).map(function (k) { return ['preset:' + k, 'Vorlage: ' + GAUGE_PRESETS[k].label]; }))
          .concat([['gradient', 'Farbverlauf'], ['sections', 'Feste Abschnitte']])
          .forEach(function (x) { var e = document.createElement('option'); e.value = x[0]; e.textContent = x[1]; colSel.appendChild(e); });
        if (keep) colSel.value = keep;
      }
      // Eingabefelder aus der gespeicherten Einstellung des gewählten Ziels füllen
      function loadTarget() {
        fillTypes(); fillColSel();
        var t = tgtSel.value, own = t ? ga.per[t] : ga.def;
        var gs = parseGaugeSpec(own !== undefined ? own : ga.def);
        if (t) typeSel.value = own === undefined ? 'inherit' : (gs.on ? 'gauge' : 'off');
        minIn.value = gs.min !== null ? gs.min : ''; maxIn.value = gs.min !== null ? gs.max : '';
        colSel.value = gs.kind === 'preset' ? 'preset:' + gs.preset : gs.kind;
        gradColors = (gs.kind === 'gradient' ? gs.colors : GAUGE_PRESETS.power.colors).map(toHex);
        var ap = presetForUnit(tgtSeries().unit);
        secStops = (gs.kind === 'sections' ? gs.stops : (GAUGE_PRESETS[ap] && GAUGE_PRESETS[ap].stops) || GAUGE_PRESETS.temp.stops)
                   .map(function (x) { return [x[0], toHex(x[1])]; });
        drawGrad(); drawSec(); showParts();
      }
      function drawGrad() {
        gradRow.innerHTML = '';
        gradRow.appendChild(mk('span', 'opacity:.7;margin-right:4px;', 'von min nach max:'));
        gradColors.forEach(function (c, i) {
          var chip = mk('span', chipCss);
          var pk = mk('input', pickCss); pk.type = 'color'; pk.value = c;
          pk.addEventListener('input', function () { gradColors[i] = pk.value; });
          chip.appendChild(pk);
          if (gradColors.length > 2) {
            var x = mk('span', 'cursor:pointer;opacity:.6;padding:0 4px;', '✕'); x.title = 'Entfernen';
            x.onclick = function () { gradColors.splice(i, 1); drawGrad(); };
            chip.appendChild(x);
          }
          gradRow.appendChild(chip);
        });
        var add = mk('button', '', '+ Farbe'); add.type = 'button';
        add.onclick = function () { gradColors.push(gradColors[gradColors.length - 1]); drawGrad(); };
        gradRow.appendChild(add);
      }
      function drawSec() {
        secRow.innerHTML = '';
        secStops.forEach(function (st, i) {
          var chip = mk('span', chipCss);
          chip.appendChild(mk('span', 'opacity:.7;', 'bis'));
          var vi = mk('input', 'width:84px;'); vi.type = 'number'; vi.step = 'any'; vi.value = st[0];
          vi.addEventListener('input', function () { st[0] = vi.value === '' ? '' : Number(vi.value); });
          var pk = mk('input', pickCss); pk.type = 'color'; pk.value = st[1];
          pk.addEventListener('input', function () { st[1] = pk.value; });
          chip.appendChild(vi); chip.appendChild(pk);
          if (secStops.length > 1) {
            var x = mk('span', 'cursor:pointer;opacity:.6;padding:0 4px;', '✕'); x.title = 'Entfernen';
            x.onclick = function () { secStops.splice(i, 1); drawSec(); };
            chip.appendChild(x);
          }
          secRow.appendChild(chip);
        });
        var add = mk('button', '', '+ Abschnitt'); add.type = 'button';
        add.onclick = function () {
          var l = secStops[secStops.length - 1];
          secStops.push([l ? Number(l[0]) + 10 : 0, l ? l[1] : '#43a047']); drawSec();
        };
        secRow.appendChild(add);
      }
      function showParts() {
        var g = !tgtSel.value || typeSel.value === 'gauge';
        gOpts.style.display = g ? 'flex' : 'none';
        gradRow.style.display = g && colSel.value === 'gradient' ? 'flex' : 'none';
        secRow.style.display = g && colSel.value === 'sections' ? 'flex' : 'none';
      }
      // Einstellung aus den Feldern; null bei Fehler
      function specFromInputs() {
        var p = [], mn = minIn.value.trim(), mx = maxIn.value.trim(), cv = colSel.value;
        if (mn !== '' || mx !== '') {
          if (mn === '' || mx === '' || Number(mn) >= Number(mx)) { statusSpan.textContent = 'Min und Max beide angeben, Min < Max'; return null; }
          p.push(Number(mn), Number(mx));
        }
        if (cv.indexOf('preset:') === 0) p.push(cv.substr(7));
        else if (cv === 'gradient') p.push(gradColors.join(','));
        else if (cv === 'sections') {
          var ok = secStops.filter(function (x) { return x[0] !== '' && isFinite(x[0]); })
                           .sort(function (a, b) { return a[0] - b[0]; });
          if (!ok.length) { statusSpan.textContent = 'Mindestens einen Abschnitt angeben'; return null; }
          ok.forEach(function (x) { p.push(x[0] + ':' + x[1]); });
        }
        return p.length ? p.join(' ') : 'on';
      }
      var saveG = mk('button', '', 'Übernehmen'); saveG.type = 'button';
      saveG.onclick = function () {
        var t = tgtSel.value, ty = t ? typeSel.value : 'gauge', sp = null;
        if (ty === 'gauge') { sp = specFromInputs(); if (sp === null) return; }
        // "alle" ersetzt alle Einzeleinträge; ein Einzeleintrag ist eine Ausnahme von "alle"
        if (!t) { ga.def = sp === 'on' ? '' : sp; ga.per = {}; ga.order = []; }     // "on" ist Standard
        else if (ty === 'inherit') { delete ga.per[t]; }
        else { if (!(t in ga.per)) ga.order.push(t); ga.per[t] = ty === 'off' ? 'off' : sp; }
        // hat jede Serie einen eigenen Eintrag, ist die "alle"-Zeile überflüssig
        if (ga.def && eSeries.length && eSeries.every(function (x) { return (x.dev + ':' + x.reading) in ga.per; })) ga.def = '';
        var lines = ga.def ? [ga.def] : [];
        ga.order.forEach(function (k) { if (k in ga.per) lines.push(k + '=' + ga.per[k]); });
        var cmds = [];
        if (lines.length) cmds.push('attr ' + dev + ' ' + scaleAttr + ' ' + lines.join('\n'));
        else if (cfg.gauge) cmds.push('deleteattr ' + dev + ' ' + scaleAttr);
        if (dtSel && dtSel.value !== (cfg.donutType || 'donut')) cmds.push('attr ' + dev + ' donutType ' + dtSel.value);
        if (dtSel && dtSel.value === 'radial') {
          var au = axUnitIn.value.trim().replace(/\s+/g, '');
          if (axSel.value !== (cfg.donutAxis || 'percent')) cmds.push('attr ' + dev + ' donutAxis ' + axSel.value);
          if (au !== (cfg.donutAxisUnit || '')) cmds.push(au ? 'attr ' + dev + ' donutAxisUnit ' + au : 'deleteattr ' + dev + ' donutAxisUnit');
        }
        cmds.push('attr ' + dev + ' ' + trendAttr + ' ' + (trendOn.checked ? 'on' : 'off'));
        run(cmds);
      };
      tgtSel.onchange = loadTarget;
      typeSel.onchange = colSel.onchange = showParts;
      [dtSel, axSel, axUnitIn, tgtSel, typeSel, saveG].forEach(function (e) { if (e) row1.appendChild(e); });
      [minIn, mk('span', 'opacity:.6;', '–'), maxIn, colSel].forEach(function (e) { row2.appendChild(e); });
      row1.appendChild(trendLab);
      gOpts.appendChild(row2); gOpts.appendChild(gradRow); gOpts.appendChild(secRow);
      gBox.appendChild(row1); gBox.appendChild(gOpts);
      wrap.appendChild(gBox);
      loadTarget();
    }

    wrap.appendChild(statusSpan);
    box.appendChild(wrap);
  }

  /* ------------------------------------------------------------------ */
  /* Erstauswahl nach define: Card oder Chart                            */
  /* ------------------------------------------------------------------ */
  function buildChooser(box, cfg) {
    var tc = textColorOf(box);
    var wrap = mk('div', 'padding:8px 2px;');
    wrap.appendChild(mk('div', 'font-size:15px;font-weight:600;margin-bottom:4px;', 'Was soll ' + cfg.dev + ' anzeigen?'));
    wrap.appendChild(mk('div', 'font-size:12px;opacity:.7;margin-bottom:10px;', 'Später änderbar über das Attribut displayMode.'));
    var row = mk('div', 'display:flex;flex-wrap:wrap;gap:10px;');
    var status = mk('div', 'font-size:12px;margin-top:8px;opacity:.8;');
    [['card', 'Card', 'Kleine Live-Karte mit Kurve der letzten Werte und großem Aktualwert. Werte im RAM, wenig Schreibzugriffe.'],
     ['gauge', 'Gauge', 'Rundinstrument je Serie, bei wenig Platz in mehreren Zeilen, optional mit Verlaufslinie. Werte im RAM wie bei Card.'],
     ['donut', 'Donut', 'Anteile der aktuellen Werte als Donut, Halbring oder Torte – oder ein Ring je Serie. Werte im RAM wie bei Card.'],
     ['chart', 'Chart', 'Großes Diagramm mit Verlauf, Stunden, Tagen, Monaten und Jahren. Werte in Monats-Logdateien.']
    ].forEach(function (o) {
      var t = mk('div', 'flex:1 1 200px;box-sizing:border-box;padding:12px 14px;border-radius:10px;cursor:pointer;'
        + 'border:1px solid ' + alpha(tc, 0.25) + ';background:' + alpha(tc, 0.05) + ';');
      t.style.flexBasis = '160px';
      t.appendChild(mk('div', 'font-size:15px;font-weight:600;margin-bottom:4px;', o[1]));
      t.appendChild(mk('div', 'font-size:12px;opacity:.75;line-height:1.4;', o[2]));
      t.onmouseenter = function () { t.style.background = alpha(tc, 0.12); };
      t.onmouseleave = function () { t.style.background = alpha(tc, 0.05); };
      t.onclick = function () {
        if (o[0] === 'chart') { chooseSource(); return; }
        runCmds(['attr ' + cfg.dev + ' displayMode ' + o[0]]);
      };
      row.appendChild(t);
    });
    wrap.appendChild(row);
    wrap.appendChild(status);
    box.appendChild(wrap);

    function runCmds(cmds) {       // nacheinander ausführen, dann neu laden
      status.textContent = 'Speichere …';
      var i = 0;
      (function next() {
        if (i >= cmds.length) { window.location.reload(); return; }
        fhemCmd(cfg.fw, cmds[i++], function (res) {
          if (res === null || (res && res.trim())) { status.textContent = 'Fehler: ' + (res ? res.trim() : 'HTTP'); return; }
          next();
        });
      })();
    }

    // Chart: Daten selbst sammeln oder aus einem vorhandenen FileLog lesen
    function chooseSource() {
      wrap.innerHTML = '';
      status.textContent = '';
      wrap.appendChild(mk('div', 'font-size:15px;font-weight:600;margin-bottom:4px;', 'Woher kommen die Daten für ' + cfg.dev + '?'));
      wrap.appendChild(mk('div', 'font-size:12px;opacity:.7;margin-bottom:10px;', 'Später änderbar über das Attribut fileLog.'));
      var r2 = mk('div', 'display:flex;flex-wrap:wrap;gap:10px;');
      function tile(title, text) {
        var t = mk('div', 'flex:1 1 160px;box-sizing:border-box;padding:12px 14px;border-radius:10px;cursor:pointer;'
          + 'border:1px solid ' + alpha(tc, 0.25) + ';background:' + alpha(tc, 0.05) + ';');
        t.appendChild(mk('div', 'font-size:15px;font-weight:600;margin-bottom:4px;', title));
        t.appendChild(mk('div', 'font-size:12px;opacity:.75;line-height:1.4;', text));
        t.onmouseenter = function () { t.style.background = alpha(tc, 0.12); };
        t.onmouseleave = function () { t.style.background = alpha(tc, 0.05); };
        r2.appendChild(t);
        return t;
      }
      tile('Modul sammelt selbst', 'EventCollector schreibt eigene Monats-Logdateien.').onclick = function () {
        runCmds(['attr ' + cfg.dev + ' displayMode chart']);
      };
      var ft = tile('FileLog lesen', 'Ein vorhandenes FileLog läuft weiter, das Diagramm liest nur dessen Dateien.');
      wrap.appendChild(r2);
      var pick = mk('div', 'display:none;margin-top:10px;align-items:center;gap:8px;flex-wrap:wrap;');
      var sel = mk('select', 'min-width:12em;');
      var logs = cfg.fileLogs || [];
      logs.forEach(function (n) { var e = document.createElement('option'); e.value = n; e.textContent = n; sel.appendChild(e); });
      var go = mk('button', '', 'Übernehmen'); go.type = 'button';
      go.onclick = function () {
        if (!sel.value) return;
        runCmds(['attr ' + cfg.dev + ' displayMode chart', 'attr ' + cfg.dev + ' fileLog ' + sel.value]);
      };
      if (logs.length) { pick.appendChild(mk('span', '', 'FileLog:')); pick.appendChild(sel); pick.appendChild(go); }
      else pick.appendChild(mk('span', 'font-size:12px;opacity:.8;', 'Es ist kein FileLog-Device definiert.'));
      wrap.appendChild(pick);
      ft.onclick = function () { pick.style.display = 'flex'; };
      var back = mk('div', 'margin-top:10px;font-size:12px;opacity:.7;cursor:pointer;text-decoration:underline;', '‹ zurück');
      back.onclick = function () { box.innerHTML = ''; buildChooser(box, cfg); };
      wrap.appendChild(back);
      wrap.appendChild(status);
    }
  }

  /* ------------------------------------------------------------------ */
  /* Init                                                                */
  /* ------------------------------------------------------------------ */
  function createWidget(box) {
    var raw = box.getAttribute('data-ec-cfg');
    if (!raw) return;
    var cfg;
    try { cfg = JSON.parse(raw); } catch (e) { console.error('[EventCollector] Konfiguration ungültig', e); return; }
    protect(box, cfg.dev);
    box.innerHTML = '';
    if (cfg.chooseMode) { buildChooser(box, cfg); return; }
    var parts;
    if (cfg.mode === 'log') parts = FullWidget(box, cfg) || {};
    else {
      var host = mk('div', '');      // eigener Container: Zoom-Neuaufbau ersetzt nur die Card, nicht Editor/Debug darunter
      box.appendChild(host);
      parts = FastWidget(host, cfg) || {};
    }
    if (cfg.debug) { try { buildDebug(box, cfg, parts); } catch (e) { console.error('[EventCollector] debug', e); } }
    if (cfg.isDetail) buildWatchMenu(box, cfg);
  }

  function initAll() {
    var boxes = document.querySelectorAll('div.eventCollectorWidget:not([data-ec-init])');
    Array.prototype.forEach.call(boxes, function (box) {
      box.setAttribute('data-ec-init', '1');
      try { createWidget(box); } catch (e) { console.error('[EventCollector] init failed:', e); }
    });
  }

  // "ResizeObserver loop completed with undelivered notifications" ist eine harmlose Browser-Meldung (Größenänderung im selben Frame,
  // auch von anderen Widgets der Seite). FHEMWEB zeigt sie über window.onerror als Fehler an -> nur genau diese Meldung abfangen.
  function muteResizeObserverNoise() {
    if (window.__ecRoMute) return;
    window.__ecRoMute = true;
    // FHEMWEB zeigt JS-Fehler über window.onerror an (fhemweb.js: FW_okDialog "… line 0: …"). Den Handler umhüllen,
    // auch wenn er erst nach diesem Skript gesetzt wird – zusätzlich zum Abfangen per Listener unten.
    var RO = /ResizeObserver loop (completed with undelivered notifications|limit exceeded)/;
    function wrapH(f) {
      if (typeof f !== 'function' || f.__ecWrapped) return f;
      var w = function (msg) { if (RO.test(String(msg && msg.message || msg || ''))) return true; return f.apply(this, arguments); };
      w.__ecWrapped = true;
      return w;
    }
    try {
      var d = Object.getOwnPropertyDescriptor(window, 'onerror') || Object.getOwnPropertyDescriptor(Object.getPrototypeOf(window), 'onerror');
      if (d && d.set && d.get && d.configurable) {
        Object.defineProperty(window, 'onerror', { configurable: true, enumerable: d.enumerable,
          get: function () { return d.get.call(window); },
          set: function (f) { d.set.call(window, wrapH(f)); } });
        window.onerror = window.onerror;      // bereits gesetzten Handler umhüllen
      } else window.onerror = wrapH(window.onerror);
    } catch (e) { /* ignore */ }
    window.addEventListener('error', function (e) {
      if (e && /^ResizeObserver loop (completed with undelivered notifications|limit exceeded)/.test(String(e.message || ''))) {
        e.stopImmediatePropagation();
        e.preventDefault();
      }
    }, true);
  }

  // Tooltip schließen, wenn außerhalb des Diagramms getippt/geklickt wird (ECharts lässt ihn auf Touch-Geräten sonst stehen).
  // Auf Touch zusätzlich nach ein paar Sekunden von selbst ausblenden.
  function hideTip(c) {
    try { c.dispatchAction({ type: 'hideTip' }); c.dispatchAction({ type: 'updateAxisPointer', currTrigger: 'leave' }); } catch (e) { /* ignore */ }
  }
  function closeTipsOutside() {
    if (window.__ecTipClose) return;
    window.__ecTipClose = true;
    var timer = null;
    document.addEventListener(window.PointerEvent ? 'pointerdown' : 'touchstart', function (e) {
      var t = e.target, touch = !e.pointerType || e.pointerType === 'touch';
      INSTANCES.forEach(function (i) {
        [i.chart].concat(i.extra || []).forEach(function (c) {
          if (!c || (c.isDisposed && c.isDisposed())) return;
          var dom = c.getDom();
          if (dom && !dom.contains(t)) { hideTip(c); return; }
          if (touch && dom) {
            clearTimeout(timer);
            timer = setTimeout(function () { if (!c.isDisposed || !c.isDisposed()) hideTip(c); }, 6000);
          }
        });
      });
    }, { capture: true, passive: true });
  }

  function start() {
    muteResizeObserverNoise();
    closeTipsOutside();
    initAll();
    if (window.MutationObserver) {
      var pending = null;
      new MutationObserver(function () {
        if (pending) return;
        pending = setTimeout(function () { pending = null; initAll(); }, 60);
      }).observe(document.documentElement, { childList: true, subtree: true });
    }
    if (!window.ResizeObserver) {          // sonst übernimmt das der ResizeObserver je Widget (kein doppeltes resize)
      window.addEventListener('resize', function () {
        INSTANCES = INSTANCES.filter(function (i) { return attached(i.box); });
        INSTANCES.forEach(function (i) { if (i.chart) i.chart.resize(); });
      });
    }
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) return;
      INSTANCES.forEach(function (i) {
        if (i.stale && i.refresh && attached(i.box)) { i.stale = false; try { i.refresh(); } catch (e) { console.error('[EventCollector]', e); } }
      });
    });
  }

  window.eventCollector = { version: VERSION, init: initAll };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
