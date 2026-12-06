/*****************************************************************************
 *
 *  fhem_eventcollector.js
 *
 *  $Id: fhem_eventcollector.js 0439 2026-12-05 00:00:00Z schwatter $
 *
 *  Frontend for 73_EventCollector.pm (FHEMWEB):
 *   card  : Mini-Card (Live-Sparkline, pulsierender Punkt, Tooltip)
 *   gauge : Rundinstrument je Serie (bricht bei Platzmangel um), optional Verlaufslinie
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

  var VERSION = '4.39';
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
    ['last', 'Letzter Wert'], ['sum', 'Summe'], ['delta', 'Zähler → Verbrauch']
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
    var cnt = {}, rcnt = {}, used = {}, names = {};
    mode = mode || 'reading';
    series.forEach(function (s) {
      cnt[s.dev] = (cnt[s.dev] || 0) + 1;
      rcnt[s.reading] = (rcnt[s.reading] || 0) + 1;
    });
    series.forEach(function (s) {
      var own = s.label, dev = s.dev, n;
      if (own) n = own;
      else if (mode === 'device') n = dev;
      else if (mode === 'full') n = dev + ' · ' + s.reading;
      else n = rcnt[s.reading] > 1 ? dev + ' · ' + s.reading : s.reading;   // reading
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

  function tooltipBase() {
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

  function posNegVisualMap(str, seriesIdx) {
    var pc = (str || '').split(/[\s,]+/).filter(Boolean);
    if (pc.length < 2 || !seriesIdx.length) return null;
    return { show: false, type: 'piecewise', dimension: 1, seriesIndex: seriesIdx,
             pieces: pnPieces(pc[0], pc[1]) };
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

  // visualMaps für Serien mit Negativ-Farbe; globales positiveNegativeColors gilt für Serie 0
  function colorVisualMaps(series, posNegStr) {
    var vms = [];
    series.forEach(function (s, i) {
      if (s.neg) vms.push({ show: false, type: 'piecewise', dimension: 1, seriesIndex: i,
                           pieces: pnPieces(s.color, s.neg) });
    });
    if (series.length && !series[0].neg) {
      var g = posNegVisualMap(posNegStr, [0]);
      if (g) vms.push(g);
    }
    return vms;
  }

  // Plus/Minus-Stufen mit endlichen Grenzen (offene Grenzen gte/lt -> ECharts-5-Fehler 'coord')
  var PN_BIG = 1e15;
  function pnPieces(pos, neg) {
    return [{ min: 0, max: PN_BIG, color: pos }, { min: -PN_BIG, max: 0, maxOpen: true, color: neg }];
  }

  // Nulllinie als eigene Serie (markLine auf Zeitachse wirft in ECharts 5 'coord'-Fehler)
  function zeroSeries(key, yi, x0, x1, tc) {
    return { id: 'zero_' + key, type: 'line', yAxisIndex: yi || 0, data: [[x0, 0], [x1, 0]],
             symbol: 'none', silent: true, tooltip: { show: false }, animation: false, z: 2,
             lineStyle: { type: 'dotted', width: 1, color: alpha(tc, 0.6) } };
  }

  function track(inst) {
    INSTANCES.push(inst);
    if (window.ResizeObserver && inst.el) {
      try { new window.ResizeObserver(function () { if (inst.chart) { inst.chart.resize(); if (inst.onResize) inst.onResize(); } }).observe(inst.el); } catch (e) { /* ignore */ }
    }
  }

  /* ------------------------------------------------------------------ */
  /* fast-Modus: Mini-Card                                               */
  /* ------------------------------------------------------------------ */
  function FastWidget(box, cfg) {
    var dev = cfg.dev;
    var cs = styleOf(cfg.cardStyle);
    var pal = PALETTES[cs.pal];
    var maxLen = cfg.maxLen || 60;
    var hidden = hiddenSet(cfg.hideSeries);
    var series = (cfg.series || []).filter(function (s) { return !hidden[s.key] && !hidden[s.dev]; });
    var gaugeMode = cfg.display === 'gauge';
    // gauge: ohne gaugeScale automatisch ("on"), "off" blendet eine Serie aus
    var gattr = parseGaugeAttr(gaugeMode ? cfg.gauge : ''), gspecs = {};
    series.forEach(function (s) { gspecs[s.key] = parseGaugeSpec(gaugeSpecFor(gattr, s) || 'on'); });
    var gSeries = gaugeMode ? series.filter(function (s) { return gspecs[s.key].on; }) : [];
    var side = cfg.cardLayout === 'side' && !gaugeMode;
    var names = buildNames(series, cfg.seriesLabel);
    // Zusatzwerte: eigene Beschriftung, sonst nach seriesLabel (reading = Reading, device = Gerät, full = Gerät · Reading)
    var info = (cfg.info || []).map(function (x) {
      var m = cfg.seriesLabel, lab = x.label;
      if (!lab) lab = m === 'full' ? x.dev + ' · ' + x.reading : m === 'device' ? x.dev : x.reading;
      return { label: lab || x.reading || '', unit: x.unit || '', value: x.value };
    });
    var buf = {}, muted = {};
    applyColors(series, pal, cfg.seriesColors);
    series.forEach(function (s) { buf[s.key] = ((cfg.buffer || {})[s.key] || []).slice(-maxLen); });

    var card = mk('div', 'position:relative;box-sizing:border-box;padding:10px 12px ' + (side ? '10px' : '0') + ' 12px;border-radius:12px;overflow:hidden;'
      + 'background:' + (cs.bg !== undefined ? cs.bg : (cfg.cardBg ? CARD_BG : 'transparent')) + ';'   // Kachel nur mit cardBackground on
      + (cs.fg ? 'color:' + cs.fg + ';' : '')
      + (cs.border ? 'border:1px solid rgba(127,127,127,0.25);' : ''));
    box.appendChild(card);

    // Titelzeile (Icon + Titel): immer im side-Layout, sonst nur wenn gesetzt
    if (side || cfg.cardTitle || cfg.iconHtml) {
      var tRow = mk('div', 'display:flex;align-items:center;gap:10px;font-size:14px;font-weight:600;margin-bottom:' + (side ? '10px' : '4px') + ';');
      if (cfg.iconHtml) {
        var ic = mk('span', 'display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;flex-shrink:0;');
        ic.innerHTML = cfg.iconHtml;
        Array.prototype.forEach.call(ic.querySelectorAll('svg,img'), function (e) { e.style.width = '28px'; e.style.height = '28px'; });
        tRow.appendChild(ic);
      }
      tRow.appendChild(mk('span', 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;', cfg.cardTitle || (series[0] ? series[0].dev : dev)));
      card.appendChild(tRow);
    }

    var chartEl, title, big, unitEl, trendEl, extEl, right, list, gaugeRow, gaugeEls = [], gauges = [];
    if (gaugeMode) {
      // Gauges nebeneinander, darunter Zusatzwerte und optional die Verlaufslinie
      var gh = Math.max(80, Math.min(400, cfg.height || 150));
      gaugeRow = mk('div', 'display:flex;flex-wrap:wrap;justify-content:center;gap:6px;');   // zu wenig Platz: nächste Zeile
      if (!gSeries.length) gaugeRow.appendChild(mk('div', 'font-size:12px;opacity:.7;padding:8px 0;',
        series.length ? 'Alle Serien in gaugeScale auf off' : 'Keine Serien – Attribut watchList setzen'));
      gSeries.forEach(function (s) {
        var g = mk('div', 'flex:1 1 ' + GAUGE_MINW + 'px;min-width:' + GAUGE_MINW + 'px;height:' + gh + 'px;cursor:pointer;');
        g.title = 'Klicken zum Ein-/Ausblenden im Verlauf';
        g.onclick = function () { muted[s.key] = !muted[s.key]; render(); };
        gaugeEls.push(g); gaugeRow.appendChild(g);
      });
      extEl = mk('div', 'font-size:11px;opacity:.65;margin-top:2px;');
      card.appendChild(gaugeRow); card.appendChild(extEl);
      if (cfg.gaugeTrend) {
        chartEl = mk('div', 'height:50px;margin:2px -12px 0 -12px;');
        card.appendChild(chartEl);
      } else {
        chartEl = mk('div', 'display:none;');
        card.style.paddingBottom = '8px';
      }
    } else if (side) {
      var body = mk('div', 'display:flex;align-items:center;gap:16px;');
      list = mk('div', 'display:grid;grid-template-columns:auto auto;column-gap:18px;row-gap:5px;font-size:12px;flex:0 0 auto;align-content:center;');
      chartEl = mk('div', 'flex:1 1 auto;min-width:0;height:' + (cfg.height || 110) + 'px;');
      body.appendChild(list); body.appendChild(chartEl);
      card.appendChild(body);
    } else {
      var head = mk('div', 'display:flex;align-items:flex-start;justify-content:space-between;gap:10px;');
      var left = mk('div', 'min-width:0;flex:1 1 auto;');
      title = mk('div', 'font-size:12px;opacity:.75;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;');
      // Feste Höhen/Zeilenhöhen: Skins (span-Regeln, Ersatzschrift für ▲▼) dürfen die Zeile nicht verschieben
      var valRow = mk('div', 'display:flex;align-items:baseline;gap:5px;margin-top:2px;height:32px;overflow:visible;');
      big = mk('span', 'font-size:28px;font-weight:600;line-height:32px;font-variant-numeric:tabular-nums;white-space:nowrap;');
      unitEl = mk('span', 'font-size:14px;line-height:16px;opacity:.7;white-space:nowrap;');
      trendEl = mk('span', 'display:inline-block;width:1.2em;font-size:12px;line-height:12px;opacity:.7;margin-left:4px;text-align:center;');
      extEl = mk('div', 'font-size:11px;opacity:.65;margin-top:2px;');
      right = mk('div', 'display:flex;flex-direction:column;align-items:flex-end;gap:3px;font-size:11px;flex:0 1 auto;min-width:0;');
      valRow.appendChild(big); valRow.appendChild(unitEl); valRow.appendChild(trendEl);
      left.appendChild(title); left.appendChild(valRow); left.appendChild(extEl);
      head.appendChild(left); head.appendChild(right);
      chartEl = mk('div', 'height:' + (cfg.height || 110) + 'px;margin:4px -12px 0 -12px;');
      card.appendChild(head); card.appendChild(chartEl);
    }

    var inst = { el: chartEl, chart: null, box: box };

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
        var lab = mk('span', 'display:flex;align-items:center;gap:6px;opacity:' + (muted[s.key] ? '.35' : '.8') + ';white-space:nowrap;cursor:pointer;');
        if (series.length > 1) lab.appendChild(mk('span', 'width:8px;height:8px;border-radius:50%;flex-shrink:0;background:' + s.color));
        lab.appendChild(mk('span', '', seriesLabel(s)));
        var l = lastOf(s.key);
        var val = mk('b', 'white-space:nowrap;cursor:pointer;' + (muted[s.key] ? 'opacity:.35;' : ''), l ? withUnit(l[1], s.unit) : '–');
        lab.title = val.title = 'Klicken zum Ein-/Ausblenden';
        lab.onclick = val.onclick = function () { muted[s.key] = !muted[s.key]; render(); };
        list.appendChild(lab); list.appendChild(val);
      });
      info.forEach(function (x) {
        list.appendChild(mk('span', 'opacity:.8;white-space:nowrap;', x.label));
        list.appendChild(mk('b', 'white-space:nowrap;', infoText(x)));
      });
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
        var R = Math.max(40, Math.min(w * 0.46, h * 0.5)), aw = Math.max(6, Math.round(R * 0.14));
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
          axisLabel: { show: R >= 55, distance: aw + 3, color: alpha(tc, 0.55), fontSize: 9, formatter: function (x) { return fmtNum(x); } },
          title: { show: true, offsetCenter: [0, Math.round(R * 0.62)], color: alpha(tc, 0.8), fontSize: 11, overflow: 'truncate', width: R * 1.1 },
          detail: { offsetCenter: [0, 0], valueAnimation: true,
                    formatter: function (x) { return '{v|' + fmtNum(x) + '}' + (s.unit ? '{u| ' + s.unit + '}' : ''); },
                    rich: { v: { fontSize: Math.max(14, Math.min(34, Math.round(R * 0.4))), fontWeight: 600, color: tc },
                            u: { fontSize: Math.max(10, Math.round(R * 0.16)), color: alpha(tc, 0.7) } } },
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

    function updateHead() {
      if (gaugeMode) {
        updateGauges();
        extEl.innerHTML = '';
        if (cfg.showExtremes && series.length === 1 && buf[series[0].key].length) {
          var a0 = buf[series[0].key], mn0 = Infinity, mx0 = -Infinity;
          a0.forEach(function (x) { if (x[1] < mn0) mn0 = x[1]; if (x[1] > mx0) mx0 = x[1]; });
          extEl.appendChild(mk('div', 'text-align:center;', '↓ ' + withUnit(mn0, series[0].unit) + '   ↑ ' + withUnit(mx0, series[0].unit)));
        }
        info.forEach(function (x) {
          var r = mk('div', 'text-align:center;');
          r.appendChild(mk('span', '', x.label + ': '));
          r.appendChild(mk('b', '', infoText(x)));
          extEl.appendChild(r);
        });
        return;
      }
      if (side) { updateSide(); return; }
      var p = series[0];
      if (!p) { title.textContent = 'Keine Serien – Attribut watchList setzen'; big.textContent = '–'; return; }
      title.textContent = names[p.key];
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
        extEl.appendChild(mk('div', '', '↓ ' + withUnit(mn, p.unit) + '   ↑ ' + withUnit(mx, p.unit)));
      }
      info.forEach(function (x) {
        var r = mk('div', '');
        r.appendChild(mk('span', '', x.label + ': '));
        r.appendChild(mk('b', '', infoText(x)));
        extEl.appendChild(r);
      });
      right.innerHTML = '';
      if (series.length < 2) return;
      series.forEach(function (s) {
        var row = mk('div', 'display:flex;align-items:center;gap:5px;cursor:pointer;white-space:nowrap;max-width:100%;' + (muted[s.key] ? 'opacity:.35;' : ''));
        row.title = 'Klicken zum Ein-/Ausblenden';
        row.appendChild(mk('span', 'width:8px;height:8px;border-radius:50%;flex-shrink:0;background:' + s.color));
        row.appendChild(mk('span', 'opacity:.75;overflow:hidden;text-overflow:ellipsis;', names[s.key]));
        var lv = lastOf(s.key);
        row.appendChild(mk('b', '', lv ? withUnit(lv[1], s.unit) : '–'));
        row.onclick = function () { muted[s.key] = !muted[s.key]; render(); };
        right.appendChild(row);
      });
    }

    function render() {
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
        grid: { left: side ? 4 : 0, right: 14, top: gaugeMode ? 8 : 14, bottom: side ? 4 : 0 },   // Platz für den Puls
        xAxis: { type: 'time', show: false, min: winStart, max: now },
        yAxis: (units.length ? units : ['']).map(function () {
          return { type: 'value', show: false, scale: true,
                   min: function (v) { return v.min - (v.max - v.min || 1) * 0.15; },
                   max: function (v) { return v.max + (v.max - v.min || 1) * 0.12; } };
        }),
        tooltip: tooltipBase(),
        series: []
      };
      opt.tooltip.formatter = function (ps) {
        ps = (ps || []).filter(function (p) { return String(p.seriesId).indexOf('ser_') === 0; });
        if (!ps.length) return '';
        var ts = ps[0].value[0];
        var h = '<div style="opacity:.75;margin-bottom:3px">' + (sameDay(new Date(ts), new Date()) ? '' : fmtDate(ts) + ' ') + fmtTime(ts, true) + '</div>';
        ps.forEach(function (p) {
          var s = series[p.seriesIndex];
          h += '<div>' + p.marker + esc(names[s.key]) + ': <b>' + esc(withUnit(p.value[1], s.unit)) + '</b></div>';
        });
        return h;
      };
      var nb = Math.max(8, Math.round((chartEl.clientWidth || 300) / (cs.bar ? 9 * series.length : 12)));
      series.forEach(function (s, i) {
        var data = muted[s.key] ? [] : resample(buf[s.key] || [], winStart, now, nb);
        if (cs.bar && data.length > 2) {   // Balken: nur die Zeitabschnitte, keine halben Randbalken; letzter = aktueller Wert
          data = data.slice(1, -1);
          data[data.length - 1] = [data[data.length - 1][0], data.length ? lastOf(s.key)[1] : 0];
        }
        var line = {
          id: 'ser_' + s.key, name: names[s.key], type: cs.bar ? 'bar' : 'line', barMaxWidth: 10, barGap: '20%',
          yAxisIndex: axisOf[s.key], data: data, smooth: 0.35, smoothMonotone: 'x', showSymbol: false, symbol: 'circle', symbolSize: 6,
          lineStyle: { width: i === 0 ? (cs.width || 2.5) : 1.6, color: s.color }, itemStyle: { color: s.color }, z: 10 - i
        };
        if (s.neg) {   // Plus/Minus-Farben: Farbe kommt aus visualMap, Nulllinie gepunktet
          delete line.lineStyle.color; delete line.itemStyle.color;
          if (!cs.bar && cs.area) line.areaStyle = { opacity: 0.25 };
        } else if (!cs.bar && cs.area) {
          line.areaStyle = { color: gradient(s.color, i === 0 ? cs.area[0] : cs.area[1]) };
        }
        if (cs.bar) { line.itemStyle.borderRadius = [2, 2, 0, 0]; line.itemStyle.opacity = i === 0 ? 0.9 : 0.75; }
        if (cs.glow) { line.lineStyle.shadowBlur = cs.glow; line.lineStyle.shadowColor = s.color; }
        opt.series.push(line);
      });
      series.forEach(function (s, i) {      // pulsierender Punkt je Serie
        var l = lastOf(s.key);
        var pc = (s.neg && l && l[1] < 0) ? s.neg : s.color;
        opt.series.push({
          id: 'pulse_' + s.key, type: 'effectScatter', yAxisIndex: axisOf[s.key],
          data: (l && !muted[s.key]) ? [[Math.max(now, l[0]), l[1]]] : [],
          symbolSize: i === 0 ? 7 : 5, rippleEffect: { scale: 3, brushType: 'stroke', period: 3 },
          itemStyle: { color: pc }, silent: true, tooltip: { show: false }, z: 20
        });
      });
      series.forEach(function (s) {
        if (s.neg && !muted[s.key]) opt.series.push(zeroSeries(s.key, axisOf[s.key], winStart, now, tc));
      });
      opt.visualMap = colorVisualMaps(series, cfg.posNeg);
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
      if (err) { chartEl.innerHTML = '<div style="font-size:11px;opacity:.6;padding:8px 12px">ECharts konnte nicht geladen werden</div>'; return; }
      gaugeEls.forEach(function (el) { gauges.push(window.echarts.init(el, null, { renderer: 'canvas' })); });
      if (gaugeEls.length) {
        var gResize = function () { gauges.forEach(function (c) { c.resize(); }); updateGauges(); };
        try { new window.ResizeObserver(throttle(gResize, 150)).observe(gaugeRow); } catch (e) { window.addEventListener('resize', gResize); }
      }
      if (!gaugeMode || cfg.gaugeTrend) {
        inst.chart = window.echarts.init(chartEl, null, { renderer: 'canvas' });
        track(inst);
      }
      render();
    });

    var iv = setInterval(function () {      // Kante "jetzt" mitwandern lassen
      if (!attached(box)) {
        clearInterval(iv); if (inst.chart) inst.chart.dispose(); inst.chart = null;
        gauges.forEach(function (c) { c.dispose(); }); gauges = [];
        return;
      }
      render();
    }, 30000);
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
    var anchor = new Date(); anchor.setHours(12, 0, 0, 0);
    var data = null, reqId = 0, refetchTimer = null, legendSel = {}, freshLoad = true;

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
    var chartEl = mk('div', 'width:100%;height:' + (cfg.height || 280) + 'px;');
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
    }

    function load(silent) {
      updateBar();
      var my = ++reqId;
      if (!silent) setStatus('lädt …');
      fhemCmd(cfg.fw, 'get ' + dev + ' chartData ' + period + ' ' + ymd(anchor) + (period === 'raw' ? ' ' + hours : ''), function (txt, code) {
        if (my !== reqId) return;
        if (txt === null) { setStatus('Fehler beim Laden (HTTP ' + code + ')'); return; }
        var res;
        try { res = JSON.parse(txt); } catch (e) { setStatus('Ungültige Antwort: ' + String(txt).slice(0, 100)); return; }
        if (res.error) { setStatus('Fehler: ' + res.error); return; }
        data = res;
        setStatus('');
        render();
      });
    }

    // chartType: auto (delta/sum = Balken, sonst Linie) | line | bar | stacked  (nur Stunden/Tage/Monate/Jahre)
    var chartType = cfg.chartType || 'auto';
    function isBarSeries(s, per) {
      if (per === 'raw') return false;
      if (chartType === 'bar' || chartType === 'stacked') return true;
      if (chartType === 'line') return false;
      return s.agg === 'delta' || s.agg === 'sum';
    }

    function render() {
      updateBar();
      updateHeader();
      var chart = inst.chart;
      if (!chart || !data) return;

      var tc = textColorOf(panel), gridC = alpha(tc, 0.12);
      var per = data.period;
      var lineMode = cfg.lineMode || 'step';
      var gl = cfg.gridLines || 'y';
      var srs = (data.series || []).filter(function (s) { return meta[s.key] && !hidden[s.key] && !hidden[s.dev]; });

      // Y-Achsen nach Einheit: 1. links, weitere rechts nebeneinander (max. 4 sichtbar, danach eigene unsichtbare Skala)
      var MAX_AX = 4, AX_GAP = 50;
      var units = [], axisOf = {}, barAxis = {}, axisCol = {};
      srs.forEach(function (s) {
        var u = s.unit || '', i = units.indexOf(u);
        if (i < 0) { units.push(u); i = units.length - 1; }
        axisOf[s.key] = i;
        if (!axisCol[i]) axisCol[i] = meta[s.key].color;
        if (isBarSeries(s, per)) barAxis[i] = true;
      });
      if (!units.length) units.push('');
      var multiAx = units.length > 2;          // ab 3 Achsen: Skalen in Serienfarbe, damit die Zuordnung klar ist
      var yAxis = units.map(function (u, i) {
        var vis = i < MAX_AX, col = multiAx ? (axisCol[i] || tc) : tc;
        return {
          type: 'value', name: vis ? u : '', show: vis, position: i ? 'right' : 'left',
          offset: i > 1 ? (i - 1) * AX_GAP : 0, scale: !barAxis[i],
          nameTextStyle: { color: col, fontSize: 10, align: i ? 'right' : 'left' },
          axisLine: { show: multiAx && i > 0, lineStyle: { color: alpha(col, 0.5) } }, axisTick: { show: false },
          axisLabel: { color: col, fontSize: 10, formatter: function (v) { return fmtNum(v); } },
          splitLine: { show: i === 0 && (gl === 'y' || gl === 'both'), lineStyle: { color: gridC, type: 'dashed' } }
        };
      });

      var out = [], legendNames = [], mainIdx = [], hasData = false;
      var center = function (ts) { return ts + (slotEnd(ts, per) - ts) / 2; };
      var lw = st.width || 2;
      function deco(ser, c, top) {      // Stil auf Linie anwenden: Fläche + Leuchten
        if (st.area && top) ser.areaStyle = { color: gradient(c, top) };
        if (st.glow) { ser.lineStyle.shadowBlur = st.glow; ser.lineStyle.shadowColor = c; }
        return ser;
      }

      srs.forEach(function (s) {
        var m = meta[s.key], c = m.color, name = names[s.key], yi = axisOf[s.key];
        legendNames.push(name);
        s.data.forEach(function (d) { if (d[1] !== null && d[1] !== undefined) hasData = true; });
        mainIdx.push(out.length);

        if (per === 'raw') {
          var ser = {
            id: 'ser_' + s.key, name: name, type: 'line', yAxisIndex: yi, data: s.data,
            showSymbol: false, symbolSize: 5, sampling: 'lttb', connectNulls: false,
            step: lineMode === 'step' ? 'end' : false, smooth: lineMode === 'smooth' ? 0.25 : false, smoothMonotone: 'x',
            lineStyle: { width: lw, color: c }, itemStyle: { color: c }, z: 5
          };
          out.push(deco(ser, c, st.area ? st.area[0] * 0.7 : 0));
          return;
        }

        var pts = s.data.map(function (d) { return { value: [center(d[0]), d[1]], ts: d[0], min: d[2], max: d[3] }; });
        if (isBarSeries(s, per)) {
          var stacked = chartType === 'stacked';
          out.push({ id: 'ser_' + s.key, name: name, type: 'bar', yAxisIndex: yi, data: pts, barMaxWidth: 28, barGap: '15%',
                     stack: stacked ? 'stk_' + yi : undefined,
                     itemStyle: { color: st.area ? new window.echarts.graphic.LinearGradient(0, 0, 0, 1,
                                    [{ offset: 0, color: c }, { offset: 1, color: alpha(c, 0.55) }]) : c,
                                  borderRadius: stacked ? 0 : [3, 3, 0, 0],
                                  shadowBlur: st.glow || 0, shadowColor: st.glow ? c : 'transparent' }, z: 5 });
          return;
        }
        var hasBand = s.agg === 'mean' && cfg.showBand;
        out.push(deco({ id: 'ser_' + s.key, name: name, type: 'line', yAxisIndex: yi, data: pts, connectNulls: false,
                   smooth: lineMode === 'smooth' ? 0.25 : false, smoothMonotone: 'x',
                   showSymbol: pts.length <= 62, symbolSize: 5, lineStyle: { width: lw, color: c }, itemStyle: { color: c }, z: 5 },
                   c, hasBand ? 0 : (st.area ? st.area[1] : 0)));
        if (s.agg === 'mean' && cfg.showBand) {   // Min/Max-Band um den Mittelwert
          out.push({ id: 'band_lo_' + s.key, name: name, type: 'line', yAxisIndex: yi, stack: 'band_' + s.key,
                     data: s.data.map(function (d) { return [center(d[0]), d[2] === undefined ? null : d[2]]; }),
                     lineStyle: { opacity: 0 }, symbol: 'none', silent: true, z: 1 });
          out.push({ id: 'band_hi_' + s.key, name: name, type: 'line', yAxisIndex: yi, stack: 'band_' + s.key,
                     data: s.data.map(function (d) { return [center(d[0]), (d[2] === null || d[3] === null || d[2] === undefined) ? null : d[3] - d[2]]; }),
                     lineStyle: { opacity: 0 }, symbol: 'none', silent: true, areaStyle: { color: alpha(c, 0.14) }, z: 1 });
        }
      });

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
          var v = p.data && p.data.value ? p.data.value[1] : (Array.isArray(p.value) ? p.value[1] : p.value);
          var extra = '';
          if (per !== 'raw' && m.agg === 'mean' && p.data && p.data.min !== null && p.data.min !== undefined) {
            extra = ' <span style="opacity:.65">(' + esc(fmtNum(p.data.min)) + ' – ' + esc(fmtNum(p.data.max)) + ')</span>';
          }
          var pre = per === 'raw' ? '' : ({ mean: 'Ø ', min: 'min ', max: 'max ', delta: 'Δ ', sum: 'Σ ' }[m.agg] || '');
          h += '<div>' + p.marker + esc(names[k]) + ': <b>' + pre + esc(withUnit(v, m.unit)) + '</b>' + extra + '</div>';
        });
        return h;
      };
      var vms = [], zeros = [];
      srs.forEach(function (s, j) {
        var m = meta[s.key];
        if (m.neg) {
          vms.push({ show: false, type: 'piecewise', dimension: 1, seriesIndex: mainIdx[j],
                     pieces: pnPieces(m.color, m.neg) });
          var o = out[mainIdx[j]];
          zeros.push(zeroSeries(s.key, o.yAxisIndex, xMin, xMax, tc));
          if (o.lineStyle) delete o.lineStyle.color;
          if (o.itemStyle) delete o.itemStyle.color;
          if (o.areaStyle) o.areaStyle = { opacity: 0.2 };
        }
      });
      if (!vms.length) { var vm = posNegVisualMap(cfg.posNeg, mainIdx); if (vm) vms.push(vm); }
      opt.visualMap = vms;
      zeros.forEach(function (z) { out.push(z); });

      if (freshLoad) zoomed = false;          // neuer Zeitraum: Zoom ist weg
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
        renderSoon();
      } else {
        updateHeader();
        if (!refetchTimer) refetchTimer = setTimeout(function () { refetchTimer = null; load(true); }, 60000);
      }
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
      track(inst);
      load();
    });

    var iv = setInterval(function () {       // "jetzt"-Kante / 24h-Fenster nachziehen
      if (!attached(box)) { clearInterval(iv); if (inst.chart) inst.chart.dispose(); inst.chart = null; return; }
      if (data && data.period === 'raw' && isCurrent()) {
        (data.series || []).forEach(function (s) {
          if (s.ext && s.data.length) s.data[s.data.length - 1][0] = Date.now();
        });
        render();
      }
    }, 60000);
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
    var pfx = cfg.display === 'gauge' ? 'gauge' : 'card';      // cardReadings bzw. gaugeReadings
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
      section(pfx === 'gauge' ? 'Zusätzliche Werte unter der Gauge' : 'Zusätzliche Werte in der Karte (ohne Diagramm)');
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

    /* ---- Gauge-Skala (nur gauge), für alle oder je Serie ---- */
    if (cfg.display === 'gauge') {
      section('Gauge-Skala');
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
      var gradColors = [], secStops = [];
      var gradRow = mk('div', 'display:flex;flex-wrap:wrap;align-items:center;gap:4px;');
      var secRow = mk('div', 'display:flex;flex-wrap:wrap;align-items:center;gap:4px;');

      function tgtSeries() {
        var t = tgtSel.value;
        return eSeries.filter(function (x) { return x.dev + ':' + x.reading === t; })[0] || eSeries[0] || {};
      }
      function fillTypes() {      // nur je Serie: übernehmen, eigene Skala oder ausblenden
        typeSel.innerHTML = '';
        [['inherit', 'wie alle Serien'], ['gauge', 'eigene Skala'], ['off', 'keine Gauge']]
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
        if (lines.length) cmds.push('attr ' + dev + ' gaugeScale ' + lines.join('\n'));
        else if (cfg.gauge) cmds.push('deleteattr ' + dev + ' gaugeScale');
        cmds.push('attr ' + dev + ' gaugeTrend ' + (trendOn.checked ? 'on' : 'off'));
        run(cmds);
      };
      tgtSel.onchange = loadTarget;
      typeSel.onchange = colSel.onchange = showParts;
      [tgtSel, typeSel, saveG].forEach(function (e) { row1.appendChild(e); });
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
    if (cfg.mode === 'log') FullWidget(box, cfg); else FastWidget(box, cfg);
    if (cfg.isDetail) buildWatchMenu(box, cfg);
    if (cfg.debug) {
      box.appendChild(mk('div', 'font:10px monospace;color:#0a0;text-align:center;margin-top:4px;',
        'EventCollector ' + VERSION + ' | Anzeige: ' + cfg.display + ' | Serien: ' + (cfg.series || []).length));
    }
  }

  function initAll() {
    var boxes = document.querySelectorAll('div.eventCollectorWidget:not([data-ec-init])');
    Array.prototype.forEach.call(boxes, function (box) {
      box.setAttribute('data-ec-init', '1');
      try { createWidget(box); } catch (e) { console.error('[EventCollector] init failed:', e); }
    });
  }

  function start() {
    initAll();
    if (window.MutationObserver) {
      var pending = null;
      new MutationObserver(function () {
        if (pending) return;
        pending = setTimeout(function () { pending = null; initAll(); }, 60);
      }).observe(document.documentElement, { childList: true, subtree: true });
    }
    window.addEventListener('resize', function () {
      INSTANCES = INSTANCES.filter(function (i) { return attached(i.box); });
      INSTANCES.forEach(function (i) { if (i.chart) i.chart.resize(); });
    });
  }

  window.eventCollector = { version: VERSION, init: initAll };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
