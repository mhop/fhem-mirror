#!/usr/bin/env bash
set -euo pipefail
umask 077

# Bei Wechsel zu root via "su" (ohne "-") fehlen /usr/sbin und /sbin häufig im PATH.
for sbin_dir in /usr/local/sbin /usr/sbin /sbin; do
  if [[ -d $sbin_dir && :${PATH:-}: != *":$sbin_dir:"* ]]; then
    PATH="${PATH:+${PATH}:}$sbin_dir"
  fi
done
export PATH

fail() { printf 'Fehler: %s\n' "$*" >&2; exit 1; }
usage() {
  printf 'Aufruf: %s [--dry-run|--check] [Pfad-zum-Debian-Paket]\n' "${0##*/}"
  printf '       %s --add-instance   weitere FHEM-Installation an ein installiertes Studio anbinden\n' "${0##*/}"
  printf '       %s --update [--dry-run] [Pfad-zum-Debian-Paket]\n' "${0##*/}"
  printf '                          installiertes Studio aktualisieren, ohne die Einstellungen erneut abzufragen\n'
  printf '                          (wird bei einem schon eingerichteten Studio auch ohne --update angeboten;\n'
  printf '                          Dienste neu starten, FHEM-Modul in einem lokalen FHEM aktualisieren und neu laden)\n'
}

dry_run=0
check_only=0
add_instance_only=0
update_only=0
package=
while (($#)); do
  case "$1" in
    --dry-run) dry_run=1 ;;
    --check) check_only=1 ;;
    --add-instance) add_instance_only=1 ;;
    --update) update_only=1 ;;
    -h|--help) usage; exit ;;
    -*) usage; exit 2 ;;
    *) [[ -z $package ]] || fail 'Bitte genau ein Paket angeben.'; package=$1 ;;
  esac
  shift
done
if [[ -z $package ]]; then
  script_dir=$(cd -- "$(dirname -- "$0")" && pwd)
  package=$(find "$script_dir" -maxdepth 1 -type f -name 'fhem-studio_*_all.deb' | sort -V | tail -n 1)
fi
if ((update_only)); then
  ((!add_instance_only)) || fail '--update lässt sich nicht mit --add-instance verbinden.'
  installed_status=$(dpkg-query -W -f='${Status}' fhem-studio 2>/dev/null || true)
  [[ $installed_status == *' installed' ]] || fail 'FHEM Studio ist noch nicht installiert. Bitte zuerst ohne --update einrichten.'
  installed_version=$(dpkg-query -W -f='${Version}' fhem-studio)
fi
if ((add_instance_only)); then
  ((!dry_run && !check_only)) || fail '--add-instance lässt sich nicht mit --dry-run oder --check verbinden.'
  installed_status=$(dpkg-query -W -f='${Status}' fhem-studio 2>/dev/null || true)
  [[ $installed_status == *' installed' ]] || fail 'FHEM Studio ist noch nicht installiert. Bitte zuerst ohne --add-instance einrichten.'
  [[ $EUID -eq 0 ]] || fail 'Bitte mit sudo oder als root ausführen.'
  package=
fi
if ((!add_instance_only)); then
[[ -n $package && -f $package ]] || fail 'Debian-Paket fehlt. Bitte den Pfad angeben.'
package=$(realpath -- "$package")
[[ $(dpkg-deb -f "$package" Package) == fhem-studio ]] || fail 'Das Paket gehört nicht zu FHEM Studio.'
version=$(dpkg-deb -f "$package" Version)
dpkg --compare-versions "$version" ge 0.6.1-5 || fail 'Dieses Skript benötigt Paketrevision 0.6.1-5 oder neuer.'
if [[ -f $package.sha256 ]]; then
  read -r expected _ < "$package.sha256"
  actual=$(sha256sum < "$package")
  [[ $expected =~ ^[[:xdigit:]]{64}$ && $expected == "${actual%% *}" ]] || fail 'Die SHA-256-Prüfsumme stimmt nicht.'
else
  printf 'Für das Paket liegt keine SHA-256-Datei vor.\n'
fi
else
  version=$(dpkg-query -W -f='${Version}' fhem-studio)
fi
if ((update_only)) && dpkg --compare-versions "$version" lt "$installed_version"; then
  fail "Das Paket ($version) ist älter als die installierte Version ($installed_version). --update spielt keine ältere Version ein."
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

config=/etc/fhem-studio/fhem-studio.env
setting() {
  if [[ -r $config ]]; then
    sed -n "s/^$1=//p" "$config" | tail -n 1
  fi
}
# Eingerichtet heißt: Der Dienst läuft oder startet mit dem Rechner, oder FHEMWEB-Adresse bzw. Token sind gesetzt.
# Ein nur per apt installiertes Studio soll weiterhin die Einrichtung bekommen.
studio_configured() {
  local url
  systemctl is-active --quiet fhem-studio.service 2>/dev/null && return 0
  systemctl is-enabled --quiet fhem-studio.service 2>/dev/null && return 0
  url=$(setting FHEM_WEB_BASE_URL)
  [[ -n $url && $url != auto ]] || [[ -n $(setting FHEM_WS_TOKEN) ]]
}
if ((!update_only && !add_instance_only && !check_only)); then
  installed_status=$(dpkg-query -W -f='${Status}' fhem-studio 2>/dev/null || true)
  if [[ $installed_status == *' installed' ]] && studio_configured; then
    installed_version=$(dpkg-query -W -f='${Version}' fhem-studio)
    if dpkg --compare-versions "$version" ge "$installed_version"; then
      printf 'FHEM Studio %s ist bereits eingerichtet.\n' "$installed_version"
      if yes_no "Nur auf $version aktualisieren und alle Einstellungen behalten (n = Einrichtung neu durchlaufen)" j; then
        update_only=1
      fi
    fi
  fi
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
    backup=$(mktemp /var/backups/fhem-studio-nodesource.list.XXXXXX)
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
          printf 'Voraussetzung erfüllt: APT kann FHEM Studio jetzt installieren.\n'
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
      printf '\nFHEM Studio benötigt das Systempaket "nodejs (>= %s)".\n' "$min_node"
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

if ((add_instance_only)); then
  :
elif ((check_only)); then
  check_apt_install fail
  printf 'Prüfung erfolgreich: FHEM Studio %s kann über APT installiert werden.\n' "$version"
  exit 0
fi
if ((dry_run)); then
  check_apt_install warn
else
  check_apt_install resolve
fi

