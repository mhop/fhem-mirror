###############################################################
# $Id$
#
#  98_CDCOpenData.pm
#
#  (c) 2021-2023 modul implementation by jowiemann https://forum.fhem.de/index.php?action=profile
# 
#  (c) 2023 basic works for getting and decoding data from DWD by F. Ahlers https://forum.fhem.de/index.php?action=profile;u=3346
#  (c) herrmannj (https://forum.fhem.de/index.php?action=profile;u=769) Original work for cron functions taken from 98_JsonMod.pm
#  (c) Jamo (https://forum.fhem.de/index.php?msg=1292677) basierend auf den html bars der älteren Module '59_RainTMC.pm' und '59_Buienradar.pm',
#                                                         und adaptiert für CDCOpenData rain_radar
# 
#  The module extracts data for daily rainfall from binary files supplied 
#  by DWD's (German weather service) open data server. The data are based on rain radar data which 
#  are interpolated on a grid of 1x1 km² resolution and calibrated with measured data from nearby
#  weatherstations.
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
# define <name> CDCOpenData <[latitude] [longitude]>
#
##############################################################################
# defmod DWD_Regen CDCOpenData
# attr DWD_Regen INTERVAL 3600
# attr DWD_Regen disable 0
# attr DWD_Regen locations Bad_Soden:50.1461,8.4986
#
##############################################################################

package main;

use strict;
use warnings;
use Blocking;
use HttpUtils;

my $ModulVersion = "01.17i";
my $missingModul = "";

# colour scales: [mm/h (lower limit, exclusive), colour], from low to high.
# DWD: colours of the legend of the DWD WarnWetter app
# WOL: colours of wetteronline.de
# The limits may be different for each scale. A new scale is simply a new entry here (and in the value list
# of the attribute colorscale in CDCOpenData_Initialize).
my %CDCOpenData_rainScales = (
   DWD => [
      [ 0.1, '#33FFFF' ],   # cyan
      [ 0.4, '#009934' ],   # gruen
      [   2, '#99CC00' ],   # gruen-gelb
      [   5, '#FFFF02' ],   # gelb
      [  10, '#FF8900' ],   # orange
      [  30, '#FF0000' ],   # rot
      [  75, '#CC0099' ],   # violett
      [ 150, '#0000FF' ],   # blau
   ],
   WOL => [
      [ 0.1, '#AAFFFF' ],   # hellcyan
      [ 0.4, '#53D2FF' ],   # hellblau
      [   2, '#33ADFF' ],   # blau
      [   5, '#2294F3' ],   # mittelblau
      [  10, '#177EDC' ],   # dunkelblau
      [  30, '#0D6EC7' ],   # tiefblau
      [  75, '#903290' ],   # violett
      [ 150, '#C72BC7' ],   # magenta
   ],
);

# Between two colours of a scale there is one intermediate colour (as in the DWD app). It is created here
# once for every scale: its limit is the geometric mean of the two limits (= middle on the logarithmic
# scale, e.g. 0.2 mm/h between 0.1 and 0.4), its colour is the mean of the two colours (in sRGB).
# Result per scale: 15 steps [limit in mm/h (exclusive), colour], from low to high
my %CDCOpenData_rainColors;
foreach my $scale (keys %CDCOpenData_rainScales) {

  my $base = $CDCOpenData_rainScales{$scale};

  for my $i (0 .. $#$base) {
    push @{ $CDCOpenData_rainColors{$scale} }, $base->[$i];
    next if $i == $#$base;

    my ($v0, $c0) = @{ $base->[$i] };
    my ($v1, $c1) = @{ $base->[$i + 1] };
    my @a = map { hex } $c0 =~ /^#(..)(..)(..)$/;
    my @b = map { hex } $c1 =~ /^#(..)(..)(..)$/;
    push @{ $CDCOpenData_rainColors{$scale} },
         [ sqrt($v0 * $v1), sprintf('#%02X%02X%02X', map { int(($a[$_] + $b[$_]) / 2 + 0.5) } 0 .. 2) ];
  }
}

sub CDCOpenData_Log($$$);
sub CDCOpenData_DebugLog($$$$;$);
sub CDCOpenData_dbgLogInit($@);
sub CDCOpenData_Initialize($);
sub CDCOpenData_Readout_Add_Reading ($$$$@);
sub CDCOpenData_Readout_Process($$);

eval "use IO::Uncompress::Gunzip qw(gunzip);1"   or $missingModul .= "IO::Uncompress::Gunzip install: sudo apt-get install libio-compress-perl ";
eval "use Compress::Zlib ();1";   # core module, optional: without it the hdf5 data are read with h5dump (slower)
eval "use POSIX;1"                               or $missingModul .= "POSIX install: sudo apt-get install libtemplate-plugin-posix-perl ";
eval "use File::Path;1"                          or $missingModul .= "File::Path not available ";
eval "use File::Temp;1"                          or $missingModul .= "File::Temp not available ";
eval "use FHEM::Scheduler::Cron;1"               or $missingModul .= "FHEM::Scheduler::Cron: update Fhem ";
eval "use List::Util qw(pairs);1"                or $missingModul .= "List::Util: update Perl ";
eval "use Time::Local;1"                         or $missingModul .= "Time::Local ";

# FIFO Buffer for commands
my @cmdBuffer=();
my $cmdBufferTimeout=0;

my %LOG_Text = (
   0 => "SERVER:",
   1 => "ERROR:",
   2 => "SIGNIFICANT:",
   3 => "BASIC:",
   4 => "EXPANDED:",
   5 => "DEBUG:"
); 

#######################################################################
sub CDCOpenData_Log($$$)
{

   my ( $hash, $loglevel, $text ) = @_;

   my $instHash = ( ref($hash) eq "HASH" ) ? $hash : $defs{$hash};
   my $instName = ( ref($hash) eq "HASH" ) ? $hash->{NAME} : $hash;
   
   if ($instHash->{helper}{FhemLog3Std}) {
      Log3 $hash, $loglevel, $instName . ": " . $text;
      return undef;
   }

   my $xline       = ( caller(0) )[2];

   my $xsubroutine = ( caller(1) )[3];
   my $sub         = ( split( ':', $xsubroutine ) )[2];
   $sub =~ s/CDCOpenData_// if ( defined $sub );;
   $sub ||= 'no-subroutine-specified';

   $text = $LOG_Text{$loglevel} . $text;
   $text = "[$instName | $sub.$xline] - " . $text;

   if ( $instHash->{helper}{logDebug} ) {
     CDCOpenData_DebugLog $instHash, $instHash->{helper}{debugLog} . "-%Y-%m.dlog", $loglevel, $text;
   } else {
     Log3 $hash, $loglevel, $text;
   }

} # End CDCOpenData_Log

#######################################################################
sub CDCOpenData_DebugLog($$$$;$) {

  my ($hash, $filename, $loglevel, $text, $timestamp) = @_;
  my $name = $hash->{'NAME'};
  my $tim;

  $loglevel  .= ":" if ($loglevel);
  $loglevel ||= "";

  my ($seconds, $microseconds) = gettimeofday();
  my @t = localtime($seconds);
  my $nfile = ResolveDateWildcards("%L/" . $filename, @t);
  my $fh;

  unless ($timestamp) {

    $tim = sprintf("%04d.%02d.%02d %02d:%02d:%02d", $t[5] + 1900, $t[4] + 1, $t[3], $t[2], $t[1], $t[0]);

    if ($attr{global}{mseclog}) {
      $tim .= sprintf(".%03d", $microseconds / 1000);
    }

    $tim .= " ";
    open($fh, '>>', $nfile);

  } elsif ( $timestamp eq "no") {

    $tim = "";
    open($fh, '>', $nfile);

  } else {

    $tim = $timestamp . " ";
    open($fh, '>>', $nfile);
  }

  print $fh "$tim$loglevel$text\n";
  close $fh;

  return undef;

} # end CDCOpenData__DebugLog

#######################################################################
sub CDCOpenData_dbgLogInit($@) {

   my ($hash, $cmd, $aName, $aVal) = @_;
   my $name = $hash->{NAME};

   if ($cmd eq "init" ) {
     $hash->{DEBUGLOG}             = "OFF";
     $hash->{helper}{debugLog}     = $name . "_debugLog";
     $hash->{helper}{logDebug}     = AttrVal($name, "verbose", 0) == 5;
     if ($hash->{helper}{logDebug}) {
       my ($seconds, $microseconds) = gettimeofday();
       my @t = localtime($seconds);
       my $nfile = ResolveDateWildcards($hash->{helper}{debugLog} . '-%Y-%m.dlog', @t);

       $hash->{DEBUGLOG} = '<html>'
                         . '<a href="/fhem/FileLog_logWrapper&amp;dev='
                         . $hash->{helper}{debugLog}
                         . '&amp;type=text&amp;file='
                         . $nfile
                         . '">DEBUG Log kann hier eingesehen werden</a>'
                         . '</html>';
     }
   }

   return if $aVal && $aVal == -1; 

   my $dirdef     = Logdir() . "/";
   my $dbgLogFile = $dirdef . $hash->{helper}{debugLog} . '-%Y-%m.dlog';

   if ($cmd eq "set" ) {
     
     if($aVal == 5) {
     
       unless (defined $defs{$hash->{helper}{debugLog}}) {
         my $dMod  = 'defmod ' . $hash->{helper}{debugLog} . ' FileLog ' . $dbgLogFile . ' FakeLog readonly';

         fhem($dMod, 1);

         if (my $dRoom = AttrVal($name, "room", undef)) {
           $dMod = 'attr -silent ' . $hash->{helper}{debugLog} . ' room ' . $dRoom;
           fhem($dMod, 1);
         }

         if (my $dGroup = AttrVal($name, "group", undef)) {
           $dMod = 'attr -silent ' . $hash->{helper}{debugLog} . ' group ' . $dGroup;
           fhem($dMod, 1);
         }
       }

       CDCOpenData_Log $name, 3, "redirection debugLog: $dbgLogFile started";

       $hash->{helper}{logDebug} = 1;

       CDCOpenData_Log $name, 3, "redirection debugLog: $dbgLogFile started";

       my ($seconds, $microseconds) = gettimeofday();
       my @t = localtime($seconds);
       my $nfile = ResolveDateWildcards($hash->{helper}{debugLog} . '-%Y-%m.dlog', @t);

       $hash->{DEBUGLOG}      = '<html>'
                              . '<a href="/fhem/FileLog_logWrapper&amp;dev='
                              . $hash->{helper}{debugLog}
                              . '&amp;type=text&amp;file='
                              . $nfile
                              . '">DEBUG Log kann hier eingesehen werden</a>'
                              . '</html>';

     } elsif($aVal < 5 && $hash->{helper}{logDebug}) {
       fhem("delete " . $hash->{helper}{debugLog}, 1);

       CDCOpenData_Log $name, 3, "redirection debugLog: $hash->{helper}{debugLog} deleted";

       $hash->{helper}{logDebug} = 0;
       $hash->{DEBUGLOG}         = "OFF";

       CDCOpenData_Log $name, 3, "redirection debugLog: $dbgLogFile stopped";

#       unless (unlink glob($dirdef . $hash->{helper}{debugLog} . '*.dlog')) {
#         return "Temporary debug file: " . $dirdef . $hash->{helper}{debugLog} . "*.dlog could not be removed: $!";
#       }
     }
   }

   if ($cmd eq "del" ) {
     fhem("delete " . $hash->{helper}{debugLog}, 1) if $hash->{helper}{logDebug};

     CDCOpenData_Log $name, 3, "redirection debugLog: $hash->{helper}{debugLog} deleted";

     $hash->{helper}{logDebug} = 0;
     $hash->{DEBUGLOG}         = "OFF";

     CDCOpenData_Log $name, 3, "redirection debugLog: $dbgLogFile stopped";

     unless (unlink glob($dirdef . $hash->{helper}{debugLog} . '*.dlog')) {
       CDCOpenData_Log $name, 3, "Temporary debug file: " . $dirdef . $hash->{helper}{debugLog} . "*.dlog could not be removed: $!";
     }

   }

} # end CDCOpenData_dbgLogInit

#######################################################################
sub CDCOpenData_Notify($$)
{
  my ($own_hash, $dev_hash) = @_;
  my $ownName = $own_hash->{NAME}; # own name / hash
 
  return "" if(IsDisabled($ownName)); # Return without any further action if the module is disabled
 
  my $devName = $dev_hash->{NAME}; # Device that created the events
  my $events = deviceEvents($dev_hash, 1);

  if($devName eq "global" && grep(m/^INITIALIZED|REREADCFG$/, @{$events}))
  {
     # initialize DEGUB LOg function
     CDCOpenData_dbgLogInit($own_hash, "init", "verbose", AttrVal($ownName, "verbose", -1));
     # end initialize DEGUB LOg function
  }
}

#######################################################################
sub CDCOpenData_Initialize($)
{
  my ($hash) = @_;

  $hash->{DefFn}    = "CDCOpenData_Define";
  $hash->{UndefFn}  = "CDCOpenData_Undefine";
  $hash->{DeleteFn} = "CDCOpenData_Delete";
  $hash->{RenameFn} = "CDCOpenData_Rename";
  $hash->{NotifyFn} = "CDCOpenData_Notify";

  $hash->{SetFn}    = "CDCOpenData_Set";
  $hash->{GetFn}    = "CDCOpenData_Get";
  $hash->{AttrFn}   = "CDCOpenData_Attr";
  $hash->{AttrList} = "INTERVAL "
                    ."cronTime "
                    ."nonblockingTimeOut:50,75,100,125 "
                    ."locations "
                    ."rainRadarFactor:1,12 "
					."colorscale:DWD,WOL "
                    ."numberOfDays:1,2,3,4,5,6,7,8,9,10 "
                    ."tmpRadolanData "
                    ."disable:0,1 "
                    ."FhemLog3Std:0,1 "
                    ."updateOnStart:0,1 "
					."enableDWDdata:multiple-strict,rainByDay,rainSinceMidnight,rainLastHour,rainRadarbyLocation "					
                    ."clearRadarFileLog "
                    ."RainRadarFileLog "
                    ."ownRadarFileLog:0,1 "
                    .$readingFnAttributes;

} # end CDCOpenData_Initialize


#######################################################################
sub CDCOpenData_Define($$)
{
   my ($hash, $def) = @_;
   my @args = split("[ \t][ \t]*", $def);

   if ($init_done) {
   }

   return "CDCOpenData_Define: define <name> CDCOpenData <[name:]latitude,longitude>" . @args if(@args < 1 && @args > 2);

   my $name           = $args[0];
   $hash->{NAME}      = $name;
   $hash->{NOTIFYDEV} = "global";

   if (!defined $args[2]) {
      my $home = AttrVal("global", "latitude", 49.473067) . "," . AttrVal("global", "longitude", 6.800607);
      $hash->{LOCATION} = $home eq "49.473067,6.800607" ? "Germany:" : "Home:" . $home;
      CDCOpenData_Log $name, 4, "<[name:]latitude,longitude> was not provided and will be set to " . $hash->{LOCATION};
   } else {
      my $location = $args[2];
      $location =~ s/.*?://;

      return "Invalid location format <[name:]latitude,longitude>" if $location !~ /[0-9]*\.[0-9]*,[0-9]*\.[0-9]*/;

      $hash->{LOCATION} = $location;
   }
   
   # initialize DEGUB Log function
   CDCOpenData_dbgLogInit($hash, "init", "verbose", AttrVal($name, "verbose", -1));
   # end initialize DEGUB Log function

   # stop if certain perl moduls are missing
   my $msg;
   if ( $missingModul ) {
      $msg = "ERROR: Cannot define a CDCOpenData device. Perl modul $missingModul is missing.";
      CDCOpenData_Log $name, 1, $msg;
      $hash->{PERL} = $msg;
      return $msg;
   }

   $hash->{VERSION}      = $ModulVersion;

   $hash->{STATE}        = "Initializing";
   $hash->{INTERVAL}     = 300;
   $hash->{TIMEOUT}      = 55;
   $hash->{TMPDIR}       = "temp_radolan_data_" . $name;
   $hash->{DWDHOST}      = "opendata.dwd.de";

   $hash->{fhem}{UPDATE} = 0;

   $hash->{helper}{TimerReadout} = $name . ".Readout";
   $hash->{helper}{TimerCmd}     = $name . ".Cmd";
   $hash->{helper}{baseTMPDIR}   = "temp_radolan_data_" . $name;
   $hash->{helper}{FhemLog3Std}  = AttrVal($name, "FhemLog3Std", 0);
   $hash->{helper}{CronTime}     = AttrVal($name, "cronTime", 0) ? 1 : 0;
   $hash->{helper}{rainLog}      = $name . "_rainLog";

   eval {File::Path::make_path($hash->{helper}{baseTMPDIR}) };

   if($@) {
     return "Temporary directory: $hash->{helper}{baseTMPDIR} could not be created.";
   }

   # Vorbereitung für CRON Prozess
   $hash->{'CONFIG'}->{'IN_REQUEST'} = 0;

   my $cron = AttrVal($name, 'cronTime', '0 * * * *');
   $hash->{'CONFIG'}->{'CRON'} = \$cron;

   CDCOpenData_Log $name, 4, "start timer: CDCOpenData_Readout_Start -> hash";
   InternalTimer(gettimeofday() + 1, \&CDCOpenData_Cron_Run, $hash, 0);

   CDCOpenData_Log $name, 4, "start of Device readout parameters";

   return undef;
} #end CDCOpenData_Define

#######################################################################
sub CDCOpenData_Undefine($$)
{
  my ($hash, $args) = @_;

  if ($hash->{helper}{CronTime}) {
    CDCOpenData_Log $hash, 3, "removing InternalTimer: CDCOpenData_StopTimer";
    CDCOpenData_StopTimer($hash);
  } else {
    RemoveInternalTimer($hash->{helper}{TimerReadout});
  }

  RemoveInternalTimer($hash->{helper}{TimerCmd});

  BlockingKill( $hash->{helper}{READOUT_RUNNING_PID} ) if exists $hash->{helper}{READOUT_RUNNING_PID};

  BlockingKill( $hash->{helper}{CMD_RUNNING_PID} ) if exists $hash->{helper}{CMD_RUNNING_PID};

  return undef;
} # end CDCOpenData_Undefine

