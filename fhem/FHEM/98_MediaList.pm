##############################################
# MediaList 
# $Id$
#
# 98_MediaList.pm
#
# major rewrite by Prof. Dr. Peter A. Henning 2026
# written by Tobias Faust 2016
#
##############################################  
#
##############################################
#
#   Log-Levels
#    0 - server start/stop
#    1 - error messages or unknown packets
#    2 - major events/alarms.
#    3 - commands sent out will be logged.
#    4 - you'll see whats received by the different devices.
#    5 - debugging.
#
##############################################
#
##############################################
## install package libmp3-tag-perl, libjson-xs-perl, libmp3-info-perl
##
## images/cd-empty.png
##############################################

use strict;
use warnings;
use Data::Dumper;
use POSIX;
use utf8;
no utf8;
use Encode;
use MP3::Tag;
use MP3::Info;
use JSON::XS;
#use open IN => ":encoding(utf8)", OUT => ":utf8";
use IO::File;
use Fcntl;
use File::Basename;
use File::Copy;
use File::Spec;
use File::Temp qw(tempfile);
use Cwd qw(abs_path);
use File::Find ();
use MIME::Base64 qw(encode_base64 decode_base64);
use Unicode::Normalize qw(NFD);
use List::Util qw(shuffle);
use Time::HiRes qw(gettimeofday);
require 'Blocking.pm';
require 'HttpUtils.pm';
use vars qw($readingFnAttributes);

# use vars qw(%attr);
use vars qw(%defs);

my %sets;

#-- Module-local translations (English fallback)
my %medialist_transtable_EN = (
    "file_not_found" => "File not found",
    "active_name_conflicts_with_protected_playlist" => "Active name conflicts with protected playlist",
    "album_not_found" => "Album not found",
    "ambiguous_playlist_name_s" => "Ambiguous playlist name: %s",
    "archive_edit_failed" => "Archive edit failed",
    "archive_is_not_a_music_directory" => "Archive is not a music directory",
    "argument_not_an_integer" => "Argument not an integer",
    "artist_name_required" => "Artist name required",
    "artist_operation_running" => "Artist operation running",
    "artist_worker_failed" => "Artist worker failed",
    "cache_must_be_outside_music_root" => "Cache must be outside music root",
    "cache_unavailable" => "Cache unavailable",
    "cannot_check_mount" => "Cannot check mount",
    "cannot_edit_active_worklist_export" => "Cannot edit active worklist export",
    "cannot_start_artist_worker" => "Cannot start artist worker",
    "cleanup_failed" => "Cleanup failed",
    "close_s" => "Close: %s",
    "close_s_s" => "Close %s: %s",
    "command_submitted" => "Command submitted",
    "current_track_changed" => "Current track changed",
    "current_track_is_not_an_mp3" => "Current track is not an MP3",
    "current_track_not_ready" => "Current track not ready",
    "delete_s" => "Delete: %s",
    "delete_s_s" => "Delete %s: %s",
    "destination_exists" => "Destination exists",
    "directory_outside_music_root" => "Directory outside music root",
    "directory_scan_already_running" => "Directory scan already running",
    "directory_unavailable_s" => "Directory unavailable: %s",
    "empty_normalized_query" => "Empty normalized query",
    "error" => "Error",
    "finish_editing_first" => "Finish editing first",
    "finish_or_cancel_current_editing_session_first" => "Finish or cancel current editing session first",
    "immediate_player_command_or_device_missing" => "Immediate player command or device missing",
    "invalid_archive_track_path_s" => "Invalid archive track path: %s",
    "invalid_cache_lifetime" => "Invalid cache lifetime",
    "invalid_device_option" => "Invalid device option",
    "invalid_expected_track_token" => "Invalid expected track token",
    "invalid_in_use_list" => "Invalid in-use list",
    "invalid_keep_count" => "Invalid keep count",
    "invalid_medialist_device" => "Invalid MediaList device",
    "invalid_owner_option" => "Invalid owner option",
    "invalid_playlist_json" => "Invalid playlist JSON",
    "invalid_playlist_name" => "Invalid playlist name",
    "invalid_playlist_structure" => "Invalid playlist structure",
    "invalid_sort_criterion" => "Invalid sort criterion",
    "invalid_temporary_playlist_counter" => "Invalid temporary playlist counter",
    "invalid_track_number_only_s_tracks_available" => "Invalid track number, only %s tracks available",
    "invalid_track_number_or_action" => "Invalid track number or action",
    "invalid_track_path" => "Invalid track path",
    "music_mount_unavailable_s" => "Music mount unavailable: %s",
    "music_root_unavailable" => "Music root unavailable",
    "no_currentdir_playlist_available_please_select_one" => "no currentdir_playlist available, please select one",
    "no_editing_session" => "No editing session",
    "no_music_files_found" => "No music files found",
    "no_name_specified" => "no name specified",
    "no_saved_current_playlist" => "No saved current playlist",
    "no_set_argument_specified" => "no set argument specified",
    "no_track_number_specified" => "no track number specified",
    "not_a_regular_playlist_s" => "Not a regular playlist: %s",
    "object_s_does_not_exist" => "Object (%s) does not exist",
    "open_archive_s" => "Open archive: %s",
    "open_artist_s" => "Open artist: %s",
    "open_s_s" => "Open %s: %s",
    "operation_failed" => "Operation failed",
    "operation_running" => "Operation running",
    "owner_required" => "Owner required",
    "player_device_missing" => "Player device missing",
    "player_device_not_available_s" => "Player device not available: %s",
    "player_device_or_start_command_missing" => "Player device or start command missing",
    "playlist_change_timeout" => "Playlist change timeout",
    "playlist_directory_must_be_music_root" => "Playlist directory must be music root",
    "playlist_empty" => "Playlist empty",
    "playlist_export_failed_s" => "Playlist export failed: %s",
    "playlist_name_required" => "Playlist name required",
    "playlist_not_found_s" => "Playlist not found: %s",
    "playlist_operation_failed" => "Playlist operation failed",
    "playlist_operation_running" => "Playlist operation running",
    "playlist_unavailable" => "Playlist unavailable",
    "playlistid_placeholder_no_longer_supported" => "playlistid placeholder no longer supported",
    "protected_or_reserved_playlist" => "Protected or reserved playlist",
    "read_s_s" => "Read %s: %s",
    "refusing_symlink_s" => "Refusing symlink: %s",
    "rename_s" => "Rename: %s",
    "root_unavailable" => "Root unavailable",
    "s_needs_s_parameter_s" => "%s needs %s parameter(s)",
    "shuffle_is_a_player_operation" => "Shuffle is a player operation",
    "sort_criteria_required_s" => "Sort criteria required: %s",
    "source_unavailable" => "Source unavailable",
    "temporary_cleanup_timeout" => "Temporary cleanup timeout",
    "temporary_playlist" => "Temporary playlist",
    "temporary_playlist_already_exists" => "Temporary playlist already exists",
    "temporary_playlist_counter_exhausted" => "Temporary playlist counter exhausted",
    "track_outside_music_root" => "Track outside music root",
    "track_unavailable" => "Track unavailable",
    "unexpected_playlist_name" => "Unexpected playlist name",
    "unknown_device" => "Unknown device",
    "unknown_medialist_device" => "Unknown MediaList device",
    "unknown_player" => "Unknown player",
    "unknown_player_device" => "Unknown player device",
    "unsafe_file_s" => "Unsafe file: %s",
    "unsupported_command" => "Unsupported command",
    "usage_playlist_cleanup_dryrun" => "Usage: Playlist_Cleanup [dryrun]",
    "working_playlist_locked_by_s" => "Working playlist locked by %s",
    "write_s" => "Write: %s",
    "wrong_syntax_use_define_name_medialist_rootfolder" => "Wrong syntax: use define <name> MediaList <RootFolder>",
);

my %medialist_transtable_DE = (
    "file_not_found" => "Datei nicht gefunden",
    "active_name_conflicts_with_protected_playlist" => "Aktiver Name kollidiert mit geschützter Playliste",
    "album_not_found" => "Album nicht gefunden",
    "ambiguous_playlist_name_s" => "Mehrdeutiger Playlistenname: %s",
    "archive_edit_failed" => "Archivbearbeitung fehlgeschlagen",
    "archive_is_not_a_music_directory" => "Archiv ist kein Musikverzeichnis",
    "argument_not_an_integer" => "Argument ist keine Ganzzahl",
    "artist_name_required" => "Interpretenname erforderlich",
    "artist_operation_running" => "Interpretenoperation läuft",
    "artist_worker_failed" => "Interpreten-Suchprozess fehlgeschlagen",
    "cache_must_be_outside_music_root" => "Cache muss außerhalb des Musikstammverzeichnisses liegen",
    "cache_unavailable" => "Cache nicht verfügbar",
    "cannot_check_mount" => "Einhängepunkt kann nicht geprüft werden",
    "cannot_edit_active_worklist_export" => "Aktiver Export der Arbeitsplayliste kann nicht bearbeitet werden",
    "cannot_start_artist_worker" => "Interpreten-Suchprozess kann nicht gestartet werden",
    "cleanup_failed" => "Bereinigung fehlgeschlagen",
    "close_s" => "Schließen: %s",
    "close_s_s" => "Schließen von %s: %s",
    "command_submitted" => "Kommando übermittelt",
    "current_track_changed" => "Aktueller Titel hat sich geändert",
    "current_track_is_not_an_mp3" => "Aktueller Titel ist keine MP3-Datei",
    "current_track_not_ready" => "Aktueller Titel noch nicht verfügbar",
    "delete_s" => "Löschen: %s",
    "delete_s_s" => "Löschen von %s: %s",
    "destination_exists" => "Ziel existiert bereits",
    "directory_outside_music_root" => "Verzeichnis außerhalb des Musikstammverzeichnisses",
    "directory_scan_already_running" => "Verzeichnissuche läuft bereits",
    "directory_unavailable_s" => "Verzeichnis nicht verfügbar: %s",
    "empty_normalized_query" => "Normalisierte Suchanfrage ist leer",
    "error" => "Fehler",
    "finish_editing_first" => "Bearbeitung zuerst abschließen",
    "finish_or_cancel_current_editing_session_first" => "Laufende Bearbeitung zuerst abschließen oder abbrechen",
    "immediate_player_command_or_device_missing" => "Direktes Abspielkommando oder Gerät fehlt",
    "invalid_archive_track_path_s" => "Ungültiger Archivtitelpfad: %s",
    "invalid_cache_lifetime" => "Ungültige Cache-Gültigkeitsdauer",
    "invalid_device_option" => "Ungültige device-Option",
    "invalid_expected_track_token" => "Ungültige Titelkennung",
    "invalid_in_use_list" => "Ungültige Liste verwendeter Playlisten",
    "invalid_keep_count" => "Ungültige Anzahl aufzubewahrender Playlisten",
    "invalid_medialist_device" => "Ungültiges MediaList-Gerät",
    "invalid_owner_option" => "Ungültige owner-Option",
    "invalid_playlist_json" => "Ungültige JSON-Playlistendaten",
    "invalid_playlist_name" => "Ungültiger Playlistenname",
    "invalid_playlist_structure" => "Ungültige Playlistenstruktur",
    "invalid_sort_criterion" => "Ungültiges Sortierkriterium",
    "invalid_temporary_playlist_counter" => "Ungültiger Zähler temporärer Playlisten",
    "invalid_track_number_only_s_tracks_available" => "Ungültige Titelnummer, nur %s Titel verfügbar",
    "invalid_track_number_or_action" => "Ungültige Titelnummer oder Aktion",
    "invalid_track_path" => "Ungültiger Titelpfad",
    "music_mount_unavailable_s" => "Musik-Einhängepunkt nicht verfügbar: %s",
    "music_root_unavailable" => "Musikstammverzeichnis nicht verfügbar",
    "no_currentdir_playlist_available_please_select_one" => "Keine Verzeichnisplayliste verfügbar, bitte eine auswählen",
    "no_editing_session" => "Keine laufende Bearbeitung",
    "no_music_files_found" => "Keine Musikdateien gefunden",
    "no_name_specified" => "Kein Name angegeben",
    "no_saved_current_playlist" => "Keine gespeicherte aktuelle Playliste",
    "no_set_argument_specified" => "Kein Set-Argument angegeben",
    "no_track_number_specified" => "Keine Titelnummer angegeben",
    "not_a_regular_playlist_s" => "Keine reguläre Playliste: %s",
    "object_s_does_not_exist" => "Objekt (%s) existiert nicht",
    "open_archive_s" => "Archiv öffnen: %s",
    "open_artist_s" => "Interpretenverzeichnis öffnen: %s",
    "open_s_s" => "Öffnen von %s: %s",
    "operation_failed" => "Vorgang fehlgeschlagen",
    "operation_running" => "Vorgang läuft",
    "owner_required" => "Bearbeiter erforderlich",
    "player_device_missing" => "Abspielgerät fehlt",
    "player_device_not_available_s" => "Abspielgerät nicht verfügbar: %s",
    "player_device_or_start_command_missing" => "Abspielgerät oder Startkommando fehlt",
    "playlist_change_timeout" => "Zeitüberschreitung bei Playlistenänderung",
    "playlist_directory_must_be_music_root" => "Playlistenverzeichnis muss das Musikstammverzeichnis sein",
    "playlist_empty" => "Playliste ist leer",
    "playlist_export_failed_s" => "Playlistenexport fehlgeschlagen: %s",
    "playlist_name_required" => "Playlistenname erforderlich",
    "playlist_not_found_s" => "Playliste nicht gefunden: %s",
    "playlist_operation_failed" => "Playlistenoperation fehlgeschlagen",
    "playlist_operation_running" => "Playlistenoperation läuft",
    "playlist_unavailable" => "Playliste nicht verfügbar",
    "playlistid_placeholder_no_longer_supported" => "Platzhalter playlistid wird nicht mehr unterstützt",
    "protected_or_reserved_playlist" => "Geschützte oder reservierte Playliste",
    "read_s_s" => "Lesen von %s: %s",
    "refusing_symlink_s" => "Symbolischer Link abgelehnt: %s",
    "rename_s" => "Umbenennen: %s",
    "root_unavailable" => "Stammverzeichnis nicht verfügbar",
    "s_needs_s_parameter_s" => "%s benötigt %s Parameter",
    "shuffle_is_a_player_operation" => "Zufallswiedergabe ist eine Funktion des Abspielgeräts",
    "sort_criteria_required_s" => "Sortierkriterium erforderlich: %s",
    "source_unavailable" => "Quelle nicht verfügbar",
    "temporary_cleanup_timeout" => "Zeitüberschreitung bei der Bereinigung temporärer Playlisten",
    "temporary_playlist" => "Temporäre Playliste",
    "temporary_playlist_already_exists" => "Temporäre Playliste existiert bereits",
    "temporary_playlist_counter_exhausted" => "Zähler temporärer Playlisten erschöpft",
    "track_outside_music_root" => "Titel außerhalb des Musikstammverzeichnisses",
    "track_unavailable" => "Titel nicht verfügbar",
    "unexpected_playlist_name" => "Unerwarteter Playlistenname",
    "unknown_device" => "Unbekanntes Gerät",
    "unknown_medialist_device" => "Unbekanntes MediaList-Gerät",
    "unknown_player" => "Unbekanntes Abspielgerät",
    "unknown_player_device" => "Unbekanntes Abspielgerät",
    "unsafe_file_s" => "Unsichere Datei: %s",
    "unsupported_command" => "Nicht unterstütztes Kommando",
    "usage_playlist_cleanup_dryrun" => "Verwendung: Playlist_Cleanup [dryrun]",
    "working_playlist_locked_by_s" => "Arbeitsplayliste gesperrt durch %s",
    "write_s" => "Schreiben: %s",
    "wrong_syntax_use_define_name_medialist_rootfolder" => "Falsche Syntax: define <name> MediaList <RootFolder> verwenden",
);

my %medialist_transtable = %medialist_transtable_EN;
my $medialist_language = "";

sub MediaList_SetLanguage()
{
    my $language = uc(AttrVal("global", "language", "EN"));
    return if $language eq $medialist_language;
    %medialist_transtable = %medialist_transtable_EN;
    if ($language eq "DE") {
        %medialist_transtable = (%medialist_transtable_EN, %medialist_transtable_DE);
    }
    $medialist_language = $language;
}


###########################################################################

#------------------------------------
# Registriert FHEM-Schnittstellen und Attribute
sub MediaList_Initialize($)
{
  MediaList_SetLanguage();
   my ($hash) = @_;
   $hash->{DefFn}    = "MediaList_Define";
   $hash->{UndefFn}  = "MediaList_Undef";
   $hash->{SetFn}    = "MediaList_Set";
   $hash->{GetFn}    = "MediaList_Get";
   $hash->{DeleteFn} = "MediaList_Delete";
   $hash->{AttrList} = " MediaList_PlayerDevice". 
                       " MediaList_PlayerType:SONOS,BOSE,MPD". # PAH
                       " MediaList_PathReplaceTo".
                       " MediaList_PathReplaceToPic".
                       " MediaList_PlayerStartCommand".
                       " MediaList_PlayerStopCommand".
                       " MediaList_PlayerImmediateCommand".
                       " MediaList_CacheFileDir". # TODO: $hash->{.PLAYLISTPATH} muss bei Änderung des CacheFileDir angepasst werden
                       " MediaList_PlaylistDir".
                       " MediaList_PlaylistChangeCommand".
                       " MediaList_TemporaryKeep".
                       " MediaList_TemporaryInUseCommand".
                       " MediaList_ArtistResultCommand".
                       " MediaList_PlayResultCommand".
                       " MediaList_ProtectedPlaylists".
                       " MediaList_PlayerOrigins".
                       " MediaList_PlayerFixedOrigins".
                       " MediaList_ArtistSearchDirs".
                       " MediaList_ArtistCacheLifetime".
                       " MediaList_MountPoint".
                       " MediaList_mkTempCopy:none,copy,symlink".
#                       " MediaList_allowedExtensions".
                       " ".$readingFnAttributes;

  # SetParamName -> Anzahl Paramter
  %sets = (
    "RequestedDirectory"    => { "count" => "1" },
    "Play"                  => {},
    "Playlist_New"          => { "count" => "1"}, #Arg: PlaylistName, optional
    "Playlist_Name"         => { "count" => "1"}, #Arg: Name der Playlist
    "Playlist_Add"          => { "count" => "2"}, #Medien aus CurrentDir werden hinzugefügt oder sofort abgespielt 
    "Playlist_Del"          => { "count" => "1"}, #Arg: TrackNr
    "Playlist_Empty"        => {}, "Playlist_Cancel" => {}, #Leeren
    "Playlist_Save"         => { "count" => "0"}, #Sichern ohne abzuspielen
    "Playlist_Read"         => { "count" => "0"}, #Sichern ohne abzuspielen
    "Playlist_Drop" => {}, "Playlist_Rename" => {}, 
    "Artist_Search" => {}, "Artist_Select" => {}, "Artist_Playlist" => {}, "Artist_Add" => {}, "Artist_Refresh" => {"args"=>"noArg"},
    "Playlist_ArchiveAdd" => {}, "Playlist_ArchiveDel" => {},
    "Playlist_AddCurrent" => {}, "Playlist_RemoveCurrent" => {},
    "Playlist_List" => {"args" => "noArg"},
    "Playlist_Cleanup" => {}, 
#-- PAH

    "SortBy"                => { "count" => "1", "args" => "File,Title,Random"}
  );

}
###########################################################################

#------------------------------------
# Initialisiert eine MediaList-Instanz
sub MediaList_Define($$)
{
  MediaList_SetLanguage();
  my ( $hash, $def ) = @_;
  my $me   = $hash->{NAME};
  my @a    = split( "[ \t][ \t]*", $def );
  my $type = $a[1];
  
  #-- end Wrong syntax: use define <name> MediaList <RootFolder>
  return $medialist_transtable{"wrong_syntax_use_define_name_medialist_rootfolder"} if ( int(@a) != 3 );
  
  my $MediaList_CacheFileDir = AttrVal($me, "MediaList_CacheFileDir", "cache/");

  $hash->{ROOT} = $a[2];
  #$hash->{".PLAYLISTPATH"} = $MediaList_CacheFileDir."/playlists_$me";

  unless(-e $MediaList_CacheFileDir or mkdir $MediaList_CacheFileDir) {
    #Verzeichnis anlegen gescheitert
    Log3 $hash->{NAME}, 2, "MediaList: Angegebenes Verzeichnis $MediaList_CacheFileDir konnte erstmalig nicht angelegt werden.";
    return undef;
  }

  #unless(-e $hash->{".PLAYLISTPATH"} or mkdir $hash->{".PLAYLISTPATH"}) {
    #Verzeichnis anlegen gescheitert
  #  Log3 $hash->{NAME}, 2, "MediaList: Angegebenes Verzeichnis $hash->{.PLAYLISTPATH} konnte erstmalig nicht angelegt werden.";
  #  return undef;
  #}


   InternalTimer(gettimeofday()+15,"MediaList_ArtistWarmup",$hash,0);
   return undef;
}

