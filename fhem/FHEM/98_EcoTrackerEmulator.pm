#############################################
# $Id$
#
# This file is part of fhem.
#
# Fhem is free software: you can redistribute it and/or modify
# it under the terms of the GNU General Public License as published by
# the Free Software Foundation, either version 2 of the License, or
# (at your option) any later version.
# Fhem is distributed in the hope that it will be useful,
# but WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
# GNU General Public License for more details.
#
# You should have received a copy of the GNU General Public License
# along with fhem.  If not, see <http://www.gnu.org/licenses/>.
#
##############################################

# ============================================================
# Version: v0.3.4
#
# Changelog
# v0.3.4 (2026-12-30)
#   - Neu: Attribut factorEnergy, Umrechnungsfaktor fuer beide
#     Energiezaehler (Messwert * Faktor = kWh, Vorgabe 1). Fuer Zaehler,
#     die Wh liefern: 0.001
#
# v0.3.3 (2026-12-30)
#   - port, serial, productid und serviceName wirken jetzt auch im
#     laufenden Betrieb sofort, "set restart" ist dafuer nicht mehr
#     noetig. Das gilt auch beim Anlegen ueber "Raw definition".
#   - Nach define/modify startet der Server leicht verzoegert, damit
#     direkt folgende Attribute beruecksichtigt werden. Ein belegter
#     Port steht dann in state und im Log statt als Fehler des define.
#   - Ungueltiger port wird beim Setzen des Attributs abgelehnt
#
# v0.3.2 (2026-12-30)
#   - agePower: Fehlt der Zeitstempel eines Leistungs-Readings, ist das
#     Alter unbekannt. Statt 0 ms (= frisch) zu melden, wird die Anfrage
#     mit 503 beantwortet und state auf "source data unavailable" gesetzt.
#   - mDNS-Ankuendigung wird jede Minute geprueft und bei Bedarf neu
#     gestartet, auch wenn beim Start noch keine IP-Adresse vorhanden war.
#     Bei wiederholtem Fehlschlag waechst der Abstand bis auf 1 Stunde.
#     Das Internal MDNS zeigt den Zustand.
#   - mDNS-Prozess wird beim Beenden von FHEM ebenfalls beendet
#   - Commandref (deutsch und englisch)
#
# v0.3.1 (2026-12-30)
#   - Beim FHEM-Start werden HTTP-Server und mDNS erst gestartet, wenn
#     die Konfiguration vollstaendig gelesen ist. Die Attribute port,
#     serial, productid und serviceName wirken damit ohne "set restart".
#   - Client-Verbindungen ohne Anfrage werden nach 15 bis 20 Sekunden
#     geschlossen (wie mit "Keep-Alive: timeout=15" angekuendigt).
#   - state zeigt "source data unavailable", solange Anfragen mangels
#     Messwerten mit 503 beantwortet werden.
#   - Keine Perl-Warnung mehr, wenn bei offener Client-Verbindung ein
#     Device geloescht wird.
#
# v0.3.0 Damian (2026-11-06)
#   - Client-Sockets mit FHEM-kompatibler ReadFn registrieren;
#     ReadyFn wurde von FHEM nicht aufgerufen.
#
# v0.2.8 Damian (2026-11-06)
#   - HTTP-Server ereignisgesteuert ueber FHEM selectlist.
#   - Client-Sockets erhalten eine echte FHEM-ReadFn statt ReadyFn.
#
# v0.2.7 Damian (2026-11-06) 
#   - Seriennummer wird jetzt aus der MAC-Addresse bestimmt, um sie 
#     eindeutig zu machen, wenn sie nicht explizit als Attribut angegeben wird.
#     Gleiche Seriennummern bei verschiedenen EcoTrackerEmulatoren (Weltweit)
#     führt offenbar zum Entfernen des Emulators aus dem Ecoflow-System
#   - Polling auf 0,5 Sekunden hochgestellt, Readingsupdate nur bei eine HTTP-Request
#   - power,agePower mit prefix nur im Phasen-Modus
# v0.2.6 (2026-10-19)
#   - agePower-Reading wird bei jeder JSON-Antwort mit FHEM-Event
#     geschrieben (wie httpRequests), damit die FHEM-Oberflaeche den
#     Wert live aktualisiert. Ohne Event (v0.2.5) wurde er in der GUI
#     erst nach einem Neuladen der Seite sichtbar.
#
# v0.2.5 (2026-10-19)
#   - Dateiname traegt die Version
#   - agePower-Reading erhaelt den Wert der letzten JSON-Antwort,
#     ohne FHEM-Event (Kommentar im Code praezisiert)
#
# v0.2.4 (2026-10-17)
#   - Reading-Namen mit Unterstrich nach dem Device-Praefix:
#       <sourceDevice>_Power, <phaseDevice>_Power,
#       <phaseDevice>_PowerPhase1..3, <Device>_AgePower
#     (ist das phaseDevice dasselbe Device wie das sourceDevice,
#      lautet das Praefix <Device>_Phase_)
#   - <sourceDevice>_AgePower und <phaseDevice>_AgePower werden
#     jetzt im Poll zusammen mit den zugehoerigen Power-Readings
#     aktualisiert (ohne Event). agePower bleibt bei der
#     HTTP-Antwort.
#   - Alte Readings <Device>Power..., <Device>AgePower (ohne
#     Unterstrich) und rawPower... werden nicht mehr aktualisiert
#
# v0.2.3 (2026-10-17)
#   - Readings mit den Messwerten ohne Offset tragen jetzt den Namen
#     des jeweiligen Quell-Devices aus der DEF statt "raw":
#       <sourceDevice>Power                  (statt rawPower)
#       <phaseDevice>Power                   (neu, Summe L1..L3)
#       <phaseDevice>PowerPhase1..3          (statt rawPowerPhase1..3)
#     Die Phasen-Readings entstehen nur mit phaseDevice und
#     gesetzten readingPowerL*. Ist das phaseDevice dasselbe Device
#     wie das sourceDevice, lautet das Praefix <Device>Phase.
#   - Neu: Alter der Quellen neben agePower (nur bei HTTP-Antwort):
#       <sourceDevice>AgePower   Alter von readingPower
#       <phaseDevice>AgePower    Alter des aeltesten readingPowerL*
#     Das JSON-Feld agePower bleibt unveraendert (v0.2.2).
#   - Alte Readings rawPower, rawPowerPhase1..3 werden nicht mehr
#     aktualisiert und koennen geloescht werden:
#       deletereading <name> raw.*
#
# v0.2.2 (2026-10-17)
#   - agePower: Ist ein phaseDevice mit readingPowerL*-Attributen
#     definiert, zaehlt das Alter des aeltesten gesetzten
#     Phasen-Readings. Sonst unveraendert das Alter von
#     readingPower des sourceDevice.
#
# v0.2.1 (2026-10-17)
#   - Neu: optionales zweites Device (phaseDevice) fuer die
#     Phasenleistung L1..L3:
#       define <n> EcoTrackerEmulator <sourceDevice> [<phaseDevice>]
#   - Neu: Attribute readingPowerL1..3 (Phasen-Readings des
#     phaseDevice) und offsetL1..3 (Offset je Phase in Watt,
#     positiv oder negativ, Pruefung beim Setzen)
#   - Neu: FHEM-Readings rawPower, rawPowerPhase1..3 (Messwerte
#     ohne Offset) neben power, powerPhase1..3 (mit Offset,
#     JSON-Ausgabe)
#   - power ist die Summe der drei Phasenwerte (mit Offset)
#   - Alle Werte werden auf ganze Zahlen gerundet
#   - Ohne phaseDevice (bzw. ohne readingPowerL*-Attribute):
#     Phasen bleiben 0, Offsets sind wirkungslos, power ist die
#     Gesamtleistung des sourceDevice
#   - agePower bleibt wie in der Basis: Alter des Quell-Readings
#     readingPower, nur bei HTTP-Antwort berechnet
#   - "modify" des Devices stoppt den laufenden Server zuerst
#   - Perl-Modul JSON wird nicht mehr benoetigt
#   - Internal VERSION
#
# v0.2.0
#   - Ausgangsversion (Id 00003): Keep-Alive-HTTP, feste
#     JSON-Reihenfolge, agePower bei HTTP-Antwort
# ============================================================

