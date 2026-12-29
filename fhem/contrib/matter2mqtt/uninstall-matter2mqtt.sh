#!/usr/bin/env bash
# Entfernt matter2mqtt; Kopplungen und Einstellungen nur auf ausdrücklichen Wunsch.
set -euo pipefail
umask 077
for sbin_dir in /usr/local/sbin /usr/sbin /sbin; do
  if [[ -d $sbin_dir && :${PATH:-}: != *":$sbin_dir:"* ]]; then PATH="${PATH:+${PATH}:}$sbin_dir"; fi
done
export PATH

fail() { printf 'Fehler: %s\n' "$*" >&2; exit 1; }
dry_run=0
case "${1:-}" in
  '') ;;
  --dry-run) dry_run=1 ;;
  -h|--help) printf 'Aufruf: %s [--dry-run]\n' "${0##*/}"; exit ;;
  *) printf 'Aufruf: %s [--dry-run]\n' "${0##*/}"; exit 2 ;;
esac
((dry_run || EUID == 0)) || fail 'Bitte mit sudo oder als root ausführen.'
ask() {
  local label=$1 default=$2 answer
  read -r -p "$label${default:+ [$default]}: " answer || fail 'Eingabe abgebrochen.'
  REPLY=${answer:-$default}
}
yes_no() {
  while true; do
    ask "$1 (j/n)" "$2"
    case ${REPLY,,} in
      j|ja) return 0 ;;
      n|nein) return 1 ;;
      *) printf 'Bitte j oder n eingeben.\n' ;;
    esac
  done
}

data=/var/lib/matter2mqtt
app=/opt/matter2mqtt
status=$(dpkg-query -W -f='${Status}' matter2mqtt 2>/dev/null || true)
installed=0; [[ $status != *' installed' ]] || installed=1
known=0; [[ -z $status || $status == *' not-installed' ]] || known=1

printf '\nmatter2mqtt deinstallieren\n\n'
if ((!known)) && [[ ! -e $data ]] && ! getent passwd matter2mqtt >/dev/null; then
  printf 'matter2mqtt ist nicht installiert, es gibt nichts zu entfernen.\n'; exit
fi

# FHEM zuerst, solange das Hilfsprogramm aus dem Paket noch da ist.
fhem_devices=() telnet_host= telnet_port= FHEM_TELNET_PASSWORD=
export FHEM_TELNET_PASSWORD
if ((installed)) && [[ -f $app/fhem.mjs ]] && yes_no 'Auch die Geräte von matter2mqtt in FHEM löschen' n; then
  ask 'FHEM-Telnet (Rechner:Port)' 127.0.0.1:7072
  telnet_host=${REPLY%:*} telnet_port=${REPLY##*:}
  code=0; list=$(node "$app/fhem.mjs" list "$telnet_host" "$telnet_port") || code=$?
  if ((code == 20)); then
    read -r -s -p 'FHEM-Telnet-Passwort (Eingabe unsichtbar): ' FHEM_TELNET_PASSWORD || fail 'Eingabe abgebrochen.'
    printf '\n'; code=0
    list=$(node "$app/fhem.mjs" list "$telnet_host" "$telnet_port") || code=$?
  fi
  ((code == 0)) || fail 'FHEM ist nicht erreichbar. Es wurde nichts entfernt.'
  if [[ -n $list ]]; then
    mapfile -t fhem_devices <<< "$list"
    printf 'Gefunden: %s\n' "${fhem_devices[*]}"
    printf 'Achtung: DOIF, notify und Dashboards, die diese Geräte benutzen, funktionieren danach nicht mehr.\n'
    if ! yes_no 'Alle genannten Geräte in FHEM löschen und speichern (save)' n; then fhem_devices=(); fi
  else printf 'In FHEM gibt es keine Geräte von matter2mqtt.\n'; fi
fi

remove_data=0
if [[ -d $data && ! -L $data ]]; then
  printf '\nIn %s liegen die Einstellungen und die Kopplungen aller Matter-Geräte.\n' "$data"
  printf 'Ohne sie muss jedes Gerät neu gekoppelt werden. Damit die Geräte diese Verbindung selbst vergessen,\nsie vorher in der Weboberfläche entfernen.\n'
  if yes_no 'Einstellungen und Kopplungen endgültig löschen' n; then remove_data=1; fi
fi

printf '\n--- Zusammenfassung ---\n'
printf 'Paket und Dienste:           %s\n' "$( ((known)) && echo entfernen || echo 'nicht installiert')"
printf 'Einstellungen, Kopplungen:   %s\n' "$( ((remove_data)) && echo "LÖSCHEN ($data)" || echo "behalten ($data)")"
printf 'Benutzer matter2mqtt:        %s\n' "$( ((remove_data)) && echo entfernen || echo 'behalten (ihm gehören die Daten)')"
printf 'Geräte in FHEM:              %s\n' "$( ((${#fhem_devices[@]})) && echo "löschen (${fhem_devices[*]})" || echo unverändert)"
printf 'Node.js und andere Systempakete bleiben unangetastet.\n-----------------------\n'
if ((dry_run)); then printf 'Vorschau beendet. Es wurde nichts entfernt.\n'; exit; fi
yes_no 'Diese Deinstallation jetzt ausführen' j || exit 0

if ((${#fhem_devices[@]})); then
  # Erst die Brücke beenden, sonst legt FHEM die Geräte mit der nächsten Meldung wieder an.
  systemctl stop matter2mqtt.service 2>/dev/null || true
  node "$app/fhem.mjs" remove "$telnet_host" "$telnet_port" "${fhem_devices[@]}" ||
    fail 'Nicht alle FHEM-Geräte ließen sich löschen. Das Paket ist noch installiert.'
fi
if ((known)); then apt-get -y purge matter2mqtt; fi
if ((remove_data)); then
  rm -rf -- "$data"
  if getent passwd matter2mqtt >/dev/null; then deluser --system --quiet matter2mqtt || userdel matter2mqtt; fi
  if getent group matter2mqtt >/dev/null; then delgroup --system --quiet matter2mqtt || groupdel matter2mqtt; fi
  printf 'Einstellungen, Kopplungen und Benutzer entfernt.\n'
fi
printf '\nmatter2mqtt wurde entfernt.\n'
if ((!remove_data)) && [[ -d $data ]]; then printf 'Einstellungen und Kopplungen bleiben in %s. Eine neue Installation benutzt sie wieder.\n' "$data"; fi
