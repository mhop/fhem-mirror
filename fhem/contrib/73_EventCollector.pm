##############################################################################
#
#  73_EventCollector.pm
#
#  $Id: 73_EventCollector.pm 0439 2026-12-05 00:00:00Z schwatter $
#
#  Collects numeric events of any devices and shows them in FHEMWEB as an
#  ECharts mini card (live sparkline) or full diagram.
#  Requires www/pgm2/fhem_eventcollector.js.
#
#     This file is part of fhem.
#
#     Fhem is free software: you can redistribute it and/or modify
#     it under the terms of the GNU General Public License as published by
#     the Free Software Foundation, either version 2 of the License, or
#     (at your option) any later version.
#
#     Fhem is distributed in the hope that it will be useful,
#     but WITHOUT ANY WARRANTY; without even the implied warranty of
#     MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
#     GNU General Public License for more details.
#
#     You should have received a copy of the GNU General Public License
#     along with fhem.  If not, see <http://www.gnu.org/licenses/>.
#
#  (c) 2026 by schwatter
#
##############################################################################
#
# Architektur:
#  displayMode card  : Mini-Card (Live-Sparkline). Daten im RAM,
#                      Sicherung als JSON-Bufferfile (keine Readings).
#  displayMode gauge : Rundinstrument je Serie (Umbruch bei Platzmangel), Speicherung wie card.
#  displayMode chart : Vollständiges Diagramm: Verlauf / Stunden / Tage /
#                      Monate / Jahre. Daten in Monats-Logfiles, Auswertungen
#                      in Monats-Statistikdateien.
#  Attribute: gemeinsame ohne Präfix, sonst card* / gauge* / chart* je Anzeigeart.
#  Live-Werte gehen als Event "tick_<key>: <ts>|<wert>" per Longpoll an
#  fhem_eventcollector.js, das Diagramm wird dort fortgeschrieben.
#
#  watchList:  <device>:<reading>[:<einheit>[:<aggregation>[:<Beschriftung_mit_Unterstrich>]]] ...
#     aggregation = mean (Standard, zeitgewichtet) | min | max | last
#                   | sum (Summe der Werte) | delta (Zählerstand -> Verbrauch)
#     Beispiel:  WZ_Thermo:temperature:°C  Strom:energy:kWh:delta  Tuer:state::last
##############################################################################
package main;

use strict;
use warnings;
no warnings 'redefine';      # reload lädt die Datei neu -> sonst eine Warnung je Funktion
use utf8;                        # Texte in diesem Modul sind echte Zeichen
use Encode qw(encode_utf8 decode_utf8);
use JSON;
use POSIX qw(strftime);
use Time::Local qw(timelocal timegm);

use vars qw($FW_ME %data);

my $EventCollector_Version = '4.39';
my $EventCollector_Echarts = 'https://cdn.jsdelivr.net/npm/echarts@5/dist/echarts.min.js';
my $EventCollector_Num     = qr/-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/;
# Logzeile (eigene und FileLog): "<Zeit> <Device> [<Reading>:] <Zahl|Wort>", ohne Reading = state
my $EventCollector_LineRe  = qr/^(\d{4})-(\d\d)-(\d\d)_(\d\d):(\d\d):(\d\d)\s+(\S+)\s+(?:([^:\s]+):\s*)?(?:($EventCollector_Num)|([A-Za-z]+)\s*$)/;
my %EventCollector_Bool    = (on => 1, off => 0, open => 1, closed => 0, true => 1, false => 0,
                              present => 1, absent => 0, yes => 1, no => 0);
my %EventCollector_Aggs    = map { $_ => 1 } qw(mean min max last sum delta);
my %EventCollector_Periods = map { $_ => 1 } qw(raw hour day month year);
my $EventCollector_TzMod;

# Bucket-Layout (Stunden- und Tages-Buckets):
#   [0] wsum  Summe Wert*Sekunden (zeitgewichtet, Wert gilt bis zum nächsten Event)
#   [1] wdur  Sekunden mit bekanntem Wert
#   [2] min   [3] max
#   [4] inc   Zählerzuwachs (delta, Reset: Wert < vorher = neuer Zyklus)
#   [5] sum   Summe der Event-Werte   [6] cnt  Anzahl Events
#   [7] last  letzter gültiger Wert   [8] Zeitstempel des letzten Werts (nur beim Mergen)

##############################################################################
# Initialisierung
##############################################################################
sub EventCollector_Initialize($) {
    my ($hash) = @_;

    $hash->{DefFn}        = "EventCollector_Define";
    $hash->{UndefFn}      = "EventCollector_Undef";
    $hash->{RenameFn}     = "EventCollector_Rename";
    $hash->{ShutdownFn}   = "EventCollector_Shutdown";
    $hash->{NotifyFn}     = "EventCollector_Notify";
    $hash->{AttrFn}       = "EventCollector_Attr";
    $hash->{SetFn}        = "EventCollector_Set";
    $hash->{GetFn}        = "EventCollector_Get";
    $hash->{FW_detailFn}  = "EventCollector_FW_detailFn";
    $hash->{FW_summaryFn} = "EventCollector_FW_summaryFn";
    $hash->{AttrList}     = EventCollector_AttrListFor('all');   # beim Start alles zulassen (fhem.cfg)

    EventCollector_RegisterScript();
    InternalTimer(gettimeofday() + 1, "EventCollector_ReloadAll", "EventCollector", 0);
    return;
}

# Attribute mit on/off und ihr Standardwert
my %EventCollector_OnOffAttrs = (ecDebug => 'off', cardShowExtremes => 'off', cardBackground => 'off', chartMinMaxBand => 'on',
                                 gaugeShowExtremes => 'off', gaugeBackground => 'off', gaugeTrend => 'on');