package main;

our (%defs, %attr, %selectlist, $readingFnAttributes, $init_done);

use strict;
use warnings;

use IO::Socket::INET;
use Fcntl qw(F_GETFL F_SETFL O_NONBLOCK);
use Socket qw(sockaddr_in inet_ntoa);
use POSIX qw(WNOHANG);
use Errno qw(EAGAIN EWOULDBLOCK EINTR);
use Scalar::Util qw(looks_like_number);
use Time::HiRes qw(gettimeofday time);

my $EcoTrackerEmulator_Version = "v0.3.4";

# ============================================================
# EcoTrackerEmulator
#
# Definition:
#   define <name> EcoTrackerEmulator <sourceDevice> [<phaseDevice>]
#
#   sourceDevice : Smartmeter mit Gesamtleistung und Energiezaehlern
#   phaseDevice  : optional, Smartmeter mit Leistung je Phase L1..L3
#                  Fehlt es, wird nur die Gesamtleistung verwendet:
#                  power = Gesamtleistung, alle Phasen = 0 und die
#                  Offsets sind wirkungslos
#
# HTTP:
#   GET /v1/json
#
# mDNS:
#   _everhome._tcp
#
# Automatische IP-Ermittlung:
#   Keine IP-Konfiguration per FHEM-Attribut.
#
# Readings des sourceDevice:
#   readingPower        Gesamtleistung
#   readingEnergyIn
#   readingEnergyOut
#
# Readings des phaseDevice:
#   readingPowerL1 / readingPowerL2 / readingPowerL3
#
# Offsets (Watt, positiv oder negativ):
#   offsetL1 / offsetL2 / offsetL3
#   Wirken nur mit phaseDevice und gesetzten readingPowerL*.
#   Phasenwert = Messwert + Offset der Phase
#   power      = Summe der drei Phasenwerte
#
# FHEM-Readings:
#   <sourceDevice>_Power               -> Gesamtleistung ohne Offset
#   <phaseDevice>_Power                -> Summe L1..L3 ohne Offset
#   <phaseDevice>_PowerPhase1..3       -> Phasen ohne Offset
#   <sourceDevice>_AgePower, <phaseDevice>_AgePower -> Alter in ms
#   power, powerPhase1..3        -> Werte mit Offset (= JSON-Ausgabe)
#
# Alle Werte werden auf ganze Zahlen gerundet.
# ============================================================

sub EcoTrackerEmulator_Initialize {
    my ($hash) = @_;

    $hash->{DefFn}  = "EcoTrackerEmulator_Define";
    $hash->{UndefFn} = "EcoTrackerEmulator_Undef";
    $hash->{SetFn}  = "EcoTrackerEmulator_Set";
    $hash->{AttrFn} = "EcoTrackerEmulator_Attr";
    $hash->{ReadFn} = "EcoTrackerEmulator_Read";
    $hash->{NotifyFn} = "EcoTrackerEmulator_Notify";
    $hash->{ShutdownFn} = "EcoTrackerEmulator_Shutdown";

    $hash->{AttrList} =
          "port"
        . " serial"
        . " productid"
        . " serviceName"
        . " readingPower"
        . " readingPowerL1"
        . " readingPowerL2"
        . " readingPowerL3"
        . " offsetL1"
        . " offsetL2"
        . " offsetL3"
        . " readingEnergyIn"
        . " readingEnergyOut"
        . " factorEnergy"
        . " " . $readingFnAttributes;
}

# ============================================================
# Definition
# ============================================================

sub EcoTrackerEmulator_Define {
    my ($hash, $def) = @_;
    my @a = split(/[ \t]+/, $def);

    return
        "Usage: define <name> EcoTrackerEmulator <sourceDevice> [<phaseDevice>]"
        if @a < 3 || @a > 4;

    my $source   = $a[2];
    my $phasedev = $a[3];

    return "Quellgeraet '$source' existiert nicht"
        unless defined $defs{$source};

    return "Phasengeraet '$phasedev' existiert nicht"
        if defined $phasedev && !defined $defs{$phasedev};

    # Bei "modify" laeuft der Server bereits: erst sauber stoppen
    EcoTrackerEmulator_Stop($hash)
        if $hash->{helper} && $hash->{helper}{server};

    $hash->{SOURCE}  = $source;
    $hash->{VERSION} = $EcoTrackerEmulator_Version;
    $hash->{NOTIFYDEV} = "global";

    if (defined $phasedev) {
        $hash->{PHASESOURCE} = $phasedev;
    } else {
        delete $hash->{PHASESOURCE};
    }
    $hash->{PORT} = 8080;

    $hash->{helper}{samples} = [];
    $hash->{helper}{lastSample} = 0;
    $hash->{helper}{clients} = {};

    # Beim FHEM-Start sind die Attribute hier noch nicht gesetzt:
    # Dann startet EcoTrackerEmulator_Notify den Server.
    # Auch im laufenden Betrieb folgen sie oft direkt auf das define.
    EcoTrackerEmulator_ScheduleStart($hash) if $init_done;

    return undef;
}

# ============================================================
# Server (neu) starten, sobald der laufende Befehl fertig ist
# ============================================================

sub EcoTrackerEmulator_ScheduleStart {
    my ($hash) = @_;

    RemoveInternalTimer($hash, "EcoTrackerEmulator_Restart");
    InternalTimer(time(), "EcoTrackerEmulator_Restart", $hash, 0);
}

sub EcoTrackerEmulator_Restart {
    my ($hash) = @_;

    EcoTrackerEmulator_Stop($hash);

    my $err = EcoTrackerEmulator_Start($hash);

    Log3($hash->{NAME}, 1, "EcoTrackerEmulator: $err") if defined $err;

    readingsSingleUpdate(
        $hash, "state", defined $err ? "error: $err" : "listening", 1
    );

    return $err;
}

# ============================================================
# Server starten, sobald die Konfiguration gelesen ist
# ============================================================

sub EcoTrackerEmulator_Notify {
    my ($hash, $dev) = @_;

    return undef unless $dev->{NAME} eq "global";
    return undef if $hash->{helper}{server};

    my $events = deviceEvents($dev, 0);
    return undef
        unless $events && grep { /^(?:INITIALIZED|REREADCFG)$/ } @$events;

    EcoTrackerEmulator_Restart($hash);

    return undef;
}

# ============================================================
# MAC-Adresse des Interfaces zur lokalen IPv4-Adresse ermitteln
# ============================================================

