###############################################################################
# $Id$
#
#  70_LGTVwebOS.pm
#
#  (Maintainer) jowiemann https://forum.fhem.de/index.php?action=profile
#
#  The module enables native, asynchronous control of LG Smart TVs running webOS
#  via the encrypted WebSocket protocol (wss://). It utilizes a persistent,
#  event-driven connection to provide real-time updates on state changes
#  (such as volume, app switching, or channel changes) as readings.
#  
#  Copyright notice
#
#  This script is free software; you can redistribute it and/or modify
#  it under the terms of the GNU General Public License as published by
#  the Free Software Foundation; either version 2 of the License, or
#  (at your option) any later version.
#
#  The GNU General Public License can be found at
#  http://www.gnu.org/copyleft/gpl.html.
#  A copy is found in the text file GPL.txt and important notices to the license
#  from the author is found in LICENSE.txt distributed with these scripts.
#
#  This script is distributed in the hope that it will be useful,
#  but WITHOUT ANY WARRANTY; without even the implied warranty of
#  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
#  GNU General Public License for more details.
#
#  This copyright notice MUST APPEAR in all copies of the script!
#
##############################################################################
#
# define <name> LGTVwebOS ip
#
##############################################################################
package LGTVwebOS;
use strict;
use warnings;
use FHEM::Meta;

use GPUtils qw(:all);
use Exporter ('import');
our @EXPORT_OK = qw();
our %EXPORT_TAGS = (all => [@EXPORT_OK]);

BEGIN {
    GP_Import( qw(
        readingFnAttributes
        FW_CSRF
        defs
        attr
        init_done
    ));

    GP_Export( qw(
        LGTVwebOS_Initialize
    ));
};

sub main::LGTVwebOS_Initialize { goto &LGTVwebOS_Initialize_Modul }
# end handle package
our $ModulVersion = "26.12.19";

###############################################################################
# perl includes
our $missingModul = "";

eval "use MIME::Base64;1"                        or $missingModul .= "MIME::Base64 ";
eval "use IO::Socket::SSL qw(SSL_VERIFY_NONE);1" or $missingModul .= "IO::Socket::SSL ";
eval "use Encode;1"                              or $missingModul .= "Encode ";
eval "use Data::Dumper;1"                        or $missingModul .= "Data::Dumper ";
eval "use Time::Local;1"                         or $missingModul .= "Time::Local ";
eval "use JSON ();1"                             or $missingModul .= "JSON ";             # sudo apt-get install libjson-perl

###############################################################################
sub LGTVwebOS_Initialize_Modul($) {
    my ($hash) = @_;

    $hash->{DefFn}    = "LGTVwebOS::LGTVwebOS_Define_Modul";
    $hash->{UndefFn}  = "LGTVwebOS::LGTVwebOS_Undefine_Modul";
    $hash->{DeleteFn} = "LGTVwebOS::LGTVwebOS_Delete_Modul";
    $hash->{SetFn}    = "LGTVwebOS::LGTVwebOS_Set_Modul";
    $hash->{ReadFn}   = "LGTVwebOS::LGTVwebOS_Read_Modul";
    $hash->{AttrFn}   = "LGTVwebOS::LGTVwebOS_Attr_Modul";
    $hash->{RenameFn} = "LGTVwebOS::LGTVwebOS_Rename_Modul";
    $hash->{NotifyFn} = "LGTVwebOS::LGTVwebOS_Notify_Modul";
    $hash->{AttrList} = "macAddress disable:0,1 " . $main::readingFnAttributes;
}

###############################################################################
sub LGTVwebOS_Define_Modul($$) {
    my ($hash, $def) = @_;
    my @a = split("[ \t]+", $def);

    return "Usage: define <name> LGTVwebOS <IP_Adresse>" if (@a < 3);

    my $name = $a[0];
    my $ip   = $a[2];

    # $hash->{NOTIFYDEV} = "global";
    $hash->{NAME}      = $name;
    $hash->{VERSION}   = $ModulVersion;

    $hash->{IP}        = $ip;
    $hash->{PORT}      = 3001;
    $hash->{msgId}     = 1;
    $hash->{STATE}     = "";
    $hash->{CHANNELS}  = {}; 

    if ($missingModul) {
      return "Attention - Cannot start Modul because Perl modul's ( $missingModul ) missing on this system.";
    }

    $hash->{helper}{APP_MAP}    = {}; # Interner Speicher: Schöne_Name -> App_ID
    $hash->{helper}{INPUTS}     = {}; # Interner Speicher: Schöne_Name -> App_ID
    $hash->{helper}{BUFFER}     = "";
    $hash->{helper}{PrgEndTime} = 0;

    if (main::IsDisabled($name)) {
      main::readingsSingleUpdate($hash, "state", "disabled", 0);
    } else {
      main::readingsSingleUpdate($hash, "state", "initializing", 0);
      main::InternalTimer(time() + 1, "LGTVwebOS::LGTVwebOS_Connect", $hash, 0);
    }

    return undef;
}

###############################################################################
sub LGTVwebOS_Notify_Modul($$)
{
  my ($own_hash, $dev_hash) = @_;
  my $ownName = $own_hash->{NAME}; # own name / hash
 
  return "" if(main::IsDisabled($ownName)); # Return without any further action if the module is disabled
 
  my $devName = $dev_hash->{NAME}; # Device that created the events
  my $events = main::deviceEvents($dev_hash, 1);

  if($devName eq "global" && grep(m/^INITIALIZED|REREADCFG$/, @{$events}))
  {

     # initialize DEGUB LOg function
     # LGTVwebOS_dbgLogInit($own_hash, "init", "verbose", main::AttrVal($ownName, "verbose", -1));
     # end initialize DEGUB LOg function

     if (!main::IsDisabled($ownName)) {
       main::RemoveInternalTimer($own_hash);
       main::readingsSingleUpdate($own_hash, "state", "initializing", 0);
       main::InternalTimer(time() + 1, "LGTVwebOS::LGTVwebOS_Connect", $own_hash, 0);
     }
  }
}

###############################################################################
sub LGTVwebOS_Undefine_Modul($$) {
    my ($hash, $arg) = @_;
    my $name = $hash->{NAME};

    main::RemoveInternalTimer($hash);

    delete($main::selectlist{$name});
    if (defined($hash->{CD})) {
        close($hash->{CD});
        delete($hash->{CD});
    }
    delete($hash->{FD});

    return undef;
}

###############################################################################
sub LGTVwebOS_Delete_Modul($$)
{
   my ( $hash, $name ) = @_;

   my $index = $hash->{TYPE}."_".$hash->{NAME}."_pairKey";
   main::setKeyValue($index, undef);

   return undef;

}

###############################################################################
sub LGTVwebOS_Rename_Modul($$)
{
  my ($new, $old) = @_;

  my $hash = $defs{$new};
  my $hashOld = $defs{$old};

  my $old_index = "LGTVwebOS_".$old."_pairKey";
  my $new_index = "LGTVwebOS_".$new."_pairKey";

  my ($err, $storedKey);
  ($err, $storedKey) = main::getKeyValue($old_index);

  my $errSet = main::setKeyValue($new_index, $storedKey);

  $storedKey = undef;
  my $errDel = main::setKeyValue($old_index, undef);

  if(defined($errDel)) {
    main::Log3 $hash, 2, "unable to delete $old_index password from file: $errDel";
  }

  main::RemoveInternalTimer($hashOld);

  if (!main::IsDisabled($new)) {
    main::readingsSingleUpdate($hash, "state", "initializing", 0);
    main::InternalTimer(time() + 1, "LGTVwebOS::LGTVwebOS_Connect", $hash, 0);
  }

}


###############################################################################
sub LGTVwebOS_Attr_Modul(@) {
   my ($cmd, $name, $attr_name, $attr_val) = @_;
   my $hash = $defs{$name};

   if ($attr_name eq "disable") {

     if ($cmd eq "set") {
       return "Invalid value for disable: must be '0' or '1'" if($attr_val !~ /^(0|1)$/ );
       if($attr_val == 0) {
         if (main::IsDisabled($name)) {
           main::readingsSingleUpdate($hash, "state", "initializing", 0);
           main::InternalTimer(time() + 1, "LGTVwebOS::LGTVwebOS_Connect", $hash, 0);
         }
       } else {
         main::RemoveInternalTimer($hash);
         main::readingsSingleUpdate($hash, "state", "disabled", 0);
       }
     }
 
     if ($cmd eq "del" && main::IsDisabled($name)) {
       main::readingsSingleUpdate($hash, "state", "initializing", 0);
       main::InternalTimer(time() + 1, "LGTVwebOS::LGTVwebOS_Connect", $hash, 0);
     }
   }

   if ($attr_name eq "macAddress") {
     if ($cmd eq "set") {
       return "Invalid value for macAddress: $attr_val" if($attr_val !~ /\A(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}\z/i );
       main::Log3 $name, 3, "LGTVwebOS ($name): macAddress set to $attr_val";
     }
   }
 

   if ($init_done) {
        if ($attr_name =~ /^(disable)$/) {
#          my $new_val = ($cmd eq "set") ? $attr_val : undef;
#          return $err if ($err);
        }
        elsif ($attr_name eq "userReadings") {
#          my $new_val = ($cmd eq "set") ? $attr_val : undef;
        }
   }

   return undef;
}

###############################################################################
sub LGTVwebOS_Connect($) {
    my ($hash) = @_;
    my $name = $hash->{NAME};

    return if (main::IsDisabled($name));

    return if (main::ReadingsVal($name, "state", "") eq "connected" || main::ReadingsVal($name, "state", "") eq "connecting");

    main::Log3 $name, 4, "LGTVwebOS ($name): Starte ausfallsicheren Krypto-Handshake zu $hash->{IP}:$hash->{PORT}...";
    $hash->{helper}{BUFFER} = "";

    my $socket = IO::Socket::SSL->new(
        PeerHost        => $hash->{IP},
        PeerPort        => $hash->{PORT},
        Proto           => 'tcp',
        Timeout         => 5,
        Blocking        => 1, 
        SSL_verify_mode => 0 #SSL_VERIFY_NONE
    );

    if (!$socket) {
        if (main::ReadingsVal($name, "state", "") ne "disconnected") {
            main::readingsBeginUpdate($hash);
            main::readingsBulkUpdate($hash, "state", "disconnected");
            main::readingsEndUpdate($hash, 1);
        }
        main::InternalTimer(time() + 30, "LGTVwebOS::LGTVwebOS_Connect", $hash, 0);
        return;
    }

    $hash->{CD}     = $socket;
    $hash->{FD}     = $socket->fileno(); 
    main::readingsBeginUpdate($hash);
    main::readingsBulkUpdate($hash, "state", "connecting");
    main::readingsEndUpdate($hash, 1);
    $hash->{helper}{BUFFER} = "";

    $main::selectlist{$name} = $hash;
    main::RemoveInternalTimer($hash);
    main::InternalTimer(time() + 10, "LGTVwebOS::LGTVwebOS_CheckConnectTimeout", $hash, 0);

    my $key = encode_base64(join("", map { chr(int(rand(256))) } 1..16), "");
    $key =~ s/\s+//g;

    my $crlf = chr(13) . chr(10);
    my $handshake = "GET / HTTP/1.1" . $crlf .
                    "Host: " . $hash->{IP} . $crlf .
                    "Upgrade: websocket" . $crlf .
                    "Connection: Upgrade" . $crlf .
                    "Sec-WebSocket-Key: " . $key . $crlf .
                    "Sec-WebSocket-Version: 13" . $crlf . $crlf;

    syswrite($socket, $handshake);
}