port_ok() { [[ $1 =~ ^[0-9]{1,5}$ ]] && ((10#$1 >= 1 && 10#$1 <= 65535)); }
name_ok() { [[ $1 =~ ^[A-Za-z0-9_.-]+$ ]]; }
ipv4_ok() {
  local ip=$1 o1 o2 o3 o4
  [[ $ip =~ ^([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})$ ]] || return 1
  o1=${BASH_REMATCH[1]} o2=${BASH_REMATCH[2]} o3=${BASH_REMATCH[3]} o4=${BASH_REMATCH[4]}
  ((10#$o1 <= 255 && 10#$o2 <= 255 && 10#$o3 <= 255 && 10#$o4 <= 255))
}
detect_local_ip() {
  local ip= candidate= fallback=
  if command -v ip >/dev/null 2>&1; then
    ip=$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{ for (i = 1; i <= NF; i++) if ($i == "src" && (i + 1) <= NF) { print $(i + 1); exit } }' || true)
    if ipv4_ok "${ip:-}" && [[ $ip != 127.* && $ip != 169.254.* ]]; then
      printf '%s' "$ip"
      return 0
    fi
  fi
  if command -v hostname >/dev/null 2>&1; then
    for candidate in $(hostname -I 2>/dev/null || true); do
      ipv4_ok "$candidate" || continue
      [[ $candidate == 127.* || $candidate == 169.254.* ]] && continue
      if [[ $candidate == 172.17.* ]]; then
        [[ -n $fallback ]] || fallback=$candidate
        continue
      fi
      printf '%s' "$candidate"
      return 0
    done
  fi
  if [[ -n $fallback ]]; then
    printf '%s' "$fallback"
  fi
}
detect_local_fhem_dir() {
  if [[ -d /opt/fhem/FHEM && -d /opt/fhem/www/pgm2 ]]; then
    printf '/opt/fhem'
    return 0
  fi
  if command -v systemctl >/dev/null 2>&1; then
    local wd
    wd=$(systemctl cat fhem.service 2>/dev/null | awk -F= '/^[[:space:]]*WorkingDirectory=/{ gsub(/^[[:space:]]+|[[:space:]]+$/, "", $2); print $2; exit }' || true)
    if [[ -n $wd && $wd == /* && -d $wd/FHEM && -d $wd/www/pgm2 ]]; then
      printf '%s' "$wd"
      return 0
    fi
  fi
}
collect_fhem_cfg_files() {
  local base_dir=$1 root_cfg=$2
  local -A seen=()
  local -a queue=("$root_cfg:0")
  local entry file depth inc resolved
  while ((${#queue[@]})); do
    entry=${queue[0]}
    queue=("${queue[@]:1}")
    depth=${entry##*:}
    file=${entry%:*}
    [[ -r $file && -z ${seen[$file]:-} ]] || continue
    seen[$file]=1
    printf '%s\n' "$file"
    ((depth < 3)) || continue
    while IFS= read -r inc; do
      [[ -n $inc ]] || continue
      if [[ $inc == /* ]]; then
        resolved=$inc
      else
        resolved="$base_dir/$inc"
      fi
      [[ -r $resolved && -z ${seen[$resolved]:-} ]] && queue+=("$resolved:$((depth + 1))")
    done < <(awk '/^[[:space:]]*include[[:space:]]+[^[:space:]#]+/{ print $2 }' "$file" 2>/dev/null || true)
  done
}
detect_local_fhemweb_entries() {
  local fhem_dir=$1
  local -a cfg_files=()
  local cfg_line
  while IFS= read -r cfg_line; do
    [[ -n $cfg_line ]] && cfg_files+=("$cfg_line")
  done < <(collect_fhem_cfg_files "$fhem_dir" "$fhem_dir/fhem.cfg")
  ((${#cfg_files[@]})) || return 0
  awk '
    /^[[:space:]]*(define|defmod)[[:space:]]+[^[:space:]]+[[:space:]]+FHEMWEB[[:space:]]+(IPV6:)?[0-9]+([[:space:]]|$)/ {
      name = $2
      port = $4
      sub(/^IPV6:/, "", port)
      if (port + 0 < 1 || port + 0 > 65535) next
      if (!(name in ports)) order[++count] = name
      ports[name] = port
      is_global[name] = ($5 == "global") ? 1 : 0
      next
    }
    /^[[:space:]]*attr[[:space:]]+[^[:space:]]+[[:space:]]+HTTPS[[:space:]]+/ {
      https[$2] = ($4 == "1") ? 1 : 0
      next
    }
    /^[[:space:]]*attr[[:space:]]+[^[:space:]]+[[:space:]]+webname[[:space:]]+/ {
      val = $4
      gsub(/^\/+|\/+$/, "", val)
      if (val != "" && val !~ /[[:space:]?#\\<>"'\'']/ && val !~ /(^|\/)\.\.?(\/|$)/) {
        webname[$2] = val
      }
      next
    }
    /^[[:space:]]*attr[[:space:]]+[^[:space:]]+[[:space:]]+JavaScripts[[:space:]]+/ {
      line = $0
      if (line ~ /(^|[[:space:]])pgm2\/fhem(studio|next)-device\.js([[:space:]]|$)/) has_js[$2] = 1
      next
    }
    /^[[:space:]]*attr[[:space:]]+[^[:space:]]+[[:space:]]+(smallscreen|touchpad)([[:space:]]|$)/ {
      mobile[$2] = 1
      next
    }
    END {
      for (i = 1; i <= count; i++) {
        name = order[i]
        port = ports[name]
        g = (is_global[name] == 1) ? 1 : 0
        js = (has_js[name] == 1) ? 1 : 0
        mob = (mobile[name] == 1 || tolower(name) ~ /phone|tablet/) ? 1 : 0
        scheme = (https[name] == 1) ? "https" : "http"
        wn = (name in webname) ? webname[name] : "fhem"
        score = 0
        if (js) score += 400
        if (g) score += 200
        if (!mob) score += 100
        if (name == "WEB" || name == "WEBHOME") score += 50
        printf "%d\t%s\t%s\t%s\t%s\t%d\t%d\n", score, port, name, scheme, wn, g, js
      }
    }
  ' "${cfg_files[@]}" 2>/dev/null | sort -t$'\t' -k1,1nr -k2,2n -k3,3 | cut -f2- || true
}
normalize_fhemweb_url() {
  local raw=$1 trimmed host port
  trimmed=$(printf '%s' "$raw" | sed -E 's/^[[:space:]]+|[[:space:]]+$//g')
  if [[ ${trimmed,,} == auto ]]; then
    REPLY=auto
    return 0
  fi
  if [[ -z $trimmed || $trimmed == *'<'* || $trimmed == *'>'* ]]; then
    printf 'Bitte eine gültige FHEMWEB-URL oder "auto" eingeben (z. B. http://192.168.178.20:8083/fhem).\n' >&2
    return 1
  fi
  if [[ $trimmed == *@* ]]; then
    printf 'Bitte keine Zugangsdaten in die FHEMWEB-URL eintragen.\n' >&2
    return 1
  fi
  if [[ $trimmed != http://* && $trimmed != https://* ]]; then
    if [[ $trimmed == *://* ]]; then
      printf 'Eine HTTP- oder HTTPS-URL (oder "auto") ohne Zugangsdaten, Query oder Fragment ist erforderlich.\n' >&2
      return 1
    fi
    if [[ $trimmed != */* && $trimmed == *:* ]]; then
      host=${trimmed%:*}
      port=${trimmed##*:}
      if name_ok "$host" && port_ok "$port"; then
        trimmed="http://${host}:${port}/fhem"
      fi
    elif name_ok "$trimmed"; then
      trimmed="http://${trimmed}:8083/fhem"
    fi
  fi
  if [[ ! $trimmed =~ ^https?://[^[:space:]\'\"\;\#\?\\\<\>]+$ ]]; then
    printf 'Eine HTTP- oder HTTPS-URL (oder "auto") ohne Zugangsdaten, Query oder Fragment ist erforderlich (z. B. http://192.168.178.20:8083/fhem).\n' >&2
    return 1
  fi
  REPLY=$trimmed
  return 0
}
extract_url_host() {
  local url=$1 rest host
  rest=${url#*://}
  rest=${rest%%/*}
  if [[ $rest == \[*\]* ]]; then
    host=${rest%%]*}
    host=${host#[}
  else
    host=${rest%%:*}
  fi
  printf '%s' "$host"
}
extract_url_port() {
  local url=$1 rest port=
  rest=${url#*://}
  rest=${rest%%/*}
  if [[ $rest == \[*\]* ]]; then
    rest=${rest#*]}
    if [[ $rest == :* ]]; then port=${rest#:}; fi
  elif [[ $rest == *:* ]]; then
    port=${rest##*:}
  fi
  if port_ok "${port:-}"; then
    printf '%s' "$port"
  elif [[ $url == https://* ]]; then
    printf '443'
  else
    printf '80'
  fi
}
detect_local_fhemweb() {
  local cfg=$1 target_port=$2 found=
  if [[ -r $cfg ]]; then
    found=$(awk -v target="$target_port" '
      /^[[:space:]]*(define|defmod)[[:space:]]+[^[:space:]]+[[:space:]]+FHEMWEB[[:space:]]+(IPV6:)?[0-9]+([[:space:]]|$)/ {
        name = $2
        port = $4
        sub(/^IPV6:/, "", port)
        if (!first) first = name
        if (target != "" && port == target) {
          match_name = name
          exit
        }
      }
      END {
        if (match_name) print match_name
        else if (first) print first
      }
    ' "$cfg" 2>/dev/null || true)
  fi
  if name_ok "${found:-}"; then
    printf '%s' "$found"
  else
    printf 'WEB'
  fi
}
detect_local_telnet_port() {
  local cfg=$1 port=
  if [[ -r $cfg ]]; then
    port=$(awk '
      /^[[:space:]]*define[[:space:]]+[^[:space:]]+[[:space:]]+telnet[[:space:]]+[0-9]+([[:space:]]|$)/ {
        print $4
        exit
      }
    ' "$cfg" 2>/dev/null || true)
  fi
  if port_ok "${port:-}"; then
    printf '%s' "$port"
  else
    printf '7072'
  fi
}
parse_telnet_target() {
  local input=$1 default_host=$2 host port
  if port_ok "$input"; then
    fhem_telnet_host=$default_host
    fhem_telnet_port=$input
    return 0
  fi
  if [[ $input == *:* ]]; then
    host=${input%:*}
    port=${input##*:}
    if name_ok "$host" && port_ok "$port"; then
      fhem_telnet_host=$host
      fhem_telnet_port=$port
      return 0
    fi
  fi
  return 1
}

copy_fhem_file() {
  local source=$1 destination=$2 parent
  parent=$(dirname -- "$destination")
  if [[ -e $destination || -L $destination ]]; then
    local backup
    backup=$(mktemp "${destination}.backup.XXXXXX")
    cp -a --remove-destination -- "$destination" "$backup"
  fi
  local replacement
  replacement=$(mktemp "$parent/.fhem-studio.XXXXXX")
  install -m 0644 -o "$(stat -c %u "$parent")" -g "$(stat -c %g "$parent")" -- "$source" "$replacement"
  mv -T -- "$replacement" "$destination"
}

if ((!add_instance_only && !update_only)); then
printf '\nFHEM Studio %s einrichten\n\n' "$version"
default_bind=$(setting API_HOST || true)
ask 'API-Bindeadresse (0.0.0.0 für LAN-Zugriff, 127.0.0.1 nur lokal)' "${default_bind:-0.0.0.0}"
bind=$REPLY
[[ $bind =~ ^[A-Za-z0-9.:_-]+$ ]] || fail 'Ungültige Bindeadresse.'
default_port=$(setting API_PORT || true)
ask 'HTTP-Port von FHEM Studio' "${default_port:-3001}"
port=$REPLY
port_ok "$port" || fail 'HTTP-Port muss zwischen 1 und 65535 liegen.'

detected_fhem_dir=$(detect_local_fhem_dir || true)
local_fhem=
if yes_no 'FHEM-Modul und Widget-Skript auf diesem Rechner installieren' j; then
  ask 'Verzeichnis der FHEM-Installation' "${detected_fhem_dir:-/opt/fhem}"
  local_fhem=$REPLY
  [[ $local_fhem == /* && -d $local_fhem/FHEM && -d $local_fhem/www/pgm2 ]] ||
    fail 'FHEM-Verzeichnis mit FHEM/ und www/pgm2/ erwartet.'
fi

local_lan_ip=$(detect_local_ip || true)
suggested_browser_host=
if [[ $bind == 127.0.0.1 || $bind == localhost || $bind == ::1 ]]; then
  suggested_browser_host=127.0.0.1
elif [[ -n $local_lan_ip ]]; then
  suggested_browser_host=$local_lan_ip
else
  suggested_browser_host=$(hostname -s 2>/dev/null || true)
fi

detected_web_names=()
detected_web_urls=()
detected_web_labels=()
if [[ -n $local_fhem && -n $suggested_browser_host ]]; then
  while IFS=$'\t' read -r d_port d_name d_scheme d_webname d_global d_js; do
    [[ -n ${d_name:-} && -n ${d_port:-} ]] || continue
    d_url="${d_scheme}://${suggested_browser_host}:${d_port}/${d_webname}"
    d_meta=$d_name
    if [[ $d_global == 1 ]]; then d_meta="$d_meta, global"; else d_meta="$d_meta, lokal"; fi
    [[ $d_js == 1 ]] && d_meta="$d_meta, Studio-JS"
    detected_web_names+=("$d_name")
    detected_web_urls+=("$d_url")
    detected_web_labels+=("$d_meta")
  done < <(detect_local_fhemweb_entries "$local_fhem")
fi

default_web_url=$(setting FHEM_WEB_BASE_URL || true)
selected_fhemweb=
web_url=
if [[ -n $default_web_url ]]; then
  while true; do
    ask 'Vom Browser erreichbare FHEMWEB-URL (oder "auto" für dynamische Erkennung)' "$default_web_url"
    if normalize_fhemweb_url "$REPLY"; then
      web_url=$REPLY
      break
    fi
  done
elif ((${#detected_web_urls[@]} > 1)); then
  printf '\nErkannte lokale FHEMWEB-Instanzen:\n'
  for ((i = 0; i < ${#detected_web_urls[@]}; i++)); do
    printf '  %d) %s  (%s)\n' "$((i + 1))" "${detected_web_urls[i]}" "${detected_web_labels[i]}"
  done
  auto_choice=$((${#detected_web_urls[@]} + 1))
  custom_choice=$((${#detected_web_urls[@]} + 2))
  printf '  %d) Automatisch zur Laufzeit ermitteln (auto)\n' "$auto_choice"
  printf '  %d) Eigene FHEMWEB-URL eingeben\n' "$custom_choice"
  while true; do
    ask "FHEMWEB-Adresse wählen (1-${custom_choice} oder URL/auto direkt eingeben)" 1
    choice=$REPLY
    if [[ $choice =~ ^[0-9]+$ ]] && ((choice >= 1 && choice <= ${#detected_web_urls[@]})); then
      web_url=${detected_web_urls[choice - 1]}
      selected_fhemweb=${detected_web_names[choice - 1]}
      break
    elif [[ $choice == "$auto_choice" ]]; then
      web_url=auto
      selected_fhemweb=${detected_web_names[0]}
      break
    elif [[ $choice == "$custom_choice" ]]; then
      while true; do
        ask 'Vom Browser erreichbare FHEMWEB-URL (z. B. http://192.168.178.20:8083/fhem oder auto)' ''
        if normalize_fhemweb_url "$REPLY"; then
          web_url=$REPLY
          break 2
        fi
      done
    elif normalize_fhemweb_url "$choice"; then
      web_url=$REPLY
      break
    fi
  done
elif ((${#detected_web_urls[@]} == 1)); then
  printf 'Erkannte lokale FHEMWEB-Instanz: %s (%s)\n' "${detected_web_urls[0]}" "${detected_web_labels[0]}"
  while true; do
    ask 'Vom Browser erreichbare FHEMWEB-URL (oder "auto" für dynamische Erkennung)' "${detected_web_urls[0]}"
    if normalize_fhemweb_url "$REPLY"; then
      web_url=$REPLY
      if [[ $web_url == "${detected_web_urls[0]}" || $web_url == auto ]]; then
        selected_fhemweb=${detected_web_names[0]}
      fi
      break
    fi
  done
else
  while true; do
    ask 'Vom Browser erreichbare FHEMWEB-URL (z. B. http://192.168.178.20:8083/fhem oder auto)' auto
    if normalize_fhemweb_url "$REPLY"; then
      web_url=$REPLY
      break
    fi
  done
fi

connector_host=
if [[ -n $local_fhem ]]; then
  connector_host=127.0.0.1
elif [[ -n $local_lan_ip ]]; then
  connector_host=$local_lan_ip
fi
ask 'Hostname oder IPv4-Adresse von Studio aus Sicht von FHEM' "$connector_host"
connector_host=$REPLY
name_ok "$connector_host" || fail 'Hostname oder IPv4-Adresse fehlt oder ist ungültig.'
if [[ $bind == 127.0.0.1 || $bind == localhost || $bind == ::1 ]]; then
  [[ $connector_host == 127.0.0.1 || $connector_host == localhost ]] ||
    fail 'Für FHEM auf einem anderen Rechner muss die API auch dort erreichbar sein.'
fi
ask 'Name des Connectors in FHEM' FHEMStudio
connector=$REPLY
name_ok "$connector" || fail 'Ungültiger FHEM-Gerätename.'
default_fhemweb=${selected_fhemweb:-$(setting FHEM_WEB_DEVICE || true)}
if [[ -z $default_fhemweb && -n $local_fhem ]]; then
  if [[ $web_url != auto ]]; then
    default_fhemweb=$(detect_local_fhemweb "$local_fhem/fhem.cfg" "$(extract_url_port "$web_url")")
  else
    default_fhemweb=$(detect_local_fhemweb "$local_fhem/fhem.cfg" "")
  fi
fi
[[ -n $default_fhemweb ]] || default_fhemweb=WEB
ask 'Name des bestehenden FHEMWEB-Devices' "$default_fhemweb"
fhemweb=$REPLY
name_ok "$fhemweb" || fail 'Ungültiger FHEMWEB-Gerätename.'

token=$(setting FHEM_WS_TOKEN)
token_default=n
[[ -z $token ]] || token_default=j
if yes_no 'Token für den FHEM-Connector verwenden' "$token_default"; then
  token_prompt='Token (leer = neues Token erzeugen, Eingabe unsichtbar)'
  [[ -z $token ]] || token_prompt='Token (leer = bestehendes Token behalten, Eingabe unsichtbar)'
  while true; do
    read -r -s -p "$token_prompt: " new_token || fail 'Eingabe abgebrochen.'
    printf '\n'
    new_token=${new_token%$'\r'}
    trimmed_token=$(printf '%s' "$new_token" | sed -E 's/^[[:space:]]+|[[:space:]]+$//g')
    case "$trimmed_token" in
      -|'"-"'|"'-'") token=; break ;;
      '')
        if [[ -z $token ]]; then
          token=$(od -An -v -tx1 -N24 /dev/urandom | tr -d '[:space:]')
        fi
        break
        ;;
      *)
        if [[ ${#new_token} -ge 32 && $new_token =~ ^[A-Za-z0-9._~+/=-]+$ ]]; then
          token=$new_token
          break
        fi
        printf 'Token muss mindestens 32 Zeichen haben (erlaubt: A-Z, a-z, 0-9 und ._~+/=-). Für "ohne Token" einfach "-" eingeben.\n' >&2
        ;;
    esac
  done
else
  token=
fi
start=0
if yes_no 'Paketdienst nach der Einrichtung starten und aktivieren' j; then start=1; fi
service_active=0
if systemctl is-active --quiet fhem-studio.service; then service_active=1; fi
if ((start)); then
  [[ -d /run/systemd/system || $dry_run == 1 ]] || fail 'Für den Dienststart wird ein laufendes systemd benötigt.'
  if (( !service_active )) && command -v ss >/dev/null && [[ -n $(ss -H -ltn "sport = :$port") ]]; then
    ((dry_run)) || fail "Port $port ist belegt. Bitte einen freien Port wählen."
    printf 'Vorschau: Port %s ist bereits belegt.\n' "$port"
  fi
fi
printf '\nPaket %s · Benutzer fhem-studio · Studio %s:%s\n' "$version" "$bind" "$port"
if [[ $web_url == auto ]]; then
  printf 'FHEMWEB automatisch (auto, Device %s) · Connector %s auf %s\n' "$fhemweb" "$connector" "$connector_host"
else
  printf 'FHEMWEB %s · Connector %s auf %s\n' "$web_url" "$connector" "$connector_host"
fi
printf 'Connector-Token: %s\n' "$([[ -n $token ]] && echo 'gesetzt' || echo 'ohne Token')"
if [[ -n $local_fhem ]]; then
  printf 'FHEM-Dateien nach %s kopieren\n' "$local_fhem"
else
  printf 'FHEM-Dateien: separater FHEM-Rechner (Übertragung per SSH oder manuell nach der Paketinstallation)\n'
fi
if ((service_active)); then printf 'Der vorhandene Paketdienst wird für das Update angehalten.\n'; fi
if ((dry_run)); then printf 'Vorschau beendet. Es wurde nichts installiert.\n'; exit; fi
yes_no 'Diese Einstellungen anwenden und installieren' j || exit 0

check_apt_install fail
if ((service_active)); then systemctl stop fhem-studio.service; fi
apt-get -y --no-remove -o Dpkg::Options::=--force-confold install "$package"
temp_config=$(mktemp /etc/fhem-studio/.installer-env.XXXXXX)
trap 'rm -f -- "$temp_config"' EXIT
sed -E '/^(ADAPTER|API_HOST|API_PORT|FHEM_WS_TOKEN|FHEM_WEB_BASE_URL|FHEM_WEB_DEVICE)=/d' "$config" > "$temp_config"
printf '\nADAPTER=fhem\nAPI_HOST=%s\nAPI_PORT=%s\nFHEM_WS_TOKEN=%s\nFHEM_WEB_BASE_URL=%s\n' "$bind" "$port" "$token" "$web_url" >> "$temp_config"
if [[ $web_url == auto ]]; then
  printf 'FHEM_WEB_DEVICE=%s\n' "$fhemweb" >> "$temp_config"
fi
mv -- "$temp_config" "$config"

if [[ -n $local_fhem ]]; then
  copy_fhem_file /usr/share/fhem-studio/98_FHEMStudio.pm "$local_fhem/FHEM/98_FHEMStudio.pm"
  copy_fhem_file /usr/share/fhem-studio/fhem/fhemstudio-device.js "$local_fhem/www/pgm2/fhemstudio-device.js"
fi

if ((start)); then
  systemctl enable --now fhem-studio.service
  systemctl is-active --quiet fhem-studio.service
fi

fi

# FHEM-Befehle für die gerade eingerichtete Studio-Instanz (Hauptdienst oder weitere Instanz).
build_fhem_commands() {
  printf -v fhem_js_cmd '{ my $js = AttrVal("%s","JavaScripts","");; $js =~ /(?:^|\\s)pgm2\\/fhemstudio-device\\.js(?:\\s|$)/ ? undef : CommandAttr(undef, join(" ", "%s", "JavaScripts", grep { length } ($js, "pgm2/fhemstudio-device.js"))) }' "$fhemweb" "$fhemweb"
  fhem_commands=(
    'reload 98_FHEMStudio'
    "defmod $connector FHEMStudio ws:$connector_host:$port/fhem-studio${token:+ $token}"
    "attr $connector room FHEMStudio->Kern"
    "$fhem_js_cmd"
  )
  fhem_labels=(
    'reload 98_FHEMStudio'
    "defmod $connector FHEMStudio ws:$connector_host:$port/fhem-studio"
    "attr $connector room FHEMStudio->Kern"
    "JavaScripts-Attribut für $fhemweb"
  )
  fhem_commands+=('save')
  fhem_labels+=('save')
}
((add_instance_only || update_only)) || build_fhem_commands

print_fhem_preview() {
  local cmd
  if [[ -n $token ]]; then
    printf '\n--- Vorbereitete FHEM-Befehle (Vorschau, Token ausgeblendet) ---\n'
    for cmd in "${fhem_commands[@]}"; do
      printf '%s\n' "${cmd//$token/<TOKEN>}"
    done
    printf -- '----------------------------------------------------------------\n'
  else
    printf '\n--- Vorbereitete FHEM-Befehle (zum Kopieren in die FHEM-Konsole) ---\n'
    printf '%s\n' "${fhem_commands[@]}"
    printf -- '--------------------------------------------------------------------\n'
  fi
}

print_fhem_commands_for_copy() {
  local force_block=${1:-0}
  if [[ -n $token ]]; then
    printf '\n--- FHEM-Befehle (zum Kopieren in die FHEM-Konsole, inkl. Token) ---\n'
    printf '%s\n' "${fhem_commands[@]}"
    printf -- '--------------------------------------------------------------------\n'
  elif ((force_block)); then
    printf '\n--- FHEM-Befehle (zum Kopieren in die FHEM-Konsole) ---\n'
    printf '%s\n' "${fhem_commands[@]}"
    printf -- '-------------------------------------------------------\n'
  fi
  if [[ -z $local_fhem && $remote_fhem_copied == 0 ]]; then
    if ((remote_copy_hint_printed)); then
      printf 'Bei separatem FHEM zuerst 98_FHEMStudio.pm und fhemstudio-device.js wie oben angegeben auf den FHEM-Rechner übertragen.\n'
    else
      print_remote_fhem_copy_instructions
    fi
  fi
  printf 'Die angezeigten Zeilen in der FHEM-Konsole ausführen. Die letzte Zeile speichert die FHEM-Konfiguration.\n'
}

remote_fhem_copied=0
remote_copy_hint_printed=0
remote_fhem_host_hint() {
  local host=
  if [[ $web_url != auto ]]; then
    host=$(extract_url_host "$web_url")
  fi
  if [[ -n $host ]] && name_ok "$host"; then
    printf '%s' "$host"
  fi
}

print_remote_fhem_copy_instructions() {
  local hint_host target_host
  remote_copy_hint_printed=1
  hint_host=$(remote_fhem_host_hint || true)
  target_host=${hint_host:-<FHEM-HOST>}
  printf '\n--- FHEM-Dateien auf den separaten FHEM-Rechner übertragen ---\n'
  printf 'Vor dem Ausführen der FHEM-Befehle beide Dateien auf den FHEM-Rechner kopieren:\n'
  printf '  /usr/share/fhem-studio/98_FHEMStudio.pm          -> /opt/fhem/FHEM/98_FHEMStudio.pm\n'
  printf '  /usr/share/fhem-studio/fhem/fhemstudio-device.js -> /opt/fhem/www/pgm2/fhemstudio-device.js\n'
  printf 'Beispiel (per SCP):\n'
  printf '  scp /usr/share/fhem-studio/98_FHEMStudio.pm fhem@%s:/opt/fhem/FHEM/98_FHEMStudio.pm\n' "$target_host"
  printf '  scp /usr/share/fhem-studio/fhem/fhemstudio-device.js fhem@%s:/opt/fhem/www/pgm2/fhemstudio-device.js\n' "$target_host"
  printf 'Hinweis: Pfad (/opt/fhem) und Benutzer (z. B. fhem oder root) ggf. anpassen; Dateibesitzer auf dem FHEM-Rechner prüfen.\n'
  printf -- '--------------------------------------------------------------\n'
}

# Ziel der letzten erfolgreichen Übertragung (ohne Passwort), nur für den Hauptdienst.
# Zeilen: SSH-Ziel, Port, FHEM-Verzeichnis, Host der FHEMWEB-Adresse.
transfer_memory=/etc/fhem-studio/fhem-transfer
saved_ssh_target=
saved_ssh_port=
saved_remote_dir=
ssh_target_ok() { [[ $1 =~ ^([A-Za-z0-9._-]+@)?[A-Za-z0-9.:_-]+$ && $1 != -* ]]; }
remote_dir_ok() {
  [[ $1 =~ ^/[A-Za-z0-9._/@+-]+(/[A-Za-z0-9._/@+-]+)*$ ]] && [[ $1 != *'/../'* && $1 != *'/..' ]]
}
load_transfer_target() {
  local lines=()
  saved_ssh_target= saved_ssh_port= saved_remote_dir=
  [[ -n $transfer_memory && -r $transfer_memory ]] || return 1
  mapfile -t lines < "$transfer_memory"
  # Zeigt Studio inzwischen auf einen anderen FHEM-Rechner, gelten die alten Angaben nicht mehr.
  [[ ${lines[3]:-} == "$(remote_fhem_host_hint || true)" ]] || return 1
  ssh_target_ok "${lines[0]:-}" && port_ok "${lines[1]:-}" && remote_dir_ok "${lines[2]:-}" || return 1
  saved_ssh_target=${lines[0]} saved_ssh_port=${lines[1]} saved_remote_dir=${lines[2]}
}
save_transfer_target() {
  local temp
  [[ -n $transfer_memory ]] || return 0
  if ! { temp=$(mktemp "$transfer_memory.XXXXXX") &&
    printf '%s\n' "$1" "$2" "$3" "$(remote_fhem_host_hint || true)" > "$temp" &&
    mv -f -- "$temp" "$transfer_memory"; }; then
    printf 'Hinweis: Die SSH-Angaben konnten nicht für das nächste Update gespeichert werden.\n' >&2
  fi
}

# Mit "saved": gespeicherte Angaben ohne weitere Fragen verwenden.
copy_remote_fhem_files() {
  local use_saved=${1:-}
  local hint_host default_target ssh_target ssh_port remote_dir pm_b64 js_b64
  if ! command -v ssh >/dev/null 2>&1; then
    printf 'Hinweis: "ssh" ist auf diesem Rechner nicht installiert. Bitte die Dateien manuell übertragen.\n' >&2
    return 1
  fi
  if ! command -v base64 >/dev/null 2>&1; then
    printf 'Hinweis: "base64" ist auf diesem Rechner nicht verfügbar. Bitte die Dateien manuell übertragen.\n' >&2
    return 1
  fi
  hint_host=$(remote_fhem_host_hint || true)
  default_target=${hint_host:+fhem@$hint_host}
  load_transfer_target || true
  if [[ $use_saved == saved && -n $saved_ssh_target ]]; then
    ssh_target=$saved_ssh_target ssh_port=$saved_ssh_port remote_dir=$saved_remote_dir
  else
  while true; do
    ask 'SSH-Ziel des FHEM-Rechners (z. B. fhem@192.168.178.20 oder root@192.168.178.20)' "${saved_ssh_target:-$default_target}"
    ssh_target=$REPLY
    if ssh_target_ok "$ssh_target"; then
      break
    fi
    printf 'Ungültiges SSH-Ziel (erwartet Benutzer@Host oder Host).\n' >&2
  done
  while true; do
    ask 'SSH-Port des FHEM-Rechners' "${saved_ssh_port:-22}"
    ssh_port=$REPLY
    if port_ok "$ssh_port"; then
      break
    fi
    printf 'Ungültiger SSH-Port (1-65535 erwartet).\n' >&2
  done
  while true; do
    ask 'FHEM-Verzeichnis auf dem entfernten Rechner' "${saved_remote_dir:-/opt/fhem}"
    remote_dir=${REPLY%/}
    [[ -n $remote_dir ]] || remote_dir=/opt/fhem
    if remote_dir_ok "$remote_dir"; then
      break
    fi
    printf 'Ungültiges absolutes FHEM-Verzeichnis (z. B. /opt/fhem).\n' >&2
  done
  fi

  pm_b64=$(base64 -w 0 /usr/share/fhem-studio/98_FHEMStudio.pm 2>/dev/null || base64 /usr/share/fhem-studio/98_FHEMStudio.pm | tr -d '\n')
  js_b64=$(base64 -w 0 /usr/share/fhem-studio/fhem/fhemstudio-device.js 2>/dev/null || base64 /usr/share/fhem-studio/fhem/fhemstudio-device.js | tr -d '\n')

  local remote_sh
  remote_sh='
    IFS= read -r remote_dir
    IFS= read -r pm_b64
    IFS= read -r js_b64
    [ -d "$remote_dir/FHEM" ] && [ -d "$remote_dir/www/pgm2" ] || {
      printf "FHEM-Verzeichnis %s mit FHEM/ und www/pgm2/ auf dem Zielrechner nicht gefunden.\n" "$remote_dir" >&2
      exit 1
    }
    [ -w "$remote_dir/FHEM" ] && [ -w "$remote_dir/www/pgm2" ] || {
      printf "Keine Schreibrechte in %s/FHEM oder %s/www/pgm2 (ggf. Benutzer fhem oder root verwenden).\n" "$remote_dir" "$remote_dir" >&2
      exit 1
    }
    install_b64() {
      dest=$1
      data=$2
      parent=$(dirname -- "$dest")
      if [ -e "$dest" ] || [ -L "$dest" ]; then
        backup=$(mktemp "${dest}.backup.XXXXXX")
        cp -a "$dest" "$backup"
      fi
      tmp=$(mktemp "$parent/.fhem-studio.XXXXXX")
      if ! printf "%s" "$data" | base64 -d > "$tmp"; then
        rm -f -- "$tmp"
        exit 1
      fi
      chmod 0644 "$tmp"
      if [ "$(id -u)" -eq 0 ] && command -v stat >/dev/null 2>&1; then
        uid=$(stat -c %u "$parent" 2>/dev/null || true)
        gid=$(stat -c %g "$parent" 2>/dev/null || true)
        if [ -n "$uid" ] && [ -n "$gid" ]; then
          chown "$uid:$gid" "$tmp"
        fi
      fi
      mv -f -- "$tmp" "$dest"
    }
    install_b64 "$remote_dir/FHEM/98_FHEMStudio.pm" "$pm_b64"
    install_b64 "$remote_dir/www/pgm2/fhemstudio-device.js" "$js_b64"
  '

  printf '\nÜbertrage 98_FHEMStudio.pm und fhemstudio-device.js per SSH nach %s:%s ...\n' "$ssh_target" "$remote_dir"
  if {
    printf '%s\n' "$remote_dir"
    printf '%s\n' "$pm_b64"
    printf '%s\n' "$js_b64"
  } | ssh -p "$ssh_port" -- "$ssh_target" "sh -eu -c '$remote_sh'"; then
    remote_fhem_copied=1
    save_transfer_target "$ssh_target" "$ssh_port" "$remote_dir"
    printf '  [OK] 98_FHEMStudio.pm -> %s:%s/FHEM/98_FHEMStudio.pm\n' "$ssh_target" "$remote_dir"
    printf '  [OK] fhemstudio-device.js -> %s:%s/www/pgm2/fhemstudio-device.js\n' "$ssh_target" "$remote_dir"
    return 0
  fi
  printf '\nWarnung: Übertragung per SSH fehlgeschlagen.\n' >&2
  return 1
}

fhem_telnet_host=
fhem_telnet_port=
ask_fhem_telnet_target() {
  local default_telnet_host default_telnet_port
  if [[ -n $local_fhem ]]; then
    default_telnet_host=127.0.0.1
    default_telnet_port=$(detect_local_telnet_port "$local_fhem/fhem.cfg")
  else
    if (( !remote_fhem_copied )); then
      printf 'Hinweis: Bei separatem FHEM müssen 98_FHEMStudio.pm und fhemstudio-device.js vorab auf dem FHEM-Rechner liegen.\n'
    fi
    default_telnet_host=$(remote_fhem_host_hint || true)
    [[ -n $default_telnet_host ]] || default_telnet_host=127.0.0.1
    default_telnet_port=7072
  fi
  while true; do
    ask 'FHEM-Telnet-Adresse (Host:Port)' "${default_telnet_host}:${default_telnet_port}"
    if parse_telnet_target "$REPLY" "$default_telnet_host"; then
      return 0
    fi
    printf 'Ungültige FHEM-Telnet-Adresse (erwartet Host:Port, z. B. 127.0.0.1:7072).\n' >&2
  done
}

run_fhem_telnet_batch() {
  local password=$1 node_bin i
  node_bin=$(command -v node || true)
  [[ -n $node_bin ]] || node_bin=/usr/bin/node
  [[ -x $node_bin ]] || {
    printf 'Node.js (%s) für die automatische FHEM-Ausführung nicht gefunden.\n' "$node_bin" >&2
    return 1
  }

  {
    printf '%s\n' "$fhem_telnet_host"
    printf '%s\n' "$fhem_telnet_port"
    printf '%s\n' "$password"
    printf '%s\n' "$token"
    for ((i = 0; i < ${#fhem_commands[@]}; i++)); do
      printf '%s\t%s\n' "${fhem_labels[i]}" "${fhem_commands[i]}"
    done
  } | "$node_bin" -e '
const fs = require("node:fs");
const net = require("node:net");

const rawInput = fs.readFileSync(0, "utf8").split("\n");
const host = rawInput[0] || "";
const port = Number(rawInput[1] || "0");
const password = rawInput[2] || "";
const token = rawInput[3] || "";
const items = rawInput
  .slice(4)
  .filter((line) => line.length > 0)
  .map((line) => {
    const idx = line.indexOf("\t");
    return {
      label: idx >= 0 ? line.slice(0, idx) : line,
      cmd: idx >= 0 ? line.slice(idx + 1) : line
    };
  });

function maskSecret(text) {
  let out = String(text || "");
  if (token) out = out.split(token).join("<TOKEN>");
  if (password) out = out.split(password).join("<PASSWORT>");
  return out;
}

function stripIac(buf) {
  const out = [];
  for (let i = 0; i < buf.length; i++) {
    if (buf[i] === 0xff && i + 1 < buf.length) {
      const cmd = buf[i + 1];
      if (cmd === 0xff) {
        out.push(0xff);
        i += 1;
      } else if (cmd >= 0xfb && cmd <= 0xfe && i + 2 < buf.length) {
        i += 2;
      } else {
        i += 1;
      }
      continue;
    }
    out.push(buf[i]);
  }
  return Buffer.from(out);
}

function runSession(command) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port });
    const chunks = [];
    let phase = "banner";
    let bannerTimer = null;
    let settled = false;
    let sawPasswordPrompt = false;

    const finish = (err, text) => {
      if (settled) return;
      settled = true;
      if (bannerTimer) clearTimeout(bannerTimer);
      socket.destroy();
      if (err) reject(err);
      else resolve(text);
    };

    socket.setTimeout(15000);
    socket.on("timeout", () => {
      const err = new Error(`Zeitüberschreitung bei Verbindung zu FHEM-Telnet ${host}:${port}.`);
      err.code = "ETIMEDOUT";
      finish(err);
    });
    socket.on("error", (err) => {
      if (sawPasswordPrompt && phase === "response" && (err.code === "ECONNRESET" || err.code === "EPIPE")) {
        finish(null, "");
        return;
      }
      const wrapped = new Error(`Verbindung zu FHEM-Telnet ${host}:${port} fehlgeschlagen (${err.code || err.message}).`);
      wrapped.code = err.code || "ECONN";
      finish(wrapped);
    });

    const sendCommand = () => {
      phase = "response";
      chunks.length = 0;
      const payload = sawPasswordPrompt
        ? `${password}\n${command}\nquit\n`
        : `${command}\nquit\n`;
      socket.write(payload);
    };

    socket.on("connect", () => {
      bannerTimer = setTimeout(() => {
        if (phase === "banner") {
          sendCommand();
        }
      }, 200);
    });

    socket.on("data", (data) => {
      const cleaned = stripIac(data);
      if (cleaned.length === 0) return;
      chunks.push(cleaned);
      if (phase === "banner") {
        const text = Buffer.concat(chunks).toString("utf8");
        if (text.includes("Password:")) {
          sawPasswordPrompt = true;
          if (bannerTimer) clearTimeout(bannerTimer);
          if (!password) {
            const err = new Error("FHEM-Telnet verlangt ein Passwort.");
            err.exitCode = 20;
            finish(err);
            return;
          }
          sendCommand();
        }
      }
    });

    const formatOutput = () => {
      let text = Buffer.concat(chunks).toString("utf8");
      if (sawPasswordPrompt) {
        text = text.replace(/^\r?\n/, "");
      }
      text = text.replace(/\r\n/g, "\n").trim();
      text = text.replace(/(?:^|\n)Bye\.\.\.$/, "").trim();
      return text;
    };

    socket.on("end", () => {
      finish(null, formatOutput());
    });

    socket.on("close", () => {
      if (!settled) {
        finish(null, formatOutput());
      }
    });
  });
}

(async () => {
  try {
    const probe = await runSession("list global TYPE");
    if (!/\bglobal\b/i.test(probe)) {
      if (password) {
        console.error("FHEM-Telnet-Authentifizierung fehlgeschlagen (ungültiges Passwort oder Zugriff verweigert).");
        process.exit(21);
      }
      console.error(`Unerwartete Antwort von ${host}:${port} (kein erreichbares FHEM-Telnet).`);
      process.exit(1);
    }

    for (const item of items) {
      const out = await runSession(item.cmd);
      const safeOut = maskSecret(out);
      if (item.cmd === "save") {
        if (safeOut && !/^(Wrote configuration|Saved configuration|configDB saved\.)/i.test(safeOut)) {
          console.error(`FHEM-Befehl "${item.label}" meldete: ${safeOut}`);
          process.exit(1);
        }
        if (safeOut) {
          console.log(`  [OK] ${item.label}: ${safeOut}`);
        } else {
          console.log(`  [OK] ${item.label}`);
        }
      } else {
        if (safeOut) {
          console.error(`FHEM-Befehl "${item.label}" fehlgeschlagen: ${safeOut}`);
          process.exit(1);
        }
        console.log(`  [OK] ${item.label}`);
      }
    }
  } catch (err) {
    if (err && err.exitCode === 20) {
      process.exit(20);
    }
    console.error(maskSecret(err && err.message ? err.message : String(err)));
    process.exit(1);
  }
})();
'
}

execute_fhem_commands() {
  local password= status=0
  printf '\nFühre FHEM-Befehle über Telnet %s:%s aus...\n' "$fhem_telnet_host" "$fhem_telnet_port"
  if run_fhem_telnet_batch ''; then
    return 0
  else
    status=$?
  fi
  if ((status == 20)); then
    printf 'FHEM-Telnet %s:%s verlangt ein Passwort.\n' "$fhem_telnet_host" "$fhem_telnet_port"
    if ! read -r -s -p 'FHEM-Telnet-Passwort (Eingabe unsichtbar, leer zum Abbrechen): ' password; then
      printf '\n'
      return 1
    fi
    printf '\n'
    password=${password%$'\r'}
    if [[ -z $password ]]; then
      printf 'Automatische FHEM-Ausführung abgebrochen.\n' >&2
      return 1
    fi
    if run_fhem_telnet_batch "$password"; then
      return 0
    fi
  fi
  return 1
}

# Modul übertragen und FHEM-Befehle ausführen oder zum Kopieren zeigen.
setup_fhem_side() {
  remote_fhem_copied=0
  remote_copy_hint_printed=0
  if [[ -z $local_fhem ]]; then
    if yes_no '98_FHEMStudio.pm und fhemstudio-device.js jetzt per SSH auf den separaten FHEM-Rechner kopieren' n; then
      if ! copy_remote_fhem_files; then
        print_remote_fhem_copy_instructions
      fi
    else
      print_remote_fhem_copy_instructions
    fi
  fi
  print_fhem_preview
  if yes_no 'Diese FHEM-Befehle jetzt automatisch in FHEM ausführen (über FHEM-Telnet, inkl. save)' n; then
    ask_fhem_telnet_target
    if execute_fhem_commands; then
      printf '\nAlle FHEM-Befehle wurden erfolgreich ausgeführt.\n'
    else
      printf '\nWarnung: Die automatische Ausführung der FHEM-Befehle ist fehlgeschlagen.\n' >&2
      printf 'Bitte die folgenden Befehle manuell in der FHEM-Konsole ausführen.\n' >&2
      print_fhem_commands_for_copy 1
    fi
  else
    print_fhem_commands_for_copy 0
  fi
}

# Wie yes_no, aber Ende der Eingabe gilt als Vorgabe (z. B. bei vorbereiteten Antworten).
yes_no_optional() {
  local answer
  while true; do
    if ! read -r -p "$1 (j/n) [$2]: " answer; then
      printf '\n'
      [[ $2 == j ]]
      return
    fi
    case ${answer:-$2} in
      j|J|ja|Ja) return 0 ;;
      n|N|nein|Nein) return 1 ;;
      *) printf 'Bitte j oder n eingeben.\n' ;;
    esac
  done
}

# --- Update: Einstellungen bleiben, nur Paket, Dienste und FHEM-Dateien werden erneuert ---
if ((update_only)); then
  update_fhem_dir=${FHEMSTUDIO_FHEM_DIR:-$(detect_local_fhem_dir || true)}
  update_local_module=0
  [[ -n $update_fhem_dir && -f $update_fhem_dir/FHEM/98_FHEMStudio.pm ]] && update_local_module=1
  update_main_active=0
  systemctl is-active --quiet fhem-studio.service 2>/dev/null && update_main_active=1
  mapfile -t update_instances < <(systemctl list-units --plain --no-legend --state=active 'fhem-studio@*.service' 2>/dev/null | awk '{print $1}')
  printf '\nFHEM Studio aktualisieren: %s → %s\n' "$installed_version" "$version"
  [[ $installed_version != "$version" ]] || printf 'Die Version ist bereits installiert, das Paket wird erneut eingespielt.\n'
  printf 'Einstellungen bleiben unverändert (%s, Instanzen in /etc/fhem-studio/instances).\n' "$config"
  if ((update_main_active)); then printf 'Hauptdienst fhem-studio: wird angehalten und mit der neuen Version gestartet.\n'
  else printf 'Hauptdienst fhem-studio: läuft nicht und bleibt aus.\n'; fi
  if ((${#update_instances[@]})); then printf 'Weitere Instanzen, werden neu gestartet: %s\n' "${update_instances[*]}"; fi
  if ((update_local_module)); then
    printf 'FHEM-Dateien: in %s aktualisieren, FHEM lädt das Modul neu (reload 98_FHEMStudio).\n' "$update_fhem_dir"
  else
    printf 'FHEM-Dateien: kein FHEM mit FHEM Studio auf diesem Rechner, Übertragung auf den FHEM-Rechner danach per SSH oder von Hand.\n'
  fi
  if ((dry_run)); then printf 'Vorschau beendet. Es wurde nichts installiert.\n'; exit; fi
  yes_no 'Update jetzt installieren' j || exit 0

  check_apt_install fail
  if ((update_main_active)); then systemctl stop fhem-studio.service; fi
  # Das Paket aktualisiert ein lokales FHEM selbst (fhem-studio-update-fhem); das gewählte Verzeichnis gilt auch dort.
  FHEMSTUDIO_FHEM_DIR=$update_fhem_dir apt-get -y --no-remove -o Dpkg::Options::=--force-confold install "$package"
  update_problem=0
  if ((update_main_active)); then
    if systemctl start fhem-studio.service && systemctl is-active --quiet fhem-studio.service; then
      printf 'Hauptdienst fhem-studio läuft mit Version %s.\n' "$version"
    else
      printf 'Warnung: Hauptdienst fhem-studio ist nicht gestartet (journalctl -u fhem-studio).\n' >&2
      update_problem=1
    fi
  fi
  for unit in "${update_instances[@]}"; do
    if systemctl restart "$unit" && systemctl is-active --quiet "$unit"; then
      printf 'neu gestartet: %s\n' "$unit"
    else
      printf 'Warnung: %s ist nicht gestartet (journalctl -u %s).\n' "$unit" "$unit" >&2
      update_problem=1
    fi
  done
  if ((!update_local_module)); then
    web_url=$(setting FHEM_WEB_BASE_URL || true)
    remote_fhem_copied=0
    if load_transfer_target &&
      yes_no_optional "FHEM-Dateien wie beim letzten Mal per SSH nach $saved_ssh_target:$saved_remote_dir (Port $saved_ssh_port) kopieren" j; then
      copy_remote_fhem_files saved || print_remote_fhem_copy_instructions
    elif yes_no_optional '98_FHEMStudio.pm und fhemstudio-device.js jetzt per SSH auf den separaten FHEM-Rechner kopieren' n; then
      copy_remote_fhem_files || print_remote_fhem_copy_instructions
    else
      print_remote_fhem_copy_instructions
    fi
    printf 'Danach in FHEM ausführen: reload 98_FHEMStudio\n'
  fi
  if ((${#update_instances[@]})); then
    printf 'Hinweis: Weitere FHEM-Installationen brauchen die neuen FHEM-Dateien ebenfalls, falls sie nicht dieses FHEM sind.\n'
  fi
  printf '\nFHEM Studio %s ist installiert. In FHEM zeigt "list TYPE=FHEMStudio VERSION" die Modulversion.\n' "$version"
  exit "$update_problem"
fi

if ((!add_instance_only)); then
  printf '\nFHEM Studio eingerichtet.\n'
  setup_fhem_side
fi

# --- Weitere FHEM-Installationen: je eine Studio-Instanz fhem-studio@<name> ---
instances_dir=/etc/fhem-studio/instances


instance_port_taken() {
  local candidate=$1 file used
  if [[ -r $config ]]; then
    used=$(sed -n 's/^API_PORT=//p' "$config" | tail -n 1)
    [[ ${used:-3001} == "$candidate" ]] && return 0
  fi
  for file in "$instances_dir"/*.env; do
    [[ -f $file ]] || continue
    used=$(sed -n 's/^API_PORT=//p' "$file" | tail -n 1)
    [[ $used == "$candidate" ]] && return 0
  done
  command -v ss >/dev/null 2>&1 && [[ -n $(ss -H -ltn "sport = :$candidate" 2>/dev/null) ]]
}

setup_instance() {
  local name inst_port default_name default_port number=2 env_file temp_env start_instance=1 lan_ip detected_dir
  while [[ -e $instances_dir/fhem$number.env ]]; do number=$((number + 1)); done
  default_name=fhem$number
  printf '\nWeitere FHEM-Installation einrichten (eigene Studio-Instanz)\n'
  while true; do
    ask 'Name der Instanz (a-z, 0-9, - und _; nur Ziffern = Port)' "$default_name"
    name=$REPLY
    if [[ ! $name =~ ^[a-z0-9][a-z0-9_-]{0,31}$ ]]; then
      printf 'Ungültiger Name (1-32 Zeichen: a-z, 0-9, - und _, am Anfang Buchstabe oder Ziffer).\n' >&2
    elif [[ -e $instances_dir/$name.env ]]; then
      printf 'Die Instanz "%s" gibt es schon.\n' "$name" >&2
    else
      break
    fi
  done
  if [[ $name =~ ^[0-9]+$ ]]; then
    default_port=$name
  else
    default_port=3002
    while instance_port_taken "$default_port"; do default_port=$((default_port + 1)); done
  fi
  while true; do
    ask 'HTTP-Port dieser Instanz' "$default_port"
    inst_port=$REPLY
    if ! port_ok "$inst_port" || ((10#$inst_port < 1024)); then
      printf 'Port muss zwischen 1024 und 65535 liegen.\n' >&2
    elif instance_port_taken "$inst_port"; then
      printf 'Port %s ist schon vergeben (Hauptdienst, andere Instanz oder laufendes Programm).\n' "$inst_port" >&2
    else
      break
    fi
  done

  local_fhem=
  if yes_no 'Läuft diese FHEM-Installation auf diesem Rechner' n; then
    detected_dir=$(detect_local_fhem_dir || true)
    while true; do
      ask 'Verzeichnis dieser FHEM-Installation' "${detected_dir:-/opt/fhem}"
      if [[ $REPLY == /* && -d $REPLY/FHEM && -d $REPLY/www/pgm2 ]]; then
        local_fhem=$REPLY
        break
      fi
      printf 'FHEM-Verzeichnis mit FHEM/ und www/pgm2/ erwartet.\n' >&2
    done
  fi
  while true; do
    ask 'Vom Browser erreichbare FHEMWEB-URL dieser FHEM-Installation (z. B. http://192.168.178.21:8083/fhem)' ''
    if normalize_fhemweb_url "$REPLY"; then
      web_url=$REPLY
      break
    fi
  done
  lan_ip=$(detect_local_ip || true)
  if [[ -n $local_fhem ]]; then connector_host=127.0.0.1; else connector_host=$lan_ip; fi
  while true; do
    ask 'Hostname oder IPv4-Adresse von Studio aus Sicht dieser FHEM-Installation' "$connector_host"
    if name_ok "$REPLY"; then connector_host=$REPLY; break; fi
    printf 'Hostname oder IPv4-Adresse fehlt oder ist ungültig.\n' >&2
  done
  while true; do
    ask 'Name des Connectors in dieser FHEM-Installation' FHEMStudio
    if name_ok "$REPLY"; then connector=$REPLY; break; fi
    printf 'Ungültiger FHEM-Gerätename.\n' >&2
  done
  if [[ -n $local_fhem ]]; then
    fhemweb=$(detect_local_fhemweb "$local_fhem/fhem.cfg" "$( [[ $web_url == auto ]] || extract_url_port "$web_url")")
  else
    fhemweb=WEB
  fi
  while true; do
    ask 'Name des bestehenden FHEMWEB-Devices dieser FHEM-Installation' "$fhemweb"
    if name_ok "$REPLY"; then fhemweb=$REPLY; break; fi
    printf 'Ungültiger FHEMWEB-Gerätename.\n' >&2
  done
  yes_no "Dienst fhem-studio@$name nach der Einrichtung starten und aktivieren" j || start_instance=0

  printf '\nInstanz %s · Studio 0.0.0.0:%s · Daten /var/lib/fhem-studio-%s\n' "$name" "$inst_port" "$name"
  printf 'FHEMWEB %s · Connector %s auf %s · Token wird erzeugt\n' "$web_url" "$connector" "$connector_host"
  if [[ -n $local_fhem ]]; then
    printf 'FHEM-Dateien nach %s kopieren\n' "$local_fhem"
  else
    printf 'FHEM-Dateien: separater FHEM-Rechner (Übertragung per SSH oder manuell)\n'
  fi
  yes_no 'Diese Instanz so anlegen' j || return 0

  if ! fhem-studio-instance add "$name" "$inst_port" >/dev/null; then
    printf 'Warnung: Instanz "%s" konnte nicht angelegt werden.\n' "$name" >&2
    return 0
  fi
  env_file=$instances_dir/$name.env
  temp_env=$(mktemp "$instances_dir/.installer-env.XXXXXX")
  sed -E '/^(FHEM_WEB_BASE_URL|FHEM_WEB_DEVICE)=/d' "$env_file" > "$temp_env"
  printf 'FHEM_WEB_BASE_URL=%s\n' "$web_url" >> "$temp_env"
  [[ $web_url != auto ]] || printf 'FHEM_WEB_DEVICE=%s\n' "$fhemweb" >> "$temp_env"
  chmod 0600 "$temp_env"
  mv -- "$temp_env" "$env_file"
  token=$(sed -n 's/^FHEM_WS_TOKEN=//p' "$env_file" | tail -n 1)
  port=$inst_port
  printf 'Instanz "%s" angelegt: %s\n' "$name" "$env_file"

  if [[ -n $local_fhem ]]; then
    copy_fhem_file /usr/share/fhem-studio/98_FHEMStudio.pm "$local_fhem/FHEM/98_FHEMStudio.pm"
    copy_fhem_file /usr/share/fhem-studio/fhem/fhemstudio-device.js "$local_fhem/www/pgm2/fhemstudio-device.js"
  fi
  if ((start_instance)); then
    if systemctl enable --now "fhem-studio@$name.service" && systemctl is-active --quiet "fhem-studio@$name.service"; then
      printf 'Dienst fhem-studio@%s läuft.\n' "$name"
    else
      printf 'Warnung: Dienst fhem-studio@%s ist nicht gestartet (journalctl -u fhem-studio@%s).\n' "$name" "$name" >&2
    fi
  fi
  build_fhem_commands
  # Die gemerkten SSH-Angaben gehören zum FHEM des Hauptdienstes.
  transfer_memory=
  setup_fhem_side
  instances_added=$((instances_added + 1))
}

instances_added=0
if ((!add_instance_only)); then
  printf '\nWeitere FHEM-Installationen lassen sich auch ohne eigene Instanz anbinden: in Studio unter Zahnradmenü -> FHEM-Server.\n'
fi
if ((add_instance_only)) || yes_no_optional 'Weitere FHEM-Installation mit eigener Studio-Instanz einrichten' n; then
  if ! command -v fhem-studio-instance >/dev/null 2>&1; then
    printf 'Hinweis: Die installierte FHEM-Studio-Version kennt noch keine weiteren Instanzen. Bitte zuerst aktualisieren.\n' >&2
    ((!add_instance_only)) || exit 1
  else
    setup_instance
    while yes_no_optional 'Noch eine FHEM-Installation einrichten' n; do
      setup_instance
    done
  fi
fi
if ((instances_added)); then
  printf '\n'
  fhem-studio-instance list
  printf 'Nach Paket-Updates alle Dienste neu starten: sudo fhem-studio-instance restart\n'
fi