sub EcoTrackerEmulator_GetLocalMAC {
    my ($hash, $ip) = @_;

    return undef unless defined $ip && length $ip;

    if (open(my $fh, "-|", "ip", "-o", "-4", "addr", "show")) {
        while (my $line = <$fh>) {

            # Gesuchte IPv4-Adresse in der Interface-Liste finden
            next unless $line =~ /\binet\s+\Q$ip\E\//;

            my ($iface) = $line =~ /^\d+:\s+([^\s:]+)/;
            next unless defined $iface && $iface ne "lo";

            # Interface-Namen wie eth0@if12 bereinigen
            $iface =~ s/\@.*$//;

            my $mac_path = "/sys/class/net/$iface/address";

            if (open(my $mac_fh, "<", $mac_path)) {
                my $mac = <$mac_fh>;

                close($mac_fh);
                close($fh);

                if (defined $mac) {
                    chomp($mac);
                    $mac =~ s/[^0-9A-Fa-f]//g;

                    return uc($mac)
                        if $mac =~ /^[0-9A-Fa-f]{12}$/;
                }

                return undef;
            }
        }

        close($fh);
    }

    Log3(
        $hash->{NAME},
        2,
        "EcoTrackerEmulator: MAC-Adresse fuer $ip konnte nicht ermittelt werden"
    );

    return undef;
}


# ============================================================
# Seriennummer ermitteln
#
# Priorität:
# 1. Manuelles Attribut serial
# 2. MAC-Adresse des lokalen Netzwerkinterfaces
# ============================================================

sub EcoTrackerEmulator_GetSerial {
    my ($hash, $ip) = @_;

    my $name = $hash->{NAME};

    # Manuelle Seriennummer hat Vorrang
    my $manual_serial = AttrVal($name, "serial", "");

    if (defined $manual_serial && length($manual_serial)) {
        Log3(
            $name,
            3,
            "EcoTrackerEmulator: manuelle Seriennummer verwendet: $manual_serial"
        );

        return $manual_serial;
    }

    # Automatische Seriennummer aus der MAC-Adresse
    my $mac = EcoTrackerEmulator_GetLocalMAC($hash, $ip);

    if (defined $mac && length($mac)) {
        Log3(
            $name,
            3,
            "EcoTrackerEmulator: automatische Seriennummer aus MAC: $mac"
        );

        return $mac;
    }

    # Fallback: FHEM-Gerätenamen verwenden, falls keine MAC verfügbar ist
    my $fallback = uc($name);
    $fallback =~ s/[^A-Z0-9]//g;
    $fallback = substr($fallback, 0, 12);

    $fallback = "FHEM" . $fallback;
    $fallback = substr($fallback, 0, 12);

    Log3(
        $name,
        2,
        "EcoTrackerEmulator: MAC nicht verfügbar, Fallback-Seriennummer: $fallback"
    );

    return $fallback;
}

# ============================================================
# Eigene IPv4-Adresse automatisch bestimmen
#
# Ein UDP-Socket waehlt die lokale Route aus.
# Es wird dabei keine Nutzdatenverbindung aufgebaut.
# ============================================================

sub EcoTrackerEmulator_GetLocalIP {
    my ($hash) = @_;

    my $name = $hash->{NAME};

    # TEST-NET-Adresse: Nur zur Routenauswahl.
    # Es werden keine UDP-Nutzdaten gesendet.
    my $sock = IO::Socket::INET->new(
        PeerAddr => "192.0.2.1",
        PeerPort => 9,
        Proto    => "udp"
    );

    if ($sock) {
        my $local = $sock->sockname();

        if ($local) {
            my ($port, $addr) = sockaddr_in($local);
            my $ip = inet_ntoa($addr);

            close($sock);

            if (
                defined $ip
                && $ip ne "0.0.0.0"
                && $ip !~ /^127\./
                && $ip !~ /^169\.254\./
            ) {
                Log3(
                    $name, 4,
                    "EcoTrackerEmulator: lokale IPv4-Adresse: $ip"
                );

                return $ip;
            }
        } else {
            close($sock);
        }
    }

    # Fallback: IPv4-Adressen des Hosts durchsuchen.
    # Bei mehreren Schnittstellen ist dies nur eine Ersatzloesung.
    my $ips = `hostname -I 2>/dev/null`;

    if (defined $ips && length $ips) {
        for my $ip (split(/\s+/, $ips)) {
            next unless
                $ip =~ /^\d{1,3}(?:\.\d{1,3}){3}$/;

            next if $ip =~ /^127\./;
            next if $ip =~ /^169\.254\./;

            Log3(
                $name, 3,
                "EcoTrackerEmulator: IPv4-Adresse per Fallback: $ip"
            );

            return $ip;
        }
    }

    Log3(
        $name, 2,
        "EcoTrackerEmulator: lokale IPv4-Adresse konnte nicht ermittelt werden"
    );

    return undef;
}

# ============================================================
# HTTP-Server starten
# ============================================================

sub EcoTrackerEmulator_Start {
    my ($hash) = @_;

    my $name = $hash->{NAME};
    my $port = AttrVal($name, "port", 8080);

    return "Ungueltiger HTTP-Port: $port"
        unless $port =~ /^\d+$/
            && $port >= 1
            && $port <= 65535;

    $hash->{PORT} = $port;
    # Nach "reload" und "set restart" gilt die neu geladene Version
    $hash->{VERSION} = $EcoTrackerEmulator_Version;

    my $server = IO::Socket::INET->new(
        LocalAddr => "0.0.0.0",
        LocalPort => $port,
        Proto     => "tcp",
        Listen    => 10,
        ReuseAddr => 1
    );

    return "HTTP-Server auf Port $port fehlgeschlagen: $!"
        unless $server;

    my $flags = fcntl($server, F_GETFL, 0);

    fcntl($server, F_SETFL, $flags | O_NONBLOCK)
        if defined $flags;

    $hash->{helper}{server} = $server;
    $hash->{FD} = fileno($server);
    $selectlist{$hash->{FD}} = $hash;

    my $ip = EcoTrackerEmulator_GetLocalIP($hash);

    if (defined $ip) {
        $hash->{helper}{localIP} = $ip;

        Log3(
            $name, 3,
            "EcoTrackerEmulator: HTTP erreichbar unter http://$ip:$port/v1/json"
        );

        EcoTrackerEmulator_StartMDNS($hash, $ip);
    } else {
        Log3(
            $name, 2,
            "EcoTrackerEmulator: HTTP laeuft, mDNS mangels IP nicht gestartet"
        );
    }

    $hash->{MDNS} = $hash->{helper}{mdnsPid} ? "running" : "not running";
    $hash->{helper}{mdnsDelay} = 60;
    EcoTrackerEmulator_StartMDNSTimer($hash);

    Log3(
        $name, 3,
        "EcoTrackerEmulator: HTTP-Server auf Port $port gestartet"
    );

    return undef;
}

# ============================================================
# mDNS-Ankuendigung
# ============================================================

sub EcoTrackerEmulator_StartMDNS {
    my ($hash, $ip) = @_;

    my $name = $hash->{NAME};

    # Seriennummer aus Attribut oder automatisch aus MAC-Adresse
    my $serial_mac = EcoTrackerEmulator_GetSerial($hash, $ip);

    # Dienstname ebenfalls automatisch eindeutig machen,
    # wenn kein serviceName-Attribut gesetzt ist.
    my $service_name = AttrVal(
        $name,
        "serviceName",
        "ecotracker-$serial_mac"
    );


    my $serial = AttrVal(
        $name,
        "serial",
        $serial_mac
    );

    my $productid = AttrVal(
        $name,
        "productid",
        "1137"
    );
    
    readingsSingleUpdate($hash, "serial", $serial, 1);
    
    my $pid = fork();

    unless (defined $pid) {
        Log3(
            $name, 2,
            "EcoTrackerEmulator: mDNS-fork fehlgeschlagen: $!"
        );

        return undef;
    }

    if ($pid == 0) {
        open(STDOUT, ">", "/dev/null");
        open(STDERR, ">", "/dev/null");

        no warnings "exec";
        exec(
            "avahi-publish-service",
            $service_name,
            "_everhome._tcp",
            $hash->{PORT},
            "serial=$serial",
            "productid=$productid",
            "ip=$ip"
        );

        # Nicht exit: Der Kindprozess darf keinen FHEM-Code mehr ausfuehren
        POSIX::_exit(127);
    }

    $hash->{helper}{mdnsPid} = $pid;

    Log3($name, 3, "EcoTrackerEmulator: mDNS gestartet (PID $pid)");

    return $pid;
}

