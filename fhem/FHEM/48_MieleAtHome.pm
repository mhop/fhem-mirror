########################################################################################
#
# MieleAtHome.pm
#
# FHEM module for Miele@home Devices
#
# Stefan Runge (stefanru), maintainer since 2.1.19
# originally written by Christian Hoenig (choenig)
#
# $Id$
#
########################################################################################
#
#  This programm is free software; you can redistribute it and/or modify
#  it under the terms of the GNU General Public License as published by
#  the Free Software Foundation; either version 2 of the License, or
#  (at your option) any later version.
#
#  The GNU General Public License can be found at
#  http://www.gnu.org/copyleft/gpl.html.
#  A copy is found in the textfile GPL.txt and important notices to the license
#  from the author is found in LICENSE.txt distributed with these scripts.
#
#  This script is distributed in the hope that it will be useful,
#  but WITHOUT ANY WARRANTY; without even the implied warranty of
#  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
#  GNU General Public License for more details.
#
########################################################################################
package main;

use strict;
use warnings;
use utf8;
use Encode qw(encode_utf8);
use List::Util qw[min max];
use JSON;

my $version = "2.1.19";

# Changelog since official 2.1.1 (choenig, SVN r27904), by stefanru:
#  2.1.2  fix: encode_base64($value,'') in MAH_setKeyValue (trailing <0a> broke token storage)
#         add: set program / get programs / get failureDetails; fix typos ${timeout}, startTime regex
#  2.1.3  add: get lastUsedPrograms; MAH_decodeTemperature null-safe
#  2.1.4  set program <id|name> [temperature <C>] [duration <h:mm>] -> PUT /programs
#  2.1.5  nicer API-error hints (off/not remote-enabled); device-only cmds rejected on gateway
#  2.1.6  fix: accept ProgramID (state) and programId (catalog) -> empty program name in lastUsedPrograms
#  2.1.7  add: set ambientLight enable|disable + extra state readings (core temps, fillingLevels; defined-guarded)
#  2.1.8  add: set deviceName <text> + set colors <name|#RRGGBB> -> PUT /actions; read actions_colors
#  2.1.9  fix: MAH_calculateETA "uninitialized value" warnings on empty time arrays (status 3 etc)
#  2.1.10 rejected 'set' commands now also recorded in reading "lastError" (visible in FTUI, which swallows the set return)
#  2.1.11 add: get fillingLevels (GET /fillingLevels - separate endpoint; TwinDos cartridge levels for washers not in /state)
#  2.1.12 doc: clarify 'set program' usage - temperature/duration only apply to ovens (washing machine takes only programId, per swagger spec)
#  2.1.13 fix: encode_utf8 on program catalog entry + failureDetails reading (umlauts in API text, e.g. Feinwaesche, with attr lang); use CommandXY instead of fhem("..") inside module (forum feedback)
#  2.1.14 fix: undef-safe MAH_encUtf8 wrapper (older Encode.pm warns on encode_utf8(undef) for fields a device does not report, e.g. light/batteryLevel on washers)
#         fix: API error reply on GET /devices (e.g. {"code":500,"message":"GENERIC_TECHNICAL_ERROR"}) was taken as device list -> autocreate made Miele_code/Miele_message; now reported in lastError
#  2.1.15 fix: failureDetails - Miele answers in plain text when there is nothing to report (e.g. "Keine Fehlerinformationen vorhanden"), was logged as "malformed JSON"; now taken as result
#         hint for GENERIC_BUSINESS_ERROR also mentions appliances that do not provide this data (forum feedback DerTom71)
#  2.1.16 add: filling levels (e.g. TwinDos) are polled automatically (non-blocking) while the appliance is on, at most every
#         attr fillingLevelsInterval seconds (default 900, 0 = off). Miele often answers null (e.g. while off/standby); null never
#         overwrites a known value, the last reported level is kept.
#  2.1.17 refactor: all 'get' requests share one helper (MAH_apiGet: token, request, error handling, JSON, Miele error replies).
#         'get' from FHEMWEB/telnet is now non-blocking (answer via asyncOutput), from perl/notify it stays blocking.
#         fix: get return texts are UTF-8 encoded (umlauts in e.g. lastUsedPrograms were shown broken); listDevices one device per line
#  2.1.18 failureDetails: Miele only has details while the appliance reports a failure; without one (signalFailure 0) it answers
#         400 GENERIC_BUSINESS_ERROR. That is now shown as "no failures reported" instead of an error. doc: get fillingLevels
#  2.1.19 doc: german commandref (html_DE); english doc: set deviceName / set colors added

my $MAH_hasMimeBase64 = 1;

# DONE: <option value="processAction">processAction</option>
use constant PROCESS_ACTIONS => {
		0x01 => "start",              # 1 START
		0x02 => "stop",               # 2 STOP
		0x03 => "pause",              # 3 PAUSE
		0x04 => "startSuperFreezing", # 4 START SUPERFREEZING
		0x05 => "stopSuperFreezing",  # 5 STOP SUPERFREEZING
		0x06 => "startSuperCooling",  # 6 START SUPERCOOLING
		0x07 => "stopSuperCooling",   # 7 STOP SUPERCOOLING
};

# DONE: <option value="light">light</option>
use constant LIGHT_ACTIONS => {
		0x01 => "enable",   # 1 Enable
		0x02 => "disable",  # 2 Disable
};

# DONE: <option value="ventilationStep">ventilationStep</option>
use constant VENTILATION_STEPS => {
		0x01 => "Step1",  # 1 Step1
		0x02 => "Step2",  # 2 Step2
		0x03 => "Step3",  # 3 Step3
		0x04 => "Step4",  # 4 Step4
};

# DONE: <option value="modes">modes</option>
use constant MODE_ACTIONS => {
		0x00 => "normalOperationMode",   # 0 Normal operation mode
		0x01 => "sabbathMode",           # 1 Sabbath mode
};

# DONE: <option value="startTime">startTime</option>
# DONE: <option value="powerOff">powerOff</option>
# DONE: <option value="powerOn">powerOn</option>
# DONE: <option value="targetTemperature">targetTemperature</option>

# DONE: <option value="programId">programId</option>   # stefanru 2.1.4: set program -> PUT /programs
# DONE: <option value="deviceName">deviceName</option>  # stefanru 2.1.8: set deviceName <text> -> PUT /actions
# DONE: <option value="colors">colors</option>          # stefanru 2.1.8: set colors <name|#RRGGBB> -> PUT /actions

use constant COUNTRIES => {
		"Miele-Deutschland"          => "de-DE",
		"Miele-Eesti"                => "et-EE",
		"Miele-Norge"                => "no-NO",
		"Miele-Serbien"              => "sr-RS", # "Miele-Србија"               => "sr-RS",
		"Miele-Belgie"               => "nl-BE", # "Miele-België"               => "nl-BE",
		"Miele-Suomi"                => "fi-FI",
		"Miele-Hong-Kong"            => "zh-HK",
		"Miele-Russland"             => "ru-RU", # "Miele-Россия"               => "ru-RU",
		"Miele-United-Arab-Emirates" => "en-AE",
		"Miele-Portugual"            => "pt-PT",
		"Miele-Bulgarien"            => "bg-BG", # "Miele-България"             => "bg-BG",
		"Miele-Schweiz"              => "de-CH",
		"Miele-India"                => "en-IN",
		"Miele-Semi-Pro"             => "de-SX",
		"Miele-Nihon"                => "ja-JP",
		"Miele-Danmark"              => "da-DK",
		"Miele-Hanguk"               => "ko-KR",
		"Miele-South-Africa"         => "en-ZA",
		"Miele-Lietuva"              => "lt-LT",
		"Miele-Chile"                => "es-CL",
		"Miele-Luxemburg"            => "de-LU",
		"Miele-Croatia"              => "hr-HR",
		"Miele-Latvija"              => "lv-LV",
		"Miele-China"                => "zh-CN", # "Miele-Zhōngguó"             => "zh-CN",
		"Miele-Griechenland"         => "el-GR", # "Miele-Ελλάδα"               => "el-GR",
		"Miele-Italia"               => "it-IT",
		"Miele-Mexico"               => "es-MX", # "Miele-México"               => "es-MX",
		"Miele-France"               => "fr-FR",
		"Miele-Malaysia"             => "en-MY",
		"Miele-New-Zealand"          => "en-NZ",
		"Miele-Ukraine"              => "ru-UA", # "Miele-Україна"              => "ru-UA",
		"Miele-Magyarorszag"         => "hu-HU", # "Miele-Magyarország"         => "hu-HU",
		"Miele-Espana"               => "es-ES", # "Miele-España"               => "es-ES",
		"Miele-Kasachstan"           => "ru-KZ", # "Miele-Казахстан"            => "ru-KZ",
		"Miele-Sverige"              => "sv-SE",
		"Miele-Oesterreich"          => "de-AT", # "Miele-Österreich"           => "de-AT",
		"Miele-Australia"            => "en-AU",
		"Miele-Singapore"            => "en-SG",
		"Miele-Thailand"             => "en-TH",
		"Miele-Kypros"               => "el-CY",
		"Miele-Slovenia"             => "sl-SI",
		"Miele-Weissrussland"        => "ru-BY", # "Miele-Беларуси"             => "ru-BY",
		"Miele-Czechia"              => "cs-CZ",
		"Miele-Slovensko"            => "sk-SK",
		"Miele-UK"                   => "en-GB",
		"Miele-Ireland"              => "en-IE",
		"Miele-Polska"               => "pl-PL",
		"Miele-Romania"              => "ro-RO", # "Miele-România"              => "ro-RO",
		"Miele-Canada"               => "en-CA",
		"Miele-Nederland"            => "nl-NL",
		"Miele-Tuerkiye"             => "tr-TR", # "Miele-Türkiye"              => "tr-TR"
		"Miele-USA"                  => "en-US",
};

#------------------------------------------------------------------------------------------------------
# Initialize
#------------------------------------------------------------------------------------------------------
sub MieleAtHome_Initialize($)
{
	my ($hash) = @_;

	MAH_Log(undef, 5, "called");

	eval "use MIME::Base64";
	$MAH_hasMimeBase64 = 0 if($@);

	$hash->{DefFn}     = "MAH_DefFn";
	$hash->{UndefFn}   = "MAH_UndefFn";
	$hash->{DeleteFn}  = "MAH_DeleteFn";
	$hash->{AttrFn}    = "MAH_AttrFn";
	$hash->{SetFn}     = "MAH_SetFn";
	$hash->{GetFn}     = "MAH_GetFn";
	$hash->{RenameFn}  = "MAH_RenameFn";

	$hash->{AttrList}       = "";
	$hash->{AttrList}      .= "api:poll,event ";
	$hash->{AttrList}      .= "clientId ";
	$hash->{AttrList}      .= "disable:1 ";
	$hash->{AttrList}      .= "login ";
	$hash->{AttrList}      .= "lang:de,en ";
	$hash->{AttrList}      .= "fillingLevelsInterval ";
	$hash->{AttrList}      .= "country:" . join(",", keys %{COUNTRIES()}) . " ";
	$hash->{AttrList}      .= $readingFnAttributes;

	# maintenance
	foreach my $d (sort keys %{$modules{MieleAtHome}{defptr}}) {
		my $hash = $modules{MieleAtHome}{defptr}{$d};

		# update version in devices
		$hash->{VERSION} = $version;

		# rename IODev -> IODevName (0.12.0)
		if (defined($hash->{IODev})) {
			$hash->{IODevName} = $hash->{IODev};
			delete($hash->{IODev});
		}
	}
}

#------------------------------------------------------------------------------------------------------
# Define
#------------------------------------------------------------------------------------------------------
sub MAH_DefFn($$)
{
	my ( $hash, $def ) = @_;

	my @a = split( "[ \t]+", $def );
	splice( @a, 1, 1 );

	# check syntax
	my $pCount = int(@a);
	if ($pCount < 1 || $pCount > 3) {
		return "Wrong syntax: use define <name> MieleAtHome [deviceId] [interval]";
	}

	my $name     = shift(@a);
	my $deviceId = shift(@a);
	my $interval = shift(@a);
	MAH_Log($hash, 5, "called");

	my $ioDevName = "";
	if ($deviceId && $deviceId =~ /([0-9]+)+@(.+)/) {
		$deviceId  = $1;
		$ioDevName = $2;
	}

	if    ($deviceId)  { $hash->{DEVICE_ID} = $deviceId;  }
	else               { delete($hash->{DEVICE_ID});      }
	if    ($ioDevName) { $hash->{IODevName} = $ioDevName; }
	else               { delete($hash->{IODevName});      }
	if    ($interval)  { $hash->{INTERVAL}  = $interval;  }
	elsif ($deviceId)  { $hash->{INTERVAL}  = 120;        } # default: 120
	else               { delete($hash->{INTERVAL});       }
	$hash->{VERSION} = $version;

	$hash->{HAS_MimeBase64} = $MAH_hasMimeBase64;

	MAH_restoreOAuth2Credentials($hash);

	$attr{$name}{room}         = "MieleAtHome" if(!defined($attr{$name}{room}));
	$attr{$name}{devStateIcon} = ".*:noIcon"   if(!defined($attr{$name}{devStateIcon}));

	$modules{MieleAtHome}{defptr}{"mah_".$name} = $hash;

	if (defined($deviceId)) {
		# check if $deviceId exists already
		my $d = $modules{MieleAtHome}{defptr}{"deviceid_".$deviceId};
		if (defined($d) && $d->{NAME} ne $name) {
			$hash->{STATE} = 'Error';
			readingsSingleUpdate($hash, "lastError", "MAH device with DeviceId $deviceId already defined as $d->{NAME}.", 1);
			$hash->{DUPLICATE_INSTANCE} = "1";
			return;
		}

		# remember our deviceId
		$modules{MieleAtHome}{defptr}{"deviceid_".$deviceId} = $hash;

		MAH_Log($hash, 4, "finished define with deviceId: $deviceId");
	}

	CommandDeleteReading(undef, "$name lastError");

	if (MAH_isDisabled($hash)) {
		readingsSingleUpdate( $hash, "state", "disabled", 1 );
		return undef;
	}
	$hash->{STATE} = 'Initialized';

	if (defined($deviceId)) {
		# this will call MAH_refreshAccessToken itself if required
		InternalTimer(gettimeofday()+($init_done ? 0 : 10), "MAH_start", $hash);
	} else {
		InternalTimer(gettimeofday()+($init_done ? 0 : 10), "MAH_refreshAccessToken", $hash);
	}

	# if MAH_getAccessToken returns "", it will request a new token on its own
	# if (MAH_getAccessToken($hash) ne "") {
	# 	InternalTimer(gettimeofday()+0, "MAH_startPoll", $hash);
	# }

	return undef;
}


#------------------------------------------------------------------------------------------------------
# Undefine
#------------------------------------------------------------------------------------------------------
sub MAH_UndefFn($$)
{
	my ($hash, $name) = @_;

	RemoveInternalTimer($hash);
	MAH_closeEventSource($hash);

	delete($modules{MieleAtHome}{defptr}{"mah_".$name});

	my $deviceId = $hash->{DEVICE_ID};
	if (defined($deviceId)) {
		MAH_Log($hash, 4, "undefined with deviceId: $deviceId");
		delete($modules{MieleAtHome}{defptr}{"deviceid_".$deviceId});
	}

	MAH_Log($hash, 4, "undefined");
	return undef;
}

#------------------------------------------------------------------------------------------------------
# Delete
#------------------------------------------------------------------------------------------------------
sub MAH_DeleteFn($$)
{
	my ($hash, $name) = @_;

	MAH_deletePassword($hash);
	MAH_deleteClientSecret($hash);
	MAH_deleteOAuth2Credentials($hash);

	MAH_Log($hash, 4, "deleted");
	return undef;
}

#------------------------------------------------------------------------------------------------------
# AttrFn
#------------------------------------------------------------------------------------------------------
sub MAH_AttrFn(@)
{
	my ($cmd, $name, $attrName, $attrVal) = @_;
	my $hash = $defs{$name};

	######################
	#### disable #########

	if ($attrName eq "disable") {
		if ($cmd eq "set" && $attrVal eq "1") {
			readingsSingleUpdate ( $hash, "state", "disabled", 1 );
			MAH_Log($hash, 3, "disabled");
			InternalTimer(gettimeofday()+0, "MAH_stopPoll", $hash);
			InternalTimer(gettimeofday()+0, "MAH_closeEventSource", $hash);

		}
		elsif ($cmd eq "del") {
			readingsSingleUpdate ( $hash, "state", "active", 1 );
			MAH_Log($hash, 3, "enabled");
			InternalTimer(gettimeofday()+0, "MAH_start", $hash);
		}
	}

	###############
	#### api ######

	if ($attrName eq "api") {
		if ($cmd eq "set") {
			return "Invalid value for attribute $attrName" if ($attrVal ne "poll" && $attrVal ne "event");
		}
		InternalTimer(gettimeofday()+0, "MAH_start", $hash) if ($init_done);
	}

	#################
	#### lang ######

	if ($attrName eq "lang") {
		if ($cmd eq "set") {
			return "Invalid value for attribute $attrName" if ($attrVal ne "de" && $attrVal ne "en");
		}
	}

	#################
	#### login ######

	if ($attrName eq "login") {
		if ($cmd eq "set") {
			return "Invalid value for attribute $attrName" if (!$attrVal);
			#MAH_Log($hash, 1, "setting 'login' calls 'MAH_refreshAccessToken' ($init_done)");
			InternalTimer(gettimeofday()+0, "MAH_refreshAccessToken", $hash) if ($init_done);
		}
	}

	####################
	#### clientId ######

	if ($attrName eq "clientId") {
		if ($cmd eq "set") {
			return "Invalid value for attribute $attrName" if (!$attrVal);
			#MAH_Log($hash, 1, "setting 'clientId' calls 'MAH_refreshAccessToken' ($init_done)");
			InternalTimer(gettimeofday()+0, "MAH_refreshAccessToken", $hash) if ($init_done);
		}
	}

	####################
	#### country ######

	if ($attrName eq "country") {
		if ($cmd eq "set") {
			if (!$attrVal ||
			    (!defined(COUNTRIES->{$attrVal}) &&
			     !grep { $_ eq $attrVal } values %{COUNTRIES()})) {
				return "Invalid value for attribute $attrName" 
			}
			#InternalTimer(gettimeofday()+0, "MAH_refreshAccessToken", $hash) if ($init_done);
		}
	}

	return undef;
}

