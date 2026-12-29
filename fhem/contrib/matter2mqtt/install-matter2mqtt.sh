#!/usr/bin/env bash
# Richtet matter2mqtt samt Matter-Server aus dem Debian-Paket ein.
set -euo pipefail
umask 077

# Bei Wechsel zu root via "su" (ohne "-") fehlen /usr/sbin und /sbin häufig im PATH.
for sbin_dir in /usr/local/sbin /usr/sbin /sbin; do
  if [[ -d $sbin_dir && :${PATH:-}: != *":$sbin_dir:"* ]]; then PATH="${PATH:+${PATH}:}$sbin_dir"; fi
done
export PATH

fail() { printf 'Fehler: %s\n' "$*" >&2; exit 1; }
usage() {
  cat <<EOF
Aufruf: ${0##*/} [--dry-run|--check|--update] [Pfad-zum-Debian-Paket]
  --dry-run   Fragen stellen und Einstellungen zeigen, aber nichts ändern
  --check     nur prüfen, ob sich das Paket installieren lässt
  --update    aktualisieren, ohne die Einstellungen erneut abzufragen
Übernahme einer Installation ohne Paket (deren Dienste vorher beenden):
  --import-config DATEI    config.json der bisherigen Brücke
  --import-matter ORDNER   Datenordner des bisherigen matterjs-server (Kopplungen)
EOF
}

dry_run=0 check_only=0 update_only=0 package= import_config= import_matter=
while (($#)); do
  case "$1" in
    --dry-run) dry_run=1 ;;
    --check) check_only=1 ;;
    --update) update_only=1 ;;
    --import-config) [[ -f ${2:-} ]] || fail '--import-config: Datei nicht gefunden.'; import_config=$(realpath -- "$2"); shift ;;
    --import-matter) [[ -d ${2:-} ]] || fail '--import-matter: Ordner nicht gefunden.'; import_matter=$(realpath -- "$2"); shift ;;
    -h|--help) usage; exit ;;
    -*) usage; exit 2 ;;
    *) [[ -z $package ]] || fail 'Bitte genau ein Paket angeben.'; package=$1 ;;
  esac
  shift
done
if [[ -z $package ]]; then
  script_dir=$(cd -- "$(dirname -- "$0")" && pwd)
  package=$(find "$script_dir" -maxdepth 1 -type f -name 'matter2mqtt_*_all.deb' | sort -V | tail -n 1)
fi
[[ -n $package && -f $package ]] || fail 'Debian-Paket fehlt. Bitte den Pfad angeben.'
package=$(realpath -- "$package")
[[ $(dpkg-deb -f "$package" Package) == matter2mqtt ]] || fail 'Das Paket gehört nicht zu matter2mqtt.'
version=$(dpkg-deb -f "$package" Version)
if [[ -f $package.sha256 ]]; then
  read -r expected _ < "$package.sha256"
  actual=$(sha256sum < "$package")
  [[ $expected =~ ^[[:xdigit:]]{64}$ && $expected == "${actual%% *}" ]] || fail 'Die SHA-256-Prüfsumme stimmt nicht.'
else
  printf 'Für das Paket liegt keine SHA-256-Datei vor.\n'