###############################################################################
sub LGTVwebOS_CheckConnectTimeout($) {
    my ($hash) = @_;
    my $name = $hash->{NAME};
    if (main::ReadingsVal($name, "state", "") eq "connecting") {
        main::Log3 $name, 3, "LGTVwebOS ($name): Handshake-Timeout, setze Verbindung zurueck.";
        LGTVwebOS_Disconnect($hash);
    }
}

###############################################################################
sub LGTVwebOS_Disconnect($) {
    my ($hash) = @_;
    my $name = $hash->{NAME};

    main::RemoveInternalTimer($hash);

    delete($main::selectlist{$name});
    if (defined($hash->{CD})) {
        close($hash->{CD});
        delete($hash->{CD});
    }
    delete($hash->{FD});

    $hash->{helper}{BUFFER}          = "";
    $hash->{helper}{LAST_CHANNEL_ID} = "";
    delete $hash->{helper}{PING_SENT};

    # Nur einmalig bei Statuswechsel auf disconnected mit Level 3 loggen!
    if (main::ReadingsVal($name, "state", "") ne "disconnected") {
        main::readingsSingleUpdate($hash, "state", "disconnected", 1);
        main::Log3 $name, 3, "LGTVwebOS ($name) - Verbindung zum Fernseher verloren.";
    }

    # Backoff-Intervall schrittweise bis max. 60 Sekunden erhöhen, wenn TV aus bleibt
    my $delay = $hash->{helper}{RECONNECT_DELAY} // 15;
    $hash->{helper}{RECONNECT_DELAY} = ($delay < 60) ? $delay * 2 : 60;

    main::InternalTimer(main::gettimeofday() + $delay, "LGTVwebOS::LGTVwebOS_Connect", $hash, 0);
}

###############################################################################
sub LGTVwebOS_Ping($) {
    my ($hash) = @_;
    my $name = $hash->{NAME};

    return if (main::IsDisabled($name));

    my $status = main::ReadingsVal($name, "state", "disconnected");
    if ($status eq "connected" && defined($hash->{CD})) {
        if (defined($hash->{helper}{PING_SENT}) && (time() - $hash->{helper}{PING_SENT}) > 15) {
            main::Log3 $name, 3, "LGTVwebOS ($name): Keine Antwort auf Ping (TV ausgeschaltet?). Trenne tote Verbindung.";
            delete $hash->{helper}{PING_SENT};
            LGTVwebOS_Disconnect($hash);
            return;
        }
        $hash->{helper}{PING_SENT} = time();
        # Fragt aktiv den PowerState ab -> erkennt QuickStart+ Standby und Aufwachen zuverlässig!
        LGTVwebOS_Write($hash, { type => "request", id => "ping_power", uri => "ssap://com.webos.service.tvpower/power/getPowerState" });
    }
    main::InternalTimer(main::gettimeofday() + 15, "LGTVwebOS::LGTVwebOS_Ping", $hash, 0);
}

###############################################################################
sub LGTVwebOS_Write($$) {
    my ($hash, $data_hash) = @_;
    my $socket = $hash->{CD};
    return if (!$socket);

    my $payload = JSON::encode_json($data_hash);
    my $length = length($payload); 
    my $frame = pack('C', 0x81); 
    
    if ($length <= 125) { $frame .= pack('C', $length | 0x80); } 
    elsif ($length <= 65535) { $frame .= pack('C', 126 | 0x80) . pack('n', $length); } 
    else { $frame .= pack('C', 127 | 0x80) . pack('Q>', $length); }
    
    my @mask = (int(rand(256)), int(rand(256)), int(rand(256)), int(rand(256)));
    $frame .= pack('C4', @mask);
    for (my $i = 0; $i < $length; $i++) {
        $frame .= pack('C', ord(substr($payload, $i, 1)) ^ $mask[$i % 4]);
    }
    syswrite($socket, $frame);
}

###############################################################################
sub LGTVwebOS_Set_Modul($@) {
    my ($hash, @a) = @_;
    my $name = shift(@a);
    my $cmd  = shift(@a);
    my $arg  = join(" ", @a);
    my $argc = $arg;

    $hash->{msgId}++;
    my $id = "cmd_" . $hash->{msgId};
    my $uri = "";
    my $payload = {};

    my $list;

    if (defined($arg) && !utf8::is_utf8($arg)) {
      utf8::decode($arg);
    }

    if(!main::IsDisabled($name)) {
      $list = "on:noArg "
            . "reConnect:noArg";
    
      if ($cmd eq "on") {
        my $mac = main::AttrVal($name, "macAddress", "");
        if ($mac ne "") {
            $mac =~ s/[: -]//g;
            my $raw_mac = pack('H*', $mac);
            my $magic_pkt = pack('C*', 0xff, 0xff, 0xff, 0xff, 0xff, 0xff) . ($raw_mac x 16);
            my $sock = IO::Socket::INET->new(Proto => 'udp', Broadcast => 1, Timeout => 3);
            if ($sock) {
                my $dest = sockaddr_in(9, main::inet_aton('255.255.255.255'));
                send($sock, $magic_pkt, 0, $dest); close($sock);
            }
        }
        LGTVwebOS_Connect($hash);
        return undef;
      }

      if ($cmd eq "reConnect") {
        main::readingsSingleUpdate($hash, "state", "initializing", 0);
        main::InternalTimer(time() + 1, "LGTVwebOS::LGTVwebOS_Connect", $hash, 0);
        return undef;
      }

      if( main::ReadingsVal($name, "hardwarePowerState", "none") eq "Active") {

        # Dynamisches Befehls-Dropdown für das Fhem Web-UI generieren
        my $app_dropdown = "youtube,amazon,netflix,browser,livetv";
        if (exists($hash->{helper}{APP_MAP}) && ref($hash->{helper}{APP_MAP}) eq 'HASH' && scalar(keys %{$hash->{helper}{APP_MAP}}) > 0) {
          $app_dropdown = "livetv," . join(",", sort keys %{$hash->{helper}{APP_MAP}});
        }

        my $inputs_dropdown = "HDMI_1,HDMI_2,HDMI_3,LiveTV";
        if (exists($hash->{helper}{INPUTS}) && ref($hash->{helper}{INPUTS}) eq 'HASH' && scalar(keys %{$hash->{helper}{INPUTS}}) > 0) {
          $inputs_dropdown = "livetv," . join(",", sort keys %{$hash->{helper}{INPUTS}});
        }

        $list .= " "
               . "off:noArg "
               . "volume "
               . "volumeUp:noArg "
               . "volumeDown:noArg "
               . "mute:on,off "
               . "input:$inputs_dropdown "
               . "app:$app_dropdown  "
               . "updateAppList:noArg  "
               . "msgNotify  "
               . "msgAlert "
               . "media:play,pause,stop,rewind,fastForward,skipForward,skipBackward "
               . "pictureMode:vivid,standard,eco,cinema,sports,game "
               . "energySaving:off,min,med,max,screen_off,screen_on "
               . "showHome:noArg "
               . "showSettings:noArg "
               . "channel "
               . "channelUp:noArg "
               . "channelDown:noArg "
               . "station "
               . "update:noArg";

        if ($cmd eq "off") {
          $uri = "ssap://system/power/turnOff";
          LGTVwebOS_Write($hash, { type => "request", id => $id, uri => $uri, payload => $payload });
          $uri = "ssap://system/turnOff";
          LGTVwebOS_Write($hash, { type => "request", id => $id, uri => $uri, payload => $payload });
          $uri = "";

        } elsif ($cmd eq "update") {
          $uri = "";

          # Ruft externe Input-Liste ab
          LGTVwebOS_Write($hash, { type => "request", id => "cmd_get_input", uri => "ssap://tv/getExternalInputList" });

          # Ruft die Kanalliste ab
          LGTVwebOS_Write($hash, { type => "request", id => "cmd_get_channels", uri => "ssap://tv/getChannelList", payload => { mode => "all" } });

          # Gerätedaten für Modell und Label anfordern
          LGTVwebOS_Write($hash, { type => "request", id => "cmd_get_system_info", uri => "ssap://system/getSystemInfo" });

          # gesperrt durch webOS
          # LGTVwebOS_Write($hash, { type => "request", id => "cmd_get_sw_info", uri => "ssap://com.webos.service.update/getCurrentSWInformation" });

          # NEU: Holt die installierten Apps vollautomatisch direkt nach dem Verbindungsaufbau
          # LGTVwebOS_Write($hash, { type => "request", id => "cmd_get_apps", uri => "ssap://com.webos.applicationManager/listApps" });

          # NEU: Holt das aktuelle Programm
          #if (main::ReadingsVal($name, "currentApp", "none") =~ /livetv/) {
            LGTVwebOS_Write($hash, { type => "request", id => "sub_program_info", uri => "ssap://tv/getChannelCurrentProgramInfo" });
            my $channelId = main::ReadingsVal($name, ".currentChannelId", "");
            LGTVwebOS_Write($hash, { type => "request", id => "cmd_get_program_info", uri => "ssap://tv/getChannelProgramInfo" });
          #}
                    
          main::Log3 $name, 3, "LGTVwebOS ($name): update angefordert.";

        } elsif ($cmd eq "updateAppList") {
          $id = "cmd_get_apps";
          $uri = "ssap://com.webos.applicationManager/listApps";

        } elsif ($cmd eq "volume") {
          $uri = "ssap://audio/setVolume";
          $payload = { volume => int($arg) };

        } elsif ($cmd eq "volumeUp") {
          $uri = "ssap://audio/volumeUp";

        } elsif ($cmd eq "volumeDown") {
          $uri = "ssap://audio/volumeDown";

        } elsif ($cmd eq "mute") {
          $uri = "ssap://audio/setMute";
          $payload = { mute => ($arg eq "on" ? JSON::true : JSON::false) };

        } elsif ($cmd eq "input") {
          $uri = "ssap://tv/switchInput";
          $payload = { inputId => $arg };

        } elsif ($cmd eq "app") {
            my $appId = undef;
        
            # 1. Priorität: Prüfen, ob der gewählte Name im dynamischen Mapping existiert
            if (exists($hash->{helper}{APP_MAP}->{$arg})) {
                $appId = $hash->{helper}{APP_MAP}->{$arg};
            }
        
            # 2. Priorität: Ausfallsicheres, kleingeschriebenes Fallback für die Standard-Apps
            if (!$appId) {
                my $lc_arg = lc($arg);
                $appId = "youtube.leanback"       if ($lc_arg eq "youtube"); 
                $appId = "amazon"                 if ($lc_arg eq "amazon"); 
                $appId = "netflix"                if ($lc_arg eq "netflix"); 
                $appId = "com.webos.app.browser"  if ($lc_arg eq "browser");
                $appId = "com.webos.app.livetv"   if ($lc_arg eq "livetv");
            }
        
            # 3. Priorität: Wenn es kein Mapping gab, wurde vermutlich direkt eine rohe AppID eingegeben
            $appId = $arg if (!$appId);
        
            $uri = "ssap://system.launcher/launch";
            $payload = { id => $appId };

        } elsif ($cmd eq "msgNotify") {
          $uri = "ssap://system.notifications/createToast";
          $payload = { message => $arg };

        } elsif ($cmd eq "msgAlert") {
          $uri = "ssap://system.notifications/createAlert";
          $payload = { message => $arg, buttons => [ { label => "OK" } ] };
    
        } elsif ($cmd eq "pictureMode") {
          $uri = "ssap://com.webos.settingsservice/setSystemSettings";
          $payload = { category => "picture", settings => { pictureMode => $arg } };

        } elsif ($cmd eq "media") {
          $uri = "ssap://media.controls/" .$arg;

        } elsif ($cmd eq "energySaving") {
          if ($arg eq "screen_off") {
              $uri = "ssap://com.webos.service.tvpower/power/turnOffScreen";
              $payload = {};
          } elsif ($arg eq "screen_on") {
              $uri = "ssap://com.webos.service.tvpower/power/turnOnScreen";
              $payload = {};
          } else {
              $uri = "ssap://com.webos.settingsservice/setSystemSettings";
              $payload = { category => "picture", settings => { energySaving => $arg } };
          }

        } elsif ($cmd eq "showHome") {
          $uri = "ssap://system.launcher/launch";
          $payload = { id => "com.webos.app.home" };

        } elsif ($cmd eq "showSettings") {
          $uri = "ssap://system.launcher/launch";
          $payload = { id => "com.palm.app.settings" };

        } elsif ($cmd eq "updateProgram") {
            $id = "cmd_get_program_info";
            $uri = "ssap://tv/getChannelProgramInfo";
        
        } elsif ($cmd eq "channelUp") {
          my $current = main::ReadingsVal($name, "currentChannel", "");
          my $nextChannelId = LGTVwebOS_GetNextFavorit($hash, $current, 1);

          if ($nextChannelId ne "") {
              $uri = "ssap://tv/openChannel";
              $payload = { channelId => $nextChannelId };
          } else {
              $uri = "ssap://tv/channelUp"; # Fallback auf alten Befehl bei leerer Liste
          }

        } elsif ($cmd eq "channelDown") {
          my $current = main::ReadingsVal($name, "currentChannel", "");
          my $nextChannelId = LGTVwebOS_GetNextFavorit($hash, $current, -1);
      
          if ($nextChannelId ne "") {
              $uri = "ssap://tv/openChannel";
              $payload = { channelId => $nextChannelId };
          } else {
              $uri = "ssap://tv/channelDown"; # Fallback auf alten Befehl bei leerer Liste
          }

        } elsif ($cmd eq "channel") {
            my $target_num = $arg; 
            my $channel_id = undef;
            foreach my $key (keys %{$hash->{CHANNELS}}) {
                if (exists $hash->{CHANNELS}->{$key} && $key eq $target_num) {
                  $channel_id = $hash->{CHANNELS}->{$key}->{id}; 
                  last;
                }
            }
            $uri = "ssap://tv/openChannel";
            if ($channel_id) { 
              $payload = { channelId => $channel_id };
            } else {
              $payload = { channelNumber => "$arg" };
            }

        } elsif ($cmd eq "station") {
            my $target_name = lc($argc);
            $target_name =~ s/\s+//g; my $channel_id = undef;
            foreach my $key (keys %{$hash->{CHANNELS}}) {
                my $clean_key = lc($hash->{CHANNELS}->{$key}->{name});
                $clean_key =~ s/\s+//g;
                if ($clean_key eq $target_name) { $channel_id = $hash->{CHANNELS}->{$key}->{id}; last; }
            }
            return "Sendername '$arg' im TV-Suchlauf nicht gefunden." if (!$channel_id);
            $uri = "ssap://tv/openChannel";
            $payload = { channelId => $channel_id };
        }
      }
    }

    if ($uri ne "") {
        LGTVwebOS_Write($hash, { type => "request", id => $id, uri => $uri, payload => $payload });
        return undef;
    }

    return "Unknown argument $cmd or wrong parameter(s), choose one of $list";
}