#------------------------------------------------------------------------------------------------------
# SetFn
#------------------------------------------------------------------------------------------------------
sub MAH_SetFn($$@)
{
	my ($hash, $name, @aa) = @_;
	my ($cmd, @args) = @aa;

	# password and clientSecret are allowed even when 'disabled' (but only if we don't use an IODev)
	my $list = "";
	$list .= "password "     if (!defined($hash->{IODevName}));
	$list .= "clientSecret " if (!defined($hash->{IODevName}));

	if ($cmd eq "?") {
		return "Unknown argument $cmd, choose one of $list" if (MAH_isDisabled($hash));
	}

	if( $cmd eq 'clientSecret' ) {
		return "usage: callback <secret>" if(@args != 1);
		MAH_saveClientSecret($hash, $args[0]);
		InternalTimer(gettimeofday()+0, "MAH_refreshAccessToken", $hash);
		return undef;
	}
	elsif( $cmd eq 'password' ) {
		return "usage: password <password>" if(@args != 1);
		MAH_savePassword($hash, $args[0]);
		InternalTimer(gettimeofday()+0, "MAH_refreshAccessToken", $hash);
		return undef;
	}
	elsif( $cmd eq 'autocreate' ) {
		return "autocreate needs a valid ACCESS_TOKEN, please try again" if (MAH_getAccessToken($hash) eq "");
		return "use $cmd without arguments" if(@args != 0);
		InternalTimer(gettimeofday()+0, "MAH_autocreate", $hash);
		return undef;
	}
	elsif( $cmd eq 'on' || $cmd eq 'off' ) {
		return "use $cmd without arguments" if(@args != 0);
		return MAH_setPower($hash, $cmd)
	}
	elsif( $cmd eq 'start' || $cmd eq 'stop' || $cmd eq 'pause' || 
	       $cmd eq 'startSuperFreezing' || $cmd eq 'stopSuperFreezing' || 
		   $cmd eq 'startSuperCooling'  || $cmd eq 'stopSuperCooling' ) {
		return "use $cmd without arguments" if(@args != 0);
		return MAH_setProcessAction($hash, $cmd)
	}
	elsif( $cmd eq 'startTime') {
		return "usage: startTime <OFFSET_H:MM>" if(@args != 1);
		return MAH_setStartTime($hash, $args[0]);
	}
	elsif( $cmd eq 'update' ) {
		return "use $cmd without arguments" if(@args != 0);
		InternalTimer(gettimeofday()+0, "MAH_updateValues", $hash);
		return undef;
	}
	elsif( $cmd eq 'ventilationStep') {
		return "usage: ventilationStep <step>" if(@args != 1);
		return MAH_setVentilationStep($hash, $args[0]);
	}
	elsif( $cmd eq 'light') {
		return "usage: light enable|disable" if(@args != 1);
		return MAH_setLight($hash, $args[0]);
	}
	elsif( $cmd eq 'ambientLight') {
		return "usage: ambientLight enable|disable" if(@args != 1);
		return MAH_setAmbientLight($hash, $args[0]);
	}
	elsif( $cmd eq 'mode') {
		return "usage: mode <mode>" if(@args != 1);
		return MAH_setMode($hash, $args[0]);
	}
	elsif( $cmd eq 'program') {
		return "usage: program <programId|name> [temperature <celsius>] [duration <[h]h:mm>] (temperature/duration only apply to ovens; a washing machine takes only the programId)" if(@args < 1);
		return MAH_setProgram($hash, @args);
	}
	elsif( $cmd eq 'deviceName') {
		return "usage: deviceName <text>" if(@args < 1);
		return MAH_setDeviceName($hash, join(" ", @args));
	}
	elsif( $cmd eq 'colors') {
		return "usage: colors <name|#RRGGBB>" if(@args != 1);
		return MAH_setColors($hash, $args[0]);
	}
	elsif( $cmd =~ /targetTemperature_zone([0-9]+)/) {
		return "usage: targetTemperature_zone${1} <temp>" if(@args != 1);
		return MAH_setTargetTemperature($hash, $1, $args[0]);
	}
	else
	{
		$list   .= "autocreate:noArg " if (!defined($hash->{IODevName}));
		$list   .= "update:noArg "     if (defined($hash->{DEVICE_ID}) && !defined($hash->{EventSource}));

		$list   .= "on:noArg "   if (defined($hash->{DEVICE_ID}) && ReadingsNum($name, "actions_powerOn",  0) == 1);
		$list   .= "off:noArg "  if (defined($hash->{DEVICE_ID}) && ReadingsNum($name, "actions_powerOff", 0) == 1);
		$list   .= "startTime "  if (defined($hash->{DEVICE_ID}) && ReadingsNum($name, "actions_startTime", 0) == 1);

		# process actions
		my @processActionIds = split(/,/, ReadingsVal($name, "actions_processAction", ""));
		foreach my $processActionId (@processActionIds) {
			if (defined PROCESS_ACTIONS->{$processActionId}) {
				$list .= PROCESS_ACTIONS->{$processActionId} . ":noArg ";
			}
		}

		# light
		my $lightCmds = MAH_getAvailableCommands($hash, "actions_light", LIGHT_ACTIONS());
		$list   .= "light:${lightCmds} " if ($lightCmds ne "");

		# ambient light (same enable/disable action ids as light)
		my $ambientLightCmds = MAH_getAvailableCommands($hash, "actions_ambientLight", LIGHT_ACTIONS());
		$list   .= "ambientLight:${ambientLightCmds} " if ($ambientLightCmds ne "");

		# ventilation steps
		my $ventilationStepCmds = MAH_getAvailableCommands($hash, "actions_ventilationStep", VENTILATION_STEPS());
		$list   .= "ventilationStep:${ventilationStepCmds} " if ($ventilationStepCmds ne "");

		# modes
		my $modeCmds = MAH_getAvailableCommands($hash, "actions_modes", MODE_ACTIONS());
		$list   .= "mode:${modeCmds} " if ($modeCmds ne "");

		# program (from cached catalog filled by 'get programs'; names with spaces
		# are replaced by '_' so the FHEMWEB dropdown stays usable). Only offered
		# once the catalog reading exists, otherwise the dropdown would be empty.
		my $programCmds = MAH_getProgramCommands($hash);
		$list   .= "program:${programCmds} " if (defined($hash->{DEVICE_ID}) && $programCmds ne "");

		# deviceName: the "actions_deviceName" capability is a boolean (1 = renaming
		# currently allowed). free-text argument, so no dropdown values.
		$list   .= "deviceName " if (defined($hash->{DEVICE_ID}) && ReadingsNum($name, "actions_deviceName", 0) == 1);

		# colors: "actions_colors" is a comma-separated list of the currently allowed
		# color names (only hoods with ambient light). offer them as a dropdown; an
		# rgb hex value (#RRGGBB) is also accepted but cannot be pre-listed.
		my $colorCmds = ReadingsVal($name, "actions_colors", "");
		$list   .= "colors:${colorCmds} " if (defined($hash->{DEVICE_ID}) && $colorCmds ne "");

		# target temperatures
		my @availableTargetTemperatures = split(/ /, ReadingsVal($name, "actions_targetTemperature", ""));
		foreach my $targetTemperature (@availableTargetTemperatures) {
			if ($targetTemperature =~ /^([0-9]+)\[(-?[0-9]+),(-?[0-9]+)\]$/) {
				$list .= "targetTemperature_zone$1:slider,$2,1,$3 "
			}
		}

		return "Unknown argument $cmd, choose one of $list";
	}
}

#------------------------------------------------------------------------------------------------------
# returns the strings of the commands from const ACTIONS that are currently available (via `actions_...`)
#------------------------------------------------------------------------------------------------------
sub MAH_getAvailableCommands($$$)
{
	my ($hash, $action_reading, $ACTIONS) = @_;
	my $name = $hash->{NAME};

	my $cmds = "";
	my @ids = split(/,/, ReadingsVal($name, $action_reading, ""));
	foreach my $id (@ids) {
		if (defined $ACTIONS->{$id}) {
			$cmds .= $ACTIONS->{$id} . ",";
		}
	}
	chop($cmds); # remove trailing ','
	return $cmds;
}

#------------------------------------------------------------------------------------------------------
# SetFn
#------------------------------------------------------------------------------------------------------
sub MAH_GetFn($$@)
{
	my ($hash, $name, $opt, @args ) = @_;

	# get commands and the parser that turns the Miele reply into readings + a result text
	my %deviceGets = (
		programs         => \&MAH_parsePrograms,
		failureDetails   => \&MAH_parseFailureDetails,
		lastUsedPrograms => \&MAH_parseLastUsedPrograms,
		fillingLevels    => \&MAH_parseFillingLevels,
	);

	if ($opt eq 'listDevices') {
		return "listDevices needs a valid ACCESS_TOKEN, please try again" if (MAH_getAccessToken($hash) eq "");
		return MAH_apiGet($hash, MAH_deviceListRequest($hash, \&MAH_formatDeviceList), MAH_asyncClient($hash));
	}

	if (defined($deviceGets{$opt})) {
		return "${opt} is only available on a device instance (not the gateway)" if (!defined($hash->{DEVICE_ID}));
		return "${opt} needs a valid ACCESS_TOKEN, please try again" if (MAH_getAccessToken($hash) eq "");
		return MAH_apiGet($hash, MAH_deviceRequest($hash, $opt, $deviceGets{$opt}), MAH_asyncClient($hash));
	}

	# unknown argument: offer the gets that fit this instance (none while disabled)
	my $list = "";
	if (!MAH_isDisabled($hash)) {
		$list .= "listDevices:noArg " if (!defined($hash->{IODevName}));
		$list .= join(" ", map { "${_}:noArg" } sort keys %deviceGets) if (defined($hash->{DEVICE_ID}));
	}
	return "Unknown argument $opt, choose one of $list";
}

#------------------------------------------------------------------------------------------------------
# MAH_RenameFn
#------------------------------------------------------------------------------------------------------
sub MAH_RenameFn($$)
{
	my ($newName, $oldName) = @_;

	return unless (defined($defs{$newName}));
	my $newHash = $defs{$newName};

	# rename mah_-reference
	if (defined($modules{MieleAtHome}{defptr}{"mah_".$oldName})) {
		$modules{MieleAtHome}{defptr}{"mah_".$newName} = $newHash;
		delete($modules{MieleAtHome}{defptr}{"mah_".$oldName});
	}

	MAH_renameClientSecret($newHash, $oldName, $newName);
	MAH_renamePassword($newHash, $oldName, $newName);
	MAH_renameOAuth2Credentials($newHash, $oldName, $newName);
}

#------------------------------------------------------------------------------------------------------
# start either poll- or event-based requests
#------------------------------------------------------------------------------------------------------
sub MAH_start($)
{
	my ($hash) = @_;
	my $name = $hash->{NAME};

	MAH_Log($hash, 5, "called");

	return undef if (MAH_isDisabled($hash));
	return undef unless (defined($hash->{DEVICE_ID}));
	return undef unless (MAH_hasLoginCredentials($hash));

	my $api = AttrVal($name, "api", "poll");
	MAH_Log($hash, 3, "starting $api");

	if ($api eq "poll") {
		MAH_closeEventSource($hash);
		MAH_startPoll($hash);
	} elsif ($api eq "event") {
		MAH_stopPoll($hash);
		MAH_openEventSource($hash);
	}
}

#------------------------------------------------------------------------------------------------------
# stop polling the API
#------------------------------------------------------------------------------------------------------
sub MAH_stopPoll($)
{
	my ($hash) = @_;
	my $name = $hash->{NAME};

	MAH_Log($hash, 5, "called");

	RemoveInternalTimer($hash, "MAH_startPoll");
}

#------------------------------------------------------------------------------------------------------
# start polling the API
#------------------------------------------------------------------------------------------------------
sub MAH_startPoll($)
{
	my ($hash) = @_;
	my $name = $hash->{NAME};

	MAH_Log($hash, 5, "called");

	MAH_stopPoll($hash);

	return undef if (MAH_isDisabled($hash));
	return undef unless (defined($hash->{DEVICE_ID}));
	return undef unless (MAH_hasLoginCredentials($hash));

	my $interval = $hash->{INTERVAL};
	# force interval of 60s while != Off
	$interval = min($interval, 60) if ReadingsNum($name, "statusRaw", 1) != 1; # != Off
	InternalTimer(gettimeofday()+$interval, "MAH_startPoll", $hash) if (defined($interval));

	# MAH_getAccessToken will request a new one, if there is none
	if (MAH_getAccessToken($hash) eq "") {
		return;
	}

	MAH_updateValues($hash);
}

sub MAH_updateValues($)
{
	my ($hash) = @_;
	my $name = $hash->{NAME};

	MAH_Log($hash, 5, "called");

	MAH_sendGetDeviceIdentAndState($hash);
	MAH_sendGetDeviceActionsRequest($hash);
}

#------------------------------------------------------------------------------------------------------
# MAH_closeEventSource
#------------------------------------------------------------------------------------------------------
sub MAH_closeEventSource($)
{
	my ($hash) = @_;
	my $name = $hash->{NAME};

	MAH_Log($hash, 5, "called");

	RemoveInternalTimer($hash, "MAH_eventSourceKeepAlive");

	return if(!defined($hash->{helper}{HTTP_CONNECTION}));

	HttpUtils_Close( $hash->{helper}{HTTP_CONNECTION} );
	delete $hash->{helper}{HTTP_CONNECTION};
	MAH_updateEventSourceReadings($hash, undef, undef, undef)
}

#------------------------------------------------------------------------------------------------------
# request values via event-api
#------------------------------------------------------------------------------------------------------
sub MAH_openEventSource($)
{
	my ($hash) = @_;
	my $name = $hash->{NAME};

	MAH_Log($hash, 5, "called");

	MAH_closeEventSource($hash);

	return undef if (MAH_isDisabled($hash));
	return undef unless (defined($hash->{DEVICE_ID}));
	return undef unless (MAH_hasLoginCredentials($hash));

	my $deviceId = $hash->{DEVICE_ID};
	if ($deviceId eq "") {
		return "Please set deviceId first";
	}

	# after a new token is requested, MAH_start() is called again
	my $token = MAH_getAccessToken($hash);
	if ($token eq "") {
		return "Please authenticate first";
	}

	MAH_updateEventSourceReadings($hash, "connecting", TimeNow(), undef);

	my $lang = AttrVal($name, "lang", "en");
	my $params = {
	    # loglevel         => 1,
	    url                => "https://api.mcs3.miele.com/v1/devices/${deviceId}/events",
	    httpversion        => '1.1',
	    method             => 'GET',
	    timeout            => 60, # ping interval from Miele seems to be 20s
	    incrementalTimeout => 1,
	    noshutdown         => 1,
	    keepalive          => 1,
	    header             => {   "Accept"          => "text/event-stream",
	                              "Accept-Language" => "${lang}",
	                              "Authorization"   => "Bearer " . $token },
	    hash               => $hash,
	    callback           => \&MAH_eventSourceDispatch,
	};

	map { $hash->{helper}{HTTP_CONNECTION}{$_} = $params->{$_} } keys %{$params};

	HttpUtils_NonblockingGet( $hash->{helper}{HTTP_CONNECTION} );

	# start keepalive
	MAH_eventSourceKeepAlive($hash);
}

#------------------------------------------------------------------------------------------------------
sub MAH_eventSourceDispatch($$$)
{
	my ($param, $err, $data) = @_;
	my $hash = $param->{hash};
	my $name = $hash->{NAME};

	MAH_LogReply($hash, $param, $err, $data);

	if ($err) {
		MAH_updateEventSourceReadings($hash, "error: ${err}", undef, undef);

		MAH_Log($hash, 1, "Error: $err");
		# MAH_openEventSource() will close first
		MAH_openEventSource($hash);
		return undef;
	}

	MAH_updateEventSourceReadings($hash, "connected", undef, TimeNow());

	# FORMAT: (https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events#event_stream_format)
	# event: ping
	# data: ping
	#while ($data ne "" && $data =~ m/event:\s*(.+)(?:\r?\n)?data:\s*(.+)(?:\r?\n)?(.*)/) {

	my $event = "";
	my $eventData = "";
	while($data =~ m/([^:]*):\s*(.+)(?:\r?\n)?(.*)/) {
		my $key = $1;
		my $value = $2;
		$data = $3;

		$event     = $2 if ($key eq "event");
		$eventData = $2 if ($key eq "data");

		next unless ($event ne "" && $eventData ne "");

		MAH_Log($hash, 5, "$event >> $eventData");

		# Attention
		# currently the /all/-request replies with "devices" and "actions" (both with the indirection {"1234":<DATA>})
		# while the /1234/-request replys replies wwith "device[]" and "action[s]" ("device" without- and "actions" with the indirection {"1234":<DATA>})
		# but MAH_updateDeviceReadings() and MAH_updateActionReadings() remove the indirections if needed
		if      ($event eq "device" || $event eq "devices") {
			MAH_updateDeviceReadings($hash, $eventData);
		} elsif ($event eq "action" || $event eq "actions") {
			MAH_updateActionReadings($hash, $eventData);
		}

		$event     = "";
		$eventData = "";
	}
}

#------------------------------------------------------------------------------------------------------
# MAH_eventSourceKeepAlive
#------------------------------------------------------------------------------------------------------
sub MAH_eventSourceKeepAlive($)
{
	my ($hash) = @_;
	my $name = $hash->{NAME};

	MAH_Log($hash, 5, "called");

	my $api = AttrVal($name, "api", "poll");
	return unless ($api eq "event");

	InternalTimer(gettimeofday()+30, "MAH_eventSourceKeepAlive", $hash);

	my $now     = time();
	my $timeout = 180;

	# if we received an update within last 10s, all is fine ...
	if (defined ($hash->{EventSourceLastUpdate})) {
		my $lastUpdate = time_str2num($hash->{EventSourceLastUpdate});
		if ($now - $lastUpdate <= $timeout) {
			return;
		}
	}
	MAH_Log($hash, 5, "EventSourceLastUpdate is > 10s ...");

	# if we started withing the last 10s, all is fine, too ...
	if (defined ($hash->{EventSourceLastConnect})) {
		my $lastConnect = time_str2num($hash->{EventSourceLastConnect});
		if ($now - $lastConnect <= $timeout) {
			return;
		}
	}
	MAH_Log($hash, 5, "EventSourceLastConnect is > ${timeout}s ...");

	# ... otherwise ... timeout
	MAH_Log($hash, 4, "timout in event stream, reconnecting...");
	MAH_updateEventSourceReadings($hash, "timeout", undef, undef);

	MAH_openEventSource($hash);
}

#------------------------------------------------------------------------------------------------------
# MAH_updateEventSourceReadings
#------------------------------------------------------------------------------------------------------
sub MAH_updateEventSourceReadings($$$$)
{
	my ($hash, $status, $lastConnect, $lastUpdate) = @_;
	my $name = $hash->{NAME};

	MAH_Log($hash, 5, "called");

	if (!$status && !$lastConnect && !$lastUpdate) {
		delete($hash->{EventSource});
		delete($hash->{EventSourceLastUpdate});
		delete($hash->{EventSourceLastConnect});
		CommandDeleteReading(undef, "$name _EventSource.*");
		return;
	}

	readingsBeginUpdate($hash);
	if ($status) {
		$hash->{EventSource}                    = $status;
		readingsBulkUpdate($hash, "_EventSource", $status);
	}
	if ($lastConnect) {
		$hash->{EventSourceLastConnect}                    = $lastConnect;
		readingsBulkUpdate($hash, "_EventSourceLastConnect", $lastConnect);

	}
	if ($lastUpdate) {
		$hash->{EventSourceLastUpdate}                    = $lastUpdate;
		readingsBulkUpdate($hash, "_EventSourceLastUpdate", $lastUpdate);
	}
	readingsEndUpdate($hash, 1);
}

