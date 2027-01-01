##############################################
# $Id$
#
# 72_WFRAC.pm - Mitsubishi Heavy WLAN-Modul WF-RAC (App Smart M-Air)
# Lokale Steuerung per HTTP(S), Port 51443, ohne Cloud.
#
# Copyright (c) 2026 RaspiLED (FHEM-Forum und GitHub)
# This module is free software; you can redistribute it and/or modify it
# under the terms of the GNU General Public License, version 2, as published
# by the Free Software Foundation. It is distributed WITHOUT ANY WARRANTY.
#
# Protokoll und Temperaturtabellen stammen aus pywfrac und der
# Mitsubishi-WF-RAC-Integration fuer Home Assistant. Dafuer gilt:
#
# MIT License
#
# Copyright (c) 2022 jeatheak
# Copyright (c) 2026 blues-sechseck
#
# Permission is hereby granted, free of charge, to any person obtaining a copy
# of this software and associated documentation files (the "Software"), to deal
# in the Software without restriction, including without limitation the rights
# to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
# copies of the Software, and to permit persons to whom the Software is
# furnished to do so, subject to the following conditions:
#
# The above copyright notice and this permission notice shall be included in all
# copies or substantial portions of the Software.
#
# THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
# IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
# FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
# AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
# LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
# OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
# SOFTWARE.
#
# define <name> WFRAC <IP> [<Intervall in Sekunden, mind. 30>]
# set <name> on|off|mode|desired-temp|fan|swingUD|swingLR|auto3D|statusRequest
# set <name> on-for-timer|off-for-timer|on-till|off-till
# set <name> register|unregister  -> Konto fuer aeltere Firmware
# attr <name> readonly 1  -> alle Schaltbefehle gesperrt
# attr <name> disable 1   -> keine Abfragen, keine Befehle
# attr <name> protocol, account, operatorId, deviceId -> siehe Hilfe unten
##############################################
package main;
use strict;
use warnings;
use HttpUtils;
use SetExtensions;
use JSON::PP ();   # gehoert zu Perl, kein Zusatzpaket noetig
use MIME::Base64;
use Time::HiRes qw(gettimeofday);

my @WFRAC_out = (
  -50.0,-50.0,-50.0,-50.0,-50.0,-48.9,-46.0,-44.0,-42.0,-41.0,-39.0,-38.0,-37.0,-36.0,-35.0,-34.0,
  -33.0,-32.0,-31.0,-30.0,-29.0,-28.5,-28.0,-27.0,-26.0,-25.5,-25.0,-24.0,-23.5,-23.0,-22.5,-22.0,
  -21.5,-21.0,-20.5,-20.0,-19.5,-19.0,-18.5,-18.0,-17.5,-17.0,-16.5,-16.0,-15.5,-15.0,-14.6,-14.3,
  -14.0,-13.5,-13.0,-12.6,-12.3,-12.0,-11.5,-11.0,-10.6,-10.3,-10.0,-9.6,-9.3,-9.0,-8.6,-8.3,
  -8.0,-7.6,-7.3,-7.0,-6.6,-6.3,-6.0,-5.6,-5.3,-5.0,-4.6,-4.3,-4.0,-3.7,-3.5,-3.2,
  -3.0,-2.6,-2.3,-2.0,-1.7,-1.5,-1.2,-1.0,-0.6,-0.3,0.0,0.2,0.5,0.7,1.0,1.3,
  1.6,2.0,2.2,2.5,2.7,3.0,3.2,3.5,3.7,4.0,4.2,4.5,4.7,5.0,5.2,5.5,
  5.7,6.0,6.2,6.5,6.7,7.0,7.2,7.5,7.7,8.0,8.2,8.5,8.7,9.0,9.2,9.5,
  9.7,10.0,10.2,10.5,10.7,11.0,11.2,11.5,11.7,12.0,12.2,12.5,12.7,13.0,13.2,13.5,
  13.7,14.0,14.2,14.4,14.6,14.8,15.0,15.2,15.5,15.7,16.0,16.2,16.5,16.7,17.0,17.2,
  17.5,17.7,18.0,18.2,18.5,18.7,19.0,19.2,19.4,19.6,19.8,20.0,20.2,20.5,20.7,21.0,
  21.2,21.5,21.7,22.0,22.2,22.5,22.7,23.0,23.2,23.5,23.7,24.0,24.2,24.5,24.7,25.0,
  25.2,25.5,25.7,26.0,26.2,26.5,26.7,27.0,27.2,27.5,27.7,28.0,28.2,28.5,28.7,29.0,
  29.2,29.5,29.7,30.0,30.2,30.5,30.7,31.0,31.3,31.6,32.0,32.2,32.5,32.7,33.0,33.2,
  33.5,33.7,34.0,34.3,34.6,35.0,35.2,35.5,35.7,36.0,36.3,36.6,37.0,37.2,37.5,37.7,
  38.0,38.3,38.6,39.0,39.3,39.6,40.0,40.3,40.6,41.0,41.3,41.6,42.0,42.3,42.6,43.0,
);
my @WFRAC_in = (
  -30.0,-30.0,-30.0,-30.0,-30.0,-30.0,-30.0,-30.0,-30.0,-30.0,-30.0,-30.0,-30.0,-30.0,-30.0,-30.0,
  -29.0,-28.0,-27.0,-26.0,-25.0,-24.0,-23.0,-22.5,-22.0,-21.0,-20.0,-19.5,-19.0,-18.0,-17.5,-17.0,
  -16.5,-16.0,-15.0,-14.5,-14.0,-13.5,-13.0,-12.5,-12.0,-11.5,-11.0,-10.5,-10.0,-9.5,-9.0,-8.6,
  -8.3,-8.0,-7.5,-7.0,-6.5,-6.0,-5.6,-5.3,-5.0,-4.5,-4.0,-3.6,-3.3,-3.0,-2.6,-2.3,
  -2.0,-1.6,-1.3,-1.0,-0.5,0.0,0.3,0.6,1.0,1.3,1.6,2.0,2.3,2.6,3.0,3.2,
  3.5,3.7,4.0,4.3,4.6,5.0,5.3,5.6,6.0,6.3,6.6,7.0,7.2,7.5,7.7,8.0,
  8.3,8.6,9.0,9.2,9.5,9.7,10.0,10.3,10.6,11.0,11.2,11.5,11.7,12.0,12.3,12.6,
  13.0,13.2,13.5,13.7,14.0,14.2,14.5,14.7,15.0,15.3,15.6,16.0,16.2,16.5,16.7,17.0,
  17.2,17.5,17.7,18.0,18.2,18.5,18.7,19.0,19.2,19.5,19.7,20.0,20.2,20.5,20.7,21.0,
  21.2,21.5,21.7,22.0,22.2,22.5,22.7,23.0,23.2,23.5,23.7,24.0,24.2,24.5,24.7,25.0,
  25.2,25.5,25.7,26.0,26.2,26.5,26.7,27.0,27.2,27.5,27.7,28.0,28.2,28.5,28.7,29.0,
  29.2,29.5,29.7,30.0,30.2,30.5,30.7,31.0,31.3,31.6,32.0,32.2,32.5,32.7,33.0,33.2,
  33.5,33.7,34.0,34.2,34.5,34.7,35.0,35.3,35.6,36.0,36.2,36.5,36.7,37.0,37.2,37.5,
  37.7,38.0,38.3,38.6,39.0,39.2,39.5,39.7,40.0,40.3,40.6,41.0,41.2,41.5,41.7,42.0,
  42.3,42.6,43.0,43.2,43.5,43.7,44.0,44.3,44.6,45.0,45.3,45.6,46.0,46.2,46.5,46.7,
  47.0,47.3,47.6,48.0,48.3,48.6,49.0,49.3,49.6,50.0,50.3,50.6,51.0,51.3,51.6,52.0,
);
my %WFRAC_mode = (0x00=>"auto", 0x04=>"dry", 0x08=>"cool", 0x0C=>"fan", 0x10=>"heat");
my %WFRAC_fan  = (7=>"auto", 0=>"1", 1=>"2", 2=>"3", 6=>"4");
my %WFRAC_modeR = reverse %WFRAC_mode;
my %WFRAC_fanR  = reverse %WFRAC_fan;