# ============================================================
# mDNS-Ankuendigung ueberwachen
# ============================================================

sub EcoTrackerEmulator_StartMDNSTimer {
    my ($hash) = @_;

    RemoveInternalTimer($hash, "EcoTrackerEmulator_CheckMDNS");
    InternalTimer(
        time() + $hash->{helper}{mdnsDelay},
        "EcoTrackerEmulator_CheckMDNS", $hash, 0
    );
}

sub EcoTrackerEmulator_CheckMDNS {
    my ($hash) = @_;

    my $name = $hash->{NAME};
    my $pid  = $hash->{helper}{mdnsPid};

    # waitpid raeumt einen beendeten Prozess ab, falls FHEM das nicht tut
    if ($pid && waitpid($pid, WNOHANG) != $pid && kill(0, $pid)) {
        $hash->{MDNS} = "running";
        $hash->{helper}{mdnsDelay} = 60;
    } else {
        Log3($name, 2, "EcoTrackerEmulator: mDNS-Prozess $pid wurde beendet, Neustart")
            if $pid;

        delete $hash->{helper}{mdnsPid};

        my $ip = EcoTrackerEmulator_GetLocalIP($hash);

        if (defined $ip) {
            $hash->{helper}{localIP} = $ip;
            EcoTrackerEmulator_StartMDNS($hash, $ip);
        }

        # Ob der neue Prozess durchhaelt, zeigt erst die naechste Pruefung
        $hash->{MDNS} = $hash->{helper}{mdnsPid} ? "restarted" : "not running";

        my $delay = $hash->{helper}{mdnsDelay} * 2;
        $hash->{helper}{mdnsDelay} = $delay > 3600 ? 3600 : $delay;
    }

    EcoTrackerEmulator_StartMDNSTimer($hash);
}

# ============================================================
# Hilfsfunktion: kaufmaennisch auf ganze Zahl runden
# (auch negative Werte)
# ============================================================

sub EcoTrackerEmulator_Round {
    my ($v) = @_;

    return 0
        unless defined $v && looks_like_number($v);

    my $r = $v < 0 ? -int(-$v + 0.5) : int($v + 0.5);

    return $r == 0 ? 0 : $r;
}

# ============================================================
# Reading-Praefixe: Name des sourceDevice bzw. phaseDevice.
# Ist es dasselbe Device, bekommt das phaseDevice den Zusatz
# "Phase", damit die Reading-Namen nicht kollidieren.
# ============================================================

sub EcoTrackerEmulator_Prefixes {
    my ($hash) = @_;

    my $source   = $hash->{SOURCE};
    my $phasedev = $hash->{PHASESOURCE};

    my $pre_phase = defined $phasedev
        ? ($phasedev eq $source ? $phasedev . "_Phase_" : $phasedev . "_")
        : undef;

    return ($source . "_", $pre_phase);
}

# ============================================================
# Alter der Leistungs-Readings in ms
#
# Rueckgabe: ($age_src, $age_phase, $phase_mode)
#   Ohne gueltigen Zeitstempel ist ein Alter undef (unbekannt).
#   $age_src    Alter von readingPower des sourceDevice
#   $age_phase  Alter des aeltesten gesetzten readingPowerL*
#               (undef ohne Phasenmodus)
#   $phase_mode 1, wenn phaseDevice und readingPowerL* gesetzt sind
# ============================================================

sub EcoTrackerEmulator_Ages {
    my ($hash) = @_;

    my $name     = $hash->{NAME};
    my $source   = $hash->{SOURCE};
    my $phasedev = $hash->{PHASESOURCE};
    my $now      = time();

    my $time_of = sub {
        my ($dev, $reading) = @_;

        my $ts = ReadingsTimestamp($dev, $reading, "");
        return undef unless $ts =~ /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d/;

        my $t = time_str2num($ts);
        return defined $t && $t > 0 ? $t : undef;
    };

    my $age_of = sub {
        my ($t) = @_;

        return undef unless defined $t;

        my $age = int(($now - $t) * 1000);

        return $age < 0 ? 0 : $age;
    };

    # Quell-Reading (Gesamtleistung)
    my $reading_power = AttrVal(
        $name,
        'readingPower',
        'SENSOR_MT681_Power_cur'
    );
    my $src_time = $time_of->($source, $reading_power);

    # Phasen-Readings: aeltestes der gesetzten. Fehlt ein Zeitstempel,
    # ist das Alter insgesamt unbekannt.
    my $phase_mode = 0;
    my $phase_unknown = 0;
    my $phase_time;

    if (defined $phasedev && defined $defs{$phasedev}) {
        foreach my $i (1 .. 3) {
            my $r = AttrVal($name, "readingPowerL$i", "");
            next unless length $r;

            $phase_mode = 1;

            my $tn = $time_of->($phasedev, $r);

            if (!defined $tn) {
                $phase_unknown = 1;
                next;
            }

            $phase_time = $tn
                if !defined $phase_time || $tn < $phase_time;
        }
    }

    return (
        $age_of->($src_time),
        $phase_mode && !$phase_unknown ? $age_of->($phase_time) : undef,
        $phase_mode
    );
}

# ============================================================
# Messwerte aus konfigurierten Quellgeraeten lesen
#
# Rueckgabe (Liste):
#   \%json  Werte mit Offset (JSON-Ausgabe, alle ganzzahlig)
#   \%raw   Messwerte ohne Offset (nur FHEM-Readings)
# ============================================================