#######################################################################
sub CDCOpenData_Delete ($$)
{
   my ( $hash, $name ) = @_;

   if (my $dLog = AttrVal($name, "RainRadarFileLog", undef)) {
     fhem('delete ' . $dLog, 1) if defined $defs{$dLog};
   }

   if (my $dLog = AttrVal($name, "ownRadarFileLog", undef)) {
     fhem('delete ' . $dLog, 1) if defined $defs{$dLog};
   }

   if ( -e $hash->{TMPDIR} and -d $hash->{TMPDIR}) {

     my @delDirs   = split(/\//, $hash->{TMPDIR});
     my $dirDeepth = @delDirs;
         
     for(my $cnt = $dirDeepth; $cnt > 0; $cnt--) {

       my $delPath = join("/", @delDirs);

       CDCOpenData_Log $hash, 3, "deleting $delPath";

       eval {File::Path::remove_tree( $delPath )};
       if($@) {
         CDCOpenData_Log $hash, 3, "Temporary directory: $hash->{TMPDIR} could not be removed.";
         return undef;
       }

       pop @delDirs;
     }

   } else {
     CDCOpenData_Log $hash, 3, "no tmpDir $hash->{TMPDIR} found.";
   }

   return undef;

}  # end CDCOpenData_Delete 

#######################################################################
sub CDCOpenData_Rename($$)
{
   my ($new, $old) = @_;

   my $hashNew = $defs{$new};
   my $hashOld = $defs{$old};

   if ($hashOld->{helper}{CronTime}) {
     CDCOpenData_Log $hashOld, 3, "removing InternalTimer: CDCOpenData_StopTimer";
     CDCOpenData_StopTimer($hashOld);
   } else {
     RemoveInternalTimer($hashOld->{helper}{TimerReadout});
   }

   RemoveInternalTimer($hashOld->{helper}{TimerCmd});

   BlockingKill( $hashOld->{helper}{READOUT_RUNNING_PID} ) if exists $hashOld->{helper}{READOUT_RUNNING_PID};

   BlockingKill( $hashOld->{helper}{CMD_RUNNING_PID} ) if exists $hashOld->{helper}{CMD_RUNNING_PID};

   # Vorbereitung für CRON Prozess
   $hashNew->{'CONFIG'}->{'IN_REQUEST'} = 0;

   my $cron = AttrVal($new, 'cronTime', '0 * * * *');
   $hashNew->{'CONFIG'}->{'CRON'} = \$cron;

   CDCOpenData_Log $new, 4, "start timer: CDCOpenData_Readout_Start -> $hashNew";
   InternalTimer(gettimeofday() + 1, \&CDCOpenData_Cron_Run, $hashNew, 0);

   CDCOpenData_Log $new, 4, "start of Device readout parameters";

   return undef;
}

#######################################################################
sub CDCOpenData_Attr($@)
{
   my ($cmd,$name,$aName,$aVal) = @_;
      # $cmd can be "del" or "set"
      # $name is device name
      # aName and aVal are Attribute name and value

   my $hash = $defs{$name};

   if ($aName eq "verbose") {
     CDCOpenData_dbgLogInit($hash, $cmd, $aName, $aVal) if !$hash->{helper}{FhemLog3Std};
   }
   
   if($aName eq "FhemLog3Std") {
     if ($cmd eq "set") {
       return "FhemLog3Std: $aVal. Valid is 0 or 1." if $aVal !~ /[0-1]/;
       $hash->{helper}{FhemLog3Std} = $aVal;
       if ($aVal) {
         CDCOpenData_dbgLogInit($hash, "del", "verbose", 0) if AttrVal($name, "verbose", 0) == 5;
       } else {
         CDCOpenData_dbgLogInit($hash, "set", "verbose", 5) if AttrVal($name, "verbose", 0) == 5 && $aVal == 0;
       }
     } else {
       $hash->{helper}{FhemLog3Std} = 0;
       CDCOpenData_dbgLogInit($hash, "set", "verbose", 5) if AttrVal($name, "verbose", 0) == 5;
     }
   }

   if ($cmd eq "set") {

     if ($aName eq "INTERVAL") {
       return "the INTERVAL timer ($aVal sec) should be graeter than the non BlockingCall tiemout ($hash->{TIMEOUT} sec)" if $aVal < $hash->{TIMEOUT};
     }

     if ($aName eq "nonblockingTimeOut") {
       return "the non BlockingCall timeout ($aVal sec) should be less than the INTERVAL timer ($hash->{INTERVAL} sec)" if $aVal > $hash->{INTERVAL};
     }

     if ($aName eq "locations") {
       foreach my $location (split / /, $aVal) {
         $location =~ s/.*?://;
         CDCOpenData_Log $hash, 4, "la,lo -> $location";
         return "The location attribute is a space-separated list of locations in the format latitude,longitude." if $location !~ /[0-9]*\.[0-9]*,[0-9]*\.[0-9]*/;
       }
     }

     if($aName eq "clearRadarFileLog" && $init_done) {
       return "no FileLog device: $aVal defined." unless defined $defs{$aVal};
     }
   }

   if ($aName eq "numberOfDays") {
     if ($cmd eq "set") {
       return "number of days: $aVal for which data is fetched in the past. Default is 5 days." if $aVal !~ /[1-9]|1[0]/;
       fhem( "deletereading $name .*_day_rain:.*", 1 );
     } else {
       fhem( "deletereading $name .*_day_rain:.*", 1 );
     }
   }

   if ($aName eq 'cronTime') {
     if ($cmd eq "set") {
       if (split(/ /, $aVal) == 5) {
         my $err;
         ($hash->{'CRON'}, $err) = FHEM::Scheduler::Cron->new($aVal);
         unless ($err) {
           $hash->{'CONFIG'}->{'CRON'} = \$aVal;
           $hash->{helper}{CronTime} = 1;
           unless ( IsDisabled($name) ) {
             CDCOpenData_StartTimer($hash);
             CDCOpenData_Log $hash, 4, "Attr $cmd $aName -> Neustart internal Timer: hash";
           }
         } else {
           $hash->{'NEXT'} = sprintf('NEVER (%s)', $err);
           CDCOpenData_Log $hash, 2, 'cron returned error: ' . $err;
           $hash->{helper}{CronTime} = 0;
           return $err;
         }
       } else {
         $hash->{helper}{CronTime} = 0;
         return "wrong interval expression: " . split(/ /, $aVal);
       }
     }

     if ($cmd eq "del") {
       $hash->{'CONFIG'}->{'CRON'} = \'0 * * * *';
       $hash->{'NEXT'} = "no CRON";
       CDCOpenData_StopTimer($hash);
       $hash->{helper}{CronTime} = 0;
     }
   }

   if ($aName eq "tmpRadolanData") {

     return undef if $aVal eq $hash->{TMPDIR};

     if ($cmd eq "set") {

       eval {File::Path::make_path($aVal) };
       if($@) {
         return "Temporary directory: $aVal could not be created.";
       }

       if ($hash->{TMPDIR} ne $hash->{helper}{baseTMPDIR}) {

         if ( -e $hash->{TMPDIR} and -d $hash->{TMPDIR}) {
           my @delDirs   = split(/\//, $hash->{TMPDIR});
           my $dirDeepth = @delDirs;
          
           for(my $cnt = $dirDeepth; $cnt > 0; $cnt--) {

             my $delPath = join("/", @delDirs);

             CDCOpenData_Log $hash, 4, "deleting $delPath";

             eval {File::Path::remove_tree( $delPath )};
             if($@) {
               return "Temporary directory: $hash->{TMPDIR} could not be removed.";
             }

             pop @delDirs;
           }
         }
       }

       $hash->{TMPDIR} = $aVal;

     }

     if ($cmd eq "del") {

       return undef if $hash->{helper}{baseTMPDIR} eq $hash->{TMPDIR};

       if ( -e $hash->{TMPDIR} and -d $hash->{TMPDIR}) {

         my @delDirs   = split(/\//, $hash->{TMPDIR});
         my $dirDeepth = @delDirs;
         
         for(my $cnt = $dirDeepth; $cnt > 0; $cnt--) {

           my $delPath = join("/", @delDirs);

           CDCOpenData_Log $hash, 4, "deleting $delPath";

           eval {File::Path::remove_tree( $delPath )};
           if($@) {
             return "Temporary directory: $hash->{TMPDIR} could not be removed.";
           }

           pop @delDirs;
         }

          $hash->{TMPDIR} = $hash->{helper}{baseTMPDIR};

       } else {
         CDCOpenData_Log $hash, 4, "no tmpDir $hash->{TMPDIR} found.";
       }

     }

   } # end tmpRadolanData

   if ($aName eq "room") {
     if (my $dLog = AttrVal($name, "RainRadarFileLog", undef)) {
       if ($cmd eq "set") {
         my $dMod = 'attr -silent ' . $dLog . ' room ' . $aVal;
         fhem($dMod, 1);
       }
       if ($cmd eq "del") {
         my $dMod = 'deleteattr -silent ' . $dLog . ' room ';
         fhem($dMod, 1);
       }
     }
   }

   if ($aName eq "group") {
     if (my $dLog = AttrVal($name, "RainRadarFileLog", undef)) {
       if ($cmd eq "set") {
         my $dMod = 'attr -silent ' . $dLog . ' group ' . $aVal;
         fhem($dMod, 1);
       }
       if ($cmd eq "del") {
         my $dMod = 'deleteattr -silent ' . $dLog . ' group ';
         fhem($dMod, 1);
       }
     }
   }

   if ($aName eq "colorscale" && $cmd eq "set") {
     return "colorscale: $aVal. Valid is DWD (colours of the DWD WarnWetter app) or WOL (wetteronline.de)."
        unless exists $CDCOpenData_rainScales{$aVal};
   } # end colorscale
   
   if ($aName eq "rainRadarFactor" && $cmd eq "set") {
     return "rainRadarFactor: $aVal. Valid is a number greater than 0, e.g. 1 (mm per 5 min) or 12 (mm/h)."
        unless $aVal =~ /^\d+(?:\.\d+)?$/ && $aVal > 0;
   } # end rainRadarFactor

   if ($aName eq "ownRadarFileLog") {
     my $dirdef   = Logdir() . "/";
     my $rLogFile = $dirdef . $hash->{helper}{rainLog} . '.log';

     if ($cmd eq "set") {
       return "ownRadarFileLog: $aVal. Valid is 0 or 1." if $aVal !~ /[0-1]/;

       my $dMod  = 'defmod ' . $hash->{helper}{rainLog} . ' FileLog ' . $rLogFile . ' FakeLog readonly';

       fhem($dMod, 1);

       if (my $dRoom = AttrVal($name, "room", undef)) {
         $dMod = 'attr -silent ' . $hash->{helper}{rainLog} . ' room ' . $dRoom;
         fhem($dMod, 1);
       }

       if (my $dGroup = AttrVal($name, "group", undef)) {
         $dMod = 'attr -silent ' . $hash->{helper}{rainLog} . ' group ' . $dGroup;
         fhem($dMod, 1);
       }
     }
     if ($cmd eq "del") {
       fhem("delete " . $hash->{helper}{rainLog});
     }
   } # end ownRadarFileLog

   if ($aName eq "RainRadarFileLog") {
     if ($cmd eq "set") {

       return "Device: $aVal already defined." if defined $defs{$aVal};

       CDCOpenData_Log $hash, 3, "Attr $cmd $aName -> $init_done";

       if (my $dLog = AttrVal($name, $aName, undef)) {

         fhem('rename ' . $dLog . ' ' . $aVal, 1);

       } else {

         my $dMod  = 'defmod ' . $aVal . ' FileLog ./log/' . $name . '-%Y-%m.log ' . $name . ':.*?_rain_radar/..:.*';
         fhem($dMod, 1);

         $dMod  = 'attr -silent ' . $aVal . ' outputFormat { return $TIMESTAMP." ".$NAME." ".$1." ".$2."\n" if $EVENT =~ /(.*?)\/.*?:\s(.*)/}';
         fhem($dMod, 1);

         if (my $dRoom = AttrVal($name, "room", undef)) {
           $dMod = 'attr -silent ' . $aVal . ' room ' . $dRoom;
           fhem($dMod, 1);
         }

         if (my $dGroup = AttrVal($name, "group", undef)) {
           $dMod = 'attr -silent ' . $aVal . ' group ' . $dGroup;
           fhem($dMod, 1);
         }
       }
     }

     if ($cmd eq "del") {
       if (my $dLog = AttrVal($name, $aName, undef)) {
         return "FileLog Device: $dLog not defined." unless defined $defs{$dLog};
         fhem('delete ' . $dLog, 1);
       }
     }
   } # end RainRadarFileLog
 
   if ($aName eq "enableDWDdata") {
     CDCOpenData_Log $hash, 5, "Attr $cmd $aName -> " . $aVal;
     if ($aVal !~ /rainByDay/) {
       fhem( "deletereading $name .*_day_rain:.*", 1 );
     }
     if ($aVal !~ /rainSinceMidnight/) {
       fhem( "deletereading $name .*_since_midnight.*", 1 );
     }
     if ($aVal !~ /rainLastHour/) {
       fhem( "deletereading $name .*_rain_last_1h.*", 1 );
       fhem( "deletereading $name .*_since_midnight_now", 1 );
     }
     if ($aVal !~ /rainRadarbyLocation/) {
       fhem( "deletereading $name .*_rain_radar:.*", 1 );
     }
   }

   if ($aName eq "updateOnStart") {
     if ($cmd eq "set") {
       return "updateOnStart: $aVal. Valid is 0 or 1." if $aVal !~ /[0-1]/;
     }
   }

   # Stop the sub if FHEM is not initialized yet
   unless ($init_done) {
     CDCOpenData_Log $hash, 5, "Attr $cmd $aName -> no action while init running";
     return undef;
   }

   if ( $aName eq "disable") {
     if ($hash->{helper}{CronTime}) {
       CDCOpenData_StopTimer($hash);
       if ( $cmd eq "del" || $aVal == 0) {
         CDCOpenData_StartTimer($hash);
         CDCOpenData_Log $hash, 4, "Attr $cmd $aName -> Neustart internal Timer: hash";
       }
     } else {
       RemoveInternalTimer($hash->{helper}{TimerReadout});
       if ( $cmd eq "del" || $aVal == 0) {
         InternalTimer(gettimeofday()+1, "CDCOpenData_Readout_Start", $hash->{helper}{TimerReadout}, 1);
         CDCOpenData_Log $hash, 4, "Attr $cmd $aName -> Neustart internal Timer: hash->helper->TimerReadout";
       }
     }
   }

   if ( $aName =~ /INTERVAL|nonblockingTimeOut/ ) {
     CDCOpenData_Log $hash, 5, "Attr $cmd $aName -> INTERVAL|nonblockingTimeOut";
     unless ($hash->{helper}{CronTime}) {
       RemoveInternalTimer($hash->{helper}{TimerReadout});
       unless (IsDisabled($name)) {
         InternalTimer(gettimeofday()+1, "CDCOpenData_Readout_Start", $hash->{helper}{TimerReadout}, 1);
         CDCOpenData_Log $hash, 3, "Attr $cmd $aName -> Neustart internal Timer: hash->helper->TimerReadout";
       }
     }
   }

   return undef;
} # end CDCOpenData_Attr

# Starts the data capturing and sets the new readout timer
#######################################################################
sub CDCOpenData_Cron_Run($)
{
  my ($hash) = @_;
  my $name = $hash->{'NAME'};

  if (IsDisabled($name)) {
    CDCOpenData_Log $hash, 2, 'cron not startet while disabled device';
    return;
  }

  unless ($hash->{helper}{CronTime}) {
    CDCOpenData_Log $name, 4, "start timer: CDCOpenData_Readout_Start -> hash->helper->TimerReadout";
    RemoveInternalTimer($hash->{helper}{TimerReadout});
    InternalTimer(gettimeofday() + 1 , "CDCOpenData_Readout_Start", $hash->{helper}{TimerReadout}, 0);

  } else {

    my $cron = AttrVal($name, 'cronTime', '0 * * * *');
    $hash->{'CONFIG'}->{'CRON'} = \$cron;

    my $err;
    ($hash->{'CRON'}, $err) = FHEM::Scheduler::Cron->new($cron);
    if ($err) {
      $hash->{'NEXT'} = sprintf('NEVER (%s)', $err);
      CDCOpenData_Log $hash, 2, 'cron returned error: ' . $err;
    } else {
      CDCOpenData_Log $hash, 4, 'cron startet ';
      CDCOpenData_StartTimer($hash);
      CDCOpenData_Readout_Run_Data($name, undef, undef, 0) if AttrVal($name, 'updateOnStart', 0);
    }
  }
  return;

} # end CDCOpenData__Cron_Run

#######################################################################
sub CDCOpenData_Set($$@)
{
   my ($hash, $name, $cmd, @val) = @_;
   my $resultStr = "";

   my $list =  " update:noArg"
            .  " htmlBarAsStateFormat:";

   my @geoNames;
   my $geoCnt = 0;

   my $geoRef = $hash->{LOCATION};
      $geoRef .= " " . AttrVal($name, "locations", "");

   foreach my $location (split / /, $geoRef) {
     next if $location eq "";
     my $geoName;
     if ($location =~ /(.*?):/) {
       $geoName = $1;
       $location =~ s/.*?://;
     } else {
       $geoName = "loc" . $geoCnt++;
     }
     push @geoNames, $geoName . "_rain_radar";
   }

   my $geoRefList = join(",", @geoNames);

   $list .= $geoRefList;


   if ( lc $cmd eq 'update' ) {
      CDCOpenData_Log $hash, 3, "set $name $cmd " . join(" ", @val);
      $hash->{fhem}{UPDATE} = 1;
      CDCOpenData_Readout_Start($hash->{helper}{TimerReadout});
      $hash->{fhem}{UPDATE} = 0;
      return undef;
   }

   elsif ( lc $cmd eq 'htmlbarasstateformat' ) {

      unless (int @val == 1 && grep { $_ eq $val[0] } @geoNames) {
        CDCOpenData_Log $hash, 3, "set $name $cmd: wrong parameter '" . join(" ", @val) . "', valid: $geoRefList";
        return "wrong parameter '" . join(" ", @val) . "', choose one of: $geoRefList";
      }

      CommandAttr(undef,"$name stateFormat {CDCOpenData_radar2html('$name','$val[0]',0)}");

      return 'please save the change in the stateFormat attribute by clicking on “Save config”';
   }

   return "Unknown argument $cmd or wrong parameter(s), choose one of $list";

} # end CDCOpenData_Set

#######################################################################
sub CDCOpenData_Get($@)
{
   my ($hash, $name, $cmd, @val) = @_;
   my $returnStr;

   my $cntVal = int @val;

   if( lc $cmd eq "rainbylatlongdate") {
      CDCOpenData_Log $hash, 3, "get $name $cmd " . join(" ", @val);

      if ($cntVal == 0) {
        $returnStr = CDCOpenData_Readout_Run_getRain($name, undef, undef, 1);
      } elsif ( $cntVal == 1) {
        my $vld1 = ($val[0] =~ /[0-9]*\.[0-9]*,[0-9]*\.[0-9]*/);
        my $vld2 = CDCOpenData_valid_date_time($val[0]);
        if ( !$vld1 || !$vld2 ) {
          $returnStr = "argument: $val[0] is not a valid date (yyyy-mm-dd) or a valid coordinate (latitude,longitude).";
        }
        $returnStr = CDCOpenData_Readout_Run_getRain($name, undef, $val[0], 1) if $vld1;
        $returnStr = CDCOpenData_Readout_Run_getRain($name, $val[0], undef, 1) if $vld2;
      } elsif ( $cntVal == 2) {
        my $vld1 = ($val[0] =~ /[0-9]*\.[0-9]*,[0-9]*\.[0-9]*/);
        my $vld2 = CDCOpenData_valid_date_time($val[1]);
        if ( !$vld1 || !$vld2 ) {
          $returnStr = "argument date: $val[0] not valid. please enter a correct latitude, longitude in the form latitude,longitude." unless $vld1;
          $returnStr = "argument date: $val[1] not valid. please enter a correct date in the form yyyy-mm-dd." unless $vld2;
        }
        $returnStr = CDCOpenData_Readout_Run_getRain($name, $val[1], $val[0], 1);
      } else {
        return "Wrong number of arguments, usage: get $name rainbyLatLong [latitude,longitude] [date]";
      }

      return $returnStr;
   }

   if( lc $cmd eq "rainsincemidnight") {
      CDCOpenData_Log $hash, 3, "get $name $cmd " . join(" ", @val);

      if ($cntVal == 0) {
        $returnStr = CDCOpenData_Readout_Run_Rain_Since_Midnight($name, undef, undef, 1);
      } elsif ( $cntVal == 1) {
        my $vld1 = ($val[0] =~ /[0-9]*\.[0-9]*,[0-9]*\.[0-9]*/);
        if ( !$vld1 ) {
          $returnStr = "argument: $val[0] is not a valid coordinate (latitude,longitude).";
        }
        $returnStr = CDCOpenData_Readout_Run_Rain_Since_Midnight($name, undef, $val[0], 1) if $vld1;
      } else {
        return "Wrong number of arguments, usage: get $name rainbyLatLong [latitude,longitude]";
      }

      return $returnStr;
   }

   if( lc $cmd eq "rainradar") {
      CDCOpenData_Log $hash, 3, "get $name $cmd " . join(" ", @val);

      if ($cntVal == 0) {
        $returnStr = CDCOpenData_get_RegenRadar_atLocations($name, undef, undef, 1);
      } elsif ( $cntVal == 1) {
        my $vld1 = ($val[0] =~ /[0-9]*\.[0-9]*,[0-9]*\.[0-9]*/);
        if ( !$vld1 ) {
          $returnStr = "argument: $val[0] is not a valid coordinate (latitude,longitude).";
        }
        $returnStr = CDCOpenData_get_RegenRadar_atLocations($name, undef, $val[0], 1) if $vld1;
      } else {
        return "Wrong number of arguments, usage: get $name rainRadar [latitude,longitude]";
      }

#      push @cmdBuffer, "rainradar " . join(" ", @val);
#      return CDCOpenData_Set_Cmd_Start $hash->{helper}{TimerCmd};

      return $returnStr;
   }

   my $list;
   $list .= "rainbyLatLongDate ";
   $list .= "rainSinceMidnight ";
   $list .= "rainRadar";

   return "Unknown argument $cmd, choose one of $list" if defined $list;

} # end CDCOpenData_Get

# übernommen von : https://www.regular-expressions.info/dates.html
#######################################################################
sub CDCOpenData_valid_date_time {

  my $input = shift;

#  if ($input =~ m!^((?:19|20)\d\d)[- /.](0[1-9]|1[012])[- /.](0[1-9]|[12][0-9]|3[01])T\s+([01][0-9]|2[0-3])[/:.]([0-5][0-9])[/:.]([0-5][0-9]) $!) {
  if ($input =~ m!^((?:19|20)\d\d)[- /.](0[1-9]|1[012])[- /.](0[1-9]|[12][0-9]|3[01])$!) {
    # At this point, $1 holds the year, $2 the month and $3 the day,
    # $4 the hours, $5 the minutes and $6 the seconds of the date/time entered
    if ($3 == 31 and ($2 == 4 or $2 == 6 or $2 == 9 or $2 == 11))
    {
      return 0; # 31st of a month with 30 days
    } elsif ($3 >= 30 and $2 == 2) {
      return 0; # February 30th or 31st
    } elsif ($2 == 2 and $3 == 29 and not ($1 % 4 == 0 and ($1 % 100 != 0 or $1 % 400 == 0))) {
      return 0; # February 29th outside a leap year
    } else {
      return 1; # Valid date/time
    }
  } else {
    return 0; # No valid date/time
  }
}

# Starts the data capturing and sets the new readout timer
#######################################################################
sub CDCOpenData_Readout_Start($)
{
   my ($timerpara) = @_;

   # my ( $name, $func ) = split( /\./, $timerpara );
   my $index = rindex( $timerpara, "." );                           # rechter Punkt
   my $func = substr $timerpara, $index + 1, length($timerpara);    # function extrahieren
   my $name = substr $timerpara, 0, $index;                         # name extrahieren
   my $hash = $defs{$name};

   CDCOpenData_Log $name, 4, "start CDCOpenData_Readout_Start with $name, $func, $index";

   my $runFn;
   my $timeout;

   if( AttrVal( $name, "disable", 0 ) ) {
     RemoveInternalTimer($hash->{helper}{TimerReadout});
     readingsSingleUpdate( $hash, "state", "disabled", 1 );
     $hash->{'CONFIG'}->{'IN_REQUEST'} = 0;
     CDCOpenData_Log $hash, 3, "disabled or set update: $hash->{fhem}{UPDATE} or in request: $hash->{'CONFIG'}->{'IN_REQUEST'}";
     return undef;
   }

   # Set timeout for BlockinCall
   $hash->{TIMEOUT} = AttrVal( $name, "nonblockingTimeOut", 55 );
   $timeout = $hash->{TIMEOUT};

   if ( $hash->{helper}{CronTime} ) {
     CDCOpenData_Log $hash, 4, 'INFO: start request';

     CDCOpenData_StopTimer($hash);
     CDCOpenData_StartTimer($hash);
   } else {

     # Set timer value (min. 60)
     $hash->{INTERVAL} = AttrVal( $name, "INTERVAL", 300 );
     $hash->{INTERVAL} = 60 if $hash->{INTERVAL} < 60 && $hash->{INTERVAL} != 0;

     my $interval = $hash->{INTERVAL};

     $hash->{TIMEOUT} = $interval - 10 if $hash->{TIMEOUT} > $hash->{INTERVAL};

     $timeout = $hash->{TIMEOUT};

     if ($hash->{fhem}{UPDATE} == 0) {

       if( $interval != 0 ) {
         RemoveInternalTimer($hash->{helper}{TimerReadout});
         InternalTimer(gettimeofday() + $interval, "CDCOpenData_Readout_Start", $hash->{helper}{TimerReadout}, 1);
       }
     }
   }

   # prevent simultaneous request
   return undef if ($hash->{'CONFIG'}->{'IN_REQUEST'});

   $hash->{'CONFIG'}->{'IN_REQUEST'} = 1;

# Kill running process if "set update" is used
   $runFn = "CDCOpenData_Readout_Run_Data";

   if ( exists( $hash->{helper}{READOUT_RUNNING_PID} ) && $hash->{fhem}{UPDATE} == 1 ) {
      CDCOpenData_Log $hash, 4, "Old readout process still running. Killing old process ".$hash->{helper}{READOUT_RUNNING_PID};

      BlockingKill( $hash->{helper}{READOUT_RUNNING_PID} );

      delete( $hash->{helper}{READOUT_RUNNING_PID} );
   }

   $hash->{fhem}{UPDATE} = 2 if $hash->{fhem}{UPDATE} == 1;

   unless( exists $hash->{helper}{READOUT_RUNNING_PID} ) {
      CDCOpenData_Log $name, 5, "BlockingCall $runFn with $name, $timeout";

      $hash->{helper}{READOUT_RUNNING_PID} = BlockingCall($runFn, $name,
                                                       "CDCOpenData_Readout_Done", $timeout,
                                                       "CDCOpenData_Readout_Aborted", $hash);
#      $hash->{helper}{READOUT_RUNNING_PID}->{loglevel} = GetVerbose($name);

      CDCOpenData_Log $hash, 4, "Fork process $runFn";
   }
   else {
      CDCOpenData_Log $hash, 4, "Skip fork process $runFn";
   }

} # end CDCOpenData_Readout_Start

# Starts the readout and sets the new timer
#######################################################################
sub CDCOpenData_Readout_Run_Data($@)
{
   my ($name, $time, $latlong, $fromGet) = @_;
   my $hash = $defs{$name};

   $fromGet = $fromGet ||= 0;

   my $result;
   my $rName;
   my @roReadings;
   my $startTime  = time();
   my $returnStrM = "";
   my $returnStrD = "";
   my $returnStrR = "";
   my $returnStr  = "";

   use IO::Uncompress::Gunzip qw(gunzip $GunzipError);

   my $dwdData = AttrVal($name, "enableDWDdata", ""); #rainByDay, rainSinceMidnight, rainLastHour, rainRadarbyLocation

   if ( $dwdData =~ /rainSinceMidnight|rainLastHour/ ) {
     CDCOpenData_Log $name, 5, "start CDCOpenData_Readout_Run_Rain_Since_Midnight with $name, $fromGet";
     $returnStrM = CDCOpenData_Readout_Run_Rain_Since_Midnight($name, $time, $latlong, $fromGet,
                                                               ($dwdData =~ /rainSinceMidnight/ ? 1 : 0),
                                                               ($dwdData =~ /rainLastHour/ ? 1 : 0));
     return $name . "|" . encode_base64($returnStrM,"") if $returnStrM =~ /Error\|/;
   }

   if ( $dwdData =~ /rainByDay/ ) {
     my $holdCnt = AttrVal( $name, "numberOfDays", 5);

     # calendar days are counted from local noon (so that they are right shortly after midnight and at DST changes, too)
     my @today = localtime();
     my $noon  = timelocal(0, 0, 12, $today[3], $today[4], $today[5] + 1900);

     for (my $i = 1; $i <= $holdCnt; $i++) {
       my ($Sekunden, $Minuten, $Stunden, $Monatstag, $Monat, $Jahr) = localtime($noon - $i * 86400);
       $time = ($Jahr + 1900) . "-" . sprintf("%02d",$Monat + 1) . "-" . substr("00" . $Monatstag, -2);
       CDCOpenData_Log $name, 4, "start CDCOpenData_Readout_Run_getRain with $name, $fromGet, $time";
       my $dayStr = CDCOpenData_Readout_Run_getRain($name, $time, $latlong, $fromGet, $i);
       return $name . "|" . encode_base64($dayStr,"") if $dayStr =~ /Error\|/;
       $returnStrD .= $dayStr . "|" if $dayStr ne "";
     }
     chop($returnStrD);
   }

   if ( $dwdData =~ /rainRadarbyLocation/ ) {
     CDCOpenData_Log $name, 5, "start CDCOpenData_get_RegenRadar_atLocations with $name, $fromGet";
     $returnStrR = CDCOpenData_get_RegenRadar_atLocations($name, $time, $latlong, $fromGet);
     return $name . "|" . encode_base64($returnStrR,"") if $returnStrR =~ /Error\|/;
   }   

   $returnStr .= $returnStrM . "|" if $returnStrM ne "";

   $returnStr .= $returnStrD . "|" if $returnStrD ne "";

   $returnStr .= $returnStrR . "|" if $returnStrR ne "";

   push @roReadings, "readoutTime", sprintf( "%.2f", time()-$startTime);
   $returnStr .= join('|', @roReadings );

   CDCOpenData_Log $name, 5, "returnStr: \n" . $name . "|\n" . $returnStr;

   return $name . "|" . encode_base64($returnStr,"");

}

# HTTP GET auf dem DWD-Opendata-Server ueber FHEM HttpUtils.
# Rueckgabe: ($err, $data, $httpcode); $err ist leer bei Erfolg
############################################
sub CDCOpenData_http_get {

   my ($hash, $path, $timeout) = @_;

   my %param = (
      url      => "http://" . $hash->{DWDHOST} . $path,
      timeout  => $timeout,
      compress => 0,
   );

   my ($err, $data) = HttpUtils_BlockingGet(\%param);

   my $code = $param{code} // 0;
   return ("$err", undef, $code)       if $err;
   return ("HTTP $code", undef, $code) unless $code == 200;
   return ("", $data, $code);

} # end CDCOpenData_http_get

# Tar-Header an Position $off in $buf lesen. Rueckgabe: (name, size, typeflag) oder leere Liste
# (Ende des Archivs, zu kurz oder ungueltige Pruefsumme)
############################################
sub CDCOpenData_tar_header {

   my ($buf, $off) = @_;

   return () if length($buf) < $off + 512;
   my $hdr = substr($buf, $off, 512);
   return () if $hdr =~ /\A\0{512}\z/;

   my $chk = unpack("x148 a8", $hdr);
   $chk =~ s/^[\0 ]+//;
   $chk =~ s/[\0 ]+$//;
   my $sum = unpack("%32C*", substr($hdr, 0, 148) . "        " . substr($hdr, 156));
   return () unless $chk =~ /^[0-7]+$/ && oct($chk) == $sum;

   my $size = unpack("x124 a12", $hdr);
   $size =~ s/^[\0 ]+//;
   $size =~ s/[\0 ]+$//;
   return () unless $size =~ /^[0-7]+$/;

   return (unpack("Z100", $hdr), oct($size), substr($hdr, 156, 1));

} # end CDCOpenData_tar_header

# Alle (vollstaendig vorhandenen) Dateien eines Tar-Archivs im Speicher: name => [offset, size]
############################################
sub CDCOpenData_tar_index {

   my ($buf) = @_;
   my %idx;
   my $off = 0;

   while (1) {
     my ($name, $size, $type) = CDCOpenData_tar_header($buf, $off);
     last unless defined $name;
     my $data_off = $off + 512;
     last if $data_off + $size > length($buf);               # abgeschnitten
     $idx{$name} = [$data_off, $size] if ($type eq '0' || $type eq "\0");
     $off = $data_off + 512 * int(($size + 511) / 512);
   }

   return \%idx;

} # end CDCOpenData_tar_index

# known values of the DWD products (ODIM-HDF5, as of December 2026). They are only used if the attributes
# cannot be read out of a file.
my %CDCOpenData_h5Known = (
   rv => { gain => 0.001, offset => -0.001, nodata => 4294967295, quantity => 'ACRR' },
   rw => { gain => 0.1,   offset => 0,      nodata => 65535,      quantity => 'ACRR' },
   sf => { gain => 0.1,   offset => 0,      nodata => 65535,      quantity => 'ACRR' },
   yw => { gain => 0.01,  offset => 0,      nodata => 65535,      quantity => 'RATE' },
);

# attributes that are read out of the files
my @CDCOpenData_h5Names = qw(gain offset nodata quantity startdate starttime enddate endtime
                             projdef xscale yscale xsize ysize UL_lat UL_lon LR_lat LR_lon);

############################################
# round up to a multiple of 8
sub CDCOpenData_h5_pad8 { return ($_[0] + 7) & ~7 }

# One scalar attribute out of the content of an HDF5 file. $h is the position of its header: an object header
# message of type attribute, version 1 (8 byte header: version, reserved, size of name / datatype / dataspace,
# then name, datatype, dataspace and data, each padded to a multiple of 8 bytes).
# Returns the value (number or text) or undef if there is no valid attribute at $h.
############################################
sub CDCOpenData_h5_attr_at {

   my ($cref, $h, $nsize) = @_;

   return undef if $h < 0 || $h + 8 > length($$cref);

   my ($ver, $res, $ns, $ds, $ss) = unpack('C C v v v', substr($$cref, $h, 8));
   return undef unless $ver == 1 && $ns == $nsize && $ds >= 8 && $ss >= 2;

   my $p  = $h + 8 + CDCOpenData_h5_pad8($ns);
   my $dt = substr($$cref, $p, $ds);   $p += CDCOpenData_h5_pad8($ds);
   my $sp = substr($$cref, $p, $ss);   $p += CDCOpenData_h5_pad8($ss);
   return undef if length($dt) < $ds || length($sp) < $ss;

   # only scalar values
   my ($sver, $rank) = unpack('C C', $sp);
   return undef unless ($sver == 1 || $sver == 2) && $rank == 0;

   my ($cv, $b1, $b2, $b3, $size) = unpack('C C C C V', $dt);
   my $class = $cv & 0x0f;                           # 0 integer, 1 float, 3 string
   return undef if $size < 1 || $size > 4096 || $p + $size > length($$cref);

   my $data = substr($$cref, $p, $size);
   my $be   = $b1 & 1;                               # byte order (integer and float): 1 = big endian

   if ($class == 3) {
      $data =~ s/\0.*//s;
      return $data;
   }

   if ($class == 1) {
      return unpack($be ? 'd>' : 'd<', $data) if $size == 8;
      return unpack($be ? 'f>' : 'f<', $data) if $size == 4;
      return undef;
   }

   if ($class == 0) {
      my $signed = ($b1 & 0x08) ? 1 : 0;
      if ($size == 1) { return $signed ? unpack('c', $data) : unpack('C', $data) }
      if ($size == 2) { return unpack($be ? ($signed ? 's>' : 'n') : ($signed ? 's<' : 'v'), $data) }
      if ($size == 4) { return unpack($be ? ($signed ? 'l>' : 'N') : ($signed ? 'l<' : 'V'), $data) }
      if ($size == 8) {
         my ($lo, $hi) = $be ? reverse(unpack('N2', $data)) : unpack('V2', $data);
         my $v = $hi * 4294967296 + $lo;
         $v -= 18446744073709551616 if $signed && $hi >= 2147483648;
         return $v;
      }
   }

   return undef;

} # end CDCOpenData_h5_attr_at

# Several scalar attributes by name out of the content of an HDF5 file (reference): {name => value}
# Names that are not found are missing in the result.
############################################
sub CDCOpenData_h5_attrs {

   my ($cref, @names) = @_;
   my %res;

   foreach my $n (@names) {
      my $pat = $n . "\0";
      my $pos = 0;
      while ( ($pos = index($$cref, $pat, $pos)) >= 0 ) {
         my $v = CDCOpenData_h5_attr_at($cref, $pos - 8, length($pat));
         if (defined $v) { $res{$n} = $v; last }
         $pos++;
      }
   }

   return \%res;

} # end CDCOpenData_h5_attrs

# geometry of the data matrix from the attributes: projection (projdef), pixel size, corners.
# Returns the grid or undef. The ODIM corner (UL) is the outer corner of the upper left pixel or its centre,
# the lower right corner (LR) tells which.
############################################
sub CDCOpenData_h5_grid_from_attrs {

   my ($hash, $a, $product, $rows, $cols) = @_;
   my $name = $hash->{NAME};

   return undef unless defined $a->{projdef} && $a->{projdef} =~ /\+proj=stere/
                    && defined $a->{UL_lat} && defined $a->{UL_lon};

   my %p;
   while ( $a->{projdef} =~ /\+(\w+)=(\S+)/g ) { $p{$1} = $2 }

   my ($ea, $eb);
   if (defined $p{R}) {
      $ea = $eb = $p{R};
   } elsif (defined $p{a}) {
      $ea = $p{a};
      $eb = $p{b} // (($p{ellps} // "") =~ /WGS84/i ? 6356752.314245 : $ea);
   } elsif (($p{ellps} // "") =~ /WGS84/i) {
      ($ea, $eb) = (6378137, 6356752.314245);
   }
   return undef unless defined $ea;

   my $g = { rows => $rows, cols => $cols, a => $ea, b => $eb,
             lat_ts => $p{lat_ts} // 60, lon_0 => $p{lon_0} // 10,
             xscale => $a->{xscale} || 1000, yscale => $a->{yscale} || 1000, ulOff => 0 };
   ($g->{ulx}, $g->{uly}) = CDCOpenData_stere_xy($a->{UL_lat}, $a->{UL_lon}, $g);

   if (defined $a->{LR_lat} && defined $a->{LR_lon}) {
      my ($x, $y) = CDCOpenData_stere_xy($a->{LR_lat}, $a->{LR_lon}, $g);
      my $dx = ($x - $g->{ulx}) / $g->{xscale};
      my $dy = ($g->{uly} - $y) / $g->{yscale};
      if (abs($dx - $cols) < 0.6 && abs($dy - $rows) < 0.6) {
         $g->{ulOff} = 0;
      } elsif (abs($dx - ($cols - 1)) < 0.6 && abs($dy - ($rows - 1)) < 0.6) {
         $g->{ulOff} = 0.5;
      } else {
         CDCOpenData_Log $name, 2, "$product: ODIM corner coordinates do not fit to the matrix size ($rows x $cols, "
                                 . sprintf("%.2f x %.2f", $dy, $dx) . " pixels between UL and LR)";
         return undef;
      }
   }

   return $g;

} # end CDCOpenData_h5_grid_from_attrs

# Scaling, geometry and accumulation interval of a product out of the (first) file of the product (reference
# to the content). Never fails: if attributes are missing, the known values are used (log level 3).
# Returns { gain, offset, nodata, quantity, grid, scale, src }
#   grid: { fixed => 1, rows, cols } = the fixed 1200 x 1100 grid of the DWD (CDCOpenData_rowcol_for_geo_position)
#         or the grid from the attributes (CDCOpenData_grid_rowcol)
#   scale: factor to mm per 5 minutes (only YW: rate in mm/h * interval / 3600)
############################################
sub CDCOpenData_h5_meta {

   my ($hash, $product, $cref) = @_;
   my $name = $hash->{NAME};

   my $a = CDCOpenData_h5_attrs($cref, @CDCOpenData_h5Names);
   my $k = $CDCOpenData_h5Known{$product} // $CDCOpenData_h5Known{rw};
   my %m;

   if ( defined $a->{gain} && defined $a->{offset} && $a->{gain} > 0 ) {
      $m{gain}     = $a->{gain};
      $m{offset}   = $a->{offset};
      $m{nodata}   = $a->{nodata}   // $k->{nodata};
      $m{quantity} = $a->{quantity} // $k->{quantity};
      $m{src}      = "file";

      # the known values are no limits - the file counts - but a change is worth a note
      if ( abs($m{gain} - $k->{gain}) > 1e-9 || abs($m{offset} - $k->{offset}) > 1e-9 ) {
         CDCOpenData_Log $name, 3, "$product: gain/offset in the file ($m{gain} / $m{offset}) differ from the known values ($k->{gain} / $k->{offset})";
      }
   } else {
      CDCOpenData_Log $name, 3, "$product: no scaling attributes found in the hdf5 file, using the known values";
      %m = ( %$k, src => "known" );
   }

   # accumulation interval of the file in seconds
   my $iv;
   if ( ($a->{startdate} // "") =~ /^(\d{4})(\d\d)(\d\d)$/ ) {
      my ($sy, $sm, $sd) = ($1, $2, $3);
      if ( ($a->{starttime} // "") =~ /^(\d\d)(\d\d)(\d\d)$/ ) {
         my ($sh, $si, $ss) = ($1, $2, $3);
         if ( ($a->{enddate} // "") =~ /^(\d{4})(\d\d)(\d\d)$/ ) {
            my ($ey, $em, $ed) = ($1, $2, $3);
            if ( ($a->{endtime} // "") =~ /^(\d\d)(\d\d)(\d\d)$/ ) {
               my ($eh, $ei, $es) = ($1, $2, $3);
               my $t0 = eval { timegm($ss, $si, $sh, $sd, $sm - 1, $sy) };
               my $t1 = eval { timegm($es, $ei, $eh, $ed, $em - 1, $ey) };
               $iv = $t1 - $t0 if defined $t0 && defined $t1;
            }
         }
      }
   }

   # YW: the 5 minute product has quantity RATE (mm/h), the amount of the interval is rate * interval / 3600.
   # (An accumulated quantity with another interval than 5 minutes is scaled to 5 minutes.)
   $m{scale} = 1;
   if ($product eq 'yw') {
      $iv = 300 unless defined $iv && $iv >= 60 && $iv <= 7200;
      if (uc($m{quantity}) eq 'RATE') {
         $m{scale} = $iv / 3600;
      } elsif ($iv != 300) {
         $m{scale} = 300 / $iv;
      }
      CDCOpenData_Log $name, 4, "yw: quantity '$m{quantity}', interval $iv s, values are scaled by $m{scale}";
   }

   # grid
   my ($rows, $cols) = ($a->{ysize}, $a->{xsize});
   unless ( defined $rows && defined $cols && $rows =~ /^\d+$/ && $cols =~ /^\d+$/ && $rows > 0 && $cols > 0 ) {
      ($rows, $cols) = (1200, 1100);
   }

   my $g = CDCOpenData_h5_grid_from_attrs($hash, $a, $product, $rows, $cols);
   if ($g) {
      $m{grid} = $g;
      CDCOpenData_Log $name, 4, "$product grid: $rows x $cols from the file attributes, ulOff $g->{ulOff}";
   } elsif ($rows == 1200 && $cols == 1100) {
      $m{grid} = { fixed => 1, rows => 1200, cols => 1100 };
      CDCOpenData_Log $name, 4, "$product grid: fixed 1200 x 1100 grid of the DWD";
   } else {
      $m{grid} = undef;
   }

   return \%m;

} # end CDCOpenData_h5_meta

# get rain radar at a location
#######################################################################
sub CDCOpenData_get_RegenRadar_atLocations($$$$) {

   my ($name, $time, $latlong, $fromGet) = @_;
   my $hash = $defs{$name};

   $fromGet = $fromGet ||= 0;

   my @roReadings;
   my $returnStr = "";

   my $DWDpath = "/weather/radar/composite/rv/";
   my $DWDtar  = "composite_rv_LATEST.tar";
   # the hd5 files contain the precipitation of each 5 minute interval in mm (quantity ACRR).
   # attribute rainRadarFactor: 1 = mm per 5 min (default), 12 = mm/h (the unit of the DWD WarnWetter app colour scale)
   my $rainFactor = AttrVal($name, "rainRadarFactor", 1);
   $rainFactor = 1 unless $rainFactor =~ /^\d+(?:\.\d+)?$/ && $rainFactor > 0;

   # size of the grid
   my $nrows = 1200;
   my $ncols = 1100;

   my $fail = sub {
     my $msg = shift;
     return "ERROR: " . $msg if $fromGet;
     return "Error|" . $msg . (@roReadings ? "|" . join('|', @roReadings) : "");
   };

   CDCOpenData_Log $name, 5, "################ get_RegenRadar_atLocations called ################";

   # since October 2026 DWD delivers the radar forecast as ODIM-HDF5 files. The scaling attributes are read
   # directly out of the file, the data array is unpacked directly from the zlib compressed chunk
   # (see CDCOpenData_h5_meta and CDCOpenData_hd5_inflate). The command line tool 'h5dump' is not needed;
   # if it is installed it is used only as the last resort if no data chunk is found.
   my $h5dump = CDCOpenData_find_h5dump();

   # download the archive "composite_rv_LATEST.tar" (uncompressed tar, 25 ODIM-HDF5 files, one per
   # 5 minutes of the forecast) via http into memory
   my ($err, $tardata, $code) = CDCOpenData_http_get($hash, $DWDpath . $DWDtar, 40);
   if ($err) {
     CDCOpenData_Log $name, 3, "http get of '$DWDtar' failed: $err";
     return $fail->("reading '$DWDtar' failed: $err");
   }
   CDCOpenData_Log $name, 4, "Regen Radar: loaded $DWDtar (" . length($tardata) . " bytes)";

   my $idx = CDCOpenData_tar_index($tardata);

   # members are named composite_rv_YYYYMMDD_HHMM_MMM-hd5, MMM = forecast minute (000, 005, ... 120)
   my %hd5_member;
   my $firsttime;

   foreach my $member (sort keys %$idx) {
     next unless $member =~ /composite_rv_(\d{4})(\d\d)(\d\d)_(\d\d)(\d\d)_(\d{3})[.-]hd5$/;
     $hd5_member{$6 + 0} = $member;
     #              timegm($sec, $min, $hour, $mday, $mon, $year)
     $firsttime //= timegm(0,    $5,   $4,    $3,    $2-1, $1);   # start time of the forecast run (UTC)
   }

   unless (%hd5_member) {
     return $fail->("no hd5 files found in '$DWDtar'");
   }

   my $geoRef;

   if ($latlong) {
     $geoRef = $latlong
   } else {
     # calculate index of rainfall data for the given geo position:
     $geoRef = $hash->{LOCATION};

     my $geoRefAttr = AttrVal($name, "locations", undef);
     $geoRef .= " " . $geoRefAttr if $geoRefAttr;
     CDCOpenData_Log $name, 5, "geoRefsAttr: " . $geoRef;
   }

   my $geoCnt = 0;
   my $geoName = "";

   # locations -> name and row/column in the 1200 x 1100 grid
   my @locs;
   foreach my $location (split / /, $geoRef) {
     CDCOpenData_Log $name, 5, "geoLocation: " . $location;

     if ($location =~ /(.*?):/) {
       $geoName = $1;
       $location =~ s/.*?://;
     } else {
       $geoName = "loc" . $geoCnt++;
     }
     $geoName .= "_rain_radar";

     CDCOpenData_Log $name, 5, "geoName: " . $geoName;

     my ($row, $col) = CDCOpenData_rowcol_for_geo_position( (split(/,/,$location))[0], (split(/,/,$location))[1] );
     CDCOpenData_Log $name, 4, "Regen Radar: " . $geoName . ": position is outside of the radar grid" unless defined $row;

     push @locs, { name => $geoName, row => $row, col => $col };
   }

   # read the raw value for each location out of each hd5 file
   my %raw;                       # $raw{<location index>}{<forecast minute>}
   my ($gain, $offset, $nodata);
   my $chunkOffset;               # position of the compressed data chunk, found in the first file, the same in all others
   my $tmpdir;                    # only needed for the last resort with h5dump

   foreach my $minute (sort { $a <=> $b } keys %hd5_member) {
     my $m = $idx->{$hd5_member{$minute}};
     my $file_content = substr($tardata, $m->[0], $m->[1]);

     unless (length $file_content) {
       CDCOpenData_Log $name, 4, "Regen Radar: no filecontent: " . $hd5_member{$minute};
       next;
     }

     # scaling from the first file: precipitation [mm per 5 min] = gain * raw + offset
     unless (defined $gain) {
       my $meta = CDCOpenData_h5_meta($hash, 'rv', \$file_content);
       ($gain, $offset, $nodata) = @$meta{qw(gain offset nodata)};
       CDCOpenData_Log $name, 4, "Regen Radar: gain $gain, offset $offset, nodata $nodata (source: $meta->{src})";
     }

     # unpack the data array from the compressed chunk and take the values from there
     my $raster = CDCOpenData_hd5_inflate(\$file_content, \$chunkOffset);

     if (defined $raster) {

       for my $i (0 .. $#locs) {
         next unless defined $locs[$i]{row};
         # little endian uint32, row 0 is the northern edge of the grid
         $raw{$i}{$minute} = unpack('V', substr($$raster, 4 * ($locs[$i]{row} * $ncols + $locs[$i]{col}), 4));
       }
       undef $raster;

     } elsif ($h5dump) {

       # no usable chunk found (format changed?): read each value with h5dump
       CDCOpenData_Log $name, 3, "Regen Radar: no data chunk found in " . $hd5_member{$minute} . ", using h5dump";

       $tmpdir //= File::Temp->newdir();     # removed automatically when $tmpdir goes out of scope
       my $hd5_file = "$tmpdir/rv_$minute.hd5";

       if ( open(my $out, '>:raw', $hd5_file) ) {
         print $out $file_content;
         close $out;
       } else {
         CDCOpenData_Log $name, 3, "Regen Radar: cannot write $hd5_file: $!";
         next;
       }

       for my $i (0 .. $#locs) {
         next unless defined $locs[$i]{row};
         $raw{$i}{$minute} = CDCOpenData_h5_value($hash, $h5dump, '-d', '/dataset1/data1/data',
                                                  '-s', $locs[$i]{row} . "," . $locs[$i]{col}, '-c', '1,1', $hd5_file);
       }
       unlink $hd5_file;

     } else {
       CDCOpenData_Log $name, 3, "Regen Radar: no data chunk found in " . $hd5_member{$minute} . " (format changed?) and h5dump is not installed";
     }
   }

   undef $tardata;
   undef $idx;

   unless (defined $gain) {
     return $fail->("reading hd5 data from '$DWDtar' failed");
   }

   # create the readings
   for my $i (0 .. $#locs) {
     foreach my $minute (sort { $a <=> $b } keys %hd5_member) {
       # forecast timestamp
       my $timestamp = strftime ("%Y-%m-%d_%H:%M:%S", localtime($firsttime + 60 * $minute));
       my $rName = $locs[$i]{name} . ":" . $timestamp;
       my $rain_forecast = defined $locs[$i]{row} ? $raw{$i}{$minute} : undef;

       # the hd5 files contain mm per 5 min, converted by $rainFactor
       # raw value 0 = no precipitation, 'nodata' (4294967295) = outside the radar coverage.
       # Invalid data are set to -1 in order to keep the y-axis scale small when plotting.

       if (!defined $rain_forecast || $rain_forecast !~ /^\d+$/ || $rain_forecast >= $nodata) {
         $rain_forecast = -1;
         CDCOpenData_Log $name, 4, "Regen Radar: " . $rName . ": error in value";
       } elsif ($rain_forecast == 0) {
         $rain_forecast = 0;
       } else {
         $rain_forecast = 0 + sprintf("%.3f", ($gain * $rain_forecast + $offset) * $rainFactor);
       }

       CDCOpenData_Readout_Add_Reading $hash, \@roReadings, $rName, $rain_forecast;
       $returnStr .= $rName . ": " . $rain_forecast . "|";
     }
   }

   CDCOpenData_Log $name, 5, "################ End get_RegenRadar_atLocations ################";

   chop($returnStr);
   return $returnStr if $fromGet;

   CDCOpenData_Log $hash, 4, "Captured " . @roReadings . " values";
   CDCOpenData_Log $hash, 5, "Handover to calling process (" . length ($returnStr) . "): " . $returnStr;

   CDCOpenData_Log $name, 5, "returnStr: " . $returnStr;

   return join('|', @roReadings);

} # end CDCOpenData_get_RegenRadar_atLocations


#######################################################################
# RADOLAN products (SF = 24 h, RW = 1 h, YW = 5 min sums) as ODIM-HDF5 files
# from opendata.dwd.de, read via http and h5dump.
#
# All values that were read out of a file are kept in a small cache file in the temp directory
# ("radolan_values.cache"; lines: product <TAB> file time (UTC, epoch) <TAB> "lat,lon" <TAB> mm).
# So every file is downloaded and evaluated only once per location, the old day values simply
# "move on" (no extra bookkeeping), and a readout that was interrupted by a timeout continues
# where it stopped.
#######################################################################

# directories on the server with single files. /weather/radar/radolan/sf/ holds only the last 3 days;
# older daily sums are taken from the daily archives SF-hdf5-YYMMDD.tar.gz (24 files each, ca. 5 - 20 MB), see
# CDCOpenData_sf_archive.
my $CDCOpenData_sfArchiveDir = "/climate_environment/CDC/grids_germany/daily/radolan/recent/hdf5/";
my %CDCOpenData_radolanDirs = (
   sf => [ "/weather/radar/radolan/sf/" ],
   rw => [ "/weather/radar/radolan/rw/" ],
   yw => [ "/weather/radar/radolan/yw/" ],
);

my %CDCOpenData_dirMemo;      # directory listings, valid during one readout process
my %CDCOpenData_gridMemo;     # grid geometry per product, valid during one readout process
my %CDCOpenData_attrMemo;     # per product: gain, offset, nodata, grid, scale - valid during one readout process
my %CDCOpenData_chunkOff;     # per product: position of the compressed data chunk in the files

my $CDCOpenData_listErr = "";  # last error of a directory listing

# list of the hdf5 files of a product: file time (UTC epoch) => [directory, file name]
# The files are taken from the directory listing, so the exact suffix (.hdf5, .hd5, .gz) does not matter.
############################################
sub CDCOpenData_radolan_list {

   my ($hash, $product, $wanted) = @_;          # $wanted (optional): list of file times, stop as soon as one is found
   my $name = $hash->{NAME};
   my %files;

   foreach my $dir ( @{ $CDCOpenData_radolanDirs{$product} } ) {

     my $memo = $CDCOpenData_dirMemo{$dir};

     unless ($memo && time() - $memo->{time} < 300) {
       my %l;
       my ($err, $page) = CDCOpenData_http_get($hash, $dir, 30);

       if ($err) {
         CDCOpenData_Log $name, 4, "directory listing of $dir failed: $err";
         $CDCOpenData_listErr = "$dir: $err";
       } else {
         while ($page =~ /href="([^"\/?][^"]*)"/g) {
           my $f = $1;
           next unless $f =~ /^raa01-\Q$product\E_10000-(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)-dwd---.*h(?:df|d)?5(?:\.gz)?$/;
           my $stamp = eval { timegm(0, $5, $4, $3, $2 - 1, 2000 + $1) };
           $l{$stamp} = $f if defined $stamp;
         }
         CDCOpenData_Log $name, 4, "directory listing of $dir: " . scalar(keys %l) . " $product files";
       }
       $memo = $CDCOpenData_dirMemo{$dir} = { time => time(), list => \%l };
     }

     foreach my $stamp (keys %{ $memo->{list} }) {
       $files{$stamp} //= [ $dir, $memo->{list}{$stamp} ];
     }

     last if $wanted && grep { exists $files{$_} } @$wanted;
   }

   return \%files;

} # end CDCOpenData_radolan_list

# download one hdf5 file into memory. Returns ($err, $content)
############################################
sub CDCOpenData_radolan_fetch {

   my ($hash, $entry) = @_;

   my ($err, $data);
   if (ref $entry->[2]) {                 # member of an archive that has been loaded already
     $data = ${ $entry->[2] };
   } else {
     ($err, $data) = CDCOpenData_http_get($hash, $entry->[0] . $entry->[1], 40);
     return ($err) if $err;
   }

   if (substr($data, 0, 2) eq "\x1f\x8b") {
     my $out;
     IO::Uncompress::Gunzip::gunzip(\$data => \$out)
        or return ("gunzip failed: " . $IO::Uncompress::Gunzip::GunzipError);
     $data = $out;
   }

   return ("not an HDF5 file: " . $entry->[1]) unless substr($data, 0, 8) eq "\x89HDF\r\n\x1a\n";
   return ("", $data);

} # end CDCOpenData_radolan_fetch

# SF file of the wanted time out of the daily archive SF-hdf5-YYMMDD.tar.gz (day = UTC day of the file time).
# $wanted: list of file times, the first one that is found wins.
# Returns ($stamp, $entry) with $entry = [directory, member name, reference to the content], or an empty list.
############################################
sub CDCOpenData_sf_archive {

   my ($hash, $wanted) = @_;
   my $name = $hash->{NAME};

   my %done;
   foreach my $want (@$wanted) {
     my @g   = gmtime($want);
     my $tgz = sprintf("SF-hdf5-%02d%02d%02d.tar.gz", $g[5] % 100, $g[4] + 1, $g[3]);
     next if $done{$tgz}++;

     my ($err, $data) = CDCOpenData_http_get($hash, $CDCOpenData_sfArchiveDir . $tgz, 120);
     if ($err) {
       CDCOpenData_Log $name, 4, "sf archive $tgz: $err";
       next;
     }
     CDCOpenData_Log $name, 4, "sf archive $tgz loaded (" . length($data) . " bytes)";

     my $tar;
     if (substr($data, 0, 2) eq "\x1f\x8b") {
       IO::Uncompress::Gunzip::gunzip(\$data => \$tar)
          or do { CDCOpenData_Log $name, 3, "sf archive $tgz: gunzip failed: " . $IO::Uncompress::Gunzip::GunzipError; next };
     } else {
       $tar = $data;
     }
     undef $data;

     my $idx = CDCOpenData_tar_index($tar);
     my %byStamp;
     foreach my $member (keys %$idx) {
       next unless $member =~ /raa01-sf_10000-(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)-dwd---.*h(?:df|d)?5(?:\.gz)?$/;
       my $stamp = eval { timegm(0, $5, $4, $3, $2 - 1, 2000 + $1) };
       $byStamp{$stamp} = $member if defined $stamp;
     }
     CDCOpenData_Log $name, 4, "sf archive $tgz: " . scalar(keys %$idx) . " files, " . scalar(keys %byStamp) . " SF files";

     foreach my $w (@$wanted) {
       next unless exists $byStamp{$w};
       my $m       = $idx->{ $byStamp{$w} };
       my $content = substr($tar, $m->[0], $m->[1]);
       return ($w, [ $CDCOpenData_sfArchiveDir . $tgz . ":", $byStamp{$w}, \$content ]);
     }
   }

   return ();

} # end CDCOpenData_sf_archive

# run h5dump, STDERR is discarded. Returns the output lines
############################################
sub CDCOpenData_h5_run {

   my ($h5dump, @args) = @_;

   my $pid = open(my $ph, '-|');
   return () unless defined $pid;

   if (!$pid) {
     open(STDERR, '>', '/dev/null');
     exec($h5dump, @args) or POSIX::_exit(127);
   }

   my @lines = <$ph>;
   close($ph);
   return @lines;

} # end CDCOpenData_h5_run

# first value of an attribute or of a dataset selection as text, undef if not available
############################################
sub CDCOpenData_h5_first {

   my ($h5dump, @args) = @_;

   foreach my $line ( CDCOpenData_h5_run($h5dump, @args) ) {
     if ($line =~ /^\s*\((?:\d+,?)+\):\s*(.*?)\s*$/) {
       my $val = $1;
       $val =~ s/,\s*.*$// unless $val =~ /^"/;       # several values in one line: take the first
       $val =~ s/^"(.*)"$/$1/;
       return $val;
     }
   }
   return undef;

} # end CDCOpenData_h5_first


# north polar stereographic projection (true at latitude lat_ts) -> (x, y) in metres.
# $g: a, b (ellipsoid axes), lat_ts, lon_0
############################################
sub CDCOpenData_stere_xy {

   my ($lat, $lon, $g) = @_;
   my $pi  = 4 * atan2(1, 1);
   my $rad = $pi / 180;
   my $e2  = 1 - ($g->{b} ** 2) / ($g->{a} ** 2);
   my $e   = sqrt($e2);

   my $tf = sub {
     my $p  = shift;
     my $es = $e * sin($p);
     my $u  = $pi / 4 - $p / 2;
     return (sin($u) / cos($u)) / (((1 - $es) / (1 + $es)) ** ($e / 2));
   };

   my $phic = $g->{lat_ts} * $rad;
   my $mc   = cos($phic) / sqrt(1 - $e2 * sin($phic) ** 2);
   my $rho  = $g->{a} * $mc * $tf->($lat * $rad) / $tf->($phic);
   my $dl   = ($lon - $g->{lon_0}) * $rad;

   return ($rho * sin($dl), -$rho * cos($dl));

} # end CDCOpenData_stere_xy


# row and column of a geo position in the grid $g, empty list if outside
############################################
sub CDCOpenData_grid_rowcol {

   my ($g, $lat, $lon) = @_;

   my ($x, $y) = CDCOpenData_stere_xy($lat, $lon, $g);
   my $col = floor(($x - $g->{ulx}) / $g->{xscale} + $g->{ulOff});
   my $row = floor(($g->{uly} - $y) / $g->{yscale} + $g->{ulOff});

   return () if ($row < 0 || $row >= $g->{rows} || $col < 0 || $col >= $g->{cols});
   return ($row, $col);

} # end CDCOpenData_grid_rowcol


# Raster (zeilenweise) aus dem komprimierten Chunk einer hd5-Datei entpacken.
#   $cref   Referenz auf den Dateiinhalt
#   $offref Referenz auf die zuletzt erfolgreiche Chunk-Position (wird gelesen und gesetzt)
#   $sizes  (optional) Referenz auf die Liste der erlaubten Rastergroessen in Bytes
#           (Standard: 1200 x 1100 uint32 = 5280000)
# Rueckgabe: Referenz auf das entpackte Raster oder undef, wenn kein passender Chunk gefunden wurde
############################################
sub CDCOpenData_hd5_inflate {

   my ($cref, $offref, $sizes) = @_;
   $sizes ||= [ 1200 * 1100 * 4 ];

   my @cand;
   push @cand, $$offref if defined $$offref;

   # zlib-Header: 0x78 gefolgt von 0x01 (Level 0/1), 0x5E (2-5), 0x9C (6, Standard) oder 0xDA (7-9)
   my $pos = 0;
   while ( ($pos = index($$cref, "\x78", $pos)) >= 0 ) {
     my $flg = ord(substr($$cref, $pos + 1, 1) // "\0");
     push @cand, $pos if ($flg == 0x01 || $flg == 0x5E || $flg == 0x9C || $flg == 0xDA)
                         && !(defined $$offref && $pos == $$offref);
     $pos++;
   }

   foreach my $c (@cand) {
     my $raster = eval { Compress::Zlib::uncompress(substr($$cref, $c)) };
     if (defined $raster && grep { length($raster) == $_ } @$sizes) {
       $$offref = $c;
       return \$raster;
     }
   }

   $$offref = undef;
   return undef;

} # end CDCOpenData_hd5_inflate

# values at the locations out of the content of an hdf5 file.
# $locs: reference to a list of hashes with lat, lon, key. Returns ($err, {key => mm or -1})
# mm >= 0, -1 = no valid value (outside of the radar coverage)
############################################
sub CDCOpenData_radolan_values {

   my ($hash, $product, $content, $locs) = @_;
   my $name = $hash->{NAME};

   # Scaling, grid and accumulation interval are the same for all files of a product.
   # They are read out of the first file of the product only.
   my $m = $CDCOpenData_attrMemo{$product};

   unless ($m) {
     $m = CDCOpenData_h5_meta($hash, $product, \$content);
     return ("$product: unknown grid geometry") unless $m->{grid};
     $CDCOpenData_attrMemo{$product} = $m;
   }

   my ($gain, $offset, $nodata, $g, $scale) = @$m{qw(gain offset nodata grid scale)};
   my $npix = $g->{rows} * $g->{cols};

   # unpack the data matrix directly out of the compressed chunk (uint16 or uint32)
   my $raster = CDCOpenData_hd5_inflate(\$content, \$CDCOpenData_chunkOff{$product}, [ 2 * $npix, 4 * $npix ]);
   my $width  = defined $raster ? length($$raster) / $npix : 0;

   # last resort without chunk: h5dump, if it is installed
   my ($h5dump, $tmpdir, $file);
   unless (defined $raster) {
     $h5dump = CDCOpenData_find_h5dump();
     if ($h5dump) {
       CDCOpenData_Log $name, 3, "$product: no data chunk found in the file, using h5dump";
       $tmpdir = File::Temp->newdir();
       $file   = "$tmpdir/radolan.h5";
       if ( open(my $out, '>:raw', $file) ) {
         print $out $content;
         close $out;
       } else {
         return ("cannot write $file: $!");
       }
     } else {
       return ("$product: no data chunk found in the file (format changed?) and h5dump is not installed");
     }
   }

   my %val;

   foreach my $loc (@$locs) {

     my ($row, $col) = $g->{fixed} ? CDCOpenData_rowcol_for_geo_position($loc->{lat}, $loc->{lon})
                                   : CDCOpenData_grid_rowcol($g, $loc->{lat}, $loc->{lon});

     unless (defined $row) {
       CDCOpenData_Log $name, 4, "$product: $loc->{key} is outside of the grid";
       $val{ $loc->{key} } = -1;
       next;
     }

     my $raw;
     if (defined $raster) {
       # little endian, row 0 is the northern edge
       $raw = unpack($width == 2 ? 'v' : 'V', substr($$raster, $width * ($row * $g->{cols} + $col), $width));
     } else {
       $raw = CDCOpenData_h5_first($h5dump, '-d', '/dataset1/data1/data', '-s', "$row,$col", '-c', '1,1', $file);
     }
     CDCOpenData_Log $name, 5, "$product: $loc->{key} row $row col $col raw " . ($raw // "undef");

     if (!defined $raw || $raw !~ /^\d+$/ || $raw >= $nodata) {
       $val{ $loc->{key} } = -1;
     } elsif ($raw == 0) {
       $val{ $loc->{key} } = 0;
     } else {
       my $v = ($gain * $raw + $offset) * $scale;
       # YW: values per 5 minutes are small (0.01 mm/h = 0.0008 mm), keep more digits for the sums
       $val{ $loc->{key} } = $v > 0 ? 0 + sprintf($product eq 'yw' ? "%.5f" : "%.3f", $v) : 0;
     }
   }

   return ("", \%val);

} # end CDCOpenData_radolan_values

# locations of the readout: list of {base (reading name), lat, lon, key}
############################################
sub CDCOpenData_radolan_locations {

   my ($hash, $latlong) = @_;
   my $name = $hash->{NAME};

   my $geoRef;
   if ($latlong) {
     $geoRef = $latlong;
   } else {
     $geoRef = $hash->{LOCATION};
     my $geoRefAttr = AttrVal($name, "locations", undef);
     $geoRef .= " " . $geoRefAttr if $geoRefAttr;
   }
   CDCOpenData_Log $name, 5, "geoRefsAttr: " . ($geoRef // "");

   my @locs;
   my $geoCnt = 0;

   foreach my $location (split / /, ($geoRef // "")) {
     next if $location eq "";

     my $geoName;
     if ($location =~ /(.*?):/) {
       $geoName = $1;
       $location =~ s/.*?://;
     } else {
       $geoName = "loc" . $geoCnt;
     }
     $geoCnt++;

     my ($lat, $lon) = split(/,/, $location);
     unless (defined $lat && defined $lon && $lat =~ /^-?\d+(?:\.\d+)?$/ && $lon =~ /^-?\d+(?:\.\d+)?$/) {
       CDCOpenData_Log $name, 4, "location '$geoName' has no valid coordinates and is skipped";
       next;
     }

     push @locs, { base => $geoName, lat => $lat, lon => $lon, key => sprintf("%.4f,%.4f", $lat, $lon) };
   }

   return @locs;

} # end CDCOpenData_radolan_locations

# cache of the values read from the files: $c->{product}{file time}{key} = mm
############################################
sub CDCOpenData_rcache_file {

   my ($hash) = @_;
   my $name = $hash->{NAME};
   return AttrVal($name, "tmpRadolanData", $hash->{helper}{baseTMPDIR}) . "/radolan_values.cache";

}

sub CDCOpenData_rcache_load {

   my ($hash) = @_;
   my %c;

   if ( open(my $in, '<', CDCOpenData_rcache_file($hash)) ) {
     while (my $line = <$in>) {
       chomp $line;
       next if $line =~ /^#/;
       my ($prod, $stamp, $key, $val) = split(/\t/, $line);
       next unless defined $val && $stamp =~ /^\d+$/ && $val =~ /^-?[\d.]+$/;
       $c{$prod}{$stamp}{$key} = $val;
     }
     close($in);
   }

   return \%c;

}

sub CDCOpenData_rcache_store {

   my ($hash, $c) = @_;
   my $name = $hash->{NAME};

   my $file    = CDCOpenData_rcache_file($hash);
   my $days    = AttrVal($name, "numberOfDays", 5);
   my %horizon = ( sf => time() - ($days + 3) * 86400, rw => time() - 3 * 86400, yw => time() - 3 * 86400 );

   if ( open(my $out, '>', "$file.$$") ) {
     print $out "# CDCOpenData RADOLAN values: product, file time (UTC), location, mm\n";
     foreach my $prod (sort keys %$c) {
       foreach my $stamp (sort { $a <=> $b } keys %{ $c->{$prod} }) {
         next if $stamp < ($horizon{$prod} // 0);
         foreach my $key (sort keys %{ $c->{$prod}{$stamp} }) {
           print $out join("\t", $prod, $stamp, $key, $c->{$prod}{$stamp}{$key}), "\n";
         }
       }
     }
     close($out);
     rename("$file.$$", $file) or unlink "$file.$$";
   } else {
     CDCOpenData_Log $name, 3, "cannot write cache file $file: $!";
   }

}

# make sure that the values of all locations for one file are in the cache; download only if needed.
# Returns an error text or "" (existing values in the cache are kept in case of an error)
############################################
sub CDCOpenData_radolan_ensure {

   my ($hash, $cache, $product, $stamp, $entry, $locs) = @_;
   my $name = $hash->{NAME};

   my @todo = grep { !defined $cache->{$product}{$stamp}{ $_->{key} } } @$locs;
   return "" unless @todo;

   my ($err, $content) = CDCOpenData_radolan_fetch($hash, $entry);
   if ($err) {
     CDCOpenData_Log $name, 3, "$product file $entry->[1]: $err";
     return $err;
   }
   CDCOpenData_Log $name, 4, "$product: loaded $entry->[0]$entry->[1] (" . length($content) . " bytes)";
   CDCOpenData_Log $name, 5, "$product: reading values out of HDF5 file $entry->[1]" . (ref $entry->[2] ? " (from archive " . substr($entry->[0], rindex($entry->[0], "/") + 1, -1) . ")" : "");

   my ($err2, $val) = CDCOpenData_radolan_values($hash, $product, $content, \@todo);
   if ($err2) {
     CDCOpenData_Log $name, 3, "$product file $entry->[1]: $err2";
     return $err2;
   }

   $cache->{$product}{$stamp}{$_} = $val->{$_} foreach keys %$val;
   CDCOpenData_rcache_store($hash, $cache);        # store at once, a timeout must not lose the work done so far

   return "";

} # end CDCOpenData_radolan_ensure

# get rain data since midnight for a location
#
# Since midnight: the radolan hourly sums (RW, calibrated, files hh:50 UTC) added up since 23:50 local time.
# These data end at the last full hour (hh:50) - reading <location>_since_midnight.
# rainLastHour: the gap up to now is closed with the radolan 5-minute sums (YW, not calibrated) -
# reading <location>_since_midnight_now - and the rain of the last 60 minutes is reported -
# reading <location>_rain_last_1h, <location>_rain_last_1h_minutes = covered minutes (60 = complete)
#######################################################################
sub CDCOpenData_Readout_Run_Rain_Since_Midnight ($@) {

   my ($name, $time, $latlong, $fromGet, $doMidnight, $doLastHour) = @_;
   my $hash = $defs{$name};

   $fromGet = $fromGet ||= 0;
   $doMidnight = 1 unless defined $doMidnight;
   $doLastHour = 1 unless defined $doLastHour;

   my @roReadings;
   my $returnStr = "";

   my $fail = sub {
     my $msg = shift;
     return "ERROR: " . $msg if $fromGet;
     return "Error|" . $msg . (@roReadings ? "|" . join('|', @roReadings) : "");
   };

   my $add = sub {
     my ($rName, $value, $stamp) = @_;
     $rName .= ":" . strftime("%Y-%m-%d_%H:%M:%S", localtime($stamp));
     CDCOpenData_Readout_Add_Reading $hash, \@roReadings, $rName, $value;
     $returnStr .= $rName . ": " . $value . "|";
   };

   CDCOpenData_Log $name, 5, "################ get_rain_since_midnight called ################";

   my $now      = time();
   my @lt       = localtime($now);
   my $midnight = timelocal(0, 0, 0, $lt[3], $lt[4], $lt[5] + 1900);
   my $boundary = $midnight - 600;                  # 23:50 local time: end of the last daily sum

   CDCOpenData_Log $name, 4, "boundary (23:50) is " . strftime("%Y-%m-%d %H:%M:%S", localtime($boundary));

   my @locs = CDCOpenData_radolan_locations($hash, $latlong);
   return $fail->("no valid location") unless @locs;

   my $cache = CDCOpenData_rcache_load($hash);

   # ---- hourly sums (RW) ----
   my $rwFiles = CDCOpenData_radolan_list($hash, 'rw');
   my @rwStamps = sort { $a <=> $b } grep { $_ > $boundary && $_ <= $now && $_ % 3600 == 3000 } keys %$rwFiles;

   my $rwError = "";
   foreach my $stamp (@rwStamps) {
     my $e = CDCOpenData_radolan_ensure($hash, $cache, 'rw', $stamp, $rwFiles->{$stamp}, \@locs);
     $rwError = $e if $e;
   }

   if (!@rwStamps && !%$rwFiles) {
     return $fail->($CDCOpenData_listErr ? "reading the hourly radolan directory failed ($CDCOpenData_listErr)"
                                         : "no hourly radolan hdf5 files found on $hash->{DWDHOST}");
   }

   # the last hh:50 file that is really complete in the cache for all locations
   my @rwOk = grep { my $s = $_; !grep { !defined $cache->{rw}{$s}{ $_->{key} } } @locs } @rwStamps;
   my $rwEnd = @rwOk ? $rwOk[-1] : $boundary;

   my %rwSum;
   foreach my $loc (@locs) {
     my ($sum, $valid) = (0, 0);
     foreach my $s (@rwOk) {
       my $v = $cache->{rw}{$s}{ $loc->{key} };
       if ($v >= 0) { $sum += $v; $valid++ }
     }
     $rwSum{ $loc->{key} } = (@rwOk && !$valid) ? -1 : 0 + sprintf("%.3f", $sum);
   }

   if ($doMidnight) {
     foreach my $loc (@locs) {
       $add->($loc->{base} . "_since_midnight", $rwSum{ $loc->{key} }, $rwEnd);
     }
   }

   # ---- 5 minute sums (YW) ----
   if ($doLastHour) {

     my $ywFiles  = CDCOpenData_radolan_list($hash, 'yw');
     my @ywStamps = sort { $a <=> $b } grep { $_ <= $now && $_ % 300 == 0 } keys %$ywFiles;     # the last hour may reach back before midnight

     if (!@ywStamps) {
       CDCOpenData_Log $name, 3, "no 5 minute radolan hdf5 files (yw) found";
     } else {
       my $latest   = $ywStamps[-1];
       my @lastHour = grep { $_ > $latest - 3600 } @ywStamps;          # up to 12 files
       my @gap      = grep { $_ > $rwEnd } @ywStamps;                         # rwEnd >= 23:50
       my %need     = map { $_ => 1 } (@lastHour, ($doMidnight ? @gap : ()));

       CDCOpenData_Log $name, 4, "yw: latest file " . strftime("%H:%M", localtime($latest)) . ", "
                               . scalar(@lastHour) . " files for the last hour, " . scalar(@gap) . " files for the gap since "
                               . strftime("%H:%M", localtime($rwEnd));
       CDCOpenData_Log $name, 3, "yw: latest file is " . int(($now - $latest) / 60) . " minutes old" if $now - $latest > 1200;

       foreach my $stamp (sort { $a <=> $b } keys %need) {
         CDCOpenData_radolan_ensure($hash, $cache, 'yw', $stamp, $ywFiles->{$stamp}, \@locs);
       }

       foreach my $loc (@locs) {
         my $key = $loc->{key};

         # last 60 minutes
         my ($sum, $n, $valid) = (0, 0, 0);
         foreach my $s (@lastHour) {
           my $v = $cache->{yw}{$s}{$key};
           next unless defined $v;
           $n++;
           if ($v >= 0) { $sum += $v; $valid++ }
         }
         $add->($loc->{base} . "_rain_last_1h",         $valid ? 0 + sprintf("%.3f", $sum) : -1, $latest);
         $add->($loc->{base} . "_rain_last_1h_minutes", 5 * $n,                                   $latest);

         # since midnight including the gap behind the last hourly file
         if ($doMidnight) {
           my ($gsum, $gn) = (0, 0);
           foreach my $s (@gap) {
             my $v = $cache->{yw}{$s}{$key};
             next unless defined $v;
             $gn++;
             $gsum += $v if $v >= 0;
           }
           CDCOpenData_Log $name, 4, "yw gap for $loc->{base}: $gn of " . scalar(@gap) . " files" if $gn != @gap;
           my $total = $rwSum{$key} < 0 ? -1 : 0 + sprintf("%.3f", $rwSum{$key} + $gsum);
           $add->($loc->{base} . "_since_midnight_now", $total, $latest);
         }
       }
     }
   }

   # the former binary files are no longer used
   unlink glob(AttrVal($name, "tmpRadolanData", $hash->{helper}{baseTMPDIR}) . "/raa01-*-dwd---bin");

   CDCOpenData_Log $name, 5, "################ End get_rain_since_midnight ################";

   chop($returnStr);
   return $returnStr if $fromGet;

   CDCOpenData_Log $hash, 4, "Captured " . @roReadings . " values";
   CDCOpenData_Log $hash, 5, "Handover to calling process (" . length ($returnStr) . "): " . $returnStr;

   return join('|', @roReadings);

} # end CDCOpenData_Readout_Run_Rain_Since_Midnight

# Rain of one day: the 24 h sum of the radolan SF file with the time 23:50 local time
# (= 22:50 UTC in winter, 21:50 UTC in summer). It is available some minutes after midnight.
# If it is not (yet) available, the file of one hour earlier is used.
# Reading <location>_day_rain[/nn]
#######################################################################
sub CDCOpenData_Readout_Run_getRain($@)
{
   my ($name, $time, $latlong, $fromGet, $cnt) = @_;
   my $hash = $defs{$name};

   $fromGet = $fromGet ||= 0;

   my @roReadings;
   my $returnStr = "";

   my $fail = sub {
     my $msg = shift;
     return "ERROR: " . $msg if $fromGet;
     return "Error|" . $msg;
   };

   CDCOpenData_Log $name, 5, "################ get_Regenmenge called ################";

   # target day (default: yesterday)
   my ($y, $m, $d);
   if (!defined $time) {
     my @t = localtime(timelocal(0, 0, 12, (localtime())[3,4,5]) - 86400);
     ($y, $m, $d) = ($t[5] + 1900, $t[4] + 1, $t[3]);
   } elsif ($time =~ /(\d{4}).(\d\d).(\d\d)/) {
     ($y, $m, $d) = ($1, $2, $3);
   } else {
     return $fail->("invalid date: $time");
   }

   my $T0 = eval { timelocal(0, 50, 23, $d, $m - 1, $y) };
   return $fail->("invalid date: $y-$m-$d") unless defined $T0;

   CDCOpenData_Log $name, 5, "targettime is " . strftime("%Y-%m-%d %H:%M:%S", localtime($T0));

   my @locs = CDCOpenData_radolan_locations($hash, $latlong);
   return $fail->("no valid location") unless @locs;

   my $cache = CDCOpenData_rcache_load($hash);
   my $now   = time();

   # the value of a location: from file T0 or, if that does not exist, from the file one hour earlier.
   my $fallbackOk = ($now - $T0 > 6 * 3600);     # no more hope for the file T0

   my $have = sub {
     my $loc = shift;
     return $T0        if defined $cache->{sf}{$T0}{ $loc->{key} };
     return $T0 - 3600 if $fallbackOk && defined $cache->{sf}{$T0 - 3600}{ $loc->{key} };
     return undef;
   };

   my @need = grep { !defined $have->($_) } @locs;
   my %need_keys = map { $_->{key} => 1 } @need;

   CDCOpenData_Log $name, 5, "day rain $y-$m-$d: all values already in the cache, nothing to read" unless @need;

   if (@need && $T0 < $now) {
     my $files = CDCOpenData_radolan_list($hash, 'sf', [$T0, $T0 - 3600]);
     my $stamp = exists $files->{$T0} ? $T0 : exists $files->{$T0 - 3600} ? $T0 - 3600 : undef;
     my $entry = defined $stamp ? $files->{$stamp} : undef;

     # no longer in the directory of the last 3 days: take the file out of the daily archive
     unless (defined $stamp) {
       CDCOpenData_Log $name, 4, "day rain $y-$m-$d: not in " . $CDCOpenData_radolanDirs{sf}[0] . ", trying the daily archive";
       ($stamp, $entry) = CDCOpenData_sf_archive($hash, [$T0, $T0 - 3600]);
     }

     if (defined $stamp) {
       CDCOpenData_Log $name, 4, "day rain $y-$m-$d: using file of " . strftime("%Y-%m-%d %H:%M", gmtime($stamp)) . " UTC" if $stamp != $T0;
       CDCOpenData_radolan_ensure($hash, $cache, 'sf', $stamp, $entry, \@need);
     } else {
       CDCOpenData_Log $name, 3, "day rain $y-$m-$d: no radolan sf file found";
     }
   }

   foreach my $loc (@locs) {

     my $stamp = $have->($loc);
     $stamp = $T0 - 3600 if !defined $stamp && defined $cache->{sf}{$T0 - 3600}{ $loc->{key} };    # preliminary

     unless (defined $stamp) {
       return $fail->("no daily radolan file for $y-$m-$d") if $fromGet;
       next;
     }

     my $regenmenge = $cache->{sf}{$stamp}{ $loc->{key} };
     CDCOpenData_Log $name, 4, "day rain: $loc->{base} $y-$m-$d: error in rain value" if $regenmenge < 0;
     CDCOpenData_Log $name, 5, "day rain $y-$m-$d $loc->{base}: value from SF file raa01-sf_10000-"
                             . strftime("%y%m%d%H%M", gmtime($stamp)) . "-dwd---bin.hdf5 (" . ($need_keys{ $loc->{key} } ? "read now" : "already in cache, no download") . ")";

     my $geoName = $loc->{base} . "_day_rain";
     $geoName .= "/" . substr("00" . ($cnt - 1), -2) if $cnt;
     $geoName .= ":" . strftime("%Y-%m-%d_%H:%M:%S", localtime($stamp));

     CDCOpenData_Readout_Add_Reading $hash, \@roReadings, $geoName, $regenmenge;
     CDCOpenData_Log $name, 5, "Regenmenge: " . $geoName . " Menge: " . $regenmenge;
     $returnStr .= $geoName . ": " . $regenmenge . "|";
   }

   CDCOpenData_Log $name, 5, "################ End get_Regenmenge ################";

   chop($returnStr);
   return $returnStr if $fromGet;

   CDCOpenData_Log $hash, 4, "Captured " . @roReadings . " values";
   CDCOpenData_Log $hash, 5, "Handover to calling process (" . length ($returnStr) . "): " . $returnStr;

   return join('|', @roReadings );

} # End CDCOpenData_Readout_Run_getRain

#######################################################################
sub CDCOpenData_Readout_Done($)
{
   my ($string) = @_;
   unless (defined $string)
   {
      Log 1, "Fatal Error: no parameter handed over";
      return;
   }

   my ($name,$string2) = split("\\|", $string, 2);
   my $hash = $defs{$name};

   CDCOpenData_Log $hash, 5, "Back at main process.";

   # delete the marker for RUNNING_PID process
   delete($hash->{helper}{READOUT_RUNNING_PID});

   # request done
   $hash->{'CONFIG'}->{'IN_REQUEST'} = 0;

   $string2 = decode_base64($string2);
   CDCOpenData_Readout_Process ($hash, $string2);

} # end CDCOpenData_Readout_Done

#######################################################################
sub CDCOpenData_Readout_Process($$)
{
   my ($hash,$string) = @_;

 # Fatal Error: no hash parameter handed over
   unless (defined $hash) {
      Log 1, "Fatal Error: no hash parameter handed over";
      return;
   }

   my $name = $hash->{NAME};

   my (%values) = split("\\|", $string);

   my @results = split("\\|", $string);

   my $merkNameRR = "";
   my $counter = 0;
   my $offset  = 0;
   my $dayRainCnt = 0;
   my $ownRadarFLog = AttrVal($name, "ownRadarFileLog", 0);
   my $dirdef   = Logdir() . "/";
   my $rLogFile = $dirdef . $hash->{helper}{rainLog} . '.log';

   my $textRadarLog = "";

   # The FileLogs of the radar forecast are emptied only now, when new radar values have arrived.
   # After an error or a timeout the readings and the FileLogs keep the last values.
   if (!defined $values{Error} && $string =~ /_rain_radar:\d{4}-\d\d-\d\d_/) {
     foreach my $fAttr (qw(clearRadarFileLog RainRadarFileLog)) {
       my $cFileLog = AttrVal($name, $fAttr, undef);
       fhem("set $cFileLog clear", 1) if $cFileLog && defined $defs{$cFileLog};
     }
   }
   
   readingsBeginUpdate($hash);

   if ( defined $values{Error} ) {
      readingsBulkUpdate( $hash, "retStat_lastReadout", $values{Error} );
      readingsBulkUpdate( $hash, "state", $values{Error} );
   } else {
     foreach (keys %{ $hash->{READINGS} }) {
       if ( $_ =~ /^.*?_since_midnight.*?|_rain_last_1h/ ) {
         if (exists $hash->{READINGS}{$_}{VAL}) {
           delete $hash->{READINGS}{$_};
           CDCOpenData_Log $hash, 4, "delete old readings: $_";
         }
       }
       if ( $_ =~ /^.*?_rain_radar.*?/ ) {
         if (exists $hash->{READINGS}{$_}{VAL}) {
           delete $hash->{READINGS}{$_};
           CDCOpenData_Log $hash, 4, "delete old readings: $_";
#           unlink $rLogFile if $ownRadarFLog;
         }
       }
     }

   # Statistics

   # Fill all handed over readings
     my $x = 0;

     use List::Util qw(pairs);
     my @pairs = {};
        @pairs = pairs @results;

     foreach my $t (@pairs) {

       my $rName  = $t->[0];
       my $rValue = $t->[1];

       if ($rName =~ /->/) {
       # 4 levels
          my ($rName1, $rName2, $rName3, $rName4) = split /->/, $rName;
       # 4th level (Internal Value)
          if ($rName1 ne "" && defined $rName4) {
             $hash->{$rName1}{$rName2}{$rName3}{$rName4} = $rValue;
          }
       # 3rd level (Internal Value)
          elsif ($rName1 ne "" && defined $rName3) {
             $hash->{$rName1}{$rName2}{$rName3} = $rValue;
          }
       # 1st level (Internal Value)
          elsif ($rName1 eq "") {
             $hash->{$rName2} = $rValue;
          }
       # 2nd levels
          else {
             $hash->{$rName1}{$rName2} = $rValue;
          }
       }

       my $newName = $rName;
       if ($newName =~ /:(\d\d\d\d-\d\d-\d\d_\d\d:\d\d:\d\d)/) {
         my $TS = $1;
         $TS =~ s/_/ /;
         $newName =~ s/:\d\d\d\d-\d\d-\d\d_\d\d:\d\d:\d\d//;

         if ($newName =~ /_since_midnight|_day_rain|_rain_last_1h/) {
           my $vTS = ReadingsTimestamp($name, $newName, "");
           readingsBulkUpdate($hash, $newName, $rValue, undef, $TS) if $vTS ne $TS || ReadingsVal($name, $newName, "") ne $rValue;

         } else {

           if ($merkNameRR ne $newName) {
             $merkNameRR = $newName;
             $counter = 0;
             $offset = 0;
           } else {
             $counter ++;
           }

           $offset = 0 if $offset == 60;
           $newName .= "/" . substr("00" . $counter, -2);
           $newName =~ s/://;
           readingsBulkUpdate($hash, $newName, $rValue, undef, $TS);

           my $text = $newName;
           $text =~ s/\/\d+//;
           $TS =~ s/ /_/;
           
           $textRadarLog .= $TS . " " . $name . " " . $text. ": " . $rValue . "\n";

           $offset += 5;

         }

       }

       # writing all other readings
       if ($rName !~ /->|readoutTime|_rain_radar|_since_midnight|_day_rain|_rain_last_1h/) {
          if ($rValue ne "") {
             readingsBulkUpdate( $hash, $rName, $rValue );
             CDCOpenData_Log $hash, 5, "SET $rName = '$rValue'";
          }
          elsif ( exists $hash->{READINGS}{$rName} ) {
             delete $hash->{READINGS}{$rName};
             CDCOpenData_Log $hash, 5, "Delete reading $rName.";
          }
          else  {
             CDCOpenData_Log $hash, 5, "Ignore reading $rName.";
          }
       }
     }

     CDCOpenData_DebugLog($hash, $hash->{helper}{rainLog} . '.log', undef, $textRadarLog, "no") if $ownRadarFLog && $textRadarLog ne "";

     my $msg = keys( %values ) . " values captured in " . $values{readoutTime} . " s";
     readingsBulkUpdate( $hash, "retStat_lastReadout", $msg );
     readingsBulkUpdate( $hash, "state", $msg);
     CDCOpenData_Log $hash, 5, "BulkUpdate lastReadout: " . $msg;
   }

   readingsEndUpdate( $hash, 1 );

} # end CDCOpenData_Readout_Process

#######################################################################
sub CDCOpenData_Readout_Aborted($)
{
   my ($hash) = @_;
   
   my $msg = "Error: Timeout when reading DWD data.";

   # delete the marker for RUNNING_PID process
   delete($hash->{helper}{READOUT_RUNNING_PID});
   
   # request done
   $hash->{'CONFIG'}->{'IN_REQUEST'} = 0;

   readingsSingleUpdate($hash, "retStat_lastReadout", $msg, 1);
   readingsSingleUpdate($hash, "state", $msg, 1);
   CDCOpenData_Log $hash, 1, $msg;

} # end CDCOpenData_Readout_Aborted

# Auswertung des Format Parameters
#######################################################################
sub CDCOpenData_Readout_Format($$$)
{
   my ($hash, $format, $readout) = @_;

   $readout = "" unless defined $readout;

   return $readout unless defined( $format ) && $format ne "";

   if ($format eq "01" && $readout ne "1") {
      $readout = "0";
   }

   return $readout unless $readout ne "";

   return $readout;

} # end CDCOpenData_Readout_Format

#######################################################################
sub CDCOpenData_Readout_Add_Reading ($$$$@)
{
   my ($hash, $roReadings, $rName, $rValue, $rFormat) = @_;

   $rFormat = "" unless defined $rFormat;
   $rValue = CDCOpenData_Readout_Format ($hash, $rFormat, $rValue);

   push @{$roReadings}, $rName . "|" . $rValue ;

   CDCOpenData_Log $hash, 5, "$rName: $rValue";

} # end CDCOpenData_Readout_Add_Reading

##############################################################################################################################################
sub CDCOpenData_Set_Cmd_Start($)
{
   my ($timerpara) = @_;

   # my ( $name, $func ) = split( /\./, $timerpara );

   my $index = rindex( $timerpara, "." );                            # rechter punkt
   my $func  = substr $timerpara, $index + 1, length($timerpara);    # function extrahieren
   my $name  = substr $timerpara, 0, $index;                         # name extrahieren
   my $hash  = $defs{$name};
   my $cmdFunction;
   my $timeout;
   my $handover;

   return "no command in buffer." unless int @cmdBuffer;

 # kill old process if timeout + 10s is reached
   if ( exists( $hash->{helper}{CMD_RUNNING_PID}) && time()> $cmdBufferTimeout + 10 ) {
      CDCOpenData_Log $hash, 1, "Old command still running. Killing old command: ".$cmdBuffer[0];
      shift @cmdBuffer;
      BlockingKill( $hash->{helper}{CMD_RUNNING_PID} );
      # stop FHEM, giving FritzBox some time to free the memory
      delete $hash->{helper}{CMD_RUNNING_PID};
      return "no command in buffer." unless int @cmdBuffer;
   }

 # (re)start timer if command buffer is still filled
   if (int @cmdBuffer >1) {
      CDCOpenData_Log $hash, 3, "restarting internal Timer: command buffer is still filled";
      RemoveInternalTimer($hash->{helper}{TimerCmd});
      InternalTimer(gettimeofday()+1, "CDCOpenData_Set_Cmd_Start", $hash->{helper}{TimerCmd}, 1);
   }

# do not continue until running command has finished or is aborted

   my @val = split / /, $cmdBuffer[0];
   my $xline       = ( caller(0) )[2];
   my $xsubroutine = ( caller(1) )[3];
   my $sub         = ( split( ':', $xsubroutine ) )[2];
   $sub =~ s/CDCOpenData_//       if ( defined $sub );
   $sub ||= 'no-subroutine-specified';

   CDCOpenData_Log $hash, 5, "Set_CMD_Start -> $sub.$xline -> $val[0]";

   return "Process " . $hash->{helper}{CMD_RUNNING_PID} . " is still running" if exists $hash->{helper}{CMD_RUNNING_PID};

# Preparing SET Call
   if ($val[0] eq "call") {
      shift @val;
      $timeout = 60;
      $timeout = $val[2] if defined $val[2] && $val[2] =~/^\d+$/;
      $timeout += 30;
      $cmdBufferTimeout = time() + $timeout;
      $handover = $name . "|" . join( "|", @val );
      $cmdFunction = "CDCOpenData_Run_Call_Web";
   }
# Preparing GET fritzlog information
   elsif ($val[0] eq "rainradar") {
      $timeout = 40;
      $cmdBufferTimeout = time() + $timeout;
      $handover = $name . "|" . join( "|", @val );
      $cmdFunction = "CDCOpenData_get_RegenRadar_atLocations";
   }
# No valid set operation 
   else {
      my $msg = "Unknown command '".join( " ", @val )."'";
      CDCOpenData_Log $hash, 4, "" . $msg;
      return $msg;
   }

# Starting new command
   CDCOpenData_Log $hash, 4, "Fork process $cmdFunction";
   $hash->{helper}{CMD_RUNNING_PID} = BlockingCall($cmdFunction, $handover,
                                       "CDCOpenData_Set_Cmd_Done", $timeout,
                                       "CDCOpenData_Set_Cmd_Aborted", $hash);
#   $hash->{helper}{READOUT_RUNNING_PID}->{loglevel} = GetVerbose($name);
   return undef;
} # end CDCOpenData_Set_Cmd_Start

#######################################################################
sub CDCOpenData_Set_Cmd_Done($)
{
   my ($string) = @_;

   unless (defined $string)
   {
      Log 1, "FATAL ERROR: no parameter handed over";
      return;
   }

   my ($name, $success, $result) = split("\\|", $string, 3);
   my $hash = $defs{$name};

   CDCOpenData_Log $hash, 4, "Back at main process";

   shift (@cmdBuffer);
   delete($hash->{helper}{CMD_RUNNING_PID});

   if ( $success !~ /1|2|3/ )
   {
      CDCOpenData_Log $hash, 1, "" . $result;
      CDCOpenData_Readout_Process ( $hash, "Error|" . $result );
   }
   elsif ( $success == 1 )
   {
      CDCOpenData_Log $hash, 4, "" . $result;
   }
   elsif  ($success == 2 )
   {
      $result = decode_base64($result);
      CDCOpenData_Readout_Process ( $hash, $result );
   }
   elsif  ($success == 3 )
   {
      my ($resultOut, $cmd, $logJSON) = split("\\|", $result, 3);
      $result = decode_base64($resultOut);
      CDCOpenData_Readout_Process ( $hash, $result );

      CDCOpenData_Log $hash, 5, "fritzLog to Sub: $cmd \n" . $logJSON;

      my $jsonResult = eval { JSON->new->latin1->decode( $logJSON ) };
      if ($@) {
        CDCOpenData_Log $hash, 2, "Decode JSON string: decode_json failed, invalid json. error:$@";
      }

      CDCOpenData_Log $hash, 5, "Decode JSON string: " . ref($jsonResult);

      my $returnStr = eval { myUtilsFritzLogExPost ($hash, $cmd, $jsonResult); };

      if ($@) {
        CDCOpenData_Log $hash, 2, "fritzLogExPost: " . $@;
        readingsSingleUpdate($hash, "retStat_fritzLogExPost", "->ERROR: " . $@, 1);
      } else {
        readingsSingleUpdate($hash, "retStat_fritzLogExPost", $returnStr, 1);
      }
   }

} # end CDCOpenData_Set_Cmd_Done

#######################################################################
sub CDCOpenData_Set_Cmd_Aborted($)
{
  my ($hash) = @_;
  my $lastCmd = shift (@cmdBuffer);
  delete($hash->{helper}{CMD_RUNNING_PID});
  CDCOpenData_Log $hash, 1, "Timeout reached for: $lastCmd";

} # end CDCOpenData_Set_Cmd_Aborted

# create error response for return
############################################
sub CDCOpenData_ERR_Result($$;@) {

   my ($hash, $result, $retData) = @_;
   $retData = 0 unless defined $retData;
   my $name = $hash->{NAME};

   my $tmp;

   if (defined $result->{Error} ) {
     $tmp = "ERROR: " . $result->{Error};
   }
   elsif (ref ($result->{result}) eq "ARRAY" || ref ($result->{data}) eq "HASH" ){
     $tmp = Dumper ($result);
   }
   elsif (defined $result->{result} ) {
     $tmp = $result->{result};
   }
   elsif (defined $result->{pid} ) {
     $tmp = "$result->{pid}";
     if (ref ($result->{data}) eq "ARRAY" || ref ($result->{data}) eq "HASH" ) {
       $tmp .= "\n" . Dumper ($result) if $retData == 1;
     }
     elsif (defined $result->{data} ) {
       $tmp .= "\n" . $result->{data} if $retData == 1;
     }
   }
   elsif (defined $result->{sid} ) {
     $tmp = $result->{sid};
   }
   else {
     $tmp = "Unexpected result: " . Dumper ($result);
   }

   return $tmp;

} # end CDCOpenData_ERR_Result

# 
############################################
sub get_2bytes_from_binfile ($$) {
   my ($infile,$index) = @_;
   open my $in, '<:raw', $infile;             # open $infile in binary mode
   my $buf = '';
   my $success = read $in, $buf, 2000;        # read enough bytes to safely catch the header
   my $a = index($buf,"\x03");                # find index of ETX character 
                                              # (it marks the end of the header)
   seek $in, $a + 1 + 2 * $index, SEEK_SET;   # set file position to index, with ETX character at index-1
   $success = read $in, $buf, 2 ;             # read 2 bytes at that position
   close $in;                                 # close the file
   return $buf

} # end get_2bytes_from_binfile

# 
############################################
sub CDCOpenData_index_for_geo_position ($$$) {

   my ($lat,$long,$projection) = @_;
   $lat  *= pi/180;
   $long *= pi/180;
   my $index;
   my $lambda0 = 10*pi/180; 		#	lon_0: 10 * degToRad,
	
   if ($projection ne "WGS84") {
     # reference: https://www.dwd.de/DE/leistungen/radolan/radolan_info/radolan_radvor_op_komposit_format_pdf.html
     my $phi0 = 60*pi/180;
     my $M =(1 + sin($phi0))/(1 + sin($lat));
     my $k = 6370.04 * $M * cos($lat);
     my $x =  $k * sin($long - $lambda0) + 523.464340008831;#+ 523.4622;
     my $y = -$k * cos($long - $lambda0) + 4658.64211729744;#+ 4658.645;
     # $x: -523.464340008831,  $y: -4658.64211729744
     #print "\$x: $x,  \$y: $y\n";
     $index = 900 * floor($y) + floor($x);

   } else {  # WGS84 calculation
     # corner point coordinates From https://www.dwd.de/DE/leistungen/radarprodukte/formatbeschreibung_rv.pdf?__blob=publicationFile&v=3:
       # NW 55.86208711 1.463301510
       # NO 55.84543856 18.73161645
       # SO 45.68460578 16.58086935
       # SW 45.69642538 3.566994635		
     # data and code are from https://gitlab.cs.fau.de/since/radolan/-/blob/31ed7598ae1d/projection_wgs84.go
       # lon_0: 10 * degToRad,
       # ecc:   0.08181919084262032,
       # k_0:   11862667.042661695,
       # x_0:   543196.83521776402,
       # y_0:   3622588.861931001,	
       # scale: 1000, // unit per km		

     my $ecc   = 0.08181919084262032;
     my $k0    = 11862667.042661695;
     my $x0    = 543196.83521776402;
     my $y0    = 3622588.861931001;
     my $scale = 1000;
		
     my $sinlat = sin($lat); 
     my $s = $k0 * tan(pi/4 - $lat/2) / ((1 - $ecc * $sinlat)/(1 + $ecc * $sinlat))**(0.5*$ecc);
		
     my $x =  ($x0 + ($s * sin($long - $lambda0))) / $scale;
     my $y =  ($y0 - ($s * cos($long - $lambda0))) / $scale;

     $index  = 1100 * floor($y + 1199.5) +  floor($x + 0.5);
   }

   return $index

} # end CDCOpenData_index_for_geo_position

# row and column of a geo position in the 1200 x 1100 grid of the DWD RV composite (ODIM-HDF5 format).
# Same projection as CDCOpenData_index_for_geo_position(..., "WGS84"), but row 0 is the northern edge
# of the grid (the former binary format started at the southern edge).
# Returns an empty list if the position is outside of the grid.
############################################
sub CDCOpenData_rowcol_for_geo_position {

   my ($lat,$long) = @_;
   my $pi = 4 * atan2(1,1);
   $lat  *= $pi/180;
   $long *= $pi/180;
   my $lambda0 = 10*$pi/180;

   my $ecc   = 0.08181919084262032;
   my $k0    = 11862667.042661695;
   my $x0    = 543196.83521776402;
   my $y0    = 3622588.861931001;
   my $scale = 1000;

   my $sinlat = sin($lat);
   my $t = $pi/4 - $lat/2;
   my $s = $k0 * (sin($t)/cos($t)) / ((1 - $ecc * $sinlat)/(1 + $ecc * $sinlat))**(0.5*$ecc);

   my $x =  ($x0 + ($s * sin($long - $lambda0))) / $scale;
   my $y =  ($y0 - ($s * cos($long - $lambda0))) / $scale;

   my $col = floor($x + 0.5);
   my $row = floor(0.5 - $y);

   return () if ($row < 0 || $row > 1199 || $col < 0 || $col > 1099);
   return ($row, $col);

} # end CDCOpenData_rowcol_for_geo_position

# find the command line tool h5dump (package hdf5-tools)
############################################
sub CDCOpenData_find_h5dump {

   foreach my $dir ( split(/:/, ($ENV{PATH} // "")), "/usr/bin", "/usr/local/bin", "/opt/bin" ) {
     return "$dir/h5dump" if ($dir ne "" && -x "$dir/h5dump");
   }
   return undef;

} # end CDCOpenData_find_h5dump

# read a single value (dataset element or attribute) with h5dump, returns undef on failure
############################################
sub CDCOpenData_h5_value {

   my ($hash, $h5dump, @args) = @_;
   my $name = $hash->{'NAME'};

   my $val;

   open(my $ph, '-|', $h5dump, @args) or return undef;
   while (my $line = <$ph>) {
     if ($line =~ /^\s*\((?:\d+,?)+\):\s*(\S+)\s*$/) {

       $val = $1;
       if ($val eq '4.29497e+09' || $val eq '4.29497e+009') {
         $val = 4294967295;
       } else {
         $val = $1;
       }
       last;
     }
   }

   close($ph);
   return $val;

} # end CDCOpenData_h5_value

# 
############################################
sub CDCOpenData_StartTimer {
   my ($hash) = @_;
   my $name = $hash->{'NAME'};

   return if (!$init_done);

   my $cron = ${$hash->{'CONFIG'}->{'CRON'}};
   my @t = localtime(Time::HiRes::time());
 
   $t[4] += 1;
   $t[5] += 1900;
	
   my ($r, $err) = $hash->{'CRON'}->next(sprintf('%04d%02d%02d%02d%02d%02d', $t[5], $t[4], $t[3], $t[2], $t[1], $t[0]));

   if ($err) {

     $hash->{'NEXT'} = sprintf('NEVER (%s)', $err);
     CDCOpenData_Log $hash, 2, 'cron returned error: '. $err;

   } else {

     my @u = ($r =~ m/([0-9]{4})([0-9]{2})([0-9]{2})([0-9]{2})([0-9]{2})([0-9]{2})/);
     my $ts = timelocal($u[5], $u[4], $u[3], $u[2], $u[1] -1, $u[0] -1900);
     $hash->{'NEXT'} = sprintf('%04d-%02d-%02d %02d:%02d:%02d', @u);
     CDCOpenData_Log $hash, 4, "next request: " . $hash->{'NEXT'};
#     InternalTimer($ts, \&CDCOpenData_DoTimer, $hash);
     InternalTimer($ts, "CDCOpenData_Readout_Start", $hash->{helper}{TimerReadout}, 1);

   }

   return;

} # end CDCOpenData_StartTimer

# 
############################################
sub CDCOpenData_StopTimer {
   my ($hash) = @_;

   $hash->{'NEXT'} = 'NEVER' if ref($hash) eq 'HASH';
   CDCOpenData_Log $hash, 4, "remove CRON Timer: " . $hash->{'NEXT'};

#   RemoveInternalTimer($hash, \&CDCOpenData_DoTimer);
   RemoveInternalTimer($hash->{helper}{TimerReadout});

   return;

} # end CDCOpenData_StopTimer

# 
############################################
sub CDCOpenData_DoTimer {
   my ($hash) = @_;
   CDCOpenData_Log $hash, 4, 'INFO: start request';

   CDCOpenData_StartTimer($hash);
   # request in flight ? cancel
   return if ($hash->{'CONFIG'}->{'IN_REQUEST'});

   CDCOpenData_Readout_Start($hash->{helper}{TimerReadout});

   return;

} # end CDCOpenData_DoTimer

############################################
# Unterverzeichnisse erstellen
# Parameter
# Directory ... z.B. ../test/test1/test2
# Rechte im oktalen Format
# http://www.hidemail.de/blog/mkdir-perl.shtml
############################################
sub CDCOpenData_mk_subdirs{
   my $dir    = shift;
   my $rights = shift;
   my @dirs   = split(/\//,$dir);
   my $akdir='';

   $dir=~ s/^\s+//;                     # wenn führende Leerzeichen, dann entfernen
   $dir=~ s/\s+$//;                     # wenn abschließende Leerzeichen, dann entfernen
   $dir=~ s/^\///;                      # wenn führendes /, dann entfernen
   $dir=~ s/\/$//;                      # wenn abschließendes /, dann entfernen

   foreach (@dirs){
     $akdir.=$_;                        # Aktuelle Laufvariable, hier steht das aktuell zu erstellende Verzeichnis
     if (!-e $akdir){                   # wenn Ordner noch nicht vorhanden
       my $res = mkdir($akdir,$rights);   # Verzeichnis erstellen
       return 0 if ($res != 1);         # zurück mit 0 bei Fehler
     }
     $akdir.='/';
   }

   return 1;                            # OK, alles ging gut!!!

} # end CDCOpenData_mk_subdirs

###########################################
# This is for htmlCode {CDCOpenData_radar2html('CDC','loc0_rain_radar')} Niederschlagsvorhersage (CDCOpenData)
# to create a HTML bar table with raincolors for the radarvalues.
# The colours follow the scale of the DWD WarnWetter app (rain intensity in mm/h). The readings are
# converted to mm/h with the attribute rainRadarFactor (reading = mm per 5 min * rainRadarFactor).
sub CDCOpenData_radar2html {

  my $name           = shift // 'CDC';
  my $reading        = shift // 'loc0_rain_radar';
  my $headline       = shift // 1;

  # factor from the reading values to mm/h
  my $factor = AttrVal($name, 'rainRadarFactor', 1);
  $factor = 1 unless $factor =~ /^\d+(?:\.\d+)?$/ && $factor > 0;
  my $toMMH = 12 / $factor;
  
  # colour scale of this device (attribute colorscale, DWD or WOL)
  my $scale = AttrVal($name, 'colorscale', 'DWD');  

  my $as_htmlBarhead = '<tr style="font-size:x-small">';
  my $as_htmlTitel   = '';
  my $as_htmlBar     = '';
  my $count          = 1;
  my $num            = 25;

  for (my $i = 0; $i < $num; $i++) {
    my $i2         = sprintf("%02d", $i);
    my $radarvalue = ReadingsNum($name, $reading . '/' . $i2, -1);
    my $timestamp  = substr(ReadingsTimestamp($name, $reading . '/' . $i2, '2000-01-01 00:00:00'), 11, 5);

    my $mmh   = $radarvalue < 0 ? -1 : $radarvalue * $toMMH;
    my $color = CDCOpenData_rain2color($mmh, $scale);

    my $bg  = $color eq 'nodata' ? 'background-color:#D0D0D0;'
            : $color ne ''       ? 'background-color:' . $color . ';'
            :                      '';
    my $tip = $mmh < 0 ? "$timestamp: keine Daten" : sprintf($mmh < 1 ? "%s: %.2f mm/h" : "%s: %.1f mm/h", $timestamp, $mmh);

    if ($count > 1) {
      if ( ( ($count+2) % 4 ) == 0 || $i == 24) {
        $as_htmlBarhead .= '<td style="padding-left: 0; padding-right: 0">' . $timestamp . '</td>';
      } else {
        $as_htmlBarhead .= '<td style="padding-left: 0; padding-right: 0">&nbsp;&nbsp;&nbsp;&nbsp;</td>';
      }
      $as_htmlBar .= '<td style="padding-left: 0; padding-right: 0;' . $bg . '" title="' . $tip . '">&nbsp;&nbsp;&nbsp;</td>';
    }
    $count++;
  }

  my $location  = '<b>' . AttrVal($name,'alias','MeineLocation') . '</b>';

  $as_htmlTitel = "Niederschlagsvorhersage f&uuml;r $location (<a href=./fhem?detail=$name>$name</a>)<br>" if $headline;
  $as_htmlBar = $as_htmlTitel . "<table>" . $as_htmlBarhead . "</tr><tr style='border:2pt solid black'>" . $as_htmlBar . '</tr></table>';

  return $as_htmlBar;

} # end CDCOpenData_radar2html

############################################
# colour of a rain intensity in mm/h
#   $scale: name of the colour scale (DWD, WOL); unknown or missing: DWD
# returns '#rrggbb', '' (no rain, <= 0.1 mm/h) or 'nodata' (negative value = no valid value)
sub CDCOpenData_rain2color {

  my ($mmh, $scale) = @_;

  return 'nodata' if !defined $mmh || $mmh !~ /^-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?$/ || $mmh < 0;

  my $steps = $CDCOpenData_rainColors{ $scale // 'DWD' } // $CDCOpenData_rainColors{DWD};

  foreach my $c (reverse @$steps) {
    return $c->[1] if $mmh > $c->[0];
  }

  return '';

} # end CDCOpenData_rain2color

###############################################################################

1;

=pod
=item device
=item summary Forecast values for the daily amount of rainfall, provided by the DWD.
=item summary_DE Vom DWD bereitgestellte Vorhersagewerte für die pro Tag fallende Regenmenge.

=begin html

<a name="CDCOpenData"></a>
<h3>CDCOpenData</h3>
<div>
<ul>
   Forecast values for the daily amount of rainfall, provided by the DWD.<br>
   These values are based on rain radar measurements and whose values have been adjusted to the amounts measured by the weather station.<br>
   The spatial resolution is 1 km, which makes the data interesting for those who do not have their own rainfall measurement available.<br>
   <br>
   Since October 2026 DWD delivers the radar forecast as ODIM-HDF5 files. They are read with the<br>
   command line tool 'h5dump' (Debian/Raspbian: sudo apt-get install hdf5-tools)<br>
   The hdf5-tools are strictly required for using the module.<br>
   <br>
   <br>

   <a name="CDCOpenDatadefine"></a>
   <b>Define</b>
   <ul>
      <br>
      <code>define &lt;name&gt; CDCOpenData [&lt;name&gt;:]latitude,longitude&gt;</code>
      <br/>
      The parameters latitude,longitude define the location.<br>
      [&lt;name&gt;:] is an optional descriptive name for the location.<br>
      If the parameters are not specified, the location is determined from the global attributes latitude,longitude.<br>
      If these are not defined, the standard location 49.473067 6.3851 for Germany is used.<br>
      <br/><br/>
      Example: <code>define DWDRain CDCOpenData ....</code>
      <br/><br/>
   </ul>

   <a name="CDCOpenDataset"></a>
   <b>Set</b>
   <ul>

      <li><a name="update"></a>
         <dt><code>set &lt;name&gt; update</code></dt>
         <br>
         Starts an update of the data.
      </li><br>

      <li><a name="htmlBarAsStateFormat"></a>
         <dt><code>set &lt;name&gt; htmlBarAsStateFormat &lt;reading&gt;</code></dt>
         <br>
         Defines an HTML bar to display the rain radar in the stateFormat attribute.<br>
         In order to persist the change, it must be saved by clicking on 'Save config'.<br>
         The generation function can also be used to define a weblink device.
         <dt><code>defmod &lt;barName&gt; weblink htmlCode {CDCOpenData_radar2html('&lt;nameCDCDevice&gt;', '&lt;readingName_rain_radar&gt;')}</code></dt>
         <br>
         The colours follow the scale of the DWD WarnWetter app (rain intensity in mm/h, independent of rainRadarFactor):<br>
         &gt; 0.1 cyan, &gt; 0.4 green, &gt; 2 green-yellow, &gt; 5 yellow, &gt; 10 orange, &gt; 30 red, &gt; 75 violet, &gt; 150 blue.
         Grey: no valid value. The tooltip of a field shows time and intensity.		 
      </li><br>

   </ul>

   <a name="CDCOpenDataget"></a>
   <b>Get</b>
   <ul>

      <li><a name="rainbyLatLongDate"></a>
         <dt><code>get &lt;name&gt; rainbyLatLongDate [latitude,longitude] [date]</code></dt>
         <br>
         &lt;latitude,longitude&gt; Value-Latitude,Value-Longitude
         &lt;date&gt; Date formatted as yyyy-mm-dd
      </li><br>

      <li><a name="rainSinceMidnight"></a>
         <dt><code>get &lt;name&gt; rainSinceMidnight [latitude,longitude]</code></dt>
         <br>
         &lt;latitude,longitude&gt; Value-Latitude,Value-Longitude
      </li><br>

      <li><a name="rainRadar"></a>
         <dt><code>get &lt;name&gt; rainRadar [latitude,longitude]</code></dt>
         <br>
         &lt;latitude,longitude&gt; Value-Latitude,Value-Longitude
      </li><br>

   </ul>

   <a name="CDCOpenDataattr"></a>
   <b>Attributes</b>
   <ul>
      <br>
      <li><a name="INTERVAL"></a>
         <dt><code>INTERVAL &lt;seconds&gt;</code></dt>
         <br>
         Polling-Interval. Default is 300 (seconds). Smallest possible value is 60.
         If the attribut cronTime is set, INTERVAL will be deactivated.
      </li><br>

      <li><a name="verbose"></a>
        <dt><code>attr &lt;name&gt; verbose &lt;0 .. 5&gt;</code></dt>
        If verbose is set to the value 5, all log data will be saved in its own log file.<br>
        Log file name:deviceName_debugLog.dlog<br>
        In the INTERNAL Reading DEBUGLOG there is a link &lt;DEBUG log can be viewed here&gt; for direct viewing of the log.<br>
        Furthermore, a FileLog device:deviceName_debugLog is created in the same room and the same group as the CDCOpenData device.<br>
        If verbose is set to less than 5, the FileLog device is deleted and the log file is retained.
        If verbose is deleted, the FileLog device and the log file are deleted.
      </li><br>

      <li><a name="FhemLog3Std"></a>
        <dt><code>attr &lt;name&gt; FhemLog3Std &lt0 | 1&gt;</code></dt>
        If set, the log information will be written in standard Fhem format.<br>
        If the output to a separate log file was activated by a verbose 5, this will be ended.<br>
        The separate log file and the associated FileLog device are deleted.<br>
        If the attribute is set to 0 or deleted and the device verbose is set to 5, all log data will be written to a separate log file.<br>
        Log file name: deviceName_debugLog.dlog<br>
        In the INTERNAL Reading DEBUGLOG there is a link &lt;DEBUG log can be viewed here&gt; for direct viewing of the log.<br>
      </li><br>

      <li><a name="clearRadarFileLog"></a>
        <dt><code>attr &lt;name&gt; clearRadarFileLog &ltname of FileLog device&gt;</code></dt>
        If set, the FileLog of the FileLog Device will be emptied when the Regen Radar is updated.<br>
        Only makes sense for FileLogs that use the Regen Radar data for a graphic.<br>
      </li><br>

      <li><a name="RainRadarFileLog"></a>
        <dt><code>attr &lt;name&gt; RainRadarFileLog &ltname of FileLog device&gt;</code></dt>
        If set, a FileLog device will be created.<br>
        The FileLog of the FileLog Device will be emptied when the Regen Radar is updated.<br>
        Only makes sense for FileLogs that use the Regen Radar data for a graphic.<br>
      </li><br>

      <li><a name="ownRadarFileLog"></a>
        <dt><code>attr &lt;name&gt; ownRadarFileLog &lt0 | 1&gt;</code></dt>
        If set, a log file: deviceName_rainLog.log will be generated directly via the module.<br>
        The log file always only contains the current values.<br>
        Additionally, a FileLog device with the name deviceName_rainLog is created in the same room and the same group.<br>
      </li><br>

      <li><a name="cronTime"></a>
        <dt><code>attr &lt;name&gt; cronTime &lt;* * * * *&gt;</code></dt>
        CRON Expression. If set, then execution is controlled via the CRON expression.<br>
        Default is one hour. 			
      </li><br>

      <li><a name="enableDWDdata"></a>
         <dt><code>attr &lt;name&gt; enableDWDdata &lt;rainByDay, rainSinceMidnight, rainLastHour, rainRadarbyLocation&gt;</code></dt>
         <br>
         Select which data will be collected periodically. In the standard setting, no data is fetched from the DWD.<br>
         <ul>
           <li><b>rainByDay</b>: rain amount of the last <a href="#numberOfDays">numberOfDays</a> days (RADOLAN daily sums, calibrated),
               readings &lt;location&gt;_day_rain/nn (nn=00: yesterday). Each daily file is read only once, the older days are kept.</li>
           <li><b>rainSinceMidnight</b>: rain amount since midnight from the RADOLAN hourly sums (calibrated),
               reading &lt;location&gt;_since_midnight. The value ends at the last full hour (hh:50 UTC); its time stamp shows the end.</li>
           <li><b>rainLastHour</b>: uses the RADOLAN 5 minute sums (not calibrated). Reading &lt;location&gt;_rain_last_1h is the rain of the last 60 minutes,
               &lt;location&gt;_rain_last_1h_minutes the covered time (60 = complete). Together with rainSinceMidnight the reading
               &lt;location&gt;_since_midnight_now is created: hourly sums plus the 5 minute sums since the last full hour.</li>
           <li><b>rainRadarbyLocation</b>: radar forecast (see get rainRadar).</li>
         </ul>
         All these data are read from HDF5 files via http, the tool 'h5dump' is needed. The values of the files that have been read are
         kept in the file radolan_values.cache in the temp directory (see attribute tmpRadolanData).
      </li><br>

      <li><a name="rainRadarFactor"></a>
         <dt><code>attr &lt;name&gt; rainRadarFactor &lt;number&gt;</code></dt>
         <br>
         Factor for the readings &lt;location&gt;_rain_radar. The radar forecast files contain the rain of 5 minutes (mm per 5 min).<br>
         Default is 1 (mm per 5 min). 12 converts to the rain intensity in mm/h, the unit of the colour scale of the DWD WarnWetter app.<br>
         The change takes effect with the next update.
      </li><br>
	  
      <li><a name="colorscale"></a>
         <dt><code>attr &lt;name&gt; colorscale &lt;DWD | WOL&gt;</code></dt>
         <br>
         Colour scale of the HTML bar of the rain radar (see set htmlBarAsStateFormat).<br>
         DWD (default): colours of the DWD WarnWetter app, WOL: colours of wetteronline.de.<br>
         The colours refer to the rain intensity in mm/h, independent of rainRadarFactor.
      </li><br>

      <li><a name="locations"></a>
         <dt><code>attr &lt;name&gt; locations &lt;[name:]latitude,longitude&gt; [[name:]&lt;latitude,longitude&gt;] ...</code></dt>
         <br>
         Space-separated list of locations to be queried in addition to the default location.<br>
         &lt;name[:]&gt; is an optional descriptive name for the location.<br>
      </li><br>

      <li><a name="nonblockingTimeOut"></a>
         <dt><code>attr &lt;name&gt; nonblockingTimeOut &lt;50|75|100|125&gt;</code></dt>
         <br>
         Timeout for fetching data. Default is 55 (seconds).
      </li><br>

      <li><a name="numberOfDays"></a>
         <dt><code>attr &lt;name&gt; numberOfDays &lt;0..9&gt;</code></dt>
         <br>
         Number of days for which data *_day_rain is held as a reading. The standard is 5 readings.
      </li><br>

      <li><a name="tmpRadolanData"></a>
         <dt><code>attr &lt;name&gt; tmpRadolanData &lt;tempDirectory&gt;</code></dt>
         <br>
         This attribute allows you to set the directory for temporary data. The default directory is: temp_radolan_data_&lt;DeviceName&gt;
      </li><br>

      <li><a name="updateOnStart"></a>
         <dt><code>attr &lt;name&gt; updateOnStart &lt;0 | 1gt;</code></dt>
         <br>
         If set and if choosen CRON Timer, the data will be fetched immediately after the definition or start of Fhem. Otherwise when the timer expires.
      </li><br>

   </ul>
   <br>

   <a name="CDCOpenDatareading"></a>
   <b>Readings</b>
   <br>
   <ul>
      The value -1 indicates an incorrect value on the part of the DWD.<br>
      <li>name | loc<i>0..n</i>_day_rain:timestamp - Rainfall of the location <i>name | n</i></li>
      <li>name | loc<i>0..n</i>_since_midnight:timestamp - Rainfall of the location <i>name | n</i></li>
      <li>name | loc<i>0..n</i>_rain_radar:timestamp - Rainfall of the location <i>name | n</i></li>
   </ul>
   <br>

</ul>
</div>

=end html

=begin html_DE

<a name="CDCOpenData"></a>
<h3>CDCOpenData</h3>
<div>
<ul>
   Vom DWD bereitgestellte Vorhersagewerte für die pro Tag fallende Regenmenge.<br>
   Die Werte beruhen auf Regenradar-Messungen die an die gemessenen Mengen der Wetterstation angeeicht wurden.<br>
   Die räumliche Auflösung beträgt dabei 1 km, was die Daten für diejenigen interessant macht, die keine eigene Regenmengenmessung zur Verfügung haben.<br>
   <br>
   Seit Oktober 2026 stellt der DWD die Radarvorhersage als ODIM-HDF5-Dateien bereit. Das Modul liest sie direkt,<br>
   es werden keine externen Programme benötigt (das Tool „h5dump“ aus dem Paket hdf5-tools wird nur noch als<br>
   Notlösung genutzt, falls es installiert ist und sich das Dateiformat ändern sollte).
   <br>
   <br>

   <a name="CDCOpenDatadefine"></a>
   <b>Define</b>
   <ul>
      <br>
      <code>define &lt;name&gt; CDCOpenData [&lt;name&gt;:]latitude,longitude&gt;</code>
      <br/>
      Die Parameter latitude,longitude definieren die Lokation.<br>
      [&lt;name&gt;:] ist ein optionaler sprechender Name für die Lokation.<br>
      Werden die Parameter nicht angegeben wird die Lokation aus den globalen Attribute latitude,longitude ermittelt.<br>
      Sind diese nicht definiert wird die Standardlokation 49.473067,6.3851 für Deutschland herangezogen.
      <br/><br/>
      Beispiel: <code>define DWDRegen CDCOpenData ...</code>
      <br/><br/>
   </ul>

   <a name="CDCOpenDataset"></a>
   <b>Set</b>
   <ul>

      <li><a name="update"></a>
         <dt><code>set &lt;name&gt; update</code></dt>
         <br>
         Startet eine Aktualisierung der Daten.
      </li><br>

      <li><a name="htmlBarAsStateFormat"></a>
         <dt><code>set &lt;name&gt; htmlBarAsStateFormat &lt;reading&gt;</code></dt>
         <br>
         Definiert eine HTML Bar zur Anzeige des Regen Radars im Attribut stateFormat.<br>
         Um die Änderung zu persistieren muss sie durch klicken auf 'Save config' gesichert werden.<br>
         Die Funktion zur Generierung kann auch für die Defintion eines weblink Device genutzt werden.
         <dt><code>defmod &lt;barName&gt; weblink htmlCode {CDCOpenData_radar2html('&lt;nameCDCDevice&gt;', '&lt;readingName_rain_radar&gt;')}</code></dt>
         <br>
         Die Farben entsprechen der Skala der DWD WarnWetter App (Regenintensität in mm/h, unabhängig von rainRadarFactor):<br>
         &gt; 0,1 cyan, &gt; 0,4 grün, &gt; 2 grün-gelb, &gt; 5 gelb, &gt; 10 orange, &gt; 30 rot, &gt; 75 violett, &gt; 150 blau.
         Grau: kein gültiger Wert. Der Tooltip eines Feldes zeigt Uhrzeit und Intensität.		 
      </li><br>

   </ul>

   <a name="CDCOpenDataget"></a>
   <b>Get</b>
   <ul>

      <li><a name="rainbyLatLongDate"></a>
         <dt><code>get &lt;name&gt; rainbyLatLongDate [latitude,longitude] [date]</code></dt>
         <br>
         &lt;latitude,longitude&gt; Wert-Latitude,Wert-Longitude
         &lt;date&gt; Datum in der Formatierung yyyy-mm-dd
      </li><br>

      <li><a name="rainSinceMidnight"></a>
         <dt><code>get &lt;name&gt; rainSinceMidnight [latitude,longitude]</code></dt>
         <br>
         &lt;latitude,longitude&gt; Wert-Latitude,Wert-Longitude
      </li><br>

      <li><a name="rainRadar"></a>
         <dt><code>get &lt;name&gt; rainRadar [latitude,longitude]</code></dt>
         <br>
         &lt;latitude,longitude&gt; Wert-Latitude,Wert-Longitude
      </li><br>

   </ul>

   <a name="CDCOpenDataattr"></a>
   <b>Attributes</b>
   <ul>
      <br>
      <li><a name="INTERVAL"></a>
         <dt><code>INTERVAL &lt;seconds&gt;</code></dt>
         <br>
         Abfrage-Interval. Standard ist 300 (Sekunden). Der kleinste m&ouml;gliche Wert ist 60.<br>
         Wird das Attribut cronTime gesetzt, dann ist INTERVAL deaktiviert.
      </li><br>

      <li><a name="verbose"></a>
        <dt><code>attr &lt;name&gt; verbose &lt;0 .. 5&gt;</code></dt>
        Wird verbose auf den Wert 5 gesetzt, so werden alle Log-Daten in eine eigene Log-Datei geschrieben.<br>
        Name der Log-Datei:deviceName_debugLog.dlog<br>
        Im INTERNAL Reading DEBUGLOG wird ein Link &lt;DEBUG Log kann hier eingesehen werden&gt; zur direkten Ansicht des Logs angezeigt.<br>
        Weiterhin wird ein FileLog Device:deviceName_debugLog im selben Raum und der selben Gruppe wie das CDCOpenData Device erzeugt.<br>
        Wird verbose auf kleiner 5 gesetzt, so wird das FileLog Device gelöscht, die Log-Datei bleibt erhalten.
        Wird verbose gelöscht, so werden das FileLog Device und die Log-Datei gelöscht.
      </li><br>

      <li><a name="FhemLog3Std"></a>
        <dt><code>attr &lt;name&gt; FhemLog3Std &lt0 | 1&gt;</code></dt>
        Wenn gesetzt, werden die Log Informationen im Standard Fhem Format geschrieben.<br>
        Sofern durch ein verbose 5 die Ausgabe in eine seperate Log-Datei aktiviert wurde, wird diese beendet.<br>
        Die seperate Log-Datei und das zugehörige FileLog Device werden gelöscht.<br>
        Wird das Attribut auf 0 gesetzt oder gelöscht und ist das Device verbose auf 5 gesetzt, so werden alle Log-Daten in eine eigene Log-Datei geschrieben.<br>
        Name der Log-Datei:deviceName_debugLog.dlog<br>
        Im INTERNAL Reading DEBUGLOG wird ein Link &lt;DEBUG Log kann hier eingesehen werden&gt; zur direkten Ansicht des Logs angezeigt.<br>
      </li><br>

      <li><a name="clearRadarFileLog"></a>
        <dt><code>attr &lt;name&gt; clearRadarFileLog &ltname of FileLog device&gt;</code></dt>
        Wenn gesetzt wird das FileLog des FileLog Device bei einem Update Regen Radar geleert.<br>
        Macht nur Sinn für FileLogs, die die Daten des Regen Radars für eine Grafik verwenden.<br>
      </li><br>

      <li><a name="RainRadarFileLog"></a>
        <dt><code>attr &lt;name&gt; RainRadarFileLog &ltname of FileLog device&gt;</code></dt>
        Wenn gesetzt, wird ein FileLog Device angelegt.<br>
        Das FileLog des FileLog Device wird bei jedem Update Regen Radar geleert.<br>
        Macht nur Sinn für FileLogs, die die Daten des Regen Radars für eine Grafik verwenden.<br>
      </li><br>

      <li><a name="ownRadarFileLog"></a>
        <dt><code>attr &lt;name&gt; ownRadarFileLog &lt0 | 1&gt;</code></dt>
        Wenn gesetzt, wird eine Log Datei: deviceName_rainLog.log direkt über das Modul erzeugt.<br>
        Die Log Datei beinhaltet immer nur die aktuellen Werte.<br>
        Zusätzlich wird ein FileLog Device mit dem Namen deviceName_rainLog im selben Raum und der selben Gruppe erzeugt.<br>
      </li><br>

      <li><a name="cronTime"></a>
        <dt><code>attr &lt;name&gt; cronTime &lt;* * * * *&gt;</code></dt>
        CRON Regel. Wenn gesetzt, dann wird die Ausführung über diese Regel gesteuert.<br>
        Standard ist jede Stunde. 			
      </li><br>

      <li><a name="enableDWDdata"></a>
         <dt><code>attr &lt;name&gt; enableDWDdata &lt;rainByDay, rainSinceMidnight, rainLastHour, rainRadarbyLocation&gt;</code></dt>
         <br>
         Anwählen, welche Daten periodisch abgeholt werden. In der Standardeinstellung werden keine Daten vom DWD abgeholt.<br>
         <ul>
           <li><b>rainByDay</b>: Regenmenge der letzten <a href="#numberOfDays">numberOfDays</a> Tage (RADOLAN-Tagessummen, angeeicht),
               Readings &lt;Lokation&gt;_day_rain/nn (nn=00: gestern). Jede Tagesdatei wird nur einmal gelesen, die älteren Tage bleiben erhalten.</li>
           <li><b>rainSinceMidnight</b>: Regenmenge seit Mitternacht aus den RADOLAN-Stundensummen (angeeicht),
               Reading &lt;Lokation&gt;_since_midnight. Der Wert reicht bis zur letzten vollen Stunde (hh:50 UTC), der Zeitstempel zeigt das Ende.</li>
           <li><b>rainLastHour</b>: nutzt die RADOLAN-5-Minuten-Summen (nicht angeeicht). Reading &lt;Lokation&gt;_rain_last_1h ist die Regenmenge der
               letzten 60 Minuten, &lt;Lokation&gt;_rain_last_1h_minutes die abgedeckte Zeit (60 = vollständig). Zusammen mit rainSinceMidnight entsteht das Reading
               &lt;Lokation&gt;_since_midnight_now: Stundensummen plus 5-Minuten-Summen seit der letzten vollen Stunde.</li>
           <li><b>rainRadarbyLocation</b>: Radarvorhersage (siehe get rainRadar).</li>
         </ul>
         Alle Daten werden als HDF5-Dateien per http gelesen, das Programm 'h5dump' wird benötigt. Die aus den Dateien gelesenen Werte
         werden in der Datei radolan_values.cache im temporären Verzeichnis (siehe Attribut tmpRadolanData) aufbewahrt.
      </li><br>

      <li><a name="rainRadarFactor"></a>
         <dt><code>attr &lt;name&gt; rainRadarFactor &lt;Zahl&gt;</code></dt>
         <br>
         Faktor für die Readings &lt;Lokation&gt;_rain_radar. Die Dateien der Radarvorhersage enthalten die Regenmenge von 5 Minuten (mm pro 5 min).<br>
         Standard ist 1 (mm pro 5 min). 12 rechnet auf die Regenintensität in mm/h um, die Einheit der Farbskala der DWD WarnWetter App.<br>
         Die Änderung wirkt ab der nächsten Aktualisierung.
      </li><br>
	  
      <li><a name="colorscale"></a>
         <dt><code>attr &lt;name&gt; colorscale &lt;DWD | WOL&gt;</code></dt>
         <br>
         Farbskala des HTML-Balkens der Regenradar-Vorhersage (siehe set htmlBarAsStateFormat).<br>
         DWD (Standard): Farben der DWD WarnWetter App, WOL: Farben von wetteronline.de.<br>
         Die Farben beziehen sich auf die Regenintensität in mm/h, unabhängig von rainRadarFactor.
      </li><br>	 

      <li><a name="locations"></a>
         <dt><code>attr &lt;name&gt; locations &lt;[name:]latitude,longitude&gt; [[name:]&lt;latitude,longitude&gt;] ...</code></dt>
         <br>
         Durch Leerzeichen getrennte Liste von Lokationen, die zusätzlich zur Standard-Lokation abgefragt werden sollen.<br>
         &lt;name[:]&gt; ist ein optionaler sprechender Name für die Lokation.<br>
      </li><br>

      <li><a name="nonblockingTimeOut"></a>
         <dt><code>attr &lt;name&gt; nonblockingTimeOut &lt;50|75|100|125&gt;</code></dt>
         <br>
         Timeout f&uuml;r das regelm&auml;&szlig;ige Holen der Daten. Standard ist 55 (Sekunden).
      </li><br>

      <li><a name="numberOfDays"></a>
         <dt><code>attr &lt;name&gt; numberOfDays &lt;0..9&gt;</code></dt>
         <br>
         Anzahl der Tage, für die Daten *_day_rain als Reading vorgehalten werden. Standard sind 5 Readings.
      </li><br>

      <li><a name="tmpRadolanData"></a>
         <dt><code>attr &lt;name&gt; tmpRadolanData &lt;tempDirectory&gt;</code></dt>
         <br>
         Mit dem Attribut kann das Verzeichnis für die temporären Daten gesetzt werden. Standardverzeichnis ist: temp_radolan_data_&lt;DeviceName&gt;
      </li><br>

      <li><a name="updateOnStart"></a>
         <dt><code>attr &lt;name&gt; updateOnStart &lt;0 | 1&gt;</code></dt>
         <br>
         Wenn gesetzt und der CRON Timer ist aktiv, dann werden die Daten direkt nach der Definition oder Start von Fhem geholt. Ansonsten mit Ablauf des Timers.
      </li><br>

   </ul>
   <br>

   <a name="CDCOpenDatareading"></a>
   <b>Readings</b>
   <br>
   <ul>
      Der Wert -1 kennzeichnet einen fehlerhaften Wert seitens des DWD<br>
      <li>name | loc<i>0..n</i>_day_rain/nn - Regenmenge der Lokation <i>name | n</i></li>
      <li>name | loc<i>0..n</i>_since_midnight - Regenmenge der Lokation <i>name | n</i></li>
      <li>name | loc<i>0..n</i>_rain_radar/nn - Regenmenge der Lokation <i>name | n</i></li>
   </ul>
   <br>

</ul>
</div>
=end html_DE

=cut--