sub WFRAC_Initialize {
  my ($hash) = @_;
  $hash->{DefFn}    = "WFRAC_Define";
  $hash->{UndefFn}  = "WFRAC_Undef";
  $hash->{SetFn}    = "WFRAC_Set";
  $hash->{AttrFn}   = "WFRAC_Attr";
  $hash->{NotifyFn} = "WFRAC_Notify";
  $hash->{AttrList} = "disable:0,1 readonly:0,1 protocol:auto,https,http "
                    . "account:auto,V1,V2 operatorId deviceId $readingFnAttributes";
}

sub WFRAC_Define {
  my ($hash, $def) = @_;
  my @a = split(/\s+/, $def);
  return "Usage: define <name> WFRAC <IP> [Intervall]" if(@a < 3 || @a > 4);
  return "Ungueltige Adresse" if($a[2] !~ m/^[\w.\-]+$/);
  my $iv = $a[3] // 120;
  return "Intervall muss eine Zahl ab 30 sein" if($iv !~ m/^\d+$/ || $iv < 30);
  $hash->{HOST} = $a[2];
  $hash->{INTERVAL} = $iv;
  $hash->{NOTIFYDEV} = "global";
  $hash->{helper}{queue} = [];
  $hash->{helper}{fails} = 0;
  RemoveInternalTimer($hash);
  # versetzter Start, damit mehrere Geraete nicht gleichzeitig fragen
  InternalTimer(gettimeofday() + 3 + rand(10), "WFRAC_Poll", $hash);
  return undef;
}

sub WFRAC_Undef {
  my ($hash) = @_;
  RemoveInternalTimer($hash);
  HttpUtils_Close($hash->{helper}{http}) if($hash->{helper}{http});
  return undef;
}

sub WFRAC_Notify { return undef; }

sub WFRAC_Attr {
  my ($cmd, $name, $attr, $val) = @_;
  my $hash = $defs{$name};
  # Das Geraet hat fuer beide Kennungen nur 36 Zeichen Platz
  return "$attr: 1 bis 36 Zeichen aus A-Z a-z 0-9 . _ -"
    if($cmd eq "set" && $attr =~ m/^(operatorId|deviceId)$/ && $val !~ m/^[\w.\-]{1,36}$/a);
  if($attr eq "protocol") {
    return "protocol: auto, https, http" if($cmd eq "set" && $val !~ m/^(auto|https|http)$/);
    delete $hash->{PROTOCOL};
    WFRAC_Key($hash, "protocol", "");
  }
  return "account: auto, V1, V2" if($attr eq "account" && $cmd eq "set" && $val !~ m/^(auto|V1|V2)$/);
  if($attr eq "disable") {
    RemoveInternalTimer($hash, "WFRAC_Poll");
    if($cmd eq "set" && $val) {
      $hash->{helper}{queue} = [];
      readingsSingleUpdate($hash, "state", "disabled", 1);
    } else {
      InternalTimer(gettimeofday() + 2, "WFRAC_Poll", $hash);
    }
  }
  return undef;
}

# Werte, die einen Neustart ueberleben muessen (nicht in fhem.cfg)
sub WFRAC_Key {
  my ($hash, $key, $val) = @_;
  return "" if(!$hash->{FUUID});
  my $id = "WFRAC_$hash->{FUUID}_$key";
  if(defined($val)) { setKeyValue($id, $val eq "" ? undef : $val); return $val; }
  my ($err, $v) = getKeyValue($id);
  return $err ? "" : $v // "";
}