fi
((dry_run || check_only || EUID == 0)) || fail 'Bitte mit sudo oder als root ausführen.'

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
port_ok() { [[ $1 =~ ^[0-9]{1,5}$ ]] && ((10#$1 >= 1 && 10#$1 <= 65535)); }

data=/var/lib/matter2mqtt
app=/opt/matter2mqtt
units=(matter2mqtt-server.service matter2mqtt.service matter2mqtt-thread.service)
installed_version=
if [[ $(dpkg-query -W -f='${Status}' matter2mqtt 2>/dev/null || true) == *' installed' ]]; then
  installed_version=$(dpkg-query -W -f='${Version}' matter2mqtt)
fi
((!update_only)) || [[ -n $installed_version ]] || fail 'matter2mqtt ist noch nicht installiert. Bitte ohne --update einrichten.'
if [[ -n $import_config$import_matter ]]; then
  ((!update_only)) || fail '--update lässt sich nicht mit einer Übernahme verbinden.'
  [[ -z $import_config || ! -e $data/config.json ]] || fail "$data/config.json gibt es schon. Eine Übernahme würde sie überschreiben."
  [[ -z $import_matter || -z $(ls -A "$data/matter-server" 2>/dev/null) ]] || fail "In $data/matter-server liegen schon Kopplungen. Eine Übernahme würde sie überschreiben."
fi
if ((!update_only && !check_only)) && [[ -n $installed_version && -z $import_config$import_matter ]] &&
  systemctl is-enabled --quiet matter2mqtt.service 2>/dev/null && dpkg --compare-versions "$version" ge "$installed_version"; then
  printf 'matter2mqtt %s ist bereits eingerichtet.\n' "$installed_version"
  if yes_no "Nur auf $version aktualisieren und alle Einstellungen behalten" j; then update_only=1; fi
fi
if [[ -n $installed_version ]] && dpkg --compare-versions "$version" lt "$installed_version"; then
  fail "Das Paket ($version) ist älter als die installierte Version ($installed_version)."
fi

apt_policy_field() {
  local pkg=$1 field=$2
  LC_ALL=C apt-cache policy "$pkg" 2>/dev/null |
    awk -v key="$field:" '$1 == key { sub(/^[^:]+:[[:space:]]*/, ""); print; exit }' || true
}

required_node_version() {
  local depends
  depends=$(dpkg-deb -f "$package" Depends 2>/dev/null || true)
  printf '%s\n' "$depends" | sed -nE 's/.*(^|,)[[:space:]]*nodejs[[:space:]]*\(>=[[:space:]]*([^)[:space:]]+)\).*/\2/p'
}

is_node_transition_pkg() {
  [[ $1 =~ ^(npm|nodejs-doc|nodejs-dev|nodejs-legacy|libnode[0-9a-z.+-]*)$ ]]
}

all_node_transition_pkgs() {
  local list=$1 line pkg any=0
  while IFS= read -r line; do
    [[ -n $line ]] || continue
    any=1
    pkg=${line%% *}
    is_node_transition_pkg "$pkg" || return 1
  done <<< "$list"
  ((any))
}

setup_nodesource_repo() {
  local node_major=$1 arch=$2
  local need_pkgs=() tmp_dir tmp_key tmp_gpg tmp_src tmp_pref backup

  command -v curl >/dev/null || need_pkgs+=(curl)
  command -v gpg >/dev/null || need_pkgs+=(gnupg)
  [[ -e /etc/ssl/certs/ca-certificates.crt ]] || need_pkgs+=(ca-certificates)
  if ((${#need_pkgs[@]})); then
    printf '\nInstalliere benötigte Werkzeuge für die Paketquelle (%s)...\n' "${need_pkgs[*]}"
    apt-get update
    apt-get install -y --no-remove "${need_pkgs[@]}"
  fi

  tmp_dir=$(mktemp -d)
  tmp_key="$tmp_dir/nodesource-repo.gpg.key"
  tmp_gpg="$tmp_dir/nodesource.gpg"
  tmp_src="$tmp_dir/nodesource.sources"
  tmp_pref="$tmp_dir/nodesource-nodejs"

  printf '\nRichte NodeSource-Paketquelle für Node.js %s.x (%s) ein...\n' "$node_major" "$arch"
  if ! curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key -o "$tmp_key"; then
    rm -rf -- "$tmp_dir"
    fail 'NodeSource-GPG-Schlüssel konnte nicht heruntergeladen werden.'
  fi
  if ! GNUPGHOME="$tmp_dir" gpg --batch --yes --dearmor -o "$tmp_gpg" "$tmp_key" || [[ ! -s $tmp_gpg ]]; then
    rm -rf -- "$tmp_dir"
    fail 'NodeSource-GPG-Schlüssel konnte nicht verarbeitet werden.'
  fi

  cat > "$tmp_src" <<EOF
Types: deb
URIs: https://deb.nodesource.com/node_${node_major}.x
Suites: nodistro
Components: main
Architectures: ${arch}
Signed-By: /usr/share/keyrings/nodesource.gpg
EOF

  cat > "$tmp_pref" <<'EOF'
Package: nodejs
Pin: origin deb.nodesource.com
Pin-Priority: 600
EOF

  install -d -m 0755 /usr/share/keyrings /etc/apt/sources.list.d /etc/apt/preferences.d
  if [[ -e /etc/apt/sources.list.d/nodesource.list ]]; then
    install -d -m 0755 /var/backups
    backup=$(mktemp /var/backups/matter2mqtt-nodesource.list.XXXXXX)
    cp -a -- /etc/apt/sources.list.d/nodesource.list "$backup"
    rm -f -- /etc/apt/sources.list.d/nodesource.list
    printf 'Bisherige /etc/apt/sources.list.d/nodesource.list gesichert unter %s.\n' "$backup"
  fi
  install -m 0644 -- "$tmp_gpg" /usr/share/keyrings/nodesource.gpg
  install -m 0644 -- "$tmp_src" /etc/apt/sources.list.d/nodesource.sources
  install -m 0644 -- "$tmp_pref" /etc/apt/preferences.d/nodesource-nodejs
  rm -rf -- "$tmp_dir"

  apt-get update
}

resolve_apt_prerequisites() {
  local audit holds min_node installed_node candidate_node arch node_major
  local active_node_path active_node remv_out remv_pkgs line

  audit=$(dpkg --audit 2>/dev/null || true)
  [[ -z $audit ]] || return 1

  min_node=$(required_node_version)
  [[ -n $min_node ]] || return 1

  if command -v apt-mark >/dev/null; then
    holds=$(apt-mark showhold 2>/dev/null || true)
    if printf '%s\n' "$holds" | grep -qx 'nodejs'; then
      printf '\nHinweis: Das Paket "nodejs" ist über apt-mark auf "hold" gesetzt und blockiert das Update auf Node.js >= %s.\n' "$min_node"
      if yes_no 'Sperre ("hold") für "nodejs" jetzt aufheben' n; then
        apt-mark unhold nodejs
        if apt-get --no-remove -s install "$package" >/dev/null 2>&1; then
          printf 'Voraussetzung erfüllt: APT kann matter2mqtt jetzt installieren.\n'
          return 0
        fi
      fi
    fi
  fi

  installed_node=$(apt_policy_field nodejs Installed)
  candidate_node=$(apt_policy_field nodejs Candidate)
  [[ -n $installed_node ]] || installed_node='(nicht installiert)'
  [[ -n $candidate_node ]] || candidate_node='(kein Kandidat)'

  if [[ $candidate_node == '(none)' || $candidate_node == '(kein Kandidat)' ]] ||
    ! dpkg --compare-versions "$candidate_node" ge "$min_node" 2>/dev/null; then
    arch=$(dpkg --print-architecture 2>/dev/null || uname -m)
    if [[ $arch == amd64 || $arch == arm64 ]]; then
      node_major=${min_node%%.*}
      printf '\nmatter2mqtt benötigt das Systempaket "nodejs (>= %s)".\n' "$min_node"
      printf '  Installiert:   %s\n' "$installed_node"
      printf '  APT-Kandidat:  %s\n' "$candidate_node"
      printf '  Architektur:   %s\n' "$arch"
      if command -v node >/dev/null; then
        active_node_path=$(command -v node)
        active_node=$(node -v 2>/dev/null || true)
        if [[ $active_node_path != /usr/bin/node ]]; then
          printf '  Hinweis: Im PATH existiert %s (%s), aber APT und systemd benötigen das Systempaket unter /usr/bin/node.\n' "$active_node_path" "${active_node:-unbekannt}"
        fi
      fi
      if yes_no "NodeSource-Paketquelle für Node.js ${node_major}.x einrichten und Paketlisten aktualisieren" j; then
        setup_nodesource_repo "$node_major" "$arch"
        candidate_node=$(apt_policy_field nodejs Candidate)
        if [[ -z $candidate_node || $candidate_node == '(none)' ]] ||
          ! dpkg --compare-versions "$candidate_node" ge "$min_node" 2>/dev/null; then
          return 1
        fi
        if apt-get --no-remove -s install "$package" >/dev/null 2>&1; then
          printf 'NodeSource-Paketquelle eingerichtet (Kandidat: nodejs %s).\n' "$candidate_node"
          return 0
        fi
      else
        return 1
      fi
    else
      return 1
    fi
  fi

  if [[ -n $candidate_node && $candidate_node != '(none)' && $candidate_node != '(kein Kandidat)' ]] &&
    dpkg --compare-versions "$candidate_node" ge "$min_node" 2>/dev/null; then
    if remv_out=$(LC_ALL=C apt-get -s install nodejs 2>&1); then
      remv_pkgs=$(printf '%s\n' "$remv_out" | sed -n 's/^Remv //p')
      if [[ -n $remv_pkgs ]] && all_node_transition_pkgs "$remv_pkgs"; then
        printf '\nFür das Upgrade auf nodejs %s müssen ältere Distributions-Pakete ersetzt werden (npm ist im neuen nodejs-Paket enthalten):\n' "$candidate_node"
        while IFS= read -r line; do
          [[ -n $line ]] && printf '  - %s\n' "$line"
        done <<< "$remv_pkgs"
        if yes_no "Vorab \"apt-get install nodejs\" ausführen und diese Pakete ersetzen" j; then
          apt-get -y install nodejs
          if [[ -x /usr/bin/node ]]; then
            printf 'Installiert: /usr/bin/node %s\n' "$(/usr/bin/node --version 2>/dev/null || true)"
          fi
          if apt-get --no-remove -s install "$package" >/dev/null 2>&1; then
            return 0
          fi
        fi
      fi
    fi
  fi

  return 1
}

diagnose_apt_failure() {
  local apt_output=$1
  local found_cause=0
  local depends min_node installed_node candidate_node holds audit remv_out remv_pkgs
  local active_node active_node_path arch adduser_installed adduser_candidate pkg line

  printf '\n--- APT-Ausgabe ---\n%s\n-------------------\n' "$apt_output" >&2

  depends=$(dpkg-deb -f "$package" Depends 2>/dev/null || true)
  min_node=$(required_node_version)

  audit=$(dpkg --audit 2>/dev/null || true)
  if [[ -n $audit ]]; then
    found_cause=1
    printf '\nUrsache: Unvollständig installierte oder defekte Pakete im System (dpkg --audit):\n%s\n' "$audit" >&2
    printf 'Lösung: Zuerst "dpkg --configure -a" und "apt-get -f install" ausführen.\n' >&2
  fi

  if command -v apt-mark >/dev/null; then
    holds=$(apt-mark showhold 2>/dev/null || true)
    if [[ -n $holds ]]; then
      found_cause=1
      printf '\nHinweis: Zurückgehaltene Pakete (apt-mark hold):\n' >&2
      while IFS= read -r pkg; do
        [[ -n $pkg ]] && printf '  - %s\n' "$pkg" >&2
      done <<< "$holds"
      printf 'Lösung: Prüfen, ob eines dieser Pakete das Update blockiert, ggf. mit "apt-mark unhold <paket>" freigeben.\n' >&2
    fi
  fi

  if [[ -n $min_node ]]; then
    installed_node=$(apt_policy_field nodejs Installed)
    candidate_node=$(apt_policy_field nodejs Candidate)
    [[ -n $installed_node ]] || installed_node='(nicht installiert)'
    [[ -n $candidate_node ]] || candidate_node='(kein Kandidat)'
    if [[ $candidate_node == '(none)' || $candidate_node == '(kein Kandidat)' ]] ||
      ! dpkg --compare-versions "$candidate_node" ge "$min_node" 2>/dev/null; then
      found_cause=1
      arch=$(dpkg --print-architecture 2>/dev/null || uname -m)
      printf '\nUrsache: Das Paket benötigt das Systempaket "nodejs (>= %s)".\n' "$min_node" >&2
      printf '  Installiert:   %s\n' "$installed_node" >&2
      printf '  APT-Kandidat:  %s\n' "$candidate_node" >&2
      printf '  Architektur:   %s\n' "$arch" >&2
      if [[ $arch != amd64 && $arch != arm64 ]]; then
        printf '  Hinweis: Für die Architektur "%s" (z. B. 32-Bit) bieten manche Drittanbieter-Quellen wie NodeSource keine Node.js-%s-Pakete an.\n' "$arch" "${min_node%%.*}" >&2
      fi
      if command -v node >/dev/null; then
        active_node_path=$(command -v node)
        active_node=$(node -v 2>/dev/null || true)
        if [[ $active_node_path != /usr/bin/node ]]; then
          printf '  Hinweis: Im PATH existiert %s (%s), aber APT benötigt Node.js als Systempaket unter /usr/bin/node.\n' "$active_node_path" "${active_node:-unbekannt}" >&2
        fi
      fi
      printf 'Lösung: Eine Paketquelle für Node.js >= %s einrichten (z. B. NodeSource node_%s.x), "apt-get update" ausführen und die Installation wiederholen.\n' "$min_node" "${min_node%%.*}" >&2
      if ((check_only || dry_run)) && [[ $arch == amd64 || $arch == arm64 ]]; then
        printf 'Tipp: Bei Ausführung als root ohne --check/--dry-run kann dieses Skript die NodeSource-Paketquelle auf Rückfrage direkt einrichten.\n' >&2
      fi
    fi
  fi

  if remv_out=$(LC_ALL=C apt-get -s install "$package" 2>&1); then
    remv_pkgs=$(printf '%s\n' "$remv_out" | sed -n 's/^Remv //p')
    if [[ -n $remv_pkgs ]]; then
      found_cause=1
      printf '\nUrsache: Die Installation erfordert das Entfernen vorhandener Pakete, was "--no-remove" verhindert:\n' >&2
      while IFS= read -r line; do
        [[ -n $line ]] && printf '  - %s\n' "$line" >&2
      done <<< "$remv_pkgs"
      if printf '%s\n' "$remv_pkgs" | grep -qE '^(npm|nodejs-doc|nodejs-dev|nodejs-legacy|libnode)'; then
        printf 'Hinweis: Beim Wechsel vom Distributions-Node.js auf NodeSource Node.js >= %s werden alte npm-/nodejs-Pakete ersetzt (npm ist im neuen nodejs-Paket enthalten).\n' "${min_node:-22}" >&2
        printf 'Lösung: Vorab "apt-get install nodejs" ausführen (und das Ersetzen der genannten Pakete bestätigen), danach dieses Skript erneut starten.\n' >&2
      else
        printf 'Lösung: Paketkonflikt prüfen (z. B. mit "apt-get -s install %s") und vorab auflösen.\n' "$package" >&2
      fi
    fi
  fi

  if printf '%s\n' "$depends" | grep -qE '(^|,)[[:space:]]*adduser([[:space:],]|$)'; then
    adduser_installed=$(apt_policy_field adduser Installed)
    adduser_candidate=$(apt_policy_field adduser Candidate)
    if [[ ( -z $adduser_installed || $adduser_installed == '(none)' ) && ( -z $adduser_candidate || $adduser_candidate == '(none)' ) ]]; then
      found_cause=1
      printf '\nUrsache: Das benötigte Systempaket "adduser" ist in den lokalen Paketlisten nicht verfügbar.\n' >&2
      printf 'Lösung: Zuerst "apt-get update" ausführen und die Standard-Paketquellen prüfen.\n' >&2
    fi
  fi

  if (( !found_cause )); then
    printf '\nHinweis: Weitere Diagnose mit "apt-get update" und "apt-cache policy nodejs" prüfen.\n' >&2
  fi
}

check_apt_install() {
  local mode=${1:-fail}
  command -v apt-get >/dev/null || fail 'apt-get wurde nicht gefunden. Dieses Skript unterstützt Debian, Ubuntu und Raspberry Pi OS.'
  local apt_output
  if apt_output=$(apt-get --no-remove -s install "$package" 2>&1); then
    return 0
  fi
  if [[ $mode == resolve ]]; then
    if resolve_apt_prerequisites; then
      return 0
    fi
    apt_output=$(apt-get --no-remove -s install "$package" 2>&1 || true)
  fi
  if [[ $mode == warn ]]; then
    printf '\nWarnung: Die APT-Vorabprüfung für %s ist fehlgeschlagen:\n' "$package" >&2
    diagnose_apt_failure "$apt_output"
    return 0
  fi
  printf '\nFehler: APT kann das Paket %s nicht installieren.\n' "$package" >&2
  diagnose_apt_failure "$apt_output"
  exit 1
}

if ((check_only)); then
  check_apt_install fail
  printf 'Prüfung erfolgreich: matter2mqtt %s kann über APT installiert werden.\n' "$version"
  exit 0
fi
if ((dry_run)); then check_apt_install warn; else check_apt_install resolve; fi

install_package() { apt-get -y --no-remove install "$package"; }
as_service() { runuser -u matter2mqtt -- env MATTER2MQTT_CONFIG="$data/config.json" "$@"; }
wait_active() {
  local unit
  sleep 3
  for unit in "$@"; do
    systemctl is-active --quiet "$unit" || fail "$unit läuft nicht. Ursache: journalctl -u $unit -n 30"
  done
}

if ((update_only)); then
  printf '\nmatter2mqtt %s -> %s, Einstellungen und Kopplungen bleiben erhalten.\n' "$installed_version" "$version"
  if ((dry_run)); then printf 'Vorschau beendet. Es wurde nichts installiert.\n'; exit; fi
  running=()
  for unit in "${units[@]}"; do if systemctl is-active --quiet "$unit"; then running+=("$unit"); fi; done
  install_package
  # Gleiche Version noch einmal: Das Paket startet nur bei einem echten Wechsel neu.
  ((!${#running[@]})) || { systemctl restart "${running[@]}"; wait_active "${running[@]}"; }
  printf '\nmatter2mqtt %s ist installiert. Die Weboberfläche im Browser einmal neu laden.\n' "$version"
  exit
fi

# Bisherige Einstellung aus der vorhandenen Datei (nie Passwörter).
setting() {
  local file=$data/config.json
  [[ -z $import_config ]] || file=$import_config
  [[ -r $file ]] && command -v node >/dev/null || return 0
  node -e '
    let c = {}; try { c = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); } catch {}
    const v = { mqtt: c.mqtt, username: c.username, hasPassword: c.password ? 1 : "", webPort: c.web?.port, webHost: c.web?.host, webPassword: c.web?.password || c.web?.login === false ? 1 : "" }[process.argv[2]];
    console.log(v ?? "")' "$file" "$1"
}
port_owner() { command -v ss >/dev/null || return 0; ss -H -ltn "sport = :$1" 2>/dev/null; }

printf '\nmatter2mqtt %s einrichten\n\n' "$version"

use_existing=0
if ! systemctl is-active --quiet matter2mqtt-server.service && [[ -n $(port_owner 5580) ]]; then
  printf 'Auf Port 5580 läuft schon ein Matter-Server, der nicht aus diesem Paket stammt.\n'
  if [[ -n $import_matter ]]; then
    ((dry_run)) || fail 'Für die Übernahme bitte den bisherigen Matter-Server zuerst beenden und abschalten.'
    printf 'Vorschau: Er muss für die Übernahme vorher beendet werden.\n'
  elif yes_no 'Diesen vorhandenen Matter-Server verwenden' j; then use_existing=1
  else
    ((dry_run)) || fail 'Bitte den anderen Matter-Server zuerst beenden.'
  fi
fi

default=$(setting webPort)
while true; do
  ask 'Port der Weboberfläche' "${default:-8099}"
  web_port=$REPLY
  port_ok "$web_port" || { printf 'Der Port muss zwischen 1 und 65535 liegen.\n'; continue; }
  if ! systemctl is-active --quiet matter2mqtt.service && [[ -n $(port_owner "$web_port") ]]; then
    printf 'Port %s ist belegt.\n' "$web_port"
    ((dry_run)) || continue
  fi
  break
done
default=$(setting webHost)
ask 'Weboberfläche erreichbar unter (0.0.0.0 = im Heimnetz, 127.0.0.1 = nur auf diesem Rechner)' "${default:-0.0.0.0}"
web_host=$REPLY
[[ $web_host =~ ^[A-Za-z0-9.:_-]+$ ]] || fail 'Ungültige Adresse.'

default=$(setting mqtt)
while true; do
  ask 'Adresse des MQTT-Brokers (bei FHEM: Rechner mit MQTT2_SERVER)' "${default:-mqtt://127.0.0.1:1883}"
  mqtt_url=$REPLY
  [[ $mqtt_url == *://* ]] || mqtt_url="mqtt://$mqtt_url"
  [[ $mqtt_url =~ ^mqtts?://[A-Za-z0-9._-]+$ ]] && mqtt_url+=:1883
  [[ $mqtt_url =~ ^mqtts?://([A-Za-z0-9._-]+|\[[0-9a-fA-F:]+\]):[0-9]+/?$ ]] && break
  printf 'Erwartet wird z. B. 192.168.1.20 oder mqtt://192.168.1.20:1883, ohne Zugangsdaten.\n'
done
ask 'MQTT-Benutzer (leer lassen, wenn der Broker keinen verlangt; "-" löscht den bisherigen)' "$(setting username)"
mqtt_user=$REPLY mqtt_password= keep_password=0
if [[ $mqtt_user == - ]]; then mqtt_user=; fi
if [[ -n $mqtt_user ]]; then
  hint=; if [[ -n $(setting hasPassword) ]]; then hint=', leer = bisheriges behalten'; fi
  read -r -s -p "MQTT-Passwort (Eingabe unsichtbar$hint): " mqtt_password || fail 'Eingabe abgebrochen.'
  printf '\n'
  if [[ -z $mqtt_password && -n $hint ]]; then keep_password=1; fi
fi

interface= thread=0
if ((!use_existing)); then
  default=$(sed -n 's/^MATTER_OPTIONS=.*--primary-interface \([^ "]*\).*/\1/p' /etc/matter2mqtt/matter-server.env 2>/dev/null || true)
  [[ -n $default ]] || default=$( { ip -o route show default; ip -o -6 route show default; } 2>/dev/null | sed -n 's/.* dev \([^ ]*\).*/\1/p' | head -n 1)
  while true; do
    ask 'Netzwerkkarte zu den Matter-Geräten' "$default"
    interface=$REPLY
    [[ $interface =~ ^[A-Za-z0-9._@-]+$ && -d /sys/class/net/$interface ]] && break
    printf 'Diese Netzwerkkarte gibt es nicht. Vorhanden: %s\n' "$(ls /sys/class/net | tr '\n' ' ')"
  done
  if [[ ! -e /proc/net/if_inet6 ]] || ! grep -qE "^fe80.* $interface\$" /proc/net/if_inet6; then
    printf 'Hinweis: %s hat keine IPv6-Adresse. Matter braucht IPv6 im Heimnetz.\n' "$interface"
  fi
  printf '\nThread-Geräte (z. B. viele Schlösser und Sensoren) erreicht der Rechner über einen Border Router\n(Echo, HomePod, Nest Hub ...). Dafür muss er dessen Wegangaben annehmen und offen halten.\n'
  if yes_no 'Für Thread-Geräte einrichten' j; then thread=1; fi
fi
sysctl_file=/etc/sysctl.d/90-matter2mqtt.conf

printf '\n--- Zusammenfassung ---\n'
printf 'Paket:          %s, Dienste laufen als Benutzer matter2mqtt\n' "$version"
printf 'Weboberfläche:  %s, Port %s\n' "$web_host" "$web_port"
printf 'MQTT:           %s, %s\n' "$mqtt_url" "$([[ -n $mqtt_user ]] && echo "Benutzer $mqtt_user" || echo 'ohne Anmeldung')"
printf 'Matter-Server:  %s\n' "$( ((use_existing)) && echo 'der schon laufende auf Port 5580' || echo "aus dem Paket, Netzwerkkarte $interface")"
if ((!use_existing)); then printf 'Thread:         %s\n' "$( ((thread)) && echo "ja ($sysctl_file und Dienst matter2mqtt-thread)" || echo nein)"; fi
if [[ -n $import_config ]]; then printf 'Übernahme:      %s\n' "$import_config"; fi
if [[ -n $import_matter ]]; then printf 'Übernahme:      %s (wird kopiert)\n' "$import_matter"; fi
printf -- '-----------------------\n'
if ((dry_run)); then printf 'Vorschau beendet. Es wurde nichts installiert.\n'; exit; fi
[[ -d /run/systemd/system ]] || fail 'Für die Dienste wird ein laufendes systemd benötigt.'
yes_no 'Mit diesen Einstellungen installieren' j || exit 0

check_apt_install fail
if [[ -n $installed_version ]]; then systemctl stop "${units[@]}" || true; fi
install_package

if [[ -n $import_config ]]; then install -o matter2mqtt -g matter2mqtt -m 0600 -- "$import_config" "$data/config.json"; fi
if [[ -n $import_matter ]]; then
  staged=$(mktemp -d "$data/.import.XXXXXX")
  cp -a -- "$import_matter/." "$staged/"
  chown -hR matter2mqtt:matter2mqtt "$staged"
  chmod 0750 "$staged"
  if [[ -d $data/matter-server ]]; then rmdir -- "$data/matter-server"; fi
  mv -T -- "$staged" "$data/matter-server"
fi
# Zugangsdaten gehen über die Standardeingabe, damit sie in keiner Prozessliste stehen.
printf '%s\n' "$web_host" "$web_port" "$mqtt_url" "$mqtt_user" "$keep_password" "$mqtt_password" |
  node -e '
    const [host, port, mqtt, username, keep, ...rest] = require("fs").readFileSync(0, "utf8").replace(/\n$/, "").split("\n");
    console.log(JSON.stringify({ mqtt, username, ...(keep === "1" ? {} : { password: rest.join("\n") }), web: { host, port: Number(port) } }));' |
  (cd / && as_service node "$app/configure.mjs")
mqtt_password=

enable=(matter2mqtt.service)
if ((use_existing)); then
  systemctl disable --now matter2mqtt-server.service matter2mqtt-thread.service 2>/dev/null || true
else
  enable+=(matter2mqtt-server.service)
  printf 'MATTER_OPTIONS=--primary-interface %s --default-fabric-label matter2mqtt\n' "$interface" > /etc/matter2mqtt/matter-server.env
  chmod 0644 /etc/matter2mqtt/matter-server.env
  if ((thread)); then
    enable+=(matter2mqtt-thread.service)
    printf '# Wege in Thread-Netze annehmen, die Border Router melden (matter2mqtt)\nnet/ipv6/conf/%s/accept_ra_rt_info_max_plen=64\n' "$interface" > "$sysctl_file"
    chmod 0644 "$sysctl_file"
    route_info=/proc/sys/net/ipv6/conf/$interface/accept_ra_rt_info_max_plen
    if ! { echo 64 > "$route_info"; } 2>/dev/null; then
      printf 'Hinweis: Die Einstellung für Thread ließ sich nicht setzen (z. B. in einem Container). Dann auf dem Host setzen: %s\n' "$sysctl_file"
    fi
  else
    systemctl disable --now matter2mqtt-thread.service 2>/dev/null || true
    rm -f -- "$sysctl_file"
  fi
fi
since=$(date '+%Y-%m-%d %H:%M:%S')
systemctl enable "${enable[@]}"
systemctl restart "${enable[@]}"
wait_active "${enable[@]}"

# --- FHEM (freiwillig) ---
print_fhem_commands() {
  printf '\nIn FHEM über "Raw definition" anlegen (IODev bei Bedarf anpassen):\n\n'
  cat /usr/share/doc/matter2mqtt/fhem-raw.txt 2>/dev/null || cat "$app/fhem-raw.txt"
}
run_fhem() {
  local status=0 password=
  node "$app/fhem.mjs" add "$telnet_host" "$telnet_port" "$1" || status=$?
  if ((status == 20)); then
    read -r -s -p 'FHEM-Telnet-Passwort (Eingabe unsichtbar): ' password || return 1
    printf '\n'
    status=0
    FHEM_TELNET_PASSWORD=$password node "$app/fhem.mjs" add "$telnet_host" "$telnet_port" "$1" || status=$?
  fi
  if ((status == 23)) && [[ -z $1 ]]; then
    ask 'Welches davon benutzt matter2mqtt' ''
    [[ $REPLY =~ ^[A-Za-z0-9_.]+$ ]] || return 1
    run_fhem "$REPLY"; return
  fi
  return "$status"
}
printf '\n'
if yes_no 'Wird FHEM benutzt? Dann das Gerät "matter2mqtt" dort anlegen' j; then
  if yes_no 'Automatisch über FHEM-Telnet anlegen und speichern (save)' j; then
    broker_host=${mqtt_url#*://}; broker_host=${broker_host%:*}
    while true; do
      ask 'FHEM-Telnet (Rechner:Port)' "$broker_host:7072"
      telnet_host=${REPLY%:*} telnet_port=${REPLY##*:}
      [[ $telnet_host =~ ^[A-Za-z0-9._-]+$ ]] && port_ok "$telnet_port" && break
      printf 'Erwartet wird Rechner:Port, z. B. 127.0.0.1:7072.\n'
    done
    run_fhem '' || { printf 'Das automatische Anlegen hat nicht geklappt.\n'; print_fhem_commands; }
  else print_fhem_commands; fi
fi

# --- Abschluss ---
address=$web_host
if [[ $web_host == 0.0.0.0 || $web_host == :: ]]; then
  address=$(ip -4 route get 192.0.2.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p' | head -n 1 || true)
fi
printf '\nmatter2mqtt %s ist eingerichtet: http://%s:%s\n' "$version" "${address:-$(hostname)}" "$web_port"
if [[ -z $(as_service node "$app/configure.mjs" get webPassword | grep true) ]]; then
  code=$(journalctl -u matter2mqtt.service --since "$since" -o cat --no-pager 2>/dev/null | sed -n 's/.*setup code \([0-9]*\).*/\1/p' | tail -n 1 || true)
  if [[ -n $code ]]; then printf 'Einrichtungscode für den ersten Aufruf: %s (damit das Passwort festlegen)\n' "$code"
  else printf 'Den Einrichtungscode zeigt: journalctl -u matter2mqtt | grep "setup code"\n'; fi
fi
printf 'Kopplungen und Einstellungen liegen in %s und gehören in die Datensicherung.\n' "$data"