###############################################################################
sub LGTVwebOS_GetNextFavorit($$$) {
    my ($hash, $currentChannelName, $direction) = @_;
    my $name = $hash->{NAME};
    
    unless (exists $hash->{CHANNELS} && ref($hash->{CHANNELS}) eq 'HASH') {
        main::Log3 $name, 3, "LGTVwebOS ($name) - Keine Kanalliste in \$hash->{CHANNELS} gefunden.";
        return "";
    }

    my $channels_hash = $hash->{CHANNELS};
    # Numerisch sortierte Liste der tatsächlich existierenden Kanalnummern
    my @sorted_nums = sort { ($a =~ /^\d+$/ && $b =~ /^\d+$/) ? $a <=> $b : $a cmp $b } keys %$channels_hash;
    my $total = scalar @sorted_nums;
    return "" if ($total == 0);

    my $currentPos = -1;
    for (my $i = 0; $i < $total; $i++) {
        my $num = $sorted_nums[$i];
        if (($channels_hash->{$num}->{name} // "") eq $currentChannelName) {
            $currentPos = $i;
            last;
        }
    }

    # Falls aktueller Sender nicht gefunden wurde, ersten Sender der Liste nehmen
    return $channels_hash->{$sorted_nums[0]}->{id} // "" if ($currentPos == -1);

    # Nächste Position im Array berechnen (mit Wrap-Around)
    my $nextPos = ($currentPos + $direction) % $total;
    my $nextNum = $sorted_nums[$nextPos];

    return $channels_hash->{$nextNum}->{id} // "";
}

###############################################################################
sub LGTVwebOS_Read_Modul($) {
    my ($hash) = @_;
    my $name = $hash->{NAME};
    my $socket = $hash->{CD};
    my $incoming;

    delete $hash->{helper}{PING_SENT};

    my $res = sysread($socket, $incoming, 8192);
    if (!defined($res) || $res == 0) {
        main::Log3 $name, 4, "LGTVwebOS ($name): Verbindung vom TV getrennt.";
        LGTVwebOS_Disconnect($hash);
        return;
    }
    $hash->{helper}{BUFFER} .= $incoming;

    if ($hash->{helper}{BUFFER} =~ /HTTP\/1.1 101/) { 
        main::Log3 $name, 4, "LGTVwebOS ($name): WebSocket erfolgreich ausgehandelt!";
        $hash->{helper}{BUFFER} = "";
        main::readingsSingleUpdate($hash, "state", "connected", 1);
        LGTVwebOS_SendPairing($hash);
        main::InternalTimer(time() + 30, "LGTVwebOS::LGTVwebOS_Ping", $hash, 0);
        return;
    }

    while (length($hash->{helper}{BUFFER}) >= 2) {
        my ($first, $second) = unpack('C2', substr($hash->{helper}{BUFFER}, 0, 2));
        my $len = $second & 0x7F; my $offset = 2;
        if ($len == 126) { if (length($hash->{helper}{BUFFER}) < 4) { last; } $len = unpack('n', substr($hash->{helper}{BUFFER}, 2, 2)); $offset = 4; }
        elsif ($len == 127) { if (length($hash->{helper}{BUFFER}) < 10) { last; } $len = unpack('Q>', substr($hash->{helper}{BUFFER}, 2, 8)); $offset = 10; }
        if (length($hash->{helper}{BUFFER}) < ($offset + $len)) { last; }

        my $json_text = substr($hash->{helper}{BUFFER}, $offset, $len);
        $hash->{helper}{BUFFER} = substr($hash->{helper}{BUFFER}, $offset + $len);

        LGTVwebOS_ParseJSON($hash, $json_text);
    }
}

###############################################################################
sub LGTVwebOS_InitAfterRegister($) {
    my ($hash) = @_;
    my $name = $hash->{NAME};
    return if (main::ReadingsVal($name, "state", "") ne "connected");

    LGTVwebOS_StartSubscriptions($hash);
    LGTVwebOS_Write($hash, { type => "request", id => "cmd_get_input", uri => "ssap://tv/getExternalInputList" });
    LGTVwebOS_Write($hash, { type => "request", id => "cmd_get_channels", uri => "ssap://tv/getChannelList", payload => { mode => "all" } });
    LGTVwebOS_Write($hash, { type => "request", id => "cmd_get_system_info", uri => "ssap://system/getSystemInfo" });
    LGTVwebOS_Write($hash, { type => "request", id => "cmd_get_apps", uri => "ssap://com.webos.applicationManager/listApps" });
    LGTVwebOS_Write($hash, { type => "request", id => "sub_program_info", uri => "ssap://tv/getChannelCurrentProgramInfo" });
}

###############################################################################
sub LGTVwebOS_ParseJSON($$) {
    my ($hash, $json_text) = @_;
    my $name = $hash->{NAME};

    # FEHLER-FIX: Schützt vor Abstürzen durch leere oder binäre WebSocket-Kontrollframes (z.B. Pong/Close)
    return if (!defined($json_text));
    
    # Entfernt führende/nachfolgende Leerzeichen und Binärmüll vor der Prüfung
    $json_text =~ s/^\s+|\s+$//g; 
    
    # Ein valides webOS JSON-Paket MUSS zwingend mit einer geschweiften Klammer beginnen
    if ($json_text !~ /^\{/) {
        main::Log3 $name, 5, "LGTVwebOS ($name): WebSocket-Kontrollframe oder ungültiges JSON ignoriert (Länge: " . length($json_text) . ")";
        return;
    }

    eval {
        my $decoded = JSON::decode_json($json_text);
        my $id   = $decoded->{id} // "";
        my $type = $decoded->{type} // "";

        # 1. Erkennt fehlerhafte webOS-Anfragen und schreibt sie ins Fhem-Log (Vverbose 3)
        if ($type eq "error") {
            my $err_msg = $decoded->{error} // "Unknown error";
            main::Log3 $name, 3, "LGTVwebOS ($name) TV-Error empfangen [ID: $id] [type:$type] : $err_msg";
            return;
        }

        main::Log3 $name, 4, "LGTVwebOS ($name): decoded id: $id - type: $type";

        if ($type eq "registered") {

            $hash->{helper}{RECONNECT_DELAY} = 15;
            if (exists $decoded->{payload}->{"client-key"}) {
                my $key = $decoded->{payload}->{"client-key"};
                if (defined($key) && $key ne "") {
                    main::readingsSingleUpdate($hash, "pairKey", $key, 1);

                    my $index = $hash->{TYPE}."_".$hash->{NAME}."_pairKey";
                    my ($err, $storedKey);
                    ($err, $storedKey) = main::getKeyValue($index);

                    main::Log3 $name, 2, "LGTVwebOS ($name) pairedKey-Error $err" if(defined($err));
 
                    if (defined($err) || (defined($storedKey) &&  $storedKey ne $key)) {
                        main::setKeyValue($index, $key);
                        main::Log3 $name, 2, "LGTVwebOS ($name) pairedKey-Error $err" if(defined($err));
                    }
                }
            }

            main::Log3 $name, 3, "LGTVwebOS ($name): Pairing bestaetigt (registered). Starte Subscriptions und Datenabruf in 2 Sek.";
            main::InternalTimer(time() + 2, "LGTVwebOS::LGTVwebOS_InitAfterRegister", $hash, 0);

        } elsif ($type eq "response" && $id eq "register_0" && exists $decoded->{payload}->{pairingType}) {
            main::Log3 $name, 2, "LGTVwebOS ($name): TV wartet auf Pairing-Bestaetigung auf dem Bildschirm ($decoded->{payload}->{pairingType})!";
        }

        if (exists $decoded->{payload}) {
            my $p = $decoded->{payload};

            main::Log3 $name, 5, "LGTVwebOS ($name): $id: " . Dumper($p);

            main::readingsBeginUpdate($hash);

            # NEU & ABSOLUT SICHER: Fängt das standardmäßige Begrüßungs-Event ab
            if (exists $decoded->{type} && $decoded->{type} eq "hello") {
                main::Log3 $name, 4, "LGTVwebOS ($name): decoded type: $decoded->{type}";
                main::readingsBulkUpdate($hash, "label", $p->{deviceOS}) if (exists $p->{deviceOS});
                main::readingsBulkUpdate($hash, "firmware", $p->{deviceOSReleaseVersion}) if (exists $p->{deviceOSReleaseVersion});
            }

            if ($id eq "cmd_get_system_info" || $id eq "cmd_get_sw_info") {

                main::readingsBulkUpdate($hash, "receiverType", $p->{receiverType})  if(exists($p->{receiverType}));
                main::readingsBulkUpdate($hash, "serialNumber", $p->{serialNumber})  if(exists($p->{serialNumber}));
                main::readingsBulkUpdate($hash, "modelName",    $p->{modelName})     if(exists($p->{modelName}));
                main::readingsBulkUpdate($hash, "label",        $p->{product_name})  if(exists $p->{product_name});
                main::readingsBulkUpdate($hash, "features_drv", $p->{features}{drv}) if(exists $p->{features});
                main::readingsBulkUpdate($hash, "programMode",  $p->{programMode})   if(exists $p->{programMode});
                main::readingsBulkUpdate($hash, "returnValue",  $p->{returnValue})   if(exists $p->{returnValue});
                main::readingsBulkUpdate($hash, "major_ver",    $p->{major_ver})     if(exists $p->{major_ver});
                main::readingsBulkUpdate($hash, "minor_ver",    $p->{minor_ver})     if(exists $p->{minor_ver});

            }

            if ($id eq "cmd_get_input") {
                main::Log3 $name, 4, "LGTVwebOS ($name): $id: " . Dumper($p);
                my $list = $p->{devices} // undef;
                if ($list && ref($list) eq 'ARRAY') {
                    my $count = 1;
                    $hash->{helper}{INPUTS} = {};
                    foreach my $in (@$list) {
                        my $in_port   = $in->{port} // "";
                        my $in_id     = $in->{id} // "";
                        my $in_label  = $in->{label} // "";
                        
                        $hash->{helper}{INPUTS}->{$in_id} = { port => $in_port, label => "$in_label" };
                        main::readingsBulkUpdate($hash, "input_" .$count. "_port" , $in_port);
                        main::readingsBulkUpdate($hash, "input_" .$count. "_id"   , $in_id);
                        main::readingsBulkUpdate($hash, "input_" .$count. "_label", $in_label);
                        $count++;

                    }
                }
            }

            # --- EPG INTEGRATION ---
            # --- ABGESICHERTE EPG INTEGRATION ---
            if ($id eq "sub_program_info") {
              main::Log3 $name, 4, "LGTVwebOS ($name): $id: " . Dumper($p);
              my $time      = ""; 
              my $rPrefix   = "program_Current_";

              if (defined($p->{localStartTime}) && $p->{localStartTime} =~ /(\d{4}),(\d{2}),(\d{2}),(\d{2}),(\d{2}),(\d{2})/) {
                $time = "$4:$5";
              }
              if (defined($p->{localEndTime}) && $p->{localEndTime} =~ /(\d{4}),(\d{2}),(\d{2}),(\d{2}),(\d{2}),(\d{2})/) {
                $time .= " - $4:$5";
                $hash->{helper}{PrgEndTime} = timelocal($6, $5, $4, $3, $2 - 1, $1 - 1900);
              }

              #if(main::ReadingsVal($name, $rPrefix . "Time", "unknown") ne $time) {
                my $t = $p->{programName} // "unknown"; 
                my $d = $p->{description} // "";
                my $r = $p->{rating}->[0]->{ratingValue} // "";
                utf8::encode($t) if (utf8::is_utf8($t)); 
                utf8::encode($d) if (utf8::is_utf8($d));
                        
                main::readingsBulkUpdate($hash, $rPrefix. "Title",  $t);
                main::readingsBulkUpdate($hash, $rPrefix. "Desc",   $d || "unknown");
                main::readingsBulkUpdate($hash, $rPrefix. "Time",   $time || "unknown");
                main::readingsBulkUpdate($hash, $rPrefix. "Rating", $r || "unknown");
              #}
            }

            if ($id eq "cmd_get_program_info") {
                main::Log3 $name, 4, "LGTVwebOS ($name): $id: " . Dumper($p);
                if (exists($p->{programList}) && defined($p->{programList}) && ref($p->{programList}) eq 'ARRAY' && scalar(@{$p->{programList}}) > 0) {
                    my $nbViews = 0;
                    my $views   = $p->{programList};
                    $nbViews    = scalar @$views;

                    my $rPrefix   = "program_Next_";

                    main::readingsBulkUpdate($hash, $rPrefix. "Title",  "unknown");
                    main::readingsBulkUpdate($hash, $rPrefix. "Desc",   "unknown");
                    main::readingsBulkUpdate($hash, $rPrefix. "Time",   "unknown");
                    main::readingsBulkUpdate($hash, $rPrefix. "Rating", "unknown");

                    if ($nbViews > 0) {
                      my $timestamp = timelocal(localtime());
                      my $time      = ""; 
                      my $ts_local_start;
                      my $ts_local_end;

                      for(my $i = 0; $i <= $nbViews - 1; $i++) {
                        if (defined($p->{programList}->[$i]->{localStartTime}) && $p->{programList}->[$i]->{localStartTime} =~ /(\d{4}),(\d{2}),(\d{2}),(\d{2}),(\d{2}),(\d{2})/) {
                          $time = "$4:$5";
                          $ts_local_start = timelocal($6, $5, $4, $3, $2 - 1, $1 - 1900);
                        }
                        if (defined($p->{programList}->[$i]->{localEndTime}) && $p->{programList}->[$i]->{localEndTime} =~ /(\d{4}),(\d{2}),(\d{2}),(\d{2}),(\d{2}),(\d{2})/) {
                          $time .= " - $4:$5";
                          $ts_local_end = timelocal($6, $5, $4, $3, $2 - 1, $1 - 1900);
                        }

                        if ($hash->{helper}{PrgEndTime} <= $ts_local_start && $ts_local_start <= $timestamp && $timestamp <= $ts_local_end) {
                          my $t = $p->{programList}->[$i]->{programName} // "unknown"; 
                          my $d = $p->{programList}->[$i]->{description} // "";
                          my $r = $p->{programList}->[$i]->{rating}->[0]->{ratingValue} // "";
                          utf8::encode($t) if (utf8::is_utf8($t)); 
                          utf8::encode($d) if (utf8::is_utf8($d));
                        
                          main::readingsBulkUpdate($hash, $rPrefix. "Title",  $t);
                          main::readingsBulkUpdate($hash, $rPrefix. "Desc",   $d || "unknown");
                          main::readingsBulkUpdate($hash, $rPrefix. "Time",   $time || "unknown");
                          main::readingsBulkUpdate($hash, $rPrefix. "Rating", $r || "unknown");

                          last if($rPrefix eq "program_Next_");
                        }
                      }
                    }

                } else {
                    main::readingsBulkUpdate($hash, "program_Next_Title",  "none (No Live-TV/EPG)");
                    main::readingsBulkUpdate($hash, "program_Next_Desc",   "none");
                    main::readingsBulkUpdate($hash, "program_Next_Time",   "none");
                    main::readingsBulkUpdate($hash, "program_Next_Rating", "none");
                }
            }

            if ($id eq "cmd_get_channels") {
                my $list = $p->{channelList} // $p->{list} // $p->{channels} // undef;

                main::Log3 $name, 4, "LGTVwebOS ($name): $id: " . Dumper($list);

                if ($list && ref($list) eq 'ARRAY') {
                    $hash->{CHANNELS} = {};
                    foreach my $ch (@$list) {
                        my $ch_name = $ch->{channelName} // "";
                        my $ch_id   = $ch->{channelId} // "";
                        my $ch_num  = $ch->{channelNumber} // $ch->{channelNo} // "";
                        
                        if ($ch_name ne "" && $ch_id ne "") {
                            # KORREKTUR: Erzwingt die Byte-Repräsentation für Fhem-Readings ohne externes Encode-Paket
                            utf8::encode($ch_name) if (utf8::is_utf8($ch_name));
                            $hash->{CHANNELS}->{"$ch_num"} = { id => $ch_id, name => "$ch_name" };
                        }
                    }
                }
            }

            if ($id eq "cmd_get_apps" && exists $p->{apps}) {
                my $apps_list = $p->{apps}; my @readable_list;
                $hash->{helper}{APP_MAP} = {}; 
                
                foreach my $app (@$apps_list) {
                    my $title = $app->{title} // 'Unknown'; my $app_id = $app->{id} // ''; next if $app_id eq '';
                    next if ($app_id =~ /^com.webos.app.(?!browser$)/); next if ($app_id =~ /^com.palm.app./);
                    next if ($app_id =~ /overlay/i || $app_id =~ /delivery/i || $app_id =~ /hdmi/i);
                    
                    # KORREKTUR: Sichere Byte-Wandlung für App-Titel
                    utf8::encode($title) if (utf8::is_utf8($title));
                    
                    # Fhem-Dropdown-konformen Namen erzeugen (keine Leerzeichen/Sonderzeichen)
                    my $clean_title = $title;
                    $clean_title =~ s/[^a-zA-Z0-9_\-]//g;
                    
                    if ($clean_title ne "") {
                        $hash->{helper}{APP_MAP}->{$clean_title} = $app_id;
                        push(@readable_list, "$title: $app_id");
                    }
                }
                my $sorted_apps = join(" | ", sort { lc($a) cmp lc($b) } @readable_list);
                # main::readingsBulkUpdate($hash, "installedApps", $sorted_apps);
            }

            if ($id eq "sub_app" && exists $p->{appId}) { main::readingsBulkUpdate($hash, "currentApp", $p->{appId}); }
            if ($id eq "sub_audio") {
                main::readingsBulkUpdate($hash, "volume", $p->{volume}) if (exists $p->{volume});
                main::readingsBulkUpdate($hash, "mute", $p->{muted} ? "on" : "off") if (exists $p->{muted});

            }

            if ($id eq "sub_channel" && exists $p->{channelName}) {

                my $cn = $p->{channelName}; 
                utf8::encode($cn) if (utf8::is_utf8($cn));
                main::readingsBulkUpdate($hash, "currentChannel", $cn);

                # NEU: Holt das aktuelle Programm
                if (main::ReadingsVal($name, "currentApp", "none") =~ /livetv/) {
                
                  # Wenn der TV uns die interne Kanal-ID liefert, nutzen wir sie direkt!
                  if (exists $p->{channelId}) {
                    main::readingsBulkUpdate($hash, ".currentChannelId", $p->{channelId}); # verstecktes Reading
                    
                    # Gezielte EPG Abfrage NUR für diesen einen Kanal
                    LGTVwebOS_Write($hash, { 
                        type    => "request", 
                        id      => "sub_program_info", 
                        uri     => "ssap://tv/getChannelCurrentProgramInfo",
                    });
                    LGTVwebOS_Write($hash, { 
                        type    => "request", 
                        id      => "cmd_get_program_info", 
                        uri     => "ssap://tv/getChannelProgramInfo",
                    });
                  } else {
                    # Fallback ohne ID
                    LGTVwebOS_Write($hash, { type => "request", id => "sub_program_info", uri => "ssap://tv/getChannelCurrentProgramInfo" });
                  }
                }
            }

            if (($id eq "sub_power" || $id eq "ping_power") && exists $p->{state}) {
                my $old_power = main::ReadingsVal($name, "hardwarePowerState", "");
                my $new_power = $p->{state};
                main::readingsBulkUpdate($hash, "hardwarePowerState", $new_power);

                if ($new_power eq "Active") {
                    if( $old_power ne "Active") {
                      main::Log3 $name, 3, "LGTVwebOS ($name): TV ist aktiv ($old_power -> $new_power). Erneuere Subscriptions.";
                      $hash->{helper}{LAST_CHANNEL_ID} = "";
                      main::InternalTimer(main::gettimeofday() + 2, "LGTVwebOS::LGTVwebOS_InitAfterRegister", $hash, 0);
                    }

                    # Gezielte EPG Abfrage NUR für diesen einen Kanal getChannelCurrentProgramInfo
                    # NEU: Holt das aktuelle Programm
                    if (main::ReadingsVal($name, "currentApp", "none") =~ /livetv/) {
                      my $timestamp = timelocal(localtime());
                      if ($timestamp > $hash->{helper}{PrgEndTime}) {
                        LGTVwebOS_Write($hash, { 
                          type    => "request", 
                          id      => "sub_program_info", 
                          uri     => "ssap://tv/getChannelCurrentProgramInfo",
                        });
                      }
                    }
                }
            }

            main::readingsEndUpdate($hash, 1);
        }
    };
    if ($@) { main::Log3 $name, 1, "LGTVwebOS ($name) JSON-Error: $@"; }
}

###############################################################################
sub LGTVwebOS_SendPairing($) {
    my ($hash) = @_;
    my $name = $hash->{NAME};

    my $index = $hash->{TYPE}."_".$hash->{NAME}."_pairKey";
    my ($err, $storedKey);

    ($err, $storedKey) = main::getKeyValue($index);
 
    if (defined($err) || (defined($storedKey) &&  $storedKey eq "") ) {
      my $pairKey = main::ReadingsVal($name, "pairKey", "");
      # Falls im Reading vorhanden, direkt wieder speichern
      if ($pairKey ne "") {
        main::setKeyValue($index, $pairKey);
        main::Log3 $name, 2, "LGTVwebOS ($name) pairedKey-Error $err" if(defined($err));
      }
    }

    my $pairing_manifest = {
        type => "register", id => "register_0",
        payload => {
            forcePairing => JSON::false,
            manifest => {
                manifestVersion => 1,
                permissions => [
                    "LAUNCH",
                    "LAUNCH_WEBAPP",
                    "APP_TO_APP",
                    "CLOSE",
                    "TEST_OPEN",
                    "TEST_PROTECTED",
                    "CONTROL_AUDIO",
                    "CONTROL_DISPLAY",
                    "CONTROL_INPUT_JOYSTICK",
                    "CONTROL_INPUT_MEDIA_RECORDING",
                    "CONTROL_INPUT_MEDIA_PLAYBACK",
                    "CONTROL_INPUT_TV",
                    "CONTROL_POWER",
                    "READ_APP_STATUS",
                    "READ_CURRENT_CHANNEL",
                    "READ_INPUT_DEVICE_LIST",
                    "READ_NETWORK_STATE",
                    "READ_RUNNING_APPS",
                    "READ_TV_CHANNEL_LIST",
                    "WRITE_NOTIFICATION_TOAST",
                    "READ_POWER_STATE",
                    "READ_COUNTRY_INFO",
                    "READ_SETTINGS",
                    "CONTROL_TV_SCREEN",
                    "CONTROL_TV_STANDBY",
                    "CONTROL_FAVORITE_GROUP",
                    "CONTROL_USER_INFO",
                    "CHECK_BLUETOOTH_DEVICE",
                    "CONTROL_BLUETOOTH",
                    "CONTROL_TIMER_INFO",
                    "STB_INTERNAL_CONNECTION",
                    "CONTROL_RECORDING",
                    "READ_RECORDING_STATE",
                    "WRITE_RECORDING_LIST",
                    "READ_RECORDING_LIST",
                    "READ_RECORDING_SCHEDULE",
                    "WRITE_RECORDING_SCHEDULE",
                    "RECONNECT_FROM_REMOTE",
                    "CONTROL_INPUT_TEXT",
                    "CONTROL_MOUSE_AND_KEYBOARD",
                    "READ_INSTALLED_APPS",
                    "WRITE_SETTINGS",
                    "WRITE_NOTIFICATION_ALERT"
                ]
            }
        }
    };
#    $pairing_manifest->{payload}->{"client-key"} = $stored_key if ($stored_key ne "");
    $pairing_manifest->{payload}->{"client-key"} = $storedKey if ($storedKey ne "");
    LGTVwebOS_Write($hash, $pairing_manifest);
}

###############################################################################
sub LGTVwebOS_StartSubscriptions($) {
    my ($hash) = @_;
    my $name = $hash->{NAME};

    LGTVwebOS_Write($hash, { type => "subscribe", id => "sub_app",          uri => "ssap://com.webos.applicationManager/getForegroundAppInfo" });
    LGTVwebOS_Write($hash, { type => "subscribe", id => "sub_audio",        uri => "ssap://audio/getStatus" });
    LGTVwebOS_Write($hash, { type => "subscribe", id => "sub_channel",      uri => "ssap://tv/getCurrentChannel" });
    LGTVwebOS_Write($hash, { type => "subscribe", id => "sub_power",        uri => "ssap://com.webos.service.tvpower/power/getPowerState" });
    LGTVwebOS_Write($hash, { type => "subscribe", id => "sub_program_info", uri => "ssap://tv/getChannelCurrentProgramInfo" });
}

1;

# ==============================================================================
# FHEM COMMANDREF (INTEGRIERTE GERÄTE-DOKUMENTATION)
# ==============================================================================
=pod
=item helper
=item summary An adjusted version of PERFMON that helps detecting freezes
=item summary_DE Native FHEM module for controlling LG TVs with modern webOS

=begin html

<a name="LGTVwebOS"></a>
<h3>LGTVwebOS</h3>
<div>

 <ul>
   <p>This module enables native, asynchronous control of LG Smart TVs running webOS via an encrypted WebSocket protocol (port 3001). Changes made on the TV (such as volume adjustments, muting, or switching apps) are transmitted to FHEM in real time.</p>
   
   <a id="LGTVwebOS-Define"></a>
   <h4>Define</h4>
   <ul>
     <p><code>define &lt;name&gt; LGTVwebOS &lt;IP-address&gt;</code></p>
     <p>Creates the device using the specified IP address. Upon initial startup, the module attempts an SSL handshake. A prompt will appear on the TV screen, which must be confirmed once using the remote control ("Allow"). The generated key is then automatically saved in the <code>clientKey</code> attribute.</p>
   </ul>
   
   <a id="LGTVwebOS-Set"></a>
   <h4>Set Commands</h4>
   <ul>
     <li><a name="on"></a>
     <dt><code>set &lt;name&gt; on</code></dt><br>
     Powers on the TV via Wake-on-LAN (provided the <code>macAddress</code> attribute is configured) and initiates the connection process.
     </li><br>

     <li><a name="off"></a>
     <dt><code>set &lt;name&gt; off</code></dt><br>
     Switches the TV to standby mode.
     </li><br>

     <li><a name="volume"></a>
     <dt><code>set &lt;name&gt; volume &lt;0-100&gt;</code></dt><br>
     Sets the volume to the specified absolute value.
     </li><br>

     <li><a name="volumeUp"></a>
     <dt><code>set &lt;name&gt; volumeUp</code></dt><br>
     A little louder.
     </li><br>

     <li><a name="volumeDown"></a>
     <dt><code>set &lt;name&gt; volumeDown</code></dt><br>
     A little quieter.
     </li><br>

     <li><a name="mute"></a>
     <dt><code>set &lt;name&gt; mute on | off</code></dt><br>
     Enables or disables the mute function.
     </li><br>

     <li><a name="input"></a>
     <dt><code>set &lt;name&gt; input &lt;HDMI_1 | HDMI_2 | HDMI_3 | LiveTV&gt;</code></dt><br>
     Switches to the specified physical input.
     </li><br>

     <li><a name="app"></a>
     <dt><code>set &lt;name&gt; app &lt;lifetv | youtube | amazon | netflix | browser | appId&gt;</code></dt><br>
     Launches the selected app directly using its shortcut or its internal webOS app ID.<br>
     Executing <dt><code>set &lt;name&gt; updateAppList</code></dt> will regenerate the selection list.
     </li><br>

     <li><a name="update"></a>
     <dt><code>set &lt;name&gt; update</code></dt><br>
     Updates the channel list and system information.
     </li><br>

     <li><a name="updateAppList"></a>
     <dt><code>set &lt;name&gt; updateAppList</code></dt><br>
     Retrieves the list of all installed apps from the TV and stores them—sorted—in the <code>installedApps</code> reading.<br>
     Also creates a new selection list for <dt><code>set &lt;name&gt; app</code></dt><br>
     </li><br>

     <li><a name="notify"></a>
     <dt><code>set &lt;name&gt; notify &lt;text&gt;</code></dt><br>
     Displays a brief "toast" notification (an on-screen overlay in the top-right corner) on the TV. Special characters and German umlauts are fully supported.
     </li><br>

     <li><a name="media"></a>
     <dt><code>set &lt;name&gt; media &lt;play | pause | stop | rewind | fastForward | skipForward | skipBackward&gt;</code></dt><br>
     Controls media being played by apps.
     </li><br>

     <li><a name="alert"></a>
     <dt><code>set &lt;name&gt; alert &lt;text&gt;</code></dt><br>
     Opens an interactive pop-up message in the center of the screen that must be acknowledged by selecting "OK."
     </li><br>

     <li><a name="channel"></a>
     <dt><code>set &lt;name&gt; channel &lt;channel number&gt;</code></dt><br>
     Switches directly to the specified channel number (as found in the TV's channel scan).
     </li><br>

     <li><a name="station"></a>
     <dt><code>set &lt;name&gt; station &lt;station name&gt;</code></dt><br>
     Switches to a channel based on its name (case-insensitive; spaces are ignored).
     </li><br>

     <li><a name="channelUp"></a>
     <dt><code>set &lt;name&gt; channelUp</code></dt><br>
     Switches to the next channel.
     </li><br>

     <li><a name="channelDown"></a>
     <dt><code>set &lt;name&gt; channelDown</code></dt><br>
     Switches to the previous channel.
     </li><br>

     <li><a name="pictureMode"></a>
     <dt><code>set &lt;name&gt; pictureMode &lt;vivid | standard | eco | cinema | sports | game&gt;</code></dt><br>
     Changes the TV's picture mode.
     </li><br>

     <li><a name="energySaving"></a>
     <dt><code>set &lt;name&gt; energySaving &lt;off | min | med | max | screen_off | screen_on&gt;</code></dt><br>
     Controls the energy-saving mode. When set to <code>screen_off</code>, the panel turns off completely, while the audio continues to play.
     </li><br>

     <li><a name="showHome"></a>
     <dt><code>set &lt;name&gt; showHome</code></dt><br>
     Opens the home bar (launcher).
     </li><br>

     <li><a name="showSettings"></a>
     <dt><code>set &lt;name&gt; showSettings</code></dt><br>
     Opens the main system settings menu.
     </li><br>

     <li><a name="reConnect"></a>
     <dt><code>set &lt;name&gt; reConnect</code></dt><br>
     Triggers a reconnect.
     </li><br>
   </ul>
   
   <a id="LGTVwebOS-Attr"></a>
   <h4>Attributes</h4>
   <ul>
     <li><a name="clientKey"></a>
     <dt><code>attr &lt;name&gt; clientKey &lt;key&gt;</code></dt><br>
     The authorization key for accessing the TV. This is automatically generated and entered upon the first successful pairing.
     </li><br>

     <li><a name="macAddress"></a>
     <dt><code>attr &lt;name&gt; macAddress &lt;AA:BB:CC:DD:EE:FF&gt;</code></dt><br>
     The MAC address of the TV. Required to wake the device from a true standby state using the <code>on</code> command (Wake-on-LAN Magic Packet).
     </li><br>
   </ul>
   
   <a id="LGTVwebOS-Readings"></a>
   <h4>Generated Readings</h4>
   <ul>
     <li><code>state</code>: The current connection status (<code>disconnected</code>, <code>connecting</code>, <code>connected</code>, <code>screen_off</code>).</li>
     <li><code>volume</code>: The current volume level as a numeric value.</li>
     <li><code>mute</code>: The mute status (<code>on</code> or <code>off</code>).</li>
     <li><code>currentApp</code>: The AppID of the application currently running in the foreground.</li>
     <li><code>currentChannel</code>: The name of the TV channel currently being watched (for live TV).</li>
     <li><code>hardwarePowerState</code>: The exact power state of the panel as reported by the system.</li>
     <li><code>model</code>: The exact model designation as read from the TV (e.g., <i>OLED55CX9LA</i>).</li>
     <li><code>label</code>: The operating system label of the device (e.g., <i>webOS</i>).</li>
     <li><code>pairKey</code>: Displays the currently negotiated connection key.</li>
     <li><code>modelName</code>: The model name of the LG TV.</li>
     <li><code>receiverType</code>: The selected reception mode.</li>
     <li><code>serialNumber</code>: The serial number of the LG TV.</li>
     <li><code>input_&lt;n&gt;_id</code>: Input ID.</li>
     <li><code>input_&lt;n&gt;_label</code>: Input Label.</li>
     <li><code>input_&lt;n&gt;_port</code>: Input Port.</li>
     <li><code>currentProgramDesc</code>: Program description.</li>
     <li><code>currentProgramRating</code>: Program rating.</li>
     <li><code>currentProgramTime</code>: Program start/end time.</li>
     <li><code>currentProgramTitle</code>: Program title.</li>
     <li><code>nextProgramDesc</code>: Program description.</li>
     <li><code>nextProgramRating</code>: Program rating.</li>
     <li><code>nextProgramTime</code>: Program start/end time.</li>
     <li><code>nextProgramTitle</code>: Program title.</li>
   </ul>
 </ul>
</div>

=end html

=begin html_DE

<a name="LGTVwebOS"></a>
<h3>LGTVwebOS</h3>
<div>

 <ul>
   <p>Dieses Modul ermöglicht die native, asynchrone Steuerung von LG Smart TVs mit webOS über das verschlüsselte WebSocket-Protokoll (Port 3001). Änderungen am TV (wie Lautstärke, Stummschaltung oder App-Wechsel) werden in Echtzeit an FHEM übertragen.</p>
   
   <a id="LGTVwebOS-Define"></a>
   <h4>Define</h4>
   <ul>
     <p><code>define &lt;name&gt; LGTVwebOS &lt;IP-Adresse&gt;</code></p>
     <p>Legt das Gerät mit der angegebenen IP-Adresse an. Nach dem ersten Start versucht das Modul einen SSL-Handshake. Auf dem Fernseher erscheint eine Abfrage, die einmalig mit der Fernbedienung bestätigt werden muss ("Zulassen"). Der generierte Schlüssel wird danach automatisch im Attribut <code>clientKey</code> gespeichert.</p>
   </ul>
   
   <a id="LGTVwebOS-Set"></a>
   <h4>Set-Befehle</h4>
   <ul>
     <li><a name="on"></a>
     <dt><code>set &lt;name&gt; on</code></dt><br>
     Startet den TV per Wake-on-LAN (sofern das Attribut <code>macAddress</code> gepflegt ist) und initiiert den Verbindungsaufbau.
     </li><br>

     <li><a name="off"></a>
     <dt><code>set &lt;name&gt; off</code></dt><br>
     Schaltet den Fernseher in den Standby-Modus.
     </li><br>

     <li><a name="volume"></a>
     <dt><code>set &lt;name&gt; volume &lt;0-100&gt;</code></dt><br>
     Setzt die Lautstärke auf den gewünschten Absolutwert.
     </li><br>

     <li><a name="volumeUp"></a>
     <dt><code>set &lt;name&gt; volumeUp</code></dt><br>
     Etwas lauter.
     </li><br>

     <li><a name="volumeDown"></a>
     <dt><code>set &lt;name&gt; volumeDown</code></dt><br>
     Etwas leiser.
     </li><br>

     <li><a name="mute"></a>
     <dt><code>set &lt;name&gt; mute on | off</code></dt><br>
     Aktiviert oder deaktiviert die Stummschaltung.
     </li><br>

     <li><a name="input"></a>
     <dt><code>set &lt;name&gt; input &lt;HDMI_1 | HDMI_2 | HDMI_3 | LiveTV&gt;</code></dt><br>
     Wechselt auf den angegebenen physikalischen Eingang.
     </li><br>

     <li><a name="app"></a>
     <dt><code>set &lt;name&gt; app &lt;lifetv | youtube | amazon | netflix | browser | appId&gt;</code></dt><br>
     Startet die gewählte App direkt über ihr Kürzel oder die interne webOS-AppID.<br>
     Wird ein <dt><code>set &lt;name&gt; updateAppList</code></dt> ausgeführt, so wird die Auswahlliste neu generiert.
     </li><br>

     <li><a name="update"></a>
     <dt><code>set &lt;name&gt; update</code></dt><br>
     Aktuallisiert die Kanalliste und die Systeminformarionen.
     </li><br>

     <li><a name="updateAppList"></a>
     <dt><code>set &lt;name&gt; updateAppList</code></dt><br>
     Fragt die Liste aller installierten Apps vom TV ab und legt diese sortiert im Reading <code>installedApps</code> ab.<br>
     Erzeugt außerdem eine neue Auswahlliste für <dt><code>set &lt;name&gt; app</code></dt><br>
     </li><br>

     <li><a name="notify"></a>
     <dt><code>set &lt;name&gt; notify &lt;Text&gt;</code></dt><br>
     Zeigt eine kurze Toast-Nachricht (Bildschirmeinblendung oben rechts) auf dem TV an. Sonderzeichen und Umlaute werden voll unterstützt.
     </li><br>

     <li><a name="media"></a>
     <dt><code>set &lt;name&gt; media &lt;play | pause | stop | rewind | fastForward | skipForward | skipBackward&gt;</code></dt><br>
     Steuerung von Media die von Apps abgespielt werden.
     </li><br>

     <li><a name="alert"></a>
     <dt><code>set &lt;name&gt; alert &lt;Text&gt;</code></dt><br>
     Öffnet eine interaktive Pop-up-Meldung in der Bildschirmmitte, die mit "OK" quittiert werden muss.
     </li><br>

     <li><a name="channel"></a>
     <dt><code>set &lt;name&gt; channel &lt;Kanalnummer&gt;</code></dt><br>
     Wechselt direkt zur eingegebenen Sendernummer im TV-Suchlauf.
     </li><br>

     <li><a name="station"></a>
     <dt><code>set &lt;name&gt; station &lt;Sendername&gt;</code></dt><br>
     Wechselt zum Sender anhand seines Namens (Groß-/Kleinschreibung und Leerzeichen spielen keine Rolle).
     </li><br>

     <li><a name="channelUp"></a>
     <dt><code>set &lt;name&gt; channelUp</code></dt><br>
     Schaltet einen Kanal vor.
     </li><br>

     <li><a name="channelDown"></a>
     <dt><code>set &lt;name&gt; channelDown</code></dt><br>
     Schaltet einen Kanal zurück.
     </li><br>

     <li><a name="pictureMode"></a>
     <dt><code>set &lt;name&gt; pictureMode &lt;vivid | standard | eco | cinema | sports | game&gt;</code></dt><br>
     Wechselt den Bildmodus des Fernsehers.
     </li><br>

     <li><a name="energySaving"></a>
     <dt><code>set &lt;name&gt; energySaving &lt;off | min | med | max | screen_off | screen_on&gt;</code></dt><br>
     Steuert den Energiesparmodus. Bei <code>screen_off</code> schaltet sich das Panel komplett ab, während der Ton weiterläuft.
     </li><br>

     <li><a name="showHome"></a>
     <dt><code>set &lt;name&gt; showHome</code></dt><br>
     Öffnet die Home-Leiste (Launcher)
     </li><br>

     <li><a name="showSettings"></a>
     <dt><code>set &lt;name&gt; showSettings</code></dt><br>
     Öffnet das Hauptmenü für die Systemeinstellungen.
     </li><br>

     <li><a name="reConnect"></a>
     <dt><code>set &lt;name&gt; reConnect</code></dt><br>
     Stößt ein reconnect an.
     </li><br>
   </ul>
   
   <a id="LGTVwebOS-Attr"></a>
   <h4>Attribute</h4>
   <ul>
     <li><a name="clientKey"></a>
     <dt><code>attr &lt;name&gt; clientKey &lt;Schlüssel&gt;</code></dt><br>
     Der Autorisierungsschlüssel für den Zugriff auf den TV. Wird beim ersten erfolgreichen Pairing automatisch erzeugt und eingetragen.
     </li><br>

     <li><a name="macAddress"></a>
     <dt><code>attr &lt;name&gt; macAddress &lt;AA:BB:CC:DD:EE:FF&gt;</code></dt><br>
     Die MAC-Adresse des Fernsehers. Wird zwingend benötigt, um das Gerät aus dem echten Standby mittels des <code>on</code>-Befehls (Wake-on-LAN Magic Packet) aufzuwecken.
     </li><br>
   </ul>
   
   <a id="LGTVwebOS-Readings"></a>
   <h4>Generierte Readings</h4>
   <ul>
     <li><code>state</code>: Der aktuelle Verbindungsstatus (<code>disconnected</code>, <code>connecting</code>, <code>connected</code>, <code>screen_off</code>).</li>
     <li><code>volume</code>: Die aktuelle Lautstärke als numerischer Wert.</li>
     <li><code>mute</code>: Zustand der Stummschaltung (<code>on</code> oder <code>off</code>).</li>
     <li><code>currentApp</code>: Die AppID der aktuell im Vordergrund laufenden Anwendung.</li>
     <li><code>currentChannel</code>: Der Name des aktuell laufenden TV-Senders (bei Live-TV).</li>
     <li><code>hardwarePowerState</code>: Der exakte, vom System gemeldete Energie-Zustand des Panels.</li>
     <li><code>model</code>: Die vom Fernseher ausgelesene, exakte Modellbezeichnung (z. B. <i>OLED55CX9LA</i>).</li>
     <li><code>label</code>: Das Betriebssystem-Label des Geräts (z. B. <i>webOS</i>).</li>
     <li><code>pairKey</code>: Zeigt den aktuell ausgehandelten Verbindungsschlüssel an.</li>
     <li><code>modelName</code>: Modelname des LG Fernsehers.</li>
     <li><code>receiverType</code>: gewählter Empfangsmodus.</li>
     <li><code>serialNumber</code>: Seriennummer des LG Fernsehers.</li>
     <li><code>input_&lt;n&gt;_id</code>: Input ID.</li>
     <li><code>input_&lt;n&gt;_label</code>: Input Label.</li>
     <li><code>input_&lt;n&gt;_port</code>: Input Port.</li>
     <li><code>currentProgramDesc</code>: Programm Beschreibung.</li>
     <li><code>currentProgramRating</code>: Programm Rating.</li>
     <li><code>currentProgramTime</code>: Programm Start-/End-Zeit.</li>
     <li><code>currentProgramTitle</code>: Programm Titel.</li>
     <li><code>nextProgramDesc</code>: Programm Beschreibung.</li>
     <li><code>nextProgramRating</code>: Programm Rating.</li>
     <li><code>nextProgramTime</code>: Programm Start-/End-Zeit.</li>
     <li><code>nextProgramTitle</code>: Programm Titel.</li>
   </ul>
 </ul>
</div> 
=end html_DE

=for :application/json;q=META.json LGTVwebOS.pm
{
  "abstract": "Native FHEM module for controlling LG TVs with modern webOS",
  "x_lang": {
    "de": {
      "abstract": "Native FHEM module for controlling LG TVs with modern webOS"
    }
  },
  "keywords": [
    "LG",
    "webOS",
    "TV",
    "Fernseher"
  ],
  "version": "261218",
  "release_status": "stable",
  "author": [
    "Jörg Wiemann <jowiemann@debitel.net>"
  ],
  "x_fhem_maintainer": [
    "jowiemann"
  ],
  "prereqs": {
    "runtime": {
      "requires": {
        "FHEM": 5.00918799,
        "perl": 5.014,
        "FHEM::Meta": 0,
        "IO::Socket::SSL": 0,
        "Encode": 0,
        "MIME::Base64": 0,
        "JSON": 0,
        "Data::Dumper": 0,
        "feature 'state'": 0
      },
      "recommends": {
      },
    }
  },
  "resources": {
    "x_wiki": {
      "web": "https://wiki.fhem.de/wiki/LGTVwebOS",
      "title": "LGTVwebOS"
    },
    "repository": {
      "x_dev": {
        "type": "svn",
        "web": "https://svn.fhem.de/trac/browser/trunk/fhem/LGTVwebOS.pm",
        "x_branch": "dev",
        "x_filepath": "fhem/",
        "x_raw": "https://svn.fhem.de/fhem/trunk/fhem/LGTVwebOS.pm"
      }
    }
  }
}
=end :application/json;q=META.json

=cut--

# ==============================================================================
# TECHNISCHE DOKUMENTATION: 70_LGTVwebOS.pm
# ==============================================================================
# Das Modul ermöglicht die native, asynchrone Steuerung von LG Smart TVs mit webOS
# über das verschlüsselte WebSocket-Protokoll (wss:// auf Port 3001). Es nutzt
# eine permanente, eventbasierte Verbindung, um Zustandsänderungen (Lautstärke,
# App-Wechsel, Sender, EPG und Energie-Status) in Echtzeit als Readings
# bereitzustellen.
#
# 1. Architektur und Modulstruktur
# ──────────────────────────────────────────────────────────────────────────────
# * Initialisierung & Definition: Richtet die FHEM-Schnittstellen ein und startet
#   sofort einen InternalTimer, um den Haupt-Thread von FHEM nicht zu blockieren.
# * Asynchroner I/O-Loop: Der SSL-Socket wird in die globale $main::selectlist
#   eingetragen. Sobald Daten vom TV ankommen, triggert FHEM LGTVwebOS_Read_Modul.
# * Verbindungsüberwachung & Backoff: Ein Handshake-Timeout (10 Sek.) fängt
#   hängende Verbindungsversuche ab. Ein zyklischer PowerState-Ping (alle 15 Sek.)
#   mit Timeout-Watchdog (> 15 Sek.) erkennt Standby und Verbindungsabbrüche.
#   Bei Trennung verlängert ein Backoff das Reconnect-Intervall (15s -> 30s -> 60s).
# * Gestaffelter Handshake & Auto-Re-Subscribe: Erst nach der "registered"-Quittung
#   des TVs werden nach 2 Sekunden Verzögerung alle Subscriptions und Abfragen
#   gestartet. Kehrt der TV aus QuickStart+ ("Active") zurück, erneuert das
#   Modul automatisch alle Subscriptions und die Kanalliste.
# * Framing & Maskierung: Übernimmt RFC6455-konformes Byte-Packing, 4-Byte-XOR-
#   Maskierung ausgehender Payloads sowie das Entpacken eingehender Frames.
# * UTF-8-Konformität: Konvertiert Umlaut-Argumente und empfangene TV-Texte
#   sauber zwischen logischem Perl-UTF-8 und FHEM-Byte-Strings.
#
# 2. Programmablaufplan (PAP)
# ──────────────────────────────────────────────────────────────────────────────
#       [ FHEM-Start / Modul-Definition ]
#                    │
#                    ▼
#       LGTVwebOS_Define()
#  ┌────────────────────┴───────────────────────────┐
#  │ - Setzt IP & Port (3001)                 │
#  │ - Initialisiert Helper-Hashes & Buffer   │
#  │ - Setzt Connect-Timer auf +1 Sek.        │
#  └────────────────────┬───────────────────────────┘
#                    │ (Timer feuert)
#                    ▼
#         LGTVwebOS_Connect() <───────────────────────────────┐
#  ┌───────────────────┴─────────────────────────┐            │
#  │ - Baut SSL/TLS-Socket auf (Timeout 5s)  │            │
#  └───────────────────┬─────────────────────────┘            │
#                    │                                    │
#             [ Socket ok? ] ──(Nein)──> [ Disconnect / ] │
#                    │                  [ Timer +30s   ] ─┤
#              (Ja)                                       │
#                    │                                    │
#                   ▼                                     │
#  ┌─────────────────────────────────────────────┐            │
#  │ - Sendet HTTP-WebSocket-Upgrade         │            │
#  │ - Trägt FD in $main::selectlist ein     │            │
#  │ - Status: "connecting"                  │            │
#  │ - Startet CheckConnectTimeout (+10s)    │ ──(Timeout)┤
#  └───────────────────┬─────────────────────────┘            │
#                    │                                    │
#                   ▼                                     │
#     LGTVwebOS_Read_Modul() (Handshake-Antwort)          │
#  ┌───────────────────┴─────────────────────────┐            │
#  │ - Empfängt "HTTP/1.1 101"               │            │
#  │ - Status: "connected"                   │            │
#  │ - Sendet LGTVwebOS_SendPairing()        │            │
#  │ - Startet Ping-Watchdog (+30s)          │            │
#  └───────────────────┬───────────────────────────┘            │
#                    │                                    │
#                    ▼                                   │
#     LGTVwebOS_ParseJSON() ("registered")                │
#  ┌───────────────────┴───────────────────────────┐            │
#  │ - Speichert clientKey & pairKey         │            │
#  │ - Setzt RECONNECT_DELAY auf 15s         │            │
#  │ - Startet InitAfterRegister() in +2s:   │            │
#  │   * StartSubscriptions()                │            │
#  │   * Inputs, Kanalliste, SystemInfo, Apps│            │
#  └───────────────────┬───────────────────────────┘            │
#                   │                                     │
#                   ▼                                    │
#    [ Event-Loop (Laufender Betrieb) ]                   │
#  ┌───────────────────┴───────────────────────────┐            │
#  ├─ FHEM 'set' ──> UTF-8 Check ──> JSON-Maskierung ──> syswrite()
#  ├─ Ping-Timer ──> ping_power (+15s) ──> [ Timeout > 15s? ] ─(Ja)─> Disconnect()
#  └─ TV-Daten   ──> Read() ──> Frame-Decoder ──> ParseJSON() ──> ReadingsUpdate()
#                       │                                      │
#                       └─ [ Socket EOF / Error ] ─────────────┴─> Backoff (15s->30s->60s)
#
#
# 3. Sequenzdiagramm (Netzwerk-Interaktion)
# ──────────────────────────────────────────────────────────────────────────────
# FHEM-Modul (Perl)                                  LG Smart TV (webOS)
#       │                                                   │
#       │ 1. TCP / SSL-Handshake (Port 3001)                │
#       ├─────────────────────────────────────────────────────────>│
#       │<─────────────────────────────────────────────────────────┤
#       │                                                   │
#       │ 2. HTTP WebSocket Upgrade (GET / HTTP/1.1)        │
#       ├──────────────────────────────────────────────────>│
#       │<─────────────────────────────────────────────────────────┤ (HTTP/1.1 101 Switching Protocols)
#       │                                                   │
#       │ 3. Pairing-Request (register_0 + client-key)      │
#       ├─────────────────────────────────────────────────────────>│
#       │                                                   │ [ Falls Erstverbindung: ]
#       │                                                   │ [ TV zeigt "Zulassen?"-Prompt ]
#       │<─────────────────────────────────────────────────────────┤ (type: "registered" + client-key)
#       │                                                   │
#       │ 4. Nach +2s Verzögerung: InitAfterRegister()      │
#       ├─────────────────────────────────────────────────────────>│ (subscribe: app, audio, channel, power)
#       ├─────────────────────────────────────────────────────────>│ (request: Inputs, Channels, System, Apps)
#       │<─────────────────────────────────────────────────────────┤ (Payloads -> Readings & Hashes)
#       │                                                   │
#       │─── LAUFENDER BETRIEB ──────────────────────────────────│
#       │                                                   │
#       │ 5. Zyklischer Power-Ping (alle 15 Sek.)           │
#       ├─────────────────────────────────────────────────────────>│ (request: id="ping_power" getPowerState)
#       │<─────────────────────────────────────────────────────────┤ (state: "Active" oder "Active Standby")
#       │                                                   │ [ Bei Wechsel Standby -> Active: ]
#       │                                                   │ [ Auto-Re-Subscribe nach +2 Sek. ]
#       │                                                   │
#       │ 6. FHEM-Befehl (z.B. set TV channelUp / notify)   │
#       ├─────────────────────────────────────────────────────────>│ (Maskierter WebSocket-Frame + UTF-8)
#       │                                                   │
#       │ 7. Externes Event (z.B. Kanalwechsel / Lautstärke)│
#       │<─────────────────────────────────────────────────────────┤ (sub_channel / sub_audio Payload)
#       ├─────────────────────────────────────────────────────────>│ (request: getChannelProgramInfo -> EPG)
#       │<─────────────────────────────────────────────────────────┤ (programList -> Current & Next EPG)
#       │                                                   │
#
# 4. Wartungshinweise für die Zukunft
# ──────────────────────────────────────────────────────────────────────────────
# 1. Neue Befehle hinzufügen (LGTVwebOS_Set_Modul):
#    In LGTVwebOS_Set die elsif ($cmd eq "...") Zweige um die gewünschte
#    webOS-URI und das Payload-Hash ergänzen. JSON-Konvertierung, UTF-8-Prüfung
#    und WebSocket-Framing laufen automatisch.
# 2. Neue Readings auswerten (LGTVwebOS_ParseJSON):
#    In LGTVwebOS_StartSubscriptions eine eindeutige id (z.B. "sub_myfeature")
#    vergeben und in LGTVwebOS_ParseJSON per if ($id eq "sub_myfeature") mittels
#    main::readingsBulkUpdate($hash, "readingName", $p->{wert}) auswerten.
# 3. Fehlersuche (Debugging):
#    Reguläre Verbindungswechsel erscheinen unter verbose 3. Für detaillierte
#    Reconnect-Schritte und rohe JSON-Payloads verbose temporär auf 4 oder 5 setzen.
#
# ==============================================================================
# GEDANKENSTÜTZE: INTERNE PERL-FUNKTIONEN FÜR DIE LOW-LEVEL-KOMMUNIKATION
# ==============================================================================
# 
# 1. sysread & syswrite
# ──────────────────────────────────────────────────────────────────────────────
# Im Gegensatz zu den Standard-Befehlen (print, <$socket>) umgehen diese beiden
# Funktionen den internen Puffer von Perl. Sie kommunizieren direkt mit dem
# Betriebssystem-Socket.
# 
# * Warum im Modul? Bei WebSockets müssen wir Daten exakt bytegenau senden und
#   empfangen. Ein zwischengepufferter Zeilenumbruch (wie ihn normale Datei-
#   Operationen nutzen) würde das Protokoll zerstören.
# * sysread($socket, $buffer, 8192): Wartet am Netzwerkport und schiebt bis zu
#   8192 Byte der ankommenden Rohdaten direkt in die Variable $buffer.
# 
# 2. pack & unpack
# ──────────────────────────────────────────────────────────────────────────────
# Diese Funktionen sind das "Schweizer Taschenmesser" für Binärdaten. Sie
# verwandeln Perl-Variablen in rohe Byte-Ströme (pack) und umgekehrt (unpack).
# Sie nutzen dafür feste Format-Codes:
# 
# * pack('C', 0x81): Das 'C' steht für ein vorzeichenloses 8-Bit-Zeichen (ein
#   einzelnes Byte). Hier wird das WebSocket-Start-Byte (Fin-Bit + Text-Opcode)
#   in ein echtes, binäres Byte umgewandelt.
# * pack('n', $length): Das 'n' steht für eine 16-Bit-Zahl (2 Byte) in Netzwerk-
#   Byte-Reihenfolge (Big-Endian). Wird genutzt, um die genaue Länge des Daten-
#   pakets im WebSocket-Header zu hinterlegen, wenn der Text länger als 125
#   Zeichen ist.
# * unpack('C2', substr(...)): Holt die ersten zwei Bytes aus dem Empfangs-
#   puffer und konvertiert sie zurück in zwei normale Perl-Zahlen, damit das
#   Modul den Header des Fernsehers auswerten kann.
# 
# 3. ord & chr
# ──────────────────────────────────────────────────────────────────────────────
# Diese beiden Funktionen bilden die Brücke zwischen Zeichen (Text) und ihren
# numerischen ASCII-/Byte-Werten.
# 
# * ord($zeichen): Gibt den numerischen Wert eines Zeichens zurück. Beispiels-
#   weise liefert ord("A") die Zahl 65. Im Modul wird dies in der Schleife ver-
#   wendet, um jedes einzelne Zeichen deines Befehls in eine Zahl zu verwandeln,
#   damit es mit dem Maskierungsschlüssel verrechnet werden kann.
# * chr($zahl): Macht genau das Gegenteil. chr(65) liefert das Zeichen "A". Bei
#   der Generierung des Maskierungsschlüssels erzeugen wir Zufallszahlen von
#   0 bis 255 und wandeln diese mit chr in echte Zufalls-Bytes um.
# 
# 4. utf8::decode & utf8::is_utf8
# ──────────────────────────────────────────────────────────────────────────────
# Diese Funktionen steuern das interne "UTF-8-Flag" von Perl.
# 
# * Das Problem: Fhem übergibt Texte aus der Befehlszeile oft als reine,
#   "flache" Byte-Ketten (Sonderzeichen wie ä, ö, ü belegen dann zwei getrennte
#   Bytes). Wenn JSON::encode_json diese sieht, denkt es, es handele sich um
#   zwei separate ASCII-Zeichen, und codiert sie im JSON-String ein zweites Mal.
#   Das Ergebnis auf dem Fernseher ist Zeichensalat (z. B. Ã¼ statt ü).
# * Die Lösung: utf8::decode($arg) analysiert die Byte-Kette. Findet es gültige
#   UTF-8-Sequenzen, wandelt es diese in ein echtes, logisches Perl-Umlaut-
#   zeichen um und setzt das interne UTF-8-Flag. JSON::encode_json erkennt das
#   Flag nun, verarbeitet den Umlaut korrekt und der Fernseher zeigt das
#   Sonderzeichen sauber an.