sub EcoTrackerEmulator_ReadData {
    my ($hash) = @_;

    my $name     = $hash->{NAME};
    my $source   = $hash->{SOURCE};
    my $phasedev = $hash->{PHASESOURCE};

    return undef
        unless defined $defs{$source};

    # --------------------------------------------------------
    # sourceDevice: Gesamtleistung und Energiezaehler
    # --------------------------------------------------------
    my $reading_power = AttrVal(
        $name, "readingPower", "SENSOR_MT681_Power_cur"
    );
    my $reading_in = AttrVal(
        $name, "readingEnergyIn", "SENSOR_MT681_Total_in"
    );
    my $reading_out = AttrVal(
        $name, "readingEnergyOut", "SENSOR_MT681_Total_out"
    );

    my $total = ReadingsVal($source, $reading_power, undef);
    my $ein   = ReadingsVal($source, $reading_in,    undef);
    my $aus   = ReadingsVal($source, $reading_out,   undef);

    # Alle drei Sensorwerte muessen numerisch vorliegen.
    return undef
        unless defined $total && looks_like_number($total);

    return undef
        unless defined $ein && looks_like_number($ein);

    return undef
        unless defined $aus && looks_like_number($aus);

    # --------------------------------------------------------
    # Phasenwerte
    #
    # Ohne phaseDevice (oder ohne readingPowerL*-Attribute):
    #   Alle Phasen = 0, Offsets wirkungslos,
    #   power = Gesamtleistung des sourceDevice.
    # Mit phaseDevice:
    #   Werte aus den Readings readingPowerL1..L3 des phaseDevice,
    #   nicht gesetzte Phasen zaehlen als 0 W. Offsets werden je
    #   Phase addiert, power ist die Summe der gerundeten
    #   Phasenwerte (power und powerPhase1..3 passen exakt
    #   zusammen).
    # --------------------------------------------------------
    my @raw   = (0, 0, 0);
    my @phase = (0, 0, 0);
    my $power = EcoTrackerEmulator_Round($total);
    my $phase_mode = 0;

    if (defined $phasedev) {
        return undef
            unless defined $defs{$phasedev};

        my @phase_reading = map {
            AttrVal($name, "readingPowerL$_", "")
        } (1 .. 3);

        if (grep { length } @phase_reading) {
            $phase_mode = 1;

            for my $i (0 .. 2) {
                next unless length $phase_reading[$i];

                my $v = ReadingsVal(
                    $phasedev,
                    $phase_reading[$i],
                    undef
                );

                return undef
                    unless defined $v && looks_like_number($v);

                $raw[$i] = $v;
            }

            my @offset = map {
                my $o = AttrVal($name, "offsetL$_", 0);
                looks_like_number($o) ? 0 + $o : 0;
            } (1 .. 3);

            @phase = map {
                EcoTrackerEmulator_Round($raw[$_] + $offset[$_])
            } (0 .. 2);

            $power = $phase[0] + $phase[1] + $phase[2];
        }
    }

    my $now = time();

    # Messpunkt hoechstens einmal pro Sekunde aufnehmen
    if (
        $now - ($hash->{helper}{lastSample} || 0) >= 1
    ) {
        push @{$hash->{helper}{samples}}, [
            $now,
            $power
        ];

        $hash->{helper}{lastSample} = $now;
    }

    # Messpunkte aelter als 60 Sekunden entfernen
    my $cutoff = $now - 60;

    @{$hash->{helper}{samples}} = grep {
        $_->[0] >= $cutoff
    } @{$hash->{helper}{samples}};

    my ($sum, $count) = (0, 0);

    foreach my $sample (@{$hash->{helper}{samples}}) {
        $sum += $sample->[1];
        $count++;
    }

    my $avg = $count ? $sum / $count : $power;

    # Werte fuer die JSON-Ausgabe (mit Offset, alle ganzzahlig)
    # Energiezaehler: Quellwert * factorEnergy = kWh, API-Ausgabe in Wh
    my $factor = AttrVal($name, "factorEnergy", 1);
    $factor = 1 unless looks_like_number($factor) && $factor > 0;

    my %json = (
        power             => $power,
        powerAvg          => EcoTrackerEmulator_Round($avg),

        powerPhase1       => $phase[0],
        powerPhase2       => $phase[1],
        powerPhase3       => $phase[2],

        energyCounterIn   => EcoTrackerEmulator_Round($ein * $factor * 1000),
        energyCounterOut  => EcoTrackerEmulator_Round($aus * $factor * 1000)
    );

    # Messwerte ohne Offset, nur fuer FHEM-Readings. Die Namen
    # tragen das Praefix des jeweiligen Quell-Devices aus der DEF.
    my %raw;
    if ($phase_mode) {
        my ($pre_src, $pre_phase) = EcoTrackerEmulator_Prefixes($hash);

        %raw = (
          $pre_src . "Power" => EcoTrackerEmulator_Round($total)
        );

        my @r = map { EcoTrackerEmulator_Round($raw[$_]) } (0 .. 2);

        $raw{$pre_phase . "Power"}       = $r[0] + $r[1] + $r[2];
        $raw{$pre_phase . "PowerPhase1"} = $r[0];
        $raw{$pre_phase . "PowerPhase2"} = $r[1];
        $raw{$pre_phase . "PowerPhase3"} = $r[2];
    }

    return (\%json, \%raw);
}

# ============================================================
# HTTP-Anfragen bearbeiten
# ============================================================

sub EcoTrackerEmulator_HandleRequest {
    my ($hash, $request) = @_;

    my $name = $hash->{NAME};
    my ($line) = split(/\r?\n/, $request);
    my ($method, $path, $version) = ('', '', '');

    if (defined $line && $line =~ /^(\S+)\s+(\S+)\s+(HTTP\/\d\.\d)/) {
        ($method, $path, $version) = ($1, $2, $3);
    }

    my $connection_close =
        $request =~ /^Connection:\s*close\s*$/im ? 1 : 0;
    my $keep_alive = ($version eq 'HTTP/1.1' && !$connection_close) ? 1 : 0;

    # HTTP/1.0 kann Keep-Alive explizit anfordern.
    $keep_alive = 1
        if $version eq 'HTTP/1.0'
        && $request =~ /^Connection:\s*keep-alive\s*$/im
        && !$connection_close;

    my ($status, $content_type, $body);

    if ($method eq 'GET'
        && ($path eq '/v1/json' || $path =~ m{^/v1/json\?})) {
        my ($data, $raw) = EcoTrackerEmulator_ReadData($hash);
        my ($age_src, $age_phase, $phase_mode) =
            EcoTrackerEmulator_Ages($hash);
        my $age_power = $phase_mode ? $age_phase : $age_src;

        # Messwerte unbekannten Alters nicht als aktuell ausgeben
        if ($data && defined $age_power) {
            # agePower nur bei einer HTTP-Antwort berechnen: Das Reading
            # erhaelt genau den Wert, der in dieser JSON-Antwort steht.
            # Es wird mit Event geschrieben, damit die FHEM-Oberflaeche
            # den Wert live aktualisiert. Mit phaseDevice und gesetzten readingPowerL*
            # zaehlt das aelteste dieser Phasen-Readings, sonst das
            # Quell-Reading readingPower.
            $data->{agePower} = $age_power;

            $status = '200 OK';
            $content_type = 'application/json';

            # JSON-Schluessel bewusst in fester Reihenfolge ausgeben.
            # Alle Werte sind numerisch; dadurch ist kein JSON-Escaping noetig.
            $body = '{'
                . '"power":'             . $data->{power}
                . ',"powerAvg":'         . $data->{powerAvg}
                . ',"powerPhase1":'      . $data->{powerPhase1}
                . ',"powerPhase2":'      . $data->{powerPhase2}
                . ',"powerPhase3":'      . $data->{powerPhase3}
                . ',"energyCounterIn":'  . $data->{energyCounterIn}
                . ',"energyCounterOut":' . $data->{energyCounterOut}
                . ',"agePower":'         . $age_power
                . '}';
                
            # Readings aktualisieren.
            readingsBeginUpdate($hash);
            foreach my $key (qw(
                power powerAvg powerPhase1 powerPhase2 powerPhase3
                energyCounterIn energyCounterOut
            )) {
                readingsBulkUpdate($hash, $key, $data->{$key});
            }
            foreach my $key (sort keys %$raw) {
                readingsBulkUpdate($hash, $key, $raw->{$key});
            }
            readingsBulkUpdate($hash, 'state', 'listening');
           
            if ($phase_mode) {
               my ($pre_src, $pre_phase) = EcoTrackerEmulator_Prefixes($hash);
               readingsBulkUpdate($hash, $pre_src . 'AgePower', $age_src)
                   if defined $age_src;
               readingsBulkUpdate($hash, $pre_phase . 'AgePower', $age_phase)
            } else {
               readingsBulkUpdate($hash, 'agePower', $age_power);
            }
            readingsBulkUpdate($hash,'httpRequests',ReadingsNum($name, 'httpRequests', 0) + 1);
            readingsEndUpdate($hash, 1);
            Log3($name, 4, 'EcoTrackerEmulator: GET /v1/json verarbeitet');
        } else {
            $status = '503 Service Unavailable';
            $content_type = 'application/json';
            $body = '{"error":"source data unavailable"}';

            # Nur beim Wechsel schreiben, nicht bei jeder Anfrage
            readingsSingleUpdate($hash, 'state', 'source data unavailable', 1)
                if ReadingsVal($name, 'state', '') ne 'source data unavailable';
        }
    } else {
        $status = ($method eq 'GET') ? '404 Not Found' : '405 Method Not Allowed';
        $content_type = 'text/plain';
        $body = "EcoTracker local API: GET /v1/json\n";
    }

    my $connection_header = $keep_alive ? 'keep-alive' : 'close';
    my $response =
          "HTTP/1.1 $status\r\n"
        . "Content-Type: $content_type\r\n"
        . "Cache-Control: no-store\r\n"
        . "Connection: $connection_header\r\n"
        . ($keep_alive ? "Keep-Alive: timeout=15, max=100\r\n" : '')
        . 'Content-Length: ' . length($body) . "\r\n"
        . "\r\n"
        . $body;

    return ($response, !$keep_alive);
}