###########################################################################

#------------------------------------
# Beendet laufende Operationen beim Entfernen der Definition
sub MediaList_Undef($$)
{
   my ( $hash, $arg ) = @_;

   RemoveInternalTimer($hash);
   if (my $p=delete $hash->{helper}{pending}) { RemoveInternalTimer($p);
   delete $p->{hash};
   }
   BlockingKill($hash->{helper}{artist_pid}) if $hash->{helper}{artist_pid};
   delete $hash->{helper}{artist_job};
   BlockingKill( $hash->{helper}{RUNNING_PID} ) if ( defined( $hash->{helper}{RUNNING_PID} ) );
   
   return undef;
}


###########################################################################

#------------------------------------
# Entfernt instanzbezogene Daten
sub MediaList_Delete($$)
{
   my ( $hash, $arg ) = @_;
   # TODO: alle Files manuell vorher löschen

   #if (-e $hash->{".PLAYLISTPATH"}) {
   # Log3 $hash->{NAME}, 1, "Cannot delete ".$hash->{".PLAYLISTPATH"}.". Please clean up by yourself." unless rmdir $hash->{".PLAYLISTPATH"}); 
   #}

   return undef;
}

###########################################################################

#------------------------------------
# Verarbeitet Set-Kommandos und prueft Bearbeitungsrechte
sub MediaList_Set($@)
{
  MediaList_SetLanguage();
  my ($hash, @a) = @_;
  my $me = $hash->{NAME};
  MediaList_MigrateWorklist($hash);
 
  #-- end no set argument specified
  return $medialist_transtable{"no_set_argument_specified"} if(int(@a) < 2);

  my $cmd = shift(@a); # Device
     $cmd = shift(@a); # Command
  my $par = join(" ", @a); # parameter   

  if(!defined($sets{$cmd})) {

    my @s;
    foreach my $key (sort keys(%sets)) {
      $key = $key .":" . $sets{$key}{"args"} if ($sets{$key}{"args"}); 
      push(@s, $key);
    }
    my $r = "Unknown argument $cmd, choose one of ".join(" ",@s);
    return $r;
  }
  my $owner='';
  $owner=$1 if $par =~ s/(?:^|\s+)owner=([A-Za-z0-9_.-]+)(?=\s|$)//;
  #-- end Invalid owner option
  return $medialist_transtable{"invalid_owner_option"} if $par =~ /(?:^|\s)owner=/;
  $par =~ s/^\s+|\s+$//g;
  my $locked=ReadingsVal($me,'worklistlocked',0);
  my $holder=ReadingsVal($me,'worklistowner','none');
  my $begin=$cmd =~ /^(?:Playlist_New|Playlist_Read|Artist_Playlist)$/;
  my $edit=$cmd =~ /^(?:Playlist_Name|Playlist_Empty|Playlist_Add|Playlist_Del|Playlist_Save|Playlist_Cancel|Artist_Add)$/ && !($cmd eq 'Playlist_Add' && $par =~ /^\d+\s+i$/);
  $edit=1 if $cmd eq 'Play' && $par =~ /^playlist(?:\s|$)/;
  #-- end Playlist operation running
  return $medialist_transtable{"playlist_operation_running"} if $hash->{helper}{pending} && $cmd =~ /^(?:Play|Playlist_|Artist_)/;
  #-- end Artist operation running
  return $medialist_transtable{"artist_operation_running"} if $hash->{helper}{artist_job} && ($begin || $edit);
  #-- end Owner required
  return $medialist_transtable{"owner_required"} if ($begin || $edit) && !$owner;
  #-- end Working playlist locked by $holder
  return sprintf($medialist_transtable{"working_playlist_locked_by_s"}, $holder) if ($begin || $edit) && $locked && $owner ne $holder;
  #-- end No editing session
  return $medialist_transtable{"no_editing_session"} if $edit && !$locked;
  #-- end Finish or cancel current editing session first
  return $medialist_transtable{"finish_or_cancel_current_editing_session_first"} if $begin && $locked;
  if ($cmd eq 'Playlist_Cancel') {
    MediaList_SetWorking($hash,[],'',0);
  MediaList_WorkPersist($hash);
  MediaList_Lock($hash,'');
  return undef;
  }
  if ($cmd eq 'Playlist_New') {
    my $e=eval { MediaList_Name($par || 'MyNewPlaylist');
  MediaList_WorkPath($hash);
  1 };
  #-- end wenn nicht: $e
  return $@ unless $e;
  MediaList_Lock($hash,$owner);
  }
  local $hash->{helper}{request_owner}=$owner;
  if ($cmd =~ /^Artist_/ || ($cmd eq 'Play' && $par =~ /^artist=/)) {
    return MediaList_ArtistStart($hash,$cmd,$par,$owner);
  }
  if ($cmd eq 'Playlist_AddCurrent' || $cmd eq 'Playlist_RemoveCurrent') {
    my $player=AttrVal($me,'MediaList_PlayerDevice','');
    $player=$1 if $par =~ s/(?:^|\s+)device=([^\s]+)$//;
    #-- end Invalid device option
    return $medialist_transtable{"invalid_device_option"} if $par =~ /(?:^|\s)device=/;
    #-- end Unknown player device
    return $medialist_transtable{"unknown_player_device"} unless $defs{$player};
    my $expected;
    $expected=$1 if $par =~ s/(?:^|\s+)expected=([0-9a-f]{64})$//;
    #-- end Invalid expected track token
    return $medialist_transtable{"invalid_expected_track_token"} if $par =~ /(?:^|\s)expected=/;
    #-- end Current track changed
    return $medialist_transtable{"current_track_changed"} if defined($expected) &&
      ReadingsVal($player,'trackFileToken','') ne $expected;
    #-- end Playlist name required
    return $medialist_transtable{"playlist_name_required"} if $cmd eq 'Playlist_AddCurrent' && $par eq '';
    #-- end Unexpected playlist name
    return $medialist_transtable{"unexpected_playlist_name"} if $cmd eq 'Playlist_RemoveCurrent' && $par ne '';
    my $r=eval { $cmd eq 'Playlist_AddCurrent' ? MediaList_AddCurrent($me,$player,$par) : MediaList_RemoveCurrent($me,$player) };
    #-- end wenn $@
    return $@ if $@;
    return $r eq 'error' ? ReadingsVal($me,'playlisteditmessage',$medialist_transtable{"error"}) : undef;
  }
  if ($cmd =~ /^Playlist_Archive(Add|Del)$/) {
    my $op=$1;
    my ($name,$file)=split /\s+file=/,$par,2;
    my $r=MediaList_EditArchive($hash,$op,$name,$file);
    return $r eq 'error' ? ReadingsVal($me,'playlisteditmessage',$medialist_transtable{"error"}) : undef;
  }
  if (($hash->{helper}{artist_job} || $hash->{helper}{pending}) && $cmd =~ /^(?:Play|Playlist_|RequestedDirectory)/) {
    return $medialist_transtable{"artist_operation_running"};
  }
  if($cmd eq "RequestedDirectory") {
    #-- end wenn @a-$sets{$cmd}{"count"} < 0)
    return sprintf($medialist_transtable{"s_needs_s_parameter_s"}, $cmd, $sets{$cmd}{"count"}) if(@a-$sets{$cmd}{"count"} < 0);

    #-- end Directory scan already running
    return $medialist_transtable{"directory_scan_already_running"} if $hash->{helper}{RUNNING_PID};
    my $err = MediaList_Crawl($hash, $par);
    #-- end wenn defined $err
    return $err if defined $err;
    MediaList_call_playlistinfo($hash, ReadingsVal($me, "CurrentDir", $hash->{ROOT}));
  }
  if($cmd eq "Playlist_New") {

    $par="MyNewPlaylist" if($par eq "");
    readingsBeginUpdate($hash);
    readingsBulkUpdate($hash, "worklistname", $par);
    readingsBulkUpdate($hash, "worklist", "[]");
    readingsBulkUpdate($hash,"worklistcount",0);
    readingsBulkUpdate($hash,"workliststatus","empty");
    readingsBulkUpdate($hash, "worklistduration", 0);
    readingsBulkUpdate($hash, "worklistmodified", 1);    
    readingsEndUpdate($hash, 1);
    MediaList_WorkPersist($hash);
  }
  if($cmd eq "Playlist_Empty") {

    readingsBeginUpdate($hash);
    readingsBulkUpdate($hash, "worklist", "[]");
    readingsBulkUpdate($hash,"worklistcount",0);
    readingsBulkUpdate($hash,"workliststatus","empty");
    readingsBulkUpdate($hash, "worklistduration", 0);
    readingsBulkUpdate($hash, "worklistmodified", 1);
    readingsEndUpdate($hash, 1);
    MediaList_WorkPersist($hash);
  }
  if($cmd eq "Playlist_Add") {

    #-- end wenn $par eq ""
    return MediaList_PlayListAdd($hash, "") if $par eq "";
    #-- end wenn $par =~ /^(\d+)(?:\s*a)?$/
    return MediaList_PlayListAdd($hash, $1) if $par =~ /^(\d+)(?:\s*a)?$/;
    #-- end wenn $par =~ /^(\d+)\s*i$/
    return MediaList_PlayImmediate($hash, $1) if $par =~ /^(\d+)\s*i$/;
    return $medialist_transtable{"invalid_track_number_or_action"};
  }
  if($cmd eq "Playlist_Name") {

    #-- end no name specified
    return $medialist_transtable{"no_name_specified"} if($par eq "");
    readingsSingleUpdate($hash, "worklistname", $par, 1);
    readingsSingleUpdate($hash, "worklistmodified", 1, 1);
  }
  if($cmd eq "Playlist_Del") {
 
    #-- end no track number specified
    return $medialist_transtable{"no_track_number_specified"} if($par !~ /^\d+$/);
    return MediaList_PlayListDel($hash, $par);
  }
  if ($cmd =~ /^Playlist_(Save|Read|Drop|Rename|List|Cleanup)$/ || $cmd eq "Play") {

    my $error = eval { MediaList_ArchiveCommand($hash, $cmd, $par);
    1 } ? undef : ($@ || $medialist_transtable{"operation_failed"});
    if (defined $error) { chomp $error;
    readingsSingleUpdate($hash,"playlistmessage",$error,1);
    return $error;
    }
    return undef;
  }

  # sortiere Playlist nach Kriterien, zb. File, Title, Artist, etc
  if($cmd eq "SortBy") {
    #-- end Invalid sort criterion
    return $medialist_transtable{"invalid_sort_criterion"} unless $par =~ /^(File|Title|Random)$/;
    #-- end wenn !$par)
    return sprintf($medialist_transtable{"sort_criteria_required_s"}, $sets{$cmd}{"args"}) if (!$par);

    my $json = ReadingsVal($me, "currentdir_playlist", "[]");
    #-- end no currentdir_playlist available, please select one
    return $medialist_transtable{"no_currentdir_playlist_available_please_select_one"} if($json eq "[]");

    $json = eval { MediaList_playlist_sort($json, $par, "asc") };
    #-- end Invalid playlist JSON
    return $medialist_transtable{"invalid_playlist_json"} if $@; 
    
    readingsBeginUpdate($hash);
    readingsBulkUpdate($hash, "currentdir_playlist",  $json);
    readingsBulkUpdate($hash, "sortby",  $par);
    readingsEndUpdate($hash, 1);

    return undef;
  }
}

###########################################################################
###########################################################################
###########################################################################

####################################
# 
####################################
#------------------------------------
# Erzeugt eine Playlist fuer den Player
sub MediaList_Create ($$$) {
  my ($hash, $pltype, $pldev) = @_;
  my $me = $hash->{NAME};

  my $PlayerType            = AttrVal($me, "MediaList_PlayerType", undef);
  my $PathReplaceFrom    	= ($hash->{ROOT} =~ s{/+$}{}r)."/";
  my $PathReplaceTo      	= AttrVal($me, "MediaList_PathReplaceTo", "");
  my $PlayerStartCommand  	= AttrVal($me, "MediaList_PlayerStartCommand", undef);
  my $MediaList_CacheFileDir= AttrVal($me, "MediaList_CacheFileDir", "cache/");
  my $MediaList_mkTempCopy	= AttrVal($me, "MediaList_mkTempCopy", "none");
  my $playlist;
  my $playlistduration;
  
  if ($pltype eq "currentdir") {
  
    $playlist = ReadingsVal($me, "currentdir_playlist", "");
    $playlistduration = ReadingsVal($me, "currentdir_playlistduration", "");
  } else {
    $playlist = ReadingsVal($me, "worklist", "");
    $playlistduration = ReadingsVal($me, "worklistduration", "");
  }

  #-- end Playlist empty
  return $medialist_transtable{"playlist_empty"} unless($playlist);

  my $plname = ReadingsVal($me,"worklistname",$pldev); 
  my $plfile   = $MediaList_CacheFileDir.$plname.".m3u";
  
  #Log 1,"=============> file $plfile";
  
  #-- delete previous file
  if( $PlayerType eq "BOSE" ){
    # Never unlink the existing export before replacement.
    #Log 1, " ===> ".$PathReplaceFrom.$plname.".m3u deleted";
  }
  my @data = @{MediaList_Decode($playlist)};
 
  my $fh;
  my $hash_target = $defs{$pldev};
  
  # check, if fhem system hardware supports symlinks
  my $symlink_check = eval {
    symlink("","");
    1
  };
  $MediaList_mkTempCopy = "copy" if($MediaList_mkTempCopy eq "symlink" && $symlink_check != 1);

  # delete all outdated symbolic links (VORSICHT! KANN ZUM DATENVERLUST FÜHREN)
  if ($symlink_check == 1) {
    opendir(my $dh, $MediaList_CacheFileDir) || die "[MediaList] $MediaList_CacheFileDir: $!";
    while(my $filename = readdir($dh)) {
      if( -l $MediaList_CacheFileDir.$filename && $filename =~ m/^$me/) {
        unlink($MediaList_CacheFileDir.$filename);
      }
    }
    closedir($dh); # nicht vergessen
  }
  $fh = new IO::File ">$plfile";
  
  #Log 1,"[MediaList] ==================> Opened IO $plfile";
  if( $fh ){
    for(my $j=0; $j<=$#data; $j++) {
      my $utf8file = decode("UTF-8","$data[$j]->{File}");
      my $newName = $MediaList_CacheFileDir.$me."_".basename($utf8file);
      my $ret;

      $newName =~ s/ä/ae/g;
      $newName =~ s/ö/oe/g;
      $newName =~ s/ü/ue/g;
      $newName =~ s/Ä/Ae/g;
      $newName =~ s/Ö/Oe/g;
      $newName =~ s/Ü/Ue/g;
      $newName =~ s/ß/ss/g;

      if ($MediaList_mkTempCopy eq "symlink") {

        $ret = symlink($utf8file, $newName);
        $data[$j]->{File} =  basename($newName);
      } elsif ($MediaList_mkTempCopy eq "copy") {
        $ret = copy($utf8file, $newName);	  
        $data[$j]->{File} =  basename($newName);
      } else {
        $data[$j]->{File} = $utf8file;
      }

      #-- PathReplaceTo may be missing, in this case only delete PathReplaceFrom
      if ($PathReplaceFrom && $PathReplaceTo){
        $data[$j]->{File} =~ s/^\Q$PathReplaceFrom\E/$PathReplaceTo/ ;
      }elsif ($PathReplaceFrom){
        $data[$j]->{File} =~ s/^\Q$PathReplaceFrom\E// ;
      }
      $fh->print("". encode("UTF-8", $data[$j]->{File}) ."\n");
      Log3 $hash->{NAME}, 5, "[MediaList] File prepared for player $pldev: ".$data[$j]->{File};
    }
    close($fh);
  }else{
    Log3  $hash->{NAME}, 1, "[MediaList] Error, file $plfile could not be opened";
  }

  #-- copy directly to device only if SONOS or MPD
  if( $PlayerType ne "BOSE" ){
    readingsBeginUpdate($hash_target);
    readingsBulkUpdate($hash_target, "playlist_json", $playlist);
    readingsBulkUpdate($hash_target, "playlistduration", $playlistduration);
    readingsEndUpdate($hash_target, 1);
  }
  #-- copy to target directory
  my $exportdir=AttrVal($me,"MediaList_PlaylistExportDir",$hash->{ROOT});
  my $ret=move($plfile,$exportdir);
  #-- PAH
  if( $ret==0 ){
    Log 1,"[MediaList] move $plfile to $exportdir failed, try again";
    $ret=move($plfile,$exportdir);
    if( $ret==0 ){
      Log 1,"[MediaList] move $plfile to $exportdir failed in 2nd attempt, try again";
      $ret=move($plfile,$exportdir);
      if( $ret==0 ){
        Log 1,"[MediaList] move $plfile to $exportdir failed in 3rd attempt";
        return sprintf($medialist_transtable{"playlist_export_failed_s"}, $!);
      }
    }
  }
  
  #-- start playing at the specified device
  if ($PlayerStartCommand && ($pldev ne "") ) {
    #-- end wenn nicht: $defs{$pldev})
    return sprintf($medialist_transtable{"player_device_not_available_s"}, $pldev) unless ($defs{$pldev});
   
    my($cmd_file, $cmd_dir, $cmd_ext) = fileparse($plfile, qr"\..[^.]*$");
  
    my $finalfile= "$exportdir/".basename($plfile);
    my $encoded=uri_escape(encode("UTF-8",$finalfile));
    $PlayerStartCommand =~ s/<fullfile_urlencoded>/$encoded/g;
    $PlayerStartCommand =~ s/\<fullfile\>/$finalfile/;
    $PlayerStartCommand =~ s/\<filename\>/$cmd_file/;
    $PlayerStartCommand =~ s/\<fileext\>/$cmd_ext/;
    $PlayerStartCommand =~ s/\<device\>/$pldev/;
    Log3  $hash->{NAME}, 1, "[MediaList] Start player with: set ".$pldev." ".$PlayerStartCommand;
    fhem ("set ".$pldev." ".$PlayerStartCommand);
  }
  return undef; 
}