#------------------------------------------------------------------------------------------------------
# MAH_refreshAccessToken
#------------------------------------------------------------------------------------------------------
sub MAH_refreshAccessToken($); # workaround for perl warning
sub MAH_refreshAccessToken($)
{
	my ($hash) = @_;
	my $name = $hash->{NAME};

	MAH_Log($hash, 5, "called");

	# let the IODev update the token
	my $iohash = MAH_getIODevHash($hash);
	return MAH_refreshAccessToken($iohash) if (defined($iohash));

	# only refresh the token once
	if (defined($hash->{TOKEN_REFRESH_IN_PROGRESS}) && $hash->{TOKEN_REFRESH_IN_PROGRESS} == 1) {
		MAH_Log($hash, 4, "token refresh already in progress, skipping");
		return;
	}
	$hash->{TOKEN_REFRESH_IN_PROGRESS} = 1;

	if (MAH_getAccessTokenPrivate($hash) ne "" && MAH_getRemainingTokenLifetime($hash) > 24 * 60 * 60) {
		MAH_Log($hash, 4, "access-token still valid, skipping refresh. Call '{delete(\$defs{$name}{OAUTH2_ACCESS_TOKEN})}' in command bar to force refresh");
		$hash->{TOKEN_REFRESH_IN_PROGRESS} = 0;
		return;
	}

	if (!MAH_hasLoginCredentials($hash)) {
		readingsSingleUpdate($hash, "lastError", "please set login, password, clientId and clientSecret", 1);
		$hash->{TOKEN_REFRESH_IN_PROGRESS} = 0;
		return;
	} else {
		CommandDeleteReading(undef, "$name lastError");
	}

	my $refreshToken = MAH_getRefreshTokenPrivate($hash);
	if ($refreshToken ne "" && MAH_getRemainingTokenLifetime($hash) > 0) {
		MAH_Log($hash, 4, "already have a refresh-token, using this for token-refresh");
		MAH_doThirdpartyTokenRequest($hash, "", $refreshToken);
	} else {
		MAH_doThirdpartyLoginRequest($hash);
	}
}

#------------------------------------------------------------------------------------------------------
sub MAH_doThirdpartyLoginRequest($)
{
	my ($hash) = @_;
	my $name = $hash->{NAME};

	MAH_Log($hash, 5, "called");

	my $clientId = MAH_getClientId($hash);
	if (!defined($clientId)) {
		readingsSingleUpdate($hash, "lastError", "clientId missing", 1);
		$hash->{TOKEN_REFRESH_IN_PROGRESS} = 0;
		return;
	}

	# Step 1: Authorization
	my $url = "https://api.mcs3.miele.com/thirdparty/login/"
			. "?response_type=code"
			. "&state=login"
			. "&client_id=" . urlEncode($clientId)
			. "&scope="
			. "&redirect_uri=https%3A%2F%2Fapi.mcs3.miele.com%2Fthirdparty%2Flogin%2F";

	my ($err, $reply) = HttpUtils_NonblockingGet({
		url         => $url,
		timeout     => 5,
		hash        => $hash,
		method      => "GET",
		callback    => \&MAH_onThirdpartyLoginReply,
	});
}

sub MAH_onThirdpartyLoginReply($$$)
{
	my ($param, $err, $data) = @_;
	my $hash = $param->{hash};
	my $name = $hash->{NAME};

	MAH_LogReply($hash, $param, $err, $data);

	if ($err) {
		MAH_Log($hash, 3, "Error: $err");
		$hash->{TOKEN_REFRESH_IN_PROGRESS} = 0;
		return $err;
	}

	MAH_doOauthLoginRequest($hash);
}

#------------------------------------------------------------------------------------------------------
sub MAH_doOauthLoginRequest($)
{
	my ($hash) = @_;
	my $name = $hash->{NAME};

	MAH_Log($hash, 5, "called");

	my $login = MAH_getLogin($hash);
	if (!defined($login)) {
		readingsSingleUpdate($hash, "lastError", "login missing", 1);
		$hash->{TOKEN_REFRESH_IN_PROGRESS} = 0;
		return;
	}
	my $password = MAH_getPassword($hash);
	if (!defined($password)) {
		readingsSingleUpdate($hash, "lastError", "password missing", 1);
		$hash->{TOKEN_REFRESH_IN_PROGRESS} = 0;
		return;
	}
	my $clientId = AttrVal($name, "clientId", "");
	if (!defined($clientId)) {
		readingsSingleUpdate($hash, "lastError", "clientId missing", 1);
		$hash->{TOKEN_REFRESH_IN_PROGRESS} = 0;
		return;
	}

	my $country = COUNTRIES->{AttrVal($name, "country", "Miele-Deutschland")};
	MAH_Log($hash, 5, "country for /oauth/auth is $country");

	# Step 2: oauth
	my $url = "https://api.mcs3.miele.com/oauth/auth";
	my $data = "email=" . urlEncode($login)
			.  "&password=" . urlEncode($password)
			.  "&state=login"
			.  "&response_type=code"
			.  "&client_id=" . urlEncode($clientId)
			.  "&vgInformationSelector=$country"
			.  "&redirect_uri=https%3A%2F%2Fapi.mcs3.miele.com%2Fthirdparty%2Flogin%2F";

	my ($err, $reply) = HttpUtils_NonblockingGet({
		url         => $url,
		data        => $data,
		timeout     => 5,
		hash        => $hash,
		method      => "POST",
		ignoreredirects => 1,
		callback    => \&MAH_onOauthLoginReply,
	});
}

sub MAH_onOauthLoginReply($$$)
{
	my ($param, $err, $data) = @_;
	my $hash = $param->{hash};
	my $name = $hash->{NAME};

	MAH_LogReply($hash, $param, $err, $data);

	if ($err) {
		MAH_Log($hash, 3, "Error: $err");
		$hash->{TOKEN_REFRESH_IN_PROGRESS} = 0;
		return;
	}

	my $code = "";
	my $headers = $param->{httpheader};
	if ($headers =~ /(?s)code=([A-Z]{2}_[0-9a-f]+)/) {
		MAH_Log($hash, 5, "Bearer found in headers");
		$code = $1;
	}

	if ($code eq "") {
		$code = MAH_scrapeGrantAccessPage($hash, $data);
		if ($code ne "") {
			MAH_Log($hash, 5, "Bearer found in HTML");
		}
	}

	if ($code eq "") {
		MAH_Log($hash, 2, "Error: Bearer code not found, giving up");
		$hash->{TOKEN_REFRESH_IN_PROGRESS} = 0;
		return;
	}

	MAH_doThirdpartyTokenRequest($hash, $code, "");
}

sub MAH_scrapeGrantAccessPage($$)
{
	my ($hash, $data) = (@_);

	# <form class="hidden" method="get" action="https://api.mcs3.miele.com/thirdparty/login/">
	# <input type="hidden" name="code" value="DE_...">
	# <input type="hidden" name="state" value="login">
	# <input id="button" class="waves-effect waves-light btn miele-red" type="submit"
	# value="ZULASSEN">
	# </form>

	if ($data !~ /name="code" value="([^"]+)"/) {
		MAH_Log($hash, 5, "code not found");
		return "";
	}
	my $code = $1;
	MAH_Log($hash, 2, "code found: $code");

	# check if it looks like the right page (this could be removed!)
	if (index($data, 'method="get" action="https://api.mcs3.miele.com/thirdparty/login/"') == -1) {
		MAH_Log($hash, 2, "get-action not found");
		return "";
	}

	return $code;
}

#------------------------------------------------------------------------------------------------------
# either use 2nd or 3rd parameter: 
#   2nd: do authorization_code
#   3rd: do refresh_token
sub MAH_doThirdpartyTokenRequest($$$)
{
	my ($hash, $bearerCode, $refreshToken) = @_;
	my $name = $hash->{NAME};

	MAH_Log($hash, 5, "called");

	my $clientId = AttrVal($name, "clientId", "");
	if ($clientId eq "") {
		readingsSingleUpdate($hash, "lastError", "clientId missing", 1);
		$hash->{TOKEN_REFRESH_IN_PROGRESS} = 0;
		return;
	}
	my $clientSecret = MAH_getClientSecret($hash);
	if ($clientSecret eq "") {
		readingsSingleUpdate($hash, "lastError", "clientSecret missing", 1);
		$hash->{TOKEN_REFRESH_IN_PROGRESS} = 0;
		return;
	}

	# Step 3: token
	my $url = "https://api.mcs3.miele.com/thirdparty/token/";
	my $data = "client_id="      . urlEncode($clientId)
	        .  "&client_secret=" . urlEncode($clientSecret);

	if ($bearerCode ne "") {
		$data .= "&grant_type=authorization_code"
		      .  "&code=" . urlEncode($bearerCode)
		      .  "&redirect_uri=https%3A%2F%2Fapi.mcs3.miele.com%2Fthirdparty%2Flogin%2F";
	} elsif ($refreshToken ne "") {
		$data .= "&grant_type=refresh_token"
		      .  "&refresh_token=" . urlEncode($refreshToken);
	} else {
		MAH_Log($hash, 1, "ERROR: called with neither bearerCode nor refreshToken, this is a bug. plz report!");
		return;
	}

	if ($bearerCode ne "") {
		readingsSingleUpdate($hash, "tokenRefreshCount_withBearer",       ReadingsNum($name, "tokenRefreshCount_withBearer", 0) + 1, 1);
	} else {
		readingsSingleUpdate($hash, "tokenRefreshCount_withRefreshToken", ReadingsNum($name, "tokenRefreshCount_withRefreshToken", 0) + 1, 1);
	}

	my ($err, $reply) = HttpUtils_NonblockingGet({
		url         => $url,
		data        => $data,
		timeout     => 5,
		hash        => $hash,
		method      => "POST",
		ignoreredirects => 1,
		callback    => \&MAH_onThirdpartyTokenReply,
	});
}
sub MAH_onThirdpartyTokenReply($$$)
{
	my ($param, $err, $data) = @_;
	my $hash = $param->{hash};
	my $name = $hash->{NAME};

	MAH_LogReply($hash, $param, $err, $data);

	if ($err) {
		MAH_Log($hash, 3, "Error: $err");
		$hash->{TOKEN_REFRESH_IN_PROGRESS} = 0;
		return;
	}

	if ($param->{code} != 200) {
		MAH_Log($hash, 3, "Error: code != 200: $param->{code}");
		$hash->{TOKEN_REFRESH_IN_PROGRESS} = 0;
		return;
	}

	my $json = eval{decode_json($data)};
	if ($@) {
		MAH_Log($hash, 3, "JSON error while request: $@");
		$hash->{TOKEN_REFRESH_IN_PROGRESS} = 0;
		return;
	}

	if (ref($json) ne "HASH") {
		MAH_Log($hash, 3, "got wrong message for $name: $json");
		$hash->{TOKEN_REFRESH_IN_PROGRESS} = 0;
		return;
	}

	no strict "refs";

	$hash->{OAUTH2_ACCESS_TOKEN}  = $json->{access_token};
	$hash->{OAUTH2_REFRESH_TOKEN} = $json->{refresh_token};
	$hash->{OAUTH2_EXPIRES_IN}    = $json->{expires_in};
	$hash->{OAUTH2_EXPIRES_AT}    = POSIX::strftime("%Y-%m-%d %H:%M:%S", localtime(time + $json->{expires_in}));

	use strict "refs";

	# store in key/value so that they survive restart
	MAH_saveOAuth2Credentials($hash);

	# success
	$hash->{TOKEN_REFRESH_IN_PROGRESS} = 0;

	if (MAH_getAccessToken($hash) ne "") {
		InternalTimer(gettimeofday()+0, "MAH_start", $hash);
	}
}

#------------------------------------------------------------------------------------------------------
# MAH_blockingGetAllDevicesRequest
#------------------------------------------------------------------------------------------------------
sub MAH_blockingGetAllDevicesRequest($)
{
	my ($hash) = @_;

	# blocking on purpose: autocreate needs the list right away
	return MAH_apiGet($hash, MAH_deviceListRequest($hash, \&MAH_parseDeviceList));
}

#------------------------------------------------------------------------------------------------------
# MAH_deviceListRequest / MAH_deviceRequest
#   build the request description for MAH_apiGet
#------------------------------------------------------------------------------------------------------
sub MAH_deviceListRequest
{
	my ($hash, $parser) = @_;
	my $lang = AttrVal($hash->{NAME}, "lang", "en");

	return { what => "listDevices", path => "?language=${lang}", type => "HASH", parse => $parser };
}

sub MAH_deviceRequest
{
	my ($hash, $what, $parser) = @_;
	my $lang = AttrVal($hash->{NAME}, "lang", "en");

	my $request = { what => $what, type => "ARRAY", parse => $parser,
	                path => "$hash->{DEVICE_ID}/${what}?language=${lang}" };
	$request->{type}       = "HASH" if ($what eq "fillingLevels");
	$request->{acceptText}       = 1 if ($what eq "failureDetails");
	$request->{onlyWhileFailure} = 1 if ($what eq "failureDetails");
	return $request;
}

#------------------------------------------------------------------------------------------------------
# MAH_asyncClient
#   the client that may receive a late answer via asyncOutput, or undef (= answer blocking).
#   FHEMWEB can only deliver it to an open page (FW_ID); a plain HTTP call (curl, scripts)
#   has none and would lose the answer, so it stays blocking.
#------------------------------------------------------------------------------------------------------
sub MAH_asyncClient
{
	my ($hash) = @_;
	my $cl = $hash->{CL};

	return undef if (!defined($cl) || !defined($cl->{TYPE}));
	return undef if ($cl->{TYPE} eq "FHEMWEB" && !$cl->{FW_ID});
	return $cl;
}

#------------------------------------------------------------------------------------------------------
# MAH_apiGet
#   one place for all GET requests to https://api.mcs3.miele.com/v1/devices/...
#   $request = { what  => name used in messages and lastError ("programs"),
#                path  => part after /v1/devices/ incl. query string,
#                type  => expected JSON type of a good reply ("ARRAY" or "HASH"),
#                parse => sub($hash, $decoded) -> result (text, or a ref for internal callers),
#                acceptText => 1 if a plain text reply is a valid answer (failureDetails),
#                onlyWhileFailure => 1 if Miele rejects the request while the appliance reports
#                no failure (failureDetails) }
#   $cl    = client from MAH_asyncClient (FHEMWEB page/telnet): request runs non-blocking and the result is
#            sent with asyncOutput. Without $cl (perl, notify, autocreate) it blocks and
#            returns the result directly.
#   No prototype on purpose (reload-safe).
#------------------------------------------------------------------------------------------------------
sub MAH_apiGet
{
	my ($hash, $request, $cl) = @_;

	my $token = MAH_getAccessToken($hash);
	return "Please authenticate first" if ($token eq "");

	my $param = {
		url      => "https://api.mcs3.miele.com/v1/devices/" . $request->{path},
		header   => { "accept"        => "application/json; charset=utf-8",
		              "Authorization" => "Bearer " . $token },
		timeout  => 10,
		hash     => $hash,
		method   => "GET",
		request  => $request,
		cl       => $cl,
	};

	if (defined($cl)) {
		$param->{callback} = \&MAH_onApiGetReply;
		HttpUtils_NonblockingGet($param);
		return undef; # FHEMWEB/telnet get the answer later via asyncOutput
	}

	my ($err, $data) = HttpUtils_BlockingGet($param);
	return MAH_handleApiReply($hash, $request, $err, $data);
}

sub MAH_onApiGetReply
{
	my ($param, $err, $data) = @_;

	my $result = MAH_handleApiReply($param->{hash}, $param->{request}, $err, $data);
	asyncOutput($param->{cl}, $result) if (defined($result) && !ref($result));
}