# ============================================================
# Client schliessen
# ============================================================

sub EcoTrackerEmulator_CloseClient {
    my ($hash, $fd) = @_;
    return unless defined $fd;

    my $client = delete $hash->{helper}{clients}{$fd} or return;
    delete $selectlist{$fd};
    close($client->{sock}) if $client->{sock};
}

# ============================================================
# Stille Client-Verbindungen schliessen
# (laeuft nur, solange Clients verbunden sind)
# ============================================================

sub EcoTrackerEmulator_CheckClients {
    my ($hash) = @_;
    my $clients = $hash->{helper}{clients} || {};
    my $limit = time() - 15;

    foreach my $fd (keys %$clients) {
        EcoTrackerEmulator_CloseClient($hash, $fd)
            if $clients->{$fd}{lastActivity} < $limit;
    }

    EcoTrackerEmulator_StartClientTimer($hash) if %$clients;
}

sub EcoTrackerEmulator_StartClientTimer {
    my ($hash) = @_;

    RemoveInternalTimer($hash, "EcoTrackerEmulator_CheckClients");
    InternalTimer(time() + 5, "EcoTrackerEmulator_CheckClients", $hash, 0);
}

# ============================================================
# Neue HTTP-Verbindungen annehmen (FHEM ReadFn des Server-Sockets)
# ============================================================

sub EcoTrackerEmulator_Read {
    my ($hash) = @_;
    my $server = $hash->{helper}{server} or return;

    while (my $sock = $server->accept()) {
        my $flags = fcntl($sock, F_GETFL, 0);
        fcntl($sock, F_SETFL, $flags | O_NONBLOCK) if defined $flags;

        my $fd = fileno($sock);
        next unless defined $fd;
        my $client = {
            FD             => $fd,
            # FHEM vergleicht NAME beim Loeschen von Devices
            NAME           => $hash->{NAME},
            TYPE           => 'EcoTrackerEmulatorClient',
            PARENT         => $hash,
            # FHEM MAIN verarbeitet anonyme selectlist-Eintraege nur dann,
            # wenn directReadFn gesetzt ist. Ein ReadFn-Feld im Hilfs-Hash
            # wird von CallFn nicht ausgewertet.
            directReadFn   => sub {
                EcoTrackerEmulator_ClientReady($hash, $fd);
            },
            sock           => $sock,
            inbuf          => '',
            outbuf         => '',
            lastActivity   => time(),
            closeAfterWrite => 0,
            peerClosed     => 0,
        };
        EcoTrackerEmulator_StartClientTimer($hash)
            unless %{$hash->{helper}{clients} || {}};
        $hash->{helper}{clients}{$fd} = $client;

        # FHEM ruft in MAIN fuer Client-Sockets directReadFn auf.
        $selectlist{$fd} = $client;
    }
}

# ============================================================
# ============================================================
# HTTP-Daten eines Clients verarbeiten
# ============================================================

sub EcoTrackerEmulator_ClientReady {
    my ($hash, $fd) = @_;
    my $client = $hash->{helper}{clients}{$fd} or return;
    my $sock = $client->{sock} or return;
    my $now = time();

    my $buf = '';
    my $n = sysread($sock, $buf, 4096);
    if (!defined $n) {
        return if $!{EAGAIN} || $!{EWOULDBLOCK} || $!{EINTR};
        EcoTrackerEmulator_CloseClient($hash, $fd);
        return;
    }
    if ($n == 0) {
        $client->{peerClosed} = 1;
        EcoTrackerEmulator_CloseClient($hash, $fd)
            unless length($client->{outbuf} || '');
        return;
    }

    $client->{lastActivity} = $now;
    $client->{inbuf} .= $buf;
    if (length($client->{inbuf}) > 16384) {
        Log3($hash->{NAME}, 3, 'EcoTrackerEmulator: HTTP-Header zu gross, Client geschlossen');
        EcoTrackerEmulator_CloseClient($hash, $fd);
        return;
    }

    my $input = $client->{inbuf};
    my $end = index($input, "\r\n\r\n");
    my $sep_len = 4;
    if ($end < 0) {
        $end = index($input, "\n\n");
        $sep_len = 2;
    }
    return if $end < 0;

    my $request = substr($input, 0, $end + $sep_len, '');
    $client->{inbuf} = $input;
    my ($response, $close_after_write) =
        EcoTrackerEmulator_HandleRequest($hash, $request);

    # Antworten sind klein (JSON-Messwerte). Der Socket ist nonblocking;
    # bei einem unerwarteten Teil-/Fehlschreiben wird die Verbindung
    # geschlossen, statt einen unvollstaendigen HTTP-Stream offen zu lassen.
    my $offset = 0;
    while ($offset < length($response)) {
        my $written;
        {
            local $SIG{PIPE} = 'IGNORE';
            $written = syswrite($sock, $response, length($response) - $offset, $offset);
        }
        if (!defined $written || $written == 0) {
            if (defined($written) || !($!{EAGAIN} || $!{EWOULDBLOCK} || $!{EINTR})) {
                EcoTrackerEmulator_CloseClient($hash, $fd);
            } else {
                # Bei einem seltenen vollen Sendepuffer Verbindung sauber
                # schliessen; ein Polling-/Timer-Mechanismus ist nicht noetig.
                EcoTrackerEmulator_CloseClient($hash, $fd);
            }
            return;
        }
        $offset += $written;
    }

    $client->{lastActivity} = time();
    if ($close_after_write || $client->{peerClosed}) {
        EcoTrackerEmulator_CloseClient($hash, $fd);
        return;
    }

    # Bereits mit eingelesene weitere Keep-Alive-Anfrage direkt bearbeiten.
    if (length($client->{inbuf} || '')) {
        my $remaining = $client->{inbuf};
        my $next_end = index($remaining, "\r\n\r\n");
        my $next_sep = 4;
        if ($next_end < 0) {
            $next_end = index($remaining, "\n\n");
            $next_sep = 2;
        }
        if ($next_end >= 0) {
            my $next_request = substr($remaining, 0, $next_end + $next_sep, '');
            $client->{inbuf} = $remaining;
            my ($next_response, $next_close) =
                EcoTrackerEmulator_HandleRequest($hash, $next_request);
            my $w = syswrite($sock, $next_response);
            if (!defined($w) || $w != length($next_response) || $next_close) {
                EcoTrackerEmulator_CloseClient($hash, $fd);
            }
        }
    }
}

# ============================================================
# Stop
# ============================================================

sub EcoTrackerEmulator_Stop {
    my ($hash) = @_;

    RemoveInternalTimer($hash, "EcoTrackerEmulator_CheckClients");
    RemoveInternalTimer($hash, "EcoTrackerEmulator_CheckMDNS");
    RemoveInternalTimer($hash, "EcoTrackerEmulator_Restart");
    $hash->{MDNS} = "not running";

    if (defined $hash->{FD}) {
        delete $selectlist{$hash->{FD}};
        delete $hash->{FD};
    }

    foreach my $fd (keys %{$hash->{helper}{clients} || {}}) {
        EcoTrackerEmulator_CloseClient($hash, $fd);
    }

    close($hash->{helper}{server}) if $hash->{helper}{server};

    if (my $pid = delete $hash->{helper}{mdnsPid}) {
        kill 'TERM', $pid;
        waitpid($pid, WNOHANG);
    }

    delete $hash->{helper}{server};
    delete $hash->{helper}{clients};
    delete $hash->{helper}{localIP};
}

