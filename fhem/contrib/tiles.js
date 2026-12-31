"use strict";
/* ==========================================================================
   FHEMWEB style "tiles" \u2013 responsives Kachel-Design mit Editor pro Kachel
   Dateien:   www/pgm2/tiles.js  +  www/pgm2/tilesstyle.css
              www/pgm2/tiles_wakeword.js (nur fuer "Wakeword im Browser")
   Aktivieren: attr WEB stylesheetPrefix tiles
   Die Einstellungen liegen in der Datei <FHEM>/.tiles/<FHEMWEB-Name>.json
   (kein rotes "?" beim Speichern). Altbestand im Attribut styleData
   (Schl\u00fcssel "tiles") wird beim ersten Speichern \u00fcbernommen.
   ========================================================================== */
if(typeof FW_version == "object")
  FW_version["tiles.js"] = "$Id: tiles.js 4.9.4 2026-12-31 $";

// Kein Springen beim Laden (immer an, ohne Einstellung):
// 1. Farben des letzten Besuchs sofort setzen (noch bevor die Seite gezeichnet wird) -> kein Farbblitzen
// 2. nur der Inhaltsbereich bleibt kurz unsichtbar, bis die Kacheln einmal fertig angeordnet sind
//    (das Menue ist sofort da). Sicherheitsnetz: spaetestens nach 2,5 s sichtbar (auch per CSS).
// 3. Inhalt der Kopfzeile (Befehlszeile, Werte, Wetter, Uhr, Knoepfe) erscheint in einem Rutsch, wenn alles da ist (hdrGo)
// 4. Viewport sofort setzen: sonst rechnet das Handy erst mit 980 px Breite und ordnet danach alles neu an
(function(){
  var h = document.documentElement;
  try {
    var c = JSON.parse(localStorage.getItem("tl_themecache") || "null");
    if(c && c.t) {
      h.setAttribute("data-tl-theme", c.t);
      if(c.p) h.setAttribute("data-tl-pal", c.p);
      for(var k in c.v) h.style.setProperty(k, c.v[k]);
    }
  } catch(e) {}
  if(!document.getElementById("tl-vp")) {
    var vp = document.createElement("meta");
    vp.id = "tl-vp"; vp.name = "viewport";
    vp.content = "width=device-width,initial-scale=1,minimum-scale=1,viewport-fit=cover";
    (document.head || h).appendChild(vp);
  }
  h.classList.add("tl-hold", "tl-hhold");
  // Experimentell "Weicher Seitenwechsel" (localStorage tl_vt): der Browser haelt das Bild der alten Seite, bis die
  // neue fertig angeordnet ist, und blendet dann ueber. Kann er das nicht, bleibt alles wie sonst.
  var vtHold = false, vtT = null;
  window.tlVt = function(on){
    var st = document.getElementById("tl-vtcss");
    if(st && !on) st.remove();
    if(st || !on) return;
    st = document.createElement("style");
    st.id = "tl-vtcss"; st.textContent = "@view-transition { navigation: auto; }";
    (document.head || h).appendChild(st);
  };
  function vtGo(late) {
    if(!vtHold || h.classList.contains("tl-hold")) return;
    if(h.classList.contains("tl-hhold") && late !== true) {   // Werte der Kopfzeile kommen meist gleich: kurz mitnehmen
      if(!vtT) vtT = setTimeout(function(){ vtGo(true); }, 200);
      return;
    }
    clearTimeout(vtT); vtHold = false;
    h.classList.remove("tl-vthold");
  }
  try { if(localStorage.getItem("tl_vt") == "true") window.tlVt(true); } catch(e) {}
  window.addEventListener("pagereveal", function(e){
    var v = e.viewTransition;
    if(!v) return;
    vtHold = true;
    h.classList.add("tl-vt", "tl-vthold");
    var end = function(){ vtHold = false; clearTimeout(vtT); h.classList.remove("tl-vt", "tl-vthold"); };
    v.ready.catch(function(){});                            // vom Browser abgebrochen: Seite erscheint wie sonst
    v.finished.then(end, end);
    vtGo();
  });
  window.tlHdrReveal = function(){ h.classList.remove("tl-hhold"); vtGo(); try { performance.mark("tl:hdr"); } catch(e) {} };
  setTimeout(window.tlHdrReveal, 2500);
  window.tlReveal = function(){ h.classList.remove("tl-hold"); vtGo(); try { performance.mark("tl:reveal"); } catch(e) {} };
  try { performance.mark("tl:js-start"); } catch(e) {}
  setTimeout(window.tlReveal, 2500);
})();


// Diagnose ueber Seitenwechsel: in der Konsole  localStorage.tlDiag=1  setzen, Seiten durchklicken,
// dann  tlDiag()  (Tabelle aller Seitenaufrufe)  /  tlDiag(true)  (loeschen)  /  copy(localStorage.tl_diag)
(function(){
  var on = false; try { on = !!localStorage.getItem("tlDiag"); } catch(e) {}
  window.tlDiag = function(clr){
    var a = []; try { a = JSON.parse(localStorage.getItem("tl_diag") || "[]"); } catch(e) {}
    if(clr) { localStorage.removeItem("tl_diag"); console.log("geloescht"); return; }
    console.table(a); return a;
  };
  if(!on || !window.performance) return;
  var lt = [], cls = 0, ms = function(x){ return Math.round(x); };
  try { new PerformanceObserver(function(l){ l.getEntries().forEach(function(e){ lt.push(e.duration); }); }).observe({ type:"longtask", buffered:true }); } catch(e) {}
  try { new PerformanceObserver(function(l){ l.getEntries().forEach(function(e){ if(!e.hadRecentInput) cls += e.value; }); }).observe({ type:"layout-shift", buffered:true }); } catch(e) {}
  var mut = 0, mo = null;
  function startMO(){ try { mo = new MutationObserver(function(m){ mut += m.length; }); mo.observe(document.body, { subtree:true, childList:true, attributes:true, characterData:true }); } catch(e) {} }
  if(document.body) startMO(); else document.addEventListener("DOMContentLoaded", startMO);
  var rec = { t:new Date().toLocaleTimeString("de-DE"), url:(location.search || location.pathname).slice(0, 60) };
  function snap(){
    var n = performance.getEntriesByType("navigation")[0] || {}, pt = {}, mk = {};
    performance.getEntriesByType("paint").forEach(function(p){ pt[p.name] = ms(p.startTime); });
    performance.getEntriesByType("mark").forEach(function(m){ if(/^tl:/.test(m.name)) { mk[m.name] = mk[m.name] || []; mk[m.name].push(ms(m.startTime)); } });
    var ly = performance.getEntriesByType("measure").filter(function(m){ return /^tl:layout/.test(m.name); });
    var res = performance.getEntriesByType("resource").slice().sort(function(a,b){ return b.duration - a.duration; })[0];
    rec.ttfb = ms((n.responseStart||0) - (n.requestStart||0)); rec.dom = ms(n.domContentLoadedEventEnd||0); rec.load = ms(n.loadEventEnd||0);
    rec.fcp = pt["first-contentful-paint"]; rec.jsStart = mk["tl:js-start"] && mk["tl:js-start"][0];
    rec.reveal = mk["tl:reveal"] && mk["tl:reveal"][0];
    rec.lay = ly.length; rec.layMs = ms(ly.reduce(function(a,m){ return a + m.duration; }, 0));
    rec.layMax = ms(Math.max.apply(null, ly.map(function(m){ return m.duration; }).concat([0])));
    rec.layLast = ly.length ? ms(ly[ly.length-1].startTime + ly[ly.length-1].duration) : 0;
    rec.skip = (mk["tl:skip"] || []).length;
    rec.lt = lt.length; rec.ltMs = ms(lt.reduce(function(a,b){ return a + b; }, 0));
    rec.cls = +cls.toFixed(3); rec.mut = mut; rec.dom_n = document.getElementsByTagName("*").length;
    rec.req = performance.getEntriesByType("resource").length;
    rec.slow = res ? ms(res.duration) + "ms " + res.name.replace(location.origin, "").slice(0, 50) : "";
    rec.sec = ms(performance.now() / 1000);
    try {
      var a = JSON.parse(localStorage.getItem("tl_diag") || "[]");
      if(a.length && a[a.length-1]._id === rec._id) a.pop();
      a.push(rec); if(a.length > 40) a.shift();
      localStorage.setItem("tl_diag", JSON.stringify(a));
    } catch(e) {}
  }
  rec._id = Date.now() + Math.random();
  window.addEventListener("load", function(){ setTimeout(snap, 1500); setTimeout(snap, 6000); });
  window.addEventListener("pagehide", snap);
})();

var tl = (function($){

  var DEF = { theme:"auto", pal:"", accent:"#3d8bfd", min:200, rowh:120,
              gap:14, radius:16, cmds:true, layout:"groups", fhemIcons:true,
              fit:"fit", mw:"", onhl:true,
              lh:220, ll:75, dh:220, dl:35, charts:true, micons:true, hlh:-1, hlp:10, shh:-1, shp:-1, mwrap:"", glock:true, txl:"", txd:"", hinv:false, clock:false, wx:false, wxdev:"", wxtemp:"temperature", wxcond:"icon", hdr:[], cmdline:true, lang:"de", pall:"", pald:"" };   // pall/pald = Variante des Farbstils fuer Hell-/Dunkel-Design   // lang = Sprache der Oberflaeche: de, en   // Kopfzeile: Uhr, Wetter (Geraet + Readings), Befehlszeile   // hinv = Umkehr: alle Kacheln ausgeblendet, einzeln einblenden   // txl/txd = Schriftfarbe Hell-/Dunkel-Design ("" = automatisch)   // glock = Gruppen nur im Bearbeitungsmodus ein-/ausklappen   // mwrap = Handy: Schalter ausblenden ("", popup, all)   // shh/shp = Schatten: Farbton (-1 neutral), Staerke (-1 = Standard)   // hlh = Farbton Hervorhebung (-1 = Akzentfarbe), hlp = Staerke %   // Farbton/Helligkeit fuer Hell- und Dunkel-Design   // mw = Breite auf dem Handy: "" (wie eingestellt), half, full
  var MOBILE_MAX = 600;     // bis zu dieser Fensterbreite gilt die Handy-Einstellung   // breiter Inhalt: fit = einpassen, scroll, clip

  // ---------------------------------------------------------------- Sprache der Oberflaeche
  // Im Code stehen die deutschen Texte. T() uebersetzt sie beim Anzeigen, wenn in den Einstellungen English gewaehlt
  // ist (cfg.s.lang). Uebersetzt werden die Textstuecke eines Strings zwischen < > und ", HTML bleibt unveraendert.
  // Neuer Text: deutsch in T("...") schreiben und unten in EN eintragen (ohne Leerzeichen am Rand; ein Eintrag mit
  // Leerzeichen gilt nur fuer genau diese Stelle). Fehlt ein Eintrag, erscheint der deutsche Text.
  // T() nur fuer feste Texte, nie fuer Namen und Werte aus FHEM.
  var LANG = "de", trC = {};
  var EN = {
    // Allgemein
    "Schlie\u00dfen":"Close", "Abbrechen":"Cancel", "Anlegen":"Create", "Speichern":"Save", "L\u00f6schen":"Delete", "Zur\u00fccksetzen":"Reset",
    "Bearbeiten":"Edit", "Fertig":"Done", "Senden":"Send", "Entfernen":"Remove", "Kopieren":"Copy", "Kopiert":"Copied", "Leeren":"Clear",
    "Testen":"Test", "\u00d6ffnen":"Open", "Ausf\u00fchren":"Run", "Einstellungen":"Settings", "Einstellungen \u2026":"Settings \u2026",
    "Wirklich?":"Really?", "Fehler:":"Error:", "Fehler ":"Error ", " Fehler":" errors", "0 Fehler":"0 errors", "Ger\u00e4t":"Device", "Wert":"Value",
    "anzeigen":"show", "ausblenden":"hide", "ja":"yes", "nein":"no", "aus":"off", "aktiv":"active", "nicht aktiv":"not active", "Standard":"Default",
    "Standard (":"Default (", "Std.":"Def.", "Kachel":"tile", "Kacheln":"tiles", "Befehl":"command", "Befehle":"commands", "\u201e":"\u201c",
    "\u201c":"\u201d", "\u2713 \u201e":"\u2713 \u201c", "\u201c \u2026":"\u201d \u2026",
    // Dashboards
    "Neues Dashboard":"New dashboard", "eigene Seite mit Kacheln aus beliebigen R\u00e4umen":"a separate page with tiles from any room",
    "z.B. Wandpanel":"e.g. wall panel", "im Men\u00fc anzeigen":"show in menu", "Kachel zus\u00e4tzlich dort anzeigen":"also show the tile there",
    "+ neues Dashboard":"+ new dashboard", "Gruppen wie Standard":"groups as default", "ohne Gruppen":"without groups", "mit Gruppen":"with groups",
    "Men\u00fc":"Menu", "Kopfzeile und Men\u00fc ausblenden, nur ein kleiner Knopf":"Hide header and menu, only a small button remains",
    "Vollbild":"Fullscreen", "Vollbild beenden":"Exit fullscreen", "Dashboard l\u00f6schen":"Delete dashboard",
    "Kacheln f\u00fcgst du im Bearbeiten-Modus \u00fcber die Kachel hinzu (Abschnitt \u201eDashboards\u201c).":"Add tiles in edit mode via the tile itself (section \u201cDashboards\u201d).",
    "Dieses Dashboard ist noch leer. \u00d6ffne einen Raum, tippe auf":"This dashboard is still empty. Open a room, tap",
    ", w\u00e4hle eine Kachel und hake unter":", choose a tile and under", "\u201c an.":"\u201d.",
    // Kopfzeile, Meldungen
    "Andere Stile (FHEM)":"Other styles (FHEM)", "Ger\u00e4t \u201e":"Device \u201c", "\u201c nicht gefunden":"\u201d not found",
    "Reading \u201e":"Reading \u201c", "\u201c gibt es bei":"\u201d does not exist on", " nicht":"", " nicht.":".", "Wetter":"Weather",
    "Ger\u00e4t nicht gefunden":"Device not found", "kein Wert":"no value", "Warnung":"Warning",
    "\u2013 noch nicht quittiert":"\u2013 not acknowledged yet", "\u2013 quittiert":"\u2013 acknowledged", "Quittieren":"Acknowledge",
    "Alle quittieren":"Acknowledge all", "Stand:":"As of:", " Uhr":"", "seit ":"since ", "Ger\u00e4t \u00f6ffnen":"Open device",
    "\u00b7 inzwischen wieder normal":"\u00b7 back to normal now",
    "Ton ist vom Browser blockiert \u2013 hier tippen":"Sound is blocked by the browser \u2013 tap here",
    // Menue und Knoepfe
    "Men\u00fc ein/aus":"Menu on/off", "Men\u00fc anpinnen / l\u00f6sen":"Pin / unpin menu", "Men\u00fc anpinnen":"Pin menu",
    "Spracheingabe":"Voice input", "Wakeword ein/aus":"Wake word on/off", "Audio-Ausgabe ein/aus":"Audio output on/off",
    "Audio-Ausgabe":"Audio output", "Vollbild ein/aus":"Fullscreen on/off", "Befehle / Rohdefinition":"Commands / raw definition",
    "mehrzeilig, wie in fhem.cfg":"multi-line, as in fhem.cfg", "Rohdefinitions-Editor":"Raw definition editor",
    "Kacheln anordnen & bearbeiten":"Arrange & edit tiles", "Design-Einstellungen":"Design settings",
    "Spracherkennung wird von diesem Browser nicht unterst\u00fctzt.":"Speech recognition is not supported by this browser.",
    "Starte Mikrofon \u2026":"Starting microphone \u2026", "Mikrofon aktiv \u2013 bitte sprechen":"Microphone active \u2013 please speak",
    "Mikrofon aus":"Microphone off", "Sprache erkannt \u2026":"Speech detected \u2026", "Sprache beendet":"Speech ended",
    "Nicht verstanden":"Not understood",
    "Kein Mikrofon-Zugriff (Berechtigung erteilen, ggf. https n\u00f6tig)":"No microphone access (grant permission, https may be required)",
    "Keine Sprachausgabe verf\u00fcgbar":"No speech output available", "FW_execRawDef nicht verf\u00fcgbar":"FW_execRawDef not available",
    // Gruppen und Anordnung
    "Gruppe":"Group", "Gruppen":"Groups", "Gruppe umbenennen":"Rename group",
    "Unter die vorige Gruppe stapeln (Spalte)":"Stack below the previous group (column)",
    "Unter die vorige Gruppe stapeln":"Stack below the previous group",
    "Gruppe ist ausgeblendet \u2013 wieder einblenden":"Group is hidden \u2013 show again",
    "Gruppe ausblenden (nur beim Bearbeiten sichtbar)":"Hide group (visible only while editing)", "Alle (verschieben)":"All (move)",
    "Kachel bearbeiten":"Edit tile", "Verschieben":"Move", "Breite/H\u00f6he ziehen":"Drag width/height",
    "Nach links breiter/schmaler ziehen":"Drag to the left to widen/narrow", "+ Neue Gruppe":"+ New group", "Handy/Tablet":"Phone/tablet",
    "Anordnung dieses Raums zur\u00fccksetzen (":"Reset the layout of this room (",
    "Wirklich? Gr\u00f6\u00dfen, Reihenfolge, Stapel und Reihen (":"Really? Sizes, order, stacks and rows (",
    ") \u2013 nochmal klicken":") \u2013 click again",
    "Aufbau dieser Seite als Text in die Zwischenablage, z.B. f\u00fcrs Forum.":"Copies the structure of this page to the clipboard as text, e.g. for the forum.",
    "Enth\u00e4lt Ger\u00e4tenamen und Skin-Einstellungen.":"Contains device names and skin settings.",
    "Debug dieser Seite kopieren":"Copy debug info for this page", "Neue Gruppe":"New group", "weiter links":"further left",
    "weiter rechts":"further right", "nur im Skin, FHEM-Attribute bleiben unver\u00e4ndert":"in the skin only, FHEM attributes stay unchanged",
    "eigene Gruppe":"custom group", "FHEM-Gruppe \u201e":"FHEM group \u201c", "z.B. Licht":"e.g. Lights", "Gruppe ausblenden":"Hide group",
    "(nur im Bearbeitungsmodus sichtbar)":"(visible in edit mode only)", "Gruppennamen ausblenden":"Hide group name",
    "(Kacheln bleiben, die Zeile mit dem Namen f\u00e4llt weg)":"(tiles stay, the line with the name is removed)",
    "Ger\u00e4te verschiebst du im Bearbeitungsmodus per Ziehen oder in der Kachel unter \u201eGruppe\u201c.":"Move devices by dragging in edit mode, or in the tile under \u201cGroup\u201d.",
    "Originalname":"Original name", "FHEM-Icon \u201e":"FHEM icon \u201c",
    "\u201c nicht gefunden (Attribut icon)":"\u201d not found (attribute icon)", "Ausgeblendet \u2013 wieder einblenden":"Hidden \u2013 show again",
    "In diesem Raum ausblenden":"Hide in this room", "gr\u00f6\u00dfer":"greater than", "gr\u00f6\u00dfer/gleich":"greater than or equal to",
    "kleiner":"less than", "kleiner/gleich":"less than or equal to", "gleich":"equal to", "ungleich":"not equal to", "enth\u00e4lt":"contains",
    "automatisch (halb/ganz)":"automatic (half/full)", "halbe Breite":"half width", "ganze Breite":"full width",
    "einpassen (Best Fit)":"fit (best fit)", "seitlich scrollen":"scroll sideways", "abschneiden":"clip",
    "mit Kachel skalieren (Gr\u00f6\u00dfe frei)":"scale with tile (free size)", "Kachel-Stapel aufl\u00f6sen":"Unstack tiles",
    "\u2194 daneben":"\u2194 beside", "\u2193 darunter stapeln":"\u2193 stack below", "\u2191 dar\u00fcber stapeln":"\u2191 stack above",
    "hier ablegen":"drop here", "ganze Reihe":"full row", "Breite,":"width,", "ganze":"full", "halbe":"half", "px hoch":"px high",
    "Kachel ":"Edit tile ", " bearbeiten":"", "\u00b7 springt auf Inhalt zur\u00fcck":"\u00b7 snaps back to content",
    "\u00b7 Inhalt min.":"\u00b7 content min.", "in n\u00e4chste Reihe":"to next row", "Gr\u00f6\u00dfe \u00e4ndern":"Resize",
    // Kachel-Editor
    "Automatisch (power":"Automatic (power", "Automatisch (Status-Text)":"Automatic (status text)",
    "Aktiv (hervorheben), wenn":"Active (highlight) when", "Status-Text ist on/open/\u2026":"status text is on/open/\u2026",
    "eigene Regel (Reading)":"custom rule (reading)", "Bedingung":"Condition", "Titel":"Title",
    "FHEM-Icon (z.B. light_light, hue_room_garage) oder Emoji":"FHEM icon (e.g. light_light, hue_room_garage) or emoji",
    "FHEM findet das Icon \u201e":"FHEM cannot find the icon \u201c", "\u201c aus dem Attribut":"\u201d from the attribute",
    "Akzentfarbe":"Accent color", "eigene Farbe":"custom color", "+ neue Gruppe \u2026":"+ new group \u2026",
    "Kachel in diesem Raum ausblenden":"Hide tile in this room", "(nur beim Bearbeiten sichtbar)":"(visible only while editing)",
    "unter die vorige Kachel stapeln":"stack below the previous tile",
    "(Desktop; oder beim Ziehen unteres Drittel einer Kachel)":"(desktop; or drop on the lower third of a tile)",
    "in neuer Reihe beginnen":"start a new row",
    "(Kachel wandert in die n\u00e4chste Reihe, ohne Stapeln)":"(tile moves to the next row, without stacking)", "Breite":"Width",
    "H\u00f6he":"Height",
    "auto: Kachel f\u00fcllt die Reihe mit auf. Ohne auto: genau diese Breite, wird nicht gestreckt; ganz rechts = ganze Reihe (Handy: halb/ganz).":"auto: the tile helps fill the row. Without auto: exactly this width, not stretched; far right = full row (phone: half/full).",
    "Tabelle in der Kachel (z.B. DOIF uiTable)":"Table in the tile (e.g. DOIF uiTable)", "untereinander (Liste)":"one below the other (list)",
    "nebeneinander (Raster)":"side by side (grid)", "Auf dem Handy":"On the phone", "Breiter Inhalt":"Wide content",
    "nur Handy/Tablet":"phone/tablet only", "nur Desktop":"desktop only", "Befehle/Schalter":"Commands/switches",
    "Eingeschaltet hervorheben (blau)":"Highlight when on (blue)", "Status gro\u00df anzeigen":"Show status large", "nach vorne":"move forward",
    "nach hinten":"move back", "Debug kopieren":"Copy debug info",
    "f\u00fcrs Forum, enth\u00e4lt Ger\u00e4tenamen und Werte dieser Kachel":"for the forum, contains device names and values of this tile",
    "Icon \u201e":"Icon \u201c", "Weitere Werte":"More values",
    "Ger\u00e4t leer = dieses Ger\u00e4t":"empty device = this device", "z.B. temperature":"e.g. temperature",
    "\u201c gibt es in deinem FHEM nicht (iconPath).":"\u201d does not exist in your FHEM (iconPath).",
    // Symbole
    "Energie":"Energy", "PV / Solar":"PV / solar", "Stromnetz":"Power grid", "Strom / Leistung":"Electricity / power", "Batterie":"Battery",
    "Batterie l\u00e4dt":"Battery charging", "Auto":"Car", "Steckdose":"Socket", "Kosten":"Costs", "Klima & Wasser":"Climate & water",
    "Temperatur":"Temperature", "Feuchte / Wasser":"Humidity / water", "Heizung":"Heating", "Heizk\u00f6rper":"Radiator",
    "W\u00e4rmepumpe":"Heat pump", "Warmwasserspeicher":"Hot water tank", "L\u00fcfter":"Fan", "K\u00fchlen / Frost":"Cooling / frost",
    "Wasserhahn":"Tap", "Bad":"Bathroom", "Sonne":"Sun", "Mond":"Moon", "Heiter bis wolkig":"Partly cloudy", "Wolke / CO2":"Cloud / CO2",
    "Regen":"Rain", "Schnee":"Snow", "Gewitter":"Thunderstorm", "Nebel":"Fog", "Regenschirm":"Umbrella", "Sonnenaufgang":"Sunrise",
    "Sonnenuntergang":"Sunset", "Haus & Sicherheit":"Home & security", "Haus":"House", "T\u00fcr":"Door", "Fenster":"Window", "Rollo":"Blind",
    "Schloss":"Lock", "Alarmanlage":"Alarm system", "Warnung / Rauch":"Warning / smoke", "Bewegung":"Motion", "Kamera":"Camera",
    "Klingel":"Doorbell", "Licht":"Light", "Ger\u00e4te & Garten":"Appliances & garden", "Waschmaschine":"Washing machine", "Kochen":"Cooking",
    "Bildschirm":"Screen", "Musik":"Music", "Saugroboter":"Robot vacuum", "M\u00e4hroboter":"Robot mower", "Pflanze":"Plant", "Baum":"Tree",
    "WLAN":"Wi-Fi", "Funk":"Radio", "Alltag & Werte":"Everyday & values", "Haustier":"Pet", "Gesundheit":"Health", "M\u00fcll":"Trash",
    "Post":"Mail", "Kalender":"Calendar", "Telefon":"Phone", "Zeit":"Time", "Hoch":"Up", "Runter":"Down", "Druck / Messwert":"Pressure / gauge",
    "Aktivit\u00e4t":"Activity", "Verlauf":"History",
    // Einstellungen: Kopfzeile
    "Icon w\u00e4hlen":"Choose icon", "Beschriftung":"Label", "Einheit":"Unit", "Nachkommastellen":"Decimal places",
    "Nachkommastellen (auto = wie im Reading)":"Decimal places (auto = as in the reading)", "0,0":"0.0", "0,00":"0.00", "Stufe":"Level",
    "keine Meldung":"no notification", "Alarm (quittieren)":"Alarm (acknowledge)", "wenn Wert":"if value", "Vergleich":"Comparison",
    "Vergleichswert":"Comparison value", "z.B. open oder 20":"e.g. open or 20", "z.B. Fenster Bad offen":"e.g. Bathroom window open",
    "Text der Meldung":"Notification text", "erst nach":"only after", "Minuten":"minutes", "nur bei Meldung anzeigen":"show only when notifying",
    "mit Ton":"with sound", "kein Icon":"no icon", "oder FHEM-Icon / Emoji, z.B. temp_outside":"or FHEM icon / emoji, e.g. temp_outside",
    "FHEM-Icon oder Emoji":"FHEM icon or emoji", "Eigene Werte":"Custom values", "beliebige Readings, sofort gespeichert":"any readings, saved right away",
    "+ Wert hinzuf\u00fcgen":"+ Add value",
    "An diesem FHEMWEB ist longpoll abgeschaltet \u2013 die Werte aktualisieren sich nur beim Laden der Seite.":"Longpoll is disabled on this FHEMWEB \u2013 values only update when the page loads.",
    "Meldung einrichten":"Set up notification", ", wenn":", if", "(nach":"(after", ": Wert fehlt noch":": value missing",
    "Auf Standard zur\u00fccksetzen":"Reset to default", "Auf Standard zur\u00fccksetzen (":"Reset to default (", "gilt f\u00fcr":"applies to",
    "dieses FHEMWEB":"this FHEMWEB", "Sichtbarkeit":"Visibility", "Alle Ger\u00e4te ausblenden":"Hide all devices",
    "Kacheln sind in allen R\u00e4umen ausgeblendet. Im Bearbeitungsmodus erscheinen sie halb durchsichtig":"Tiles are hidden in all rooms. In edit mode they appear semi-transparent",
    "und werden mit dem Auge auf der Kachel einzeln sichtbar gemacht. Dashboards sind ausgenommen.":"and are made visible one by one with the eye on the tile. Dashboards are excluded.",
    "Kopfzeile":"Header", "Uhr":"Clock",
    "Uhrzeit (breite Fenster auch Datum) oben in der Kopfzeile.":"Time (plus date in wide windows) at the top in the header.",
    "Temperatur und Symbol (Sonne, Wolke, Regen \u2026) aus einem FHEM-Wetterger\u00e4t.":"Temperature and symbol (sun, cloud, rain \u2026) from a FHEM weather device.",
    "Wetterger\u00e4t":"Weather device",
    "z.B. Weather-Modul (OpenWeatherMap), DWD_OpenData, PROPLANTA":"e.g. Weather module (OpenWeatherMap), DWD_OpenData, PROPLANTA",
    "Name des Ger\u00e4ts":"Device name", "Reading Temperatur":"Temperature reading", "Reading Wetter":"Weather reading",
    "Befehlszeile oben anzeigen":"Show command line at the top",
    "Meldegruppen":"Alert groups", "Meldegruppe":"Alert group", "Meldegruppe bearbeiten":"Edit alert group", "Neue Meldegruppe":"New alert group", "viele Ger\u00e4te, eine Meldung oben":"many devices, one message at the top", "z.B. 4 Fenster auf, sofort gespeichert":"e.g. 4 windows open, saved right away", "Name, z.B. Fenster":"Name, e.g. windows", "{n} = Anzahl":"{n} = count", "z.B. {n} Fenster auf":"e.g. {n} windows open", "Ein Ger\u00e4t z\u00e4hlt, wenn":"A device counts if", "gilt f\u00fcr alle":"applies to all", "z.B. open":"e.g. open", "Hinzuf\u00fcgen: Name, Gruppe, Raum oder Typ":"Add: name, group, room or type", "Ger\u00e4te suchen":"Search devices", "Melden ab so vielen Ger\u00e4ten":"Notify from this many devices", "leer = aus":"empty = off", "nur anzeigen, wenn mindestens eins z\u00e4hlt":"only show if at least one counts", "Alarm mit Ton":"Alarm with sound", "z\u00e4hlen gerade":"count right now", "von":"of", "Ger\u00e4ten":"devices", "nichts zu melden":"nothing to report", "ohne Wert, z\u00e4hlt nicht mit":"no value, not counted", "Reading fehlt: ":"Reading missing: ", "gerade eben":"just now", "Tagen":"days", "wie oben":"as above", "eigene Bedingung":"own condition", "alle hinzuf\u00fcgen":"add all", "weitere: Suche eingrenzen":"more: narrow the search", "nichts gefunden":"nothing found", "l\u00e4dt \u2026":"loading \u2026", "Ger\u00e4teliste nicht lesbar":"Device list not readable", "Bitte einen Namen eingeben.":"Please enter a name.", "Noch kein Ger\u00e4t ausgew\u00e4hlt.":"No device selected yet.", "Bitte den Wert eingeben, ab dem ein Ger\u00e4t z\u00e4hlt, z.B. open.":"Please enter the value at which a device counts, e.g. open.", "ab":"from", "Text":"Text", "Name":"Name", "Alarm":"Alarm", "Ger\u00e4te":"Devices",
    "neuer Wert":"new value", "Neuer Wert":"New value", "melden":"report", "ist ok":"is ok", "alle anzeigen":"show all", "alle anderen":"all others", "Wonach suchen?":"Search for what?", "Reading, Ger\u00e4t, Gruppe oder Raum":"reading, device, group or room", "z.B. batt oder fenster":"e.g. batt or window", "Name, z.B. Batterien":"Name, e.g. batteries", "Mehr Einstellungen":"More settings", "z.B. {n} Batterien leer":"e.g. {n} batteries low", "mit":"with", "melden unter":"report below", "\u00fcber":"above", "melden \u00fcber":"report above", "jetzt":"now", "Antippen, was gemeldet werden soll:":"Tap what should be reported:", "anderer Wert":"other value", "Einzeln ausgew\u00e4hlte Ger\u00e4te":"Individually selected devices", "aus der vorigen Version":"from the previous version", "sucht \u2026":"searching \u2026", "Readings mit":"Readings with", "Ger\u00e4te mit":"Devices with", "mehr anzeigen":"show more", "ausgenommen":"excluded", "ausnehmen":"exclude", "wieder aufnehmen":"include again", "Bitte erst etwas suchen und ein Reading anhaken.":"Please search first and tick a reading.", "Noch offen: Was soll gemeldet werden bei ":"Still open: what should be reported for ",
    "Wert l\u00f6schen":"Delete value",
    "Verlauf l\u00f6schen":"Clear history", "Verlauf bearbeiten":"Edit history", "ein Befehl je Zeile, die neuesten oben":"one command per line, newest first", "Letzte Befehle":"Recent commands",
    // Einstellungen: Farben
    "Farben":"Colors", "Farbschema":"Color scheme", "Automatisch (System)":"Automatic (system)", "Hell":"Light", "Dunkel":"Dark",
    "Tag/Nacht (FHEM isday)":"Day/night (FHEM isday)", "Farbstil":"Color style", "Eigene Farben (Regler)":"Custom colors (sliders)",
    "Helles Design":"Light design", "Dunkles Design":"Dark design", "Creme":"Cream", "Wei\u00df":"White", "Gr\u00fcn":"Green", "Schalter, Slider, Auswahl":"switches, sliders, selection", "Hell-Design":"Light design",
    "Dunkel-Design":"Dark design", "Hintergrund und Kacheln":"background and tiles", "Farbton":"Hue", "Farbton hell":"Hue, light design",
    "Farbton dunkel":"Hue, dark design", "Helligkeit":"Brightness", "Helligkeit hell":"Brightness, light design",
    "Helligkeit dunkel":"Brightness, dark design", "Schrift":"Text", "Schriftfarbe":"Text color", "Eingeschaltete Ger\u00e4te":"Devices that are on",
    "Hintergrund der Kachel":"tile background", "farbig hervorheben":"highlight in color", "Farbe":"Color", "Farbton Hervorhebung":"Highlight hue",
    "Akzent":"accent", "St\u00e4rke":"Intensity", "St\u00e4rke Hervorhebung":"Highlight intensity", "Schatten der Kacheln":"Tile shadow",
    "Farbton Schatten":"Shadow hue", "St\u00e4rke Schatten":"Shadow intensity", "Alle Farben auf Standard":"Reset all colors to default",
    // Einstellungen: Anordnung und Anzeige
    "Kacheln & Anordnung":"Tiles & layout", "kleine Gruppen nebeneinander":"small groups side by side",
    "jede Gruppe eigene Zeile":"each group on its own row", "ohne Gruppen, alles am St\u00fcck":"without groups, everything in one flow",
    "jede Gruppe eine Seite (bl\u00e4ttern)":"each group is a page (browse)", "Kachelbreite (min.)":"Tile width (min.)",
    "Kachelh\u00f6he (min.)":"Tile height (min.)", "Abstand":"Spacing", "Eckenradius":"Corner radius", "Kacheln auf dem Handy":"Tiles on the phone",
    "Schalter auf dem Handy":"Switches on the phone", "bei Popup-Men\u00fc nur das Men\u00fc":"with popup menu, only the menu",
    "immer ausblenden":"always hide", "Breiter Inhalt in Kacheln":"Wide content in tiles",
    "Feste Reihen in diesem Raum l\u00f6sen":"Release fixed rows in this room",
    "Gruppen nur beim Bearbeiten ein-/ausklappen":"Collapse/expand groups only while editing",
    "Befehle/Schalter auf Kacheln anzeigen":"Show commands/switches on tiles", "Anzeige":"Display",
    "Diagramme (eCharts) an Design und Kachelbreite anpassen":"Adapt charts (eCharts) to design and tile width",
    "Icons im Seitenmen\u00fc":"Icons in the side menu", "(eigene per FHEM-Attribut roomIcons)":"(custom ones via the FHEM attribute roomIcons)",
    "Bedien-Symbole aus FHEM laden":"Load control icons from FHEM", "Funktionen":"Functions",
    "gilt sofort, nur in diesem Browser":"takes effect immediately, in this browser only",
    "Mikrofon / Spracheingabe (STT)":"Microphone / voice input (STT)", "Lautsprecher (Audio-Ausgabe)":"Speaker (audio output)",
    "Claude-Assistent":"Claude assistant",
    "(Knopf neben \u201eSave config\u201c, mit Debug-Panel)":"(button next to \u201cSave config\u201d, with debug panel)",
    "Standby / Bewegungserkennung":"Standby / motion detection", "Vollbild-Knopf oben anzeigen":"Show fullscreen button at the top",
    "Stimme":"Voice", "Tempo":"Speed", "Tonh\u00f6he":"Pitch", "Sprachausgabe testen":"Test speech output", "Experimentell":"Experimental",
    "Weicher Seitenwechsel":"Smooth page transitions",
    "(Raum/Ger\u00e4t blendet \u00fcber statt neu aufzubauen":"(room/device cross-fades instead of rebuilding",
    "; kann dieser Browser nicht":"; not supported by this browser", "Seiten vorausladen":"Preload pages",
    "(schon beim Dr\u00fccken auf den Link":"(as soon as the link is pressed", "; geht nur \u00fcber https":"; works over https only",
    "Sichern":"Backup", "Suchen \u2026":"Search \u2026", "Inhalt braucht":"content needs", "Spalte":"column", "Spalten":"columns", "Tabelle in der Kachel (readingsGroup)":"Table in the tile (readingsGroup)", "automatisch (Spalten nach Breite)":"automatic (columns by width)",
    "immer untereinander":"always one below the other", "nebeneinander (Felder)":"side by side (boxes)", "Tabelle ein-/ausblenden":"Show/hide table", "Umzug & Sicherung":"Transfer & backup",
    "Alle Einstellungen in einer Datei, z.B. f\u00fcr ein anderes FHEMWEB oder FHEM.":"All settings in one file, e.g. for another FHEMWEB or FHEM.",
    "Nicht enthalten: API-Key, Chat und Dateizugriff des Claude-Assistenten.":"Not included: API key, chat and file access of the Claude assistant.",
    "Exportieren":"Export", "Importieren aus Datei":"Import from file", "oder den kopierten Text hier einf\u00fcgen":"or paste the copied text here",
    "auch die Einstellungen dieses Browsers":"also the settings of this browser", "(Standby, Sprachsteuerung, Kn\u00f6pfe, Men\u00fc)":"(standby, voice control, buttons, menu)",
    "Letzten Import r\u00fcckg\u00e4ngig machen":"Undo last import", "Das sind keine Einstellungen dieses Skins.":"These are not settings of this skin.",
    "Ersetzt alle Einstellungen von":"Replaces all settings of", "Wirklich ersetzen?":"Really replace?", "Speichern in FHEM fehlgeschlagen.":"Saving in FHEM failed.",
    "Export":"Export", "Ger\u00e4te angepasst":"devices customised", "Dashboard":"dashboard", "Dashboards":"dashboards", "ohne Browser-Einstellungen":"without browser settings",
    "Importieren":"Import", "Alles zur\u00fccksetzen":"Reset everything",
    "Hallo":"Hello", "Hallo, hier spricht FHEM.":"Hello, this is FHEM speaking.", "kein Objekt":"not an object",
    "Import fehlgeschlagen:":"Import failed:", "Reihen werden wieder automatisch verteilt":"Rows are arranged automatically again",
    "Die Seite l\u00e4dt nach dem Speichern neu. Gilt f\u00fcr alle Ger\u00e4te, die dieses FHEMWEB nutzen.":"The page reloads after saving. Applies to all devices that use this FHEMWEB.",
    // Standby
    "nur dieses Ger\u00e4t / dieser Browser":"this device / this browser only", "Standby aktiv":"Standby active", "Abdunkeln":"Dimming",
    "Nach":"After", "Seite darunter nicht zeichnen (spart Strom)":"Do not draw the page underneath (saves power)",
    "Uhr im Standby":"Clock in standby", "wandert, schont OLED":"moves around, protects OLED", "Uhr und Datum anzeigen":"Show clock and date",
    "Gr\u00f6\u00dfe":"Size", "Verschieben alle":"Move every", "Aufwachen per Kamera":"Wake up via camera",
    "Antippen weckt immer auf":"tapping always wakes it up", "Bewegung vor der Kamera erkennen":"Detect motion in front of the camera",
    "Kamera:":"Camera:", "Freigabe anfragen":"Request permission", "Pr\u00fcfintervall":"Check interval", "Pixel-Schwelle":"Pixel threshold",
    "Bewegungsfl\u00e4che":"Motion area", "Treffer in Folge":"Consecutive hits", "Startverz\u00f6gerung":"Start delay",
    "Analyse-Aufl\u00f6sung":"Analysis resolution", "Messwert im Dunkeln anzeigen (zum Einstellen)":"Show measured value in the dark (for tuning)",
    "Standardwerte":"Default values", "Jetzt testen":"Test now", "nur \u00fcber https oder localhost":"only via https or localhost",
    "nicht verf\u00fcgbar":"not available", "gesperrt":"blocked", "freigegeben":"allowed", "noch nicht freigegeben":"not allowed yet",
    "% (Ziel":"% (target", "%) Treffer":"%) hits", "Aufw\u00e4rmen \u2026":"Warming up \u2026", "Kamera nicht freigegeben:":"Camera not allowed:",
    "Kamera-Start fehlgeschlagen:":"Camera start failed:",
    // Sprachsteuerung
    "Niedrig (unruhiger Raum)":"Low (noisy room)", "Sehr hoch":"Very high",
    "\u2713 Sprachpaket ist da. Der Ton bleibt auf diesem Ger\u00e4t.":"\u2713 Language pack is installed. Audio stays on this device.",
    "Sprachpaket fehlt:":"Language pack missing:", "Pr\u00fcfe Sprachpaket \u2026":"Checking language pack \u2026",
    "Dieser Browser bietet":"This browser does not offer", " nicht an. Bitte wieder Google w\u00e4hlen.":". Please switch back to Google.",
    "wird gerade geladen.":"currently downloading.",
    "bitte einmal auf Google und wieder zur\u00fcck stellen.":"please switch to Google and back once.",
    "Lade Sprachpaket \u2026 (einmalig, kann etwas dauern)":"Downloading language pack \u2026 (once, may take a while)",
    "Laden hat nicht geklappt.":"Download failed.", "Wakeword":"Wake word", "Wakeword:":"Wake word:", "Wakeword ausschalten":"Turn off wake word",
    "Wakeword einschalten":"Turn on wake word", "Wakeword an":"Wake word on", "Wakeword aus":"Wake word off",
    "Pfade: Antwort und Ausgabe sind gleich":"Paths: response and output are identical",
    "Bitte einmal tippen (Sprachausgabe gesperrt)":"Please tap once (speech output is blocked)", "still":"silent", "sehr leise":"very quiet",
    "Sprache":"speech", "zu laut":"too loud", "tiles_wakeword.js ist defekt":"tiles_wakeword.js is broken",
    "tiles_wakeword.js nicht gefunden":"tiles_wakeword.js not found", "ausgeschaltet":"switched off", "pausiert":"paused",
    "kein Mikrofonzugriff \u2013 die Seite muss \u00fcber https laufen":"no microphone access \u2013 the page must be served over https",
    "startet \u2026":"starting \u2026", "wartet auf Antippen":"waiting for a tap",
    "Einmal tippen, um das Wakeword zu starten":"Tap once to start the wake word", "h\u00f6rt auf \u201e":"listening for \u201c",
    "Mikrofon nicht freigegeben":"Microphone not allowed",
    "Browser zu alt (Chrome 137 oder neuer n\u00f6tig)":"Browser too old (Chrome 137 or newer required)",
    "Unbekanntes Wakeword:":"Unknown wake word:", "Wakeword-Download fehlgeschlagen (HTTP":"Wake word download failed (HTTP",
    "Wakeword-Download fehlgeschlagen (kein Internet?)":"Wake word download failed (no internet?)", "Ja?":"Yes?",
    "Einen Moment \u2026":"One moment \u2026",
    "Spracherkennung wird von diesem Browser nicht unterst\u00fctzt":"Speech recognition is not supported by this browser",
    "Nicht verstanden \u2026":"Not understood \u2026", "Nichts geh\u00f6rt":"Nothing heard",
    "\u2013 Mikro ist zu. Bitte wieder":"\u2013 microphone is closed. Please say", "das Wakeword":"the wake word", " sagen.":" again.",
    "Sprachpaket fehlt \u2013 siehe Einstellungen, Spracherkennung":"Language pack missing \u2013 see Settings, Speech recognition",
    "Wird erkannt \u2026 bitte warten":"Recognizing \u2026 please wait", "Bitte noch einmal sprechen":"Please say it again",
    "Jetzt sprechen":"Speak now", "Ich h\u00f6re dich \u2026":"I'm listening \u2026", " auf Standard zur\u00fccksetzen":" \u2013 reset to default",
    "alle":"all", "eingebaut":"built-in", "Sprachsteuerung":"Voice control",
    "Die alte voicecontrol.js ist noch geladen \u2013 bitte aus dem":"The old voicecontrol.js is still loaded \u2013 please remove it from the",
    "FHEMWEB-Attribut JavaScripts entfernen, sonst l\u00e4uft alles doppelt.":"FHEMWEB attribute JavaScripts, otherwise everything runs twice.",
    "Wakeword im Browser":"Wake word in the browser",
    "H\u00f6rt \u00fcber das Mikrofon dieses Ger\u00e4ts. Braucht https und Chrome 137 oder neuer.":"Listens through this device's microphone. Requires https and Chrome 137 or newer.",
    "Dieser Browser hat keine Spracherkennung: Das Wakeword kann keine Befehle aufnehmen. Am besten Chrome verwenden.":"This browser has no speech recognition: the wake word cannot record commands. Chrome works best.",
    "Weitere Wakewords":"More wake words", "werden bei Auswahl aus dem Internet geladen":"downloaded from the internet when selected",
    "Suchen, z.B. Computer":"Search, e.g. Computer", "Empfindlichkeit":"Sensitivity", "Ganzes Wakeword verlangen":"Require the full wake word",
    "(\u201eJames\u201c allein reicht dann nicht)":"(\u201cJames\u201d alone is then not enough)", "Ger\u00e4usche ausfiltern":"Filter out noise",
    "(l\u00f6st nur aus, wenn jemand spricht)":"(only triggers when someone is speaking)",
    "Oft Fehlausl\u00f6sungen? Ein Wakeword aus zwei W\u00f6rtern w\u00e4hlen, z.B. \u201eHey James\u201c statt \u201eJames\u201c.":"Frequent false triggers? Choose a wake word with two words, e.g. \u201cHey James\u201d instead of \u201cJames\u201d.",
    "Display anlassen, solange zugeh\u00f6rt wird":"Keep the display on while listening", "Debug-Protokoll":"Debug log",
    "(schreibt mit, warum das Wakeword ausl\u00f6st)":"(records why the wake word triggers)", "Wakeword per ESP":"Wake word via ESP",
    "z.B. Atom Echo: der ESP erkennt das Wakeword und setzt in FHEM ein Reading.":"e.g. Atom Echo: the ESP detects the wake word and sets a reading in FHEM.",
    "Ausl\u00f6ser":"Trigger", "Ger\u00e4t leer = alle mit diesem Reading":"empty device = all with this reading",
    "Nur bei diesem Wert":"Only for this value", "leer = jeder Wert":"empty = any value", "z.B. wakeword_detected":"e.g. wakeword_detected",
    "Erkannter Text":"Recognized text", "geht an FHEM, Ger\u00e4t leer = diese FHEMWEB-Instanz":"to FHEM, empty = this instance",
    "Browser-Kennung anh\u00e4ngen":"Append browser ID", "(\u201elicht an [fw_id]\u201c)":"(\u201clight on [fw_id]\u201d)",
    "Sprachantworten":"Spoken responses", "Liest vor, was FHEM in dieses Reading schreibt.":"Reads aloud what FHEM writes to this reading.",
    "Antwort":"Response", "kommt von FHEM, Ger\u00e4t leer = diese FHEMWEB-Instanz":"from FHEM, empty = this instance", "TTS-Ausgabe":"TTS output",
    "Dieses Ger\u00e4t (Browser / Fully)":"This device (browser / Fully)", "\u00dcber FHEM (Reading)":"Via FHEM (reading)", "Ausgabe":"Output",
    "Text, den FHEM sprechen soll, Ger\u00e4t leer = diese FHEMWEB-Instanz":"spoken by FHEM, empty = this instance",
    "Aufnahme am PC":"Recording on the PC", "Einfach (empfohlen)":"Simple (recommended)",
    "Verst\u00e4rktes Signal, mehrere Versuche":"Amplified signal, several attempts", "Spracherkennung":"Speech recognition",
    "Google (Internet)":"Google (internet)", "Auf diesem Ger\u00e4t (ohne Internet)":"On this device (without internet)",
    "Antwort auf das Wakeword":"Reply to the wake word", "\u201eJa?\u201c sprechen":"Say \u201cYes?\u201d",
    "Kurzer Ton (schneller)":"Short tone (faster)", "Nichts, Mikrofon sofort \u00f6ffnen":"Nothing, open the microphone right away",
    "Pause nach \u201eJa?\u201c":"Pause after \u201cYes?\u201d", "Sprechdauer \u201eJa?\u201c (Fully)":"Duration of \u201cYes?\u201d (Fully)",
    "Satz fertig nach Stille":"Sentence ends after silence", "(noch keine Eintr\u00e4ge)":"(no entries yet)",
    "Text ist markiert, bitte selbst kopieren":"Text is selected, please copy it yourself",
    "\u201c gibt es in FHEM nicht.":"\u201d does not exist in FHEM.", "Nur Buchstaben, Ziffern, . und _":"Only letters, digits, . and _",
    "sowie - und /":"plus - and /", "\u2013 nicht \u00fcbernommen.":"\u2013 not applied.",
    "weitere, bitte genauer suchen":"more, please refine your search", "Nichts gefunden":"Nothing found",
    // Sprachsteuerung: Debug-Protokoll
    "SPRACHPAKET":"LANGUAGE PACK", "SPRACHPAKET Installation:":"LANGUAGE PACK installation:", "SPRACHPAKET Fehler:":"LANGUAGE PACK error:",
    "AUSGEL\u00d6ST":"TRIGGERED", "verworfen":"rejected", "Spitze":"peak", "| Dauer":"| duration", "ms | Mittel":"ms | average",
    "(Schwelle":"(threshold", "%) | Sprache":"%) | speech", "| Pegel":"| level", "| Grund:":"| reason:",
    "zu kurz oder unsicher":"too short or uncertain", "direkt nach Mikrofonstart":"right after microphone start", "keine Sprache":"no speech",
    "tiles Wakeword-Protokoll (":"tiles wake word log (", "Modell:":"Model:", ") | Empfindlichkeit:":") | sensitivity:", "| streng:":"| strict:",
    "| Filter:":"| filter:", "| Browser-Wakeword:":"| browser wake word:", "Mikro:":"Microphone:", "Pause davor":"pause before",
    "erste Sitzung":"first session", "Audio-R\u00fcckstau":"audio backlog", "Seite reagiert":"page responds", "ZEITEN ms":"TIMES ms",
    "Ansage Ende (":"announcement end (", "an Fully \u00fcbergeben":"handed to Fully", "Dauer gesch\u00e4tzt":"duration estimated",
    "keine Ausgabe":"no output", "alte Ausgabe hing noch":"previous output was still stuck", "(lokal)":"(local)",
    "Ansage h\u00f6rbar":"announcement audible", "gemeldet":"reported",
    "NOTBREMSE, Browser meldete kein Ende":"EMERGENCY STOP, browser reported no end", "speak() aufgerufen":"speak() called",
    "Ton Ende (":"tone end (", "kein Audio":"no audio", "NOTBREMSE, Ton nicht m\u00f6glich":"EMERGENCY STOP, tone not possible",
    "Ton gestartet":"tone started", "eigenes Signal/Satz":"own signal/sentence", "eigenes Signal/Dauer":"own signal/continuous",
    "Standardmikro/Satz":"default microphone/sentence", "Standardmikro/Dauer":"default microphone/continuous",
    "PEGEL nicht m\u00f6glich:":"LEVEL not possible:", "TAUB":"DEAF",
    "s nicht zugeh\u00f6rt (Sprachausgabe lief oder hing)":"s not listening (speech output was running or stuck)",
    "beendet, Mikro ging nicht auf":"ended, microphone did not open", "Ausgabe frei, dann Pause":"output free, then pause",
    "vom Browser beendet":"ended by browser", "vor Mikro":"before mic", "Ger\u00e4usch":"noise", "Sprache Ende":"speech end",
    "nicht verstanden":"not understood", "AUFNAHME ms ab Mikro offen":"RECORDING ms from mic open", "erster Text":"first text",
    "| letzte \u00c4nderung":"| last change", "kein Text":"no text", "lokal":"local", "| W\u00f6rter":"| words", "| Wiederholungen":"| repetitions",
    "gesendet":"sent", "zu":"closed", "| Warten auf Antwort nach Mikro zu":"| wait for response after mic closed", "| Versuch":"| attempt",
    "| Verlauf:":"| history:", "nichts geh\u00f6rt":"nothing heard", "| Weg:":"| path:", "(nicht verf\u00fcgbar)":"(not available)",
    "wie Tablet":"like tablet", "Tablet/Handy":"tablet/phone", "| Pegel max":"| level max", "dB, Ruhe":"dB, idle", "dB, gesprochen":"dB, spoken",
    "ms, Pausen":"ms, pauses", ", Verst\u00e4rkung x":", gain x", "| dB je 0,5 s:":"| dB per 0.5 s:", "Stille/Zeit um":"silence/time at",
    ", Browser antwortet nicht":", browser does not respond", ", Endergebnis":", final result", ", ohne Endergebnis":", without final result",
    "MIKRO OFFEN":"MIC OPEN", "Stille laut Pegel":"silence by level", "Sprechzeit abgelaufen":"speaking time over", "Mikro zu":"mic closed",
    ", keine Antwort":", no response", "unbekannt":"unknown", "Mikro angefordert":"mic requested",
    "AUSGEL\u00d6ST  durch ESP/FHEM:":"TRIGGERED  by ESP/FHEM:",
    // Debug und Sicherungen
    "Als Datei gespeichert":"Saved as file", "Assistent &amp; Debug":"Assistant &amp; debug",
    "Aufzeichnung und Skin-Sicherungen":"Recording and skin backups", "Debug-Aufzeichnung":"Debug recording", "Aufzeichnen":"Record",
    "(letzte 3 Minuten, bleibt beim Raumwechsel an)":"(last 3 minutes, stays on when changing rooms)", "Kachel-Schnappschuss":"Tile snapshot",
    "Debug-Paket exportieren":"Export debug package",
    "Das Paket enth\u00e4lt Ger\u00e4tenamen, Werte, Befehle und deine Skin-Einstellungen -":"The package contains device names, values, commands and your skin settings -",
    "keine Passw\u00f6rter. Gib es nur weiter, wenn du das m\u00f6chtest.":"no passwords. Only share it if you want to.",
    "Ladezeit-Messung":"Load time measurement", "Messen":"Measure",
    "(jeder Seitenaufruf wird protokolliert, ab dem n\u00e4chsten Laden)":"(every page load is logged, starting with the next one)",
    "Messwerte kopieren":"Copy measurements", "Skin-Sicherungen":"Skin backups", "Sicherung jetzt anlegen":"Create backup now",
    "Lade Sicherungen \u2026":"Loading backups \u2026",
    "Gesichert werden die Skin-Dateien (JS und CSS) nach":"The skin files (JS and CSS) are backed up to",
    ", die 15 neuesten S\u00e4tze bleiben.":", the 15 most recent sets are kept.",
    "Vor jedem Wiederherstellen wird der aktuelle Stand automatisch gesichert - das l\u00e4sst sich also immer zur\u00fcckdrehen.":"The current state is backed up automatically before every restore - so it can always be undone.",
    "\u2190 Zum Chat":"\u2190 To the chat", "l\u00e4uft \u00b7":"running \u00b7", "Eintr\u00e4ge \u00b7":"entries \u00b7",
    "FHEM-Events \u00b7":"FHEM events \u00b7", "Schnappsch\u00fcsse":"snapshots", "aus \u00b7":"off \u00b7",
    "Eintr\u00e4ge gespeichert":"entries saved", "Aufrufe gespeichert. Letzter:":"page loads saved. Last:", "- sichtbar nach":"- visible after",
    "Layouts (":"layouts (", "lange Aufgaben.":"long tasks.", "Keine Messwerte.":"No measurements.", "Kopieren:":"Copy:", "Gespeichert:":"Saved:",
    "Kachel antippen \u2026 (hier nochmal = abbrechen)":"Tap a tile \u2026 (again here = cancel)", "Schnappschuss:":"Snapshot:", "von Hand":"manual",
    "vor Wiederherstellen":"before restore", "vor \u00c4nderung":"before change", "Noch keine Sicherung vorhanden.":"No backup yet.",
    "Wiederherstellen":"Restore", "Sichere \u2026":"Backing up \u2026", "Gesichert":"Backed up", "Wirklich? Nochmal klicken":"Really? Click again",
    "Stelle wieder her \u2026":"Restoring \u2026", "Fertig - lade neu \u2026":"Done - reloading \u2026", "keine Antwort":"no response",
    // Claude-Chat
    "Sonnet 5.5 (Standard)":"Sonnet 5.5 (default)", "Opus 5.5 (st\u00e4rker, teurer)":"Opus 5.5 (stronger, more expensive)",
    "Haiku 5.5 (schnell, g\u00fcnstig)":"Haiku 5.5 (fast, inexpensive)", "\u00dcbersicht":"Overview", "Liste":"List", "Suche":"Search",
    "Seite":"Page", "Debug-Daten":"Debug data", "FHEM-Befehl":"FHEM command", "FHEM-Befehle":"FHEM commands", "CSS live testen":"Test CSS live",
    "Ger\u00e4t anlegen/\u00e4ndern":"Create/change device", "Dateien":"Files", "Datei lesen":"Read file", "Datei schreiben":"Write file",
    "/opt/fhem: Dateien":"/opt/fhem: files", "/opt/fhem: Datei lesen":"/opt/fhem: read file", "/opt/fhem: Datei schreiben":"/opt/fhem: write file",
    "Ausf\u00fchren (":"Run (", " anlegen/\u00e4ndern (":": create/change (", "L\u00e4uft \u2026":"Running \u2026", "Live testen":"Test live",
    "Alle ":"Run all ", " ausf\u00fchren":"", "Ablehnen":"Reject", "R\u00fcckg\u00e4ngig":"Undo", "Datei schreiben:":"Write file:",
    "Skin-Datei! Vorher wird gesichert - zur\u00fcck \u00fcber \u201eDebug &amp; Sicherungen\u201c.":"Skin file! It is backed up first - revert via \u201cDebug &amp; backups\u201d.",
    "Inhalt anzeigen (":"Show content (", "Zeilen)":"lines)", "Schreibe \u2026":"Writing \u2026", "Schreiben":"Write",
    "Neues Widget: FHEMWEB l\u00e4dt es erst nach einem FHEM-Neustart.":"New widget: FHEMWEB only loads it after a FHEM restart.",
    "Seite neu laden":"Reload page", "Frag mich etwas zu deinem FHEM.":"Ask me something about your FHEM.", "z.B.":"e.g.",
    "\u201eWie viele notify steuern Licht?\u201c":"\u201cHow many notifys control lights?\u201d",
    "\u201eBrauche ich daf\u00fcr ein DOIF?\u201c":"\u201cDo I need a DOIF for this?\u201d", "oder":"or",
    "\u201eWarum zappelt die Kachel X?\u201c":"\u201cWhy does tile X flicker?\u201d",
    "Lesen darf ich selbst. Jede \u00c4nderung zeige ich dir vorher - sie l\u00e4uft erst nach deinem OK.":"I can read on my own. I show you every change first - it only runs after your OK.",
    "Anhang (nach Neuladen weg)":"Attachment (gone after reload)",
    "Die Antwort fehlt (Verbindung unterbrochen oder Seite neu geladen).":"The answer is missing (connection interrupted or page reloaded).",
    "Nochmal versuchen":"Try again", "Erst die Karte best\u00e4tigen/ablehnen":"Confirm/reject the card first",
    "Nachricht an Claude \u2026":"Message to Claude \u2026", "Nachricht":"Message", "API-Key ung\u00fcltig (":"Invalid API key (",
    "Zu viele Anfragen / Limit erreicht:":"Too many requests / limit reached:",
    "Claude ist gerade \u00fcberlastet - bitte gleich nochmal.":"Claude is overloaded right now - please try again shortly.",
    "Claude bereitet vor:":"Claude is preparing:", "Claude schreibt \u2026":"Claude is writing \u2026",
    "Claude \u00fcberlegt \u2026":"Claude is thinking \u2026", "Claude denkt nach \u2026":"Claude is thinking \u2026",
    "Fehler im Datenstrom":"Error in the data stream", "Leere Antwort von Claude.":"Empty response from Claude.",
    "Antwort war zu lang und wurde abgeschnitten. Antwortl\u00e4nge in den Chat-Einstellungen (Zahnrad) erh\u00f6hen.":"The answer was too long and was cut off. Increase the answer length in the chat settings (gear).",
    "Gestoppt.":"Stopped.", "Liest:":"Reading:", "Wartet auf dein OK":"Waiting for your OK", "Keine Antwort mehr seit":"No response for",
    "s - Verbindung abgebrochen?":"s - connection lost?",
    "Keine Verbindung zu Claude (Internet/Netzwerk?).":"No connection to Claude (internet/network?).", "Stoppe \u2026":"Stopping \u2026",
    " \u00b7 seit ":" \u00b7 no data for ", " s keine Daten":" s", "Siehe Anh\u00e4nge.":"See attachments.", "Siehe Anhang.":"See attachment.",
    "H\u00f6chstens 6 Anh\u00e4nge pro Nachricht.":"At most 6 attachments per message.",
    ": PDF zu gro\u00df (max. 10 MB).":": PDF too large (max. 10 MB).", ": Datei zu gro\u00df (max. 2 MB).":": file too large (max. 2 MB).",
    ": Dieses Format kann ich nicht lesen (Bilder, PDF und Textdateien gehen).":": I cannot read this format (images, PDF and text files work).",
    ": Bild l\u00e4sst sich nicht lesen.":": image cannot be read.", "F\u00fchrt aus \u2026":"Executing \u2026", "F\u00fchrt aus":"Executing",
    "Einmalig:":"One-time setup:",
    "Damit ich antworten kann, brauche ich einen API-Key aus der Claude Console.":"To answer you, I need an API key from the Claude Console.",
    "Er bleibt nur in diesem Browser auf diesem Ger\u00e4t - nicht in FHEM. Setz dort am besten ein Ausgabenlimit.":"It stays only in this browser on this device - not in FHEM. It is best to set a spending limit there.",
    "API-Key":"API key", "Modell":"Model", "Antwortl\u00e4nge":"Answer length", "Kurz (sparsam)":"Short (economical)", "Mittel":"Medium",
    "Lang (Standard)":"Long (default)", "Sehr lang":"Very long",
    "(begrenzt die Tokens pro Antwort; zu knapp = Satz wird abgeschnitten)":"(limits the tokens per answer; too low = sentence gets cut off)",
    "Zugriff auf":"Access to",
    "(Widgets und Dateien lesen; schreiben nur mit deinem OK, vorher automatische Sicherung)":"(read widgets and files; write only with your OK, automatic backup first)",
    "(Konfiguration und Module lesen; schreiben nur mit deinem OK, vorher automatische Sicherung)":"(read configuration and modules; write only with your OK, automatic backup first)",
    "\u00dcbernehmen":"Apply", "Key l\u00f6schen":"Delete key", "Gro\u00df / kompakt":"Large / compact",
    "Fenster gro\u00df oder kompakt":"Window large or compact", "Neuer Chat":"New chat", "Stopp":"Stop",
    "Foto oder Datei anh\u00e4ngen":"Attach photo or file", "Debug &amp; Sicherungen":"Debug &amp; backups",
    "An: Verlauf bleibt erhalten (auch nach Neustart des Browsers). Aus: jedes \u00d6ffnen startet einen neuen Chat.":"On: the history is kept (even after restarting the browser). Off: every time you open it, a new chat starts.",
    "Chat merken":"Remember chat", "Gesperrter Befehl - nicht ausgef\u00fchrt.":"Blocked command - not executed.", "Wirklich ":"Really run ",
    " ausf\u00fchren?":"?"
  };
  function trHas(k) { return Object.prototype.hasOwnProperty.call(EN, k); }
  function T(s) {
    if(LANG != "en" || typeof s != "string") return s;
    if(Object.prototype.hasOwnProperty.call(trC, s)) return trC[s];
    return trC[s] = s.replace(/[^<>"]+/g, function(p){
      if(trHas(p)) return EN[p];
      var k = p.trim();
      return k && trHas(k) ? p.replace(k, function(){ return EN[k]; }) : p;
    });
  }
  function setLang() {                                   // einmal je Seitenaufbau, ein Wechsel laedt die Seite neu
    LANG = cfg.s.lang == "en" ? "en" : "de";
    document.documentElement.setAttribute("data-tl-lang", LANG);   // Texte im CSS
  }
  function dec(v) { return LANG == "en" ? String(v) : String(v).replace(".", ","); }          // Dezimalzeichen
  function dayMon(d, m) {                                // "29.12." bzw. "29 Dec"
    return LANG == "en" ? +d+" "+["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][m-1] : d+"."+m+".";
  }
  // Fehlertexte aus tiles_wakeword.js: fester Anfang, dahinter Name bzw. Code
  function errT(m) {
    ["Unbekanntes Wakeword:", "Wakeword-Download fehlgeschlagen (HTTP", "Wakeword-Download fehlgeschlagen (kein Internet?)"].forEach(function(k){
      if(m.indexOf(k) == 0) m = T(k)+m.slice(k.length); });
    return m;
  }
  // Ergebnisse im Claude-Chat: liegen auf Deutsch im Verlauf, hier nur fuer die Anzeige
  var RESEN = [
    [/^\[Ich habe deinen Befehlsblock ausgefuehrt\]\n/, "[I have run your command block]\n"], [/\n\nErgebnis: /, "\n\nResult: "],
    [/^Abgelehnt vom Benutzer\./, "Rejected by the user."], [/^abgebrochen vom Benutzer/, "cancelled by the user"],
    [/^abgebrochen \(nicht best(?:\u00e4|ae)tigt\)/, "cancelled (not confirmed)"],
    [/^Abgebrochen: Zugriff auf \/opt\/fhem ist aus\./, "Cancelled: access to /opt/fhem is off."], [/^Abgebrochen: Dateizugriff ist aus\./, "Cancelled: file access is off."],
    [/^Ungueltiger Pfad \(.*\)\./, "Invalid path (only relative file paths below /opt/fhem, no .. and no hidden folders)."],
    [/^Ungueltiger Dateiname \(.*\)\./, "Invalid file name (name without path only, text file)."], [/^Ungueltiger Name oder Typ\./, "Invalid name or type."],
    [/^Gesperrt: (\S+) sind im Chat nicht erlaubt\./, "Blocked: $1 are not allowed in the chat."],
    [/^Geschrieben: (.*) \((\d+) Bytes\)\./, "Written: $1 ($2 bytes)."], [/ Neue Datei\.$/, " New file."], [/ Vorherige Version gesichert \(/, " Previous version backed up ("],
    [/^CSS ist jetzt live aktiv \(nur bis zum Neuladen\)\. Der Benutzer sieht das Ergebnis\./, "CSS is now active live (only until reload)."],
    [/(^|: )Alle (\d+) Befehle ausgefuehrt, keine Fehler\./, "$1All $2 commands executed, no errors."], [/^Ausgefuehrt \(keine Ausgabe = OK\)\./, "Executed (no output = OK)."],
    [/^Ausgefuehrt\. Ausgabe:\n/, "Executed. Output:\n"],
    [/(^|: )Befehl (\d+) von (\d+) lieferte eine Ausgabe - danach abgebrochen(?: \((\d+) nicht ausgefuehrt\))?\.\nBefehl: (.*)\nAusgabe:\n/,
      function(m, p, k, n, r, c){ return p+"Command "+k+" of "+n+" returned output - stopped there"+(r ? " ("+r+" not executed)" : "")+".\nCommand: "+c+"\nOutput:\n"; }],
    [/FEHLER: keine Antwort von FHEM/, "ERROR: no response from FHEM"], [/^FEHLER:/, "ERROR:"], [/\(gek\u00fcrzt, (\d+) Zeichen\)$/, "(shortened, $1 characters)"]
  ];
  function resT(r) {
    if(LANG != "en" || typeof r != "string") return r;
    RESEN.forEach(function(x){ r = r.replace(x[0], x[1]); });
    return r;
  }

  // Bedien-Symbole aus FHEM: je Symbol eine Liste von FHEM-Iconnamen, der erste
  // gefundene wird verwendet (Suche \u00fcber iconPath). Nichts gefunden \u2192 eingebautes SVG.
  var FHEM_ICONS = {
    // menu: immer die eigenen 3 Striche (FHEM-Icons wie rc_MENU sind schlecht lesbar)
    pin:     ["control_pin", "pin"],
    pencil:  ["edit_numeric", "edit_settings"],
    sliders: ["edit_settings", "system_fhem"],
    grid:    ["edit_sort", "control_all_on_off"],
    check:   ["control_ok", "rc_OK", "rc_ok"],
    x:       ["control_x", "rc_EXIT", "rc_STOP"],
    chev:    ["control_arrow_down", "rc_DOWN"],
    left:    ["control_arrow_left", "rc_LEFT"],
    right:   ["control_arrow_right", "rc_RIGHT"],
    move:    ["control_arrow_turn_around", "edit_sort"],
    mic:     ["audio_mic"],
    vol:     ["audio_volume_high", "audio_volume_mid"],
    volx:    ["audio_volume_mute"],
    term:    ["edit_paste", "edit_copy"]
  };
  // Fertige Farbstile (Einstellung "Farbstil"): feste Farben je Hell-/Dunkel-Design statt der Regler.
  // hl = Hervorhebung eingeschalteter Geraete, solange dort keine eigene Farbe gewaehlt ist
  var PALS = {
    fhem: { n:"FHEM",
      light:{ bg:"#fbfae8", surface:"#fefef6", surface2:"#e1ebe2", fg:"#263e2e", muted:"#50604f", border:"rgba(38,62,46,.17)", accent:"#486a4f", hl:"#e6a33c" },
      dark: { bg:"#121914", surface:"#1a241d", surface2:"#27342a", fg:"#ecefdd", muted:"#a9b8a6", border:"rgba(225,235,226,.12)", accent:"#5c8f66", hl:"#e6a33c" },
      // weitere Hintergruende (Einstellungen pall/pald), "" = die beiden oben. Farben vom Gestaltungsentwurf der FHEM-Seite
      v:{ light:{ w:{ bg:"#f8f8f8", surface:"#ffffff", surface2:"#e1ebe2", fg:"#263e2e", muted:"#505652", border:"rgba(38,62,46,.17)", accent:"#486a4f", hl:"#e6a33c" } },
          dark: { c:{ bg:"#2b3831", surface:"#3a4a40", surface2:"#47594d", fg:"#eff9f1", muted:"#cbd9d0", border:"rgba(225,235,226,.16)", accent:"#6a9f75", hl:"#e6a33c" } } } }
  };
  // Farben des gewaehlten Farbstils fuer t = "light" | "dark" (undefined = eigene Farben)
  function palOf(s, t) {
    var p = PALS[s.pal], v = p && p.v && p.v[t];
    return p && (v && v[t == "dark" ? s.pald : s.pall] || p[t]);
  }
  var SWATCHES = ["#3d8bfd","#7950f2","#e64980","#f03e3e","#fd7e14",
                  "#f59f00","#40c057","#12b886","#15aabf","#868e96"];

  // Feinraster: 1 Kachel = SUB Teilspalten, Zeilenraster U px
  var SUB = 4, U = 5, MINW = 0.5, MAXW = 12, MINH = 60, MAXH = 800;
  var GRID = 48, MING = 6;   // Raster je Reihe: 48 Teile (Haelften, Drittel, Viertel, Sechstel, Achtel, Zwoelftel ...)
  var sd = {}, cfg, webName, room, saveTimer, lastDrag = 0, layoutQueued;
  var mqDark = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  var root   = function(){ return typeof FW_root == "string" ? FW_root : "/fhem"; };

  // Die letzten JS-Fehler immer merken (auch ohne Aufzeichnung) - fuer "Debug kopieren"
  var ERRS = [];
  window.addEventListener("error", function(e){
    if(e.target && e.target !== window && e.target.tagName) return;
    ERRS.push({ msg:String(e.message).slice(0, 300), src:(e.filename || "").replace(/^.*\//, "")+":"+e.lineno+":"+e.colno });
    if(ERRS.length > 20) ERRS.shift();
  }, true);

  // ---------------------------------------------------------------- Debug-Aufzeichnung
  // Nur aktiv, wenn eingeschaltet (Panel neben "Save config"). Ringpuffer der letzten 3 Minuten,
  // bleibt ueber Raumwechsel/Neuladen erhalten (sessionStorage). Export als Datei.
  var DBG = (function(){
    var KEY = "tl_dbg", BUF = "tl_dbg_buf", MAXN = 8000, MAXAGE = 180e3;
    var on = false, log = [], snaps = [], hooked = false, ro = null, mo = null, listeners = [];
    var ss = function(k, v){
      try {
        if(v === undefined) return sessionStorage.getItem(k);
        if(v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v);
      } catch(e) { return null; }
    };
    var cut = function(x, n){ x = x == null ? "" : String(x); return x.length > n ? x.slice(0, n)+"\u2026["+x.length+"]" : x; };
    var trim = function(){
      var lim = Date.now() - MAXAGE, i = 0;
      while(i < log.length && log[i].t < lim) i++;
      if(i) log.splice(0, i);
      if(log.length > MAXN) log.splice(0, log.length - MAXN);
    };
    var notify = function(){ listeners.forEach(function(f){ try { f(); } catch(e) {} }); };
    var add = function(k, o){
      if(!on) return;
      o = o || {}; o.t = Date.now(); o.k = k; log.push(o);
      if(log.length % 64 == 0) trim();
      notify();
    };
    var desc = function(el){
      if(!el || !el.tagName) return "";
      var tr = el.closest ? el.closest("tr.tl-tile") : null, d = el.tagName.toLowerCase();
      if(el.id) d += "#"+el.id;
      else if(typeof el.className == "string" && el.className.trim()) d += "."+el.className.trim().split(/\s+/).slice(0, 3).join(".");
      var inf = el.getAttribute && el.getAttribute("informId");
      if(inf) d += "[informId="+inf+"]";
      return (tr ? "["+tr.getAttribute("data-dev")+"] " : "")+d;
    };
    var persist = function(){
      if(!on) return;
      trim();
      var j = JSON.stringify({ log:log, snaps:snaps });
      while(j.length > 3e6 && log.length > 100) { log.splice(0, log.length >> 1); j = JSON.stringify({ log:log, snaps:snaps }); }
      ss(BUF, j);
    };
    // FHEM-Events: fhemweb.js ruft FW_doUpdate fuer jede Longpoll-/Websocket-Nachricht
    var hookPoll = function(){
      if(typeof window.FW_doUpdate != "function" || window.FW_doUpdate._tl) return;
      var orig = window.FW_doUpdate;
      var w = function(evt){
        if(on) try {
          var txt = "";
          if(evt && typeof evt.data == "string") txt = evt.data;                      // Websocket
          else if(window.FW_pollConn && typeof FW_pollConn.responseText == "string")  // HTTP-Longpoll
            txt = FW_pollConn.responseText.substring(window.FW_longpollOffset || 0);
          txt.split("\n").forEach(function(l){
            if(l.charAt(0) != "[") return;
            try { var d = JSON.parse(l); add("ev", { id:d[0], v:cut(d[1], 160), n:(d[2] || "").length }); } catch(e) {}
          });
        } catch(e) {}
        return orig.apply(this, arguments);
      };
      w._tl = 1;
      window.FW_doUpdate = w;
      var c = window.FW_pollConn;
      if(c) { if(c.onmessage === orig) c.onmessage = w; if(c.onreadystatechange === orig) c.onreadystatechange = w; }
    };
    var hook = function(){
      if(hooked) return;
      hooked = true;
      window.addEventListener("error", function(e){
        var tg = e.target;
        if(tg && tg !== window && tg.tagName) {                // Datei nicht geladen (Bild, Skript, CSS)
          add("load", { el:tg.tagName.toLowerCase(), src:cut(tg.src || tg.href || "", 200) }); return;
        }
        add("err", { msg:cut(e.message, 400), src:(e.filename || "").replace(/^.*\//, "")+":"+e.lineno+":"+e.colno,
                     st:cut(e.error && e.error.stack, 1200) });
      }, true);
      window.addEventListener("unhandledrejection", function(e){ add("err", { msg:"Promise: "+cut(e.reason && (e.reason.stack || e.reason), 800) }); });
      ["error", "warn"].forEach(function(l){
        var o = console[l];
        console[l] = function(){
          try { add("con", { l:l, msg:cut([].slice.call(arguments).map(function(a){
            return typeof a == "string" ? a : (a && a.stack) || (function(){ try { return JSON.stringify(a); } catch(x) { return String(a); } })();
          }).join(" "), 600) }); } catch(e) {}
          return o.apply(console, arguments);
        };
      });
      if(typeof window.FW_cmd == "function") {
        var oc = window.FW_cmd;
        window.FW_cmd = function(arg, cb){
          var c0 = String(arg).replace(/^.*?cmd=/, ""), t0 = Date.now(), a = [].slice.call(arguments);
          try { c0 = decodeURIComponent(c0.replace(/&XHR=1.*$/, "").replace(/\+/g, " ")); } catch(e) {}
          add("cmd", { c:cut(c0, 240) });
          if(typeof cb == "function") a[1] = function(r){ add("res", { c:cut(c0, 60), ms:Date.now() - t0, r:cut(r, 300) }); return cb.apply(this, arguments); };
          return oc.apply(this, a);
        };
      }
      if(typeof window.FW_queryValue == "function") {
        var oq = window.FW_queryValue;
        window.FW_queryValue = function(c){ add("qry", { c:cut(c, 240) }); return oq.apply(this, arguments); };
      }
      if(window.jQuery) jQuery(document).ajaxError(function(e, x, o){ add("httperr", { url:cut(o && o.url, 200), st:x && x.status, tx:cut(x && x.statusText, 80) }); });
      ["click", "contextmenu"].forEach(function(t){
        document.addEventListener(t, function(e){ add("ui", { a:t, el:desc(e.target), x:e.clientX, y:e.clientY }); }, true);
      });
      window.addEventListener("resize", function(){ add("win", { w:innerWidth, h:innerHeight }); });
      document.addEventListener("visibilitychange", function(){ add("vis", { s:document.visibilityState }); if(document.hidden) persist(); });
      window.addEventListener("pagehide", persist);
      try {
        new PerformanceObserver(function(l){
          l.getEntries().forEach(function(en){ add("slow", { ms:Math.round(en.duration) }); });
        }).observe({ entryTypes:["longtask"] });
      } catch(e) {}
      hookPoll();
      setInterval(function(){ if(on) { hookPoll(); persist(); } }, 5000);
    };
    // Kacheln: Groessen- und Klassenwechsel (das "Zappeln")
    var watchTiles = function(){
      if(!on || typeof ResizeObserver != "function") return;
      if(!ro) ro = new ResizeObserver(function(es){
        es.forEach(function(en){
          var t = en.target, r = t.getBoundingClientRect(), w = Math.round(r.width), h = Math.round(r.height), o = t._tlDbgS;
          if(o && o[0] == w && o[1] == h) return;
          t._tlDbgS = [w, h];
          add("size", { dev:t.getAttribute("data-dev"), w:w, h:h, ow:o ? o[0] : null, oh:o ? o[1] : null });
        });
      });
      if(!mo) {
        mo = new MutationObserver(function(ms){
          ms.forEach(function(m){
            if(m.type == "attributes") {
              var a = (m.oldValue || "").split(/\s+/), b = (m.target.getAttribute("class") || "").split(/\s+/);
              var pl = b.filter(function(c){ return /^tl-/.test(c) && a.indexOf(c) < 0; }), mi = a.filter(function(c){ return /^tl-/.test(c) && b.indexOf(c) < 0; });
              if(pl.length || mi.length) add("cls", { el:desc(m.target), "+":pl.join(" "), "-":mi.join(" ") });
            } else if(m.addedNodes.length || m.removedNodes.length) {
              var inf = m.target.closest && m.target.closest("[informId]");
              if(inf && m.target === inf) add("dom", { el:desc(inf), add:m.addedNodes.length, rem:m.removedNodes.length, len:(inf.innerHTML || "").length });
            }
          });
        });
      }
      var box = document.querySelector(".tl-groups");
      if(box && !box._tlDbgMo) {
        box._tlDbgMo = 1;
        mo.observe(box, { subtree:true, attributes:true, attributeFilter:["class"], attributeOldValue:true, childList:true });
      }
      [].forEach.call(document.querySelectorAll(".tl-groups tr.tl-tile"), function(t){
        if(t._tlDbgRo) return;
        t._tlDbgRo = 1; ro.observe(t);
      });
    };
    var start = function(){
      hook();
      add("page", { url:location.pathname+location.search+location.hash, w:innerWidth, h:innerHeight, dpr:window.devicePixelRatio,
                    ver:(window.tl && tl.ver) || "" });
      if(document.readyState != "loading") watchTiles();
    };
    // beim Laden: war die Aufzeichnung an, sofort weiter (auch Fehler beim Seitenaufbau)
    if(ss(KEY) == "1") {
      on = true;
      try { var o = JSON.parse(ss(BUF) || "{}"); log = o.log || []; snaps = o.snaps || []; } catch(e) {}
      start();
    }
    return {
      on: function(){ return on; },
      set: function(v){
        if(v == on) return;
        on = !!v; ss(KEY, on ? "1" : null);
        if(on) { start(); add("dbg", { s:"an" }); } else { ss(BUF, null); }
        notify();
      },
      add: add, cut: cut, desc: desc, watchTiles: watchTiles, persist: persist,
      clear: function(){ log = []; snaps = []; ss(BUF, null); notify(); },
      snap: function(o){ snaps.push(o); if(snaps.length > 20) snaps.shift(); add("snap", { dev:o.dev }); },
      data: function(){ trim(); return { log:log, snaps:snaps }; },
      listen: function(f){ listeners.push(f); return function(){ listeners = listeners.filter(function(x){ return x !== f; }); }; }
    };
  })();
  var params = function(){ return typeof FW_urlParams == "object" ? FW_urlParams : {}; };

  // ---------------------------------------------------------------- Icons
  var P = {
    pin:    '<path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>',
    pencil: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    sliders:'<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
    grid:   '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/>'+
            '<rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    check:  '<path d="M20 6 9 17l-5-5"/>',
    menu:   '<path d="M3 6h18M3 12h18M3 18h18"/>',
    x:      '<path d="M18 6 6 18M6 6l12 12"/>',
    chev:   '<path d="m6 9 6 6 6-6"/>',
    left:   '<path d="m15 18-6-6 6-6"/>',
    right:  '<path d="m9 18 6-6-6-6"/>',
    move:   '<path d="m5 9-3 3 3 3M9 5l3-3 3 3M15 19l-3 3-3-3M19 9l3 3-3 3M2 12h20M12 2v20"/>',
    mic:    '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M19 10v2a7 7 0 0 1-14 0v-2M12 19v3"/>',
    vol:    '<path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>',
    volx:   '<path d="M11 5 6 9H2v6h4l5 4z"/><path d="m22 9-6 6M16 9l6 6"/>',
    eye:    '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
    eyeoff: '<path d="M9.9 5.2A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-2.2 3.2M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2M2 2l20 20"/>',
    'm-flame': '<path d="M12 22c3.9 0 7-2.9 7-7 0-3.6-2.4-5.6-3.6-8.6-.9 1.9-1.9 2.8-3 3 0-3-1.3-5.4-3.4-7.4.2 4.2-4 6.3-4 12 0 4.6 3.1 8 7 8Z"/>',
    'm-washer': '<rect x="4" y="2" width="16" height="20" rx="2"/><circle cx="12" cy="13" r="5"/><path d="M8 6h.01M11 6h3"/>',
    'm-sofa': '<path d="M4 11V8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v3"/><path d="M2 13a2 2 0 0 1 4 0v2h12v-2a2 2 0 0 1 4 0v5H2Z"/><path d="M5 18v2M19 18v2"/>',
    'm-utensils': '<path d="M4 2v7a3 3 0 0 0 6 0V2M7 2v20M18 22V2c-2.5 1-4 4-4 8h4"/>',
    'm-monitor': '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
    'm-pot': '<path d="M2 10h20M5 10v8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-8M9 6.5c0-1 1-1.5 1-3M14 6.5c0-1 1-1.5 1-3"/>',
    'm-bath': '<path d="M2 12h20v3a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5Z"/><path d="M6 12V5a2 2 0 0 1 4 0M7 20l-1 2M17 20l1 2"/>',
    'm-leaf': '<path d="M11 20A7 7 0 0 1 4 13C4 7 9 4 20 4c0 11-3 16-9 16Z"/><path d="M4 20c4-6 8-9 12-11"/>',
    'm-bed': '<path d="M2 20V6M2 16h20v4M22 16v-4a3 3 0 0 0-3-3h-9v7"/><circle cx="6" cy="11.5" r="2"/>',
    'm-smile': '<circle cx="12" cy="12" r="9"/><path d="M8.5 14a4 4 0 0 0 7 0M9 9.5h.01M15 9.5h.01"/>',
    'm-door': '<path d="M5 22V3a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v19M2 22h20M15 12h.01"/>',
    'm-sun': '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    'm-bolt': '<path d="M13 2 4 14h7l-1 8 9-12h-7Z"/>',
    'm-cpu': '<rect x="5" y="5" width="14" height="14" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/>',
    'm-battery': '<rect x="2" y="7" width="17" height="10" rx="2"/><path d="M22 11v2M6 10v4M10 10v4"/>',
    'm-radio': '<circle cx="12" cy="12" r="2"/><path d="M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8"/>',
    'm-flow': '<circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><circle cx="18" cy="6" r="2.5"/><path d="M6 8.5V12a3 3 0 0 0 3 3h6.5M8.5 6h7"/>',
    'm-bell': '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0"/>',
    'm-chart': '<path d="M3 3v18h18"/><path d="m7 15 4-4 3 3 5-6"/>',
    'm-flask': '<path d="M9 2h6M10 2v6L4 19a2 2 0 0 0 1.8 3h12.4a2 2 0 0 0 1.8-3L14 8V2M7 15h10"/>',
    'm-window': '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 12h18M12 3v18"/>',
    'm-palette': '<path d="M12 21a9 9 0 1 1 9-9c0 2.2-1.8 3-3.5 3H15a2 2 0 0 0-1.4 3.4c.6.6.4 2.6-1.6 2.6Z"/><circle cx="7.5" cy="11" r="1"/><circle cx="11" cy="7" r="1"/><circle cx="16" cy="8.5" r="1"/>',
    'm-gauge': '<path d="m12 14 4-4"/><path d="M3.3 19a10 10 0 1 1 17.4 0"/>',
    'm-code': '<path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/>',
    'm-inbox': '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.7 1.1Z"/>',
    'm-chat': '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1.1-4.6A8 8 0 1 1 21 12Z"/><path d="M8.5 12h.01M12 12h.01M15.5 12h.01"/>',
    'm-send': '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
    'm-plus': '<path d="M12 5v14M5 12h14"/>',
    'm-gear': '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/>',
    'm-clip': '<path d="M12 5v14M5 12h14"/>',
    'm-newchat': '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    'm-file': '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/>',
    'm-max': '<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>',
    'm-min': '<path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/>',
    'm-layers': '<path d="m12 2 10 5-10 5L2 7Z"/><path d="m2 12 10 5 10-5M2 17l10 5 10-5"/>',
    'm-save': '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z"/><path d="M17 21v-8H7v8M7 3v5h8"/>',
    'm-file': '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6M8 13h8M8 17h6"/>',
    'm-book': '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V2H6.5A2.5 2.5 0 0 0 4 4.5Z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/>',
    'm-activity': '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
    'm-bulb': '<path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2Z"/>',
    'm-wrench': '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9l-3.8 3.8Z"/>',
    'm-home': '<path d="m3 10 9-7 9 7v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><path d="M9 22V12h6v10"/>',
    'h-temp':  '<path d="M14 14.8V4.5a2.5 2.5 0 0 0-5 0v10.3a4.5 4.5 0 1 0 5 0Z"/>',
    'h-drop':  '<path d="M12 2.7 17.7 8.4a8 8 0 1 1-11.4 0Z"/>',
    'h-wind':  '<path d="M9.6 4.6A2 2 0 1 1 11 8H2M12.6 19.4A2 2 0 1 0 14 16H2M17.7 7.7A2.5 2.5 0 1 1 19.5 12H2"/>',
    'h-plug':  '<path d="M9 2v6M15 2v6M6 8h12v3a6 6 0 0 1-12 0ZM12 17v5"/>',
    'h-car':   '<path d="M3 17v-5l2-6h14l2 6v5Z"/><path d="M3 12h18M6 17v2M18 17v2"/>',
    'h-lock':  '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    'h-user':  '<circle cx="12" cy="7" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    'h-euro':  '<path d="M18 6a7 7 0 1 0 0 12M3 10h10M3 14h10"/>',
    'h-clock': '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    'h-pv': '<path d="M5 10h14l3 10H2Z"/><path d="M3.6 15h16.8M9.5 10 8 20M14.5 10 16 20"/><path d="M8.5 6a3.5 3.5 0 0 1 7 0M12 1v.01M5.5 3l.8.8M18.5 3l-.8.8"/>',
    'h-grid': '<path d="M8 22 11 2h2l3 20M5 7h14M4 12h16M9 17h6M9.5 12l5.5 5M14.5 12 9 17"/>',
    'h-charge': '<rect x="2" y="7" width="17" height="10" rx="2"/><path d="M22 11v2M11.5 8.8 8 12.5h5l-3.5 3"/>',
    'h-wallbox': '<path d="M4 21V5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v16M2 21h15"/><path d="m10 7-2.5 4.5h4L9 16"/><path d="M15 12h2a2 2 0 0 1 2 2v2a1.5 1.5 0 0 0 3 0V9l-3-3"/>',
    'h-heatpump': '<rect x="2" y="4" width="20" height="15" rx="2"/><circle cx="9" cy="11.5" r="4.5"/><path d="M9 7v9M4.5 11.5h9M17 8h2M17 11.5h2M17 15h2M5 19v2M19 19v2"/>',
    'h-radiator': '<rect x="4" y="5" width="4" height="14" rx="2"/><rect x="10" y="5" width="4" height="14" rx="2"/><rect x="16" y="5" width="4" height="14" rx="2"/><path d="M2 9h2M8 9h2M14 9h2M20 9h2M8 15h2M14 15h2"/>',
    'h-boiler': '<rect x="6" y="2" width="12" height="17" rx="4"/><path d="M9 19v3M15 19v3M6 11c2-1.5 4 1.5 6 0s4-1.5 6 0"/>',
    'h-tap': '<path d="M3 11h9a5 5 0 0 1 5 5h-4a1 1 0 0 0-1-1H3ZM9 11V6M5 6h8"/><path d="M15 19.5v2"/>',
    'h-gas': '<circle cx="12" cy="13" r="9"/><path d="M12 18a3 3 0 0 0 3-3c0-1.8-1.3-2.7-2-4.5-2 1.2-4 2.5-4 4.5a3 3 0 0 0 3 3ZM9 1h6"/>',
    'h-fan': '<circle cx="12" cy="12" r="1.5"/><path d="M12 10.5C9 8 9 3 12.5 3S16 8 12 10.5ZM13.5 12c2.5-3 7.5-3 7.5.5S16 16 13.5 12ZM12 13.5c3 2.5 3 7.5-.5 7.5S8 16 12 13.5ZM10.5 12C8 15 3 15 3 11.5S8 8 10.5 12Z"/>',
    'h-snow': '<path d="M12 2v20M3.3 7l17.4 10M20.7 7 3.3 17M9.5 3.5 12 6l2.5-2.5M9.5 20.5 12 18l2.5 2.5"/>',
    'h-umbrella': '<path d="M2 12a10 10 0 0 1 20 0ZM12 12v7a2 2 0 0 0 4 0M12 2v0"/>',
    'h-sunrise': '<path d="M6 18a6 6 0 0 1 12 0M2 18h2M20 18h2M4.9 10.9l1.4 1.4M19.1 10.9l-1.4 1.4M2 22h20M12 9V2M8.5 5.5 12 2l3.5 3.5"/>',
    'h-sunset': '<path d="M6 18a6 6 0 0 1 12 0M2 18h2M20 18h2M4.9 10.9l1.4 1.4M19.1 10.9l-1.4 1.4M2 22h20M12 2v7M8.5 5.5 12 9l3.5-3.5"/>',
    'h-blind': '<path d="M3 3h18M5 3v13h14V3M5 7.3h14M5 11.6h14M12 16v4"/><circle cx="12" cy="21" r="1"/>',
    'h-garage': '<path d="M3 21V9l9-6 9 6v12M7 21V12h10v9M7 15h10M7 18h10"/>',
    'h-motion': '<circle cx="13" cy="4" r="2"/><path d="m7 21 3-6-2-3 1-5 4 1 2 3 4 1M10 15l4 2 1 5M9 7 5 9v4"/>',
    'h-shield': '<path d="M12 22c5-2 8-5 8-10V5l-8-3-8 3v7c0 5 3 8 8 10Z"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
    'h-smoke': '<path d="M12 3 2 21h20Z"/><path d="M12 10v5M12 18v.01"/>',
    'h-camera': '<path d="M4 7h3l2-3h6l2 3h3a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z"/><circle cx="12" cy="13" r="4"/>',
    'h-trash': '<path d="M3 6h18M8 6V3h8v3M5 6l1 15h12l1-15M10 11v6M14 11v6"/>',
    'h-mail': '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m2 7 10 7L22 7"/>',
    'h-calendar': '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 10h18M8 2v4M16 2v4"/>',
    'h-phone': '<path d="M5 2h4l2 6-3 2a13 13 0 0 0 6 6l2-3 6 2v4a3 3 0 0 1-3 3C10 21 3 14 2 5a3 3 0 0 1 3-3Z"/>',
    'h-wifi': '<path d="M2 9a15 15 0 0 1 20 0M5.5 12.8a10 10 0 0 1 13 0M9 16.4a5 5 0 0 1 6 0M12 20v.01"/>',
    'h-server': '<rect x="3" y="3" width="18" height="7" rx="2"/><rect x="3" y="14" width="18" height="7" rx="2"/><path d="M7 6.5v.01M7 17.5v.01"/>',
    'h-music': '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    'h-mower': '<path d="M3 16v-3a6 6 0 0 1 6-6h6l6 5v4Z"/><circle cx="7" cy="17" r="3"/><circle cx="18" cy="18" r="2"/><path d="M2 22h20"/>',
    'h-vacuum': '<circle cx="12" cy="12" r="9.5"/><circle cx="12" cy="9" r="2.5"/><path d="M4 16.5h16"/>',
    'h-pool': '<path d="M2 16c2 0 2 1.5 5 1.5S10 16 12 16s2 1.5 5 1.5S20 16 22 16M2 21c2 0 2 1.5 5 1.5S10 21 12 21s2 1.5 5 1.5S20 21 22 21M8 14V5a2.5 2.5 0 0 1 5 0M16 14V5a2.5 2.5 0 0 1 5 0M8 9h8"/>',
    'h-tree': '<path d="M12 22v-6M12 2 6 9h3l-4 7h14l-4-7h3Z"/>',
    'h-pet': '<circle cx="5" cy="11" r="2"/><circle cx="9.5" cy="6" r="2"/><circle cx="14.5" cy="6" r="2"/><circle cx="19" cy="11" r="2"/><path d="M12 12c-3 0-6 4-5.5 6.5S10 20 12 20s5 1.5 5.5-1.5S15 12 12 12Z"/>',
    'h-heart': '<path d="M12 21C5 16 2 12.5 2 8.5A5.5 5.5 0 0 1 12 5.5 5.5 5.5 0 0 1 22 8.5C22 12.5 19 16 12 21Z"/>',
    'h-left':  '<path d="m15 5-7 7 7 7"/>',
    'h-right': '<path d="m9 5 7 7-7 7"/>',
    'h-up':    '<path d="M12 19V5M6 11l6-6 6 6"/>',
    'h-del':   '<path d="M18 6 6 18M6 6l12 12"/>',
    'h-down':  '<path d="M12 5v14M6 13l6 6 6-6"/>',
    'w-sun':   '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    'w-moon':  '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z"/>',
    'w-cloud': '<path d="M17.5 19H8a6 6 0 1 1 5.7-7.9A4.5 4.5 0 1 1 17.5 19Z"/>',
    'w-pcloud':'<path d="M12 2v2M4.9 4.9l1.4 1.4M20 12h2M17.7 6.3l1.4-1.4M15.9 12.7A4 4 0 0 0 9 8.5"/><path d="M13 22H7a5 5 0 1 1 4.6-7A3.5 3.5 0 1 1 13 22Z"/>',
    'w-rain':  '<path d="M17.5 15H8a6 6 0 1 1 5.7-7.9A4.5 4.5 0 1 1 17.5 15Z"/><path d="M8 19l-1 3M12 19l-1 3M16 19l-1 3"/>',
    'w-snow':  '<path d="M17.5 15H8a6 6 0 1 1 5.7-7.9A4.5 4.5 0 1 1 17.5 15Z"/><path d="M8 19h.01M12 19h.01M16 19h.01M10 22h.01M14 22h.01"/>',
    'w-storm': '<path d="M17.5 15H8a6 6 0 1 1 5.7-7.9A4.5 4.5 0 1 1 17.5 15Z"/><path d="m13 15-3 4h4l-3 4"/>',
    'w-fog':   '<path d="M17.5 13H8a6 6 0 1 1 5.7-7.9A4.5 4.5 0 1 1 17.5 13Z"/><path d="M4 17h16M6 21h12"/>',
    reset:  '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
    fsin:   '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>',
    fsout:  '<path d="M8 3v3a2 2 0 0 1-2 2H3M21 8h-3a2 2 0 0 1-2-2V3M3 16h3a2 2 0 0 1 2 2v3M16 21v-3a2 2 0 0 1 2-2h3"/>',
    term:   '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3M13 15h4"/>'
  };
  function ic(n) {
    return '<span class="tl-iw" data-ic="'+n+'" aria-hidden="true">'+
           '<svg class="jssvg tl-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" '+
           'stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'+P[n]+'</svg></span>';
  }

  // FHEM-Icons per CSS-Maske einsetzen (f\u00e4rbbar), Ergebnis im Browser zwischenspeichern
  function iconCss(map) {
    var css = "";
    for(var k in map) {
      var u = 'url("'+map[k]+'") center / contain no-repeat';
      css += '.tl-iw[data-ic="'+k+'"]>svg{display:none}'+
             '.tl-iw[data-ic="'+k+'"]::after{content:"";position:absolute;inset:0;'+
             'background:currentColor;-webkit-mask:'+u+';mask:'+u+'}\n';
    }
    $("#tl-iconcss").remove();
    $("head").append('<style id="tl-iconcss">'+css+'</style>');
  }
  function loadFhemIcons(cb) {                         // cb: Symbole stehen fest (aus dem Speicher oder frisch geladen)
    cb = cb || function(){};
    if(!cfg.s.fhemIcons) { iconCss({}); cb(); return; }
    var cached = {};
    try { cached = JSON.parse(localStorage.getItem("tl_icons") || "{}"); } catch(e) {}
    iconCss(cached);                                   // sofort, ohne Flackern
    // Ergebnis gilt 7 Tage: sonst fragt jede Seite FHEM erneut nach allen Icons (auch nach den
    // nicht vorhandenen - die bremsen FHEM bei jedem Raumwechsel). Neu geprueft wird auch nach
    // "Speichern" in den Einstellungen.
    var t0 = 0, has = false;
    try { t0 = +localStorage.getItem("tl_icons_t") || 0; has = localStorage.getItem("tl_icons") !== null; } catch(e) {}
    if(has && Date.now() - t0 < 7*864e5) { cb(); return; }
    var found = {}, keys = Object.keys(FHEM_ICONS), open = keys.length;
    var done = function(){
      if(--open) return;
      iconCss(found);
      ls("tl_icons", JSON.stringify(found));
      ls("tl_icons_t", String(Date.now()));
      cb();
    };
    keys.forEach(function(k){
      var names = FHEM_ICONS[k], i = 0;
      var next = function(){
        if(i >= names.length) return done();
        var url = root()+"/icons/"+encodeURIComponent(names[i++]);
        var img = new Image();
        img.onload  = function(){ found[k] = url; done(); };
        img.onerror = next;
        img.src = url;
      };
      next();
    });
  }
  function esc(s) {
    return String(s == undefined ? "" : s).replace(/[&<>"']/g, function(c){
      return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]; });
  }

  var WAVES = '<span class="tl-wv" aria-hidden="true"><i></i><i></i><i></i></span>';   // Sprachsteuerung: Knopf

  // ---------------------------------------------------------------- Slider
  // FHEMs Slider misst seine Breite nur einmal und rechnet Mausbewegungen in Pixel um.
  // In Kacheln, die ihre Breite aendern (oder per Zoom eingepasst werden), stimmt das nicht
  // mehr -> wir legen einen echten <input type=range> darueber. Er liest den Wert aus dem
  // FHEM-Slider (auch bei Longpoll-Updates) und sendet ueber FHEMs eigenen Befehl.
  function sliderArgs(a) {
    if(!a || !a.length) return null;
    var p = null;
    if(a[0] == "slider" && a.length >= 4)
      p = { min:+a[1], stp:+a[2], max:+a[3], flt:a[4] == "1" };
    if(!p || isNaN(p.min) || isNaN(p.max) || p.max == p.min) return null;
    if(!(p.stp > 0)) p.stp = 1;
    return p;
  }
  function enhanceSlider(w, a, cmd) {
    var p = sliderArgs(a);
    if(!p || !w || w._tlRng) return;
    var sh = $(w).find(".slider > .handle")[0];
    if(!sh) return;
    var dp = p.flt ? (String(p.stp).split(".")[1] || "").length : 0;
    var box = $('<span class="tl-rng">'+                     // Farbe der Schiene (Helligkeit, Farbton ...): CSS, Klasse colorpicker_*
                T('<input type="range" aria-label="Wert"><output></output><span class="tl-bub"></span></span>'));
    var inp = box.children("input")[0], out = box.children("output")[0], bub = box.children(".tl-bub")[0];
    inp.min = p.min; inp.max = p.max; inp.step = p.stp;
    w._tlRng = inp;
    $(w).addClass("tl-hasrng").append(box);
    var fmt = function(v){ return p.flt ? (+v).toFixed(dp) : String(Math.round(+v)); };
    var busy = false;
    var show = function(v){
      var f = Math.max(0, Math.min(1, (v - p.min)/(p.max - p.min)));
      box[0].style.setProperty("--f", f.toFixed(4));
      var cp = w.parentNode;                             // HSV: die Saettigung zeigt den gewaehlten Farbton
      if(cp && cp.classList && cp.classList.contains("colorpicker") && w.classList.contains("colorpicker_hue"))
        cp.style.setProperty("--tl-h", Math.round(f*360));
      var t = fmt(v);
      out.textContent = t; bub.textContent = t;
      box.toggleClass("tl-long", t.length > 3);          // lange Werte im Knopf kleiner schreiben
    };
    var cur = function(){ var v = parseFloat(sh.textContent); return isNaN(v) ? p.min : v; };
    var sync = function(){ if(busy) return; inp.value = cur(); show(+inp.value); };
    sync();
    Promise.resolve().then(sync);                        // colorpicker setzt Klassen und Werte erst nach dem Erzeugen
    if(window.MutationObserver)
      new MutationObserver(sync).observe(sh, { childList:true, characterData:true, subtree:true });
    // widgetList setzt Werte am versteckten Feld statt am Slider -> weiterreichen
    var hid = $(w).children("input[type=hidden][name^=val]")[0];
    if(hid) hid.setValueFn = function(v){ if(v != undefined && w.setValueFn) w.setValueFn(String(v)); };
    var rt;
    var release = function(){ clearTimeout(rt); rt = setTimeout(function(){ busy = false; sync(); }, 400); };
    // Wert-Ballon ueber dem Knopf: beim Beruehren/Ziehen (Finger: hoeher, weil der Finger den Knopf
    // verdeckt; bleibt kurz stehen), mit der Maus zusaetzlich beim Darueberfahren (per CSS)
    var bt;
    var act = function(on, touch){
      clearTimeout(bt);
      if(on) box.addClass("tl-act").toggleClass("tl-touch", !!touch);
      else bt = setTimeout(function(){ box.removeClass("tl-act tl-touch"); }, touch ? 700 : 150);
    };
    // echte Listener statt jQuery: der HSV-Dialog verwendet seine Slider nach dem Schliessen wieder,
    // jQuery entfernt seine Handler dabei
    var on = function(evs, fn){ evs.split(" ").forEach(function(n){ inp.addEventListener(n, fn, n == "touchstart" ? { passive:true } : false); }); };
    on("pointerdown", function(e){ act(true, e.pointerType == "touch"); });
    on("pointerup pointercancel", function(e){ act(false, e.pointerType == "touch"); });
    on("touchstart", function(){ act(true, true); });
    on("touchend touchcancel", function(){ act(false, true); });
    on("blur", function(){ act(false); });
    on("pointerdown mousedown touchstart", function(e){ busy = true; e.stopPropagation(); });
    on("pointerup touchend blur", release);
    on("input", function(){ busy = true; show(+inp.value); });
    on("change", function(){
      var v = fmt(inp.value);
      busy = false;
      if(w.setValueFn) try { w.setValueFn(v); } catch(e) {}   // Original + verstecktes Feld
      busy = true; release();
      if(cmd) cmd(v);
    });
    on("click", function(e){ e.stopPropagation(); });
    // Pfeiltasten: FHEMs Slider hoert auch darauf -> sonst doppelter Schritt und doppelter Befehl
    on("keydown", function(e){ if(e.keyCode == 37 || e.keyCode == 39) e.stopPropagation(); });
    w.removeAttribute("tabindex");
  }
  // Alle Slider entstehen in FW_createSlider: slider, colorpicker (BRI, CT, HUE, HSV, HSVp), time, widgetList, uzsu
  if(typeof window.FW_createSlider == "function" && !window.FW_createSlider._tl) {
    var origCS = window.FW_createSlider;
    window.FW_createSlider = function(elName, devName, vArr, currVal, set, params, cmd) {
      var a = $.isArray(vArr) ? vArr.slice() : [], w = origCS.apply(this, arguments);
      if(w) try { enhanceSlider(w, a, cmd); } catch(e) {}
      return w;
    };
    window.FW_createSlider._tl = true;
    if(window.FW_widgets && FW_widgets.slider) FW_widgets.slider.createFn = window.FW_createSlider;
  }
  // Drehregler (knob) ohne eigene Farben: Akzentfarbe statt FHEM-Gruen, Ring passend zu hell und dunkel
  function knobArgs(a, el) {
    var has = function(k){ return a.some(function(x){ return String(x).toLowerCase().indexOf(k+":") == 0; }); };
    var ac = getComputedStyle($(el)[0] || document.documentElement).getPropertyValue("--tl-accent").trim(), o = a.slice();
    if(!has("fgcolor") && /^#[0-9a-f]{6}$/i.test(ac)) o.push("fgColor:"+ac);
    if(!has("bgcolor")) o.push("bgColor:#7f7f7f38");
    return o;
  }
  // FHEM erzeugt Widgets ueber FW_replaceWidget: danach neu einpassen
  var rwT = null;
  if(typeof window.FW_replaceWidget == "function" && !window.FW_replaceWidget._tl) {
    var origRW = window.FW_replaceWidget;
    window.FW_replaceWidget = function(oldEl, devName, vArr, currVal, reading, set, params, cmd, readyFn) {
      if($.isArray(vArr) && vArr[0] == "knob") try { vArr = knobArgs(vArr, oldEl); } catch(e) {}
      var r = origRW.call(this, oldEl, devName, vArr, currVal, reading, set, params, cmd, function(newEl){
        clearTimeout(rwT);                               // nachgeladenes Widget fertig -> neu einpassen
        rwT = setTimeout(function(){ if($(".tl-groups").length) relayout(true, true); }, 60);
        if(readyFn) return readyFn.apply(this, arguments);
      });
      // nachgeladene Widgets (z.B. popup) veraendern die Kachel -> kurz danach neu einpassen
      clearTimeout(rwT);
      rwT = setTimeout(function(){ if(typeof relayout == "function" && $(".tl-groups").length) relayout(true, true); }, 80);
      return r;
    };
    window.FW_replaceWidget._tl = true;
  }

  // ---------------------------------------------------------------- Config
  function parseSd() {
    var s = $("body").attr("data-styleData");
    if(!s) return {};
    try { return JSON.parse(s) || {}; } catch(e) {}
    try { return (new Function("return ("+s+")"))() || {}; } catch(e) { return {}; }
  }
  function initCfg() {
    cfg = sd.tiles = (sd.tiles && typeof sd.tiles == "object") ? sd.tiles : {};
    cfg.s = $.extend({}, DEF, cfg.s);
    cfg.t = cfg.t || {};   // pro Ger\u00e4t
    cfg.o = cfg.o || {};   // Reihenfolge pro Raum|Gruppe
    cfg.c = cfg.c || {};   // eingeklappte Gruppen
    cfg.g = cfg.g || {};   // Reihenfolge der Gruppen pro Raum
    cfg.gn = cfg.gn || {}; // umbenannte Gruppen pro Raum: { grp: "Name" }
    cfg.cg = cfg.cg || {}; // eigene Gruppen pro Raum: [{k, n}]
    cfg.dg = cfg.dg || {}; // Geraete in anderer Gruppe pro Raum: { dev: grp }
    cfg.st = cfg.st || {}; // Gruppen, die unter die vorige gestapelt werden (pro Raum)
    cfg.su = cfg.su || {}; // Kacheln, die unter die vorige gestapelt werden (pro Raum)
    cfg.sb = cfg.sb || {}; // Kacheln in einer Spalte neben der vorigen (pro Raum)
    cfg.th = cfg.th || {}; // ausgeblendete Kacheln pro Raum: { dev: 1/0 }
    cfg.gt = cfg.gt || {}; // Gruppen ohne Namenszeile pro Raum: { grp: 1 }
    cfg.gh = cfg.gh || {}; // ausgeblendete Gruppen pro Raum: { grp: 1 } (nur im Bearbeiten sichtbar)
    cfg.rs = cfg.rs || {}; // feste Reihen pro Raum: { dev: 1 } = Kachel beginnt eine Reihe
    cfg.ds = cfg.ds || {}; // eigene Groessen je Dashboard: { "@key": { dev: {w,h,g ...} } }
    cfg.db = $.isArray(cfg.db) ? cfg.db : [];   // Dashboards: [{k, n, d:[dev...], m:Menue, l:Layout}]
    cfg.s.layout = { vertical:"stack", horizontal:"groups", masonry:"groups", auto:"groups" }[cfg.s.layout] || cfg.s.layout;
    if(["groups","stack","flat","pages"].indexOf(cfg.s.layout) < 0) cfg.s.layout = "groups";
    if(!cfg.v || cfg.v < 2) {   // Umstellung auf Reihen-Layout: Handy-Breite wieder automatisch
      if(cfg.s.mw == "full") cfg.s.mw = "";
      cfg.v = 2;
    }
    if(cfg.v < 3) {   // Raster 24 -> 48 Teile: gespeicherte Rasterbreiten verdoppeln
      for(var d3 in cfg.t) { if(cfg.t[d3].g) cfg.t[d3].g *= 2; if(cfg.t[d3].cg) cfg.t[d3].cg *= 2; }
      for(var r3 in cfg.ds) for(var e3 in cfg.ds[r3]) {
        var o3 = cfg.ds[r3][e3]; if(o3 && o3.g) o3.g *= 2; if(o3 && o3.cg) o3.cg *= 2;
      }
      cfg.v = 3;
    }
    for(var d in cfg.t)    // alte Stufen-H\u00f6he (1..4) \u2192 Pixel
      if(cfg.t[d].h && cfg.t[d].h <= 10)
        cfg.t[d].h = cfg.t[d].h*cfg.s.rowh + (cfg.t[d].h-1)*cfg.s.gap;
  }
  // Zwei Profile je FHEMWEB: Desktop und Handy (Fensterbreite <= MOBILE_MAX beim Laden).
  // Getrennt: alles zur Anordnung (Groessen, Reihenfolge, Gruppen-Zuordnung, Ausblenden, Stapel,
  // Reihen). Gemeinsam: Design/Farben/Einstellungen, Dashboards, Gruppennamen und das Aussehen
  // einzelner Kacheln (Titel, Icon, Farbe, Hervorhebung ...). Das Handy-Profil startet als Kopie.
  var SPLIT = ["t","o","c","g","dg","st","su","sb","th","gt","gh","rs","ds"];
  var COSM  = ["title","icon","color","tbl","cmds","big","hl","act","rd"];   // "fit" je Profil (Handy skaliert, Desktop fest)
  var prof = "d", profOther = null;
  function applyProfile() {
    prof = isMobile() ? "m" : "d";
    profOther = null;
    if(prof != "m") return;
    if(!cfg.m || typeof cfg.m != "object") {
      var cp = {}; SPLIT.forEach(function(k){ cp[k] = JSON.parse(JSON.stringify(cfg[k] || {})); });
      cfg.m = cp;
    }
    profOther = {};
    SPLIT.forEach(function(k){ profOther[k] = cfg[k]; cfg[k] = cfg.m[k] || {}; });
    delete cfg.m;
  }
  function syncCosm(src, dst) {
    if(!src || !dst) return;
    for(var d in src) {
      var a = src[d] || {}, b = dst[d] || {}, ch = false;
      COSM.forEach(function(k){
        if(k in a) { if(JSON.stringify(b[k]) !== JSON.stringify(a[k])) { b[k] = a[k]; ch = true; } }
        else if(k in b) { delete b[k]; ch = true; }
      });
      if(ch) { if($.isEmptyObject(b)) delete dst[d]; else dst[d] = b; }
    }
  }
  // Dashboards: eigene Groessen je Dashboard. Auf einem Dashboard zeigt cfg.t eine Ansicht:
  // Aussehen (Titel, Icon ...) wie ueberall, Groessen aus cfg.ds[dashboard] (beim ersten Mal die
  // Groessen aus dem Raum). Beim Speichern wird die Ansicht wieder aufgeteilt.
  var SIZEK = ["w","wa","h","g","cg","mw"], dashBase = null;
  function pickSize(c) { var o = {}; SIZEK.forEach(function(k){ if(c && k in c) o[k] = c[k]; }); return o; }
  function applyDashSizes() {
    if(!dash) return;
    dashBase = cfg.t;
    var ds = cfg.ds[room] || {}, v = {};
    for(var d in dashBase) v[d] = $.extend({}, dashBase[d]);
    for(var e in ds) {
      var c = v[e] = v[e] || {};
      SIZEK.forEach(function(k){ delete c[k]; });
      $.extend(c, ds[e]);
    }
    cfg.t = v;
  }
  function foldDash() {
    if(!dashBase) return;
    var ds = cfg.ds[room] = cfg.ds[room] || {}, v = cfg.t, d;
    for(d in v) {
      var a = v[d] || {}, b = $.extend({}, dashBase[d]), sa = pickSize(a);
      if(ds[d] || JSON.stringify(sa) !== JSON.stringify(pickSize(b))) ds[d] = sa;
      for(var k in b) if(SIZEK.indexOf(k) < 0 && !(k in a)) delete b[k];
      for(var k2 in a) if(SIZEK.indexOf(k2) < 0) b[k2] = a[k2];
      if($.isEmptyObject(b)) delete dashBase[d]; else dashBase[d] = b;
    }
    for(d in dashBase) if(!(d in v)) {                  // Kachel zurueckgesetzt
      var r = pickSize(dashBase[d]);
      if($.isEmptyObject(r)) delete dashBase[d]; else dashBase[d] = r;
      delete ds[d];
    }
    if($.isEmptyObject(ds)) delete cfg.ds[room];
  }
  // was gespeichert wird: Desktop-Teile oben, Handy-Teile unter "m" (immer als Kopie)
  function persistObj() {
    var vt = cfg.t;
    if(dashBase) { foldDash(); cfg.t = dashBase; }
    try {
      if(prof != "m") { if(cfg.m) syncCosm(cfg.t, cfg.m.t); return JSON.parse(JSON.stringify(cfg)); }
      syncCosm(cfg.t, profOther.t);
      var o = $.extend({}, cfg), m = {};
      SPLIT.forEach(function(k){ m[k] = cfg[k]; o[k] = profOther[k]; });
      o.m = m;
      return JSON.parse(JSON.stringify(o));
    } finally { cfg.t = vt; }
  }

  // Speicherort: eigene Datei <modpath>/.tiles/<FHEMWEB-Name>.json (versteckter Ordner im
  // FHEM-Verzeichnis). Wird sofort geschrieben, aendert die Konfiguration nicht -> kein rotes "?".
  // Altbestand: Reading .tilesData (Zwischenversion) bzw. Attribut styleData, bis zum ersten Speichern.
  var store = "attr";
  function tlFile() {
    return 'AttrVal("global","modpath",".")."/.tiles/'+webName.replace(/[^\w.-]/g, "_")+'.json"';
  }
  // FHEM-Befehl als POST-Body (kein Laengenlimit der URL), Rueckgabe = Text
  // Werte aus FHEM lesen: FHEMs eigenes FW_queryValue(<Perl>, el) ruft el.setValueFn(<Ergebnis>) auf.
  // cb bekommt den Text (leer, wenn FHEM nicht erreichbar ist).
  function fwQuery(perl, cb) {
    if(typeof window.FW_queryValue == "function") window.FW_queryValue("{"+perl.replace(/;/g, ";;")+"}", { setValueFn: cb });
  }
  // need = { Geraet:{ Reading:1, ... } } -> cb({ Geraet:{ Reading:"Wert" } | null }); null = Geraet gibt es nicht.
  // Alles in einer Abfrage (sehr lange Listen in mehreren, wegen der URL-Laenge). "STATE" = Internal STATE, "reading~" = Alter in s.
  // fail (optional): FHEM nicht erreichbar oder Antwort unbrauchbar
  function fwReadings(need, cb, fail) {
    var parts = [""];
    Object.keys(need).forEach(function(d){
      if(!/^[\w.]+$/.test(d)) return;
      var t = [d].concat(Object.keys(need[d]).filter(function(r){ return /^[\w.\-\/:+]+~?$/.test(r); })).join(","), i = parts.length-1;
      if(parts[i].length + t.length > 1500) parts.push(t); else parts[i] += (parts[i] ? " " : "")+t;
    });
    parts.forEach(function(list){
      if(list) fwQuery('toJSON({map{my($d,@r)=split(/,/,$_);($d=>($defs{$d}?{map{my $v=$_ eq "STATE"?InternalVal($d,"STATE",undef):/^(.*)~$/?ReadingsAge($d,$1,undef):'+
        'ReadingsVal($d,$_,undef);defined($v)?($_=>"$v"):()}@r}:undef))}split(/ /,"'+list+'")})', function(txt){
        var R = null;
        try { R = JSON.parse(txt); } catch(e) {}
        if(R) cb(R);                                       // sonst nicht erreichbar: alte Werte stehen lassen
        else if(fail) fail();
      });
    });
  }
  function fhemPost(cmd, cb, sync) {
    var d = { cmd: cmd, XHR: 1 }, cs = $("body").attr("fwcsrf");
    if(cs) d.fwcsrf = cs;
    $.ajax({ url: root(), method: "POST", data: d, dataType: "text", async: !sync,
             success: function(r){ if(cb) cb(r); }, error: function(){ if(cb) cb(null); } });
  }
  function hexOf(str) {
    var u = unescape(encodeURIComponent(str)), h = "";        // UTF-8 Bytes
    for(var i = 0; i < u.length; i++) h += ("0"+u.charCodeAt(i).toString(16)).slice(-2);
    return h;
  }
  // Laden: sofort aus dem Zwischenspeicher dieses Browsers (kein Warten auf FHEM beim Raumwechsel),
  // die Datei wird danach im Hintergrund gelesen. Ist sie anders (z.B. an einem anderen Geraet
  // geaendert), wird der neue Stand uebernommen. Nur beim allerersten Mal wird synchron gelesen.
  var CK = function(){ return "tl_store_"+webName; };
  function cacheGet() { try { return localStorage.getItem(CK()); } catch(e) { return null; } }
  function cacheSet(v) { try { if(v == null) localStorage.removeItem(CK()); else localStorage.setItem(CK(), v); } catch(e) {} }
  var READCMD = function(){
    // Inhalt als Hex zurueck: kommt unabhaengig von FHEMs Zeichensatz-Einstellung unversehrt an
    return '{ my $f = '+tlFile()+';; my ($e, @l) = FileRead($f);; '+
           '$e ? "R".ReadingsVal("'+webName+'",".tilesData","") : "H".unpack("H*", join("", @l)) }';
  };
  function unhex(h) {
    var b = "";
    for(var i = 0; i + 1 < h.length; i += 2) b += String.fromCharCode(parseInt(h.substr(i, 2), 16));
    try { return decodeURIComponent(escape(b)); } catch(e) { return b; }
  }
  // doppelt kodierte Umlaute (z.B. "K\u00c3\u00bcche") aus frueheren Versionen reparieren
  function fixEnc(o) {
    // mehrfach hintereinander kodiert (jedes Speichern eine Stufe mehr): so oft zurueck, wie es geht
    var fx = function(t){
      for(var n = 0; n < 12 && typeof t == "string" && /[\u00c2\u00c3][\u0080-\u00bf]/.test(t); n++) {
        try { var u = decodeURIComponent(escape(t)); if(u === t) break; t = u; } catch(e) { break; }
      }
      return t;
    };
    if($.isArray(o)) return o.map(fixEnc);
    if(o && typeof o == "object") { var n = {}; for(var k in o) n[fx(k)] = fixEnc(o[k]); return n; }
    return fx(o);
  }
  // Antwort -> [modus, json-text|null]
  function parseRead(data) {
    if(data === null) return ["attr", null];
    data = $.trim(data);
    var k = data.charAt(0), v = data.substr(1);
    if(k == "H") { k = "F"; v = unhex(v); }
    if(k != "F" && k != "R") return ["attr", null];           // Perl gesperrt o.ae. -> wie bisher
    if(!v) return ["file", ""];                               // noch nichts gespeichert
    try {
      var o = JSON.parse(v), fixed = JSON.stringify(fixEnc(o));
      if(fixed !== JSON.stringify(o)) repaired = true;          // Datei danach bereinigt neu schreiben
      return ["file", fixed];
    } catch(e) { return ["attr", null]; }
  }
  var repaired = false;
  function loadStore(done) {
    var fin = false, go = function(v, mode){ if(fin) return; fin = true; store = mode; done(v); };
    if(!webName) return go(null, "attr");
    var c = cacheGet();
    if(c) {
      var cv = null;
      try { var co = JSON.parse(c); cv = fixEnc(co); var cs = JSON.stringify(cv); if(cs !== JSON.stringify(co)) repaired = true; c = cs; } catch(e) {}
      if(cv) {
        go(cv, "file");
        setTimeout(function(){
          fhemPost(READCMD(), function(data){
            var r = parseRead(data);
            if(r[0] != "file") return;
            if(r[1] === "") { cacheSet(null); return; }      // Datei weg: naechstes Mal neu
            if(repaired) { lastSaved = null; save(); }
            if(r[1] === c) return;                            // unveraendert
            cacheSet(r[1]);
            // anderswo geaendert: neuen Stand uebernehmen (nicht mitten im Bearbeiten)
            // hoechstens einmal pro Minute automatisch neu laden (nie in einer Schleife)
            var rl = 0; try { rl = +sessionStorage.getItem("tl_rl") || 0; } catch(e) {}
            if(Date.now() - rl < 60000) return;
            try { sessionStorage.setItem("tl_rl", Date.now()); } catch(e) {}
            if(!$("body").hasClass("tl-editing") && savedRaw() === lastSaved) location.reload();
          });
        }, 300);
        return;
      }
    }
    // erstes Mal auf diesem Geraet: synchron lesen (Aufbau muss vor den nachgeladenen Widgets laufen)
    fhemPost(READCMD(), function(data){
      var r = parseRead(data);
      if(r[0] == "file" && r[1]) { cacheSet(r[1]); go(JSON.parse(r[1]), "file"); }
      else go(null, r[0]);
    }, true);
    go(null, "attr");                                        // keine Antwort -> wie bisher
  }
  var lastSaved = null;
  function savedRaw() {
    var p = persistObj();
    return JSON.stringify(store == "file" ? p : $.extend({}, sd, { tiles: p }));
  }
  // Mehrere Geraete (PC, Tablet, Handy) teilen sich die Datei. Jede Fassung traegt eine Kennung (_rev): hat inzwischen
  // ein anderes Geraet gespeichert, wird nichts ueberschrieben, sondern zusammengefuehrt (merge3).
  // baseRaw/baseRev = Stand, auf dem diese Seite aufbaut. Nach einem Zusammenfuehren bleibt er stehen: die Seite selbst
  // kennt die fremden Aenderungen erst nach dem Neuladen, der naechste Speichervorgang fuehrt also wieder zusammen.
  var baseRaw = null, baseRev = "";
  function newRev() { return Date.now().toString(36)+Math.random().toString(36).slice(2, 7); }
  // was hier geaendert wurde, gilt; alles andere kommt aus dem fremden Stand. Listen gelten als Ganzes
  function merge3(base, mine, theirs) {
    var obj = function(x){ return !!x && typeof x == "object" && !$.isArray(x); }, own = function(o, k){ return Object.prototype.hasOwnProperty.call(o, k); };
    if(JSON.stringify(mine) === JSON.stringify(base)) return theirs;
    if(!obj(mine) || !obj(theirs)) return mine;
    var b = obj(base) ? base : {}, out = {};
    Object.keys(theirs).concat(Object.keys(mine)).forEach(function(k){
      if(own(out, k)) return;
      var v = merge3(own(b, k) ? b[k] : undefined, own(mine, k) ? mine[k] : undefined, own(theirs, k) ? theirs[k] : undefined);
      if(v !== undefined) out[k] = v;
    });
    return out;
  }
  // Einstellungen in FHEM schreiben. cb(Fehlertext), "" = gespeichert, null = keine Antwort
  // base (optional): Kennung, die die Datei noch haben muss; sonst schreibt FHEM nicht und antwortet "C"+Inhalt (hex)
  function writeStore(raw, cb, base, rev) {
    raw = '{"_rev":"'+(rev || newRev())+'"'+(raw == "{}" ? "" : ",")+raw.slice(1);
    cacheSet(raw);
    // als Hex uebertragen: keine Probleme mit ; { } " im JSON
    fhemPost('{ my $f = '+tlFile()+';; (my $d = $f) =~ s,/[^/]+$,,;; mkdir($d) if(!-d $d);; '+
             (base === undefined ? '' : 'my ($e, @l) = FileRead($f);; my $o = $e ? "" : join("", @l);; '+
               'my $v = $o =~ /"_rev":"(\\w*)"/ ? $1 : "";; ($o ne "" && $v ne "'+base+'") ? "C".unpack("H*", $o) : ')+
             'FileWrite($f, pack("H*","'+hexOf(raw)+'")) }', function(r){ cb(r === null ? null : $.trim(r)); });
  }
  var moving = false;                                   // Import laeuft: nichts Altes mehr dazwischen speichern
  function save(now) {
    if(moving) return;
    alSaved(); if(alReady) setTimeout(hdrDraw, 0);
    rdAny = null; lyDirty++;                            // Einstellungen geaendert -> naechstes Layout nicht ueberspringen
    clearTimeout(saveTimer);
    var doSave = function(){
      if(moving || !webName || typeof FW_cmd != "function") return;
      var raw = savedRaw();
      if(raw === lastSaved) return;                     // nichts geaendert
      lastSaved = raw;
      if(store == "file") {
        var bad = function(r){ console.log("tiles: Speichern fehlgeschlagen: "+r); lastSaved = null; }, rev = newRev();
        var merge = function(r, n){                     // anderes Geraet war schneller: zusammenfuehren und erneut schreiben
          var th = null;
          try { th = fixEnc(JSON.parse(unhex(r.slice(1)))); } catch(e) {}
          var tr = th && th._rev || "";
          if(th) delete th._rev;
          writeStore(th ? JSON.stringify(merge3(JSON.parse(baseRaw || "{}"), JSON.parse(raw), th)) : raw, function(x){
            if(/^C[0-9a-f]+$/.test(x || "") && n < 3) merge(x, n + 1); else if(x) bad(x);
          }, th ? tr : undefined);
        };
        writeStore(raw, function(r){
          if(r === "") { baseRaw = raw; baseRev = rev; }
          else if(/^C[0-9a-f]+$/.test(r || "")) merge(r, 0);
          else if(r) bad(r);
        }, baseRev, rev);
      } else
        FW_cmd(root()+"?cmd=attr "+webName+" styleData "+encodeURIComponent(raw.replace(/;/g, ";;"))+"&XHR=1");
    };
    if(now) doSave(); else saveTimer = setTimeout(doSave, 500);
  }

  // ---------------------------------------------------------------- Umzug: alle Einstellungen exportieren / importieren
  // Paket = { tilesExport:1, web:<FHEMWEB>, cfg:<alles aus .tiles/<Name>.json>, browser:{ <localStorage> } }.
  // Bewusst nicht dabei: API-Key, Chatverlauf und Dateizugriff des Assistenten, Zwischenspeicher, Protokolle.
  var MOVEKEYS = ["tl_pin","tl_menuHidden","showMicro","showSpeaker","tl_audioEnabled","tl_fs","tl_cmdline","tl_rawEdit","tl_vt","tl_pre",
                  "tl_tts_voice","tl_tts_rate","tl_tts_pitch","tl_motion","motionCfg","tl_voice","tl_voiceCfg",
                  "tl_ai","tl_ai_big","tl_ai_keep","tl_ai_max","tl_ai_model","tl_ai_stall"];
  var UNDOKEY = "tl_importUndo";
  function movePack(conf) {
    var b = {};
    MOVEKEYS.forEach(function(k){ var v = lsg(k); if(v !== null) b[k] = v; });
    return { tilesExport:1, ver:(typeof FW_version == "object" && FW_version["tiles.js"]) || "", time:new Date().toISOString(),
             web:webName, cfg:conf || persistObj(), browser:b };
  }
  // Text -> Paket; nimmt auch den alten Export (nur die Konfiguration). Wirft einen Text, wenn es nichts Passendes ist
  function moveParse(txt) {
    var isO = function(x){ return !!x && typeof x == "object" && !$.isArray(x); }, p;
    try { p = JSON.parse($.trim(String(txt)).replace(/^\ufeff/, "")); } catch(e) { p = null; }
    if(isO(p) && !p.tilesExport && isO(p.s)) p = { cfg:p };
    if(!isO(p) || !isO(p.cfg) || !isO(p.cfg.s) || (p.cfg.t !== undefined && !isO(p.cfg.t))) throw T("Das sind keine Einstellungen dieses Skins.");
    if(!isO(p.browser)) delete p.browser;
    return p;
  }
  function moveInfo(p) {
    var n = Object.keys(p.cfg.t || {}).length, db = $.isArray(p.cfg.db) ? p.cfg.db.length : 0, t = new Date(p.time || NaN), x = [];
    if(p.web) x.push(String(p.web));
    if(!isNaN(t)) x.push(dayMon(t.getDate(), t.getMonth()+1)+" "+("0"+t.getHours()).slice(-2)+":"+("0"+t.getMinutes()).slice(-2));
    x.push(n+" "+T("Ger\u00e4te angepasst"), db+" "+T(db == 1 ? "Dashboard" : "Dashboards"));
    if(!p.browser) x.push(T("ohne Browser-Einstellungen"));
    return x.join(" \u00b7 ");
  }
  // Paket uebernehmen und neu laden. browser = auch localStorage; undo = kein neuer Rueckweg; fail(Text)
  function moveApply(p, browser, undo, fail) {
    var conf = JSON.parse(JSON.stringify(p.cfg)), back = JSON.stringify(movePack());
    // Verweise auf das alte FHEMWEB-Geraet umschreiben (Kopfzeile, Werte auf Kacheln)
    if(p.web && p.web != webName) {
      var ren = function(l){ if($.isArray(l)) l.forEach(function(h){ if(h && h.d == p.web) h.d = webName; }); };
      ren(conf.s.hdr);
      if($.isArray(conf.s.mg)) conf.s.mg.forEach(function(g){ ren(g && g.ds); });
      [conf.t, (conf.m || {}).t].forEach(function(t){ for(var d in t || {}) if(t[d]) ren(t[d].rd); });
    }
    clearTimeout(saveTimer);
    moving = true;
    var old = cacheGet(), done = function(err){
      if(err !== "") { moving = false; cacheSet(old); fail(T("Speichern in FHEM fehlgeschlagen.")+(err ? " "+err : "")); return; }
      try { if(undo) localStorage.removeItem(UNDOKEY); else localStorage.setItem(UNDOKEY, back); } catch(e) {}
      if(browser && p.browser) MOVEKEYS.forEach(function(k){
        var v = p.browser[k];
        if(typeof v != "string") { try { localStorage.removeItem(k); } catch(e) {} return; }
        if(k == "tl_voiceCfg" && p.web && p.web != webName) try {      // "" = aktuelle FHEMWEB-Instanz
          var o = JSON.parse(v);
          ["sttDev", "inDev", "outDev"].forEach(function(x){ if(o[x] == p.web) o[x] = ""; });
          v = JSON.stringify(o);
        } catch(e) {}
        ls(k, v);
      });
      location.reload();
    };
    if(store == "file") writeStore(JSON.stringify(conf), done);
    else fhemPost("attr "+webName+" styleData "+JSON.stringify($.extend({}, sd, { tiles:conf })).replace(/;/g, ";;"),
                  function(r){ done(r === null ? null : $.trim(r)); });
  }

  // ---------------------------------------------------------------- Dashboards
  // Ein Dashboard = eigene Seite mit Kacheln aus beliebigen Raeumen. FHEM zeigt sie als
  // temporaeren Raum "?room=#devspec=A,B,C"; Name, Reihenfolge, Gruppen etc. liegen im Skin.
  var dash = null;                               // aktuelles Dashboard (falls die Seite eins ist)
  function dbByKey(k) { return cfg.db.filter(function(d){ return d.k == k; })[0]; }
  function dbUrl(d) {
    var spec = d.d.length ? d.d.join(",") : "tl_empty_dashboard";
    return root()+"?room="+encodeURIComponent("#devspec="+spec)+"#tl-db="+encodeURIComponent(d.k);
  }
  // Dashboard = eine einzige Gruppe (wie eine Raumgruppe, nur ohne Ueberschrift).
  // Die Kacheln aller Raumgruppen wandern in eine Tabelle, damit Ziehen/Groesse/Snap identisch laufen.
  function curLayout() { return dash ? "groups" : cfg.s.layout; }
  function mergeDashGroups() {
    var grps = $(".tl-groups .tl-grp");
    if(!grps.length) return;
    var first = grps.first(), tb = first.find("table.tl-grid > tbody").first();
    grps.slice(1).each(function(){
      $(this).find("tr.tl-tile").each(function(){ tb.append(this); });
      $(this).remove();
    });
    first.addClass("tl-gnohdr");                       // keine Gruppenueberschrift auf dem Dashboard
  }
  // scrollHeight einer Kachel, unabhaengig vom Modus: im Bearbeitungsmodus ist die Kachel overflow:visible,
  // dann zaehlt der untere Innenabstand (padding) nicht mit - die Kachel waere dort ~14 px niedriger als
  // in der normalen Ansicht (overflow:hidden). Gemessen wird deshalb immer mit overflow:hidden.
  function scrollH(el) {
    if(!document.body.classList.contains("tl-editing")) return el.scrollHeight;   // normale Ansicht: schon overflow:hidden, kein Umschalten (spart Layout)
    var o = el.style.overflow;
    if(o !== "hidden") el.style.overflow = "hidden";
    var v = el.scrollHeight;
    el.style.overflow = o;
    return v;
  }
  // Hoehe des Inhalts: Kachel kurz auf 1 px setzen und messen. Die Seite wird dafuer auf ihrer Hoehe festgehalten -
  // sonst wird sie einen Moment kuerzer und der Browser springt nach oben (Griff weg vom Mauszeiger, alle Masse falsch).
  function rawContentH(el) {
    var de = document.documentElement, dm = de.style.minHeight, x = window.scrollX, y = window.scrollY;
    var st = el.style, ph = st.height, pm = st.minHeight, pa = st.alignSelf, hold = el.classList.contains("tl-hold");
    de.style.minHeight = de.scrollHeight+"px";
    el.classList.remove("tl-hold");                       // gehaltene Hoehe (!important) nicht mitmessen
    st.minHeight = "0px"; st.height = "1px"; st.alignSelf = "flex-start";
    var ef = el.classList.contains("tl-ecfit"), ec = ecChart(el);
    el.classList.remove("tl-ecfit");
    var v = scrollH(el);
    if(ec) v = Math.ceil(v - ecParts(ec)*(1 - ECMIN));    // EventCollector passt sich an (ecFit)
    if(ef) el.classList.add("tl-ecfit");
    st.height = ph; st.minHeight = pm; st.alignSelf = pa;
    if(hold) el.classList.add("tl-hold");
    de.scrollHeight;                                      // alte Hoehe steht wieder, erst dann loslassen
    de.style.minHeight = dm;
    if(Math.abs(window.scrollY - y) > 1) window.scrollTo({ left:x, top:y, behavior:"instant" });
    return v;
  }
  // Kleinste Hoehe einer Kachel = ihr Inhalt (bei "mit Kachel skalieren" frei bis MINH)
  function minContentH(el) {
    if($(el).hasClass("tl-scale")) return MINH;
    var m = el._tlRg, less = 0;                            // Tabelle koennte noch mehr Spalten nehmen
    if(m && m.tb.isConnected) less = (m.rows - tblSpread(m.n, m.cols(el.offsetWidth - m.pad)).r)*(rowH(m) + m.gy);
    return Math.max(MINH, Math.ceil(rawContentH(el) - Math.max(0, less)));
  }
  function detectDash(r) {
    if(!r || r.indexOf("#devspec=") != 0) return null;
    var m = location.hash.match(/tl-db=([^&]+)/), d = m && dbByKey(decodeURIComponent(m[1]));
    if(d) return d;
    var devs = r.substr(9).split(","), best = null, bs = 0;  // ohne Hash: beste Uebereinstimmung
    cfg.db.forEach(function(x){
      var n = devs.filter(function(v){ return x.d.indexOf(v) >= 0; }).length;
      if(n && n == devs.length && n > bs) { best = x; bs = n; }
    });
    return best;
  }
  // Icons im Seitenmenue: eigene FHEM-Icons (Attribut roomIcons) bleiben, sonst passendes Symbol
  // nach dem Raumnamen. FHEMs alte Standard-Bildchen (images/default/ico*.png) werden ersetzt.
  var MICONS = [
    [/^(save|speicher)/, "save"], [/logfile|^log$/, "file"], [/commandref|remote doc|doku/, "book"],
    [/edit files/, "pencil"], [/select style/, "palette"], [/event ?monitor/, "activity"],
    [/everything|^all$/, "layers"],
    [/heiz|heating|therm|kessel/, "flame"], [/wasch|laundry/, "washer"], [/wohn|living/, "sofa"],
    [/^ess|dining|speise/, "utensils"], [/arbeit|b(\u00fc|ue)ro|office/, "monitor"],
    [/k(\u00fc|ue)che|kitchen/, "pot"], [/^bad|bath|wc|dusche/, "bath"],
    [/balkon|terrass|garten|garden|au(\u00df|ss)en|outdoor/, "leaf"], [/schlaf|bed/, "bed"],
    [/kind|child|baby/, "smile"], [/flur|diele|treppe|hall|eingang/, "door"],
    [/^pv|solar|photovolt/, "sun"], [/energ|strom|power|z(\u00e4|ae)hler/, "bolt"],
    [/batter/, "battery"], [/klingel|bell/, "bell"], [/colou?r|farb/, "palette"],
    [/plot|chart|grafik|diagramm/, "chart"], [/velux|fenster|window|rollo|jalousie|shutter/, "window"],
    [/gauge/, "gauge"], [/^js$|script|code/, "code"], [/test/, "flask"],
    [/doif|logik|logic|automat|notify/, "flow"],
    [/cul|homematic|hmip|mqtt|zigbee|funk|radio|z-?wave|knx|sonoff/, "radio"],
    [/system|server|^it$|netz|network/, "cpu"], [/unsorted|sonstig/, "inbox"],
    [/licht|light|lampe/, "bulb"], [/hobby|werk|keller/, "wrench"]
  ];
  function menuIcon(name) {
    var n = name.toLowerCase().replace(/^\d+[.\s_-]*/, "").replace(/_/g, " ").trim();
    for(var i = 0; i < MICONS.length; i++) if(MICONS[i][0].test(n)) return "m-"+MICONS[i][1].replace(/^m-/, "");
    return "m-home";
  }
  function menuIcons() {
    $("body").toggleClass("tl-nomicons", cfg.s.micons === false);
    $("#menu table.room td > div").each(function(){
      var a = $(this).children("a").not("#saveCheck").first();
      if(!a.length || a.data("tlMi")) return;
      a.data("tlMi", 1);
      var own = a.children("img.icon, svg.icon").filter(function(){
        return !/\/images\/default\/ico/.test(this.getAttribute("src") || "");   // FHEM-Standardbildchen
      });
      if(own.length) { a.addClass("tl-mi-own"); return; }
      a.children("img.icon").remove();
      a.contents().filter(function(){ return this.nodeType == 3 && !$.trim(this.nodeValue.replace(/\u00a0/g, "")); }).remove();
      var key = menuIcon($.trim(a.text()));
      if(key == "m-pencil") key = "pencil";
      a.prepend('<span class="tl-mi">'+ic(key)+'</span>');
    });
  }
  function dashMenu() {
    $(".tl-dbmenu").remove();
    var list = cfg.db.filter(function(d){ return d.m !== false; });
    if(!list.length) return;
    var box = $('<div class="tl-dbmenu"></div>');
    box.append('<div class="tl-dbh">Dashboards</div>');
    list.forEach(function(d){
      $('<a class="tl-dblink"></a>').attr("href", dbUrl(d)).text(d.n)
        .toggleClass("sel", !!(dash && dash.k == d.k)).appendTo(box);
    });
    var m = $("#menu");
    m.length ? box.prependTo(m) : box.appendTo("#menuScrollArea");
    if(dash) $("#menu table.room tr.sel").removeClass("sel");
  }
  function saveDash(d) {                         // aktuelle Seite = dieses Dashboard -> URL nachziehen
    dashMenu(); save();
    if(dash && d && dash.k == d.k && window.history && history.replaceState)
      history.replaceState(null, "", dbUrl(d));
  }
  function newDashDlg(then) {
    var d = openDlg(
      '<form method="dialog" class="tl-form tl-small">'+
        T('<header><div><h3>Neues Dashboard</h3><div class="tl-sub">eigene Seite mit Kacheln aus beliebigen R\u00e4umen</div></div>')+
          T('<button type="button" class="tl-x" data-close="cancel" aria-label="Schlie\u00dfen">')+ic("x")+'</button></header>'+
        T('<label>Name<input name="n" required placeholder="z.B. Wandpanel"></label>')+
        T('<label class="tl-chk"><input type="checkbox" name="m" checked> im Men\u00fc anzeigen</label>')+
        '<footer><span class="tl-sp"></span>'+
          T('<button type="button" class="tl-btn" data-close="cancel">Abbrechen</button>')+
          T('<button type="submit" class="tl-btn tl-primary" value="ok">Anlegen</button></footer>')+
      '</form>',
      function(rv){
        var n = $.trim(f.n.value);
        if(rv != "ok" || !n) { if(then) then(null); return; }
        var db = { k:"d"+Date.now().toString(36), n:n, d:[], l:"flat" };   // Wandpanel: ohne Gruppen
        if(!f.m.checked) db.m = false;
        cfg.db.push(db);
        dashMenu(); save();
        if(then) then(db);
      });
    var f = d.querySelector("form");
    setTimeout(function(){ f.n.focus(); }, 30);
  }
  // Kachel-Editor: in welchen Dashboards ist das Geraet?
  function dashFields(dev) {
    var rows = cfg.db.map(function(d){
      return '<label class="tl-chk"><input type="checkbox" name="db" value="'+esc(d.k)+'"'+
             (d.d.indexOf(dev) >= 0 ? " checked" : "")+'> '+esc(d.n)+'</label>';
    }).join("");
    return T('<div class="tl-field tl-dbf"><span class="tl-lh">Dashboards<small>Kachel zus\u00e4tzlich dort anzeigen</small></span>')+
           '<div class="tl-dbl">'+rows+'</div>'+
           T('<button type="button" class="tl-btn" data-newdb>+ neues Dashboard</button></div>');
  }
  function bindDashFields(f, dev, tr) {
    var toggle = function(k, on){
      var d = dbByKey(k);
      if(!d) return;
      var i = d.d.indexOf(dev);
      if(on && i < 0) d.d.push(dev);
      if(!on && i >= 0) d.d.splice(i, 1);
      if(!on && dash && dash.k == k) {           // auf diesem Dashboard: Kachel entfernen
        var p = tr.closest("tbody");
        tr.remove(); saveOrder(p, true); updCounts(); relayout();
      }
      saveDash(d);
    };
    $(f).on("change", "input[name=db]", function(e){ e.stopPropagation(); toggle(this.value, this.checked); });
    $(f).on("click", "[data-newdb]", function(){
      newDashDlg(function(d){
        if(!d) return;
        $(f).find(".tl-dbl").append('<label class="tl-chk"><input type="checkbox" name="db" value="'+
          esc(d.k)+'" checked> '+esc(d.n)+'</label>');
        toggle(d.k, true);
      });
    });
  }
  // Einstellungen: Dashboards verwalten
  function dashSettings() {
    return '<div class="tl-sec">Dashboards</div>'+
      '<div class="tl-dbset">'+cfg.db.map(function(d){
        return '<div class="tl-dbrow" data-k="'+esc(d.k)+'">'+
          '<input class="tl-ls" name="dbn" value="'+esc(d.n)+'" aria-label="Name">'+
          T('<select class="tl-ls" name="dbl" aria-label="Gruppen">')+
            T('<option value="">Gruppen wie Standard</option>')+
            '<option value="flat"'+(d.l == "flat" ? " selected" : "")+T('>ohne Gruppen</option>')+
            '<option value="groups"'+(d.l == "groups" ? " selected" : "")+T('>mit Gruppen</option></select>')+
          '<label class="tl-chk"><input type="checkbox" class="tl-ls" name="dbm"'+(d.m !== false ? " checked" : "")+T('> Men\u00fc</label>')+
          T('<label class="tl-chk" title="Kopfzeile und Men\u00fc ausblenden, nur ein kleiner Knopf"><input type="checkbox" class="tl-ls" name="dbfs"')+(d.fs !== false ? " checked" : "")+T('> Vollbild</label>')+
          '<a class="tl-btn" href="'+esc(dbUrl(d))+T('">\u00d6ffnen</a>')+
          T('<button type="button" class="tl-btn tl-danger" data-deldb title="Dashboard l\u00f6schen">')+ic("x")+'</button>'+
          '<div class="tl-sub">'+d.d.length+' '+T(d.d.length == 1 ? "Kachel" : "Kacheln")+'</div></div>';
      }).join("")+'</div>'+
      T('<button type="button" class="tl-btn" data-newdb>+ neues Dashboard</button>')+
      T('<div class="tl-sub">Kacheln f\u00fcgst du im Bearbeiten-Modus \u00fcber die Kachel hinzu (Abschnitt \u201eDashboards\u201c).</div>');
  }
  function bindDashSettings(f, d) {
    var row = function(el){ return dbByKey($(el).closest(".tl-dbrow").attr("data-k")); };
    $(f).on("change", "input[name=dbn]", function(e){
      e.stopPropagation(); var x = row(this), n = $.trim(this.value);
      if(x && n) { x.n = n; saveDash(x); if(dash && dash.k == x.k) $(".tl-dbtitle").text(n); }
    });
    $(f).on("change", "select[name=dbl]", function(e){
      e.stopPropagation(); var x = row(this);
      if(!x) return;
      if(this.value) x.l = this.value; else delete x.l;
      saveDash(x);
      if(dash && dash.k == x.k) applyTheme();
    });
    $(f).on("change", "input[name=dbfs]", function(e){
      e.stopPropagation(); var x = row(this);
      if(!x) return;
      if(this.checked) delete x.fs; else x.fs = false;
      saveDash(x);
      if(dash && dash.k == x.k) { $("body").toggleClass("tl-kiosk", x.fs !== false); updateMenu(); relayout(true); }
    });
    $(f).on("change", "input[name=dbm]", function(e){
      e.stopPropagation(); var x = row(this);
      if(!x) return;
      if(this.checked) delete x.m; else x.m = false;
      saveDash(x);
    });
    var armed = null;
    $(f).on("click", "[data-deldb]", function(){
      var x = row(this);
      if(!x) return;
      if(armed !== x.k) { armed = x.k; $(this).text(T("Wirklich?")); return; }
      cfg.db = cfg.db.filter(function(y){ return y !== x; });
      ["o","gn","cg","dg","g","c"].forEach(function(k){
        for(var key in cfg[k]) if(key == "@"+x.k || key.indexOf("@"+x.k+"|") == 0) delete cfg[k][key];
      });
      $(this).closest(".tl-dbrow").remove();
      dashMenu(); save();
      if(dash && dash.k == x.k) setTimeout(function(){ location.href = root(); }, 400);
    });
    $(f).on("click", "[data-newdb]", function(){
      newDashDlg(function(x){
        if(!x) return;
        d.close("ok");
        setTimeout(editSettings, 50);
      });
    });
  }

  // ---------------------------------------------------------------- Theme
  function applyTheme(first) {                           // first = Seitenaufbau: buildTiles hat die Kacheln schon eingerichtet
    var s = cfg.s, t = s.theme, r = document.documentElement;
    if(t == "auto")     t = mqDark && mqDark.matches ? "dark" : "light";
    if(t == "daynight") t = $("body").attr("data-isDay") == "1" ? "light" : "dark";
    r.setAttribute("data-tl-theme", t);
    // Grundfarben aus Farbton + Helligkeit (je Design), Schrift bleibt gut lesbar
    var hsl = function(h, sa, l){ return "hsl("+h+" "+sa+"% "+Math.max(0, Math.min(100, l)).toFixed(1)+"%)"; };
    var pal;
    if(t == "dark") {
      var dl = 2 + (+s.dl)*0.16, dh = +s.dh;               // 0..175 -> 2..30 %
      pal = { bg:hsl(dh, 20, dl), surface:hsl(dh, 18, dl+5), surface2:hsl(dh, 18, dl+10),
              // helles Dunkel-Design: Nebenschrift und Rahmen mit aufhellen, damit sie lesbar bleiben
              muted: dl > 16 ? hsl(dh, 12, Math.min(82, 66 + (dl-16)*1.1)) : "",
              border: dl > 16 ? "rgba(255,255,255,"+Math.min(.16, .08 + (dl-16)*.006).toFixed(3)+")" : "" };
    } else {
      var ll = 86 + (+s.ll)*0.135, lh = +s.lh;             // 0..100 -> 86..99.5 %
      pal = { bg:hsl(lh, 22, ll), surface:hsl(lh, 30, Math.min(100, ll+4.5)), surface2:hsl(lh, 20, ll-2.5) };
    }
    var fix = palOf(s, t);             // fertiger Farbstil statt der Regler
    if(fix) { pal = $.extend({}, fix); r.setAttribute("data-tl-pal", s.pal); } else r.removeAttribute("data-tl-pal");
    r.style.setProperty("--tl-bg",       pal.bg);
    r.style.setProperty("--tl-surface",  pal.surface);
    r.style.setProperty("--tl-surface2", pal.surface2);
    // Kachel-Schatten: Farbe (Farbton oder neutral) und Staerke; -1 = Standard aus dem CSS
    var shh = s.shh == null ? -1 : +s.shh, shp = s.shp == null ? -1 : +s.shp;
    if(shp >= 0 || shh >= 0) {
      if(shp < 0) shp = 25;
      var k = shp/100, y = (1 + k*8).toFixed(1), bl = (4 + k*34).toFixed(0);
      var col = function(a){
        a = Math.min(.9, a).toFixed(3);
        if(shh >= 0) return "hsl("+shh+" 85% "+(t == "dark" ? 55 : 50)+"% / "+a+")";
        return t == "dark" ? "rgb(0 0 0 / "+a+")" : "rgb(16 24 40 / "+a+")";
      };
      var am = (t == "dark" ? .9 : .45)*k + (shh >= 0 ? .1*k : 0);
      r.style.setProperty("--tl-shadow", "0 1px 2px "+col(am*.5)+", 0 "+y+"px "+bl+"px "+col(am));
      r.style.setProperty("--tl-shadow-hi", "0 "+(y*2).toFixed(1)+"px "+(bl*1.5).toFixed(0)+"px "+col(am*1.6+.05));
    } else { r.style.removeProperty("--tl-shadow"); r.style.removeProperty("--tl-shadow-hi"); }
    var hlh = s.hlh == null ? -1 : +s.hlh;               // Hervorhebung eingeschalteter Kacheln
    if(hlh >= 0) r.style.setProperty("--tl-hl", hsl(hlh, 85, t == "dark" ? 60 : 52));
    else if(fix) r.style.setProperty("--tl-hl", fix.hl);
    else         r.style.removeProperty("--tl-hl");
    r.style.setProperty("--tl-hlp", (s.hlp == null ? 10 : +s.hlp)+"%");
    // Schriftfarbe je Design (leer = automatisch); Nebenschrift = gleiche Farbe wie die Schrift
    var tx = t == "dark" ? s.txd : s.txl;
    if(fix) r.style.setProperty("--tl-fg", fix.fg);
    else if(tx && /^#[0-9a-f]{6}$/i.test(tx)) {
      r.style.setProperty("--tl-fg", tx);
      pal.muted = tx;
    } else r.style.removeProperty("--tl-fg");
    if(pal.muted)  r.style.setProperty("--tl-muted", pal.muted);   else r.style.removeProperty("--tl-muted");
    if(pal.border) r.style.setProperty("--tl-border", pal.border); else r.style.removeProperty("--tl-border");
    if(window.echarts && echarts.getInstanceByDom)
      setTimeout(function(){ $(".tl-groups [_echarts_instance_]").each(function(){
        var i = echarts.getInstanceByDom(this); if(i && cfg.s.charts !== false) chartStyle(i); }); }, 0);
    r.style.setProperty("--tl-accent", fix ? fix.accent : s.accent);
    r.style.setProperty("--tl-rowh",   s.rowh+"px");
    r.style.setProperty("--tl-gap",    s.gap+"px");
    r.style.setProperty("--tl-radius", s.radius+"px");
    $("body").toggleClass("tl-flat", curLayout() == "flat");
    $("body").toggleClass("tl-glock", cfg.s.glock !== false);
    try {                                              // fuer den naechsten Seitenaufbau merken
      var vs = {};
      ["--tl-bg","--tl-surface","--tl-surface2","--tl-fg","--tl-muted","--tl-border","--tl-shadow","--tl-shadow-hi",
       "--tl-hl","--tl-hlp","--tl-accent","--tl-rowh","--tl-gap","--tl-radius"].forEach(function(k){
        var v = r.style.getPropertyValue(k); if(v) vs[k] = v;
      });
      localStorage.setItem("tl_themecache", JSON.stringify({ t:t, p:fix ? s.pal : "", v:vs }));
    } catch(e) {}
    var bg = pal.bg;
    $("head meta[name=theme-color]").remove();
    $("head").append('<meta name="theme-color" content="'+bg+'">');
    if(first !== true) $("tr.tl-tile").each(function(){ applyTile($(this)); });
    relayout();
  }

  // ---------------------------------------------------------------- SVG-Plots
  // Plots, die FHEM ausserhalb einer Gruppe in den Raum setzt (z.B. Raum nur mit Plots), bekommen
  // eigene Karten. Alle Plots werden skalierbar gemacht (viewBox), damit sie in Karte/Kachel passen.
  // Plots, die FHEM ohne Gruppe in den Raum setzt (z.B. Raum nur mit Plots), werden zu echten
  // Kacheln: eine Gruppe "Plots" im FHEM-Format, die der normale Aufbau dann wie alle anderen
  // behandelt (bearbeiten, Groesse, Reihenfolge, ausblenden ...). Die Zoom-/Blaetter-Knoepfe
  // kommen in jede Plot-Kachel.
  function plotRows() {
    var c = $("#content"), plots = c.children("div.SVGplot");
    if(!plots.length) return;
    var zoom = c.children("div.SVGlabel[data-name=svgZoomControl]");
    var tb = $('<table class="block wide" id="TYPE_Plots"><tbody></tbody></table>').insertBefore(plots.first()).children("tbody");
    plots.each(function(i){
      var lbl = $(this).nextAll("div.SVGlabel").not("[data-name=svgZoomControl]").first();
      var a = lbl.find("a[href*='detail=']").first();
      var name = lbl.attr("data-name") || (a.length ? a.text() : "Plot "+(i+1));
      var tr = $('<tr class="tl-plotsrc '+(i % 2 ? "even" : "odd")+'"><td><div class="col1"></div></td><td class="tl-plotcell" colspan="3"></td></tr>').appendTo(tb);
      tr.find(".col1").append(a.length ? a : $('<a></a>').attr("href", root()+"?detail="+encodeURIComponent(name)).text(name));
      var cell = tr.children(".tl-plotcell");
      if(zoom.length) cell.append(zoom.clone().removeAttr("data-name").addClass("tl-plotzoom"));
      cell.append(this);
      lbl.remove();
    });
    zoom.remove();
    c.children("br").remove();
  }
  // readingsGroup: FHEM liefert sie als Tabelle mit einer Zeile je Geraet - das sind keine einzelnen Kacheln.
  // Die ganze Tabelle kommt unveraendert in EINE Kachel (Geraet = die readingsGroup). FHEM aktualisiert, sortiert und
  // klappt sie weiter ueber ihre id. Gruppe = Attribut group (auch eine vorhandene), sonst "readingsGroup".
  function rgRows() {
    $("#content table.readingsGroup[id^='readingsGroup-']").each(function(){
      if($(this).parents("table.block").length) return;
      var rg = $(this), name = this.id.slice(14), outer = rg.parent().closest("table");
      var hd = outer.find(".devType").first(), link = hd.find("a[href*='detail=']").first(), tog = hd.find("a[onclick*='readingsGroup']").first();
      var grp = rg.attr("groupId") || "readingsGroup";
      var tb = $("#content .devType").filter(function(){ return this !== hd[0] && $.trim($(this).text()) == grp; }).first()
                 .closest("tr").next("tr").find("table.block").not(".readingsGroup").first().children("tbody").first();
      if(!tb.length) {
        var box = $('<table class="tl-rgbox"><tbody><tr><td><div class="devType"></div></td></tr><tr><td><table class="block wide"><tbody></tbody></table></td></tr></tbody></table>');
        box.find(".devType").text(grp);
        (outer.length ? outer : rg).before(box);
        tb = box.find("table.block > tbody");
      }
      var tr = $('<tr class="tl-rg"><td><div class="col1"></div></td><td class="tl-rgcell tl-extra tl-full" colspan="99"></td></tr>').appendTo(tb);
      var title = $.trim((link.length ? link : hd.clone().children("a").remove().end()).text().replace(/\u00a0/g, " ")) || name;
      tr.find(".col1").append($("<a></a>").attr("href", root()+"?detail="+encodeURIComponent(name)).text(title));
      if(tog.length) tog.text(T("Tabelle ein-/ausblenden")).addClass("tl-rgtog").appendTo(tr.children(".tl-rgcell"));   // Attribut visibility
      tr.children(".tl-rgcell").append(rg);
      if(!outer.find("table").length) outer.remove();
    });
  }
  function plotCards() {
    fitPlots();
    // FHEM laedt die Plots nach (und ersetzt sie beim Aktualisieren): jedes neue SVG anpassen
    if(window.MutationObserver && $("#content").length && !plotMO) {
      plotMO = new MutationObserver(function(recs){
        for(var i = 0; i < recs.length; i++) for(var j = 0; j < recs[i].addedNodes.length; j++) {
          var n = recs[i].addedNodes[j];
          if(n.nodeType == 1 && (n.matches("svg[id^='SVGPLOT']") || n.querySelector && n.querySelector("svg[id^='SVGPLOT']"))) { fitPlots(); return; }
        }
      });
      plotMO.observe($("#content")[0], { childList: true, subtree: true });
    }
  }
  var plotMO = null;
  function fitPlots() {
    $("svg[id^='SVGPLOT']").each(function(){
      if(this.getAttribute("viewBox")) return;
      var w = parseFloat(this.style.width) || parseFloat(this.getAttribute("width"));
      var h = parseFloat(this.style.height) || parseFloat(this.getAttribute("height"));
      if(!w || !h) return;
      this.setAttribute("viewBox", "0 0 "+w+" "+h);
      this.setAttribute("preserveAspectRatio", "xMidYMid meet");
      $(this).addClass("tl-svgfit").css("max-width", Math.round(w*1.6)+"px");
    });
  }

  // ---------------------------------------------------------------- Einstellungsseite
  // FHEMWEB-Menue "Select style" (?cmd=style select): dort stehen die Skin-Einstellungen
  // direkt auf der Seite unter der Stil-Liste, nicht als Panel.
  var setBox = null;
  function styleLink() {
    return $("#menu a").filter(function(){
      var h = (this.getAttribute("href") || "").replace(/%20|\+/g, " ");
      return /cmd=style select/.test(h);
    });
  }
  function settingsPage() {
    if(params().cmd != "style select") return;
    setBox = $('<div class="tl-setpage"></div>').prependTo("#content");
    // FHEMs Stil-Liste: eingeklappte Karte unter unseren Einstellungen
    var rest = setBox.nextAll().not("script,style,link");
    if(rest.length) {
      var dt = $('<details class="tl-stylecard"><summary>'+ic("m-palette")+
                 T('<span>Andere Stile (FHEM)</span>')+ic("chev")+'</summary><div class="tl-stylebody"></div></details>')
                 .insertAfter(setBox);
      dt.children(".tl-stylebody").append(rest);
    }
    // Formular erst aufbauen, wenn die Breite feststeht: sonst wird es fuer die falsche Spaltenzahl
    // angeordnet und springt danach um. Der Inhaltsbereich bleibt bis dahin unsichtbar.
    widthReady(function(){ updateMenu(); editSettings(); revealSoon(); });
  }
  // cb, sobald die Fensterbreite feststeht: in zwei Bildern hintereinander gleich und auf Touch-Geraeten nicht
  // breiter als der Bildschirm (kurz nach dem Laden melden Handys teils noch 980 px). Laengstens 800 ms.
  function widthReady(cb) {
    var t0 = Date.now(), last = -1, same = 0, mm = function(q){ return !!window.matchMedia && matchMedia(q).matches; };
    var touch = mm("(hover: none)") && window.screen && screen.width;
    var step = function(){
      // iOS meldet screen.width immer fuer Hochformat -> kurze bzw. lange Bildschirmseite selbst waehlen
      var w = window.innerWidth, max = !touch ? Infinity :
        mm("(orientation: portrait)") ? Math.min(screen.width, screen.height) : Math.max(screen.width, screen.height);
      if(!touch) { cb(); return; }                         // PC: Breite steht sofort fest
      same = w == last && w <= max + 1 ? same + 1 : 0;
      last = w;
      if(same >= 1 || Date.now() - t0 > 800) cb(); else requestAnimationFrame(step);
    };
    step();
  }

  // Kopfzeile erst zeigen, wenn alles da ist: Startwerte von FHEM, Symbole, Fensterbreite.
  // Sicherheitsnetz: spaetestens nach 2,5 s (tlHdrReveal, auch per CSS).
  var hdrWait = { vals:1, icons:1, width:1 };
  function hdrGo(k) {
    if(!hdrWait) return;
    delete hdrWait[k];
    if(Object.keys(hdrWait).length) return;
    hdrWait = null;
    // eigene FHEM-Icons der Werte sind CSS-Masken und kaemen sonst sichtbar nach
    var urls = $("#hdr .tl-himg").map(function(){
      var m = /url\(["']?(.*?)["']?\)/.exec(this.style.getPropertyValue("--tl-ico")); return m && m[1]; }).get();
    var open = urls.length + 1, done = function(){
      if(--open) return;
      updateActions(); hdrFit();                           // Platz neben den Knoepfen und Feldbreiten mit den echten Inhalten
      window.tlHdrReveal();
    };
    urls.forEach(function(u){ var i = new Image(); i.crossOrigin = "anonymous"; i.onload = i.onerror = done; i.src = u; });
    done();
  }
  // alle Geraete der Kopfzeile beantwortet (auch "gibt es nicht")?
  function hdrValsReady() {
    if(hdrWait && hdrAll()) hdrGo("vals");
  }
  function hdrAll() { return Object.keys(hdrNeeds()).every(function(d){ return hdrSeen[d]; }); }

  // Beim Seitenwechsel steht die Kopfzeile sofort wieder so da wie auf der vorigen Seite (Bild der Leiste, hoechstens
  // 10 Minuten alt). Regeln und Alarme rechnen damit nicht - gezeichnet wird neu, sobald die Werte von FHEM da sind.
  var hdrSnap = false;
  function snapKey() { var s = cfg.s; return JSON.stringify([s.hdr, s.mg, s.wx, s.wxdev, s.wxtemp, s.wxcond, LANG]); }
  function snapSave() {
    if(hdrSnap || !hdrAll()) return;
    var wx = $("#tl-wx");
    try {
      sessionStorage.setItem("tl_hsnap", JSON.stringify({ t:Date.now(), k:snapKey(), wx:wx.prop("hidden") ? "" : wx.html(), wt:wx.attr("title") || "",
        it:$("#tl-hitems").children().map(function(){ return { c:this.className, h:this.innerHTML, i:this._tlI, t:this.title }; }).get() }));
    } catch(e) {}
  }
  function snapLoad() {
    var o = null;
    try { o = JSON.parse(sessionStorage.getItem("tl_hsnap") || "null"); } catch(e) {}
    if(!o || o.k !== snapKey() || Date.now() - o.t > 6e5) return false;
    var box = $("#tl-hitems").empty().prop("hidden", !o.it.length);
    o.it.forEach(function(x){
      var e = $('<span role="button" tabindex="0"></span>').attr({ "class":x.c, title:x.t }).html(x.h).appendTo(box)[0];
      e._tlI = x.i;
    });
    $("#tl-wx").prop("hidden", !o.wx).html(o.wx).attr("title", o.wt);
    hdrSnap = true;
    hdrShow(o.it.length);
    setTimeout(function(){ if(hdrSnap) { hdrSnap = false; hdrDraw(); } }, 3000);   // FHEM antwortet nicht: nichts Altes stehen lassen
    return true;
  }
  function hdrShow(n) {
    $("#tl-hbar").prop("hidden", !n && $("#tl-wx").prop("hidden") && !$("#tl-hscr > #tl-clock:not([hidden])").length);
    $("#tl-hinfo").prop("hidden", $("#tl-hbar").prop("hidden") && $("#tl-clock").prop("hidden"));
    hdrFit();
  }

  // ---------------------------------------------------------------- Kopfzeile: eigene Werte, Wetter, Uhr, Befehlszeile
  // Alles in #hdr nebeneinander: Befehlszeile nimmt den Rest und wird schmaler, je mehr daneben steht.
  // Antippen der Befehlszeile: breiter (Tablet/PC: Uhr/Wetter weichen), Handy: bis zum rechten Rand, nur der Menueknopf bleibt.
  var clkT = null, wxT = null, hdrKey = "", hdrT = null;

  // Befehlszeile: Verlauf der eigenen Eingaben. FHEM schaltet die Vorschlaege des Browsers ab (autocomplete="off"), und
  // die koennte man von hier auch nicht loeschen. Nur in diesem Browser gespeichert, nicht im Export.
  var CmdHist = (function(){
    var KEY = "tl_cmdHist", MAX = 50, box = null, inp = null, hits = [], cur = -1;
    // sieht nach Zugangsdaten aus: nicht merken
    var SECRET = /passw|passwd|pwd|kennwort|token|secret|api.?key|basicauth|setkeyvalue|credential|\blogin\b/i;
    function load() {
      try { var a = JSON.parse(lsg(KEY) || "[]"); return Array.isArray(a) ? a.filter(function(x){ return typeof x == "string"; }) : []; }
      catch(e) { return []; }
    }
    function add(v) {
      v = $.trim(v);
      if(!v || v.length > 500 || SECRET.test(v)) return;
      var a = load().filter(function(x){ return x !== v; });
      a.unshift(v);
      try { localStorage.setItem(KEY, JSON.stringify(a.slice(0, MAX))); } catch(e) {}
    }
    function close() {
      if(box) box.remove();
      box = null; cur = -1;
      if(inp) inp.attr("aria-expanded", "false").removeAttr("aria-activedescendant");
    }
    function pos() {
      if(!box) return;
      var q = inp[0].getBoundingClientRect(), vv = window.visualViewport;
      box.css({ left:q.left, top:q.bottom + 4, width:q.width,          // Handy: nicht hinter die Tastatur
                maxHeight:Math.max(90, Math.min(320, (vv ? vv.offsetTop + vv.height : window.innerHeight) - q.bottom - 12)) });
    }
    function mark(i) {
      cur = i;
      var o = box.children().attr("aria-selected", "false");
      if(i < 0) { inp.removeAttr("aria-activedescendant"); return; }
      o.eq(i).attr("aria-selected", "true")[0].scrollIntoView({ block:"nearest" });
      inp.attr("aria-activedescendant", "tl-ch"+i);
    }
    function show(all) {                                    // ab 2 Zeichen, mit Pfeil runter auch ohne
      var q = $.trim(inp.val()).toLowerCase(), a = load();
      close();
      if(!all && q.length < 2) return;
      hits = a.filter(function(x){ var l = x.toLowerCase(); return l !== q && l.indexOf(q) >= 0; });
      hits = hits.filter(function(x){ return !x.toLowerCase().indexOf(q); })       // Treffer am Anfang zuerst
          .concat(hits.filter(function(x){ return x.toLowerCase().indexOf(q) > 0; })).slice(0, 8);
      if(!hits.length) return;
      box = $('<div id="tl-ch" role="listbox"></div>').attr("aria-label", T("Letzte Befehle")).html(hits.map(function(x, i){
        var p = x.toLowerCase().indexOf(q), n = q.length;
        return '<div role="option" id="tl-ch'+i+'" aria-selected="false">'+esc(x.slice(0, p))+(n ? '<b>'+esc(x.slice(p, p + n))+'</b>' : '')+esc(x.slice(p + n))+'</div>';
      }).join("")).appendTo("body");
      box.on("mousedown", function(e){ e.preventDefault(); })                      // Fokus bleibt im Feld
         .on("click", "[role=option]", function(){ take($(this).index()); });
      inp.attr("aria-expanded", "true");
      pos();
    }
    function take(i) {                                      // nur einsetzen, abgeschickt wird mit Enter
      inp.val(hits[i]); close();
      inp[0].focus(); inp[0].setSelectionRange(hits[i].length, hits[i].length);
    }
    function key(e) {
      if(e.key == "ArrowDown" || e.key == "ArrowUp") {
        if(!box) { if(e.key == "ArrowUp") return; show(true); if(!box) return; }
        e.preventDefault();
        var n = hits.length + 1;                            // eine Stelle mehr: wieder im Feld
        mark((cur + 1 + (e.key == "ArrowDown" ? 1 : n - 1)) % n - 1);
      } else if(box && e.key == "Escape") { e.preventDefault(); e.stopImmediatePropagation(); close(); }
      else if(box && cur >= 0 && (e.key == "Enter" || e.key == "Tab")) { e.preventDefault(); take(cur); }
    }
    return {
      bind: function(i){
        inp = i.attr({ role:"combobox", "aria-autocomplete":"list", "aria-expanded":"false", "aria-controls":"tl-ch" });
        inp.on("keydown", key).on("input", function(){ show(false); }).on("blur", close);
        $(window).on("resize", pos);
        inp.closest("#hdr").on("transitionend", pos);       // Feld wird beim Antippen breiter
        if(window.visualViewport) window.visualViewport.addEventListener("resize", pos);
        var f = inp.closest("form")[0];                     // capture: FHEM leert das Feld bei manchen Befehlen selbst
        if(f) f.addEventListener("submit", function(){ add(inp.val()); close(); }, true);
      },
      count: function(){ return load().length; },
      dialog: function(done){                              // ein Befehl je Zeile, neueste oben
        var d = openDlg(
          '<form method="dialog" class="tl-form tl-small">'+
            '<header><div><h3>'+T("Verlauf bearbeiten")+'</h3><div class="tl-sub">'+T("ein Befehl je Zeile, die neuesten oben")+'</div></div>'+
              '<button type="button" class="tl-x" data-close="cancel" aria-label="'+T("Schlie\u00dfen")+'">'+ic("x")+'</button></header>'+
            '<textarea name="hist" class="tl-chedit" rows="12" wrap="off" spellcheck="false" autocapitalize="off" autocomplete="off" aria-label="'+T("Verlauf bearbeiten")+'"></textarea>'+
            '<footer><span class="tl-sp"></span><button type="button" class="tl-btn" data-close="cancel">'+T("Abbrechen")+'</button>'+
              '<button type="submit" class="tl-btn tl-primary" value="ok">'+T("Speichern")+'</button></footer>'+
          '</form>', function(rv){
            if(rv != "ok") return;
            var seen = {}, a = ta.value.split("\n").map($.trim).filter(function(x){
              return x && x.length <= 500 && !seen["="+x] && (seen["="+x] = 1);
            }).slice(0, MAX);
            try { if(a.length) localStorage.setItem(KEY, JSON.stringify(a)); else localStorage.removeItem(KEY); } catch(e) {}
            done();
          });
        var ta = d.querySelector("textarea");
        ta.value = load().map(function(x){ return x.replace(/\s*\n\s*/g, " "); }).join("\n");
        ta.setSelectionRange(0, 0); ta.scrollTop = 0;
      },
      clear: function(){ try { localStorage.removeItem(KEY); } catch(e) {} close(); }
    };
  })();

  function hdrInfo() {
    mgRefresh();
    var hdr = $("#hdr");
    if(!hdr.length) return;
    var inp = hdr.find("input.maininput").first();
    if(inp.length && !inp.data("tlCmd")) {
      inp.data("tlCmd", 1).attr("autocomplete", "off");
      inp.parentsUntil("#hdr").last().addClass("tl-cmdwrap");
      var ft = null;
      CmdHist.bind(inp);                                   // zuerst: Esc schliesst erst die Vorschlaege
      inp.on("focus", function(){ clearTimeout(ft); $("body").addClass("tl-cmdfocus"); })
         .on("blur", function(){ ft = setTimeout(function(){ $("body").removeClass("tl-cmdfocus"); }, 120); })
         .on("keydown", function(e){ if(e.key == "Escape") this.blur(); });
      // Handy: der Menueknopf bleibt neben der Eingabe sichtbar. iOS nimmt beim Antippen den Fokus nicht weg -> selbst beenden
      $(document).on("click", "#tl-burger", function(){
        if(!$("body").hasClass("tl-cmdfocus")) return;
        clearTimeout(ft); inp.blur(); clearTimeout(ft); $("body").removeClass("tl-cmdfocus");
      });
    }
    $("body").toggleClass("tl-nocmd", !lsb("tl_cmdline", cfg.s.cmdline !== false));
    var box = $("#tl-hinfo");
    if(!box.length) {
      box = $('<div id="tl-hinfo"><div id="tl-hscr"><span id="tl-hitems" hidden></span><span id="tl-wx" class="tl-hi" role="button" tabindex="0" hidden></span></div>'+
              '<span id="tl-clock" class="tl-hi" hidden></span></div>').appendTo(hdr);
      var scr = $("#tl-hscr")[0];
      hdrPopBind();
      hScroller(scr, "tl-hbar", function(){ return hdrCell; });
      scr._tlFit = hdrFit;
      // Position merken: FHEM laedt bei jedem Raumwechsel die Seite neu
      var pt = null;
      scr.addEventListener("scroll", function(){
        clearTimeout(pt);
        pt = setTimeout(function(){ if(hdrCell && scr.clientWidth) try { sessionStorage.setItem("tl_hpos", Math.round(scr.scrollLeft/hdrCell)); } catch(e) {} }, 200);
      }, { passive:true });
      // Handy: Uhr scrollt mit, damit Platz fuer die Werte bleibt; sonst steht sie fest rechts
      var mq = window.matchMedia("(max-width: 600px)"), place = function(){
        if(mq.matches) $("#tl-clock").appendTo("#tl-hscr"); else $("#tl-clock").appendTo("#tl-hinfo");
        hdrFit();
      };
      mq.addEventListener ? mq.addEventListener("change", place) : mq.addListener(place);
      setTimeout(place, 0);
    }
    var ck = $("#tl-clock");
    clearTimeout(clkT);
    if(cfg.s.clock) {
      var tick = function(){
        var n = new Date(), p = function(x){ return ("0"+x).slice(-2); };
        ck.html('<span class="tl-hii"><b>'+p(n.getHours())+':'+p(n.getMinutes())+'</b><small>'+
          ["So","Mo","Di","Mi","Do","Fr","Sa"].map(function(x, i){ return LANG == "en" ? ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"][i] : x; })[n.getDay()]+' '+dayMon(n.getDate(), n.getMonth()+1)+'</small></span>');
        clkT = setTimeout(tick, (60 - n.getSeconds())*1000 + 50);
      };
      ck.prop("hidden", false); tick();
    } else ck.prop("hidden", true).empty();
    if(!hdrKey) {
      window.addEventListener("pagehide", snapSave);
      if(snapLoad()) hdrGo("vals");
    }
    hdrDraw();
    // andere Geraete/Readings als bisher: Startwerte holen (beim Tippen in den Einstellungen gebuendelt)
    var first = !hdrKey, key = JSON.stringify(hdrNeeds());
    if(first) alSaved();
    if(key != hdrKey) { hdrKey = key; clearTimeout(hdrT); hdrT = setTimeout(hdrLoad, first ? 0 : 700); }
  }

  // --- Werte in der Kopfzeile: live ueber FHEMs Inform-Kanal, kein Polling.
  // cfg.s.hdr = [{ d:Geraet, r:Reading, i:Icon, l:Beschriftung, u:Einheit, n:Nachkommastellen }]
  // FHEM schickt nur Ereignisse der Geraete, die im Inform-Filter der Seite stehen (Raum bzw. Geraet).
  // Darum haengen wir die Geraete der Kopfzeile beim Verbinden an diesen Filter an.
  // Startwerte: FW_queryValue, Aenderungen: informId + setValueFn (siehe hdrLoad). Einmal gelesen wird nur beim (Neu-)Verbinden:
  // FHEM liefert Readings, die sich waehrend einer Unterbrechung geaendert haben, nicht nach.
  var infDevs = null, hdrGone = {}, hdrSeen = {};      // infDevs: Geraete im Filter der offenen Verbindung
  function wxHour() { return "fc0_"+new Date().getHours()+"_"; }
  function hdrList() { return ($.isArray(cfg.s.hdr) ? cfg.s.hdr : []).filter(function(h){ return h && h.d; }); }
  function hdrNeeds() {
    var out = {}, add = function(d, r){ if(/^[\w.]+$/.test(d)) (out[d] = out[d] || {})[r] = 1; };
    if(!cfg) return out;
    hdrList().forEach(function(h){
      add(h.d, h.r || "state");
      if(h.al == "alarm" && webName) add(webName, alId(h));      // gemeinsamer Zustand (ausgeloest/quittiert)
    });
    mgList().forEach(function(g){
      mgMem(g).forEach(function(m){ add(m.d, m.r); });
      if(+g.n3 && webName) add(webName, mgId(g));
    });
    // Kachelwerte aus anderen Geraeten (nur Kacheln dieser Seite): liegen evtl. in keinem Raum dieser Seite -> mit anmelden
    $("tr.tl-tile").each(function(){ rdList(this.getAttribute("data-dev")).forEach(function(h){ if(h.d) add(h.d, h.r); }); });
    if(cfg.s.wx && cfg.s.wxdev) {
      var H = wxHour();
      [cfg.s.wxtemp || "temperature", cfg.s.wxcond || "icon", "condition", H+"TTT", H+"ww", H+"wwd", H+"Neff", H+"SunUp"]
        .forEach(function(r){ add(cfg.s.wxdev, r); });
    }
    return out;
  }
  // "type=status;filter=<devspec>;since=..." -> Geraete ergaenzen
  function infFilter(q) {
    var m = /^type=status;filter=([^;]*)(;[\s\S]*)$/.exec(q), devs = Object.keys(hdrNeeds()).concat(Voice.specs());
    if(!m || !devs.length || m[1] == "room=all" || m[1] == ".*" || m[1] == "NAME=.*") return q;   // schon alle Geraete
    var base = m[1] == "room=Unsorted" ? "room!=.+" : m[1];       // Sonderfall, den FHEM nur alleinstehend kennt
    return "type=status;filter="+(base ? base+"," : "")+devs.join(",")+m[2];
  }
  if(typeof window.FW_longpoll == "function") (function(){
    var orig = window.FW_longpoll;
    window.FW_longpoll = function(){
      // FHEM baut den Filter in FW_longpoll selbst zusammen; nur waehrend dieses Aufrufs greifen wir ihn ab
      var enc = window.encodeURIComponent;
      window.encodeURIComponent = function(v){ return enc(typeof v == "string" ? infFilter(v) : v); };
      var again = !!infDevs;                                  // Verbindung war weg: Werte koennen veraltet sein
      infDevs = hdrNeeds(); Voice.linked();
      try { return orig.apply(this, arguments); }
      finally {
        window.encodeURIComponent = enc;
        clearTimeout(hdrT); hdrT = setTimeout(function(){ hdrLoad(); if(again) loadRuleReadings(); }, 500);
      }
    };
  })();
  function hdrReconnect() {
    var c = window.FW_pollConn;
    // alte Verbindung stumm schalten: ihr "close" wuerde sonst die neue abbrechen (Endlosschleife)
    if(c) c.onclose = c.onerror = c.onmessage = c.onreadystatechange = null;
    window.FW_longpoll();
  }
  function hdrLoad() {
    var need = hdrNeeds(), box = $("#tl-hsub");
    if(!box.length) box = $('<span id="tl-hsub" hidden></span>').appendTo("#tl-hinfo");
    // je Reading ein unsichtbares Element mit informId: FHEM ruft bei jedem Ereignis dessen setValueFn auf,
    // der Startwert geht durch dieselbe Funktion
    var sub = {};
    box.empty();
    Object.keys(need).forEach(function(d){
      sub[d] = {};
      Object.keys(need[d]).forEach(function(r){
        var el = $("<i></i>").attr("informId", r == "STATE" ? d : d+"-"+r).appendTo(box)[0];
        el.setValueFn = function(v){
          if(!hdrBatch && rv(d, r) !== v) rvT[d+"|"+r] = Date.now();     // hat sich gerade geaendert
          setRv(d, r, v); if(!hdrBatch) hdrSoon(); };
        sub[d][r] = el;
      });
    });
    var ask = $.extend(true, {}, need);
    hdrList().forEach(function(h){ if(h.al && +h.am && h.r != "STATE" && ask[h.d]) ask[h.d][(h.r || "state")+"~"] = 1; });
    mgList().forEach(function(g){ if(+g.am) mgMem(g).forEach(function(m){ if(m.r != "STATE" && ask[m.d]) ask[m.d][m.r+"~"] = 1; }); });
    mgNames();
    fwReadings(ask, function(R){
      var neu = false;
      hdrBatch = true;                                     // Meldungen erst pruefen, wenn alle Werte da sind
      Object.keys(R).forEach(function(d){
        hdrSeen[d] = 1;
        if(!R[d]) { hdrGone[d] = 1; return; }
        delete hdrGone[d];
        if(infDevs && !infDevs[d]) neu = true;             // kennt die offene Verbindung noch nicht
        for(var r in R[d]) if(sub[d] && sub[d][r]) sub[d][r].setValueFn(R[d][r]);
      });
      hdrBatch = false;
      alStart(R);
      hdrDraw();
      $("tr.tl-tile").each(function(){ drawRd($(this)); });
      hdrValsReady();
      if(neu) hdrReconnect();
    }, function(){ hdrSnap = false; hdrDraw(); hdrGo("vals"); });
    hdrValsReady();                                        // nichts abzufragen
  }
  // Wert -> [Text, Einheit]. "21.5 \u00b0C" wird zerlegt, Datum/Uhrzeit/Text bleiben unveraendert
  function hdrFmt(v, h) {
    v = $.trim(String(v).replace(/\u2424/g, " "));       // FHEM liefert Zeilenumbrueche als \u2424
    var m = /^([+-]?\d+(?:\.\d+)?)(?:\s*([^\d\s:.,\/+-][^\d]*))?$/.exec(v), u = h.u || "";
    if(!m) return [v, u];
    var t = m[1];
    if(h.n !== undefined && h.n !== "") { t = (+t).toFixed(+h.n); if(+t === 0) t = t.replace("-", ""); }
    return [dec(t), u || $.trim(m[2] || "")];
  }
  function hdrIcon(i) {
    if(!i) return "";
    if(P.hasOwnProperty(i)) return ic(i);
    if(/^[\w.\-]+(@.*)?$/.test(i))                         // FHEM-Icon (iconPath), einfaerbbar
      return '<span class="tl-iw tl-himg" style="--tl-ico:url(&quot;'+esc(root()+"/icons/"+encodeURIComponent(i.replace(/@.*/, "")))+'&quot;)"></span>';
    return '<span class="tl-hemo">'+esc(i)+'</span>';      // Emoji / Zeichen
  }
  // Live-Werte kommen oft im Schwung: gesammelt hoechstens alle 100 ms zeichnen. Bewusst setTimeout statt
  // requestAnimationFrame - das steht in Hintergrund-Tabs still, Alarme kaemen dann nicht.
  var hdrSn = 0;
  function hdrSoon() { if(!hdrSn) hdrSn = setTimeout(function(){ hdrSn = 0; hdrDraw(); }, 100); }
  function hdrDraw() {
    var box = $("#tl-hitems"), L = hdrList();
    if(!box.length) return;
    if(hdrSnap) { if(!hdrAll()) return; hdrSnap = false; }  // Bild der vorigen Seite, bis alle Werte da sind
    alEval();
    // aktive Meldungen nach vorne (Alarm, Warnung, Info), "nur bei Meldung" sonst ausblenden
    var RANK = { alarm:3, warn:2, info:1 };
    L = L.map(function(h, i){ var a = alState(h); return { h:h, a:a, i:i, p:a.on ? RANK[h.al] : 0 }; })
         .filter(function(x){ return x.p || !(x.h.al && x.h.ah); })
         .concat(mgList().map(function(g, i){ var a = mgState(g); return { g:g, a:a, i:1000+i, p:RANK[a.lv] || 0 }; })
           .filter(function(x){ return x.p || x.a.n || x.a.neu.length || !x.g.ah; }))
         .sort(function(x, y){ return y.p - x.p || x.i - y.i; });
    var it = L.map(function(x){
      if(x.g) return mgItem(x);
      var h = x.h, r = h.r || "state", v = rv(h.d, r), tip = (h.l ? h.l+" \u2013 " : "")+h.d+":"+r, val, txt = "", num = false;
      if(hdrGone[h.d]) { val = '<span class="tl-wxerr">?</span>'; tip = T("Ger\u00e4t \u201e")+h.d+T("\u201c nicht gefunden"); }
      else if(v === undefined) {
        val = '<b>\u2013</b>';
        if(hdrSeen[h.d]) tip = T("Reading \u201e")+r+T("\u201c gibt es bei ")+h.d+T(" nicht");
      } else {
        var y = hdrFmt(v, h); num = /^[+-]?\d+([.,]\d+)?$/.test(y[0]);
        val = '<b>'+esc(y[0])+'</b>'+(y[1] ? '<small>'+esc(y[1])+'</small>' : '');
      }
      if(x.p) { txt = h.at || h.l || ""; tip += v === undefined ? "" : " = "+v; }
      // aktive Meldung: Text statt Name; der Wert bleibt nur dabei, wenn er eine Zahl ist
      return [tip, '<span class="tl-hii">'+hdrIcon(h.i || (x.p ? (x.p == 1 ? "m-bell" : "h-smoke") : ""))+
        (txt ? '<b class="tl-alt">'+esc(txt)+'</b>' : h.l ? '<em>'+esc(h.l)+'</em>' : '')+
        (txt && !num ? '' : '<span class="tl-hv">'+val+'</span>')+'</span>',
        "tl-hi"+(x.p ? " tl-lv-"+h.al+(x.a.k == "on" ? " tl-blink" : "") : ""), x.i];
    });
    // nur geaenderte Werte anfassen: die Leiste behaelt ihre Scrollposition, auch waehrend des Wischens
    while(box[0].children.length > it.length) box[0].lastChild.remove();
    it.forEach(function(x, i){
      var e = box[0].children[i] || $('<span class="tl-hi" role="button" tabindex="0"></span>').appendTo(box)[0];
      e._tlI = x[3];
      if(e._tlH !== x[1]) { e._tlH = x[1]; e.innerHTML = x[1]; }
      if(e.title !== x[0]) e.title = x[0];
      if(e.className !== x[2]) e.className = x[2];
    });
    box.prop("hidden", !L.length);
    wxDraw();
    hdrShow(L.length);
    // neue Meldung: Leiste an den Anfang, damit sie zu sehen ist
    var np = L.filter(function(x){ return x.p; }).length;
    if(np > alCount && $("#tl-hscr")[0].scrollTo) $("#tl-hscr")[0].scrollTo({ left:0, behavior:"smooth" });
    alCount = np;
    if(hdrPopI !== null) hdrPopDraw();
  }

  // Antippen eines Werts: Feld mit vollem Text, Wert und Zeit (auf dem Handy ist oben wenig Platz)
  var hdrPopI = null, hdrPopT = "", hdrPopEl = null;       // Index in hdrList() bzw. "wx"
  function hdrPopClose() { hdrPopI = null; hdrPopEl = null; $("#tl-hpop").remove(); }
  function hdrPopOpen(el, i) {
    if(hdrPopI === i) { hdrPopClose(); return; }
    hdrPopClose();
    hdrPopI = i; hdrPopEl = el; hdrPopT = ""; mgAllV = false;
    $('<div id="tl-hpop" role="dialog" aria-label="Details"></div>').appendTo("body");
    hdrPopDraw();
    if(mgOf(i)) { mgAges(mgOf(i)); return; }
    var h = i == "wx" ? null : hdrList()[i], r = h && (h.r || "state");
    if(h && r != "STATE" && /^[\w.]+$/.test(h.d) && /^[\w.\-\/:+]+$/.test(r))
      fwQuery('ReadingsTimestamp("'+h.d+'","'+r+'","")', function(t){
        var m = /^(\d+)-(\d+)-(\d+) (\d+:\d+:\d+)/.exec(t);
        if(hdrPopI === i && m) { hdrPopT = rv(h.d, r)+"|"+dayMon(m[3], m[2])+" "+m[4]+T(" Uhr"); hdrPopDraw(); }
      });
  }
  function hdrPopDraw() {
    var box = $("#tl-hpop"), h = hdrPopI == "wx" ? null : mgOf(hdrPopI) ? { d:"" } : hdrList()[hdrPopI], ico, title, val, dev, lv = "", info = [], ack = "";
    if(!box.length) return;
    if(/^m\d/.test(hdrPopI) && !mgOf(hdrPopI)) { hdrPopClose(); return; }
    if(hdrPopI == "wx") {
      dev = cfg.s.wxdev; ico = $("#tl-wx .tl-iw").prop("outerHTML") || ""; title = T("Wetter"); val = $("#tl-wx").attr("title") || "";
    } else {
      if(!h) { hdrPopClose(); return; }
      var r = h.r || "state", v = rv(h.d, r), a = alState(h), y = v === undefined ? null : hdrFmt(v, h);
      dev = h.d; title = (a.on && h.at) || h.l || h.d;
      val = hdrGone[h.d] ? T("Ger\u00e4t nicht gefunden") : y ? y[0]+(y[1] ? "\u00a0"+y[1] : "") : T("kein Wert");
      ico = hdrIcon(h.i || (a.on ? (h.al == "info" ? "m-bell" : "h-smoke") : ""));
      if(a.on) {
        lv = h.al;
        info.push({ info:"Info", warn:T("Warnung"), alarm:"Alarm" }[h.al]+(a.k == "on" ? T(" \u2013 noch nicht quittiert") : a.k == "ack" ? T(" \u2013 quittiert") : ""));
        if(a.k == "on") ack = '<button type="button" class="tl-btn tl-primary" data-alack="'+esc(alId(h))+T('">Quittieren</button>');
      }
      // Zeit nur, solange sie zum gezeigten Wert gehoert
      if(hdrPopT && hdrPopT.indexOf(v+"|") == 0) info.push(T("Stand: ")+hdrPopT.slice(String(v).length + 1));
      info.push(h.d+":"+r);
    }
    var html = mgOf(hdrPopI) ? mgPop(mgOf(hdrPopI)) : '<div class="tl-hph">'+ico+'<b>'+esc(title)+T('</b><button type="button" class="tl-x" data-hpx aria-label="Schlie\u00dfen">')+ic("h-del")+'</button></div>'+
      '<div class="tl-hpv">'+esc(val)+'</div>'+info.map(function(t){ return '<div class="tl-hpi">'+esc(t)+'</div>'; }).join("")+
      '<div class="tl-hpb">'+ack+(dev && !hdrGone[dev] ? '<a class="tl-btn" href="'+esc(root()+"?detail="+encodeURIComponent(dev))+T('">Ger\u00e4t \u00f6ffnen</a>') : '')+'</div>';
    if(mgOf(hdrPopI)) lv = mgState(mgOf(hdrPopI)).lv;
    if(box.data("h") !== html) {
      var sc = box.find(".tl-mgl").scrollTop();
      box.data("h", html).attr("data-lv", lv).html(html).find(".tl-mgl").scrollTop(sc || 0);
    }
    var hb = $("#hdr")[0].getBoundingClientRect(), W = document.documentElement.clientWidth, w = box.outerWidth();
    var e = hdrPopEl && hdrPopEl.getBoundingClientRect(), x = e ? e.left + e.width/2 - w/2 : W - w - 8;
    if(!box.data("pos")) box.data("pos", 1).css({ top:hb.bottom + 6, left:Math.max(8, Math.min(W - w - 8, x)) });
  }
  function hdrPopBind() {
    $("#tl-hinfo").on("click", ".tl-hi:not(#tl-clock)", function(){ hdrPopOpen(this, this.id == "tl-wx" ? "wx" : this._tlI); })
      .on("keydown", ".tl-hi:not(#tl-clock)", function(e){ if(e.key == "Enter" || e.key == " ") { e.preventDefault(); this.click(); } });
    $(document).on("click", "#tl-hpop [data-hpx]", hdrPopClose)
      .on("click", "#tl-hpop [data-mgallv]", function(){ mgAllV = true; hdrPopDraw(); })
      .on("click", "#tl-hpop [data-mgv]", function(){      // [Gruppe, Nr., Reading, Wert, b|k]
        var a = JSON.parse(this.getAttribute("data-mgv")), l = JSON.parse(JSON.stringify(cfg.s.mg || []));
        l.forEach(function(g){ var e = g.k == a[0] && (g.rs || [])[a[1]]; if(e && e.r == a[2]) e[a[4]] = (e[a[4]] || []).concat(a[3]); });
        cfg.s = $.extend({}, cfg.s, { mg:l });
        save(true); hdrDraw();
      })
      .on("click", "#tl-hpop [data-alack]", function(){ alAck(this.getAttribute("data-alack")); })
      .on("keydown", function(e){ if(e.key == "Escape" && hdrPopI !== null) hdrPopClose(); })
      .on("pointerdown", function(e){ if(hdrPopI !== null && !$(e.target).closest("#tl-hpop,#tl-hbar").length) hdrPopClose(); });
    $(window).on("resize", function(){ if(hdrPopI !== null) hdrPopClose(); });
  }

  // ---------------------------------------------------------------- Meldungen (Info / Warnung / Alarm)
  // Regel am Kopfzeilen-Wert: al=Stufe, ao=Vergleich, av=Vergleichswert, at=Text, am=erst nach x Minuten,
  // ah=nur bei Meldung anzeigen, as=Ton. Info und Warnung gelten, solange die Bedingung zutrifft.
  // Ein Alarm bleibt stehen, bis er quittiert ist. Sein Zustand liegt als Reading am FHEMWEB-Geraet
  // (tl_alarm_...: "on <Zeit>" | "ack <Zeit>" | "off") und kommt per Inform auf alle offenen Seiten.
  var AL_DELAY = 500;                            // ms: so lange muss die Bedingung mindestens zutreffen (gegen Flackern)
  function alWait(h) { return Math.max((+h.am || 0)*60000, AL_DELAY); }
  var hdrBatch = false, alReady = false, alT = null, alCount = 0, alRules = [], alSince = null, alTestE = null, alSig = null;
  function alId(h) {
    var k = [h.d, h.r || "state", h.ao || "=", h.av || ""].concat(h.mk || []).join("|"), n = 5381;
    for(var i = 0; i < k.length; i++) n = ((n*33) ^ k.charCodeAt(i)) >>> 0;
    return "tl_alarm_"+(h.d+"_"+(h.r || "state")).replace(/[^\w.]/g, "_").slice(0, 40)+"_"+n.toString(36);
  }
  function alNow() {
    var n = new Date(), p = function(x){ return ("0"+x).slice(-2); };
    return n.getFullYear()+"-"+p(n.getMonth()+1)+"-"+p(n.getDate())+" "+p(n.getHours())+":"+p(n.getMinutes());
  }
  // gespeicherte Regeln: nur sie loesen Alarme aus, nicht halb eingetippte in den Einstellungen
  function alSaved() {
    alRules = cfg ? JSON.parse(JSON.stringify(hdrList().filter(function(h){ return h.al; }))) : [];
    mgRules = cfg ? JSON.parse(JSON.stringify(mgList())) : [];
  }
  function alRaw(h) {
    if(h.en) { var ev = hdrGone[h.d] ? undefined : rv(h.d, h.r); return ev === undefined ? undefined : mgChk(h.en, ev) == "bad"; }
    if(!h.al || h.av === undefined || h.av === "" || hdrGone[h.d]) return undefined;
    return testRule(rv(h.d, h.r || "state"), h.ao || "=", h.av);
  }
  // "erst nach x Minuten": seit wann trifft es zu? Bleibt ueber Seitenwechsel erhalten (FHEM laedt die Seite neu)
  function alStart(R) {
    if(!alSince) try { alSince = JSON.parse(localStorage.getItem("tl_alsince")) || {}; } catch(e) {}
    alSince = alSince || {};
    var now = Date.now(), all = hdrList();
    mgList().forEach(function(g){ all = all.concat(mgMem(g)); });
    all.forEach(function(h){
      if(!h.al || !alRaw(h)) return;
      // ohne eigene Minuten: was beim Laden der Seite schon ansteht, gleich zeigen
      if(!+h.am) { if(!alReady) alSince[alId(h)] = { t:0, s:now }; return; }
      var id = alId(h), age = R[h.d] && +R[h.d][(h.r || "state")+"~"];
      if(!alSince[id] || now - alSince[id].s > 120000) alSince[id] = { t:now - (age || 0)*1000, s:now };
    });
    alReady = true;
  }
  function alOn(h) {
    var raw = alRaw(h), id = alId(h), now = Date.now();
    if(!raw) { if(alSince) delete alSince[id]; return raw; }
    if(!alSince) return false;
    if(!alSince[id]) alSince[id] = { t:now, s:now };
    alSince[id].s = now;
    return now >= alSince[id].t + alWait(h);
  }
  function alState(h) {
    if(!h.al || !alReady) return { on:false };
    var k = h.al == "alarm" ? String(rv(webName, alId(h)) || "off").split(" ")[0] : "";
    return { on:alOn(h) === true || k == "on", k:k };
  }
  function alSet(id, v) {
    setRv(webName, id, v);                                 // sofort hier, per Inform auf den anderen Geraeten
    if(webName) fhemPost("setreading "+webName+" "+id+" "+v);
  }
  function alEval() {
    if(!alReady || !cfg) return;
    clearTimeout(alT);
    var wait = Infinity, open = [], lv = {}, seen = {}, now = Date.now();
    alRules.forEach(function(h){
      var id = alId(h), on = alOn(h), raw = alRaw(h);
      if(raw && !on) wait = Math.min(wait, Math.max(20, alSince[id].t + alWait(h) - now + 10));
      if(raw && +h.am) wait = Math.min(wait, 30000);
      if(h.al == "alarm" && !hdrSeen[webName]) return;     // Zustand noch nicht da: sonst loest ein quittierter Alarm neu aus
      if(h.al == "alarm" && !seen[id]) {
        seen[id] = 1;
        var st = String(rv(webName, id) || "off"), k = st.split(" ")[0];
        if(on && k != "on" && k != "ack") { st = "on "+alNow(); k = "on"; alSet(id, st); }
        else if(raw === false && k == "ack") { alSet(id, "off"); k = "off"; }   // vorbei: darf wieder ausloesen
        if(k == "on") { open.push({ id:id, h:h, t:st.slice(3), raw:raw }); on = true; }
      }
      if(on && h.al != "info" && lv[h.d] != "alarm") lv[h.d] = h.al;
    });
    mgRules.forEach(function(g){
      var e = mgEval(g), id = mgId(g), l = mgLv(g, e.n);
      wait = Math.min(wait, e.wait);
      if(+g.n3 && hdrSeen[webName]) {
        var st = String(rv(webName, id) || "off"), k = st.split(" ")[0];
        if(l == "alarm" && k != "on" && k != "ack") { st = "on "+alNow(); k = "on"; alSet(id, st); }
        else if(k == "ack" && e.all && e.raw < +g.n3) { alSet(id, "off"); k = "off"; }   // e.all: alle Werte bekannt
        if(k == "on") {
          l = "alarm";
          open.push({ id:id, t:st.slice(3), raw:e.all && e.raw < +g.n3 ? false : true, sub:e.hits.map(function(m){ return mgName(m.d); }).join(", "),
                      h:{ d:"", i:g.i, at:mgText(g, e.n), as:g.as } });
        }
      }
      if(l == "warn" || l == "alarm") e.hits.forEach(function(m){ if(lv[m.d] != "alarm") lv[m.d] = l; });
    });
    if($(".tl-mgs").length) mgList().forEach(function(g){ wait = Math.min(wait, mgEval(g).wait); });   // Vorschau
    // noch nicht gespeicherte Regeln in den Einstellungen: Vorschau nach derselben Wartezeit
    if($(".tl-hrow").length) hdrList().forEach(function(h){ if(alRaw(h) && !alOn(h)) wait = Math.min(wait, AL_DELAY + 10); });
    if(wait < Infinity) {
      alT = setTimeout(hdrDraw, wait);
      try { localStorage.setItem("tl_alsince", JSON.stringify(alSince)); } catch(e) {}
    }
    $("tr.tl-tile").each(function(){
      var l = lv[this.getAttribute("data-dev")];
      $(this).toggleClass("tl-al-warn", l == "warn").toggleClass("tl-al-alarm", l == "alarm");
    });
    if(alTestE) open.unshift(alTestE);
    alBanner(open);
  }
  function alBanner(open) {
    var box = $("#tl-alarm"), today = alNow().slice(0, 10);
    var rows = open.map(function(o){
      var h = o.h, v = o.id == "test" ? undefined : rv(h.d, h.r || "state"), y = v === undefined ? null : hdrFmt(v, h);
      var t = o.t.slice(0, 10) == today ? o.t.slice(11) : dayMon(o.t.slice(8, 10), o.t.slice(5, 7))+" "+o.t.slice(11);
      return '<div class="tl-alr">'+hdrIcon(h.i || "h-smoke")+
        '<div class="tl-alx"><b>'+esc(h.at || h.l || h.d)+'</b><small>'+(o.id == "test" ? "Test" : T("seit ")+esc(t)+T(" Uhr")+
          (y ? " \u00b7 "+esc(y[0]+(y[1] ? "\u00a0"+y[1] : "")) : "")+(o.raw === false ? T(" \u00b7 inzwischen wieder normal") : "")+(o.sub ? " \u00b7 "+esc(o.sub) : ""))+'</small></div>'+
        '<button type="button" data-alack="'+esc(o.id)+T('">Quittieren</button></div>');
    }).join("");
    if(rows && open.length > 1) rows += T('<div class="tl-alr tl-alall"><button type="button" data-alack="*">Alle quittieren</button></div>');
    if(rows) rows += T('<button type="button" class="tl-almute" hidden>Ton ist vom Browser blockiert \u2013 hier tippen</button>');
    alSound(open.some(function(o){ return o.h.as; }));
    if(rows === (alSig || "")) return;
    var more = rows && !alSig;
    alSig = rows;
    if(!rows) box.remove();
    else {
      if(!box.length) box = $('<div id="tl-alarm" role="alert"></div>').appendTo("body")
        .on("click", "[data-alack]", function(){ alAck(this.getAttribute("data-alack")); });
      box.html(rows);
    }
    alHeight();
    alSnd.show();
    if(more) Motion.alarm();                               // Standby-Vorhang weg
  }
  function alAck(id) {                                     // id, "*" = alle, "test" = Probealarm
    if(id == "test" || id == "*") alTestE = null;
    alRules.forEach(function(h){
      var i = alId(h);
      if((id == "*" || id == i) && h.al == "alarm" && /^on/.test(rv(webName, i) || "")) alSet(i, "ack "+alNow());
    });
    mgRules.forEach(function(g){
      var i = mgId(g);
      if((id == "*" || id == i) && /^on/.test(rv(webName, i) || "")) alSet(i, "ack "+alNow());
    });
    hdrDraw();
  }

  // ---------------------------------------------------------------- Meldegruppen: viele Geraete -> eine Zahl, eine Meldung
  // cfg.s.mg = [{ k:Schluessel, l:Name, i:Icon, at:Text mit {n}, n1/n2/n3: Info/Warnung/Alarm ab so vielen Geraeten,
  //   rs:[{ w:Suchwort fuer Geraete ("" = alle mit diesem Reading), r:Reading, b:[Werte, die zaehlen], k:[Werte, die ok sind],
  //         lt/gt:Zahl unter/ueber, f:unbekannte Werte nicht nachfragen }], x:[ausgenommene Geraete],
  //   am:erst nach Minuten, ah:nur anzeigen, wenn eins zaehlt, as:Ton }]
  // Bis 4.8: ds:[{ d, r, ao, av }] mit g.r/g.ao/g.av = einzeln ausgewaehlte Geraete; laeuft unveraendert weiter.
  // Gerechnet wird mit denselben Bausteinen wie bei einem einzelnen Wert (alOn, alRaw); der Alarmzustand liegt als
  // Reading tl_alarm_mg_<k> am FHEMWEB-Geraet.
  var mgAllV = false, mgRules = [], mgAl = {}, mgAlKey = "", rvT = {};     // rvT: "Geraet|Reading" -> Zeitpunkt des Werts
  function mgList() { return ($.isArray(cfg.s.mg) ? cfg.s.mg : []).filter(function(g){ return g && g.k && $.isArray(g.ds); }); }
  function mgOf(i) { return /^m\d+$/.test(i) ? mgList()[+String(i).slice(1)] : undefined; }
  function mgId(g) { return "tl_alarm_mg_"+g.k; }
  function mgNum(v) { var m = /^\s*([+-]?\d+(?:\.\d+)?)\s*[^\d\s:.,\/+-]{0,4}\s*$/.exec(v); return m ? +m[1] : NaN; }
  function mgHas(l, v) {
    var t = $.trim(String(v)).toLowerCase(), n = mgNum(v);
    return (l || []).some(function(x){ return $.trim(String(x)).toLowerCase() == t || mgNum(x) === n; });
  }
  // Wert einordnen: "bad" zaehlt, "ok", "new" = kam noch nie vor
  function mgChk(e, v) {
    if(mgHas(e.b, v)) return "bad";
    var n = mgNum(v), lt = e.lt !== undefined && e.lt !== "", gt = e.gt !== undefined && e.gt !== "";
    if(!isNaN(n) && (lt || gt)) return (lt && n < +e.lt) || (gt && n > +e.gt) ? "bad" : "ok";
    return mgHas(e.k, v) || e.f ? "ok" : "new";
  }
  // Welche Geraete gehoeren dazu? FHEM sucht, das Ergebnis bleibt im Browser, damit die Seite sofort die richtigen anmeldet.
  // Alle 5 Minuten neu: neue Geraete kommen von selbst dazu.
  var mgRes = null, mgBusy = {};
  function mgKey(rs) { return JSON.stringify(rs.map(function(e){ return [e.w || "", e.r]; })); }
  function mgFound(k) {
    if(!mgRes) { try { mgRes = JSON.parse(localStorage.getItem("tl_mgres")); } catch(e) {} mgRes = mgRes || {}; }
    return mgRes[k];
  }
  var MGTXT = 'join("|",$d,AttrVal($d,"alias",""),AttrVal($d,"group",""),AttrVal($d,"room",""),$defs{$d}{TYPE}||"")', MGNO = 'next if($defs{$d}{TEMPORARY}||IsIgnored($d));';
  // rs -> cb([[Nr. in rs, Geraet, Wert]] | null)
  function mgAsk(rs, cb) {
    fwQuery('my @o;my $i=0;for my $p (split(/ /,"'+rs.map(function(e){ return hexOf(e.w || "")+","+hexOf(e.r); }).join(" ")+'")){my($w,$r)=map(pack("H*",$_),split(/,/,$p,2));'+
      'for my $d (sort(keys(%defs))){'+MGNO+'next if(!$defs{$d}{READINGS}||!$defs{$d}{READINGS}{$r});next if($w ne ""&&'+MGTXT+'!~/\\Q$w\\E/i);'+
      'push(@o,[$i,$d,AttrVal($d,"alias",""),substr(ReadingsVal($d,$r,""),0,60)])}$i++}toJSON([@o])', function(t){
      var L = null;
      try {
        L = JSON.parse(t).filter(function(x){ return /^[\w.]+$/.test(x[1]); });
        L.forEach(function(x){ mgAl[x[1]] = String(x[2]); });
        L = L.map(function(x){ return [+x[0], String(x[1]), String(x[3])]; });
      } catch(e) {}
      cb(L);
    });
  }
  function mgRefresh() {
    mgList().forEach(function(g){
      if(!(g.rs || []).length) return;
      var k = mgKey(g.rs), f = mgFound(k), was = f && JSON.stringify(f.l);
      if(mgBusy[k] || (f && Date.now() - f.t < 300000)) return;
      mgBusy[k] = 1;
      mgAsk(g.rs, function(L){
        delete mgBusy[k];
        if(!L) return;
        mgRes[k] = { t:Date.now(), l:L.map(function(x){ return [x[0], x[1]]; }) };
        var keep = {};                                      // nur, was noch gebraucht wird
        mgList().forEach(function(g){ var q = mgKey(g.rs || []); if(mgRes[q]) keep[q] = mgRes[q]; });
        try { localStorage.setItem("tl_mgres", JSON.stringify(keep)); } catch(e) {}
        if(JSON.stringify(mgRes[k].l) !== was) { hdrInfo(); $(".tl-mgs").trigger("tlmg"); }
      });
    });
  }
  function mgMem(g) {
    var no = g.x || [], rs = g.rs || [], out = g.ds.filter(function(x){ return x && x.d; }).map(function(x){
      return { d:x.d, r:x.r || g.r || "state", ao:x.ao || g.ao || "=", av:x.av !== undefined && x.av !== "" ? x.av : g.av, al:"info", am:g.am, mk:g.k };
    });
    if(rs.length) ((mgFound(mgKey(rs)) || {}).l || []).forEach(function(x){
      if(rs[x[0]] && no.indexOf(x[1]) < 0) out.push({ d:x[1], r:rs[x[0]].r, en:rs[x[0]], ei:x[0], al:"info", am:g.am, mk:g.k });
    });
    return out;
  }
  // zaehlt Geraete, nicht Readings: battery und batteryPercent desselben Geraets sind eins
  function mgEval(g) {
    var e = { n:0, raw:0, hits:[], rest:[], lost:[], neu:[], all:!(g.rs || []).length || !!mgFound(mgKey(g.rs)), wait:Infinity, sum:0 }, now = Date.now(), D = {};
    mgMem(g).forEach(function(m){
      var o = D[m.d] = D[m.d] || {}, v = rv(m.d, m.r);
      if(!hdrSeen[m.d]) { e.all = false; return; }
      if(hdrGone[m.d] || v === undefined) { o.lost = o.lost || m; return; }
      o.any = o.any || m;
      var raw = alRaw(m), on = alReady && alOn(m) === true;
      if(raw) o.raw = 1;                                   // trifft zu, auch wenn die Wartezeit noch laeuft
      if(on) o.hit = o.hit || m;
      else if(raw && alSince && alSince[alId(m)]) e.wait = Math.min(e.wait, Math.max(20, alSince[alId(m)].t + alWait(m) - now + 10));
      if(raw && +m.am) e.wait = Math.min(e.wait, 30000);
      if(m.en && !raw && mgChk(m.en, v) == "new") e.neu.push(m);
    });
    Object.keys(D).forEach(function(d){
      var o = D[d];
      e.sum++; if(o.raw) e.raw++;
      if(o.hit) e.hits.push(o.hit); else if(o.any) e.rest.push(o.any); else if(o.lost) e.lost.push(o.lost);
    });
    e.n = e.hits.length;
    return e;
  }
  function mgLv(g, n) {
    var ge = function(x){ return +x > 0 && n >= +x; };
    return ge(g.n3) ? "alarm" : ge(g.n2) ? "warn" : ge(g.n1) ? "info" : "";
  }
  function mgState(g) {
    var e = mgEval(g), k = +g.n3 ? String(rv(webName, mgId(g)) || "off").split(" ")[0] : "";
    e.lv = k == "on" ? "alarm" : mgLv(g, e.n); e.k = k;
    return e;
  }
  function mgText(g, n) { return n ? (g.at || "{n} \u00d7 "+g.l).replace(/\{n\}/g, n) : g.l; }
  function mgName(d) { return mgAl[d] || d; }
  // Aliasnamen der Mitglieder, einmal je Zusammenstellung
  function mgNames() {
    var o = {};
    mgList().forEach(function(g){ mgMem(g).forEach(function(m){ if(/^[\w.]+$/.test(m.d)) o[m.d] = 1; }); });
    var a = Object.keys(o).sort();
    if(a.join() == mgAlKey) return;
    mgAlKey = a.join();
    for(; a.length; ) fwQuery('toJSON({map{($_=>AttrVal($_,"alias",""))}split(/,/,"'+a.splice(0, 40).join(",")+'")})', function(t){
      try { var R = JSON.parse(t); Object.keys(R).forEach(function(d){ mgAl[d] = String(R[d] || ""); }); hdrDraw(); } catch(e) {}
    });
  }
  function mgItem(x) {                                     // ein Feld der Kopfzeile, siehe hdrDraw
    var g = x.g, e = x.a, on = x.p || e.n, tip = g.l+(e.n ? ": "+e.hits.map(function(m){ return mgName(m.d); }).join(", ") : e.neu.length ? ": "+T("neuer Wert") : "");
    return [tip, '<span class="tl-hii">'+hdrIcon(g.i || (x.p > 1 ? "h-smoke" : "m-bell"))+
      (on ? '<b class="tl-alt">'+esc(mgText(g, e.n))+'</b>' : e.neu.length ? '<em>'+esc(g.l)+'</em><span class="tl-hv"><b>?</b></span>' : '<em>'+esc(g.l)+'</em><span class="tl-hv"><b>'+(e.all ? 0 : "\u2013")+'</b></span>')+'</span>',
      "tl-hi"+(x.p ? " tl-lv-"+e.lv+(e.k == "on" ? " tl-blink" : "") : ""), "m"+(x.i - 1000)];
  }
  function mgAgo(t) {
    var m = Math.max(0, Math.round((Date.now() - t)/60000)), x = m < 1 ? "" : m < 60 ? m+" min" : m < 2880 ? Math.round(m/60)+" h" : Math.round(m/1440)+" "+T("Tagen");
    return !x ? T("gerade eben") : LANG == "en" ? x+" ago" : "vor "+x;
  }
  // Zeiten erst holen, wenn die Liste aufgeht
  function mgAges(g) {
    var need = {};
    mgMem(g).forEach(function(m){ if(m.r != "STATE") (need[m.d] = need[m.d] || {})[m.r+"~"] = 1; });
    fwReadings(need, function(R){
      Object.keys(R).forEach(function(d){ for(var r in R[d] || {}) rvT[d+"|"+r.slice(0, -1)] = Date.now() - R[d][r]*1000; });
      if(hdrPopI !== null) hdrPopDraw();
    });
  }
  function mgPop(g) {
    var e = mgState(g), ask = {}, row = function(m, lost){
      var v = rv(m.d, m.r), y = v === undefined ? null : hdrFmt(v, {}), t = rvT[m.d+"|"+m.r];
      var txt = lost ? (hdrGone[m.d] ? T("Ger\u00e4t nicht gefunden") : T("Reading fehlt: ")+m.r) : y[0]+(y[1] ? "\u00a0"+y[1] : "")+(t ? " \u00b7 "+mgAgo(t) : "");
      return (hdrGone[m.d] ? '<span>' : '<a href="'+esc(root()+"?detail="+encodeURIComponent(m.d))+'">')+'<b>'+esc(mgName(m.d))+'</b><small>'+esc(txt)+'</small>'+(hdrGone[m.d] ? '</span>' : '</a>');
    };
    return '<div class="tl-hph">'+hdrIcon(g.i || "m-bell")+'<b>'+esc(mgText(g, e.n))+'</b><button type="button" class="tl-x" data-hpx aria-label="'+T("Schlie\u00dfen")+'">'+ic("h-del")+'</button></div>'+
      '<div class="tl-hpi">'+(e.n ? e.n+" "+T("von")+" "+e.sum+" "+T("Ger\u00e4ten") : T("nichts zu melden")+" \u00b7 "+e.sum+" "+T(e.sum == 1 ? "Ger\u00e4t" : "Ger\u00e4te"))+
        (e.k == "on" ? T(" \u2013 noch nicht quittiert") : e.k == "ack" ? T(" \u2013 quittiert") : "")+'</div>'+
      '<div class="tl-mgl">'+e.hits.map(function(m){ return row(m); }).join("")+
        // Wert, den es bei der Einrichtung nicht gab: einmal nachfragen
        e.neu.filter(function(m){ var k = m.ei+"|"+String(rv(m.d, m.r)).toLowerCase(); return ask[k] ? false : (ask[k] = 1); }).slice(0, 5).map(function(m){
          var v = String(rv(m.d, m.r)), b = function(t, c, l){ return '<button type="button" class="tl-btn tl-mini'+c+'" data-mgv="'+esc(JSON.stringify([g.k, m.ei, m.r, v, t]))+'">'+l+'</button>'; };
          return '<div class="tl-mgneu"><b>'+T("Neuer Wert")+': '+esc(v.slice(0, 60))+'</b><small>'+esc(mgName(m.d)+" \u00b7 "+m.r)+'</small><span>'+b("b", " tl-primary", T("melden"))+b("k", "", T("ist ok"))+'</span></div>'; }).join("")+
        (!e.rest.length ? "" : !mgAllV ? '<button type="button" data-mgallv>'+T("alle anzeigen")+' (+'+e.rest.length+')</button>' :
          '<em>'+T("alle anderen")+'</em>'+e.rest.map(function(m){ return [mgNum(rv(m.d, m.r)), m]; }).sort(function(a, b){       // kleinster Wert zuerst
            return (isNaN(a[0]) ? 1e9 : a[0]) - (isNaN(b[0]) ? 1e9 : b[0]) || (mgName(a[1].d).toLowerCase() < mgName(b[1].d).toLowerCase() ? -1 : 1);
          }).map(function(x){ return row(x[1]); }).join(""))+
        (e.lost.length ? '<em>'+T("ohne Wert, z\u00e4hlt nicht mit")+'</em>'+e.lost.map(function(m){ return row(m, 1); }).join("") : "")+'</div>'+
      (e.k == "on" ? '<div class="tl-hpb"><button type="button" class="tl-btn tl-primary" data-alack="'+esc(mgId(g))+'">'+T("Quittieren")+'</button></div>' : "");
  }
  function mgSum(g) {                                      // Kurzfassung fuer die Einstellungen
    var n = Object.keys(mgMem(g).reduce(function(o, m){ o[m.d] = 1; return o; }, {})).length, x = n ? [n+" "+T(n == 1 ? "Ger\u00e4t" : "Ger\u00e4te")] : [];
    [["n1", "Info"], ["n2", "Warnung"], ["n3", "Alarm"]].forEach(function(l){ if(+g[l[0]]) x.push(T(l[1])+" "+T("ab")+" "+g[l[0]]); });
    return x.join(" \u00b7 ");
  }
  function mgRows(list) {
    return list.map(function(g, i){
      return '<div class="tl-mgr" data-mgi="'+i+'"><button type="button" class="tl-mgo" data-mgedit><i>'+hdrIcon(g.i || "m-bell")+'</i><span><b>'+esc(g.l)+'</b><small>'+esc(mgSum(g))+'</small></span></button>'+
        '<button type="button" class="tl-x" data-mgdel title="'+T("Entfernen")+'" aria-label="'+T("Entfernen")+'">'+ic("h-del")+'</button></div>';
    }).join("");
  }
  // Meldegruppe anlegen/bearbeiten: Wort suchen, Readings anhaken, Werte antippen, die gemeldet werden. g0 = null: neu. done(Gruppe)
  function mgEdit(g0, done) {
    var g = JSON.parse(JSON.stringify(g0 || { k:Date.now().toString(36), n1:"1", ah:"1", ds:[] })), sT = null, busy = false, word = "", more = false;
    var sel = (g.rs || []).map(function(e){ return { e:e, D:null }; }), cand = [];      // D = { Geraet:Wert }
    var inp = function(k, ph, lbl){
      return '<input type="text" data-m="'+k+'" value="'+esc(g[k])+'" placeholder="'+esc(ph)+'" aria-label="'+esc(lbl)+'" autocomplete="off" autocapitalize="off" spellcheck="false">';
    };
    var num = function(k, lbl, lv){
      return '<label class="tl-mgn" data-lv="'+lv+'"><span>'+lbl+'</span><input type="number" min="0" max="999" step="1" inputmode="numeric" data-m="'+k+'" value="'+esc(g[k])+'" placeholder="\u2013"></label>';
    };
    var d = openDlg(
      '<form method="dialog" class="tl-form tl-mgf" novalidate>'+
        '<header><div><h3>'+T(g0 ? "Meldegruppe bearbeiten" : "Neue Meldegruppe")+'</h3><div class="tl-sub">'+T("viele Ger\u00e4te, eine Meldung oben")+'</div></div>'+
          '<button type="button" class="tl-x" data-close="cancel" aria-label="'+T("Schlie\u00dfen")+'">'+ic("x")+'</button></header>'+
        '<div class="tl-field"><span class="tl-lh">'+T("Wonach suchen?")+'<small>'+T("Reading, Ger\u00e4t, Gruppe oder Raum")+'</small></span>'+
          '<input type="search" class="tl-ls" data-mgq placeholder="'+T("z.B. batt oder fenster")+'" aria-label="'+T("Wonach suchen?")+'" autocomplete="off" autocapitalize="off" spellcheck="false"></div>'+
        '<div class="tl-mgsel"></div><div class="tl-mgcand"></div>'+
        '<div class="tl-mgbody"><div class="tl-mgtop"><button type="button" class="tl-hib" data-mgpick aria-expanded="false" title="'+T("Icon w\u00e4hlen")+'" aria-label="'+T("Icon w\u00e4hlen")+'"></button>'+inp("l", T("Name, z.B. Batterien"), T("Name"))+'</div>'+
        '<div class="tl-hgrid tl-mgpg" hidden>'+HICONS.map(function(c){ return '<span class="tl-hgh">'+esc(T(c[0]))+'</span>'+Object.keys(c[1]).map(function(k){
          return '<button type="button" data-mgi="'+k+'" title="'+esc(T(c[1][k]))+'" aria-label="'+esc(T(c[1][k]))+'">'+ic(k)+'</button>'; }).join(""); }).join("")+'</div>'+
        '<details class="tl-mgmore tl-mgdev"><summary>'+T("Ger\u00e4te")+'<small></small></summary><div class="tl-mgds"></div></details>'+
        '<details class="tl-mgmore tl-mgset"><summary>'+T("Mehr Einstellungen")+'<small></small></summary>'+
          '<label>'+T("Text")+' <small>'+T("{n} = Anzahl")+'</small>'+inp("at", T("z.B. {n} Batterien leer"), T("Text"))+'</label>'+
          '<div class="tl-field"><span class="tl-lh">'+T("Melden ab so vielen Ger\u00e4ten")+'<small>'+T("leer = aus")+'</small></span><div class="tl-mgns">'+
            num("n1", "Info", "info")+num("n2", T("Warnung"), "warn")+num("n3", T("Alarm"), "alarm")+'</div></div>'+
          '<label class="tl-mgam"><span>'+T("erst nach")+'</span><input type="number" min="0" max="1440" step="1" inputmode="numeric" data-m="am" value="'+esc(g.am)+'" placeholder="0"><span>'+T("Minuten")+'</span></label>'+
          '<label class="tl-chk"><input type="checkbox" data-m="ah"'+(g.ah ? " checked" : "")+'> '+T("nur anzeigen, wenn mindestens eins z\u00e4hlt")+'</label>'+
          '<label class="tl-chk"><input type="checkbox" data-m="as"'+(g.as ? " checked" : "")+'> '+T("Alarm mit Ton")+'</label>'+
        '</details></div>'+
        '<div class="tl-hint tl-mgerr" role="alert"></div>'+
        '<footer><span class="tl-sp"></span><button type="button" class="tl-btn" data-close="cancel">'+T("Abbrechen")+'</button>'+
          '<button type="submit" class="tl-btn tl-primary" value="ok">'+T("Speichern")+'</button></footer>'+
      '</form>', function(rv){ clearTimeout(sT); if(rv == "ok") done(g); });
    var f = d.querySelector("form"), q = $(f).find("[data-mgq]");
    var icon = function(){ $(f).find("[data-mgpick]").html(hdrIcon(g.i) || ic("m-plus")); $(f).find("[data-mgi]").removeClass("active").filter('[data-mgi="'+(g.i || "-")+'"]').addClass("active"); };
    // Werte eines Readings: { t:[[Text, Anzahl]], min, max, c:Anzahl Zahlen }. Nur 0 und 1 gelten als Text (Schalter)
    var stat = function(it){
      var c = {}, N = [], o = { t:[], c:0 };
      Object.keys(it.D || {}).forEach(function(x){ var v = $.trim(it.D[x]), n = mgNum(v); if(!isNaN(n)) N.push([n, v]); else if(v !== "") c[v] = (c[v] || 0) + 1; });
      if(N.length && N.every(function(x){ return x[0] === 0 || x[0] === 1; })) N.forEach(function(x){ c[x[1]] = (c[x[1]] || 0) + 1; });
      else if(N.length) { o.c = N.length; o.min = Math.min.apply(null, N.map(function(x){ return x[0]; })); o.max = Math.max.apply(null, N.map(function(x){ return x[0]; })); }
      o.t = Object.keys(c).map(function(k){ return [k, c[k]]; }).sort(function(a, b){ return b[1] - a[1]; });
      return o;
    };
    var cnt = function(it){ var n = Object.keys(it.D || {}).length; return n+" "+T(n == 1 ? "Ger\u00e4t" : "Ger\u00e4te"); };
    var head = function(it, on, i){
      var s = stat(it), ex = s.t.slice(0, 3).map(function(x){ return x[0].slice(0, 24)+" ("+x[1]+")"; }).concat(s.c ? dec(String(s.min))+(s.max > s.min ? " \u2026 "+dec(String(s.max)) : "") : []).join(", ");
      return '<label class="tl-chk"><input type="checkbox" data-mgon="'+i+'"'+(on ? " checked" : "")+'><span><b>'+esc(it.e.r)+'</b><small>'+(it.D ? esc(cnt(it)+(it.e.w ? " "+T("mit")+" \u201e"+it.e.w+"\u201c" : "")+(on ? "" : " \u00b7 "+ex)) : "\u2026")+'</small></span></label>';
    };
    var drawSel = function(){
      $(f).find(".tl-mgsel").html(sel.map(function(it, i){
        var s = stat(it), e = it.e, vals = s.t.slice(0, 40), have = vals.map(function(x){ return x[0].toLowerCase(); });
        // selbst eingetragene und frueher beantwortete Werte, die gerade kein Geraet hat: auch zeigen, mit Loeschen
        if(it.off) return '<div class="tl-mge tl-mgoff" data-e="'+i+'">'+head(it, false, i)+'</div>';
        (e.b || []).concat(e.k || []).forEach(function(b){ if(have.indexOf(String(b).toLowerCase()) < 0 && !vals.some(function(x){ return mgHas([b], x[0]); })) vals.push([String(b), 0]); });
        return '<div class="tl-mge" data-e="'+i+'">'+head(it, true, i)+
          (s.c || e.lt !== undefined || e.gt !== undefined ? '<div class="tl-mgnum"><span>'+T("melden unter")+'</span><input type="number" step="any" data-lim="lt" value="'+esc(e.lt)+'" aria-label="'+T("melden unter")+'"><span>'+T("\u00fcber")+'</span><input type="number" step="any" data-lim="gt" value="'+esc(e.gt)+'" aria-label="'+T("melden \u00fcber")+'">'+
            (s.c ? '<small>'+T("jetzt")+" "+dec(String(s.min))+(s.max > s.min ? " \u2026 "+dec(String(s.max)) : "")+'</small>' : "")+'</div>' : "")+
          (vals.length || !s.c || e.b ? '<div class="tl-mgv">'+(vals.length ? '<small>'+T("Antippen, was gemeldet werden soll:")+'</small>' : "")+vals.map(function(x){
            var c = '<button type="button" data-val="'+esc(x[0])+'" aria-pressed="'+mgHas(e.b, x[0])+'">'+esc(x[0].slice(0, 40))+(x[1] ? ' <i>'+x[1]+'</i>' : "")+'</button>';
            return x[1] ? c : '<span class="tl-mgvx">'+c+'<button type="button" data-valx="'+esc(x[0])+'" title="'+T("Wert l\u00f6schen")+'" aria-label="'+T("Wert l\u00f6schen")+': '+esc(x[0])+'">'+ic("h-del")+'</button></span>'; }).join("")+
            '<input type="text" data-newv placeholder="'+T("anderer Wert")+'" aria-label="'+T("anderer Wert")+'" autocomplete="off" autocapitalize="off" spellcheck="false"></div>' : "")+
        '</div>';
      }).join("")+(g.ds.length ? '<div class="tl-mge"><label class="tl-chk"><input type="checkbox" data-mgold checked><span><b>'+T("Einzeln ausgew\u00e4hlte Ger\u00e4te")+'</b><small>'+g.ds.length+" "+T("aus der vorigen Version")+'</small></span></label></div>' : ""));
    };
    var drawCand = function(){
      var is = function(c){ return sel.some(function(x){ return x.e.r == c.e.r && (x.e.w || "") == (c.e.w || ""); }); };
      var row = function(c){ return is(c) ? "" : '<div class="tl-mge">'+head(c, false, "c"+cand.indexOf(c))+'</div>'; };
      var A = cand.filter(function(c){ return !c.e.w && !is(c); }), B = cand.filter(function(c){ return c.e.w && !is(c); });
      $(f).find(".tl-mgcand").html(!word ? "" : busy ? '<div class="tl-hint">'+T("sucht \u2026")+'</div>' : !cand.length ? '<div class="tl-hint">'+T("nichts gefunden")+'</div>' :
        (A.length ? '<div class="tl-mgh">'+T("Readings mit")+' \u201e'+esc(word)+'\u201c</div>'+A.slice(0, more ? 200 : 12).map(row).join("") : "")+
        (B.length ? '<div class="tl-mgh">'+T("Ger\u00e4te mit")+' \u201e'+esc(word)+'\u201c</div>'+B.slice(0, more ? 200 : 6).map(row).join("") : "")+
        (!more && (A.length > 12 || B.length > 6) ? '<button type="button" class="tl-btn tl-mini" data-mgmore>'+T("mehr anzeigen")+' (+'+(Math.max(0, A.length - 12) + Math.max(0, B.length - 6))+')</button>' : ""));
    };
    // Vorschau: welche Geraete zaehlen jetzt
    var prev = function(){
      var o = {}, L, no = g.x || [], n = 0, x = [];
      act().forEach(function(it){ Object.keys(it.D || {}).forEach(function(dv){
        var hit = mgChk(it.e, it.D[dv]) == "bad", p = o[dv];
        if(!p || (hit && !p.hit)) o[dv] = { d:dv, v:it.D[dv], hit:hit, no:no.indexOf(dv) >= 0 };
      }); });
      L = Object.keys(o).map(function(k){ return o[k]; }).sort(function(a, b){ return a.no - b.no || b.hit - a.hit || (mgName(a.d).toLowerCase() < mgName(b.d).toLowerCase() ? -1 : 1); });
      L.forEach(function(y){ if(y.hit && !y.no) n++; });
      $(f).find(".tl-mgdev").prop("hidden", !L.length).find("summary small").text(n+" "+T("von")+" "+L.filter(function(y){ return !y.no; }).length+" "+T("z\u00e4hlen gerade"));
      $(f).find(".tl-mgds").html(L.map(function(y){
        return '<div class="tl-mgd'+(y.hit && !y.no ? " tl-on" : "")+(y.no ? " tl-no" : "")+'"><span><b>'+esc(mgName(y.d))+'</b><em>'+(y.no ? T("ausgenommen") : esc(hdrFmt(y.v, {}).join(" ")))+'</em></span>'+
          '<button type="button" class="tl-x" data-mgrm="'+esc(y.d)+'" title="'+T(y.no ? "wieder aufnehmen" : "ausnehmen")+'" aria-label="'+T(y.no ? "wieder aufnehmen" : "ausnehmen")+'">'+ic(y.no ? "m-plus" : "h-del")+'</button></div>'; }).join(""));
      [["n1", "Info"], ["n2", "Warnung"], ["n3", "Alarm"]].forEach(function(l){ if(+g[l[0]]) x.push(T(l[1])+" "+T("ab")+" "+g[l[0]]); });
      $(f).find(".tl-mgset > summary small").text(x.join(" \u00b7 ") || T("keine Meldung"));
    };
    var search = function(){
      var w = $.trim(q.val());
      if(w.length < 2) { word = ""; busy = false; cand = []; drawCand(); return; }
      if(w === word) return;
      word = w; busy = true; more = false; drawCand();
      fwQuery('my $w=pack("H*","'+hexOf(w)+'");my(%a,@o);for my $d (sort(keys(%defs))){'+MGNO+'my $x='+MGTXT+'=~/\\Q$w\\E/i?2:0;my $R=$defs{$d}{READINGS}||{};for my $r (keys(%$R)){next if($r=~/^\\./);'+
        'my $m=$x+($r=~/\\Q$w\\E/i?1:0);next if(!$m);push(@o,[$d,$r,substr(ReadingsVal($d,$r,""),0,60),$m]);$a{$d}=AttrVal($d,"alias","")}}toJSON([{%a},[@o]])', function(t){
        if(word !== w) return;
        var M = {};
        try {
          var R = JSON.parse(t);
          Object.keys(R[0]).forEach(function(x){ mgAl[x] = String(R[0][x]); });
          R[1].forEach(function(x){
            if(!/^[\w.]+$/.test(x[0]) || !/^[\w.\-\/:+]+$/.test(x[1])) return;
            var k = x[3] & 1 ? "" : w, c = M[k+"|"+x[1]] = M[k+"|"+x[1]] || { e:{ w:k, r:String(x[1]) }, D:{} };
            c.D[x[0]] = String(x[2]);
          });
        } catch(e) { M = {}; }
        cand = Object.keys(M).map(function(k){ return M[k]; }).sort(function(a, b){
          return (b.e.r == "state") - (a.e.r == "state") || Object.keys(b.D).length - Object.keys(a.D).length || (a.e.r < b.e.r ? -1 : 1); });
        busy = false; drawCand();
      });
    };
    q.on("input", function(){ clearTimeout(sT); sT = setTimeout(search, 350); }).on("keydown", function(e){ if(e.key == "Enter") { e.preventDefault(); clearTimeout(sT); search(); } });
    var act = function(){ return sel.filter(function(it){ return !it.off; }); };
    var itOf = function(el){ return sel[+$(el).closest("[data-e]").attr("data-e")]; }, clr = function(){ $(f).find(".tl-mgerr").text(""); };
    var addVal = function(el){
      var it = itOf(el), v = $.trim(el.value);
      if(!v || !it) return false;
      if(!mgHas(it.e.b, v)) it.e.b = (it.e.b || []).concat(v);
      it.e.k = (it.e.k || []).filter(function(x){ return !mgHas([v], x); });
      el.value = ""; return true;
    };
    $(f).on("change", "[data-mgon]", function(){
      var i = this.getAttribute("data-mgon"); clr();
      if(i.charAt(0) == "c") {
        var c = cand[+i.slice(1)];
        sel.push(c);
        if(!g.l) { g.l = word.charAt(0).toUpperCase()+word.slice(1); $(f).find("[data-m=l]").val(g.l); }
        if(!g.i) HGUESS.some(function(x){ if(!x[0].test(c.e.r)) return false; g.i = x[1]; icon(); return true; });
      } else sel[+i].off = !this.checked;                  // bleibt mit seinen Werten stehen, solange der Dialog offen ist
      drawSel(); drawCand(); prev();
    }).on("change", "[data-mgold]", function(){ g.ds = []; drawSel(); prev(); })
    .on("click", "[data-mgmore]", function(){ more = true; drawCand(); })
    .on("click", "[data-val]", function(){
      var e = itOf(this).e, v = this.getAttribute("data-val"), on = mgHas(e.b, v);
      e.b = (e.b || []).filter(function(x){ return !mgHas([v], x); });
      e.k = (e.k || []).filter(function(x){ return !mgHas([v], x); });
      (on ? e.k : e.b).push(v);
      this.setAttribute("aria-pressed", String(!on)); clr(); prev();
    }).on("click", "[data-valx]", function(){
      var e = itOf(this).e, v = this.getAttribute("data-valx");
      ["b", "k"].forEach(function(k){ e[k] = (e[k] || []).filter(function(x){ return !mgHas([v], x); }); });
      clr(); drawSel(); prev();
    }).on("change", "[data-newv]", function(){ if(addVal(this)) { clr(); drawSel(); prev(); } })
    .on("keydown", "[data-newv]", function(e){ if(e.key == "Enter") { e.preventDefault(); if(addVal(this)) { drawSel(); prev(); } } })
    .on("input", "[data-lim]", function(){
      var e = itOf(this).e, k = this.getAttribute("data-lim"); if(this.value === "") delete e[k]; else e[k] = this.value; clr(); prev();
    }).on("click", "[data-mgrm]", function(){
      var n = this.getAttribute("data-mgrm"), x = g.x || [];
      g.x = x.indexOf(n) >= 0 ? x.filter(function(y){ return y != n; }) : x.concat(n); prev();
    }).on("click", "[data-mgpick]", function(){
      var p = $(f).find(".tl-mgpg"), o = p.prop("hidden"); p.prop("hidden", !o); $(this).attr("aria-expanded", String(o));
    }).on("click", "[data-mgi]", function(){ g.i = this.getAttribute("data-mgi"); icon(); $(f).find(".tl-mgpg").prop("hidden", true); $(f).find("[data-mgpick]").attr("aria-expanded", "false"); })
    .on("input change", "[data-m]", function(){
      var k = this.getAttribute("data-m"), v = this.type == "checkbox" ? (this.checked ? "1" : "") : $.trim(this.value);
      if(v === "") delete g[k]; else g[k] = v;
      clr(); prev();
    }).on("submit", function(e){
      $(f).find("[data-newv]").each(function(){ addVal(this); });
      var bad = null, A = act(), S = A.map(stat);
      A.forEach(function(it, i){ var x = it.e; if(!bad && it.D && !(x.b || []).length && x.lt === undefined && x.gt === undefined && (S[i].c || S[i].t.length > 1)) bad = it; });
      var err = !A.length && !g.ds.length ? T("Bitte erst etwas suchen und ein Reading anhaken.") : !g.l ? T("Bitte einen Namen eingeben.") :
        bad ? T("Noch offen: Was soll gemeldet werden bei ")+bad.e.r+"?" : "";
      if(err) { e.preventDefault(); $(f).find(".tl-mgerr").text(err)[0].scrollIntoView({ block:"nearest" }); return; }
      // was jetzt da ist und nicht gemeldet wird, gilt als ok; spaeter auftauchende Werte werden nachgefragt
      A.forEach(function(it, i){
        var x = it.e;
        if(it.D) {
          x.k = S[i].t.map(function(t){ return t[0]; }).filter(function(v){ return !mgHas(x.b, v); }).concat((x.k || []).filter(function(v){ return !S[i].t.some(function(t){ return mgHas([v], t[0]); }) && !mgHas(x.b, v); })).slice(0, 40);
          if(S[i].t.length > 12) { x.f = "1"; x.k = []; } else delete x.f;       // zu viele verschiedene Werte (Datum, Text)
        }
      });
      g.rs = A.map(function(it){ return it.e; });
      if(!(g.x || []).length) delete g.x;
    });
    icon(); drawSel(); prev();
    if(sel.length) mgAsk(sel.map(function(it){ return it.e; }), function(L){
      if(!L) return;
      var was = sel.slice();
      was.forEach(function(it){ it.D = {}; });
      L.forEach(function(x){ if(was[x[0]]) was[x[0]].D[x[1]] = x[2]; });
      drawSel(); prev();
    });
    if(!g0) q.trigger("focus");
  }

  function alHeight() {
    var e = $("#tl-alarm")[0];
    document.documentElement.style.setProperty("--tl-alh", (e ? e.offsetHeight : 0)+"px");
  }
  $(window).on("resize", alHeight);
  var alSnd = { ctx:null, t:null, show:function(){
    $("#tl-alarm .tl-almute").prop("hidden", !(alSnd.t && alSnd.ctx && alSnd.ctx.state == "suspended")); alHeight(); } };
  function alSound(on) {
    if(!on) { clearInterval(alSnd.t); alSnd.t = null; return; }
    if(alSnd.t) return;
    var AC = window.AudioContext || window.webkitAudioContext;
    if(!AC) return;
    if(!alSnd.ctx) {
      alSnd.ctx = new AC();
      alSnd.ctx.onstatechange = alSnd.show;
      // Browser erlauben Ton erst nach einer Beruehrung der Seite
      document.addEventListener("pointerdown", function(){ if(alSnd.t && alSnd.ctx.state == "suspended") alSnd.ctx.resume(); }, true);
    }
    var beep = function(){
      var c = alSnd.ctx;
      if(c.state != "running") { alSnd.show(); return; }
      [[0, 880], [.22, 660], [.44, 880]].forEach(function(x){
        var o = c.createOscillator(), g = c.createGain(), t = c.currentTime + x[0];
        o.type = "triangle"; o.frequency.value = x[1];
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.35, t + .02);
        g.gain.setValueAtTime(.35, t + .16); g.gain.linearRampToValueAtTime(0, t + .2);
        o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + .21);
      });
    };
    alSnd.t = setInterval(beep, 2500); setTimeout(beep, 50);
  }
  // Passt nicht alles in die Zeile: Sichtbereich in gleich breite Felder teilen (so viele Werte wie ganz
  // hineinpassen), beim Wischen rastet ein Feld ein. Ein aussergewoehnlich breiter Wert belegt mehrere Felder.
  var hdrCell = 0, hdrPos = null;
  function hdrFit() {
    var w = $("#tl-hbar"), scr = $("#tl-hscr")[0];
    if(!scr) return;
    var it = $(scr).find(".tl-hi").not("[hidden]").get(), gap = window.innerWidth <= 600 ? 6 : 16;
    if(!it.length) return;
    var ws = it.map(function(e){ var c = e.firstElementChild; return c ? Math.ceil(c.getBoundingClientRect().width) + gap : 0; });
    var sum = ws.reduce(function(a, b){ return a + b; }, 0);
    if(!ws.some(function(x){ return x > gap; })) return;      // gerade ausgeblendet (Befehlszeile aktiv)
    w[0].style.width = sum+"px";
    var avail = w[0].clientWidth, ovf = avail < sum - 1;
    w.toggleClass("tl-ovf", ovf);
    if(!ovf) { hdrCell = 0; it.forEach(function(e, i){ e.style.width = ws[i]+"px"; }); scr._tlUpd(); return; }
    var idx = hdrCell ? Math.round(scr.scrollLeft/hdrCell) : null, V = scr.clientWidth;
    if(idx === null) { if(hdrPos === null) try { hdrPos = +sessionStorage.getItem("tl_hpos") || 0; } catch(e) {} idx = hdrPos || 0; }
    var med = ws.slice().sort(function(a, b){ return a - b; })[Math.floor((ws.length - 1)*.7)];
    var n = Math.max(1, Math.floor(V/med)), cell = V/n, old = hdrCell;
    it.forEach(function(e, i){
      var wd = (cell*Math.min(n, Math.ceil(ws[i]/cell - .02))).toFixed(2)+"px";
      if(e.style.width !== wd) e.style.width = wd;
    });
    hdrCell = cell;
    if(Math.abs(old - cell) > .5) scr.scrollTo({ left:idx*cell, behavior:"auto" });
    scr._tlUpd();
  }
  function wxKind(t) {
    t = String(t || "").toLowerCase();
    var night = /night|nacht|_n\b|moon|mond/.test(t);
    if(/thunder|gewitter|tstorm|storm/.test(t)) return "storm";
    if(/snow|schnee|sleet|flurr|hagel|hail|graupel/.test(t)) return "snow";
    if(/rain|regen|shower|schauer|drizzle|niesel/.test(t)) return "rain";
    if(/fog|nebel|mist|haze|dunst/.test(t)) return "fog";
    if(/partly|mostlysunny|teilw|few|scattered|aufgelockert|heiter|chance/.test(t)) return night ? "moon" : "pcloud";
    if(/cloud|bew(\u00f6|oe)lk|wolk|overcast|bedeckt/.test(t)) return "cloud";
    if(/clear|sun|sonn|klar/.test(t) || night) return night ? "moon" : "sun";
    return "cloud";
  }
  // DWD: ww = Wetterschluessel (WMO), Neff = Bewoelkung %, SunUp 0 = Nacht
  function wxDwd(ww, neff, night) {
    if(ww >= 95) return "storm";
    if((ww >= 70 && ww <= 79) || ww == 85 || ww == 86 || ww == 68 || ww == 69 || ww == 83 || ww == 84) return "snow";
    if((ww >= 50 && ww <= 67) || (ww >= 80 && ww <= 82)) return "rain";
    if(ww == 45 || ww == 48 || ww == 49) return "fog";
    if(isNaN(neff)) return "cloud";
    if(neff < 25) return night ? "moon" : "sun";
    if(neff < 75) return night ? "moon" : "pcloud";
    return "cloud";
  }
  function wxDraw() {
    var s = cfg.s, wx = $("#tl-wx"), d = s.wxdev;
    clearTimeout(wxT);
    if(!s.wx || !d) { wx.prop("hidden", true).empty(); return; }
    if(hdrGone[d]) { wx.prop("hidden", false).html(T('<span class="tl-wxerr" title="Ger\u00e4t \u201e')+esc(d)+T('\u201c nicht gefunden">?</span>')).wrapInner('<span class="tl-hii"></span>'); return; }
    var tr = s.wxtemp || "temperature", cr = s.wxcond || "icon", H = wxHour(), k;
    var t = parseFloat(rv(d, tr)), c = rv(d, cr) !== undefined ? rv(d, cr) : rv(d, "condition");
    // DWD_OpenData: Vorhersage je Stunde (fc0_<Stunde>_TTT ...) -> aktuelle Stunde nehmen
    if(rv(d, H+"TTT") !== undefined && (rv(d, tr) === undefined || tr == "temperature")) {
      t = parseFloat(rv(d, H+"TTT")); c = rv(d, H+"wwd") || "";
      k = wxDwd(+rv(d, H+"ww"), +rv(d, H+"Neff"), rv(d, H+"SunUp") == "0");
      // zur vollen Stunde gilt ein anderes Reading: genau dann einmal nachlesen
      var n = new Date();
      wxT = setTimeout(hdrLoad, 3600000 - (n.getMinutes()*60 + n.getSeconds())*1000 + 2000);
    } else if(isNaN(t) && c === undefined) { wx.prop("hidden", true).empty(); return; }   // noch nichts geladen
    else k = wxKind(c);
    var deg = isNaN(t) ? "" : Math.round(t) || 0;        // "|| 0": kein "-0"
    wx.prop("hidden", false).attr("title", (c || "")+(deg === "" ? "" : ", "+dec(t)+" \u00b0C"))
      .html('<span class="tl-hii">'+ic("w-"+k)+(deg === "" ? "" : '<span class="tl-hv"><b>'+deg+'</b><small>\u00b0C</small></span>')+'</span>');
  }

  // ---------------------------------------------------------------- Chrome
  function buildChrome() {
    $("head").append(
      '<meta name="mobile-web-app-capable" content="yes">'+
      '<meta name="apple-mobile-web-app-capable" content="yes">'+
      '<link rel="apple-touch-icon" href="'+root()+'/images/default/fhemicon_ios.png">');

    $(T('<button type="button" id="tl-burger" class="tl-btn" aria-label="Men\u00fc ein/aus">')+ic("menu")+'</button>')
      .appendTo("body").on("click", function(){
        if($("body").hasClass("tl-pinned")) { ls("tl_menuHidden", !lsb("tl_menuHidden")); updateMenu(); }
        else $("body").toggleClass("tl-menu-open");
      });
    $('<div id="tl-backdrop"></div>').appendTo("body")
      .on("click", function(){ $("body").removeClass("tl-menu-open"); });

    // Pin-Knopf oben in der Seitenleiste (neben dem Logo)
    var top = $('<div class="tl-sidetop"></div>').prependTo("#menuScrollArea");
    var logo = $("#menuScrollArea > div").has("#logo").first();
    if(logo.length) top.append(logo);
    $(T('<button type="button" id="tl-pin" class="tl-btn" title="Men\u00fc anpinnen / l\u00f6sen" aria-label="Men\u00fc anpinnen">')+
        ic("pin")+'</button>').appendTo(top).on("click", function(){
      var p = !pinPref();
      ls("tl_pin", p);
      if(p) ls("tl_menuHidden", false);
      $("body").removeClass("tl-menu-open");
      updateMenu();
    });

    // Klick irgendwo au\u00dferhalb schlie\u00dft das nicht angepinnte Men\u00fc
    $(document).on("pointerdown", function(e){
      if(!$("body").hasClass("tl-menu-open")) return;
      if($(e.target).closest("#menuScrollArea,#tl-burger,#tl-actions,dialog").length) return;
      $("body").removeClass("tl-menu-open");
    });
    updateMenu();

    var act = $('<div id="tl-actions"></div>').appendTo("body");
    $(T('<button type="button" id="tl-mic" class="tl-btn" title="Spracheingabe" aria-label="Spracheingabe">')+
        ic("mic")+'</button>').appendTo(act).on("click", startStt);
    $(T('<button type="button" id="tl-voice" class="tl-btn" aria-label="Wakeword ein/aus">')+WAVES+'</button>').appendTo(act);
    $(T('<button type="button" id="tl-speaker" class="tl-btn" title="Audio-Ausgabe ein/aus" aria-label="Audio-Ausgabe">')+
        ic("volx")+'</button>').appendTo(act).on("click", function(){
          ls("tl_audioEnabled", !lsb("tl_audioEnabled", false)); applySpeaker(true);
        });
    $(T('<button type="button" id="tl-fs" class="tl-btn" title="Vollbild ein/aus" aria-label="Vollbild">')+
        ic("fsin")+'</button>').appendTo(act).on("click", function(){
          if(FullScr.isFs()) FullScr.leave(); else FullScr.go();
        });
    $(T('<button type="button" id="tl-raw" class="tl-btn" title="Befehle / Rohdefinition" aria-label="Rohdefinitions-Editor">')+
        ic("term")+'</button>').appendTo(act).on("click", rawEditor);
    if($("tr.tl-tile").length)
      $(T('<button type="button" id="tl-editmode" class="tl-btn" title="Kacheln anordnen & bearbeiten">')+
          ic("grid")+T('<span class="tl-lbl">Bearbeiten</span></button>'))
        .appendTo(act).on("click", function(){
          setEditMode(!$("body").hasClass("tl-editing"));
          $("body").removeClass("tl-menu-open");             // Vollbild: Menue danach zu
        });
    // Design-Einstellungen liegen unter "Select style" im Menue. Knopf nur als Rueckfall,
    // falls der Menuepunkt ausgeblendet ist (z.B. hiddenroom style).
    if(!styleLink().length)
      $(T('<button type="button" class="tl-btn" title="Design-Einstellungen" aria-label="Design-Einstellungen">')+
          ic("sliders")+'</button>')
        .appendTo(act).on("click", function(){ editSettings(); });

    $(document).on("keydown", function(e){
      if(e.key == "Escape") $("body").removeClass("tl-menu-open tl-acts-open");
    });
    edgeSwipe();
    hdrInfo();
    updateActions();
  }

  // Vollbild-Dashboard: keine Knoepfe im Bild. Wischen vom linken Rand holt das Menue,
  // vom rechten Rand die Aktionen (Bearbeiten, Einstellungen ...). Mit der Maus: Rand anklicken
  // oder kurz mit dem Zeiger am Rand verweilen.
  function edgeSwipe() {
    var EDGE = 24, DIST = 40, st = null;
    var openL = function(){ $("body").removeClass("tl-acts-open").addClass("tl-menu-open"); };
    var openR = function(){ $("body").removeClass("tl-menu-open").addClass("tl-acts-open"); };
    var kiosk = function(){ return $("body").is(".tl-kiosk,.tl-dash"); };
    document.addEventListener("touchstart", function(e){
      st = null;
      if(!kiosk() || e.touches.length != 1) return;
      var x = e.touches[0].clientX, w = window.innerWidth;
      if(x <= EDGE) st = { side:"l", x:x, y:e.touches[0].clientY };
      else if(x >= w - EDGE) st = { side:"r", x:x, y:e.touches[0].clientY };
    }, { passive:true });
    document.addEventListener("touchmove", function(e){
      if(!st) return;
      var t = e.touches[0], dx = t.clientX - st.x, dy = Math.abs(t.clientY - st.y);
      if(dy > 60) { st = null; return; }                    // eher Scrollen
      if(st.side == "l" && dx > DIST) { st = null; openL(); }
      else if(st.side == "r" && dx < -DIST) { st = null; openR(); }
    }, { passive:true });
    document.addEventListener("touchend", function(){ st = null; }, { passive:true });
    // Maus: unsichtbare Randstreifen
    var mk = function(side, fn){
      var hv = null;
      $('<div class="tl-edge tl-edge-'+side+'" aria-hidden="true"></div>').appendTo("body")
        .on("click", fn)
        .on("mouseenter", function(){ hv = setTimeout(fn, 350); })
        .on("mouseleave", function(){ clearTimeout(hv); });
    };
    mk("l", openL); mk("r", openR);
    // ausserhalb tippen schliesst die Aktionen wieder
    $(document).on("pointerdown", function(e){
      if(!$("body").hasClass("tl-acts-open")) return;
      if($(e.target).closest("#tl-actions,.tl-edge,dialog").length) return;
      $("body").removeClass("tl-acts-open");
    });
    $("#tl-actions").on("click", "button", function(){ setTimeout(function(){ $("body").removeClass("tl-acts-open"); }, 200); });
  }

  function updateActions() {
    $("#tl-mic").toggle(lsb("showMicro", false));
    $("#tl-voice").toggle(Voice.hasButton());
    $("#tl-speaker").toggle(lsb("showSpeaker", false));
    $("#tl-fs").toggle(lsb("tl_fs", false) && FullScr.supported());
    $("#tl-raw").toggle(lsb("tl_rawEdit", true));
    var w = $("#tl-actions").outerWidth() || 0;
    $("#hdr").css("padding-right", (w + (window.innerWidth <= 600 ? 12 : 24))+"px");
  }

  // ================================================================ Extras: Sprache, Audio, Rohdefinition
  function lsg(k) { try { return localStorage.getItem(k); } catch(e) { return null; } }

  // --- Spracheingabe (STT) \u2192 Reading STT am FHEMWEB (und FULLY, falls vorhanden)
  function startStt() {
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if(!SR) return alertMsg(T("Spracherkennung wird von diesem Browser nicht unterst\u00fctzt."));
    var stt = new SR(), txt = "";
    Voice.hold(true);                                      // Wakeword gibt das Mikrofon frei
    stt.continuous = true; stt.interimResults = true;
    stt.lang = LANG == "en" || $("body").attr("data-language") == "EN" ? "en-US" : "de-DE";
    var d = openDlg(
      '<form method="dialog" class="tl-form">'+
        T('<header><div><h3>Spracheingabe</h3><div class="tl-sub" data-st>Starte Mikrofon \u2026</div></div>')+
          T('<button type="button" class="tl-x" data-close="cancel" aria-label="Schlie\u00dfen">')+ic("x")+'</button></header>'+
        '<div class="tl-stt" data-txt aria-live="polite"></div>'+
        '<footer><span class="tl-sp"></span>'+
          T('<button type="button" class="tl-btn" data-close="cancel">Abbrechen</button>')+
          T('<button type="submit" class="tl-btn tl-primary" value="ok">Senden</button></footer>')+
      '</form>',
      function(rv){
        try { stt.stop(); } catch(e) {}
        Voice.hold(false);
        if(rv == "ok" && txt) sendStt(txt);
      });
    var st = $(d).find("[data-st]"), out = $(d).find("[data-txt]");
    stt.onresult = function(e){
      var fin = "", tmp = "";
      for(var i = 0; i < e.results.length; i++)
        e.results[i].isFinal ? fin += e.results[i][0].transcript : tmp += e.results[i][0].transcript;
      txt = $.trim(fin || tmp);
      out.text($.trim(fin+" "+tmp));
    };
    stt.onaudiostart  = function(){ st.text(T("Mikrofon aktiv \u2013 bitte sprechen")); $(d).addClass("tl-rec"); };
    stt.onaudioend    = function(){ st.text(T("Mikrofon aus")); $(d).removeClass("tl-rec"); };
    stt.onspeechstart = function(){ st.text(T("Sprache erkannt \u2026")); };
    stt.onspeechend   = function(){ st.text(T("Sprache beendet")); };
    stt.onnomatch     = function(){ st.text(T("Nicht verstanden")); };
    stt.onerror       = function(e){
      st.text(e.error == "not-allowed" ? T("Kein Mikrofon-Zugriff (Berechtigung erteilen, ggf. https n\u00f6tig)")
                                       : T("Fehler: ")+(e.error || e.message));
    };
    try { stt.start(); } catch(e) { st.text(T("Fehler: ")+e); }
  }
  function sendStt(txt) {
    if(typeof FW_cmd != "function") return;
    var fw_id = $("body").attr("fw_id");
    if(typeof fully == "object" && typeof fully.getDeviceId !== "undefined")
      FW_cmd(root()+"?cmd=set TYPE=FULLY:FILTER=deviceid="+fully.getDeviceId()+
             " STTinput "+encodeURIComponent(txt)+" ["+fw_id+"]&XHR=1");
    FW_cmd(root()+"?cmd=setreading TYPE=FHEMWEB:FILTER=FW_ID="+fw_id+":FILTER=inform=.%2B "+
           "STT "+encodeURIComponent(txt)+"&XHR=1");
  }

  // --- Lautsprecher: spielt Dateien, sobald ein Reading "...-lastFilename" kommt
  var audio;
  function applySpeaker(userClick) {
    var on = lsb("showSpeaker", false) && lsb("tl_audioEnabled", false);
    $("#tl-speaker").toggleClass("active", on).attr("aria-pressed", on).html(ic(on ? "vol" : "volx"));
    if(typeof FW_widgets != "object") return;
    if(on) {
      if(userClick) try { new Audio().play().catch(function(){}); } catch(e) {}  // Audio freischalten
      FW_widgets.speaker = { updateLine: function(e){
        if(e && e.length == 3 && typeof e[0] == "string" && /-lastFilename$/.test(e[0])) {
          audio = new Audio(root()+"/"+e[1]);
          audio.play().catch(function(err){ alertMsg("Audio: "+err); });
        }
      }};
    } else {
      delete FW_widgets.speaker;
      if(audio) audio.pause();
    }
  }
  // "FHEM" wuerde buchstabiert (F-H-E-M) -> als ein Wort sprechen lassen
  function spoken(txt) { return String(txt).replace(/\bfhem\b/gi, "Feem"); }
  function speak(txt) {
    var syn = window.speechSynthesis;
    if(!syn) return alertMsg(T("Keine Sprachausgabe verf\u00fcgbar"));
    var u = new SpeechSynthesisUtterance(spoken(txt));
    var v = syn.getVoices().filter(function(v){ return v.name == lsg("tl_tts_voice"); })[0];
    if(v) { u.voice = v; u.lang = v.lang; } else if(LANG == "en") u.lang = "en-US";
    u.rate  = +(lsg("tl_tts_rate")  || 1);
    u.pitch = +(lsg("tl_tts_pitch") || 1);
    syn.speak(u);
  }


  // --- Rohdefinitions-Editor (mit CodeMirror falls vorhanden)
  function rawEditor() {
    var d = openDlg(
      '<form method="dialog" class="tl-form">'+
        T('<header><div><h3>Befehle / Rohdefinition</h3><div class="tl-sub">mehrzeilig, wie in fhem.cfg</div></div>')+
          T('<button type="button" class="tl-x" data-close="cancel" aria-label="Schlie\u00dfen">')+ic("x")+'</button></header>'+
        '<textarea name="raw" rows="18" spellcheck="false"></textarea>'+
        '<footer><span class="tl-sp"></span>'+
          T('<button type="button" class="tl-btn" data-close="cancel">Schlie\u00dfen</button>')+
          T('<button type="button" class="tl-btn tl-primary" data-exec>Ausf\u00fchren</button></footer>')+
      '</form>');
    $(d).addClass("tl-dlg-wide");
    var ta = $(d).find("textarea");
    if(typeof AddCodeMirror == "function")
      AddCodeMirror(ta, function(cm){ cm.on("change", function(){ ta.val(cm.getValue()); }); });
    $(d).on("click", "[data-exec]", function(){
      if(typeof FW_execRawDef == "function") FW_execRawDef(ta.val());
      else alertMsg(T("FW_execRawDef nicht verf\u00fcgbar"));
    });
    ta.focus();
  }

  // FHEM-Popups (FW_okDialog u.a., jQuery-UI) ueber unseren modalen Fenstern: ein modales <dialog> liegt in
  // der obersten Ebene des Browsers und macht den Rest der Seite unbedienbar - das Popup wuerde verdeckt.
  // Darum wandert es in das offene Fenster hinein (dort oben und bedienbar).
  $(document).on("dialogopen", function(e){
    var dl = $(e.target), uw = dl.closest(".ui-dialog");
    try { if(dl.dialog("option", "resizable")) dl.dialog("option", "resizable", false); } catch(x) {}
    // Fenster ist Spalte (Titel | Inhalt scrollt | Knoepfe): Knoepfe bleiben immer im Fenster.
    // Mindestgroesse = Titel + Knoepfe + etwas Inhalt, damit nichts herausragt.
    if(uw.length && !uw.children(".tl-dlgrs").length) gripOn(uw[0], false, function(){
      dl.css({ height: "", minHeight: 0, maxHeight: "none", width: "auto" });
    }, function(){
      var tb = uw.children(".ui-dialog-titlebar"), bp = uw.children(".ui-dialog-buttonpane");
      var pad = dl.outerHeight() - dl.height();
      var bw = 0; bp.find(".ui-dialog-buttonset").children().each(function(){ bw += $(this).outerWidth(true); });
      return { w: Math.max(220, bw + 40), h: (tb.outerHeight(true) || 0) + (bp.outerHeight(true) || 0) + pad + 48 };
    });
    var top = $("dialog.tl-dlg[open]").filter(function(){ try { return this.matches(":modal"); } catch(x) { return !$(this).hasClass("tl-panel") && !$(this).hasClass("tl-inline"); } }).last();
    if(!top.length) return;
    var w = $(e.target).closest(".ui-dialog");
    if(!w.length || $.contains(top[0], w[0])) return;
    var ov = w.prev(".ui-widget-overlay");
    if(ov.length) top.append(ov);
    top.append(w.addClass("tl-inmodal"));
    // mittig setzen (feste px, damit beim Ziehen an der Ecke die linke obere Ecke stehen bleibt)
    w.css({ left: Math.max(8, (window.innerWidth - w.outerWidth())/2), top: Math.max(8, (window.innerHeight - w.outerHeight())/2) });
  });

  window.tiles_speak = speak;                     // Sprachausgabe, von FHEM aus aufrufbar

  // Men\u00fc-Zustand pro Browser (localStorage), damit Handy/PC unabh\u00e4ngig sind
  function ls(k, v) { try { localStorage.setItem(k, v); } catch(e) {} }
  function lsb(k, d) {
    try { var v = localStorage.getItem(k); return v == null ? d : v == "true"; } catch(e) { return d; }
  }
  // ---------------------------------------------------------------- Experimentell: Seitenwechsel
  // Vorausladen: beim Druecken auf einen Raum- oder Geraete-Link holt der Browser die Seite schon (Speculation Rules).
  // Nie Links mit cmd= - die wuerden in FHEM einen Befehl ausfuehren. Browser erlauben das nur ueber https.
  function preCan() {
    return window.isSecureContext && !!(window.HTMLScriptElement && HTMLScriptElement.supports && HTMLScriptElement.supports("speculationrules"));
  }
  function preload() {
    $("#tl-spec").remove();
    if(!lsb("tl_pre", false) || !preCan()) return;
    var m = function(q){ return { href_matches: root()+"\\?*"+q+"*" }; }, s = document.createElement("script");
    s.id = "tl-spec"; s.type = "speculationrules";
    s.textContent = JSON.stringify({ prefetch:[{ eagerness:"conservative",
      where:{ and:[ { or:[m("room="), m("detail=")] }, { not:m("cmd") }, { not:m("XHR") } ] } }] });
    document.head.appendChild(s);
  }
  // Weicher Seitenwechsel: das Seitenmenue behaelt seine Scrollposition, sonst springt es trotz Ueberblendung
  function menuPos() {
    var m = $("#menuScrollArea")[0];
    if(!m) return;
    // Klick sofort bestaetigen: beim weichen Wechsel steht das alte Bild noch, bis die neue Seite fertig ist
    $(m).on("click", "table.room a[href], a.tl-dblink", function(e){
      if(!lsb("tl_vt", false) || e.isDefaultPrevented() || e.ctrlKey || e.metaKey || e.shiftKey || this.target || !/[?&]room=/.test(this.href) || /cmd/.test(this.href)) return;
      $("#menu tr.sel, .tl-dblink.sel").removeClass("sel");
      ($(this).hasClass("tl-dblink") ? $(this) : $(this).closest("tr")).addClass("sel");
    });
    if(lsb("tl_vt", false)) try { m.scrollTop = +sessionStorage.getItem("tl_mpos") || 0; } catch(e) {}
    window.addEventListener("pagehide", function(){ try { sessionStorage.setItem("tl_mpos", Math.round(m.scrollTop)); } catch(e) {} });
  }
  function pinPref() { return lsb("tl_pin", true); }
  function updateMenu() {
    var pinned = pinPref() && window.innerWidth > 900 &&   // Handy: immer Overlay
                 !$("body").hasClass("tl-kiosk");          // Dashboard-Vollbild: nie angepinnt
    $("body").toggleClass("tl-pinned", pinned)
             .toggleClass("tl-menu-hidden", pinned && lsb("tl_menuHidden", false));
    if(pinned) $("body").removeClass("tl-menu-open");
    $("#tl-pin").attr("aria-pressed", pinned);
    setTimeout(relayout, 280);                          // nach der Animation
  }

  function setEditMode(on) {
    $("body").toggleClass("tl-editing", on);
    updCounts();                                  // Zaehler/leere Gruppen sicher neu bestimmen
    colSig = null; resetTileCols();               // Spalten frisch aufbauen
    $("#tl-editmode").toggleClass("active", on)
      .html(ic(on ? "check" : "grid")+'<span class="tl-lbl">'+(on ? T("Fertig") : T("Bearbeiten"))+'</span>');
    setTimeout(function(){ relayout(true, true); }, 0);   // gemessene Groessen bleiben: kein Zurueckspringen beim Umschalten
    if($.fn.sortable) {
      refreshSortables();
      $(".tl-groups table.tl-grid > tbody, .tl-groups.ui-sortable").each(function(){
        if($(this).data("ui-sortable")) $(this).sortable(on ? "enable" : "disable");
      });
    }
    relayout();
  }

  // ---------------------------------------------------------------- Tiles
  function devOf(tr) {
    var a = $(tr).children("td").first().find("a[href*='detail=']").first();
    if(!a.length) return undefined;
    var m = a.attr("href").match(/detail=([^&]+)/);
    return m ? decodeURIComponent(m[1]) : undefined;
  }

  // Kacheln neu einpassen, sobald sich ihr Inhalt aendert (Icons/Bilder/Widgets laden nach)
  // lyEnd: Ende des letzten Layoutlaufs; lyDirty: zaehlt Aenderungen, die ein neues Layout brauchen
  var lyEnd = 0, lyDirty = 0, lySig = null, lyT0 = 0, lyForce = false;
  // Groessenaenderungen, die unser eigenes Layout (oder eine Animation) ausgeloest hat, stossen kein
  // weiteres Layout an - nur echte Aenderungen des Inhalts (Bild/Widget laedt nach, Text wird laenger)
  var tileRO = window.ResizeObserver ? new ResizeObserver(function(es){
    var need = false, now = Date.now();
    es.forEach(function(e){
      var t = e.target, b = e.borderBoxSize && e.borderBoxSize[0];
      var w = Math.round(b ? b.inlineSize : t.offsetWidth), h = Math.round(b ? b.blockSize : t.offsetHeight);
      var pw = t._tlRW, ph = t._tlRH;
      t._tlRW = w; t._tlRH = h;
      if(pw == null) return;                                  // erste Messung
      if(Math.abs(w - pw) < 2 && Math.abs(h - ph) < 2) return;   // Rundung
      if(now - lyEnd < 50) return;                            // Folge des gerade beendeten Layouts
      var c = t.classList;
      if(c.contains("tl-resizing") || c.contains("tl-flip") || c.contains("tl-shrink")) return;   // Ziehen/Animation
      need = true;
    });
    if(need) { lyDirty++; relayout(); }
  }) : null;
  var hRO = window.ResizeObserver ? new ResizeObserver(function(es){
    es.forEach(function(e){
      var b = e.borderBoxSize && e.borderBoxSize[0];
      e.target._tlH = Math.round(b ? b.blockSize : e.target.offsetHeight);
    });
  }) : null;

  // Zelle mit "grossem" Inhalt (Chart, Karte, Tabelle, Energyflow ...) -> volle Kachelbreite.
  // FHEM-Widgets (Schalter, Slider, Auswahl) und Icons in Links zaehlen NICHT dazu.
  function isRich(td) {
    if($(td).find("canvas,iframe,embed,object,table,.SVGplot,svg[id^='SVGPLOT']").length) return true;
    var rich = false;
    $(td).find("svg,img,div").each(function(){
      if($(this).closest(".tl-rng,[class*='_widget'],.fhemWidget").length) return;
      if(this.tagName.toLowerCase() == "div" && /(^|\s)col[123](\s|_|$)/.test(this.className)) return;
      var r = this.getBoundingClientRect();
      if(r.height > 64 || r.width > 240) { rich = true; return false; }
    });
    return rich;
  }
  function markRich(tr) {
    tr.children("td.tl-state,td.tl-cmds").each(function(){
      if(!$(this).hasClass("tl-full") && isRich(this)) $(this).addClass("tl-full");
    });
  }

  // Schalter/Widgets nebeneinander in einer eigenen Zeile. Die Zellen bleiben getrennt
  // (manche Widgets blenden ihre eigene Zelle aus, z.B. iconAnimated) - eine unsichtbare
  // Umbruch-Zelle sorgt dafuer, dass die Schalter unter Titel/Status beginnen.
  function mergeCmds(tr) {
    tr.children("td.tl-br").remove();
    var first = tr.children("td.tl-cmds").not(".tl-full").first();
    if(first.length) first.before('<td class="tl-br" aria-hidden="true"></td>');
  }

  // Gruppen: Name (umbenennbar), eigene Gruppen, Geraete-Zuordnung - nur im Skin gespeichert
  function rmap(k) { return (cfg[k][room] = cfg[k][room] || (k == "cg" ? [] : {})); }
  function tidy(k) {
    var v = cfg[k][room];
    if(v && ($.isArray(v) ? !v.length : $.isEmptyObject(v))) delete cfg[k][room];
  }
  function grpName(key) {
    var n = (cfg.gn[room] || {})[key];
    if(n) return n;
    var cg = (cfg.cg[room] || []).filter(function(g){ return g.k == key; })[0];
    if(cg) return cg.n;
    return $(".tl-grp[data-grp='"+cssq(key)+"']").attr("data-oname") || key;
  }
  function cssq(s) { return String(s).replace(/['\\]/g, "\\$&"); }
  function allGroups() {
    return $(".tl-groups .tl-grp").map(function(){
      return { k:this.getAttribute("data-grp"), n:grpName(this.getAttribute("data-grp")) };
    }).get();
  }

  function groupHeader(div, key) {
    var hdr = div.children(".tl-group");
    hdr.empty().attr({ role:"button", tabindex:0 })
       .append(ic("chev"))
       .append('<span class="tl-gname"></span>')
       .append('<span class="tl-count"></span>')
       .append(T('<button type="button" class="tl-gedit" title="Gruppe umbenennen" aria-label="Gruppe umbenennen">')+
               ic("pencil")+'</button>')
       .append(T('<button type="button" class="tl-gstack" title="Unter die vorige Gruppe stapeln (Spalte)" ')+
               T('aria-label="Unter die vorige Gruppe stapeln">')+ic("chev")+'</button>')
       .append('<button type="button" class="tl-ghide"></button>');
    setGHid(div, key, isGHid(key));
    div.toggleClass("tl-gnohdr", isGNoHdr(key) || !!dash);   // Dashboard: keine Gruppenueberschrift
    hdr.find(".tl-gstack").toggleClass("active", !!(cfg.st[room] || {})[key])
       .attr("aria-pressed", !!(cfg.st[room] || {})[key]);
    hdr.find(".tl-gname").text(grpName(key));
    hdr.on("click keydown", function(e){
      if($(e.target).closest(".tl-gedit,.tl-gstack,.tl-ghide").length) return;
      if(e.type == "keydown" && e.key != "Enter" && e.key != " ") return;
      if($("body").hasClass("tl-editing") && e.type == "click" && Date.now()-lastDrag < 400) return;
      if(cfg.s.glock !== false && !$("body").hasClass("tl-editing")) return;   // gegen versehentliches Antippen
      e.preventDefault();
      var ck = room+"|"+key;
      cfg.c[ck] = !cfg.c[ck];
      if(!cfg.c[ck]) delete cfg.c[ck];
      setCollapsed(div, !!cfg.c[ck]);
      save();
    });
    setCollapsed(div, !!cfg.c[room+"|"+key]);
  }

  function makeGroup(key, oname, box) {
    var div = $('<div class="tl-grp"></div>').attr({ "data-grp":key, "data-oname":oname });
    div.append('<div class="devType tl-group"></div>');
    var tbl = $('<table class="block wide tl-grid"><tbody></tbody></table>').appendTo(div);
    tbl.children("tbody").attr("data-grp", key);
    div.appendTo(box);
    return div;
  }

  // Gruppe ausblenden: nur im Bearbeitungsmodus sichtbar (halb transparent)
  function isGNoHdr(key) { return !!(cfg.gt[room] || {})[key]; }
  function isGHid(key) { return !!(cfg.gh[room] || {})[key]; }
  function setGHid(div, key, on) {
    div.toggleClass("tl-ghid", !!on);
    div.children(".tl-group").find(".tl-ghide").toggleClass("active", !!on).attr({
      title: on ? T("Gruppe ist ausgeblendet \u2013 wieder einblenden") : T("Gruppe ausblenden (nur beim Bearbeiten sichtbar)"),
      "aria-pressed": !!on }).html(ic(on ? "eyeoff" : "eye"));
  }
  function toggleGHid(key) {
    var m = cfg.gh[room] = cfg.gh[room] || {};
    if(m[key]) delete m[key]; else m[key] = 1;
    if($.isEmptyObject(m)) delete cfg.gh[room];
    setGHid($(".tl-grp[data-grp='"+cssq(key)+"']"), key, !!m[key]);
    save(); relayout(true);
  }

  // ---------------------------------------------------------------- waagrecht scrollbare Leiste
  // Beobachter erst im naechsten Bild auswerten: aendert er sofort selbst Groessen, meldet der Browser
  // "ResizeObserver loop ..." - und FHEM macht daraus ein Popup
  function soon(fn) { var q = 0; return function(){ if(!q) q = requestAnimationFrame(function(){ q = 0; fn(); }); }; }
  // Rahmen um el: Pfeil links/rechts nur, wenn dort noch etwas kommt (dazu blendet die Leiste an der Seite aus).
  // Antippen blaettert, Mausrad scrollt waagrecht. step() = Strecke fuer ein Mausrad-Raster (Standard: frei).
  function hScroller(el, id, step) {
    var w = $('<div class="tl-sc"></div>').attr("id", id).insertBefore(el), wheelT = 0;
    var btn = function(d, n, t){
      return $('<button type="button" class="tl-scb" tabindex="-1"></button>').attr({ title:t, "aria-label":t }).html(ic(n))
        .on("click", function(e){ e.stopPropagation(); el.scrollBy({ left:d*el.clientWidth*(step ? 1 : .75), behavior:"smooth" }); });
    };
    w.append(btn(-1, "h-left", T("weiter links")), el, btn(1, "h-right", T("weiter rechts")));
    $(el).addClass("tl-scr");
    var upd = function(){
      var W = w[0].clientWidth;
      if(!W) return;                                       // gerade ausgeblendet
      if(!step) {
        var cs = getComputedStyle(w[0]);
        w.toggleClass("tl-ovf", el.scrollWidth > W - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) + 1);
      }
      var ovf = w.hasClass("tl-ovf"), x = el.scrollLeft;
      w.toggleClass("tl-morel", ovf && x > 3).toggleClass("tl-morer", ovf && x + el.clientWidth < el.scrollWidth - 3);
    };
    el.addEventListener("scroll", upd, { passive:true });
    el.addEventListener("wheel", function(e){
      if(!w.hasClass("tl-ovf") || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      var d = e.deltaY > 0 ? 1 : -1;
      if(!w.hasClass(d > 0 ? "tl-morer" : "tl-morel")) return;   // am Ende: Seite normal scrollen
      e.preventDefault();
      if(!step) { el.scrollBy({ left:e.deltaY, behavior:"auto" }); return; }
      if(Date.now() - wheelT < 180) return;
      wheelT = Date.now(); el.scrollBy({ left:d*step(), behavior:"smooth" });
    }, { passive:false });
    if(window.ResizeObserver) new ResizeObserver(soon(function(){ if(el._tlFit) el._tlFit(); upd(); })).observe(w[0]);
    el._tlUpd = upd;
    return w;
  }

  // ---------------------------------------------------------------- Gruppen als Seiten
  // Einstellung "jede Gruppe eine Seite": im Raum ist immer nur eine Gruppe zu sehen, oben eine Leiste
  // mit allen Gruppen; Wischen links/rechts oder Pfeiltasten blaettern. Im Bearbeitungsmodus alle Gruppen.
  var gpKey = null, gpSig = null;
  // Auch im Bearbeitungsmodus seitenweise (Groesse ziehen innerhalb der Gruppe); dort zusaetzlich "Alle",
  // um Kacheln zwischen Gruppen zu verschieben, und leere/ausgeblendete Gruppen bekommen eine Seite.
  function gpOn() { return curLayout() == "pages" && $(".tl-groups").length > 0; }
  function gpEdit() { return $("body").hasClass("tl-editing"); }
  function gpPages() { var g = $(".tl-groups .tl-grp"); return (gpEdit() ? g : g.not(".tl-empty,.tl-ghid")).get(); }
  function gpUpdate() {
    var on = gpOn(), grps = $(".tl-groups .tl-grp"), bar = $("#tl-gtabs");
    $("body").toggleClass("tl-gpages", on);
    if(!on) { grps.removeClass("tl-gpoff"); $("#tl-gbar").remove(); gpSig = null; return; }
    var pages = gpPages(), keys = pages.map(function(g){ return g.getAttribute("data-grp"); });
    var k = gpKey, ed = gpEdit();
    if(k == "*" && !ed) k = null;                       // "Alle" gibt es nur beim Bearbeiten
    if(k == null) try { k = localStorage.getItem("tl_gp_"+room); } catch(e) {}
    if(keys.indexOf(k) < 0 && k != "*") k = keys[0];
    gpKey = k;
    grps.each(function(){ $(this).toggleClass("tl-gpoff", k != "*" && this.getAttribute("data-grp") !== k); });
    $("body").toggleClass("tl-gpall", k == "*");
    var sig = keys.map(grpName).join("|")+"#"+k+(ed ? "E" : "");
    if(sig === gpSig && bar.length) return;
    gpSig = sig;
    if(!bar.length) {
      bar = $(T('<nav id="tl-gtabs" role="tablist" aria-label="Gruppen"></nav>')).insertBefore(".tl-groups")
        .on("click", "button", function(){ gpGo(this.getAttribute("data-k")); });
      hScroller(bar[0], "tl-gbar");
      // Breite steht beim Laden erst nach und nach fest: aktive Gruppe mittig halten, bis jemand selbst scrollt
      $("#tl-gbar").on("pointerdown wheel touchstart", function(){ bar[0]._tlUser = 1; });
      bar[0]._tlFit = function(){ if(!bar[0]._tlUser) { bar[0]._tlUpd(); gpCenter(bar[0], "auto"); } };
    }
    $("#tl-gbar").prop("hidden", keys.length < 2 && !ed);
    var x0 = bar[0].scrollLeft, same = !bar.children().length || bar.children(".active").attr("data-k") === k;
    bar.empty();
    (ed ? keys.concat(["*"]) : keys).forEach(function(key){
      $('<button type="button" role="tab"></button>').attr({ "data-k": key, "aria-selected": key === k })
        .toggleClass("active", key === k).toggleClass("tl-gpallbtn", key == "*")
        .text(key == "*" ? T("Alle (verschieben)") : grpName(key)).appendTo(bar);
    });
    var a = bar.children(".active")[0];
    bar[0]._tlUpd();
    // aktive Gruppe in die Mitte - von der bisherigen Stelle aus, beim ersten Mal ohne Bewegung
    bar[0].scrollTo({ left:x0, behavior:"auto" });
    if(a) gpCenter(bar[0], same ? "auto" : "smooth");
    bar[0]._tlUpd();
  }
  function gpCenter(el, how) {
    var a = $(el).children(".active")[0];
    if(a) el.scrollTo({ left:a.offsetLeft - (el.clientWidth - a.offsetWidth)/2, behavior:how });
  }
  function gpGo(k) {
    if(k === gpKey) return;
    gpKey = k;
    if(k != "*") try { localStorage.setItem("tl_gp_"+room, k); } catch(e) {}
    gpUpdate(); colSig = null;
    window.scrollTo(window.scrollX, 0);
    relayout(true);
  }
  function gpStep(d) {
    var keys = gpPages().map(function(g){ return g.getAttribute("data-grp"); }), i = keys.indexOf(gpKey) + d;
    if(i >= 0 && i < keys.length) gpGo(keys[i]);
  }
  function gpInput() {
    var t0 = null;
    $(document).on("touchstart", "#content", function(e){
      if(!$("body").hasClass("tl-gpages") || gpEdit() || e.originalEvent.touches.length != 1) { t0 = null; return; }
      if($(e.target).closest("input,select,textarea,a,button,.tl-rng,.slider,.tl-scroll,[class*='_widget'],svg,canvas,[_echarts_instance_],.tl-cmds").length) { t0 = null; return; }
      var t = e.originalEvent.touches[0]; t0 = { x:t.clientX, y:t.clientY, t:Date.now() };
    }).on("touchend", "#content", function(e){
      if(!t0) return;
      var t = e.originalEvent.changedTouches[0], dx = t.clientX - t0.x, dy = t.clientY - t0.y;
      if(Date.now() - t0.t < 700 && Math.abs(dx) > 70 && Math.abs(dy) < Math.abs(dx)/2) gpStep(dx < 0 ? 1 : -1);
      t0 = null;
    });
    $(document).on("keydown", function(e){
      if(!$("body").hasClass("tl-gpages") || e.altKey || e.ctrlKey || e.metaKey) return;
      if($(e.target).closest("input,select,textarea,[contenteditable],dialog").length || $("dialog[open]").length) return;
      if(e.key == "ArrowRight") gpStep(1); else if(e.key == "ArrowLeft") gpStep(-1);
    });
  }

  function updCounts() {
    $(".tl-groups .tl-grp").each(function(){
      var n = $(this).find("tr.tl-tile").length;          // auch gestapelte (in .tl-tcol)
      var v = $(this).find("tr.tl-tile, tr.tl-plot").not(".tl-hidden").length;   // alle ausgeblendet -> Gruppe weg (Plots zaehlen mit)
      $(this).toggleClass("tl-empty", !v).find(".tl-count").first().text(n);
      $(this).find(".tl-gname").first().text(grpName(this.getAttribute("data-grp")));
    });
    var all = $(".tl-groups tr.tl-tile");
    $("body").toggleClass("tl-allhid", all.length > 0 && !all.not(".tl-hidden").length);
    gpUpdate();
  }

  var rawTbl = [];                                      // was FHEM geliefert hat, vor dem Umbau (fuer "Debug kopieren")
  function buildTiles() {
    var groups = [];
    rawTbl = $("#content table.block").filter(function(){ return !$(this).parents("table.block").length; }).map(function(){
      var rows = $(this).children("tbody").children("tr");
      return { id:this.id, rows:rows.length, devs:rows.map(function(){ return devOf(this) || "("+this.className+")"; }).get() };
    }).get();
    $("#content table.block").each(function(idx){
      var tbl = this;
      if($(tbl).parents("table.tl-grid").length) return;     // verschachtelt
      var rows = $(tbl).children("tbody").children("tr"), n = 0;
      rows.each(function(){ if(devOf(this)) n++; });
      if(!n || n < rows.length/2) return;

      var hdr = $(tbl).closest("tr").prev("tr").find(".devType").first();
      var oname = $.trim(hdr.text()) || String(tbl.id || (T("Gruppe ")+(idx+1))).replace(/^TYPE_/, "");
      var key = $.trim(hdr.text()) || tbl.id || ("g"+idx);
      groups.push({ hdr:hdr, tbl:tbl, key:key, oname:oname });
      var tb = $(tbl).addClass("tl-grid").children("tbody").first();
      tb.attr("data-grp", key);

      var last = null;                                  // zuletzt gebaute Kachel
      rows.each(function(){
        // SVG-Plots/eingebettete Inhalte: keine Kachel, sondern volle Breite
        // Ausnahme: Geraetezeile mit Namen, deren Grafik nur so heisst wie ein Plot (SolarForecast: svg#SVGPLOT_<Name>)
        // -> normale Kachel. Echte Plots stecken immer in .SVGplot
        var named = $(this).children("td").length > 1 && $(this).children("td").first().find(".col1 a[href*='detail='], a.col1, .dname a").length > 0;
        if(!$(this).is(".tl-plotsrc,.tl-rg") && $(this).find(".SVGplot, .SVGlabel, embed, iframe"+(named ? "" : ", svg[id^='SVGPLOT']")).length) {
          $(this).addClass("tl-plot");
          return;
        }
        var dev = devOf(this);
        if(!dev) {
          // Folgezeile ohne eigenes Geraet (z.B. DOIF-uiTable, readingsGroup-Zusatz):
          // gehoert zur Kachel darueber -> Inhalt dort als eigene Zelle anhaengen
          var hasContent = $.trim($(this).text()) ||
                           $(this).find("table,svg,img,canvas,input,select,iframe").length;
          if(last && hasContent) {
            var cell = $('<td class="tl-extra tl-full"></td>');
            $(this).children("td").each(function(){ cell.append($(this).contents()); });
            last.children("td.tl-tools").before(cell);
            $(this).remove();
          } else {
            $(this).addClass("tl-hidden tl-nodev");
          }
          return;
        }
        var tr = $(this).addClass("tl-tile").attr({ "data-dev":dev, "data-ogrp":key });
        last = tr;
        var tds = tr.children("td");
        tds.eq(0).addClass("tl-head")
           .prepend('<span class="tl-icon" aria-hidden="true"></span>')
           .append(T('<button type="button" class="tl-edit" title="Kachel bearbeiten" ')+
                   T('aria-label="Kachel ')+esc(dev)+T(' bearbeiten">')+ic("pencil")+'</button>');
        // Griff in eigener Zelle: bleibt nutzbar, auch wenn ein Widget die Namenszelle ausblendet
        tr.append(T('<td class="tl-tools"><span class="tl-grip" title="Verschieben">')+ic("move")+'</span>'+
                  T('<span class="tl-resize" title="Breite/H\u00f6he ziehen"></span>')+
                  T('<span class="tl-resize tl-resize-l" title="Nach links breiter/schmaler ziehen"></span>')+
                  '<button type="button" class="tl-thide"></button></td>');
        if(tds.eq(1).attr("informid") !== undefined) {
          tds.eq(1).addClass("tl-state");
          tds.slice(2).addClass("tl-cmds");
        } else {
          tds.slice(1).not(".tl-rgcell").addClass("tl-cmds");   // hideState: keine State-Zelle
        }
        processLink(tr);
        markRich(tr);
        mergeCmds(tr);
        applyTile(tr);
        watchState(tr);
        if(tileRO) tileRO.observe(this);
      });
    });

    // Gruppen in eigene Container umhaengen
    if(!groups.length) return;
    var ro  = $(groups[0].tbl).closest("table.roomoverview");
    var box = $('<div class="tl-groups"></div>');
    ro.length ? box.insertBefore(ro) : box.prependTo("#content");
    groups.forEach(function(g){
      var trs = $(g.tbl).closest("tr").add(g.hdr.closest("tr"));
      var div = $('<div class="tl-grp"></div>').attr({ "data-grp":g.key, "data-oname":g.oname }).appendTo(box);
      (g.hdr.length ? g.hdr : $('<div class="devType"></div>')).addClass("tl-group").appendTo(div);
      div.append(g.tbl);
      trs.each(function(){ if(!$.trim($(this).text()) && !$(this).find("table,svg,img,input").length) $(this).remove(); });
    });
    $("table.roomoverview").each(function(){
      if(!$(this).find("td").filter(function(){ return $(this).children().length || $.trim($(this).text()); }).length)
        $(this).hide();
    });
    // eigene (im Skin angelegte) Gruppen
    (cfg.cg[room] || []).forEach(function(g){ makeGroup(g.k, g.n, box); });
    box.children(".tl-grp").each(function(){ groupHeader($(this), this.getAttribute("data-grp")); });

    // Geraete in andere Gruppen verschieben (nur Skin)
    var dg = cfg.dg[room] || {};
    for(var dev in dg) {
      var tr = box.find("tr.tl-tile[data-dev='"+cssq(dev)+"']");
      var to = box.find("tbody[data-grp='"+cssq(dg[dev])+"']");
      if(tr.length && to.length) to.append(tr); else delete dg[dev];
    }
    tidy("dg");
    box.find("table.tl-grid > tbody").each(function(){ applyOrder($(this), room+"|"+this.getAttribute("data-grp")); });

    // Gruppen-Reihenfolge
    var gord = cfg.g[room] || [];
    box.children(".tl-grp").get()
       .map(function(d, i){ var p = gord.indexOf(d.getAttribute("data-grp")); return { d:d, p:p < 0 ? 1e6 : p, i:i }; })
       .sort(function(a, b){ return a.p-b.p || a.i-b.i; })
       .forEach(function(o){ box[0].appendChild(o.d); });
    // "+ Neue Gruppe" (nur im Bearbeitungsmodus sichtbar)
    $(T('<button type="button" class="tl-addgrp">+ Neue Gruppe</button>')).appendTo(box)
      .on("click", function(){ groupDlg(null); });
    // Anordnung dieses Raums zuruecksetzen - nur fuer das aktuelle Profil (Desktop bzw. Handy/Tablet)
    var pn = prof == "m" ? T("Handy/Tablet") : "Desktop", rArm = 0;
    $('<button type="button" class="tl-roomreset">'+ic("reset")+
      T('<span class="tl-rrl">Anordnung dieses Raums zur\u00fccksetzen (')+pn+')</span></button>').appendTo(box)
      .on("click", function(){
        var b = $(this);
        if(Date.now() - rArm > 4000) {
          rArm = Date.now();
          b.addClass("tl-armed").children(".tl-rrl").text(T("Wirklich? Gr\u00f6\u00dfen, Reihenfolge, Stapel und Reihen (")+pn+T(") \u2013 nochmal klicken"));
          setTimeout(function(){ if(Date.now() - rArm >= 4000) b.removeClass("tl-armed").children(".tl-rrl").text(T("Anordnung dieses Raums zur\u00fccksetzen (")+pn+")"); }, 4100);
          return;
        }
        resetRoom();
      });
    $(T('<button type="button" class="tl-roomreset tl-pagedbg" title="Aufbau dieser Seite als Text in die Zwischenablage, z.B. f\u00fcrs Forum. ')+
      T('Enth\u00e4lt Ger\u00e4tenamen und Skin-Einstellungen.">')+ic("term")+T('<span>Debug dieser Seite kopieren</span></button>')).appendTo(box)
      .on("click", function(){ dbgCopy(dbgPage(), room, $(this).children("span").last()); });
    updCounts();
    box.find("table.tl-grid > tbody").each(function(){ makeSortable($(this)); });

    // Auto-Scroll beim Verschieben von Gruppen (Maus und Finger): im oberen/unteren Viertel des
    // Bildschirms scrollt die Seite, je naeher am Rand, desto schneller. jQuery-UI-Scroll ist aus
    // (scroll:false), weil es nur Scroll-Container kennt, nicht die Seite.
    var gsc = { on:false, raf:0, x:0, y:0 };
    var gscPos = function(e){
      var oe = e.originalEvent || e, t = oe.touches && oe.touches[0] || oe.changedTouches && oe.changedTouches[0] || oe;
      if(t && t.clientY != null) { gsc.x = t.clientX; gsc.y = t.clientY; }
    };
    var gscLoop = function(){
      gsc.raf = 0;
      if(!gsc.on) return;
      var h = window.innerHeight, z = h/4, v = 0;
      if(gsc.y < z) v = -Math.max(2, Math.round(Math.pow((z - gsc.y)/z, 1.5) * 34));
      else if(gsc.y > h - z) v = Math.max(2, Math.round(Math.pow((gsc.y - (h - z))/z, 1.5) * 34));
      if(v) {
        var before = window.pageYOffset;
        window.scrollBy(0, v);
        if(window.pageYOffset !== before) {                  // Seite hat sich bewegt: Ziehen mit gleicher Fingerposition neu berechnen
          var inst = box.data("ui-sortable") || box.data("sortable");
          if(inst && inst._mouseDrag) {
            var ev = $.Event("mousemove", { clientX:gsc.x, clientY:gsc.y, pageX:gsc.x + window.pageXOffset,
                                            pageY:gsc.y + window.pageYOffset, target:document, which:1 });
            ev.originalEvent = {};
            try { inst._mouseDrag(ev); } catch(x) {}
          }
        }
      }
      gsc.raf = requestAnimationFrame(gscLoop);
    };
    var gscMove = function(e){ gscPos(e); };
    var gscStart = function(e){
      gscPos(e); gsc.on = true;
      document.addEventListener("mousemove", gscMove, true);
      document.addEventListener("touchmove", gscMove, { capture:true, passive:true });
      if(!gsc.raf) gsc.raf = requestAnimationFrame(gscLoop);
    };
    var gscStop = function(){
      gsc.on = false;
      if(gsc.raf) { cancelAnimationFrame(gsc.raf); gsc.raf = 0; }
      document.removeEventListener("mousemove", gscMove, true);
      document.removeEventListener("touchmove", gscMove, true);
    };

    if($.fn.sortable)
      box.sortable({
        items: ".tl-grp", handle: ".tl-group", tolerance: "pointer", placeholder: "tl-grp-ph",
        forcePlaceholderSize: true, disabled: true, distance: 6, cancel: ".tl-gedit,.tl-gstack",
        scroll: false,
        start: function(e, ui){
          ui.placeholder.css({ flex: ui.item[0].style.flex, height: ui.item.outerHeight() });
          gscStart(e);
        },
        stop: function(){
          gscStop();
          lastDrag = Date.now();
          cfg.g[room] = box.find(".tl-grp").map(function(){ return this.getAttribute("data-grp"); }).get();
          // Spalten neu bilden (Reihenfolge zaehlt)
          box.children(".tl-col").each(function(){ $(this).before($(this).children(".tl-grp")).remove(); });
          colSig = null;
          save(); relayout();
        }
      });
  }

  // Gruppe anlegen / umbenennen / loeschen
  function groupDlg(key, then) {
    var isNew = !key;
    var cg = (cfg.cg[room] || []).filter(function(g){ return g.k == key; })[0];
    var div = key ? $(".tl-grp[data-grp='"+cssq(key)+"']") : $();
    var oname = div.attr("data-oname") || "";
    var d = openDlg(
      '<form method="dialog" class="tl-form tl-small">'+
        '<header><div><h3>'+(isNew ? T("Neue Gruppe") : T("Gruppe"))+'</h3>'+
          '<div class="tl-sub">'+(isNew ? T("nur im Skin, FHEM-Attribute bleiben unver\u00e4ndert") :
            (cg ? T("eigene Gruppe") : T("FHEM-Gruppe \u201e")+esc(oname)+T("\u201c")))+'</div></div>'+
          T('<button type="button" class="tl-x" data-close="cancel" aria-label="Schlie\u00dfen">')+ic("x")+'</button></header>'+
        '<label>Name<input name="n" required value="'+esc(isNew ? "" : grpName(key))+'" placeholder="'+esc(oname || T("z.B. Licht"))+'"></label>'+
        (isNew ? '' : '<label class="tl-chk"><input type="checkbox" name="gh"'+(isGHid(key) ? " checked" : "")+
          T('> Gruppe ausblenden <small>(nur im Bearbeitungsmodus sichtbar)</small></label>')+
          '<label class="tl-chk"><input type="checkbox" name="gt"'+(isGNoHdr(key) ? " checked" : "")+
          T('> Gruppennamen ausblenden <small>(Kacheln bleiben, die Zeile mit dem Namen f\u00e4llt weg)</small></label>'))+
        (isNew ? '' : T('<div class="tl-hint">Ger\u00e4te verschiebst du im Bearbeitungsmodus per Ziehen oder in der Kachel unter \u201eGruppe\u201c.</div>'))+
        '<footer>'+
          (cg ? T('<button type="button" class="tl-btn tl-danger" data-delgrp>L\u00f6schen</button>') :
           (!isNew && (cfg.gn[room] || {})[key] ? T('<button type="button" class="tl-btn" data-origname>Originalname</button>') : ''))+
          '<span class="tl-sp"></span>'+
          T('<button type="button" class="tl-btn" data-close="cancel">Abbrechen</button>')+
          '<button type="submit" class="tl-btn tl-primary" value="ok">'+(isNew ? T("Anlegen") : T("Speichern"))+'</button>'+
        '</footer>'+
      '</form>',
      function(rv){
        var n = $.trim(f.n.value);
        if(rv == "ok" && n) {
          if(isNew) {
            key = "+"+Date.now().toString(36);
            rmap("cg").push({ k:key, n:n });
            var nd = makeGroup(key, n, $(".tl-groups"));
            nd.insertBefore(".tl-groups > .tl-addgrp");
            groupHeader(nd, key);
            makeSortable(nd.find("tbody"));
            refreshSortables();
            cfg.g[room] = $(".tl-groups .tl-grp").map(function(){ return this.getAttribute("data-grp"); }).get();
          } else if(cg) {
            cg.n = n;
          } else if(n != oname) {
            rmap("gn")[key] = n;
          } else {
            delete rmap("gn")[key]; tidy("gn");
          }
        }
        if(rv == "ok" && !isNew && f.gh && f.gh.checked != isGHid(key)) toggleGHid(key);
        if(rv == "ok" && !isNew && f.gt && f.gt.checked != isGNoHdr(key)) {
          var gt = cfg.gt[room] = cfg.gt[room] || {};
          if(f.gt.checked) {
            gt[key] = 1;
            if(cfg.c[room+"|"+key]) { delete cfg.c[room+"|"+key]; setCollapsed(div, false); }  // sonst nicht mehr aufklappbar
          } else delete gt[key];
          if($.isEmptyObject(gt)) delete cfg.gt[room];
          div.toggleClass("tl-gnohdr", !!gt[key]);
        }
        if(rv == "orig") { delete rmap("gn")[key]; tidy("gn"); }
        if(rv == "del") {
          // Geraete zurueck in ihre Ursprungsgruppe
          div.find("tr.tl-tile").each(function(){ moveToGroup($(this), this.getAttribute("data-ogrp"), true); });
          cfg.cg[room] = (cfg.cg[room] || []).filter(function(g){ return g.k != key; });
          tidy("cg");
          div.remove();
          if(cfg.g[room]) cfg.g[room] = cfg.g[room].filter(function(k){ return k != key; });
          delete cfg.o[room+"|"+key];
        }
        if(rv == "ok" || rv == "orig" || rv == "del") { updCounts(); save(); relayout(); }
        if(then) then(rv == "ok" ? key : null);
      });
    var f = d.querySelector("form");
    $(f).on("click", "[data-delgrp]", function(){ d.close("del"); });
    $(f).on("click", "[data-origname]", function(){ d.close("orig"); });
    setTimeout(function(){ f.n.focus(); f.n.select(); }, 30);
  }

  // Kachel in eine andere Gruppe (nur Skin)
  function moveToGroup(tr, key, quiet) {
    var to = $(".tl-groups tbody[data-grp='"+cssq(key)+"']");
    if(!to.length) return;
    var from = tr.closest("tbody");
    setSu(tr.attr("data-dev"), false);
    to.append(tr);
    resetTileCols();
    var dg = rmap("dg"), dev = tr.attr("data-dev");
    if(key == tr.attr("data-ogrp")) delete dg[dev]; else dg[dev] = key;
    tidy("dg");
    saveOrder(from, true); saveOrder(to, true);
    if(!quiet) { updCounts(); save(); relayout(); }
  }

  // Namens-Link wird NICHT umgebaut: FHEM und Widgets duerfen ihn frei veraendern.
  // Per CSS: Originaltext unsichtbar (font-size:0), unser Titel sichtbar, ein Icon im
  // Link wird optisch auf den Icon-Kasten gelegt. Aenderungen werden beobachtet.
  var ICSEL = "img, svg, .animatedIconWrap";
  function linkIcons(a) { return a.children(ICSEL); }
  function processLink(tr) {
    var a = tr.find("td.tl-head a[href*='detail=']").first();
    if(!a.length) return;
    a.addClass("tl-link");
    var mo = a.data("tlMO");
    if(mo) mo.disconnect();

    var tt = a.children(".tl-title");
    if(!tt.length) tt = $('<span class="tl-title"></span>').appendTo(a);
    // Originaltitel = Text des Links ohne unseren Titel und ohne Icons
    var c = a.clone();
    c.children(".tl-title").remove();
    c.find(ICSEL).remove();
    var raw = $.trim(c.text()), title = $.trim(raw.replace(/\s+/g, " "));
    var hasIc = linkIcons(a).length > 0;
    tr.toggleClass("tl-hasdev", hasIc);
    tr.removeAttr("data-missing-icon");
    // FHEM findet das icon-Attribut nicht -> Iconname steht als Text davor
    var mi = !hasIc && raw.match(/^([\w.\-@]+)\u00a0+([\s\S]+)$/);
    if(mi) { title = $.trim(mi[2]); tr.attr("data-missing-icon", mi[1]); }
    a.data("tlOrig", title || tr.attr("data-dev"));

    if(!mo && window.MutationObserver) {
      mo = new MutationObserver(function(recs){
        var foreign = recs.some(function(r){ return !$(r.target).closest(".tl-title").length; });
        if(!foreign) return;                               // nur unser eigener Titel
        processLink(tr); applyTile(tr); relayout();
      });
      a.data("tlMO", mo);
    }
    if(mo) mo.observe(a[0], { childList:true, subtree:true, characterData:true });
  }

  function setCollapsed(div, c) {
    div.toggleClass("tl-collapsed", c)
       .children(".tl-group").toggleClass("tl-collapsed", c).attr("aria-expanded", !c);
    div.children("table").each(function(){ this.style.display = c ? "none" : ""; });   // statt toggle(): erzwingt keine Stilberechnung
    relayout();
  }

  function applyTile(tr) {
    lyDirty++; rdAny = null;
    var dev = tr.attr("data-dev"), c = cfg.t[dev] || {};
    var a = tr.find("td.tl-head a[href*='detail=']").first();
    var orig = a.data("tlOrig") || dev;
    var tt = a.children(".tl-title");
    if(tt.length) tt.text(c.title || orig);

    // Icon-Kasten: eigenes Icon > Icon im Link (FHEM/Widget, per CSS darueber) > Buchstabe
    var mo = a.data("tlMO");
    if(mo) mo.disconnect();
    var i = tr.find(".tl-icon").first();
    i.empty().removeClass("tl-icon-img tl-icon-dev tl-icon-own").removeAttr("title");
    i[0].style.removeProperty("--tl-ico");
    var hasDev = tr.hasClass("tl-hasdev");
    tr.toggleClass("tl-ownicon", !!c.icon);
    var letter = (c.title || orig).charAt(0).toUpperCase();
    if(c.icon && /^[\w.\-]+(@.*)?$/.test(c.icon)) {
      var name = c.icon.replace(/@.*/, ""), url = root()+"/icons/"+encodeURIComponent(name);
      i.addClass("tl-icon-img")[0].style.setProperty("--tl-ico", 'url("'+url+'")');
      var probe = new Image();                         // nicht gefunden -> Buchstabe + Hinweis
      probe.onerror = function(){
        if(i[0].style.getPropertyValue("--tl-ico") != 'url("'+url+'")') return;  // veraltet
        i.removeClass("tl-icon-img").empty()[0].style.removeProperty("--tl-ico");
        i.text(letter).attr("title", T("FHEM-Icon \u201e")+name+T("\u201c nicht gefunden"));
      };
      probe.src = url;
    } else if(c.icon) {
      i.text(c.icon).addClass("tl-icon-own");
    } else if(hasDev) {
      i.addClass("tl-icon-dev");
    } else {
      i.text(letter);
      if(tr.attr("data-missing-icon"))
        i.attr("title", T("FHEM-Icon \u201e")+tr.attr("data-missing-icon")+T("\u201c nicht gefunden (Attribut icon)"));
    }
    if(mo) { mo.takeRecords(); mo.observe(a[0], { childList:true, subtree:true, characterData:true }); }

    if(c.h) tr.attr("data-h", c.h); else tr.removeAttr("data-h");
    if(c.mw) tr.attr("data-mw", c.mw); else tr.removeAttr("data-mw");
    drawRd(tr);                                               // weitere Werte (Readings)
    tr.toggleClass("tl-tblgrid", c.tbl == "grid");            // Tabellenzeilen als Raster
    if(tr.data("tlUpd")) tr.data("tlUpd")();                  // Hervorhebung neu bewerten
    if(c.g) tr.attr("data-g", c.g); else tr.removeAttr("data-g");   // Rasterbreite (x/24 der Reihe)
    tr.attr("data-w", (c.wa || !c.w) ? "auto" : c.w)
      .toggleClass("tl-hidden", isHid(tr.attr("data-dev")))
      .toggleClass("tl-big",    !!c.big)
      .toggleClass("tl-scale",  c.fit == "scale")
      .toggleClass("tl-hidecmds", c.cmds === undefined ? !cfg.s.cmds : !c.cmds);
    var hb = tr.find(".tl-thide"), hid = tr.hasClass("tl-hidden");
    if(hb.attr("data-on") !== String(hid))
      hb.attr({ "data-on":String(hid), "aria-pressed":hid,
                title: hid ? T("Ausgeblendet \u2013 wieder einblenden") : T("In diesem Raum ausblenden") })
        .toggleClass("active", hid).html(ic(hid ? "eyeoff" : "eye"));
    if(c.color) { tr[0].style.setProperty("--tl-accent", c.color); tr[0].style.setProperty("--tl-hl", c.color); }
    else        { tr[0].style.removeProperty("--tl-accent"); tr[0].style.removeProperty("--tl-hl"); }
  }

  // Zustand "an" erkennen \u2192 Kachel hervorheben (wird bei Longpoll aktualisiert)
  var ONRE = /^(on|an|ein|open|opened|offen|auf|active|aktiv|playing|play|present|anwesend|home|true)$/i;
  var TRANSRE = /^(set_\S+|dim\s?\d+\s?%?|\d+\s?%|(bri|brightness|pct|level)[\s:=]+\d+)(\s.*)?$/i;
  function isOn(td) {
    var t = $.trim(td.textContent || "");
    if(ONRE.test(t)) return true;
    if(/^(set_on|on-for-timer|on-till|on-till-overnight)\b/i.test(t)) return true;
    var dm = /^dim\s?(\d+)/i.exec(t);
    if(dm) return +dm[1] > 0;
    var ok = false;
    $(td).find("svg,img,a,div").each(function(){
      var cl = (this.getAttribute("class") || "")+" ";
      var ti = this.getAttribute("title") || this.getAttribute("alt") || "";
      if(/(^|[\s_])on\s/i.test(cl) || ONRE.test(ti)) { ok = true; return false; }
    });
    return ok;
  }
  // ---------------------------------------------------------------- Aktiv-Erkennung
  // Readings live mitlesen (FHEM longpoll ruft FW_widgets.*.updateLine fuer jede Aenderung)
  var RV = {};                                         // RV[dev][reading] = Wert
  var OPS = { ">":"gr\u00f6\u00dfer", ">=":"gr\u00f6\u00dfer/gleich", "<":"kleiner", "<=":"kleiner/gleich",
              "=":"gleich", "!=":"ungleich", "~":"enth\u00e4lt" };
  function rv(dev, r) { return (RV[dev] || {})[r]; }
  function setRv(dev, r, v) { (RV[dev] = RV[dev] || {})[r] = v; }
  // Readings, die FHEM/Widgets in der Kachel als informid fuehren (z.B. Trockner-power)
  function tileReadings(tr) {
    var dev = tr.attr("data-dev"), out = {};
    tr.find("[informid^='"+dev+"-']").each(function(){
      out[this.getAttribute("informid").substr(dev.length+1)] = 1;
    });
    return Object.keys(out).sort();
  }
  // Regel der Kachel: eigene Regel > automatisch "power > 1", wenn das Geraet power hat
  function ruleOf(tr) {
    var c = cfg.t[tr.attr("data-dev")] || {};
    if(c.act && c.act.r) return c.act;
    if(c.act && c.act.off) return null;
    if(tileReadings(tr).indexOf("power") >= 0 || rv(tr.attr("data-dev"), "power") !== undefined)
      return { r:"power", op:">", v:"1", auto:true };
    return null;
  }
  function testRule(val, op, ref) {
    if(val === undefined || val === null) return undefined;
    var a = parseFloat(val), b = parseFloat(ref), num = !isNaN(a) && !isNaN(b);
    var sa = String(val).toLowerCase(), sb = String(ref).toLowerCase();
    switch(op) {
      case ">":  return num && a >  b;
      case ">=": return num && a >= b;
      case "<":  return num && a <  b;
      case "<=": return num && a <= b;
      case "!=": return num ? a != b : sa != sb;
      case "~":  return sa.indexOf(sb) >= 0;
      default:   return num ? a == b : sa == sb;
    }
  }
  function activeOf(tr, td) {
    var rule = ruleOf(tr);
    if(rule) {
      var r = testRule(rv(tr.attr("data-dev"), rule.r), rule.op, rule.v);
      if(r !== undefined) return r;                    // Wert noch unbekannt -> Status-Text
    }
    return isOn(td);
  }
  // Startwerte der benoetigten Readings in einem Rutsch holen
  function loadRuleReadings() {
    var need = {};
    $("tr.tl-tile").each(function(){
      var rule = ruleOf($(this));
      var dev = $(this).attr("data-dev"), add = function(d, x){ (need[d] = need[d] || {})[x] = 1; };
      if(rule) add(dev, rule.r);
      rdList(dev).forEach(function(h){ add(h.d || dev, h.r); });
    });
    fwReadings(need, function(R){
      for(var d in R) for(var r in R[d] || {}) setRv(d, r, R[d][r]);
      $("tr.tl-tile").each(function(){ var u = $(this).data("tlUpd"); if(u) u(); drawRd($(this)); });
    });
  }
  // Weitere Werte auf der Kachel: cfg.t[dev].rd = [{ d:anderes Geraet (fehlt = das der Kachel), r:Reading, i:Icon, l:Beschriftung, u:Einheit, n:Nachkommastellen }]
  // Eigene Zelle zwischen Status und Schaltern. Startwerte: loadRuleReadings, danach live per updateLine.
  function rdList(dev) { var l = (cfg.t[dev] || {}).rd; return $.isArray(l) ? l.filter(function(h){ return h && h.r; }) : []; }
  var rdAny = null;                                      // zeigt ueberhaupt eine Kachel weitere Werte? null = neu pruefen (applyTile, save)
  function drawRd(tr) {
    var dev = tr.attr("data-dev"), L = rdList(dev), td = tr.children("td.tl-rdc");
    if(!L.length) { td.remove(); return; }
    if(!td.length) {
      td = $('<td class="tl-rdc"></td>');
      var st = tr.children("td.tl-state"), nx = tr.children("td.tl-br,td.tl-cmds,td.tl-tools").first();
      if(st.length) td.insertAfter(st.last()); else if(nx.length) td.insertBefore(nx); else td.appendTo(tr);
    }
    var len = 0, html = L.map(function(h){
      var v = rv(h.d || dev, h.r), y = v === undefined ? ["\u2013", ""] : hdrFmt(v, h);
      len += y[0].length;
      return '<span class="tl-rd'+(y[0].length > 16 ? " tl-rdlong" : "")+'" title="'+esc((h.d ? h.d+":" : "")+h.r)+(h.d && hdrGone[h.d] ? " \u2013 "+T("Ger\u00e4t nicht gefunden") : "")+'">'+hdrIcon(h.i)+
        (h.l ? '<em>'+esc(h.l)+'</em>' : '')+'<b>'+esc(y[0])+'</b>'+(y[1] ? '<small>'+esc(y[1])+'</small>' : '')+'</span>';
    }).join("");
    if(td[0]._tlHtml === html) return;                     // nur echte Aenderungen anfassen
    var old = td[0]._tlLen;
    td[0]._tlHtml = html; td[0]._tlLen = len; td.html(html);
    if(old !== undefined && old != len) txRelayout();      // Text kuerzer/laenger: gesammelt neu anordnen
  }
  if(typeof FW_widgets == "object")
    FW_widgets.tilesActive = { updateLine: function(d){
      if(!d || typeof d[0] != "string") return;
      var i = d[0].indexOf("-");
      if(i < 1) return;
      var dev = d[0].substr(0, i), r = d[0].substr(i+1);
      setRv(dev, r, d[1]);
      var tr = $("tr.tl-tile[data-dev='"+dev.replace(/'/g, "")+"']");
      if(tr.length && tr.data("tlUpd")) tr.data("tlUpd")();
      if(rdAny === null) rdAny = Object.keys(cfg.t).some(function(x){ return rdList(x).length > 0; });
      if(rdAny) $("tr.tl-tile").each(function(){           // auch Kacheln, die Werte dieses Geraets zeigen
        var own = this.getAttribute("data-dev");
        if(rdList(own).some(function(h){ return h.r == r && (h.d || own) == dev; })) drawRd($(this));
      });
    }};

  function watchState(tr) {
    var td = tr.children("td.tl-state")[0];
    if(!td) td = document.createElement("td");           // keine Statuszelle: nur Regeln
    // Zwischenzustaende beim Dimmen/Schalten (z.B. "set_brightness 120", "set_pct 40", "dim50%"):
    // Symbol und Hervorhebung bleiben stehen, bis der echte Status kommt -> Kachel springt nicht
    var lastIco = null, pendT = 0, busy = false, own = false, lastTx = null;
    var upd = function(){
      if(busy) return;
      if(own) { own = false; return; }                     // Echo der eigenen Aenderung
      // Zelle mit eigenem Widget (EventCollector, eCharts ...): ist ohnehin volle Breite, ihr Text (Beschriftungen,
      // Werte, Achsen) sagt nichts ueber den Status. Nicht klonen, nicht nach Textlaenge neu ordnen -
      // sonst loest jeder Ansichtswechsel im Diagramm 800 ms spaeter ein Layout aus (Seite springt).
      if(td.classList.contains("tl-full") && td.querySelector(".eventCollectorWidget,[_echarts_instance_]")) return;
      var c = cfg.t[tr.attr("data-dev")] || {};
      var hl = c.hl === undefined ? cfg.s.onhl !== false : !!c.hl;  // Hervorhebung erlaubt?
      var tx = td.querySelector("svg") ? $(td).clone().find("svg,img").remove().end().text() : td.textContent;   // klonen nur mit Symbol
      var tt = $.trim(tx.replace(/\u00a0/g, " "));
      var ico = !tt && $(td).find("svg,img").length > 0;
      // jeder Text, der ein Symbol ersetzt, wird kurz zurueckgehalten (FHEM schickt beim Dimmen oft
      // fuer Sekundenbruchteile Text wie "undefined" oder "35%") - Zwischenstatus laenger
      if(!ico && lastIco !== null) {
        var real = td.innerHTML;
        busy = true; td.innerHTML = lastIco; $(td).addClass("tl-pend"); busy = false; own = true;
        clearTimeout(pendT);
        pendT = setTimeout(function(){                     // bleibt es dabei: echten Text zeigen
          if(!$(td).hasClass("tl-pend")) return;
          busy = true; td.innerHTML = real; $(td).removeClass("tl-pend"); busy = false;
          lastIco = null; upd(); own = true;
        }, TRANSRE.test(tt) ? 6000 : 1500);
        return;
      }
      if($(td).hasClass("tl-pend")) { clearTimeout(pendT); $(td).removeClass("tl-pend"); }
      tr.toggleClass("tl-on", hl && activeOf(tr, td));
      // Status ist nur ein Symbol (z.B. Lampe) -> kann im Kompakt-Modus oben rechts sitzen
      $(td).toggleClass("tl-stico", ico);
      lastIco = ico ? td.innerHTML : null;
      // Text geaendert: neu anordnen (kuerzerer Text aendert die Kachelgroesse nicht -> der
      // ResizeObserver merkt das nicht, die Reihe bliebe sonst breit verteilt)
      var key = ico ? "\u0001" : tt;
      if(!tileRO) relayout();
      else if(key !== lastTx && (lastTx === null || key.length != lastTx.length)) txRelayout();
      lastTx = key;
    };
    tr.data("tlUpd", upd);
    upd();
    if(window.MutationObserver && td.parentNode)
      new MutationObserver(upd).observe(td, { subtree:true, childList:true, characterData:true,
                                              attributes:true, attributeFilter:["class","title"] });
  }

  // ---------------------------------------------------------------- Layout
  // Prinzip: jede Kachel hat eine Wunschbreite (Inhalt oder eingestellte Breite).
  // Die Kacheln werden in Reihen verteilt (optimale Umbrueche) und jede Reihe wird
  // auf die volle Breite gestreckt -> keine Luecken, gleiche Hoehe pro Reihe.
  // Kleine Gruppen teilen sich eine Reihe, grosse bekommen die volle Breite.
  var MWTXT = { "":"automatisch (halb/ganz)", half:"halbe Breite", full:"ganze Breite" };
  var FITTXT = { fit:"einpassen (Best Fit)", scroll:"seitlich scrollen", clip:"abschneiden",
                 scale:"mit Kachel skalieren (Gr\u00f6\u00dfe frei)" };
  // Tabelle quetscht Text in eine Spalte von wenigen Zeichen? (Zelle viel schmaler als ihr Wort)
  function squeezed(tb) {
    var bad = false;
    $(tb).find("td").each(function(){
      if(bad || !this.textContent || this.clientWidth > 60) return;
      if(this.scrollHeight > 4*Math.max(18, parseFloat(getComputedStyle(this).lineHeight) || 18) &&
         $.trim(this.textContent).length > 12) bad = true;
    });
    return bad;
  }
  // "mit Kachel skalieren": Inhalt (Widget, Tabelle ...) wird auf die Kachelbreite gezoomt, kleiner
  // UND groesser. Die Kachel selbst ist in der Groesse frei, der Inhalt bremst sie nicht mehr.
  // EventCollector bei "mit Kachel skalieren": Schrift bleibt, nur die Diagrammhoehe folgt der Kachel
  function ecFill(t) {
    if(!t.getAttribute("data-h")) return;
    $(t).find(".eventCollectorWidget").each(function(){
      var ch = this.querySelectorAll("[_echarts_instance_]");
      if(ch.length != 1) return;                          // noch nicht geladen bzw. mehrere Gauges
      var cs = getComputedStyle(t), bottom = 0;
      $(t).children("td").not(".tl-tools").children(":visible").not("style,script").each(function(){
        bottom = Math.max(bottom, this.getBoundingClientRect().bottom);
      });
      var free = t.getBoundingClientRect().bottom - parseFloat(cs.paddingBottom) - parseFloat(cs.borderBottomWidth) - bottom;
      var h = Math.max(60, Math.floor(ch[0].offsetHeight + free));
      if(Math.abs(h - ch[0].offsetHeight) > 1) ch[0].style.height = h + "px";   // das Modul zeichnet selbst neu
    });
  }
  // EventCollector in einer Kachel mit fester Hoehe: das Modul vergroessert Schrift und Diagramm mit der Breite und wird
  // damit zu hoch. Die Kachel bleibt fest, dafuer werden Kopf (CSS zoom, nur Text) und Diagramm (Hoehe, bleibt scharf)
  // im gleichen Verhaeltnis kleiner. Klasse + Variablen an der Kachel, Regeln im CSS - das Modul merkt davon nichts.
  var ECMIN = 0.35;
  function ecChart(t) {
    var ch = t.querySelectorAll(".eventCollectorWidget [_echarts_instance_]");
    return ch.length == 1 && ch[0].offsetParent ? ch[0] : null;
  }
  function ecParts(ch) {                                   // natuerliche Hoehe von Kopf + Diagramm (ohne tl-ecfit messen)
    return $(ch.parentNode).children().get().reduce(function(a, e){ return a + e.getBoundingClientRect().height; }, 0);
  }
  function ecFit(t) {
    var ch = t.getAttribute("data-h") && !t.classList.contains("tl-scale") ? ecChart(t) : null, had = t.classList.contains("tl-ecfit");
    if(!ch && !had) return;
    var h0 = had ? t.style.getPropertyValue("--tl-ech") : "", st = t.style, mh = st.minHeight;
    t.classList.remove("tl-ecfit");
    if(ch) {
      st.minHeight = "0px";
      var over = scrollH(t) - t.clientHeight, nat = ecParts(ch);
      st.minHeight = mh;
      if(over > 1 && nat > 20) {
        var z = Math.max(ECMIN, (nat - over - 1)/nat);
        st.setProperty("--tl-ecz", z.toFixed(4)); st.setProperty("--tl-ech", Math.floor(ch.offsetHeight*z)+"px");
        t.classList.add("tl-ecfit");
      }
    }
    if((t.classList.contains("tl-ecfit") ? st.getPropertyValue("--tl-ech") : "") !== h0) {
      var inst = ch && window.echarts && window.echarts.getInstanceByDom && window.echarts.getInstanceByDom(ch);
      if(inst) try { inst.resize(); } catch(e) {}
    }
  }
  function scaleTile(t) {
    ecFill(t);
    // nur grosse Inhalte (Widget, Tabelle, Chart ...) skalieren - normale Schalter bleiben normal
    var cells = $(t).children("td").not(".tl-head,.tl-tools,.tl-br").filter(function(){
      if(this._tlSc) return true;                       // einmal als gross erkannt: bleibt (kein Pendeln)
      var big = $(this).hasClass("tl-full") || $(this).find("canvas,iframe,table,[class*='controlminidash'],[class*='energyflow'],.SVGplot").length > 0;
      if(!big) $(this).find("svg,img").each(function(){
        if($(this).closest(".tl-rng,a").length) return;
        var r = this.getBoundingClientRect();
        if(r.width > 120 || r.height > 80) { big = true; return false; }
      });
      if(big) this._tlSc = true;
      return big;
    }).get();
    $(t).children("td").removeClass("tl-sccell");
    $(cells).addClass("tl-sccell");
    cells.forEach(function(td){
      var kids = $(td).children().not("style,script").get();
      if(!kids.length || !td.clientWidth) return;
      setZ(td, 0);
      // natuerliche Breite des Inhalts messen (Zelle kurz auf Inhaltsbreite)
      var o = td.style.cssText;
      td.style.setProperty("width", "max-content", "important");
      td.style.setProperty("flex", "none", "important");
      td.style.setProperty("max-width", "none", "important");
      var nat = td.scrollWidth, cs = getComputedStyle(td);
      nat -= (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
      td.style.cssText = o;
      cs = getComputedStyle(td);
      var have = td.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
      if(nat < 8 || have < 8) return;
      var z = Math.max(0.2, Math.min(4, have / nat));
      setZ(td, z);
      // feste Hoehe: passt es in der Hoehe nicht, weiter verkleinern
      if(t.getAttribute("data-h") && scrollH(t) > t.clientHeight + 1) {
        var over = scrollH(t) - t.clientHeight, ch = td.offsetHeight;
        if(ch > over) {
          var z2 = Math.max(0.2, z * (ch - over) / ch);
          setZ(td, z2);
        }
      }
    });
  }
  // Zoom gehoert der Zelle (CSS-Variable), nicht den Kind-Elementen: tauscht FHEM den Inhalt aus
  // (z.B. SolarForecast schickt bei jedem Event die ganze Grafik), ist der neue Inhalt sofort
  // eingepasst - kein kurzes Aufblitzen in Originalgroesse bis zum naechsten Layout
  function setZ(td, z) {
    if(z && td.querySelector(".eventCollectorWidget")) z = 0;   // nie zoomen: ECharts wird unscharf, Klicks treffen nicht
    if(z && Math.abs(z - 1) > 0.001) {
      var v = (+z).toFixed(4);
      if(td.style.getPropertyValue("--tl-z") != v) td.style.setProperty("--tl-z", v);
      td.classList.add("tl-zm");
    } else if(td.classList.contains("tl-zm") || td.style.getPropertyValue("--tl-z")) {
      td.classList.remove("tl-zm"); td.style.removeProperty("--tl-z");
    }
  }
  function fitTile(t) {
    var c = cfg.t[t.getAttribute("data-dev")] || {}, mode = c.fit || cfg.s.fit;
    if(c.fit == "scale") { t.classList.remove("tl-wrapall"); return scaleTile(t); }
    // Schalter-Zeile nicht zoomen (sie bricht um), nur grosse Inhalte einpassen
    $(t).children("td").not(".tl-head,.tl-tools").filter(function(){
      return !$(this).hasClass("tl-cmds") || $(this).hasClass("tl-full");
    }).each(function(){
      var td = this, kids = $(td).children().not("style,script,[_echarts_instance_]").get();
      kids.forEach(function(k){ if(k.style.zoom) k.style.zoom = ""; });   // Altbestand
      setZ(td, 0);
      td.classList.toggle("tl-scroll", mode == "scroll");
      // eingebettete Tabellen (Modul-HTML wie MPD, Kalender ...): passen sie nicht, duerfen ihre
      // Zellen umbrechen statt winzig gezoomt oder Buchstabe fuer Buchstabe gequetscht zu werden
      var tbls = $(td).find("table").not(".tl-grid,.readingsGroup").filter(function(){ return !$(this).closest(".tl-tblgrid,.tl-tbcells").length; });
      // Merker an der Kachel (nicht an der Tabelle): ersetzt FHEM den Inhalt, gilt er sofort fuer die
      // neue Tabelle - kein kurzes Aufblitzen der breiten Original-Tabelle
      t.classList.remove("tl-wrapall");
      if(mode == "clip" || !td.clientWidth) return;
      var need = td.scrollWidth, have = td.clientWidth;
      // nur Tabellen mit Text (Fernbedienungen/Symbolraster bleiben Raster und werden eingepasst)
      var txtT = tbls.filter(function(){
        return $(this).find("td").toArray().some(function(c){ return $.trim($(c).clone().children("table").remove().end().text()).length > 15; });
      });
      tbls = txtT;
      // ausdruecklich "einpassen" an der Kachel gewaehlt: Tabelle bleibt wie sie ist und wird gezoomt
      if(c.fit == "fit") tbls = $();
      if(tbls.length && (need > have + 1 || tbls.toArray().some(squeezed))) {
        t.classList.add("tl-wrapall");
        need = td.scrollWidth;
      }
      if(mode != "fit") return;
      if(need > have + 1) {
        setZ(td, Math.max(0.2, have / need));
      }
    });
  }

  // Breite, die der Inhalt einer Kachel braucht. base = Breite, bis zu der Text/Schalter
  // umbrechen duerfen. Zeile 1: Icon + Titel + Status, Zeile 2: Schalter nebeneinander.
  // Mess-Cache: min-/max-Breite jeder Zelle haengt nur vom Inhalt ab (nicht von der Kachelbreite).
  // Ein MutationObserver verwirft den Eintrag, sobald sich in der Kachel etwas aendert
  // (Status, Widget ...); Benutzeraktionen (resetNeeds) leeren alles.
  var mCache = (typeof WeakMap == "function") ? new WeakMap() : null, needMO = null;
  function needWatch() {
    if(needMO || !mCache || typeof MutationObserver != "function") return;
    var box = $(".tl-groups")[0]; if(!box) return;
    needMO = new MutationObserver(function(recs){
      for(var i = 0; i < recs.length; i++) {
        var n = recs[i].target;
        // eigene Mess-/Layout-Schreibzugriffe auf Kachel und Zellen ignorieren
        if(recs[i].type == "attributes" && (n.tagName == "TR" || n.tagName == "TD" || n.tagName == "TBODY" ||
           (n.classList && (n.classList.contains("tl-edit") || n.classList.contains("tl-rng"))))) continue;
        var el = n.nodeType == 1 ? n : n.parentNode, tr = el && el.closest ? el.closest("tr.tl-tile") : null;
        if(tr && mCache) { mCache["delete"](tr); lyDirty++; }
        if(tr && recs[i].type != "attributes") holdH(tr);
      }
    });
    needMO.observe(box, { childList:true, subtree:true, characterData:true,
                          attributes:true, attributeFilter:["class","style","src","width","height"] });
  }
  function needClear() { lyDirty++; if(mCache) mCache = new WeakMap(); }
  // Gegen Zappeln: aendert FHEM den Inhalt einer Kachel, darf sie sofort wachsen, aber erst nach
  // einer Weile wieder schrumpfen (kurze Zwischenstaende wie Stream-URL, Bild laedt noch ...).
  function holdH(tr) {
    if(!tr._tlH || tr.getAttribute("data-h")) return;
    var h = tr._tlH;
    if(!tr._tlHold || h > tr._tlHoldH) {
      tr._tlHoldH = Math.max(h, tr._tlHoldH || 0);
      tr.style.setProperty("--tl-holdh", tr._tlHoldH+"px");
      tr.classList.add("tl-hold");
    }
    tr.classList.remove("tl-shrink");
    clearTimeout(tr._tlHold);
    tr._tlHold = setTimeout(function(){
      // sanft auf die natuerliche Hoehe zuruecklaufen: Ziel messen, dann dorthin animieren
      keepScroll();
      tr.classList.remove("tl-hold");
      var nat = tr.offsetHeight, from = tr._tlHoldH;
      tr.classList.add("tl-hold");
      tr._tlHold = null; tr._tlHoldH = 0;
      if(nat >= from - 1) { tr.classList.remove("tl-hold"); return; }
      requestAnimationFrame(function(){
        if(tr._tlHold) return;                          // inzwischen neuer Inhalt: weiter halten
        tr.classList.add("tl-shrink");
        tr.style.setProperty("--tl-holdh", nat+"px");
        setTimeout(function(){
          if(tr._tlHold) return;
          tr.classList.remove("tl-hold", "tl-shrink");
        }, 520);
      });
    }, 2500);
  }
  function dropHold(tr) {                                 // Benutzer hat die Groesse geaendert: sofort zeigen
    clearTimeout(tr._tlHold); tr._tlHold = null; tr._tlHoldH = 0; tr._tlH = 0;
    tr.classList.remove("tl-hold", "tl-shrink");
  }
  function mSig(t) {
    var c = t.classList;
    return [c.contains("tl-big"), c.contains("tl-hidecmds"), c.contains("tl-tblgrid"),
            $("body").hasClass("tl-mwrap-all"), $("body").hasClass("tl-mwrap-popup")].join("");
  }
  function mCells(t) {
    var hide = t.classList.contains("tl-hidecmds");
    return $(t).children("td").not(".tl-tools,.tl-br").filter(function(){
      if(hide && this.classList.contains("tl-cmds")) return false;
      return getComputedStyle(this).display != "none";
    }).get();
  }
  // mehrere Kacheln auf einmal messen: alle Zellen schreiben, einmal lesen (min), schreiben, lesen (max)
  // -> 2 Layout-Durchlaeufe fuer die ganze Seite statt 2 pro Zelle
  function measureAll(ts) {
    var todo = [];
    ts.forEach(function(t){
      var ce = mCache && mCache.get(t), sg = mSig(t);
      if(ce && ce.sg == sg) return;
      $(t).children("td").children().each(function(){ if(this.style.zoom) this.style.zoom = ""; });
      todo.push({ t:t, sg:sg, tds:mCells(t), zm:$(t).children("td.tl-zm").removeClass("tl-zm").get() });
    });
    if(!todo.length) return;
    var all = [];
    todo.forEach(function(o){ o.tds.forEach(function(td){ all.push(td); }); });
    var olds = all.map(function(td){ return td.style.cssText; });
    var eb = $(todo.map(function(o){ return o.t; })).find(".tl-edit").css("display", "none");
    // neutral messen: Status-unter-Name (tl-stack) und Popup-oben (tl-poptop) sind Folgen der
    // Breite - mitgemessen wuerden sie sich selbst festhalten (Kachel bleibt breiter/umgebrochen)
    var neu = todo.map(function(o){
      var c = o.t.classList, r = [c.contains("tl-stack"), c.contains("tl-poptop"), c.contains("tl-sqz"), c.contains("tl-rgn")];
      c.remove("tl-stack"); c.remove("tl-poptop"); c.remove("tl-sqz"); c.remove("tl-rgn"); return r;
    });
    var setM = function(mode){
      all.forEach(function(td){
        var st = td.style;
        st.setProperty("flex", "none", "important");
        st.setProperty("width", mode, "important");
        st.setProperty("max-width", "none", "important");
        if(td.classList.contains("tl-head")) st.setProperty("padding-right", "0", "important");
      });
    };
    // Inhalte mit Mobile-/Desktop-Variante (id...-mobile / ...-desktop): gebraucht wird nur die kleine
    // Variante - die grosse wird bei Platz einfach eingeblendet (variantByWidth). Sonst haelt die breite
    // Desktop-Variante die Kachel gross und sie springt beim Loslassen wieder auf Desktopbreite.
    var vp = [];
    all.forEach(function(td){
      $(td).find("[id$='-mobile']").each(function(){
        var d = document.getElementById(this.id.slice(0, -7)+"-desktop");
        if(d && d.parentNode === this.parentNode) vp.push({ m:this, d:d, mc:this.style.cssText, dc:d.style.cssText });
      });
    });
    vp.forEach(function(v){ v.m.style.setProperty("display", "block", "important"); v.d.style.setProperty("display", "none", "important"); });
    setM("min-content"); var mns = all.map(function(td){ return td.offsetWidth; });
    setM("max-content"); var mxs = all.map(function(td){ return td.offsetWidth; });
    vp.forEach(function(v){ v.m.style.cssText = v.mc; v.d.style.cssText = v.dc; });
    all.forEach(function(td, i){ td.style.cssText = olds[i]; });
    todo.forEach(function(o, i){ o.t.classList.toggle("tl-stack", neu[i][0]); o.t.classList.toggle("tl-poptop", neu[i][1]); o.t.classList.toggle("tl-sqz", neu[i][2]); o.t.classList.toggle("tl-rgn", neu[i][3]); });
    eb.css("display", "");
    todo.forEach(function(o){ o.zm.forEach(function(td){ td.classList.add("tl-zm"); }); });   // Zoom wieder an
    var k = 0;
    todo.forEach(function(o){
      var cs = getComputedStyle(o.t);
      var pad = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) +
                parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth);
      var e = { sg:o.sg, pad:pad, tds:o.tds, mn:[], mx:[] };
      o.tds.forEach(function(){ e.mn.push(mns[k]); e.mx.push(mxs[k]); k++; });
      if(o.t.classList.contains("tl-tblgrid")) { e.grid = gridNeed(o.t); e.grid1 = gridNeed(o.t, 1); }
      if(mCache) mCache.set(o.t, e); else o.t._tlM = e;
    });
  }
  function measured(t) {
    var e = mCache ? mCache.get(t) : t._tlM;
    if(!e || e.sg != mSig(t)) { measureAll([t]); e = mCache ? mCache.get(t) : t._tlM; }
    return e;
  }

  // Breite, die der Inhalt einer Kachel braucht. base = Breite, bis zu der Text/Schalter
  // umbrechen duerfen. Zeile 1: Icon + Titel + Status, Zeile 2: Schalter nebeneinander.
  function needPx(t, base, out) {
    var m = measured(t), pad = m.pad, min1 = base === 1;   // base 1 = kleinste moegliche Breite
    base = Math.max(60, (base || 200) - pad);
    var line1 = 0, other = 0, rich = 0, head = 0, state = 0, cMin = 0, cSum = 0, nc = 0;
    var tds = m.tds, mns = m.mn, mxs = m.mx;
    $(tds).each(function(i){
      var td = $(this), mn = mns[i], mx = mxs[i];
      if(!mx) return;
      if(td.hasClass("tl-full")) {                                              // Chart, Karte ...
        // Raster: seine Breite haengt an der aktuellen Spaltenzahl -> zaehlt unten (m.grid)
        if(!(m.grid && td.find("table > tbody").length)) rich = Math.max(rich, mx);
      }
      else if(td.hasClass("tl-head"))  { line1 += mx; head = mx; }
      else if(td.hasClass("tl-state") && !$(t).hasClass("tl-big")) { line1 += mx + 10; state = mx; }
      else if(td.hasClass("tl-cmds")) {
        // grosses Widget (z.B. controlminidash, Thermostat-Ring): eigene Zeile, zentriert
        var wide = td.hasClass("tl-cmdwide");
        if(wide) other = Math.max(other, mx);
        else { cMin = Math.max(cMin, mn); cSum += mx; nc++; }   // nebeneinander
      }
      else other = Math.max(other, Math.min(mx, Math.max(mn, base)));     // darf umbrechen
    });
    if(nc) other = Math.max(other, Math.min(cSum + 8*(nc-1), Math.max(cMin, base)));
    if(m.grid) rich = Math.max(rich, min1 ? m.grid1 : m.grid);   // Raster: Wunsch bis 4 Spalten, mindestens eine
    line1 = Math.min(line1, base*1.6);            // langer Status bricht um statt Kachel zu sprengen
    if(out) $.extend(out, { pad:pad+1, head:head, state:state, other:other, rich:rich });
    return Math.max(line1, other, rich) + pad + 1;
  }

  // Handy: Fensterbreite, auf Touch-Geraeten hoechstens die Bildschirmbreite. Breiter Inhalt kann
  // die gemeldete Fensterbreite kurz vergroessern (Browser zoomt heraus) - das darf das Layout
  // nicht zwischen Handy und Desktop umschalten lassen.
  function isMobile() {
    var w = window.innerWidth;
    if(isTouch && window.screen && screen.width) w = Math.min(w, screen.width);
    return w <= MOBILE_MAX;
  }
  function mobileWidth(t) { return t.getAttribute("data-mw") || cfg.s.mw || ""; }

  // Optimale Reihen-Umbrueche (wie Blocksatz): moeglichst wenig Strecken in allen Reihen.
  // fx[i] = feste Breite (vom Benutzer eingestellt) -> wird nie gestreckt.
  function breakLines(bs, W, gap, fx) {
    var n = bs.length, best = [0], prev = [];
    for(var j = 1; j <= n; j++) {
      best[j] = Infinity;
      var sum = 0, flex = 0;
      for(var i = j-1; i >= 0; i--) {
        sum += bs[i] + (i < j-1 ? gap : 0);
        if(!(fx && fx[i])) flex += bs[i];
        if(sum > W + 0.5 && i < j-1) break;
        var k = j-i, slack = Math.max(0, W - sum), cost;
        if(flex > 0) { var s = slack/flex; cost = s*s*k; }     // Streckung der Auto-Kacheln
        else cost = 4*(slack/W)*(slack/W);                     // nur feste: Luecke bleibt
        cost += best[i] + 0.02;
        if(cost < best[j]) { best[j] = cost; prev[j] = i; }
      }
    }
    var lines = [];
    for(var e = n; e > 0; e = prev[e]) lines.unshift([prev[e], e]);
    return lines;
  }
  // Elemente in Reihen auf volle Breite W setzen: feste exakt, Auto-Elemente fuellen auf
  // Umbruch-Gedaechtnis gegen Kipppunkte: liegt eine Reihe genau an der Grenze, wuerde jede
  // Kleinigkeit (Status-Update, Wert im Slider) Kacheln zwischen zwei Reihen hin- und herschieben.
  // Live-Updates behalten deshalb die zuletzt bewusst berechnete Aufteilung, solange sie mit
  // wenigen Pixeln Stauchung noch passt. Neu verteilt wird bei Benutzeraktionen/Breitenwechsel.
  var lineAnchor = {};
  function lineKey(els, W) {
    return Math.round(W)+"@"+els.map(function(e, i){
      return e.getAttribute("data-dev") || e.getAttribute("data-grp") ||
             $(e).find("tr.tl-tile").first().attr("data-dev") || ("#"+i);
    }).join("|");
  }
  // Untergrenze beim Stauchen: nie schmaler als der Inhalt (mins), sonst hoechstens bis SQ.
  // Der Rest von wenigen px ist die Rundung des Rasters (gMinOf rundet um 0.15 Teile ab) und liegt im Innenabstand.
  function loOf(bs, mins, i) { return Math.min(bs[i], Math.max(bs[i]*SQ, (mins && mins[i]) || 0)); }
  function loFit(bs, mins, a, b, W, gap) {
    var need = 0;
    for(var i = a; i < b; i++) need += loOf(bs, mins, i) + (i > a ? gap : 0);
    return need <= W + Math.min(4, 0.15*(W + gap)/GRID) + 0.5;
  }
  function linesFit(ls, bs, W, gap, mins) {
    var tol = Math.max(16, W*0.03);
    return ls.every(function(l){
      if(l[1]-l[0] < 2) return true;
      var sum = 0; for(var i = l[0]; i < l[1]; i++) sum += bs[i] + (i > l[0] ? gap : 0);
      return sum <= W + tol && loFit(bs, mins, l[0], l[1], W, gap);
    });
  }
  // Feste Reihen: hat der Benutzer eine Kachel breiter gezogen oder in eine Reihe geschoben,
  // bleiben die Reihen so, wie er sie gebaut hat. Die anderen Kacheln der Reihe werden dafuer
  // schmaler (bis SQ ihres Bedarfs, nie unter ihren Inhalt) - erst wenn selbst das nicht reicht, wird die Reihe geteilt.
  var SQ = 0.55;
  function rsMap() { return cfg.rs[room] || {}; }
  function uidOf(el) {
    return el.getAttribute("data-dev") || $(el).find("tr.tl-tile").first().attr("data-dev") || "";
  }
  // Rasterbreite einer Einheit: Kachel -> cfg.t[dev].g, Stapel (Spalte) -> cfg.t[erste Kachel].cg
  function unitG(u) {
    if($(u).hasClass("tl-tcol")) return +((cfg.t[uidOf(u)] || {}).cg) || 0;
    return +((cfg.t[u.getAttribute("data-dev")] || {}).g) || 0;
  }
  function setUnitG(u, g) {
    var d = uidOf(u); if(!d) return;
    var c = $.extend({}, cfg.t[d]);
    if($(u).hasClass("tl-tcol")) c.cg = g; else { c.g = g; delete c.w; delete c.wa; }
    cfg.t[d] = c;
    if(!$(u).hasClass("tl-tcol")) applyTile($(u));
  }
  // kleinste Rasterbreite, bei der der Inhalt (umgebrochen) noch passt; "skalieren" darf frei
  function gMinOf(u, tb) {
    var W = ($(".tl-groups")[0] || tb).clientWidth;
    var gap = +cfg.s.gap, step = (Math.max(50, W) + gap)/GRID, need = 0;
    ($(u).is("tr.tl-tile") ? $(u) : $(u).find("tr.tl-tile")).each(function(){
      if((cfg.t[this.getAttribute("data-dev")] || {}).fit == "scale") return;
      try { need = Math.max(need, needPx(this, 1)); } catch(x) {}
    });
    return Math.max(MING, Math.min(GRID, Math.ceil((need + gap)/step - 0.15)));
  }
  // beginnt diese Kachel (bzw. ihr Stapel) eine Reihe? Nach dem Umbruch an der Oberkante gemessen
  function rowStartOf(tr) {
    var u = unitOf(tr)[0] || tr, p = $(u).prevAll(":visible").not(".tl-hidden").first()[0];
    if(!p) return true;
    return Math.abs(p.getBoundingClientRect().top - u.getBoundingClientRect().top) > 2;
  }
  function gridUnit(u) { return $(u).is("tr.tl-tile, .tl-tcol"); }
  function rowsOfEls(els, bs, W, gap, fx, mins) {
    var m = rsMap();
    if(!els.length || !m[uidOf(els[0])]) return null;
    var ls = [], st = 0;
    for(var i = 1; i <= els.length; i++)
      if(i == els.length || m[uidOf(els[i])]) { ls.push([st, i]); st = i; }
    var out = [];
    ls.forEach(function(l){
      if(loFit(bs, mins, l[0], l[1], W, gap)) out.push(l);
      else breakLines(bs.slice(l[0], l[1]), W, gap, fx ? fx.slice(l[0], l[1]) : null)
             .forEach(function(x){ out.push([x[0]+l[0], x[1]+l[0]]); });
    });
    return out;
  }
  // aktuelle Reihen einer Gruppe (so wie sie gerade auf dem Schirm stehen) als feste Reihen merken
  function snapRows(tb) {
    if(!tb || isMobile()) return null;
    var m = cfg.rs[room] = cfg.rs[room] || {}, top = null, rows = {}, ri = -1;
    $(tb).children(":visible").not(".tl-hidden").each(function(){
      var u = uidOf(this); if(!u) return;
      var t = Math.round(this.getBoundingClientRect().top);
      if(top === null || Math.abs(t - top) > 2) { ri++; top = t; m[u] = 1; } else delete m[u];
      rows[u] = ri;
    });
    return rows;
  }
  // Reihen mit Rasterbreiten nach dem Verschieben wieder auf genau 24 Teile bringen:
  // Neue Kachel bekommt einen fairen Anteil, die anderen geben anteilig ab (bzw. fuellen auf)
  function normRows(tb) {
    if(!tb) return;
    var m = rsMap(), rows = [], cur = null;
    $(tb).children(":visible").not(".tl-hidden").each(function(){
      var u = uidOf(this);
      if(!cur || m[u]) { cur = []; rows.push(cur); }
      cur.push(this);
    });
    rows.forEach(function(row){
      if(row.some(function(u){ return !gridUnit(u); })) return;
      var gOf = unitG;
      var known = row.filter(gOf), unk = row.filter(function(u){ return !gOf(u); });
      if(!known.length) return;                               // Reihe ohne Raster: automatisch
      var share = Math.max(MING, Math.round(GRID/row.length));
      var rest = Math.max(known.length*MING, GRID - share*unk.length);
      var ksum = known.reduce(function(a, u){ return a + gOf(u); }, 0);
      var mn = row.map(function(u){ return gMinOf(u, tb); });
      if(mn.reduce(function(a, b){ return a+b; }, 0) > GRID) mn = row.map(function(){ return MING; });  // passt nie: wie bisher
      var sc = dash ? rest/ksum : 1;                           // Gruppen: Kacheln behalten ihre Breite (Gruppe waechst mit)
      var gs = row.map(function(u, i){ return Math.max(mn[i], gOf(u) ? Math.round(gOf(u)*sc) : share); });
      var tot = gs.reduce(function(a, b){ return a+b; }, 0), k;
      // zu viel: bei der Kachel mit dem meisten Spielraum ueber ihrem Inhalts-Minimum abziehen
      var room_ = function(){ var b = -1, bv = 0; gs.forEach(function(g, i){ if(g - mn[i] > bv) { bv = g - mn[i]; b = i; } }); return b; };
      while(tot > GRID) { k = room_(); if(k < 0) break; gs[k]--; tot--; }
      while(dash && tot < GRID) { k = gs.indexOf(Math.max.apply(null, gs)); gs[k]++; tot++; }
      row.forEach(function(u, i){ setUnitG(u, gs[i]); });
    });
  }
  // Status-Text hat sich in der Laenge geaendert: gesammelt hoechstens alle 800 ms neu ordnen
  // (laufende Messwerte wie Leistung/Temperatur sollen nicht jede Sekunde alles neu rechnen)
  var txT = null;
  function txRelayout() {
    if(txT) return;
    txT = setTimeout(function(){ txT = null; relayout(); }, 800);
  }
  // mins[i] = Breite, die der Inhalt mindestens braucht (0 = frei, z.B. "mit Kachel skalieren")
  function justify(els, bs, W, gap, fx, useRows, gs, gref, mins) {
    if(gs) {                                   // Rasterbreite: exakt x/24 der tatsaechlichen Reihe
      bs = bs.slice();
      gs.forEach(function(g, i){ if(g) { bs[i] = Math.max(0, g/GRID*((gref || W)+gap) - gap, Math.min(W, (mins && mins[i]) || 0)); els[i]._tlB = bs[i]; } });
    }
    var key = lineKey(els, W), an = lineAnchor[key], ls = useRows ? rowsOfEls(els, bs, W, gap, fx, mins) : null;
    if(ls) {}
    else if(an && an.n == els.length && linesFit(an.ls, bs, W, gap, mins)) ls = an.ls;
    else { ls = breakLines(bs, W, gap, fx); if(!an || an.n != els.length) lineAnchor[key] = { n:els.length, ls:ls }; }
    ls.forEach(function(l){
      var k = l[1]-l[0], sum = 0, flex = 0, i;
      for(i = l[0]; i < l[1]; i++) { sum += bs[i]; if(!(fx && fx[i])) flex += bs[i]; }
      var avail = W - gap*(k-1), extra = avail - sum;
      // zu eng: zuerst geben die Auto-Kacheln nach, danach auch die festen - jede nur bis zu ihrer Untergrenze
      var ra = 0, rf = 0, qa = 0, qf = 0;
      if(extra < 0) {
        for(i = l[0]; i < l[1]; i++) { if(fx && fx[i]) rf += bs[i] - loOf(bs, mins, i); else ra += bs[i] - loOf(bs, mins, i); }
        qa = ra ? Math.min(1, -extra/ra) : 0;
        qf = rf ? Math.min(1, Math.max(0, -extra - ra)/rf) : 0;
      }
      var left = extra < 0 ? Math.max(0, -extra - ra - rf) : 0;   // Rest (Rundung bzw. einzelne, zu breite Kachel)
      for(i = l[0]; i < l[1]; i++) {
        var f = fx && fx[i], w;
        if(extra < 0) {
          w = bs[i] - (bs[i] - loOf(bs, mins, i))*(f ? qf : qa);
          if(left) w *= avail/(avail + left);
        }
        else if(f)     w = bs[i];
        else           w = bs[i] + (flex ? extra*bs[i]/flex : 0);
        w = Math.max(0, Math.min(W, w) - (gs && gs[i] ? 0.15 : 0.6));   // etwas Luft gegen Rundung
        els[i].style.flex = (f ? "0 0 " : "1 1 ")+w.toFixed(2)+"px";
        els[i]._tlW = w;
      }
    });
  }

  // Gruppen, die "unter die vorige gestapelt" sind, in eine Spalte (div.tl-col) packen
  var colSig = null;
  function buildCols(box, editing) {
    var st = cfg.st[room] || {};
    var vis = function(g){ return !$(g).hasClass("tl-gpoff") && (editing || !$(g).is(".tl-empty,.tl-ghid")); };
    var sig = $(box).find(".tl-grp").map(function(){
      var k = this.getAttribute("data-grp");
      return k+(st[k] ? "^" : "")+(vis(this) ? "" : "-");
    }).get().join("|");
    if(sig === colSig) return;
    colSig = sig;
    $(box).children(".tl-col").each(function(){ $(this).before($(this).children(".tl-grp")).remove(); });
    var prev = null;
    $(box).children(".tl-grp").each(function(){
      if(!vis(this)) return;
      if(st[this.getAttribute("data-grp")] && prev) {
        if(!$(prev).hasClass("tl-col")) prev = $('<div class="tl-col"></div>').insertBefore(prev).append(prev)[0];
        $(prev).append(this);
        this.style.flex = "";
      } else prev = this;
    });
  }

  // Widgets mit Handy-/Desktop-Variante (z.B. minichart): Variante nach KACHELbreite waehlen,
  // nicht nach Bildschirm. Inline-!important schlaegt das !important des Widgets.
  // Der Kachelrahmen ist die Vorgabe: Variante nach Kachelbreite, unabhaengig vom Fenster. Zusaetzlich zum
  // Layout-Durchlauf beobachtet jede Kachel mit solchem Paar ihre Breite selbst (Ziehen, Fensterwechsel,
  // vom Widget neu aufgebauter Inhalt) - sonst bliebe die vom Widget per Fensterbreite gewaehlte Variante.
  var vbwRO = window.ResizeObserver ? new ResizeObserver(function(es){
    es.forEach(function(e){
      var t = e.target, w = Math.round(t.clientWidth);
      if(t._tlVW === w || t.classList.contains("tl-resizing")) return;
      t._tlVW = w; variantByWidth(t, true);
    });
  }) : null;
  function variantByWidth(t, noObs) {
    if(!noObs && vbwRO && !t._tlVO && $(t).find("[id$='-mobile']").length) { t._tlVO = 1; vbwRO.observe(t); }
    $(t).find("[id$='-mobile']").each(function(){
      var id = this.id.slice(0, -7), mob = this;
      var desk = document.getElementById(id+"-desktop");
      if(!desk || desk.parentNode !== mob.parentNode) return;
      var td = $(mob).closest("td")[0];
      if(!td || !td.offsetParent) return;
      var w = $(t).width();                                   // Inhaltsbreite der Kachel
      // Umschaltpunkt = Mitte zwischen den beiden Varianten (Breite je aus dem Element selbst): knapp ueber
      // der Mobile-Breite waere die Desktop-Variante winzig eingepasst, deshalb erst, wenn sie gut lesbar ist
      var mw = parseFloat(mob.style.width) || mob.offsetWidth || 365;
      var dw = parseFloat(desk.style.width) || mw*2;
      var useDesk = w >= (mw + dw)/2;
      mob.style.setProperty("display", useDesk ? "none" : "block", "important");
      desk.style.setProperty("display", useDesk ? "block" : "none", "important");
      desk.style.zoom = "";                                   // breite Variante einpassen
      if(useDesk && desk.offsetWidth > w) desk.style.zoom = (w / desk.offsetWidth).toFixed(3);
    });
  }

  // eCharts in Kacheln: Hintergrund durchsichtig (Kachelfarbe), Schrift in Design-Farben,
  // Breite = Kachelbreite. Auch nach jedem setOption des Moduls (Longpoll) erneut.
  function chartColors() {
    var cs = getComputedStyle(document.documentElement);
    var v = function(n){ return cs.getPropertyValue(n).trim(); };
    return { fg:v("--tl-fg"), mu:v("--tl-muted"), bd:v("--tl-border") };
  }
  function chartStyle(inst) {
    if(inst._tlBusy) return;
    inst._tlBusy = true;
    try {
      var o = inst.getOption() || {}, c = chartColors();
      var ax = function(a){ return (a || []).map(function(){
        return { axisLabel:{ color:c.mu }, nameTextStyle:{ color:c.mu }, axisLine:{ lineStyle:{ color:c.bd } } }; }); };
      inst.setOption({
        backgroundColor: "transparent", textStyle: { color:c.fg },
        legend: (o.legend || []).map(function(){ return { textStyle:{ color:c.fg }, pageTextStyle:{ color:c.fg } }; }),
        title:  (o.title  || []).map(function(){ return { textStyle:{ color:c.fg } }; }),
        xAxis: ax(o.xAxis), yAxis: ax(o.yAxis)
      });
    } catch(e) {}
    inst._tlBusy = false;
  }
  function themeCharts(t) {
    var E = window.echarts;
    if(!E || !E.getInstanceByDom || cfg.s.charts === false) return;
    $(t).find("[_echarts_instance_]").each(function(){
      var el = this, inst = E.getInstanceByDom(el);
      if(!inst) return;
      if(!inst._tlWrap) {                                    // spaetere setOption-Aufrufe des Moduls
        var orig = inst.setOption;
        inst.setOption = function(){
          var r = orig.apply(this, arguments);
          if(!inst._tlBusy && cfg.s.charts !== false) chartStyle(inst);
          return r;
        };
        inst._tlWrap = true;
      }
      // nur neu einfaerben, wenn sich das Design geaendert hat (sonst zeichnet jede Neuanordnung alle Charts neu)
      var sig = document.documentElement.getAttribute("data-tl-theme")+"|"+cfg.s.pal+"|"+cfg.s.accent+"|"+
                getComputedStyle(document.documentElement).getPropertyValue("--tl-surface");
      if(inst._tlSig !== sig) { inst._tlSig = sig; chartStyle(inst); }
      // auf Kachelbreite statt fester Pixel (Modul setzt z.B. 420px / 1150px)
      if(el.style.width != "100%") { el.style.width = "100%"; el.style.marginLeft = "0px"; }
      el.style.zoom = "";
      if(!el._tlRz) {                                         // nach dem Layout neu zeichnen
        el._tlRz = requestAnimationFrame(function(){
          el._tlRz = 0;
          if(Math.abs((el._tlW || 0) - el.clientWidth) > 2) { el._tlW = el.clientWidth; try { inst.resize(); } catch(e) {} }
        });
      }
    });
  }

  // Schalter-Zellen einordnen: grosse Widgets (min. Breite > 180px) bekommen eine eigene Zeile
  var lyId = 0;
  function classifyCmds(t) { if(t._tlCl !== lyId) classifyAll([t]); }
  function classifyAll(ts) {
    // immer im neutralen Zustand messen (Inline-!important ueberstimmt tl-cmdwide und Mindestbreiten),
    // sonst veraendert die Einstufung selbst das Messergebnis und es pendelt hin und her.
    // Alle Kacheln auf einmal: schreiben, einmal lesen, zuruecksetzen.
    var tds = [];
    ts.forEach(function(t){
      t._tlCl = lyId;
      var ce = mCache && mCache.get(t);
      if(ce && ce.sg == mSig(t)) return;                 // Inhalt unveraendert -> Einstufung bleibt
      $(t).children("td.tl-cmds").not(".tl-full").each(function(){
        if(getComputedStyle(this).display != "none") tds.push(this);
      });
    });
    if(!tds.length) return;
    var olds = tds.map(function(td){ return td.style.cssText; });
    tds.forEach(function(td){
      var st = td.style;
      st.setProperty("flex", "none", "important");
      st.setProperty("min-width", "0", "important");
      st.setProperty("width", "min-content", "important");
    });
    var mns = tds.map(function(td){ return td.offsetWidth; });
    tds.forEach(function(td, i){
      td.style.cssText = olds[i];
      var w = mns[i] > 180;
      if(td.classList.contains("tl-cmdwide") != w) td.classList.toggle("tl-cmdwide", w);   // nur echte Aenderungen
    });
  }


  // Tabellen-Raster (z.B. DOIF uiTable): alle Felder gleich breit = breitestes Feld.
  // Auf schmalen Kacheln hoechstens halbe Breite (2 Spalten), Namen werden dann getrennt.
  // Zeilen, in denen JEDE Zelle ein Widget ist (z.B. DOIF uiTable mit zwei Thermostaten je Zeile):
  // dann sind die Zellen selbst die Felder des Rasters, nicht die Zeilen
  var WSEL = ".fhemWidget,[class*='_widget'],svg,canvas,img";
  function gridItems(tb) {
    var rows = $(tb).children("tr"), cells = rows.length > 0;
    rows.each(function(){
      var tds = $(this).children("td");
      if(tds.length < 2 || tds.filter(function(){ return $(this).find(WSEL).length > 0; }).length < tds.length) cells = false;
    });
    $(tb).toggleClass("tl-tbcells", cells);
    return cells ? rows.children("td") : rows;
  }
  function gridRowMax(tb) {
    var mx = 0;
    gridItems(tb).each(function(){
      var st = this.style, old = st.cssText;
      st.setProperty("width", "max-content", "important");
      st.setProperty("max-width", "none", "important");
      mx = Math.max(mx, this.offsetWidth);
      st.cssText = old;
    });
    return mx;
  }
  // Wunschbreite eines Tabellen-Rasters: bis zu 4 gleich breite Spalten nebeneinander
  function gridNeed(t, max) {
    var need = 0, wasN = t.classList.contains("tl-tbnarrow");
    if(wasN) t.classList.remove("tl-tbnarrow");         // Normalzustand messen (siehe gridCells)
    $(t).find("td:not(.tl-head) table > tbody").each(function(){
      var n = gridItems(this).length, cols = Math.min(n, max || 4);
      if(n) need = Math.max(need, cols*gridRowMax(this) + (cols-1)*8);
    });
    if(wasN) t.classList.add("tl-tbnarrow");
    return need;
  }
  function gridCells(t) {
    if(!t.classList.contains("tl-rg")) t._tlRg = null;
    if(!$(t).hasClass("tl-tblgrid")) return;
    var all = $(t).find("td:not(.tl-head) table > tbody"), single = all.length == 1 && !t.classList.contains("tl-scale");
    all.each(function(){
      var tb = this, rows = $(tb).children("tr").get();
      if(!rows.length) return;
      $(tb).closest("table").attr("lang", LANG);          // fuer Silbentrennung
      // immer im Normalzustand messen: die schmale Schrift (tl-tbnarrow) wuerde sonst die
      // Messung veraendern und bei jedem Werte-Update zwischen schmal/normal pendeln lassen
      var wasN = $(t).hasClass("tl-tbnarrow");
      if(wasN) t.classList.remove("tl-tbnarrow");
      var mx = gridRowMax(tb);
      var w = tb.clientWidth || $(t).width(), half = Math.floor((w - 8) / 2);
      var narrow = mx > half && w < 700 && !$(tb).hasClass("tl-tbcells");   // Widgets nicht umbrechen
      t.classList.toggle("tl-tbnarrow", narrow);
      var cell = narrow ? Math.max(110, half) : Math.ceil(mx);
      if(tb.style.getPropertyValue("--tl-cell") != cell+"px") tb.style.setProperty("--tl-cell", cell+"px");
      // spaltenweise und gleichmaessig verteilen: 9 Felder werden 5 + 4 statt 7 + 2, bei fester Hoehe entsprechend mehr Zeilen
      var ni = gridItems(tb).filter(function(){ return this.style.display != "none"; }).length, cls = $(tb).hasClass("tl-tbcells");
      var colsAt = function(px){ return mx > Math.floor((px - 8)/2) && px < 700 && !cls ? 2 : Math.max(1, Math.floor((px + 8)/(Math.min(mx, px) + 8))); };
      var m = { n:ni, cols:colsAt, gy:8, rows:1, tb:tb, pad:t.offsetWidth - w }, setR = function(o){
        m.rows = o.r;
        if(tb.style.getPropertyValue("--tl-cols") != String(o.c)) tb.style.setProperty("--tl-cols", o.c);
        if(tb.style.getPropertyValue("--tl-rows") != "repeat("+o.r+", 1fr)") tb.style.setProperty("--tl-rows", "repeat("+o.r+", 1fr)");
      };
      if(ni) {
        var mc = Math.max(1, Math.floor((w + 8)/(Math.min(cell, w) + 8)));
        setR(tblSpread(ni, mc));
        if(single) { var fit = fitRows(t, m); if(fit > m.rows) setR(tblSpread(ni, mc, fit)); t._tlRg = m; }
      }
      // Widget-Zellen schmaler als das Widget (Handy): Widget passend verkleinern statt abschneiden
      if($(tb).hasClass("tl-tbcells")) $(tb).children("tr").children("td").each(function(){
        var td = this, kids = $(td).children().get();
        kids.forEach(function(k){ k.style.zoom = ""; });
        var avail = td.clientWidth - 16, need = 0;
        kids.forEach(function(k){ need = Math.max(need, k.scrollWidth || k.offsetWidth); });
        if(need > avail && avail > 50) {
          var z = (avail / need).toFixed(3);
          kids.forEach(function(k){ k.style.zoom = z; });
        }
      });
    });
  }

  // Tabellen in Kacheln (DOIF-Raster, readingsGroup): n Felder spaltenweise verteilen. t._tlRg merkt sich die Masse:
  // cols(px) = so viele Spalten passen in px Breite, gy = Zeilenabstand, rows = Zeilen jetzt, pad = Kachel minus Tabelle.
  // Hoehe auto: so viele Spalten wie moeglich. Hoehe fest: so wenige, dass die Zeilen die Hoehe ausfuellen.
  function tblSpread(n, mc, fit) {                            // mc = hoechstens so viele Spalten, fit = so viele Zeilen haben Platz
    var R = Math.max(Math.ceil(n/Math.max(1, mc)), Math.min(n, fit || 0)), c = Math.ceil(n/R);
    return { c:c, r:Math.ceil(n/c) };
  }
  function rowH(m) { return (m.tb.getBoundingClientRect().height - (m.rows - 1)*m.gy)/m.rows; }
  // Zeilen, die in die feste Hoehe der Kachel passen (m = Masse mit der aktuellen Anordnung); 0 = Hoehe auto
  function fitRows(t, m) {
    var h = +t.getAttribute("data-h") || 0;
    if(!h) return 0;
    var rh = rowH(m), top = rawContentH(t) - m.tb.getBoundingClientRect().height;
    return rh > 0 ? Math.floor((h - 2 - top + m.gy + 4)/(rh + m.gy)) : 0;
  }

  // readingsGroup: Zeilen wie in einer Zeitung auf so viele Spalten verteilen, wie in die Kachel passen.
  // Nur CSS (Klasse tl-rgn an der Kachel, Masse als Variablen an der Zelle) - die Tabelle bleibt unangetastet, FHEM kann
  // weiter sortieren, einklappen und Werte tauschen. Tabellen mit Kopf-/Fusszeile oder verbundenen Zellen bleiben eine Tabelle.
  function rgCols(t) {
    var td = $(t).children("td.tl-rgcell")[0];
    if(!td) return;
    t.classList.remove("tl-rgn");
    if(!t.classList.contains("tl-tblgrid")) t._tlRg = null;
    var tbl = $(td).children("table.readingsGroup")[0], c = cfg.t[t.getAttribute("data-dev")] || {};
    if(!tbl || c.tbl || t.classList.contains("tl-scale") || !tbl.offsetParent || tbl.tHead || tbl.tFoot || tbl.tBodies.length != 1) return;
    var rows = $(tbl.tBodies[0]).children("tr").filter(function(){ return this.style.display != "none"; }).get(), GAP = 28;
    var ok = rows.length > 1 && !rows.some(function(x){ return $(x).children("td,th").get().some(function(z){ return z.colSpan > 1 && z.colSpan < 99 || z.rowSpan > 1; }); });
    if(!ok) return;
    setZ(td, 0);
    var have = td.clientWidth, w = [];
    t.classList.add("tl-rgm");                             // jede Spalte so breit wie ihr laengster Eintrag, ohne Umbruch
    rows.forEach(function(x){
      $(x).children("td,th").each(function(i){ if(this.colSpan < 2) w[i] = Math.max(w[i] || 0, Math.ceil(this.getBoundingClientRect().width)); });
    });
    t.classList.remove("tl-rgm");
    for(var i = 0, sum = 0; i < w.length; i++) { w[i] = w[i] || 0; sum += w[i]; }
    if(!sum) return;
    var cols = function(px){ return Math.max(1, Math.min(rows.length, Math.floor((px + GAP)/(sum + GAP)))); }, n = cols(have);
    var m = t._tlRg = { n:rows.length, cols:cols, gy:0, rows:rows.length, tb:tbl.tBodies[0], pad:t.offsetWidth - have };
    if(n < 2) return;
    var st = td.style, set = function(o){
      m.rows = o.r;
      st.setProperty("--tl-rgn", o.c); st.setProperty("--tl-rgr", o.r);
      t.classList.toggle("tl-rgn", o.c > 1);
    };
    st.setProperty("--tl-rgg", GAP+"px");
    st.setProperty("--tl-rgc", w.map(function(x, k){ return k ? x+"px" : "minmax("+x+"px, 1fr)"; }).join(" "));
    set(tblSpread(rows.length, n));
    var fit = fitRows(t, m);
    if(fit > m.rows) set(tblSpread(rows.length, n, fit));
  }

  // Passt der Status nicht neben den Titel -> als Untertitel unter den Titel
  // Handy: Kachel nur halb breit (neben einer zweiten) -> Status immer in Zeile 2, nie rechts daneben
  function stackStates(ts) {
    ts = ts.filter(function(t){ return $(t).hasClass("tl-tile"); });
    ts.forEach(function(t){ t.classList.remove("tl-stack"); });
    var box = $(".tl-groups")[0], W = box ? box.clientWidth : 0, mob = isMobile();
    var st = ts.map(function(t){
      var h = $(t).children("td.tl-head")[0], s = $(t).children("td.tl-state")[0];
      if(!h || !s || $(s).hasClass("tl-full") || $(t).hasClass("tl-big")) return false;
      if(mob && W && t.offsetWidth < W - 4) return true;          // halbe Breite: Status umbrechen
      if(!s.offsetHeight) return false;
      return s.offsetTop > h.offsetTop + h.offsetHeight/2;
    });
    ts.forEach(function(t, i){ if(st[i]) t.classList.add("tl-stack"); });
  }

  // Schutz gegen Aufschaukeln: zu viele tatsaechliche Neuberechnungen in kurzer Zeit
  // -> kurz pausieren, danach einmal sicher neu berechnen (nie veraltet stehen bleiben)
  var lyTimes = [], lyFrozen = 0, lyTimer;
  // gemerkte Breiten vergessen (nach Benutzeraktion: Fensterbreite, Editor, Bearbeiten, Design)
  function resetNeeds() { needClear(); lineAnchor = {}; $("tr.tl-tile").each(function(){ this._tlNeed = 0; this._tlMob = 0; }); }

  // Inhalt zeigen, sobald die erste Anordnung steht (zwei Frames warten: Widgets passen sich an)
  // Freigabe erst, wenn sich die Anordnung beruhigt hat (nachgeladene Widgets loesen weitere
  // Anordnungen aus): 150 ms ohne neue Anordnung -> zeigen
  var revealed = false, revT = null;
  function revealSoon() {
    if(revealed) return;
    clearTimeout(revT);
    revT = setTimeout(function(){
      revealed = true;
      if(window.tlReveal) window.tlReveal();
    }, document.documentElement.classList.contains("tl-vthold") ? 50 : 150);   // weicher Wechsel: altes Bild steht noch, kuerzer warten
  }

  // Messen (min-/max-content) und Hoehe-Halten aendern die Seite fuer einen Augenblick. Der Browser
  // verschiebt dabei die Scrollposition (ganz unten: Seite kurz kuerzer -> nach oben gezogen).
  // Ist die Seite danach gleich hoch wie vorher, war die Verschiebung nur ein Zwischenstand -> zuruecksetzen.
  function keepScroll() {
    var de = document.documentElement, y0 = window.scrollY, h0 = de.scrollHeight;
    Promise.resolve().then(function(){                    // nach dem Layout-Code, vor dem Zeichnen
      if(Math.abs(window.scrollY - y0) > 1 && Math.abs(de.scrollHeight - h0) <= 1) {
        var y1 = window.scrollY;
        window.scrollTo(window.scrollX, y0);
        if(DBG.on()) DBG.add("scrollfix", { from: Math.round(y1), to: Math.round(y0) });
      }
    });
  }

  // Waehrend des Ladens sind Widgets (Diagramme ...) oft kurz breiter und hoeher als am Ende. Solange gelten die
  // eingestellten Masse; vergroessert wird nur, was beim letzten Besuch dauerhaft groesser war (FITC, je Browser):
  // FITC["d|Geraet"] = [Mindestbreite, war hoeher als eingestellt]. Am Ende der Ladezeit wird einmal echt gemessen.
  var LOADMS = 2500, load0 = 0, FITC = null;
  function fitKey(t) { return prof+"|"+t.getAttribute("data-dev"); }
  function fitC(t) {
    if(!FITC) try { FITC = JSON.parse(localStorage.getItem("tl_fit")) || {}; } catch(e) { FITC = {}; }
    // noch nie gemessen: am breiten Bildschirm stimmen die eingestellten Masse; schmal (Handy quer) gilt gleich der Inhalt
    return FITC[fitKey(t)] || (window.innerWidth < 1000 ? [1e5, 1] : [0, 0]);
  }
  function loadLeft() { return load0 ? Math.max(0, load0 + LOADMS - Date.now()) : 0; }
  // Breite von Hand eingestellt = fest: Werte, die sich live aendern, bewegen sie nicht. Neu geprueft wird die
  // Mindestbreite nur bei anderer Seitenbreite (Drehen, Fenster) oder wenn der Benutzer selbst etwas aendert.
  function minW(t, W) {
    if(loadLeft()) return Math.min(needPx(t, 1), fitC(t)[0]);
    var fix = t.getAttribute("data-g") || t.getAttribute("data-w") != "auto";
    if(fix && !lyForce && t._tlMinAt === W) return t._tlMinW;
    t._tlMinAt = W;
    return t._tlMinW = needPx(t, 1);
  }
  function loadStart() {
    load0 = Date.now();
    setTimeout(function(){ if(!$("body").hasClass("tl-dragging")) relayout(true, true); }, LOADMS + 20);
    setTimeout(function(){
      var ch = false;
      $("tr.tl-tile").each(function(){
        if(!this.offsetParent || this.classList.contains("tl-scale")) return;
        var o = fitC(this), n;
        try { n = [Math.round(needPx(this, 1)), this._tlGrew ? 1 : 0]; } catch(e) { return; }
        if(o[0] != n[0] || o[1] != n[1]) { FITC[fitKey(this)] = n; ch = true; }
      });
      if(ch) try { localStorage.setItem("tl_fit", JSON.stringify(FITC)); } catch(e) {}
    }, LOADMS + 1000);
  }
  // Inhalt wird nie abgeschnitten: manuelle Hoehe kann nicht unter den Inhalt. Ausnahme:
  // "mit Kachel skalieren" (tl-scale) - dort darf die Kachel kleiner werden, der Inhalt skaliert.
  // late: sofort vergroessern (sonst waehrend des Ladens erst an dessen Ende, siehe loadLeft)
  function growTile(t, late) {
    if(!$(t).hasClass("tl-tile") || $(t).hasClass("tl-scale")) return;
    ecFit(t);
    var need = scrollH(t);
    if(need <= t.clientHeight + 2) return;
    if(late !== true && !t._tlGrew && loadLeft() && !fitC(t)[1]) { growSoon(t); return; }
    t.style.minHeight = need + "px"; t._tlGrew = true;
    if(need > (t._tlHoldH || 0)) { t._tlHoldH = need; t.style.setProperty("--tl-holdh", need + "px"); }
  }
  function growSoon(t) {
    if(t._tlGrowT) return;
    t._tlGrowT = setTimeout(function(){
      t._tlGrowT = 0;
      if(t.isConnected && t.offsetParent && !t.classList.contains("tl-resizing")) growTile(t, true);
    }, fitC(t)[1] ? 350 : Math.max(350, loadLeft()));
  }
  // Inhalt hat seine Groesse geaendert. War die Kachel seinetwegen vergroessert, neu messen: wird er wieder kleiner,
  // geht sie sofort auf ihre eingestellte Hoehe zurueck (frueher erst beim naechsten Anordnen, z.B. "Bearbeiten")
  function regrow(t) {
    ecFit(t);
    if(t._tlGrew && !t.classList.contains("tl-scale")) {
      var old = t.style.minHeight;
      keepScroll();
      t.style.minHeight = t.getAttribute("data-h") ? "0px" : "";
      var need = scrollH(t);
      if(need > t.clientHeight + 2) {
        if(need > parseFloat(old) + 2) { t.style.minHeight = old; growSoon(t); }   // noch hoeher: nur, wenn es dabei bleibt
        else t.style.minHeight = need + "px";
      }
      else { t._tlGrew = false; t._tlHoldH = 0; }
      return;
    }
    growSoon(t);
  }
  // Waechst der Inhalt erst nach dem Layout (Chart zeichnet neu, Icon laedt, Schalter brechen nach dem Drehen um),
  // merkt das eine Kachel mit fester Hoehe an ihrer eigenen Groesse nicht -> die Zellen beobachten
  var cellRO = window.ResizeObserver ? new ResizeObserver(function(es){
    var ts = [];
    es.forEach(function(e){
      var t = e.target.parentNode;
      if(t && ts.indexOf(t) < 0 && t.offsetParent && !t.classList.contains("tl-resizing")) ts.push(t);
    });
    ts.forEach(regrow);
  }) : null;

  function relayout(force, keep) {
    needWatch();
    if(force && !keep) resetNeeds();
    if(layoutQueued) return;
    if(!force && Date.now() < lyFrozen) {
      if(!lyTimer) lyTimer = setTimeout(function(){ lyTimer = null; relayout(true, true); }, lyFrozen - Date.now() + 20);
      return;
    }
    layoutQueued = true;
    (window.requestAnimationFrame || setTimeout)(function(){
      var now = Date.now();
      keepScroll();
      if(DBG.on()) {                                       // Debug: Dauer des Layoutlaufs
        var dt0 = performance.now();
        Promise.resolve().then(function(){ DBG.add("lay", { f:!!force, ms:Math.round(performance.now() - dt0) }); DBG.watchTiles(); });
      }
      lyTimes = lyTimes.filter(function(t){ return now - t < 2000; });
      lyTimes.push(now);
      if(lyTimes.length > 25) { lyFrozen = now + 1500; lyTimes = []; }
      layoutQueued = false;
      var box = $(".tl-groups")[0];
      if(!box || !box.clientWidth) return;
      var min = +cfg.s.min, gap = +cfg.s.gap, W = box.clientWidth;
      var lay = curLayout(), editing = $("body").hasClass("tl-editing"), mob = isMobile();
      gpUpdate();
      if(lay == "pages") lay = gpKey == "*" ? "groups" : "stack";
      // Nichts geaendert (Breite, Modus, Anzahl der Kacheln, Inhalte, Einstellungen) -> kein neues Layout.
      // Ein erzwungenes relayout(true) laeuft immer.
      var nT = box.getElementsByClassName("tl-tile").length, nH = box.getElementsByClassName("tl-hidden").length;
      var sig = [lyDirty, W, editing, mob, lay, nT, nH, cfg.s.min, cfg.s.gap].join("|");
      if(!force && sig === lySig) { try { performance.mark("tl:skip"); } catch(e) {} return; }
      lySig = sig; lyT0 = performance.now(); lyForce = !!force;
      // Handy kompakt (Einstellung "Schalter auf dem Handy"): nur Name, Status und Popup-Menue
      $("body").toggleClass("tl-mwrap-all",   mob && cfg.s.mwrap == "all")
               .toggleClass("tl-mwrap-popup", mob && cfg.s.mwrap == "popup");
      var half = (W - gap)/2, pageW = W;               // Bezug fuer die Rasterbreite g: die Seite
      // alle sichtbaren Kacheln vorab gesammelt einordnen und messen (wenige Layout-Durchlaeufe)
      lyId++;
      var allT = $(".tl-groups tr.tl-tile").filter(function(){ return this.offsetParent !== null; }).get();
      classifyAll(allT);
      measureAll(allT);
      $(".slider_widget, .colorpicker_bri").each(function(){       // FHEM-Slider ohne Ersatz
        if(!this._tlRng && this.activateFn) try { this.activateFn(); } catch(e) {}
      });

      // 1. Wunschbreite jeder Kachel
      // ng = ohne Rasterbreite (g): Inhaltsbreite. Die Gruppe richtet sich danach, nicht nach g -
      // g bezieht sich auf die Breite der Gruppe selbst, nicht der Seite (sonst sprengt eine
      // breit gezogene Kachel die Gruppe auf Seitenbreite und schiebt die Nachbargruppe nach unten)
      var basis = function(t, ng){
        t._tlLo = 0;                                   // Untergrenze der Breite = Inhalt (siehe justify)
        if($(t).hasClass("tl-plot")) return W;
        if(mob) {
          var mw = mobileWidth(t);
          if(mw == "full") return W;
          if(t.classList.contains("tl-scale")) return mw == "half" || !mw ? half : W;
          t._tlLo = Math.min(W, minW(t, W));
          if(mw == "half") return t._tlLo > half + 2 ? W : half;   // passt der Inhalt nicht in die halbe Breite: ganze
          // halb, wenn nichts Grosses drin ist und Titel/Status/Schalter halbwegs passen
          // einmal "ganz" bleibt "ganz", bis der Benutzer etwas aendert (kein Hin-und-Her)
          if(t._tlMob === W) return W;
          var o = {};
          needPx(t, half, o);
          var fits = !o.rich && o.other + o.pad <= half + 1 && o.head + o.pad <= half*1.2;
          // nur Widgets/Name halten "ganz" fest - ein langer Status zaehlt live (Zwischenstatus)
          t._tlMob = fits ? half : W;
          return (fits && o.state + o.pad <= half*1.2) ? half : W;
        }
        var aw = t.getAttribute("data-w"), b, ag = ng ? 0 : (+t.getAttribute("data-g") || 0);
        if(ag) b = ag/GRID*(W+gap) - gap;              // Raster: Anteil der Reihe (genau in justify)
        else if(aw == "auto" && t.classList.contains("tl-scale")) b = min;   // Inhalt skaliert mit
        else if(aw == "auto" && t.classList.contains("tl-plotsrc")) b = Math.min(W, 820);   // Plot: Originalbreite
        else if(aw == "auto") {
          // Inhaltsbreite darf nur wachsen (Widgets, die sich selbst an die Breite anpassen,
          // wuerden sonst zwischen schmal und breit pendeln) - Reset bei Benutzeraktion
          // Nur Widgets/Inhalt merken - der Status-Text zaehlt live (ein kurzer Zwischenstatus wie
          // "set_brightness 120" darf die Kachel nicht dauerhaft verbreitern und die Reihe umwerfen)
          var no = {}, n = needPx(t, min, no);
          var sticky = Math.max(no.head || 0, no.other || 0, no.rich || 0) + (no.pad || 0);
          t._tlNeed = Math.max(t._tlNeed || 0, sticky);
          b = Math.max(min, n, t._tlNeed);
        }
        else { var w = +aw || 1; b = w >= MAXW ? W : w*min + (w-1)*gap; }   // Maximum = ganze Reihe
        if(!mob && !t.classList.contains("tl-scale") && !$(t).hasClass("tl-plot")) { try { t._tlLo = Math.min(W, minW(t, W)); b = Math.max(b, t._tlLo); } catch(e) {} }
        if(ng) return Math.min(W, b);
        t._tlB = Math.min(W, b);                     // Grundbreite vor dem Auffuellen (fuer Resize)
        return t._tlB;
      };
      var tilesOf = function(el){
        return $(el).find("tr.tl-tile, tr.tl-plot").filter(function(){
          return editing || !$(this).hasClass("tl-hidden");
        }).get();
      };
      // feste Hoehe = exakt (Handy: Mindesthoehe, damit nichts abgeschnitten wird)
      var tileH = function(t){
        var ch = +t.getAttribute("data-h") || 0;
        // Hoehe manuell = data-h gesetzt (unabhaengig von der Breite): exakt wie eingestellt,
        // darf kleiner als die Nachbarn sein. Hoehe auto = keine data-h: streckt sich bis zur Reihenkante.
        if(ch) {
          t.style.minHeight = "0px";                   // CSS-Mindesthoehe (--tl-rowh) aufheben: Untergrenze ist nur der Inhalt (finish)
          t.style.height    = ch+"px";
          t.style.alignSelf = "flex-start";
        } else {
          t.style.minHeight = "";
          t.style.height    = "";
          t.style.alignSelf = mob ? "" : "flex-start"; // auto = eigene Inhaltshoehe, nicht an die hoechste Nachbarkachel angleichen
        }
      };
      // feste Breite = vom Benutzer eingestellt (nicht auf dem Handy, dort halb/ganz)
      var fixed = function(t){
        return !mob && $(t).hasClass("tl-tile") && (t.getAttribute("data-w") != "auto" || !!t.getAttribute("data-g"));
      };

      // Einheiten in einem Container: Kacheln, Plots oder Kachel-Spalten (gestapelte Kacheln)
      var unitsOf = function(tbs){
        var us = [];
        $(tbs).each(function(){
          buildTileCols(this, editing);
          $(this).children("tr.tl-tile, tr.tl-plot, .tl-tcol").each(function(){
            if($(this).hasClass("tl-tcol")) {
              var ms = $(this).find("tr.tl-tile").filter(function(){
                return editing || !$(this).hasClass("tl-hidden"); }).get();
              if(!ms.length) return;
              ms.forEach(tileH);
              ms.forEach(classifyCmds);
              var cb = 0, cfx = true, clo = 0;
              $(this).children().each(function(){           // Ebene: Kachel oder Reihe
                var rt = $(this).hasClass("tl-trow") ? $(this).children("tr.tl-tile").get() : [this];
                var rb = 0, rl = 0, tw = $(this).hasClass("tl-trow");
                rt.forEach(function(t, i){
                  var b0 = basis(t), f0 = fixed(t);
                  if(!f0) cfx = false;
                  t.style.flex = (f0 ? (tw ? "0 1 " : "0 0 ") : "1 1 ")+Math.max(0, b0 - 0.6).toFixed(1)+"px";
                  t.style.minWidth = tw && t._tlLo ? Math.max(0, t._tlLo - 0.6).toFixed(1)+"px" : "";
                  rb += b0 + (i ? gap : 0); rl += t._tlLo + (i ? gap : 0);
                });
                if(tw) this.style.flexWrap = rl > W ? "wrap" : "";   // passt nie nebeneinander: umbrechen
                clo = Math.max(clo, Math.min(W, rl));
                if($(this).hasClass("tl-trow") || !$(this).is("tr")) { cb = Math.max(cb, rb); }
                else { this.style.flex = ""; cb = Math.max(cb, rb); }
              });
              var cgv = mob ? 0 : unitG(this);
              if(cgv) cb = Math.max(clo, cgv/GRID*(W+gap) - gap);
              us.push({ el:this, ts:ms, b:Math.min(W, cb), lo:mob ? 0 : clo, fx:cfx || !!cgv, g:cgv });
            } else if(editing || !$(this).hasClass("tl-hidden")) {
              tileH(this);
              if($(this).hasClass("tl-tile")) classifyCmds(this);
              us.push({ el:this, hid:$(this).hasClass("tl-hidden"), ts:[this], b:basis(this), lo:this._tlLo, fx:fixed(this),
                        g: mob ? 0 : (+this.getAttribute("data-g") || 0) });
            }
          });
        });
        return us;
      };
      // Beim Bearbeiten stehen ausgeblendete Kacheln in eigenen Reihen am Ende (CSS order) und zaehlen bei den anderen
      // nicht mit - so sieht die Seite beim Bearbeiten genauso aus wie nach "Fertig"
      var place = function(all, w, rows){
        var hid = all.filter(function(u){ return u.hid; });
        if(hid.length) { place1(all.filter(function(u){ return !u.hid; }), w, rows); place1(hid, w, false); }
        else place1(all, w, rows);
      };
      var place1 = function(us, w, rows){
        if(!us.length) return;
        justify(us.map(function(u){ return u.el; }), us.map(function(u){ return u.b; }), w, gap,
                us.map(function(u){ return u.fx; }), rows && !mob, us.map(function(u){ return u.g || 0; }), pageW,
                us.map(function(u){ return Math.min(w, u.lo || 0); }));
      };
      var finish = function(us){
        var ts = [].concat.apply([], us.map(function(u){ return u.ts; }));
        // gestauchte Kacheln (feste Reihen): Auswahllisten u.ae. duerfen schmaler werden
        ts.forEach(function(t){ t.classList.toggle("tl-sqz", !mob && !!t._tlB && t._tlW != null && t._tlW < t._tlB - 4); });
        stackStates(ts);
        ts.forEach(gridCells);
        ts.forEach(rgCols);
        ts.forEach(variantByWidth);
        ts.forEach(themeCharts);
        ts.forEach(function(t){ if($(t).hasClass("tl-tile")) fitTile(t); });
        // Popup-Menue in die Kopfzeile (neben Name und Status), wenn die Kachel breit genug ist
        var compact = mob && (cfg.s.mwrap == "all" || cfg.s.mwrap == "popup");
        ts.forEach(function(t){
          var pt = false;
          // Popup-Zelle am Inhalt erkennen (die Klasse setzt das Widget erst spaeter)
          $(t).children("td.tl-cmds").filter(function(){ return $(this).find(".fhem-popup-btn,.popup_widget").length > 0; })
              .addClass("fhem-popup-td");
          if($(t).hasClass("tl-tile") && $(t).children("td.fhem-popup-td").length) {
            var o = {}; needPx(t, 0, o);                       // passt Name (+ Status) + Knopf in Zeile 1?
            var avail = t.clientWidth - o.pad;
            if(!$(t).hasClass("tl-big") && o.head + o.state + 54 <= avail) {
              pt = true; t.classList.remove("tl-stack");      // Name, Status und Knopf in einer Zeile
            } else pt = $(t).is(".tl-stack,.tl-big") && o.head + 44 <= avail;
          }
          t.classList.toggle("tl-poptop", pt);
        });
        // allgemein: Inhalt darf nie abgeschnitten werden (z.B. Schalter, die in eine zweite Zeile
        // umbrechen). Passt er nicht in die aktuelle Hoehe, wird der gemessene Bedarf als Mindesthoehe
        // gesetzt. --tl-holdh mitziehen, sonst drueckt die gehaltene Hoehe (!important) die Kachel klein.
        ts.forEach(function(t){ growTile(t); });
        if(cellRO) ts.forEach(function(t){ $(t).children("td").not(".tl-tools,.tl-br").each(function(){
          if(!this._tlCRO) { this._tlCRO = 1; cellRO.observe(this); } }); });
        // aktuelle Hoehe jeder Kachel mitschreiben (fuer holdH), ohne Layout zu erzwingen
        if(hRO) ts.forEach(function(t){ if(!t._tlHRO) { t._tlHRO = 1; hRO.observe(t); } });
        lyEnd = Date.now();
        try { performance.measure("tl:layout"+(lyForce ? "!" : ""), { start:lyT0, end:performance.now() }); } catch(e) {}
        revealSoon();
      };

      if(lay == "flat") {                               // ohne Gruppen: ein durchgehender Fluss
        var fu = unitsOf($(box).find(".tl-grp" + (editing ? "" : ":not(.tl-ghid)") + " table.tl-grid > tbody").get());
        place(fu, W);
        finish(fu);
        return;
      }

      // 2. Gruppen: natuerliche Breite = alle Einheiten in einer Reihe
      buildCols(box, editing);
      var ginfo = function(g){
        var us = $(g).hasClass("tl-collapsed") && !$("body").hasClass("tl-gpages") ? [] : unitsOf($(g).find("table.tl-grid > tbody").get());
        // g (Raster, 24 Teile) bezieht sich auf die Seitenbreite: Kachelbreite = g/24 der Seite, egal in
        // welcher Gruppe. Die Gruppe ist damit genau so breit wie ihre breiteste Reihe - sie waechst und
        // schrumpft mit den Kacheln (Hoehe ebenso), und zwei Gruppen nebeneinander bleiben stabil.
        var vs = us.filter(function(u){ return !u.hid; });
        if(!vs.length) vs = us;
        var nat = vs.length ? vs.reduce(function(a, u){ return a+u.b; }, 0) + gap*(vs.length-1) : min;
        return { g:g, us:us, lo: Math.max.apply(null, vs.map(function(u){ return u.lo || 0; }).concat([0])), nat: Math.min(W, Math.max(min, nat)),
                 fixed: !dash && vs.length > 0 && vs.every(function(u){ return u.fx; }) };
      };
      // Einheiten = einzelne Gruppen oder Spalten aus gestapelten Gruppen
      var units = $(box).children(".tl-grp, .tl-col").filter(function(){
        if($(this).hasClass("tl-col"))                   // Spalte nur, wenn eine Gruppe sichtbar ist
          return $(this).children(".tl-grp").filter(function(){
            return !$(this).hasClass("tl-gpoff") && (editing || !$(this).is(".tl-empty,.tl-ghid")); }).length > 0;
        return !$(this).hasClass("tl-gpoff") && (editing || !$(this).is(".tl-empty,.tl-ghid"));
      }).get();
      var info = [];
      var uinfo = units.map(function(u){
        var gs = $(u).hasClass("tl-col") ? $(u).children(".tl-grp").filter(function(){
                   return !$(this).hasClass("tl-gpoff") && (editing || !$(this).is(".tl-empty,.tl-ghid")); }).get() : [u];
        var is = gs.map(ginfo);
        info = info.concat(is);
        var nat = Math.max.apply(null, is.map(function(o){ return o.nat; }).concat([min]));
        return { nat: lay == "stack" ? W : nat, lo: Math.max.apply(null, is.map(function(o){ return o.lo; }).concat([0])), fixed: !dash && lay != "stack" && is.every(function(o){ return o.fixed; }) };
      });
      justify(units, uinfo.map(function(o){ return o.nat; }), W, gap, uinfo.map(function(o){ return o.fixed; }),
              false, null, 0, uinfo.map(function(o){ return o.lo; }));
      // 3. Kacheln je Gruppe auf deren tatsaechliche Breite verteilen
      info.forEach(function(o){
        var gw = o.g.getBoundingClientRect().width || W;

        place(o.us, gw, true);
        // Raster zum Orientieren (nur beim Bearbeiten sichtbar): 48 Teile der Gruppenbreite + waagrechte Linien
        var tb = $(o.g).find("table.tl-grid > tbody")[0];
        if(tb) { tb.style.setProperty("--tl-gs", ((pageW + gap)/GRID).toFixed(3)+"px"); tb.style.setProperty("--tl-gg", gap+"px"); tb.style.setProperty("--tl-gv", (U*4)+"px"); }
      });
      finish([].concat.apply([], info.map(function(o){ return o.us; })));
    });
  }

  // Kacheln mit "unter die vorige Kachel stapeln" in eine Spalte (div.tl-tcol) packen.
  // Nur Desktop/Tablet - auf dem Handy steht ohnehin alles untereinander.
  // Spalten (div.tl-tcol) aus gestapelten Kacheln; innerhalb einer Spalte koennen Kacheln
  // auch nebeneinander stehen (div.tl-trow). Flags pro Raum: su = darunter, sb = daneben.
  function buildTileCols(tb, editing) {
    var su  = function(tr){ return getSu(tr.getAttribute("data-dev")); };
    var sb  = function(tr){ return getSb(tr.getAttribute("data-dev")); };
    var vis = function(tr){ return !$(tr).hasClass("tl-hidden"); };   // auch beim Bearbeiten: Anordnung wie nach "Fertig"
    var mobile = isMobile();
    var sig = (mobile ? "m" : "d")+$(tb).find("tr.tl-tile").map(function(){
      return this.getAttribute("data-dev")+(su(this) ? "^" : "")+(sb(this) ? ">" : "")+(vis(this) ? "" : "-");
    }).get().join("|");
    if(tb._tlSig === sig) return;
    tb._tlSig = sig;
    $(tb).find(".tl-colunstack").remove();              // Knopf nicht mit auspacken
    $(tb).find(".tl-trow").each(function(){ $(this).before($(this).children()).remove(); });
    $(tb).children(".tl-tcol").each(function(){ $(this).before($(this).children()).remove(); });
    $(tb).find("tr.tl-tile").each(function(){ this.style.flex = ""; this.style.minWidth = ""; });
    var unit = null, last = null;          // letzte Einheit (Kachel oder Spalte), letzte Kachel
    $(tb).children("tr").each(function(){
      if(!$(this).hasClass("tl-tile")) { if($(this).hasClass("tl-plot")) unit = last = null; return; }
      if(!vis(this)) return;
      var inCol = last && $(last).closest(".tl-tcol").length;
      if(sb(this) && inCol) {                           // neben die vorige Kachel (in der Spalte)
        var row = $(last).parent(".tl-trow");
        if(!row.length) row = $('<div class="tl-trow"></div>').insertBefore(last).append(last);
        row.append(this);
      } else if(su(this) && unit) {                      // unter die vorige Einheit
        if(!$(unit).hasClass("tl-tcol")) {
          unit = $('<div class="tl-tcol"></div>').insertBefore(unit).append(unit)[0];
          // Knopf (nur beim Bearbeiten sichtbar): ganzen Stapel auf einmal aufloesen
          $(T('<button type="button" class="tl-colunstack" title="Kachel-Stapel aufl\u00f6sen" ')+
            T('aria-label="Kachel-Stapel aufl\u00f6sen">')+ic("m-layers")+'</button>').prependTo(unit);
        }
        $(unit).append(this);
      } else {
        unit = this;
      }
      last = this;
    });
  }
  // Raum-Reset: alles zur Anordnung in diesem Raum, nur im aktiven Profil (cfg enthaelt das aktive
  // Profil, das andere liegt in profOther bzw. cfg.m). Aussehen (COSM) bleibt.
  function resetRoom() {
    var pre = room+"|";
    ["g","dg","st","su","sb","th","gt","gh","rs"].forEach(function(k){ if(cfg[k]) delete cfg[k][room]; });
    ["o","c"].forEach(function(k){ for(var x in cfg[k]) if(x.indexOf(pre) === 0) delete cfg[k][x]; });
    var devs = $(".tl-groups tr.tl-tile").map(function(){ return this.getAttribute("data-dev"); }).get();
    devs.forEach(function(d){
      var c = cfg.t[d]; if(!c) return;
      if(dashBase) { SIZEK.forEach(function(k){ delete c[k]; }); $.extend(c, pickSize(dashBase[d])); return; }
      var keep = {}; COSM.forEach(function(k){ if(k in c) keep[k] = c[k]; });
      if($.isEmptyObject(keep)) delete cfg.t[d]; else cfg.t[d] = keep;
    });
    if(dashBase) delete cfg.ds[room];
    save(true);
    setTimeout(function(){ location.reload(); }, 600);
  }
  function resetTileCols() { $(".tl-groups table.tl-grid > tbody").each(function(){ this._tlSig = null; }); }

  // ---------------------------------------------------------------- Order
  function applyOrder(tb, key) {
    var ord = cfg.o[key];
    if(!ord || !ord.length) return;
    var tiles = tb.children("tr.tl-tile").get();
    var pos = function(tr){ var i = ord.indexOf(tr.getAttribute("data-dev")); return i < 0 ? 1e6 : i; };
    tiles.map(function(tr, i){ return { tr:tr, p:pos(tr), i:i }; })
         .sort(function(a, b){ return a.p-b.p || a.i-b.i; })
         .forEach(function(o){ tb[0].appendChild(o.tr); });
  }
  function saveOrder(tb, nosave) {
    var key = room+"|"+$(tb).attr("data-grp");
    var ord = $(tb).find("tr.tl-tile").map(function(){ return this.getAttribute("data-dev"); }).get();
    if(ord.length) cfg.o[key] = ord; else delete cfg.o[key];
    if(!nosave) save();
  }
  var stackTarget = null;
  var isTouch = ("ontouchstart" in window) || navigator.maxTouchPoints > 0;
  function refreshSortables() {
    if(!$.fn.sortable) return;
    var all = $(".tl-groups table.tl-grid > tbody");
    all.each(function(){ if($(this).data("ui-sortable")) $(this).sortable("option", "connectWith", all.not(this)); });
  }
  // Kacheln verschieben: eigenes Ziehen statt jQuery-Sortable. Waehrend des Ziehens bleibt das
  // Layout stehen (nichts springt), eine Markierung zeigt das Ziel; erst beim Loslassen wird
  // umsortiert. Ziel-Zonen auf einer Kachel: linke/rechte Haelfte = davor/dahinter,
  // unteres Drittel = darunter stapeln (Desktop). Leere Gruppe = dort ablegen.
  function makeSortable(tb) { /* Kacheln: siehe tileDrag; Funktion bleibt fuer Aufrufer */ }
  // "unter die vorige Kachel stapeln" gilt pro Raum/Dashboard (cfg.su[room][dev])
  // Altbestand: frueher global in cfg.t[dev].su - gilt nur, solange der Raum nichts Eigenes hat
  function getSu(d) {
    var m = cfg.su[room] || {};
    if(d in m) return !!m[d];
    return !!(cfg.t[d] || {}).su;
  }
  function setSu(d, on) {
    var m = cfg.su[room] = cfg.su[room] || {};
    m[d] = on ? 1 : 0;
    if(on) setSb(d, false);
  }
  // Kachel ausblenden gilt pro Raum/Dashboard; Altbestand cfg.t[dev].hidden gilt als Vorgabe
  // Umkehr-Schalter (cfg.s.hinv): ohne Eintrag ist jede Kachel ausgeblendet, eingeblendet wird einzeln
  // (Eintrag 0). Gilt in Raeumen, nicht auf Dashboards (dort sind die Kacheln bewusst ausgewaehlt).
  function hidDef(d) {
    if(cfg.s.hinv && !dash) return true;
    return !!(cfg.t[d] || {}).hidden;
  }
  function isHid(d) {
    var m = cfg.th[room] || {};
    if(d in m) return !!m[d];
    return hidDef(d);
  }
  function setHid(d, on) {
    var m = cfg.th[room] = cfg.th[room] || {};
    if(!!on == hidDef(d)) delete m[d]; else m[d] = on ? 1 : 0;
    if($.isEmptyObject(m)) delete cfg.th[room];
  }
  function getSb(d) { return !!(cfg.sb[room] || {})[d]; }
  function setSb(d, on) {
    var m = cfg.sb[room] = cfg.sb[room] || {};
    if(on) { m[d] = 1; (cfg.su[room] = cfg.su[room] || {})[d] = 0; } else delete m[d];
    if($.isEmptyObject(m)) delete cfg.sb[room];
  }
  function unitOf(tr) { var c = $(tr).closest(".tl-tcol"); return c.length ? c : $(tr); }
  function tileDrag() {
    var drag = null, ind = null, raf = null, lp = null;
    var lpEnd = function(){ if(lp) { clearTimeout(lp.timer); lp = null; } };
    // Long-Press: Finger bewegt sich vorher -> war Scrollen; loslassen -> war Tippen
    window.addEventListener("pointermove", function(e){
      if(lp && e.pointerId == lp.id && Math.abs(e.clientX - lp.x) + Math.abs(e.clientY - lp.y) > 10) lpEnd();
    }, true);
    ["pointerup", "pointercancel"].forEach(function(t){ window.addEventListener(t, lpEnd, true); });
    // angehoben: Seite darf nicht mehr scrollen, sonst bricht der Browser das Ziehen ab
    window.addEventListener("touchmove", function(e){
      if(drag && drag.touch && e.cancelable) e.preventDefault();
    }, { passive:false, capture:true });
    window.addEventListener("contextmenu", function(e){   // kein Kontextmenue beim langen Druecken
      if(document.body.classList.contains("tl-editing") && e.target.closest && e.target.closest(".tl-groups tr.tl-tile")) e.preventDefault();
    }, true);
    var cancelSel = ".tl-edit,.tl-resize,input,select,textarea,button,option,.tl-rng";
    $(document).on("dragstart", "body.tl-editing tr.tl-tile, body.tl-editing tr.tl-tile *", function(e){ e.preventDefault(); });
    // Capture-Phase am window: wir bekommen die Ereignisse VOR den Widgets in der Kachel
    // (eCharts, Karten, Minichart ... stoppen sonst die Weitergabe).
    window.addEventListener("pointerdown", function(e){
      if(!document.body.classList.contains("tl-editing") || e.button > 0 || drag) return;
      var tr = e.target.closest && e.target.closest("tr.tl-tile");
      if(!tr || !$(tr).closest(".tl-groups").length) return;
      var touch = e.pointerType != "mouse";
      if($(e.target).closest(".tl-edit,.tl-resize,.tl-thide,.tl-colunstack").length) return;  // eigene Knoepfe
      if(touch && !$(e.target).closest(".tl-grip").length) {   // Handy: lange druecken = anheben
        lpEnd();
        var x0 = e.clientX, y0 = e.clientY, pid = e.pointerId;
        lp = { id:pid, x:x0, y:y0, timer: setTimeout(function(){
          lp = null;
          if(drag || !document.body.classList.contains("tl-editing") || !tr.isConnected) return;
          var r2 = tr.getBoundingClientRect();
          drag = { tr:tr, sx:x0, sy:y0, ox:x0 - r2.left, oy:y0 - r2.top, w:r2.width, h:r2.height,
                   on:false, id:pid, tgt:null, touch:true, lp:true };
          tr.classList.add("tl-lift");
          try { navigator.vibrate && navigator.vibrate(15); } catch(x) {}
        }, 380) };
        return;                                            // bis dahin darf normal gescrollt werden
      }
      if(!touch && $(e.target).closest(cancelSel).length) return;
      var r = tr.getBoundingClientRect();
      drag = { tr:tr, sx:e.clientX, sy:e.clientY, ox:e.clientX - r.left, oy:e.clientY - r.top,
               w:r.width, h:r.height, on:false, id:e.pointerId, tgt:null, touch:touch };
      if(touch) {                                          // Handy: Kachel hebt sich sofort an
        tr.classList.add("tl-lift");
        try { navigator.vibrate && navigator.vibrate(8); } catch(x) {}
      }
      e.stopPropagation();                                 // Widgets im Bearbeitungsmodus ruhig stellen
      e.preventDefault();
    }, true);
    var hit = function(x, y){
      // zurueck auf die Ausgangsposition gezogen = kein Ziel -> Loslassen bricht ab (kein Verschieben)
      var hr = drag.tr.getBoundingClientRect();
      if(x >= hr.left && x <= hr.right && y >= hr.top && y <= hr.bottom) return null;
      var el = document.elementFromPoint(x, y);
      if(!el) return null;
      var t = $(el).closest("tr.tl-tile")[0];
      if(t && t !== drag.tr && $(t).closest(".tl-groups").length && !$.contains(drag.tr, t)) {
        var r = t.getBoundingClientRect();
        if(y > r.top + r.height*0.70) return { t:t, mode:"below", r:r };
        if(y < r.top + r.height*0.30) return { t:t, mode:"above", r:r };
        var col = $(t).closest(".tl-tcol")[0];
        if(col) {                                           // in einer Spalte: daneben (gleiche Ebene)
          var cr = col.getBoundingClientRect(), edge = Math.min(40, cr.width*0.12);
          if(x > cr.left + edge && x < cr.right - edge)
            return { t:t, mode: x < r.left + r.width/2 ? "besideB" : "besideA", r:r };
        }
        return { t:t, mode: x < r.left + r.width/2 ? "before" : "after", r:r };
      }
      var tb = $(el).closest(".tl-grp").find("table.tl-grid > tbody")[0];
      if(!tb) return null;
      var ts = $(tb).find("tr.tl-tile").filter(function(){ return this !== drag.tr && this.offsetParent; }).get();
      if(!ts.length) return { tb:tb, mode:"append", r:tb.getBoundingClientRect() };
      var best = null, bd = Infinity;                 // Luecke: naechste Kachel
      ts.forEach(function(q){
        var r = q.getBoundingClientRect();
        var dx = Math.max(r.left - x, 0, x - r.right), dy = Math.max(r.top - y, 0, y - r.bottom);
        var d = dx*dx + dy*dy;
        if(d < bd) { bd = d; best = { t:q, r:r }; }
      });
      if(!best) return null;
      best.mode = x < best.r.left + best.r.width/2 ? "before" : "after";
      return best;
    };
    var showInd = function(h){
      if(!ind) ind = $('<div id="tl-dropind"><span></span></div>').appendTo("body");
      if(!h) { ind.hide(); return; }
      var r = h.mode == "before" || h.mode == "after" ? unitOf(h.t)[0].getBoundingClientRect() : h.r;
      if(h.mode == "besideB" || h.mode == "besideA") {
        var bx = h.mode == "besideB" ? r.left - 9 : r.right + 3;
        ind.attr("class", "tl-di-beside").css({ display:"block", left:bx, top:r.top, width:6, height:r.height })
           .children(".tl-rrl").text(T("\u2194 daneben"));
        return;
      }
      var css = { display:"block" }, txt = "";
      if(h.mode == "below") {
        css = { display:"block", left:r.left, top:r.bottom - 6, width:r.width, height:6 }; txt = T("\u2193 darunter stapeln");
      } else if(h.mode == "above") {
        css = { display:"block", left:r.left, top:r.top, width:r.width, height:6 }; txt = T("\u2191 dar\u00fcber stapeln");
      } else if(h.mode == "append") {
        css = { display:"block", left:r.left, top:r.top, width:r.width, height:Math.max(r.height, 60) }; txt = T("hier ablegen");
      } else {
        var x = h.mode == "before" ? r.left - 9 : r.right + 3;
        css = { display:"block", left:x, top:r.top, width:6, height:r.height };
      }
      ind.attr("class", "tl-di-"+h.mode).css(css).children(".tl-rrl").text(txt);
    };
    var autoScroll = function(){
      raf = null;
      if(!drag || !drag.on) return;
      var y = drag.cy, v = 0, m = 70;
      if(y < m) v = -Math.ceil((m - y)/4);
      else if(y > window.innerHeight - m) v = Math.ceil((y - (window.innerHeight - m))/4);
      if(v) { window.scrollBy(0, v); place(drag.cx, drag.cy); raf = requestAnimationFrame(autoScroll); }
    };
    // Abbild klebt unter dem Finger (nur transform -> GPU, kein Layout); Ziel nur 1x pro Bild suchen,
    // die anderen Kacheln bleiben waehrenddessen stehen (kein Zappeln), erst beim Ablegen gleiten sie
    var gpos = function(x, y){
      var g = drag.gs, gx = x - g.ox, gy = y - g.oy;
      if(!drag.touch) {                                  // Maus: kompakt rechts unter dem Zeiger,
        gx = x + 18; gy = y + 20;                        // Zeigerspitze und Andockpunkte bleiben frei
        if(gx + g.w > window.innerWidth - 6) gx = x - g.w - 18;
        if(gy + g.h > window.innerHeight - 6) gy = y - g.h - 20;
      } else {                                           // Finger verdeckt sonst Abbild und Ziel:
        var gw = g.w, gh = g.h, top = 56, gap = 34;      // ueber den Finger, oben kein Platz -> darunter
        gx = Math.max(6, Math.min(window.innerWidth - gw - 6, x - gw/2));
        gy = y - gap - gh >= top ? y - gap - gh : y + gap;
      }
      drag.ghost[0].style.transform = "translate3d("+gx+"px,"+gy+"px,0) scale(1.03) rotate(-1deg)";
    };
    var place = function(x, y){
      drag.cx = x; drag.cy = y;
      gpos(x, y);
      var t = hit(x, y), o = drag.tgt;
      if(!t || !o || t.t !== o.t || t.mode !== o.mode || t.tb !== o.tb) { drag.tgt = t; showInd(t); }
    };
    var mvRaf = null;
    var move = function(x, y){
      drag.cx = x; drag.cy = y;
      gpos(x, y);
      if(!mvRaf) mvRaf = requestAnimationFrame(function(){
        mvRaf = null;
        if(drag && drag.on) place(drag.cx, drag.cy);
      });
      if(!raf) raf = requestAnimationFrame(autoScroll);   // genau EINE Scroll-Schleife
    };
    var mkGhost = function(){
      var t = $(drag.tr), gw = Math.min(drag.w, 320), gh = Math.min(drag.h, 110);
      var g = $('<div id="tl-ghost"><span class="tl-gico"></span><span class="tl-gtxt"></span><span class="tl-gst"></span></div>');
      var ico = t.find(".tl-icon").first()[0];
      if(ico) g.children(".tl-gico").append(ico.cloneNode(true));
      g.children(".tl-gtxt").text(t.find(".tl-title").first().text() || drag.tr.getAttribute("data-dev"));
      g.children(".tl-gst").text($.trim(t.find(".tl-state, [informId$='-state']").first().text()).slice(0, 40));
      g.find("[id]").removeAttr("id");
      g.css({ width:gw, height:gh }).appendTo("body");
      gw = Math.min(gw, 240); gh = Math.min(gh, 76); g.css({ width:gw, height:gh }).addClass("tl-gtouch");
      drag.gs = { ox: Math.min(drag.ox, gw - 12), oy: Math.min(drag.oy, gh - 12), w:gw, h:gh };
      drag.ghost = g;
    };
    // FLIP: Positionen vorher merken, nach dem neuen Layout von dort aus hinueber gleiten lassen
    var flip = function(before, gr){
      var red = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
      if(red) return;
      requestAnimationFrame(function(){ requestAnimationFrame(function(){   // nach relayout()
        var els = [], vh = window.innerHeight;
        before.forEach(function(b){
          var el = b[0], o = b[1];
          if(!el.isConnected || !el.offsetParent) return;
          var n = el.getBoundingClientRect();
          var dx = o.left - n.left, dy = o.top - n.top;
          if(Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
          if((n.bottom < 0 || n.top > vh) && (o.bottom < 0 || o.top > vh)) return;  // unsichtbar
          el.style.transition = "none";
          el.style.transform = "translate("+dx+"px,"+dy+"px)";
          els.push(el);
        });
        if(gr && gr.el.isConnected) {                      // gezogene Kachel landet aus dem Abbild
          var n2 = gr.el.getBoundingClientRect();
          gr.el.style.transition = "none";
          gr.el.style.transform = "translate("+(gr.r.left - n2.left)+"px,"+(gr.r.top - n2.top)+"px)";
          els.push(gr.el);
        }
        if(!els.length) return;
        void document.body.offsetWidth;
        els.forEach(function(el){
          el.classList.add("tl-flip");
          el.style.transition = "transform .28s cubic-bezier(.2,.8,.2,1)";
          el.style.transform = "";
        });
        setTimeout(function(){
          els.forEach(function(el){ el.classList.remove("tl-flip"); el.style.transition = ""; el.style.transform = ""; });
        }, 340);
      }); });
    };
    window.addEventListener("pointermove", function(e){
      if(!drag || e.pointerId != drag.id) return;
      e.stopPropagation();
      if(!drag.on) {
        if(Math.abs(e.clientX - drag.sx) + Math.abs(e.clientY - drag.sy) < 7) return;
        drag.on = true;
        mkGhost();
        $(drag.tr).removeClass("tl-lift").addClass("tl-dragsrc");
        $("body").addClass("tl-dragging");
        try { drag.tr.setPointerCapture && document.body.setPointerCapture(e.pointerId); } catch(x) {}
      }
      e.preventDefault();
      move(e.clientX, e.clientY);
    }, true);
    var endDrag = function(e){
      if(!drag || e.pointerId != drag.id) return;
      e.stopPropagation();
      var d = drag; drag = null;
      d.tr.classList.remove("tl-lift");
      if(d.lp) lastDrag = Date.now();                    // angehoben + losgelassen: kein Editor
      if(!d.on) return;
      var gRect = d.ghost[0].getBoundingClientRect();
      d.ghost.remove(); if(ind) ind.hide();
      $(d.tr).removeClass("tl-dragsrc"); $("body").removeClass("tl-dragging");
      lastDrag = Date.now();
      var h = d.tgt;
      if(e.type == "pointercancel" || !h) return;
      var tr = $(d.tr), dev = tr.attr("data-dev");
      var vh0 = window.innerHeight, before = [];
      $(".tl-groups tr.tl-tile").each(function(){
        if(this === d.tr || !this.offsetParent) return;
        var r = this.getBoundingClientRect();
        if(r.bottom > -vh0 && r.top < 2*vh0) before.push([this, r]);
      });
      // feste Reihen: Quell- und Zielgruppe so merken, wie sie gerade stehen; danach wandert die
      // Kachel in die Reihe ihres Ziels, die anderen dort ruecken zusammen
      var srcTb = tr.closest("tbody")[0], dstTb = h.tb || $(h.t).closest("tbody")[0];
      var rsM = null, srcU = unitOf(d.tr)[0], srcIsUnit = srcU === d.tr;
      if(!isMobile()) {
        snapRows(srcTb); if(dstTb !== srcTb) snapRows(dstTb);
        rsM = cfg.rs[room];
        if(srcIsUnit && rsM[dev]) {                      // war Reihenanfang: Nachbar rechts uebernimmt
          var nx = $(srcU).nextAll(":visible").not(".tl-hidden").first()[0];
          if(nx && Math.abs(nx.getBoundingClientRect().top - srcU.getBoundingClientRect().top) < 3) rsM[uidOf(nx)] = 1;
        }
        delete rsM[dev];
      }
      var setFl = function(d, su, sb){ if(sb) setSb(d, true); else { setSb(d, false); setSu(d, su); } };
      var xsu = getSu(dev), xsb = getSb(dev);
      // Kachel herausnehmen: Nachfolger uebernimmt ihren Platz in Spalte/Reihe
      var seq = tr.closest("tbody").find("tr.tl-tile").get(), N = seq[seq.indexOf(d.tr)+1];
      if(N) {
        var nd = N.getAttribute("data-dev"), xp = tr.parent();
        if(getSb(nd) && xp.hasClass("tl-trow") && $(N).parent()[0] === xp[0]) setFl(nd, xsu, xsb);
        else if(getSu(nd) && !xsu && !xsb && tr.closest(".tl-tcol").length) setFl(nd, false, false);
      }
      var tdev = h.t ? h.t.getAttribute("data-dev") : null;
      var rowOf = function(t){ return $(t).parent(".tl-trow"); };
      if(h.mode == "append") { $(h.tb).append(tr); setFl(dev, false, false); }
      else if(h.mode == "above") {                       // nimmt den Platz der Zielebene ein
        var T = rowOf(h.t).length ? rowOf(h.t).children("tr.tl-tile")[0] : h.t;
        var td2 = T.getAttribute("data-dev");
        setFl(dev, getSu(td2), getSb(td2));
        $(T).before(tr); setFl(td2, true, false);
      }
      else if(h.mode == "below") {                       // unter die ganze Ebene (auch unter eine Reihe)
        var L = rowOf(h.t).length ? rowOf(h.t).children("tr.tl-tile").last()[0] : h.t;
        $(L).after(tr); setFl(dev, true, false);
      }
      else if(h.mode == "besideA") { $(h.t).after(tr); setFl(dev, false, true); }
      else if(h.mode == "besideB") {
        setFl(dev, getSu(tdev), getSb(tdev));
        $(h.t).before(tr); setFl(tdev, false, true);
      }
      else {
        var u = unitOf(h.t);
        h.mode == "before" ? u.before(tr) : u.after(tr);
        setFl(dev, false, false);
      }
      if(rsM) {
        var nu = unitOf(d.tr)[0], nuid = uidOf(nu);
        // vor den Reihenanfang gesetzt -> wird selbst Reihenanfang
        var nxt = $(nu).nextAll(":visible").not(".tl-hidden").first()[0];
        if(h.mode == "before" && nxt && rsM[uidOf(nxt)] && h.t && unitOf(h.t)[0] === nxt) { rsM[nuid] = 1; delete rsM[uidOf(nxt)]; }
        if(!$(nu).prevAll(":visible").not(".tl-hidden").length) rsM[nuid] = 1;   // erste Kachel der Gruppe
        // Spalte/Reihe, deren erste Kachel sich geaendert hat: Markierung mitnehmen
        if(h.t && (h.mode == "above" || h.mode == "besideB") && rsM[uidOf(h.t)] && nuid !== uidOf(h.t)) {
          delete rsM[uidOf(h.t)]; rsM[nuid] = 1;
        }
        if($.isEmptyObject(rsM)) delete cfg.rs[room];
        normRows(srcTb); if(dstTb !== srcTb) normRows(dstTb);
      }
      var to = tr.closest("tbody"), key = to.attr("data-grp");
      var dg = rmap("dg");
      if(key == tr.attr("data-ogrp")) delete dg[dev]; else dg[dev] = key;
      tidy("dg");
      $(".tl-groups table.tl-grid > tbody").each(function(){ saveOrder(this, true); });
      resetTileCols();
      updCounts(); save(); relayout(true);
      flip(before, { el:d.tr, r:gRect });
    };
    window.addEventListener("pointerup", endDrag, true);
    window.addEventListener("pointercancel", endDrag, true);
    // Esc bricht das Verschieben ab: Kachel bleibt, wo sie war (Abbild und Anzeige weg)
    window.addEventListener("keydown", function(e){
      if(!drag || e.key !== "Escape") return;
      e.preventDefault(); e.stopPropagation();
      var d = drag; drag = null;
      d.tr.classList.remove("tl-lift", "tl-dragsrc");
      if(d.ghost) d.ghost.remove();
      if(ind) ind.hide();
      $("body").removeClass("tl-dragging");
      lastDrag = Date.now();
    }, true);
    // Widgets bekommen im Bearbeitungsmodus auch kein mousedown/touchstart (z.B. Chart-Zoom)
    ["mousedown", "touchstart"].forEach(function(t){
      window.addEventListener(t, function(e){
        if(!document.body.classList.contains("tl-editing")) return;
        var tr = e.target.closest && e.target.closest(".tl-groups tr.tl-tile");
        if(!tr || $(e.target).closest(".tl-edit,.tl-resize,.tl-grip,.tl-thide").length) return;
        if(t == "touchstart") return;                      // Scrollen auf dem Handy nicht stoeren
        e.stopPropagation();
      }, true);
    });
  }
  // Groesse per Ziehen am Griff (Maus + Touch ueber Pointer Events).
  // Breite = Wunschbreite in Kacheln (die Reihe wird trotzdem immer aufgefuellt).
  // Seite nach einer Neuanordnung so nachscrollen, dass die Kachel an derselben Stelle im Bild bleibt
  // (springt sie z.B. in die naechste Reihe, rutscht die Seite mit statt dass sie aus dem Blick verschwindet)
  function keepInView(el, fn) {
    if(!el) { fn(); return; }
    var t0 = el.getBoundingClientRect().top;
    fn();
    var raf = window.requestAnimationFrame || function(f){ setTimeout(f, 16); };
    raf(function(){ raf(function(){
      var d = el.getBoundingClientRect().top - t0;
      if(Math.abs(d) > 1) window.scrollBy(0, d);
    }); });
  }

  // Neuanordnung weich animieren (FLIP): alle Kacheln und Gruppenkoepfe gleiten von der alten an die
  // neue Stelle, die Seite scrollt so mit, dass die bearbeitete Kachel an ihrem Platz im Bild bleibt
  function smoothLayout(anchor, fn) {
    var els = $(".tl-groups tr.tl-tile, .tl-groups tr.tl-plot, .tl-groups .tl-group").filter(function(){
      return this.offsetParent !== null; }).get();
    var old = els.map(function(el){ return el.getBoundingClientRect(); });
    var t0 = anchor ? anchor.getBoundingClientRect().top : 0;
    fn();
    var raf = window.requestAnimationFrame || function(f){ setTimeout(f, 16); };
    raf(function(){ raf(function(){
      if(anchor) {
        var d = anchor.getBoundingClientRect().top - t0;
        if(Math.abs(d) > 1) window.scrollBy(0, d);
      }
      if(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      els.forEach(function(el, i){
        var o = old[i], n = el.getBoundingClientRect();
        if(!n.width || !o.width) return;
        var dx = o.left - n.left, dy = o.top - n.top;     // nur verschieben, nicht verzerren
        if(Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
        var st = el.style;
        st.transition = "none"; st.transformOrigin = "0 0";
        st.transform = "translate("+dx+"px,"+dy+"px)";
        el.getBoundingClientRect();                       // Startzustand festschreiben
        st.transition = "transform .3s cubic-bezier(.2,.8,.2,1)";
        st.transform = "";
        setTimeout(function(){ st.transition = ""; st.transformOrigin = ""; }, 340);
      });
    }); });
  }

  // glatte Anteile der Reihe, die beim Ziehen mit angezeigt werden (Raster 48)
  var G_NICE = { 48:"ganze Reihe", 24:"1/2", 16:"1/3", 32:"2/3", 12:"1/4", 36:"3/4", 8:"1/6", 40:"5/6", 6:"1/8", 18:"3/8", 30:"5/8", 42:"7/8", 4:"1/12" };
  // Groessenangabe als Blase ueber Finger bzw. Mauszeiger statt in der verdeckten Ecke
  function rsBubble(badge, e) {
    var o = e.originalEvent || e;
    var tch = o.pointerType == "touch" || o.pointerType == "pen";
    badge.addClass("tl-rsbub").toggleClass("tl-rstouch", tch);
    var w = badge.outerWidth()/2 + 8, y = o.clientY - (tch ? 84 : 52);
    if(y < 12) y = o.clientY + (tch ? 60 : 32);                        // ganz oben: darunter
    badge.css({ left:Math.max(w, Math.min(window.innerWidth - w, o.clientX)), top:y });
  }
  // Handy: Breite gibt es nur halb/ganz (siehe basis()), Hoehe frei. Der Rahmen startet genau auf der Kachel.
  function startResizeMob(h, tr, e) {
    var dev = tr.attr("data-dev"), o = e.originalEvent || e, sx = o.clientX, sy = o.clientY, dir = $(h).hasClass("tl-resize-l") ? -1 : 1;
    var r = tr[0].getBoundingClientRect(), gap = +cfg.s.gap, cont = tr.closest("tbody")[0] || tr[0].parentNode;
    var cs = getComputedStyle(cont), cr = cont.getBoundingClientRect();
    var cL = cr.left + parseFloat(cs.paddingLeft), cW = cr.right - parseFloat(cs.paddingRight) - cL, half = (cW - gap)/2;
    var full0 = r.width > cW*.75, full = full0, h0 = Math.round(r.height), nh = h0, moved = false, hMin = MINH;
    if(!tr.hasClass("tl-scale")) hMin = Math.min(h0, minContentH(tr[0]));
    var frame = $('<div class="tl-rsframe"><span class="tl-sizebadge"></span></div>').appendTo("body"), badge = frame.children();
    var place = function(ev){
      var w = full == full0 ? r.width : full ? cW : half;
      var x = full == full0 ? r.left : full ? cL : dir < 0 ? r.right - half : r.left;
      frame.css({ left:x + window.scrollX, top:r.top + window.scrollY, width:w, height:nh });
      badge.text((full ? T("ganze") : T("halbe"))+T(" Breite, ")+nh+T(" px hoch"));
      rsBubble(badge, ev);
    };
    place(e);
    tr.addClass("tl-resizing");
    try { h.setPointerCapture(o.pointerId); } catch(x) {}
    $(document).on("pointermove.tlrs", function(ev){
      var p = ev.originalEvent || ev, dx = (p.clientX - sx)*dir, dy = p.clientY - sy;
      if(!moved && Math.abs(dx) + Math.abs(dy) < 5) return;
      moved = true;
      full = full0 ? dx > -cW/5 : dx > cW/5;               // ein Fuenftel der Breite ziehen schaltet um
      nh = Math.abs(dy) < 4 ? h0 : Math.max(hMin, Math.min(MAXH, Math.round((h0 + dy)/U)*U));
      place(ev);
    }).on("pointerup.tlrs pointercancel.tlrs", function(ev){
      $(document).off(".tlrs");
      tr.removeClass("tl-resizing"); frame.remove();
      lastDrag = Date.now();
      if(!moved || ev.type == "pointercancel" || (full == full0 && nh == h0)) return;
      var c = $.extend({}, cfg.t[dev]);
      if(full != full0) c.mw = full ? "full" : "half";
      if(nh != h0) c.h = nh;
      cfg.t[dev] = c;
      dropHold(tr[0]);
      smoothLayout(tr[0], function(){ applyTile(tr); save(); relayout(true); });
      tr.trigger("tlsized");
    });
  }
  function startResize(e) {
    e.preventDefault(); e.stopPropagation();
    var h = this, tr = $(h).closest("tr.tl-tile"), dev = tr.attr("data-dev");
    var gap = +cfg.s.gap;
    var r = tr[0].getBoundingClientRect(), sx = e.clientX, sy = e.clientY;
    // Einheit = Kachel oder ganzer Stapel (Spalte); in einer Spalte zieht man die Spaltenbreite
    var unit = tr.closest(".tl-tcol")[0] || tr[0], cont = unit.parentNode;
    if(isMobile()) return startResizeMob(h, tr, e);
    if(cont.tagName != "TBODY") return startResizeOld.call(this, e);
    var ur = unit.getBoundingClientRect();
    var clamp = function(v, lo, hi){ return Math.max(lo, Math.min(hi, v)); };
    // Untergrenze Hoehe = Inhalt (nicht bei "mit Kachel skalieren"): so klein ziehen, wie der Schieber
    // zeigt, und nicht erst beim Loslassen zurueckspringen
    var hMin = MINH;
    if(!tr.hasClass("tl-scale")) {
      hMin = minContentH(tr[0]);
    }
    // Tabelle (readingsGroup, DOIF-Raster): je Breite und Hoehe andere Verteilung -> Rahmen zeigt sie schon beim Ziehen
    var rg = unit === tr[0] ? tr[0]._tlRg : null, rgN = 0, rgRow = 0, rgTop = 0, rgMan = !!(cfg.t[dev] || {}).h;
    if(rg) { rgRow = rowH(rg); rgTop = rawContentH(tr[0]) - rg.tb.getBoundingClientRect().height + 2; }
    var rgH = function(g, hh){                             // hh = gezogene Hoehe (0 = auto: so flach wie moeglich)
      var o = tblSpread(rg.n, rg.cols(g/GRID*(W+gap) - gap - rg.pad), hh ? Math.floor((hh - rgTop + rg.gy + 4)/(rgRow + rg.gy)) : 0);
      rgN = o.c;
      return Math.max(MINH, Math.ceil(rgTop + o.r*rgRow + (o.r - 1)*rg.gy));
    };
    var hLo = Math.min(MINH, hMin);                  // frei ziehbare Untergrenze der Hoehe (Rahmen); beim Loslassen gilt hMin
    var ccs = getComputedStyle(cont), crc = cont.getBoundingClientRect();
    var cL = crc.left + parseFloat(ccs.paddingLeft), cR = crc.right - parseFloat(ccs.paddingRight);
    var W = Math.max(50, ($(".tl-groups")[0] || cont).clientWidth || (cR - cL)), step = (W + gap)/GRID;   // Raster = Seitenbreite
    // die Reihe, in der die Kachel steht (gleiche Oberkante)
    var top0 = Math.round(ur.top);
    var row = $(cont).children(":visible").filter(function(){
      var b = this.getBoundingClientRect();
      return b.width > 0 && Math.abs(Math.round(b.top) - top0) <= 2 && $(this).hasClass("tl-hidden") == $(unit).hasClass("tl-hidden");
    }).get();
    var idx = row.indexOf(unit);
    if(idx < 0 || row.some(function(u){ return !gridUnit(u); })) return startResizeOld.call(this, e);
    // Reihe ins Raster (24 Teile) uebersetzen: aktuelle Breiten runden, Summe <= 24
    var gs = row.map(function(u){ return clamp(Math.round((u.getBoundingClientRect().width + gap)/step), 1, GRID); });
    var tot = gs.reduce(function(a, b){ return a+b; }, 0);
    while(tot > GRID) { var mi = gs.indexOf(Math.max.apply(null, gs)); gs[mi]--; tot--; }
    if(tot < GRID && tot >= GRID - row.length) {               // fast voll (Rundung): letzte fuellt auf
      gs[gs.length-1] += GRID - tot; tot = GRID;
    }
    // Wachsen: erst freier Platz am Reihenende, dann geben die Kacheln rechts nacheinander ab
    // (die naechste zuerst, jede bis zur Mindestbreite). Schrumpfen: der rechte Nachbar bekommt es.
    // linker Griff: Kante zum linken Nachbarn verschieben (Kachel waechst/schrumpft nach links)
    var left = $(h).hasClass("tl-resize-l");
    var g0 = gs[idx], free = GRID - tot, gN = g0, nh = Math.round(r.height), moved = false;
    // Untergrenze je Einheit: so schmal, wie der Inhalt es (umgebrochen) gerade noch zulaesst -
    // nicht pauschal 1/8, sonst ist nach einem schnellen Zug ueber die Mitte nichts mehr lesbar.
    // "mit Kachel skalieren" darf frei kleiner werden.
    var minOf = function(u){
      var need = 0;
      $(u).is("tr.tl-tile") ? need = tNeed(u) : $(u).find("tr.tl-tile").each(function(){ need = Math.max(need, tNeed(this)); });
      return clamp(Math.ceil((need + gap)/step - 0.15), MING, GRID);
    };
    var tNeed = function(t){
      if((cfg.t[t.getAttribute("data-dev")] || {}).fit == "scale") return 0;
      try { return needPx(t, 1); } catch(x) { return 0; }
    };
    var mins = row.map(function(u){ return Math.min(minOf(u), gs[row.indexOf(u)]); });  // nie ueber aktuell
    var maxG = g0 + (left ? 0 : free), minG = Math.max(MING, minOf(unit));
    var loG = (left && idx == 0) ? minG : Math.min(MING, minG);   // beim Ziehen darf der Rahmen kleiner sein als der Inhalt ...
    var wrapFrom = row.length;                       // ab hier rutschen Kacheln in die naechste Reihe
    if(minG > g0) minG = g0;                        // ist schon schmaler: nicht aufzwingen
    if(left) {
      for(var jl = idx - 1; jl >= 0; jl--) maxG += Math.max(0, gs[jl] - mins[jl]);
      if(idx == 0) minG = g0;                       // ganz links: links ist kein Nachbar
    } else maxG = GRID;                             // rechts: so breit wie gewuenscht, was nicht passt, wandert in die naechste Reihe
    var spread = function(g){
      var o = gs.slice(), d = g - g0, j, t;
      o[idx] = g; wrapFrom = row.length;
      if(!left && d > 0) {
        // rechte Nachbarn: erst freier Platz, dann schrumpfen (bis Mindestbreite); passt es auch dann
        // nicht, wandern die letzten Kacheln der Reihe in die naechste Reihe
        var avail = GRID, k;
        for(k = 0; k <= idx; k++) avail -= o[k];
        var keep = row.length, need;
        for(;;) {
          need = 0;
          for(k = idx + 1; k < keep; k++) need += mins[k];
          if(need <= avail || keep <= idx + 1) break;
          keep--;
        }
        wrapFrom = keep;
        var over = 0;
        for(k = idx + 1; k < keep; k++) over += o[k];
        over -= avail;
        for(j = idx + 1; j < keep && over > 0; j++) { t = Math.min(over, o[j] - mins[j]); if(t > 0) { o[j] -= t; over -= t; } }
        return o;
      }
      if(left) {
        if(d > 0) { for(j = idx - 1; j >= 0 && d > 0; j--) { t = Math.min(d, o[j] - mins[j]); if(t > 0) { o[j] -= t; d -= t; } } }
        else if(d < 0 && idx > 0) o[idx-1] -= d;
        return o;
      }
      if(d > 0) {
        var f = Math.min(d, free); d -= f;
        for(j = idx + 1; j < o.length && d > 0; j++) { t = Math.min(d, o[j] - mins[j]); if(t > 0) { o[j] -= t; d -= t; } }
      } else if(d < 0 && idx + 1 < o.length) o[idx+1] -= d;
      return o;
    };
    var frame = $('<div class="tl-rsframe"><span class="tl-sizebadge"></span></div>').appendTo("body");
    var badge = frame.children(), evL = e;
    var place = function(){
      var fw = gN/GRID*(W+gap) - gap;
      frame.css({ left: (left ? ur.right - fw : ur.left) + window.scrollX, top: r.top + window.scrollY,
                  width: fw, height: nh });
      badge.text(Math.round(fw)+" \u00d7 "+nh+" px"+(rgN ? " \u00b7 "+rgN+" "+T(rgN == 1 ? "Spalte" : "Spalten") : "")+(G_NICE[gN] ? " ("+T(G_NICE[gN])+")" : "")+(gN < minG || nh < hMin ? T(" \u00b7 springt auf Inhalt zur\u00fcck") : gN == minG && minG > MING ? T(" \u00b7 Inhalt min.") : "")+(function(){ spread(gN); return wrapFrom < row.length ? " \u00b7 "+(row.length - wrapFrom)+T(" in n\u00e4chste Reihe") : ""; })());
      rsBubble(badge, evL);
    };
    // Rasterlinien der Reihe anzeigen (Mitte hervorgehoben)
    var lines = $('<div class="tl-rsgrid"></div>').css({ left: cL + window.scrollX, top: ur.top + window.scrollY,
                  width: W, height: Math.max(ur.height, 40) }).appendTo("body");
    for(var i = 1; i < GRID; i++)
      $('<i></i>').toggleClass("tl-mid", i == GRID/2).toggleClass("tl-q", i % 8 == 0)
        .css("left", (i*step - gap/2)+"px").appendTo(lines);
    place();
    tr.addClass("tl-resizing");
    try { h.setPointerCapture(e.pointerId); } catch(x) {}

    // Snap: nahe an der Unterkante einer Nachbarkachel in der Reihe rastet die Hoehe genau dort ein
    var snapH = function(hv){
      var bot = r.top + hv, best = null, bd = 8;
      row.forEach(function(u){
        if(u === unit) return;
        var br = u.getBoundingClientRect();
        if(br.height < 4 || br.bottom - r.top < 4) return;   // Leer-/Kopfelemente (Dashboard) nicht als Ziel
        var b = br.bottom;
        if(Math.abs(b - bot) < bd) { bd = Math.abs(b - bot); best = b; }
      });
      return best == null ? hv : clamp(Math.round(best - r.top), hLo, MAXH);
    };
    $(document).on("pointermove.tlrs", function(ev){
      if(!moved && Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) < 4) return;
      moved = true;
      var g  = clamp(g0 + Math.round((left ? sx - ev.clientX : ev.clientX - sx)/step), loG, Math.max(minG, maxG));
      var hh = snapH(clamp(Math.round((r.height + ev.clientY - sy) / U) * U, hLo, MAXH));
      if(rg) {                                            // rastet auf ganze Zeilen. Nur Breite gezogen: so viele Spalten, wie passen (Hoehe auto bleibt auto)
        var dy = ev.clientY - sy;
        if(Math.abs(dy) >= 15) rgMan = true;
        hMin = hh = rgH(Math.max(g, minG), Math.abs(dy) >= 15 ? r.height + dy : 0);
      }
      evL = ev;
      if(g == gN && hh == nh) { rsBubble(badge, ev); return; }
      gN = g; nh = hh; place();
    }).on("pointerup.tlrs pointercancel.tlrs", function(ev){
      $(document).off(".tlrs");
      tr.removeClass("tl-resizing"); lines.remove();
      lastDrag = Date.now();                                    // Klick auf den Griff oeffnet nicht den Editor
      if(!moved || ev.type == "pointercancel") { frame.remove(); return; }   // nur angeklickt: nichts aendern
      // unter den Inhalt gezogen: Rahmen schnellt auf die Inhaltsgroesse zurueck
      if(gN < minG || nh < hMin) {
        gN = Math.max(gN, minG); nh = Math.max(nh, hMin);
        frame.css("transition", "width .22s cubic-bezier(.2,.8,.2,1), height .22s cubic-bezier(.2,.8,.2,1), left .22s cubic-bezier(.2,.8,.2,1)");
        place();
      }
      setTimeout(function(){ frame.remove(); }, 260);
      // ganze Reihe festschreiben: Kachel neu, rechter Nachbar gleicht aus, Rest wie gesehen
      gs = spread(gN);
      snapRows(cont);
      row.forEach(function(u, i){ setUnitG(u, gs[i]); });
      if(wrapFrom < row.length) {                              // uebrige Kacheln beginnen eine neue Reihe
        var rm = cfg.rs[room] = cfg.rs[room] || {};
        row.slice(wrapFrom).forEach(function(u, i){ if(i) delete rm[uidOf(u)]; else rm[uidOf(u)] = 1; });
        normRows(cont);
      }
      var c = $.extend({}, cfg.t[dev]);
      if(rg) { if(rgMan) c.h = nh; else delete c.h; cfg.t[dev] = c; }
      else if(Math.abs(nh - r.height) > 2 || c.h) { c.h = nh; cfg.t[dev] = c; }
      lastDrag = Date.now();
      dropHold(tr[0]);
      smoothLayout(tr[0], function(){ applyTile(tr); save(); relayout(true); });
      tr.trigger("tlsized");
    });
  }
  function startResizeOld(e) {
    e.preventDefault(); e.stopPropagation();
    var h = this, tr = $(h).closest("tr.tl-tile"), dev = tr.attr("data-dev");
    var dirX = $(h).hasClass("tl-resize-l") ? -1 : 1;
    var min = +cfg.s.min, gap = +cfg.s.gap;
    var r = tr[0].getBoundingClientRect(), sx = e.clientX, sy = e.clientY;
    var w0 = Math.round((r.width+gap)/(min+gap)*4)/4;   // wie zu sehen, nicht wie gespeichert - sonst zieht man erst ins Leere
    var nw = w0, nh = Math.round(r.height);
    var clamp = function(v, lo, hi){ return Math.max(lo, Math.min(hi, v)); };
    var hMin = MINH;                                 // Untergrenze Hoehe = Inhalt (wie am Desktop)
    if(!tr.hasClass("tl-scale")) {
      hMin = minContentH(tr[0]);
    }
    // Beim Ziehen nur ein Rahmen in der neuen Groesse - die Seite ordnet sich erst beim Loslassen neu
    // Bezug ist die Reihe, in der die Kachel steht (Gruppe/Spalte), nicht die ganze Seite
    var cont = tr[0].parentNode, ccs = getComputedStyle(cont), crc = cont.getBoundingClientRect();
    var cL = crc.left + parseFloat(ccs.paddingLeft), cR = crc.right - parseFloat(ccs.paddingRight);
    var bw = Math.max(min, cR - cL);
    var pxW = function(w){ return Math.min(bw, w >= MAXW ? bw : w*min + (w-1)*gap); };
    // Platz rechts in der aktuellen Reihe: Breite minus die Nachbarn in derselben Zeile
    // (deren berechnete Grundbreite). Zieht man bis an den Rand, rastet die Kachel genau dort
    // ein, statt eine Reihe tiefer zu rutschen.
    var unit = tr[0], top0 = Math.round(r.top), used = 0, mates = 0;
    $(cont).children(":visible").each(function(){
      if(this === unit) return;
      var b = this.getBoundingClientRect();
      if(Math.abs(Math.round(b.top) - top0) > 2 || !b.width) return;
      // Grundbreite (Bedarf) der Nachbarn - nicht die aufgefuellte Breite; Auto-Kacheln geben
      // bis SQ nach (feste Reihen), feste Kacheln behalten ihre Breite
      var fb = /([\d.]+)px\s*$/.exec(this.style.flex || "");
      var nb = this._tlB || (fb ? +fb[1] : b.width);
      var isFx = /^0 0 /.test(this.style.flex || "");
      used += (isFx ? nb : nb*SQ) + gap; mates++;
    });
    var fitPx = bw - used - 2;
    var wFit = Math.floor((fitPx + gap)/(min + gap)*4)/4;
    wFit = Math.max(wFit, w0);
    if(!mates) wFit = MAXW;                                 // allein in der Reihe: bis ganze Reihe
    var snapped = false;
    var frame = $('<div class="tl-rsframe"><span class="tl-sizebadge"></span></div>').appendTo("body");
    var badge = frame.children();
    var place = function(){
      var rr = tr[0].getBoundingClientRect();
      frame.css({ left: rr.left + window.scrollX, top: rr.top + window.scrollY,
                  width: Math.min(pxW(nw), cR - rr.left), height: nh });
      badge.text(Math.round(Math.min(pxW(nw), cR - rr.left))+" \u00d7 "+nh+" px"+(snapped ? " \u2192|" : ""));
    };
    place(); rsBubble(badge, e);
    tr.addClass("tl-resizing");
    try { h.setPointerCapture(e.pointerId); } catch(x) {}

    $(document).on("pointermove.tlrs", function(ev){
      rsBubble(badge, ev);
      var w  = clamp(Math.round((w0 + (ev.clientX - sx)*dirX/(min+gap))*4)/4, MINW, MAXW);
      var hh = clamp(Math.round((r.height + ev.clientY - sy) / U) * U, hMin, MAXH);
      // groesser als die Reihe hergibt (andere schon maximal gestaucht): an der Wand stehen bleiben.
      // In eine andere Reihe kommt eine Kachel nur per Verschieben.
      var sn = mates > 0 && w > wFit && wFit >= MINW;
      if(sn) w = wFit;
      if(w == nw && hh == nh && sn == snapped) return;
      nw = w; nh = hh; snapped = sn;
      place();
    }).on("pointerup.tlrs pointercancel.tlrs", function(){
      $(document).off(".tlrs");
      tr.removeClass("tl-resizing"); frame.remove();
      tr.attr({ "data-w":nw, "data-h":nh });
      var c = $.extend({}, cfg.t[dev]);
      c.w = nw; delete c.wa; delete c.g;                   // sonst gewinnt die alte Rasterbreite und nichts aendert sich
      if(tr[0]._tlRg && nw != w0) delete c.h;
      else if(Math.abs(nh - r.height) > 2 || c.h) c.h = nh;
      if($.isEmptyObject(c)) delete cfg.t[dev]; else cfg.t[dev] = c;
      lastDrag = Date.now();
      dropHold(tr[0]);
      smoothLayout(tr[0], function(){ applyTile(tr); save(); relayout(true); });
      tr.trigger("tlsized");
    });
  }

  // Editor-Felder "Aktiv, wenn ..."
  function actFields(tr, c) {
    var dev = tr.attr("data-dev"), a = c.act || {}, rule = ruleOf(tr);
    var mode = a.r ? "rule" : a.off ? "status" : "";
    var auto = rule && rule.auto ? T("Automatisch (power > 1 W)") : T("Automatisch (Status-Text)");
    var opts = Object.keys(OPS).map(function(o){
      return '<option value="'+esc(o)+'"'+((a.op || ">") == o ? " selected" : "")+'>'+esc(o)+' '+T(OPS[o])+'</option>';
    }).join("");
    var dl = tileReadings(tr).map(function(r){ return '<option value="'+esc(r)+'">'; }).join("");
    return T('<label>Aktiv (hervorheben), wenn<select name="actmode">')+
             '<option value="">'+auto+'</option>'+
             '<option value="status"'+(mode == "status" ? " selected" : "")+T('>Status-Text ist on/open/\u2026</option>')+
             '<option value="rule"'+(mode == "rule" ? " selected" : "")+T('>eigene Regel (Reading)</option></select></label>')+
           '<div class="tl-row tl-actrule">'+
             '<label>Reading<input name="actr" list="tl-rdl" value="'+esc(a.r || "")+'" placeholder="power"></label>'+
             T('<label>Bedingung<select name="actop">')+opts+'</select></label>'+
             T('<label>Wert<input name="actv" value="')+esc(a.v === undefined ? "" : a.v)+'" placeholder="1"></label>'+
             '<datalist id="tl-rdl">'+dl+'</datalist></div>'+
           '<div class="tl-sub" data-actnow></div>';
  }

  function fmtW(w) { if(w >= MAXW) return T("ganze Reihe"); return dec(w)+" "+T(w == 1 ? "Kachel" : "Kacheln"); }

  function moveTile(tr, dir) {
    var sib = dir < 0 ? tr.prevAll("tr.tl-tile").first() : tr.nextAll("tr.tl-tile").first();
    if(!sib.length) return;
    dir < 0 ? tr.insertBefore(sib) : tr.insertAfter(sib);
    saveOrder(tr.closest("tbody")); resetTileCols();
    relayout();
  }

  // ---------------------------------------------------------------- Dialog
  // opts.panel: nicht-modales Seitenpanel (Seite sichtbar & bedienbar), sonst modal
  var curPanel;
  function openDlg(html, onClose, opts) {
    opts = opts || {};
    if(opts.panel && curPanel && curPanel.open) curPanel.close("ok");
    var d = document.createElement("dialog");
    d.className = "tl-dlg";
    d.innerHTML = html;
    document.body.appendChild(d);
    d.addEventListener("close", function(){
      if(onClose) onClose(d.returnValue);
      d.remove();
    });
    if(!opts.inline) {
      // Schliessen per Klick daneben nur, wenn Druecken UND Loslassen auf dem Hintergrund waren -
      // sonst schliesst z.B. ein Groesse-Ziehen, das ausserhalb losgelassen wird, das Fenster
      var downBg = false;
      d.addEventListener("pointerdown", function(e){ downBg = e.target === d && !$("body").hasClass("tl-resizing-dlg"); });
      d.addEventListener("click", function(e){
        if(e.target === d && downBg && Date.now() - gripEnd > 400) d.close("cancel");
        downBg = false;
      });
    }
    $(d).on("click", "[data-close]", function(){ d.close($(this).attr("data-close")); });
    if(opts.inline) {                                   // fest auf der Seite (Einstellungsseite)
      $(d).addClass("tl-inline").appendTo(opts.inline);
      d.setAttribute("open", "");
    } else if(opts.panel) {
      $(d).addClass("tl-panel tl-panel-"+(opts.side || "right"));
      $("body").addClass("tl-panel-open");
      curPanel = d;
      var onKey = function(e){ if(e.key == "Escape") { e.preventDefault(); d.close("cancel"); } };
      document.addEventListener("keydown", onKey);
      d.addEventListener("close", function(){
        document.removeEventListener("keydown", onKey);
        if(curPanel === d) { curPanel = null; $("body").removeClass("tl-panel-open"); }
      });
      d.show ? d.show() : d.setAttribute("open", "");
    } else {
      $(d).addClass("tl-modal");
      if(d.showModal) d.showModal(); else d.setAttribute("open", "");
      dlgGrip(d);
    }
    return d;
  }

  // Fenster an der Ecke unten rechts groesser/kleiner ziehen. Das Fenster ist zentriert: es waechst
  // nach beiden Seiten, darum doppelte Mausstrecke - die Ecke bleibt unter dem Finger.
  function dlgGrip(d) { gripOn(d, true); }
  // center: Fenster ist zentriert (waechst nach beiden Seiten -> doppelte Strecke), sonst bleibt links oben stehen.
  // Bewegung per requestAnimationFrame gebuendelt; Zeiger fest am Griff (Pointer Capture) -> kein Stocken.
  var gripEnd = 0;
  function gripOn(el, center, onSize, minFn) {
    var g = $(T('<div class="tl-dlgrs" title="Gr\u00f6\u00dfe \u00e4ndern" aria-hidden="true" draggable="false"></div>')).appendTo(el), k = center ? 2 : 1;
    // Browser-eigenes Ziehen (Drag&Drop, Textauswahl) wuerde die Zeigerereignisse abbrechen -> "Haken"
    g.on("dragstart mousedown selectstart", function(e){ e.preventDefault(); e.stopPropagation(); });
    g.on("click", function(e){ e.stopPropagation(); });
    // natives Ereignis: FHEMs jQuery 1.11 kennt pointerId/pointerType nicht (waere undefined)
    g[0].addEventListener("pointerdown", function(e){
      if(e.button > 0) return;
      e.preventDefault(); e.stopPropagation();
      var gEl = this, r = el.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY, last = null, raf = 0, pid = e.pointerId;
      try { window.getSelection().removeAllRanges(); } catch(x) {}
      try { gEl.setPointerCapture(pid); } catch(x) {}
      var mn = minFn ? minFn() : { w: 300, h: 200 };
      $(el).addClass("tl-sized");
      $("body").addClass("tl-resizing-dlg");
      var apply = function(){
        raf = 0; if(!last) return;
        var maxW = center ? window.innerWidth - 16 : window.innerWidth - r.left - 8;
        var maxH = center ? window.innerHeight - 16 : window.innerHeight - r.top - 8;
        var w = Math.round(Math.max(mn.w, Math.min(maxW, r.width  + k*(last.x - x0))));
        var h = Math.round(Math.max(mn.h, Math.min(maxH, r.height + k*(last.y - y0))));
        el.style.width = w+"px"; el.style.height = h+"px";
        if(onSize) onSize(w, h);
      };
      // Ereignisse am Fenster (nicht am Griff): kommen auch an, wenn die Zeiger-Bindung verloren geht
      var mv = function(ev){
        if(ev.pointerId !== pid) return;
        if(ev.buttons === 0 && ev.pointerType == "mouse") { up(ev); return; }   // Loslassen verpasst
        last = { x: ev.clientX, y: ev.clientY }; if(!raf) raf = requestAnimationFrame(apply);
      };
      var up = function(ev){
        if(ev && ev.pointerId !== undefined && ev.pointerId !== pid) return;
        window.removeEventListener("pointermove", mv, true); window.removeEventListener("pointerup", up, true);
        window.removeEventListener("pointercancel", up, true); window.removeEventListener("blur", up);
        if(raf) { cancelAnimationFrame(raf); raf = 0; }
        apply();
        try { gEl.releasePointerCapture(pid); } catch(x) {}
        $("body").removeClass("tl-resizing-dlg");
        gripEnd = Date.now();
      };
      window.addEventListener("pointermove", mv, true); window.addEventListener("pointerup", up, true);
      window.addEventListener("pointercancel", up, true); window.addEventListener("blur", up);
    });
  }
  function swatches() {
    return '<div class="tl-preview">'+SWATCHES.map(function(c){
      return '<button type="button" class="tl-sw" data-col="'+c+'" style="background:'+c+'" title="'+c+'"></button>';
    }).join("")+'</div>';
  }

  // ---------------------------------------------------------------- Tile editor
  function editTile(tr) {
    var dev = tr.attr("data-dev");
    var old = cfg.t[dev] ? $.extend({}, cfg.t[dev]) : undefined, oldHid = isHid(dev);
    var c = old || {};
    var orig = tr.find("td.tl-head a[href*='detail=']").first().data("tlOrig") || dev;
    var cmdsVal = c.cmds === undefined ? "" : (c.cmds ? "1" : "0");
    var rc = tr[0].getBoundingClientRect();
    var side = (rc.left + rc.width/2) > window.innerWidth/2 ? "left" : "right";

    var d = openDlg(
      '<form method="dialog" class="tl-form">'+
        T('<header><div><h3>Kachel bearbeiten</h3><div class="tl-sub">')+esc(dev)+'</div></div>'+
          T('<button type="button" class="tl-x" data-close="cancel" aria-label="Schlie\u00dfen">')+ic("x")+'</button></header>'+
        T('<label>Titel<input name="title" value="')+esc(c.title)+'" placeholder="'+esc(orig)+'"></label>'+
        T('<label>Icon <small>FHEM-Icon (z.B. light_light, hue_room_garage) oder Emoji</small>')+
          '<input name="icon" value="'+esc(c.icon)+'" placeholder="'+esc(orig.charAt(0).toUpperCase())+'"></label>'+
        '<div class="tl-hint" data-ichint>'+(tr.attr("data-missing-icon") ?
          T('FHEM findet das Icon \u201e')+esc(tr.attr("data-missing-icon"))+T('\u201c aus dem Attribut <i>icon</i> nicht.') : '')+'</div>'+
        '<div class="tl-row">'+
          T('<label>Akzentfarbe<input type="color" name="color" value="')+esc(c.color || document.documentElement.style.getPropertyValue("--tl-accent") || cfg.s.accent)+'"></label>'+
          '<label class="tl-chk"><input type="checkbox" name="usecolor"'+(c.color ? " checked" : "")+T('> eigene Farbe</label>')+
        '</div>'+
        swatches()+
        dashFields(dev)+
        T('<label>Gruppe<select name="grp">')+allGroups().map(function(g){
            return '<option value="'+esc(g.k)+'">'+esc(g.n)+'</option>'; }).join("")+
          T('<option value="__new">+ neue Gruppe \u2026</option></select></label>')+
        '<label class="tl-chk"><input type="checkbox" name="hidden"'+(isHid(dev) ? " checked" : "")+
          T('> Kachel in diesem Raum ausblenden <small>(nur beim Bearbeiten sichtbar)</small></label>')+
        '<label class="tl-chk"><input type="checkbox" name="su"'+(getSu(dev) ? " checked" : "")+
          T('> unter die vorige Kachel stapeln <small>(Desktop; oder beim Ziehen unteres Drittel einer Kachel)</small></label>')+
        (isMobile() ? '' : '<label class="tl-chk"><input type="checkbox" name="nr"'+(rowStartOf(tr[0]) ? " checked" : "")+
          (tr.prevAll("tr.tl-tile:visible").not(".tl-hidden").length ? "" : " disabled")+
          T('> in neuer Reihe beginnen <small>(Kachel wandert in die n\u00e4chste Reihe, ohne Stapeln)</small></label>'))+
        T('<div class="tl-field"><span class="tl-lh">Breite<b data-o="w"></b></span>')+
          '<div class="tl-row tl-mid"><input type="range" name="w" min="'+MINW+'" max="'+MAXW+'" step="0.25" value="'+(c.w || 1)+T('" aria-label="Breite">')+
          '<label class="tl-chk tl-auto"><input type="checkbox" name="wauto"'+(!c.g && (c.wa || !c.w) ? " checked" : "")+'> auto</label></div>'+
          T('<div class="tl-sub">auto: Kachel f\u00fcllt die Reihe mit auf. Ohne auto: genau diese Breite, wird nicht gestreckt; ganz rechts = ganze Reihe (Handy: halb/ganz).</div></div>')+
        T('<div class="tl-field"><span class="tl-lh">H\u00f6he<b data-o="h"></b></span>')+
          '<div class="tl-row tl-mid"><input type="range" name="h" min="'+minContentH(tr[0])+'" max="'+MAXH+'" step="1" value="'+
            (c.h || Math.round(tr[0].offsetHeight) || cfg.s.rowh)+T('" aria-label="H\u00f6he">')+
          '<label class="tl-chk tl-auto"><input type="checkbox" name="hauto"'+(c.h ? "" : " checked")+'> auto</label></div></div>'+
        (tr.find("td:not(.tl-head) table").length ?
          (tr.hasClass("tl-rg") ?
            T('<label>Tabelle in der Kachel (readingsGroup)<select name="tbl">')+
              T('<option value="">automatisch (Spalten nach Breite)</option><option value="list">immer untereinander</option>')+
              T('<option value="grid">nebeneinander (Felder)</option></select></label>') :
            T('<label>Tabelle in der Kachel (z.B. DOIF uiTable)<select name="tbl">')+
              T('<option value="">untereinander (Liste)</option>')+
              T('<option value="grid">nebeneinander (Raster)</option></select></label>')) : '')+
        T('<label>Auf dem Handy<select name="mw">')+
          T('<option value="">Standard (')+T(MWTXT[cfg.s.mw || ""])+')</option>'+
          '<option value="half">'+T(MWTXT.half)+'</option><option value="full">'+T(MWTXT.full)+'</option></select></label>'+
        T('<label>Breiter Inhalt <small class="tl-prof">(')+(prof == "m" ? T("nur Handy/Tablet") : T("nur Desktop"))+')</small><select name="fit">'+
          T('<option value="">Standard (')+T(FITTXT[cfg.s.fit])+')</option>'+
          (cfg.s.fit == "fit" ? "" : '<option value="fit">'+T(FITTXT.fit)+'</option>')+   // Best Fit nur einmal: als Standard, sonst einzeln
          '<option value="scroll">'+T(FITTXT.scroll)+'</option>'+
          '<option value="clip">'+T(FITTXT.clip)+'</option><option value="scale">'+T(FITTXT.scale)+'</option></select></label>'+
        T('<label>Befehle/Schalter<select name="cmds">')+
          T('<option value="">Standard (')+(cfg.s.cmds ? T("anzeigen") : T("ausblenden"))+')</option>'+
          T('<option value="1">anzeigen</option><option value="0">ausblenden</option></select></label>')+
        T('<div class="tl-field"><span class="tl-lh">Weitere Werte<small>Ger\u00e4t leer = dieses Ger\u00e4t</small></span>')+
          '<div class="tl-hrows">'+rdList(dev).map(function(h){ return hdrRow(h, dev); }).join("")+'</div>'+hdrLists()+
          T('<button type="button" class="tl-btn" data-hadd>+ Wert hinzuf\u00fcgen</button></div>')+
        actFields(tr, c)+
        T('<label>Eingeschaltet hervorheben (blau)<select name="hl">')+
          T('<option value="">Standard (')+(cfg.s.onhl !== false ? T("ja") : T("nein"))+')</option>'+
          T('<option value="1">ja</option><option value="0">nein</option></select></label>')+
        '<label class="tl-chk"><input type="checkbox" name="big"'+(c.big ? " checked" : "")+T('> Status gro\u00df anzeigen</label>')+
        '<div class="tl-row">'+
          '<button type="button" class="tl-btn" data-mv="-1">'+ic("left")+T(' nach vorne</button>')+
          T('<button type="button" class="tl-btn" data-mv="1">nach hinten ')+ic("right")+'</button></div>'+
        T('<div class="tl-row tl-mid"><button type="button" class="tl-btn" data-tdbg><span>Debug kopieren</span></button>')+
          T('<div class="tl-sub">f\u00fcrs Forum, enth\u00e4lt Ger\u00e4tenamen und Werte dieser Kachel</div></div>')+
        '<hr><footer>'+
          T('<button type="button" class="tl-btn tl-danger" data-reset>Zur\u00fccksetzen</button>')+
          '<a class="tl-btn" href="'+root()+'?detail='+encodeURIComponent(dev)+T('">Ger\u00e4t</a>')+
          '<span class="tl-sp"></span>'+
          T('<button type="button" class="tl-btn" data-close="cancel">Abbrechen</button>')+
          T('<button type="submit" class="tl-btn tl-primary" value="ok">Speichern</button>')+
        '</footer>'+
      '</form>',
      function(rv){
        tr.removeClass("tl-cur");
        if(rv == "ok" || rv == "reset") {
          save();
          if(rdList(dev).some(function(h){ return h.d; })) { clearTimeout(hdrT); hdrT = setTimeout(hdrLoad, 100); }   // andere Geraete anmelden
          return;
        }
        if(old) cfg.t[dev] = old; else delete cfg.t[dev];      // Abbrechen
        setHid(dev, oldHid);
        applyTile(tr); relayout();
      }, { panel:true, side:side });

    $(d).on("click", "[data-tdbg]", function(){ dbgCopy(dbgTile(tr[0]), dev, $(this).children("span")); });
    tr.addClass("tl-cur");
    if(window.innerWidth <= 700) {                              // Handy: Kachel oben zeigen
      var r2 = tr[0].getBoundingClientRect();
      window.scrollBy({ top: r2.top - ($("#hdr").outerHeight() || 60) - 10, behavior: "smooth" });
    }

    var f = d.querySelector("form");
    f.cmds.value = cmdsVal;
    f.fit.value = (c.fit == "fit" && cfg.s.fit == "fit") ? "" : (c.fit || "");   // Best Fit = Standard-Eintrag
    f.hl.value = c.hl === undefined ? "" : (c.hl ? "1" : "0");
    var showActNow = function(){
      var r = f.actmode.value == "rule" ? $.trim(f.actr.value) : (ruleOf(tr) || {}).r;
      var v = r ? rv(dev, r) : undefined;
      $(f).find("[data-actnow]").text(r ? (r+" = "+(v === undefined ? "?" : v)+"  \u2192  "+
        (tr.hasClass("tl-on") ? T("aktiv") : T("nicht aktiv"))) : (tr.hasClass("tl-on") ? T("aktiv") : T("nicht aktiv")));
      if(r && v === undefined) {                                     // Wert nachladen
        var one = {}; one[dev] = {}; one[dev][r] = 1;
        fwReadings(one, function(R){
          if(R[dev] && R[dev][r] !== undefined) { setRv(dev, r, R[dev][r]); tr.data("tlUpd")(); showActNow(); }
        });
      }
    };
    $(f).find(".tl-actrule").toggle(f.actmode.value == "rule");
    showActNow();
    f.mw.value  = c.mw  || "";
    bindDashFields(f, dev, tr);
    f.grp.value = tr.closest("tbody").attr("data-grp");
    $(f.grp).on("change", function(e){
      e.stopPropagation();
      if(f.grp.value == "__new") {
        groupDlg(null, function(k){
          if(k) { $(f.grp).find("option[value=__new]").before($('<option>').val(k).text(grpName(k))); moveToGroup(tr, k); }
          f.grp.value = tr.closest("tbody").attr("data-grp");
        });
        return;
      }
      moveToGroup(tr, f.grp.value);
      setTimeout(function(){ tr[0].scrollIntoView({ block:"nearest", behavior:"smooth" }); }, 60);
    });
    if(f.tbl) f.tbl.value = c.tbl || "";

    // Breite als Text, wie an der Kachel beim Ziehen: "415 px (1/4)", am Handy halbe/ganze Breite
    var wTxt = function(){
      if(f.wauto.checked) return "auto";
      var W = ($(".tl-groups")[0] || document.body).clientWidth, gap = +cfg.s.gap, g = !wTouched && (cfg.t[dev] || {}).g, w = +f.w.value;
      if(isMobile()) return T(tr[0].offsetWidth > W*.75 ? "ganze Breite" : "halbe Breite");
      if(!g && w >= MAXW) g = GRID;
      return Math.round(g ? g/GRID*(W + gap) - gap : Math.min(W, w*cfg.s.min + (w - 1)*gap))+" px"+(G_NICE[g] ? " ("+T(G_NICE[g])+")" : "");
    };
    // Hoehe: braucht der Inhalt mehr als eingestellt, steht das dabei (nach dem Anordnen gemessen)
    var hT = null, hTxt = function(late){
      if(f.hauto.checked) return "auto";
      if(late !== true) { clearTimeout(hT); hT = setTimeout(function(){ if(d.isConnected) $(f).find("b[data-o=h]").text(hTxt(true)); }, 700); }
      var real = tr[0].offsetHeight;
      return f.h.value+" px"+(late === true && real > +f.h.value + 4 && !tr.hasClass("tl-hold") ? " ("+T("Inhalt braucht")+" "+real+" px)" : "");
    };
    // Kachel am Griff gezogen, waehrend der Editor offen ist: "auto" aus, Regler auf die neuen Werte
    var fromDrag = function(){
      var n = cfg.t[dev] || {};
      wTouched = false;
      f.wauto.checked = !n.g && (n.wa || !n.w);
      if(n.w || n.g) f.w.value = n.w || (tr[0].offsetWidth + +cfg.s.gap)/(+cfg.s.min + +cfg.s.gap);
      f.hauto.checked = !n.h;
      f.h.value = n.h || Math.round(tr[0].offsetHeight);
      f.mw.value = n.mw || "";
      $(f).find("b[data-o=w]").text(wTxt());
      $(f).find("b[data-o=h]").text(hTxt());
    };
    tr.on("tlsized.tled", function(){ setTimeout(fromDrag, 60); });
    d.addEventListener("close", function(){ tr.off("tlsized.tled"); });
    if(c.g) f.w.value = (tr[0].offsetWidth + +cfg.s.gap)/(+cfg.s.min + +cfg.s.gap);
    var wTouched = false;
    $(f.w).add(f.wauto).on("input change", function(){ wTouched = true; });
    var read = function(){
      var n = {}, v;
      if((v = $.trim(f.title.value))) n.title = v;
      if((v = $.trim(f.icon.value)))  n.icon  = v;
      if(f.usecolor.checked) n.color = f.color.value;
      v = +f.w.value;
      if(!f.wauto.checked) n.w = v;
      var cg = (cfg.t[dev] || {}).g;                          // aktueller Stand (Ziehen bei offenem Editor)
      if(cg && !wTouched) { n.g = cg; delete n.w; }           // Rasterbreite bleibt, bis Breite geaendert
      if((cfg.t[dev] || {}).cg) n.cg = cfg.t[dev].cg;         // Breite des Stapels gehoert zur ersten Kachel
      if(!f.hauto.checked) n.h = +f.h.value;
      $(f).find("b[data-o=w]").text(wTxt());
      $(f).find("b[data-o=h]").text(hTxt());
      if(f.cmds.value !== "") n.cmds = f.cmds.value == "1";
      if(f.fit.value) n.fit = f.fit.value;
      if(f.mw.value)  n.mw  = f.mw.value;
      if(f.tbl && f.tbl.value) n.tbl = f.tbl.value;
      if(f.big.checked)    n.big = true;
      if(f.hl.value !== "") n.hl = f.hl.value == "1";
      if(f.actmode.value == "rule" && $.trim(f.actr.value))
        n.act = { r:$.trim(f.actr.value), op:f.actop.value, v:$.trim(f.actv.value) };
      else if(f.actmode.value == "status") n.act = { off:true };
      var rd = hdrRead(f, dev).filter(function(h){ return h.r; });
      rd.forEach(function(h){
        var x = (rdVals[h.d] || {})[h.r];
        if(x !== undefined && rv(h.d, h.r) === undefined) setRv(h.d, h.r, x);
        if(h.d == dev) delete h.d;                             // eigenes Geraet: nicht mitspeichern
      });
      if(rd.length) n.rd = rd;
      $(f).find(".tl-actrule").toggle(f.actmode.value == "rule");
      showActNow();
      setHid(dev, f.hidden.checked);
      if(c.hidden) n.hidden = true;                             // Altbestand (gilt in anderen Raeumen)
      setSu(dev, f.su.checked);
      if(f.nr && !f.nr.disabled && f.nr.checked != f.nr.defaultChecked && !f.nr._tlDone) {
        // Reihen so festhalten, wie sie stehen; diese Kachel beginnt (nicht mehr) eine Reihe
        var ntb = tr.closest("tbody")[0];
        snapRows(ntb);
        var nm = cfg.rs[room] = cfg.rs[room] || {};
        if(f.nr.checked) nm[dev] = 1; else delete nm[dev];
        normRows(ntb);
        f.nr.defaultChecked = f.nr.checked;
      }
      resetTileCols();
      if($.isEmptyObject(n)) delete cfg.t[dev]; else cfg.t[dev] = n;
      keepInView(tr[0], function(){ applyTile(tr); relayout(true); });   // Live-Vorschau, Kachel bleibt im Blick
      setTimeout(function(){ dropHold(tr[0]); }, 0);            // Aenderung von Hand: Hoehe sofort, nicht erst nach der Zappel-Bremse
    };
    var chkIcon = function(){
      var v = $.trim(f.icon.value), hint = $(f).find("[data-ichint]");
      if(!v || !/^[\w.\-]+(@.*)?$/.test(v)) { hint.text(""); return; }
      var img = new Image();
      img.onload  = function(){ if(f.icon.value.trim() == v) hint.text(""); };
      img.onerror = function(){ if(f.icon.value.trim() == v) hint.text(T("Icon \u201e")+v+T("\u201c gibt es in deinem FHEM nicht (iconPath).")); };
      img.src = root()+"/icons/"+encodeURIComponent(v.replace(/@.*/, ""));
    };
    $(f.icon).on("change blur", chkIcon);
    if(c.icon) chkIcon();
    $(f.h).on("input", function(){ f.hauto.checked = false; });
    $(f.w).on("input", function(){ f.wauto.checked = false; });
    var rdVals = {};                                          // aktuelle Werte je Geraet (fuer die Vorschau)
    bindHdrSettings(f, function(){ read(); }, dev, function(R, d){ rdVals[d] = R; read(); });
    $(f).on("input change", read);
    $(f).find("b[data-o=w]").text(wTxt());
    $(f).find("b[data-o=h]").text(hTxt());
    $(f.color).on("input", function(){ f.usecolor.checked = true; });
    $(f).on("click", ".tl-sw", function(){
      f.color.value = $(this).attr("data-col"); f.usecolor.checked = true; read();
    });
    $(f).on("click", "[data-mv]", function(){ moveTile(tr, +$(this).attr("data-mv")); });
    $(f).on("click", "[data-reset]", function(){
      delete cfg.t[dev]; applyTile(tr); relayout(); d.close("reset");
    });
  }

  // ---------------------------------------------------------------- Einstellungen: Werte in der Kopfzeile
  var HICONS = [
    ["Energie", {"h-pv":"PV / Solar", "h-grid":"Stromnetz", "m-bolt":"Strom / Leistung", "m-battery":"Batterie", "h-charge":"Batterie l\u00e4dt", "h-wallbox":"Wallbox", "h-car":"Auto", "h-plug":"Steckdose", "h-gas":"Gas", "h-euro":"Kosten"}],
    ["Klima & Wasser", {"h-temp":"Temperatur", "h-drop":"Feuchte / Wasser", "m-flame":"Heizung", "h-radiator":"Heizk\u00f6rper", "h-heatpump":"W\u00e4rmepumpe", "h-boiler":"Warmwasserspeicher", "h-fan":"L\u00fcfter", "h-snow":"K\u00fchlen / Frost", "h-tap":"Wasserhahn", "m-bath":"Bad", "h-pool":"Pool"}],
    ["Wetter", {"w-sun":"Sonne", "w-moon":"Mond", "w-pcloud":"Heiter bis wolkig", "w-cloud":"Wolke / CO2", "w-rain":"Regen", "w-snow":"Schnee", "w-storm":"Gewitter", "w-fog":"Nebel", "h-wind":"Wind", "h-umbrella":"Regenschirm", "h-sunrise":"Sonnenaufgang", "h-sunset":"Sonnenuntergang"}],
    ["Haus & Sicherheit", {"m-home":"Haus", "m-door":"T\u00fcr", "m-window":"Fenster", "h-blind":"Rollo", "h-garage":"Garage", "h-lock":"Schloss", "h-shield":"Alarmanlage", "h-smoke":"Warnung / Rauch", "h-motion":"Bewegung", "h-camera":"Kamera", "m-bell":"Klingel", "m-bulb":"Licht"}],
    ["Ger\u00e4te & Garten", {"m-washer":"Waschmaschine", "m-pot":"Kochen", "m-monitor":"Bildschirm", "h-music":"Musik", "h-vacuum":"Saugroboter", "h-mower":"M\u00e4hroboter", "m-leaf":"Pflanze", "h-tree":"Baum", "m-cpu":"System", "h-server":"Server", "h-wifi":"WLAN", "m-radio":"Funk"}],
    ["Alltag & Werte", {"h-user":"Person", "h-pet":"Haustier", "h-heart":"Gesundheit", "h-trash":"M\u00fcll", "h-mail":"Post", "h-calendar":"Kalender", "h-phone":"Telefon", "h-clock":"Zeit", "h-up":"Hoch", "h-down":"Runter", "m-gauge":"Druck / Messwert", "m-activity":"Aktivit\u00e4t", "m-chart":"Verlauf"}]
  ];
  // Vorschlag fuer Icon und Einheit nach dem Reading-Namen (nur wenn beides noch leer ist)
  var HGUESS = [
    [/temp|^tt/i, "h-temp", "\u00b0C"], [/(^|[_.-])soc($|[_.-])|ladezustand/i, "m-battery", "%"],
    [/(pv|solar).*(energy|energie|total|kwh|ertrag|yield)/i, "h-pv", "kWh"], [/^pv|solar|photovolt|sun_?power/i, "h-pv", "W"],
    [/(grid|netz|einspeis|bezug).*(power|leistung)|(power|leistung).*(grid|netz)/i, "h-grid", "W"],
    [/humid|feucht/i, "h-drop", "%"], [/batter|^soc/i, "m-battery", "%"],
    [/energy|energie|total|kwh/i, "h-plug", "kWh"], [/power|leistung|consumption|watt/i, "m-bolt", "W"],
    [/wind/i, "h-wind", "km/h"], [/press|luftdruck/i, "m-gauge", "hPa"], [/rain|regen/i, "w-rain", "mm"],
    [/co2/i, "w-cloud", "ppm"], [/lumi|illum|bright|lux/i, "w-sun", "lx"], [/volt|spannung/i, "m-bolt", "V"]
  ];
  // dev gesetzt = Zeile im Kachel-Editor (Geraet leer = dieses, keine Meldung)
  function hdrRow(h, dev) {
    var inp = function(k, ph, lbl, list){
      return '<input type="text" data-h="'+k+'" value="'+esc(h[k])+'" placeholder="'+ph+'" aria-label="'+lbl+'"'+
             (list ? ' list="'+list+'"' : '')+' autocomplete="off" autocapitalize="off" spellcheck="false">';
    };
    return '<div class="tl-hrow'+'" data-i="'+esc(h.i)+'">'+
      T('<button type="button" class="tl-hib" data-hpick title="Icon w\u00e4hlen" aria-label="Icon w\u00e4hlen" aria-expanded="false">')+(hdrIcon(h.i) || ic("m-plus"))+'</button>'+
      (dev ? inp("d", esc(dev), T("Ger\u00e4t"), "tl-hdevs")+inp("r", T("z.B. temperature"), "Reading", "tl-hrds") :
             inp("d", T("Ger\u00e4t"), T("Ger\u00e4t"), "tl-hdevs")+inp("r", "Reading (state)", "Reading", "tl-hrds"))+
      '<div class="tl-hrow2">'+inp("l", "Name", T("Beschriftung"))+inp("u", T("Einheit"), T("Einheit"), "tl-hunits")+
        T('<select data-h="n" aria-label="Nachkommastellen" title="Nachkommastellen (auto = wie im Reading)">')+
          [["", "auto"], ["0", "0"], ["1", T("0,0")], ["2", T("0,00")]].map(function(o){
            return '<option value="'+o[0]+'"'+(String(h.n === undefined ? "" : h.n) == o[0] ? " selected" : "")+'>'+o[1]+'</option>'; }).join("")+'</select>'+
        T('<button type="button" class="tl-x tl-hup" data-hmv="-1" title="nach vorne" aria-label="nach vorne">')+ic("h-up")+'</button>'+
        T('<button type="button" class="tl-x" data-hmv="1" title="nach hinten" aria-label="nach hinten">')+ic("h-down")+'</button>'+
        T('<button type="button" class="tl-x tl-hdel" data-hdel title="Entfernen" aria-label="Entfernen">')+ic("h-del")+'</button></div>'+
      (dev ? '' : '<button type="button" class="tl-hrb" data-hrule aria-expanded="false">'+ic("m-bell")+'<span></span></button>'+
      '<div class="tl-hal" hidden>'+
        T('<select data-h="al" aria-label="Stufe">')+[["", T("keine Meldung")], ["info", "Info"], ["warn", T("Warnung")], ["alarm", T("Alarm (quittieren)")]].map(function(o){
          return '<option value="'+o[0]+'"'+((h.al || "") == o[0] ? " selected" : "")+'>'+o[1]+'</option>'; }).join("")+'</select>'+
        '<div class="tl-hal2">'+
          T('<span>wenn Wert</span><select data-h="ao" aria-label="Vergleich">')+Object.keys(OPS).map(function(o){
            return '<option value="'+esc(o)+'"'+((h.ao || "=") == o ? " selected" : "")+'>'+esc(T(OPS[o]))+'</option>'; }).join("")+'</select>'+
          inp("av", T("z.B. open oder 20"), T("Vergleichswert"))+
          '<span>Text</span>'+inp("at", T("z.B. Fenster Bad offen"), T("Text der Meldung")).replace("<input", '<input class="tl-hw"')+
          T('<span>erst nach</span><input type="number" min="0" max="1440" step="1" data-h="am" value="')+esc(h.am)+T('" placeholder="0" aria-label="Minuten"><span>Minuten</span>')+
          '<label class="tl-chk"><input type="checkbox" data-h="ah"'+(h.ah ? " checked" : "")+T('> nur bei Meldung anzeigen</label>')+
          '<label class="tl-chk tl-hala"><input type="checkbox" data-h="as"'+(h.as ? " checked" : "")+T('> mit Ton')+
            T('<button type="button" class="tl-btn tl-mini" data-altest>Testen</button></label>')+
        '</div></div>')+
      T('<div class="tl-hpick" hidden><div class="tl-hgrid"><button type="button" data-hi="" title="kein Icon">\u2013</button>')+
        HICONS.map(function(g){ return '<span class="tl-hgh">'+esc(T(g[0]))+'</span>'+Object.keys(g[1]).map(function(k){
          return '<button type="button" data-hi="'+k+'" title="'+esc(T(g[1][k]))+'" aria-label="'+esc(T(g[1][k]))+'">'+ic(k)+'</button>'; }).join(""); }).join("")+'</div>'+
        '<input type="text" class="tl-ls" data-hown value="'+(h.i && !P.hasOwnProperty(h.i) ? esc(h.i) : '')+T('" placeholder="oder FHEM-Icon / Emoji, z.B. temp_outside" aria-label="FHEM-Icon oder Emoji">')+
        '<div class="tl-hint" data-hhint></div></div></div>';
  }
  function hdrLists() {
    return '<datalist id="tl-hdevs"></datalist><datalist id="tl-hrds"></datalist><datalist id="tl-hunits">'+
        ["\u00b0C","%","W","kW","kWh","V","A","km/h","m/s","hPa","mm","lx","ppm","\u20ac","l","m\u00b3","min"].map(function(u){ return '<option value="'+u+'">'; }).join("")+'</datalist>';
  }
  function hdrSettings(s) {
    return T('<div class="tl-field"><span class="tl-lh">Eigene Werte<small>beliebige Readings, sofort gespeichert</small></span>')+
      '<div class="tl-hrows">'+($.isArray(s.hdr) ? s.hdr : []).map(hdrRow).join("")+'</div>'+
      hdrLists()+
      T('<button type="button" class="tl-btn" data-hadd>+ Wert hinzuf\u00fcgen</button>')+
      ($("body").attr("longpoll") == "0" ? T('<div class="tl-hint" style="margin-top:0">An diesem FHEMWEB ist longpoll abgeschaltet \u2013 die Werte aktualisieren sich nur beim Laden der Seite.</div>') : '')+
      '</div>';
  }
  function hdrRead(f, dev) {                              // dev: gilt fuer Zeilen ohne Geraet (Kachel-Editor)
    return $(f).find(".tl-hrow").map(function(){
      var o = {}, i = this.getAttribute("data-i");
      $(this).find("[data-h]").each(function(){ var v = this.type == "checkbox" ? (this.checked ? "1" : "") : $.trim(this.value); if(v !== "") o[this.getAttribute("data-h")] = v; });
      if(i) o.i = i;
      if(!o.d && dev) o.d = dev;
      if(!o.al) ["ao","av","at","am","ah","as"].forEach(function(k){ delete o[k]; });
      return o.d ? o : null;                               // ohne Geraet: Zeile (noch) nicht speichern
    }).get();
  }
  // dev, onVals: nur im Kachel-Editor (siehe hdrRow); onVals bekommt { Reading:Wert } des Geraets
  function bindHdrSettings(f, read, dev, onVals) {
    var devsDone = false, rdDev = null;
    var setIcon = function(row, i){
      row.attr("data-i", i).find("[data-hpick]").html(hdrIcon(i) || ic("m-plus"));
      row.find("[data-hi]").removeClass("active").filter(function(){ return this.getAttribute("data-hi") == i; }).addClass("active");
    };
    // Meldung: Zusammenfassung auf dem Knopf, Felder je nach Stufe
    var ruleSum = function(row){
      var g = function(k){ return $.trim(row.find("[data-h="+k+"]").val() || ""); }, al = g("al");
      row.find(".tl-hal2").prop("hidden", !al); row.find(".tl-hala").prop("hidden", al != "alarm");
      row.find("[data-hrule]").attr("data-lv", al).children("span").last().text(!al ? T("Meldung einrichten") :
        { info:"Info", warn:T("Warnung"), alarm:"Alarm" }[al]+(g("av") ? T(", wenn ")+T(OPS[g("ao")])+" "+g("av")+(+g("am") ? T(" (nach ")+g("am")+" min)" : "") : T(": Wert fehlt noch")));
    };
    $(f).find(".tl-hrow").each(function(){ ruleSum($(this)); });
    $(f).on("input change", ".tl-hal [data-h]", function(){ ruleSum($(this).closest(".tl-hrow")); });
    $(f).on("click", "[data-hrule]", function(){
      var p = $(this).next(".tl-hal"), open = p.prop("hidden");
      p.prop("hidden", !open); $(this).attr("aria-expanded", String(open));
    });
    $(f).on("click", "[data-altest]", function(e){
      e.preventDefault();
      var row = $(this).closest(".tl-hrow"), g = function(k){ return $.trim(row.find("[data-h="+k+"]").val() || ""); };
      alTestE = { id:"test", t:alNow(), h:{ d:g("d") || "Test", l:g("l"), at:g("at"), i:row.attr("data-i"), as:row.find("[data-h=as]").prop("checked") } };
      alReady = true; alSince = alSince || {}; hdrDraw();
    });
    $(f).on("click", "[data-hadd]", function(){
      var nr = $(hdrRow({}, dev)); ruleSum(nr);
      nr.appendTo($(f).find(".tl-hrows")).find(dev ? "[data-h=r]" : "[data-h=d]").trigger("focus");
    });
    $(f).on("click", "[data-hdel]", function(){ $(this).closest(".tl-hrow").remove(); read(); });
    $(f).on("click", "[data-hmv]", function(){
      var row = $(this).closest(".tl-hrow");
      if($(this).attr("data-hmv") == "1") row.next().after(row); else row.prev().before(row);
      read();
    });
    $(f).on("click", "[data-hpick]", function(){
      var p = $(this).closest(".tl-hrow").find(".tl-hpick"), open = p.prop("hidden");
      $(f).find(".tl-hpick").prop("hidden", true); $(f).find("[data-hpick]").attr("aria-expanded", "false");
      p.prop("hidden", !open); $(this).attr("aria-expanded", String(open));
      setIcon($(this).closest(".tl-hrow"), $(this).closest(".tl-hrow").attr("data-i"));
    });
    $(f).on("click", "[data-hi]", function(){
      var row = $(this).closest(".tl-hrow");
      row.find("[data-hown]").val(""); row.find("[data-hhint]").text("");
      setIcon(row, $(this).attr("data-hi"));
      row.find(".tl-hpick").prop("hidden", true); row.find("[data-hpick]").attr("aria-expanded", "false");
      read();
    });
    $(f).on("change", "[data-hown]", function(){
      var row = $(this).closest(".tl-hrow"), v = $.trim(this.value), hint = row.find("[data-hhint]").text("");
      setIcon(row, v); read();
      if(!/^[\w.\-]+(@.*)?$/.test(v) || P.hasOwnProperty(v)) return;
      var img = new Image();
      img.onerror = function(){ if(row.attr("data-i") == v) hint.text(T("Icon \u201e")+v+T("\u201c gibt es in deinem FHEM nicht (iconPath).")); };
      img.src = root()+"/icons/"+encodeURIComponent(v.replace(/@.*/, ""));
    });
    // Vorschlaege erst holen, wenn sie gebraucht werden
    $(f).on("focusin", ".tl-hrow [data-h=d]", function(){
      if(devsDone) return;
      devsDone = true;
      fwQuery('join(" ",sort grep{!$defs{$_}{TEMPORARY}&&!IsIgnored($_)}keys %defs)', function(txt){
        if(!/^[\w. ]+$/.test(txt)) { devsDone = false; return; }
        $(f).find("#tl-hdevs").html(txt.split(" ").map(function(n){ return '<option value="'+n+'">'; }).join(""));
      });
    });
    var rowDev = function(el){ return $.trim($(el).closest(".tl-hrow").find("[data-h=d]").val()) || dev || ""; };
    $(f).on("focusin", ".tl-hrow [data-h=r]", function(){ loadRds(rowDev(this)); });
    if(dev) $(f).on("change", ".tl-hrow [data-h=d]", function(){ loadRds(rowDev(this)); });
    var loadRds = function(dev){
      if(dev == rdDev) return;
      rdDev = dev;
      var dl = $(f).find("#tl-hrds").empty();
      if(!/^[\w.]+$/.test(dev)) return;
      fwQuery('toJSON({map{($_=>"".ReadingsVal("'+dev+'",$_,""))}keys %{($defs{"'+dev+'"}||{})->{READINGS}||{}}})', function(data){
        if(rdDev != dev) return;
        try {
          var R = JSON.parse(data);
          dl.html(Object.keys(R).sort().map(function(r){
            return '<option value="'+esc(r)+'" label="'+esc(r+" = "+R[r].slice(0, 40))+'">'; }).join(""));
          if(onVals) onVals(R, dev);
        } catch(e) { rdDev = null; }
      });
    };
    $(f).on("change", ".tl-hrow [data-h=r]", function(){
      var row = $(this).closest(".tl-hrow"), v = this.value, u = row.find("[data-h=u]");
      if(row.attr("data-i") || u.val()) return;
      HGUESS.some(function(g){ if(!g[0].test(v)) return false; u.val(g[2]); setIcon(row, g[1]); return true; });
      read();
    });
  }

  // ---------------------------------------------------------------- Global settings
  function editSettings() {
    var inl = setBox && setBox.closest("body").length ? setBox : null;
    if(inl) inl.children("dialog").each(function(){ this.remove(); });   // neu aufbauen
    var old = $.extend({}, cfg.s), s = cfg.s;
    // kleiner Knopf "auf Standard" neben jedem Regler
    var rst = function(k){
      return '<button type="button" class="tl-rst" data-rst="'+k+T('" title="Auf Standard zur\u00fccksetzen" ')+
             T('aria-label="Auf Standard zur\u00fccksetzen">')+ic("reset")+'</button>';
    };
    var range = function(name, label, min, max, step){
      return '<div class="tl-field"><span class="tl-lh">'+label+
               '<span class="tl-lhr"><b data-v="'+name+'">'+s[name]+'px</b>'+rst(name)+'</span></span>'+
             '<input type="range" name="'+name+'" min="'+min+'" max="'+max+'" step="'+step+'" value="'+s[name]+'"></div>';
    };
    // Zeile: kleine Beschriftung | Regler | (Haken) | Wert | Reset
    var row = function(lbl, input, extra, val, k){
      return '<div class="tl-rr"><span class="tl-rl">'+lbl+'</span>'+input+(extra || '')+
             (val !== undefined ? '<b class="tl-rv">'+val+'</b>' : '')+rst(k)+'</div>';
    };
    var hue = function(name, v, lbl){
      return '<input type="range" class="tl-hue" name="'+name+'" min="0" max="360" step="1" value="'+v+'" aria-label="'+lbl+'">';
    };
    // Schriftfarbe: Farbwahl + Schnellfarben + "auto"
    var txPick = function(name, v, cols){
      var def = name == "txd" ? "#e7e9ee" : "#1b2130";
      return '<input type="color" name="'+name+'" value="'+esc(v || def)+T('" aria-label="Schriftfarbe">')+
             '<div class="tl-preview">'+cols.map(function(c){
               return '<button type="button" class="tl-sw" data-tx="'+name+'" data-col="'+c+'" style="background:'+c+'" title="'+c+'"></button>';
             }).join("")+'</div>'+
             '<label class="tl-chk tl-auto"><input type="checkbox" name="'+name+'auto"'+(!v ? " checked" : "")+'> auto</label>';
    };
    var sec = function(t){ return '<div class="tl-sec">'+t+'</div>'; };
    var swi = function(k, t, sub){
      return '<label class="tl-switch"><input type="checkbox" name="'+k+'"'+(s[k] ? " checked" : "")+'>'+
        '<span class="tl-swk" aria-hidden="true"></span><span class="tl-swt"><b>'+t+'</b><small>'+sub+'</small></span></label>';
    };
    var chk = function(k, label, def){
      return '<label class="tl-chk"><input type="checkbox" class="tl-ls" data-ls="'+k+'"'+
             (lsb(k, !!def) ? " checked" : "")+'> '+label+'</label>';
    };
    var hlp = s.hlp == null ? 10 : s.hlp;
    var d = openDlg(
      '<form method="dialog" class="tl-form">'+
        T('<header><div><h3>Design</h3><div class="tl-sub">gilt f\u00fcr ')+esc(webName || T("dieses FHEMWEB"))+'</div></div>'+
          T('<button type="button" class="tl-x" data-close="cancel" aria-label="Schlie\u00dfen">')+ic("x")+'</button></header>'+

        sec("Sprache / Language")+T('<label>Sprache der Oberfl\u00e4che / Interface language<select name="lang"><option value="de">Deutsch</option><option value="en">English</option></select></label><div class="tl-sub">Die Seite l\u00e4dt nach dem Speichern neu. Gilt f\u00fcr alle Ger\u00e4te, die dieses FHEMWEB nutzen.</div>')+sec(T("Sichtbarkeit"))+
        '<label class="tl-switch"><input type="checkbox" name="hinv"'+(s.hinv ? " checked" : "")+'>'+
          '<span class="tl-swk" aria-hidden="true"></span>'+
          T('<span class="tl-swt"><b>Alle Ger\u00e4te ausblenden</b>')+
          T('<small>Kacheln sind in allen R\u00e4umen ausgeblendet. Im Bearbeitungsmodus erscheinen sie halb durchsichtig ')+
          T('und werden mit dem Auge auf der Kachel einzeln sichtbar gemacht. Dashboards sind ausgenommen.</small></span></label>')+

        sec(T("Kopfzeile"))+
        swi("clock", T("Uhr"), T("Uhrzeit (breite Fenster auch Datum) oben in der Kopfzeile."))+
        hdrSettings(s)+
        '<div class="tl-field"><span class="tl-lh">'+T("Meldegruppen")+'<small>'+T("z.B. 4 Fenster auf, sofort gespeichert")+'</small></span><div class="tl-mgs"></div>'+
          '<button type="button" class="tl-btn" data-mgnew>+ '+T("Meldegruppe")+'</button></div>'+
        swi("wx", T("Wetter"), T("Temperatur und Symbol (Sonne, Wolke, Regen \u2026) aus einem FHEM-Wetterger\u00e4t."))+
        '<div class="tl-wxset"'+(s.wx ? '' : ' hidden')+'>'+
          T('<label>Wetterger\u00e4t <small>z.B. Weather-Modul (OpenWeatherMap), DWD_OpenData, PROPLANTA</small>')+
            '<input name="wxdev" list="tl-wxlist" value="'+esc(s.wxdev)+T('" placeholder="Name des Ger\u00e4ts"><datalist id="tl-wxlist"></datalist></label>')+
          '<div class="tl-row">'+
            T('<label>Reading Temperatur<input name="wxtemp" value="')+esc(s.wxtemp)+'" placeholder="temperature"></label>'+
            T('<label>Reading Wetter<input name="wxcond" value="')+esc(s.wxcond)+'" placeholder="icon"></label></div></div>'+

        sec(T("Farben"))+
        T('<label>Farbschema<select name="theme">')+
          T('<option value="auto">Automatisch (System)</option><option value="light">Hell</option>')+
          T('<option value="dark">Dunkel</option><option value="daynight">Tag/Nacht (FHEM isday)</option>')+
        '</select></label>'+
        T('<label>Farbstil<select name="pal"><option value="">Eigene Farben (Regler)</option>')+
          Object.keys(PALS).map(function(k){ return '<option value="'+k+'">'+T(PALS[k].n)+'</option>'; }).join("")+'</select></label>'+
        '<div class="tl-row" data-pal>'+
          T('<label>Helles Design<select name="pall"><option value="">Creme</option><option value="w">Wei\u00df</option></select></label>')+
          T('<label>Dunkles Design<select name="pald"><option value="">Dunkel</option><option value="c">Gr\u00fcn</option></select></label>')+'</div>'+
        T('<div class="tl-field" data-own><span class="tl-lh">Akzentfarbe<small>Schalter, Slider, Auswahl</small></span>')+
          '<div class="tl-rr"><input type="color" name="accent" value="'+esc(s.accent)+'">'+swatches()+rst("accent")+'</div></div>'+
        T('<div class="tl-field" data-own><span class="tl-lh">Hell-Design<small>Hintergrund und Kacheln</small></span>')+
          row(T("Farbton"), hue("lh", s.lh, T("Farbton hell")), '', undefined, "lh")+
          row(T("Helligkeit"), '<input type="range" class="tl-lum tl-lum-l" name="ll" min="0" max="100" step="1" value="'+s.ll+T('" aria-label="Helligkeit hell">'), '', undefined, "ll")+
          row(T("Schrift"), txPick("txl", s.txl, ["#000000","#1b2130","#2b3a55"]), '', undefined, "txl")+
        '</div>'+
        T('<div class="tl-field" data-own><span class="tl-lh">Dunkel-Design<small>Hintergrund und Kacheln</small></span>')+
          row(T("Farbton"), hue("dh", s.dh, T("Farbton dunkel")), '', undefined, "dh")+
          row(T("Helligkeit"), '<input type="range" class="tl-lum tl-lum-d" name="dl" min="0" max="175" step="1" value="'+s.dl+T('" aria-label="Helligkeit dunkel">'), '', undefined, "dl")+
          row(T("Schrift"), txPick("txd", s.txd, ["#ffffff","#e7e9ee","#ffe9c7"]), '', undefined, "txd")+
        '</div>'+
        T('<div class="tl-field"><span class="tl-lh">Eingeschaltete Ger\u00e4te<small>Hintergrund der Kachel</small></span>')+
          '<label class="tl-chk"><input type="checkbox" name="onhl"'+(s.onhl !== false ? " checked" : "")+T('> farbig hervorheben</label>')+
          row(T("Farbe"), hue("hlh", s.hlh >= 0 ? s.hlh : 210, T("Farbton Hervorhebung")),
              '<label class="tl-chk tl-auto"><input type="checkbox" name="hlacc"'+(!(s.hlh >= 0) ? " checked" : "")+T('> Akzent</label>'), undefined, "hl")+
          row(T("St\u00e4rke"), '<input type="range" name="hlp" min="4" max="45" step="1" value="'+hlp+T('" aria-label="St\u00e4rke Hervorhebung">'),
              '', hlp+" %", "hlp")+
        '</div>'+
        T('<div class="tl-field"><span class="tl-lh">Schatten der Kacheln</span>')+
          row(T("Farbe"), hue("shh", s.shh >= 0 ? s.shh : 210, T("Farbton Schatten")),
              '<label class="tl-chk tl-auto"><input type="checkbox" name="shneu"'+(!(s.shh >= 0) ? " checked" : "")+'> neutral</label>', undefined, "sh")+
          row(T("St\u00e4rke"), '<input type="range" name="shp" min="0" max="100" step="1" value="'+(s.shp >= 0 ? s.shp : 25)+T('" aria-label="St\u00e4rke Schatten">'),
              '', s.shp >= 0 ? s.shp+" %" : T("Std."), "shp")+
        '</div>'+
        '<button type="button" class="tl-btn" data-palreset>'+ic("reset")+T(' Alle Farben auf Standard</button>')+

        '<hr>'+sec(T("Kacheln & Anordnung"))+
        T('<label>Gruppen<select name="layout">')+
          T('<option value="groups">kleine Gruppen nebeneinander</option>')+
          T('<option value="stack">jede Gruppe eigene Zeile</option>')+
          T('<option value="flat">ohne Gruppen, alles am St\u00fcck</option>')+
          T('<option value="pages">jede Gruppe eine Seite (bl\u00e4ttern)</option></select></label>')+
        range("min",    T("Kachelbreite (min.)"), 120, 360, 10)+
        range("rowh",   T("Kachelh\u00f6he (min.)"),    80, 240, 10)+
        range("gap",    T("Abstand"),               4,  28,  1)+
        range("radius", T("Eckenradius"),           0,  28,  1)+
        T('<label>Kacheln auf dem Handy<select name="mw">')+
          '<option value="">'+T(MWTXT[""])+'</option><option value="half">'+T(MWTXT.half)+'</option>'+
          '<option value="full">'+T(MWTXT.full)+'</option></select></label>'+
        T('<label>Schalter auf dem Handy<select name="mwrap">')+
          T('<option value="">anzeigen</option>')+
          T('<option value="popup">bei Popup-Men\u00fc nur das Men\u00fc</option>')+
          T('<option value="all">immer ausblenden</option></select></label>')+
        T('<label>Breiter Inhalt in Kacheln<select name="fit">')+
          '<option value="fit">'+T(FITTXT.fit)+'</option><option value="scroll">'+T(FITTXT.scroll)+'</option>'+
          '<option value="clip">'+T(FITTXT.clip)+'</option></select></label>'+
        (cfg.rs[room] ? '<div class="tl-row"><button type="button" class="tl-btn" data-rowsauto>'+
          T('Feste Reihen in diesem Raum l\u00f6sen</button></div>') : '')+
        '<label class="tl-chk"><input type="checkbox" name="glock"'+(s.glock !== false ? " checked" : "")+
          T('> Gruppen nur beim Bearbeiten ein-/ausklappen</label>')+
        '<label class="tl-chk"><input type="checkbox" name="cmds"'+(s.cmds ? " checked" : "")+
          T('> Befehle/Schalter auf Kacheln anzeigen</label>')+

        '<hr>'+sec(T("Anzeige"))+
        '<label class="tl-chk"><input type="checkbox" name="charts"'+(s.charts !== false ? " checked" : "")+
          T('> Diagramme (eCharts) an Design und Kachelbreite anpassen</label>')+
        '<label class="tl-chk"><input type="checkbox" name="micons"'+(s.micons !== false ? " checked" : "")+
          T('> Icons im Seitenmen\u00fc <small>(eigene per FHEM-Attribut roomIcons)</small></label>')+
        '<label class="tl-chk"><input type="checkbox" name="fhemIcons"'+(s.fhemIcons ? " checked" : "")+
          T('> Bedien-Symbole aus FHEM laden</label>')+
        '<hr>'+dashSettings()+
        '<hr>'+
        sec(T("Funktionen <small>gilt sofort, nur in diesem Browser</small>"))+
        // Reihenfolge wie oben in der Kopfzeile von links nach rechts, danach was dort keinen Knopf hat
        '<div class="tl-row tl-mid">'+chk("tl_cmdline", T("Befehlszeile oben anzeigen"), cfg.s.cmdline !== false)+
          '<span class="tl-chbtn"><button type="button" class="tl-btn" data-cmdhist></button>'+
          '<button type="button" class="tl-btn" data-cmdedit title="'+T("Verlauf bearbeiten")+'" aria-label="'+T("Verlauf bearbeiten")+'">'+ic("pencil")+'</button></span></div>'+
        chk("showMicro",     T("Mikrofon / Spracheingabe (STT)"))+
        chk("showSpeaker",   T("Lautsprecher (Audio-Ausgabe)"))+
        chk("tl_fs", T("Vollbild-Knopf oben anzeigen"))+
        chk("tl_rawEdit",    T("Rohdefinitions-Editor"), true)+
        chk("tl_ai",         T("Claude-Assistent <small>(Knopf neben \u201eSave config\u201c, mit Debug-Panel)</small>"))+
        '<div class="tl-row tl-mid">'+chk("tl_motion", T("Standby / Bewegungserkennung"))+
          T('<button type="button" class="tl-btn" data-motion>Einstellungen \u2026</button></div>')+
        '<hr>'+Voice.card()+
        T('<label>Stimme<select class="tl-ls" name="voice"><option value="">Standard</option></select></label>')+
        '<div class="tl-row">'+
          T('<label><span class="tl-lh">Tempo<b data-vo="rate"></b></span>')+
            '<input class="tl-ls" type="range" name="rate" min="0.5" max="2" step="0.1" value="'+(lsg("tl_tts_rate") || 1)+'"></label>'+
          T('<label><span class="tl-lh">Tonh\u00f6he<b data-vo="pitch"></b></span>')+
            '<input class="tl-ls" type="range" name="pitch" min="0.5" max="2" step="0.1" value="'+(lsg("tl_tts_pitch") || 1)+'"></label>'+
        '</div>'+
        T('<button type="button" class="tl-btn" data-speaktest>Sprachausgabe testen</button>')+
        '<hr>'+sec(T("Experimentell <small>gilt sofort, nur in diesem Browser</small>"))+
        chk("tl_vt", T("Weicher Seitenwechsel <small>(Raum/Ger\u00e4t blendet \u00fcber statt neu aufzubauen")+
          ("onpagereveal" in window ? "" : T("; kann dieser Browser nicht"))+")</small>")+
        chk("tl_pre", T("Seiten vorausladen <small>(schon beim Dr\u00fccken auf den Link")+
          (preCan() ? "" : window.isSecureContext ? T("; kann dieser Browser nicht") : T("; geht nur \u00fcber https"))+")</small>")+
        '<hr>'+sec(T("Umzug & Sicherung"))+
        T('<div class="tl-sub">Alle Einstellungen in einer Datei, z.B. f\u00fcr ein anderes FHEMWEB oder FHEM. ')+
          T('Nicht enthalten: API-Key, Chat und Dateizugriff des Claude-Assistenten.</div>')+
        '<div class="tl-row">'+
          T('<button type="button" class="tl-btn" data-mvexp><span>Exportieren</span></button>')+
          T('<button type="button" class="tl-btn" data-mvcopy><span>Kopieren</span></button></div>')+
        '<div class="tl-row"><button type="button" class="tl-btn" data-mvfile>'+T("Importieren aus Datei")+' \u2026</button></div>'+
        '<input type="file" class="tl-ls" name="mvf" accept=".json,.txt,application/json,text/plain" hidden>'+
        '<textarea name="json" rows="3" spellcheck="false" placeholder="'+T("oder den kopierten Text hier einf\u00fcgen")+'" aria-label="'+T("Importieren")+'"></textarea>'+
        '<div class="tl-mvbox" hidden><b data-mvinfo></b>'+
          T('<label class="tl-chk"><input type="checkbox" class="tl-ls" name="mvb" checked> <span>auch die Einstellungen dieses Browsers <small>(Standby, Sprachsteuerung, Kn\u00f6pfe, Men\u00fc)</small></span></label>')+
          '<div class="tl-sub">'+T("Ersetzt alle Einstellungen von")+' '+esc(webName)+'.</div>'+
          T('<button type="button" class="tl-btn tl-primary" data-import>Importieren</button></div>')+
        '<div class="tl-hint" data-mverr style="margin-top:0"></div>'+
        (lsg(UNDOKEY) ? '<div class="tl-row"><button type="button" class="tl-btn" data-mvundo>'+T("Letzten Import r\u00fcckg\u00e4ngig machen")+'</button></div>' : '')+
        '<div class="tl-row">'+
          T('<button type="button" class="tl-btn tl-danger" data-resetall>Alles zur\u00fccksetzen</button></div>')+
        '<footer>'+
          '<span class="tl-sp"></span>'+
          T('<button type="button" class="tl-btn" data-close="cancel">Abbrechen</button>')+
          T('<button type="submit" class="tl-btn tl-primary" value="ok">Speichern</button>')+
        '</footer>'+
      '</form>',
      function(rv){
        var again = function(){ if(inl) setTimeout(editSettings, 0); };   // Seite: Formular bleibt stehen
        if(keepT) { if(rv == "reload") clearTimeout(keepT); else mgKeep(); }   // letzte Aenderung an den eigenen Werten noch sichern
        if(rv == "ok") {                          // Icons beim naechsten Laden neu pruefen
          try { localStorage.removeItem("tl_icons_t"); } catch(e) {}
          if((cfg.s.lang == "en" ? "en" : "de") != LANG) { save(true); setTimeout(function(){ location.reload(); }, 600); return; }   // andere Sprache: Seite neu aufbauen
          save(true); again(); return;                // sofort: ein schnelles Neuladen darf nichts verlieren
        }
        if(rv == "reload") return;
        cfg.s = old; applyTheme(); updCounts(); hdrInfo(); loadFhemIcons(); again();
      }, inl ? { inline:inl } : { panel:true, side:"right" });

    var f = d.querySelector("form");
    // jeder Abschnitt (Ueberschrift .tl-sec bis zur naechsten) wird eine eigene Karte
    var card = null;
    $(f).children().not("header,footer").each(function(){
      if(this.tagName == "HR") { $(this).remove(); return; }
      if($(this).hasClass("tl-sec")) card = $('<section class="tl-card"></section>').insertBefore(this);
      if(card) card.append(this);
    });
    if(inl) $(f).children(".tl-card").wrapAll('<div class="tl-cards"></div>');   // Seite: Karten in Spalten
    bindDashSettings(f, d);
    bindHdrSettings(f, function(){ mgKeep(); });
    var mgs = $.isArray(s.mg) ? s.mg.slice() : [], mgShow = function(){ $(f).find(".tl-mgs").html(mgRows(mgs)); };
    mgShow();
    // Eigene Werte und Meldegruppen: jede Aenderung gleich in FHEM sichern, die uebrigen (noch nicht gespeicherten)
    // Einstellungen dabei nicht. "Abbrechen" der Einstellungen laesst Werte und Gruppen stehen.
    var keepT = 0, mgKeep = function(){
      clearTimeout(keepT); keepT = 0;
      old = $.extend({}, old, { mg:mgs, hdr:hdrRead(f) });
      cfg.s = old;
      try { save(true); } finally { read(); }
    };
    // Felder der Meldung (Vergleich, Wert ...) kurz sammeln: eine halb geaenderte Regel soll keinen Alarm ausloesen
    $(f).on("input change", ".tl-hal [data-h]", function(){ clearTimeout(keepT); keepT = setTimeout(mgKeep, 1500); })
        .on("change", ".tl-hrow [data-h]", function(){ if(!$(this).closest(".tl-hal").length) mgKeep(); });
    $(f).on("tlmg", mgShow).on("click", "[data-mgnew]", function(){ mgEdit(null, function(g){ mgs = mgs.concat(g); mgShow(); mgKeep(); }); })
        .on("click", "[data-mgedit]", function(){
          var i = +$(this).closest("[data-mgi]").attr("data-mgi");
          mgEdit(mgs[i], function(g){ mgs = mgs.slice(); mgs[i] = g; mgShow(); mgKeep(); });
        })
        .on("click", "[data-mgdel]", function(){ var i = +$(this).closest("[data-mgi]").attr("data-mgi"); mgs = mgs.filter(function(x, j){ return j != i; }); mgShow(); mgKeep(); });
    Voice.bindCard(f);
    f.theme.value = s.theme; f.lang.value = s.lang == "en" ? "en" : "de";
    f.pal.value = PALS[s.pal] ? s.pal : ""; f.pall.value = s.pall || ""; f.pald.value = s.pald || "";
    var palUi = function(){                                // fertiger Farbstil: Regler ohne Wirkung ausblenden
      $(f).find("[data-own]").prop("hidden", !!f.pal.value); $(f).find("[data-pal]").toggle(!!f.pal.value);
      $(f.hlacc).parent().contents().last()[0].nodeValue = f.pal.value ? T(" Farbstil") : T(" Akzent");
    };
    palUi();
    f.layout.value = s.layout;
    f.fit.value = s.fit;
    f.mw.value  = s.mw || "";
    f.mwrap.value = s.mwrap || "";
    var read = function(){
      cfg.s = $.extend({}, cfg.s, {
        theme: f.theme.value, lang: f.lang.value, pal: f.pal.value, pall: f.pall.value, pald: f.pald.value, accent: f.accent.value, cmds: f.cmds.checked, fhemIcons: f.fhemIcons.checked,
        onhl: f.onhl.checked,
        layout: f.layout.value, fit: f.fit.value, mw: f.mw.value, mwrap: f.mwrap.value, glock: f.glock.checked, hinv: f.hinv.checked,
        clock: f.clock.checked, hdr: hdrRead(f), mg: mgs, wx: f.wx.checked, cmdline: cfg.s.cmdline !== false,   // nur noch Vorgabe, geschaltet wird je Browser (tl_cmdline)
       
        wxdev: $.trim(f.wxdev.value), wxtemp: $.trim(f.wxtemp.value) || "temperature", wxcond: $.trim(f.wxcond.value) || "icon",
        min: +f.min.value, rowh: +f.rowh.value, gap: +f.gap.value, radius: +f.radius.value,
        lh: +f.lh.value, ll: +f.ll.value, dh: +f.dh.value, dl: +f.dl.value, charts: f.charts.checked, micons: f.micons.checked,
        hlh: f.hlacc.checked ? -1 : +f.hlh.value, hlp: +f.hlp.value,
        shh: f.shneu.checked ? -1 : +f.shh.value, shp: shDef ? -1 : +f.shp.value,
        txl: f.txlauto.checked ? "" : f.txl.value, txd: f.txdauto.checked ? "" : f.txd.value });
      $(f.shp).closest(".tl-rr").find(".tl-rv").text(shDef ? T("Std.") : f.shp.value+" %");
      $(f.hlp).closest(".tl-rr").find(".tl-rv").text(f.hlp.value+" %");
      menuIcons(); palUi();
      $(f).find("b[data-v]").each(function(){ $(this).text(cfg.s[$(this).attr("data-v")]+"px"); });
      $(f).find(".tl-wxset").prop("hidden", !f.wx.checked);
      applyTheme(); updCounts(); hdrInfo(); relayout(true);
    };
    // Vorschlaege fuer das Wettergeraet
    fwQuery('join(" ",grep{$defs{$_}}devspec2array("TYPE=(Weather|DWD_OpenData|PROPLANTA|OPENWEATHER|Wunderground)"))', function(txt){
      if(/^[\w. ]+$/.test(txt)) txt.split(" ").forEach(function(n){ $("#tl-wxlist").append($("<option>").val(n)); });
    });
    $(f.fhemIcons).on("change", function(){ setTimeout(loadFhemIcons, 0); });
    // Vorschau: beim Ziehen am Hell-/Dunkel-Regler dieses Design kurz anzeigen
    var prevTheme = null;
    $(f).on("input", "input[name=lh],input[name=ll],input[name=dh],input[name=dl],input[name=txl],input[name=txd]", function(){
      var want = /^(l|txl)/.test(this.name) ? "light" : "dark";
      if(prevTheme === null) prevTheme = f.theme.value;
      if(f.theme.value != want) { f.theme.value = want; }
    }).on("change", "input[name=lh],input[name=ll],input[name=dh],input[name=dl],input[name=txl],input[name=txd]", function(){
      if(prevTheme !== null) { f.theme.value = prevTheme; prevTheme = null; read(); }
    });
    $(f).on("click", "[data-palreset]", function(){
      ["pal", "pall", "pald", "accent", "lh", "ll", "dh", "dl", "txl", "txd", "hl", "hlp", "sh", "shp"].forEach(setDef); read();
    });
    $(f).on("input change", "select:not(.tl-ls),input:not(.tl-ls)", read);

    // Funktionen (localStorage, sofort wirksam)
    $(f).on("change", "input[data-ls]", function(){
      var k = $(this).attr("data-ls");
      ls(k, this.checked);
      if(k == "showSpeaker") applySpeaker(true);
      if(k == "tl_motion") Motion.apply();
      if(k == "tl_vt") window.tlVt(this.checked);
      if(k == "tl_pre") preload();
      if(k == "tl_ai") { if(this.checked) aiButton(); else $("#tl-ai").remove(); }
      if(k == "tl_cmdline") hdrInfo();
      if(k == "tl_fs") { updateActions(); if(!this.checked && FullScr.isFs()) FullScr.leave(); }
      updateActions();
    });
    var syn = window.speechSynthesis, vs = $(f.voice);
    var fillVoices = function(){
      vs.find("option:gt(0)").remove();
      syn.getVoices().forEach(function(v){ vs.append(new Option(v.name+" ("+v.lang+")", v.name)); });
      vs.val(lsg("tl_tts_voice") || "");
    };
    if(syn) { fillVoices(); syn.onvoiceschanged = fillVoices; }
    else vs.prop("disabled", true);
    var showVo = function(){
      $(f).find("b[data-vo]").each(function(){ $(this).text((+f[$(this).attr("data-vo")].value).toFixed(1)); });
    };
    showVo();
    vs.on("change", function(){ ls("tl_tts_voice", vs.val()); if(syn) { syn.cancel(); speak(T("Hallo")); } });
    $(f.rate).add(f.pitch).on("input", showVo).on("change", function(){
      ls("tl_tts_"+this.name, this.value); if(syn) { syn.cancel(); speak(T("Hallo")); }
    });
    $(f.hlh).on("input", function(){ f.hlacc.checked = false; });
    var shDef = !(s.shp >= 0);                            // Schatten-Staerke noch Standard?
    $(f.shh).on("input", function(){ f.shneu.checked = false; });
    $(f.shp).on("input", function(){ shDef = false; });
    $(f.txl).on("input", function(){ f.txlauto.checked = false; });
    $(f.txd).on("input", function(){ f.txdauto.checked = false; });
    $(f).on("click", ".tl-sw[data-tx]", function(e){
      e.stopImmediatePropagation();
      var n = $(this).attr("data-tx");
      f[n].value = $(this).attr("data-col"); f[n+"auto"].checked = false; read();
    });
    // kleine Reset-Knoepfe: einzelnen Wert auf Standard
    var setDef = function(k){
      if(k == "hl")  { f.hlacc.checked = true; f.hlh.value = 210; }
      else if(k == "sh")  { f.shneu.checked = true; f.shh.value = 210; }
      else if(k == "shp") { shDef = true; f.shp.value = 25; }
      else if(k == "txl") { f.txlauto.checked = true; f.txl.value = "#1b2130"; }
      else if(k == "txd") { f.txdauto.checked = true; f.txd.value = "#e7e9ee"; }
      else if(k == "hlp") f.hlp.value = DEF.hlp;
      else if(f[k]) f[k].value = DEF[k];
    };
    $(f).on("click", "[data-rst]", function(e){ e.preventDefault(); setDef($(this).attr("data-rst")); read(); });
    $(f).on("click", "[data-motion]", function(){ Motion.dialog(); });
    var histBtn = function(){
      var n = CmdHist.count();
      $(f).find("[data-cmdhist]").text(T("Verlauf l\u00f6schen")+" ("+n+")").prop("disabled", !n);
    };
    histBtn();
    $(f).on("click", "[data-cmdhist]", function(){ CmdHist.clear(); histBtn(); })
        .on("click", "[data-cmdedit]", function(){ CmdHist.dialog(histBtn); });
    $(f).on("click", "[data-speaktest]", function(){ Voice.test(T("Hallo, hier spricht FHEM.")); });
    $(f).on("click", ".tl-sw:not([data-tx])", function(){ f.accent.value = $(this).attr("data-col"); read(); });
    // Umzug: Export als Datei oder Text, Import mit Vorschau
    var mvP = null, mvArm = false, mvErr = function(t){ $(f).find("[data-mverr]").text(t || ""); };
    var mvShow = function(){
      mvP = null; mvArm = false; mvErr();
      if($.trim(f.json.value)) try { mvP = moveParse(f.json.value); } catch(e) { mvErr(typeof e == "string" ? e : String(e)); }
      $(f).find(".tl-mvbox").prop("hidden", !mvP).find("[data-import]").text(T("Importieren")).prop("disabled", false);
      if(mvP) $(f).find("[data-mvinfo]").text(moveInfo(mvP));
      $(f.mvb).prop("disabled", !(mvP && mvP.browser)).closest("label").toggle(!!(mvP && mvP.browser));
    };
    $(f).on("click", "[data-mvexp]", function(){
      var n = new Date(), pad = function(x){ return ("0"+x).slice(-2); }, a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([JSON.stringify(movePack(), null, 1)], { type:"application/json" }));
      a.download = "tiles-settings-"+webName.replace(/[^\w.-]+/g, "_")+"-"+n.getFullYear()+"-"+pad(n.getMonth()+1)+"-"+pad(n.getDate())+".json";
      document.body.appendChild(a); a.click();
      setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 2000);
    });
    $(f).on("click", "[data-mvcopy]", function(){ dbgCopy(JSON.stringify(movePack()), webName, $(this).children("span")); });
    $(f).on("click", "[data-mvfile]", function(){ f.mvf.value = ""; f.mvf.click(); });
    $(f.mvf).on("change", function(){
      var fl = this.files && this.files[0], rd = new FileReader();
      if(!fl) return;
      rd.onload = function(){ f.json.value = String(rd.result); mvShow(); };
      rd.onerror = function(){ mvErr(String(rd.error)); };
      rd.readAsText(fl);
    });
    $(f.json).on("input", mvShow);
    $(f).on("click", "[data-import]", function(){
      if(!mvP) return;
      if(!mvArm) { mvArm = true; $(this).text(T("Wirklich ersetzen?")); return; }
      var b = $(this).prop("disabled", true);
      moveApply(mvP, f.mvb.checked, false, function(t){ mvArm = false; b.prop("disabled", false).text(T("Importieren")); mvErr(t); });
    });
    $(f).on("click", "[data-mvundo]", function(){
      var b = $(this);
      if(!b.data("arm")) { b.data("arm", 1).text(T("Wirklich?")); return; }
      try { moveApply(moveParse(lsg(UNDOKEY)), true, true, mvErr); } catch(e) { mvErr(String(e)); }
    });
    $(f).on("click", "[data-rowsauto]", function(){
      delete cfg.rs[room]; save(); relayout(true);
      $(this).prop("disabled", true).text(T("Reihen werden wieder automatisch verteilt"));
    });
    var armed = false;
    $(f).on("click", "[data-resetall]", function(){
      if(!armed) { armed = true; $(this).text(T("Wirklich?")); return; }
      delete sd.tiles; dashBase = null; initCfg(); applyProfile(); save(true);
      d.close("reload"); setTimeout(function(){ location.reload(); }, 600);
    });
    if(inl) cardCols($(f).children(".tl-cards")[0]);      // zuletzt: erst jetzt stehen die Hoehen der Karten fest
  }

  // Einstellungsseite: so viele gleich breite Spalten, wie nebeneinander passen (volle Breite). Die Karten laufen wie
  // in einer Zeitung: Spalte 1 von oben nach unten, dann Spalte 2 ... Die Reihenfolge ist damit immer dieselbe, egal wie
  // breit das Fenster ist oder wie hoch eine Karte gerade ist; nur die Umbruchstellen wandern. Neu verteilt wird nur,
  // wenn sich die Spaltenzahl aendert - beim Auf- und Zuklappen in einer Karte bleibt alles an seinem Platz.
  function cardCols(box) {
    var cards = $(box).children(".tl-card").get(), cur = 0, MIN = 340, GAP = 16;
    var lay = function(){
      var W = box.clientWidth, n = Math.max(1, Math.min(cards.length, Math.floor((W + GAP)/(MIN + GAP))));
      if(!W || n == cur) return;
      cur = n;
      var foc = document.activeElement, cols = [], i, old = $(box).children(".tl-ccol");
      for(i = 0; i < n; i++) { cols.push($('<div class="tl-ccol"></div>')[0]); }
      $(box).append(cols);
      $(cols[0]).append(cards); old.remove();
      var hs = cards.map(function(c){ return c.offsetHeight + GAP; });
      // Umbruchstellen: moeglichst gleich hohe Spalten (kleinste Summe der Hoehenquadrate), keine Spalte leer
      var memo = {}, best = function(from, k){             // Karten ab from auf die Spalten ab k -> [Kosten, Ende der Spalte k]
        var id = from+"/"+k, h = 0, b = [Infinity, from], e, q;
        if(memo[id]) return memo[id];
        if(k == n - 1) {
          for(e = from; e < hs.length; e++) h += hs[e];
          return memo[id] = [h*h, hs.length];
        }
        for(e = from; e < hs.length; e++) {
          h += hs[e];
          if(hs.length - e - 1 < n - k - 1) break;
          q = h*h + best(e + 1, k + 1)[0];
          if(q < b[0]) b = [q, e + 1];
        }
        return memo[id] = b;
      };
      for(var from = 0, k = 0; k < n; k++) {
        var to = best(from, k)[1];
        $(cols[k]).append(cards.slice(from, to)); from = to;
      }
      if(foc && box.contains(foc)) foc.focus({ preventScroll:true });
    };
    lay();
    if(window.ResizeObserver) new ResizeObserver(soon(lay)).observe(box); else $(window).on("resize", lay);
  }

  // ---------------------------------------------------------------- Auswahllisten auf Kacheln
  // Das <select> von FHEM bleibt, wo es ist, und zeigt weiter den Wert (Aussehen: CSS, body.tl-dd). Nur die offene Liste
  // ist unsere: pointer-events:none am <select> verhindert die Liste des Browsers (auch am Handy), der Tipp landet auf der
  // Zelle dahinter und wird hier zugeordnet. Auswahl = value setzen + "change", wie beim Bedienen von Hand.
  var DD = (function(){
    var box = null, sel = null, kb = false, typed = "", typT = null, SELQ = "select:not([multiple]):not([size])",
        HOST = "tr.tl-tile,div.ui-dialog";                    // Kachel oder FHEM-Popup (popup-Widget: die Schalter wandern hinein)
    function hit(tr, x, y) {
      return $(tr).find(SELQ).filter(function(){
        var q = this.getBoundingClientRect();
        return q.width > 4 && !this.disabled && x >= q.left - 2 && x <= q.right + 2 && y >= q.top - 4 && y <= q.bottom + 4;
      })[0];
    }
    function items() { return box ? box.find("[role=option]:not([hidden]):not([aria-disabled=true])") : $(); }
    function mark(el, quiet) {
      if(!box || !el) return;
      box.find(".tl-ddact").removeClass("tl-ddact");
      $(el).addClass("tl-ddact");
      box.find("[aria-activedescendant]").attr("aria-activedescendant", el.id);
      if(!quiet) el.scrollIntoView({ block:"nearest" });
    }
    function close() {
      if(!box) return;
      var s0 = sel;
      box.remove(); $("#tl-ddbg").remove(); box = null; sel = null;
      $(s0).removeClass("tl-ddopen");
      if(kb && s0.isConnected) s0.focus({ preventScroll:true });
      else $(s0).closest("div.ui-dialog").trigger("focus");  // Popup: Esc schliesst es weiterhin
    }
    function pick(el) {
      var s0 = sel, i = +el.getAttribute("data-i");
      close();
      if(!s0.isConnected || s0.selectedIndex == i) return;   // wie beim Browser: gleicher Wert schaltet nicht
      s0.selectedIndex = i;
      s0.dispatchEvent(new Event("input", { bubbles:true }));
      s0.dispatchEvent(new Event("change", { bubbles:true }));
    }
    function filter(q) {
      q = q.toLowerCase();
      box.find("[role=option]").each(function(){ this.hidden = q !== "" && this.textContent.toLowerCase().indexOf(q) < 0; });
      box.find(".tl-ddg").prop("hidden", q !== "");
      mark(items()[0]);
    }
    function open(s, byKey) {
      if(sel === s) { close(); return; }
      close();
      if(!s.options.length) return;
      sel = s; kb = !!byKey;
      var sheet = window.innerWidth <= 600, dlg = $(s).closest("div.ui-dialog"), h = "", grp = null;
      var name = dlg.length ? $.trim($(s).closest("tr").children("td").first().find(".col1").text()) : $(s).closest("tr.tl-tile").find(".tl-title").first().text();
      $.each(s.options, function(i, o){
        if(o.hidden) return;
        var g = o.parentNode.tagName == "OPTGROUP" ? o.parentNode.label : null, on = i == s.selectedIndex;
        if(g !== grp && g) h += '<div class="tl-ddg">'+esc(g)+'</div>';
        grp = g;
        h += '<div role="option" id="tl-ddo'+i+'" data-i="'+i+'" aria-selected="'+on+'"'+(o.disabled ? ' aria-disabled="true"' : '')+'><span>'+
             esc($.trim(o.text) || "\u2013")+'</span>'+(on ? ic("check").replace("check", "ddcheck") : '')+'</div>';   // eigener Name: immer unser Haken, nie FHEMs control_ok (Kasten mit "OK")
      });
      var find = s.options.length > 12;
      box = $('<div id="tl-dd"'+(sheet ? ' class="tl-ddsheet"' : '')+'>'+(sheet ? '<div class="tl-ddh">'+esc(name)+'</div>' : '')+
        (find ? '<input type="search" autocomplete="off" role="combobox" aria-expanded="true" aria-controls="tl-ddl" aria-activedescendant="" placeholder="'+T("Suchen \u2026")+'" aria-label="'+T("Suchen \u2026")+'">' : '')+
        '<div id="tl-ddl" class="tl-ddl" role="listbox" tabindex="-1"'+(find ? '' : ' aria-activedescendant=""')+' aria-label="'+esc(name)+'">'+h+'</div></div>');
      // Popup liegt ueber der Seite (evtl. in einem modalen Fenster von uns): Liste darueber
      var par = $(s).closest("dialog[open]")[0] || document.body;
      if(sheet) $('<div id="tl-ddbg"></div>').toggleClass("tl-ddtop", !!dlg.length).appendTo(par).on("click", close);
      box.toggleClass("tl-ddtop", !!dlg.length).appendTo(par);
      box.on("focusin", function(e){ e.stopPropagation(); });   // jQuery-UI holt den Fokus sonst ins Popup zurueck
      $(s).addClass("tl-ddopen");
      if(!sheet) {                                          // unter die Linie, bei wenig Platz darueber
        var q = s.getBoundingClientRect(), H = window.innerHeight;
        // ohne den Streifen, den der Browser rechts fuer den Scrollbalken freihaelt
        var W = Math.min(document.documentElement.clientWidth, Math.round(document.body.getBoundingClientRect().right));
        var w = Math.min(W - 16, Math.max(q.width, 180, Math.min(360, box[0].offsetWidth))), dn = H - q.bottom - 14, up = q.top - 14;
        var top = dn >= Math.min(box[0].offsetHeight, 220) || dn >= up;
        box.css({ width:w, left:Math.max(8, Math.min(W - w - 8, q.left)), maxHeight:Math.min(420, top ? dn : up) });
        box.css(top ? { top:q.bottom + 6 } : { bottom:H - q.top + 6 });
      }
      // Fokus in die Liste (Tastatur). Suchfeld am Touch-Geraet nicht: sonst springt die Bildschirmtastatur auf
      (find && !isTouch ? box.children("input")[0] : box.find(".tl-ddl")[0]).focus({ preventScroll:true });
      mark(box.find("[aria-selected=true]")[0] || items()[0]);
      box.on("click", "[role=option]:not([aria-disabled=true])", function(){ pick(this); })
         .on("mousemove", "[role=option]:not([aria-disabled=true])", function(){ mark(this, true); })
         .on("input", "input", function(){ filter($.trim(this.value)); })
         .on("keydown", key);
    }
    function key(e) {
      var L = items(), i = L.index(box.find(".tl-ddact")), k = e.key, inp = e.target.tagName == "INPUT";
      e.stopPropagation();
      if(k == "Escape" || k == "Tab") { e.preventDefault(); kb = true; close(); }
      else if(k == "Enter" || (k == " " && !inp)) { e.preventDefault(); kb = true; if(L[i]) pick(L[i]); }
      else if(k == "ArrowDown" || k == "ArrowUp") { e.preventDefault(); mark(L[Math.max(0, Math.min(L.length - 1, i + (k == "ArrowDown" ? 1 : -1)))]); }
      else if((k == "Home" || k == "End") && !inp) { e.preventDefault(); mark(L[k == "Home" ? 0 : L.length - 1]); }
      else if(k.length == 1 && !inp && !e.ctrlKey && !e.metaKey && !e.altKey) {   // Anfangsbuchstaben tippen
        clearTimeout(typT); typed += k.toLowerCase(); typT = setTimeout(function(){ typed = ""; }, 700);
        mark(L.filter(function(){ return $.trim(this.textContent).toLowerCase().indexOf(typed) == 0; })[0]);
      }
    }
    function init() {
      if(!$(".tl-groups").length) return;
      $("body").addClass("tl-dd");
      document.addEventListener("click", function(e){
        if($("body").hasClass("tl-editing") || !e.target.closest) return;
        var tr = e.target.closest(HOST);
        if(!tr || e.target.closest("a,button,input,textarea,label")) return;
        var s = hit(tr, e.clientX, e.clientY);
        if(s) { e.preventDefault(); e.stopPropagation(); open(s); }
      }, true);
      document.addEventListener("keydown", function(e){     // Tastatur: das <select> selbst hat den Fokus
        var t = e.target;
        if(box || !t.matches || !($(t).is(SELQ) && t.closest(HOST)) || $("body").hasClass("tl-editing")) return;
        if(e.key == "Enter" || e.key == " " || e.key == "F4" || (e.altKey && /^Arrow(Down|Up)$/.test(e.key))) {
          e.preventDefault(); e.stopPropagation(); open(t, true);
        }
      }, true);
      document.addEventListener("pointerdown", function(e){ if(box && !$(e.target).closest("#tl-dd,#tl-ddbg").length && !(sel && e.target.closest && e.target.closest(HOST) && hit(e.target.closest(HOST), e.clientX, e.clientY) === sel)) { kb = false; close(); } }, true);
      window.addEventListener("scroll", function(e){ if(box && !box.hasClass("tl-ddsheet") && !(e.target.nodeType == 1 && box[0].contains(e.target))) { kb = false; close(); } }, true);
      var w0 = window.innerWidth;
      $(window).on("resize", function(){ if(window.innerWidth != w0) { w0 = window.innerWidth; kb = false; close(); } });
    }
    return { init:init, close:close };
  })();

  function alertMsg(t) {
    if(typeof FW_okDialog == "function") FW_okDialog(esc(t)); else window.alert(t);
  }

  // ---------------------------------------------------------------- Events
  function bindEvents() {
    // Bleistift \u2192 Editor
    $(document).on("click", ".tl-edit", function(e){
      e.preventDefault(); e.stopPropagation();
      editTile($(this).closest("tr.tl-tile"));
    });
    // Im Bearbeitungsmodus: Klick auf Kachel \u00f6ffnet Editor statt zu schalten
    document.addEventListener("click", function(e){
      if(!$("body").hasClass("tl-editing")) return;
      var tr = e.target.closest && e.target.closest("tr.tl-tile");
      if(!tr || e.target.closest("dialog")) return;
      e.preventDefault(); e.stopPropagation();
      if(Date.now()-lastDrag < 400) return;
      if(e.target.closest(".tl-thide")) {                  // Auge: Kachel in diesem Raum aus-/einblenden
        var dv = tr.getAttribute("data-dev");
        setHid(dv, !isHid(dv)); applyTile($(tr)); updCounts(); save(); relayout(true);
        return;
      }
      editTile($(tr));
    }, true);

    $(document).on("pointerdown", ".tl-resize", startResize);
    $(document).on("click", ".tl-colunstack", function(e){
      e.preventDefault(); e.stopPropagation();
      var col = $(this).closest(".tl-tcol"), first = uidOf(col[0]);
      col.find("tr.tl-tile").each(function(){
        var d = this.getAttribute("data-dev");
        setSu(d, false); setSb(d, false);
      });
      var c = cfg.t[first];                             // Rasterbreite der Spalte gehoert zum Stapel
      if(c && c.cg) { delete c.cg; if($.isEmptyObject(c)) delete cfg.t[first]; }
      lastDrag = Date.now();
      resetTileCols(); save(); relayout(true);
    });
    $(document).on("click", ".tl-gstack", function(e){
      e.preventDefault(); e.stopPropagation();
      var k = $(this).closest(".tl-grp").attr("data-grp"), st = cfg.st[room] = cfg.st[room] || {};
      if(st[k]) delete st[k]; else st[k] = true;
      if($.isEmptyObject(st)) delete cfg.st[room];
      $(this).toggleClass("active", !!st[k]).attr("aria-pressed", !!st[k]);
      save(); relayout(true);
    });
    $(document).on("click", ".tl-ghide", function(e){
      e.preventDefault(); e.stopPropagation();
      toggleGHid($(this).closest(".tl-grp").attr("data-grp"));
    });
    $(document).on("click", ".tl-gedit", function(e){
      e.preventDefault(); e.stopPropagation();
      groupDlg($(this).closest(".tl-grp").attr("data-grp"));
    });
    // Nur bei Breiten-Aenderung neu layouten. Auf dem Handy aendert sich beim Scrollen
    // staendig die Hoehe (Adressleiste ein/aus) - ein Relayout dabei stoert das Scrollen.
    var lastW = window.innerWidth, turnT = null;
    $(window).on("resize", function(){
      if(window.innerWidth == lastW) return;
      lastW = window.innerWidth;
      updateMenu(); relayout(true);
      // Handy gedreht: Breiten und Widgets stimmen waehrend des Drehens noch nicht -> danach einmal frisch messen
      clearTimeout(turnT);
      turnT = setTimeout(function(){ relayout(true); }, 350);
      // ueber die Handy-Grenze gezogen (Fenster, Tablet gedreht): passendes Profil laden
      clearTimeout(profT);
      if(isMobile() != (prof == "m")) profT = setTimeout(function(){
        if(isMobile() == (prof == "m") || $("body").hasClass("tl-editing")) return;
        save(true); setTimeout(function(){ location.reload(); }, 300);
      }, 900);
    });
    var profT = null;
    $(window).on("load", function(){
      $("tr.tl-tile").each(function(){ markRich($(this)); mergeCmds($(this)); });
      relayout();
    });
    if(window.ResizeObserver && $("#content")[0])
      (function(){
        var cw = 0, pw = -1, pt = 0;
        new ResizeObserver(function(ents){
          var w = Math.round(ents[0].contentRect.width);
          if(w == cw) return;                               // Hoehe egal, nur Breite zaehlt
          if(w == pw && Date.now() - pt < 1500) return;     // hin und her (Scrollbalken) -> ignorieren
          pw = cw; pt = Date.now();
          cw = w; relayout();
        }).observe($("#content")[0]);
      })();
    if(mqDark) {
      var cb = function(){ if(cfg.s.theme == "auto") applyTheme(); };
      mqDark.addEventListener ? mqDark.addEventListener("change", cb) : mqDark.addListener(cb);
    }
  }

  // ---------------------------------------------------------------- Standby / Bewegungserkennung
  // Nach Leerlauf schwarzer Vorhang ueber allem (Fake-Standby, z.B. Wandpanel mit OLED).
  // Aufwachen: Antippen oder Bewegung vor der Kamera. Optional wandernde Uhr (OLED-schonend).
  // An/aus und Einstellungen pro Geraet/Browser (localStorage), im Einstellungs-Dialog.
  var Motion = (function(){
    var KEY = "motionCfg", ON = "tl_motion";
    var DEF = { idleMin:3, hidePage:true, camEnabled:true, camInterval:500, camPixelDiff:25,
                camAreaPct:3, camHits:2, camWarmup:2, camRes:"96x54", camDebug:false,
                clockEnabled:true, clockSize:10, clockBright:35, clockMoveSec:30 };
    var c = load(), ov = null, idleT = null, last = Date.now(), bound = false;
    var camOk = false, camNo = false, permDone = false;
    var stream = null, video = null, ctx = null, camT = null, retryT = null, starting = false, token = 0;
    var cw = 96, ch = 54, cur = null, prev = null, have = false, warmEnd = 0, hits = 0;
    var clkT = null, clkMoveT = null, clkFadeT = null;

    function load() {
      try { return $.extend({}, DEF, JSON.parse(localStorage.getItem(KEY) || "{}")); }
      catch(e) { return $.extend({}, DEF); }
    }
    function store() { ls(KEY, JSON.stringify(c)); }
    function enabled() { return lsb(ON, false); }
    function camAvail() { return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia); }
    function visible() { return !!ov && ov.style.display == "block"; }
    function dbg(t) { if(!c.camDebug) return; var e = document.getElementById("tl-mo-dbg"); if(e) e.textContent = t; }

    // --- Kamera-Freigabe
    function askCam() {
      if(!camAvail()) { camNo = true; return Promise.resolve(); }
      return navigator.mediaDevices.getUserMedia({ video:{ facingMode:"user", width:320, height:180 }, audio:false })
        .then(function(s){ s.getTracks().forEach(function(t){ t.stop(); }); camOk = true; camNo = false; })
        .catch(function(e){ camNo = true; camOk = false; if(window.console) console.warn(T("Kamera nicht freigegeben:"), e); });
    }
    function initPerm() {
      if(permDone || !c.camEnabled) return;
      permDone = true;
      var q = navigator.permissions && navigator.permissions.query;
      if(!q) { askCam(); return; }
      navigator.permissions.query({ name:"camera" }).then(function(st){
        var apply = function(){
          if(st.state == "granted") { camOk = true; camNo = false; }
          else if(st.state == "denied") { camOk = false; camNo = true; }
        };
        st.onchange = apply;
        if(st.state == "granted" || st.state == "denied") apply(); else askCam();
      }).catch(askCam);
    }
    function camText() {
      if(!camAvail()) return window.isSecureContext === false ? T("nur \u00fcber https oder localhost") : T("nicht verf\u00fcgbar");
      return camNo ? T("gesperrt") : (camOk ? T("freigegeben") : T("noch nicht freigegeben"));
    }

    // --- Kamera: Start / Bild vergleichen / Stop
    function camStart() {
      if(!c.camEnabled || stream || starting || camNo || !camOk || !camAvail()) return;
      starting = true;
      var tk = ++token;
      navigator.mediaDevices.getUserMedia({ video:{ facingMode:"user", width:{ ideal:320 }, height:{ ideal:180 },
                                                   frameRate:{ ideal:5, max:10 } }, audio:false })
      .then(function(s){
        if(!visible() || tk != token) { s.getTracks().forEach(function(t){ t.stop(); }); return; }
        var p = String(c.camRes).split("x").map(Number);
        cw = p[0] || 96; ch = p[1] || 54;
        cur = new Uint8Array(cw*ch); prev = new Uint8Array(cw*ch);
        have = false; hits = 0; warmEnd = Date.now() + c.camWarmup*1000;
        stream = s;
        var tr = s.getVideoTracks()[0];
        if(tr) tr.onended = function(){
          if(tk != token) return;
          camStop();
          if(visible()) retryT = setTimeout(camStart, 3000);
        };
        video = document.createElement("video");
        video.muted = true; video.playsInline = true; video.setAttribute("playsinline", "");
        video.srcObject = s;
        var cv = document.createElement("canvas"); cv.width = cw; cv.height = ch;
        ctx = cv.getContext("2d", { willReadFrequently:true });
        return video.play().then(function(){ if(tk == token) camT = setTimeout(sample, c.camInterval); });
      })
      .catch(function(e){
        if(window.console) console.warn(T("Kamera-Start fehlgeschlagen:"), e);
        if(tk == token) camStop();          // Antippen weckt weiterhin auf
      })
      .then(function(){ starting = false; });
    }
    function sample() {
      camT = null;
      if(!visible() || !stream || !video || !ctx) { camStop(); return; }
      if(video.readyState < 2) { camT = setTimeout(sample, c.camInterval); return; }
      try {
        ctx.drawImage(video, 0, 0, cw, ch);
        var px = ctx.getImageData(0, 0, cw, ch).data, n = cw*ch, i, p;
        for(i = 0, p = 0; i < n; i++, p += 4) cur[i] = (px[p]*77 + px[p+1]*150 + px[p+2]*29) >> 8;
        if(have && Date.now() >= warmEnd) {
          var th = c.camPixelDiff, chg = 0;
          for(i = 0; i < n; i++) { var d = cur[i] - prev[i]; if(d >= th || d <= -th) chg++; }
          var pct = chg*100/n;
          hits = pct >= c.camAreaPct ? hits+1 : 0;
          dbg(T("Bewegung ")+pct.toFixed(1)+T("% (Ziel ")+c.camAreaPct+T("%) Treffer ")+hits+"/"+c.camHits);
          if(hits >= c.camHits) { wake(); return; }
        } else dbg(T("Aufw\u00e4rmen \u2026"));
        var t = prev; prev = cur; cur = t; have = true;
      } catch(e) { camStop(); return; }
      camT = setTimeout(sample, c.camInterval);
    }
    function camStop() {
      token++;
      clearTimeout(camT); camT = null; clearTimeout(retryT); retryT = null;
      if(video) { try { video.pause(); video.srcObject = null; } catch(e) {} video = null; }
      if(stream) { stream.getTracks().forEach(function(t){ t.onended = null; t.stop(); }); stream = null; }
      ctx = null; cur = prev = null; have = false;
    }
    function camRestart() { if(stream || starting) { camStop(); if(visible()) camStart(); } }

    // --- Vorhang + Uhr
    function makeOverlay() {
      if(ov) return;
      ov = document.createElement("div");
      ov.id = "tl-motion";
      ov.innerHTML = '<div id="tl-mo-dbg"></div><div id="tl-mo-clock"><div></div><div></div></div>';
      document.body.appendChild(ov);
      // Antippen/Klicken weckt auf; das Antippen loest dabei nichts auf der Seite aus
      var stop = function(e){ e.preventDefault(); e.stopPropagation(); };
      ov.addEventListener("pointerdown", function(e){ stop(e); wake(); });
      ["click","pointerup","touchstart","touchend","mousedown","mouseup"].forEach(function(ev){
        ov.addEventListener(ev, stop, { passive:false });
      });
    }
    function clk() { return document.getElementById("tl-mo-clock"); }
    function clkText() {
      var e = clk(); if(!e) return;
      var d = new Date();
      e.children[0].textContent = d.toLocaleTimeString(LANG == "en" ? "en-GB" : "de-DE", { hour:"2-digit", minute:"2-digit" });
      e.children[1].textContent = d.toLocaleDateString(LANG == "en" ? "en-GB" : "de-DE", { weekday:"long", day:"numeric", month:"long" });
    }
    function clkPlace() {
      var e = clk(); if(!e) return;
      var W = window.innerWidth, H = window.innerHeight, m = 30;
      e.style.left = (m + Math.random()*Math.max(0, W - e.offsetWidth - 2*m))+"px";
      e.style.top  = (m + Math.random()*Math.max(0, H - e.offsetHeight - 2*m))+"px";
    }
    function clkTick() {
      clearTimeout(clkT);
      var n = new Date();
      clkT = setTimeout(function(){ clkText(); clkTick(); }, (60 - n.getSeconds())*1000 - n.getMilliseconds() + 50);
    }
    function clkMove() {
      clearTimeout(clkMoveT);
      clkMoveT = setTimeout(function(){
        var e = clk();
        if(e) {
          e.style.opacity = "0";
          clkFadeT = setTimeout(function(){ clkPlace(); e.style.opacity = String(c.clockBright/100); }, 650);
        }
        clkMove();
      }, Math.max(5, c.clockMoveSec)*1000);
    }
    function clkStart() {
      var e = clk(); if(!e || !c.clockEnabled) return;
      e.style.fontSize = c.clockSize+"vmin";
      e.style.opacity = String(c.clockBright/100);
      e.style.display = "block";
      clkText(); clkPlace(); clkTick(); clkMove();
    }
    function clkStop() {
      clearTimeout(clkT); clearTimeout(clkMoveT); clearTimeout(clkFadeT); clkT = clkMoveT = clkFadeT = null;
      var e = clk(); if(e) e.style.display = "none";
    }

    function sleep(force) {
      if(!force && (!enabled() || $("dialog[open],#tl-alarm").length || Voice.busy())) { reset(); return; }   // Dialog offen: wach bleiben
      makeOverlay();
      ov.style.display = "block";
      $("html").toggleClass("tl-motion-dark", !!c.hidePage);
      dbg("");
      clkStart();
      camStart();
    }
    function wake() {
      camStop(); clkStop();
      $("html").removeClass("tl-motion-dark");
      if(ov) ov.style.display = "none";
      reset();
    }
    function check() {
      if(visible() || !enabled()) return;
      var rest = c.idleMin*60000 - (Date.now() - last);
      if(rest > 500) { clearTimeout(idleT); idleT = setTimeout(check, rest); return; }
      sleep();
    }
    function reset() {
      last = Date.now();
      clearTimeout(idleT);
      if(enabled()) idleT = setTimeout(check, c.idleMin*60000);
    }
    function bind() {
      if(bound) return;
      bound = true;
      var act = function(){ last = Date.now(); };
      ["pointerdown","touchstart","keydown","wheel"].forEach(function(ev){
        document.addEventListener(ev, act, { passive:true, capture:true });
      });
      document.addEventListener("visibilitychange", function(){
        if(document.visibilityState == "hidden") camStop(); else if(visible()) camStart();
      });
    }
    function apply() {                         // an/aus
      if(enabled()) { bind(); initPerm(); reset(); }
      else { clearTimeout(idleT); if(visible()) wake(); }
    }

    // --- Untermenue (Dialog)
    function dialog() {
      var rng = function(k, label, min, max, step, unit){
        return '<label><span class="tl-lh">'+label+'<b data-mv="'+k+'" data-u="'+unit+'">'+c[k]+unit+'</b></span>'+
               '<input type="range" data-mo="'+k+'" min="'+min+'" max="'+max+'" step="'+step+'" value="'+c[k]+'"></label>';
      };
      var chk = function(k, label){
        return '<label class="tl-chk"><input type="checkbox" data-mo="'+k+'"'+(c[k] ? " checked" : "")+'> '+label+'</label>';
      };
      var d = openDlg(
        '<form method="dialog" class="tl-form tl-small tl-mo-form">'+
          T('<header><div><h3>Standby</h3><div class="tl-sub">nur dieses Ger\u00e4t / dieser Browser</div></div>')+
            T('<button type="button" class="tl-x" data-close="ok" aria-label="Schlie\u00dfen">')+ic("x")+'</button></header>'+
          '<label class="tl-chk"><input type="checkbox" name="on"'+(enabled() ? " checked" : "")+T('> <b>Standby aktiv</b></label>')+
          T('<div class="tl-field"><span class="tl-lh">Abdunkeln</span></div>')+
          rng("idleMin", T("Nach"), 1, 30, 1, " min")+
          chk("hidePage", T("Seite darunter nicht zeichnen (spart Strom)"))+
          T('<hr><div class="tl-field"><span class="tl-lh">Uhr im Standby<small>wandert, schont OLED</small></span></div>')+
          chk("clockEnabled", T("Uhr und Datum anzeigen"))+
          '<div class="tl-row">'+rng("clockSize", T("Gr\u00f6\u00dfe"), 3, 20, 1, "")+rng("clockBright", T("Helligkeit"), 10, 100, 5, " %")+'</div>'+
          rng("clockMoveSec", T("Verschieben alle"), 10, 300, 10, " s")+
          T('<hr><div class="tl-field"><span class="tl-lh">Aufwachen per Kamera<small>Antippen weckt immer auf</small></span></div>')+
          chk("camEnabled", T("Bewegung vor der Kamera erkennen"))+
          T('<div class="tl-sub">Kamera: <span data-camst>')+camText()+'</span> '+
            T('<button type="button" class="tl-btn tl-mini" data-camask>Freigabe anfragen</button></div>')+
          '<div class="tl-row">'+rng("camInterval", T("Pr\u00fcfintervall"), 200, 2000, 100, " ms")+
            rng("camPixelDiff", T("Pixel-Schwelle"), 5, 80, 1, "")+'</div>'+
          '<div class="tl-row">'+rng("camAreaPct", T("Bewegungsfl\u00e4che"), 0.5, 20, 0.5, " %")+
            rng("camHits", T("Treffer in Folge"), 1, 6, 1, "\u00d7")+'</div>'+
          '<div class="tl-row">'+rng("camWarmup", T("Startverz\u00f6gerung"), 0, 10, 1, " s")+
            T('<label><span class="tl-lh">Analyse-Aufl\u00f6sung</span><select data-mo="camRes">')+
              ["64x36","96x54","160x90"].map(function(r){
                return '<option'+(c.camRes == r ? " selected" : "")+'>'+r+'</option>'; }).join("")+
            '</select></label></div>'+
          chk("camDebug", T("Messwert im Dunkeln anzeigen (zum Einstellen)"))+
          '<footer>'+
            T('<button type="button" class="tl-btn" data-modef>Standardwerte</button>')+
            '<span class="tl-sp"></span>'+
            T('<button type="button" class="tl-btn" data-motest>Jetzt testen</button>')+
            T('<button type="submit" class="tl-btn tl-primary" value="ok">Fertig</button>')+
          '</footer>'+
        '</form>');
      var f = d.querySelector("form");
      $(f).on("input change", "[data-mo]", function(){
        var k = $(this).attr("data-mo");
        c[k] = this.type == "checkbox" ? this.checked : this.type == "range" ? parseFloat(this.value) : this.value;
        $(f).find("b[data-mv="+k+"]").text(c[k]+$(f).find("b[data-mv="+k+"]").attr("data-u"));
        store();
        if(k == "idleMin") reset();
        if(k == "camRes") camRestart();
        if(k == "camEnabled") { if(c.camEnabled) { initPerm(); if(visible()) camStart(); } else camStop(); }
        if(k == "camDebug" && !c.camDebug) dbg("");
      });
      $(f.on).on("change", function(){
        ls(ON, this.checked); apply();
        $("input[data-ls="+ON+"]").prop("checked", this.checked);   // Haken im Einstellungs-Dialog
      });
      $(f).on("click", "[data-camask]", function(){
        camNo = false;
        askCam().then(function(){ $(f).find("[data-camst]").text(camText()); });
      });
      $(f).on("click", "[data-modef]", function(){
        c = $.extend({}, DEF); store(); reset(); camRestart();
        d.close("ok"); setTimeout(dialog, 50);
      });
      $(f).on("click", "[data-motest]", function(){
        if(!enabled()) { ls(ON, true); apply(); $("input[data-ls="+ON+"]").prop("checked", true); }
        $("dialog[open]").each(function(){ this.close("ok"); });
        setTimeout(function(){ sleep(true); }, 300);
      });
    }

    return { apply:apply, dialog:dialog, sleep:sleep, wake:wake, alarm:function(){ if(visible()) wake(); } };
  })();

  // ---------------------------------------------------------------- Sprachsteuerung
  // Wakeword (im Browser ueber das eigene Mikrofon und/oder per ESP als FHEM-Ereignis) -> "Ja?" -> Spracherkennung
  // -> Reading in FHEM. Antworten aus FHEM werden vorgelesen (Browser/Fully) oder an ein Reading weitergegeben.
  // Alles pro Geraet/Browser (localStorage), eigene Karte in den Einstellungen. An/aus: Knopf mit den drei Wellen.
  // Die Erkennung selbst steckt in tiles_wakeword.js (gleicher Ordner) und wird nur bei Bedarf geladen.
  var VC_SRC = (document.currentScript && document.currentScript.src || "").replace(/[?#].*$/, "");
  var Voice = (function(){
    var KEY = "tl_voiceCfg", ON = "tl_voice";
    var DEF = { ww:false, model:"alexa", modelName:"Alexa", sens:"normal", vad:true, strict:null, dbg:false, lock:true,         // Wakeword im Browser
                esp:false, espDev:"", espRd:"wakeword", espVal:"",                            // Wakeword per ESP
                tts:false, out:"browser",                                                     // Antworten vorlesen
                sttDev:"", sttRd:"STT_output", sttId:true,                                    // Pfade; Geraet "" = aktuelle FHEMWEB-Instanz
                inDev:"", inRd:"TTS_input", outDev:"", outRd:"TTS_output", dv:2,
                micDelay:1000, silence:1500, ttsMin:1800,
                stt:"cloud",                                                                  // Spracherkennung: cloud = Google, local = im Geraet (Chrome am PC ab 139)
                pcm:"tab",                                                                    // Aufnahme am PC: tab = genau wie am Tablet, db = eigenes Mikro mit Pegelanzeige
                ack:"ja" };                                                                   // Quittung: ja = "Ja?", ton = kurzer Ton, aus = nichts
    // f: Schwelle des Modells anpassen, w: ueber so viele Modellwerte mitteln (mehr = ruhiger, Modell selbst: meist 5)
    var SENS = { low:  { n:"Niedrig (unruhiger Raum)", w:8, f:function(p){ return p + (1 - p)*.5; } },
                 normal:{ n:"Normal",    f:function(p){ return p; } },
                 high: { n:"Hoch",      f:function(p){ return p*.9; } },
                 max:  { n:"Sehr hoch", f:function(p){ return p*.75; } } };
    // Strenge Pruefung: das Modell muss ueber laengere Zeit sicher sein, ein halbes Wakeword ("James") reicht dann nicht.
    // Passt nur zu Modellen, die lange genug ausschlagen -> automatisch an bei "Hey James", sonst per Haken
    var STRICT_W = 30, STRICT_AUTO = { "tater:hey_james":1 };
    function strict() { return c.strict == null ? !!STRICT_AUTO[c.model] : !!c.strict; }
    var DEVRE = /^[\w.]+$/, RDRE = /^[\w.\-\/]+$/;
    var c = load(), busy = false, speaking = false, fhemTalk = false, listening = false, sayId = 0, held = false;
    var rec = null, finishCur = null, status = "aus", problem = false, bubT = null, inf = null;

    function load() {
      try {
        var o = JSON.parse(localStorage.getItem(KEY) || "{}");
        // frueher war "global" der Standard: einmalig auf die aktuelle Instanz umstellen (dv = schon umgestellt)
        if(!o.dv) ["sttDev", "inDev", "outDev"].forEach(function(k){ if(o[k] == "global") delete o[k]; });
        return $.extend({}, DEF, o);
      } catch(e) { return $.extend({}, DEF); }
    }
    function store() { ls(KEY, JSON.stringify(c)); }
    // FHEMWEB-Instanz, ueber die diese Seite laeuft (WEB, WEBtablet ...)
    function self() { return webName || $("body").attr("data-webName") || "global"; }
    function dev(k) { return c[k] || (k == "espDev" ? "" : self()); }
    function hasWw() { return c.ww || c.esp; }                         // dann gibt es den Knopf
    function active() { return !hasWw() || lsb(ON, true); }            // Knopf auf "an" (ohne Knopf: immer)
    function isFully() { return typeof fully != "undefined" && typeof fully.textToSpeech == "function"; }
    function SR() { return window.SpeechRecognition || window.webkitSpeechRecognition; }
    function isPc() { return !/Android|Mobile/i.test(navigator.userAgent); }
    function lang() { return LANG == "en" || $("body").attr("data-language") == "EN" ? "en-US" : "de-DE"; }
    // Erkennung direkt im Geraet: braucht einmalig ein Sprachpaket (laedt der Browser), danach geht kein Ton ins Internet
    function canLocal() { var R = SR(); return !!R && typeof R.available == "function" && typeof R.install == "function"; }
    function isLocal() { return c.stt == "local" && canLocal(); }
    function sttState(load) {
      var h = $("[data-vcstt]"), R = SR(), o = function(){ return { langs:[lang()], processLocally:true }; };
      if(!isLocal()) { h.text(""); return; }
      var ok = T("\u2713 Sprachpaket ist da. Der Ton bleibt auf diesem Ger\u00e4t."), bad = T("Sprachpaket fehlt: ");
      h.text(T("Pr\u00fcfe Sprachpaket \u2026"));
      Promise.resolve().then(function(){ return R.available(o()); }).then(function(a){
        log(T("SPRACHPAKET ")+lang()+": "+a);
        if(a == "available") return ok;
        if(a == "unavailable") return bad+T("Dieser Browser bietet ")+lang()+T(" nicht an. Bitte wieder Google w\u00e4hlen.");
        if(!load) return bad+(a == "downloading" ? T("wird gerade geladen.") : T("bitte einmal auf Google und wieder zur\u00fcck stellen."));
        h.text(T("Lade Sprachpaket \u2026 (einmalig, kann etwas dauern)"));
        return R.install(o()).then(function(y){ log(T("SPRACHPAKET Installation: ")+y); return y ? ok : bad+T("Laden hat nicht geklappt."); });
      }).catch(function(e){ log(T("SPRACHPAKET Fehler: ")+e); return bad+e; }).then(function(t){ if(isLocal()) h.text(t); });
    }
    function shown() { return document.visibilityState == "visible"; }

    // --- Knopf und Sprechblase
    function draw() {
      var on = active(), cl = !on ? "off" : listening ? "listen" : speaking || fhemTalk ? "speak" : busy ? "wait" : problem ? "err" : "on";
      $("#tl-voice").attr({ "data-st":cl, "aria-pressed":String(on),
        title:(on ? T("Wakeword ausschalten") : T("Wakeword einschalten"))+(c.ww ? " ("+status+")" : "") });
      $("[data-vcst]").text(status);
    }
    function setStatus(t, err) { status = t; problem = !!err; draw(); }
    var mouthOn = false;
    function mouth(on) { mouthOn = on; $("#tl-vbub").toggleClass("tl-talking", on); }
    // st: speak = gruen, jetzt sprechen | think = orange, warten | bad = nicht verstanden | ok = gesendet; bar: Restzeit als Balken
    var bubA = null;
    function bubble(t, ms, st, bar) {
      var b = $("#tl-vbub");
      if(!b.length) b = $('<div id="tl-vbub"><span class="tl-vi" aria-hidden="true"><span class="tl-wv"><i></i><i></i><i></i></span></span><div class="tl-vc" role="status" aria-live="polite"></div></div>').appendTo("body");
      // Die Blase bleibt stehen und verwandelt sich: Groesse gleitet von alt nach neu, Farbe blendet
      var k = b.children(".tl-vc"), open = b.hasClass("tl-show"), old = open ? b[0].getBoundingClientRect() : null;
      var swap = open && b.attr("data-st") != (st || "");
      if(bubA) { bubA.cancel(); bubA = null; }
      k.css({ width:"", flex:"" });
      k.empty().append($('<div class="tl-vt"></div>').toggleClass("tl-swap", swap).text(t));
      b.attr("data-st", st || "").toggleClass("tl-talking", mouthOn).toggleClass("tl-lv", !!mic).addClass("tl-show");
      if(st == "speak" && mic && mic.box) k.append(mic.box);
      if(bar > 0) $('<i class="tl-vbar"></i>').css("animation-duration", Math.round(bar)+"ms").appendTo(k);
      if(old && b[0].animate && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
        var nw = b[0].getBoundingClientRect();
        if(Math.abs(nw.width - old.width) > 1 || Math.abs(nw.height - old.height) > 1) {
          k.css({ width:Math.ceil(k[0].getBoundingClientRect().width)+"px", flex:"none" });       // Text bricht unterwegs nicht um
          var an = bubA = b[0].animate([{ width:old.width+"px", height:old.height+"px" }, { width:nw.width+"px", height:nw.height+"px" }],
                                       { duration:320, easing:"cubic-bezier(.3, .9, .3, 1)" });
          an.onfinish = function(){ if(bubA === an) { bubA = null; k.css({ width:"", flex:"" }); } };
        }
      }
      clearTimeout(bubT); bubT = setTimeout(function hide(){
        if(speaking || fhemTalk) bubT = setTimeout(hide, 500); else b.removeClass("tl-show");     // stehen lassen, bis fertig vorgelesen
      }, ms || 2500);
    }

    // --- Debug-Protokoll: nur in diesem Browser, letzte 200 Zeilen, keine Tonaufnahmen und kein gesprochener Text
    var LOG = "tl_voiceLog";
    function logGet() { try { return localStorage.getItem(LOG) || ""; } catch(e) { return ""; } }
    function log(t) {
      if(!c.dbg) return;
      var d = new Date(), z = function(n){ return ("0"+n).slice(-2); };
      var a = logGet().split("\n").filter(Boolean);
      a.push(z(d.getDate())+"."+z(d.getMonth()+1)+". "+z(d.getHours())+":"+z(d.getMinutes())+":"+z(d.getSeconds())+"  "+t);
      try { localStorage.setItem(LOG, a.slice(-200).join("\n")); } catch(e) {}
      logShow();
    }
    function logShow() { var x = $("[data-vclog]"); if(x.length) { x.val(logGet()); x[0].scrollTop = x[0].scrollHeight; } }
    function logHit(x) {
      var p = function(v){ return Math.round(v*100)+"%"; };
      log((x.hit ? T("AUSGEL\u00d6ST ") : T("verworfen  "))+T(" Spitze ")+p(x.peak)+T(" | Dauer ")+x.ms+T(" ms | Mittel ")+p(x.avg)+T(" (Schwelle ")+(x.cut*100).toFixed(1)+T("%) | Sprache ")+
        p(x.speech)+T(" | Pegel ")+Math.round(20*Math.log10(Math.max(1, x.level)/32768))+" dB"+
        (x.hit ? "" : T(" | Grund: ")+(!x.crossed ? T("zu kurz oder unsicher") : x.start ? T("direkt nach Mikrofonstart") : T("keine Sprache"))));
    }
    function logHead() {
      var m = {};
      try { m = wstream ? wstream.getAudioTracks()[0].getSettings() : {}; } catch(e) {}
      return T("tiles Wakeword-Protokoll (")+(typeof FW_version == "object" && FW_version["tiles.js"] || "")+")\n"+
        T("Modell: ")+withVer(c.modelName, modelVer(c.model))+" ("+c.model+T(") | Empfindlichkeit: ")+c.sens+T(" | streng: ")+strict()+T(" | Filter: ")+c.vad+T(" | Browser-Wakeword: ")+c.ww+" | ESP: "+c.esp+"\n"+
        T("Mikro: ")+JSON.stringify({ name:(function(){ try { return wstream.getAudioTracks()[0].label; } catch(e) { return "?"; } })(), rate:m.sampleRate, noiseSuppression:m.noiseSuppression, autoGainControl:m.autoGainControl, echoCancellation:m.echoCancellation })+"\n"+
        "Browser: "+navigator.userAgent+"\n\n";
    }

    // --- Zeitmessung (nur mit Debug-Protokoll): eine Zeile je Sitzung, Millisekunden ab dem Ausloesen
    var mt = null, lastMt = 0, fr = 0, frBase = 0, frLag = null, muteAt = 0;
    function mark(t) { if(mt) mt.s.push(t+" +"+Math.round(performance.now() - mt.t0)); }
    function markStart() {
      var now = performance.now();
      mt = c.dbg ? { t0:now, s:[] } : null;
      if(mt) {
        mt.s.push(T("Pause davor ")+(lastMt ? Math.round((now - lastMt)/60000)+" min" : T("erste Sitzung")));
        if(frLag !== null) mt.s.push(T("Audio-R\u00fcckstau ")+Math.round(frLag)+" ms");
        setTimeout(function(){ mark(T("Seite reagiert")); }, 0);
      }
      lastMt = now; frLag = null;
    }
    function markEnd() { if(mt) { log(T("ZEITEN ms  ")+mt.s.join(" | ")); mt = null; } }

    // --- An FHEM senden. ";" trennt in FHEM Befehle -> verdoppeln
    function setReading(dev, rd, txt) {
      if(typeof FW_cmd != "function" || !DEVRE.test(dev) || !RDRE.test(rd)) return;
      txt = $.trim(String(txt).replace(/[\r\n]+/g, " ").replace(/;/g, ";;"));
      FW_cmd(root()+"?cmd="+encodeURIComponent("setreading "+dev+" "+rd+" "+txt)+"&XHR=1");
    }

    // --- Sprachausgabe
    function say(txt, cb) {
      txt = $.trim(spoken(String(txt).replace(/_/g, " ")));
      if(!txt) { if(cb) cb(); return; }
      if(c.out == "fhem") {
        // gleicher Pfad fuer Antwort und Ausgabe: wuerde sich endlos selbst ausloesen
        if(c.tts && dev("outDev") == dev("inDev") && c.outRd == c.inRd) bubble(T("Pfade: Antwort und Ausgabe sind gleich"), 5000);
        else {
          setReading(dev("outDev"), c.outRd, txt);
          var sid = ++sayId;                                 // Ende unbekannt: Wellen fuer die geschaetzte Dauer bewegen
          fhemTalk = true; draw(); mouth(true);
          setTimeout(function(){ if(sid == sayId) { fhemTalk = false; draw(); mouth(false); } }, Math.max(1500, txt.length*90 + 800));
        }
        if(cb) cb();
        return;
      }
      var id = ++sayId, done = false, guard = null, mk = cb ? mark : function(){};
      var end = function(why){
        if(done) return;
        mk(T("Ansage Ende (")+why+")");
        done = true; clearTimeout(guard);
        if(id == sayId) { speaking = false; draw(); mouth(false); }
        if(cb) cb();
      };
      speaking = true; fhemTalk = false; draw();
      if(isFully()) {                                       // Fully meldet kein Ende -> Dauer schaetzen
        try { fully.textToSpeech(txt); mouth(true); mk(T("an Fully \u00fcbergeben")); guard = setTimeout(end, Math.max(c.ttsMin, txt.length*90 + 800), T("Dauer gesch\u00e4tzt")); return; } catch(e) {}
      }
      var syn = window.speechSynthesis;
      if(!syn) { bubble(T("Keine Sprachausgabe verf\u00fcgbar"), 4000); end(T("keine Ausgabe")); return; }
      try {
        // cancel() direkt vor speak() klingt auf Android abgehackt -> nur wenn wirklich noch etwas laeuft
        if(syn.speaking || syn.pending) { mk(T("alte Ausgabe hing noch")); syn.cancel(); }
        var u = new SpeechSynthesisUtterance(txt), vs = syn.getVoices();
        var v = vs.filter(function(x){ return x.name == lsg("tl_tts_voice"); })[0] ||
                vs.filter(function(x){ return x.lang.toLowerCase().indexOf(LANG) == 0; })[0];
        u.lang = v ? v.lang : LANG == "en" ? "en-US" : "de-DE";
        if(v) u.voice = v;
        u.rate = +(lsg("tl_tts_rate") || 1); u.pitch = +(lsg("tl_tts_pitch") || 1);
        mk(T("Stimme ")+(v ? v.name+(v.localService ? T(" (lokal)") : " (ONLINE)") : T("Standard")));
        u.onstart = function(){ if(!done && id == sayId) mouth(true); mk(T("Ansage h\u00f6rbar")); };
        u.onend = function(){ end(T("gemeldet")); };
        u.onerror = function(e){
          if(e && e.error == "not-allowed") bubble(T("Bitte einmal tippen (Sprachausgabe gesperrt)"), 5000);
          end(T("Fehler ")+(e && e.error));
        };
        guard = setTimeout(end, txt.length*150 + 5000, T("NOTBREMSE, Browser meldete kein Ende"));     // Android meldet manchmal nie ein Ende
        syn.speak(u);
        mk(T("speak() aufgerufen"));
      } catch(e) { end(T("Fehler ")+e); }
    }

    // --- Audio warmhalten: Android schaltet den Ausgang kurz nach dem letzten Ton ab, der Mikro-Ton klingt sonst
    // abgehackt. Waehrend der Sitzung laeuft darum ein unhoerbarer Ton.
    var kaCtx = null, kaOsc = null, kaT = null;
    function keepAlive(on) {
      clearTimeout(kaT);
      var AC = window.AudioContext || window.webkitAudioContext;
      if(!AC) return;
      if(on) try {
        kaCtx = kaCtx || new AC();
        if(!kaOsc) {
          var g = kaCtx.createGain(); g.gain.value = .0001; g.connect(kaCtx.destination);
          kaOsc = kaCtx.createOscillator(); kaOsc.frequency.value = 40; kaOsc.connect(g); kaOsc.start();
        }
        if(kaCtx.state == "suspended") kaCtx.resume().catch(function(){});
      } catch(e) {}
      else kaT = setTimeout(function(){                      // Endton und Antwort kommen noch
        if(kaOsc) { try { kaOsc.stop(); kaOsc.disconnect(); } catch(e) {} kaOsc = null; }
        if(kaCtx && kaCtx.state == "running") kaCtx.suspend().catch(function(){});
      }, 4000);
    }

    // --- "Wueuet": kurzer aufsteigender Ton statt "Ja?" - braucht keine Sprachausgabe. Nutzt den Ausgang von keepAlive
    function chime(cb) {
      var done = false, guard = null, end = function(why){
        if(done) return;
        done = true; clearTimeout(guard);
        mark(T("Ton Ende (")+why+")");
        if(cb) cb();
      };
      if(!kaCtx) return end(T("kein Audio"));
      guard = setTimeout(end, 1500, T("NOTBREMSE, Ton nicht m\u00f6glich"));
      kaCtx.resume().then(function(){
        if(done) return;                                     // zu spaet: nicht mehr ins offene Mikro toenen
        var t = kaCtx.currentTime + .02, len = .35, o = kaCtx.createOscillator(), g = kaCtx.createGain();
        o.type = "sine";
        o.frequency.setValueAtTime(380, t); o.frequency.exponentialRampToValueAtTime(1050, t + len);
        g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.35, t + .05);
        g.gain.setValueAtTime(.35, t + len - .1); g.gain.exponentialRampToValueAtTime(.0001, t + len);
        o.connect(g); g.connect(kaCtx.destination);
        o.onended = function(){ g.disconnect(); end(T("gemeldet")); };
        o.start(t); o.stop(t + len);
        mark(T("Ton gestartet"));
      }).catch(function(e){ end(T("Fehler ")+e); });
    }

    // --- Eigenes Mikro waehrend der Spracherkennung (nur PC, Android gibt es nicht zweimal her): Pegelanzeige, Pegel im
    // Protokoll, und dasselbe Signal wie beim Wakeword geht (verstaerkt) an die Erkennung.
    // WAYS: eigenes Signal oder Standardmikro, Einzelsatz oder Dauermodus. Jeder Versuch nimmt den naechsten Weg,
    // begonnen wird mit dem, der zuletzt Text geliefert hat.
    var mic = null, WAY = "tl_voiceWay", WAYS = [{ n:"eigenes Signal/Satz", own:1 }, { n:"eigenes Signal/Dauer", own:1, cont:1 },
                                                { n:"Standardmikro/Satz" }, { n:"Standardmikro/Dauer", cont:1 }];
    var peakDb = -45;                                        // lautester Sprachpegel der letzten Sitzung -> Verstaerkung
    function db(x) { return 20*Math.log10(Math.max(x, 1e-5)); }
    function micOpen() {
      if(mic) return Promise.resolve();
      if(!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return Promise.resolve();
      var fc = finishCur;
      return navigator.mediaDevices.getUserMedia({ video:false,
        audio:{ channelCount:1, echoCancellation:false, noiseSuppression:true, autoGainControl:true } }).then(function(s){
        if(finishCur !== fc || !fc) { s.getTracks().forEach(function(t){ t.stop(); }); return; }
        var x = new AudioContext(), src = x.createMediaStreamSource(s), an = x.createAnalyser(), g = x.createGain(),
            lim = x.createDynamicsCompressor(), out = x.createMediaStreamDestination();
        an.fftSize = 2048;
        var gain = Math.max(1, Math.min(20, Math.pow(10, (-22 - peakDb)/20)));
        g.gain.value = gain; lim.threshold.value = -8; lim.ratio.value = 20; lim.attack.value = .002; lim.release.value = .1;
        src.connect(an); src.connect(g); g.connect(lim); lim.connect(out);
        var m = mic = { s:s, x:x, out:out, gain:gain, buf:new Float32Array(an.fftSize), now:-100, max:-100, floor:0, loud:0, quiet:0, spoke:false, tick:null, on:false, win:[], hist:[] };
        m.box = $('<div class="tl-vm" aria-hidden="true"><span>'+new Array(37).join("<b></b>")+'</span><em></em></div>')[0];
        m.bars = [].slice.call(m.box.firstChild.children); m.lv = m.bars.map(function(){ return 0; });
        m.t = setInterval(function(){                        // alle 50 ms
          an.getFloatTimeDomainData(m.buf);
          for(var i = 0, e = 0; i < m.buf.length; i++) e += m.buf[i]*m.buf[i];
          var d = m.now = db(Math.sqrt(e/m.buf.length));
          if(!m.on) return;
          m.max = Math.max(m.max, d); m.floor = Math.min(m.floor, d);
          m.win.push(d); if(m.win.length >= 10) { m.hist.push(Math.round(Math.max.apply(null, m.win))); m.win = []; }
          var talk = d > Math.max(-60, m.floor + 12) && d > m.max - 25;
          if(talk) { if(m.spoke && m.quiet >= 600) m.pauses++; m.loud += 50; m.quiet = 0; } else m.quiet += 50;
          if(m.loud >= 250) m.spoke = true;
          if(m.box) {
            // Tonspur: laeuft von rechts nach links, laute Stellen hoch
            m.lv.shift(); m.lv.push(Math.max(.08, Math.min(1, (d + 65)/55)));
            for(i = 0; i < m.bars.length; i++) m.bars[i].style.transform = "scaleY("+m.lv[i].toFixed(2)+")";
            m.box.lastChild.textContent = Math.round(d)+" dB \u00b7 "+(!talk ? (m.spoke ? "Pause "+dec((m.quiet/1000).toFixed(1))+" s" : T("still")) : d < -45 ? T("sehr leise") : d < -8 ? T("Sprache") : T("zu laut"));
          }
          if(m.tick) m.tick();
        }, 50);
        return x.resume();
      }).catch(function(e){ log(T("PEGEL nicht m\u00f6glich: ")+(e && e.name || e)); micClose(); });
    }
    function micClose() {
      if(!mic) return;
      var m = mic; mic = null;
      clearInterval(m.t); m.s.getTracks().forEach(function(t){ t.stop(); });
      if(m.spoke) peakDb = m.max;
      m.x.close().catch(function(){});
    }
    function micArm(on) { if(!mic) return; mic.on = on; if(on) { mic.max = -100; mic.floor = 0; mic.loud = mic.quiet = 0; mic.spoke = false; mic.pauses = 0; mic.win = []; mic.hist = []; } }

    // --- Wakeword im Browser. Das Mikro ist nur offen, solange gewartet wird: waehrend "Ja?" und Spracherkennung
    // ist es frei, sonst bekommt Android/Google keins. sync() gleicht Soll und Ist ab, darf jederzeit gerufen werden.
    var engP = null, wctx = null, wstream = null, wsrc = null, wnode = null, det = null, detKey = "";
    var syncing = false, again = false, blocked = false, retryT = null, muted = false, muteTo = 0, lock = null, locking = false;
    function wanted() { return c.ww && active() && !busy && !held && !blocked && shown(); }
    function wkey() { return [c.model, c.sens, c.vad, strict(), c.dbg].join("/"); }
    function engine() {
      if(window.VoiceWakeEngine) return Promise.resolve(window.VoiceWakeEngine);
      if(!engP) {
        engP = new Promise(function(ok, no){
          var s = document.createElement("script");
          s.src = (VC_SRC ? VC_SRC.replace(/[^\/]*$/, "") : root()+"/pgm2/")+"tiles_wakeword.js";
          s.onload = function(){ window.VoiceWakeEngine ? ok(window.VoiceWakeEngine) : no(new Error(T("tiles_wakeword.js ist defekt"))); };
          s.onerror = function(){ no(new Error(T("tiles_wakeword.js nicht gefunden"))); };
          document.head.appendChild(s);
        });
        engP.catch(function(){ engP = null; });
      }
      return engP;
    }
    function sync() {
      lockSync();
      if(syncing) { again = true; return; }
      syncing = true;
      var step = function(){
        again = false;
        if(wstream && (!wanted() || detKey != wkey())) close();
        return (wanted() && !wstream ? open() : Promise.resolve()).then(function(){ if(again) return step(); });
      };
      step().then(function(){
        if(!wstream && !blocked) setStatus(!c.ww ? T("aus") : !active() ? T("ausgeschaltet") : T("pausiert"));
      }).catch(fail).then(function(){
        syncing = false;
        if(again) sync();
      });
    }
    function open() {
      clearTimeout(retryT);
      if(!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.AudioWorkletNode) {
        var e = new Error(T("kein Mikrofonzugriff \u2013 die Seite muss \u00fcber https laufen")); e.fatal = true;
        return Promise.reject(e);
      }
      setStatus(T("startet \u2026"));
      var eng, key = wkey();
      return engine().then(function(x){
        eng = x;
        if(det && detKey == key) return;
        var se = SENS[c.sens] || SENS.normal;
        return eng.createDetector(c.model, strict() ? function(p){ return se.f(p) - .05; } : se.f, { window:strict() ? STRICT_W : se.w, vad:c.vad, dither:strict(), log:c.dbg ? logHit : null }).then(function(x){ det = x; detKey = key; });
      }).then(function(){
        if(wctx) return;
        var ctx = new AudioContext({ sampleRate: eng.sampleRate });
        return eng.addWorklet(ctx).then(function(){ wctx = ctx; }, function(e){ ctx.close(); throw e; });
      }).then(function(){
        if(!wanted()) return null;
        // Echo-Unterdrueckung aus: sonst schaltet Android in den Telefonie-Modus (leiser, dumpfer Ton)
        return navigator.mediaDevices.getUserMedia({ video:false,
          audio:{ channelCount:1, echoCancellation:false, noiseSuppression:true, autoGainControl:true } });
      }).then(function(s){
        if(!s) return;
        wstream = s;
        if(!wanted()) { close(); return; }                   // inzwischen Sitzung gestartet oder ausgeschaltet
        s.getAudioTracks()[0].onended = function(){ close(); clearTimeout(retryT); retryT = setTimeout(sync, 3000); };
        det.reset();
        var d = det;
        wnode = new AudioWorkletNode(wctx, "voice-wake-frames");
        fr = 0; frBase = Infinity; muteAt = 0;
        wnode.port.onmessage = function(e){
          if(!wstream) return;
          var lag = wctx.currentTime - ++fr*.01;             // Audio-Uhr gegen verarbeitete 10-ms-Bloecke
          if(lag < frBase) frBase = lag;
          frLag = (lag - frBase)*1000;
          frame(d, e.data);
        };
        wsrc = wctx.createMediaStreamSource(s);
        wsrc.connect(wnode); wnode.connect(wctx.destination);  // Ausgang ist stumm, haelt nur die Verarbeitung am Laufen
        wctx.resume().then(ready, function(){});
        // Ohne Beruehrung der Seite darf der Browser evtl. noch kein Audio starten
        setTimeout(function(){
          if(!wstream || wctx.state == "running") return;
          setStatus(T("wartet auf Antippen"), true);
          bubble(T("Einmal tippen, um das Wakeword zu starten"), 6000);
        }, 700);
      });
    }
    function ready() { if(wstream && wctx.state == "running") setStatus(T("h\u00f6rt auf \u201e")+c.modelName+T("\u201c")); }
    function close() {
      if(wnode) { wnode.port.onmessage = null; try { wnode.disconnect(); } catch(e) {} wnode = null; }
      if(wsrc) { try { wsrc.disconnect(); } catch(e) {} wsrc = null; }
      if(wstream) { wstream.getTracks().forEach(function(t){ t.onended = null; t.stop(); }); wstream = null; }
      if(wctx) wctx.suspend().catch(function(){});
    }
    function fail(err) {
      if(window.console) console.warn(T("Wakeword:"), err);
      close();
      var n = err && err.name, no = n == "NotAllowedError" || n == "SecurityError", old = n == "CompileError" || n == "LinkError";
      blocked = no || old || !!(err && err.fatal);           // dauerhaft: erst nach Aus/An oder Einstellung neu versuchen
      var t = no ? T("Mikrofon nicht freigegeben") : old ? T("Browser zu alt (Chrome 137 oder neuer n\u00f6tig)") : errT(err && err.message || String(err));
      if(status != T("Fehler: ")+t && lastErr != t) bubble(T("Wakeword: ")+t, 6000);
      lastErr = t;
      setStatus(T("Fehler: ")+t, true);
      clearTimeout(retryT);
      if(!blocked) retryT = setTimeout(sync, 30000);
    }
    var lastErr = "";
    function frame(d, data) {                                // 10 ms Ton
      if(speaking || (window.speechSynthesis && speechSynthesis.speaking)) {   // eigene Ausgabe nicht mithoeren
        if(!muteAt) muteAt = performance.now();
        muted = true; muteTo = performance.now() + 400; return;
      }
      if(muted) {
        if(performance.now() < muteTo) return;
        muted = false; d.reset();
        if(muteAt && performance.now() - muteAt > 15000) log(T("TAUB  ")+Math.round((performance.now() - muteAt)/1000)+T(" s nicht zugeh\u00f6rt (Sprachausgabe lief oder hing)"));
        muteAt = 0;
      }
      if(!d.process(data)) return;
      d.reset(); close();                                    // Mikro sofort freigeben
      start();
    }
    function restart() { blocked = false; lastErr = ""; clearTimeout(retryT); if(wstream) close(); sync(); }
    // Display anlassen, solange auf das Wakeword gehoert wird
    function lockSync() {
      var want = function(){ return c.ww && c.lock && active() && shown(); };
      var free = function(){ if(lock) { lock.release().catch(function(){}); lock = null; } };
      if(!navigator.wakeLock || locking) return;
      if(!want()) return free();
      if(lock && !lock.released) return;
      locking = true;
      navigator.wakeLock.request("screen").then(function(l){ lock = l; }, function(){}).then(function(){
        locking = false; if(!want()) free();
      });
    }

    // --- Sitzung: "Ja?" -> Spracherkennung -> Text an FHEM
    function start() {
      if(busy || !active()) return;
      busy = true;
      markStart();
      sync();
      Motion.alarm();                                        // Standby-Vorhang weg
      keepAlive(true);
      if(c.ack == "ja") bubble(T("Ja?"), 12000, "think"); else bubble(T("Einen Moment \u2026"), 6000, "think");
      var over = false;
      var finish = finishCur = function(){
        if(over) return;
        over = true; busy = listening = false; finishCur = null;
        micClose();
        mark(T("beendet, Mikro ging nicht auf")); markEnd();    // schon geschrieben, wenn das Mikro offen war
        keepAlive(false); draw();
        setTimeout(sync, 500);                               // Android laesst das Mikro erst kurz danach los
      };
      if(c.ack != "ja") {
        var go = function(){ setTimeout(function(){ if(!over) listen(finish); }, 100); };
        return c.ack == "ton" ? chime(go) : go();
      }
      say(T("Ja?"), function(){
        var t0 = Date.now(), wait = function(){              // manche Browser melden das Ende zu frueh
          var syn = window.speechSynthesis;
          if(c.out != "fhem" && !isFully() && syn && (syn.speaking || syn.pending) && Date.now() - t0 < 5000) return setTimeout(wait, 100);
          mark(T("Ausgabe frei, dann Pause ")+(c.micDelay + (c.out == "fhem" ? 1000 : 0)));
          setTimeout(function(){ if(!over) listen(finish); }, c.micDelay + (c.out == "fhem" ? 1000 : 0));
        };
        wait();
      });
    }
    // until: am PC wird bis dahin neu gestartet, falls nichts verstanden wurde ("Sprich jetzt" gilt die ganze Zeit)
    function listen(finish, until, nr) {
      if(SR() && isPc())                                     // Pegel misst am PC immer mit: er bestimmt, wann du fertig bist
        micOpen().then(function(){ if(finishCur === finish) hear(finish, until, nr, c.pcm == "db"); });
      else hear(finish, until, nr, false);
    }
    function hear(finish, until, nr, pc) {
      var R = SR(), ev = [], wi = 0, way = null, track = null;
      nr = nr || 1;
      if(!R) { bubble(T("Spracherkennung wird von diesem Browser nicht unterst\u00fctzt"), 5000); return finish(); }
      var r = new R(), txt = "", quiet = null, max = null, err = false, ended = false, late = null, micOn = false, heard = false, shut = 0, idle = null, isFin = false, meter = isPc() && !!mic;
      // Messung ab offenem Mikro (nur Debug-Protokoll, ohne den gesprochenen Text)
      var o0 = 0, first = 0, last = 0, same = 0, why = T("vom Browser beendet"), since = function(t){ return "+"+Math.round((t || performance.now()) - o0); };
      r.lang = lang();
      if(isLocal()) r.processLocally = true;
      // Chrome am PC liefert im Dauermodus teils erst nach dem Stopp Text -> einzelner Satz: beendet sich dann selbst
      if(pc) {
        wi = ((+(lsg(WAY) || 0) || 0) + nr - 1) % WAYS.length; way = WAYS[wi];
        if(way.own && mic) track = mic.out.stream.getAudioTracks()[0].clone();
      }
      r.continuous = !pc || !!way.cont; r.interimResults = true; r.maxAlternatives = 1;
      var note = function(t){ if(c.dbg && ev.length < 14) ev.push(t+" "+(o0 ? since() : T("vor Mikro"))); };
      r.onsoundstart = function(){ note(T("Ger\u00e4usch")); };
      r.onspeechend = function(){ note(T("Sprache Ende")); };
      r.onnomatch = function(){ note(T("nicht verstanden")); };
      // Ende: Text senden, Sitzung schliessen - genau einmal
      var fin = function(){
        if(ended) return;
        ended = true;
        clearTimeout(quiet); clearTimeout(max); clearTimeout(late); clearTimeout(idle);
        if(rec === r) rec = null;
        listening = false;
        micArm(false); if(mic) mic.tick = null;
        if(track) track.stop();
        if(pc && txt) ls(WAY, String(wi));
        if(o0) log(T("AUFNAHME ms ab Mikro offen  ")+(first ? T("erster Text ")+since(first)+T(" | letzte \u00c4nderung ")+since(last) : T("kein Text"))+
          " | "+(isLocal() ? T("lokal") : "Google")+T(" | W\u00f6rter ")+(txt ? txt.split(" ").length : 0)+T(" | Wiederholungen ")+same+" | "+why+" | "+(txt ? T("gesendet ") : T("zu "))+since()+(shut ? T(" | Warten auf Antwort nach Mikro zu ")+Math.round(performance.now() - shut)+" ms" : "")+T(" | Versuch ")+nr+T(" | Verlauf: ")+(ev.join(", ") || T("nichts geh\u00f6rt"))+
          (pc ? T(" | Weg: ")+T(way.n)+(way.own && !track ? T(" (nicht verf\u00fcgbar)") : "") : T(" | Weg: ")+(isPc() ? T("wie Tablet") : T("Tablet/Handy")))+
          (mic ? T(" | Pegel max ")+Math.round(mic.max)+T(" dB, Ruhe ")+Math.round(mic.floor)+T(" dB, gesprochen ")+mic.loud+T(" ms, Pausen ")+mic.pauses+T(", Verst\u00e4rkung x")+mic.gain.toFixed(1)+
            T(" | dB je 0,5 s: ")+mic.hist.slice(0, 80).join(" ") : ""));
        var none = !txt && (!err || err == "no-speech");     // nichts verstanden, aber kein echter Fehler
        var lazy = !heard && !(mic && mic.spoke);            // Chrome gibt nach etwa 8 s ohne Sprache auf: weiter zuhoeren
        if((pc || (isPc() && lazy)) && none && active() && nr < 4) {
          var now = performance.now();
          if(shut) until += now - shut;                      // Wartezeit auf Google geht nicht von der Sprechzeit ab
          if(heard) until = Math.max(until, now + 7000);     // gesprochen, nicht verstanden: Zeit zum Wiederholen
          if(until - now > 2500) {
            if(!lazy) bubble(T("Nicht verstanden \u2026"), 4000, "think");
            setTimeout(function(){ if(finishCur === finish) listen(finish, until, nr + 1); }, 150);
            return;
          }
        }
        if(txt && active()) {
          bubble(T("\u2713 \u201e")+txt+T("\u201c"), 5000, "ok");
          setReading(dev("sttDev"), c.sttRd, txt+(c.sttId ? " ["+($("body").attr("fw_id") || "")+"]" : ""));
        } else if(none && active()) bubble((heard ? T("Nicht verstanden") : T("Nichts geh\u00f6rt"))+T(" \u2013 Mikro ist zu. Bitte wieder ")+
            (c.ww ? T("\u201e")+c.modelName+T("\u201c") : T("das Wakeword"))+T(" sagen."), 6000, "bad");
        else if(err && err != "aborted") bubble(err == "not-allowed" ? T("Mikrofon nicht freigegeben") : err == "language-not-supported" ? T("Sprachpaket fehlt \u2013 siehe Einstellungen, Spracherkennung") : T("Fehler: ")+err, 5000, "bad");
        else $("#tl-vbub").removeClass("tl-show");
        draw();
        finish();
      };
      // Nach stop() auf den letzten Text warten: kurz, wenn schon welcher da ist, sonst laenger (kommt teils erst jetzt)
      var stop = function(){
        clearTimeout(quiet); clearTimeout(max); clearTimeout(late);
        if(ended) return;
        why = T("Stille/Zeit um ")+since();
        try { r.stop(); } catch(e) {}
        late = setTimeout(function(){ why += T(", Browser antwortet nicht"); fin(); try { r.abort(); } catch(e) {} }, txt ? 700 : isPc() ? 12000 : 6000);
        if(txt && isPc()) settle();
        if(!txt && o0) bubble(T("Wird erkannt \u2026 bitte warten"), 13000, "think");
      };
      // PC, nach dem Stopp: der Text hinkt Sekunden hinterher -> senden, wenn er feststeht und nichts mehr nachkommt.
      // Bei Sprechpausen liefert Chrome mehrere Teile, dann etwas laenger warten
      var settle = function(){
        clearTimeout(late);
        late = setTimeout(function(){ why += isFin ? T(", Endergebnis") : T(", ohne Endergebnis"); fin(); try { r.abort(); } catch(e) {} },
          !isFin ? 9000 : mic && mic.pauses ? 1500 : 300);
      };
      // kurze Stille beendet den Satz erst, wenn schon etwas erkannt wurde - vorher laenger warten
      var arm = function(){ clearTimeout(quiet); if(meter && r.continuous) return; quiet = setTimeout(stop, txt ? c.silence : 6000); };
      r.onaudiostart = function(){
        if(ended) return;
        o0 = performance.now(); micOn = listening = true;
        if(!until) until = o0 + 15000;
        mark(T("MIKRO OFFEN")); markEnd(); draw(); micArm(true);
// Dauermodus beendet sich nicht selbst: fertig ist, wer laut Pegel so lange still war wie eingestellt
        if(mic && r.continuous) mic.tick = function(){ if(!late && mic.spoke && mic.quiet >= c.silence) { note(T("Stille laut Pegel")); stop(); } };
        bubble(nr > 1 && pc ? T("Bitte noch einmal sprechen") : T("Jetzt sprechen"), 45000, "speak", isPc() ? until - o0 : 0);
        max = setTimeout(stop, isPc() ? 45000 : 20000);
        if(isPc()) idle = setTimeout(function(){                 // Balken abgelaufen und nichts gesagt: wirklich zu
          if(heard || txt || (mic && mic.spoke)) return;
          why = T("Sprechzeit abgelaufen"); fin(); try { r.abort(); } catch(e) {}
        }, until - o0);
      };
      r.onaudioend = function(){                             // ab hier hoert niemand mehr zu -> sofort zeigen
        note(T("Mikro zu"));
        if(ended) return;
        micOn = listening = false; shut = performance.now(); draw();
        if(mic) mic.on = false;
        if(txt) bubble(T("\u201e")+txt+T("\u201c \u2026"), 12000, "ok"); else bubble(T("Wird erkannt \u2026 bitte warten"), 12000, "think");
        if(!pc) return;
        clearTimeout(quiet); clearTimeout(idle); clearTimeout(late);
        late = setTimeout(function(){ why += T(", keine Antwort"); fin(); try { r.abort(); } catch(e) {} }, 9000);
        if(txt) settle();
      };
      r.onspeechstart = function(){
        note(T("Sprache"));
        if(ended) return;
        heard = true;
        if(micOn && !txt) bubble(T("Ich h\u00f6re dich \u2026"), 45000, "speak");
        if(!txt && !late) arm();
      };
      r.onresult = function(e){
        // Android liefert teils den ganzen Satz in jedem Teilergebnis erneut -> doppelte Teile weglassen
        if(ended) return;
        var parts = [], key = function(x){ return x.replace(/[^\w\u00e4\u00f6\u00fc\u00df]/g, ""); }, old = key(txt);
        for(var i = 0; i < e.results.length; i++) {
          var t = $.trim(e.results[i][0].transcript || ""), acc = parts.join(" ").toLowerCase();
          if(!t) continue;
          if(isPc()) { parts.push(t); continue; }
          if(acc && t.toLowerCase().indexOf(acc) === 0) parts = [t];
          else if(!acc || acc.indexOf(t.toLowerCase()) < 0) parts.push(t);
        }
        txt = $.trim(parts.join(" ").replace(/\s+/g, " ")).toLowerCase();
        if(txt) bubble(T("\u201e")+txt+T("\u201c"), 45000, micOn ? "speak" : "ok");   // Gesprochenes immer gruen, mit Punkt = Mikro noch offen
        isFin = !!txt && e.results[e.results.length - 1].isFinal;
        if(isPc() && late && txt) settle();
        // Chrome am PC meldet denselben Text mehrfach: die Stille zaehlt nur bei neuem Text von vorn
        if(txt && key(txt) == old) { same++; return; }
        last = performance.now(); if(txt && !first) first = last;
        if(!late) arm(); else if(txt && !isPc()) { clearTimeout(late); late = setTimeout(function(){ fin(); try { r.abort(); } catch(e) {} }, 700); }
      };
      r.onend = fin;
      r.onerror = function(e){
        var k = e && e.error;
        mark(T("Fehler ")+k); note(T("Fehler ")+k);
        err = k || T("unbekannt");                              // Meldung oder neuer Versuch: siehe fin()
        setTimeout(fin, 2000);                            // onend folgt normalerweise noch
      };
      if(rec) try { rec.abort(); } catch(e) {}
      rec = r;
      mark(T("Mikro angefordert"));
      try { track ? r.start(track) : r.start(); } catch(e) { if(track) track.stop(); rec = null; bubble(T("Fehler: ")+e, 4000, "bad"); finish(); }
    }

    // --- Ereignisse aus FHEM (Longpoll/Websocket): Wakeword vom ESP, Text zum Vorlesen
    function onEvent(d) {
      if(!d || typeof d[0] != "string" || d.length < 2) return;
      var i = d[0].indexOf("-"), v = $.trim(String(d[1] == null ? "" : d[1]));
      if(i < 1 || !active()) return;
      var dn = d[0].substr(0, i), rd = d[0].substr(i+1);
      if(c.esp && rd == c.espRd && (!c.espDev || dn == c.espDev) && (c.espVal ? v == c.espVal : v)) {
        if(!busy && !speaking) { log(T("AUSGEL\u00d6ST  durch ESP/FHEM: ")+dn+" "+rd+" = "+v); start(); }
      }
      if(c.tts && dn == dev("inDev") && rd == c.inRd && v && v != "no" && v != "definition") {
        Motion.alarm();
        bubble(v.replace(/_/g, " "), Math.max(3000, v.length*80), "ok");
        say(v);
      }
    }
    // FHEM schickt nur Ereignisse der Geraete im Filter der Seite -> diese Geraete ergaenzen (infFilter)
    function specs() {
      var o = [];
      if(c.esp) o.push(c.espDev || "r:"+c.espRd.replace(/[.]/g, "\\.")+"=.+");      // ohne Geraet: alle mit diesem Reading
      if(c.tts) o.push(dev("inDev"));
      return o;
    }
    function linked() { inf = specs().join(","); }           // offene Verbindung kennt diese Geraete
    function relink() { if(inf !== null && inf != specs().join(",")) hdrReconnect(); }

    function toggle() {
      ls(ON, !lsb(ON, true));
      var on = active();
      if(!on) {
        if(rec) try { rec.abort(); } catch(e) {}
        if(window.speechSynthesis) speechSynthesis.cancel();
        if(finishCur) finishCur();
      }
      restart(); draw();
      bubble(on ? T("Wakeword an") : T("Wakeword aus"), 2000);
    }
    var unlocked = false;
    function unlock() {                                       // erste Beruehrung: Ton und Mikrofon-Verarbeitung freigeben
      if(!unlocked && window.speechSynthesis && (c.tts || hasWw())) {
        unlocked = true;
        try { var u = new SpeechSynthesisUtterance(" "); u.volume = 0; speechSynthesis.speak(u); } catch(e) {}
      }
      if(wstream && wctx && wctx.state != "running") wctx.resume().then(ready, function(){});
    }
    function init() {
      if(typeof FW_widgets == "object") FW_widgets.tilesVoice = { updateLine: onEvent };
      status = T("aus"); $("#tl-voice").on("click", toggle);
      ["click", "touchend"].forEach(function(ev){ document.addEventListener(ev, unlock, { passive:true, capture:true }); });
      document.addEventListener("visibilitychange", sync);
      sync();
    }

    // --- Karte in den Einstellungen
    function sw(k, t, sub) {
      return '<label class="tl-switch"><input type="checkbox" class="tl-ls" data-vc="'+k+'"'+(c[k] ? " checked" : "")+'>'+
        '<span class="tl-swk" aria-hidden="true"></span><span class="tl-swt"><b>'+t+'</b><small>'+sub+'</small></span></label>';
    }
    function ck(k, t) { return '<label class="tl-chk"><input type="checkbox" class="tl-ls" data-vc="'+k+'"'+(c[k] ? " checked" : "")+'> '+t+'</label>'; }
    function tx(k, t, ph) {
      return '<label>'+t+'<input type="text" class="tl-ls" data-vc="'+k+'" value="'+esc(/Dev$/.test(k) ? dev(k) : c[k])+'" placeholder="'+esc(ph || "")+
             '" autocomplete="off" autocapitalize="off" spellcheck="false"></label>';
    }
    function rg(k, t, min, max) {
      return '<div class="tl-field"><span class="tl-lh">'+t+'<span class="tl-lhr"><b data-vcv="'+k+'">'+c[k]+' ms</b>'+
             '<button type="button" class="tl-rst" data-vcrst="'+k+T('" title="Auf Standard zur\u00fccksetzen (')+DEF[k]+' ms)" '+
             'aria-label="'+t+T(' auf Standard zur\u00fccksetzen">')+ic("reset")+'</button></span></span>'+
             '<input type="range" class="tl-ls" data-vc="'+k+'" min="'+min+'" max="'+max+'" step="100" value="'+c[k]+'" aria-label="'+t+'"></div>';
    }
    function path(t, sub, dk, rk) {
      return '<div class="tl-field"><span class="tl-lh">'+t+'<small>'+sub+'</small></span>'+
             '<div class="tl-row">'+tx(dk, T("Ger\u00e4t"), dk == "espDev" ? T("alle") : self())+tx(rk, "Reading", DEF[rk])+'</div><div class="tl-hint" data-vch="'+dk+'"></div></div>';
    }
    // Version steckt im Katalog (tiles_wakeword.js): "Hey James (V7)"; Alexa ohne Katalog ist das eingebaute Modell
    function modelVer(id) {
      if(id == "alexa") return T("eingebaut");
      var x = window.VoiceWakeEngine && VoiceWakeEngine.catalog.filter(function(m){ return m.id == id; })[0];
      return x && x.ver || "";
    }
    function withVer(n, v) { return n+(v ? " ("+v+")" : ""); }
    function modelOpts() {
      var o = function(id, n){ return '<option value="'+esc(id)+'" data-n="'+esc(n)+'"'+(c.model == id ? " selected" : "")+'>'+esc(withVer(n, modelVer(id)))+'</option>'; };
      return o("alexa", "Alexa")+(c.model != "alexa" ? o(c.model, c.modelName) : "");
    }
    function card() {
      return T('<div class="tl-sec">Sprachsteuerung <small>gilt sofort, nur in diesem Browser</small></div>')+
        ($("#fhem-voice-btn").length ? T('<div class="tl-hint" style="margin-top:0">Die alte voicecontrol.js ist noch geladen \u2013 bitte aus dem ')+
          T('FHEMWEB-Attribut JavaScripts entfernen, sonst l\u00e4uft alles doppelt.</div>') : '')+
        sw("ww", T("Wakeword im Browser"), T("H\u00f6rt \u00fcber das Mikrofon dieses Ger\u00e4ts. Braucht https und Chrome 137 oder neuer."))+
        (SR() ? '' : T('<div class="tl-hint" data-vcs="hw">Dieser Browser hat keine Spracherkennung: Das Wakeword kann keine Befehle aufnehmen. Am besten Chrome verwenden.</div>'))+
        '<div class="tl-wxset" data-vcs="ww">'+
          '<div class="tl-sub">Status: <span data-vcst>'+esc(status)+'</span></div>'+
          T('<label>Wakeword<select class="tl-ls" data-vc="model">')+modelOpts()+'</select></label>'+
          T('<label>Weitere Wakewords <small>werden bei Auswahl aus dem Internet geladen</small>')+
            T('<input type="search" class="tl-ls" data-vcq placeholder="Suchen, z.B. Computer" autocomplete="off"></label>')+
          '<div class="tl-vcres" data-vcr></div>'+
          T('<label>Empfindlichkeit<select class="tl-ls" data-vc="sens">')+Object.keys(SENS).map(function(k){
            return '<option value="'+k+'"'+(c.sens == k ? " selected" : "")+'>'+(LANG == "en" && k == "high" ? "High" : T(SENS[k].n))+'</option>'; }).join("")+'</select></label>'+
          '<label class="tl-chk"><input type="checkbox" class="tl-ls" data-vc="strict"'+(strict() ? " checked" : "")+'> '+
            T('Ganzes Wakeword verlangen <small>(\u201eJames\u201c allein reicht dann nicht)</small></label>')+
          ck("vad", T("Ger\u00e4usche ausfiltern <small>(l\u00f6st nur aus, wenn jemand spricht)</small>"))+
          T('<div class="tl-hint">Oft Fehlausl\u00f6sungen? Ein Wakeword aus zwei W\u00f6rtern w\u00e4hlen, z.B. \u201eHey James\u201c statt \u201eJames\u201c.</div>')+
          ck("lock", T("Display anlassen, solange zugeh\u00f6rt wird"))+
        '</div>'+
        '<div data-vcs="hw">'+
          ck("dbg", T("Debug-Protokoll <small>(schreibt mit, warum das Wakeword ausl\u00f6st)</small>"))+
          T('<div data-vcs="dbg"><textarea data-vclog readonly rows="8" wrap="off" aria-label="Debug-Protokoll" style="width:100%;box-sizing:border-box;font-size:11px"></textarea>')+
            T('<div class="tl-vcres"><button type="button" class="tl-btn tl-mini" data-vclc>Kopieren</button>')+
            T('<button type="button" class="tl-btn tl-mini" data-vclx>Leeren</button></div></div>')+
        '</div>'+
        sw("esp", T("Wakeword per ESP"), T("z.B. Atom Echo: der ESP erkennt das Wakeword und setzt in FHEM ein Reading."))+
        '<div class="tl-wxset" data-vcs="esp">'+
          path(T("Ausl\u00f6ser"), T("Ger\u00e4t leer = alle mit diesem Reading"), "espDev", "espRd")+
          tx("espVal", T("Nur bei diesem Wert <small>leer = jeder Wert</small>"), T("z.B. wakeword_detected"))+
        '</div>'+
        '<div class="tl-field" data-vcs="hw">'+
          path(T("Erkannter Text"), T("geht an FHEM, Ger\u00e4t leer = diese FHEMWEB-Instanz"), "sttDev", "sttRd")+
          ck("sttId", T("Browser-Kennung anh\u00e4ngen <small>(\u201elicht an [fw_id]\u201c)</small>"))+
        '</div>'+
        sw("tts", T("Sprachantworten"), T("Liest vor, was FHEM in dieses Reading schreibt."))+
        '<div class="tl-wxset" data-vcs="tts">'+path(T("Antwort"), T("kommt von FHEM, Ger\u00e4t leer = diese FHEMWEB-Instanz"), "inDev", "inRd")+'</div>'+
        T('<label>TTS-Ausgabe<select class="tl-ls" data-vc="out">')+
          '<option value="browser"'+(c.out != "fhem" ? " selected" : "")+T('>Dieses Ger\u00e4t (Browser / Fully)</option>')+
          '<option value="fhem"'+(c.out == "fhem" ? " selected" : "")+T('>\u00dcber FHEM (Reading)</option></select></label>')+
        '<div data-vcs="fhem">'+path(T("Ausgabe"), T("Text, den FHEM sprechen soll, Ger\u00e4t leer = diese FHEMWEB-Instanz"), "outDev", "outRd")+'</div>'+
        '<div class="tl-field" data-vcs="hw">'+
          (isPc() ? T('<label>Aufnahme am PC<select class="tl-ls" data-vc="pcm">')+
            [["tab", T("Einfach (empfohlen)")], ["db", T("Verst\u00e4rktes Signal, mehrere Versuche")]].map(function(x){
              return '<option value="'+x[0]+'"'+(c.pcm == x[0] ? " selected" : "")+'>'+x[1]+'</option>'; }).join("")+'</select></label>' : "")+
          (canLocal() ? T('<label>Spracherkennung<select class="tl-ls" data-vc="stt">')+
            [["cloud", T("Google (Internet)")], ["local", T("Auf diesem Ger\u00e4t (ohne Internet)")]].map(function(x){
              return '<option value="'+x[0]+'"'+(c.stt == x[0] ? " selected" : "")+'>'+x[1]+'</option>'; }).join("")+
            '</select></label><div class="tl-sub" data-vcstt></div>' : "")+
          T('<label>Antwort auf das Wakeword<select class="tl-ls" data-vc="ack">')+
            [["ja", T("\u201eJa?\u201c sprechen")], ["ton", T("Kurzer Ton (schneller)")], ["aus", T("Nichts, Mikrofon sofort \u00f6ffnen")]].map(function(x){
              return '<option value="'+x[0]+'"'+(c.ack == x[0] ? " selected" : "")+'>'+x[1]+'</option>'; }).join("")+'</select></label>'+
          T('<div class="tl-field" data-vcs="ja">')+rg("micDelay", T("Pause nach \u201eJa?\u201c"), 0, 3000)+
            (isFully() ? rg("ttsMin", T("Sprechdauer \u201eJa?\u201c (Fully)"), 800, 4000) : "")+'</div>'+
          rg("silence", T("Satz fertig nach Stille"), 600, 6000)+
        '</div>';
    }
    function bindCard(f) {
      var vis = function(){
        var o = { ww:c.ww, esp:c.esp, tts:c.tts, fhem:c.out == "fhem", hw:hasWw(), dbg:c.dbg, ja:c.ack == "ja" };
        $(f).find("[data-vcs]").each(function(){ $(this).prop("hidden", !o[$(this).attr("data-vcs")]); });
      };
      vis(); logShow(); sttState();
      if(c.ww && c.model != "alexa" && !window.VoiceWakeEngine)          // Version erst bekannt, wenn der Katalog geladen ist
        engine().then(function(){ $(f).find("[data-vc=model]").html(modelOpts()); }, function(){});
      $(f).on("click", "[data-vclx]", function(){ try { localStorage.removeItem(LOG); } catch(e) {} logShow(); });
      $(f).on("click", "[data-vclc]", function(){
        var b = $(this), txt = logHead()+(logGet() || T("(noch keine Eintr\u00e4ge)"));
        var ok = function(){ b.text(T("Kopiert")); setTimeout(function(){ b.text(T("Kopieren")); }, 2000); };
        var alt = function(){                                // ohne https oder ohne Freigabe: Text markieren und klassisch kopieren
          var x = $(f).find("[data-vclog]").val(txt)[0], r = false;
          x.focus(); x.select();
          try { r = document.execCommand("copy"); } catch(e) {}
          if(r) { ok(); logShow(); } else b.text(T("Text ist markiert, bitte selbst kopieren"));
        };
        if(navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(ok, alt); else alt();
      });
      var checkDev = function(k){                            // Tippfehler sofort zeigen
        var h = $(f).find("[data-vch="+k+"]").text("");
        if(c[k]) fwQuery('$defs{"'+c[k]+'"}?1:0', function(r){ if($.trim(r) === "0") h.text(T("Ger\u00e4t \u201e")+c[k]+T("\u201c gibt es in FHEM nicht.")); });
      };
      ["espDev", "sttDev", "inDev", "outDev"].forEach(function(k){ if(c[k] != DEF[k]) checkDev(k); });
      $(f).on("input", "input[type=range][data-vc]", function(){ $(f).find("[data-vcv="+$(this).attr("data-vc")+"]").text(this.value+" ms"); });
      $(f).on("click", "[data-vcrst]", function(){
        var k = $(this).attr("data-vcrst");
        $(f).find("input[data-vc="+k+"]").val(DEF[k]).trigger("input").trigger("change");
      });
      $(f).on("change", "[data-vc]", function(){
        var k = $(this).attr("data-vc"), v = this.type == "checkbox" ? this.checked : this.type == "range" ? +this.value : $.trim(this.value);
        if(/(Dev|Rd)$/.test(k)) {
          if(!v && k != "espDev") v = DEF[k];
          if(v && !(/Dev$/.test(k) ? DEVRE : RDRE).test(v)) {
            $(f).find("[data-vch="+k.replace(/Rd$/, "Dev")+"]").text(T("Nur Buchstaben, Ziffern, . und _")+(/Rd$/.test(k) ? T(" sowie - und /") : "")+T(" \u2013 nicht \u00fcbernommen."));
            return;
          }
          if(/Dev$/.test(k) && k != "espDev" && v == self()) v = "";   // eigene Instanz: "automatisch" merken, nicht den Namen
          this.value = /Dev$/.test(k) ? v || (k == "espDev" ? "" : self()) : v;
        }
        c[k] = v;
        if(k == "model") { c.modelName = $(this).find("option:selected").attr("data-n"); c.strict = null; }
        if((k == "ww" || k == "esp") && v) ls(ON, true);     // frisch eingeschaltet: auch zuhoeren
        store(); vis();
        if(k == "model") $(f).find("[data-vc=strict]").prop("checked", strict());
        if(k == "dbg") logShow();
        if(k == "stt") sttState(true);
        if(k == "ack" && v == "ton" && !busy) { keepAlive(true); chime(function(){ if(!busy) keepAlive(false); }); }   // Hoerprobe
        if(/(Dev|Rd)$/.test(k)) checkDev(k.replace(/Rd$/, "Dev"));
        if(/^(ww|model|sens|vad|strict|dbg)$/.test(k)) restart(); else if(k == "esp" || k == "lock") sync();
        relink(); updateActions(); draw();
      });
      // Katalog: Namen stecken in tiles_wakeword.js, das Modell wird erst bei Auswahl geladen
      var norm = function(s){ return $.trim(s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()); };
      $(f).on("input", "[data-vcq]", function(){
        var inp = this, raw = inp.value, q = norm(raw), box = $(f).find("[data-vcr]");
        if(!q) { box.empty(); return; }
        engine().then(function(eng){
          if(inp.value != raw) return;
          var at = function(x){ return norm(x.name).indexOf(q); };
          var hits = eng.catalog.filter(function(x){ return at(x) >= 0; })
            .sort(function(a, b){ return (at(b) === 0) - (at(a) === 0); });
          box.empty();
          hits.slice(0, 24).forEach(function(x){ $('<button type="button" class="tl-btn tl-mini"></button>').attr({ "data-vcm":x.id, "data-n":x.name }).text(withVer(x.name, x.ver)).appendTo(box); });
          if(!hits.length || hits.length > 24) $('<span class="tl-sub"></span>').text(hits.length ? "\u2026 "+(hits.length - 24)+T(" weitere, bitte genauer suchen") : T("Nichts gefunden")).appendTo(box);
        }).catch(function(e){ box.text(errT(e.message)); });
      }).on("keydown", "[data-vcq],[data-vc]", function(e){ if(e.key == "Enter") { e.preventDefault(); $(this).trigger("change"); } });
      $(f).on("click", "[data-vcm]", function(){
        c.model = $(this).attr("data-vcm"); c.modelName = $(this).attr("data-n"); c.strict = null; store();
        $(f).find("[data-vc=strict]").prop("checked", strict());
        $(f).find("[data-vc=model]").html(modelOpts());
        $(f).find("[data-vcq]").val(""); $(f).find("[data-vcr]").empty();
        restart();
      });
    }

    return { init:init, card:card, bindCard:bindCard, hasButton:hasWw, specs:specs, linked:linked, test:say,
             busy:function(){ return busy || speaking; },
             hold:function(on){ held = on; if(on) sync(); else setTimeout(sync, 500); } };   // Mikro fuer die Spracheingabe freigeben
  })();

  // ---------------------------------------------------------------- Vollbild (per Haken, pro Geraet)
  // Browser erlauben Vollbild nur direkt nach einer Benutzeraktion: der Klick auf den Haken schaltet es
  // sofort ein. Nach dem Neuladen einer Seite (FHEM laedt bei Raumwechsel neu) holt das erste
  // Antippen/Klicken das Vollbild automatisch zurueck, solange der Haken gesetzt ist.
  var FullScr = (function(){
    function isFs() { return !!(document.fullscreenElement || document.webkitFullscreenElement); }
    function supported() {
      var d = document.documentElement;
      return !!(d.requestFullscreen || d.webkitRequestFullscreen);
    }
    function go() {
      var d = document.documentElement;
      try {
        if(d.requestFullscreen) { var p = d.requestFullscreen(); if(p && p["catch"]) p["catch"](function(){}); }
        else if(d.webkitRequestFullscreen) d.webkitRequestFullscreen();
      } catch(e) {}
    }
    function leave() {
      try {
        if(document.exitFullscreen) { var p = document.exitFullscreen(); if(p && p["catch"]) p["catch"](function(){}); }
        else if(document.webkitExitFullscreen) document.webkitExitFullscreen();
      } catch(e) {}
    }
    function upd() {                                   // Symbol passend zum Zustand
      $("#tl-fs").html(ic(isFs() ? "fsout" : "fsin")).toggleClass("active", isFs())
        .attr("title", isFs() ? T("Vollbild beenden") : T("Vollbild"));
    }
    function apply() {
      document.addEventListener("fullscreenchange", upd);
      document.addEventListener("webkitfullscreenchange", upd);
      upd();
    }
    return { apply:apply, go:go, leave:leave, isFs:isFs, supported:supported };
  })();

  // ---------------------------------------------------------------- Init
  $(function(){
    webName = $("body").attr("data-webName");
    loadStore(function(rd){
    room    = $("#content").attr("room");
    sd = parseSd();
    if(rd) { baseRev = rd._rev || ""; delete rd._rev; sd.tiles = rd; }   // Datei hat Vorrang vor dem Attribut
    initCfg(); setLang();
    applyProfile();                                   // Handy oder Desktop
    lastSaved = baseRaw = savedRaw();                 // geladener Stand = gespeicherter Stand
    if(repaired && store == "file") { lastSaved = null; save(); }   // reparierte Umlaute zurueckschreiben
    dash = detectDash(room);
    if(dash) {                                     // Dashboard: eigener Schluessel + Titel
      room = "@"+dash.k;
      applyDashSizes();                            // eigene Groessen dieses Dashboards
      $("body").addClass("tl-dash").toggleClass("tl-kiosk", dash.fs !== false);
      document.title = dash.n;
      $('<h2 class="tl-dbtitle"></h2>').text(dash.n).prependTo("#content");
      if(!dash.d.length)
        $(T('<div class="tl-dbempty">Dieses Dashboard ist noch leer. \u00d6ffne einen Raum, tippe auf ')+
          T('<b>Bearbeiten</b>, w\u00e4hle eine Kachel und hake unter <b>Dashboards</b>')+(LANG == "en" ? " tick \u201c" : T(" \u201e"))+esc(dash.n)+
          T('\u201c an.</div>')).insertAfter("#content > .tl-dbtitle");
    }
    loadTouch();                       // vor sortable(), patcht $.ui.mouse
    if(room !== undefined && !params().detail) {
      plotRows();                                 // lose Plots -> Kacheln
      rgRows();                                   // readingsGroup -> je eine Kachel
      buildTiles();
      loadStart();
      if(dash) mergeDashGroups();                 // Dashboard: eine Gruppe
    }
    plotCards();                                         // Plots ohne Kachel als Karten
    // keine Kacheln (Detailseite, Listen): sofort zeigen; die Einstellungsseite gibt settingsPage() frei
    if(!$(".tl-groups").length && params().cmd != "style select") revealSoon();
    buildChrome();
    settingsPage();                                     // "Select style": Skin-Einstellungen
    gpInput();                                          // Gruppen als Seiten: Wischen / Pfeiltasten
    dashMenu();
    menuIcons();
    aiButton();
    menuPos();
    preload();
    bindEvents();
    DD.init();
    Motion.apply();
    Voice.init();
    FullScr.apply();
    tileDrag();
    applyTheme(true);
    loadFhemIcons(function(){ hdrGo("icons"); });
    widthReady(function(){ hdrGo("width"); });
    if(!$("#hdr").length) hdrGo("vals");
    applySpeaker(false);
    loadRuleReadings();
    });
  });

  /*!
   * jQuery UI Touch Punch 0.2.3 \u2013 Copyright 2011-2014, Dave Furfero
   * Dual licensed under the MIT or GPL Version 2 licenses.
   */
  function loadTouch() {
    if(!$.ui || !$.ui.mouse || $.support.touchPunch) return;
    $.support.touchPunch = true;
    !function(a){function f(a,b){if(!(a.originalEvent.touches.length>1)){a.preventDefault();var c=a.originalEvent.changedTouches[0],d=document.createEvent("MouseEvents");d.initMouseEvent(b,!0,!0,window,1,c.screenX,c.screenY,c.clientX,c.clientY,!1,!1,!1,!1,0,null),a.target.dispatchEvent(d)}}if(a.support.touch="ontouchend"in document,a.support.touch){var e,b=a.ui.mouse.prototype,c=b._mouseInit,d=b._mouseDestroy;b._touchStart=function(a){var b=this;!e&&b._mouseCapture(a.originalEvent.changedTouches[0])&&(e=!0,b._touchMoved=!1,f(a,"mouseover"),f(a,"mousemove"),f(a,"mousedown"))},b._touchMove=function(a){e&&(this._touchMoved=!0,f(a,"mousemove"))},b._touchEnd=function(a){e&&(f(a,"mouseup"),f(a,"mouseout"),this._touchMoved||f(a,"click"),e=!1)},b._mouseInit=function(){var b=this;b.element.bind({touchstart:a.proxy(b,"_touchStart"),touchmove:a.proxy(b,"_touchMove"),touchend:a.proxy(b,"_touchEnd")}),c.call(b)},b._mouseDestroy=function(){var b=this;b.element.unbind({touchstart:a.proxy(b,"_touchStart"),touchmove:a.proxy(b,"_touchMove"),touchend:a.proxy(b,"_touchEnd")}),d.call(b)}}}($);
  }

  // ---------------------------------------------------------------- Skin-Sicherungen
  // Kopien von <prefix>.js und <prefix>style.css nach <modpath>/.tiles/backup/<Zeit>-<Anlass>-<Datei>.
  // Wiederherstellen sichert vorher den aktuellen Stand ("vor-wiederherstellen") - also immer umkehrbar.
  var Bak = (function(){
    var pre = function(){
      return 'my $m = AttrVal("global","modpath",".");; my $bd = "$m/.tiles/backup";; '+
             'my $s = ($main::FW_dir || "$m/www")."/pgm2";; my $p = AttrVal("'+webName+'","stylesheetPrefix","");; '+
             'my @F = ("$p.js", $p."style.css");; ';
    };
    // Perl-Hilfsroutine als Text: legt einen Satz an, behaelt die 15 neuesten Saetze
    var mk = 'my $mk = sub { my ($tag, @L) = @_;; @L = @F if(!@L);; mkdir("$m/.tiles");; mkdir($bd);; my @t = localtime;; '+
             'my $ts = sprintf("%04d%02d%02d%02d%02d%02d", $t[5]+1900, $t[4]+1, @t[3,2,1,0]);; my $n = 0;; '+
             'for my $f (@L) { $n++ if(-r "$s/$f" && File::Copy::copy("$s/$f", "$bd/$ts-$tag-$f")) }; '+
             'opendir(my $dh, $bd);; my %S;; for (readdir($dh)) { $S{$1} = 1 if(/^(\\d{14})-/) }; closedir($dh);; '+
             'my @old = (sort { $b cmp $a } keys %S)[15..999];; for my $o (grep { defined } @old) { unlink(glob("$bd/$o-*")) }; '+
             'return "$ts $n";; };; ';
    // FHEM trennt Befehle an jedem einfachen ";" -> im Perl-Block alle als ";;" schicken
    var run = function(body, cb){
      var code = ('{ use File::Copy;; '+pre()+mk+body+' }').replace(/;+/g, ";;");
      fhemPost(code, function(r){ cb($.trim(r || "")); });
    };
    var code = function(body){ return ('{ use File::Copy;; '+pre()+mk+body+' }').replace(/;+/g, ";;"); };
    return {
      code: code,
      list: function(cb){
        run('my @r;; if(opendir(my $dh, $bd)) { for my $f (sort readdir($dh)) { push(@r, "$f|".(-s "$bd/$f")) if($f =~ /^\\d{14}-[a-z-]+-/) }; closedir($dh) }; '+
            'join("\\n", @r)', function(r){
          var sets = {};
          r.split("\n").forEach(function(l){
            var m = /^(\d{14})-(manuell|vor-wiederherstellen|vor-aenderung)-(.+)\|(\d+)$/.exec(l);
            if(!m) return;
            (sets[m[1]] = sets[m[1]] || { ts:m[1], tag:m[2], files:[] }).files.push({ f:m[3], n:+m[4] });
          });
          cb(Object.keys(sets).sort().reverse().map(function(k){ return sets[k]; }));
        });
      },
      make: function(tag, cb){ run('$mk->("'+String(tag).replace(/[^a-z-]/g, "")+'")', cb); },
      restore: function(ts, cb){
        if(!/^\d{14}$/.test(ts)) return cb("ungueltig");
        run('my $ok = 0;; my %T;; opendir(my $dh, $bd);; '+
            'for my $f (readdir($dh)) { next if($f !~ /^'+ts+'-(?:manuell|vor-wiederherstellen|vor-aenderung)-([\\w.-]+)$/);; my $t = $1;; next if($t =~ /^\\./);; $T{$t} = $f } closedir($dh);; '+
            'my $r = $mk->("vor-wiederherstellen", grep { -e "$s/$_" } keys %T);; '+
            'for my $t (keys %T) { $ok++ if(File::Copy::copy("$bd/$T{$t}", "$s/$t")) }; "OK $ok $r"', cb);
      },
      // Dateizugriff fuer Claude (nur www/pgm2, nur einfache Dateinamen)
      ls: function(cb){
        run('opendir(my $dh, $s) or return "FEHLER: $!";; my @r;; for my $f (sort readdir($dh)) { next if($f =~ /^\\./ || -d "$s/$f");; '+
            'my @st = stat("$s/$f");; push(@r, "$f|$st[7]|".FmtDateTime($st[9])) } closedir($dh);; join("\\n", @r)', cb);
      },
      read: function(name, cb){
        run('my $n = '+'pack("H*","'+hexOf(name)+'")'+';; open(my $fh, "<:raw", "$s/$n") or return "FEHLER: $n: $!";; '+
            'local $/;; my $d = <$fh>;; close($fh);; "H".unpack("H*", $d)', cb);
      },
      write: function(name, text, cb){
        run('my $n = '+'pack("H*","'+hexOf(name)+'")'+';; my $r = -e "$s/$n" ? $mk->("vor-aenderung", $n) : "neu";; '+
            'open(my $fh, ">:raw", "$s/$n") or return "FEHLER: $n: $!";; print $fh pack("H*","'+hexOf(text)+'");; close($fh);; '+
            '"OK ".(-s "$s/$n")." $r"', cb);
      }
    };
  })();
  // Browser-Cache der Skin-Dateien erneuern, dann neu laden (sonst laeuft die alte Version weiter)
  function reloadFresh() {
    var urls = [];
    $("script[src*='/pgm2/'], link[rel=stylesheet][href*='/pgm2/']").each(function(){ urls.push(this.src || this.href); });
    var n = urls.length, done = function(){ if(--n <= 0) location.reload(); };
    if(!n || typeof fetch != "function") return location.reload();
    urls.forEach(function(u){ fetch(u, { cache:"reload" }).then(done, done); });
    setTimeout(function(){ location.reload(); }, 4000);
  }

  // ---------------------------------------------------------------- Debug: Schnappschuss / Export
  // Zeichendaten der Icons und eingebettete Bilder weglassen - sie fuellen sonst den ganzen Text
  function dbgSlim(h) {
    return h.replace(/<metadata>[\s\S]*?<\/metadata>/g, "").replace(/(\s(?:d|points)=")[^"]{40,}"/g, '$1..."')
      .replace(/(data:[\w\/+.-]+;base64,)[\w+\/=]{40,}/g, "$1...").replace(/&nbsp;/g, " ").replace(/[ \t]{2,}/g, " ");
  }
  // groessere Inhalte einer Kachel mit Massen (Tabellen, Plots, Widgets)
  function dbgInh(tr) {
    var get = function(sel, n){                            // groesste zuerst; kleine Symbole (viele haben eine id) weglassen
      return $(tr).find(sel).get().map(function(e){ var q = e.getBoundingClientRect(); return { e:e, w:Math.round(q.width), h:Math.round(q.height) }; })
        .filter(function(x){ return !/^svg$/i.test(x.e.tagName) || /^SVGPLOT/.test(x.e.id) || x.w > 60 || x.h > 60; })
        .sort(function(a, b){ return b.w*b.h - a.w*a.h; }).slice(0, n);
    };
    return get("svg[id],canvas,iframe,embed,.fhemWidget,[class*='_widget']", 12).concat(get("table", 4)).map(function(x){
      return DBG.desc(x.e).replace(/^\[[^\]]*\] /, "")+" "+x.w+"x"+x.h; });
  }
  function tileSnap(tr) {
    var dev = tr.getAttribute("data-dev") || ("Popup: "+($.trim($(tr).closest("div.ui-dialog").find(".ui-dialog-title").text()) || "?")),
        r = tr.getBoundingClientRect(), cs = getComputedStyle(tr);
    var m = (mCache && mCache.get(tr)) || tr._tlM;
    var px = function(v){ return Math.round(v); };
    return {
      dev:dev, room:room, prof:prof, cls:tr.className, g:tr.getAttribute("data-g"),
      rect:[px(r.left), px(r.top), px(r.width), px(r.height)],
      css:{ flex:cs.flex, width:cs.width, minW:cs.minWidth, maxW:cs.maxWidth, height:cs.height, minH:cs.minHeight, ov:cs.overflow },
      inline:tr.style.cssText, cfg:cfg.t[dev] || null,
      meas:m ? { mn:m.mn, mx:m.mx, pad:m.pad, grid:m.grid } : null, need:tr._tlNeed, basis:tr._tlB, width:tr._tlW, hold:tr._tlH,
      cells:$(tr).children("td").map(function(){
        var c = getComputedStyle(this), q = this.getBoundingClientRect();
        return { cls:this.className, w:px(q.width), h:px(q.height), sw:this.scrollWidth, cw:this.clientWidth,
                 z:this.style.getPropertyValue("--tl-z") || "", disp:c.display, ws:c.whiteSpace, inline:this.style.cssText };
      }).get(),
      inhalt:dbgInh(tr), html:DBG.cut(dbgSlim(tr.outerHTML), 40000)
    };
  }
  function dbgExport() {
    var d = DBG.data(), now = new Date();
    var pkg = {
      meta:{ ver:(window.tl && tl.ver) || "", time:now.toISOString(), url:location.href, web:webName, room:room, prof:prof,
             vw:innerWidth, vh:innerHeight, dpr:window.devicePixelRatio, touch:("ontouchstart" in window), ua:navigator.userAgent,
             tiles:$(".tl-groups tr.tl-tile").length },
      settings:cfg.s, config:persistObj(), snaps:d.snaps, log:d.log
    };
    var txt = JSON.stringify(pkg, null, 1);
    var pad = function(n){ return ("0"+n).slice(-2); };
    var fn = "tiles-debug-"+String(room || "seite").replace(/[^\w.-]+/g, "_")+"-"+now.getFullYear()+pad(now.getMonth()+1)+pad(now.getDate())+
             "-"+pad(now.getHours())+pad(now.getMinutes())+".json";
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([txt], { type:"application/json" }));
    a.download = fn; document.body.appendChild(a); a.click();
    setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 2000);
    return { name:fn, size:txt.length };
  }
  // ---- "Debug kopieren": Kachel (im Editor) bzw. ganze Seite (Bearbeitungsmodus), zum Einfuegen im Forum
  // Sicherheits-Token von FHEM und Adressen haben darin nichts verloren
  function dbgClean(s) {
    return String(s).replace(/fwcsrf=[^&"'\s\\<>]*/gi, "fwcsrf=***").replace(/\b(csrf_\d+)\b/g, "***")
      .replace(/((?:pass(?:word|wort)?|pwd|token|api_?key|secret)["']?\s*[=:]\s*["']?)[^&"'\s\\<>,}]+/gi, "$1***")
      .replace(/\b(https?|wss?):\/\/[^\/"'\s\\<>]+/gi, "$1://***");
  }
  function dbgMeta() {
    return { ver:(window.tl && tl.ver) || "", time:new Date().toISOString(), seite:room || location.pathname, dashboard:dash ? 1 : 0, prof:prof,
             fenster:innerWidth+"x"+innerHeight, dpr:window.devicePixelRatio, touch:"ontouchstart" in window, https:location.protocol == "https:",
             body:document.body.className, ua:navigator.userAgent, jquery:$.fn.jquery, weich:lsb("tl_vt", false), fehler:ERRS };
  }
  // Gruende, warum eine Zeile nicht zu sehen ist (nach Klassen: beim Bearbeiten ist auch Ausgeblendetes sichtbar)
  function whyHidden(tr) {
    var w = [], c = tr.classList, g = $(tr).closest(".tl-grp"), r = tr.getBoundingClientRect();
    if(!g.length) w.push("in keiner Gruppe des Skins");
    if(c.contains("tl-nodev")) w.push("Zeile ohne Geraet");
    else if(c.contains("tl-hidden")) w.push(cfg.s.hinv ? "ausgeblendet (Alle Geraete ausblenden)" : "in diesem Raum ausgeblendet");
    if(g.hasClass("tl-empty")) w.push("Gruppe gilt als leer");
    if(g.hasClass("tl-ghid")) w.push("Gruppe ausgeblendet");
    if(g.hasClass("tl-collapsed")) w.push("Gruppe eingeklappt");
    if(g.hasClass("tl-gpoff")) w.push("andere Gruppen-Seite aktiv");
    if(!w.length && (r.width < 2 || r.height < 2)) {
      for(var e = tr; e && e !== document.body; e = e.parentElement)
        if(getComputedStyle(e).display == "none") { w.push("display:none an "+DBG.desc(e)); break; }
      if(!w.length) w.push("Groesse "+Math.round(r.width)+"x"+Math.round(r.height));
    }
    return w;
  }
  function dbgRow(tr) {
    var r = tr.getBoundingClientRect(), o = { dev:tr.getAttribute("data-dev") || devOf(tr) || "?", art:tr.classList.contains("tl-tile") ? "kachel" : tr.classList.contains("tl-plot") ? "plot" : "sonst",
      cls:tr.className, rect:[r.left + scrollX, r.top + scrollY, r.width, r.height].map(Math.round) }, w = whyHidden(tr), inh = dbgInh(tr);
    if(inh.length) o.inhalt = inh;
    if(cfg.t[o.dev]) o.cfg = cfg.t[o.dev];
    if(w.length) { o.unsichtbar = w.join(", "); if(!tr.classList.contains("tl-hidden")) o.html = DBG.cut(dbgSlim(tr.outerHTML), 3000); }
    return o;
  }
  function dbgTile(tr) {
    var sn = tileSnap(tr);
    sn.html = DBG.cut(sn.html, 15000);
    return dbgClean(JSON.stringify({ tilesDebug:"kachel", meta:dbgMeta(), skin:cfg.s, gruppe:$(tr).closest(".tl-grp").attr("class"), unsichtbar:whyHidden(tr).join(", "), kachel:sn }, null, 1));
  }
  function dbgPage() {
    var of = {};
    ["g", "st", "gh", "gt", "dg", "cg", "gn", "rs"].forEach(function(k){ if(cfg[k] && cfg[k][room]) of[k] = cfg[k][room]; });
    var rows = $(".tl-groups table.tl-grid tr").filter(function(){ return $(this).is(".tl-tile,.tl-plot,.tl-nodev"); }).get().map(dbgRow);
    // Geraetezeilen, die gar nicht in den Kacheln gelandet sind
    var rest = $("#content tr[class*='devname_']").not(".tl-groups tr").get().map(dbgRow);
    var o = { tilesDebug:"seite", meta:dbgMeta(),
      nichtSichtbar:rows.concat(rest).filter(function(x){ return x.unsichtbar; }).map(function(x){ return x.dev+": "+x.unsichtbar; }),
      vonFHEM:rawTbl, skin:cfg.s, raum:of,
      gruppen:$(".tl-groups .tl-grp").map(function(){ var r = this.getBoundingClientRect();
        return { k:this.getAttribute("data-grp"), cls:this.className, rect:[r.left + scrollX, r.top + scrollY, r.width, r.height].map(Math.round), n:$(this).find("tr.tl-tile").length }; }).get(),
      zeilen:rows, ausserhalb:rest };
    return dbgClean(JSON.stringify(o, null, 1));
  }
  // Kopieren geht auch ohne https (dort fehlt navigator.clipboard); klappt beides nicht: als Datei speichern
  function dbgCopy(txt, name, lbl) {
    var old = lbl.text(), say = function(t){ lbl.text(t); setTimeout(function(){ lbl.text(old); }, 3000); };
    var kb = " ("+Math.max(1, Math.round(txt.length/1024))+" KB)";
    var file = function(){
      var a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([txt], { type:"text/plain" }));
      a.download = "tiles-debug-"+String(name || "seite").replace(/[^\w.-]+/g, "_")+".txt";
      document.body.appendChild(a); a.click();
      setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 2000);
      say(T("Als Datei gespeichert")+kb);
    };
    var alt = function(){
      var ta = document.createElement("textarea"), ok = false, act = document.activeElement;
      ta.value = txt; ta.readOnly = true; ta.style.cssText = "position:fixed;left:0;top:0;width:1px;height:1px;opacity:0";
      document.body.appendChild(ta); ta.focus({ preventScroll:true }); ta.select(); ta.setSelectionRange(0, txt.length);
      // Text direkt in die Zwischenablage legen: klappt auch, wenn ein FHEM-Popup den Fokus festhaelt
      var hit = false, put = function(e){ if(!e.clipboardData) return; e.clipboardData.setData("text/plain", txt); e.preventDefault(); e.stopImmediatePropagation(); hit = true; };
      document.addEventListener("copy", put, true);
      try { ok = document.execCommand("copy") && (hit || document.activeElement === ta); } catch(e) {}
      document.removeEventListener("copy", put, true);
      ta.remove();
      if(act && act.focus) act.focus({ preventScroll:true });
      if(ok) say(T("Kopiert")+kb); else file();
    };
    if(navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(function(){ say(T("Kopiert")+kb); }, alt);
    else alt();
  }
  // naechster Klick auf eine Kachel = Schnappschuss (Klick loest sonst nichts aus)
  function pickTile(cb, onEnd) {
    $("body").addClass("tl-dbgpick");
    var h = function(e){
      var tr = e.target.closest && e.target.closest(".tl-groups tr.tl-tile, div.ui-dialog table.block tr");
      if(e.target.closest && e.target.closest("dialog.tl-dlg")) return;   // Klicks im Panel normal
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      end();
      if(tr) cb(tr);
    };
    var esc = function(e){ if(e.key == "Escape") end(); };
    var end = function(){
      $("body").removeClass("tl-dbgpick");
      if(onEnd) onEnd();
      document.removeEventListener("click", h, true); document.removeEventListener("keydown", esc, true);
      ["pointerdown", "mousedown", "touchstart"].forEach(function(t){ document.removeEventListener(t, stop, true); });
    };
    var stop = function(e){
      if(e.target.closest && e.target.closest("dialog.tl-dlg")) return;
      e.stopPropagation(); e.stopImmediatePropagation();
    };
    ["pointerdown", "mousedown", "touchstart"].forEach(function(t){ document.addEventListener(t, stop, true); });
    document.addEventListener("click", h, true); document.addEventListener("keydown", esc, true);
    return end;
  }

  // ---------------------------------------------------------------- Panel "Assistent & Debug"
  function dbgPanel() {
    var sec = function(t){ return '<div class="tl-sec">'+t+'</div>'; };
    var d = openDlg(
      '<form method="dialog" class="tl-form tl-ai">'+
        T('<header><div><h3>Assistent &amp; Debug</h3><div class="tl-sub">Aufzeichnung und Skin-Sicherungen</div></div>')+
          T('<button type="button" class="tl-x" data-close="cancel" aria-label="Schlie\u00dfen">')+ic("x")+'</button></header>'+
        sec(T("Debug-Aufzeichnung"))+
        '<label class="tl-chk"><input type="checkbox" name="rec"'+(DBG.on() ? " checked" : "")+T('> Aufzeichnen ')+
          T('<small>(letzte 3 Minuten, bleibt beim Raumwechsel an)</small></label>')+
        '<div class="tl-dbgstat" aria-live="polite"></div>'+
        '<div class="tl-dbgbtns">'+
          T('<button type="button" class="tl-btn" data-snap>Kachel-Schnappschuss</button>')+
          T('<button type="button" class="tl-btn tl-primary" data-export>Debug-Paket exportieren</button>')+
          T('<button type="button" class="tl-btn" data-clear>Leeren</button></div>')+
        T('<p class="tl-note">Das Paket enth\u00e4lt Ger\u00e4tenamen, Werte, Befehle und deine Skin-Einstellungen - ')+
          T('keine Passw\u00f6rter. Gib es nur weiter, wenn du das m\u00f6chtest.</p>')+
        '<hr>'+sec(T("Ladezeit-Messung"))+
        '<label class="tl-chk"><input type="checkbox" name="diag"'+(localStorage.getItem("tlDiag") ? " checked" : "")+T('> Messen ')+
          T('<small>(jeder Seitenaufruf wird protokolliert, ab dem n\u00e4chsten Laden)</small></label>')+
        T('<div class="tl-dbgbtns"><button type="button" class="tl-btn" data-dcopy>Messwerte kopieren</button>')+
          T('<button type="button" class="tl-btn" data-dclear>Leeren</button></div>')+
        '<div class="tl-note tl-diagst"></div>'+
        '<hr>'+sec(T("Skin-Sicherungen"))+
        T('<div class="tl-bakbtns"><button type="button" class="tl-btn" data-bak>Sicherung jetzt anlegen</button></div>')+
        T('<div class="tl-baklist"><div class="tl-note">Lade Sicherungen \u2026</div></div>')+
        T('<p class="tl-note">Gesichert werden die Skin-Dateien (JS und CSS) nach <code>.tiles/backup</code>, die 15 neuesten S\u00e4tze bleiben. ')+
          T('Vor jedem Wiederherstellen wird der aktuelle Stand automatisch gesichert - das l\u00e4sst sich also immer zur\u00fcckdrehen.</p>')+
        T('<footer><button type="button" class="tl-btn" data-tochat>\u2190 Zum Chat</button><span class="tl-sp"></span>')+
          T('<button type="button" class="tl-btn" data-close="ok">Schlie\u00dfen</button></footer>')+
      '</form>',
      function(){ unl(); clearInterval(tick); }, { panel:true, side:"right" });
    $(d).on("click", "[data-tochat]", function(){ chatPanel(); });
    var $d = $(d);
    var stat = function(){
      var x = DBG.data(), L = x.log, err = 0, ev = 0;
      L.forEach(function(e){ if(e.k == "err" || (e.k == "con" && e.l == "error") || e.k == "httperr") err++; if(e.k == "ev") ev++; });
      var dur = L.length ? Math.round((Date.now() - L[0].t)/1000) : 0;
      $d.find(".tl-dbgstat").html(DBG.on()
        ? T('<span class="tl-recdot"></span> l\u00e4uft \u00b7 ')+L.length+T(' Eintr\u00e4ge \u00b7 ')+dur+' s \u00b7 '+ev+T(' FHEM-Events \u00b7 ')+
          (err ? '<b class="tl-errc">'+err+T(' Fehler</b>') : T('0 Fehler'))+' \u00b7 '+x.snaps.length+T(' Schnappsch\u00fcsse')
        : (L.length ? T('aus \u00b7 ')+L.length+T(' Eintr\u00e4ge gespeichert') : T('aus')));
      $("#tl-ai").toggleClass("tl-rec", DBG.on());
    };
    var pend = false, unl = DBG.listen(function(){ if(!pend) { pend = true; setTimeout(function(){ pend = false; stat(); }, 400); } });
    var tick = setInterval(stat, 2000);
    stat();
    $d.on("change", "[name=rec]", function(){ DBG.set(this.checked); stat(); });
    $d.on("click", "[data-clear]", function(){ DBG.clear(); stat(); });
    var dstat = function(){
      var a = []; try { a = JSON.parse(localStorage.getItem("tl_diag") || "[]"); } catch(e) {}
      var l = a[a.length-1];
      $d.find(".tl-diagst").text(a.length ? a.length+T(" Aufrufe gespeichert. Letzter: ")+(l.url||"")+T(" - sichtbar nach ")+(l.reveal||"?")+" ms, "+l.lay+T(" Layouts (")+l.layMs+" ms), "+l.lt+T(" lange Aufgaben.") : T("Keine Messwerte."));
    };
    dstat();
    $d.on("change", "[name=diag]", function(){ try { if(this.checked) localStorage.setItem("tlDiag", "1"); else localStorage.removeItem("tlDiag"); } catch(e) {} });
    $d.on("click", "[data-dclear]", function(){ try { localStorage.removeItem("tl_diag"); } catch(e) {} dstat(); });
    $d.on("click", "[data-dcopy]", function(){
      var b = $(this), t = localStorage.getItem("tl_diag") || "[]", done = function(){ b.text(T("Kopiert")); setTimeout(function(){ b.text(T("Messwerte kopieren")); }, 2000); };
      if(navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(done, function(){ prompt(T("Kopieren:"), t); });
      else { var ta = document.createElement("textarea"); ta.value = t; document.body.appendChild(ta); ta.select(); try { document.execCommand("copy"); done(); } catch(e) {} ta.remove(); }
    });
    $d.on("click", "[data-export]", function(){
      var r = dbgExport(), b = $(this);
      b.text(T("Gespeichert: ")+Math.round(r.size/1024)+" KB");
      setTimeout(function(){ b.text(T("Debug-Paket exportieren")); }, 3000);
    });
    var pickEnd = null;
    $d.on("click", "[data-snap]", function(){
      if($(this).hasClass("active") && pickEnd) { pickEnd(); return; }      // nochmal = abbrechen
      var b = $(this).text(T("Kachel antippen \u2026 (hier nochmal = abbrechen)")).addClass("active");
      if(!$("body").hasClass("tl-pinned")) $("body").removeClass("tl-menu-open");   // Menue gibt die Kacheln frei
      if(isMobile()) $d.addClass("tl-dbgmin");                                   // Handy: Panel klein, Kacheln frei
      pickEnd = pickTile(function(tr){
        $d.removeClass("tl-dbgmin");
        DBG.snap(tileSnap(tr));
        b.removeClass("active").text(T("Schnappschuss: ")+(tr.getAttribute("data-dev") || "Popup"));
        setTimeout(function(){ b.text(T("Kachel-Schnappschuss")); }, 2500);
        stat();
      }, function(){ $d.removeClass("tl-dbgmin"); if(b.hasClass("active")) b.removeClass("active").text(T("Kachel-Schnappschuss")); });
    });
    // Sicherungen
    var fmt = function(ts){ return (LANG == "en" ? ts.substr(0,4)+"-"+ts.substr(4,2)+"-"+ts.substr(6,2) : ts.substr(6,2)+"."+ts.substr(4,2)+"."+ts.substr(0,4))+" "+ts.substr(8,2)+":"+ts.substr(10,2)+":"+ts.substr(12,2); };
    var TAG = { "manuell":T("von Hand"), "vor-wiederherstellen":T("vor Wiederherstellen"), "vor-aenderung":T("vor \u00c4nderung") };
    var loadList = function(){
      Bak.list(function(sets){
        var box = $d.find(".tl-baklist");
        if(!sets.length) { box.html(T('<div class="tl-note">Noch keine Sicherung vorhanden.</div>')); return; }
        box.html(sets.map(function(x){
          return '<div class="tl-bak" data-ts="'+x.ts+'"><div><b>'+fmt(x.ts)+'</b> <small>'+esc(TAG[x.tag] || x.tag)+'</small>'+
                 '<div class="tl-note">'+x.files.map(function(f){ return esc(f.f)+" ("+Math.round(f.n/1024)+" KB)"; }).join(", ")+'</div></div>'+
                 T('<button type="button" class="tl-btn tl-mini" data-restore>Wiederherstellen</button></div>');
        }).join(""));
      });
    };
    loadList();
    $d.on("click", "[data-bak]", function(){
      var b = $(this).prop("disabled", true).text(T("Sichere \u2026"));
      Bak.make("manuell", function(r){
        b.prop("disabled", false).text(/^\d{14} [1-9]/.test(r) ? T("Gesichert") : T("Fehler: ")+r);
        setTimeout(function(){ b.text(T("Sicherung jetzt anlegen")); }, 3000);
        loadList();
      });
    });
    $d.on("click", "[data-restore]", function(){
      var b = $(this), ts = b.closest(".tl-bak").attr("data-ts");
      if(!b.hasClass("tl-armed")) {
        $d.find("[data-restore].tl-armed").removeClass("tl-armed tl-danger").text(T("Wiederherstellen"));
        b.addClass("tl-armed tl-danger").text(T("Wirklich? Nochmal klicken"));
        setTimeout(function(){ b.removeClass("tl-armed tl-danger").text(T("Wiederherstellen")); }, 4000);
        return;
      }
      b.prop("disabled", true).text(T("Stelle wieder her \u2026"));
      Bak.restore(ts, function(r){
        if(/^OK [1-9]/.test(r)) { b.text(T("Fertig - lade neu \u2026")); DBG.add("restore", { ts:ts }); reloadFresh(); }
        else { b.prop("disabled", false).removeClass("tl-armed tl-danger").text(T("Fehler: ")+(r || T("keine Antwort"))); }
      });
    });
    return d;
  }
  // ---------------------------------------------------------------- Claude-Chat
  // Spricht direkt aus dem Browser mit der Claude-API. Der API-Key liegt nur im localStorage
  // dieses Browsers. Lesen (Geraete, Definitionen, Log, Seite) darf Claude selbst; alles, was
  // etwas aendert, erscheint als Karte und laeuft erst nach "Ausfuehren" bzw. "Live testen".
  var AI = (function(){
    var API = "https://api.anthropic.com/v1/messages";
    var MODELS = [["claude-sonnet-5-5", "Sonnet 5.5 (Standard)"], ["claude-opus-5-5", "Opus 5.5 (st\u00e4rker, teurer)"],
                  ["claude-haiku-5-5", "Haiku 5.5 (schnell, g\u00fcnstig)"]];
    var CK = "tl_ai_chat", MAXR = 12000;
    var lsg2 = function(k, d){ try { var v = localStorage.getItem(k); return v == null ? d : v; } catch(e) { return d; } };
    var lss2 = function(k, v){ try { if(v == null || v === "") localStorage.removeItem(k); else localStorage.setItem(k, v); } catch(e) {} };
    var st = { msgs:[], busy:false, ui:null, css:{} };
    var keepOn = function(){ return lsg2("tl_ai_keep", "1") == "1"; };    // Haken "Chat merken"
    try { st.msgs = keepOn() ? JSON.parse(localStorage.getItem(CK) || "[]") : []; } catch(e) {}
    try { sessionStorage.removeItem(CK); } catch(e) {}                    // Altbestand
    var GONE = "[Anhang nicht mehr verf\u00fcgbar - Seite wurde neu geladen]";
    var store = function(){
      return JSON.stringify(st.msgs, function(k, v){
        if(v && (v.type == "image" || v.type == "document") && v.source && v.source.data) return { type:"text", text:GONE };
        return v;
      });
    };
    var keep = function(){
      var j = store();
      while(j.length > 1.5e6 && st.msgs.length > 2) {                   // zu gross: aelteste Runde weg
        st.msgs.shift();
        while(st.msgs.length && !(st.msgs[0].role == "user" && typeof st.msgs[0].content == "string")) st.msgs.shift();
        j = store();
      }
      try { if(keepOn()) localStorage.setItem(CK, j); else localStorage.removeItem(CK); } catch(e) {}
    };
    var hx = function(x){ return 'pack("H*","'+hexOf(String(x))+'")'; };       // Text sicher nach Perl
    var perl = function(code, cb){ fhemPost(("{ "+code+" }").replace(/;+/g, ";;"), function(r){ cb(r == null ? "FEHLER: keine Antwort von FHEM" : String(r)); }); };
    var clip = function(x, n){ x = String(x == null ? "" : x); n = n || MAXR; return x.length > n ? x.slice(0, n)+"\n\u2026 (gek\u00fcrzt, "+x.length+" Zeichen)" : x; };
    var BLOCK = /(^|[;{"'\s(])(shutdown|rereadcfg|restart)\b/im;

    // ------------------------------------------------ Werkzeuge
    var TOOLS = [
      { name:"fhem_overview", description:"Anzahl der FHEM-Definitionen je Typ (TYPE). Guter Einstieg.", input_schema:{ type:"object", properties:{} } },
      { name:"fhem_list", description:"Geraete nach FHEM-devspec auflisten (z.B. 'TYPE=notify', 'room=Wohnzimmer', 'Licht.*', 'TYPE=DOIF:FILTER=STATE=.*'). Ergebnis: Name|TYPE|room|STATE je Zeile.",
        input_schema:{ type:"object", properties:{ devspec:{ type:"string" } }, required:["devspec"] } },
      { name:"fhem_get", description:"Vollstaendige Ausgabe von 'list <Geraet>' (Internals, Readings, Attribute).",
        input_schema:{ type:"object", properties:{ name:{ type:"string" } }, required:["name"] } },
      { name:"fhem_search", description:"Durchsucht Name und Definition (DEF) aller Geraete per Perl-Regex (ohne Gross/Klein). Optional nur bestimmte Typen (Regex, z.B. 'notify|DOIF|at'). Ergebnis: Name|TYPE|DEF (gekuerzt).",
        input_schema:{ type:"object", properties:{ pattern:{ type:"string" }, types:{ type:"string" } }, required:["pattern"] } },
      { name:"fhem_log", description:"Letzte Zeilen des FHEM-Logs, optional per Regex gefiltert.",
        input_schema:{ type:"object", properties:{ filter:{ type:"string" }, lines:{ type:"integer" } } } },
      { name:"page_info", description:"Aktuelle Seite im Skin: Raum, Profil (Desktop/Handy), Skin-Version, Kacheln mit Groesse und Status, Anzahl JS-Fehler.", input_schema:{ type:"object", properties:{} } },
      { name:"skin_debug", description:"Eintraege der Debug-Aufzeichnung des Skins (letzte 3 Minuten): Fehler, FHEM-Events, Befehle, Groessen-/Klassenwechsel der Kacheln, Layoutlaeufe, Klicks. Filter optional: kinds (z.B. 'err,con,ev,size,cls,lay,ui,cmd'), dev (Kachel/Geraet), seconds.",
        input_schema:{ type:"object", properties:{ kinds:{ type:"string" }, dev:{ type:"string" }, seconds:{ type:"integer" } } } },
      { name:"skin_tile", description:"Momentaufnahme einer Kachel: HTML (gekuerzt), Stile, Messwerte, Zoom, Rasterbreite, Kachel-Einstellungen.",
        input_schema:{ type:"object", properties:{ dev:{ type:"string" } }, required:["dev"] } },
      { name:"fhem_command", description:"Fuehrt FHEM-Befehle aus - wie der Raw-Editor von FHEM: EINE Zeile pro Befehl (defmod, define, modify, attr, deleteattr, set, setstate, setreading, delete, save ...). "+
          "Zusammengehoerende Aenderungen (z.B. neues Geraet mit allen Attributen und Startwerten) IMMER als EIN Block in einem einzigen Aufruf, nicht einzeln und nicht als Perl-Code. "+
          "Format wie fhem.cfg bzw. 'Raw definition': in Definitionen ;; statt ;, Zeile mit \\ am Ende wird mit der naechsten verbunden, Zeilen mit # werden uebersprungen. "+
          "Laeuft erst nach Bestaetigung durch den Benutzer (ein OK fuer den ganzen Block). Bricht bei der ersten Fehlermeldung ab.",
        input_schema:{ type:"object", properties:{ command:{ type:"string", description:"Ein oder mehrere Befehle, je Zeile einer" }, reason:{ type:"string", description:"Kurz: was der Block bewirkt" } }, required:["command", "reason"] } },
      { name:"fhem_define", description:"Legt ein Geraet an ODER aendert ein vorhandenes (notify, DOIF, at, dummy, watchdog, userReadings ...). BEVORZUGT fuer alles mit Perl-Code oder mehreren Attributen. "+
          "Felder einzeln uebergeben; Perl/Code GANZ NORMAL schreiben - mit einfachem ; und echten Zeilenumbruechen, OHNE ;; und OHNE \\ am Zeilenende. "+
          "Der Skin erzeugt daraus selbst den korrekten FHEM-Raw-Block (defmod + attr + deleteattr + setreading), maskiert ; und Zeilenumbrueche und fuehrt ihn nach EINER Bestaetigung aus. "+
          "defmod legt neu an bzw. aendert die Definition eines vorhandenen Geraets (Attribute/Readings bleiben). Kein modify, kein delete vorher.",
        input_schema:{ type:"object", properties:{
          name:{ type:"string" }, type:{ type:"string", description:"FHEM-Typ, z.B. notify, DOIF, at, dummy" },
          definition:{ type:"string", description:"Alles nach '<name> <type>' - z.B. bei notify 'Geraet:event { perl }', bei dummy leer" },
          attrs:{ type:"object", description:"Attribute: {\"room\":\"Test\", \"userReadings\":\"...\"} (Werte ebenfalls normal, mehrzeilig erlaubt)", additionalProperties:{ type:"string" } },
          delete_attrs:{ type:"array", items:{ type:"string" } },
          readings:{ type:"object", description:"Startwerte per setreading: {\"state\":\"off\"}", additionalProperties:{ type:"string" } },
          reason:{ type:"string" } }, required:["name", "type", "reason"] } },
      { name:"skin_css_try", description:"Testet CSS live im Skin (nur bis zum Neuladen, nichts wird gespeichert). Erst nach Bestaetigung durch den Benutzer.",
        input_schema:{ type:"object", properties:{ css:{ type:"string" }, reason:{ type:"string" } }, required:["css", "reason"] } }
    ];
    var FILES = function(){ return lsg2("tl_ai_files", "") == "1"; };   // Haken "Dateizugriff www/pgm2"
    var FTOOLS = [
      { name:"file_list", description:"Dateien im FHEMWEB-Verzeichnis www/pgm2 (Widgets fhemweb_*.js, CSS, Skin-Dateien). Ergebnis: Name|Bytes|Datum.",
        input_schema:{ type:"object", properties:{ filter:{ type:"string", description:"optional: Regex auf den Dateinamen" } } } },
      { name:"file_read", description:"Liest eine Textdatei aus www/pgm2 (nur Dateiname, kein Pfad). Grosse Dateien abschnittsweise: offset/length in Zeichen (max. 60000 je Aufruf).",
        input_schema:{ type:"object", properties:{ name:{ type:"string" }, offset:{ type:"integer" }, length:{ type:"integer" } }, required:["name"] } },
      { name:"file_write", description:"Schreibt eine Textdatei (komplett) nach www/pgm2 - neu oder ersetzen. Nur nach Bestaetigung durch den Benutzer; eine vorhandene Datei wird vorher automatisch gesichert. "+
          "Immer den VOLLSTAENDIGEN Inhalt schicken.",
        input_schema:{ type:"object", properties:{ name:{ type:"string" }, content:{ type:"string" }, reason:{ type:"string" } }, required:["name", "content", "reason"] } }
    ];
    var FHEMOK = function(){ return lsg2("tl_ai_fhem", "") == "1"; };   // Haken "Zugriff auf /opt/fhem"
    var HTOOLS = [
      { name:"fhem_file_list", description:"Dateien und Unterordner unter /opt/fhem auflisten. dir = relativer Ordner (leer = /opt/fhem, z.B. 'FHEM'). Unterordner enden mit '/'. Ergebnis: Name|Bytes|Datum.",
        input_schema:{ type:"object", properties:{ dir:{ type:"string" }, filter:{ type:"string", description:"optional: Regex auf den Namen" } } } },
      { name:"fhem_file_read", description:"Liest eine Textdatei unter /opt/fhem (relativer Pfad, z.B. 'fhem.cfg' oder 'FHEM/99_myUtils.pm'). Grosse Dateien abschnittsweise: offset/length in Zeichen (max. 60000 je Aufruf).",
        input_schema:{ type:"object", properties:{ name:{ type:"string" }, offset:{ type:"integer" }, length:{ type:"integer" } }, required:["name"] } },
      { name:"fhem_file_write", description:"Schreibt eine Textdatei (komplett) unter /opt/fhem - neu oder ersetzen. Nur nach Bestaetigung durch den Benutzer; eine vorhandene Datei wird vorher automatisch gesichert (.tiles/backup-fhem). "+
          "Immer den VOLLSTAENDIGEN Inhalt schicken. Aenderungen an fhem.cfg oder Modulen wirken erst nach Neustart/rereadcfg - das macht der Benutzer selbst.",
        input_schema:{ type:"object", properties:{ name:{ type:"string" }, content:{ type:"string" }, reason:{ type:"string" } }, required:["name", "content", "reason"] } }
    ];
    // relativer Pfad unter /opt/fhem: keine Absolutpfade, keine ".."/versteckten Teile, bei Dateien nur Textendungen
    var HPATH = function(p, file){
      p = String(p == null ? "" : p).replace(/\/+$/, "");
      if(!/^[\w.\-\/]{0,200}$/.test(p) || /(^|\/)\.|\/\/|^\//.test(p)) return null;
      if(file && !/\.(pm|pl|js|css|cfg|txt|md|json|html?|svg|conf|ini|ya?ml)$/i.test(p)) return null;
      return p;
    };
    var fhemWrite = function(name, text, cb){
      perl('use File::Copy;; my $r = AttrVal("global","modpath",".");; my $n = '+hx(name)+';; my $p = "$r/$n";; my $res = "neu";; '+
        'if(-e $p) { my $b = "$r/.tiles/backup-fhem";; mkdir("$r/.tiles");; mkdir($b);; my @t = localtime;; '+
        'my $ts = sprintf("%04d%02d%02d%02d%02d%02d", $t[5]+1900, $t[4]+1, @t[3,2,1,0]);; (my $flat = $n) =~ s{/}{__}g;; '+
        'File::Copy::copy($p, "$b/$ts-$flat");; $res = "gesichert" };; '+
        'open(my $fh, ">:raw", $p) or return "FEHLER: $n: $!";; print $fh pack("H*","'+hexOf(text)+'");; close($fh);; "OK ".((-s $p) || 0)." $res"', cb);
    };
    var FNAME = /^(?!\.)[\w.-]{1,80}\.(js|css|svg|html?|json|txt|md)$/i;
    var tools = function(){ var t = TOOLS; if(FILES()) t = t.concat(FTOOLS); if(FHEMOK()) t = t.concat(HTOOLS); return t; };
    var WRITE = { fhem_command:1, skin_css_try:1, file_write:1, fhem_define:1, fhem_file_write:1 };
    // Feld -> Raw-Zeile: ; -> ;; und Zeilenumbruch -> "\" + Umbruch (wie fhem.cfg / Raw-Editor)
    var rawEsc = function(v){
      return String(v == null ? "" : v).replace(/\r/g, "").replace(/;;/g, ";").replace(/;/g, ";;").replace(/\s+$/, "").replace(/\n/g, "\\\n");
    };
    var cmdOf = function(b){ return b.name == "fhem_define" ? buildDefine(b.input || {}) : String((b.input || {}).command || ""); };
    var buildDefine = function(a){
      var n = $.trim(a.name || ""), L = [];
      L.push("defmod "+n+" "+$.trim(a.type || "")+(a.definition != null && $.trim(a.definition) !== "" ? " "+rawEsc($.trim(a.definition)) : ""));
      (a.delete_attrs || []).forEach(function(k){ L.push("deleteattr "+n+" "+k); });
      $.each(a.attrs || {}, function(k, v){ L.push("attr "+n+" "+k+" "+rawEsc(v)); });
      $.each(a.readings || {}, function(k, v){ L.push("setreading "+n+" "+k+" "+rawEsc(v)); });
      return L.join("\n");
    };
    var unhex = function(h){
      var b = new Uint8Array(h.length >> 1);
      for(var i = 0; i < b.length; i++) b[i] = parseInt(h.substr(i*2, 2), 16);
      try { return new TextDecoder("utf-8").decode(b); } catch(e) { return String.fromCharCode.apply(null, b); }
    };
    var rawLines = function(txt){                                   // wie FW_execRawDef: "\" am Zeilenende = weiter
      var out = [], cur = "";
      String(txt || "").replace(/\r/g, "").split("\n").forEach(function(l){
        cur += l;
        if(l.slice(-1) == "\\") { cur = cur.slice(0, -1)+"\n"; return; }
        if($.trim(cur) !== "" && !/^\s*#/.test(cur)) out.push(cur);
        cur = "";
      });
      if($.trim(cur) !== "") out.push(cur);
      return out;
    };
    var run = function(name, a, cb){
      a = a || {};
      switch(name) {
      case "fhem_overview":
        return perl('my %c; $c{$defs{$_}{TYPE} // "?"}++ for keys %defs; join("\\n", map { "$_: $c{$_}" } sort { $c{$b} <=> $c{$a} } keys %c)', cb);
      case "fhem_list":
        return perl('my @d = devspec2array('+hx(a.devspec || ".*")+'); join("\\n", "Anzahl: ".scalar(@d), map { my $h = $defs{$_}; $h ? "$_|$h->{TYPE}|".AttrVal($_, "room", "")."|".($h->{STATE} // "") : "$_|(nicht gefunden)" } @d[0..($#d > 399 ? 399 : $#d)])',
                    function(r){ cb(clip(r)); });
      case "fhem_get":
        if(!/^[\w.:\-]+$/.test(a.name || "")) return cb("Ungueltiger Geraetename");
        return fhemPost("list "+a.name, function(r){ cb(clip(r == null ? "keine Antwort" : r)); });
      case "fhem_search":
        return perl('my $re = '+hx(a.pattern || "")+'; my $t = '+hx(a.types || "")+'; my @r; '+
                    'for my $d (sort keys %defs) { my $h = $defs{$d}; next if($t ne "" && ($h->{TYPE} // "") !~ /^(?:$t)$/); '+
                    'my $df = $h->{DEF} // ""; push(@r, "$d|$h->{TYPE}|".substr($df, 0, 400)) if("$d $df" =~ /$re/i) } '+
                    'join("\\n", "Treffer: ".scalar(@r), @r[0..($#r > 199 ? 199 : $#r)])', function(r){ cb(clip(r)); });
      case "fhem_log":
        var n = Math.max(10, Math.min(400, +a.lines || 80));
        return perl('my $f = AttrVal("global", "logfile", ""); $f = ResolveDateWildcards($f, localtime()) if($f =~ /%/); '+
                    'return "Log geht nach STDOUT ($f)" if($f eq "-" || $f eq ""); open(my $fh, "<", $f) or return "kann $f nicht lesen"; '+
                    'my $sz = -s $f; seek($fh, $sz - 4000000, 0) if($sz > 4000000); my $re = '+hx(a.filter || "")+'; '+
                    'my @l = grep { $re eq "" || /$re/i } <$fh>; close($fh); join("", @l[($#l >= '+n+' ? $#l-'+(n-1)+' : 0)..$#l])',
                    function(r){ cb(clip(r)); });
      case "page_info":
        var tiles = $(".tl-groups tr.tl-tile").map(function(){
          var r = this.getBoundingClientRect();
          return this.getAttribute("data-dev")+(this.offsetParent ? " "+Math.round(r.width)+"x"+Math.round(r.height)+(this.getAttribute("data-g") ? " g"+this.getAttribute("data-g") : "") : " (versteckt)")+
                 " | "+$.trim($(this).find(".tl-state").first().text()).slice(0, 40);
        }).get();
        var ne = DBG.data().log.filter(function(e){ return e.k == "err"; }).length;
        return cb(clip("Raum: "+room+"\nFHEMWEB: "+webName+"\nSkin: "+(window.tl && tl.ver)+"\nProfil: "+(prof == "m" ? "Handy/Tablet" : "Desktop")+
                  "\nFenster: "+innerWidth+"x"+innerHeight+"\nDebug-Aufzeichnung: "+(DBG.on() ? "an ("+ne+" JS-Fehler)" : "aus")+
                  "\nKacheln ("+tiles.length+"):\n"+tiles.join("\n")));
      case "skin_debug":
        if(!DBG.on() && !DBG.data().log.length) return cb("Die Debug-Aufzeichnung ist aus. Bitte den Benutzer, sie ueber '"+(LANG == "en" ? "Debug & backups" : "Debug & Sicherungen")+"' unten im Chat einzuschalten und das Problem nachzustellen.");
        var ks = (a.kinds || "").split(/[\s,]+/).filter(Boolean), lim = Date.now() - (+a.seconds || 180)*1000;
        var L = DBG.data().log.filter(function(e){
          if(e.t < lim) return false;
          if(ks.length && ks.indexOf(e.k) < 0) return false;
          if(a.dev && JSON.stringify(e).indexOf(a.dev) < 0) return false;
          return true;
        });
        var t0 = L.length ? L[0].t : 0;
        var out = L.map(function(e){
          var o = $.extend({}, e); delete o.t; delete o.k;
          return "+"+((e.t - t0)/1000).toFixed(2)+"s "+e.k+" "+JSON.stringify(o);
        });
        if(out.join("\n").length > MAXR) out = ["(nur die neuesten Eintraege)"].concat(out.slice(-Math.floor(MAXR/90)));
        return cb(clip("Eintraege: "+L.length+(DBG.on() ? "" : " (Aufzeichnung inzwischen aus)")+"\n"+out.join("\n")));
      case "fhem_file_list":
        if(!FHEMOK()) return cb("Zugriff auf /opt/fhem ist aus (Haken in den Chat-Einstellungen).");
        var fd = HPATH(a.dir || "", false);
        if(fd === null) return cb("Ungueltiger Ordner (nur relativer Pfad unter /opt/fhem, keine .. und keine versteckten Ordner).");
        return perl('my $d = AttrVal("global","modpath",".")."/".'+hx(fd)+'; my $re = '+hx(a.filter || "")+'; opendir(my $dh, $d) or return "FEHLER: $!"; my @r; '+
                    'for my $f (sort readdir($dh)) { next if($f =~ /^\\./); next if($re ne "" && $f !~ /$re/i); my $p = "$d/$f"; my @st = stat($p); '+
                    'if(-d $p) { push(@r, "$f/|0|".FmtDateTime($st[9])) } else { push(@r, "$f|$st[7]|".FmtDateTime($st[9])) } } closedir($dh); join("\\n", @r)',
                    function(r){ cb(clip(r)); });
      case "fhem_file_read":
        if(!FHEMOK()) return cb("Zugriff auf /opt/fhem ist aus (Haken in den Chat-Einstellungen).");
        var fn = HPATH(a.name || "", true);
        if(fn === null) return cb("Ungueltiger Pfad (nur relativer Dateipfad unter /opt/fhem, Textdatei).");
        return perl('my $p = AttrVal("global","modpath",".")."/".'+hx(fn)+'; open(my $fh, "<:raw", $p) or return "FEHLER: $!"; local $/; my $d = <$fh>; close($fh); "H".unpack("H*", $d)', function(r){
          if(r.charAt(0) != "H") return cb(r || "FEHLER beim Lesen");
          var t = unhex(r.slice(1)), off = Math.max(0, +a.offset || 0), len = Math.min(60000, +a.length || 60000);
          var part = t.substr(off, len);
          cb((t.length > len || off ? "Datei /opt/fhem/"+fn+": "+t.length+" Zeichen, Ausschnitt "+off+"-"+(off + part.length)+"\n" : "")+part);
        });
      case "file_list":
        if(!FILES()) return cb("Dateizugriff ist aus (Haken in den Chat-Einstellungen).");
        return Bak.ls(function(r){
          var re = null; try { re = a.filter ? new RegExp(a.filter, "i") : null; } catch(e) {}
          cb(clip(r.split("\n").filter(function(l){ return !re || re.test(l.split("|")[0]); }).join("\n") || "(keine Dateien)"));
        });
      case "file_read":
        if(!FILES()) return cb("Dateizugriff ist aus (Haken in den Chat-Einstellungen).");
        if(!FNAME.test(a.name || "")) return cb("Ungueltiger Dateiname (nur Name ohne Pfad, Textdatei).");
        return Bak.read(a.name, function(r){
          if(r.charAt(0) != "H") return cb(r || "FEHLER beim Lesen");
          var t = unhex(r.slice(1)), off = Math.max(0, +a.offset || 0), len = Math.min(60000, +a.length || 60000);
          var part = t.substr(off, len);
          cb((t.length > len || off ? "Datei "+a.name+": "+t.length+" Zeichen, Ausschnitt "+off+"-"+(off + part.length)+"\n" : "")+part);
        });
      case "skin_tile":
        var tr = $(".tl-groups tr.tl-tile").filter(function(){ return this.getAttribute("data-dev") == a.dev; })[0];
        if(!tr) return cb("Keine Kachel '"+a.dev+"' auf dieser Seite.");
        var sn = tileSnap(tr); sn.html = DBG.cut(sn.html, 6000);
        return cb(clip(JSON.stringify(sn, null, 1)));
      }
      cb("Unbekanntes Werkzeug "+name);
    };

    var system = function(){
      var devs = $(".tl-groups tr.tl-tile").map(function(){ return this.getAttribute("data-dev"); }).get();
      return "Du bist Claude und direkt in den FHEM-Skin \"tiles\" eingebaut. Du hilfst dem Benutzer bei seiner FHEM-Hausautomation: "+
        "Geraete verstehen, Automatisierungen (notify, DOIF, at, watchdog, sequence) planen und anlegen, Fehler suchen, und beim Skin selbst (Layout, Zappeln, Darstellung).\n"+
        "Antworte "+(LANG == "en" ? "immer auf Englisch (die Oberflaeche ist auf Englisch gestellt)" : "auf Deutsch")+", sehr kurz (wenige Saetze, keine langen Erklaerungen). Nutze die Lese-Werkzeuge selbststaendig, bevor du Annahmen triffst, und nenne Zahlen/Namen aus den Ergebnissen.\n"+
        "Aendern darfst du nur ueber die Werkzeuge fhem_command, file_write, fhem_file_write bzw. skin_css_try. Jeder Aufruf erscheint beim Benutzer als Karte mit OK-/Ablehnen-Knopf - "+
        "DAS ist die letzte Bestaetigung. Aendere aber NIE von dir aus: Schlage zuerst in ein bis zwei Saetzen vor, was du tun willst und warum, und frag, ob du es machen sollst. "+
        "Erst wenn der Benutzer zustimmt ('ja', 'mach', 'ok') oder etwas ausdruecklich verlangt, rufe das Werkzeug auf. Schreibe Befehle nicht als Codeblock in den Text. "+
        "Behaupte nie, etwas geaendert zu haben, wenn das Werkzeug-Ergebnis es nicht bestaetigt. Wurde abgelehnt, frag nach statt es erneut zu versuchen.\n"+
"Geraete anlegen oder aendern (notify, DOIF, at, dummy, userReadings, alles mit Perl-Code): IMMER fhem_define - Code normal mit ; und Zeilenumbruechen schreiben, der Skin maskiert selbst. "+
        "NIE 'modify', NIE delete+define, NIE Befehle in {fhem(\"...\")} verpacken. Laengere Perl-Logik besser als Funktion in 99_myUtils.pm vorschlagen und im notify nur aufrufen.\n"+
        "Sonstige zusammengehoerende Befehle (set, attr fuer mehrere Geraete ...) als EIN Block in EINEM fhem_command - eine Zeile je Befehl wie im Raw-Editor.\n"+
        "Neue Definitionen nach dem Anlegen nicht automatisch speichern; weise darauf hin, dass 'save' (Save config) noetig ist, damit sie einen Neustart ueberleben.\n"+
        "shutdown, restart und rereadcfg sind gesperrt.\n"+
        (FILES() ? "Dateizugriff auf www/pgm2 ist AN (file_list, file_read, file_write mit Bestaetigung und automatischer Sicherung). Neue Widgets als fhemweb_<name>.js "+
          "(FW_widgets['name'] = { createFn: ... }). Wichtig: FHEMWEB liest die Liste der fhemweb_*.js nur beim FHEM-Start - eine NEUE Widget-Datei wird erst nach einem FHEM-Neustart geladen, "+
          "Aenderungen an bereits geladenen Dateien nach Neuladen der Seite. Den Neustart macht der Benutzer selbst. "+
          "Die Skin-Dateien tiles.js und tilesstyle.css nur aendern, wenn der Benutzer das ausdruecklich will.\n"
          : "Dateizugriff auf www/pgm2 ist AUS - falls fuer eine Aufgabe noetig, den Benutzer bitten, ihn in den Chat-Einstellungen (Zahnrad) einzuschalten.\n")+
        (FHEMOK() ? "Zugriff auf /opt/fhem ist AN (fhem_file_list, fhem_file_read, fhem_file_write mit Bestaetigung und automatischer Sicherung unter .tiles/backup-fhem). Pfade relativ zu /opt/fhem, z.B. fhem.cfg oder FHEM/99_myUtils.pm. "+
          "Aenderungen an fhem.cfg oder Modulen wirken erst nach Neustart bzw. rereadcfg - den macht der Benutzer selbst.\n" : "")+
        "Kontext: FHEMWEB "+webName+", aktueller Raum \""+room+"\", Skin "+((window.tl && tl.ver) || "")+", Profil "+(prof == "m" ? "Handy/Tablet" : "Desktop")+
        ", Debug-Aufzeichnung "+(DBG.on() ? "an" : "aus")+".\nGeraete auf der Seite: "+devs.slice(0, 120).join(", ");
    };

    // ------------------------------------------------ Anzeige
    var md = function(t){
      var parts = String(t).split(/```/), h = "";
      parts.forEach(function(p, i){
        if(i % 2) {
          var code = p.replace(/^[\w-]*\n/, "");
          h += '<pre class="tl-aicode">'+esc(code)+T('</pre><div class="tl-aicodeb"><button type="button" class="tl-btn tl-mini" data-copy>Kopieren</button></div>');
          var done0 = md.cmds && md.ran && md.ran[$.trim(code)];
          if(done0) h += '<div class="tl-aicodeb"><div class="tl-aicard-s '+(/^Alle/.test(done0) ? "tl-ok" : "tl-no")+'">'+esc(resT(done0))+'</div></div>';
          else if(md.cmds && isFhem(code)) h += '<div class="tl-aicodeb"><button type="button" class="tl-btn tl-mini" data-runcode>'+ic("m-code")+
                                          T(' Ausf\u00fchren (')+rawLines(code).length+')</button></div>';
          return;
        }
        if(i > 0) p = p.replace(/^\n+/, "");                       // kein Leerraum direkt nach Codebloecken
        if(i < parts.length - 1) p = p.replace(/\n+$/, "\n");
        var x = esc(p).replace(/`([^`\n]+)`/g, "<code>$1</code>").replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>");
        x = x.split(/\n/).map(function(l){
          var m = /^\s*(?:[-*]|\d+\.)\s+(.*)$/.exec(l);
          if(m) return "<li>"+m[1]+"</li>";
          var hm = /^#{1,4}\s+(.*)$/.exec(l);
          return hm ? "<b>"+hm[1]+"</b><br>" : l+"<br>";
        }).join("").replace(/(<li>.*?<\/li>)(?!<li>)/g, "$1</ul>").replace(/(^|<br>|<\/ul>)<li>/g, "$1<ul><li>").replace(/(<br>)+$/, "");
        h += x;
      });
      return h;
    };
    // Sieht der Codeblock wie FHEM-Befehle aus? (jede Zeile ein bekannter Befehl)
    var FHEMCMD = /^\s*(define|defmod|modify|attr|deleteattr|set|setreading|setstate|deletereading|delete|rename|copy|save)\s/i;
    var isFhem = function(code){
      var L = rawLines(code);
      return L.length > 0 && L.every(function(l){ return FHEMCMD.test(l); });
    };
    var TL = { fhem_overview:"\u00dcbersicht", fhem_list:"Liste", fhem_get:"list", fhem_search:"Suche", fhem_log:"Log", page_info:"Seite",
               skin_debug:"Debug-Daten", skin_tile:"Kachel", fhem_command:"FHEM-Befehl", skin_css_try:"CSS live testen",
               fhem_define:"Ger\u00e4t anlegen/\u00e4ndern", file_list:"Dateien", file_read:"Datei lesen", file_write:"Datei schreiben", fhem_file_list:"/opt/fhem: Dateien", fhem_file_read:"/opt/fhem: Datei lesen", fhem_file_write:"/opt/fhem: Datei schreiben" };
    var toolLine = function(b){
      var a = b.input || {}, arg = a.devspec || a.name || a.pattern || a.dev || a.filter || a.kinds || "";
      return '<div class="tl-aitool">'+ic("m-code")+'<span>'+esc(T(TL[b.name] || b.name))+(arg ? ': <code>'+esc(String(arg).slice(0, 80))+'</code>' : "")+'</span></div>';
    };
    var card = function(b, res){
      var a = b.input || {}, isCss = b.name == "skin_css_try";
      if(b.name == "file_write" || b.name == "fhem_file_write") return fcard(b, res);
      if(b.name == "fhem_define") a = $.extend({}, a, { command:buildDefine(a) });   // Karte zeigt den echten Block
      var h = '<div class="tl-aicard" data-id="'+esc(b.id)+'"><div class="tl-aicard-h">'+(isCss ? ic("m-palette")+T(" CSS live testen") : b.name == "fhem_define" ? ic("m-code")+T(" Ger\u00e4t ")+esc(a.name || "")+T(" anlegen/\u00e4ndern (")+rawLines(a.command).length+" "+T(rawLines(a.command).length > 1 ? "Befehle" : "Befehl")+")" : ic("m-code")+" "+T(rawLines(a.command).length > 1 ? "FHEM-Befehle" : "FHEM-Befehl")+(rawLines(a.command).length > 1 ? " ("+rawLines(a.command).length+")" : ""))+'</div>'+
              '<div class="tl-aicard-r">'+esc(a.reason || "")+'</div><pre>'+esc(isCss ? a.css : a.command)+'</pre>';
      var nL = isCss ? 0 : rawLines(a.command).length;
      if(res === undefined && st.wait && st.wait.b.id == b.id && st.wait.running) h += '<div class="tl-aicard-s tl-run"><span class="tl-aispin"></span> '+esc(st.phase || T("L\u00e4uft \u2026"))+'</div>';
      else if(res === undefined) h += '<div class="tl-aicard-b"><button type="button" class="tl-btn tl-primary" data-ok>'+(isCss ? T("Live testen") : nL > 1 ? T("Alle ")+nL+T(" ausf\u00fchren") : T("Ausf\u00fchren"))+'</button>'+
                                 T('<button type="button" class="tl-btn" data-no>Ablehnen</button></div>');
      else h += '<div class="tl-aicard-s '+(/^abgelehnt|^gesperrt|^abgebrochen/i.test(res) ? "tl-no" : "tl-ok")+'">'+esc(resT(clip(res, 600)))+'</div>'+
                (isCss && st.css[b.id] ? T('<div class="tl-aicard-b"><button type="button" class="tl-btn tl-mini" data-undo>R\u00fcckg\u00e4ngig</button></div>') : "");
      return h+'</div>';
    };
    var fcard = function(b, res){
      var a = b.input || {}, c = String(a.content || ""), kb = (c.length/1024).toFixed(1);
      var fh = b.name == "fhem_file_write", skin = !fh && (/^tiles(style)?\.(js|css)$/i.test(a.name || "") || (a.name || "") == $("script[src*='/pgm2/']").last().attr("src"));
      var h = '<div class="tl-aicard" data-id="'+esc(b.id)+'"><div class="tl-aicard-h">'+ic("m-code")+T(' Datei schreiben: ')+esc((fh ? "/opt/fhem/" : "")+(a.name || "?"))+
              ' <small>('+kb+' KB)</small></div><div class="tl-aicard-r">'+esc(a.reason || "")+'</div>'+
              (skin ? T('<div class="tl-aicard-r tl-warn">Skin-Datei! Vorher wird gesichert - zur\u00fcck \u00fcber \u201eDebug &amp; Sicherungen\u201c.</div>') : "")+
              T('<details><summary>Inhalt anzeigen (')+c.split("\n").length+T(' Zeilen)</summary><pre>')+esc(c)+'</pre></details>';
      if(res === undefined && st.wait && st.wait.b.id == b.id && st.wait.running) h += T('<div class="tl-aicard-s tl-run"><span class="tl-aispin"></span> Schreibe \u2026</div>');
      else if(res === undefined) h += T('<div class="tl-aicard-b"><button type="button" class="tl-btn tl-primary" data-ok>Schreiben</button>')+
                                      T('<button type="button" class="tl-btn" data-no>Ablehnen</button></div>');
      else h += '<div class="tl-aicard-s '+(/^abgelehnt|^gesperrt|^abgebrochen|^FEHLER|^Ungueltig/i.test(res) ? "tl-no" : "tl-ok")+'">'+esc(resT(clip(res, 400)))+'</div>'+
                (/^Geschrieben/.test(res) && /Neue Datei/.test(res) && /^fhemweb_.*\.js$/i.test(a.name || "")
                  ? T('<div class="tl-aicard-r tl-note">Neues Widget: FHEMWEB l\u00e4dt es erst nach einem FHEM-Neustart.</div>')
                  : /^Geschrieben/.test(res) ? T('<div class="tl-aicard-b"><button type="button" class="tl-btn tl-mini" data-reload>Seite neu laden</button></div>') : "");
      return h+'</div>';
    };
    var results = function(){                    // tool_use_id -> Ergebnistext
      var m = {};
      st.msgs.forEach(function(x){ if(x.role == "user" && $.isArray(x.content)) x.content.forEach(function(c){ if(c.type == "tool_result") m[c.tool_use_id] = typeof c.content == "string" ? c.content : ""; }); });
      return m;
    };
    var render = function(){
      if(!st.ui) return;
      var R = results(), h = "", PRE = "[Ich habe deinen Befehlsblock ausgefuehrt]\n";
      md.ran = {};                                                     // schon per Knopf ausgefuehrte Codebloecke
      st.msgs.forEach(function(x){
        if(x.role == "user" && typeof x.content == "string" && x.content.indexOf(PRE) === 0) {
          var body = x.content.slice(PRE.length), i = body.lastIndexOf("\n\nErgebnis: ");
          if(i > 0) md.ran[$.trim(body.slice(0, i))] = body.slice(i + 12);
        }
      });
      if(!st.msgs.length) h = T('<div class="tl-aiempty"><b>Frag mich etwas zu deinem FHEM.</b><br>z.B. <i>\u201eWie viele notify steuern Licht?\u201c</i>, ')+
                              T('<i>\u201eBrauche ich daf\u00fcr ein DOIF?\u201c</i> oder <i>\u201eWarum zappelt die Kachel X?\u201c</i><br><br>')+
                              T('<small>Lesen darf ich selbst. Jede \u00c4nderung zeige ich dir vorher - sie l\u00e4uft erst nach deinem OK.</small></div>');
      st.msgs.forEach(function(x){
        if(x.role == "user") {
          if(typeof x.content == "string") h += '<div class="tl-aimsg tl-aiu">'+esc(resT(x.content)).replace(/\n/g, "<br>")+'</div>';
          else {
            var chips = "", txt = "", an = "";
            x.content.forEach(function(c){
              if(c.type == "image" && c.source) chips += '<img class="tl-aiimg" src="data:'+c.source.media_type+';base64,'+c.source.data+'" alt="">';
              else if(c.type == "document") chips += '<span class="tl-aichip">'+ic("m-file")+'<span>'+esc(an || "PDF")+'</span></span>';
              else if(c.type == "text") {
                var m0 = /^\[(Anhang|Datei): ([^\]\n]+)\]/.exec(c.text);
                if(m0) { an = m0[2]; if(m0[1] == "Datei") chips += '<span class="tl-aichip">'+ic("m-file")+'<span>'+esc(m0[2])+'</span></span>'; }
                else if(c.text == GONE) chips += '<span class="tl-aichip tl-gone">'+ic("m-file")+T('<span>Anhang (nach Neuladen weg)</span></span>');
                else txt += (txt ? "<br>" : "")+esc(c.text).replace(/\n/g, "<br>");
              }
            });
            if(chips) h += '<div class="tl-aiatts">'+chips+'</div>';
            if(txt) h += '<div class="tl-aimsg tl-aiu">'+txt+'</div>';
          }
          return;
        }
        (x.content || []).forEach(function(c){
          if(c.type == "text" && $.trim(c.text)) { md.cmds = true; h += '<div class="tl-aimsg tl-aia">'+md(c.text)+'</div>'; md.cmds = false; }
          else if(c.type == "tool_use") {
            var r0 = R[c.id];
            if(WRITE[c.name] && r0 === undefined && !(st.wait && st.wait.b.id == c.id)) r0 = "abgebrochen (nicht best\u00e4tigt)";
            h += WRITE[c.name] ? card(c, r0) : toolLine(c);
          }
        });
      });
      if(st.live) (st.live.content || []).forEach(function(c){
        if(!c) return;
        if(c.type == "text" && c.text) h += '<div class="tl-aimsg tl-aia tl-ailive">'+md(c.text)+'</div>';
        else if(c.type == "tool_use") h += '<div class="tl-aitool">'+ic("m-code")+'<span>'+esc(T(TL[c.name] || c.name))+' \u2026</span></div>';
      });
      if(st.busy && !(st.live && st.live.content.some(function(c){ return c && c.type == "text" && c.text; })))
        h += '<div class="tl-aimsg tl-aia tl-aibusy"><span></span><span></span><span></span></div>';
      var lastM = st.msgs[st.msgs.length - 1];
      var orphan = !st.busy && !st.wait && lastM && lastM.role == "user";
      if(st.err || orphan) h += '<div class="tl-aierr">'+esc(st.err || T("Die Antwort fehlt (Verbindung unterbrochen oder Seite neu geladen)."))+
                                (orphan ? T(' <button type="button" class="tl-btn tl-mini" data-retry>Nochmal versuchen</button>') : "")+'</div>';
      var box = st.ui.find(".tl-ailog"), atEnd = box[0].scrollHeight - box[0].scrollTop - box[0].clientHeight < 80;
      box.html(h);
      if(atEnd || st.busy) box[0].scrollTop = box[0].scrollHeight;
      st.ui.find("[data-send]").prop("disabled", st.busy || !!st.wait);
      stat();
      st.ui.find("textarea").attr("placeholder", st.wait ? T("Erst die Karte best\u00e4tigen/ablehnen") : T("Nachricht an Claude \u2026"));
    };

    // ------------------------------------------------ Ablauf
    // Antwort wird gestreamt (Text erscheint live). Statuszeile zeigt, was gerade passiert;
    // 90 s ohne Daten = abgebrochen, mit "Nochmal versuchen".
    var STALL = +lsg2("tl_ai_stall", 90000) || 90000;
    var phase = function(t){ st.phase = t; st.p0 = st.p0 || Date.now(); stat(); };
    // Verlauf API-tauglich halten: unvollstaendige Denk-Bloecke (ohne Text/Signatur) und Hilfsfelder raus
    var clean = function(){
      st.msgs.forEach(function(m){
        if(m.role != "assistant" || !$.isArray(m.content)) return;
        m.content = m.content.filter(function(c){
          if(!c) return false;
          if(c.type == "thinking") return !!(c.thinking && c.signature);
          if(c.type == "text") return $.trim(c.text || "") !== "";
          return true;
        });
        m.content.forEach(function(c){ delete c._j; });
        if(!m.content.length) m.content = [{ type:"text", text:"(keine Antwort)" }];
      });
    };
    // alte Werkzeug-Ergebnisse werden in der Anfrage gekuerzt (gespeichert bleiben sie vollstaendig)
    var slim = function(ms){
      return ms.map(function(m){
        if(!m || !Array.isArray(m.content)) return m;
        return $.extend({}, m, { content: m.content.map(function(c){
          return (c && c.type == "tool_result" && typeof c.content == "string" && c.content.length > 1500)
            ? $.extend({}, c, { content: c.content.slice(0, 1500)+"\n… (gekürzt)" }) : c;
        }) });
      });
    };
    var call = function(onMsg){
      clean();
      var key = lsg2("tl_ai_key", "");
      var ctl = st.ctl = (typeof AbortController == "function") ? new AbortController() : null;
      st.lastByte = Date.now();
      return fetch(API, { method:"POST", signal:ctl ? ctl.signal : undefined,
        headers:{ "content-type":"application/json", "x-api-key":key, "anthropic-version":"2023-06-01", "anthropic-dangerous-direct-browser-access":"true" },
        body:JSON.stringify({ model:lsg2("tl_ai_model", MODELS[0][0]), max_tokens:+lsg2("tl_ai_max", 4096), stream:true,
                              system:system(), tools:tools(), messages:slim(st.msgs) })
      }).then(function(r){
        st.lastByte = Date.now();
        if(!r.ok) return r.text().then(function(t){
          var j = null; try { j = JSON.parse(t); } catch(e) {}
          var m = (j && j.error && j.error.message) || t.slice(0, 200);
          if(r.status == 400 && /^messages\./.test(m)) { var e4 = new Error(m); e4.hist = true; throw e4; }   // Verlauf-Format
          throw new Error(r.status == 401 ? T("API-Key ung\u00fcltig (")+m+")" : r.status == 429 ? T("Zu viele Anfragen / Limit erreicht: ")+m :
                          r.status == 529 ? T("Claude ist gerade \u00fcberlastet - bitte gleich nochmal.") : T("Fehler ")+r.status+": "+m);
        });
        var msg = { content:[], stop:null };
        var handle = function(j){
          var c;
          switch(j.type) {
          case "content_block_start":
            c = $.extend({}, j.content_block);
            if(c.type == "tool_use") { c._j = ""; c.input = {}; phase(T("Claude bereitet vor: ")+T(TL[c.name] || c.name)+" \u2026"); }
            if(c.type == "text") { c.text = c.text || ""; phase(T("Claude schreibt \u2026")); }
            if(c.type == "thinking") { c.thinking = c.thinking || ""; c.signature = c.signature || ""; phase(T("Claude \u00fcberlegt \u2026")); }
            msg.content[j.index] = c; break;
          case "content_block_delta":
            c = msg.content[j.index]; if(!c) break;
            if(j.delta.type == "text_delta") c.text += j.delta.text;
            else if(j.delta.type == "input_json_delta") c._j += j.delta.partial_json;
            else if(j.delta.type == "thinking_delta") c.thinking = (c.thinking || "")+j.delta.thinking;   // Denk-Block muss
            else if(j.delta.type == "signature_delta") c.signature = (c.signature || "")+j.delta.signature; // vollstaendig zurueck
            break;
          case "content_block_stop":
            c = msg.content[j.index];
            if(c && c.type == "tool_use") { try { c.input = c._j ? JSON.parse(c._j) : {}; } catch(e) { c.input = {}; } delete c._j; }
            break;
          case "message_delta": msg.stop = j.delta && j.delta.stop_reason; break;
          case "error": throw new Error((j.error && j.error.message) || T("Fehler im Datenstrom"));
          }
          onMsg(msg);
        };
        if(/json/i.test(r.headers.get("content-type") || "")) return r.json().then(function(j){   // ohne Streaming (z.B. Proxy)
          msg.content = j.content || []; msg.stop = j.stop_reason; onMsg(msg); return msg;
        });
        if(!r.body || !r.body.getReader) return r.text().then(function(t){ parse(t, handle); return msg; });
        var rd = r.body.getReader(), dec = new TextDecoder(), buf = "";
        var pump = function(){
          return rd.read().then(function(x){
            st.lastByte = Date.now();
            if(x.done) { parse(buf+"\n\n", handle); return msg; }
            buf += dec.decode(x.value, { stream:true });
            var i = buf.lastIndexOf("\n\n");
            if(i >= 0) { parse(buf.slice(0, i+2), handle); buf = buf.slice(i+2); }
            return pump();
          });
        };
        return pump();
      });
    };
    var parse = function(txt, handle){                  // Server-Sent Events -> JSON
      txt.replace(/\r/g, "").split("\n\n").forEach(function(ev){
        var d = ev.split("\n").filter(function(l){ return l.indexOf("data:") === 0; }).map(function(l){ return l.slice(5).replace(/^ /, ""); }).join("");
        if(!d) return;
        var j; try { j = JSON.parse(d); } catch(e) { return; }
        handle(j);
      });
    };
    var finish = function(err){                          // Lauf beenden (fertig, Fehler, Stopp)
      st.busy = false; st.live = null; st.ctl = null; st.phase = ""; st.p0 = 0; st.cancel = false;
      if(err) { st.err = err; DBG.add("ai", { a:"err", e:err }); }
      render();
    };
    var step = function(retry){
      if(!retry) st.repaired = false;
      st.busy = true; st.err = ""; st.cancel = false; st.p0 = Date.now();
      phase(T("Claude denkt nach \u2026"));
      render();
      DBG.add("ai", { a:"call", n:st.msgs.length });
      call(function(m){ st.live = m; renderSoon(); }).then(function(m){
        st.live = null;
        var content = m.content.filter(function(c){
          return c && !(c.type == "text" && !$.trim(c.text)) && !(c.type == "thinking" && !(c.thinking && c.signature));
        });
        if(!content.length) return finish(T("Leere Antwort von Claude."));
        st.msgs.push({ role:"assistant", content:content }); keep();
        var uses = content.filter(function(c){ return c.type == "tool_use"; });
        if(m.stop == "max_tokens") st.err = T("Antwort war zu lang und wurde abgeschnitten. Antwortlänge in den Chat-Einstellungen (Zahnrad) erhöhen.");
        if(!uses.length) { var e0 = st.err; finish(); st.err = e0; render(); return; }
        var res = [], i = 0;
        var abort = function(){                          // Stopp waehrend Werkzeugen: Rest als abgebrochen
          uses.slice(i).forEach(function(u){ res.push({ type:"tool_result", tool_use_id:u.id, content:"abgebrochen vom Benutzer" }); });
          st.msgs.push({ role:"user", content:res }); keep(); finish(T("Gestoppt."));
        };
        var next = function(){
          if(st.cancel) return abort();
          if(i >= uses.length) { st.msgs.push({ role:"user", content:res }); keep(); step(); return; }
          var b = uses[i++];
          var done = function(out){ res.push({ type:"tool_result", tool_use_id:b.id, content:String(out) }); next(); };
          if(!WRITE[b.name]) {
            var a0 = b.input || {}, arg = a0.devspec || a0.name || a0.pattern || a0.dev || a0.filter || "";
            phase(T("Liest: ")+T(TL[b.name] || b.name)+(arg ? T(" \u201e")+String(arg).slice(0, 40)+T("\u201c") : "")+" \u2026");
            render(); return run(b.name, b.input, done);
          }
          if(b.name == "fhem_define" && (!/^[\w.\-]+$/.test((b.input || {}).name || "") || !/^\w+$/.test((b.input || {}).type || "")))
            return done("Ungueltiger Name oder Typ.");
          if(/^fhem_(command|define)$/.test(b.name) && BLOCK.test(cmdOf(b))) return done("Gesperrt: shutdown/restart/rereadcfg sind im Chat nicht erlaubt.");
          st.busy = false; st.phase = T("Wartet auf dein OK"); st.p0 = Date.now();
          st.wait = { b:b, done:function(out){ st.wait = null; st.busy = true; done(out); } };
          render();
        };
        next();
      }).catch(function(e){
        // Formatfehler im Verlauf: Denk-Bloecke alter Antworten entfernen (erlaubt) und still einmal wiederholen
        if(e && e.hist && !st.repaired) {
          st.repaired = true;
          DBG.add("ai", { a:"repair", e:e.message });
          st.msgs.forEach(function(m){ if(m.role == "assistant" && $.isArray(m.content)) m.content = m.content.filter(function(c){ return c.type != "thinking" && c.type != "redacted_thinking"; }); });
          clean(); keep();
          return step(true);
        }
        var msg = e && e.name == "AbortError" ? (st.stalled ? T("Keine Antwort mehr seit ")+Math.round(STALL/1000)+T(" s - Verbindung abgebrochen?") : T("Gestoppt."))
                                              : (e && e.message == "Failed to fetch" ? T("Keine Verbindung zu Claude (Internet/Netzwerk?).") : (e.message || String(e)));
        st.stalled = false;
        finish(msg);
      });
    };
    var stop = function(){
      if(!st.busy) return;
      st.cancel = true;
      if(st.ctl) try { st.ctl.abort(); } catch(e) {}
      phase(T("Stoppe \u2026"));
    };
    // Statuszeile + Waechter (laeuft nur, solange gearbeitet wird)
    var stat = function(){
      var on = st.busy || st.wait;
      $("#tl-ai").toggleClass("tl-busy", !!st.busy).toggleClass("tl-waitok", !!st.wait);
      if(!st.ui) return;
      var el = st.ui.find(".tl-aistat");
      if(!on) { el.prop("hidden", true); return; }
      var sec = Math.max(0, Math.round((Date.now() - (st.p0 || Date.now()))/1000));
      var idle = st.busy && st.ctl ? Math.round((Date.now() - st.lastByte)/1000) : 0;
      el.prop("hidden", false).toggleClass("tl-aiwaitok", !!st.wait);
      el.find(".tl-aistat-t").text(st.phase || "");
      el.find(".tl-aistat-s").text(sec+" s"+(idle >= 15 ? T(" \u00b7 seit ")+idle+T(" s keine Daten") : ""));
      el.find("[data-stop]").prop("hidden", !st.busy || !!(st.wait && st.wait.running));
      if(st.wait && st.wait.running) st.ui.find(".tl-aicard .tl-run").html('<span class="tl-aispin"></span> '+esc(st.phase || ""));
    };
    setInterval(function(){
      if(!st.busy && !st.wait) return;
      if(st.busy && st.ctl && Date.now() - st.lastByte > STALL) { st.stalled = true; try { st.ctl.abort(); } catch(e) {} }
      stat();
    }, 1000);
    var rsT = 0;
    var renderSoon = function(){ if(!rsT) rsT = setTimeout(function(){ rsT = 0; render(); }, 90); };
    var send = function(text){
      text = $.trim(text);
      var att = st.att.splice(0);
      if((!text && !att.length) || st.busy || st.wait) { st.att = att.concat(st.att); return; }
      if(!text) text = att.length > 1 ? T("Siehe Anh\u00e4nge.") : T("Siehe Anhang.");
      var blocks = [];
      att.forEach(function(a){
        if(a.kind == "text") { blocks.push({ type:"text", text:"[Datei: "+a.name+"]\n```\n"+a.data+"\n```" }); return; }
        blocks.push({ type:"text", text:"[Anhang: "+a.name+"]" });
        blocks.push(a.kind == "image" ? { type:"image", source:{ type:"base64", media_type:a.media, data:a.data } }
                                      : { type:"document", source:{ type:"base64", media_type:"application/pdf", data:a.data } });
      });
      renderAtt();
      if(!lsg2("tl_ai_key", "")) { settings(true); return; }
      // offene Werkzeug-Aufrufe (z.B. Seite neu geladen) abschliessen, sonst lehnt die API ab
      var last = st.msgs[st.msgs.length - 1], R = results(), pend = [];
      if(last && last.role == "assistant") (last.content || []).forEach(function(c){ if(c.type == "tool_use" && R[c.id] === undefined) pend.push({ type:"tool_result", tool_use_id:c.id, content:"abgebrochen (nicht bestaetigt)" }); });
      if(last && last.role == "user") {                  // letzte Anfrage ohne Antwort: anhaengen statt doppelt
        if(typeof last.content == "string") last.content = [{ type:"text", text:last.content }];
        last.content = last.content.concat(blocks, [{ type:"text", text:text }]);
      } else st.msgs.push({ role:"user", content:(pend.length || blocks.length) ? pend.concat(blocks, [{ type:"text", text:text }]) : text });
      keep(); step();
    };
    // ------------------------------------------------ Anhaenge (Foto, PDF, Textdatei)
    st.att = [];
    var TXT = /\.(txt|log|js|css|json|cfg|conf|pm|pl|html?|svg|md|csv|xml|ya?ml|ini|sh|py)$/i;
    var b64 = function(buf){
      var b = new Uint8Array(buf), s0 = "", i;
      for(i = 0; i < b.length; i += 0x8000) s0 += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
      return btoa(s0);
    };
    var addFile = function(f){
      if(st.att.length >= 6) return attErr(T("H\u00f6chstens 6 Anh\u00e4nge pro Nachricht."));
      var name = f.name || "bild.png";
      if(/^image\/(jpeg|png|gif|webp)$/.test(f.type) || (/^image\//.test(f.type) && !/svg/.test(f.type))) return addImage(f, name);
      if(f.type == "application/pdf" || /\.pdf$/i.test(name)) {
        if(f.size > 10e6) return attErr(name+T(": PDF zu gro\u00df (max. 10 MB)."));
        return f.arrayBuffer().then(function(buf){ st.att.push({ kind:"pdf", name:name, size:f.size, data:b64(buf) }); renderAtt(); });
      }
      if(TXT.test(name) || /^text\//.test(f.type) || /svg|json|xml|javascript/.test(f.type)) {
        if(f.size > 2e6) return attErr(name+T(": Datei zu gro\u00df (max. 2 MB)."));
        return f.text().then(function(t){
          var MAX = 150000;
          st.att.push({ kind:"text", name:name, size:f.size, data:t.length > MAX ? t.slice(0, MAX)+"\n\u2026 (gek\u00fcrzt, "+t.length+" Zeichen)" : t });
          renderAtt();
        });
      }
      attErr(name+T(": Dieses Format kann ich nicht lesen (Bilder, PDF und Textdateien gehen)."));
    };
    // Fotos verkleinern: lange Seite max. 1568 px (mehr nutzt Claude nicht), JPEG
    var addImage = function(f, name){
      var url = URL.createObjectURL(f), img = new Image();
      img.onload = function(){
        var w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, 1568 / Math.max(w, h));
        var keepOrig = k == 1 && f.size < 1.5e6 && /^image\/(jpeg|png|gif|webp)$/.test(f.type);
        var done = function(data, media){
          URL.revokeObjectURL(url);
          st.att.push({ kind:"image", name:name, size:Math.round(data.length*0.75), media:media, data:data, thumb:"data:"+media+";base64,"+data });
          renderAtt();
        };
        if(keepOrig) return f.arrayBuffer().then(function(buf){ done(b64(buf), f.type); });
        var c = document.createElement("canvas"); c.width = Math.round(w*k); c.height = Math.round(h*k);
        var g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
        done(c.toDataURL("image/jpeg", 0.85).split(",")[1], "image/jpeg");
      };
      img.onerror = function(){ URL.revokeObjectURL(url); attErr(name+T(": Bild l\u00e4sst sich nicht lesen.")); };
      img.src = url;
    };
    var attErr = function(m){ st.attMsg = m; renderAtt(); setTimeout(function(){ if(st.attMsg == m) { st.attMsg = ""; renderAtt(); } }, 5000); };
    var kb = function(n){ return n > 1e6 ? (n/1e6).toFixed(1)+" MB" : Math.max(1, Math.round(n/1024))+" KB"; };
    var renderAtt = function(){
      if(!st.ui) return;
      var box = st.ui.find(".tl-aiatt");
      box.html(st.att.map(function(a, i){
        return '<span class="tl-aichip">'+(a.kind == "image" ? '<img src="'+a.thumb+'" alt="">' : ic("m-file"))+
               '<span>'+esc(a.name)+' <small>'+kb(a.size)+'</small></span>'+
               '<button type="button" data-attx="'+i+T('" aria-label="Entfernen">')+ic("x")+'</button></span>';
      }).join("")+(st.attMsg ? '<span class="tl-aiatterr">'+esc(st.attMsg)+'</span>' : "")).prop("hidden", !st.att.length && !st.attMsg);
      st.ui.find("[data-send]").prop("disabled", st.busy || !!st.wait);
    };
    var addFiles = function(list){ [].slice.call(list || []).forEach(function(f){ try { addFile(f); } catch(e) { attErr(String(e)); } }); };

    var decide = function(id, ok){
      var w = st.wait;
      if(!w || w.b.id != id || w.running) return;
      var b = w.b, a = b.input || {};
      if(b.name == "fhem_define") a = $.extend({}, a, { command:buildDefine(a) });
      st.p0 = Date.now();
      if(ok) { w.running = true; st.busy = true; st.phase = T("F\u00fchrt aus \u2026"); render(); }
      if(!ok) { DBG.add("ai", { a:"abgelehnt", c:DBG.cut(a.command || a.css, 200) }); return w.done("Abgelehnt vom Benutzer."); }
      if(b.name == "fhem_file_write") {
        if(!FHEMOK()) return w.done("Abgebrochen: Zugriff auf /opt/fhem ist aus.");
        var nm = HPATH(a.name || "", true);
        if(nm === null) return w.done("Ungueltiger Pfad (nur relativer Dateipfad unter /opt/fhem, keine .. und keine versteckten Ordner).");
        DBG.add("ai", { a:"fhemdatei", n:nm, len:(a.content || "").length });
        return fhemWrite(nm, String(a.content || ""), function(r){
          var m = /^OK (\d+) (.*)$/.exec(r);
          w.done(m ? "Geschrieben: /opt/fhem/"+nm+" ("+m[1]+" Bytes). "+(m[2] == "neu" ? "Neue Datei." : "Vorherige Version gesichert (.tiles/backup-fhem).")
                   : "FEHLER: "+(r || "keine Antwort von FHEM"));
        });
      }
      if(b.name == "file_write") {
        if(!FILES()) return w.done("Abgebrochen: Dateizugriff ist aus.");
        if(!FNAME.test(a.name || "")) return w.done("Ungueltiger Dateiname (nur Name ohne Pfad, Textdatei).");
        DBG.add("ai", { a:"datei", n:a.name, len:(a.content || "").length });
        return Bak.write(a.name, String(a.content || ""), function(r){
          var m = /^OK (\d+) (.*)$/.exec(r);
          w.done(m ? "Geschrieben: "+a.name+" ("+m[1]+" Bytes). "+(m[2] == "neu" ? "Neue Datei." : "Vorherige Version gesichert ("+m[2].split(" ")[0]+").")
                   : "FEHLER: "+(r || "keine Antwort von FHEM"));
        });
      }
      if(b.name == "skin_css_try") {
        $('<style class="tl-aicss" data-id="'+esc(b.id)+'"></style>').text(a.css || "").appendTo("head");
        st.css[b.id] = 1; relayout(true);
        DBG.add("ai", { a:"css", c:DBG.cut(a.css, 200) });
        return w.done("CSS ist jetzt live aktiv (nur bis zum Neuladen). Der Benutzer sieht das Ergebnis.");
      }
      DBG.add("ai", { a:"befehl", c:DBG.cut(a.command, 200) });
      var L = rawLines(a.command), k = 0, log = [];
      var nxt = function(){
        if(k >= L.length) return w.done(L.length > 1 ? "Alle "+L.length+" Befehle ausgefuehrt, keine Fehler." : "Ausgefuehrt (keine Ausgabe = OK).");
        var c = L[k++];
        st.phase = T("F\u00fchrt aus")+(L.length > 1 ? " "+k+"/"+L.length : "")+": "+c.slice(0, 50)+" \u2026"; stat();
        fhemPost(c, function(r){
          r = r == null ? "FEHLER: keine Antwort von FHEM" : $.trim(r);
          if(r === "") return nxt();
          // wie der Raw-Editor: bei Ausgabe anhalten (meist eine Fehlermeldung)
          w.done((L.length > 1 ? "Befehl "+k+" von "+L.length+" lieferte eine Ausgabe - danach abgebrochen"+(k < L.length ? " ("+(L.length - k)+" nicht ausgefuehrt)" : "")+".\n"+
                  "Befehl: "+c+"\n" : "Ausgefuehrt. ")+"Ausgabe:\n"+clip(r, 4000));
        });
      };
      nxt();
    };

    // ------------------------------------------------ Fenster
    var settings = function(needKey){
      var box = st.ui.find(".tl-aiset");
      box.html(
        (needKey ? T('<p class="tl-note"><b>Einmalig:</b> Damit ich antworten kann, brauche ich einen API-Key aus der Claude Console. ')+
                   T('Er bleibt nur in diesem Browser auf diesem Ger\u00e4t - nicht in FHEM. Setz dort am besten ein Ausgabenlimit.</p>') : "")+
        T('<label>API-Key<input type="password" name="key" autocomplete="off" placeholder="sk-ant-\u2026" value="')+esc(lsg2("tl_ai_key", ""))+'"></label>'+
        T('<label>Modell<select name="model">')+MODELS.map(function(m){ return '<option value="'+m[0]+'"'+(lsg2("tl_ai_model", MODELS[0][0]) == m[0] ? " selected" : "")+'>'+T(m[1])+'</option>'; }).join("")+
          '</select></label>'+
        T('<label>Antwortlänge<select name="max">')+[[1024,T("Kurz (sparsam)")],[2048,T("Mittel")],[4096,T("Lang (Standard)")],[8192,T("Sehr lang")]]
          .map(function(o){ return '<option value="'+o[0]+'"'+(String(lsg2("tl_ai_max", 4096)) == String(o[0]) ? " selected" : "")+'>'+o[1]+'</option>'; }).join("")+
          T('</select> <small>(begrenzt die Tokens pro Antwort; zu knapp = Satz wird abgeschnitten)</small></label>')+
        '<label class="tl-chk"><input type="checkbox" name="files"'+(FILES() ? " checked" : "")+T('> Zugriff auf <code>www/pgm2</code> ')+
          T('<small>(Widgets und Dateien lesen; schreiben nur mit deinem OK, vorher automatische Sicherung)</small></label>')+
        '<label class="tl-chk"><input type="checkbox" name="fhem"'+(FHEMOK() ? " checked" : "")+T('> Zugriff auf <code>/opt/fhem</code> ')+
          T('<small>(Konfiguration und Module lesen; schreiben nur mit deinem OK, vorher automatische Sicherung)</small></label>')+
        T('<div class="tl-aicard-b"><button type="button" class="tl-btn tl-primary" data-setok>\u00dcbernehmen</button>')+
          T('<button type="button" class="tl-btn" data-setx>Schlie\u00dfen</button>')+
          (lsg2("tl_ai_key", "") ? T('<button type="button" class="tl-btn tl-danger" data-setdel>Key l\u00f6schen</button>') : "")+'</div>'
      ).show();
      box.find("[name=key]").trigger("focus");
    };
    var open = function(){
      if(!keepOn() && !st.busy && !st.wait) { st.msgs = []; st.err = ""; }
      var d = openDlg(
        '<form method="dialog" class="tl-form tl-chat" onsubmit="return false">'+
          '<header><div><h3>Claude</h3><div class="tl-sub">'+esc(T((MODELS.filter(function(m){ return m[0] == lsg2("tl_ai_model", MODELS[0][0]); })[0] || [0, lsg2("tl_ai_model", "")])[1]))+'</div></div>'+
            T('<button type="button" class="tl-x" data-big title="Gro\u00df / kompakt" aria-label="Fenster gro\u00df oder kompakt">')+ic(lsg2("tl_ai_big", "") ? "m-min" : "m-max")+'</button>'+
            T('<button type="button" class="tl-x" data-new title="Neuer Chat" aria-label="Neuer Chat">')+ic("m-newchat")+'</button>'+
            T('<button type="button" class="tl-x" data-set title="Einstellungen" aria-label="Einstellungen">')+ic("m-gear")+'</button>'+
            T('<button type="button" class="tl-x" data-close="cancel" aria-label="Schlie\u00dfen">')+ic("x")+'</button></header>'+
          '<div class="tl-aiset" hidden></div>'+
          '<div class="tl-ailog" aria-live="polite"></div>'+
          '<footer>'+
            '<div class="tl-aistat" hidden role="status"><span class="tl-aispin"></span><span class="tl-aistat-t"></span>'+
              T('<span class="tl-aistat-s"></span><span class="tl-sp"></span><button type="button" class="tl-btn tl-mini" data-stop>Stopp</button></div>')+
            '<div class="tl-aiatt" hidden></div>'+
            T('<div class="tl-aiin"><button type="button" class="tl-btn tl-aiplus" data-att title="Foto oder Datei anh\u00e4ngen" aria-label="Foto oder Datei anh\u00e4ngen">')+ic("m-clip")+'</button>'+
              '<input type="file" multiple hidden accept="image/*,application/pdf,.pdf,.txt,.log,.js,.css,.json,.cfg,.conf,.pm,.pl,.html,.htm,.svg,.md,.csv,.xml,.yaml,.yml,.ini,.sh,.py">'+
              T('<textarea rows="1" placeholder="Nachricht an Claude \u2026" aria-label="Nachricht"></textarea>')+
              T('<button type="button" class="tl-btn tl-primary" data-send aria-label="Senden">')+ic("m-send")+'</button></div>'+
            '<div class="tl-aifoot"><button type="button" class="tl-btn tl-mini" data-dbg>'+(DBG.on() ? '<span class="tl-recdot"></span>' : "")+T('Debug &amp; Sicherungen</button>')+
              T('<span class="tl-sp"></span><label class="tl-aikeep" title="An: Verlauf bleibt erhalten (auch nach Neustart des Browsers). Aus: jedes \u00d6ffnen startet einen neuen Chat.">')+
              '<input type="checkbox" data-keep'+(keepOn() ? " checked" : "")+T('> Chat merken</label></div>')+
          '</footer>'+
        '</form>',
        function(){ st.ui = null; }, { panel:true, side:"right" });
      $(d).addClass("tl-chatdlg").toggleClass("tl-chatbig", !!lsg2("tl_ai_big", ""));
      st.ui = $(d);
      var ta = st.ui.find("textarea");
      var grow = function(){ ta[0].style.height = "auto"; ta[0].style.height = Math.min(160, ta[0].scrollHeight)+"px"; };
      ta.on("input", grow).on("keydown", function(e){
        if(e.key == "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); var v = ta.val(); if((v.trim() || st.att.length) && !st.busy && !st.wait) { ta.val(""); grow(); send(v); } }
      });
      st.ui.on("click", "[data-send]", function(){ var v = ta.val(); if((v.trim() || st.att.length) && !st.busy && !st.wait) { ta.val(""); grow(); send(v); } ta.trigger("focus"); });
      st.ui.on("click", "[data-new]", function(){
        if(st.busy) return;
        st.msgs = []; st.wait = null; st.err = ""; keep(); render(); ta.trigger("focus");
      });
      st.ui.on("click", "[data-set]", function(){ var b = st.ui.find(".tl-aiset"); if(b.is(":visible")) b.hide(); else settings(false); });
      st.ui.on("click", "[data-setx]", function(){ st.ui.find(".tl-aiset").hide(); });
      st.ui.on("click", "[data-setdel]", function(){ lss2("tl_ai_key", null); st.ui.find(".tl-aiset").hide(); });
      st.ui.on("click", "[data-setok]", function(){
        var b = st.ui.find(".tl-aiset");
        lss2("tl_ai_key", $.trim(b.find("[name=key]").val()));
        lss2("tl_ai_model", b.find("[name=model]").val());
        lss2("tl_ai_max", b.find("[name=max]").val());
        lss2("tl_ai_files", b.find("[name=files]").prop("checked") ? "1" : null);
        lss2("tl_ai_fhem", b.find("[name=fhem]").prop("checked") ? "1" : null);
        $("dialog.tl-chatdlg").toggleClass("tl-aifiles", FILES());
        st.ui.find(".tl-sub").text(b.find("[name=model] option:selected").text());
        b.hide(); ta.trigger("focus");
      });
      st.ui.on("click", "[data-ok],[data-no]", function(){ decide($(this).closest(".tl-aicard").attr("data-id"), this.hasAttribute("data-ok")); });
      st.ui.on("click", "[data-undo]", function(){
        var id = $(this).closest(".tl-aicard").attr("data-id");
        $('style.tl-aicss').filter(function(){ return this.getAttribute("data-id") == id; }).remove();
        delete st.css[id]; relayout(true); render();
      });
      st.ui.on("click", "[data-dbg]", function(){ dbgPanel(); });
      st.ui.on("click", "[data-stop]", function(){ stop(); });
      st.ui.on("click", "[data-att]", function(){ st.ui.find("input[type=file]").val("").trigger("click"); });
      st.ui.on("change", "input[type=file]", function(){ addFiles(this.files); });
      st.ui.on("click", "[data-attx]", function(){ st.att.splice(+this.getAttribute("data-attx"), 1); renderAtt(); });
      ta.on("paste", function(e){                         // Screenshot mit Strg+V
        var fs = (e.originalEvent.clipboardData || {}).files;
        if(fs && fs.length) { e.preventDefault(); addFiles(fs); }
      });
      st.ui.on("dragover", function(e){ e.preventDefault(); st.ui.addClass("tl-aidrop"); })
           .on("dragleave drop", function(e){ if(e.type == "drop" || e.target === this) st.ui.removeClass("tl-aidrop"); })
           .on("drop", function(e){ e.preventDefault(); addFiles((e.originalEvent.dataTransfer || {}).files); });
      st.ui.on("click", "[data-copy]", function(){
        var bt = $(this), txt = bt.closest(".tl-aicodeb").prev("pre").text();
        var ok = function(){ bt.text(T("Kopiert")); setTimeout(function(){ bt.text(T("Kopieren")); }, 1500); };
        if(navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(ok, function(){});
        else { var ta = document.createElement("textarea"); ta.value = txt; document.body.appendChild(ta); ta.select(); try { document.execCommand("copy"); ok(); } catch(e) {} ta.remove(); }
      });
      st.ui.on("click", "[data-runcode]", function(){
        var bt = $(this), code = bt.closest(".tl-aicodeb").prev("pre").text(), L = rawLines(code);
        if(st.busy || st.wait) return;
        if(BLOCK.test(code)) { bt.replaceWith(T('<span class="tl-note">Gesperrter Befehl - nicht ausgef\u00fchrt.</span>')); return; }
        if(!bt.hasClass("tl-armed")) {
          bt.addClass("tl-armed tl-primary").html(T("Wirklich ")+L.length+" "+T(L.length > 1 ? "Befehle" : "Befehl")+T(" ausf\u00fchren?"));
          setTimeout(function(){ if(bt.hasClass("tl-armed")) bt.removeClass("tl-armed tl-primary").html(ic("m-code")+T(" Ausf\u00fchren (")+L.length+")"); }, 5000);
          return;
        }
        bt.prop("disabled", true).removeClass("tl-armed").html(T('<span class="tl-aispin"></span> L\u00e4uft \u2026'));
        DBG.add("ai", { a:"codeblock", c:DBG.cut(code, 200) });
        var k = 0, nxt = function(){
          if(k >= L.length) return fin("Alle "+L.length+" Befehle ausgefuehrt, keine Fehler.");
          var c = L[k++];
          fhemPost(c, function(r){
            r = r == null ? "FEHLER: keine Antwort von FHEM" : $.trim(r);
            if(r === "") return nxt();
            fin("Befehl "+k+" von "+L.length+" lieferte eine Ausgabe - danach abgebrochen.\nBefehl: "+c+"\nAusgabe:\n"+clip(r, 3000));
          });
        };
        var fin = function(res){
          bt.closest(".tl-aicodeb").html('<div class="tl-aicard-s '+(/^Alle/.test(res) ? "tl-ok" : "tl-no")+'">'+esc(resT(res))+'</div>');
          // Claude Bescheid geben und weitermachen lassen
          st.msgs.push({ role:"user", content:"[Ich habe deinen Befehlsblock ausgefuehrt]\n"+code+"\n\nErgebnis: "+res });
          keep(); step();
        };
        nxt();
      });
      st.ui.on("click", "[data-reload]", function(){ reloadFresh(); });
      st.ui.on("click", "[data-retry]", function(){ if(!st.busy && !st.wait) { st.err = ""; step(); } });
      st.ui.on("click", "[data-big]", function(){
        var big = !st.ui.hasClass("tl-chatbig");
        lss2("tl_ai_big", big ? "1" : null);
        st.ui.toggleClass("tl-chatbig", big);
        $(this).html(ic(big ? "m-min" : "m-max"));
        var box = st.ui.find(".tl-ailog")[0]; box.scrollTop = box.scrollHeight;
      });
      st.ui.on("change", "[data-keep]", function(){ lss2("tl_ai_keep", this.checked ? "1" : "0"); keep(); });
      render(); renderAtt();
      if(!lsg2("tl_ai_key", "")) settings(true); else ta.trigger("focus");
      return d;
    };
    // Werkzeugergebnisse nach dem Neuladen: offene Bestaetigungen gelten als abgebrochen (siehe send)
    return { open:open, send:send, state:st, run:run, tools:TOOLS };
  })();
  function chatPanel() { return AI.open(); }

  function aiButton() {
    if(!lsb("tl_ai", false) || $("#tl-ai").length) return;   // standardmaessig aus, an in den Einstellungen
    var b = $(T('<a id="tl-ai" href="#" role="button" title="Claude-Assistent" aria-label="Claude-Assistent">')+ic("m-chat")+'</a>')
      .on("click", function(e){ e.preventDefault(); chatPanel(); });
    var sc = $("#saveCheck");
    if(sc.length) b.insertAfter(sc); else b.appendTo("#tl-actions");
    b.toggleClass("tl-rec", DBG.on());
  }

  return { ver: (typeof FW_version == "object" && FW_version["tiles.js"] || "").replace(/^\$Id: tiles\.js | \$$/g, ""), edit: editTile, settings: editSettings, cfg: function(){ return cfg; }, relayout: function(soft){ relayout(!soft); } };
})(jQuery);