#------------------------------------------------------------------------------------------------------
# MAH_handleApiReply
#   common reply handling: transport error, plain text, JSON, Miele error replies
#   ({"code":N,"message":"..."}), unexpected type. Errors also go to reading lastError.
#   Text results are returned UTF-8 encoded (FHEM works with bytes).
#------------------------------------------------------------------------------------------------------
sub MAH_handleApiReply
{
	my ($hash, $request, $err, $data) = @_;
	my $what = $request->{what};

	MAH_LogReply($hash, undef, $err, $data);

	if ($err) {
		MAH_Log($hash, 3, "${what}: ${err}");
		return MAH_apiError($hash, $what, $err);
	}

	my $text = defined($data) ? $data : "";
	$text =~ s/^\s+|\s+$//g;

	# Miele answers some requests with plain text instead of JSON, e.g. failureDetails
	# "Keine Fehlerinformationen vorhanden" when there is nothing to report
	if ($request->{acceptText} && $text ne "" && $text !~ /^[\[\{<]/) {
		MAH_Log($hash, 4, "${what}: plain text reply: ${text}");
		return $request->{parse}->($hash, $text);
	}

	my $decoded = eval { decode_json($data) };
	if ($@) {
		MAH_Log($hash, 3, "${what}: invalid JSON reply: $@");
		return MAH_apiError($hash, $what, "invalid reply from Miele API");
	}

	# failureDetails only exists while the appliance reports a failure. Without one Miele
	# answers 400 GENERIC_BUSINESS_ERROR, which simply means "nothing to report".
	if ($request->{onlyWhileFailure} && ref($decoded) eq "HASH"
	    && defined($decoded->{message}) && $decoded->{message} =~ /GENERIC_BUSINESS_ERROR/
	    && ReadingsNum($hash->{NAME}, "signalFailure", 0) == 0) {
		MAH_Log($hash, 4, "${what}: appliance reports no failure, Miele has no details");
		return $request->{parse}->($hash, []);
	}

	# an error is a hash too, e.g. {"code":500,"message":"GENERIC_TECHNICAL_ERROR ..."}
	if (ref($decoded) eq "HASH" && exists($decoded->{message})) {
		my $code = defined($decoded->{code}) ? "Miele API error $decoded->{code}: " : "";
		return MAH_apiError($hash, $what, $code . MAH_hintForApiError($decoded->{message}));
	}

	if (ref($decoded) ne $request->{type}) {
		MAH_Log($hash, 3, "${what}: unexpected reply type " . ref($decoded));
		return MAH_apiError($hash, $what, "unexpected reply from Miele API");
	}

	my $result = $request->{parse}->($hash, $decoded);
	return ref($result) ? $result : MAH_encUtf8($result);
}

sub MAH_apiError
{
	my ($hash, $what, $msg) = @_;

	readingsSingleUpdate($hash, "lastError", "${what} failed: ${msg}", 1);
	return "${what} failed: ${msg}";
}

#------------------------------------------------------------------------------------------------------
# parsers for MAH_apiGet: ($hash, $decoded) -> result text (readings are written here)
#------------------------------------------------------------------------------------------------------

# GET /devices -> { "<deviceId>": { "ident": {...}, "state": {...} }, ... }
# returns [ [deviceId, type], ... ]
sub MAH_parseDeviceList
{
	my ($hash, $decoded) = @_;

	my @devices;
	foreach my $id (sort keys %{$decoded}) {
		# every entry of a real device list is an object with an ident block
		next if (ref($decoded->{$id}) ne "HASH" || ref($decoded->{$id}->{ident}) ne "HASH");
		push(@devices, [$id, $decoded->{$id}->{ident}->{type}->{value_localized}]);
	}
	return \@devices;
}

sub MAH_formatDeviceList
{
	my $devices = MAH_parseDeviceList(@_);

	return "no devices found" if (!scalar(@{$devices}));
	return join("\n", map { sprintf("%s (%s)", $_->[0], defined($_->[1]) ? $_->[1] : "?") } @{$devices});
}

#------------------------------------------------------------------------------------------------------
# MAH_hintForApiError
# appends a plain-language hint to Miele's cryptic business errors. The device-level
# GET endpoints (programs, failureDetails) are only served while the appliance is on and
# remote-enabled; otherwise the API answers GENERIC_BUSINESS_ERROR / "not in the correct state".
#------------------------------------------------------------------------------------------------------
sub MAH_hintForApiError($)
{
	my ($msg) = @_;
	return $msg unless (defined($msg));
	if ($msg =~ /GENERIC_BUSINESS_ERROR/i || $msg =~ /not in the correct state/i) {
		return $msg . " (appliance is probably off, not remote-enabled, or does not provide this data)";
	}
	return $msg;
}

#------------------------------------------------------------------------------------------------------
# MAH_blockingGetProgramsRequest / MAH_parsePrograms
# GET /v1/devices/{id}/programs -> [ { "programId":N, "program":"Name", "parameters":{...} }, ... ]
# stores the catalog in reading "programs" as "id:Name,id:Name,..." and returns a readable list
#------------------------------------------------------------------------------------------------------
sub MAH_blockingGetProgramsRequest($)
{
	my ($hash) = @_;

	# blocking on purpose: 'set program <name>' needs the catalog right away
	return MAH_apiGet($hash, MAH_deviceRequest($hash, "programs", \&MAH_parsePrograms));
}

sub MAH_parsePrograms
{
	my ($hash, $decoded) = @_;

	my @catalog;   # "id:Name" with spaces in Name replaced by '_' (reading "programs")
	my @readable;  # "id = Name" for the result text
	foreach my $p (@{$decoded}) {
		# per docs GET /programs uses "programId" (plain int) + "program" (name),
		# but Miele has shown capitalised variants elsewhere, so accept both keys.
		my $id    = defined($p->{programId}) ? $p->{programId} : $p->{ProgramID};
		my $pname = defined($p->{program})   ? $p->{program}
		          : (defined($p->{Program})  ? $p->{Program} : "");

		# if id came in as an object (value_raw), unwrap it
		if (ref($id) eq "HASH") {
			$pname = $id->{value_localized} if ($pname eq "" && defined($id->{value_localized}));
			$id    = $id->{value_raw};
		}
		next unless (defined($id));

		(my $safe = $pname) =~ s/\s+/_/g;
		push(@catalog,  MAH_encUtf8("${id}:${safe}"));
		push(@readable, "${id} = ${pname}");
	}

	readingsSingleUpdate($hash, "programs", join(",", @catalog), 1);

	return (scalar(@readable) ? join("\n", @readable) : "no programs available");
}

#------------------------------------------------------------------------------------------------------
# MAH_parseFailureDetails
# GET /v1/devices/{id}/failureDetails -> [ { "errorNumber":N, "message":"..." }, ... ] (may be empty)
#------------------------------------------------------------------------------------------------------
# $decoded is either the JSON array [ { "errorNumber":..., "message":... } ] or a plain
# text from Miele like "Keine Fehlerinformationen vorhanden"
sub MAH_parseFailureDetails
{
	my ($hash, $decoded) = @_;

	if (!ref($decoded)) {
		# plain text reply is already UTF-8 bytes, store and return it unchanged
		readingsSingleUpdate($hash, "failureDetails", $decoded, 1);
		return $decoded;
	}

	my @readable;
	foreach my $f (@{$decoded}) {
		my $num = defined($f->{errorNumber}) ? $f->{errorNumber} : "?";
		my $msg = defined($f->{message})     ? $f->{message}     : "";
		push(@readable, "${num}: ${msg}");
	}

	readingsSingleUpdate($hash, "failureDetails",
	                     MAH_encUtf8(scalar(@readable) ? join("; ", @readable) : "none"), 1);

	return (scalar(@readable) ? join("\n", @readable) : "no failures reported");
}

#------------------------------------------------------------------------------------------------------
# MAH_parseFillingLevels
# GET /v1/devices/{id}/fillingLevels -> a flat object of plain percentages, e.g.
#   { "twinDosContainer1FillingLevel":47, "twinDosContainer2FillingLevel":53,
#     "powerDiscFillingLevel":null, "saltFillingLevel":null, "rinseAidFillingLevel":null,
#     "coalFilterSaturation":null, "fatFilterSaturation":null,
#     "descalingCounter":null, "degreasingCounter":null, "milkCleaningCounter":null }
# This is a SEPARATE endpoint from GET /state (which does not carry these for all devices),
# so for washing machines the TwinDos cartridge levels are only available here.
# Only non-null fields are written as readings.
#------------------------------------------------------------------------------------------------------
sub MAH_parseFillingLevels
{
	my ($hash, $decoded) = @_;

	my @readable = MAH_storeFillingLevels($hash, $decoded);
	return (scalar(@readable) ? join("\n", @readable) : "no filling levels reported for this device");
}

#------------------------------------------------------------------------------------------------------
# MAH_storeFillingLevels
#   writes the non-null filling levels of a GET /fillingLevels reply as readings.
#   null (= not reported right now) never overwrites a known value, so the last
#   reported level is kept while Miele answers null (e.g. appliance off/standby).
#   returns a list of "name: value" strings. No prototype on purpose (reload-safe).
#------------------------------------------------------------------------------------------------------
sub MAH_storeFillingLevels
{
	my ($hash, $decoded) = @_;
	my @readable;
	return @readable if (ref($decoded) ne "HASH");

	readingsBeginUpdate($hash);
	foreach my $k (qw(twinDosContainer1FillingLevel twinDosContainer2FillingLevel
	                  powerDiscFillingLevel saltFillingLevel rinseAidFillingLevel
	                  coalFilterSaturation fatFilterSaturation
	                  descalingCounter degreasingCounter milkCleaningCounter)) {
		if (defined($decoded->{$k})) {
			readingsBulkUpdate($hash, $k, $decoded->{$k});
			push(@readable, "${k}: " . $decoded->{$k});
		}
	}
	readingsEndUpdate($hash, 1);

	return @readable;
}

#------------------------------------------------------------------------------------------------------
# MAH_autoPollFillingLevels
#   called after every device state update. While the appliance is on (statusRaw not
#   1=off / 255=not connected) GET /fillingLevels is requested non-blocking, at most every
#   attr fillingLevelsInterval seconds (default 900, 0 = off). Errors only go to the log
#   (level 4), lastError is left alone for this background request.
#------------------------------------------------------------------------------------------------------
sub MAH_autoPollFillingLevels
{
	my ($hash) = @_;
	my $name = $hash->{NAME};

	my $deviceId = $hash->{DEVICE_ID};
	return if (!defined($deviceId) || $deviceId eq "");

	my $interval = AttrVal($name, "fillingLevelsInterval", 900);
	return if ($interval !~ /^\d+$/ || $interval == 0);

	my $statusRaw = ReadingsNum($name, "statusRaw", 1);
	return if ($statusRaw == 1 || $statusRaw == 255);

	my $last = defined($hash->{helper}{lastFillingLevelsPoll}) ? $hash->{helper}{lastFillingLevelsPoll} : 0;
	return if (time() - $last < $interval);
	$hash->{helper}{lastFillingLevelsPoll} = time();

	my $token = MAH_getAccessToken($hash);
	return if ($token eq "");

	HttpUtils_NonblockingGet({
		url         => "https://api.mcs3.miele.com/v1/devices/${deviceId}/fillingLevels",
		header      => { "accept"        => "application/json; charset=utf-8",
		                 "Authorization" => "Bearer " . $token },
		timeout     => 10,
		hash        => $hash,
		method      => "GET",
		callback    => \&MAH_onAutoFillingLevelsReply,
	});
}

sub MAH_onAutoFillingLevelsReply
{
	my ($param, $err, $data) = @_;
	my $hash = $param->{hash};

	MAH_LogReply($hash, $param, $err, $data);

	if ($err) {
		MAH_Log($hash, 4, "fillingLevels auto poll failed: $err");
		return;
	}

	my $decoded = eval{decode_json($data)};
	if ($@ || ref($decoded) ne "HASH" || exists($decoded->{message})) {
		MAH_Log($hash, 4, "fillingLevels auto poll: no usable reply");
		return;
	}

	my @readable = MAH_storeFillingLevels($hash, $decoded);
	MAH_Log($hash, 4, "fillingLevels auto poll: " . (scalar(@readable) ? join(", ", @readable) : "all null, kept last values"));
}

#------------------------------------------------------------------------------------------------------
# MAH_parseLastUsedPrograms
# GET /v1/devices/{id}/lastUsedPrograms -> up to 5 past programs (persisted server-side,
# available even while the appliance is offline). Each entry:
#   { "programId":{"value_raw":N,"value_localized":"Name",...},
#     "startAt":"...","endAt":"...",
#     "waterConsumption":{"unit":"l","value":46},
#     "energyConsumption":{"unit":"kWh","value":0.29},
#     "energyMonitoring":{...}   # optional, ignored here }
# Writes readings lastProgram_1..N (one summary line each) + lastProgram_count.
#------------------------------------------------------------------------------------------------------
sub MAH_parseLastUsedPrograms
{
	my ($hash, $decoded) = @_;
	my $name = $hash->{NAME};

	# clear previous lastProgram_* readings so stale entries don't linger
	CommandDeleteReading(undef, "$name lastProgram_.*");

	my @readable;
	my $idx = 0;
	foreach my $p (@{$decoded}) {
		$idx++;

		# The program field is an OBJECT (value_localized = name), unlike GET /programs.
		# Miele is inconsistent about the key: lastUsedPrograms (and the device state)
		# use "ProgramID" (capital P/ID), while GET /programs uses "programId". Accept both.
		my $progField = defined($p->{ProgramID}) ? $p->{ProgramID} : $p->{programId};
		my $pname = (ref($progField) eq "HASH") ? $progField->{value_localized} : $progField;
		$pname = "" if (!defined($pname));

		my $water   = MAH_formatValueUnit($p->{waterConsumption});
		my $energy  = MAH_formatValueUnit($p->{energyConsumption});
		my $startAt = defined($p->{startAt}) ? $p->{startAt} : "";
		my $endAt   = defined($p->{endAt})   ? $p->{endAt}   : "";

		# one compact summary line per past program
		my $line = sprintf("%s | %s - %s | %s | %s", $pname, $startAt, $endAt, $energy, $water);
		readingsSingleUpdate($hash, "lastProgram_${idx}", MAH_encUtf8($line), 1);
		push(@readable, "${idx}: ${line}");
	}
	readingsSingleUpdate($hash, "lastProgram_count", $idx, 1);

	return (scalar(@readable) ? join("\n", @readable) : "no program history available");
}

# { "unit":"kWh", "value":0.29 } -> "0.29kWh", anything else -> ""
sub MAH_formatValueUnit
{
	my ($v) = @_;

	return "" if (ref($v) ne "HASH" || !defined($v->{value}));
	return $v->{value} . (defined($v->{unit}) ? $v->{unit} : "");
}

#------------------------------------------------------------------------------------------------------
# MAH_sendGetDeviceIdentAndState
#------------------------------------------------------------------------------------------------------
sub MAH_sendGetDeviceIdentAndState($)
{
	my ($hash) = @_;
	my $name = $hash->{NAME};

	my $deviceId = $hash->{DEVICE_ID};
	if ($deviceId eq "") {
		return "Please set deviceId first";
	}

	my $token = MAH_getAccessToken($hash);
	if ($token eq "") {
		return "Please authenticate first";
	}

	my $lang = AttrVal($name, "lang", "en");
	my $url = "https://api.mcs3.miele.com/v1/devices/${deviceId}?language=${lang}";
	my $header = { "accept"        => "application/json; charset=utf-8",
	               "Authorization" => "Bearer " . $token };
	my ($err, $data) = HttpUtils_NonblockingGet({
		url         => $url,
		header      => $header,
		timeout     => 5,
		hash        => $hash,
		method      => "GET",
		callback    => \&MAH_onGetDeviceIdentAndStateReply,
	});
}
sub MAH_onGetDeviceIdentAndStateReply($$$)
{
	my ($param, $err, $data) = @_;
	my $hash = $param->{hash};
	my $name = $hash->{NAME};

	MAH_LogReply($hash, $param, $err, $data);

	if ($err) {
		MAH_Log($hash, 3, "Error: $err");
		return $err;
	}

	if ($param->{code} != 200) {
		MAH_Log($hash, 3, "Error: code != 200: $param->{code}");
		return "invalid status code: " . $param->{code};
	}

	MAH_updateDeviceReadings($hash, $data);
}

sub MAH_updateDeviceReadings($$)
{
	my ($hash, $data) = @_;
	my $name = $hash->{NAME};

	MAH_Log($hash, 5, "called");

	my $json = eval{decode_json($data)};
	if ($@) {
		MAH_Log($hash, 3, "JSON error while request: $@");
		return;
	}

	if (ref($json) ne "HASH") {
		MAH_Log($hash, 3, "got wrong message for $name: $json");
		return;
	}

	# {"code":500,"message":"There was an error processing your request. It has been logged (ID xx)."}
	if (exists($json->{code})) {
		MAH_Log($hash, 3, "got error code: $json");
		return;
	}

	# the "devices"-reply (from event-sourcing) might be in the 
	# form {"12345":<DATA>} instead of <DATA> so get rid of this indirection
	my $deviceId = $hash->{DEVICE_ID};
	if (exists($json->{$deviceId})) {
		MAH_Log($hash, 5, "dropping indirection for deviceId");
		$json = $json->{$deviceId};
	}

	# decode_utf8() is required due do something like:
	# dein json ist utf8 aber das problem scheint zu sein das decode_json bei zeichen
	# <255 aus dem \u ein \x{..} macht. d.h. es erzeugt kein utf8 2-byte zeichen wie
	# es richtig wäre sondern macht aus dem code point ein 1-byte zeichen das dann
	# als latin-1 erscheint.

	no strict "refs";

	readingsBeginUpdate($hash);
	readingsBulkUpdate($hash, "communicationModuleReleaseVersion", MAH_encUtf8($json->{ident}->{xkmIdentLabel}->{releaseVersion}));
	readingsBulkUpdate($hash, "communicationModuleTechType",       MAH_encUtf8($json->{ident}->{xkmIdentLabel}->{techType}));
	readingsBulkUpdate($hash, "deviceHardwareFabIndex",            MAH_encUtf8($json->{ident}->{deviceIdentLabel}->{fabIndex}));
	readingsBulkUpdate($hash, "deviceHardwareFabNumber",           MAH_encUtf8($json->{ident}->{deviceIdentLabel}->{fabNumber}));
	readingsBulkUpdate($hash, "deviceHardwareMatNumber",           MAH_encUtf8($json->{ident}->{deviceIdentLabel}->{matNumber}));
	readingsBulkUpdate($hash, "deviceHardwareTechType",            MAH_encUtf8($json->{ident}->{deviceIdentLabel}->{techType}));
	readingsBulkUpdate($hash, "deviceName",                        MAH_encUtf8($json->{ident}->{deviceName}));
	readingsBulkUpdate($hash, "deviceType",                        MAH_encUtf8($json->{ident}->{type}->{value_localized}));

	readingsBulkUpdate($hash, "elapsedTime",           MAH_formatTime(@{$json->{state}->{elapsedTime}}));
	readingsBulkUpdate($hash, "remainingTime",         MAH_formatTime(@{$json->{state}->{remainingTime}}));
	readingsBulkUpdate($hash, "startTime",             MAH_formatTime(@{$json->{state}->{startTime}}));

	readingsBulkUpdate($hash, "dryingStep",            MAH_encUtf8($json->{state}->{dryingStep}->{value_localized}));
	readingsBulkUpdate($hash, "light",                 MAH_encUtf8($json->{state}->{light}));
	readingsBulkUpdate($hash, "batteryLevel",          MAH_encUtf8($json->{state}->{batteryLevel}));
	readingsBulkUpdate($hash, "programID",             MAH_encUtf8($json->{state}->{ProgramID}->{value_localized}));
	readingsBulkUpdate($hash, "programPhase",          MAH_encUtf8($json->{state}->{programPhase}->{value_localized}));
	readingsBulkUpdate($hash, "programType",           MAH_encUtf8($json->{state}->{programType}->{value_localized}));
	readingsBulkUpdate($hash, "spinningSpeed",         MAH_encUtf8($json->{state}->{spinningSpeed}->{value_localized}));
	readingsBulkUpdate($hash, "status",                MAH_encUtf8($json->{state}->{status}->{value_localized}));
	readingsBulkUpdate($hash, "statusRaw",             $json->{state}->{status}->{value_raw});
	readingsBulkUpdate($hash, "ventilationStep",       MAH_encUtf8($json->{state}->{ventilationStep}->{value_localized}));

	# not documented yet
	#readingsBulkUpdate($hash, "plateStep",             @{$json->{state}->{plateStep}});

	# not documented yet
	readingsBulkUpdate($hash, "ecoFeedbackCurrentWaterConsumption",   MAH_encUtf8($json->{state}->{ecoFeedback}->{currentWaterConsumption}->{value}));
	readingsBulkUpdate($hash, "ecoFeedbackCurrentEnergyConsumption",  MAH_encUtf8($json->{state}->{ecoFeedback}->{currentEnergyConsumption}->{value}));
	readingsBulkUpdate($hash, "ecoFeedbackWaterForecast",             MAH_encUtf8($json->{state}->{ecoFeedback}->{waterForecast}));
	readingsBulkUpdate($hash, "ecoFeedbackEnergyForecast",            MAH_encUtf8($json->{state}->{ecoFeedback}->{energyForecast}));

	readingsBulkUpdate($hash, "remoteEnableFullRC",      $json->{state}->{remoteEnable}->{fullRemoteControl});
	readingsBulkUpdate($hash, "remoteEnableSmartGrid",   $json->{state}->{remoteEnable}->{smartGrid});
	readingsBulkUpdate($hash, "remoteEnableMobileStart", $json->{state}->{remoteEnable}->{mobileStart});
	readingsBulkUpdate($hash, "signalDoor",              $json->{state}->{signalDoor});
	readingsBulkUpdate($hash, "signalFailure",           $json->{state}->{signalFailure});
	readingsBulkUpdate($hash, "signalInfo",              $json->{state}->{signalInfo});

	# target temperature
	my @targetTemperatures = MAH_decodeTemperature($hash, @{$json->{state}->{targetTemperature}});
	if (scalar(@targetTemperatures) == 1) {
		readingsBulkUpdate($hash, "targetTemperature", ${targetTemperatures[0]});
	} else {
		for (my $i = 0; $i < scalar(@targetTemperatures); $i++) {
			readingsBulkUpdate($hash, "targetTemperature_zone".($i+1), ${targetTemperatures[$i]});
		}
	}
	
	# temperature
	my @temperatures = MAH_decodeTemperature($hash, @{$json->{state}->{temperature}});
	if (scalar(@temperatures) == 1) {
		readingsBulkUpdate($hash, "temperature", ${temperatures[0]});
	} else {
		for (my $i = 0; $i < scalar(@temperatures); $i++) {
			readingsBulkUpdate($hash, "temperature_zone".($i+1), ${temperatures[$i]});
		}
	}

	# core temperature (food probe, e.g. ovens) - same structure as temperature.
	# only written when the device actually reports a usable value (not the -32768 sentinel).
	if (ref($json->{state}->{coreTargetTemperature}) eq "ARRAY") {
		my @ctt = MAH_decodeTemperature($hash, @{$json->{state}->{coreTargetTemperature}});
		readingsBulkUpdate($hash, "coreTargetTemperature", $ctt[0]) if (scalar(@ctt) == 1);
		for (my $i = 0; scalar(@ctt) > 1 && $i < scalar(@ctt); $i++) {
			readingsBulkUpdate($hash, "coreTargetTemperature_zone".($i+1), $ctt[$i]);
		}
	}
	if (ref($json->{state}->{coreTemperature}) eq "ARRAY") {
		my @ct = MAH_decodeTemperature($hash, @{$json->{state}->{coreTemperature}});
		readingsBulkUpdate($hash, "coreTemperature", $ct[0]) if (scalar(@ct) == 1);
		for (my $i = 0; scalar(@ct) > 1 && $i < scalar(@ct); $i++) {
			readingsBulkUpdate($hash, "coreTemperature_zone".($i+1), $ct[$i]);
		}
	}

	# ambient light (hoods, fridges, ...): plain value (null when unsupported)
	readingsBulkUpdate($hash, "ambientLight", $json->{state}->{ambientLight})
		if (defined($json->{state}->{ambientLight}));

	# filling levels / filter saturation / cleaning counters (dishwashers, washers,
	# hoods, coffee machines). All live in the nested "fillingLevels" object as plain
	# percentages; only written when the device reports them (non-null).
	my $fl = $json->{state}->{fillingLevels};
	if (ref($fl) eq "HASH") {
		foreach my $k (qw(twinDosContainer1FillingLevel twinDosContainer2FillingLevel
		                  powerDiscFillingLevel saltFillingLevel rinseAidFillingLevel
		                  coalFilterSaturation fatFilterSaturation
		                  descalingCounter degreasingCounter milkCleaningCounter)) {
			readingsBulkUpdate($hash, $k, $fl->{$k}) if (defined($fl->{$k}));
		}
	}

	#eta & state
	my ($eta, $etaHR) = MAH_calculateETA($json->{state}->{remainingTime},
	                                     $json->{state}->{startTime},
	                                     $json->{state}->{status}->{value_raw});
	readingsBulkUpdate($hash, "eta",   $eta);
	readingsBulkUpdate($hash, "etaHR", $etaHR);
	readingsBulkUpdate($hash, "state", sprintf("%s (%s)",
	                   MAH_encUtf8($json->{state}->{status}->{value_localized}), $eta));

	readingsEndUpdate($hash, 1 );

	use strict "refs";

	MAH_autoPollFillingLevels($hash);

	return undef;
}

#------------------------------------------------------------------------------------------------------
# MAH_sendGetDeviceActionsRequest
#------------------------------------------------------------------------------------------------------
sub MAH_sendGetDeviceActionsRequest($)
{
	my ($hash) = @_;
	my $name = $hash->{NAME};

	my $deviceId = $hash->{DEVICE_ID};
	if ($deviceId eq "") {
		return "Please set deviceId first";
	}

	my $token = MAH_getAccessToken($hash);
	if ($token eq "") {
		return "Please authenticate first";
	}

	my $lang = AttrVal($name, "lang", "en");
	my $url = "https://api.mcs3.miele.com/v1/devices/${deviceId}/actions?language=${lang}";
	my $header = { "accept"        => "application/json; charset=utf-8",
	               "Authorization" => "Bearer " . $token };
	my ($err, $data) = HttpUtils_NonblockingGet({
		url         => $url,
		header      => $header,
		timeout     => 5,
		hash        => $hash,
		method      => "GET",
		callback    => \&MAH_onGetDeviceActionsReply,
	});
}
sub MAH_onGetDeviceActionsReply($$$)
{
	my ($param, $err, $data) = @_;
	my $hash = $param->{hash};
	my $name = $hash->{NAME};

	MAH_LogReply($hash, $param, $err, $data);

	if ($err) {
		MAH_Log($hash, 3, "Error: $err");
		return $err;
	}

	if ($param->{code} != 200) {
		MAH_Log($hash, 3, "Error: code != 200: $param->{code}");
		return;
	}

	MAH_updateActionReadings($hash, $data)
}

sub MAH_updateActionReadings($$)
{
	my ($hash, $data) = @_;
	my $name = $hash->{NAME};

	MAH_Log($hash, 5, "called");

	my $json = eval{decode_json($data)};
	if ($@) {
		MAH_Log($hash, 3, "JSON error while request: $@");
		return;
	}

	if (ref($json) ne "HASH") {
		MAH_Log($hash, 3, "got wrong message for $name: $json");
		return;
	}

	# {"code":500,"message":"There was an error processing your request. It has been logged (ID xx)."}
	if (exists($json->{code})) {
		MAH_Log($hash, 3, "got error code: $json");
		return;
	}

	# the "actions"-reply (from event-sourcing) might be in the 
	# form {"12345":<DATA>} instead of <DATA> so get rid of this indirection
	my $deviceId = $hash->{DEVICE_ID};
	if (exists($json->{$deviceId})) {
		MAH_Log($hash, 5, "dropping indirection for deviceId");
		$json = $json->{$deviceId};
	}

	no strict "refs";

	readingsBeginUpdate($hash);
	readingsBulkUpdate($hash, "actions_processAction",     join(",", @{$json->{processAction}}));
	readingsBulkUpdate($hash, "actions_light",             join(",", @{$json->{light}}));
	readingsBulkUpdate($hash, "actions_ambientLight",      join(",", @{$json->{ambientLight}})) if (ref($json->{ambientLight}) eq "ARRAY");
	readingsBulkUpdate($hash, "actions_startTime",         join(",", MAH_parseActionsStartTime($json->{startTime})));
	readingsBulkUpdate($hash, "actions_ventilationStep",   join(",", @{$json->{ventilationStep}}));
	readingsBulkUpdate($hash, "actions_programId",         join(",", @{$json->{programId}}));
	readingsBulkUpdate($hash, "actions_targetTemperature", MAH_parseActionsTargetTemperature($hash,$json->{targetTemperature}));
	readingsBulkUpdate($hash, "actions_deviceName",        $json->{deviceName});
	readingsBulkUpdate($hash, "actions_powerOff",          defined($json->{powerOff}) ? $json->{powerOff} : "0");
	readingsBulkUpdate($hash, "actions_powerOn",           defined($json->{powerOn})  ? $json->{powerOn}  : "0");
	readingsBulkUpdate($hash, "actions_colors",            join(",", @{$json->{colors}})) if (ref($json->{colors}) eq "ARRAY");
	readingsBulkUpdate($hash, "actions_modes",             join(",", @{$json->{modes}}));
	readingsEndUpdate($hash, 1 );

	use strict "refs";

	return undef;
}

#------------------------------------------------------------------------------------------------------
# format time from array
# "targetTemperature":[
# 	{"value_raw":600,"value_localized":6.0,"unit":"Celsius"},
# 	{"value_raw":-1800,"value_localized":-18.0,"unit":"Celsius"},
# 	{"value_raw":-32768,"value_localized":null,"unit":"Celsius"}],
# "temperature":[
# 	{"value_raw":593,"value_localized":5.93,"unit":"Celsius"},
# 	{"value_raw":-1800,"value_localized":-18.0,"unit":"Celsius"},
# 	{"value_raw":-32768,"value_localized":null,"unit":"Celsius"}],
#------------------------------------------------------------------------------------------------------
sub MAH_decodeTemperature($@)
{
	my ($hash, @temps) = @_;
	my $name = $hash->{NAME};

	my @retval;
	foreach my $t (@temps) {
		# -32768 is the Miele "not available" sentinel; value_localized can also be null
		if (defined($t->{value_raw}) && $t->{value_raw} != -32768
		    && defined($t->{value_localized})) {
			push(@retval, $t->{value_localized});
		}
	}

	return @retval;
}

#------------------------------------------------------------------------------------------------------
# parse the startTime from actions which is either [] or [[0,0],[23,59]]
#------------------------------------------------------------------------------------------------------
sub MAH_parseActionsStartTime($)
{
	my ($startTime) = @_;

	my @startTimeArray = @{$startTime};
	if (scalar(@startTimeArray) == 0) {
		return "";
	}

	if (scalar(@startTimeArray) == 2) {
		return MAH_formatTime(@{$startTimeArray[0]}) . "-" . MAH_formatTime(@{$startTimeArray[1]});
	}

	return "[?]";
}

#------------------------------------------------------------------------------------------------------
# parse the target temperature from actions
# [
#     {
#       "zone": 1,
#       "min": 1,
#       "max": 9
#     },
#     {
#       "zone": 2,
#       "min": -26,
#       "max": -16
#     }
# ]
#------------------------------------------------------------------------------------------------------
sub MAH_parseActionsTargetTemperature($$)
{
	my ($hash,$json) = @_;

	no strict "refs";

	my $retval = "";
	my @zones = @{$json};
	for (my $i = 0; $i < scalar(@zones); $i++) {
		my $zone = $zones[$i];
		$retval .= $zone->{zone} . "[" . $zone->{min} . "," . $zone->{max} . "] ";
	}

	use strict "refs";

	chop($retval); # remove trailing space
	return $retval;
}

#------------------------------------------------------------------------------------------------------
# calculate the estimated time of arrival (as HH:MM and as human readable version)
#------------------------------------------------------------------------------------------------------
sub MAH_calculateETA($$$)
{
	my ($remaining, $start, $statusRaw) = @_;

	# eta   = absolute end time of the program as HH:MM (always a point in time)
	# etaHR = "human readable" variant for displays:
	#         - running (5):  same as eta, but in the last 15 minutes the remaining
	#                         time "+H:MM" instead of the end time
	#         - delay (4):    same as eta (end time incl. start delay)
	#         - on/end (2/7): remaining time "+H:MM", or "Ende" if nothing remains
	#         - off/n.c.:     "-:-" for both

	# 1 = OFF
	# 2 = ON
	# 3 = PROGRAMMED
	# 4 = PROGRAMMED WAITING TO START
	# 5 = RUNNING
	# 6 = PAUSE
	# 7 = END PROGRAMMED
	# 8 = FAILURE
	# 9 = PROGRAMME INTERRUPTED
	# 10 = IDLE
	# 11 = RINSE HOLD
	# 12 = SERVICE
	# 13 = SUPERFREEZING
	# 14 = SUPERCOOLING
	# 15 = SUPERHEATING
	# 146 = SUPERCOOLING_SUPERFREEZING
	# 255 = NOT_CONNECTED

	my ($remainingHour, $remainingMinute) = @{$remaining};
	my ($startHour,     $startMinute)     = @{$start};

	return ("-:-", "-:-") if ($statusRaw == 1 || $statusRaw == 255); # Off

	# the API may send empty time arrays (e.g. status 3 "programmed" without a
	# chosen delay/duration yet), leaving these undef -> default to 0 so the
	# arithmetic below does not emit "uninitialized value" warnings.
	$remainingHour   = 0 if (!defined($remainingHour));
	$remainingMinute = 0 if (!defined($remainingMinute));
	$startHour       = 0 if (!defined($startHour));
	$startMinute     = 0 if (!defined($startMinute));

	my $startOffsetSecs = $startHour     * 3600 + $startMinute     * 60;
	my $remainingSecs   = $remainingHour * 3600 + $remainingMinute * 60;

	if ($statusRaw == 4) { # delay active
		my $eta   = POSIX::strftime("%H:%M", localtime(time + $startOffsetSecs + $remainingSecs));
		my $etaHR = $eta;
		return ($eta, $etaHR);
	}

	if ($statusRaw == 2 || $statusRaw == 7) { # On (but not running) or End
		my $eta   = POSIX::strftime("%H:%M", localtime(time + $remainingSecs)); # ignore startOffsetSecs here as this is very strange
		my $etaHR = "+" . MAH_formatTime($remainingHour, $remainingMinute);
		$etaHR = "Ende" if ($remainingHour == 0 && $remainingMinute == 0);
		return ($eta, $etaHR);
	}

	# if ($statusRaw == 5) { # In Betrieb
		my $eta   = POSIX::strftime("%H:%M", localtime(time + $remainingSecs)); # ignore startOffsetSecs here as this is very strange
		my $etaHR = $eta;

		# write remaining minutes in the last 15 minutes instead of
		$etaHR = "+" . MAH_formatTime($remainingHour, $remainingMinute) if ($remainingSecs <= 15 * 60);

		return ($eta, $etaHR);
	# }
	# return POSIX::strftime("%Y-%m-%d %H:%M", localtime(time + $offset));
}

#------------------------------------------------------------------------------------------------------
# format time from array
#------------------------------------------------------------------------------------------------------
sub MAH_formatTime(@)
{
	my ($hour, $minute) = @_;
	return sprintf("%d:%02d", defined($hour)   ? $hour   : 0,
	                          defined($minute) ? $minute : 0);
}

#------------------------------------------------------------------------------------------------------
# MAH_autocreate
#------------------------------------------------------------------------------------------------------
sub MAH_autocreate($)
{
	my ($hash) = @_;
	my $name = $hash->{NAME};

	my $devices = MAH_blockingGetAllDevicesRequest($hash);
	if (ref($devices) ne 'ARRAY') {
		readingsSingleUpdate($hash, "lastError", "autocreate failed: $devices", 1);
		return;
	}

	for my $d (@{$devices}) {
		my $deviceId = @{$d}[0];
		if (defined($modules{MieleAtHome}{defptr}{"deviceid_".$deviceId})) {
			MAH_Log($hash, 3, "autocreate - device with deviceId $deviceId already exists");
		} else {
			my $nameOfDevice = "Miele_${deviceId}";
			if (IsDevice($nameOfDevice)) {
				MAH_Log($hash, 3, "not autocreating device, as device with proposed name already exists (${nameOfDevice})");
			} else {
				CommandDefine(undef, "$nameOfDevice MieleAtHome ${deviceId}\@${name}");
				if (IsDevice($nameOfDevice)) {
					# return "Can't create, device $nameOfDevice already existing."
					# 	unless (IsDevice($nameOfDevice, "IPCAM"));

					CommandAttr(undef, $nameOfDevice." comment Auto-created by $name")
						unless (defined($attr{$nameOfDevice}{comment}));

					MAH_Log($hash, 3, "created device ${nameOfDevice}, with deviceId ${deviceId}");
				}
			}
		}
	}
}

#------------------------------------------------------------------------------------------------------
# MAH_encUtf8
#   undef-safe encode_utf8: older Encode.pm versions (e.g. perl 5.24) warn on
#   encode_utf8(undef), which happens for every field a device does not report
#   (light/batteryLevel on a washer). undef stays undef, like before.
#   No prototype on purpose (reload-safe).
#------------------------------------------------------------------------------------------------------
sub MAH_encUtf8
{
	my ($str) = @_;
	return undef if (!defined($str));
	return encode_utf8($str);
}

#------------------------------------------------------------------------------------------------------
# MAH_setError
# records a rejected 'set' in the "lastError" reading AND returns the message, so the reason
# is visible even when the caller (e.g. FTUI, a devStateIcon click) swallows the set return value.
#------------------------------------------------------------------------------------------------------
sub MAH_setError
{
	my ($hash, $msg) = @_;
	readingsSingleUpdate($hash, "lastError", $msg, 1);
	return $msg;
}

#------------------------------------------------------------------------------------------------------
# MAH_setPower
#------------------------------------------------------------------------------------------------------
sub MAH_setPower($$)
{
	my ($hash, $onOrOff) = @_;
	my $name = $hash->{NAME};

	if ($onOrOff eq "on") {
		return MAH_setError($hash, "power 'on' is currently not available") if (ReadingsNum($name, "actions_powerOn", 0) != 1);
		return MAH_setAction($hash, "powerOn", "true");
	} elsif ($onOrOff eq "off") {
		return MAH_setError($hash, "power 'off' is currently not available") if (ReadingsNum($name, "actions_powerOff", 0) != 1);
		return MAH_setAction($hash, "powerOff", "true");
	} else {
		return "use either 'on' or 'off'";
	}
}

#------------------------------------------------------------------------------------------------------
# MAH_setProcessAction
#------------------------------------------------------------------------------------------------------
sub MAH_setProcessAction($$)
{
	my ($hash, $processActionName) = @_;
	my $name = $hash->{NAME};

	my ($processActionId) = grep{ PROCESS_ACTIONS->{$_} eq $processActionName } keys %{PROCESS_ACTIONS()};
	if (!defined $processActionId) {
		return MAH_setError($hash, "invalid processAction: '${processActionName}'");
	}

	my @availableProcessActions = split(/,/, ReadingsVal($name, "actions_processAction", ""));
	if (! grep {$_ eq $processActionId} @availableProcessActions) {
		return MAH_setError($hash, "'${processActionName}' is currently not available");
	}

	return MAH_setAction($hash, "processAction", "${processActionId}");
}

#------------------------------------------------------------------------------------------------------
# MAH_setLight
#------------------------------------------------------------------------------------------------------
sub MAH_setLight($$)
{
	my ($hash, $lightActionName) = @_;
	my $name = $hash->{NAME};

	my ($lightActionId) = grep{ LIGHT_ACTIONS->{$_} eq $lightActionName } keys %{LIGHT_ACTIONS()};
	if (!defined $lightActionId) {
		return MAH_setError($hash, "invalid light action: '${lightActionName}'");
	}

	my @availableLightActions = split(/,/, ReadingsVal($name, "actions_light", ""));
	if (! grep {$_ eq $lightActionId} @availableLightActions) {
		return MAH_setError($hash, "'${lightActionName}' is currently not available");
	}

	return MAH_setAction($hash, "light", "${lightActionId}");
}

#------------------------------------------------------------------------------------------------------
# MAH_setAmbientLight (enable|disable via the "ambientLight" action, same ids as light)
#------------------------------------------------------------------------------------------------------
sub MAH_setAmbientLight($$)
{
	my ($hash, $actionName) = @_;
	my $name = $hash->{NAME};

	my ($actionId) = grep{ LIGHT_ACTIONS->{$_} eq $actionName } keys %{LIGHT_ACTIONS()};
	if (!defined $actionId) {
		return MAH_setError($hash, "invalid ambientLight action: '${actionName}'");
	}

	my @available = split(/,/, ReadingsVal($name, "actions_ambientLight", ""));
	if (! grep {$_ eq $actionId} @available) {
		return MAH_setError($hash, "'${actionName}' is currently not available");
	}

	return MAH_setAction($hash, "ambientLight", "${actionId}");
}

#------------------------------------------------------------------------------------------------------
# MAH_setMode
#------------------------------------------------------------------------------------------------------
sub MAH_setMode($$)
{
	my ($hash, $modeActionName) = @_;
	my $name = $hash->{NAME};

	my ($modeActionId) = grep{ MODE_ACTIONS->{$_} eq $modeActionName } keys %{MODE_ACTIONS()};
	if (!defined $modeActionId) {
		return MAH_setError($hash, "invalid mode action: '${modeActionName}'");
	}

	my @availableModeActions = split(/,/, ReadingsVal($name, "actions_modes", ""));
	if (! grep {$_ eq $modeActionId} @availableModeActions) {
		return MAH_setError($hash, "'${modeActionName}' is currently not available");
	}

	return MAH_setAction($hash, "modes", "${modeActionId}");
}

#------------------------------------------------------------------------------------------------------
# MAH_setDeviceName
# renames the appliance via the "deviceName" action (PUT /actions, body {"deviceName":"..."}).
# the capability reading "actions_deviceName" is a boolean (1 = renaming currently allowed).
# the value is a free-text string, so it is json-encoded for correct quoting/escaping.
#------------------------------------------------------------------------------------------------------
sub MAH_setDeviceName
{
	my ($hash, $deviceName) = @_;
	my $name = $hash->{NAME};

	if (ReadingsNum($name, "actions_deviceName", 0) != 1) {
		return MAH_setError($hash, "'deviceName' is currently not available");
	}

	# encode the whole body as a hashref -> {"deviceName":"<escaped text>"}.
	# (encode_json on a bare scalar is rejected by older JSON versions, so the
	# body is always built from a hashref, same as MAH_sendSetProgramRequest.)
	my $payload = encode_json({ deviceName => $deviceName });
	return MAH_sendSetActionRequest($hash, $payload);
}

#------------------------------------------------------------------------------------------------------
# MAH_setColors
# sets the ambient-light color via the "colors" action (PUT /actions, body {"colors":"..."}).
# accepts either a color name from the "actions_colors" capability list, or an rgb hex value
# (#RRGGBB). only hoods with ambient light expose this; the washing machine never does.
#------------------------------------------------------------------------------------------------------
sub MAH_setColors
{
	my ($hash, $color) = @_;
	my $name = $hash->{NAME};

	my @available = split(/,/, ReadingsVal($name, "actions_colors", ""));
	my $isHex     = ($color =~ /^#[0-9A-Fa-f]{6}$/);

	# a named color must be in the capability list; an rgb hex value is always allowed
	if (!$isHex && ! grep {$_ eq $color} @available) {
		return MAH_setError($hash, "'${color}' is currently not available (allowed: " . join(",", @available) . " or an #RRGGBB value)");
	}

	# encode the whole body as a hashref -> {"colors":"<name or #RRGGBB>"}.
	# (encode_json on a bare scalar is rejected by older JSON versions, so the
	# body is always built from a hashref, same as MAH_sendSetProgramRequest.)
	my $payload = encode_json({ colors => $color });
	return MAH_sendSetActionRequest($hash, $payload);
}

#------------------------------------------------------------------------------------------------------
# MAH_getProgramCommands
# builds the FHEMWEB dropdown value for 'set program' from the cached "programs" reading
# (filled by 'get programs'). Returns a comma-separated list of safe names, or "" if empty.
#------------------------------------------------------------------------------------------------------
sub MAH_getProgramCommands($)
{
	my ($hash) = @_;
	my $name = $hash->{NAME};

	my @entries = split(/,/, ReadingsVal($name, "programs", ""));
	my @names;
	foreach my $e (@entries) {
		# each entry is "id:SafeName"
		if ($e =~ /^([0-9]+):(.+)$/) {
			push(@names, $2);
		}
	}
	return join(",", @names);
}

#------------------------------------------------------------------------------------------------------
# MAH_setProgram
# selects a program via the dedicated PUT /v1/devices/{id}/programs endpoint.
# accepts either the numeric programId or a (safe) program name from the cached catalog,
# plus OPTIONAL "temperature <celsius>" and/or "duration <[h]h:mm>" (only used by ovens etc;
# a washing machine ignores them and just needs the programId).
#------------------------------------------------------------------------------------------------------
sub MAH_setProgram
{
	my ($hash, @args) = @_;
	my $name = $hash->{NAME};

	my $arg = shift(@args);
	my $programId;

	if ($arg =~ /^[0-9]+$/) {
		# numeric programId given directly
		$programId = $arg;
	} else {
		# resolve a (safe) name from the cached catalog reading "programs".
		# if the catalog is still empty, fetch it once on the fly (needs the
		# appliance to be on / remote-enabled, otherwise the API rejects it).
		if (ReadingsVal($name, "programs", "") eq "") {
			MAH_Log($hash, 4, "program catalog empty, fetching it once");
			MAH_blockingGetProgramsRequest($hash);
		}

		$programId = MAH_resolveProgramId($hash, $arg);
		if (!defined($programId)) {
			return MAH_setError($hash, "unknown program '${arg}'. run 'get $name programs' first (appliance must be on), then pick a listed name or use the numeric programId");
		}
	}

	# optional key/value pairs: temperature <celsius>, duration <[h]h:mm>
	my $temperature;
	my $duration;   # arrayref [h, m]
	while (@args) {
		my $key = shift(@args);
		my $val = shift(@args);
		if (!defined($val)) {
			return "missing value for '${key}'";
		}
		if ($key eq "temperature") {
			if ($val !~ /^-?[0-9]+$/) {
				return "invalid temperature '${val}', must be an integer (celsius)";
			}
			$temperature = $val;
		} elsif ($key eq "duration") {
			if ($val !~ /^([0-9]{1,2}):([0-9]{2})$/) {
				return "invalid duration '${val}', must be [h]h:mm";
			}
			$duration = [ int($1), int($2) ];
		} else {
			return "unknown option '${key}', expected 'temperature' or 'duration'";
		}
	}

	return MAH_sendSetProgramRequest($hash, $programId, $temperature, $duration);
}

#------------------------------------------------------------------------------------------------------
# MAH_resolveProgramId - map a (safe) program name from the cached catalog to its programId
#------------------------------------------------------------------------------------------------------
sub MAH_resolveProgramId($$)
{
	my ($hash, $wantedName) = @_;
	my $name = $hash->{NAME};

	my @entries = split(/,/, ReadingsVal($name, "programs", ""));
	foreach my $e (@entries) {
		if ($e =~ /^([0-9]+):(.+)$/) {
			return $1 if ($2 eq $wantedName);
		}
	}
	return undef;
}

#------------------------------------------------------------------------------------------------------
# MAH_sendSetProgramRequest
# PUT /v1/devices/{id}/programs
# body always has "programId":N; "temperature":C and "duration":[h,m] are added when given
# (oven etc). A washing machine only needs programId.
#------------------------------------------------------------------------------------------------------
sub MAH_sendSetProgramRequest
{
	my ($hash, $programId, $temperature, $duration) = @_;
	my $name = $hash->{NAME};

	MAH_Log($hash, 5, "called with programId $programId"
	        . (defined($temperature) ? ", temperature $temperature" : "")
	        . (defined($duration) ? ", duration @{$duration}" : ""));

	my $deviceId = $hash->{DEVICE_ID};
	if (!defined($deviceId) || $deviceId eq "") {
		return "Please set deviceId first";
	}

	my $token = MAH_getAccessToken($hash);
	if ($token eq "") {
		return "Please authenticate first";
	}

	# build the body. programId is mandatory and always an integer.
	my %body = ( programId => int($programId) );
	$body{temperature} = int($temperature)           if (defined($temperature));
	$body{duration}    = [ int($duration->[0]), int($duration->[1]) ] if (defined($duration));
	my $payload = encode_json(\%body);

	my $url = "https://api.mcs3.miele.com/v1/devices/${deviceId}/programs";
	my $header = { "accept"        => "*/*",
	               "Content-Type"  => "application/json",
	               "Authorization" => "Bearer " . $token };
	my ($err, $reply) = HttpUtils_NonblockingGet({
		url         => $url,
		header      => $header,
		timeout     => 30,
		hash        => $hash,
		method      => "PUT",
		data        => $payload,
		callback    => \&MAH_onSetActionReply,
	});

	return undef;
}

#------------------------------------------------------------------------------------------------------
# MAH_setTargetTemperature
#------------------------------------------------------------------------------------------------------
sub MAH_setTargetTemperature($$$)
{
	my ($hash, $zone, $temp) = @_;
	my $name = $hash->{NAME};

	my @availableTargetTemperatures = split(/ /, ReadingsVal($name, "actions_targetTemperature", ""));
	foreach my $targetTemperature (@availableTargetTemperatures) {
		if ($targetTemperature =~ /^([0-9]+)\[(-?[0-9]+),(-?[0-9]+)\]$/) {
			if ($1 eq $zone) {
				if ($2 <= int($temp) && int($temp) <= $3) {
					return MAH_setAction($hash, "targetTemperature", "[{\"zone\": $zone, \"value\": $temp}]");
				} else {
					return "temperature for zone ${zone} out of range, must be between ${2} and ${3}";
				}
			}
		}
	}

	return "zone ${zone} not setable";
}

#------------------------------------------------------------------------------------------------------
# MAH_setVentilationStep
#------------------------------------------------------------------------------------------------------
sub MAH_setVentilationStep($$)
{
	my ($hash, $ventilationStepName) = @_;
	my $name = $hash->{NAME};

	my ($ventilationStepId) = grep{ VENTILATION_STEPS->{$_} eq $ventilationStepName } keys %{VENTILATION_STEPS()};
	if (!defined $ventilationStepId) {
		return MAH_setError($hash, "invalid ventilation step: '${ventilationStepName}'");
	}

	my @availableVentilationStepIds = split(/,/, ReadingsVal($name, "actions_ventilationStep", ""));
	if (! grep {$_ eq $ventilationStepId} @availableVentilationStepIds) {
		return MAH_setError($hash, "'${ventilationStepName}' is currently not available");
	}

	return MAH_setAction($hash, "ventilationStep", "${ventilationStepId}");
}

#------------------------------------------------------------------------------------------------------
# MAH_setStartTime
#------------------------------------------------------------------------------------------------------
sub MAH_setStartTime($$)
{
	my ($hash, $startTimeString) = @_;
	my $name = $hash->{NAME};

	if ($startTimeString !~ m/^[0-9]{1,2}:[0-9]{2}$/) {
		return "invalid startTime format: '${startTimeString}', offset must be [h]h:mm";
	}

	if (ReadingsNum($name, "actions_startTime", 0) != 1) {
		return "'startTime' is currently not setable";
	}

	$startTimeString =~ s/:/,/;
	return MAH_setAction($hash, "startTime", "[${startTimeString}]");
}

#------------------------------------------------------------------------------------------------------
# MAH_setAction
#------------------------------------------------------------------------------------------------------
sub MAH_setAction($$$)
{
	my ($hash, $action, $value) = @_;

	my $actionJson = "{\"$action\":$value}";
	return MAH_sendSetActionRequest($hash, $actionJson);
}

#------------------------------------------------------------------------------------------------------
# MAH_sendSetActionRequest, $action needs to be the json-encoded action like »{"powerOn":true}«
#------------------------------------------------------------------------------------------------------
sub MAH_sendSetActionRequest($$)
{
	my ($hash, $action) = @_;
	my $name = $hash->{NAME};

	MAH_Log($hash, 5, "called with action $action");

	my $deviceId = $hash->{DEVICE_ID};
	if ($deviceId eq "") {
		return "Please set deviceId first";
	}

	my $token = MAH_getAccessToken($hash);
	if ($token eq "") {
		return "Please authenticate first";
	}

	my $url = "https://api.mcs3.miele.com/v1/devices/${deviceId}/actions";
	my $header = { "accept"        => "*/*",
	               "Content-Type"  => "application/json",
	               "Authorization" => "Bearer " . $token };
	my ($err, $reply) = HttpUtils_NonblockingGet({
		url         => $url,
		header      => $header,
		timeout     => 30, # this somethimes takes soooome time
		hash        => $hash,
		method      => "PUT",
		data        => $action,
		callback    => \&MAH_onSetActionReply,
	});

	return undef;
}
#------------------------------------------------------------------------------------------------------
sub MAH_onSetActionReply($$$)
{
	my ($param, $err, $data) = @_;
	my $hash = $param->{hash};
	my $name = $hash->{NAME};

	MAH_LogReply($hash, $param, $err, $data);

	if ($err) {
		MAH_Log($hash, 3, "Error: $err");
		return $err;
	}

	# it generally takes some time for the API to react to changes
	InternalTimer(gettimeofday()+5, "MAH_sendGetDeviceActionsRequest", $hash);
}

#------------------------------------------------------------------------------------------------------
# * if it is a duplicate instance -> bah
# * if disabled -> ...
#------------------------------------------------------------------------------------------------------
sub MAH_isDisabled($)
{
	my ($hash) = @_;
	return $hash->{DUPLICATE_INSTANCE} ||
	       AttrVal($hash->{NAME}, "disable", "") ||
	       IsDisabled($hash->{NAME});
}

#------------------------------------------------------------------------------------------------------
# MAH_hasLoginCredentials
#------------------------------------------------------------------------------------------------------
sub MAH_hasLoginCredentials($)
{
	my ($hash) = @_;

	return 0 unless (defined(MAH_getClientId($hash)));
	return 0 unless (defined(MAH_getLogin($hash)));
	return 0 unless (defined(MAH_getPassword($hash)));
	return 0 unless (defined(MAH_getClientSecret($hash)));
	return 1;
}

#------------------------------------------------------------------------------------------------------
# MAH_getClientId(), MAH_getLogin(), MAH_getPassword(), MAH_getClientSecret()
#------------------------------------------------------------------------------------------------------
sub MAH_getClientId($); # workaround for perl warning
sub MAH_getClientId($)
{
	my ($hash) = @_;

	my $retval = AttrVal($hash->{NAME}, "clientId", "");
	return $retval if ($retval ne "");

	my $iohash = MAH_getIODevHash($hash);
	return MAH_getClientId($iohash) if (defined($iohash));

	return undef;
}
sub MAH_getLogin($); # workaround for perl warning
sub MAH_getLogin($)
{
	my ($hash) = @_;

	my $retval = AttrVal($hash->{NAME}, "login", "");
	return $retval if ($retval ne "");

	my $iohash = MAH_getIODevHash($hash);
	return MAH_getLogin($iohash) if (defined($iohash));

	return undef;
}
sub MAH_getPassword($); # workaround for perl warning
sub MAH_getPassword($)
{
	my ($hash) = @_;

	my $retval = MAH_loadPassword($hash);
	return $retval if (defined($retval));

	my $iohash = MAH_getIODevHash($hash);
	return MAH_getPassword($iohash) if (defined($iohash));

	return undef;
}
sub MAH_getClientSecret($); # workaround for perl warning
sub MAH_getClientSecret($)
{
	my ($hash) = @_;

	my $retval = MAH_loadClientSecret($hash);
	return $retval if (defined($retval));

	my $iohash = MAH_getIODevHash($hash);
	return MAH_getClientSecret($iohash) if (defined($iohash));

	return undef;
}
sub MAH_getAccessToken($); # workaround for perl warning
sub MAH_getAccessToken($)
{
	my ($hash) = @_;

	# try to find token
	my $accessToken = MAH_getAccessTokenPrivate($hash);
	if ($accessToken ne "") {
		my $secs = MAH_getRemainingTokenLifetime($hash);
		MAH_Log($hash, 4, "found local token with remaining lifetime of ${secs} seconds");
		MAH_refreshAccessToken($hash) if ($secs < 24 * 60 * 60);
		return $accessToken           if ($secs > 0);
	}

	# if we could not find a token, refrehs it async
	MAH_refreshAccessToken($hash);

	return "";
}
sub MAH_getAccessTokenPrivate($); # workaround for perl warning
sub MAH_getAccessTokenPrivate($)
{
	my ($hash) = @_;

	# try to find local token
	if (defined($hash->{OAUTH2_ACCESS_TOKEN})) {
		return $hash->{OAUTH2_ACCESS_TOKEN};
	}

	# try to find token in IODev
	my $iohash = MAH_getIODevHash($hash);
	return MAH_getAccessTokenPrivate($iohash) if (defined($iohash));

	return "";
}
sub MAH_getRefreshTokenPrivate($); # workaround for perl warning
sub MAH_getRefreshTokenPrivate($)
{
	my ($hash) = @_;

	# try to find local token
	if (defined($hash->{OAUTH2_REFRESH_TOKEN})) {
		return $hash->{OAUTH2_REFRESH_TOKEN};
	}

	# try to find token in IODev
	my $iohash = MAH_getIODevHash($hash);
	return MAH_getRefreshTokenPrivate($iohash) if (defined($iohash));

	return "";
}
sub MAH_getRemainingTokenLifetime($); # workaround for perl warning
sub MAH_getRemainingTokenLifetime($)
{
	my ($hash) = @_;

	if (defined($hash->{OAUTH2_EXPIRES_AT})) {
		my $secs = time_str2num($hash->{OAUTH2_EXPIRES_AT}) - time;
		return $secs;
	}

	# try to find token in IODev
	my $iohash = MAH_getIODevHash($hash);
	return MAH_getRemainingTokenLifetime($iohash) if (defined($iohash));

	return 0;
}


#------------------------------------------------------------------------------------------------------
# MAH_getIODevHash
#------------------------------------------------------------------------------------------------------
sub MAH_getIODevHash($)
{
	my ($hash) = @_;

	return undef unless (defined($hash->{IODevName}));
	return undef unless (defined($defs{$hash->{IODevName}}));
	return $defs{$hash->{IODevName}};
}

#------------------------------------------------------------------------------------------------------
# Util: clientSecret
#------------------------------------------------------------------------------------------------------
sub MAH_saveClientSecret($$)
{
	my ($hash,$clientSecret) = @_;
	return MAH_setKeyValue($hash, "clientSecret", $clientSecret);
}
sub MAH_loadClientSecret($)
{
	my ($hash) = @_;
	return MAH_getKeyValue($hash, "clientSecret");
}
sub MAH_renameClientSecret($$$)
{
	my ($newHash,$oldName,$newName) = @_;
	MAH_renameKeyValue($newHash, $oldName, $newName, "clientSecret");
}
sub MAH_deleteClientSecret($)
{
	my ($hash) = @_;
	return MAH_deleteKeyValue($hash, "clientSecret");
}

#------------------------------------------------------------------------------------------------------
# Util: password
#------------------------------------------------------------------------------------------------------
sub MAH_savePassword($$)
{
	my ($hash,$password) = @_;
	return MAH_setKeyValue($hash, "passwd", $password);
}
sub MAH_loadPassword($)
{
	my ($hash) = @_;
	return MAH_getKeyValue($hash, "passwd");
}
sub MAH_renamePassword($$$)
{
	my ($newHash,$oldName,$newName) = @_;
	MAH_renameKeyValue($newHash, $oldName, $newName, "passwd");
}
sub MAH_deletePassword($)
{
	my ($hash) = @_;
	return MAH_deleteKeyValue($hash, "passwd");
}

#------------------------------------------------------------------------------------------------------
# Util: oauth2 credentials
#------------------------------------------------------------------------------------------------------
sub MAH_saveOAuth2Credentials($)
{
	my ($hash) = @_;

	MAH_setKeyValue($hash, "OAUTH2_ACCESS_TOKEN",  $hash->{OAUTH2_ACCESS_TOKEN});
	MAH_setKeyValue($hash, "OAUTH2_REFRESH_TOKEN", $hash->{OAUTH2_REFRESH_TOKEN});
	MAH_setKeyValue($hash, "OAUTH2_EXPIRES_IN",    $hash->{OAUTH2_EXPIRES_IN});
	MAH_setKeyValue($hash, "OAUTH2_EXPIRES_AT",    $hash->{OAUTH2_EXPIRES_AT});
}
sub MAH_restoreOAuth2Credentials($)
{
	my ($hash) = @_;

	my $v = MAH_getKeyValue($hash, "OAUTH2_ACCESS_TOKEN");
	if (defined($v) && !defined($hash->{OAUTH2_ACCESS_TOKEN})) {
		$hash->{OAUTH2_ACCESS_TOKEN} = $v;
	}

	$v = MAH_getKeyValue($hash, "OAUTH2_REFRESH_TOKEN");
	if (defined($v) && !defined($hash->{OAUTH2_REFRESH_TOKEN})) {
		$hash->{OAUTH2_REFRESH_TOKEN} = $v;
	}

	$v = MAH_getKeyValue($hash, "OAUTH2_EXPIRES_IN");
	if (defined($v) && !defined($hash->{OAUTH2_EXPIRES_IN})) {
		$hash->{OAUTH2_EXPIRES_IN} = $v;
	}

	$v = MAH_getKeyValue($hash, "OAUTH2_EXPIRES_AT");
	if (defined($v) && !defined($hash->{OAUTH2_EXPIRES_AT})) {
		$hash->{OAUTH2_EXPIRES_AT} = $v;
	}
}
sub MAH_renameOAuth2Credentials($$$)
{
	my ($newHash,$oldName,$newName) = @_;
	MAH_renameKeyValue($newHash, $oldName, $newName, "OAUTH2_ACCESS_TOKEN");
	MAH_renameKeyValue($newHash, $oldName, $newName, "OAUTH2_REFRESH_TOKEN");
	MAH_renameKeyValue($newHash, $oldName, $newName, "OAUTH2_EXPIRES_IN");
	MAH_renameKeyValue($newHash, $oldName, $newName, "OAUTH2_EXPIRES_AT");
}
sub MAH_deleteOAuth2Credentials($)
{
	my ($hash) = @_;
	MAH_deleteKeyValue($hash, "OAUTH2_ACCESS_TOKEN");
	MAH_deleteKeyValue($hash, "OAUTH2_REFRESH_TOKEN");
	MAH_deleteKeyValue($hash, "OAUTH2_EXPIRES_IN");
	MAH_deleteKeyValue($hash, "OAUTH2_EXPIRES_AT");
}

#------------------------------------------------------------------------------------------------------
# Util: MAH_setKeyValue
#------------------------------------------------------------------------------------------------------
sub MAH_setKeyValue($$$)
{
	my ($hash,$subkey,$value) = @_;
	my $type = $hash->{TYPE};
	my $name = $hash->{NAME};

	my $key = "${type}_${name}_${subkey}";

	# always prepend passwords with '=' to allow to upgrade from having no
	# base64 encoding to using base64. decode_base64() ignores everything
	# after the '=' so if we try to decode a not decoded password (starting
	# with '='), this will result in an empty value which can be detected.
	$value = "=" . $value;

	# base64 encode if possible
	$value = encode_base64($value,'') if ($MAH_hasMimeBase64);

	my $err = setKeyValue($key, $value);
	MAH_Log($hash, 3, "Error when setting $key: $err") if ($err);
	return $err;
}

#------------------------------------------------------------------------------------------------------
# Util: MAH_getKeyValue
#------------------------------------------------------------------------------------------------------
sub MAH_getKeyValue($$)
{
	my ($hash,$subkey) = @_;
	my $type = $hash->{TYPE};
	my $name = $hash->{NAME};

	my $key = "${type}_${name}_${subkey}";
	my ($err, $value) = getKeyValue($key);

	# error
	if ($err) {
		MAH_Log($hash, 3, "Error when fetching $key: $err");
		return undef;
	}

	# no value found
	return undef unless (defined($value));

	my $retval = $value;
	if ($MAH_hasMimeBase64) {
		# try to base64-decode the retval.
		$retval = decode_base64($value);

		# if it is empty, it was not encoded (as decode_base64() ignores everything
		# after our initial '=')
		$retval = $value if ($retval eq "");
	}

	# our retval is always stored with a leading '='
	if ($retval !~ /^=.*/) {
		MAH_Log($hash, 3, "failed to fetch retval: $retval");
		return undef;
	}

	# remove the leading '=' which was added in MAH_setBasicAuth()
	return substr($retval, 1);
}

#------------------------------------------------------------------------------------------------------
# Util: MAH_renameKeyValue
#------------------------------------------------------------------------------------------------------
sub MAH_renameKeyValue($$$$)
{
	my ($newHash,$oldName,$newName,$subkey) = @_;
	my $type = $newHash->{TYPE};

	my $oldKey = "${type}_${oldName}_${subkey}";
	my $newKey = "${type}_${newName}_${subkey}";

	my ($err, $data) = getKeyValue($oldKey);
	return undef unless(defined($data));

	setKeyValue($newKey, $data);
	setKeyValue($oldKey, undef);
}

#------------------------------------------------------------------------------------------------------
# Util: MAH_deleteKeyValue
#------------------------------------------------------------------------------------------------------
sub MAH_deleteKeyValue($$)
{
	my ($hash,$subkey) = @_;
	my $type = $hash->{TYPE};
	my $name = $hash->{NAME};

	my $key = "${type}_${name}_${subkey}";
	my $err = setKeyValue($key, undef);
}

#------------------------------------------------------------------------------------------------------
# Util: Log replys of network requests
#------------------------------------------------------------------------------------------------------
sub MAH_LogReply($$$$)
{
	my ($hash, $param, $err, $data) = @_;
	my $logLevel = 5;

	# prevent warnings with uninitialized variables
	my $logMessage = "received reply";
	$logMessage   .= ", err:$err" if ($err);
	$logMessage   .= ", code:$param->{code}" if ($param && defined($param->{code}));
	$logMessage   .= ", headers:$param->{httpheader}" if ($param && defined($param->{httpheader}));
	$logMessage   .= ", data:$data" if ($data);

	my $line       = ( caller(0) )[2];
	my $modAndSub  = ( caller(1) )[3];
	my $subroutine = ( split(':', $modAndSub) )[2];

	MAH_LogPrivate($hash, $logLevel, $logMessage, $line, $subroutine);
}

#------------------------------------------------------------------------------------------------------
# Util: Log
#------------------------------------------------------------------------------------------------------
sub MAH_Log($$$)
{
	my ($hash, $logLevel, $logMessage) = @_;
	my $line       = ( caller(0) )[2];
	my $modAndSub  = ( caller(1) )[3];
	my $subroutine = ( split(':', $modAndSub) )[2];

	MAH_LogPrivate($hash, $logLevel, $logMessage, $line, $subroutine);
}

#------------------------------------------------------------------------------------------------------
# Util: LogPrivates
#------------------------------------------------------------------------------------------------------
sub MAH_LogPrivate($$$$$)
{
	my ($hash, $logLevel, $logMessage, $line, $subroutine) = @_;
	my $name = ( ref($hash) eq "HASH" ) ? $hash->{NAME} : "MieleAtHome";

	# replace non-printable characters by "<xx>"
	$logMessage =~ s/([\x{00}-\x{1f}\x{7f}-\x{7fffffff}])/'<'.unpack('(H2)',$1).'>'/ge;

	Log3($hash, $logLevel, "${name} (MieleAtHome::${subroutine}:${line}) " . $logMessage);
	#Log3($hash, $logLevel, "${name} (MieleAtHome::${subroutine}:${line}) Stack was: " . MAH_getStacktrace());
}

#------------------------------------------------------------------------------------------------------
# Util: returns a stacktrace as a string (for debbugging)
#------------------------------------------------------------------------------------------------------
sub MAH_getStacktrace()
{
	my ($package, $filename, $line, $subroutine, $hasargs, $wantarray, $evaltext, $is_require, $hints, $bitmask, $hinthash);
	my $i = 2; # skip MAH_getStacktrace() and MAH_Log()
	my @r;
	my $retval = "";
	while (@r = caller($i)) {
		($package, $filename, $line, $subroutine, $hasargs, $wantarray, $evaltext, $is_require, $hints, $bitmask, $hinthash) = @r;
		$subroutine = ( split( ':', $subroutine ) )[2];
		$retval = "->${line}:${subroutine}${retval}";
		$i++;
	}
	return $retval;
}


# must be last
1;


=pod
=item device
=item summary    Module to control Miele@home-devices via their 3rd party API
=item summary_DE Modul zur Steuerung von Miele@home-Geräten mittels 3rd Party API

=begin html

<a id="MieleAtHome"></a>
<h3>MieleAtHome</h3>
<ul>
	<u><b>MieleAtHome - Controls Miele@home Devices</b></u><br>
	<br>
	<b>About</b><br>
	<br> 
	The MieleAtHome module uses the Miele 3rd Party Cloud API. You need a Miele Developer Account to use it! See below for details.<br>
	To use the MieleAtHome module you first have to define a device which will act als shared provider for your credentials. When this one is set up, you can use the <code>autocreate</code>-feature to create devices for your appliances.<br>
	<br>
	<b>Miele Developer Account:</b><br>
	<br>
	To use this module you need to register as a developer at <a href="https://www.miele.com/f/com/en/register_api.aspx">https://www.miele.com/f/com/en/register_api.aspx</a>. After you successfully registered, you will receive a <i>clientId</i> and a <i>clientSecret</i> which you'll need to configure in your <code>&lt;gateway&gt;</code>-device.<br>
	<br>
	<a id="MieleAtHome-define"></a>
	<b>Define</b><br>
	<br>
	<u>(1) Setup gateway:</u><br>
	<code>define &lt;gateway&gt; MieleAtHome</code><br>
	<br>
	<u>(2a) Autocreate devices:</u><br>
	<code>set &lt;gateway&gt; autocreate</code><br>
	<br>
	<u>(2b) Manually create devices:</u><br>
	<code>define &lt;MieleDevice&gt; MieleAtHome &lt;DeviceId&gt;@&lt;gateway&gt; [Interval]</code><br>
	<br>
	<b>Example</b><br>
	<br>
	<u>(1) Setup gateway:</u><br>
	<code>define MieleConnection MieleAtHome</code><br>
	<code>attr MieleConnection login mylogin@example.com</code><br>
	<code>attr MieleConnection clientId xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx</code><br>
	<code>set  MieleConnection password mypassword</code><br>
	<code>set  MieleConnection clientSecret yyyyyyyyyyyyyyyyyyyy</code><br>
	<br>
	This instance (MieleConnection) will be used to share the credentials. You have to set the attributes <i>login</i> and <i>clientId</i>. Then you have to set <i>password</i> and <i>clientSecret</i> via <code>set MieleConnection</code>-command.<br>
	<br>
	<u>(2a) Autocreate devices:</u><br>
	<code>set MieleConnection autocreate</code><br>
	<br>
	This will create a device called <code>Miele_xxxxxxxxxxxxx</code>. You can rename autocreated devices afterwards.<br>
	<br>
	<u>(2b) Manually create devices:</u><br>
	<code>define Waschmaschine MieleAtHome 000123456789@MieleConnection 120</code><br>
	<br>
	This statement creates the instance of your specific Miele@home appliance with the name Waschmaschine and the DeviceId 000123456789 and a refresh-interval of 120 seconds. The interval is optional, its default is 120 seconds.<br>
	<br>
	<b>Remote starting appliences</b><br>
	<br>
	Appliences like wasching mashines can be started remotely via FHEM, but this is rather unintuitive:<br>
	Therefore the user loads the applience, selects a start or end time within the next 24 hours and presses the start button. The applience then waits for a "remote start" and can be started by FHEM before the start or end time has elapsed. If this is not received within the specified start or end time, it starts itself to be ready in time. <br>
	<br>

<!--
	<a name="MieleAtHomereadings"></a>
	<b>Readings</b>
	<ul>
		<li>
			<i>event</i><br>
			contains the last event that was triggered by the ALP-600. (<code>motion</code> or <code>ring</code>).
		</li>
		<li>
			<i>motion</i><br>
			the timestamp of the last <code>motion</code> event triggered by the ALP-600.
		</li>
		<li>
			<i>ping</i><br>
			The ping status of the ALP-600 (<code>disabled</code>, <code>ok</code> or <code>unreachable</code>).
		</li>
		<li>
			<i>ring</i><br>
			the timestamp of the last <code>ring</code> event triggered by the ALP-600.
		</li>
	</ul>
	<br>

		<li><a name="altitude"></a>
			<dt><code><b>attr</b> &lt;name&gt; <b>altitude </b>&lt;<b>height</b>&gt;</code></dt>
			Specifies the mean sea level in meters. Default is 0. Used to calculate the <code>pressureRel_calculated</code>-reading. If unset, the altitude from global is used.
		</li>

-->
	<a id="MieleAtHome-set"></a>
	<b>Set</b>
	<ul>
		<li><a id="MieleAtHome-set-autocreate"></a>
			<dt><code><b>autocreate</b></code></dt>
			autocreate fhem-devices for each Miele@home appliance found in your account. Needs <i>login</i>, <i>clientId</i>, <i>password</i> and <i>clientSecret</i> to be configured properly. Only available for the gateway device.
		</li>
		<li><a id="MieleAtHome-set-clientSecret"></a>
			<dt><code><b>clientSecret &lt;secret&gt;</b></code></dt>
			sets the <i>clientSecret</i> of your Miele@home-developer Account and stores it in a file (base64-encoded if you have MIME::Base64 installed).
		</li>
		<li><a id="MieleAtHome-set-colors"></a>
			<dt><code><b>colors &lt;name|#RRGGBB&gt;</b></code></dt>
			set the color of the lighting, only for appliances with colored lighting (e.g. hoods). The allowed colors are reported by Miele in the reading <i>actions_colors</i>. only available depending on the type and state of your appliance.
		</li>
		<li><a id="MieleAtHome-set-deviceName"></a>
			<dt><code><b>deviceName &lt;text&gt;</b></code></dt>
			set the name of the appliance, as also shown in the Miele app. only available depending on the type and state of your appliance.
		</li>
		<li><a id="MieleAtHome-set-light"></a>
			<dt><code><b>light [enable|disable]</b></code></dt>
			enable/disable the light of your device. only available depending on the type and state of your appliance.
		</li>
		<li><a id="MieleAtHome-set-ambientLight"></a>
			<dt><code><b>ambientLight [enable|disable]</b></code></dt>
			enable/disable the ambient light of your device (e.g. hoods, fridges). only available depending on the type and state of your appliance.
		</li>
		<li><a id="MieleAtHome-set-mode"></a>
			<dt><code><b>mode &lt;mode&gt;</b></code></dt>
			set the <i>mode</i> of your applience. can be either <i>sabbathMode</i> or <i>normalOperationMode</i>.
		</li>
		<li><a id="MieleAtHome-set-on"></a>
			<dt><code><b>on</b></code></dt>
			power up your device. only available depending on the type and state of your appliance.
		</li>
		<li><a id="MieleAtHome-set-off"></a>
			<dt><code><b>off</b></code></dt>
			power off your device. only available depending on the type and state of your appliance.
		</li>
		<li><a id="MieleAtHome-set-password"></a>
			<dt><code><b>password &lt;pass&gt;</b></code></dt>
			set the <i>password</i> of your Miele@home Account and stores it in a file (base64-encoded if you have MIME::Base64 installed).
		</li>
		<li><a id="MieleAtHome-set-pause"></a>
			<dt><code><b>pause</b></code></dt>
			pause your device. only available depending on the type and state of your appliance.
		</li>
		<li><a id="MieleAtHome-set-start"></a>
			<dt><code><b>start</b></code></dt>
			start your device. only available depending on the type and state of your appliance.
		</li>
		<li><a id="MieleAtHome-set-startTime"></a>
			<dt><code><b>startTime &lt;[H]H:MM&gt;</b></code></dt>
			modify the start time of your device relative from current time. only available depending on the type and state of your appliance.
		</li>
		<li><a id="MieleAtHome-set-stop"></a>
			<dt><code><b>stop</b></code></dt>
			stop your device. only available depending on the type and state of your appliance.
		</li>
		<li><a id="MieleAtHome-set-startSuperFreezing"></a>
			<dt><code><b>startSuperFreezing</b></code></dt>
			start super freezing your device. only available depending on the type and state of your appliance.
		</li>
		<li><a id="MieleAtHome-set-stopSuperFreezing"></a>
			<dt><code><b>stopSuperFreezing</b></code></dt>
			stop super freezing your device. only available depending on the type and state of your appliance.
		</li>
		<li><a id="MieleAtHome-set-startSuperCooling"></a>
			<dt><code><b>startSuperCooling</b></code></dt>
			start super cooling your device. only available depending on the type and state of your appliance.
		</li>
		<li><a id="MieleAtHome-set-stopSuperCooling"></a>
			<dt><code><b>stopSuperCooling</b></code></dt>
			stop super cooling your device. only available depending on the type and state of your appliance.
		</li>
		<li><a id="MieleAtHome-set-targetTemperature"></a>
			<dt><code><b>targetTemperature_zoneN &lt;temp&gt;</b></code></dt>
			set the <i>targetTemperature</i> of zone <i>N</i> of your applience. The available temperature-range is determined by the Miele-API.
		</li>
		<li><a id="MieleAtHome-set-program"></a>
			<dt><code><b>program &lt;programId|name&gt; [temperature &lt;celsius&gt;] [duration &lt;[h]h:mm&gt;]</b></code></dt>
			select a program on the device via the Miele <code>PUT /programs</code> endpoint. Accepts either the numeric <i>programId</i> or a program name as listed by <code>get programs</code> (spaces in names are shown as <code>_</code>); if the catalog is still empty it is fetched once automatically (the appliance must be on). The optional <i>temperature</i> (integer, celsius) and <i>duration</i> ([h]h:mm) are only honoured by appliances that support them (e.g. ovens); a washing machine ignores them and only needs the programId. only available depending on the type and state of your appliance.
		</li>
		<li><a id="MieleAtHome-set-update"></a>
			<dt><code><b>update</b></code></dt>
			instantly update all readings.
		</li>
		<li><a id="MieleAtHome-set-ventilationStep"></a>
			<dt><code><b>ventilationStep [Step1|Step2|Step3|Step4]</b></code></dt>
			set the ventilation step of your device. only available depending on the type and state of your appliance.
		</li>
	</ul>
	<br>

	<a id="MieleAtHome-get"></a>
	<b>Get</b>
	<ul>
		<li><a id="MieleAtHome-get-listDevices"></a>
			<dt><code><b>listDevices</b></code></dt>
			lists the devices associated with your Miele@home-account. Needs <i>login</i>, <i>clientId</i>, <i>password</i> and <i>clientSecret</i> to be configured properly.
		</li>
		<li><a id="MieleAtHome-get-programs"></a>
			<dt><code><b>programs</b></code></dt>
			queries the currently available programs of the device (Miele <code>GET /programs</code>) and stores them in the reading <i>programs</i> as <code>id:Name,...</code>. The returned list and the reading are used to populate the <code>set program</code> selection.
		</li>
		<li><a id="MieleAtHome-get-failureDetails"></a>
			<dt><code><b>failureDetails</b></code></dt>
			queries the details of the failure the appliance currently reports (Miele <code>GET /failureDetails</code>, error number and text) and stores them in the reading <i>failureDetails</i>. Details only exist while the appliance signals a failure (reading <i>signalFailure</i> = 1); otherwise the result is <code>no failures reported</code> and the reading is set to <code>none</code>. Some appliances answer with a plain text instead (e.g. "Keine Fehlerinformationen vorhanden"), which is taken over as is.
		</li>
		<li><a id="MieleAtHome-get-fillingLevels"></a>
			<dt><code><b>fillingLevels</b></code></dt>
			queries the filling levels of the consumables (Miele <code>GET /fillingLevels</code>), e.g. TwinDos containers of washing machines (<i>twinDosContainer1FillingLevel</i>, <i>twinDosContainer2FillingLevel</i>), salt, rinse aid and PowerDisk of dishwashers, filter saturation of hoods or care counters of coffee machines, in percent. Only values the appliance reports are written as readings; Miele often reports none (null), e.g. while the appliance is off, then the last known reading is kept. While the appliance is on they are also requested automatically, see attribute <i>fillingLevelsInterval</i>.
		</li>
		<li><a id="MieleAtHome-get-lastUsedPrograms"></a>
			<dt><code><b>lastUsedPrograms</b></code></dt>
			queries the up to five most recently executed programs (Miele <code>GET /lastUsedPrograms</code>), newest first. Works even while the appliance is offline (values are persisted server-side). Each entry is stored as reading <i>lastProgram_N</i> (program name, start/end time, energy and water consumption), plus <i>lastProgram_count</i>. Consumption values are calculated, not measured, and require EcoFeedback support and appliance statistics consent in the Miele app.
		</li>
	</ul>
	<br>

	<a id="MieleAtHome-attr"></a>
	<b>Attributes</b>
	<ul>
		<li><a id="MieleAtHome-attr-api"></a>
			<dt><code><b>api [poll|event]</b></code></dt>
			set to <i>poll</i> if you want FHEM to repeatedly poll the Miele server for updates. Set to <i>event</i> if you want to have a keepalive-connection to the Miele server. With <i>event</i>, updates are received as soon as they are updated on the Miele server. With <i>poll</i> updates are only received in the configured interval. <br><i>poll</i> is the current default but the default will be switched to <i>event</i> after a testing period.
		</li>
		<li><a id="MieleAtHome-attr-clientId"></a>
			<dt><code><b>clientId</b></code></dt>
			set the <i>clientId</i> of your Miele@home-developer account.
		</li>
		<li><a id="MieleAtHome-attr-country"></a>
			<dt><code><b>country</b></code></dt>
			set the <i>country</i> where you registered your Miele@home account.
		</li>
		<li><a id="MieleAtHome-attr-login"></a>
			<dt><code><b>login</b></code></dt>
			set the <i>login</i> of your Miele@home account.
		</li>
		<li><a id="MieleAtHome-attr-disable"></a>
			<dt><code><b>disable</b></code></dt>
			disables this MieleAtHome-instance.
		</li>
		<li><a id="MieleAtHome-attr-lang"></a>
			<dt><code><b>lang [de|en]</b></code></dt>
			request the readings in either german or english. <i>en</i> is default.
		</li>
		<li><a id="MieleAtHome-attr-fillingLevelsInterval"></a>
			<dt><code><b>fillingLevelsInterval &lt;seconds&gt;</b></code></dt>
			while the appliance is on, the filling levels (e.g. TwinDos, salt, rinse aid) are requested automatically, at most every <i>seconds</i>. Default is 900, 0 switches it off. Miele often reports no value (null), e.g. while the appliance is off; in that case the last known reading is kept.
		</li>
	</ul>
</ul>

=end html

=begin html_DE

<a id="MieleAtHome"></a>
<h3>MieleAtHome</h3>
<ul>
	<u><b>MieleAtHome - Steuerung von Miele@home-Geräten</b></u><br>
	<br>
	<b>Allgemein</b><br>
	<br>
	Das Modul MieleAtHome nutzt die Miele 3rd Party Cloud API. Dafür ist ein Miele-Developer-Account nötig, siehe unten.<br>
	Zuerst wird ein Gateway-Device definiert, das die Zugangsdaten für alle Geräte bereitstellt. Ist es eingerichtet, legt <code>autocreate</code> für jedes Miele-Gerät ein eigenes Device an.<br>
	<br>
	<b>Miele-Developer-Account:</b><br>
	<br>
	Für das Modul ist eine Registrierung als Entwickler unter <a href="https://www.miele.com/f/com/en/register_api.aspx">https://www.miele.com/f/com/en/register_api.aspx</a> nötig. Danach erhält man eine <i>clientId</i> und ein <i>clientSecret</i>, die im <code>&lt;gateway&gt;</code>-Device eingetragen werden. Am besten verwendet man für den Developer-Account dieselbe E-Mail-Adresse wie für die Miele-App.<br>
	<br>
	<a id="MieleAtHome-define"></a>
	<b>Define</b><br>
	<br>
	<u>(1) Gateway einrichten:</u><br>
	<code>define &lt;gateway&gt; MieleAtHome</code><br>
	<br>
	<u>(2a) Geräte automatisch anlegen:</u><br>
	<code>set &lt;gateway&gt; autocreate</code><br>
	<br>
	<u>(2b) Geräte manuell anlegen:</u><br>
	<code>define &lt;MieleDevice&gt; MieleAtHome &lt;DeviceId&gt;@&lt;gateway&gt; [Interval]</code><br>
	<br>
	<b>Beispiel</b><br>
	<br>
	<u>(1) Gateway einrichten:</u><br>
	<code>define MieleConnection MieleAtHome</code><br>
	<code>attr MieleConnection login mylogin@example.com</code><br>
	<code>attr MieleConnection clientId xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx</code><br>
	<code>set  MieleConnection password mypassword</code><br>
	<code>set  MieleConnection clientSecret yyyyyyyyyyyyyyyyyyyy</code><br>
	<br>
	Dieses Device (MieleConnection) stellt die Zugangsdaten bereit. <i>login</i> und <i>clientId</i> werden als Attribute gesetzt, <i>password</i> und <i>clientSecret</i> per <code>set MieleConnection</code> (sie werden nicht im Klartext in der fhem.cfg gespeichert). <i>password</i> ist das Passwort der Miele-App.<br>
	<br>
	<u>(2a) Geräte automatisch anlegen:</u><br>
	<code>set MieleConnection autocreate</code><br>
	<br>
	Legt ein Device <code>Miele_xxxxxxxxxxxxx</code> pro Gerät an. Es kann danach umbenannt werden.<br>
	<br>
	<u>(2b) Geräte manuell anlegen:</u><br>
	<code>define Waschmaschine MieleAtHome 000123456789@MieleConnection 120</code><br>
	<br>
	Legt das Device Waschmaschine für das Miele-Gerät mit der DeviceId 000123456789 und einem Abfrageintervall von 120 Sekunden an. Das Intervall ist optional, Standard sind 120 Sekunden. Solange das Gerät eingeschaltet ist, wird mindestens alle 60 Sekunden abgefragt.<br>
	<br>
	<b>Geräte fernstarten</b><br>
	<br>
	Geräte wie Waschmaschinen lassen sich per FHEM starten, der Ablauf ist aber etwas ungewohnt:<br>
	Man belädt das Gerät, wählt eine Start- oder Endzeit innerhalb der nächsten 24 Stunden und drückt Start. Das Gerät wartet dann auf einen "Fernstart" und kann von FHEM vor Ablauf der Start- bzw. Endzeit gestartet werden. Kommt bis dahin kein Fernstart, startet es von selbst, um rechtzeitig fertig zu sein.<br>
	<br>

	<a id="MieleAtHome-set"></a>
	<b>Set</b>
	<ul>
		<li><a id="MieleAtHome-set-autocreate"></a>
			<dt><code><b>autocreate</b></code></dt>
			legt für jedes Miele-Gerät im Account ein FHEM-Device an. Dafür müssen <i>login</i>, <i>clientId</i>, <i>password</i> und <i>clientSecret</i> gesetzt sein. Nur am Gateway verfügbar.
		</li>
		<li><a id="MieleAtHome-set-clientSecret"></a>
			<dt><code><b>clientSecret &lt;secret&gt;</b></code></dt>
			setzt das <i>clientSecret</i> des Miele-Developer-Accounts und speichert es in einer Datei (base64-kodiert, wenn MIME::Base64 installiert ist).
		</li>
		<li><a id="MieleAtHome-set-colors"></a>
			<dt><code><b>colors &lt;name|#RRGGBB&gt;</b></code></dt>
			setzt die Farbe der Beleuchtung, nur bei Geräten mit Farbbeleuchtung (z.B. Dunstabzugshauben). Die erlaubten Farben liefert Miele im Reading <i>actions_colors</i>. Je nach Gerätetyp und Zustand verfügbar.
		</li>
		<li><a id="MieleAtHome-set-deviceName"></a>
			<dt><code><b>deviceName &lt;text&gt;</b></code></dt>
			setzt den Gerätenamen, wie er auch in der Miele-App angezeigt wird. Je nach Gerätetyp und Zustand verfügbar.
		</li>
		<li><a id="MieleAtHome-set-light"></a>
			<dt><code><b>light [enable|disable]</b></code></dt>
			schaltet die Beleuchtung des Geräts ein oder aus. Je nach Gerätetyp und Zustand verfügbar.
		</li>
		<li><a id="MieleAtHome-set-ambientLight"></a>
			<dt><code><b>ambientLight [enable|disable]</b></code></dt>
			schaltet das Ambientelicht ein oder aus (z.B. Dunstabzugshauben, Kühlschränke). Je nach Gerätetyp und Zustand verfügbar.
		</li>
		<li><a id="MieleAtHome-set-mode"></a>
			<dt><code><b>mode &lt;mode&gt;</b></code></dt>
			setzt den Betriebsmodus, <i>sabbathMode</i> oder <i>normalOperationMode</i>.
		</li>
		<li><a id="MieleAtHome-set-on"></a>
			<dt><code><b>on</b></code></dt>
			schaltet das Gerät ein. Je nach Gerätetyp und Zustand verfügbar.
		</li>
		<li><a id="MieleAtHome-set-off"></a>
			<dt><code><b>off</b></code></dt>
			schaltet das Gerät aus. Je nach Gerätetyp und Zustand verfügbar.
		</li>
		<li><a id="MieleAtHome-set-password"></a>
			<dt><code><b>password &lt;pass&gt;</b></code></dt>
			setzt das <i>password</i> des Miele-App-Accounts und speichert es in einer Datei (base64-kodiert, wenn MIME::Base64 installiert ist).
		</li>
		<li><a id="MieleAtHome-set-pause"></a>
			<dt><code><b>pause</b></code></dt>
			pausiert das Gerät. Je nach Gerätetyp und Zustand verfügbar.
		</li>
		<li><a id="MieleAtHome-set-start"></a>
			<dt><code><b>start</b></code></dt>
			startet das Gerät. Je nach Gerätetyp und Zustand verfügbar.
		</li>
		<li><a id="MieleAtHome-set-startTime"></a>
			<dt><code><b>startTime &lt;[H]H:MM&gt;</b></code></dt>
			ändert die Startzeit relativ zur aktuellen Uhrzeit. Je nach Gerätetyp und Zustand verfügbar.
		</li>
		<li><a id="MieleAtHome-set-stop"></a>
			<dt><code><b>stop</b></code></dt>
			stoppt das Gerät. Je nach Gerätetyp und Zustand verfügbar.
		</li>
		<li><a id="MieleAtHome-set-startSuperFreezing"></a>
			<dt><code><b>startSuperFreezing</b></code></dt>
			startet Superfrost. Je nach Gerätetyp und Zustand verfügbar.
		</li>
		<li><a id="MieleAtHome-set-stopSuperFreezing"></a>
			<dt><code><b>stopSuperFreezing</b></code></dt>
			beendet Superfrost. Je nach Gerätetyp und Zustand verfügbar.
		</li>
		<li><a id="MieleAtHome-set-startSuperCooling"></a>
			<dt><code><b>startSuperCooling</b></code></dt>
			startet Superkühlen. Je nach Gerätetyp und Zustand verfügbar.
		</li>
		<li><a id="MieleAtHome-set-stopSuperCooling"></a>
			<dt><code><b>stopSuperCooling</b></code></dt>
			beendet Superkühlen. Je nach Gerätetyp und Zustand verfügbar.
		</li>
		<li><a id="MieleAtHome-set-targetTemperature"></a>
			<dt><code><b>targetTemperature_zoneN &lt;temp&gt;</b></code></dt>
			setzt die Solltemperatur der Zone <i>N</i>. Den erlaubten Bereich gibt die Miele-API vor.
		</li>
		<li><a id="MieleAtHome-set-program"></a>
			<dt><code><b>program &lt;programId|name&gt; [temperature &lt;celsius&gt;] [duration &lt;[h]h:mm&gt;]</b></code></dt>
			wählt ein Programm am Gerät aus (Miele <code>PUT /programs</code>). Möglich ist die numerische <i>programId</i> oder ein Programmname aus <code>get programs</code> (Leerzeichen erscheinen dort als <code>_</code>). Ist der Katalog noch leer, wird er einmal automatisch abgefragt (das Gerät muss an sein). <i>temperature</i> (ganze Zahl, °C) und <i>duration</i> ([h]h:mm) werden nur von Geräten berücksichtigt, die das unterstützen (z.B. Backöfen). Eine Waschmaschine nimmt nur die programId, die Temperatur steckt im Programm. Je nach Gerätetyp und Zustand verfügbar.
		</li>
		<li><a id="MieleAtHome-set-update"></a>
			<dt><code><b>update</b></code></dt>
			aktualisiert sofort alle Readings.
		</li>
		<li><a id="MieleAtHome-set-ventilationStep"></a>
			<dt><code><b>ventilationStep [Step1|Step2|Step3|Step4]</b></code></dt>
			setzt die Lüfterstufe. Je nach Gerätetyp und Zustand verfügbar.
		</li>
	</ul>
	<br>
	Wird ein set-Befehl abgelehnt (z.B. weil das Gerät gerade aus ist), steht der Grund zusätzlich im Reading <i>lastError</i>, da FTUI die Rückmeldung nicht anzeigt.<br>
	<br>

	<a id="MieleAtHome-get"></a>
	<b>Get</b>
	<ul>
		<li><a id="MieleAtHome-get-listDevices"></a>
			<dt><code><b>listDevices</b></code></dt>
			listet die Geräte des Miele-Accounts auf. Dafür müssen <i>login</i>, <i>clientId</i>, <i>password</i> und <i>clientSecret</i> gesetzt sein.
		</li>
		<li><a id="MieleAtHome-get-programs"></a>
			<dt><code><b>programs</b></code></dt>
			fragt die aktuell verfügbaren Programme des Geräts ab (Miele <code>GET /programs</code>) und speichert sie im Reading <i>programs</i> als <code>id:Name,...</code>. Daraus wird die Auswahl für <code>set program</code> erzeugt. Das Gerät muss dafür an sein.
		</li>
		<li><a id="MieleAtHome-get-failureDetails"></a>
			<dt><code><b>failureDetails</b></code></dt>
			fragt die Details zu der Störung ab, die das Gerät gerade meldet (Miele <code>GET /failureDetails</code>, Fehlernummer und Text), und speichert sie im Reading <i>failureDetails</i>. Details gibt es nur, solange das Gerät eine Störung meldet (Reading <i>signalFailure</i> = 1). Sonst lautet das Ergebnis <code>no failures reported</code> und das Reading steht auf <code>none</code>. Manche Geräte antworten stattdessen mit Klartext (z.B. "Keine Fehlerinformationen vorhanden"), der unverändert übernommen wird.
		</li>
		<li><a id="MieleAtHome-get-fillingLevels"></a>
			<dt><code><b>fillingLevels</b></code></dt>
			fragt die Füllstände der Verbrauchsmittel in Prozent ab (Miele <code>GET /fillingLevels</code>), z.B. TwinDos-Behälter von Waschmaschinen (<i>twinDosContainer1FillingLevel</i>, <i>twinDosContainer2FillingLevel</i>), Salz, Klarspüler und PowerDisk bei Geschirrspülern, Filtersättigung bei Dunstabzugshauben oder Pflegezähler bei Kaffeevollautomaten. Es werden nur Werte geschrieben, die das Gerät meldet. Miele meldet oft keinen Wert (null), z.B. wenn das Gerät aus ist, dann bleibt das letzte bekannte Reading stehen. Solange das Gerät an ist, werden die Füllstände auch automatisch abgefragt, siehe Attribut <i>fillingLevelsInterval</i>.
		</li>
		<li><a id="MieleAtHome-get-lastUsedPrograms"></a>
			<dt><code><b>lastUsedPrograms</b></code></dt>
			fragt die bis zu fünf zuletzt gelaufenen Programme ab (Miele <code>GET /lastUsedPrograms</code>), das neueste zuerst. Funktioniert auch, wenn das Gerät offline ist, da Miele die Werte auf dem Server speichert. Jeder Eintrag landet im Reading <i>lastProgram_N</i> (Programmname, Start- und Endzeit, Energie- und Wasserverbrauch), dazu <i>lastProgram_count</i>. Die Verbrauchswerte sind von Miele berechnet, nicht gemessen.
		</li>
	</ul>
	<br>
	Die get-Befehle blockieren FHEM nicht, wenn sie aus FHEMWEB oder telnet kommen, die Antwort erscheint dann nach kurzer Zeit. Aus Perl oder einem notify heraus wird auf die Antwort gewartet.<br>
	<br>

	<a id="MieleAtHome-attr"></a>
	<b>Attribute</b>
	<ul>
		<li><a id="MieleAtHome-attr-api"></a>
			<dt><code><b>api [poll|event]</b></code></dt>
			bei <i>poll</i> fragt FHEM den Miele-Server regelmäßig im eingestellten Intervall ab. Bei <i>event</i> hält FHEM eine dauerhafte Verbindung zum Miele-Server, Änderungen kommen dann sofort an. Standard ist <i>poll</i>.
		</li>
		<li><a id="MieleAtHome-attr-clientId"></a>
			<dt><code><b>clientId</b></code></dt>
			die <i>clientId</i> des Miele-Developer-Accounts.
		</li>
		<li><a id="MieleAtHome-attr-country"></a>
			<dt><code><b>country</b></code></dt>
			das Land, in dem der Miele-Account registriert ist. Wird nur für die Anmeldung gebraucht, nicht für die Sprache der Readings (dafür <i>lang</i>).
		</li>
		<li><a id="MieleAtHome-attr-login"></a>
			<dt><code><b>login</b></code></dt>
			der Login (E-Mail-Adresse) des Miele-App-Accounts.
		</li>
		<li><a id="MieleAtHome-attr-disable"></a>
			<dt><code><b>disable</b></code></dt>
			deaktiviert dieses MieleAtHome-Device.
		</li>
		<li><a id="MieleAtHome-attr-lang"></a>
			<dt><code><b>lang [de|en]</b></code></dt>
			Sprache der Texte von Miele in den Readings (z.B. <i>status</i>, <i>programPhase</i>), deutsch oder englisch. Standard ist <i>en</i>. Wirkt nach dem nächsten <code>set &lt;device&gt; update</code>.
		</li>
		<li><a id="MieleAtHome-attr-fillingLevelsInterval"></a>
			<dt><code><b>fillingLevelsInterval &lt;Sekunden&gt;</b></code></dt>
			solange das Gerät an ist, werden die Füllstände (z.B. TwinDos, Salz, Klarspüler) automatisch abgefragt, höchstens alle <i>Sekunden</i>. Standard ist 900, 0 schaltet die Abfrage ab. Meldet Miele keinen Wert (null), bleibt das letzte bekannte Reading stehen.
		</li>
	</ul>
</ul>

=end html_DE
=cut