# ============================================================
# Set
# ============================================================

sub EcoTrackerEmulator_Set {
    my ($hash, @a) = @_;

    return "Usage: set <name> restart"
        if @a < 2;

    return "Unknown argument $a[1], choose one of restart"
        if $a[1] ne "restart";

    return EcoTrackerEmulator_Restart($hash);
}

# ============================================================
# Attribute pruefen
# ============================================================

sub EcoTrackerEmulator_Attr {
    my ($cmd, $name, $attr, $value) = @_;

    if ($cmd eq "set" && $attr =~ /^offsetL[123]$/) {
        return "$attr muss eine Zahl in Watt sein (z.B. 25 oder -40)"
            unless defined $value
                && $value =~ /^[+-]?\d+(?:\.\d+)?$/;
    }

    if ($cmd eq "set" && $attr eq "factorEnergy") {
        return "factorEnergy muss eine Zahl groesser 0 sein (z.B. 0.001 fuer Wh)"
            unless defined $value
                && $value =~ /^\d+(?:\.\d+)?$/ && $value > 0;
    }

    if ($cmd eq "set" && $attr eq "port") {
        return "port muss eine Zahl von 1 bis 65535 sein"
            unless defined $value
                && $value =~ /^\d+$/ && $value >= 1 && $value <= 65535;
    }

    # Diese Attribute bestimmen Server und mDNS-Ankuendigung. Beim
    # FHEM-Start uebernimmt EcoTrackerEmulator_Notify den Start.
    if ($init_done && $attr =~ /^(?:port|serial|productid|serviceName)$/) {
        my $old = AttrVal($name, $attr, undef);
        my $new = $cmd eq "set" ? $value : undef;

        EcoTrackerEmulator_ScheduleStart($defs{$name})
            if defined $defs{$name}
                && (defined $old != defined $new
                    || defined $new && $old ne $new);
    }

    return undef;
}

# ============================================================
# FHEM wird beendet
# ============================================================

sub EcoTrackerEmulator_Shutdown {
    my ($hash) = @_;

    EcoTrackerEmulator_Stop($hash);

    return undef;
}

# ============================================================
# Undef
# ============================================================

sub EcoTrackerEmulator_Undef {
    my ($hash, $arg) = @_;

    EcoTrackerEmulator_Stop($hash);

    return undef;
}

1;

=pod
=item device
=item summary    emulates an everHome EcoTracker (HTTP and mDNS)
=item summary_DE bildet einen everHome EcoTracker nach (HTTP und mDNS)

=begin html

<a id="EcoTrackerEmulator"></a>
<h3>EcoTrackerEmulator</h3>
<ul>
  Emulates an everHome EcoTracker in the local network. Energy systems that can read an EcoTracker get the values of any smart meter known to FHEM.<br>
  The values are provided via HTTP at <code>/v1/json</code>, the device is announced via mDNS as <code>_everhome._tcp</code>.<br>
  The announcement requires the program <code>avahi-publish-service</code> (Debian package avahi-utils).<br>
  HTTP access is not protected by a password: every device in the network can read the values.<br><br>

  <a id="EcoTrackerEmulator-define"></a>
  <b>Define</b>
  <ul>
    <code>define &lt;name&gt; EcoTrackerEmulator &lt;sourceDevice&gt; [&lt;phaseDevice&gt;]</code><br><br>
    <li><b>sourceDevice</b>: smart meter with total power (W) and energy counters (kWh, other units see attribute factorEnergy)</li>
    <li><b>phaseDevice</b>: optional, device with the power of each phase L1 to L3. It is only used if at least one of the attributes readingPowerL1 to readingPowerL3 is set. Without it, power is the total power and all phases are 0.</li>
    <br>Example:<br>
    <code>define ecoTracker EcoTrackerEmulator Smartmeter</code>
  </ul><br>

  <a id="EcoTrackerEmulator-set"></a>
  <b>Set</b>
  <ul>
    <li><a id="EcoTrackerEmulator-set-restart"></a><b>restart</b><br>
      Restarts the HTTP server and the mDNS announcement. Not required after changing attributes, they take effect immediately.</li>
  </ul><br>

  <a id="EcoTrackerEmulator-attr"></a>
  <b>Attributes</b>
  <ul>
    <li><a id="EcoTrackerEmulator-attr-port"></a><b>port</b> &lt;port&gt;<br>
      Port of the HTTP server, default 8080.</li>
    <li><a id="EcoTrackerEmulator-attr-serial"></a><b>serial</b> &lt;text&gt;<br>
      Serial number. Default is the MAC address of the network interface. It must be unique, also among different users.</li>
    <li><a id="EcoTrackerEmulator-attr-productid"></a><b>productid</b> &lt;text&gt;<br>
      Product number in the mDNS announcement, default 1137.</li>
    <li><a id="EcoTrackerEmulator-attr-serviceName"></a><b>serviceName</b> &lt;text&gt;<br>
      Name in the mDNS announcement, default <code>ecotracker-&lt;serial&gt;</code>.</li>
    <li><a id="EcoTrackerEmulator-attr-readingPower"></a><b>readingPower</b> &lt;reading&gt;<br>
      Total power in W of the sourceDevice, default SENSOR_MT681_Power_cur.</li>
    <li><a id="EcoTrackerEmulator-attr-readingEnergyIn"></a><b>readingEnergyIn</b> &lt;reading&gt;<br>
      Consumed energy in kWh, default SENSOR_MT681_Total_in.</li>
    <li><a id="EcoTrackerEmulator-attr-readingEnergyOut"></a><b>readingEnergyOut</b> &lt;reading&gt;<br>
      Energy fed into the grid in kWh, default SENSOR_MT681_Total_out.</li>
    <li><a id="EcoTrackerEmulator-attr-factorEnergy"></a><b>factorEnergy</b> &lt;number&gt;<br>
      Conversion factor for both energy counters: reading * factor = kWh, default 1. Use 0.001 if the smart meter provides Wh.</li>
    <li><a id="EcoTrackerEmulator-attr-readingPowerL1"></a><a id="EcoTrackerEmulator-attr-readingPowerL2"></a><a id="EcoTrackerEmulator-attr-readingPowerL3"></a><b>readingPowerL1, readingPowerL2, readingPowerL3</b> &lt;reading&gt;<br>
      Power of the phase in W, read from the phaseDevice. Phases that are not set count as 0 W.</li>
    <li><a id="EcoTrackerEmulator-attr-offsetL1"></a><a id="EcoTrackerEmulator-attr-offsetL2"></a><a id="EcoTrackerEmulator-attr-offsetL3"></a><b>offsetL1, offsetL2, offsetL3</b> &lt;W&gt;<br>
      Offset in W added to the phase, positive or negative. Only effective together with a phaseDevice.</li>
    <li><a href="#readingFnAttributes">readingFnAttributes</a></li>
  </ul><br>

  <a id="EcoTrackerEmulator-readings"></a>
  <b>Readings</b>
  <ul>
    The readings are updated with every HTTP request.<br>
    <li><b>state</b>: <code>listening</code>, <code>source data unavailable</code> (measured value or its timestamp is missing, requests are answered with status 503) or <code>error: ...</code></li>
    <li><b>power, powerPhase1, powerPhase2, powerPhase3</b>: power in W including offsets</li>
    <li><b>powerAvg</b>: average power of the last 60 seconds</li>
    <li><b>energyCounterIn, energyCounterOut</b>: energy counters in Wh</li>
    <li><b>agePower</b>: age of the power value in ms</li>
    <li><b>httpRequests</b>: number of answered requests</li>
    <li><b>serial</b>: serial number in use</li>
    <li><b>&lt;Device&gt;_Power, &lt;Device&gt;_PowerPhase1..3, &lt;Device&gt;_AgePower</b>: measured values without offset and their age, only when phases are used (instead of agePower)</li>
  </ul><br>
  The internal <code>MDNS</code> shows the state of the announcement. It is checked every minute and restarted if necessary.