# nach Start / reload: Version, Attributliste, cardReadings/gaugeReadings und NOTIFYDEV aktualisieren
sub EventCollector_ReloadAll($) {
    foreach my $d (sort keys %defs) {
        next unless (($defs{$d}{TYPE} // '') eq 'EventCollector');
        $defs{$d}{VERSION} = $EventCollector_Version;
        EventCollector_ApplyCardReadings($defs{$d}, AttrVal($d, EventCollector_P($d) . "Readings", "")) if ($init_done && $defs{$d}{helper}{info});
        EventCollector_SetAttrList($defs{$d});
        EventCollector_UpdateNotifyDev($defs{$d}) if ($init_done && $defs{$d}{helper}{series});
    }
}

# on/off-Attribute: liefert 1/0
sub EventCollector_On($$) {
    my ($name, $attr) = @_;
    return lc(AttrVal($name, $attr, $EventCollector_OnOffAttrs{$attr})) eq 'on' ? 1 : 0;
}

##############################################################################
# Attributlisten: je nach displayMode (card|chart|gauge) nur die passenden Attribute anbieten
##############################################################################
sub EventCollector_AttrListFor($) {
    my ($mode) = @_;
    my $styles = "gradient,line,neon,dark,pastel,sunset,ocean,mono,glass";
    my $common = "disable:0,1 watchList:textField-long displayMode:card,chart,gauge logDir interval graphWidth graphHeight "
               . "seriesColors:textField-long positiveNegativeColors hideSeries seriesLabel:reading,device,full echartsUrl ecDebug:on,off ";
    my %by = (
        card  => "cardStyle:$styles,bars cardLayout:stacked,side cardBackground:on,off cardTitle cardReadings:textField-long "
               . "cardHours cardMaxPoints cardBufferSaveInterval cardShowExtremes:on,off ",
        gauge => "gaugeStyle:$styles gaugeScale:textField-long gaugeTrend:on,off gaugeBackground:on,off gaugeTitle "
               . "gaugeReadings:textField-long gaugeHours gaugeMaxPoints gaugeBufferSaveInterval gaugeShowExtremes:on,off ",
        chart => "chartStyle:$styles chartDefaultView:raw,hour,day,month,year chartHours "
               . "chartType:auto,line,bar,stacked chartLineMode:step,line,smooth chartGridLines:none,x,y,both "
               . "chartShowHeaderValues:top,left,right,off chartMinMaxBand:on,off chartRawKeepMonths chartRawArchive:gzip,delete fileLog ",
    );
    my $list = $common . ($by{$mode} // join("", @by{qw(card gauge chart)}));
    return $list . ($readingFnAttributes // "");
}

# Geräteeigene Liste setzen. Erst nach dem Start: FHEM lehnt unbekannte Attribute
# auch beim Einlesen der fhem.cfg ab, und dort stehen card*/chart* vor displayMode.
sub EventCollector_SetAttrList($;$) {
    my ($hash, $mode) = @_;
    my $name = $hash->{NAME};
    if (!$init_done) { delete $hash->{'.AttrList'}; return; }
    $mode //= EventCollector_Display($name);
    my $list = EventCollector_AttrListFor($mode);
    if (defined &setDevAttrList) { setDevAttrList($name, $list); }
    else                         { $hash->{'.AttrList'} = $list; }
}

sub EventCollector_JsFile() {
    return AttrVal('global', 'modpath', '.') . '/www/pgm2/fhem_eventcollector.js';
}

sub EventCollector_JsParam() {
    my $mtime = (stat(EventCollector_JsFile()))[9] // 0;
    return "$EventCollector_Version-$mtime";
}

sub EventCollector_RegisterScript() {
    $data{FWEXT}{'/EventCollector'}{SCRIPT} = 'fhem_eventcollector.js?v=' . EventCollector_JsParam();
}

sub EventCollector_Define($$) {
    my ($hash, $def) = @_;
    my @a = split(/\s+/, $def);
    return "wrong syntax: define <name> EventCollector [card|chart|gauge]"
        if (@a > 3 || (@a == 3 && $a[2] !~ /^(card|chart|gauge)$/));
    # card/chart/gauge beim Anlegen -> displayMode setzen; das Argument bleibt nicht im DEF stehen
    if (@a == 3) {
        $hash->{helper}{initMode} = $a[2];
        $hash->{DEF} = "";
    }

    $hash->{VERSION}   = $EventCollector_Version;
    $hash->{NOTIFYDEV} = $hash->{NAME};     # vorläufig: keine fremden Events, bis die watchList steht
    $hash->{helper}{buffer} ||= {};
    $hash->{helper}{last}   ||= {};
    $hash->{helper}{stats}    = {};

    readingsSingleUpdate($hash, "state", "defined", 0);

    RemoveInternalTimer($hash, "EventCollector_Timer");
    InternalTimer(gettimeofday() + 10, "EventCollector_Timer", $hash, 0);

    if ($init_done) {   # define zur Laufzeit / modify
        EventCollector_Startup($hash);
    } else {            # FHEM-Start / rereadcfg: Timer läuft erst, wenn die fhem.cfg komplett eingelesen ist
        RemoveInternalTimer($hash, "EventCollector_Startup");
        InternalTimer(gettimeofday(), "EventCollector_Startup", $hash, 0);
    }
    return undef;
}

# Nach dem Start (oder bei define zur Laufzeit): watchList, Puffer, Logfile, Attributliste
sub EventCollector_Startup($) {
    my ($hash) = @_;
    my $name = $hash->{NAME};
    RemoveInternalTimer($hash, "EventCollector_Startup");
    if (my $m = delete $hash->{helper}{initMode}) {      # define ... card|chart|gauge
        CommandAttr(undef, "$name displayMode $m") unless (defined $attr{$name}{displayMode});
    }
    EventCollector_ApplyWatchList($hash, AttrVal($name, "watchList", ""));
    EventCollector_ApplyCardReadings($hash, AttrVal($name, EventCollector_P($name) . "Readings", ""));
    EventCollector_LoadBuffer($hash);
    EventCollector_UpdateLogfileReading($hash);
    EventCollector_SetAttrList($hash);
    InternalTimer(gettimeofday() + 20, "EventCollector_PrebuildStep", $hash, 0);
}

sub EventCollector_Undef($$) {
    my ($hash, $arg) = @_;
    RemoveInternalTimer($hash);
    EventCollector_SaveBuffer($hash);
    my $others = grep { $_ ne $hash->{NAME} && ($defs{$_}{TYPE} // '') eq 'EventCollector' } keys %defs;
    delete $data{FWEXT}{'/EventCollector'} unless $others;
    return undef;
}

# delete löscht absichtlich keine Dateien (wie FileLog). Dateien nur über "set <name> deleteLog all".

# rename: eigene Dateien (Monatslogs, .gz, Statistik, Buffer) auf den neuen Namen umbenennen
sub EventCollector_Rename($$) {
    my ($new, $old) = @_;
    my $hash = $defs{$new} or return undef;
    my $dir  = EventCollector_GetLogDir($hash);
    my ($n, @err) = (0);
    foreach my $f (glob("$dir/$old-*")) {
        next unless ($f =~ /^\Q$dir\E\/\Q$old\E-(\d{4}-\d\d\.(?:log|log\.gz|stats\.json)|buffer\.json)$/);
        my $t = "$dir/$new-$1";
        if (-e $t)              { push @err, "$t existiert bereits"; next; }
        if (rename($f, $t))     { $n++; }
        else                    { push @err, "$f: $!"; }
    }
    $hash->{helper}{stats} = {};
    EventCollector_UpdateLogfileReading($hash);
    Log3 $new, 3, EventCollector_Out("EventCollector $new: umbenannt von $old, $n Datei(en) mitgenommen") if ($n);
    Log3 $new, 2, EventCollector_Out("EventCollector $new: nicht umbenannt: " . EventCollector_In(join("; ", @err))) if (@err);
    return undef;
}

sub EventCollector_Shutdown($) {
    my ($hash) = @_;
    EventCollector_SaveBuffer($hash);
    if (EventCollector_Ext($hash)) {
        my $cur = strftime("%Y-%m", localtime());
        my $c = $hash->{helper}{stats}{$cur};
        EventCollector_SaveLive($hash, $cur, $c) if ($c && !$c->{final} && $c->{foff});
    }
    return undef;
}

sub EventCollector_Timer($) {
    my ($hash) = @_;
    my $name = $hash->{NAME};
    RemoveInternalTimer($hash, "EventCollector_Timer");
    my $iv = AttrVal($name, EventCollector_P($name) . "BufferSaveInterval", 300);
    EventCollector_SaveBuffer($hash) if ($iv > 0 && EventCollector_Mode($name) eq 'fast');
    if (EventCollector_Mode($name) eq 'log' && AttrVal($name, "chartRawKeepMonths", 0) > 0 && !EventCollector_Ext($hash)) {
        my @lt = localtime();
        my $today = strftime("%Y-%m-%d", @lt);
        if ($lt[2] >= 3 && ($hash->{helper}{archiveDay} // '') ne $today) {
            $hash->{helper}{archiveDay} = $today;
            InternalTimer(gettimeofday() + 5, "EventCollector_ArchiveStep", $hash, 0);
        }
    }
    InternalTimer(gettimeofday() + ($iv > 0 ? $iv : 300), "EventCollector_Timer", $hash, 0);
}

##############################################################################
# Zeichenkodierung: FHEM arbeitet entweder mit UTF-8-Bytes (Standard, bytestream)
# oder mit Zeichen (attr global encoding unicode). Intern rechnet das Modul mit
# Zeichen: Eingaben von FHEM -> _In, Ausgaben an FHEM (return, Readings, Log) -> _Out.
##############################################################################
sub EventCollector_Unicode() {
    no warnings 'once';
    return $main::unicodeEncoding ? 1 : 0 if (defined $main::unicodeEncoding);
    return AttrVal("global", "encoding", "bytestream") eq "unicode" ? 1 : 0;
}

sub EventCollector_In($) {
    my ($s) = @_;
    return $s if (!defined $s || utf8::is_utf8($s) || EventCollector_Unicode());
    return decode_utf8($s);
}

sub EventCollector_Out($) {
    my ($s) = @_;
    return $s if (!defined $s || EventCollector_Unicode() || !utf8::is_utf8($s));
    return encode_utf8($s);
}

##############################################################################
# Hilfsfunktionen
##############################################################################
# Anzeigeart: card (Standard) | chart | gauge
sub EventCollector_Display($) {
    my $d = AttrVal($_[0], "displayMode", "card");
    return $d =~ /^(chart|gauge)$/ ? $d : "card";
}

# Speicherart: chart = log (Monatsdateien), card/gauge = fast (RAM + Bufferdatei)
sub EventCollector_Mode($) {
    return EventCollector_Display($_[0]) eq "chart" ? "log" : "fast";
}

# Attribut-Präfix der RAM-Anzeigen: gauge oder card
sub EventCollector_P($) {
    return EventCollector_Display($_[0]) eq "gauge" ? "gauge" : "card";
}

sub EventCollector_Key($$) {
    my ($dev, $rd) = @_;
    (my $s = $dev) =~ s/[^a-zA-Z0-9._]/_/g;
    return "${s}_${rd}";
}

sub EventCollector_R($) {
    my ($v) = @_;
    return undef unless defined $v;
    my $r = 0 + sprintf("%.3f", $v);
    return $r == 0 ? 0 : $r;
}

sub EventCollector_GetLogDir($) {
    my ($hash) = @_;
    my $dir = AttrVal($hash->{NAME}, "logDir", AttrVal("global", "logdir", "./log"));
    $dir =~ s/%.*$//;      # global logdir kann Platzhalter enthalten
    $dir =~ s/\/+$//;
    $dir = "./log" if ($dir eq "");
    return $dir;
}

sub EventCollector_GetLogFile($$) {
    my ($hash, $ym) = @_;
    $ym //= strftime("%Y-%m", localtime());
    return EventCollector_GetLogDir($hash) . "/$hash->{NAME}-$ym.log";
}

sub EventCollector_BufferFile($) {
    my ($hash) = @_;
    return EventCollector_GetLogDir($hash) . "/$hash->{NAME}-buffer.json";
}

sub EventCollector_UpdateLogfileReading($) {
    my ($hash) = @_;
    my $name = $hash->{NAME};
    my $ym = strftime("%Y-%m", localtime());
    $hash->{helper}{logYm} = $ym;
    my $ext  = EventCollector_Ext($hash);
    my $file = $ext ? ($defs{$ext}{currentlogfile} // $defs{$ext}{logfile} // $ext)
             : EventCollector_Mode($name) eq 'log' ? EventCollector_GetLogFile($hash, $ym)
             : EventCollector_BufferFile($hash);
    readingsSingleUpdate($hash, "logfile", $file, 1) if (ReadingsVal($name, "logfile", "") ne $file);
    return $file;
}

sub EventCollector_ShiftMonth($$) {
    my ($ym, $delta) = @_;
    my ($y, $m) = split('-', $ym);
    $m = int($m) + $delta;
    $y = int($y);
    while ($m > 12) { $m -= 12; $y++; }
    while ($m < 1)  { $m += 12; $y--; }
    return sprintf("%04d-%02d", $y, $m);
}

sub EventCollector_MonthStart($) {
    my ($y, $m) = split('-', $_[0]);
    return timelocal(0, 0, 0, 1, $m - 1, $y);
}

sub EventCollector_HourStart($) {
    my ($t) = @_;
    if (!defined $EventCollector_TzMod) {
        my $n = int(time());
        $EventCollector_TzMod = (timegm(localtime($n)) - $n) % 3600;
    }
    return $t - (($t + $EventCollector_TzMod) % 3600);
}

sub EventCollector_SlotStart($$) {
    my ($period, $ts) = @_;
    return EventCollector_HourStart($ts) if ($period eq 'hour' || $period eq 'raw');
    my @lt = localtime($ts);
    return timelocal(0, 0, 0, $lt[3], $lt[4], $lt[5] + 1900) if ($period eq 'day');
    return timelocal(0, 0, 0, 1, $lt[4], $lt[5] + 1900)      if ($period eq 'month');
    return timelocal(0, 0, 0, 1, 0, $lt[5] + 1900);
}

sub EventCollector_NextSlot($$) {
    my ($period, $ts) = @_;
    return $ts + 3600 if ($period eq 'hour');
    my @lt = localtime($ts);
    if ($period eq 'day') {
        my @n = localtime($ts + 86400 + 7200);     # DST-sicher
        return timelocal(0, 0, 0, $n[3], $n[4], $n[5] + 1900);
    }
    if ($period eq 'month') {
        my ($y, $m) = ($lt[5] + 1900, $lt[4] + 1);
        $m++; if ($m > 12) { $m = 1; $y++; }
        return timelocal(0, 0, 0, 1, $m - 1, $y);
    }
    return timelocal(0, 0, 0, 1, 0, $lt[5] + 1901);
}

sub EventCollector_ApplyWatchList($$) {
    my ($hash, $val) = @_;
    my (%map, %series, %devs);
    my $idx = 0;
    foreach my $entry (split(/\s+/, $val // "")) {
        next if ($entry eq "");
        my ($dev, $rd, $unit, $agg, $label) = split(/:/, $entry, 5);
        next unless (defined $rd && $dev ne "" && $rd ne "");
        $agg = (defined $agg && $EventCollector_Aggs{$agg}) ? $agg : "mean";
        $label = defined $label ? $label =~ s/_/ /gr : "";
        my $k = EventCollector_Key($dev, $rd);
        next if ($series{$k});
        $map{"$dev:$rd"} = $k;
        $series{$k} = { key => $k, dev => $dev, reading => $rd, unit => $unit // "", agg => $agg, label => $label, idx => $idx++ };
        $devs{$dev} = 1;
    }
    $hash->{helper}{watch}  = \%map;
    $hash->{helper}{series} = \%series;
    delete $hash->{helper}{preRe};
    delete $hash->{helper}{prebuilt};
    $hash->{helper}{stats}  = {};

    foreach my $k (keys %{$hash->{helper}{buffer} || {}}) {
        delete $hash->{helper}{buffer}{$k} unless ($series{$k});
    }

    EventCollector_UpdateNotifyDev($hash);

    my $n = scalar keys %series;
    readingsSingleUpdate($hash, "state", $n ? "$n Serie(n)" : "keine Serien", 1);
}

# cardReadings / gaugeReadings: <dev>:<reading>[:<einheit>[:<Beschriftung_mit_Unterstrich>]] ...
sub EventCollector_ApplyCardReadings($$) {
    my ($hash, $val) = @_;
    my (@list, %map);
    foreach my $entry (split(/\s+/, $val // "")) {
        next if ($entry eq "");
        my ($dev, $rd, $unit, $label) = split(/:/, $entry, 4);
        next unless (defined $rd && $dev ne "" && $rd ne "");
        $label = (defined $label && $label ne "") ? $label =~ s/_/ /gr : "";   # leer: Name nach seriesLabel (im Browser)
        push @{$map{"$dev:$rd"}}, scalar(@list);
        push @list, { dev => $dev, reading => $rd, unit => $unit // "", label => $label };
    }
    $hash->{helper}{info}    = \@list;
    $hash->{helper}{infoMap} = \%map;
    EventCollector_UpdateNotifyDev($hash);
}

sub EventCollector_UpdateNotifyDev($) {
    my ($hash) = @_;
    my %devs;
    $devs{$_->{dev}} = 1 foreach (values %{$hash->{helper}{series} || {}});
    $devs{$_->{dev}} = 1 foreach (@{$hash->{helper}{info} || []});
    my $nd = join(",", sort keys %devs) || $hash->{NAME};   # leer hieße: alle Events -> eigener Name
    if (defined &setNotifyDev) {
        setNotifyDev($hash, $nd);
    } else {
        $hash->{NOTIFYDEV} = $nd;
        %main::ntfyHash = ();
    }
}

sub EventCollector_SeriesList($) {
    my ($hash) = @_;
    my $s = $hash->{helper}{series} || {};
    return map { $s->{$_} } sort { $s->{$a}{idx} <=> $s->{$b}{idx} } keys %$s;
}

##############################################################################
# fast-Modus: RAM-Puffer + JSON-Bufferfile
##############################################################################
sub EventCollector_SaveBuffer($) {
    my ($hash) = @_;
    my $name = $hash->{NAME};
    return unless ($hash->{helper}{bufferDirty});
    my $file = EventCollector_BufferFile($hash);
    my $json = eval { JSON->new->canonical->encode({ version => 1, saved => time(), data => $hash->{helper}{buffer} || {} }) };
    if (!defined $json) { Log3 $name, 2, "EventCollector $name: Buffer nicht serialisierbar: $@"; return; }
    my $tmp = "$file.tmp";
    if (open(my $fh, ">", $tmp)) {
        print $fh $json;
        close($fh);
        if (rename($tmp, $file)) { $hash->{helper}{bufferDirty} = 0; }
        else { Log3 $name, 2, "EventCollector $name: rename $tmp -> $file fehlgeschlagen: $!"; }
    } else {
        Log3 $name, 2, "EventCollector $name: kann $tmp nicht schreiben: $!";
    }
}

sub EventCollector_LoadBuffer($) {
    my ($hash) = @_;
    return if ($hash->{helper}{bufferLoaded});
    $hash->{helper}{bufferLoaded} = 1;
    my $name = $hash->{NAME};
    my $file = EventCollector_BufferFile($hash);
    return unless (-e $file);
    open(my $fh, "<", $file) or return;
    my $content = do { local $/; <$fh> };
    close($fh);
    my $d = eval { JSON->new->decode($content) };
    return unless (ref($d) eq 'HASH' && ref($d->{data}) eq 'HASH');

    my $series = $hash->{helper}{series} || {};
    my $max    = AttrVal($name, EventCollector_P($name) . "MaxPoints", 60);
    foreach my $k (keys %{$d->{data}}) {
        next unless ($series->{$k} && ref($d->{data}{$k}) eq 'ARRAY');
        my @arr = grep { ref($_) eq 'ARRAY' && @$_ == 2 } @{$d->{data}{$k}};
        push @arr, @{$hash->{helper}{buffer}{$k} || []};
        splice(@arr, 0, @arr - $max) if (@arr > $max);
        $hash->{helper}{buffer}{$k} = \@arr;
        $hash->{helper}{last}{$k} = $arr[-1] if (@arr);
    }
}

##############################################################################
# Notify
##############################################################################
sub EventCollector_Notify($$) {
    my ($hash, $dev) = @_;
    my $name    = $hash->{NAME};
    my $devName = $dev->{NAME};
    return undef if ($devName eq $name);

    my $events = deviceEvents($dev, 1);
    return undef unless ($events && @$events);

    return undef if (IsDisabled($name));
    my $watch   = $hash->{helper}{watch}   || {};
    my $infoMap = $hash->{helper}{infoMap} || {};
    return undef unless (%$watch || %$infoMap);
    EventCollector_LoadBuffer($hash) if ($init_done && !$hash->{helper}{bufferLoaded});

    my $mode     = EventCollector_Mode($name);
    my $interval = AttrVal($name, "interval", 0);
    my $maxLen   = AttrVal($name, EventCollector_P($name) . "MaxPoints", 60);
    my ($sec, $usec) = gettimeofday();
    my $tsMs  = $mode eq 'log' ? $sec * 1000 : int($sec * 1000 + $usec / 1000);
    my $stamp = strftime("%Y-%m-%d_%H:%M:%S", localtime($sec));

    my (@lines, @ticks);
    foreach my $ev (@$events) {
        next unless (defined $ev && $ev =~ /^([A-Za-z\d_\.\-\/]+):\s*(\S+)/);
        my ($rd, $raw) = ($1, $2);
        if (my $idx = $infoMap->{"$devName:$rd"}) {
            my ($full) = $ev =~ /^[^:]+:\s*(.*)$/;
            push @ticks, "info_$_: $full" foreach (@$idx);
        }
        my $k = $watch->{"$devName:$rd"} or next;

        my $val;
        if    ($raw =~ /^($EventCollector_Num)$/)          { $val = 0 + $1; }
        elsif ($ev  =~ /^[^:]+:\s*($EventCollector_Num)\s/) { $val = 0 + $1; }   # "21.5 °C"
        elsif (exists $EventCollector_Bool{lc $raw})        { $val = $EventCollector_Bool{lc $raw}; }
        else  { next; }

        if ($interval > 0) {
            my $lastT = $hash->{helper}{lastRec}{$k} // 0;
            next if (($sec - $lastT) < $interval);
            $hash->{helper}{lastRec}{$k} = $sec;
        }

        if ($mode eq 'log') {
            push @lines, "$stamp $devName $rd: $val\n";
        } else {
            my $buf = $hash->{helper}{buffer}{$k} ||= [];
            push @$buf, [$tsMs, $val];
            splice(@$buf, 0, @$buf - $maxLen) if (@$buf > $maxLen);
            $hash->{helper}{bufferDirty} = 1;
        }
        $hash->{helper}{last}{$k} = [$tsMs, $val];
        push @ticks, "tick_$k: $tsMs|$val";
    }

    if (@lines && !EventCollector_Ext($hash)) {      # mit fileLog schreibt das FileLog, nicht wir
        my $ym = substr($stamp, 0, 7);
        EventCollector_UpdateLogfileReading($hash) if (($hash->{helper}{logYm} // "") ne $ym);
        my $file = EventCollector_GetLogFile($hash, $ym);
        if (open(my $fh, ">>", $file)) {
            print $fh @lines;
            close($fh);
        } else {
            Log3 $name, 2, "EventCollector $name: kann $file nicht schreiben: $!";
        }
    }
    DoTrigger($name, $_, 1) foreach (@ticks);
    return undef;
}

##############################################################################
# log-Modus: Statistik-Cache (inkrementell, pro Monat)
##############################################################################
sub EventCollector_Spread($$$$) {
    my ($hb, $t0, $t1, $v) = @_;
    my $t = $t0;
    while ($t < $t1) {
        my $hs  = EventCollector_HourStart($t);
        my $he  = $hs + 3600;
        my $seg = ($t1 < $he ? $t1 : $he) - $t;
        my $b   = $hb->{$hs} ||= [0, 0, $v, $v, 0, 0, 0, $v];
        $b->[0] += $v * $seg;
        $b->[1] += $seg;
        $b->[2] = $v if ($v < $b->[2]);
        $b->[3] = $v if ($v > $b->[3]);
        $t = $he;
    }
}

sub EventCollector_AddPoint($$$$) {
    my ($c, $k, $ts, $v) = @_;
    my $hb  = $c->{h}{$k} ||= {};
    my $p   = $c->{prev}{$k};
    my $inc = 0;
    if ($p) {
        EventCollector_Spread($hb, $p->[0], $ts, $p->[1]);
        $inc = ($v >= $p->[1]) ? $v - $p->[1] : $v;
    }
    my $hs = EventCollector_HourStart($ts);
    my $b  = $hb->{$hs} ||= [0, 0, $v, $v, 0, 0, 0, $v];
    $b->[2] = $v if ($v < $b->[2]);
    $b->[3] = $v if ($v > $b->[3]);
    $b->[4] += $inc;
    $b->[5] += $v;
    $b->[6]++;
    $b->[7] = $v;
    $c->{prev}{$k} = [$ts, $v];
}

sub EventCollector_MergeBucket($$$$) {
    my ($slots, $st, $b, $srcTs) = @_;
    my $a = $slots->{$st};
    if (!$a) { $slots->{$st} = [ @{$b}[0 .. 7], $srcTs ]; return; }
    $a->[0] += $b->[0];
    $a->[1] += $b->[1];
    $a->[2] = $b->[2] if ($b->[2] < $a->[2]);
    $a->[3] = $b->[3] if ($b->[3] > $a->[3]);
    $a->[4] += $b->[4];
    $a->[5] += $b->[5];
    $a->[6] += $b->[6];
    if ($srcTs >= $a->[8]) { $a->[7] = $b->[7]; $a->[8] = $srcTs; }
}

# Statistik-Cache: eine Datei für alle abgeschlossenen Monate, eine kleine für den laufenden FileLog-Monat
sub EventCollector_StatsFile($) {
    my ($hash) = @_;
    return EventCollector_GetLogDir($hash) . "/$hash->{NAME}.stats.json";
}

sub EventCollector_LiveFile($) {
    my ($hash) = @_;
    return EventCollector_GetLogDir($hash) . "/$hash->{NAME}.live.json";
}

sub EventCollector_StatsAll($) {
    my ($hash) = @_;
    return $hash->{helper}{statsAll} if ($hash->{helper}{statsAll});
    my $all = { version => 2, months => {} };
    my $file = EventCollector_StatsFile($hash);
    if (-e $file && open(my $fh, "<", $file)) {
        my $content = do { local $/; <$fh> };
        close($fh);
        my $d = eval { JSON->new->decode($content) };
        $all = $d if (ref($d) eq 'HASH' && ref($d->{months}) eq 'HASH');
    }
    return $hash->{helper}{statsAll} = $all;
}

sub EventCollector_FlushStats($) {
    my ($hash) = @_;
    my $name = $hash->{NAME};
    my $file = EventCollector_StatsFile($hash);
    my $json = eval { JSON->new->canonical->encode(EventCollector_StatsAll($hash)) };
    if (!defined $json) { Log3 $name, 2, "EventCollector $name: Statistik nicht serialisierbar: $@"; return 0; }
    if (open(my $fh, ">", "$file.tmp")) {
        print $fh $json;
        close($fh);
        return rename("$file.tmp", $file) ? 1 : 0;
    }
    Log3 $name, 2, "EventCollector $name: kann $file nicht schreiben: $!";
    return 0;
}

sub EventCollector_HasStats($$) {
    my ($hash, $ym) = @_;
    return exists EventCollector_StatsAll($hash)->{months}{$ym} ? 1 : 0;
}

sub EventCollector_DeleteStats($$) {
    my ($hash, $ym) = @_;
    return 0 unless (EventCollector_HasStats($hash, $ym));
    delete EventCollector_StatsAll($hash)->{months}{$ym};
    EventCollector_FlushStats($hash);
    return 1;
}

sub EventCollector_DeleteAllStats($) {
    my ($hash) = @_;
    delete $hash->{helper}{statsAll};
    my $n = 0;
    $n += unlink(EventCollector_StatsFile($hash), EventCollector_LiveFile($hash));
    return $n;
}

# Rohdaten eines Monats: .log, sonst gepacktes .log.gz, sonst undef
sub EventCollector_RawSource($$) {
    my ($hash, $ym) = @_;
    my $f = EventCollector_GetLogFile($hash, $ym);
    return $f if (-e $f);
    return "$f.gz" if (-e "$f.gz");
    return undef;
}

# Logzeile zerlegen: (Y, M, D, h, mi, s, device, reading, wert) oder leere Liste
sub EventCollector_ParseLine($) {
    return unless ($_[0] =~ $EventCollector_LineRe);
    my ($Y, $M, $D, $h, $mi, $s, $dv, $rd, $num, $word) = ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10);
    my $v = defined $num ? 0 + $num : $EventCollector_Bool{lc($word // '')};
    return unless (defined $v);
    return ($Y, $M, $D, $h, $mi, $s, $dv, $rd // 'state', $v);
}

# FileLog-Device, aus dessen Dateien gelesen wird (nur Anzeigeart chart), sonst ""
sub EventCollector_Ext($) {
    my ($hash) = @_;
    my $name = $hash->{NAME};
    return "" unless (EventCollector_Display($name) eq 'chart');
    my $fl = AttrVal($name, "fileLog", "");
    return ($fl ne "" && $defs{$fl} && ($defs{$fl}{TYPE} // '') eq 'FileLog') ? $fl : "";
}

# Dateien des FileLogs für einen Monat (Muster monatlich, täglich oder jährlich), zeitlich sortiert
sub EventCollector_ExtFiles($$;$) {
    my ($hash, $ym, $flDev) = @_;
    my $fl  = ($flDev // EventCollector_Ext($hash)) or return ();
    my $pat = $defs{$fl}{logfile} // "";
    (my $ld = AttrVal("global", "logdir", "./log")) =~ s/%.*$//;
    $pat =~ s/%L/$ld/g;
    my ($y, $m) = split('-', $ym);
    my $days = (localtime(EventCollector_MonthStart(EventCollector_ShiftMonth($ym, 1)) - 7200))[3];
    my (@out, %seen);
    foreach my $d (1 .. $days) {
        my $f = strftime($pat, localtime(timelocal(0, 0, 12, $d, $m - 1, $y)));
        next if ($seen{$f}++);
        push @out, $f if (-e $f);
        push @out, "$f.gz" if (!-e $f && -e "$f.gz");
    }
    return @out;
}

# Rohdaten-Dateien eines Monats: eigene (.log oder .log.gz) oder die des FileLogs
sub EventCollector_RawFiles($$) {
    my ($hash, $ym) = @_;
    return EventCollector_ExtFiles($hash, $ym) if (EventCollector_Ext($hash));
    my $f = EventCollector_RawSource($hash, $ym);
    return defined $f ? ($f) : ();
}

# Vorfilter: trifft nur Zeilen der überwachten Serien (spart die teure Zerlegung der übrigen Zeilen).
# Serie "state": Zeile ohne "<Reading>:" hinter dem Device.
sub EventCollector_PreRe($) {
    my ($hash) = @_;
    return $hash->{helper}{preRe} //= do {
        my @alt;
        foreach my $s (values %{$hash->{helper}{series} || {}}) {
            my $d = quotemeta($s->{dev});
            push @alt, $s->{reading} eq 'state' ? "$d\[ \\t]" : $d . '[ \t]+' . quotemeta($s->{reading}) . ':';
        }
        my %u; @alt = grep { !$u{$_}++ } @alt;
        my $a = @alt ? join('|', @alt) : '(?!)';
        { line => qr/^\S+[ \t]+(?:$a)/, alt => $a, ym => {} };
    };
}

# Anfang eines Monats in einer großen, zeitlich sortierten Datei per Halbierung suchen (Byte-Position eines Zeilenanfangs)
sub EventCollector_SeekMonth($$$) {
    my ($fh, $size, $ym) = @_;
    my ($lo, $hi) = (0, $size);
    while ($hi - $lo > 8192) {
        my $mid = int(($lo + $hi) / 2);
        seek($fh, $mid, 0);
        my $skip = <$fh>;                       # angefangene Zeile verwerfen
        my $at   = tell($fh);
        my $line = <$fh>;
        if (!defined $line) { $hi = $mid; next; }
        my $lm = substr($line, 0, length($ym));
        if ($lm !~ /^\d{4}-\d\d/) { $hi = $mid; next; }
        if ($lm lt $ym) { $lo = $at; } else { $hi = $mid; }
    }
    return $lo;
}

# Zeilen eines Zeitbereichs ($k0..$k1 als "YYYY-MM-DD_HH:MM:SS") aus einer (nicht gepackten) FileLog-Datei lesen.
sub EventCollector_ReadRange($$$$$) {
    my ($hash, $f, $k0, $k1, $cb) = @_;
    my $pre = EventCollector_PreRe($hash);
    open(my $fh, "<:raw", $f) or return 0;
    my $size = -s $f // 0;
    my $pos  = $size > 262144 ? EventCollector_SeekMonth($fh, $size, $k0) : 0;
    seek($fh, $pos, 0);
    my $re = $pre->{lit} //= qr/(?:$pre->{alt})/;
    my $carry = '';
    while (1) {
        my $n = read($fh, my $buf, 1048576);
        last unless $n;
        $buf = $carry . $buf;
        my $cut = rindex($buf, "\n");
        if ($cut < 0) { $carry = $buf; next; }
        $carry = substr($buf, $cut + 1);
        my $body = substr($buf, 0, $cut + 1);
        undef $buf;
        my $fk = substr($body, 0, 19);
        last if ($fk =~ /^\d{4}-/ && $fk gt $k1);
        my $lastnl = rindex($body, "\n", length($body) - 2);
        my $lk = substr($body, $lastnl + 1, 19);
        next if ($lk =~ /^\d{4}-/ && $lk lt $k0);
        while ($body =~ /$re/g) {
            my $e  = pos($body);
            my $st = rindex($body, "\n", $e - 1) + 1;
            my $en = index($body, "\n", $e);
            pos($body) = $en + 1;
            my $key = substr($body, $st, 19);
            next if ($key lt $k0 || $key gt $k1);
            my @p = EventCollector_ParseLine(substr($body, $st, $en - $st));
            $cb->(@p) if (@p);
        }
        last if ($lk =~ /^\d{4}-/ && $lk gt $k1);
    }
    close($fh);
    return 1;
}

# Zeilen eines Monats aus einer FileLog-Datei lesen. Merkt sich, wo jeder Monat in der Datei beginnt
# (Jahresdateien müssen nicht jedes Mal von vorn gelesen werden). $from: Byte-Position zum Weiterlesen.
# Ruft $cb mit der zerlegten Zeile auf, liefert die Position hinter der letzten vollständigen Zeile des Monats.
sub EventCollector_ReadMonth($$$$;$) {
    my ($hash, $f, $ym, $cb, $from) = @_;
    my $pre = EventCollector_PreRe($hash);
    my $fh = EventCollector_OpenLog($f) or return 0;
    my $idx = $hash->{helper}{extIdx}{$f} ||= { size => 0, m => {} };
    my $pos = 0;

    if ($f =~ /\.gz$/) {                                  # gz: zeilenweise, einmal komplett
        while (defined(my $line = <$fh>)) {
            last if (substr($line, -1) ne "\n");
            my $lm = substr($line, 0, 7);
            if ($lm =~ /^\d{4}-\d\d$/) {
                last if ($lm gt $ym);
                if ($lm eq $ym && $line =~ $pre->{line}) { my @p = EventCollector_ParseLine($line); $cb->(@p) if (@p); }
            }
            $pos += length($line);
        }
        close($fh);
        return $pos;
    }

    my $partial = 0;       # Start mitten in der Datei: Monatsanfang des ersten Blocks ist dann nicht sicher
    my $size = -s $f // 0;
    if ($size < $idx->{size}) { $idx->{m} = {}; $from = undef; }      # Datei kleiner geworden: neu aufbauen
    $idx->{size} = $size;
    $pos = $from // $idx->{m}{$ym};
    if (!defined $pos) {
        # Monatsanfang unbekannt: bei großen Dateien per Halbierung finden statt von vorn zu lesen
        $pos = $size > 262144 ? EventCollector_SeekMonth($fh, $size, $ym) : 0;
        $partial = $pos > 0;
    }
    seek($fh, $pos, 0);

    # Blockweise lesen; je Block ein einziger Regex-Durchlauf über alle passenden Zeilen
    my $mre = ($pre->{ym}{$ym} //= qr/(?:$pre->{alt})/);
    my $carry = '';
    my $first = 1;
    while (1) {
        my $n = read($fh, my $buf, 4194304);
        last unless $n;
        $buf = $carry . $buf;
        my $cut = rindex($buf, "\n");
        if ($cut < 0) { $carry = $buf; next; }
        $carry = substr($buf, $cut + 1);
        my $body = substr($buf, 0, $cut + 1);
        undef $buf;
        my $fm = substr($body, 0, 7);
        my $lastnl = rindex($body, "\n", length($body) - 2);
        my $lm = substr($body, $lastnl + 1, 7);
        $fm = '' unless ($fm =~ /^\d{4}-\d\d$/);
        $lm = $fm unless ($lm =~ /^\d{4}-\d\d$/);
        my $stop = 0;
        if ($fm ne '') {
            if ($fm gt $ym) { last; }
            $idx->{m}{$fm} //= $pos unless ($partial && $first && $fm le $ym);
            if ($lm gt $fm) {                              # Monatsgrenzen in diesem Block
                my $m = $fm;
                for (1 .. 36) {
                    $m = EventCollector_ShiftMonth($m, 1);
                    last if ($m gt $lm);
                    my $i = index($body, "\n$m-");
                    next if ($i < 0);
                    $idx->{m}{$m} //= $pos + $i + 1;
                    if ($m gt $ym && !$stop) { $body = substr($body, 0, $i + 1); $stop = 1; }
                }
            }
        }
        $first = 0;
        # Treffer der Serien-Muster direkt suchen (C-Geschwindigkeit), dann nur die Trefferzeile auswerten
        while ($body =~ /$mre/g) {
            my $e  = pos($body);
            my $st = rindex($body, "\n", $e - 1) + 1;
            my $en = index($body, "\n", $e);
            pos($body) = $en + 1;
            next if (substr($body, $st, 7) ne $ym);
            my @p = EventCollector_ParseLine(substr($body, $st, $en - $st));
            $cb->(@p) if (@p);
        }
        $pos += length($body);
        last if ($stop);
    }
    close($fh);
    return $pos;
}

sub EventCollector_OpenLog($) {
    my ($f) = @_;
    if ($f =~ /\.gz$/) {
        require IO::Uncompress::Gunzip;
        return IO::Uncompress::Gunzip->new($f);
    }
    open(my $fh, "<:raw", $f) or return undef;
    return $fh;
}

sub EventCollector_WriteStats($$$) {
    my ($hash, $ym, $c) = @_;
    EventCollector_StatsAll($hash)->{months}{$ym} = {
        keys => [ sort keys %{$hash->{helper}{series} || {}} ],
        prev => $c->{prev} || {}, d => $c->{d} || {} };
    EventCollector_FlushStats($hash);
}

# FileLog: Zwischenstand des laufenden Monats sichern (Stundenwerte + Leseposition je Datei), damit ein Neustart nicht neu einlesen muss
sub EventCollector_SaveLive($$$) {
    my ($hash, $ym, $c) = @_;
    my $name = $hash->{NAME};
    my $file = EventCollector_LiveFile($hash);
    my $json = eval { JSON->new->canonical->encode({
        version => 1, ym => $ym, keys => [ sort keys %{$hash->{helper}{series} || {}} ],
        h => $c->{h} || {}, prev => $c->{prev} || {}, foff => $c->{foff} || {} }) };
    return unless defined $json;
    if (open(my $fh, ">", "$file.tmp")) {
        print $fh $json;
        close($fh);
        rename("$file.tmp", $file);
        $hash->{helper}{liveSaved}{$ym} = time();
    }
}

sub EventCollector_LoadLive($$@) {
    my ($hash, $ym, @rf) = @_;
    my $file = EventCollector_LiveFile($hash);
    return undef unless (-e $file);
    open(my $fh, "<", $file) or return undef;
    my $content = do { local $/; <$fh> };
    close($fh);
    my $d = eval { JSON->new->decode($content) };
    return undef unless (ref($d) eq 'HASH' && ($d->{ym} // '') eq $ym && ref($d->{h}) eq 'HASH' && ref($d->{foff}) eq 'HASH');
    my $want = join(',', sort keys %{$hash->{helper}{series} || {}});
    return undef unless (join(',', @{$d->{keys} || []}) eq $want);
    my %have = map { $_ => 1 } @rf;
    foreach my $f (keys %{$d->{foff}}) {                      # Dateien müssen noch da sein und dürfen nicht kleiner geworden sein
        return undef unless ($have{$f});
        return undef if ($f !~ /\.gz$/ && (-s $f // 0) < $d->{foff}{$f});
    }
    return { offset => 0, h => $d->{h}, prev => (ref($d->{prev}) eq 'HASH' ? $d->{prev} : {}), final => 0, foff => $d->{foff} };
}

sub EventCollector_LoadStats($$) {
    my ($hash, $ym) = @_;
    my $d = EventCollector_StatsAll($hash)->{months}{$ym};
    return undef unless (ref($d) eq 'HASH' && ref($d->{d}) eq 'HASH');
    return { final => 1, offset => 0, d => $d->{d}, prev => (ref($d->{prev}) eq 'HASH' ? $d->{prev} : {}),
             keys => { map { $_ => 1 } @{$d->{keys} || []} } };
}

# Letzte Werte eines Monats (für den Übergang in den Folgemonat)
sub EventCollector_LastValues($$) {
    my ($hash, $ym) = @_;
    my $c = $hash->{helper}{stats}{$ym};
    $c = EventCollector_LoadStats($hash, $ym) unless ($c && $c->{prev});
    return { map { $_ => $c->{prev}{$_}[1] } keys %{$c->{prev}} } if ($c && $c->{prev});

    my @files = EventCollector_RawFiles($hash, $ym) or return {};
    my $ext   = EventCollector_Ext($hash);
    my $watch = $hash->{helper}{watch} || {};
    my $want  = scalar keys %{$hash->{helper}{series} || {}};
    my %last;
    foreach my $src (reverse @files) {
        my %got;
        if ($ext) {
            EventCollector_ReadMonth($hash, $src, $ym, sub {
                my ($Y, $M, $D, $h, $mi, $s, $dv, $rd, $v) = @_;
                my $k = $watch->{"$dv:$rd"} or return;
                $got{$k} = $v;
            });
        } else {
            my $fh = EventCollector_OpenLog($src) or next;
            if ($src !~ /\.gz$/) {
                my $size = -s $src;
                if ($size > 262144) { seek($fh, $size - 262144, 0); my $skip = <$fh>; }
            }
            while (my $line = <$fh>) {
                my ($Y, $M, undef, undef, undef, undef, $dv, $rd, $v) = EventCollector_ParseLine($line) or next;
                next if ("$Y-$M" ne $ym);
                my $k = $watch->{"$dv:$rd"} or next;
                $got{$k} = $v;
            }
            close($fh);
        }
        $last{$_} //= $got{$_} foreach (keys %got);      # spätere Dateien gelten zuerst
        last if (keys %last >= $want);
    }
    return \%last;
}

sub EventCollector_MonthStats($$$) {
    my ($hash, $ym, $needHourly) = @_;
    my $stats = $hash->{helper}{stats} ||= {};
    my $curYm = strftime("%Y-%m", localtime());
    my @rf    = EventCollector_RawFiles($hash, $ym);
    my $raw   = $rf[0];
    my $ext   = EventCollector_Ext($hash);
    my $c     = $stats->{$ym};

    if ($c && $c->{final}) {
        if (!$needHourly || $c->{h} || !$raw) { $c->{used} = time(); return $c; }
        $c = undef;   # Stundenwerte verdrängt -> aus Rohdaten neu aufbauen
    }
    # abgeschlossener Monat: Statistikdatei reicht, wenn keine Stundenwerte gebraucht werden
    if (!$c && $ym lt $curYm && (!$needHourly || !$raw)) {
        my $sc = EventCollector_LoadStats($hash, $ym);
        if ($sc) {
            my $complete = !grep { !$sc->{keys}{$_} } keys %{$hash->{helper}{series} || {}};
            if ($complete || !$raw) { $sc->{used} = time(); return $stats->{$ym} = $sc; }
        }
    }
    if (!$raw) { delete $stats->{$ym}; return undef; }

    if ($ext) {
        # FileLog: mehrere Dateien möglich; je Datei ab der zuletzt gelesenen Position weiterlesen
        if ($c && !$c->{final} && time() - ($c->{built} // 0) < 15) { $c->{used} = time(); return $c; }
        if (!$c && $ym eq $curYm) { $c = EventCollector_LoadLive($hash, $ym, @rf); $stats->{$ym} = $c if ($c); }
        my $fresh = !$c || grep { !/\.gz$/ && (-s $_ // 0) < ($c->{foff}{$_} // 0) } @rf;
        if ($fresh) {
            $c = $stats->{$ym} = { offset => 0, h => {}, prev => {}, final => 0, foff => {} };
            my $seed = EventCollector_LastValues($hash, EventCollector_ShiftMonth($ym, -1));
            my $ms   = EventCollector_MonthStart($ym);
            $c->{prev}{$_} = [$ms, $seed->{$_}] foreach (keys %$seed);
        }
        $c->{built} = time();
        my $watch = $hash->{helper}{watch} || {};
        my %tc;
        foreach my $f (@rf) {
            my $gz = ($f =~ /\.gz$/);
            next if ($gz && defined $c->{foff}{$f});
            my $end = EventCollector_ReadMonth($hash, $f, $ym, sub {
                my ($Y, $M, $D, $h, $mi, $s, $dv, $rd, $v) = @_;
                my $k = $watch->{"$dv:$rd"} or return;
                my $hts = $tc{"$Y$M$D$h"} //= timelocal(0, 0, $h, $D, $M - 1, $Y);
                EventCollector_AddPoint($c, $k, $hts + $mi * 60 + $s, $v);
            }, $gz ? undef : $c->{foff}{$f});
            $c->{foff}{$f} = $gz ? 1 : $end;
        }
        EventCollector_SaveLive($hash, $ym, $c) if ($ym eq $curYm && time() - ($hash->{helper}{liveSaved}{$ym} // 0) > 300);
    } else {
        my $isGz = ($raw =~ /\.gz$/);
        my $size = $isGz ? 0 : (-s $raw // 0);
        if (!$c || $isGz || $size < $c->{offset}) {
            $c = $stats->{$ym} = { offset => 0, h => {}, prev => {}, final => 0 };
            my $seed = EventCollector_LastValues($hash, EventCollector_ShiftMonth($ym, -1));
            my $ms   = EventCollector_MonthStart($ym);
            $c->{prev}{$_} = [$ms, $seed->{$_}] foreach (keys %$seed);
        }

        if ($isGz || $size > $c->{offset}) {
            my $fh = EventCollector_OpenLog($raw);
            if ($fh) {
                seek($fh, $c->{offset}, 0) unless ($isGz);
                my $watch = $hash->{helper}{watch} || {};
                my %tc;
                while (defined(my $line = <$fh>)) {
                    last if (substr($line, -1) ne "\n");     # unvollständige Zeile
                    $c->{offset} += length($line) unless ($isGz);
                    my ($Y, $M, $D, $h, $mi, $s, $dv, $rd, $v) = EventCollector_ParseLine($line) or next;
                    my $k = $watch->{"$dv:$rd"} or next;
                    my $hts = $tc{"$Y$M$D$h"} //= timelocal(0, 0, $h, $D, $M - 1, $Y);
                    EventCollector_AddPoint($c, $k, $hts + $mi * 60 + $s, $v);
                }
                close($fh);
            }
        }
    }

    if ($ym lt $curYm) {    # Monat abgeschlossen: letzten Wert bis Monatsende halten, Tageswerte bilden
        my $mEnd = EventCollector_MonthStart(EventCollector_ShiftMonth($ym, 1));
        foreach my $k (keys %{$c->{prev}}) {
            my $p = $c->{prev}{$k};
            EventCollector_Spread($c->{h}{$k} ||= {}, $p->[0], $mEnd, $p->[1]);
            $p->[0] = $mEnd;
        }
        my (%d, %dayOf);
        foreach my $k (keys %{$c->{h}}) {
            my $hb = $c->{h}{$k};
            foreach my $hs (keys %$hb) {
                my $ds = $dayOf{$hs} //= EventCollector_SlotStart('day', $hs);
                EventCollector_MergeBucket($d{$k} ||= {}, $ds, $hb->{$hs}, $hs);
            }
        }
        $c->{d}     = \%d;
        $c->{final} = 1;
        EventCollector_WriteStats($hash, $ym, $c);
    }
    $c->{used} = time();
    return $c;
}

sub EventCollector_EvictHourly($) {
    my ($hash) = @_;
    my $st  = $hash->{helper}{stats} || {};
    my @hot = sort { $st->{$b}{used} <=> $st->{$a}{used} } grep { $st->{$_}{final} && $st->{$_}{h} } keys %$st;
    delete $st->{$_}{h} foreach (@hot[2 .. $#hot]);
}

sub EventCollector_Aggregate($$$$) {
    my ($hash, $period, $start, $end) = @_;
    my $now    = int(time());
    my $stop   = $end < $now ? $end : $now;
    my $series = $hash->{helper}{series} || {};
    my $curYm  = strftime("%Y-%m", localtime($now));
    my (%slots, %slotOf);

    my @months;
    if ($stop > $start) {
        my $ym     = strftime("%Y-%m", localtime($start));
        my $lastYm = strftime("%Y-%m", localtime($stop - 1));
        while ($ym le $lastYm) { push @months, $ym; $ym = EventCollector_ShiftMonth($ym, 1); }
    }

    my $merge = sub {
        my ($k, $src) = @_;
        my $sl = $slots{$k} ||= {};
        foreach my $ts (keys %$src) {
            next if ($ts < $start || $ts >= $stop);
            my $st = $slotOf{$ts} //= EventCollector_SlotStart($period, $ts);
            EventCollector_MergeBucket($sl, $st, $src->{$ts}, $ts);
        }
    };

    foreach my $m (@months) {
        my $c = EventCollector_MonthStats($hash, $m, $period eq 'hour');
        if ($c) {
            my $src = ($c->{final} && $period ne 'hour') ? $c->{d} : $c->{h};
            if ($src) { foreach my $k (keys %$src) { $merge->($k, $src->{$k}) if ($series->{$k}); } }
            else      { $hash->{helper}{lastArchived} = 1; }
        }
        if ($m eq $curYm) {     # offener Wert bis jetzt (Wert gilt bis zum nächsten Event)
            my $prev = $c ? $c->{prev} : do {
                my $seed = EventCollector_LastValues($hash, EventCollector_ShiftMonth($m, -1));
                my $ms   = EventCollector_MonthStart($m);
                +{ map { $_ => [$ms, $seed->{$_}] } keys %$seed };
            };
            foreach my $k (keys %$prev) {
                next unless ($series->{$k});
                my %ov;
                EventCollector_Spread(\%ov, $prev->{$k}[0], $now, $prev->{$k}[1]);
                $merge->($k, \%ov);
            }
        }
    }
    EventCollector_EvictHourly($hash);

    my @slotList;
    for (my $t = EventCollector_SlotStart($period, $start); $t < $stop; $t = EventCollector_NextSlot($period, $t)) {
        push @slotList, $t;
    }

    my @out;
    foreach my $s (EventCollector_SeriesList($hash)) {
        my $k = $s->{key};
        my $agg = $s->{agg};
        my @d;
        foreach my $t (@slotList) {
            my $a = $slots{$k}{$t};
            if ($agg eq 'delta' || $agg eq 'sum') {      # kein Event = 0 Verbrauch
                push @d, [$t * 1000, EventCollector_R($a ? ($agg eq 'delta' ? $a->[4] : $a->[5]) : 0)];
                next;
            }
            if (!$a) { push @d, [$t * 1000, undef]; next; }   # vor dem ersten Wert: Lücke
            my $mean = $a->[1] > 0 ? $a->[0] / $a->[1] : $a->[7];
            my $v = $agg eq 'min' ? $a->[2] : $agg eq 'max' ? $a->[3] : $agg eq 'last' ? $a->[7] : $mean;
            push @d, [$t * 1000, EventCollector_R($v), EventCollector_R($a->[2]), EventCollector_R($a->[3])];
        }
        push @out, { key => $k, dev => $s->{dev}, reading => $s->{reading}, unit => $s->{unit}, label => $s->{label}, agg => $agg, data => \@d };
    }
    return \@out;
}

# Rohdaten (Verlauf): echte Event-Zeitpunkte, Startwert + Haltewert bis jetzt
# FileLog: nur den angezeigten Zeitbereich lesen (plus kurzer Vorlauf für den Startwert).
# 0 = nicht möglich (gepackte Datei, Serie ohne Wert im Vorlauf) -> der Aufrufer liest den ganzen Monat.
sub EventCollector_RawRange($$$$$$) {
    my ($hash, $start, $stop, $lim, $seed, $pts) = @_;
    my $watch = $hash->{helper}{watch} || {};
    my $back  = $start - 3 * 3600;
    my $k0 = strftime("%Y-%m-%d_%H:%M:%S", localtime($back));
    my $k1 = strftime("%Y-%m-%d_%H:%M:%S", localtime($lim));
    my (@files, %seen);
    my $ym     = strftime("%Y-%m", localtime($back));
    my $lastYm = strftime("%Y-%m", localtime(($stop > $start ? $stop : $start + 1) - 1));
    while ($ym le $lastYm) {
        foreach my $f (EventCollector_RawFiles($hash, $ym)) {
            return 0 if ($f =~ /\.gz$/);
            push @files, $f unless ($seen{$f}++);
        }
        $ym = EventCollector_ShiftMonth($ym, 1);
    }
    my %tc;
    my $cb = sub {
        my ($Y, $M, $D, $h, $mi, $s, $dv, $rd, $v) = @_;
        my $k = $watch->{"$dv:$rd"} or return;
        my $ts = ($tc{"$Y$M$D$h"} //= timelocal(0, 0, $h, $D, $M - 1, $Y)) + $mi * 60 + $s;
        return if ($ts >= $lim);
        if ($ts < $start) { $seed->{$k} = $v; return; }
        push @{$pts->{$k}}, [$ts * 1000, $v];
    };
    foreach my $f (@files) { EventCollector_ReadRange($hash, $f, $k0, $k1, $cb) or return 0; }
    foreach my $k (keys %{$hash->{helper}{series} || {}}) { return 0 unless (defined $seed->{$k}); }
    return 1;
}

sub EventCollector_RawData($$$) {
    my ($hash, $start, $end) = @_;
    my $now   = int(time());
    my $stop  = $end < $now ? $end : $now;
    my $watch = $hash->{helper}{watch} || {};
    my $lim   = $end >= $now ? $now + 1 : $stop;    # live: Events der laufenden Sekunde mitnehmen

    my $ym     = strftime("%Y-%m", localtime($start));
    my $lastYm = strftime("%Y-%m", localtime(($stop > $start ? $stop : $start + 1) - 1));
    my (%seed, %pts, %tc);
    my $fast = EventCollector_Ext($hash) ? EventCollector_RawRange($hash, $start, $stop, $lim, \%seed, \%pts) : 0;
    if (!$fast) { %seed = %{ EventCollector_LastValues($hash, EventCollector_ShiftMonth($ym, -1)) }; %pts = (); }
    my $archived = 0;

    while ($ym le $lastYm && !$fast) {
        my @src = EventCollector_RawFiles($hash, $ym);
        $archived = 1 if (!@src && !EventCollector_Ext($hash) && EventCollector_HasStats($hash, $ym));
        my $cb = sub {
            my ($Y, $M, $D, $h, $mi, $s, $dv, $rd, $v) = @_;
            my $k = $watch->{"$dv:$rd"} or return;
            my $ts = ($tc{"$Y$M$D$h"} //= timelocal(0, 0, $h, $D, $M - 1, $Y)) + $mi * 60 + $s;
            return if ($ts >= $lim);
            if ($ts < $start) { $seed{$k} = $v; return; }
            push @{$pts{$k}}, [$ts * 1000, $v];
        };
        foreach my $src (@src) {
            if (EventCollector_Ext($hash)) { EventCollector_ReadMonth($hash, $src, $ym, $cb); next; }
            my $fh = EventCollector_OpenLog($src) or next;
            while (my $line = <$fh>) {
                my @p = EventCollector_ParseLine($line) or next;
                next if ("$p[0]-$p[1]" ne $ym);
                $cb->(@p);
            }
            close($fh);
        }
        $ym = EventCollector_ShiftMonth($ym, 1);
    }

    my @out;
    foreach my $s (EventCollector_SeriesList($hash)) {
        my $k = $s->{key};
        my @d;
        if ($archived && !$pts{$k}) {      # Rohdaten gelöscht: nichts vortäuschen
            push @out, { key => $k, dev => $s->{dev}, reading => $s->{reading}, unit => $s->{unit}, label => $s->{label},
                         agg => $s->{agg}, ext => 0, data => [] };
            next;
        }
        push @d, [$start * 1000, $seed{$k}] if (defined $seed{$k});
        push @d, @{$pts{$k} || []};
        my $ext = 0;
        if (@d && $stop > $start && $d[-1][0] < $stop * 1000) {
            push @d, [$stop * 1000, $d[-1][1]];
            $ext = 1;
        }
        push @out, { key => $k, dev => $s->{dev}, reading => $s->{reading}, unit => $s->{unit}, label => $s->{label},
                     agg => $s->{agg}, ext => $ext, data => \@d };
    }
    return wantarray ? (\@out, $archived) : \@out;
}

# Rohdaten älter als chartRawKeepMonths archivieren (gzip) oder löschen.
# Eine Datei pro Schritt, damit FHEM nicht blockiert. Nie ohne Statistikdatei.
sub EventCollector_ArchiveStep($) {
    my ($hash) = @_;
    my $name = $hash->{NAME};
    RemoveInternalTimer($hash, "EventCollector_ArchiveStep");
    return "fileLog gesetzt: Rohdaten des FileLogs werden nicht archiviert" if (EventCollector_Ext($hash));
    my $keep = AttrVal($name, "chartRawKeepMonths", 0);
    return "chartRawKeepMonths ist nicht gesetzt" unless ($keep > 0);
    my $how   = AttrVal($name, "chartRawArchive", "gzip");
    my $limit = EventCollector_ShiftMonth(strftime("%Y-%m", localtime()), -$keep);
    my $dir   = EventCollector_GetLogDir($hash);
    my $pat   = $how eq 'delete' ? qr/-(\d{4}-\d\d)\.log(?:\.gz)?$/ : qr/-(\d{4}-\d\d)\.log$/;
    my @cand  = sort grep { /$pat/ && $1 lt $limit } glob("$dir/$name-*.log"), glob("$dir/$name-*.log.gz");
    return "nichts zu archivieren" unless (@cand);

    my $f = shift @cand;
    my ($ym) = $f =~ $pat;
    EventCollector_MonthStats($hash, $ym, 0);
    if (!EventCollector_HasStats($hash, $ym)) {
        Log3 $name, 2, EventCollector_Out("EventCollector $name: keine Statistik für $ym, Rohdaten bleiben erhalten");
        return "Fehler: Statistik $ym fehlt";
    }
    if ($how eq 'delete') {
        unlink($f) and Log3 $name, 3, EventCollector_Out("EventCollector $name: Rohdaten " . EventCollector_In($f) . " gelöscht (Statistik bleibt)");
    } else {
        require IO::Compress::Gzip;
        if (IO::Compress::Gzip::gzip($f => "$f.gz") && -s "$f.gz") {
            unlink($f);
            Log3 $name, 3, "EventCollector $name: $f gepackt";
        } else {
            unlink("$f.gz");
            Log3 $name, 2, "EventCollector $name: gzip $f fehlgeschlagen: $IO::Compress::Gzip::GzipError";
            return "Fehler beim Packen von $f";
        }
    }
    InternalTimer(gettimeofday() + 30, "EventCollector_ArchiveStep", $hash, 0) if (@cand);
    return "$f archiviert" . (@cand ? ", " . scalar(@cand) . " weitere folgen" : "");
}

# FileLog: Statistik abgeschlossener Monate im Hintergrund aufbauen, ein Monat pro Schritt
sub EventCollector_PrebuildStep($) {
    my ($hash) = @_;
    my $name = $hash->{NAME};
    RemoveInternalTimer($hash, "EventCollector_PrebuildStep");
    return unless ($init_done && EventCollector_Ext($hash) && $hash->{helper}{series} && %{$hash->{helper}{series}});
    my $done = $hash->{helper}{prebuilt} ||= {};
    my $cur  = strftime("%Y-%m", localtime());
    my $fy   = EventCollector_EarliestYear($hash) or return;
    for (my $m = "$fy-01"; $m le $cur; $m = EventCollector_ShiftMonth($m, 1)) {
        next if ($done->{$m});
        $done->{$m} = 1;
        my $t0 = gettimeofday();
        EventCollector_MonthStats($hash, $m, 0);
        EventCollector_EvictHourly($hash);
        InternalTimer(gettimeofday() + (gettimeofday() - $t0 > 0.05 ? 1 : 0.05), "EventCollector_PrebuildStep", $hash, 0);
        return;
    }
    InternalTimer(gettimeofday() + 60, "EventCollector_LiveStep", $hash, 0);     # alles aufgebaut: ab jetzt laufend nachführen
}

# FileLog: laufenden Monat im Hintergrund nachführen (nur Neues lesen, Stand sichern); Takt passt sich der Lesezeit an
sub EventCollector_LiveStep($) {
    my ($hash) = @_;
    RemoveInternalTimer($hash, "EventCollector_LiveStep");
    return unless ($init_done && EventCollector_Ext($hash) && $hash->{helper}{series} && %{$hash->{helper}{series}});
    my $t0 = gettimeofday();
    EventCollector_MonthStats($hash, strftime("%Y-%m", localtime()), 0);
    my $iv = 30 * (gettimeofday() - $t0);
    $iv = 60 if ($iv < 60);
    $iv = 600 if ($iv > 600);
    InternalTimer(gettimeofday() + $iv, "EventCollector_LiveStep", $hash, 0);
}

sub EventCollector_EarliestYear($) {
    my ($hash) = @_;
    if (EventCollector_Ext($hash)) {
        my $cy = (localtime())[5] + 1900;
        foreach my $y ($cy - 15 .. $cy) {
            foreach my $m (1 .. 12) { return $y if (EventCollector_ExtFiles($hash, sprintf("%04d-%02d", $y, $m))); }
        }
        return undef;
    }
    my $dir = EventCollector_GetLogDir($hash);
    my $min;
    foreach my $f (glob("$dir/$hash->{NAME}-*")) {
        next unless ($f =~ /-(\d{4})-\d\d\.(?:log|log\.gz|stats\.json)$/);
        $min = $1 if (!defined $min || $1 < $min);
    }
    return $min;
}

sub EventCollector_ChartData($$$;$) {
    my ($hash, $period, $anchor, $hours) = @_;
    # Verlauf heute: letzte <hours> Stunden (Parameter, sonst Attribut chartHours, sonst 24), max. 7 Tage
    $hours = AttrVal($hash->{NAME}, "chartHours", 24) unless (defined $hours && $hours =~ /^\d+(\.\d+)?$/);
    $hours = 24 unless ($hours =~ /^\d+(\.\d+)?$/ && $hours > 0);
    $hours = 168 if ($hours > 168);
    $period = 'raw' unless (defined $period && $EventCollector_Periods{$period});
    my $now = int(time());
    my @lt  = localtime($now);
    my ($y, $m, $d) = ($lt[5] + 1900, $lt[4] + 1, $lt[3]);
    my $today = sprintf("%04d-%02d-%02d", $y, $m, $d);
    if (defined $anchor && $anchor =~ /^(\d{4})-(\d\d)(?:-(\d\d))?$/) { ($y, $m, $d) = ($1, $2, $3 // 1); }

    my ($start, $end, $live) = (0, 0, 0);
    if ($period eq 'raw' && sprintf("%04d-%02d-%02d", $y, $m, $d) eq $today) {
        ($start, $end, $live) = ($now - int($hours * 3600), $now, 1);   # heute: letzte <hours> h
    } elsif ($period eq 'raw' || $period eq 'hour') {
        $start = timelocal(0, 0, 0, $d, $m - 1, $y);
        $end   = EventCollector_NextSlot('day', $start);
    } elsif ($period eq 'day') {
        $start = timelocal(0, 0, 0, 1, $m - 1, $y);
        $end   = EventCollector_NextSlot('month', $start);
    } elsif ($period eq 'month') {
        $start = timelocal(0, 0, 0, 1, 0, $y);
        $end   = EventCollector_NextSlot('year', $start);
    } else {
        my $fy = EventCollector_EarliestYear($hash) // ($lt[5] + 1900);
        $start = timelocal(0, 0, 0, 1, 0, $fy);
        $end   = timelocal(0, 0, 0, 1, 0, $lt[5] + 1901);
    }

    my ($series, $archived) = (undef, 0);
    $hash->{helper}{lastArchived} = 0;
    if ($period eq 'raw') { ($series, $archived) = EventCollector_RawData($hash, $start, $end); }
    else { $series = EventCollector_Aggregate($hash, $period, $start, $end); $archived = $hash->{helper}{lastArchived}; }

    return JSON->new->canonical->encode({
        period => $period, start => $start * 1000, end => $end * 1000,
        now => $now * 1000, live => $live, archived => $archived ? 1 : 0, series => $series
    });
}

sub EventCollector_YearlyReport($$) {
    my ($hash, $year) = @_;
    my $name  = $hash->{NAME};
    my $res   = EventCollector_Aggregate($hash, 'month', timelocal(0, 0, 0, 1, 0, $year), timelocal(0, 0, 0, 1, 0, $year + 1));
    my @lines = ("=== Jahresbericht $year ($name) ===");
    for (my $i = 0; $i < 12; $i++) {
        push @lines, "", sprintf("Monat %04d-%02d:", $year, $i + 1);
        my $any = 0;
        foreach my $s (@$res) {
            my $p = $s->{data}[$i] or next;
            next unless (defined $p->[1]);
            next if (($s->{agg} eq 'delta' || $s->{agg} eq 'sum') && $p->[1] == 0);
            $any = 1;
            my $u = $s->{unit} ne "" ? " " . EventCollector_In($s->{unit}) : "";
            if ($s->{agg} eq 'delta' || $s->{agg} eq 'sum') {
                push @lines, sprintf("  %-28s | %s: %10.3f%s", $s->{key}, ($s->{agg} eq 'delta' ? 'Verbrauch' : 'Summe'), $p->[1], $u);
            } else {
                push @lines, sprintf("  %-28s | Ø %9.2f | Min %9.2f | Max %9.2f%s", $s->{key}, $p->[1], $p->[2] // 0, $p->[3] // 0, $u);
            }
        }
        push @lines, "  keine Daten" unless ($any);
    }
    readingsSingleUpdate($hash, "yearlyReport_$year", "erstellt " . strftime("%Y-%m-%d %H:%M", localtime()), 1);
    return EventCollector_Out(join("\n", @lines));
}

##############################################################################
# Set / Get / Attr
##############################################################################
sub EventCollector_Get($@) {
    my ($hash, $name, $cmd, @args) = @_;
    return "\"get $name\" needs at least one argument" unless (defined $cmd);

    if ($cmd eq "chartData") {
        my $res = eval { EventCollector_ChartData($hash, $args[0], $args[1], $args[2]) };
        return $res if (defined $res);
        (my $err = $@ || 'unbekannter Fehler') =~ s/ at \S+ line \d+.*//s;
        return JSON->new->encode({ error => "$err" });
    }
    if ($cmd eq "logContent") {
        my $maxLines = (defined $args[0] && $args[0] =~ /^\d+$/) ? int($args[0]) : 30;
        my $ym = (defined $args[1] && $args[1] =~ /^\d{4}-\d\d$/) ? $args[1] : strftime("%Y-%m", localtime());
        my @rf   = EventCollector_RawFiles($hash, $ym);
        my $file = $rf[-1]
            or return EventCollector_Out("Keine Rohdaten für $ym (" . EventCollector_In(EventCollector_Ext($hash) ? "FileLog " . EventCollector_Ext($hash) : EventCollector_GetLogFile($hash, $ym)) . ")");
        my $fh = EventCollector_OpenLog($file)
            or return EventCollector_Out("Kann Logdatei nicht öffnen (" . EventCollector_In($file) . "): $!");
        my @lines = <$fh>;
        close($fh);
        @lines = @lines[-$maxLines .. -1] if ($maxLines > 0 && @lines > $maxLines);
        @lines = reverse @lines;
        return EventCollector_Out("=== " . EventCollector_In($file) . " (letzte " . scalar(@lines) . " Einträge, neueste oben) ===\n"
                                . join("", map { EventCollector_In($_) } @lines));
    }
    if ($cmd eq "fileLogReadings") {      # device:reading-Paare aus dem Ende der FileLog-Datei (für die Auswahl im Editor)
        my $fl = $args[0] // AttrVal($name, "fileLog", "");
        return JSON->new->encode({ error => "kein FileLog angegeben" }) if ($fl eq "");
        return JSON->new->encode({ error => "$fl ist kein FileLog" }) unless ($defs{$fl} && ($defs{$fl}{TYPE} // '') eq 'FileLog');
        my ($ym, @files) = (strftime("%Y-%m", localtime()));
        foreach (0 .. 12) {                  # neuester Monat mit Dateien
            @files = EventCollector_ExtFiles($hash, $ym, $fl);
            last if (@files);
            $ym = EventCollector_ShiftMonth($ym, -1);
        }
        return JSON->new->encode({ error => "keine Dateien gefunden", list => [] }) unless (@files);
        my %n;
        my $fh = EventCollector_OpenLog($files[-1]);
        if ($fh) {
            if ($files[-1] !~ /\.gz$/ && (-s $files[-1]) > 3000000) { seek($fh, -3000000, 2); my $skip = <$fh>; }
            while (my $line = <$fh>) {
                my (undef, undef, undef, undef, undef, undef, $dv, $rd) = EventCollector_ParseLine($line) or next;
                $n{"$dv\t$rd"}++;
            }
            close($fh);
        }
        my @list = map { my ($dv, $rd) = split(/\t/, $_, 2); { dev => $dv, reading => $rd, n => $n{$_} } }
                   sort { $n{$b} <=> $n{$a} || $a cmp $b } keys %n;
        return EventCollector_Out(JSON->new->canonical->encode({ list => \@list }));
    }
    if ($cmd eq "fileLogCheck") {
        my $fl = AttrVal($name, "fileLog", "");
        return "fileLog ist nicht gesetzt" if ($fl eq "");
        return "Device $fl existiert nicht" unless ($defs{$fl});
        return "$fl ist kein FileLog (TYPE " . ($defs{$fl}{TYPE} // '?') . ")" if (($defs{$fl}{TYPE} // '') ne 'FileLog');
        return "fileLog wirkt nur bei displayMode chart (jetzt: " . EventCollector_Display($name) . ")" unless (EventCollector_Ext($hash));
        my $ym    = strftime("%Y-%m", localtime());
        my @files = EventCollector_ExtFiles($hash, $ym);
        my $watch = $hash->{helper}{watch} || {};
        my @out = ("FileLog: $fl", "Muster: " . ($defs{$fl}{logfile} // '?'),
                   "Dateien $ym: " . (@files ? join(", ", @files) : "KEINE gefunden"),
                   "watchList: " . (join(" ", sort keys %$watch) || "leer"));
        if (@files) {
            my $fh = EventCollector_OpenLog($files[-1]);
            if ($fh) {
                if ($files[-1] !~ /\.gz$/ && (-s $files[-1]) > 200000) { seek($fh, -200000, 2); my $skip = <$fh>; }
                my (%seen, $lines, $parsed, $hit) = ();
                ($lines, $parsed, $hit) = (0, 0, 0);
                while (my $line = <$fh>) {
                    $lines++;
                    my ($Y, $M, undef, undef, undef, undef, $dv, $rd) = EventCollector_ParseLine($line) or next;
                    $parsed++;
                    $hit++ if ($watch->{"$dv:$rd"} && "$Y-$M" eq $ym);
                    $seen{"$dv:$rd"}++;
                }
                close($fh);
                my $sz = -s $files[-1] // 0;
                push @out, "Letzte Datei ($files[-1]): $sz Bytes, gelesen: $lines Zeilen, erkannt: $parsed, davon passend zur watchList in $ym: $hit";
                if ($lines && !$parsed) {
                    push @out, "Zeilen vorhanden, aber keine im erwarteten Format <Zeit> <Device> <Reading>: <Zahl|on|off>";
                }
                push @out, "Datei ist leer: das FileLog hat noch nichts geschrieben (Regexp des FileLogs prüfen)" if (!$sz);
                my @top = (sort { $seen{$b} <=> $seen{$a} } keys %seen)[0 .. 14];
                push @out, "Häufigste device:reading in der Datei: " . join(" ", grep { defined } @top);
            } else { push @out, "Datei nicht lesbar: $files[-1]"; }
        }
        return EventCollector_Out(join("\n", @out));
    }
    if ($cmd eq "readings") {
        my $t = $args[0] // "";
        return "" unless ($t ne "" && $defs{$t});
        return join(" ", "state", grep { $_ ne 'state' } sort keys %{ $defs{$t}{READINGS} || {} });
    }
    return "Unknown argument $cmd, choose one of logContent fileLogCheck:noArg fileLogReadings:noArg";
}

sub EventCollector_Set($@) {
    my ($hash, $name, $cmd, @args) = @_;
    return "\"set $name\" needs at least one argument" unless (defined $cmd);

    if ($cmd eq "deleteLog") {
        my $arg = $args[0] // "current";
        my $dir = EventCollector_GetLogDir($hash);
        $hash->{helper}{stats} = {};
        my $ext = EventCollector_Ext($hash);      # mit fileLog nie Logdateien löschen, nur den Statistik-Cache
        if ($arg eq "all") {
            my $n = 0;
            $n += EventCollector_DeleteAllStats($hash);
            unless ($ext) {
                foreach my $f (glob("$dir/$name-*")) {
                    next unless ($f =~ qr/-(?:\d{4}-\d\d\.(?:log|log\.gz)|buffer\.json)$/);
                    $n++ if (unlink($f));
                }
            }
            return EventCollector_Out("Statistik-Cache gelöscht ($n Dateien), FileLog-Dateien bleiben.") if ($ext);
            $hash->{helper}{buffer} = {};      # Mini-Card-Puffer im RAM ebenfalls leeren
            $hash->{helper}{last}   = {};
            $hash->{helper}{bufferDirty} = 0;
            return EventCollector_Out("Alle Log-, Statistik- und Bufferdateien gelöscht ($n Dateien).");
        }
        if ($arg eq "current" || $arg =~ /^\d{4}-\d\d$/) {
            my $ym = $arg eq "current" ? strftime("%Y-%m", localtime()) : $arg;
            my $file = EventCollector_GetLogFile($hash, $ym);
            my @del = grep { -e $_ } ($ext ? () : ($file, "$file.gz"));
            my $st  = EventCollector_DeleteStats($hash, $ym);
            return EventCollector_Out("Keine Dateien für $ym (" . EventCollector_In($file) . ").") unless (@del || $st);
            unlink(@del);
            return EventCollector_Out("Gelöscht: " . join(", ", (map { EventCollector_In($_) } @del), ($st ? "Statistik $ym" : ())));
        }
        return "Usage: set $name deleteLog [current|all|YYYY-MM]";
    }
    if ($cmd eq "yearlyReport") {
        my $year = $args[0] // strftime("%Y", localtime());
        return EventCollector_Out("Bitte gültiges Jahr angeben (z.B. 2026)") if ($year !~ /^\d{4}$/);
        return EventCollector_YearlyReport($hash, $year);
    }
    if ($cmd eq "clear") {
        $hash->{helper}{buffer} = {};
        $hash->{helper}{last}   = {};
        $hash->{helper}{stats}  = {};
        $hash->{helper}{bufferDirty} = 1;
        EventCollector_SaveBuffer($hash);
        return undef;
    }
    if ($cmd eq "archiveNow") {
        return EventCollector_ArchiveStep($hash);
    }
    if ($cmd eq "saveBuffer") {
        $hash->{helper}{bufferDirty} = 1;
        EventCollector_SaveBuffer($hash);
        return undef;
    }
    return "Unknown argument $cmd, choose one of deleteLog:current,all yearlyReport clear:noArg saveBuffer:noArg archiveNow:noArg";
}

sub EventCollector_Attr($$$$) {
    my ($cmd, $name, $attr, $val) = @_;
    my $hash = $defs{$name};

    if ($attr eq "watchList") {
        EventCollector_ApplyWatchList($hash, $cmd eq "set" ? $val : "");
        EventCollector_LoadBuffer($hash) if ($init_done);
        InternalTimer(gettimeofday() + 1, "EventCollector_PrebuildStep", $hash, 0) if ($init_done);
    }
    elsif ($attr =~ /^(card|gauge)Readings$/) {      # nur die der aktuellen Anzeigeart (beim Start setzt Startup nach)
        EventCollector_ApplyCardReadings($hash, $cmd eq "set" ? $val : "") if (!$init_done || $1 eq EventCollector_P($name));
    }
    elsif ($attr eq "seriesColors" && $cmd eq "set") {
        foreach my $e (split(/\s+/, $val)) {
            return "seriesColors: <dev>:<reading>=#rrggbb[|#rrggbb] erwartet, nicht '$e'"
                unless ($e =~ /^[^=]+:[^=]+=#[0-9a-fA-F]{3,8}(\|#[0-9a-fA-F]{3,8})?$/);
        }
    }
    elsif ($attr eq "displayMode") {
        return "displayMode: card, chart oder gauge erwartet" if ($cmd eq "set" && $val !~ /^(card|chart|gauge)$/);
        my $disp = $cmd eq "set" ? $val : "card";     # Attribut ist hier noch nicht gespeichert
        $hash->{helper}{stats} = {};
        EventCollector_SetAttrList($hash, $disp);
        if ($init_done) {
            EventCollector_ApplyCardReadings($hash, AttrVal($name, ($disp eq 'gauge' ? 'gauge' : 'card') . "Readings", ""));
            InternalTimer(gettimeofday(), "EventCollector_UpdateLogfileReading", $hash, 0);
        }
    }
    elsif ($attr eq "fileLog") {
        if ($cmd eq "set" && $init_done) {
            return "fileLog: Device $val existiert nicht" if (!$defs{$val});
            return "fileLog: $val ist kein FileLog" if (($defs{$val}{TYPE} // '') ne 'FileLog');
        }
        $hash->{helper}{stats} = {};
        # Statistik-Cache stammt aus der bisherigen Quelle -> verwerfen (Logdateien bleiben unberührt)
        EventCollector_DeleteAllStats($hash) if ($init_done);
        delete $hash->{helper}{prebuilt};
        InternalTimer(gettimeofday(), "EventCollector_UpdateLogfileReading", $hash, 0) if ($init_done);
        InternalTimer(gettimeofday() + 1, "EventCollector_PrebuildStep", $hash, 0) if ($init_done);
    }
    elsif ($attr eq "logDir") {
        return "logDir: Verzeichnis $val existiert nicht" if ($cmd eq "set" && $init_done && !-d $val);
        $hash->{helper}{stats} = {};
        InternalTimer(gettimeofday(), "EventCollector_UpdateLogfileReading", $hash, 0) if ($init_done);
    }
    elsif ($attr =~ /^((card|gauge)(MaxPoints|BufferSaveInterval)|interval|graphHeight)$/ && $cmd eq "set") {
        return "$attr: ganze Zahl erwartet" if ($val !~ /^\d+$/);
    }
    elsif ($attr eq "gaugeScale" && $cmd eq "set") {
        # je Zeile (oder durch | getrennt): "<spec>" für alle oder "<device:reading>=<spec>" für eine Serie
        foreach my $line (split(/\s*(?:\n|\|)\s*/, $val)) {
            next if ($line =~ /^\s*$/);
            my ($key, $spec) = $line =~ /^([^\s=]+)\s*=\s*(.*)$/ ? ($1, $2) : ("", $line);
            my $err = EventCollector_CheckGauge($spec);
            return "gaugeScale" . ($key ne "" ? " ($key)" : "") . ": $err" if ($err);
        }
    }
    elsif ($attr =~ /^(ecDebug|(card|gauge)(ShowExtremes|Background)|chartMinMaxBand|gaugeTrend)$/ && $cmd eq "set") {
        return "$attr: on oder off erwartet" if ($val !~ /^(on|off)$/);
    }
    elsif ($attr eq "seriesLabel" && $cmd eq "set") {
        return "$attr: reading, device oder full erwartet" if ($val !~ /^(reading|device|full)$/);
    }
    elsif ($attr eq "chartShowHeaderValues" && $cmd eq "set") {
        return "$attr: top, left, right oder off erwartet" if ($val !~ /^(top|left|right|off)$/);
    }
    elsif ($attr eq "chartRawKeepMonths" && $cmd eq "set") {
        return "chartRawKeepMonths: ganze Zahl >= 1 (Monate) erwartet" if ($val !~ /^\d+$/ || $val < 1);
    }
    elsif ($attr eq "chartHours" && $cmd eq "set") {
        return "chartHours: Zahl > 0 bis 168 erwartet (z.B. 2, 4, 48)" if ($val !~ /^\d+(\.\d+)?$/ || $val <= 0 || $val > 168);
    }
    elsif ($attr =~ /^(card|gauge)Hours$/ && $cmd eq "set") {
        return "$attr: Zahl > 0 erwartet (z.B. 1 oder 0.5)" if ($val !~ /^\d+(\.\d+)?$/ || $val <= 0);
    }
    return undef;
}

##############################################################################
# FHEMWEB
##############################################################################
sub EventCollector_FW_detailFn {
    my ($FW_wname, $d, $room, $pageHash) = @_;
    my $hash = $defs{$d} or return '';
    my $html = EventCollector_BuildHTML($hash, 1);
    return $html unless (EventCollector_Mode($d) eq 'log');

    my $fwme = $FW_ME // '/fhem';
    $html .= qq{<script>(function(){
  function csrf(){var t=window.FW_csrfToken||(document.body&&document.body.getAttribute('fwcsrf'))||'';return t?'&fwcsrf='+encodeURIComponent(t):'';}
  function link(){var el=document.querySelector('[informId="$d-logfile"]');if(!el||el.querySelector('a'))return;
    var txt=el.textContent.trim();if(!txt)return;
    el.innerHTML='<a target="_blank" style="text-decoration:underline" href="$fwme?cmd='+encodeURIComponent('get $d logContent 50')+csrf()+'"></a>';
    el.firstChild.textContent=txt;}
  link();setTimeout(link,500);
})();</script>};
    return $html;
}

sub EventCollector_FW_summaryFn {
    my ($FW_wname, $d, $room, $pageHash) = @_;
    my $hash = $defs{$d} or return '';
    return EventCollector_BuildHTML($hash, 0);
}

# gaugeScale: on | off | [<min> <max>] [<vorlage> | <farbe>,<farbe>,... | <bis>:<farbe> ...]
my $EventCollector_ColorRe = qr/^(#[0-9a-fA-F]{3,8}|[a-zA-Z]+|rgba?\([\d.,%]+\))$/;
sub EventCollector_CheckGauge($) {
    my ($val) = @_;
    my @t = split(/\s+/, $val // "");
    return undef if (@t == 1 && $t[0] =~ /^(on|off)$/);
    my $num = qr/^-?\d+(\.\d+)?$/;
    if (@t >= 2 && $t[0] =~ $num && $t[1] =~ $num) {
        return "Min muss kleiner als Max sein" if ($t[0] >= $t[1]);
        splice(@t, 0, 2);
    } elsif (@t && $t[0] =~ $num) {
        return "Min und Max angeben, z. B. 0 40";
    }
    return undef unless (@t);
    return undef if (@t == 1 && $t[0] =~ /^(temp|humidity|power|co2)$/);
    if (@t == 1 && $t[0] =~ /,/) {
        foreach my $c (split(/,/, $t[0])) { return "unbekannte Farbe '$c'" if ($c !~ $EventCollector_ColorRe); }
        return undef;
    }
    foreach my $x (@t) {
        my ($v, $c) = $x =~ /^(-?\d+(?:\.\d+)?):(.+)$/ or return "'$x' erwartet als <bis-Wert>:<Farbe>";
        return "unbekannte Farbe '$c'" if ($c !~ $EventCollector_ColorRe);
    }
    return undef;
}

# chartShowHeaderValues: top (über dem Diagramm) | left | right | off
sub EventCollector_HeaderMode($) {
    my $v = lc($_[0] // 'top');
    return $v eq 'off' ? 0 : ($v eq 'left' || $v eq 'right') ? $v : 'top';
}

sub EventCollector_HtmlAttr($) {
    my ($s) = @_;
    $s =~ s/&/&amp;/g;
    $s =~ s/"/&quot;/g;
    $s =~ s/'/&#39;/g;
    $s =~ s/</&lt;/g;
    $s =~ s/>/&gt;/g;
    return $s;
}

sub EventCollector_BuildHTML($$) {
    my ($hash, $isDetail) = @_;
    my $name = $hash->{NAME};
    my $mode = EventCollector_Mode($name);
    my $disp = EventCollector_Display($name);
    my $p    = EventCollector_P($name);      # card* bzw. gauge*

    EventCollector_ApplyWatchList($hash, AttrVal($name, "watchList", "")) unless ($hash->{helper}{series});
    EventCollector_ApplyCardReadings($hash, AttrVal($name, "${p}Readings", "")) unless ($hash->{helper}{info});
    EventCollector_LoadBuffer($hash) if ($init_done);

    my $width = AttrVal($name, "graphWidth", $mode eq 'fast' ? "360" : "600");
    $width .= "px" if ($width =~ /^\d+$/);

    my @series = map { { key => $_->{key}, dev => $_->{dev}, reading => $_->{reading}, unit => $_->{unit}, label => $_->{label}, agg => $_->{agg} } }
                 EventCollector_SeriesList($hash);

    my %cfg = (
        dev            => $name,
        version        => $EventCollector_Version,
        mode           => $mode,
        display        => $disp,
        fw             => $FW_ME // '/fhem',
        series         => \@series,
        height         => 0 + AttrVal($name, "graphHeight", { card => 110, gauge => 150, chart => 280 }->{$disp}),
        chartStyle     => AttrVal($name, "chartStyle", "gradient"),
        cardStyle      => AttrVal($name, "${p}Style", "gradient"),     # card/gauge: Werte aus card* bzw. gauge*
        cardHours      => 0 + AttrVal($name, "${p}Hours", 0),
        cardLayout     => $disp eq 'card' ? AttrVal($name, "cardLayout", "stacked") : "stacked",
        cardBg         => EventCollector_On($name, "${p}Background"),
        cardTitle      => AttrVal($name, "${p}Title", ""),
        seriesColors   => AttrVal($name, "seriesColors", ""),
        info           => [ map { { label => $_->{label}, dev => $_->{dev}, reading => $_->{reading}, unit => $_->{unit},
                                    value => ReadingsVal($_->{dev}, $_->{reading}, "") } } @{$hash->{helper}{info} || []} ],
        hideSeries     => AttrVal($name, "hideSeries", ""),
        gridLines      => AttrVal($name, "chartGridLines", "y"),
        posNeg         => AttrVal($name, "positiveNegativeColors", ""),
        showExtremes   => EventCollector_On($name, "${p}ShowExtremes"),
        gauge          => AttrVal($name, "gaugeScale", ""),
        gaugeTrend     => EventCollector_On($name, "gaugeTrend"),
        showHeader     => EventCollector_HeaderMode(AttrVal($name, "chartShowHeaderValues", "top")),
        showBand       => EventCollector_On($name, "chartMinMaxBand"),
        seriesLabel    => AttrVal($name, "seriesLabel", "reading"),
        defaultView    => AttrVal($name, "chartDefaultView", "raw"),
        chartHours     => 0 + AttrVal($name, "chartHours", 24),
        lineMode       => AttrVal($name, "chartLineMode", "step"),
        chartType      => AttrVal($name, "chartType", "auto"),
        maxLen         => 0 + AttrVal($name, "${p}MaxPoints", 60),
        echarts        => AttrVal($name, "echartsUrl", $EventCollector_Echarts),
        isDetail       => $isDetail ? 1 : 0,
        debug          => EventCollector_On($name, "ecDebug"),
        last           => $hash->{helper}{last} || {},
    );
    $cfg{buffer} = $hash->{helper}{buffer} || {} if ($mode eq 'fast');
    $cfg{fileLog} = EventCollector_Ext($hash);
    my $icon = AttrVal($name, "icon", "");     # Standard-FHEM-Attribut des Devices
    $cfg{iconHtml} = ($icon ne "" && defined &FW_makeImage) ? (FW_makeImage($icon, $icon, "ecCardIcon") // "") : "";
    # frisch angelegt (weder displayMode noch watchList): in der Detailansicht Card, Gauge oder Chart wählen lassen
    $cfg{chooseMode} = ($isDetail && !defined $attr{$name}{displayMode} && !defined $attr{$name}{watchList}) ? 1 : 0;
    if ($isDetail) {
        $cfg{watchList}    = AttrVal($name, "watchList", "");
        $cfg{cardReadings} = AttrVal($name, "${p}Readings", "");
        $cfg{devices}   = [ sort grep { $_ ne $name && !$defs{$_}{TEMPORARY} } keys %defs ];
        $cfg{fileLogs}  = [ sort grep { ($defs{$_}{TYPE} // '') eq 'FileLog' } keys %defs ];
    }

    my $json  = EventCollector_HtmlAttr(JSON->new->canonical->encode(\%cfg));
    my $fwme  = $FW_ME // '/fhem';
    my $param = EventCollector_JsParam();
    EventCollector_RegisterScript();

    my $loader = "(function(){"
               . "if(window.eventCollector&&window.eventCollector.version==='$EventCollector_Version'){window.eventCollector.init();return;}"
               . "if(document.getElementById('ecJsLoader'))return;"
               . "var s=document.createElement('script');s.id='ecJsLoader';"
               . "s.src='$fwme/pgm2/fhem_eventcollector.js?v=$param';document.head.appendChild(s);"
               . "})();";

    return qq(<div class="eventCollectorWidget" data-ef-dev="$name" data-ec-cfg="$json" style="width:$width;max-width:100%;"></div>)
         . "<script>$loader</script>";
}

1;

=pod
=item helper
=item summary    collects numeric events and shows them as ECharts diagram or mini card
=item summary_DE sammelt numerische Events und zeigt sie als ECharts-Diagramm oder Mini-Card

=begin html

<a id="EventCollector"></a>
<h3>EventCollector</h3>
<ul>
  Collects numeric events of any devices and displays them as an ECharts diagram in FHEMWEB.<br>
  Three display types (attribute <a href="#EventCollector-attr-displayMode">displayMode</a>):
  <ul>
    <li><b>card</b> &ndash; mini card with live sparkline.
        Values are kept in RAM and saved to a small JSON buffer file. No readings, no event flood.</li>
    <li><b>gauge</b> &ndash; one gauge per series (wrapping to further rows if space is short), optionally with a thin trend line. Storage like card.</li>
    <li><b>chart</b> &ndash; full diagram with buttons <i>History / Hours / Days / Months / Years</i>.
        Values are written to monthly log files, aggregates to monthly statistics files.</li>
  </ul>
  <br>
  <b>Data handling</b>
  <ul>
    <li>All series use a real time axis &ndash; events of different devices do not need to arrive at the same time.</li>
    <li>A value is valid until the next event (FHEM usually only sends events on change). No artificial zeros are inserted.</li>
    <li>Means are time-weighted. Counters (aggregation <code>delta</code>) are converted to consumption per period;
        a decreasing value is treated as a new meter cycle. Periods without events count as 0.</li>
    <li>Non-numeric values: <code>on/off, open/closed, true/false, yes/no, present/absent</code> become 1/0.
        Values with unit (e.g. <code>21.5 &deg;C</code>) are recognised.</li>
  </ul>
  <br>

  <a id="EventCollector-define"></a>
  <b>Define</b>
  <ul>
    <code>define &lt;name&gt; EventCollector [card|chart|gauge]</code><br>
    The argument sets <a href="#EventCollector-attr-displayMode">displayMode</a>.
    Without argument the detail view asks once which of the three should be shown.<br>
    Then set the attribute <a href="#EventCollector-attr-watchList">watchList</a>, or use the menu below the diagram in the detail view.<br>
    The attribute list only offers the common attributes and those of the current display type:
    <code>card</code> the card* attributes, <code>gauge</code> the gauge* attributes, <code>chart</code> the chart* attributes.
    Already set attributes of other display types are kept.
  </ul>
  <br>

  <a id="EventCollector-set"></a>
  <b>Set</b>
  <ul>
    <a id="EventCollector-set-deleteLog"></a>
    <li><b>deleteLog [current|all|YYYY-MM]</b><br>
      Deletes the log, gz and statistics files of the current month or of a given month.
      <code>all</code> deletes all files of the device including the buffer file and empties the RAM buffer of the mini card.<br>
      <code>delete &lt;name&gt;</code> alone does not delete any files (like FileLog). To remove everything: first <code>set &lt;name&gt; deleteLog all</code>, then <code>delete &lt;name&gt;</code>.</li>
    <a id="EventCollector-set-yearlyReport"></a>
    <li><b>yearlyReport [YYYY]</b><br>
      Shows a text report per month (mean/min/max or consumption) for the given year (default: current year).</li>
    <a id="EventCollector-set-clear"></a>
    <li><b>clear</b><br>
      Clears the RAM buffer of the mini card, the buffer file and the statistics cache. Log files are not touched.</li>
    <a id="EventCollector-set-saveBuffer"></a>
    <li><b>saveBuffer</b><br>
      Writes the RAM buffer of the mini card to the buffer file immediately.</li>
    <a id="EventCollector-set-archiveNow"></a>
    <li><b>archiveNow</b><br>
      Starts archiving of raw data according to <a href="#EventCollector-attr-chartRawKeepMonths">chartRawKeepMonths</a> immediately
      (one file per call, further files follow every 30 s).</li>
  </ul>
  <br>

  <a id="EventCollector-get"></a>
  <b>Get</b>
  <ul>
    <a id="EventCollector-get-logContent"></a>
    <li><b>logContent [lines] [YYYY-MM]</b><br>
      Shows the last lines (default 30, newest first) of the log file of the current or given month, also from .gz files.</li>
    <a id="EventCollector-get-chartData"></a>
    <li><b>chartData &lt;raw|hour|day|month|year&gt; &lt;YYYY-MM-DD&gt; [hours]</b><br>
      Returns the diagram data as JSON. Used internally by the frontend.</li>
    <a id="EventCollector-get-fileLogCheck"></a>
    <li><b>fileLogCheck</b><br>
      Checks the attribute <a href="#EventCollector-attr-fileLog">fileLog</a>: shows the file pattern, the files found for the current month,
      how many lines are recognised and match the watchList, and the most frequent device:reading pairs in the file.</li>
    <a id="EventCollector-get-fileLogReadings"></a>
    <li><b>fileLogReadings [FileLog device]</b><br>
      Returns the device:reading pairs found in the FileLog files as JSON. Used internally by the menu to select readings.</li>
    <a id="EventCollector-get-readings"></a>
    <li><b>readings &lt;device&gt;</b><br>
      Returns the reading names of a device. Used internally by the menu.</li>
  </ul>
  <br>

  <a id="EventCollector-readings"></a>
  <b>Readings</b>
  <ul>
    <li><b>state</b> &ndash; number of configured series</li>
    <li><b>logfile</b> &ndash; current log file (chart) or buffer file (card, gauge)</li>
    <li><b>yearlyReport_YYYY</b> &ndash; time of the last yearly report</li>
  </ul>
  <br>

  <a id="EventCollector-attr"></a>
  <b>Attributes &ndash; common</b>
  <ul>
    <a id="EventCollector-attr-watchList"></a>
    <li><b>watchList</b> &lt;device&gt;:&lt;reading&gt;[:&lt;unit&gt;[:&lt;aggregation&gt;[:&lt;label&gt;]]] ...<br>
      Series to collect, separated by spaces. The unit must not contain spaces or colons.<br>
      Aggregation for hours/days/months/years: <code>mean</code> (default, time-weighted), <code>min</code>, <code>max</code>,
      <code>last</code>, <code>sum</code> (sum of values), <code>delta</code> (meter reading &rarr; consumption).<br>
      Without unit but with aggregation: <code>device:reading::delta</code><br>
      Optional label as 5th field, underscore = space (like cardReadings). The editor always writes the aggregation:
      <code>Fridge:power:W:mean:Power_now</code>. Easiest via the label field in the editor.<br>
      The label is used in legend, header, tooltip and gauge. Without label the name follows <a href="#EventCollector-attr-seriesLabel">seriesLabel</a>.<br>
      Example: <code>attr ec watchList WZ:temperature:&deg;C Meter:energy:kWh:delta:Consumption</code></li>
    <a id="EventCollector-attr-displayMode"></a>
    <li><b>displayMode</b> card|chart|gauge<br>
      <code>card</code> (default): mini card. <code>gauge</code>: gauges. Both keep values in RAM + buffer file.
      <code>chart</code>: full diagram, monthly log files.</li>
    <a id="EventCollector-attr-logDir"></a>
    <li><b>logDir</b> &lt;directory&gt;<br>
      Directory for log, statistics and buffer files. Default: <code>logdir</code> of global, otherwise <code>./log</code>.</li>
    <a id="EventCollector-attr-interval"></a>
    <li><b>interval</b> &lt;seconds&gt;<br>
      Minimum time between two stored values, separately for each series. The first value after the interval is stored, values in between are discarded (no averaging). Default 0 = every value.</li>
    <a id="EventCollector-attr-graphWidth"></a>
    <li><b>graphWidth</b> &lt;pixels or CSS value&gt;<br>
      Width of the widget, e.g. <code>550</code> or <code>100%</code>. Default 360 (card, gauge) / 600 (chart).</li>
    <a id="EventCollector-attr-graphHeight"></a>
    <li><b>graphHeight</b> &lt;pixels&gt;<br>
      Height of the diagram area, for gauge the height of the gauges. Default 110 (card) / 150 (gauge) / 280 (chart).</li>
    <a id="EventCollector-attr-seriesColors"></a>
    <li><b>seriesColors</b> &lt;device&gt;:&lt;reading&gt;=#rrggbb[|#rrggbb] ...<br>
      Colour per series, optionally a second colour for negative values (e.g. red for import, green for feed-in) with a dotted zero line.
      Easiest via the colour picker in the menu of the detail view.<br>
      Example: <code>attr ec seriesColors Meter:power=#e53935|#43a047</code></li>
    <a id="EventCollector-attr-positiveNegativeColors"></a>
    <li><b>positiveNegativeColors</b> &lt;colour positive&gt;,&lt;colour negative&gt;<br>
      Global plus/minus colours. Card/gauge trend line: first series; diagram: all series. Ignored for series that have a negative colour in seriesColors.</li>
    <a id="EventCollector-attr-hideSeries"></a>
    <li><b>hideSeries</b> &lt;key or device&gt; ...<br>
      Hides series without removing them from the watchList. Key = device and reading joined by underscore (e.g. <code>WZ_temperature</code>) or a device name.</li>
    <a id="EventCollector-attr-seriesLabel"></a>
    <li><b>seriesLabel</b> reading|device|full<br>
      How series and cardReadings without own label are named in legend, header and tooltip (default <code>reading</code>).<br>
      <code>reading</code>: reading name only (device is added only if two devices have the same reading) &middot;
      <code>device</code>: device name only &middot; <code>full</code>: always device &middot; reading.<br>
      Applies only to series without their own label (5th field of the watchList / label field in the editor).</li>
    <a id="EventCollector-attr-echartsUrl"></a>
    <li><b>echartsUrl</b> &lt;URL&gt;<br>
      Source of the ECharts library. Default: jsDelivr CDN. For FHEM without internet copy <code>echarts.min.js</code> to <code>www/pgm2</code>
      and set e.g. <code>/fhem/pgm2/echarts.min.js</code>.</li>
    <a id="EventCollector-attr-ecDebug"></a>
    <li><b>ecDebug</b> on|off<br>
      <code>on</code> shows a small debug line (version, mode, number of series) below the widget.</li>
    <a id="EventCollector-attr-disable"></a>
    <li><b>disable</b> 0|1<br>
      Stops collecting. Display continues.</li>
    <li><b>icon</b> (standard FHEM attribute)<br>
      Shown in the title of the mini card / gauge, e.g. <code>sani_solar@yellow</code>.</li>
  </ul>
  <br>

  <b>Attributes &ndash; mini card (displayMode card)</b>
  <ul>
    <a id="EventCollector-attr-cardStyle"></a>
    <li><b>cardStyle</b> gradient|line|neon|dark|pastel|sunset|ocean|mono|glass|bars<br>
      Same styles as <a href="#EventCollector-attr-chartStyle">chartStyle</a>:<br>
      <code>gradient</code> (default) line with gradient area, <code>line</code> lines only (slightly thicker), <code>neon</code> dark background with glowing lines,
      <code>dark</code> dark background with normal colours, <code>pastel</code> pastel colours, <code>sunset</code> warm colours (orange/pink/violet),
      <code>ocean</code> blue/turquoise, <code>mono</code> shades of blue with thin lines, <code>glass</code> transparent background with border.<br>
      Additionally <code>bars</code>: all series as bars.</li>
    <a id="EventCollector-attr-cardBackground"></a>
    <li><b>cardBackground</b> on|off<br>
      Tile background of the card (default <code>off</code> = transparent, the card blends into the FHEM page). <code>on</code>: light grey tile with rounded corners.
      The styles <code>neon</code> and <code>dark</code> always keep their dark background, <code>glass</code> its border.</li>
    <a id="EventCollector-attr-cardLayout"></a>
    <li><b>cardLayout</b> stacked|side<br>
      <code>stacked</code> (default): large value on top, diagram below. <code>side</code>: title row, values listed on the left, diagram on the right.</li>
    <a id="EventCollector-attr-cardTitle"></a>
    <li><b>cardTitle</b> &lt;text&gt;<br>
      Title of the card (layout side or together with icon). Default: device name of the first series.</li>
    <a id="EventCollector-attr-cardReadings"></a>
    <li><b>cardReadings</b> &lt;device&gt;:&lt;reading&gt;[:&lt;unit&gt;[:&lt;label&gt;]] ...<br>
      Additional values shown in the card but not drawn (e.g. meter totals). Underscore in the label = space. Updated live.<br>
      Without label the name follows <a href="#EventCollector-attr-seriesLabel">seriesLabel</a>: <code>reading</code> (default) = reading, <code>device</code> = device, <code>full</code> = device &middot; reading.<br>
      Example: <code>attr ec cardReadings Meter:total_in:kWh:Total_in Meter:total_out:kWh:Total_out</code></li>
    <a id="EventCollector-attr-cardHours"></a>
    <li><b>cardHours</b> &lt;hours&gt;<br>
      Fixed time window, e.g. <code>1</code> or <code>0.5</code>. Default: automatic (window of the series with the shortest history,
      so all series use the full width). Set <a href="#EventCollector-attr-cardMaxPoints">cardMaxPoints</a> large enough.</li>
    <a id="EventCollector-attr-cardMaxPoints"></a>
    <li><b>cardMaxPoints</b> &lt;number&gt;<br>
      Number of stored values per series (default 60). Values are averaged into equal time slots before drawing, so more points do not make the line restless.</li>
    <a id="EventCollector-attr-cardBufferSaveInterval"></a>
    <li><b>cardBufferSaveInterval</b> &lt;seconds&gt;<br>
      Interval for saving the RAM buffer to the buffer file (default 300). 0 = only on shutdown.</li>
    <a id="EventCollector-attr-cardShowExtremes"></a>
    <li><b>cardShowExtremes</b> on|off<br>
      <code>on</code> shows minimum and maximum of the first series over the stored values below the large value (layout stacked only). Default off.</li>
  </ul>
  <br>

  <b>Attributes &ndash; gauge (displayMode gauge)</b>
  <ul>
    The following work like the card attributes of the same name:
    <a id="EventCollector-attr-gaugeStyle"></a><b>gaugeStyle</b> (like <a href="#EventCollector-attr-cardStyle">cardStyle</a>, without <code>bars</code>),
    <a id="EventCollector-attr-gaugeBackground"></a><b>gaugeBackground</b>, <a id="EventCollector-attr-gaugeTitle"></a><b>gaugeTitle</b>, <a id="EventCollector-attr-gaugeReadings"></a><b>gaugeReadings</b> (values below the gauges),
    <a id="EventCollector-attr-gaugeHours"></a><b>gaugeHours</b> (window of the trend line), <a id="EventCollector-attr-gaugeMaxPoints"></a><b>gaugeMaxPoints</b>, <a id="EventCollector-attr-gaugeBufferSaveInterval"></a><b>gaugeBufferSaveInterval</b>,
    <a id="EventCollector-attr-gaugeShowExtremes"></a><b>gaugeShowExtremes</b> (min/max marked on the arc).<br><br>
    <a id="EventCollector-attr-gaugeScale"></a>
    <li><b>gaugeScale</b> on | off | [&lt;min&gt; &lt;max&gt;] [&lt;preset&gt; | &lt;color&gt;,&lt;color&gt;,... | &lt;upTo&gt;:&lt;color&gt; ...]<br>
      Range and colours of the gauges (one per series, at least 120 px wide each; if space is short they wrap to the next row). Easiest via the editor in the detail view.<br>
      Not set / <code>on</code>: range and colors from the unit (&deg;C -10..40, % 0..100, ppm 400..2000, W/kW 0..highest value seen; the range grows with the values, also into negative). The arc fills from 0, negative values to the left.<br>
      Presets: <code>temp</code>, <code>humidity</code>, <code>power</code>, <code>co2</code>.<br>
      Color list separated by comma = smooth gradient from min to max. <code>upTo:color</code> = fixed sections. Colors as name or #rrggbb.<br>
      Examples:<br>
      <code>attr g1 gaugeScale 0 40 blue,green,red</code><br>
      <code>attr g1 gaugeScale 0 40 18:#1e88e5 24:#43a047 28:#fb8c00 40:#e53935</code><br>
      <code>attr g1 gaugeScale -10 40 temp</code><br>
      Separate settings per series: one entry per line (or separated by <code>|</code>), <code>device:reading=&lt;setting&gt;</code>.
      A line without <code>=</code> applies to all other series, <code>off</code> = no gauge for this series:<br>
      <code>attr g1 gaugeScale on | WZ:temperature=-10 40 temp | Meter:power=-3000 3000 red,yellow,green | WZ:battery=off</code></li>
    <a id="EventCollector-attr-gaugeTrend"></a>
    <li><b>gaugeTrend</b> on|off<br>
      Thin trend line below the gauges. Default on.</li>
  </ul>
  <br>

  <b>Attributes &ndash; diagram (displayMode chart)</b>
  <ul>
    <a id="EventCollector-attr-chartStyle"></a>
    <li><b>chartStyle</b> gradient|line|neon|dark|pastel|sunset|ocean|mono|glass<br>
      Colours, areas and background of the diagram, in all views (default <code>gradient</code>). Same styles as cardStyle:<br>
      <code>gradient</code> (default) line with gradient area, <code>line</code> lines only (slightly thicker), <code>neon</code> dark background with glowing lines,
      <code>dark</code> dark background with normal colours, <code>pastel</code> pastel colours, <code>sunset</code> warm colours (orange/pink/violet),
      <code>ocean</code> blue/turquoise, <code>mono</code> shades of blue with thin lines, <code>glass</code> transparent background with border.<br>
      Bars or stacked bars: see <a href="#EventCollector-attr-chartType">chartType</a>.</li>
    <a id="EventCollector-attr-chartDefaultView"></a>
    <li><b>chartDefaultView</b> raw|hour|day|month|year<br>
      View on first opening (default <code>raw</code> = history). Afterwards the browser remembers the last chosen view.</li>
    <a id="EventCollector-attr-chartHours"></a>
    <li><b>chartHours</b> &lt;hours&gt;<br>
      Time window of the history view for today, e.g. <code>2</code>, <code>4</code> or <code>48</code> (default 24, max. 168 = 7 days).
      Can also be changed in the diagram: click on &quot;Last 24 h&quot;; the browser remembers the choice.</li>
    <a id="EventCollector-attr-chartType"></a>
    <li><b>chartType</b> auto|line|bar|stacked<br>
      Diagram type for hours/days/months/years. <code>auto</code> (default): series with aggregation <code>delta</code>/<code>sum</code> as bars, all others as lines.
      <code>line</code>: all series as lines. <code>bar</code>: all series as bars side by side. <code>stacked</code>: all series as stacked bars
      (per y axis, e.g. consumption of several meters). The history view always shows lines (see chartLineMode).</li>
    <a id="EventCollector-attr-chartLineMode"></a>
    <li><b>chartLineMode</b> step|line|smooth<br>
      Line type. In the history view: <code>step</code> (default) shows the value valid until the next event, <code>line</code> connects points directly, <code>smooth</code> rounds the line.
      In hours/days/months/years only <code>smooth</code> has an effect (rounded lines); bars are not affected.</li>
    <a id="EventCollector-attr-chartGridLines"></a>
    <li><b>chartGridLines</b> none|x|y|both<br>
      Grid lines (default <code>y</code>).</li>
    <a id="EventCollector-attr-chartShowHeaderValues"></a>
    <li><b>chartShowHeaderValues</b> top|left|right|off<br>
      Position of the current values: <code>top</code> (default) above the diagram, <code>left</code> / <code>right</code> listed beside the diagram, <code>off</code> hidden.
      With <code>left</code>/<code>right</code> the list moves above/below the diagram automatically on narrow screens.</li>
    <a id="EventCollector-attr-chartMinMaxBand"></a>
    <li><b>chartMinMaxBand</b> on|off<br>
      Shows a min/max band around mean values in hours/days/months/years (default on).</li>
    <a id="EventCollector-attr-chartRawKeepMonths"></a>
    <li><b>chartRawKeepMonths</b> &lt;months&gt;<br>
      Archives raw data older than the given number of months (default: off). Days/months/years stay available through the statistics files.
      Runs daily from 03:00, one file every 30 s, see also <a href="#EventCollector-set-archiveNow">archiveNow</a>.
      Raw data is only touched if the statistics file of that month exists.</li>
    <a id="EventCollector-attr-chartRawArchive"></a>
    <li><b>chartRawArchive</b> gzip|delete<br>
      <code>gzip</code> (default): pack to .log.gz, history and hours remain readable (slower).
      <code>delete</code>: delete raw data, history and hours are no longer available for these months.</li>
    <a id="EventCollector-attr-fileLog"></a>
    <li><b>fileLog</b> &lt;FileLog device&gt;<br>
      Reads the diagram data from the files of an existing FileLog instead of the own log files. Not set (default): the module collects and stores its own data as before.<br>
      With <code>fileLog</code> the module writes <b>no</b> raw data itself and never changes or deletes FileLog files; the FileLog keeps running as usual.
      Live updates of the diagram still work. File patterns of the FileLog may be monthly, daily or yearly (<code>%Y-%m</code>, <code>%Y-%m-%d</code>, <code>%Y</code>).
      Lines <code>&lt;device&gt; &lt;reading&gt;: &lt;value&gt;</code> and state lines without reading (<code>&lt;device&gt; on</code>, series <code>device:state</code>) are read.<br>
      The statistics cache is dropped when the attribute is set or removed, so the diagram is rebuilt from the new source.
      <a href="#EventCollector-attr-chartRawKeepMonths">chartRawKeepMonths</a> and <a href="#EventCollector-set-archiveNow">archiveNow</a> are not used,
      <a href="#EventCollector-set-deleteLog">deleteLog</a> only removes the statistics cache.
      Only for displayMode <code>chart</code>.<br>
      In the detail view, choosing <i>Chart</i> on a new device asks whether the module collects itself or reads a FileLog (drop-down of the defined FileLogs);
      the menu below the diagram then offers the readings found in the file for selection.
      Reading the files is incremental: the start of each month in the file is remembered, only new lines are read afterwards.<br>
      Example: <code>attr myChart fileLog FileLog_Temp</code></li>
  </ul>
  <br>

  <b>Files</b> (in logDir)
  <ul>
    <li><code>&lt;name&gt;-YYYY-MM.log</code> &ndash; raw values (chart), one line per value, FileLog compatible</li>
    <li><code>&lt;name&gt;-YYYY-MM.log.gz</code> &ndash; archived raw values</li>
    <li><code>&lt;name&gt;.stats.json</code> &ndash; daily values of all completed months (one file)</li>
    <li><code>&lt;name&gt;.live.json</code> &ndash; fileLog only: interim state of the current month incl. read positions, so a restart does not re-read the log</li>
    <li><code>&lt;name&gt;-buffer.json</code> &ndash; buffer of card / gauge</li>
  </ul>
  On <code>rename</code> all these files are renamed to the new device name. <code>delete</code> keeps them (see <a href="#EventCollector-set-deleteLog">deleteLog</a>).
</ul>

=end html

=begin html_DE

<a id="EventCollector"></a>
<h3>EventCollector</h3>
<ul>
  Sammelt numerische Events beliebiger Devices und zeigt sie als ECharts-Diagramm in FHEMWEB an.<br>
  Drei Anzeigearten (Attribut <a href="#EventCollector-attr-displayMode">displayMode</a>):
  <ul>
    <li><b>card</b> &ndash; Mini-Card mit Live-Kurve.
        Werte liegen im RAM und werden in einer kleinen JSON-Bufferdatei gesichert. Keine Readings, keine Event-Flut.</li>
    <li><b>gauge</b> &ndash; ein Rundinstrument je Serie (bei wenig Platz in mehreren Zeilen), optional mit d&uuml;nner Verlaufslinie. Speicherung wie card.</li>
    <li><b>chart</b> &ndash; vollst&auml;ndiges Diagramm mit den Buttons <i>Verlauf / Stunden / Tage / Monate / Jahre</i>.
        Werte werden in Monats-Logdateien geschrieben, Auswertungen in Monats-Statistikdateien.</li>
  </ul>
  <br>
  <b>Umgang mit den Daten</b>
  <ul>
    <li>Alle Serien liegen auf einer echten Zeitachse &ndash; Events verschiedener Devices m&uuml;ssen nicht gleichzeitig kommen.</li>
    <li>Ein Wert gilt bis zum n&auml;chsten Event (FHEM sendet meist nur bei &Auml;nderung). Es werden keine k&uuml;nstlichen Nullen eingef&uuml;gt.</li>
    <li>Mittelwerte sind zeitgewichtet. Z&auml;hler (Aggregation <code>delta</code>) werden in Verbrauch pro Zeitraum umgerechnet;
        ein sinkender Wert gilt als neuer Z&auml;hlerzyklus. Zeitr&auml;ume ohne Event z&auml;hlen als 0.</li>
    <li>Nicht-numerische Werte: <code>on/off, open/closed, true/false, yes/no, present/absent</code> werden zu 1/0.
        Werte mit Einheit (z.B. <code>21.5 &deg;C</code>) werden erkannt.</li>
  </ul>
  <br>

  <a id="EventCollector-define"></a>
  <b>Define</b>
  <ul>
    <code>define &lt;name&gt; EventCollector [card|chart|gauge]</code><br>
    Die Angabe setzt <a href="#EventCollector-attr-displayMode">displayMode</a>.
    Ohne Angabe fragt die Detailansicht einmalig, was angezeigt werden soll.<br>
    Danach das Attribut <a href="#EventCollector-attr-watchList">watchList</a> setzen oder das Men&uuml; unter dem Diagramm in der Detailansicht verwenden.<br>
    Die Attributliste zeigt nur die gemeinsamen Attribute und die der aktuellen Anzeigeart:
    <code>card</code> die card*-, <code>gauge</code> die gauge*-, <code>chart</code> die chart*-Attribute.
    Bereits gesetzte Attribute anderer Anzeigearten bleiben erhalten.
  </ul>
  <br>

  <a id="EventCollector-set"></a>
  <b>Set</b>
  <ul>
    <a id="EventCollector-set-deleteLog"></a>
    <li><b>deleteLog [current|all|YYYY-MM]</b><br>
      L&ouml;scht Log-, gz- und Statistikdateien des aktuellen oder eines bestimmten Monats.
      <code>all</code> l&ouml;scht alle Dateien des Ger&auml;ts inklusive Bufferdatei und leert den RAM-Puffer der Mini-Card.<br>
      <code>delete &lt;name&gt;</code> allein l&ouml;scht keine Dateien (wie FileLog). Alles entfernen: erst <code>set &lt;name&gt; deleteLog all</code>, dann <code>delete &lt;name&gt;</code>.</li>
    <a id="EventCollector-set-yearlyReport"></a>
    <li><b>yearlyReport [YYYY]</b><br>
      Zeigt einen Textbericht pro Monat (Mittel/Min/Max bzw. Verbrauch) f&uuml;r das angegebene Jahr (Standard: aktuelles Jahr).</li>
    <a id="EventCollector-set-clear"></a>
    <li><b>clear</b><br>
      Leert den RAM-Puffer der Mini-Card, die Bufferdatei und den Statistik-Zwischenspeicher. Logdateien bleiben unber&uuml;hrt.</li>
    <a id="EventCollector-set-saveBuffer"></a>
    <li><b>saveBuffer</b><br>
      Schreibt den RAM-Puffer der Mini-Card sofort in die Bufferdatei.</li>
    <a id="EventCollector-set-archiveNow"></a>
    <li><b>archiveNow</b><br>
      Startet die Archivierung der Rohdaten gem&auml;&szlig; <a href="#EventCollector-attr-chartRawKeepMonths">chartRawKeepMonths</a> sofort
      (eine Datei pro Aufruf, weitere folgen alle 30 s).</li>
  </ul>
  <br>

  <a id="EventCollector-get"></a>
  <b>Get</b>
  <ul>
    <a id="EventCollector-get-logContent"></a>
    <li><b>logContent [Zeilen] [YYYY-MM]</b><br>
      Zeigt die letzten Zeilen (Standard 30, neueste oben) der Logdatei des aktuellen oder angegebenen Monats, auch aus .gz-Dateien.</li>
    <a id="EventCollector-get-chartData"></a>
    <li><b>chartData &lt;raw|hour|day|month|year&gt; &lt;YYYY-MM-DD&gt; [Stunden]</b><br>
      Liefert die Diagrammdaten als JSON. Wird intern vom Frontend verwendet.</li>
    <a id="EventCollector-get-fileLogCheck"></a>
    <li><b>fileLogCheck</b><br>
      Pr&uuml;ft das Attribut <a href="#EventCollector-attr-fileLog">fileLog</a>: zeigt das Dateimuster, die gefundenen Dateien des aktuellen Monats,
      wie viele Zeilen erkannt werden und zur watchList passen, und die h&auml;ufigsten device:reading-Paare in der Datei.</li>
    <a id="EventCollector-get-fileLogReadings"></a>
    <li><b>fileLogReadings [FileLog-Device]</b><br>
      Liefert die in den FileLog-Dateien gefundenen device:reading-Paare als JSON. Wird intern vom Men&uuml; zur Auswahl der Readings verwendet.</li>
    <a id="EventCollector-get-readings"></a>
    <li><b>readings &lt;Device&gt;</b><br>
      Liefert die Reading-Namen eines Devices. Wird intern vom Men&uuml; verwendet.</li>
  </ul>
  <br>

  <a id="EventCollector-readings"></a>
  <b>Readings</b>
  <ul>
    <li><b>state</b> &ndash; Anzahl der konfigurierten Serien</li>
    <li><b>logfile</b> &ndash; aktuelle Logdatei (chart) bzw. Bufferdatei (card, gauge)</li>
    <li><b>yearlyReport_YYYY</b> &ndash; Zeitpunkt des letzten Jahresberichts</li>
  </ul>
  <br>

  <a id="EventCollector-attr"></a>
  <b>Attribute &ndash; gemeinsam</b>
  <ul>
    <a id="EventCollector-attr-watchList"></a>
    <li><b>watchList</b> &lt;Device&gt;:&lt;Reading&gt;[:&lt;Einheit&gt;[:&lt;Aggregation&gt;[:&lt;Beschriftung&gt;]]] ...<br>
      Zu sammelnde Serien, durch Leerzeichen getrennt. Die Einheit darf keine Leerzeichen oder Doppelpunkte enthalten.<br>
      Aggregation f&uuml;r Stunden/Tage/Monate/Jahre: <code>mean</code> (Standard, zeitgewichtet), <code>min</code>, <code>max</code>,
      <code>last</code>, <code>sum</code> (Summe der Werte), <code>delta</code> (Z&auml;hlerstand &rarr; Verbrauch).<br>
      Ohne Einheit, aber mit Aggregation: <code>Device:Reading::delta</code><br>
      Optionale Beschriftung als 5. Feld, Unterstrich = Leerzeichen (wie bei cardReadings). Der Editor schreibt die Aggregation immer mit:
      <code>Kuehlschrank:power:W:mean:Leistung_jetzt</code>. Am einfachsten &uuml;ber das Feld Beschriftung im Editor.<br>
      Die Beschriftung erscheint in Legende, Kopfzeile, Tooltip und Gauge. Ohne Beschriftung richtet sich der Name nach <a href="#EventCollector-attr-seriesLabel">seriesLabel</a>.<br>
      Beispiel: <code>attr ec watchList WZ:temperature:&deg;C Zaehler:energy:kWh:delta:Verbrauch</code></li>
    <a id="EventCollector-attr-displayMode"></a>
    <li><b>displayMode</b> card|chart|gauge<br>
      <code>card</code> (Standard): Mini-Card. <code>gauge</code>: Rundinstrumente. Beide speichern im RAM + Bufferdatei.
      <code>chart</code>: vollst&auml;ndiges Diagramm, Monats-Logdateien.</li>
    <a id="EventCollector-attr-logDir"></a>
    <li><b>logDir</b> &lt;Verzeichnis&gt;<br>
      Verzeichnis f&uuml;r Log-, Statistik- und Bufferdateien. Standard: <code>logdir</code> von global, sonst <code>./log</code>.</li>
    <a id="EventCollector-attr-interval"></a>
    <li><b>interval</b> &lt;Sekunden&gt;<br>
      Mindestabstand zwischen zwei gespeicherten Werten, f&uuml;r jede Serie getrennt. Gespeichert wird der erste Wert nach Ablauf, Werte dazwischen werden verworfen (keine Mittelung). Standard 0 = jeder Wert.</li>
    <a id="EventCollector-attr-graphWidth"></a>
    <li><b>graphWidth</b> &lt;Pixel oder CSS-Wert&gt;<br>
      Breite des Widgets, z.B. <code>550</code> oder <code>100%</code>. Standard 360 (card, gauge) / 600 (chart).</li>
    <a id="EventCollector-attr-graphHeight"></a>
    <li><b>graphHeight</b> &lt;Pixel&gt;<br>
      H&ouml;he des Diagrammbereichs, bei gauge die H&ouml;he der Instrumente. Standard 110 (card) / 150 (gauge) / 280 (chart).</li>
    <a id="EventCollector-attr-seriesColors"></a>
    <li><b>seriesColors</b> &lt;Device&gt;:&lt;Reading&gt;=#rrggbb[|#rrggbb] ...<br>
      Farbe pro Serie, optional eine zweite Farbe f&uuml;r negative Werte (z.B. rot f&uuml;r Bezug, gr&uuml;n f&uuml;r Einspeisung) mit gepunkteter Nulllinie.
      Am einfachsten &uuml;ber den Farbw&auml;hler im Men&uuml; der Detailansicht.<br>
      Beispiel: <code>attr ec seriesColors Zaehler:power=#e53935|#43a047</code></li>
    <a id="EventCollector-attr-positiveNegativeColors"></a>
    <li><b>positiveNegativeColors</b> &lt;Farbe positiv&gt;,&lt;Farbe negativ&gt;<br>
      Globale Plus/Minus-Farben. Card/Gauge-Verlaufslinie: erste Serie; Diagramm: alle Serien. Wird ignoriert f&uuml;r Serien, die in seriesColors eine Negativ-Farbe haben.</li>
    <a id="EventCollector-attr-hideSeries"></a>
    <li><b>hideSeries</b> &lt;Schl&uuml;ssel oder Device&gt; ...<br>
      Blendet Serien aus, ohne sie aus der watchList zu entfernen. Schl&uuml;ssel = Device und Reading mit Unterstrich verbunden (z.B. <code>WZ_temperature</code>) oder ein Device-Name.</li>
    <a id="EventCollector-attr-seriesLabel"></a>
    <li><b>seriesLabel</b> reading|device|full<br>
      Benennung der Serien und cardReadings ohne eigene Beschriftung in Legende, Kopfzeile und Tooltip (Standard <code>reading</code>).<br>
      <code>reading</code>: nur der Readingname (Ger&auml;t wird nur erg&auml;nzt, wenn zwei Ger&auml;te dasselbe Reading haben) &middot;
      <code>device</code>: nur der Ger&auml;tename &middot; <code>full</code>: immer Ger&auml;t &middot; Reading.<br>
      Gilt nur f&uuml;r Serien ohne eigene Beschriftung (5. Feld der watchList / Feld Beschriftung im Editor).</li>
    <a id="EventCollector-attr-echartsUrl"></a>
    <li><b>echartsUrl</b> &lt;URL&gt;<br>
      Quelle der ECharts-Bibliothek. Standard: jsDelivr-CDN. F&uuml;r FHEM ohne Internet <code>echarts.min.js</code> nach <code>www/pgm2</code> kopieren
      und z.B. <code>/fhem/pgm2/echarts.min.js</code> setzen.</li>
    <a id="EventCollector-attr-ecDebug"></a>
    <li><b>ecDebug</b> on|off<br>
      <code>on</code> zeigt unter dem Widget eine kleine Debug-Zeile (Version, Modus, Anzahl Serien).</li>
    <a id="EventCollector-attr-disable"></a>
    <li><b>disable</b> 0|1<br>
      Stoppt das Sammeln. Die Anzeige bleibt.</li>
    <li><b>icon</b> (Standard-FHEM-Attribut)<br>
      Wird im Titel der Mini-Card / Gauge angezeigt, z.B. <code>sani_solar@yellow</code>.</li>
  </ul>
  <br>

  <b>Attribute &ndash; Mini-Card (displayMode card)</b>
  <ul>
    <a id="EventCollector-attr-cardStyle"></a>
    <li><b>cardStyle</b> gradient|line|neon|dark|pastel|sunset|ocean|mono|glass|bars<br>
      Dieselben Stile wie <a href="#EventCollector-attr-chartStyle">chartStyle</a>:<br>
      <code>gradient</code> (Standard) Linie mit Farbverlauf, <code>line</code> nur Linien (etwas kr&auml;ftiger), <code>neon</code> dunkler Hintergrund mit leuchtenden Linien,
      <code>dark</code> dunkler Hintergrund mit normalen Farben, <code>pastel</code> Pastellfarben, <code>sunset</code> warme Farben (Orange/Pink/Violett),
      <code>ocean</code> Blau/T&uuml;rkis, <code>mono</code> Blaut&ouml;ne mit d&uuml;nnen Linien, <code>glass</code> transparenter Hintergrund mit Rahmen.<br>
      Zus&auml;tzlich <code>bars</code>: alle Serien als Balken.</li>
    <a id="EventCollector-attr-cardBackground"></a>
    <li><b>cardBackground</b> on|off<br>
      Kachel-Hintergrund der Karte (Standard <code>off</code> = transparent, die Karte f&uuml;gt sich in die FHEM-Seite ein). <code>on</code>: hellgraue Kachel mit runden Ecken.
      Die Stile <code>neon</code> und <code>dark</code> behalten immer ihren dunklen Hintergrund, <code>glass</code> seinen Rahmen.</li>
    <a id="EventCollector-attr-cardLayout"></a>
    <li><b>cardLayout</b> stacked|side<br>
      <code>stacked</code> (Standard): gro&szlig;er Wert oben, Diagramm darunter. <code>side</code>: Titelzeile, Werte links untereinander, Diagramm rechts.</li>
    <a id="EventCollector-attr-cardTitle"></a>
    <li><b>cardTitle</b> &lt;Text&gt;<br>
      Titel der Karte (Layout side oder zusammen mit icon). Standard: Device-Name der ersten Serie.</li>
    <a id="EventCollector-attr-cardReadings"></a>
    <li><b>cardReadings</b> &lt;Device&gt;:&lt;Reading&gt;[:&lt;Einheit&gt;[:&lt;Beschriftung&gt;]] ...<br>
      Zus&auml;tzliche Werte, die in der Karte angezeigt, aber nicht gezeichnet werden (z.B. Z&auml;hlerst&auml;nde). Unterstrich in der Beschriftung = Leerzeichen. Werden live aktualisiert.<br>
      Ohne Beschriftung richtet sich der Name nach <a href="#EventCollector-attr-seriesLabel">seriesLabel</a>: <code>reading</code> (Standard) = Reading, <code>device</code> = Ger&auml;t, <code>full</code> = Ger&auml;t &middot; Reading.<br>
      Beispiel: <code>attr ec cardReadings Zaehler:total_in:kWh:Total_in Zaehler:total_out:kWh:Total_out</code></li>
    <a id="EventCollector-attr-cardHours"></a>
    <li><b>cardHours</b> &lt;Stunden&gt;<br>
      Festes Zeitfenster, z.B. <code>1</code> oder <code>0.5</code>. Standard: automatisch (Fenster der Serie mit der k&uuml;rzesten Historie,
      damit alle Serien die volle Breite nutzen). <a href="#EventCollector-attr-cardMaxPoints">cardMaxPoints</a> ausreichend gro&szlig; w&auml;hlen.</li>
    <a id="EventCollector-attr-cardMaxPoints"></a>
    <li><b>cardMaxPoints</b> &lt;Anzahl&gt;<br>
      Anzahl gespeicherter Werte pro Serie (Standard 60). Vor dem Zeichnen wird in gleich breite Zeitabschnitte gemittelt, mehr Punkte machen die Linie also nicht unruhiger.</li>
    <a id="EventCollector-attr-cardBufferSaveInterval"></a>
    <li><b>cardBufferSaveInterval</b> &lt;Sekunden&gt;<br>
      Intervall f&uuml;r das Sichern des RAM-Puffers in die Bufferdatei (Standard 300). 0 = nur beim Shutdown.</li>
    <a id="EventCollector-attr-cardShowExtremes"></a>
    <li><b>cardShowExtremes</b> on|off<br>
      <code>on</code> zeigt Minimum und Maximum der ersten Serie &uuml;ber die gespeicherten Werte unter dem gro&szlig;en Wert (nur Layout stacked). Standard off.</li>
  </ul>
  <br>

  <b>Attribute &ndash; Gauge (displayMode gauge)</b>
  <ul>
    Wie die gleichnamigen card-Attribute wirken:
    <a id="EventCollector-attr-gaugeStyle"></a><b>gaugeStyle</b> (wie <a href="#EventCollector-attr-cardStyle">cardStyle</a>, ohne <code>bars</code>),
    <a id="EventCollector-attr-gaugeBackground"></a><b>gaugeBackground</b>, <a id="EventCollector-attr-gaugeTitle"></a><b>gaugeTitle</b>, <a id="EventCollector-attr-gaugeReadings"></a><b>gaugeReadings</b> (Werte unter den Instrumenten),
    <a id="EventCollector-attr-gaugeHours"></a><b>gaugeHours</b> (Zeitfenster der Verlaufslinie), <a id="EventCollector-attr-gaugeMaxPoints"></a><b>gaugeMaxPoints</b>, <a id="EventCollector-attr-gaugeBufferSaveInterval"></a><b>gaugeBufferSaveInterval</b>,
    <a id="EventCollector-attr-gaugeShowExtremes"></a><b>gaugeShowExtremes</b> (Min/Max am Bogen markiert).<br><br>
    <a id="EventCollector-attr-gaugeScale"></a>
    <li><b>gaugeScale</b> on | off | [&lt;min&gt; &lt;max&gt;] [&lt;vorlage&gt; | &lt;farbe&gt;,&lt;farbe&gt;,... | &lt;bis&gt;:&lt;farbe&gt; ...]<br>
      Bereich und Farben der Instrumente (eins je Serie, je mindestens 120 px breit; bei wenig Platz rutschen sie in die n&auml;chste Zeile). Am einfachsten &uuml;ber den Editor in der Detailansicht.<br>
      Nicht gesetzt / <code>on</code>: Bereich und Farben aus der Einheit (&deg;C -10..40, % 0..100, ppm 400..2000, W/kW 0..h&ouml;chster gesehener Wert; der Bereich w&auml;chst mit den Werten, auch ins Negative). Der Bogen f&uuml;llt ab 0, negative Werte nach links.<br>
      Vorlagen: <code>temp</code>, <code>humidity</code>, <code>power</code>, <code>co2</code>.<br>
      Farbliste mit Komma = flie&szlig;ender Verlauf von Min nach Max. <code>bis:farbe</code> = feste Abschnitte. Farben als Name oder #rrggbb.<br>
      Beispiele:<br>
      <code>attr g1 gaugeScale 0 40 blue,green,red</code><br>
      <code>attr g1 gaugeScale 0 40 18:#1e88e5 24:#43a047 28:#fb8c00 40:#e53935</code><br>
      <code>attr g1 gaugeScale -10 40 temp</code><br>
      Eigene Einstellungen je Serie: ein Eintrag pro Zeile (oder mit <code>|</code> getrennt), <code>device:reading=&lt;einstellung&gt;</code>.
      Eine Zeile ohne <code>=</code> gilt f&uuml;r alle &uuml;brigen Serien, <code>off</code> = keine Gauge f&uuml;r diese Serie:<br>
      <code>attr g1 gaugeScale on | WZ:temperature=-10 40 temp | Zaehler:power=-3000 3000 red,yellow,green | WZ:battery=off</code></li>
    <a id="EventCollector-attr-gaugeTrend"></a>
    <li><b>gaugeTrend</b> on|off<br>
      D&uuml;nne Verlaufslinie unter den Instrumenten. Standard on.</li>
  </ul>
  <br>

  <b>Attribute &ndash; Diagramm (displayMode chart)</b>
  <ul>
    <a id="EventCollector-attr-chartStyle"></a>
    <li><b>chartStyle</b> gradient|line|neon|dark|pastel|sunset|ocean|mono|glass<br>
      Farben, Fl&auml;chen und Hintergrund des Diagramms, in allen Ansichten (Standard <code>gradient</code>). Dieselben Stile wie cardStyle:<br>
      <code>gradient</code> (Standard) Linie mit Farbverlauf, <code>line</code> nur Linien (etwas kr&auml;ftiger), <code>neon</code> dunkler Hintergrund mit leuchtenden Linien,
      <code>dark</code> dunkler Hintergrund mit normalen Farben, <code>pastel</code> Pastellfarben, <code>sunset</code> warme Farben (Orange/Pink/Violett),
      <code>ocean</code> Blau/T&uuml;rkis, <code>mono</code> Blaut&ouml;ne mit d&uuml;nnen Linien, <code>glass</code> transparenter Hintergrund mit Rahmen.<br>
      Balken oder gestapelte Balken: siehe <a href="#EventCollector-attr-chartType">chartType</a>.</li>
    <a id="EventCollector-attr-chartDefaultView"></a>
    <li><b>chartDefaultView</b> raw|hour|day|month|year<br>
      Ansicht beim ersten &Ouml;ffnen (Standard <code>raw</code> = Verlauf). Danach merkt sich der Browser die zuletzt gew&auml;hlte Ansicht.</li>
    <a id="EventCollector-attr-chartHours"></a>
    <li><b>chartHours</b> &lt;Stunden&gt;<br>
      Zeitfenster der Verlaufsansicht f&uuml;r heute, z.B. <code>2</code>, <code>4</code> oder <code>48</code> (Standard 24, max. 168 = 7 Tage).
      Auch direkt im Diagramm umschaltbar: auf &bdquo;Letzte 24 h&ldquo; klicken; der Browser merkt sich die Auswahl.</li>
    <a id="EventCollector-attr-chartType"></a>
    <li><b>chartType</b> auto|line|bar|stacked<br>
      Diagrammart f&uuml;r Stunden/Tage/Monate/Jahre. <code>auto</code> (Standard): Serien mit Aggregation <code>delta</code>/<code>sum</code> als Balken, alle anderen als Linie.
      <code>line</code>: alle Serien als Linie. <code>bar</code>: alle Serien als Balken nebeneinander. <code>stacked</code>: alle Serien als gestapelte Balken
      (je Y-Achse, z.B. Verbrauch mehrerer Z&auml;hler). Die Verlaufsansicht zeigt immer Linien (siehe chartLineMode).</li>
    <a id="EventCollector-attr-chartLineMode"></a>
    <li><b>chartLineMode</b> step|line|smooth<br>
      Linienart. Im Verlauf: <code>step</code> (Standard) zeigt den Wert, der bis zum n&auml;chsten Event gilt, <code>line</code> verbindet die Punkte direkt, <code>smooth</code> rundet die Linie.
      In Stunden/Tagen/Monaten/Jahren wirkt nur <code>smooth</code> (gerundete Linien); Balken sind nicht betroffen.</li>
    <a id="EventCollector-attr-chartGridLines"></a>
    <li><b>chartGridLines</b> none|x|y|both<br>
      Gitterlinien (Standard <code>y</code>).</li>
    <a id="EventCollector-attr-chartShowHeaderValues"></a>
    <li><b>chartShowHeaderValues</b> top|left|right|off<br>
      Position der aktuellen Werte: <code>top</code> (Standard) &uuml;ber dem Diagramm, <code>left</code> / <code>right</code> untereinander neben dem Diagramm, <code>off</code> ausgeblendet.
      Bei <code>left</code>/<code>right</code> rutscht die Liste auf schmalen Bildschirmen automatisch &uuml;ber bzw. unter das Diagramm.</li>
    <a id="EventCollector-attr-chartMinMaxBand"></a>
    <li><b>chartMinMaxBand</b> on|off<br>
      Zeigt bei Mittelwerten in Stunden/Tagen/Monaten/Jahren ein Min/Max-Band (Standard on).</li>
    <a id="EventCollector-attr-chartRawKeepMonths"></a>
    <li><b>chartRawKeepMonths</b> &lt;Monate&gt;<br>
      Archiviert Rohdaten, die &auml;lter als die angegebene Anzahl Monate sind (Standard: aus). Tage/Monate/Jahre bleiben &uuml;ber die Statistikdateien verf&uuml;gbar.
      L&auml;uft t&auml;glich ab 03:00 Uhr, eine Datei alle 30 s, siehe auch <a href="#EventCollector-set-archiveNow">archiveNow</a>.
      Rohdaten werden nur angefasst, wenn die Statistikdatei des Monats existiert.</li>
    <a id="EventCollector-attr-chartRawArchive"></a>
    <li><b>chartRawArchive</b> gzip|delete<br>
      <code>gzip</code> (Standard): zu .log.gz packen, Verlauf und Stunden bleiben lesbar (langsamer).
      <code>delete</code>: Rohdaten l&ouml;schen, Verlauf und Stunden sind f&uuml;r diese Monate nicht mehr verf&uuml;gbar.</li>
    <a id="EventCollector-attr-fileLog"></a>
    <li><b>fileLog</b> &lt;FileLog-Device&gt;<br>
      Liest die Diagrammdaten aus den Dateien eines vorhandenen FileLogs statt aus den eigenen Logdateien. Nicht gesetzt (Standard): das Modul sammelt und speichert wie bisher selbst.<br>
      Mit <code>fileLog</code> schreibt das Modul <b>keine</b> Rohdaten selbst und &auml;ndert oder l&ouml;scht nie FileLog-Dateien; das FileLog l&auml;uft wie gewohnt weiter.
      Live-Aktualisierung des Diagramms funktioniert weiterhin. Das Dateimuster des FileLogs darf monatlich, t&auml;glich oder j&auml;hrlich sein (<code>%Y-%m</code>, <code>%Y-%m-%d</code>, <code>%Y</code>).
      Gelesen werden Zeilen <code>&lt;Device&gt; &lt;Reading&gt;: &lt;Wert&gt;</code> und state-Zeilen ohne Reading (<code>&lt;Device&gt; on</code>, Serie <code>device:state</code>).<br>
      Beim Setzen oder Entfernen wird der Statistik-Cache verworfen, das Diagramm baut sich aus der neuen Quelle neu auf.
      <a href="#EventCollector-attr-chartRawKeepMonths">chartRawKeepMonths</a> und <a href="#EventCollector-set-archiveNow">archiveNow</a> werden nicht verwendet,
      <a href="#EventCollector-set-deleteLog">deleteLog</a> l&ouml;scht nur den Statistik-Cache.
      Nur f&uuml;r displayMode <code>chart</code>.<br>
      In der Detailansicht fragt ein neues Device bei <i>Chart</i>, ob das Modul selbst sammelt oder ein FileLog gelesen wird (Auswahl der definierten FileLogs);
      das Men&uuml; unter dem Diagramm bietet danach die in der Datei gefundenen Readings zur Auswahl an.
      Das Lesen geht schrittweise: der Beginn jedes Monats in der Datei wird gemerkt, danach werden nur neue Zeilen gelesen.<br>
      Beispiel: <code>attr myChart fileLog FileLog_Temp</code></li>
  </ul>
  <br>

  <b>Dateien</b> (in logDir)
  <ul>
    <li><code>&lt;name&gt;-YYYY-MM.log</code> &ndash; Rohwerte (chart), eine Zeile pro Wert, FileLog-kompatibel</li>
    <li><code>&lt;name&gt;-YYYY-MM.log.gz</code> &ndash; archivierte Rohwerte</li>
    <li><code>&lt;name&gt;.stats.json</code> &ndash; Tageswerte aller abgeschlossenen Monate (eine Datei)</li>
    <li><code>&lt;name&gt;.live.json</code> &ndash; nur fileLog: Zwischenstand des laufenden Monats inkl. Leseposition, damit ein Neustart nicht neu einlesen muss</li>
    <li><code>&lt;name&gt;-buffer.json</code> &ndash; Puffer von card / gauge</li>
  </ul>
  Bei <code>rename</code> werden alle diese Dateien auf den neuen Ger&auml;tenamen umbenannt. <code>delete</code> l&auml;sst sie stehen (siehe <a href="#EventCollector-set-deleteLog">deleteLog</a>).
</ul>

=end html_DE

=cut