# Aeltere Firmware (Reihe WF-RAC, z.B. 010/131) spricht http, neuere https.
# Rueckgabe: Protokoll und ob es feststeht
sub WFRAC_Protocol {
  my ($hash) = @_;
  my $p = AttrVal($hash->{NAME}, "protocol", "auto");
  return ($p, 1) if($p ne "auto");
  if(!$hash->{PROTOCOL}) {
    my $k = WFRAC_Key($hash, "protocol");
    $hash->{PROTOCOL} = $k if($k =~ m/^https?$/);
  }
  return ($hash->{PROTOCOL}, 1) if($hash->{PROTOCOL});
  return ($hash->{helper}{tryProto} // "https", 0);
}

# Kontoverfahren nach derselben Regel wie die Hersteller-App:
# V2 (Konto = MAC) je nach Firmware, sonst V1 (eigene angemeldete operatorId)
sub WFRAC_Account {
  my ($model, $wifi, $mcu) = @_;
  $_ = defined($_) && m/^\s*(\d+)\s*$/ ? $1 : -1 for($wifi, $mcu);
  return $wifi >= 40 ? "V2" : "V1" if($model == 3);
  return ($mcu >= 140 && $mcu <= 199) || ($mcu >= 220 && $mcu <= 299) ? "V2" : "V1";
}

sub WFRAC_Operator {
  my ($hash) = @_;
  return AttrVal($hash->{NAME}, "operatorId", "") || WFRAC_Key($hash, "operatorId");
}

sub WFRAC_Poll {
  my ($hash) = @_;
  RemoveInternalTimer($hash, "WFRAC_Poll");
  return if(IsDisabled($hash->{NAME}));
  InternalTimer(gettimeofday() + $hash->{INTERVAL}, "WFRAC_Poll", $hash);
  WFRAC_Enqueue($hash, { cmd => "getAirconStat" })
    if(!grep { $_->{cmd} eq "getAirconStat" } @{$hash->{helper}{queue}});
}

sub WFRAC_Set {
  my ($hash, $name, $cmd, @a) = @_;
  my $list = "statusRequest:noArg";
  $list = "on:noArg off:noArg mode:auto,cool,heat,dry,fan "
        . "desired-temp:slider,18,0.5,30,1 fan:auto,1,2,3,4 swingUD:on,1,2,3,4 "
        . "swingLR:on,1,2,3,4,5,6,7 auto3D:on,off on-for-timer off-for-timer on-till off-till "
        . "register:noArg unregister:noArg $list"
    if(!AttrVal($name, "readonly", 0));
  return "Unknown argument, choose one of $list" if(!defined($cmd) || $cmd eq "?");
  return undef if(IsDisabled($name));

  if($cmd eq "statusRequest") { WFRAC_Poll($hash); return undef; }
  return "Unknown argument $cmd, choose one of $list" if($cmd !~ m/^(on|off|mode|desired-temp|fan|swingUD|swingLR|auto3D|(on|off)-(for-timer|till)|(un)?register)$/);
  return "$name steht auf readonly" if(AttrVal($name, "readonly", 0));

  return SetExtensions($hash, "on:noArg off:noArg", $name, $cmd, @a) if($cmd =~ m/-(for-timer|till)$/);
  if($cmd =~ m/register$/) {
    WFRAC_Enqueue($hash, { cmd => "getAirconStat", account => $cmd });
    return undef;
  }
  SetExtensionsCancel($hash) if($cmd =~ m/^(on|off)$/);

  my %w;
  if($cmd eq "on")     { $w{power} = 1; }
  elsif($cmd eq "off") { $w{power} = 0; }
  else {
    my $v = $a[0] // "";
    if($cmd eq "mode") {
      return "mode: auto, cool, heat, dry, fan" if(!defined($WFRAC_modeR{$v}));
      $w{mode} = $v;
    } elsif($cmd eq "desired-temp") {
      return "desired-temp: 18 bis 30" if($v !~ m/^\d+(\.\d+)?$/ || $v < 18 || $v > 30);
      $w{temp} = int($v * 2 + 0.5) / 2;
    } elsif($cmd eq "fan") {
      return "fan: auto, 1, 2, 3, 4" if(!defined($WFRAC_fanR{$v}));
      $w{fan} = $v;
    } elsif($cmd eq "swingUD") {
      return "swingUD: on, 1, 2, 3, 4" if($v !~ m/^(on|[1-4])$/);
      $w{ud} = $v;
      $w{entrust} = 0;   # eine feste Vorgabe beendet 3D-Auto
    } elsif($cmd eq "swingLR") {
      return "swingLR: on, 1 bis 7" if($v !~ m/^(on|[1-7])$/);
      $w{lr} = $v eq "on" ? 0 : $v;
      $w{entrust} = 0;
    } else {
      return "auto3D: on, off" if($v !~ m/^(on|off)$/);
      $w{entrust} = $v eq "on" ? 1 : 0;
    }
  }
  # Mehrere Befehle kurz hintereinander werden zu einem zusammengefasst
  %{$hash->{helper}{want}} = (%{$hash->{helper}{want} // {}}, %w);
  RemoveInternalTimer($hash, "WFRAC_StartWrite");
  InternalTimer(gettimeofday() + 1.3, "WFRAC_StartWrite", $hash);
  return undef;
}

# Schreiben heisst immer: frisch lesen, Wunsch einsetzen, ganzen Block senden
sub WFRAC_StartWrite {
  my ($hash) = @_;
  my $want = delete $hash->{helper}{want};
  return if(!$want || !%$want);
  WFRAC_Enqueue($hash, { cmd => "getAirconStat", want => $want, try => 1 }, 1);
}

sub WFRAC_Enqueue {
  my ($hash, $job, $front) = @_;
  if($front) { unshift @{$hash->{helper}{queue}}, $job; }
  else       { push    @{$hash->{helper}{queue}}, $job; }
  WFRAC_Next($hash);
}

# Das Modul vertraegt nur eine Verbindung gleichzeitig, dazwischen >= 1 s
sub WFRAC_Next {
  my ($hash) = @_;
  RemoveInternalTimer($hash, "WFRAC_Next");
  return if($hash->{helper}{busy} || !@{$hash->{helper}{queue}});
  my $wait = ($hash->{helper}{last} // 0) + 1.5 - gettimeofday();
  if($wait > 0) {
    InternalTimer(gettimeofday() + $wait, "WFRAC_Next", $hash);
    return;
  }
  my $job = shift @{$hash->{helper}{queue}};
  my $mac = $hash->{MAC} // "";
  my ($proto, $known) = WFRAC_Protocol($hash);
  $job->{proto} = $proto;
  my %body = (
    apiVer     => "1.0",
    command    => $job->{cmd},
    deviceId   => AttrVal($hash->{NAME}, "deviceId", "fhem"),
    operatorId => "fhem",
    timestamp  => int(time()),
    contents   => { airconId => ($mac || $hash->{helper}{airconId} || "x") },
  );
  if($job->{cmd} ne "getAirconStat") {
    if($hash->{ACCOUNT} eq "V2") {
      # Schreibformat ab Firmware 033/222: Konto = MAC des Geraets
      $body{apiVer}     = "2.0";
      $body{operatorId} = $mac;
      $body{opemode}    = 0 if($job->{cmd} eq "setAirconStat");
    } else {
      $body{operatorId} = WFRAC_Operator($hash);
    }
    if($job->{cmd} eq "setAirconStat") {
      $body{contents}{airconStat} = $job->{blob};
    } else {
      $body{contents}{accountId} = $body{operatorId};
    }
    if($job->{cmd} eq "updateAccountInfo") {
      $body{contents}{remote}   = 0;
      $body{contents}{timezone} = ($ENV{TZ} // "") =~ m{^(\w+/[\w/+\-]+)$} ? $1 : "Europe/Berlin";
    }
  }
  $hash->{helper}{busy} = 1;
  my $param = {
    url      => "$proto://$hash->{HOST}:51443/beaver/command/$job->{cmd}",
    timeout  => 20,
    method   => "POST",
    header   => "Content-Type: application/json",
    data     => JSON::PP::encode_json(\%body),
    sslargs  => { SSL_verify_mode => 0 },
    loglevel => 5,
    hash     => $hash,
    job      => $job,
    callback => \&WFRAC_Answer,
  };
  $hash->{helper}{http} = $param;
  HttpUtils_NonblockingGet($param);
}

sub WFRAC_Answer {
  my ($param, $err, $data) = @_;
  my $hash = $param->{hash};
  my $name = $hash->{NAME};
  my $job  = $param->{job};
  return if(!$name || !$defs{$name} || $defs{$name} != $hash);
  $hash->{helper}{busy} = 0;
  $hash->{helper}{last} = gettimeofday();
  delete $hash->{helper}{http};

  my $r = $err ? undef : eval { JSON::PP::decode_json($data // "") };
  my $c = ref($r) eq "HASH" && ref($r->{contents}) eq "HASH" ? $r->{contents} : undef;
  my $code = ref($r) eq "HASH" && defined($r->{result}) ? $r->{result} : "?";
  my $st = $c ? WFRAC_Decode($c->{airconStat}) : undef;

  if($job->{cmd} =~ m/AccountInfo$/) {
    WFRAC_AccountDone($hash, $job, $code, $err);
    WFRAC_Next($hash);
    return;
  }

  if($job->{cmd} eq "getAirconStat") {
    my (undef, $known) = WFRAC_Protocol($hash);
    if($st && !$known) {
      $hash->{PROTOCOL} = WFRAC_Key($hash, "protocol", $job->{proto});
    } elsif(!$st && !$known && $code eq "?") {
      # Protokoll noch unbekannt: gleich das andere versuchen
      $hash->{helper}{tryProto} = $job->{proto} eq "https" ? "http" : "https";
      if(!$job->{second}) {
        $job->{second} = 1;
        unshift @{$hash->{helper}{queue}}, $job;
        WFRAC_Next($hash);
        return;
      }
      delete $job->{second};
    }
  }

  if($job->{cmd} eq "setAirconStat" && (!$st || $code ne "0")) {
    Log3 $name, 3, "WFRAC $name: Befehl nicht angenommen (result $code) ".($err // "");
    my $hint = $code eq "2" && $hash->{ACCOUNT} eq "V1"
      ? " (operatorId nicht angemeldet? set $name register)" : "";
    readingsSingleUpdate($hash, "lastError", "Befehl abgelehnt, result $code$hint", 1)
      if(!WFRAC_Retry($hash, $job));
    WFRAC_Next($hash);
    return;
  }

  if(!$st) {
    my $n = ++$hash->{helper}{fails};
    Log3 $name, 4, "WFRAC $name: keine Antwort ($n) ".($err || "result $code");
    readingsSingleUpdate($hash, "lastError", "Befehl nicht gesendet, keine Antwort", 1)
      if($job->{want} && !WFRAC_Retry($hash, $job));
    readingsSingleUpdate($hash, "lastError", "$job->{account} nicht gesendet, keine Antwort", 1)
      if($job->{account});
    # Lange gar keine Antwort: Protokoll neu suchen (Firmware-Update, Tausch)
    if($n == 5 && AttrVal($name, "protocol", "auto") eq "auto") {
      delete $hash->{PROTOCOL};
      WFRAC_Key($hash, "protocol", "");
      $hash->{helper}{tryProto} = $job->{proto};
    }
    # Das Modul startet stuendlich kurz neu, erst drei Ausfaelle zaehlen
    if($n == 3) {
      readingsBeginUpdate($hash);
      readingsBulkUpdate($hash, "presence", "absent");
      readingsBulkUpdate($hash, "state", "absent");
      readingsEndUpdate($hash, 1);
    }
    WFRAC_Next($hash);
    return;
  }

  $hash->{helper}{fails} = 0;
  WFRAC_Feedback($hash, $st, $job->{cmd} eq "setAirconStat" ? $job->{want} : undef);
  WFRAC_Update($hash, $c, $st);
  WFRAC_AccountStart($hash, $job->{account}) if($job->{account});

  if($job->{want}) {
    if($job->{cmd} eq "getAirconStat") {
      if($hash->{ACCOUNT} eq "V2" && !$hash->{MAC}) {
        readingsSingleUpdate($hash, "lastError", "MAC unbekannt, Befehl nicht gesendet", 1);
      } elsif($hash->{ACCOUNT} eq "V1" && !WFRAC_Operator($hash)) {
        readingsSingleUpdate($hash, "lastError",
          "Befehl nicht gesendet, operatorId fehlt: attr $name operatorId oder set $name register", 1);
      } elsif(!IsDisabled($name) && !AttrVal($name, "readonly", 0)) {
        my $blob = WFRAC_Encode($st, $job->{want});
        unshift @{$hash->{helper}{queue}},
          { cmd => "setAirconStat", blob => $blob, want => $job->{want}, try => $job->{try} };
      }
    } else {
      Log3 $name, 4, "WFRAC $name: Befehl angenommen";
      readingsSingleUpdate($hash, "lastError", "none", 1) if(ReadingsVal($name, "lastError", "none") ne "none");
      RemoveInternalTimer($hash, "WFRAC_Poll");
      InternalTimer(gettimeofday() + 5, "WFRAC_Poll", $hash);
    }
  }
  WFRAC_Next($hash);
}

# Manche Geraete melden Byte 12 immer als 1, also weder Lamelle links/rechts
# noch 3D-Auto. Dort gilt der zuletzt gesendete Wert, sonst wuerde jeder
# weitere Befehl die Einstellung wieder loeschen.
sub WFRAC_Feedback {
  my ($hash, $st, $sent) = @_;
  my $name = $hash->{NAME};
  if($st->{raw}[12] != 1) {
    WFRAC_Key($hash, "feedbackLR", 1) if(!$hash->{helper}{feedbackLR});
    $hash->{helper}{feedbackLR} = 1;
    return;
  }
  $hash->{helper}{feedbackLR} //= WFRAC_Key($hash, "feedbackLR") ? 1 : 0;
  return if($hash->{helper}{feedbackLR});
  my $lr = ReadingsVal($name, "swingLR", "unknown");
  my $e3 = ReadingsVal($name, "auto3D", "unknown");
  $lr = $sent->{lr} ? $sent->{lr} : "on"      if($sent && defined($sent->{lr}));
  $e3 = $sent->{entrust} ? "on" : "off"       if($sent && defined($sent->{entrust}));
  $st->{lr}      = $lr =~ m/^[1-7]$/ ? $lr : 0;
  $st->{entrust} = $e3 eq "on" ? 1 : 0;
  $st->{lrText}  = $lr;
  $st->{e3Text}  = $e3;
}

# Anmelden belegt bei V1 einen von nur vier Kontoplaetzen, die das Geraet nie
# selbst freigibt. Deshalb nur auf Befehl und immer mit derselben Kennung.
sub WFRAC_AccountStart {
  my ($hash, $what) = @_;
  my $name = $hash->{NAME};
  return if(IsDisabled($name) || AttrVal($name, "readonly", 0));
  my $v2 = $hash->{ACCOUNT} eq "V2";
  my $e;
  if($v2 && $what eq "unregister") {
    $e = "unregister nicht moeglich, App und FHEM teilen sich hier ein Konto";
  } elsif($what eq "unregister" && AttrVal($name, "operatorId", "") ne "") {
    $e = "unregister nicht moeglich, operatorId aus dem Attribut kann der App gehoeren";
  } elsif($v2 && !$hash->{MAC}) {
    $e = "MAC unbekannt, $what nicht gesendet";
  } elsif(!$v2 && !WFRAC_Operator($hash)) {
    if($what eq "unregister") { $e = "unregister: keine operatorId bekannt"; }
    else {
      # genUUID aus fhem.pl liefert 40 Zeichen, das Geraet nimmt nur 36
      my $h = unpack("H*", pack("C*", map { int(rand(256)) } 1..16));
      $h =~ s/^(.{8})(.{4}).(.{3})(.)(.{3})(.{12})$/"$1-$2-4$3-".substr("89ab", hex($4) & 3, 1)."$5-$6"/e;
      WFRAC_Key($hash, "operatorId", $h);
    }
  }
  if($e) { readingsSingleUpdate($hash, "lastError", $e, 1); return; }
  unshift @{$hash->{helper}{queue}},
    { cmd => $what eq "register" ? "updateAccountInfo" : "deleteAccountInfo", account => $what };
}

sub WFRAC_AccountDone {
  my ($hash, $job, $code, $err) = @_;
  my $name = $hash->{NAME};
  my $what = $job->{account};
  if($code eq "0") {
    WFRAC_Key($hash, "operatorId", "") if($what eq "unregister");
    readingsBeginUpdate($hash);
    readingsBulkUpdate($hash, "account", $what eq "register" ? "registered" : "unregistered");
    readingsBulkUpdate($hash, "lastError", "none");
    readingsEndUpdate($hash, 1);
    return;
  }
  my %text = (2 => "alle vier Kontoplaetze belegt", 20 => "falsches Kontoverfahren, siehe attr account");
  my $t = $text{$code} ? "result $code, $text{$code}" : $code eq "?" ? "keine Antwort" : "result $code";
  Log3 $name, 3, "WFRAC $name: $what fehlgeschlagen ($t) ".($err // "");
  readingsSingleUpdate($hash, "lastError", "$what fehlgeschlagen: $t", 1);
}

# Befehl bis zu dreimal versuchen. Ein neuerer Wunsch hat Vorrang und
# uebernimmt nur die Werte, die er nicht selbst setzt.
sub WFRAC_Retry {
  my ($hash, $job) = @_;
  return 0 if(IsDisabled($hash->{NAME}) || $job->{try} >= 3);
  my ($later) = grep { $_->{want} } @{$hash->{helper}{queue}};
  if($later) {
    $later->{want} = { %{$job->{want}}, %{$later->{want}} };
  } elsif($hash->{helper}{want}) {
    $hash->{helper}{want} = { %{$job->{want}}, %{$hash->{helper}{want}} };
  } else {
    unshift @{$hash->{helper}{queue}},
      { cmd => "getAirconStat", want => $job->{want}, try => $job->{try} + 1 };
  }
  return 1;
}

sub WFRAC_Update {
  my ($hash, $c, $st) = @_;
  # remoteList enthaelt ab 033/222 die MAC des Geraets
  if(ref($c->{remoteList}) eq "ARRAY") {
    for my $m (@{$c->{remoteList}}) {
      if(defined($m) && $m =~ m/^[0-9a-f]{12}$/) { $hash->{MAC} = $m; last; }
    }
  }
  # aeltere Firmware meldet dort keine MAC, die airconId ist aber dieselbe
  my $id = $c->{airconId};
  if(defined($id) && !ref($id) && $id ne "") {
    $hash->{helper}{airconId} = $id;
    $hash->{MAC} = $id if(!$hash->{MAC} && $id =~ m/^[0-9a-f]{12}$/i);
  }
  my $wifi = ref($c->{wireless}) eq "HASH" ? $c->{wireless}{firmVer} : undef;
  my $mcu  = ref($c->{mcu})      eq "HASH" ? $c->{mcu}{firmVer}      : undef;
  my $acc  = AttrVal($hash->{NAME}, "account", "auto");
  if($acc ne "auto") { $hash->{ACCOUNT} = $acc; }
  elsif(defined($wifi) || defined($mcu) || !$hash->{ACCOUNT}) {
    $hash->{ACCOUNT} = WFRAC_Account($st->{model}, $wifi, $mcu);
  }
  $hash->{RAW} = unpack("H*", pack("C*", @{$st->{raw}}));
  my %r = (
    power => $st->{power} ? "on" : "off",
    mode  => $st->{mode},
    "desired-temp" => sprintf("%.1f", $st->{temp}),
    fan   => $st->{fan},
    swingUD => $st->{ud},
    compressor => $st->{compressor} ? "on" : "off",
    defrost => $st->{defrost} ? "on" : "off",
    error => $st->{error},
    presence => "present",
    firmware => join("/", $wifi // "?", $mcu // "?"),
    swingLR => $st->{lrText} // ($st->{lr} || "on"),
    auto3D  => $st->{e3Text} // ($st->{entrust} ? "on" : "off"),
    selfClean   => $st->{clean} ? "on" : "off",
    timerActive => $st->{timer} ? "on" : "off",
  );
  $r{temperature}   = sprintf("%.1f", $st->{intemp})  if(defined $st->{intemp});
  $r{outdoorTemp}   = sprintf("%.1f", $st->{outtemp}) if(defined $st->{outtemp});
  $r{energyRun}     = $st->{energy} if(defined $st->{energy});
  $r{state} = $st->{power} ? $st->{mode} : "off";
  # Fuer Homebridge: was das Geraet gerade wirklich tut
  $r{hvacAction} = !$st->{power} ? "off"
    : !$st->{compressor} || $st->{defrost} || $st->{mode} eq "fan" ? "idle"
    : $st->{mode} eq "heat" ? "heating"
    : $st->{mode} eq "auto" && defined($st->{intemp}) && $st->{intemp} < $st->{temp} ? "heating"
    : "cooling";
  readingsBeginUpdate($hash);
  readingsBulkUpdateIfChanged($hash, $_, $r{$_}) for(sort keys %r);
  readingsEndUpdate($hash, 1);
  $hash->{LAST_OK} = TimeNow();
}

sub WFRAC_Decode {
  my ($b64) = @_;
  return undef if(!defined($b64) || ref($b64));
  my @d = unpack("C*", decode_base64($b64));
  return undef if(@d < 42);
  my $o = $d[18] * 4 + 21;
  return undef if(@d < $o + 21);
  my @s = @d[$o .. $o + 17];
  my $n = $d[$o + 18];
  return undef if(@d < $o + 19 + $n * 4 + 2);
  my %st = (raw => \@s,
    power => ($s[2] & 3) == 1 ? 1 : 0,
    mode  => $WFRAC_mode{$s[2] & 0x3C} // "unknown",
    fan   => $WFRAC_fan{$s[3] & 0x0F} // "unknown",
    ud    => ($s[2] & 0xC0) == 0x40 ? "on" : (($s[3] & 0xF0) >> 4) + 1,
    lr    => ($s[12] & 3) == 1 ? 0 : ($s[11] & 31) + 1,
    entrust => ($s[12] & 12) == 4 ? 1 : 0,
    judge => ($s[8] & 8) ? 0 : 1,
    temp  => $s[4] / 2,
    compressor => ($s[9] & 2) ? 1 : 0,
    defrost    => ($s[9] & 1) ? 1 : 0,
    model => $s[0] & 127,
    vacant => $s[10] & 1,
    clean  => $s[15] & 1,
    timer  => ($s[14] & 2) ? 1 : 0,   # nach Bison (FHEM-Forum), sonst nirgends belegt
  );
  my $e = $s[6] & 127;
  $st{error} = ($s[6] & 128) ? sprintf("M%02d", $e) : $e ? "E$e" : "00";
  for my $i (0 .. $n - 1) {
    my ($t, $a, $b, $c) = @d[$o + 19 + $i * 4 .. $o + 22 + $i * 4];
    if($t == 0x80 && $a == 0x10)    { $st{outtemp} = $WFRAC_out[$b]; }
    elsif($t == 0x80 && $a == 0x20) { $st{intemp}  = $WFRAC_in[$b]; }
    elsif($t == 0x94 && $a == 0x10) { $st{energy}  = ($c * 256 + $b) * 0.25; }
  }
  return \%st;
}

sub WFRAC_Crc {
  my $crc = 0xFFFF;
  for my $b (@_) {
    $crc ^= $b << 8;
    for(1 .. 8) { $crc = $crc & 0x8000 ? (($crc << 1) ^ 0x1021) & 0xFFFF : ($crc << 1) & 0xFFFF; }
  }
  return ($crc & 255, $crc >> 8);
}

# Baut den Befehl wie die Hersteller-App: voller Zustand, nur Wunsch geaendert
sub WFRAC_Encode {
  my ($st, $w) = @_;
  my %n = (%$st, %$w);
  $n{fan}  = "auto" if(!defined($WFRAC_fanR{$n{fan}}));
  $n{mode} = "auto" if(!defined($WFRAC_modeR{$n{mode}}));
  $n{ud}   = 1      if($n{ud} !~ m/^(on|[1-4])$/);
  $n{lr}   = 0      if($n{lr} > 7);
  my $grp = $n{model} == 1 ? 1 : ($n{model} =~ m/^(2|3|4|6)$/) ? 2 : 0;
  my $m = $WFRAC_modeR{$n{mode}};
  my $f = $WFRAC_fanR{$n{fan}};
  my $t = int($n{temp} * 2);

  my @c = (0) x 18; my @r = (0) x 18;
  $c[5] = $r[5] = 255;
  $c[2] = ($n{power} ? 3 : 2) | 0x20 | $m;
  $r[2] = ($n{power} ? 1 : 0) | $m;
  $c[3] = 8 | $f;
  $r[3] = $f;
  if($n{ud} eq "on") { $c[2] |= 0xC0; $c[3] |= 0x80; $r[2] |= 0x40; }
  else { $c[2] |= 0x80; $c[3] |= 0x80 | (($n{ud} - 1) << 4); $r[3] |= ($n{ud} - 1) << 4; }
  $c[4] = $t | 0x80; $r[4] = $t;
  if($n{lr} == 0) { $c[12] |= 3; $c[11] |= 16; $r[12] |= 1; }
  else { $c[12] |= 2; $c[11] |= 16 + $n{lr} - 1; $r[11] |= $n{lr} - 1; }
  $c[12] |= $n{entrust} ? 12 : 8;
  $r[12] |= 4 if($n{entrust});
  if(!$n{judge}) { $c[8] |= 8; $r[8] |= 8; }
  $r[0] = $n{model};
  if($grp == 1) { $c[10] |= $n{vacant}; $r[10] |= $n{vacant}; }
  if($grp) { my $sc = $n{clean} ? 144 : 128; $c[12] |= $sc; $r[12] |= $sc; }

  my @tail = (1, 255, 255, 255, 255);
  @c = (@c, @tail); push @c, WFRAC_Crc(@c);
  @r = (@r, @tail); push @r, WFRAC_Crc(@r);
  return encode_base64(pack("C*", @c, @r), "");
}

1;

=pod
=item device
=item summary Mitsubishi Heavy air conditioners with WF-RAC module (local)
=item summary_DE Mitsubishi-Heavy-Klimageraete mit WF-RAC-Modul (lokal)
=begin html

<a id="WFRAC"></a>
<h3>WFRAC</h3>
<ul>
  Controls air conditioners by Mitsubishi Heavy Industries with the WLAN module
  WF-RAC (app Smart M-Air). The module talks to the unit directly in the local
  network (port 51443), no cloud is involved.<br>
  Firmware that uses https requires the Perl module IO::Socket::SSL. The
  certificate of the unit is not verified.<br><br>

  <a id="WFRAC-define"></a>
  <b>Define</b>
  <ul>
    <code>define &lt;name&gt; WFRAC &lt;IP&gt; [&lt;interval&gt;]</code><br><br>
    &lt;interval&gt; is the polling interval in seconds, at least 30, default 120.<br>
    Example: <code>define ac WFRAC 192.168.1.50 60</code><br><br>
    Protocol and account type are detected from the unit. Reading works right
    away. Older firmware (e.g. 010/131) only accepts commands from a registered
    operator id: call <code>set &lt;name&gt; register</code> once, or enter an
    id that is already registered with the attribute operatorId.<br>
    Call <code>set &lt;name&gt; unregister</code> before deleting such a device,
    because the unit never frees one of its four slots by itself.
  </ul><br>

  <a id="WFRAC-set"></a>
  <b>Set</b>
  <ul>
    <a id="WFRAC-set-on"></a>
    <li>on<br>switches the unit on</li>
    <a id="WFRAC-set-off"></a>
    <li>off<br>switches the unit off</li>
    <a id="WFRAC-set-mode"></a>
    <li>mode auto|cool|heat|dry|fan<br>operating mode. Does not switch the unit on.</li>
    <a id="WFRAC-set-desired-temp"></a>
    <li>desired-temp &lt;value&gt;<br>target temperature, 18 to 30 in steps of 0.5</li>
    <a id="WFRAC-set-fan"></a>
    <li>fan auto|1|2|3|4<br>fan speed</li>
    <a id="WFRAC-set-swingUD"></a>
    <li>swingUD on|1|2|3|4<br>vertical vane: swinging, or fixed from top (1) to
      bottom (4). Ends 3D auto.</li>
    <a id="WFRAC-set-swingLR"></a>
    <li>swingLR on|1|2|3|4|5|6|7<br>horizontal vanes: swinging, or fixed:
      1 left/left, 2 left/center, 3 center/center, 4 center/right,
      5 right/right, 6 left/right, 7 right/left. Ends 3D auto.</li>
    <a id="WFRAC-set-auto3D"></a>
    <li>auto3D on|off<br>3D auto</li>
    <a id="WFRAC-set-on-for-timer"></a>
    <li>on-for-timer &lt;seconds&gt;<br>switches on for the given time. All timers
      run in FHEM, not in the unit.</li>
    <a id="WFRAC-set-off-for-timer"></a>
    <li>off-for-timer &lt;seconds&gt;<br>switches off for the given time</li>
    <a id="WFRAC-set-on-till"></a>
    <li>on-till &lt;HH:MM&gt;<br>switches on until the given time</li>
    <a id="WFRAC-set-off-till"></a>
    <li>off-till &lt;HH:MM&gt;<br>switches off until the given time</li>
    <a id="WFRAC-set-register"></a>
    <li>register<br>registers an operator id with the unit. Needed once for older
      firmware (e.g. 010/131). The unit has only four slots.</li>
    <a id="WFRAC-set-unregister"></a>
    <li>unregister<br>frees the slot again. Only possible for an id that was
      created with register.</li>
    <a id="WFRAC-set-statusRequest"></a>
    <li>statusRequest<br>polls the unit immediately</li>
  </ul><br>

  <a id="WFRAC-attr"></a>
  <b>Attributes</b>
  <ul>
    <a id="WFRAC-attr-readonly"></a>
    <li>readonly 0|1<br>1: the unit is polled, but no commands are sent</li>
    <a id="WFRAC-attr-disable"></a>
    <li>disable 0|1<br>1: no polling, no commands</li>
    <a id="WFRAC-attr-protocol"></a>
    <li>protocol auto|https|http<br>default auto: the module tries both</li>
    <a id="WFRAC-attr-account"></a>
    <li>account auto|V1|V2<br>account type, default auto (chosen from the
      firmware). V1: registered operator id, V2: MAC address of the unit.</li>
    <a id="WFRAC-attr-operatorId"></a>
    <li>operatorId &lt;id&gt;<br>use an operator id that is already registered
      with the unit, at most 36 characters</li>
    <a id="WFRAC-attr-deviceId"></a>
    <li>deviceId &lt;id&gt;<br>device id belonging to the operator id, at most 36
      characters, default fhem</li>
  </ul><br>

  <a id="WFRAC-readings"></a>
  <b>Readings</b>
  <ul>
    <li>state<br>off, the operating mode, absent or disabled</li>
    <li>power, mode, desired-temp, fan, swingUD, swingLR, auto3D<br>current
      settings. Some units do not report swingLR and auto3D. Then the value last
      sent by FHEM is shown, or unknown.</li>
    <li>temperature, outdoorTemp<br>indoor and outdoor temperature in &deg;C</li>
    <li>energyRun<br>energy value reported by the unit</li>
    <li>hvacAction<br>what the unit is doing: off, idle, heating, cooling</li>
    <li>compressor, defrost<br>on or off</li>
    <li>error<br>error code of the unit, 00 if there is none</li>
    <li>presence<br>present, or absent after three polls without an answer</li>
    <li>firmware<br>firmware of the WLAN module / of the unit</li>
    <li>account<br>registered or unregistered, after the set command</li>
    <li>lastError<br>last problem with a command, none if there is none</li>
    <li>selfClean, timerActive<br>unconfirmed, the meaning of these bits is not
      certain</li>
  </ul>
</ul>

=end html
=begin html_DE

<a id="WFRAC"></a>
<h3>WFRAC</h3>
<ul>
  Steuert Klimager&auml;te von Mitsubishi Heavy Industries mit dem WLAN-Modul
  WF-RAC (App Smart M-Air). Das Modul spricht direkt im Heimnetz mit dem
  Ger&auml;t (Port 51443), ohne Cloud.<br>
  Firmware mit https braucht das Perl-Modul IO::Socket::SSL. Das Zertifikat des
  Ger&auml;ts wird nicht gepr&uuml;ft.<br><br>

  <a id="WFRAC-define"></a>
  <b>Define</b>
  <ul>
    <code>define &lt;Name&gt; WFRAC &lt;IP&gt; [&lt;Intervall&gt;]</code><br><br>
    &lt;Intervall&gt; ist der Abfrageabstand in Sekunden, mindestens 30, Vorgabe 120.<br>
    Beispiel: <code>define klima WFRAC 192.168.1.50 60</code><br><br>
    Protokoll und Kontoverfahren erkennt das Modul am Ger&auml;t. Lesen geht
    sofort. &Auml;ltere Firmware (z.B. 010/131) nimmt Befehle nur von einer
    angemeldeten Operator-ID an: einmal <code>set &lt;Name&gt; register</code>
    ausf&uuml;hren oder eine bereits angemeldete ID im Attribut operatorId
    eintragen.<br>
    Vor dem L&ouml;schen eines solchen Ger&auml;ts in FHEM
    <code>set &lt;Name&gt; unregister</code> ausf&uuml;hren, denn das
    Klimager&auml;t gibt seine vier Pl&auml;tze nie selbst frei.
  </ul><br>

  <a id="WFRAC-set"></a>
  <b>Set</b>
  <ul>
    <a id="WFRAC-set-on"></a>
    <li>on<br>schaltet das Ger&auml;t ein</li>
    <a id="WFRAC-set-off"></a>
    <li>off<br>schaltet das Ger&auml;t aus</li>
    <a id="WFRAC-set-mode"></a>
    <li>mode auto|cool|heat|dry|fan<br>Betriebsart. Schaltet das Ger&auml;t nicht ein.</li>
    <a id="WFRAC-set-desired-temp"></a>
    <li>desired-temp &lt;Wert&gt;<br>Solltemperatur, 18 bis 30 in Schritten von 0.5</li>
    <a id="WFRAC-set-fan"></a>
    <li>fan auto|1|2|3|4<br>L&uuml;fterstufe</li>
    <a id="WFRAC-set-swingUD"></a>
    <li>swingUD on|1|2|3|4<br>Lamelle oben/unten: schwenkend oder fest von oben (1)
      bis unten (4). Beendet 3D-Auto.</li>
    <a id="WFRAC-set-swingLR"></a>
    <li>swingLR on|1|2|3|4|5|6|7<br>Lamellen links/rechts: schwenkend oder fest:
      1 links/links, 2 links/Mitte, 3 Mitte/Mitte, 4 Mitte/rechts,
      5 rechts/rechts, 6 links/rechts, 7 rechts/links. Beendet 3D-Auto.</li>
    <a id="WFRAC-set-auto3D"></a>
    <li>auto3D on|off<br>3D-Auto</li>
    <a id="WFRAC-set-on-for-timer"></a>
    <li>on-for-timer &lt;Sekunden&gt;<br>schaltet f&uuml;r die angegebene Zeit ein.
      Alle Timer laufen in FHEM, nicht im Ger&auml;t.</li>
    <a id="WFRAC-set-off-for-timer"></a>
    <li>off-for-timer &lt;Sekunden&gt;<br>schaltet f&uuml;r die angegebene Zeit aus</li>
    <a id="WFRAC-set-on-till"></a>
    <li>on-till &lt;HH:MM&gt;<br>schaltet bis zur angegebenen Uhrzeit ein</li>
    <a id="WFRAC-set-off-till"></a>
    <li>off-till &lt;HH:MM&gt;<br>schaltet bis zur angegebenen Uhrzeit aus</li>
    <a id="WFRAC-set-register"></a>
    <li>register<br>meldet eine Operator-ID am Ger&auml;t an. Bei &auml;lterer
      Firmware (z.B. 010/131) einmal n&ouml;tig. Das Ger&auml;t hat nur vier
      Pl&auml;tze.</li>
    <a id="WFRAC-set-unregister"></a>
    <li>unregister<br>gibt den Platz wieder frei. Geht nur mit einer ID, die mit
      register angelegt wurde.</li>
    <a id="WFRAC-set-statusRequest"></a>
    <li>statusRequest<br>fragt das Ger&auml;t sofort ab</li>
  </ul><br>

  <a id="WFRAC-attr"></a>
  <b>Attribute</b>
  <ul>
    <a id="WFRAC-attr-readonly"></a>
    <li>readonly 0|1<br>1: das Ger&auml;t wird abgefragt, Schaltbefehle sind gesperrt</li>
    <a id="WFRAC-attr-disable"></a>
    <li>disable 0|1<br>1: keine Abfragen, keine Befehle</li>
    <a id="WFRAC-attr-protocol"></a>
    <li>protocol auto|https|http<br>Vorgabe auto: das Modul probiert beide</li>
    <a id="WFRAC-attr-account"></a>
    <li>account auto|V1|V2<br>Kontoverfahren, Vorgabe auto (nach Firmware).
      V1: angemeldete Operator-ID, V2: MAC-Adresse des Ger&auml;ts.</li>
    <a id="WFRAC-attr-operatorId"></a>
    <li>operatorId &lt;ID&gt;<br>eine bereits am Ger&auml;t angemeldete Operator-ID
      nutzen, h&ouml;chstens 36 Zeichen</li>
    <a id="WFRAC-attr-deviceId"></a>
    <li>deviceId &lt;ID&gt;<br>Device-ID zur Operator-ID, h&ouml;chstens 36 Zeichen,
      Vorgabe fhem</li>
  </ul><br>

  <a id="WFRAC-readings"></a>
  <b>Readings</b>
  <ul>
    <li>state<br>off, die Betriebsart, absent oder disabled</li>
    <li>power, mode, desired-temp, fan, swingUD, swingLR, auto3D<br>aktuelle
      Einstellungen. Manche Ger&auml;te melden swingLR und auto3D nicht. Dann
      steht dort der zuletzt von FHEM gesendete Wert oder unknown.</li>
    <li>temperature, outdoorTemp<br>Innen- und Au&szlig;entemperatur in &deg;C</li>
    <li>energyRun<br>vom Ger&auml;t gemeldeter Energiewert</li>
    <li>hvacAction<br>was das Ger&auml;t gerade tut: off, idle, heating, cooling</li>
    <li>compressor, defrost<br>on oder off</li>
    <li>error<br>Fehlercode des Ger&auml;ts, 00 ohne Fehler</li>
    <li>presence<br>present, oder absent nach drei Abfragen ohne Antwort</li>
    <li>firmware<br>Firmware des WLAN-Moduls / des Ger&auml;ts</li>
    <li>account<br>registered oder unregistered, nach dem Set-Befehl</li>
    <li>lastError<br>letztes Problem mit einem Befehl, sonst none</li>
    <li>selfClean, timerActive<br>unbest&auml;tigt, die Bedeutung dieser Bits ist
      nicht gesichert</li>
  </ul>
</ul>

=end html_DE
=cut