</ul>

=end html

=begin html_DE

<a id="EcoTrackerEmulator"></a>
<h3>EcoTrackerEmulator</h3>
<ul>
  Bildet einen everHome EcoTracker im lokalen Netz nach. Energiesysteme, die einen EcoTracker abfragen k&ouml;nnen, erhalten so die Werte eines beliebigen in FHEM vorhandenen Smartmeters.<br>
  Die Werte werden per HTTP unter <code>/v1/json</code> bereitgestellt, das Ger&auml;t wird per mDNS als <code>_everhome._tcp</code> angek&uuml;ndigt.<br>
  F&uuml;r die Ank&uuml;ndigung wird das Programm <code>avahi-publish-service</code> ben&ouml;tigt (Debian-Paket avahi-utils).<br>
  Der HTTP-Zugriff ist nicht durch ein Passwort gesch&uuml;tzt: Jedes Ger&auml;t im Netz kann die Werte lesen.<br><br>

  <a id="EcoTrackerEmulator-define"></a>
  <b>Define</b>
  <ul>
    <code>define &lt;name&gt; EcoTrackerEmulator &lt;sourceDevice&gt; [&lt;phaseDevice&gt;]</code><br><br>
    <li><b>sourceDevice</b>: Smartmeter mit Gesamtleistung (W) und Energiez&auml;hlern (kWh, andere Einheiten siehe Attribut factorEnergy)</li>
    <li><b>phaseDevice</b>: optional, Ger&auml;t mit der Leistung je Phase L1 bis L3. Es wird nur verwendet, wenn mindestens eines der Attribute readingPowerL1 bis readingPowerL3 gesetzt ist. Ohne diese Angabe ist power die Gesamtleistung, und alle Phasen sind 0.</li>
    <br>Beispiel:<br>
    <code>define ecoTracker EcoTrackerEmulator Smartmeter</code>
  </ul><br>

  <a id="EcoTrackerEmulator-set"></a>
  <b>Set</b>
  <ul>
    <li><a id="EcoTrackerEmulator-set-restart"></a><b>restart</b><br>
      Startet HTTP-Server und mDNS-Ank&uuml;ndigung neu. Nach dem &Auml;ndern von Attributen ist das nicht n&ouml;tig, sie wirken sofort.</li>
  </ul><br>

  <a id="EcoTrackerEmulator-attr"></a>
  <b>Attribute</b>
  <ul>
    <li><a id="EcoTrackerEmulator-attr-port"></a><b>port</b> &lt;port&gt;<br>
      Port des HTTP-Servers, Vorgabe 8080.</li>
    <li><a id="EcoTrackerEmulator-attr-serial"></a><b>serial</b> &lt;text&gt;<br>
      Seriennummer. Vorgabe ist die MAC-Adresse der Netzwerkschnittstelle. Sie muss eindeutig sein, auch zwischen verschiedenen Nutzern.</li>
    <li><a id="EcoTrackerEmulator-attr-productid"></a><b>productid</b> &lt;text&gt;<br>
      Produktnummer in der mDNS-Ank&uuml;ndigung, Vorgabe 1137.</li>
    <li><a id="EcoTrackerEmulator-attr-serviceName"></a><b>serviceName</b> &lt;text&gt;<br>
      Name in der mDNS-Ank&uuml;ndigung, Vorgabe <code>ecotracker-&lt;serial&gt;</code>.</li>
    <li><a id="EcoTrackerEmulator-attr-readingPower"></a><b>readingPower</b> &lt;reading&gt;<br>
      Gesamtleistung in W des sourceDevice, Vorgabe SENSOR_MT681_Power_cur.</li>
    <li><a id="EcoTrackerEmulator-attr-readingEnergyIn"></a><b>readingEnergyIn</b> &lt;reading&gt;<br>
      Bezogene Energie in kWh, Vorgabe SENSOR_MT681_Total_in.</li>
    <li><a id="EcoTrackerEmulator-attr-readingEnergyOut"></a><b>readingEnergyOut</b> &lt;reading&gt;<br>
      Eingespeiste Energie in kWh, Vorgabe SENSOR_MT681_Total_out.</li>
    <li><a id="EcoTrackerEmulator-attr-factorEnergy"></a><b>factorEnergy</b> &lt;Zahl&gt;<br>
      Umrechnungsfaktor f&uuml;r beide Energiez&auml;hler: Messwert * Faktor = kWh, Vorgabe 1. Liefert das Smartmeter Wh, 0.001 angeben.</li>
    <li><a id="EcoTrackerEmulator-attr-readingPowerL1"></a><a id="EcoTrackerEmulator-attr-readingPowerL2"></a><a id="EcoTrackerEmulator-attr-readingPowerL3"></a><b>readingPowerL1, readingPowerL2, readingPowerL3</b> &lt;reading&gt;<br>
      Leistung der Phase in W, gelesen aus dem phaseDevice. Nicht gesetzte Phasen z&auml;hlen als 0 W.</li>
    <li><a id="EcoTrackerEmulator-attr-offsetL1"></a><a id="EcoTrackerEmulator-attr-offsetL2"></a><a id="EcoTrackerEmulator-attr-offsetL3"></a><b>offsetL1, offsetL2, offsetL3</b> &lt;W&gt;<br>
      Wert in W, der zur Phase addiert wird, positiv oder negativ. Wirkt nur zusammen mit einem phaseDevice.</li>
    <li><a href="#readingFnAttributes">readingFnAttributes</a></li>
  </ul><br>

  <a id="EcoTrackerEmulator-readings"></a>
  <b>Readings</b>
  <ul>
    Die Readings werden bei jeder HTTP-Anfrage aktualisiert.<br>
    <li><b>state</b>: <code>listening</code>, <code>source data unavailable</code> (Messwert oder dessen Zeitstempel fehlt, Anfragen werden mit Status 503 beantwortet) oder <code>error: ...</code></li>
    <li><b>power, powerPhase1, powerPhase2, powerPhase3</b>: Leistung in W einschlie&szlig;lich Offset</li>
    <li><b>powerAvg</b>: mittlere Leistung der letzten 60 Sekunden</li>
    <li><b>energyCounterIn, energyCounterOut</b>: Energiez&auml;hler in Wh</li>
    <li><b>agePower</b>: Alter des Leistungswertes in ms</li>
    <li><b>httpRequests</b>: Anzahl der beantworteten Anfragen</li>
    <li><b>serial</b>: verwendete Seriennummer</li>
    <li><b>&lt;Device&gt;_Power, &lt;Device&gt;_PowerPhase1..3, &lt;Device&gt;_AgePower</b>: Messwerte ohne Offset und deren Alter, nur bei Verwendung der Phasen (statt agePower)</li>
  </ul><br>
  Das Internal <code>MDNS</code> zeigt den Zustand der Ank&uuml;ndigung. Sie wird jede Minute gepr&uuml;ft und bei Bedarf neu gestartet.
</ul>

=end html_DE

=cut