##################################
# PlayImmediate
# Parameter: Tracknummer
##################################
#------------------------------------
# Startet die unmittelbare Wiedergabe eines Titels
sub MediaList_PlayImmediate($$) {
  my ($hash, $par) = @_;
  my $me = $hash->{NAME};

  my $curpl    = ReadingsVal($me, "currentdir_playlist", "");
  #my $curpldur = ReadingsVal($me, "currentdir_playlistduration", 0);
  #my $pl       = ReadingsVal($me, "worklist", "");
  #my $pldur    = ReadingsVal($me, "worklistduration", 0);
  my $PathReplaceFrom    	= ($hash->{ROOT} =~ s{/+$}{}r)."/";
  my $PathReplaceTo      	= AttrVal($me, "MediaList_PathReplaceTo", "");
  my $PlayerStartCommand  	= AttrVal($me, "MediaList_PlayerStartCommand", undef);
  #-- end Playlist empty
  return $medialist_transtable{"playlist_empty"} unless($curpl);

  my @curpldata;
  my @pldata;
  @curpldata = eval { @{MediaList_Decode($curpl)} };
  #-- end Invalid playlist JSON
  return $medialist_transtable{"invalid_playlist_json"} if $@;

  #-- end wenn $par >= scalar @curpldata)
  return sprintf($medialist_transtable{"invalid_track_number_only_s_tracks_available"}, $#curpldata) if($par >= scalar @curpldata);
  
  push(@pldata, $curpldata[$par]);
 
  my $utf8file = decode("UTF-8","$curpldata[$par]->{File}");

  #-- PathReplaceTomay be missing, in this case only delete PathReplaceFrom
  if ($PathReplaceFrom && $PathReplaceTo){
    $utf8file =~ s/^\Q$PathReplaceFrom\E/$PathReplaceTo/ ;
  }elsif ($PathReplaceFrom){
    $utf8file =~ s/^\Q$PathReplaceFrom\E// ;
  }
  my $dev = AttrVal($me,"MediaList_PlayerDevice", "");
  my $command = AttrVal($me,"MediaList_PlayerImmediateCommand", "");
  #-- end Immediate player command or device missing
  return $medialist_transtable{"immediate_player_command_or_device_missing"} unless $command && $defs{$dev};
  $command =~ s/<fullfile>/$utf8file/g;
  return AnalyzeCommandChain(undef,"set $dev $command");

}

###################################
# PlaylistFunktionen
##################################
# PlaylistAdd
# Parameter: Tracknummer oder leer (Alle Tracks werden verwendet)
##################################
#------------------------------------
# Fuegt Titel zur Arbeitsplaylist hinzu
sub MediaList_PlayListAdd($$) {
  my ($hash, $par) = @_;
  my $me = $hash->{NAME};

  my $curpl    = ReadingsVal($me, "currentdir_playlist", "");
  my $curpldur = ReadingsVal($me, "currentdir_playlistduration", 0);
  my $pl       = ReadingsVal($me, "worklist", "");
  my $pldur    = ReadingsVal($me, "worklistduration", 0);

  #-- end Playlist empty
  return $medialist_transtable{"playlist_empty"} unless($curpl);

  my @curpldata;
  my @pldata;
  @curpldata = eval { @{MediaList_Decode($curpl)} };
  #-- end Invalid playlist JSON
  return $medialist_transtable{"invalid_playlist_json"} if $@;
  @pldata = eval { @{MediaList_Decode($pl || "[]")} };
  #-- end Invalid playlist JSON
  return $medialist_transtable{"invalid_playlist_json"} if $@;

  if($par eq "") {
    # alles übergeben
    push(@pldata, @curpldata);
    $pldur += $curpldur;
  } else {
    #-- end Argument not an integer
    return $medialist_transtable{"argument_not_an_integer"} if($par !~ /^\d+$/);
    #-- end wenn $par >= scalar @curpldata)
    return sprintf($medialist_transtable{"invalid_track_number_only_s_tracks_available"}, $#curpldata) if($par >= scalar @curpldata);
    push(@pldata, $curpldata[$par]);
    $pldur += $curpldata[$par]->{Time};
  }
  $pl = JSON::XS->new->ascii(1)->encode(\@pldata);

  readingsBeginUpdate($hash);
  readingsBulkUpdate($hash, "worklist", $pl);
  readingsBulkUpdate($hash,"worklistcount",scalar @pldata);
  readingsBulkUpdate($hash,"workliststatus",@pldata?"ready":"empty");
  readingsBulkUpdate($hash, "worklistduration", $pldur);
  readingsBulkUpdate($hash, "worklistmodified", 1);
  readingsEndUpdate($hash, 1);
  MediaList_WorkPersist($hash);
  return undef;
}

##################################
# PlaylistDel
# Parameter: Tracknummer die aus der PL geloescht werden soll
##################################
#------------------------------------
# Entfernt Titel aus der Arbeitsplaylist
sub MediaList_PlayListDel($$) {
  my ($hash, $par) = @_;

  my $me = $hash->{NAME};

  my $pl = ReadingsVal($me, "worklist", "");
  my $pldur = ReadingsVal($me, "worklistduration", 0);

  #-- end Playlist empty
  return $medialist_transtable{"playlist_empty"} unless($pl);
  #-- end Argument not an integer
  return $medialist_transtable{"argument_not_an_integer"} if($par !~ /^\d+$/);

  my @pldata;
  @pldata = eval { @{MediaList_Decode($pl)} };
  #-- end Invalid playlist JSON
  return $medialist_transtable{"invalid_playlist_json"} if $@;

  #-- end wenn $par >= scalar @pldata)
  return sprintf($medialist_transtable{"invalid_track_number_only_s_tracks_available"}, $#pldata) if($par >= scalar @pldata);
  
  $pldur -= ($pldata[$par]->{Time}//0);
  splice(@pldata, $par, 1);

  $pl = JSON::XS->new->ascii(1)->encode(\@pldata);

  readingsBeginUpdate($hash);
  readingsBulkUpdate($hash, "worklist", $pl);
  readingsBulkUpdate($hash,"worklistcount",scalar @pldata);
  readingsBulkUpdate($hash,"workliststatus",@pldata?"ready":"empty");
  readingsBulkUpdate($hash, "worklistduration", $pldur);
  readingsBulkUpdate($hash, "worklistmodified", 1);
  readingsEndUpdate($hash, 1);
  MediaList_WorkPersist($hash);
  return undef;
}

####################################
# Startfunktion zur PlaylistInfo
####################################
#------------------------------------
# Startet die asynchrone Ermittlung der Titelinformationen
sub MediaList_call_playlistinfo($$) {
  my ($hash, $object) = @_; 
  
  readingsBeginUpdate($hash);
  readingsBulkUpdate($hash, "status",  "gathering filelist");
  readingsEndUpdate($hash, 1);

  #Log 3 , "$device: MediaList_call_playlistinfo";
  $hash->{helper}{RUNNING_PID} = BlockingCall("MediaList_CollectID3Tags", $hash->{NAME}."|".$object, "MediaList_done_playlistinfo", 120, "MediaList_AbortFn", $hash);
  return undef;
}

####################################
# Abschlussfunktion zur PlaylistInfo
####################################
#------------------------------------
# Uebernimmt die ermittelten Titelinformationen
sub MediaList_done_playlistinfo($) {
  my ($string) = @_;
  my @t = split(/\|/, $string, 2);
  my $hash=$defs{$t[0]};
  #-- end wenn nicht: $hash
  return unless $hash;
  my $playlist= $t[1];
  my $playlistduration = 0;

  delete($hash->{helper}{RUNNING_PID});

  $playlist = eval { MediaList_playlist_sort($playlist, "File", "asc") };
  if ($@) {
    readingsSingleUpdate($hash,"status","error",1);
  return;
  } # sortiere Playlist per default nach Dateinamen

  my @data = @{JSON::XS->new->decode($playlist)}; 
  for(my $j=0; $j<=$#data; $j++) {
    $playlistduration += $data[$j]->{Time}
  }
  readingsBeginUpdate($hash);
  readingsBulkUpdate($hash, "currentdir_playlist", $playlist);
  readingsBulkUpdate($hash, "currentdir_playlistduration", $playlistduration);
  readingsBulkUpdate($hash, "sortby",  "File");
  readingsBulkUpdate($hash, "status",  "idle");
  readingsEndUpdate($hash, 1);

  
  return undef;
}

#####################################
# Timeoutfunktion zur PlaylistInfo
####################################
#------------------------------------
# Behandelt einen abgebrochenen BlockingCall
sub MediaList_AbortFn($)     {
  my ($hash) = @_;

  delete($hash->{helper}{RUNNING_PID});
  readingsSingleUpdate($hash,"status","error",1);
  Log3 $hash->{NAME}, 2, "MediaList: BlockingCall for ".$hash->{NAME}." was aborted";
}


####################################
# Hauptfunktion zur Playlist 
# Rückgabe: JSON Object, für TabletUI Medialist
# keine Rekursion!
####################################
#------------------------------------
# Sammelt Titelinformationen eines Verzeichnisses
sub MediaList_CollectID3Tags ($) {
  MediaList_SetLanguage();
  my ($string) = @_;
  my @t = split(/\|/, $string, 2);
  my $device = $t[0];
  my $object = $t[1];
  
  my @data;
  my $content;
  my $cover;
  my %covers; 
  my $fh;
  my $time = time();
  
  my $MediaList_CacheFileDir = AttrVal($device, "MediaList_CacheFileDir", "cache/");
  my $cofile = $MediaList_CacheFileDir.'covers.txt';
  #Format: Artist;Album;Url

  #-- end Objekt ($object) exitiert nicht
  return sprintf($medialist_transtable{"object_s_does_not_exist"}, $object) unless (-e $object);

  #lade cover in das Hash
  if (-e $cofile) {
    open($fh, "<", $cofile) or die $medialist_transtable{"file_not_found"};
    my @Zeilen = <$fh>;
    chomp(@Zeilen);
    close($fh);

    foreach(@Zeilen) {
      my @t = split(/;/,$_);
      $covers{uri_escape($t[0].$t[1])}=$t[2] if($t[2]);
    }
  }
  if (-f $object) {
    push(@data, MediaList_GetMP3Tags($device , $object));

  } elsif (-d $object) {
    my $allowedExtensions = AttrVal($device, "MediaList_allowedExtensions", ".*");

    opendir(my $dh, $object) || die "$object: $!";
    #-- PAH
    my $num_entries = 400;
    my $num_count   = 0;
    #my $num_entries = () = readdir($dh);
    #rewinddir($dh);
    #Log 1,"=================> directory has $num_entries entries";
    #foreach my $file (sort { -d $a <=> -d $b } readdir($DIR)) {
    #   print "$file\n";
    #}
    # FUNKTIONIERT NICHT - IST NICHT DIE RICHTIGE REIHENFOLGE UND KOSTET ZEIT !!!
    #foreach  my $filename (sort { '$a' cmp '$b' } readdir($dh))  {
    while (my $filename = readdir($dh) ){
      #undef($cover); $cover darf nicht gelöscht werden, das erste gefundene Cover für diesen Folder soll für den Rest weiterverwendet werden
      if($filename !~ m/^[\.]+/) {
        #Log3 $device, 3, "$device -> Datei: ".$filename; 
        $content = MediaList_GetMP3Tags($device, $object."/".$filename);
        if($content) {
          #-- PAH
          #-- randomization of content only if $object does not contain "Klassik" or "Filmmusik"
          $num_count++;
          if( $object !~ /(Klassik)|(Filmmusik)/){
            $content->{Random} = sprintf('%02d',int(rand($num_entries)));
          }else{
            $content->{Random} = sprintf('%02d',$num_count);
          }
          #Log3 $device, 1, "MP3-Tags für \"".$object."/".$filename."\" gefunden: ".$content->{Artist}. " , " .$content->{Album};
          #-- PAH
          Log  5, "MP3-Tags für \"".$object."/".$filename."\" gefunden: ".$content->{Artist}. " , " .$content->{Album} . " , " .$content->{Random};
          $cover = undef;
          $cover = $covers{uri_escape($content->{Artist}.$content->{Album})} if($covers{uri_escape($content->{Artist}.$content->{Album})});
          if (!$cover) {
            Log3 $device, 1, "Lade Cover: ".$content->{Artist}. " , " .$content->{Album};
             $cover = MediaList_GetCover($device, $content->{File}, $content->{Artist}, $content->{Album});
             $cover="images/cd-empty.png" if(!$cover);
             $covers{uri_escape($content->{Artist}.$content->{Album})} = $cover;
          }
          $content->{Cover}=$cover;
          Log3  $device, 5, "CollectID3Tags: ".Dumper($content);
          push(@data, $content);
		      # informiere Parent, aktualisiere playlist wenn Ausführung > 1sek
		      if(time() - $time >= 1) {
		        # manchmal wird danach die gesamte Liste nicht nochmal erneuert sodass diese unvollständig bleibt :(
            #BlockingInformParent("MediaList_readingsSingleUpdateByName", [$device, "currentdir_playlist", JSON::XS->new->ascii(1)->encode(\@data)], 0);
		        $time = time();
		      }
        }
      } 
    }
    closedir($dh); # nicht vergessen
  }
  return $device ."|" . JSON::XS->new->ascii(1)->encode(\@data);
}

####################################
# Unterfunktion zur PlaylistInfo
# Rückgabe -> Array: 
# {"Artist":"abc", "Title":"def", "Album":"yxz", "Time":"123", "File":"spotify:track:123456", "Track":"1", "Cover":"https://...." }
####################################
#------------------------------------
# Liest MP3-Metadaten
sub MediaList_GetMP3Tags($$) {
  my ($device, $file) = @_;
  my $hash = $defs{$device};
  my $mp3;
  my $res;

  #-- end wenn $file !~ m/(\.mp3|\.m4a)$/i);   # keine mp3 Endung
  return undef if ($file !~ m/(\.mp3|\.m4a)$/i);   # keine mp3 Endung         
  #-- end wenn -d $file);              # ist Verzeichnis
  return undef if (-d $file);              # ist Verzeichnis
  #-- end wenn not (-f $file);          # ist keine Datei
  return undef if not (-f $file);          # ist keine Datei

#  $file =~ s/([\(\)\s])/\\$1/g; # alle Zeichen:(,)," " entfernen  

  if ($mp3 = MP3::Tag->new($file)) {

    my ($title, $track, $artist, $album, $comment, $year, $genre) = $mp3->autoinfo();
    my $mp3info = get_mp3info($file);
    my $duration = $mp3info ? int(($mp3info->{SECS} // 0)+0.5) : 0;

    #-- Normalize MP3 metadata to Unicode
    utf8::decode($title) unless utf8::is_utf8($title);
    utf8::decode($artist) unless utf8::is_utf8($artist);
    utf8::decode($album) unless utf8::is_utf8($album);
    utf8::decode($comment) unless utf8::is_utf8($comment);

    $res = {"Artist" => $artist, "Title" => $title, "Album" => $album, "Time" => $duration, "File" => $file, "Cover" => ""};
    Log3  $hash, 5, "GetMP3Tags: ".Dumper($res);

    return $res;
  }
  return undef;
}

######################
# https://www.allcdcovers.com/api
######################
#------------------------------------
# Ermittelt das Cover eines Albums
sub MediaList_GetCover($$$$) {
  my ($device, $filename, $artist, $album) = @_;
  my $cover; 
  my $fh;
  

  my $MediaList_CacheFileDir = AttrVal($device, "MediaList_CacheFileDir", "cache/");
  my $file = $MediaList_CacheFileDir.'covers.txt';
  #Format: Artist;Album;Url

  # Todo persistente Speicherung der Cover
  $cover = MediaList_CheckCoverAtPath($device, $filename);
  $cover = MediaList_DownloadCover($device, $artist, $album) if(!$cover);
  
  if ($cover && (length($artist) > 0 || length($album) > 0 )) {
    open($fh, ">>", $file) or die $medialist_transtable{"file_not_found"};
    #Format: Artist;Album;Url
    print $fh $artist .";". $album .";". $cover ."\n";
    close($fh);
  }
  return $cover;
}

####################################
# Download von Covern
# https://www.apple.com/itunes/affiliates/resources/documentation/itunes-store-web-service-search-api.html
# http://www.myuuzik.de/index.php?SearchIndex=Music&Keywords=4+strings+Turn+It+Around
# https://www.google.de/search?q=cover+strumbellas+spirit&tbm=isch
# https://duckduckgo.com/?q=rhianna+unfaithful&iax=1&ia=images
# 
# TODO
# https://www.allcdcovers.com/api
# https://musicbrainz.org/doc/Cover_Art_Archive/API
# 
# über den Schlüssel von %params wird die Priorität der Datenabfrage gesteuert
# zb. 2_itunes -> Prio 2, erste wenn myuuzik nichts gefunden hat
#
# 3. Spotify: http://jsfiddle.net/JMPerez/0u0v7e1b/
#    https://developer.spotify.com/web-api/
#
# 4. LastFM
#    http://www.last.fm/api
####################################
#------------------------------------
# Laedt ein Cover herunter
sub MediaList_DownloadCover($$$) {
  my ($device, $artist, $album) = @_;
  my $hash = $defs{$device};
  my $HttpResponse;
  my $HttpResponseErr;
  my @matches;

  my $search = "";
  $artist = undef if (lc($artist) =~ m/various/);  
  $search .= $artist ." " if($artist);
  $search .= $album;
  $search =~ s/\W/ /g; # alle sonderzeichen entfernen  

  my %params = ("1_myuuzik" => {"baseurl"=> "http://www.myuuzik.de/index.php?SearchIndex=Music",
                              "term"     => "&Keywords=" . uri_escape($search),
                              "pattern"  => "img src=\"(http:\/\/ecx\.images-amazon\.com\/images[^\"]+)\"",},
                "3_itunes"  => {"baseurl"=> "https://itunes.apple.com/search?",
                              "term"     => "term=" . uri_escape($search),
                              "pattern"  => "\"artworkUrl100\"\:\"(http[^\"]+)\"",},
                "2_spotify" => {"baseurl"=> "https://api.spotify.com/v1/search?type=album&",
                              "term"     => "q=" . uri_escape($search),
                              "pattern"  => "\"url\"\ : \"(http[^\"]+)\"",},
                "3_lastfm_1"=> {"baseurl"=> "http://ws.audioscrobbler.com/2.0/?method=album.search&api_key=f3a26c7c8b4c4306bc382557d5c04ad5&",
                              "term"     => "album=" . uri_escape($album),
                              "pattern"  => "\<image\ size=\"extralarge\">(.+)<\/image>",},
               );  

  foreach my $engine (sort keys(%params)) {

    my $url  = "$params{$engine}{baseurl}" . "$params{$engine}{term}";
    Log3 $device, 4, "DownloadCover: Hole URL: ". $url;

    my $param = {     url         => $url,
                      timeout     => 5,
                      hash        => $hash,    # Muss gesetzt werden, damit die Callback funktion wieder $hash hat
                      method      => "GET",     # Lesen von Inhalten
                      header     => "User-Agent: Mozilla/5.0 (Windows NT 6.2; Win64; x64; rv:10.0) Gecko/20100101 Firefox/10.0"
                  };
    ($HttpResponseErr, $HttpResponse) = HttpUtils_BlockingGet($param);
    
    if(length($HttpResponseErr) > 0) {
    
      Log3 $device, 3, "GetCover: Fehler beim abrufen der Daten";
      Log3 $device, 3, "GetCover: " . $HttpResponseErr; 
    } 
#return Dumper($HttpResponse);    
    @matches = ( $HttpResponse =~ /$params{$engine}{pattern}/igm );
#return Dumper(@matches);
    last if($matches[0]);
  }
  if($matches[0]) {
 
    return $matches[0];
  } else {
    Log3 $device, 4, "GetCover: Cover nicht auffindbar: ".$search;
    return undef;
  }
}

####################################
# Funktion checkt, ob im angegebenen Pfad 
# eine CoverDatei liegt
####################################
#------------------------------------
# Sucht ein Cover im lokalen Verzeichnis
sub MediaList_CheckCoverAtPath($$) {
  my ($device, $fullfile) = @_;
  my $cover;
  #my $PathReplaceFrom = "/media/music/";
  #my $PathReplaceTo   = "https://192.168.10.30/music/";
  my $PathReplaceFrom     = ($defs{$device}{ROOT} =~ s{/+$}{}r)."/";
  my $PathReplaceTo       = AttrVal($device, "MediaList_PathReplaceToPic", undef);

  my($file, $dir, $ext) = fileparse($fullfile, qr"\..[^.]*$");

  opendir(my $dh, $dir) || die "$dir: $!";
  while(my $filename = readdir($dh)) {
    Log3 $device, 5, "Checke Cover in $dir: $filename";
    if(lc($filename) =~ m/front.*\.jpg/ || lc($filename) =~ m/cover.*\.jpg/) {
      $cover = $dir.$filename;
      $cover =~ s/^\Q$PathReplaceFrom\E/$PathReplaceTo/ if ($PathReplaceFrom && $PathReplaceTo);
      return $cover;
    }
  }
  
  closedir($dh);

  return undef;
}

####################################
# Aus dem BlockingCall Readings aktualisieren
####################################
#------------------------------------
# Aktualisiert ein Reading anhand des Geraetenamens
sub MediaList_readingsSingleUpdateByName($$$) {
  my ($devName, $readingName, $readingVal) = @_;
  my $hash = $defs{$devName};
  #Log3 $hash, 4, "MediaList_readingsSingleUpdateByName: Dev:$devName Reading:$readingName Val:$readingVal";
  readingsSingleUpdate($defs{$devName}, $readingName, $readingVal, 1);
}

####################################
# die PlayList sortieren, Parameter
# 1. Hash
#-- PAH
# 2. SortiTem: Filename, Title, Random
# 3. order: asc, desc
####################################
#------------------------------------
# Sortiert die Titelliste
sub MediaList_playlist_sort {
  my ($json, $SortItem, $order) = @_; 
  my @data = @{MediaList_Decode($json)};
  @data = sort { ($a->{$SortItem}//'') cmp ($b->{$SortItem}//'') } @data;
  @data = reverse @data if $order eq 'desc';
  return JSON::XS->new->ascii(1)->encode(\@data);
}


####################################
# CrawlerRoutine zur Navigation im 
# Verzeichnis
####################################
#------------------------------------
# Navigiert im Musikverzeichnis
sub MediaList_Crawl($$) {
  my ($hash, $startdir) = @_;
  #my @e = split(/:\ /, $event);
  #my $startdir = $e[1];
  my @list; 
  my $SelItem;
  my $cmdBack = "Back";
  my $FolderIdent = "*";

  my $me = $hash->{NAME};
 

  my $root = abs_path($hash->{ROOT});
  #-- end Music root unavailable
  return $medialist_transtable{"music_root_unavailable"} unless defined $root;
  my $CurDir = ReadingsVal($me, "CurrentDir", $root);
  $CurDir = $root unless $CurDir eq $root || index($CurDir,"$root/")==0;
  $startdir =~ s/^\*//;
  $startdir = '/' unless length $startdir;
  my $candidate = $startdir eq 'Back' ? ($CurDir eq $root ? $root : dirname($CurDir)) :
    $startdir =~ m{^/} ? "$root$startdir" : "$CurDir/$startdir";
  $startdir = abs_path($candidate);
  #-- end Directory unavailable: $candidate
  return sprintf($medialist_transtable{"directory_unavailable_s"}, $candidate) unless defined $startdir && -d $startdir;
  #-- end Directory outside music root
  return $medialist_transtable{"directory_outside_music_root"} unless $startdir eq $root || index($startdir,"$root/")==0;
  $SelItem=$startdir;
  my $archive = abs_path(AttrVal($me,"MediaList_PlaylistDir", "$root"));
  $archive=undef if defined $archive && $archive eq $root;
  #-- end Archive is not a music directory
  return $medialist_transtable{"archive_is_not_a_music_directory"} if defined $archive && ($startdir eq $archive || index($startdir,"$archive/")==0);

  if (-d $startdir) {

    my $allowedExtensions = AttrVal($me, "MediaList_allowedExtensions", ".*");

    opendir(my $dh, $startdir) or return "$startdir: $!";
    while(my $filename =  readdir($dh)) {
      #-- PAH
      if( ($filename !~ m/^\..*/) && (-d $startdir."/".$filename) ) {
        my $real = abs_path("$startdir/$filename");
        next unless defined $real && index($real,"$root/")==0;
        next if defined $archive && ($real eq $archive || index($real,"$archive/")==0);
        next if $filename =~ /:/;
        $filename = $FolderIdent . $filename;
        push(@list, $filename);
      } 
    }
    closedir($dh); # nicht vergessen
  } 

  @list=sort(@list);
  unshift(@list, $cmdBack) unless($startdir eq $root);

  readingsBeginUpdate($hash);
  readingsBulkUpdate($hash, "FolderContent",  join(":", @list));
  readingsBulkUpdate($hash, "CurrentDir", $startdir);
  readingsBulkUpdate($hash, "SelectedItem", $SelItem);
  readingsEndUpdate($hash, 1);
  
  return undef;
}


#------------------------------------
# Dekodiert eine JSON-Titelliste
sub MediaList_Decode {


  my ($json)=@_;
  my $data=JSON::XS->new->decode($json);
  die $medialist_transtable{"invalid_playlist_structure"} . "\n" unless ref($data) eq 'ARRAY' && !grep { ref($_) ne 'HASH' || !defined $_->{File} } @$data;
  return $data;
}
#------------------------------------
# Validiert einen Playlistnamen
sub MediaList_Name {
  my ($n)=@_;
  die $medialist_transtable{"invalid_playlist_name"} . "\n" unless defined $n && $n =~ /\A[^\/\\\x00-\x1f;|,]+\z/ && $n !~ /\A\s|\s\z|\A\.|(?:\A|\s)(?:shuffle(?:=\S+)?|device=\S+|then=\S+)\z/i && $n !~ /\A(?:currentdir|playlist)\z/i;
  return $n;
}
#------------------------------------
# Erkennt reservierte temporaere Playlistnamen
sub MediaList_IsTemporary {
  my ($name)=@_;
  return defined($name) && $name =~ /\ATemporaer(?:_\d+)?\z/i;
}
#------------------------------------
# Vergibt eine dauerhaft fortlaufende temporaere Playlistnummer
sub MediaList_NextTemporary {
  my ($h,$dir,$protected)=@_;
  my $counter=MediaList_WorkPath($h).'.sequence';
  my $last=0;
  if (-e $counter || -l $counter) {
    my $value=MediaList_ReadBytes($counter);
    die $medialist_transtable{"invalid_temporary_playlist_counter"} . "\n" unless $value =~ /\A(\d{1,12})\n?\z/;
    $last=0+$1;
  }
  opendir my $dh,$dir or die sprintf($medialist_transtable{"open_archive_s"}, $!) . "\n";
  for my $file (readdir $dh) {
    next unless $file =~ /\ATemporaer_(\d{1,12})\.m3u\z/i;
    $last=$1 if $1>$last;
  }
  closedir $dh;
  my $name;
  do {
    die $medialist_transtable{"temporary_playlist_counter_exhausted"} . "\n" if $last>=999999999999;
    $last++;
    $name=sprintf('Temporaer_%06d',$last);
  } while ($protected->{$name} || -e "$dir/$name.m3u" || -l "$dir/$name.m3u");
  MediaList_Atomic($counter,"$last\n");
  return $name;
}
#------------------------------------
# Prueft die Konfiguration des Playlistarchivs
sub MediaList_ArchiveConfig {
  my ($h)=@_;
  my $n=$h->{NAME};
  my $mount=AttrVal($n,'MediaList_MountPoint','');
  if ($mount ne '') {
    open my $m,'<','/proc/self/mountinfo' or die $medialist_transtable{"cannot_check_mount"} . "\n";
    my $found=0;
    while (<$m>) {
      my @f=split / /;
      my $p=$f[4] // '';
      $p =~ s/\\([0-7]{3})/chr(oct($1))/eg;
      $found=1 if $p eq $mount;
    }
    close $m;
    die sprintf($medialist_transtable{"music_mount_unavailable_s"}, $mount) . "\n" unless $found;
  }
  my $dir=AttrVal($n,'MediaList_PlaylistDir', "$h->{ROOT}");
  my $out=$dir;
  my $ext='m3u';
  die $medialist_transtable{"playlist_directory_must_be_music_root"} . "\n" unless -d $dir && abs_path($dir) eq abs_path($h->{ROOT});
  my @protected=grep { length } split /,/,AttrVal($n,'MediaList_ProtectedPlaylists','');
  my %protected=map { MediaList_Name($_)=>1 } @protected;
  my $active='Temporaer';
  die $medialist_transtable{"active_name_conflicts_with_protected_playlist"} . "\n" if $protected{$active};
  return ($dir,$out,$ext,\%protected,$active);
}
#------------------------------------
# Liest eine Playlistdatei unveraendert
sub MediaList_ReadBytes {
  my ($path)=@_;
  die sprintf($medialist_transtable{"not_a_regular_playlist_s"}, $path) . "\n" unless -f $path && !-l $path;
  open my $f,'<:raw',$path or die sprintf($medialist_transtable{"read_s_s"}, $path, $!) . "\n";
  local $/;
  my $v=<$f>;
  close $f or die sprintf($medialist_transtable{"close_s_s"}, $path, $!) . "\n";
  return $v // '';
}
#------------------------------------
# Schreibt eine Datei atomar
sub MediaList_Atomic {
  my ($path,$bytes)=@_;
  die sprintf($medialist_transtable{"refusing_symlink_s"}, $path) . "\n" if -l $path;
  #-- end wenn -f $path && MediaList_ReadBytes($path) eq $bytes
  return 0 if -f $path && MediaList_ReadBytes($path) eq $bytes;
  my ($f,$tmp)=tempfile('.medialist-XXXXXXXX',DIR=>dirname($path),UNLINK=>0);
  my $ok=eval { binmode $f;
    print {$f} $bytes or die sprintf($medialist_transtable{"write_s"}, $!) . "\n";
    close $f or die sprintf($medialist_transtable{"close_s"}, $!) . "\n";
    my $mode=-e $path ? ((stat($path))[2] // 0644)&0777 : 0644;
    chmod $mode,$tmp or die "chmod: $!\n";
    rename $tmp,$path or die sprintf($medialist_transtable{"rename_s"}, $!) . "\n";
    1 };
  if (!$ok) {
    my $e=$@;
    close $f;
    unlink $tmp;
    die $e;
  }
  return 1;
}
#------------------------------------
# Zerlegt M3U-Daten in Eintraege
sub MediaList_Entries {
  my ($bytes)=@_;
  my @entries;
  my @pending;
  for my $line (split /\r?\n/,$bytes) {
    $line =~ s/^\xEF\xBB\xBF//;
    next if $line =~ /^\s*$/ || $line =~ /^#EXTM3U\s*$/i;
    if ($line =~ /^#/) {
      push @pending,$line;
      next;
    }
    push @entries, [@pending,$line];
    @pending=();
  }
  return @entries;
}
#------------------------------------
# Ermittelt einen kanonischen Titelpfad
sub MediaList_CanonicalPath {
  my ($h,$p)=@_;
  my $root=$h->{ROOT};
  $root =~ s{/+$}{};
  my $from="$root/";
  my $to=AttrVal($h->{NAME},'MediaList_PathReplaceTo','');
  if (index($p,"$root/")==0) {
    $p=substr($p,length($root)+1);
  }
  elsif (length($to) && index($p,$to)==0) {
    $p=substr($p,length($to));
  }
  elsif (length($from) && index($p,$from)==0) {
    $p=substr($p,length($from));
  }
  die sprintf($medialist_transtable{"invalid_archive_track_path_s"}, $p) . "\n" if !length($p) || $p =~ m{^/|^#|[\x00-\x1f]|(?:^|/)\.\.(?:/|$)};
  return $p;
}
#------------------------------------
# Serialisiert die Arbeitsplaylist
sub MediaList_WorkBytes {
  my ($h,$which)=@_;
  my $data=MediaList_Decode(ReadingsVal($h->{NAME},$which,'[]'));
  return MediaList_TrackBytes($h,$data);
}
#------------------------------------
# Serialisiert Titel als M3U
sub MediaList_TrackBytes {
  my ($h,$data)=@_;
  my @lines;
  for my $t (@$data) {
    my $p=MediaList_CanonicalPath($h,$t->{ArchivePath}//$t->{File});
    my $title=$t->{Title}//basename($p);
    $title =~ s/[\r\n]/ /g;
    push @lines,encode('UTF-8',"#EXTINF:".($t->{Time}||-1).",$title\n$p\n");
  }
  return "#EXTM3U\n".join('',@lines);
}
#------------------------------------
# Erzeugt Titeldaten aus M3U-Eintraegen
sub MediaList_TracksFromBytes {
  my ($h,$bytes)=@_;
  my @tracks;
  for my $e (MediaList_Entries($bytes)) {
    my $p=MediaList_CanonicalPath($h,decode('UTF-8',$e->[-1]));
    my $title=basename($p);
    my $time=0;
    for (@$e) { if (/^#EXTINF:(-?\d+),(.*)$/) {
        $time=$1>0?$1:0;
        $title=decode('UTF-8',$2);
      } }
    push @tracks,{File=>"$h->{ROOT}/$p",ArchivePath=>$p,Title=>$title,Artist=>'',Album=>'',Time=>$time,Cover=>'images/cd-empty.png'};
  }
  return \@tracks;
}
#------------------------------------
# Migriert die bisherige Arbeitsplaylist
sub MediaList_MigrateWorklist {
  my ($h)=@_;
  #-- end wenn exists $h->{READINGS}{worklist}
  return if exists $h->{READINGS}{worklist};
  my $n=$h->{NAME};
  my $tracks=eval {MediaList_Decode(ReadingsVal($n,'playlist','[]'))};
  if (!$tracks) {
    readingsSingleUpdate($h,'workliststatus','error',1);
    return;
  }
  MediaList_SetWorking($h,$tracks,ReadingsVal($n,'playlistname','MyNewPlaylist'),ReadingsVal($n,'playlistmodified',0));
  delete $h->{READINGS}{$_} for qw(playlist playlistname playlistduration playlistmodified);
}
#------------------------------------
# Aktualisiert die Arbeitsplaylist und ihre Readings
sub MediaList_SetWorking {
  my ($h,$tracks,$name,$modified)=@_;
  my $duration=0;
  $duration+=($_->{Time}//0) for @$tracks;
  readingsBeginUpdate($h);
  readingsBulkUpdate($h,'worklist',JSON::XS->new->ascii(1)->encode($tracks));
  readingsBulkUpdate($h,'worklistname',$name);
  readingsBulkUpdate($h,'worklistduration',$duration);
  readingsBulkUpdate($h,'worklistmodified',$modified);
  readingsBulkUpdate($h,'worklistcount',scalar @$tracks);
  readingsBulkUpdate($h,'workliststatus',@$tracks?'ready':'empty');
  readingsEndUpdate($h,1);
}
#------------------------------------
# Erzeugt die exportierbaren Playlistdaten
sub MediaList_ExportBytes {
  my ($h,$bytes)=@_;
  my $n=$h->{NAME};
  my $from=($h->{ROOT} =~ s{/+$}{}r)."/";
  my $to=AttrVal($n,'MediaList_PathReplaceTo','');
  my @out;
  for my $e (MediaList_Entries($bytes)) {
    my $p=MediaList_CanonicalPath($h,decode('UTF-8',$e->[-1]));
    my $full="$h->{ROOT}/$p";
    $full =~ s/^\Q$from\E/$to/ if length $from;
    push @out,join("",map {"$_\n"} grep { /^#EXTINF:/ } @$e[0..$#$e-1]).encode('UTF-8',$full)."\n";
  }
  return "#EXTM3U\n".join('',@out);
}
#------------------------------------
# Erzeugt die konfigurierbare Auswahl der Wiedergabequellen
sub MediaList_PlayerOriginList {
  my ($h,$list)=@_;
  my $n=$h->{NAME};
  my %alias;
  my %seen;
  my @origins;

  #-- Attribute einlesen und UTF-8 dekodieren
  my $aliases=AttrVal($n,'MediaList_PlayerOrigins','');
  utf8::decode($aliases) unless utf8::is_utf8($aliases);
  my $fixed=AttrVal($n,'MediaList_PlayerFixedOrigins','');
  utf8::decode($fixed) unless utf8::is_utf8($fixed);

  for my $pair (split /,/,$aliases) {
    my ($label,$value)=split /=/,$pair,2;
    $alias{$label}=$value if defined $value && length $value;
  }
  for my $pair (split /,/,$fixed) {
    my ($value,$label)=split /=/,$pair,2;
    next unless length $value;
    $label=$value unless defined $label && length $label;
    next if $seen{$value}++;
    push @origins,{value=>$value,label=>$label};
  }
  for my $item (sort {lc($a->{name}) cmp lc($b->{name}) || $a->{name} cmp $b->{name}} @$list) {
    my $label=$item->{name};
    my $value=$alias{$label}//$label;
    next if $seen{$value}++;
    push @origins,{value=>$value,label=>$label};
  }
  return JSON::XS->new->ascii(1)->encode(\@origins);
}
#------------------------------------
# Aktualisiert die Liste gespeicherter Playlists
sub MediaList_ArchiveList {
  my ($h,$dir,$ext,$protected)=@_;
  opendir my $dh,$dir or die sprintf($medialist_transtable{"open_archive_s"}, $!) . "\n";
  my @list;
  my @temporary;
  for my $f (sort readdir $dh) {
    next unless $f =~ /\A(.+)\.\Q$ext\E\z/;
    my $n=$1;
    next unless -f "$dir/$f" && !-l "$dir/$f";
    my @e=MediaList_Entries(MediaList_ReadBytes("$dir/$f"));
    my $entry={name=>$n,tracks=>scalar @e,protected=>$protected->{$n}?1:0};
    if (MediaList_IsTemporary($n)) {
      push @temporary,$entry;
    } else {
      push @list,$entry;
    }
  }
  closedir $dh;
  readingsBeginUpdate($h);
  readingsBulkUpdate($h,'playlistarchive',JSON::XS->new->ascii(1)->encode(\@list));
  readingsBulkUpdate($h,'PlayerOrigins',MediaList_PlayerOriginList($h,\@list));
  readingsBulkUpdate($h,'playlisttemporary',JSON::XS->new->ascii(1)->encode(\@temporary));
  readingsEndUpdate($h,1);
}
# V7: one editable worklist, named playable M3U files, asynchronous change hook.
#------------------------------------
# Ermittelt den Pfad der Arbeitsdatei
sub MediaList_WorkPath {
  my ($h)=@_;
  my $dir=abs_path(AttrVal($h->{NAME},'MediaList_CacheFileDir','cache/')) or die $medialist_transtable{"cache_unavailable"} . "\n";
  my $root=abs_path($h->{ROOT}) or die $medialist_transtable{"music_root_unavailable"} . "\n";
  die $medialist_transtable{"cache_must_be_outside_music_root"} . "\n" if $dir eq $root || index($dir,"$root/")==0;
  return "$dir/medialist-".unpack('H*',$h->{NAME})."-working.m3u";
}
#------------------------------------
# Setzt oder loest die Bearbeitungssperre
sub MediaList_Lock {
  my ($h,$owner)=@_;
  readingsBeginUpdate($h);
  readingsBulkUpdate($h,'worklistlocked',length($owner)?1:0);
  readingsBulkUpdate($h,'worklistowner',$owner||'none');
  readingsEndUpdate($h,1);
}
#------------------------------------
# Speichert die Arbeitsplaylist
sub MediaList_WorkPersist {
  my ($h)=@_;
  MediaList_Atomic(MediaList_WorkPath($h),MediaList_WorkBytes($h,'worklist'));
}
#------------------------------------
# Verarbeitet Archiv- und Wiedergabekommandos
sub MediaList_ArchiveCommand {
  my ($h,$cmd,$par)=@_;
  my $n=$h->{NAME};
  die $medialist_transtable{"playlist_operation_running"} . "\n" if $h->{helper}{pending};
  my ($dir,$out,$ext,$protected,$active)=MediaList_ArchiveConfig($h);
  if ($cmd eq 'Playlist_List') {
    MediaList_ArchiveList($h,$dir,$ext,$protected);
    return;
  }
  if ($cmd eq 'Playlist_Cleanup') {
    die $medialist_transtable{"usage_playlist_cleanup_dryrun"} . "\n" unless $par eq '' || $par eq 'dryrun';
    die $medialist_transtable{"finish_editing_first"} . "\n" if ReadingsVal($n,'worklistlocked',0);
    MediaList_TemporaryCleanup($h,$par eq 'dryrun','',0);
    return;
  }
  my $name=$par || ReadingsVal($n,'worklistname','MyNewPlaylist');
  if ($cmd eq 'Playlist_Rename') {
    my ($old,$new)=split /\s+=>\s+/,$par,2;
    MediaList_Name($old);
    MediaList_Name($new);
    die $medialist_transtable{"protected_or_reserved_playlist"} . "\n" if $protected->{$old} || $protected->{$new} || MediaList_IsTemporary($old) || MediaList_IsTemporary($new);
    die $medialist_transtable{"finish_editing_first"} . "\n" if ReadingsVal($n,'worklistlocked',0);
    die $medialist_transtable{"destination_exists"} . "\n" if -e "$dir/$new.m3u" || -l "$dir/$new.m3u";
    die $medialist_transtable{"source_unavailable"} . "\n" unless -f "$dir/$old.m3u" && !-l "$dir/$old.m3u";
    rename "$dir/$old.m3u","$dir/$new.m3u" or die sprintf($medialist_transtable{"rename_s"}, $!) . "\n";
    MediaList_ArchiveList($h,$dir,$ext,$protected);
    return MediaList_Changed($h,'');
  }
  if ($cmd =~ /^Playlist_(Save|Read|Drop)$/) {
    MediaList_Name($name);
    my $path="$dir/$name.m3u";
    die $medialist_transtable{"protected_or_reserved_playlist"} . "\n" if ($cmd ne 'Playlist_Read' && $protected->{$name}) || ($cmd eq 'Playlist_Save' && MediaList_IsTemporary($name)) || ($cmd eq 'Playlist_Drop' && $name eq $active);
    if ($cmd eq 'Playlist_Read') {
      MediaList_WorkPath($h);
      my $tracks=MediaList_TracksFromBytes($h,MediaList_ReadBytes($path));
      MediaList_SetWorking($h,$tracks,$name,0);
      MediaList_WorkPersist($h);
      MediaList_Lock($h,$h->{helper}{request_owner});
      return;
    }
    if ($cmd eq 'Playlist_Save') {
      my $bytes=MediaList_WorkBytes($h,'worklist');
      die $medialist_transtable{"playlist_empty"} . "\n" unless MediaList_Entries($bytes);
      MediaList_Atomic($path,$bytes);
      readingsSingleUpdate($h,'worklistname',$name,1);
      readingsSingleUpdate($h,'worklistmodified',0,1);
      MediaList_Lock($h,'');
    } else {
      die $medialist_transtable{"finish_editing_first"} . "\n" if ReadingsVal($n,'worklistlocked',0);
      die $medialist_transtable{"playlist_unavailable"} . "\n" unless -f $path && !-l $path;
      unlink $path or die sprintf($medialist_transtable{"delete_s"}, $!) . "\n";
    }
    MediaList_ArchiveList($h,$dir,$ext,$protected);
    return MediaList_Changed($h,'');
  }
  die $medialist_transtable{"unsupported_command"} . "\n" unless $cmd eq 'Play';
  my $dev=AttrVal($n,'MediaList_PlayerDevice','');
  $dev=$1 if $par =~ s/(?:^|\s+)device=(\S+)$//;
  die $medialist_transtable{"shuffle_is_a_player_operation"} . "\n" if $par =~ /(?:^|\s)shuffle(?:=\S+)?(?:\s|$)/;
  my $source=$par||'currentdir';
  my $target=$source;
  my $bytes;
  my $temporary=0;
  if ($source eq 'playlist' || $source eq 'currentdir' || $source eq 'artist-internal') {
    $temporary=1;
    $bytes=$source eq 'artist-internal'?MediaList_TrackBytes($h,$h->{helper}{artist_tracks}):MediaList_WorkBytes($h,$source eq 'playlist'?'worklist':'currentdir_playlist');
  } else {
    my $query=$source;
    my $status='error';
    my $ok=eval {
      MediaList_Name($source);
      opendir my $dh,$dir or die sprintf($medialist_transtable{"open_archive_s"}, $!) . "\n";
      my @matches = grep { lc($_) eq lc("$source.m3u") } readdir $dh;
      closedir $dh;
      die sprintf($medialist_transtable{"ambiguous_playlist_name_s"}, $source) . "\n" if @matches > 1;
      if (!@matches) {
        $status='notfound';
        die sprintf($medialist_transtable{"playlist_not_found_s"}, $source) . "\n";
      }
      ($source = $matches[0]) =~ s/\.m3u$//i;
      $target = $source;
      $bytes=MediaList_ReadBytes("$dir/$source.m3u");
      die $medialist_transtable{"playlist_empty"} . "\n" unless MediaList_Entries($bytes);
      1;
    };
    if (!$ok) {
      my $error=$@ || $medialist_transtable{"playlist_operation_failed"} . "\n";
      MediaList_PlayResult($h,$dev,$source,'',$status,'playlist',$query,'',$error);
      die $error;
    }
  }
  die $medialist_transtable{"playlist_empty"} . "\n" unless MediaList_Entries($bytes);
  $target=MediaList_NextTemporary($h,$dir,$protected) if $temporary;
  my $file="$dir/$target.m3u";
  my $origin=$target;
  for my $pair (split /,/,AttrVal($n,'MediaList_PlayerOrigins','')) {
    my ($k,$v)=split /=/,$pair,2;
    $origin=$v if defined $v && $k eq $target;
  }
  my $start=AttrVal($n,'MediaList_PlayerStartCommand','');
  die $medialist_transtable{"player_device_or_start_command_missing"} . "\n" unless $defs{$dev} && length $start;
  die $medialist_transtable{"playlistid_placeholder_no_longer_supported"} . "\n" if $start =~ /<playlistid>/;
  my %replace=(fullfile_urlencoded=>uri_escape(encode('UTF-8',$file)),fullfile=>$file,filename=>$target,fileext=>'.m3u',device=>$dev,origin=>$origin);
  $start =~ s/<(fullfile_urlencoded|fullfile|filename|fileext|device|origin)>/$replace{$1}/ge;
  my $command="set $dev $start";
  if ($temporary) {
    die $medialist_transtable{"temporary_playlist_already_exists"} . "\n" if -e $file || -l $file;
    MediaList_Atomic($file,$bytes);
    readingsSingleUpdate($h,'playlisttemporarylatest',$target,1);
    MediaList_TemporaryCleanup($h,0,$command,1);
    return;
  }
  MediaList_PlayResult($h,$dev,$source,'','found','playlist',$par,'','found');
  my $err=AnalyzeCommandChain(undef,$command);
  die "$err\n" if defined $err && length $err;
}
#------------------------------------
# Bereinigt nummerierte temporaere Playlisten nach externer Freigabe
sub MediaList_TemporaryCleanup {
  my ($h,$dry,$command,$created)=@_;
  my $n=$h->{NAME};
  my $hook=AttrVal($n,'MediaList_TemporaryInUseCommand','');
  my $keep=AttrVal($n,'MediaList_TemporaryKeep',5);
  my $p={hash=>$h,command=>$command};
  $h->{helper}{pending}=$p;
  readingsSingleUpdate($h,'playlistbusy',1,1);
  my $done=sub {
    MediaList_SetLanguage();
    my ($err,$used)=@_;
    #-- end obsolete callback
    return unless $h->{helper}{pending} && $h->{helper}{pending}==$p;
    my @deleted;
    my @retained;
    my @candidates;
    my $ok=eval {
      die "$err\n" if $err;
      die $medialist_transtable{"invalid_keep_count"} . "\n" unless $keep =~ /\A[0-9]{1,6}\z/ && $keep>=1;
      die $medialist_transtable{"invalid_in_use_list"} . "\n" unless ref($used) eq 'ARRAY';
      my %used=map { $_=>1 } @$used;
      my ($dir,$out,$ext,$protected)=MediaList_ArchiveConfig($h);
      opendir my $dh,$dir or die sprintf($medialist_transtable{"open_archive_s"}, $!) . "\n";
      my @files=grep { /\ATemporaer_[0-9]{1,12}\.m3u\z/ && -f "$dir/$_" && !-l "$dir/$_" } readdir $dh;
      closedir $dh;
      @files=sort { substr($b,10,-4)<=>substr($a,10,-4) || $b cmp $a } @files;
      my $i=0;
      for my $file (@files) {
        my $name=substr($file,0,-4);
        my $recent=$i++<$keep;
        if ($recent || $used{$name} || $protected->{$name}) {
          push @retained,$name.':'.($recent?'recent':$used{$name}?'in use':'protected');
          next;
        }
        push @candidates,$name;
        next if $dry;
        die sprintf($medialist_transtable{"unsafe_file_s"}, $file) . "\n" unless -f "$dir/$file" && !-l "$dir/$file";
        unlink "$dir/$file" or die sprintf($medialist_transtable{"delete_s_s"}, $file, $!) . "\n";
        push @deleted,$name;
      }
      1;
    };
    my $error=$ok?'':($@||$medialist_transtable{"cleanup_failed"});
    delete $h->{helper}{pending};
    RemoveInternalTimer($p);
    delete $p->{cleanupdone};
    readingsBeginUpdate($h);
    readingsBulkUpdate($h,'playlistcleanupstatus',$error?'skipped':$dry?'dryrun':'done');
    readingsBulkUpdate($h,'playlistcleanupmessage',$error||'OK');
    readingsBulkUpdate($h,'playlistcleanupcandidates',JSON::XS->new->ascii(1)->encode(\@candidates));
    readingsBulkUpdate($h,'playlistcleanupretained',JSON::XS->new->ascii(1)->encode(\@retained));
    readingsBulkUpdate($h,'playlistcleanupdeleted',JSON::XS->new->ascii(1)->encode(\@deleted));
    readingsEndUpdate($h,1);
    if ($created || @deleted) {
      my $listed=eval {
        my ($dir,$out,$ext,$protected)=MediaList_ArchiveConfig($h);
        MediaList_ArchiveList($h,$dir,$ext,$protected);
        1;
      };
      Log3 $n,1,"[MediaList] Archive refresh: $@" unless $listed;
      MediaList_Changed($h,$command);
    } else {
      readingsSingleUpdate($h,'playlistbusy',0,1);
    }
  };
  $p->{cleanupdone}=$done;
  InternalTimer(gettimeofday()+90,'MediaList_TemporaryCleanupTimeout',$p,0);
  if (!$hook) {
    $done->('No temporary in-use hook configured');
    return;
  }
  my $ret=eval $hook;
  my $err=$@;
  $done->($err||$ret) if $err || (defined $ret && length $ret);
}
#------------------------------------
# Beendet eine haengende Bereinigungspruefung ohne Loeschung
sub MediaList_TemporaryCleanupTimeout {
  MediaList_SetLanguage();
  my ($p)=@_;
  $p->{cleanupdone}->($medialist_transtable{"temporary_cleanup_timeout"});
}
#------------------------------------
# Startet die externe Verarbeitung einer Playlistaenderung
sub MediaList_Changed {
  my ($h,$command)=@_;
  my $hook=AttrVal($h->{NAME},'MediaList_PlaylistChangeCommand','');
  my $p={command=>$command};
  $h->{helper}{pending}=$p;
  readingsSingleUpdate($h,'playlistbusy',1,1);
  readingsSingleUpdate($h,'playliststatus','processing',1);
  my $done=sub { my ($err)=@_;
    #-- end wenn nicht: $h->{helper}{pending} && $h->{helper}{pending}==$p
    return unless $h->{helper}{pending} && $h->{helper}{pending}==$p;
    MediaList_ChangeDone($h,$err);
  };
  #-- end wenn nicht: length $hook
  return $done->() unless length $hook;
  # Hook is a Perl expression accepting lexical $done (error string or undef).
  my $ret=eval $hook;
  my $err=$@;
  $done->($err||$ret) if $err || (defined $ret && length $ret);
  InternalTimer(gettimeofday()+800,'MediaList_ChangeTimeout',$p,0) if $h->{helper}{pending} && $h->{helper}{pending}==$p;
  $p->{hash}=$h if $h->{helper}{pending} && $h->{helper}{pending}==$p;
}
#------------------------------------
# Behandelt eine Zeitueberschreitung der externen Verarbeitung
sub MediaList_ChangeTimeout {
  MediaList_SetLanguage();
  my ($p)=@_;
  my $h=$p->{hash};
  #-- end wenn nicht: $h && $h->{helper}{pending} && $h->{helper}{pending}==$p
  return unless $h && $h->{helper}{pending} && $h->{helper}{pending}==$p;
  MediaList_ChangeDone($h,$medialist_transtable{"playlist_change_timeout"});
}
#------------------------------------
# Schliesst die externe Verarbeitung ab
sub MediaList_ChangeDone {
  MediaList_SetLanguage();
  my ($h,$err)=@_;
  my $p=delete $h->{helper}{pending} or return;
  RemoveInternalTimer($p);
  delete $p->{hash};
  if (!$err && length $p->{command}) {
    $err=AnalyzeCommandChain(undef,$p->{command});
  }
  readingsBeginUpdate($h);
  readingsBulkUpdate($h,'playlistbusy',0);
  readingsBulkUpdate($h,'playliststatus',$err?'error':length($p->{command})?'playing':'idle');
  readingsBulkUpdate($h,'playlistmessage',$err||$medialist_transtable{"command_submitted"});
  readingsEndUpdate($h,1);
}

# V3: archive editing and artist lookup.
#------------------------------------
# Validiert und relativiert einen Titelpfad
sub MediaList_RelTrack {
  my ($h,$p,$must)=@_;
  die $medialist_transtable{"invalid_track_path"} . "\n" unless defined $p && length $p && $p !~ /[\x00-\x1f]/;
  my $root=abs_path($h->{ROOT}) or die $medialist_transtable{"root_unavailable"} . "\n";
  my $path=File::Spec->file_name_is_absolute($p)?$p:"$root/$p";
  $path=encode('UTF-8',$path) if utf8::is_utf8($path);
  my $real=abs_path($path);
  if (!defined $real || !-f $real) {
    die $medialist_transtable{"track_unavailable"} . "\n" if $must;
    return undef;
  }
  die $medialist_transtable{"track_outside_music_root"} . "\n" unless index($real,"$root/")==0;
  my $rel=substr($real,length($root)+1);
  return utf8::is_utf8($rel) ? $rel : decode('UTF-8',$rel,Encode::FB_CROAK);
}
#------------------------------------
# Bearbeitet oder prueft eine gespeicherte Playlist
sub MediaList_EditArchive {
  MediaList_SetLanguage();
  my ($h,$op,$name,$file)=@_;
  my $result;
  my $msg;
  my $ok=eval {
    MediaList_Name($name);
    my ($dir,$out,$ext,$protected)=MediaList_ArchiveConfig($h);
    die $medialist_transtable{"playlist_operation_running"} . "\n" if $op ne 'Contains' && ($h->{helper}{pending} || ReadingsVal($h->{NAME},'worklistlocked',0));
    #-- Temporary playlists cannot be modified
    die $medialist_transtable{"temporary_playlist"} . "\n" if $op ne 'Contains' && MediaList_IsTemporary($name);
    my $path="$dir/$name.$ext";
    my $rel=MediaList_RelTrack($h,$file,$op eq 'Add');
    die $medialist_transtable{"invalid_track_path"} . "\n" if !defined $rel && (!defined $file || $file =~ /[\x00-\x1f]/ || $file =~ m{(?:^|/)\.\.(?:/|$)});
    $rel=$file unless defined $rel;
    my $bytes=MediaList_ReadBytes($path);
    my @entries=MediaList_Entries($bytes);
    my @keep;
    my $found=0;
    for my $e (@entries) {
      my $p=decode('UTF-8',$e->[-1]);
      my $r=eval { MediaList_RelTrack($h,MediaList_CanonicalPath($h,$p),0) };
      $r=$p unless defined $r;
      if ($r eq $rel) {
        $found++;
        next if $op eq 'Del';
      }
      push @keep,$e;
    }
    if ($op eq 'Contains') {
      $result=$found?1:0;
    } else {
      $result=$op eq 'Add'?($found?'exists':'added'):($found?'removed':'notfound');
      if ($result eq 'added') {
        push @keep,[encode('UTF-8',$rel)];
      }
      if ($result eq 'added' || $result eq 'removed') {
        MediaList_Atomic($path,($bytes =~ /^(?:\xEF\xBB\xBF)?#EXTM3U/i?"#EXTM3U\n":'').join('',map {join("\n",@$_)."\n"} @keep));
        MediaList_ArchiveList($h,$dir,$ext,$protected);
        MediaList_Changed($h,'');
      }
    }
    1;
  };
  if (!$ok) {
    $msg=$@||$medialist_transtable{"archive_edit_failed"};
    die $msg if $op eq 'Contains';
    $result='error';
  }
  #-- end wenn $op eq 'Contains'
  return $result if $op eq 'Contains';
  readingsBeginUpdate($h);
  readingsBulkUpdate($h,'playlisteditname',$name//'');
  readingsBulkUpdate($h,'playlisteditfile',$file//'');
  readingsBulkUpdate($h,'playlisteditstatus',$result);
  readingsBulkUpdate($h,'playlisteditmessage',$msg//$result);
  readingsEndUpdate($h,1);
  return $result;
}
#------------------------------------
# Fuegt einen Titel zum Archiv hinzu
sub MediaList_ArchiveAdd {
  my ($dev,@a)=@_;
  #-- end error
  return 'error' unless $defs{$dev};
  return MediaList_EditArchive($defs{$dev},'Add',@a);
}
#------------------------------------
# Entfernt einen Titel aus dem Archiv
sub MediaList_ArchiveDel {
  my ($dev,@a)=@_;
  #-- end error
  return 'error' unless $defs{$dev};
  return MediaList_EditArchive($defs{$dev},'Del',@a);
}
#------------------------------------
# Prueft die Mitgliedschaft eines Titels
sub MediaList_ArchiveContains {
  MediaList_SetLanguage();
  my ($dev,@a)=@_;
  die $medialist_transtable{"unknown_device"} . "\n" unless $defs{$dev};
  return MediaList_EditArchive($defs{$dev},'Contains',@a);
}

# V6: player-independent current-track archive interface.
# The player adapter supplies trackFile, trackFileStatus and trackPlaylistSource.
#------------------------------------
# Ermittelt die aktuell abgespielte Playlist
sub MediaList_CurrentPlaylist {
  MediaList_SetLanguage();
  my ($dev,$player)=@_;
  my $h=$defs{$dev} or return '';
  #-- end wenn nicht: $h->{TYPE} eq 'MediaList' && $defs{$player}
  return '' unless $h->{TYPE} eq 'MediaList' && $defs{$player};
  my $source=ReadingsVal($player,'trackPlaylistSource','');
  #-- end wenn nicht: length $source
  return '' unless length $source;
  my ($dir,$out,$ext,$protected,$active)=MediaList_ArchiveConfig($h);
  my $key=sub { my $v=shift;
    $v =~ tr/ /_/;
    return lc($v);
  };
  #-- end wenn MediaList_IsTemporary($source)
  return '' if MediaList_IsTemporary($source);
  opendir my $dh,$dir or die sprintf($medialist_transtable{"open_archive_s"}, $!) . "\n";
  my @names;
  for my $f (readdir $dh) {
    next unless $f =~ /\A(.+)\.\Q$ext\E\z/;
    my $name=$1;
    next unless -f "$dir/$f" && !-l "$dir/$f";
    next unless eval { MediaList_Name($name);
      1 };
    next if MediaList_IsTemporary($name);
    push @names,$name if $key->($name) eq $key->($source);
  }
  closedir $dh;
  return @names==1 ? $names[0] : '';
}

#------------------------------------
# Ermittelt die aktuell abgespielte Titeldatei
sub MediaList_CurrentTrackFile {
  MediaList_SetLanguage();

  my ($dev,$player)=@_;
  my $h=$defs{$dev} or die $medialist_transtable{"unknown_medialist_device"} . "\n";
  die $medialist_transtable{"invalid_medialist_device"} . "\n" unless $h->{TYPE} eq 'MediaList';
  die $medialist_transtable{"unknown_player"} . "\n" unless $defs{$player};
  die $medialist_transtable{"current_track_not_ready"} . "\n" unless ReadingsVal($player,'trackFileStatus','') eq 'ready';
  # Optional adapter guard against a playback change before the command.
  my $guard=$defs{$player}{helper}{MediaListTrackCurrent};
  die $medialist_transtable{"current_track_changed"} . "\n" if ref($guard) eq 'CODE' && !$guard->();
  my $file=ReadingsVal($player,'trackFile','');
  die $medialist_transtable{"current_track_is_not_an_mp3"} . "\n" unless $file =~ /\.mp3\z/i;
  MediaList_RelTrack($h,$file,1);
  return $file;
}

#------------------------------------
# Aktualisiert die Bearbeitungsmoeglichkeiten des aktuellen Titels
sub MediaList_CurrentTrackStatus {

  my ($dev,$player)=@_;
  my $ph=$defs{$player} or return;
  my ($name,$add,$remove)=('',0,0);
  my $ok=eval {
    my $file=MediaList_CurrentTrackFile($dev,$player);
    MediaList_ArchiveConfig($defs{$dev});
    $add=1;
    $name=MediaList_CurrentPlaylist($dev,$player);
    $remove=MediaList_ArchiveContains($dev,$name,$file) if length $name;
    1;
  };
  Log3($dev,4,"MediaList current track: $@") if !$ok && ReadingsVal($player,'trackFileStatus','') eq 'ready';
  readingsBeginUpdate($ph);
  readingsBulkUpdate($ph,'trackPlaylist',$name);
  readingsBulkUpdate($ph,'playlistCanAdd',$add);
  readingsBulkUpdate($ph,'playlistCanRemove',$remove?1:0);
  readingsEndUpdate($ph,1);
  return $name;
}

#------------------------------------
# Fuegt den aktuellen Titel einer Playlist hinzu
sub MediaList_AddCurrent {
  MediaList_SetLanguage();

  my ($dev,$player,$name)=@_;
  my $file=MediaList_CurrentTrackFile($dev,$player);
  MediaList_Name($name);
  my (undef,undef,undef,undef,$active)=MediaList_ArchiveConfig($defs{$dev});
  die $medialist_transtable{"cannot_edit_active_worklist_export"} . "\n" if MediaList_IsTemporary($name);
  my $r=MediaList_ArchiveAdd($dev,$name,$file);
  MediaList_CurrentTrackStatus($dev,$player);
  return $r;
}

#------------------------------------
# Entfernt den aktuellen Titel aus seiner Playlist
sub MediaList_RemoveCurrent {
  MediaList_SetLanguage();

  my ($dev,$player)=@_;
  my $file=MediaList_CurrentTrackFile($dev,$player);
  my $name=MediaList_CurrentPlaylist($dev,$player);
  die $medialist_transtable{"no_saved_current_playlist"} . "\n" unless length $name;
  my $r=MediaList_ArchiveDel($dev,$name,$file);
  MediaList_CurrentTrackStatus($dev,$player);
  return $r;
}

#------------------------------------
# Verarbeitet Get-Kommandos
sub MediaList_Get {
  MediaList_SetLanguage();

  my ($h,$dev,$cmd,@a)=@_;
  my $par=join(' ',@a);
  if (($cmd//'') eq 'Artist_SearchResult') {
    return ReadingsVal($h->{NAME},'artistmatches','[]');
  }
  if (($cmd//'') eq 'Playlist_ArchiveContains') {
    my ($n,$f)=split /\s+file=/,$par,2;
    my $r=eval {MediaList_EditArchive($h,'Contains',$n,$f)};
    return $@||$r;
  }
  return 'Unknown argument, choose one of Artist_SearchResult Playlist_ArchiveContains';
}
#------------------------------------
# Normalisiert einen Kuenstlernamen
sub MediaList_ArtistNorm {
  my ($v)=@_;
  $v=lc($v);
  $v =~ s/^the\s+//;
  $v =~ s/,\s*the$//;
  $v =~ s/\x{e4}/ae/g;
  $v =~ s/\x{f6}/oe/g;
  $v =~ s/\x{fc}/ue/g;
  $v =~ s/\x{df}/ss/g;
  $v=NFD($v);
  $v =~ s/\pM//g;
  $v =~ s/[\s_\-]+//g;
  return $v;
}
#------------------------------------
# Berechnet die Levenshtein-Distanz
sub MediaList_ArtistDistance {
  my ($left,$right)=@_;
  my @a=split //,$left;
  my @b=split //,$right;
  my @row=0..@b;
  for my $i (1..@a) {
    my @next=($i);
    for my $j (1..@b) {
      my @v=($row[$j]+1,$next[$j-1]+1,$row[$j-1]+($a[$i-1] ne $b[$j-1]));
      $next[$j]=$v[0]<$v[1]?$v[0]:$v[1];
      $next[$j]=$v[2] if $v[2]<$next[$j];
    } @row=@next;
  }
  return $row[-1];
}
#------------------------------------
# Aktualisiert den Kuenstlerindex im Hintergrund
sub MediaList_ArtistWarmup {
  my ($h)=@_;
  #-- end wenn nicht: $defs{$h->{NAME}}
  return unless $defs{$h->{NAME}};
  if ($h->{helper}{artist_job} || $h->{helper}{pending} || $h->{helper}{RUNNING_PID}) {
    InternalTimer(gettimeofday()+15,'MediaList_ArtistWarmup',$h,0);
    return;
  }
  MediaList_ArtistStart($h,'Artist_Refresh','');
}
#------------------------------------
# Ermittelt den Pfad des Kuenstlerindex
sub MediaList_ArtistCacheFile {
  my ($h)=@_;
  my $name=$h->{NAME};
  $name =~ s/[^a-zA-Z0-9_.-]/_/g;
  return File::Spec->catfile(AttrVal($h->{NAME},'MediaList_CacheFileDir','cache/'),"medialist-$name-artists.json");
}
#------------------------------------
# Validiert und startet einen asynchronen Kuenstlerauftrag
sub MediaList_ArtistStart {
  my ($h,$cmd,$par,$owner)=@_;
  $owner //= '';
  #-- end Owner required
  return $medialist_transtable{"owner_required"} if $cmd =~ /^(?:Artist_Playlist|Artist_Add)$/ && ($owner eq '' || $owner eq 'none');
  my $n=$h->{NAME};
  #-- end Operation running
  return $medialist_transtable{"operation_running"} if $h->{helper}{artist_job} || $h->{helper}{pending} || $h->{helper}{RUNNING_PID};
  my $album='random';
  my @opts;
  $par =~ s/^artist=// if $cmd eq 'Play';
  while ($par =~ s/\s+(shuffle(?:=\S+)?|device=\S+)$//) { unshift @opts,$1;
  }
  if ($par =~ s/\s+album=(.+)$//) {
    $album=$1;
  }
  #-- end Artist name required
  return $medialist_transtable{"artist_name_required"} if $cmd ne 'Artist_Refresh' && !length $par;
  my $ttl=AttrVal($n,'MediaList_ArtistCacheLifetime',3600);
  #-- end Invalid cache lifetime
  return $medialist_transtable{"invalid_cache_lifetime"} unless $ttl =~ /^\d+$/;
  my $dirs=AttrVal($n,'MediaList_ArtistSearchDirs','.,_Filmmusik,_Klassik');
  my $key=join('|',$h->{ROOT},$dirs,AttrVal($n,'MediaList_PlaylistDir',''));
  my $cache=$h->{helper}{artist_cache};
  if (!$cache) {
    $cache=eval {JSON::XS->new->utf8->decode(MediaList_ReadBytes(MediaList_ArtistCacheFile($h)))};
    $h->{helper}{artist_cache}=$cache if ref($cache) eq 'HASH';
  }
  my $valid=ref($cache) eq 'HASH' && ($cache->{key}//'') eq $key && ref($cache->{index}) eq 'ARRAY';
  my $index=($cmd ne 'Artist_Refresh' && $valid)?$cache->{index}:undef;
  my $stale=$valid && time()-($cache->{time}//0)>=$ttl;
  readingsSingleUpdate($h,'artistindexstatus',defined($index)?'ready':$valid?'refreshing':'building',1);

  if ($cmd eq 'Play' && !grep { /^device=/ } @opts) {

    my $dev=AttrVal($n,'MediaList_PlayerDevice','');
    #-- end Player device missing
    return $medialist_transtable{"player_device_missing"} unless length $dev;
    push @opts,"device=$dev";
  }
  #-- end Shuffle is a player operation
  return $medialist_transtable{"shuffle_is_a_player_operation"} if grep { /^shuffle/ } @opts;
  my $job={name=>$n,root=>$h->{ROOT},dirs=>$dirs,archive=>AttrVal($n,'MediaList_PlaylistDir',"$h->{ROOT}"),cmd=>$cmd,query=>$par,album=>$album,index=>$index,key=>$key,stale=>$stale,started=>scalar(gettimeofday()),opts=>join(' ',@opts),owner=>$owner};
  $h->{helper}{artist_job}=$job;
  readingsSingleUpdate($h,'workliststatus','building',1) if $cmd =~ /^(?:Artist_Playlist|Artist_Add)$/;
  readingsSingleUpdate($h,'artiststatus','searching',1);
  my $pid=BlockingCall('MediaList_ArtistWorker',encode_base64(JSON::XS->new->utf8->encode($job),''),'MediaList_ArtistDone',120,'MediaList_ArtistAbort',$h);
  if (!$pid) {
    MediaList_ArtistAbort($h);
    return $medialist_transtable{"cannot_start_artist_worker"};
  }
  $h->{helper}{artist_pid}=$pid;
  return undef;
}
#------------------------------------
# Sucht Kuenstler und waehlt Album und Titel aus
sub MediaList_ArtistWorker {
  MediaList_SetLanguage();
  my ($arg)=@_;
  my $j=JSON::XS->new->utf8->decode(decode_base64($arg));
  my $r={name=>$j->{name}};
  my $started=gettimeofday();
  eval {
    my $root=abs_path($j->{root}) or die $medialist_transtable{"root_unavailable"} . "\n";
    my $archive=abs_path($j->{archive})//'';
    my $index=$j->{index};
    if (!defined $index) {
      my @idx;
      my %seen;
      my %bases=map { (abs_path("$root/$_")//'')=>1 } split /,/,$j->{dirs};
      for my $d (split /,/,$j->{dirs}) {
        my $base=abs_path("$root/$d");
        next unless defined $base && ($base eq $root || index($base,"$root/")==0);
        opendir my $dh,$base or die sprintf($medialist_transtable{"open_s_s"}, $base, $!) . "\n";
        for my $f (sort readdir $dh) {
          next if $f =~ /^\./ || !-d "$base/$f" || -l "$base/$f";
          my $p="$base/$f";
          next if $p eq $archive || $f eq '_Playlists' || $bases{$p};
          next if $seen{$p}++;
          push @idx,{name=>$f,norm=>MediaList_ArtistNorm($f),path=>substr($p,length($root)+1)};
        }
        closedir $dh;
      }
      $index=\@idx;
      $r->{index}=$index;
      $r->{indexduration}=gettimeofday()-$started;
    }
    if ($j->{cmd} ne 'Artist_Refresh') {
      my $searchstart=gettimeofday();
      my $q=MediaList_ArtistNorm($j->{query});
      die $medialist_transtable{"empty_normalized_query"} . "\n" unless length $q;
      my @matches;
      for my $tier (0..3) { for my $e (@$index) {
          my $v=$e->{norm}//MediaList_ArtistNorm($e->{name});
          my $dist=0;
          next if $tier==0 && $e->{name} ne $j->{query};
          next if $tier==1 && $v ne $q;
          next if $tier==2 && index($v,$q)<0 && index($q,$v)<0;
          if ($tier==3) {
            next if abs(length($v)-length($q))>3;
            $dist=MediaList_ArtistDistance($q,$v);
            next if $dist>3 || $dist>length($q)/3;
          }
          push @matches,{%$e,rank=>$tier,distance=>$dist};
        }
        last if @matches;
      }

      @matches=sort {$a->{rank}<=>$b->{rank} || $a->{distance}<=>$b->{distance} || $a->{path} cmp $b->{path}} @matches;
      $r->{matches}=\@matches;
      $r->{searchduration}=gettimeofday()-$searchstart;
      if (@matches) {
        my $m=$matches[0];
        $r->{match}=$m;
        my $base="$root/$m->{path}";
        my $selected=$base;
        if ($j->{cmd} ne 'Artist_Search') {
          opendir my $dh,$base or die sprintf($medialist_transtable{"open_artist_s"}, $!) . "\n";
          my @items=sort readdir $dh;
          closedir $dh;
          my @albums=grep {!/^\./ && -d "$base/$_" && !-l "$base/$_"} @items;
          my @direct=grep {/\.(?:mp3|flac|ogg|m4a|wav|aac)$/i && -f "$base/$_"} @items;
          my $mode=$j->{album};
          if ($mode ne 'all' && (@albums && (!@direct || $mode ne 'random'))) {
            my $album;
            if ($mode eq 'random') {$album=$albums[int rand @albums]} elsif ($mode eq 'latest') {($album)=sort {((stat("$base/$b"))[9]//0)<=>((stat("$base/$a"))[9]//0) || $a cmp $b} @albums} else {($album)=grep {MediaList_ArtistNorm($_) eq MediaList_ArtistNorm($mode)} @albums;
              die $medialist_transtable{"album_not_found"} . "\n" unless defined $album;
            }
            $selected="$base/$album";
            $r->{album}=$album;
          } elsif ($mode ne 'all' && $mode ne 'random') {die $medialist_transtable{"album_not_found"} . "\n";
          }
          $r->{directory}=substr($selected,length($root)+1);
          if ($j->{cmd} ne 'Artist_Select') {
            my @tracks;
            File::Find::find({no_chdir=>1,wanted=>sub {my $p=$File::Find::name;
                #-- end wenn -l $p || !-f $p || $p !~ /\.(?:mp3|flac|ogg|m4a|wav|aac)$/i
                return if -l $p || !-f $p || $p !~ /\.(?:mp3|flac|ogg|m4a|wav|aac)$/i;
                my $rel=substr($p,length($root)+1);
                push @tracks,{File=>$p,ArchivePath=>$rel,Title=>basename($p),Artist=>$m->{name},Album=>$r->{album}//'',Time=>0,Cover=>'images/cd-empty.png'};
              }},$selected);
            @tracks=sort {$a->{File} cmp $b->{File}} @tracks;
            die $medialist_transtable{"no_music_files_found"} . "\n" unless @tracks;
            $r->{tracks}=\@tracks;
          }
        }
      }
    }
    1;
  } or $r->{error}=$@||$medialist_transtable{"artist_worker_failed"};
  if (defined $r->{error} && !utf8::is_utf8($r->{error})) {
    my $decoded = eval { decode('UTF-8', $r->{error}, Encode::FB_CROAK | Encode::LEAVE_SRC) };
    $r->{error} = $decoded if defined $decoded;
  }
  return encode_base64(JSON::XS->new->utf8->encode($r),'');
}
#------------------------------------
# Behandelt einen abgebrochenen Kuenstlerauftrag
sub MediaList_ArtistAbort {
  my ($h)=@_;
  readingsSingleUpdate($h,'workliststatus','error',1) if ($h->{helper}{artist_job}{cmd}//'') =~ /^(?:Play|Artist_Playlist|Artist_Add)$/;
  delete $h->{helper}{artist_pid};
  delete $h->{helper}{artist_job};
  readingsSingleUpdate($h,'artiststatus','error',1);
  readingsSingleUpdate($h,'artistindexstatus','error',1);
}
#------------------------------------
# Uebergibt das Suchergebnis an die optionale externe Funktion
sub MediaList_PlayResult {
  my ($h,$device,$name,$album,$status,$type,$query,$directory,$message)=@_;
  my $hook=AttrVal($h->{NAME},'MediaList_PlayResultCommand','');
  my $artist=$type eq 'artist' ? $name : '';
  $hook=AttrVal($h->{NAME},'MediaList_ArtistResultCommand','')
    if !length($hook) && $type eq 'artist';
  return unless length $hook;
  my $ok=eval { eval $hook; die $@ if $@; 1 };
  Log3 $h->{NAME},2,"MediaList play result command: $@" unless $ok;
}
#------------------------------------
sub MediaList_ArtistResult {
  my ($h,$j,$r,$status)=@_;
  my ($device)=($j->{opts}//'') =~ /(?:^|\s)device=(\S+)/;
  $device //= AttrVal($h->{NAME},'MediaList_PlayerDevice','');
  MediaList_PlayResult($h,$device,($r->{match}||{})->{name}//'',
    $r->{album}//'',$status,'artist',$j->{query}//'',
    $r->{directory}//'',$r->{error}//$status);
}
#------------------------------------
# Uebernimmt das Suchergebnis und fuehrt den Auftrag aus
sub MediaList_ArtistDone {
  MediaList_SetLanguage();
  my ($arg)=@_;
  my $r=eval {JSON::XS->new->utf8->decode(decode_base64($arg))};
  #-- end wenn nicht: $r && $defs{$r->{name}}
  return unless $r && $defs{$r->{name}};
  my $h=$defs{$r->{name}};
  my $j=delete $h->{helper}{artist_job};
  delete $h->{helper}{artist_pid};
  #-- end wenn nicht: $j
  return unless $j;
  if (exists $r->{index}) {
    my $cache=$h->{helper}{artist_cache}={index=>$r->{index},key=>$j->{key},time=>time()};
    eval {MediaList_Atomic(MediaList_ArtistCacheFile($h),JSON::XS->new->utf8->encode($cache))};
    Log3 $h->{NAME},3,"MediaList artist cache: $@" if $@;
    readingsSingleUpdate($h,'artistindexduration',$r->{indexduration}//0,1);
  }
  my $cache=$h->{helper}{artist_cache};
  if ($cache) {
    readingsSingleUpdate($h,'artistindexcount',scalar @{$cache->{index}},1);
    readingsSingleUpdate($h,'artistindexupdated',$cache->{time},1);
  }
  readingsSingleUpdate($h,'artistindexstatus',$r->{error}&&!$cache?'error':'ready',1);
  readingsSingleUpdate($h,'artistsearchduration',$r->{searchduration},1) if defined $r->{searchduration};
  InternalTimer(gettimeofday()+15,'MediaList_ArtistWarmup',$h,0) if $j->{stale} && $j->{cmd} ne 'Artist_Refresh';
  my $m=$r->{match}||{};
  my @types=qw(exact normalized partial fuzzy);
  my $status=$r->{error}?'error':$j->{cmd} eq 'Artist_Refresh'?'ready':$r->{match}?'found':'notfound';
  readingsBeginUpdate($h);
  my %v=(artistquery=>$j->{query},artistmatch=>$m->{name}//'',artistmatchtype=>defined $m->{rank}?$types[$m->{rank}]:'',artistdistance=>$m->{distance}//'',artistdirectory=>$r->{directory}//$m->{path}//'',artistalbum=>$r->{album}//'',artistmatches=>JSON::XS->new->ascii(1)->encode($r->{matches}||[]),artiststatus=>$status,artistmessage=>$r->{error}//$status);
  readingsBulkUpdate($h,$_,$v{$_}) for keys %v;
  readingsEndUpdate($h,1);
  MediaList_ArtistResult($h,$j,$r,$status) if $j->{cmd} eq 'Play';
  if ($status ne 'found') {
    readingsSingleUpdate($h,'workliststatus','error',1) if $j->{cmd} =~ /^(?:Play|Artist_Playlist|Artist_Add)$/;
    return;
  }
  my $cmd=$j->{cmd};
  my $ok=eval {
    if ($cmd eq 'Artist_Select') {
      my $err=MediaList_Crawl($h,"/$r->{directory}");
      die "$err\n" if defined $err;
      MediaList_call_playlistinfo($h,ReadingsVal($h->{NAME},'CurrentDir',$h->{ROOT}));
    }
    elsif ($cmd eq 'Artist_Playlist' || $cmd eq 'Artist_Add') {
      my @t=@{$r->{tracks}};
      if ($cmd eq 'Artist_Add') {
        my $old=MediaList_Decode(ReadingsVal($h->{NAME},'worklist','[]'));
        @t=(@$old,@t);
      }
      MediaList_SetWorking($h,\@t,$cmd eq 'Artist_Playlist'?$m->{name}:ReadingsVal($h->{NAME},'worklistname','MyNewPlaylist'),1);
      MediaList_WorkPersist($h);
      MediaList_Lock($h,$j->{owner}) if $cmd eq 'Artist_Playlist';
    }
    elsif ($cmd eq 'Play') { local $h->{helper}{artist_tracks}=$r->{tracks};
      local $h->{helper}{artist_source}=$m->{name};
      MediaList_ArchiveCommand($h,'Play',join(" ",grep {length} ("artist-internal",$j->{opts})));
    }
    1;
  };
  if (!$ok) {
    readingsSingleUpdate($h,'workliststatus','error',1) if $cmd =~ /^(?:Play|Artist_Playlist|Artist_Add)$/;
    readingsSingleUpdate($h,'artistmessage',$@,1);
    readingsSingleUpdate($h,'artiststatus','error',1);
  }
}

#####################################
1;

=pod
=item helper
=item summary Administration of named M3U playlists and a working playlist
=item summary_DE Verwaltung von benannten M3U Playlisten und einer Arbeitsplaylist
=begin html

<a name="MediaList"></a>
<h3>MediaList</h3>
MediaList is a module for the administration of named M3U playlists<br><br>  
	
<a name="Medialistdefine></a>
  <b>Define</b>
<ul>
 <li><code>define &lt;name&gt; MediaList</code></li>
 </ul>
<br>
<a name="Medialistset"></a>
<h4>Set</h4>
  <code>set &lt;name&gt; &lt;command&gt; [&lt;parameter&gt;]</code><br>
    <ul>
      <li><code><b>RequestedDirectory</b></code> &nbsp;&nbsp;&lt;directory&gt;&nbsp;&nbsp; Selects a directory within the music collection and reads its subdirectories and music tracks, including available metadata. Processing is performed in the background.</li>

      <li><code><b>Play</b></code> &nbsp;&nbsp;[currentdir] [device=&lt;device&gt;]&nbsp;&nbsp; Plays the tracks of the currently selected directory by creating a new numbered temporary playlist. If no playback device is specified, the device configured by MediaList_PlayerDevice is used.<br>
      <code>Play playlist owner=&lt;owner&gt; [device=&lt;device&gt;]</code><br>
      Plays the current working playlist without terminating the editing session or releasing the ownership lock.<br>
      <code>Play &lt;playlistname&gt; [device=&lt;device&gt;]</code><br>
      Plays a saved archive playlist without modifying the working playlist.<br>
      <code>Play artist=&lt;artist&gt; [album=&lt;album&gt;] [device=&lt;device&gt;]</code><br>
      Searches for an artist and plays the selected music tracks using a temporary playlist. The album parameter may be random, all, latest or a specific album name. Default: random.</li>

      <li><code><b>Playlist_New</b></code> &nbsp;&nbsp;[&lt;playlistname&gt;] owner=&lt;owner&gt;&nbsp;&nbsp; Creates a new empty working playlist and reserves it for the specified owner. If no playlist name is specified, MyNewPlaylist is used.</li>

      <li><code><b>Playlist_Name</b></code> &nbsp;&nbsp;&lt;playlistname&gt; owner=&lt;owner&gt;&nbsp;&nbsp; Changes the name of the current working playlist without saving it or renaming an existing archive playlist.</li>

      <li><code><b>Playlist_Add</b></code> &nbsp;&nbsp;[&lt;tracknumber&gt; [a]] owner=&lt;owner&gt;&nbsp;&nbsp; Adds a track from the currently selected directory to the working playlist. If no track number is specified, all tracks of the directory are added. Track numbering starts at 0. The optional parameter a denotes the add operation.<br>
      <code>Playlist_Add &lt;tracknumber&gt; i</code><br>
      Immediately plays the specified track on the device configured by MediaList_PlayerDevice without modifying the working playlist. This requires MediaList_PlayerImmediateCommand to be configured. No ownership lock is required.</li>

      <li><code><b>Playlist_Del</b></code> &nbsp;&nbsp;&lt;tracknumber&gt; owner=&lt;owner&gt;&nbsp;&nbsp; Removes the specified track from the working playlist. Track numbering starts at 0. The music file itself is not deleted.</li>

      <li><code><b>Playlist_Empty</b></code> &nbsp;&nbsp;owner=&lt;owner&gt;&nbsp;&nbsp; Removes all tracks from the working playlist. The playlist name and ownership lock are retained.</li>

      <li><code><b>Playlist_Cancel</b></code> &nbsp;&nbsp;owner=&lt;owner&gt;&nbsp;&nbsp; Discards the current working playlist, terminates the editing session and releases the ownership lock. Previously saved archive playlists remain unchanged.</li>

      <li><code><b>Playlist_Save</b></code> &nbsp;&nbsp;[&lt;playlistname&gt;] owner=&lt;owner&gt;&nbsp;&nbsp; Saves the working playlist as an M3U file in the playlist archive. If no name is specified, the current name of the working playlist is used. An existing unprotected playlist with the same name is overwritten. The ownership lock is released after successful saving.</li>

      <li><code><b>Playlist_Read</b></code> &nbsp;&nbsp;[&lt;playlistname&gt;] owner=&lt;owner&gt;&nbsp;&nbsp; Loads a saved M3U playlist into the working playlist and reserves it for the specified owner. If no name is specified, the current name of the working playlist is used. Protected playlists may also be loaded.</li>

      <li><code><b>Playlist_Drop</b></code> &nbsp;&nbsp;&lt;playlistname&gt;&nbsp;&nbsp; Deletes a saved playlist from the archive. Protected playlists and the reserved playlist Temporaer cannot be deleted. No editing session may be active. The music files referenced by the playlist are not deleted.</li>

      <li><code><b>Playlist_Rename</b></code> &nbsp;&nbsp;&lt;oldname&gt; =&gt; &lt;newname&gt;&nbsp;&nbsp; Renames a saved archive playlist. The destination name must not already exist. Protected and temporary playlists cannot be renamed. No editing session may be active.</li>

      <li><code><b>Playlist_List</b></code> &nbsp;&nbsp; Updates the readings containing saved archive playlists, temporary playlists and available music sources. Temporary playlists are listed separately from regular archive playlists.</li>

      <li><code><b>Playlist_Cleanup</b></code> &nbsp;&nbsp;[dryrun]&nbsp;&nbsp; Removes older numbered temporary playlists according to MediaList_TemporaryKeep and MediaList_TemporaryInUseCommand. Playlists currently in use, protected playlists and the configured number of most recent temporary playlists are retained. With the dryrun parameter, only deletion candidates and playlists to be retained are determined. No deletion takes place without successful external verification of the playlists currently in use. No editing session may be active.</li>

      <li><code><b>Playlist_ArchiveAdd</b></code> &nbsp;&nbsp;&lt;playlistname&gt; file=&lt;filepath&gt;&nbsp;&nbsp; Adds the specified music file directly to a saved archive playlist unless it is already present. The working playlist remains unchanged. Individual tracks may also be added to protected playlists using this command.</li>

      <li><code><b>Playlist_ArchiveDel</b></code> &nbsp;&nbsp;&lt;playlistname&gt; file=&lt;filepath&gt;&nbsp;&nbsp; Removes the specified music file directly from a saved archive playlist. The working playlist and the music file itself remain unchanged. Individual tracks may also be removed from protected playlists using this command.</li>

      <li><code><b>Playlist_AddCurrent</b></code> &nbsp;&nbsp;&lt;playlistname&gt; [expected=&lt;token&gt;] [device=&lt;device&gt;]&nbsp;&nbsp; Adds the music track currently playing on the specified playback device to a saved archive playlist. If no device is specified, MediaList_PlayerDevice is used. The optional expected parameter contains the 64-character hexadecimal value of the trackFileToken reading and prevents accidental addition of a track that has changed since selection.</li>

      <li><code><b>Playlist_RemoveCurrent</b></code> &nbsp;&nbsp;[expected=&lt;token&gt;] [device=&lt;device&gt;]&nbsp;&nbsp; Removes the currently playing music track from its associated saved archive playlist. If no device is specified, MediaList_PlayerDevice is used. The optional expected parameter verifies that the track has not changed since selection. The music file itself is not deleted.</li>

      <li><code><b>Artist_Search</b></code> &nbsp;&nbsp;&lt;artist&gt;&nbsp;&nbsp; Searches for an artist within the configured search directories. The search considers exact, normalized, partial and fuzzy name matches. Search results are provided in the corresponding readings. The search is performed in the background.</li>

      <li><code><b>Artist_Select</b></code> &nbsp;&nbsp;&lt;artist&gt; [album=&lt;album&gt;]&nbsp;&nbsp; Searches for an artist and selects the corresponding directory or album as the current directory. The working playlist remains unchanged. The album parameter may be random, all, latest or a specific album name. Default: random.</li>

      <li><code><b>Artist_Playlist</b></code> &nbsp;&nbsp;&lt;artist&gt; [album=&lt;album&gt;] owner=&lt;owner&gt;&nbsp;&nbsp; Creates a new working playlist from the music tracks found for an artist and reserves it for the specified owner. The album parameter may be random, all, latest or a specific album name. Default: random. Processing is performed in the background.</li>

      <li><code><b>Artist_Add</b></code> &nbsp;&nbsp;&lt;artist&gt; [album=&lt;album&gt;] owner=&lt;owner&gt;&nbsp;&nbsp; Adds the music tracks found for an artist to the existing working playlist. The album parameter may be random, all, latest or a specific album name. Default: random. An active editing session belonging to the specified owner is required.</li>

      <li><code><b>Artist_Refresh</b></code> &nbsp;&nbsp; Forces a complete rebuild of the artist index in the background. The updated index is stored in the cache and is available for subsequent search requests.</li>

      <li><code><b>SortBy</b></code> &nbsp;&nbsp;File | Title | Random&nbsp;&nbsp; Sorts the track list of the currently selected directory by file name, track title or in random order. The working playlist and saved archive playlists remain unchanged. This command does not change the shuffle mode of the playback device.</li>
    </ul>

<a name="Medialistget"></a>
<h4>Get</h4>
  <code>get &lt;name&gt; &lt;command&gt; [&lt;parameter&gt;]</code><br>
    <ul>
      <li><code><b>Artist_SearchResult</b></code> &nbsp;&nbsp; Returns the results of the most recent artist search in JSON format. The output corresponds to the contents of the artistmatches reading.</li>

      <li><code><b>Playlist_ArchiveContains</b></code> &nbsp;&nbsp;&lt;playlistname&gt; file=&lt;filepath&gt;&nbsp;&nbsp; Checks whether the specified music file is contained in the named archive playlist. The playlist is not modified.</li>
    </ul>

<a name="Medialistattr"></a>
<h4>Attributes</h4>
    <ul>
      <li><code>MediaList_PlayerDevice</code> &nbsp;&nbsp;&lt;device&gt;&nbsp;&nbsp; Name of the default FHEM playback device. Commands supporting the optional device parameter may override this device for the respective operation.</li>

      <li><code>MediaList_PlayerType</code> &nbsp;&nbsp;SONOS | BOSE | MPD&nbsp;&nbsp; Type of playback device. This attribute originates from the previous device-specific playlist generation mechanism and is not required by the current archive-based playback mechanism.</li>

      <li><code>MediaList_PathReplaceTo</code> &nbsp;&nbsp;&lt;path&gt;&nbsp;&nbsp; Replacement for the local root path of the music collection when converting file paths for external playback devices. Allows different path specifications to be used on the FHEM system and the playback device.</li>

      <li><code>MediaList_PathReplaceToPic</code> &nbsp;&nbsp;&lt;path or URL&gt;&nbsp;&nbsp; Replacement for the local root path of the music collection when providing locally available cover images. For example, this may be the URL of a web server through which the cover images are accessible.</li>

      <li><code>MediaList_PlayerStartCommand</code> &nbsp;&nbsp;&lt;command&gt;&nbsp;&nbsp; Command used to start playlist playback on the selected playback device. The configured command is appended to set and the device name. The following placeholders are supported:
        <ul>
          <li><code>&lt;origin&gt;</code> Music source, taking configured source mappings into account.</li>
          <li><code>&lt;filename&gt;</code> Playlist name without file extension.</li>
          <li><code>&lt;fullfile&gt;</code> Complete playlist file path.</li>
          <li><code>&lt;fullfile_urlencoded&gt;</code> URL-encoded complete playlist file path.</li>
          <li><code>&lt;fileext&gt;</code> Playlist file extension including the leading dot.</li>
          <li><code>&lt;device&gt;</code> Name of the selected FHEM playback device.</li>
        </ul>
        Example: <code>origin &lt;origin&gt;</code>
      </li>

      <li><code>MediaList_PlayerStopCommand</code> &nbsp;&nbsp;&lt;command&gt;&nbsp;&nbsp; Legacy attribute for configuring a command to stop playback. This attribute is not evaluated by the current implementation.</li>

      <li><code>MediaList_PlayerImmediateCommand</code> &nbsp;&nbsp;&lt;command&gt;&nbsp;&nbsp; Command used for immediate playback of an individual music file via Playlist_Add with the parameter i. The placeholder &lt;fullfile&gt; is replaced by the file path prepared for the playback device.</li>

      <li><code>MediaList_CacheFileDir</code> &nbsp;&nbsp;&lt;directory&gt;&nbsp;&nbsp; Directory for internal cache files, the working playlist, the artist index, cover information and the persistent sequence counter for temporary playlists. The directory must be located outside the root directory of the music collection. Default: cache/.</li>

      <li><code>MediaList_PlaylistDir</code> &nbsp;&nbsp;&lt;directory&gt;&nbsp;&nbsp; Directory for saved archive playlists and temporary M3U playlists. This directory must be identical to the root directory of the music collection. The default is the root directory specified when defining the MediaList device.</li>

      <li><code>MediaList_PlaylistChangeCommand</code> &nbsp;&nbsp;&lt;Perl expression&gt;&nbsp;&nbsp; Optional Perl expression executed after changes to the playlist archive. This may be used, for example, to update an external media server. The expression receives the local callback function $done, which must be called with undef on success or an error message on failure after external processing has completed. Playback of newly created temporary playlists is started only after successful processing.<br>
      Example: <code>{ audio_playlistChanged($done) }</code></li>

      <li><code>MediaList_TemporaryKeep</code> &nbsp;&nbsp;&lt;number&gt;&nbsp;&nbsp; Number of most recent numbered temporary playlists that are always retained during automatic or manual cleanup. Temporary playlists currently in use and protected temporary playlists are retained in addition. Default: 5. Minimum: 1.</li>

      <li><code>MediaList_TemporaryInUseCommand</code> &nbsp;&nbsp;&lt;Perl expression&gt;&nbsp;&nbsp; Optional Perl expression used to determine which temporary playlists are currently in use. The expression receives the local callback function $done. On success, the callback must be called with undef and an array reference containing the names of the playlists in use without file extensions. On failure, an error message must be supplied. Without successful verification, no temporary playlists are automatically deleted.<br>
      Example: <code>{ audio_temporaryInUse($done) }</code></li>

      <li><code>MediaList_PlayResultCommand</code> &nbsp;&nbsp;&lt;Perl expression&gt;&nbsp;&nbsp; Optional Perl expression for named playlist and artist playback search results. 
      Local variables: $device, $name, $album, $status (found, notfound, error), $type (artist, playlist), $query, $directory, $message and $artist (artist only). 
      <br>
      Example: <code>{ audio_Announce($device,$name,$album,$status,$type) }</code></li>

      <li><code>MediaList_ProtectedPlaylists</code> &nbsp;&nbsp;&lt;name1&gt;,&lt;name2&gt;,...&nbsp;&nbsp; Comma-separated list of protected archive playlists without file extensions. These playlists cannot be overwritten, renamed or deleted. Loading and playback, as well as explicitly adding or removing individual tracks, remain possible.<br>
      Example: <code>Jackies Favoriten,Peters Favoriten</code></li>

      <li><code>MediaList_PlayerOrigins</code> &nbsp;&nbsp;&lt;playlistname&gt;=&lt;origin&gt;,...&nbsp;&nbsp; Comma-separated mapping of archive playlist names to alternative music source names of the playback device. These mappings are applied both when starting playlist playback and when generating the dynamic music source list.<br>
      Example: <code>Jackies Favoriten=Jackie,Peters Favoriten=Peter</code></li>

      <li><code>MediaList_PlayerFixedOrigins</code> &nbsp;&nbsp;&lt;origin&gt;[=&lt;label&gt;],...&nbsp;&nbsp; Comma-separated list of predefined music sources in the desired display order. An alternative display label may optionally be specified for each music source. Remaining archive playlists are appended in alphabetical order. Duplicate music sources are avoided.<br>
      Example: <code>TV,Jackie=Jackies Favoriten,Peter=Peters Favoriten,Weckmusik,Kürzlich,speech,SWR3,Regenbogen,60er,70er,80er,Oldies</code></li>

      <li><code>MediaList_ArtistSearchDirs</code> &nbsp;&nbsp;&lt;directory1&gt;,&lt;directory2&gt;,...&nbsp;&nbsp; Comma-separated list of directories in which artists are searched for. Paths must be specified relative to the root directory of the music collection. The entry . denotes the root directory itself. Default: <code>.,_Filmmusik,_Klassik</code>.</li>

      <li><code>MediaList_ArtistCacheLifetime</code> &nbsp;&nbsp;&lt;seconds&gt;&nbsp;&nbsp; Validity period of the cached artist index in seconds. After expiration, an existing index may initially continue to be used while being refreshed in the background. An immediate rebuild can be forced using Artist_Refresh. Default: 3600.</li>

      <li><code>MediaList_MountPoint</code> &nbsp;&nbsp;&lt;directory&gt;&nbsp;&nbsp; Optional mount point of the file system containing the music collection. Before performing playlist archive operations, the module verifies that the file system is actually mounted. This prevents unintended write and delete operations when a network file system is unavailable.</li>

      <li><code>MediaList_mkTempCopy</code> &nbsp;&nbsp;none | copy | symlink&nbsp;&nbsp; Legacy attribute specifying whether music files are referenced directly, temporarily copied or provided through symbolic links by the previous playlist generation mechanism. The current archive-based playback mechanism does not use this attribute. Default: none.</li>
    </ul>
=end html
=begin html_DE

<a name="MediaList"></a>
<h3>MediaList</h3>
MediaList ist ein Modul zur Erstellung und Verwaltung von benannten Playlisten<br><br>  
	
<a name="Medialistdefine></a>
  <b>Define</b>
<ul>
 <li><code>define &lt;name&gt; MediaList</code></li>
 </ul>
<br>
<a name="Medialistset"></a>
<h4>Set</h4>
  <code>set &lt;name&gt; &lt;command&gt; [&lt;parameter&gt;]</code><br>
    <ul>
      <li><code><b>RequestedDirectory</b></code> &nbsp;&nbsp;&lt;directory&gt;&nbsp;&nbsp; Wählt ein Verzeichnis innerhalb der 
      Musiksammlung aus und liest dessen Unterverzeichnisse und Musiktitel einschließlich der verfügbaren Metadaten ein. Die Verarbeitung erfolgt im Hintergrund.</li>
      
      <li><code><b>Play</b></code> &nbsp;&nbsp;[currentdir] [device=&lt;device&gt;]&nbsp;&nbsp; Spielt die Titel des aktuell ausgewählten Verzeichnisses ab. 
      Hierzu wird eine neue nummerierte temporäre Playliste erzeugt. Ohne Angabe eines Wiedergabegerätes wird das mit MediaList_PlayerDevice konfigurierte Gerät verwendet.<br>
      Beispiele:
      <ul>
      <li><code>Play playlist owner=&lt;owner&gt; [device=&lt;device&gt;]</code><br>
      Spielt die aktuelle Arbeitsplayliste ab, ohne die Bearbeitungssitzung zu beenden oder die Eigentümersperre aufzuheben.<br></li>
      <li><code>Play &lt;playlistname&gt; [device=&lt;device&gt;]</code><br>
      Spielt eine gespeicherte Archivplayliste ab, ohne die Arbeitsplayliste zu verändern.<br></li>
      <li><code>Play artist=&lt;artist&gt; [album=&lt;album&gt;] [device=&lt;device&gt;]</code><br>
      Sucht einen Interpreten und spielt dessen ausgewählte Musiktitel über eine temporäre Playliste ab. 
      Als Album können random, all, latest oder ein konkreter Albumname angegeben werden. Voreinstellung ist random.</li>
      </ul></li>
      
      <li><code><b>Playlist_New</b></code> &nbsp;&nbsp;[&lt;playlistname&gt;] owner=&lt;owner&gt;&nbsp;&nbsp; Erzeugt eine neue, leere Arbeitsplayliste und
       reserviert diese für den angegebenen Eigentümer. Ohne Namensangabe wird MyNewPlaylist verwendet.</li>
       
      <li><code><b>Playlist_Name</b></code> &nbsp;&nbsp;&lt;playlistname&gt; owner=&lt;owner&gt;&nbsp;&nbsp; Ändert den Namen der aktuellen 
      Arbeitsplayliste, ohne diese zu speichern oder eine bereits gespeicherte Archivplayliste umzubenennen.</li>
      
      <li><code><b>Playlist_Add</b></code> &nbsp;&nbsp;[&lt;tracknumber&gt; [a]] owner=&lt;owner&gt;&nbsp;&nbsp; Fügt einen Titel aus 
      dem aktuell ausgewählten Verzeichnis zur Arbeitsplayliste hinzu. Ohne Titelnummer werden alle Titel des Verzeichnisses hinzugefügt. 
      Die Nummerierung beginnt bei 0. Der optionale Parameter a steht für Hinzufügen.<br>
      Beispiel: 
      <code>Playlist_Add &lt;tracknumber&gt; i</code><br>
      Spielt den angegebenen Titel unmittelbar über das mit MediaList_PlayerDevice konfigurierte Gerät ab, ohne die Arbeitsplayliste zu verändern. 
      Hierfür ist MediaList_PlayerImmediateCommand erforderlich. Eine Eigentümersperre wird nicht benötigt.</li>

      <li><code><b>Playlist_Del</b></code> &nbsp;&nbsp;&lt;tracknumber&gt; owner=&lt;owner&gt;&nbsp;&nbsp; Entfernt den angegebenen Titel aus der Arbeitsplayliste. 
      Die Nummerierung beginnt bei 0. Die Musikdatei selbst wird nicht gelöscht.</li>

      <li><code><b>Playlist_Empty</b></code> &nbsp;&nbsp;owner=&lt;owner&gt;&nbsp;&nbsp; Entfernt sämtliche Titel aus der Arbeitsplayliste. 
      Der Name und die Eigentümersperre bleiben erhalten.</li>

      <li><code><b>Playlist_Cancel</b></code> &nbsp;&nbsp;owner=&lt;owner&gt;&nbsp;&nbsp; Verwirft die aktuelle Arbeitsplayliste, 
      beendet die Bearbeitungssitzung und hebt die Eigentümersperre auf. Bereits gespeicherte Archivplaylisten bleiben unverändert.</li>

      <li><code><b>Playlist_Save</b></code> &nbsp;&nbsp;[&lt;playlistname&gt;] owner=&lt;owner&gt;&nbsp;&nbsp; Speichert die Arbeitsplayliste als 
      M3U-Datei im Playlistarchiv. Ohne Namensangabe wird der aktuelle Name der Arbeitsplayliste verwendet. Eine vorhandene, nicht geschützte Playliste gleichen 
      Namens wird überschrieben. Nach erfolgreichem Speichern wird die Eigentümersperre aufgehoben.</li>

      <li><code><b>Playlist_Read</b></code> &nbsp;&nbsp;[&lt;playlistname&gt;] owner=&lt;owner&gt;&nbsp;&nbsp; Lädt eine gespeicherte M3U-Playliste in die 
      Arbeitsplayliste und reserviert diese für den angegebenen Eigentümer. Ohne Namensangabe wird der aktuelle Name der Arbeitsplayliste verwendet. Auch geschützte Playlisten können geladen werden.</li>

      <li><code><b>Playlist_Drop</b></code> &nbsp;&nbsp;&lt;playlistname&gt;&nbsp;&nbsp; Löscht eine gespeicherte Playliste aus dem Archiv. Geschützte 
      Playlisten sowie die reservierte Playliste Temporaer können nicht gelöscht werden. Es darf keine Bearbeitungssitzung aktiv sein. Die enthaltenen Musikdateien werden nicht gelöscht.</li>

      <li><code><b>Playlist_Rename</b></code> &nbsp;&nbsp;&lt;oldname&gt; =&gt; &lt;newname&gt;&nbsp;&nbsp; Benennt eine gespeicherte 
      Archivplayliste um. Der neue Name darf noch nicht existieren. Geschützte und temporäre Playlisten können nicht umbenannt werden. Es darf keine Bearbeitungssitzung aktiv sein.</li>

      <li><code><b>Playlist_List</b></code> &nbsp;&nbsp; Aktualisiert die Readings mit den gespeicherten Archivplaylisten, den temporären 
      Playlisten und den verfügbaren Musikquellen. Temporäre Playlisten werden getrennt von den regulären Archivplaylisten aufgeführt.</li>

      <li><code><b>Playlist_Cleanup</b></code> &nbsp;&nbsp;[dryrun]&nbsp;&nbsp; Bereinigt ältere nummerierte temporäre Playlisten unter 
      Berücksichtigung von MediaList_TemporaryKeep und MediaList_TemporaryInUseCommand. Aktuell verwendete, geschützte und die konfigurierten neuesten temporären 
      Playlisten bleiben erhalten. Mit dem Parameter dryrun werden lediglich die Löschkandidaten und die beizubehaltenden Playlisten ermittelt. 
      Ohne erfolgreiche externe Prüfung der verwendeten Playlisten erfolgt keine Löschung. Es darf keine Bearbeitungssitzung aktiv sein.</li>

      <li><code><b>Playlist_ArchiveAdd</b></code> &nbsp;&nbsp;&lt;playlistname&gt; file=&lt;filepath&gt;&nbsp;&nbsp; Fügt die angegebene Musikdatei 
      unmittelbar zu einer gespeicherten Archivplayliste hinzu, sofern sie dort noch nicht enthalten ist. Die Arbeitsplayliste bleibt unverändert. 
      Auch geschützte Playlisten können auf diese Weise um einzelne Titel ergänzt werden.</li>

      <li><code><b>Playlist_ArchiveDel</b></code> &nbsp;&nbsp;&lt;playlistname&gt; file=&lt;filepath&gt;&nbsp;&nbsp; Entfernt die angegebene 
      Musikdatei unmittelbar aus einer gespeicherten Archivplayliste. Die Arbeitsplayliste und die Musikdatei selbst bleiben unverändert. Auch aus geschützten Playlisten können 
      auf diese Weise einzelne Titel entfernt werden.</li>

      <li><code><b>Playlist_AddCurrent</b></code> &nbsp;&nbsp;&lt;playlistname&gt; [expected=&lt;token&gt;] [device=&lt;device&gt;]&nbsp;&nbsp; 
      Fügt den aktuell auf dem angegebenen Wiedergabegerät abgespielten Musiktitel zu einer gespeicherten Archivplayliste hinzu. Ohne Geräteangabe wird MediaList_PlayerDevice 
      verwendet. Der optionale Parameter expected enthält den 64-stelligen hexadezimalen Wert des Readings trackFileToken und verhindert das versehentliche Hinzufügen eines 
      inzwischen gewechselten Titels.</li>

      <li><code><b>Playlist_RemoveCurrent</b></code> &nbsp;&nbsp;[expected=&lt;token&gt;] [device=&lt;device&gt;]&nbsp;&nbsp; Entfernt den aktuell 
      abgespielten Musiktitel aus der zugehörigen gespeicherten Archivplayliste. Ohne Geräteangabe wird MediaList_PlayerDevice verwendet. Der optionale 
      Parameter expected dient zur Überprüfung, ob der Titel seit der Auswahl gewechselt wurde. Die Musikdatei selbst wird nicht gelöscht.</li>

      <li><code><b>Artist_Search</b></code> &nbsp;&nbsp;&lt;artist&gt;&nbsp;&nbsp; Sucht einen Interpreten innerhalb der konfigurierten Suchverzeichnisse. 
      Die Suche berücksichtigt exakte, normalisierte, teilweise übereinstimmende und ähnlich geschriebene Namen. Die Ergebnisse werden in entsprechenden Readings bereitgestellt. 
      Die Suche erfolgt im Hintergrund.</li>

      <li><code><b>Artist_Select</b></code> &nbsp;&nbsp;&lt;artist&gt; [album=&lt;album&gt;]&nbsp;&nbsp; Sucht einen Interpreten und wählt das zugehörige Verzeichnis 
      beziehungsweise Album als aktuelles Verzeichnis aus. Die Arbeitsplayliste bleibt unverändert. Als Album können random, all, latest oder ein konkreter Albumname angegeben werden. 
      Voreinstellung ist random.</li>

      <li><code><b>Artist_Playlist</b></code> &nbsp;&nbsp;&lt;artist&gt; [album=&lt;album&gt;] owner=&lt;owner&gt;&nbsp;&nbsp; Erzeugt aus den gefundenen 
      Musiktiteln eines Interpreten eine neue Arbeitsplayliste und reserviert diese für den angegebenen Eigentümer. Als Album können random, all, latest oder ein 
      konkreter Albumname angegeben werden. Voreinstellung ist random. Die Verarbeitung erfolgt im Hintergrund.</li>

      <li><code><b>Artist_Add</b></code> &nbsp;&nbsp;&lt;artist&gt; [album=&lt;album&gt;] owner=&lt;owner&gt;&nbsp;&nbsp; Fügt die gefundenen Musiktitel eines 
      Interpreten zur bestehenden Arbeitsplayliste hinzu. Als Album können random, all, latest oder ein konkreter Albumname angegeben werden. Voreinstellung ist random. 
      Eine aktive Bearbeitungssitzung des angegebenen Eigentümers ist erforderlich.</li>

      <li><code><b>Artist_Refresh</b></code> &nbsp;&nbsp; Erzwingt eine vollständige Neuerstellung des Interpretenindex im Hintergrund. Der aktualisierte Index wird im 
      Cache gespeichert und steht für nachfolgende Suchanfragen zur Verfügung.</li>

      <li><code><b>SortBy</b></code> &nbsp;&nbsp;File | Title | Random&nbsp;&nbsp; Sortiert die Titelliste des aktuell ausgewählten Verzeichnisses nach Dateinamen, 
      Titelnamen oder in zufälliger Reihenfolge. Die Arbeitsplayliste und gespeicherte Archivplaylisten bleiben unverändert. Dieser Befehl verändert nicht den 
      Zufallswiedergabemodus des Wiedergabegerätes.</li>
    </ul>

<a name="Medialistget"></a>
<h4>Get</h4>
  <code>get &lt;name&gt; &lt;command&gt; [&lt;parameter&gt;]</code><br>
    <ul>
      <li><code><b>Artist_SearchResult</b></code> &nbsp;&nbsp; Gibt die Ergebnisse der letzten Interpretensuche im JSON-Format zurück. Die Ausgabe entspricht dem 
      Inhalt des Readings artistmatches.</li>

      <li><code><b>Playlist_ArchiveContains</b></code> &nbsp;&nbsp;&lt;playlistname&gt; file=&lt;filepath&gt;&nbsp;&nbsp; Prüft, ob die angegebene Musikdatei in der 
      genannten Archivplayliste enthalten ist. Die Playliste wird dabei nicht verändert.</li>
    </ul>

<a name="Medialistattr"></a>
<h4>Attributes</h4>
    <ul>
      <li><code>MediaList_PlayerDevice</code> &nbsp;&nbsp;&lt;device&gt;&nbsp;&nbsp; Name des standardmäßig verwendeten FHEM-Wiedergabegerätes. 
      Bei Befehlen mit dem optionalen Parameter device kann dieses Gerät für den jeweiligen Auftrag überschrieben werden.</li>

      <li><code>MediaList_PlayerType</code> &nbsp;&nbsp;SONOS | BOSE | MPD&nbsp;&nbsp; Typ des Wiedergabegerätes. Das Attribut stammt aus der 
      früheren gerätespezifischen Playlistenerzeugung und wird vom aktuellen archivbasierten Wiedergabeverfahren nicht benötigt.</li>

      <li><code>MediaList_PathReplaceTo</code> &nbsp;&nbsp;&lt;path&gt;&nbsp;&nbsp; Ersatz für den lokalen Wurzelpfad der Musiksammlung bei der 
      Umsetzung von Dateipfaden für externe Wiedergabegeräte. Ermöglicht die Verwendung unterschiedlicher Pfadangaben auf dem FHEM-System und dem Wiedergabegerät.</li>

      <li><code>MediaList_PathReplaceToPic</code> &nbsp;&nbsp;&lt;path or URL&gt;&nbsp;&nbsp; Ersatz für den lokalen Wurzelpfad der Musiksammlung 
      bei der Bereitstellung lokal vorhandener Coverbilder. Hier kann beispielsweise die URL eines Webservers angegeben werden, über den die Coverbilder erreichbar sind.</li>

      <li><code>MediaList_PlayerStartCommand</code> &nbsp;&nbsp;&lt;command&gt;&nbsp;&nbsp; Befehl zum Starten der Wiedergabe einer Playliste auf 
      dem ausgewählten Wiedergabegerät. Der konfigurierte Befehl wird hinter set und dem Gerätenamen eingefügt. Folgende Platzhalter werden unterstützt:
        <ul>
          <li><code>&lt;origin&gt;</code> Musikquelle unter Berücksichtigung der konfigurierten Zuordnungen.</li>
          <li><code>&lt;filename&gt;</code> Name der Playliste ohne Dateiendung.</li>
          <li><code>&lt;fullfile&gt;</code> Vollständiger Dateipfad der Playliste.</li>
          <li><code>&lt;fullfile_urlencoded&gt;</code> URL-kodierter vollständiger Dateipfad der Playliste.</li>
          <li><code>&lt;fileext&gt;</code> Dateiendung der Playliste einschließlich des Punktes.</li>
          <li><code>&lt;device&gt;</code> Name des ausgewählten FHEM-Wiedergabegerätes.</li>
        </ul>
        Beispiel: <code>origin &lt;origin&gt;</code>
      </li>

      <li><code>MediaList_PlayerStopCommand</code> &nbsp;&nbsp;&lt;command&gt;&nbsp;&nbsp; Historisches Attribut zur Konfiguration eines Befehls zum Beenden der 
      Wiedergabe. In der aktuellen Implementierung wird dieses Attribut nicht ausgewertet.</li>

      <li><code>MediaList_PlayerImmediateCommand</code> &nbsp;&nbsp;&lt;command&gt;&nbsp;&nbsp; Befehl zur unmittelbaren Wiedergabe einer einzelnen Musikdatei über
       Playlist_Add mit dem Parameter i. Der Platzhalter &lt;fullfile&gt; wird durch den für das Wiedergabegerät aufbereiteten Dateipfad ersetzt.</li>

      <li><code>MediaList_CacheFileDir</code> &nbsp;&nbsp;&lt;directory&gt;&nbsp;&nbsp; Verzeichnis für interne Cachedateien, die Arbeitsplayliste, den 
      Interpretenindex, Coverinformationen und den persistenten Zähler temporärer Playlisten. Das Verzeichnis muss außerhalb des Wurzelverzeichnisses der Musiksammlung liegen. Voreinstellung: cache/.</li>

      <li><code>MediaList_PlaylistDir</code> &nbsp;&nbsp;&lt;directory&gt;&nbsp;&nbsp; Verzeichnis für gespeicherte Archivplaylisten und temporäre M3U-Playlisten. 
      Das Verzeichnis muss mit dem Wurzelverzeichnis der Musiksammlung übereinstimmen. Voreinstellung ist das bei der Definition des MediaList-Gerätes angegebene Wurzelverzeichnis.</li>

      <li><code>MediaList_PlaylistChangeCommand</code> &nbsp;&nbsp;&lt;Perl expression&gt;&nbsp;&nbsp; Optionaler Perl-Ausdruck, der nach Änderungen am Playlistarchiv 
      ausgeführt wird. Ermöglicht beispielsweise die Aktualisierung eines externen Medienservers. Der Ausdruck erhält die lokale Callback-Funktion $done, die nach 
      Abschluss der externen Verarbeitung mit undef bei Erfolg oder einer Fehlermeldung bei Misserfolg aufgerufen werden muss. Die Wiedergabe neu erzeugter temporärer 
      Playlisten wird erst nach erfolgreicher Verarbeitung gestartet.<br>
      Beispiel: <code>{ audio_playlistChanged($done) }</code></li>

      <li><code>MediaList_TemporaryKeep</code> &nbsp;&nbsp;&lt;number&gt;&nbsp;&nbsp; Anzahl der neuesten nummerierten temporären Playlisten, die bei der automatischen oder 
      manuellen Bereinigung grundsätzlich erhalten bleiben. Zusätzlich werden aktuell verwendete und geschützte temporäre Playlisten beibehalten. Voreinstellung: 5. Mindestwert: 1.</li>

      <li><code>MediaList_TemporaryInUseCommand</code> &nbsp;&nbsp;&lt;Perl expression&gt;&nbsp;&nbsp; Optionaler Perl-Ausdruck zur Ermittlung der aktuell verwendeten temporären 
      Playlisten. Der Ausdruck erhält die lokale Callback-Funktion $done. Diese muss bei Erfolg mit undef und einer Array-Referenz auf die Namen der verwendeten Playlisten ohne 
      Dateiendung aufgerufen werden. Bei einem Fehler muss eine Fehlermeldung übergeben werden. Ohne erfolgreiche Prüfung werden keine temporären Playlisten automatisch gelöscht.<br>
      Beispiel: <code>{ audio_temporaryInUse($done) }</code></li>

      <li><code>MediaList_PlayResultCommand</code> &nbsp;&nbsp;&lt;Perl expression&gt;&nbsp;&nbsp; Optionaler Perl-Ausdruck für Suchergebnisse bei der Wiedergabe benannter Playlisten und Interpreten. 
      Lokale Variablen: $device, $name, $album, $status (found, notfound, error), $type (artist, playlist), $query, $directory, $message und $artist (nur Interpret). <br>
      Beispiel: <code>{ audio_Announce($device,$name,$album,$status,$type) }</code></li>

      <li><code>MediaList_ProtectedPlaylists</code> &nbsp;&nbsp;&lt;name1&gt;,&lt;name2&gt;,...&nbsp;&nbsp; Kommagetrennte Liste geschützter Archivplaylisten ohne Dateiendung. 
      Diese Playlisten können weder überschrieben noch umbenannt oder gelöscht werden. Das Laden und Abspielen sowie das gezielte Hinzufügen und Entfernen einzelner Titel bleiben möglich.<br>
      Beispiel: <code>Jackies Favoriten,Peters Favoriten</code></li>

      <li><code>MediaList_PlayerOrigins</code> &nbsp;&nbsp;&lt;playlistname&gt;=&lt;origin&gt;,...&nbsp;&nbsp; Kommagetrennte Zuordnung von Archivplaylistennamen zu abweichenden Namen der 
      Musikquellen des Wiedergabegerätes. Die Zuordnungen werden sowohl beim Starten einer Playliste als auch bei der Erstellung der dynamischen Musikquellenliste berücksichtigt.<br>
      Beispiel: <code>Jackies Favoriten=Jackie,Peters Favoriten=Peter</code></li>

      <li><code>MediaList_PlayerFixedOrigins</code> &nbsp;&nbsp;&lt;origin&gt;[=&lt;label&gt;],...&nbsp;&nbsp; Kommagetrennte Liste fest vorgegebener Musikquellen in der gewünschten 
      Anzeigereihenfolge. Optional kann für jede Musikquelle eine abweichende Anzeigebezeichnung angegeben werden. Die übrigen Archivplaylisten werden alphabetisch ergänzt. Doppelte 
      Musikquellen werden vermieden.<br>
      Beispiel: <code>TV,Jackie=Jackies Favoriten,Peter=Peters Favoriten,Weckmusik,Kürzlich,speech,SWR3,Regenbogen,60er,70er,80er,Oldies</code></li>

      <li><code>MediaList_ArtistSearchDirs</code> &nbsp;&nbsp;&lt;directory1&gt;,&lt;directory2&gt;,...&nbsp;&nbsp; Kommagetrennte Liste der Verzeichnisse, in denen nach Interpreten gesucht wird. 
      Die Pfade sind relativ zum Wurzelverzeichnis der Musiksammlung anzugeben. Der Eintrag . bezeichnet das Wurzelverzeichnis selbst. Voreinstellung: <code>.,_Filmmusik,_Klassik</code>.</li>

      <li><code>MediaList_ArtistCacheLifetime</code> &nbsp;&nbsp;&lt;seconds&gt;&nbsp;&nbsp; Gültigkeitsdauer des zwischengespeicherten Interpretenindex in Sekunden. Nach Ablauf dieser 
      Zeit kann ein vorhandener Index zunächst weiterverwendet und im Hintergrund aktualisiert werden. Mit Artist_Refresh kann eine sofortige Neuerstellung erzwungen werden. Voreinstellung: 3600.</li>

      <li><code>MediaList_MountPoint</code> &nbsp;&nbsp;&lt;directory&gt;&nbsp;&nbsp; Optionaler Einhängepunkt des Dateisystems, auf dem sich die Musiksammlung befindet. Vor Operationen am 
      Playlistarchiv wird geprüft, ob das Dateisystem tatsächlich eingehängt ist. Dadurch werden unbeabsichtigte Schreib- und Löschoperationen bei nicht verfügbarem Netzlaufwerk verhindert.</li>

      <li><code>MediaList_mkTempCopy</code> &nbsp;&nbsp;none | copy | symlink&nbsp;&nbsp; Historisches Attribut zur Festlegung, ob Musikdateien für die frühere Playlistenerzeugung 
      unverändert referenziert, temporär kopiert oder über symbolische Links bereitgestellt werden. Das aktuelle archivbasierte Wiedergabeverfahren verwendet dieses Attribut nicht. Voreinstellung: none.</li>
    </ul>
=end html_DE
=cut
