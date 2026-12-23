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
usage() { printf 'Aufruf: %s [--dry-run]\n' "${0##*/}"; }

dry_run=0
while (($#)); do
  case "$1" in
    --dry-run) dry_run=1 ;;
    -h|--help) usage; exit 0 ;;
    *) usage; exit 2 ;;
  esac
  shift
done

((dry_run || EUID == 0)) || fail 'Bitte mit sudo oder als root ausführen.'

ask() {
  local label=$1 default=$2 answer
  read -r -p "$label${default:+ [$default]}: " answer || fail 'Eingabe abgebrochen.'
  REPLY=${answer:-$default}
}

yes_no() {
  while true; do
    ask "$1 (j/n)" "${2:-j}"
    case ${REPLY,,} in
      j|ja) return 0 ;;
      n|nein) return 1 ;;
      *) printf 'Bitte j oder n eingeben.\n' ;;
    esac
  done
}

port_ok() { [[ $1 =~ ^[0-9]{1,5}$ ]] && ((10#$1 >= 1 && 10#$1 <= 65535)); }
name_ok() { [[ $1 =~ ^[A-Za-z0-9_.-]+$ ]]; }

config=/etc/fhem-studio/fhem-studio.env
setting() {
  if [[ -r $config ]]; then
    sed -n "s/^$1=//p" "$config" | tail -n 1
  fi
}

extract_url_host() {
  local url=$1 rest host
  [[ $url == http://* || $url == https://* ]] || return 0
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

safe_data_dir() {
  local dir=${1%/}
  [[ -n $dir && $dir == /* ]] || return 1
  [[ $dir != *'/../'* && $dir != *'/..' ]] || return 1
  case "$dir" in
    /|/bin|/boot|/dev|/etc|/home|/lib|/lib64|/media|/mnt|/opt|/opt/fhem|/opt/fhem-studio|/proc|/root|/run|/sbin|/srv|/sys|/tmp|/usr|/var|/var/lib)
      return 1
      ;;
  esac
  [[ ! -d $dir/.git ]] || return 1
  return 0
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

detect_local_telnet_port() {
  local cfg=$1 port=
  if [[ -r $cfg ]]; then
    port=$(awk '
      /^[[:space:]]*(define|defmod)[[:space:]]+[^[:space:]]+[[:space:]]+telnet[[:space:]]+[0-9]+([[:space:]]|$)/ {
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

detect_local_connector() {
  local cfg=$1 found=
  if [[ -r $cfg ]]; then
    found=$(awk '
      /^[[:space:]]*(define|defmod)[[:space:]]+[^[:space:]]+[[:space:]]+FHEMStudio[[:space:]]+wss?:/ {
        print $2
        exit
      }
    ' "$cfg" 2>/dev/null || true)
  fi
  if name_ok "${found:-}"; then
    printf '%s' "$found"
  else
    printf 'FHEMStudio'
  fi
}

detect_local_protected_web() {
  local cfg=$1 found=
  if [[ -r $cfg ]]; then
    found=$(awk '
      /^[[:space:]]*(define|defmod)[[:space:]]+[^[:space:]]+[[:space:]]+FHEMStudio[[:space:]]+web[[:space:]]+/ {
        print $2
        exit
      }
    ' "$cfg" 2>/dev/null || true)
  fi
  if name_ok "${found:-}"; then
    printf '%s' "$found"
  fi
}

detect_local_fhemweb_with_js() {
  local cfg=$1 found=
  if [[ -r $cfg ]]; then
    found=$(awk '
      /^[[:space:]]*attr[[:space:]]+[^[:space:]]+[[:space:]]+JavaScripts[[:space:]]+/ {
        if ($0 ~ /(^|[[:space:]])pgm2\/fhem(studio|next)-device\.js([[:space:]]|$)/) {
          print $2
          exit
        }
      }
    ' "$cfg" 2>/dev/null || true)
  fi
  if name_ok "${found:-}"; then
    printf '%s' "$found"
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

pkg_status=$(dpkg-query -W -f='${Status}\n' fhem-studio 2>/dev/null || true)
pkg_installed=0
if [[ $pkg_status == *"installed"* || $pkg_status == *"config-files"* || $pkg_status == *"unpacked"* || $pkg_status == *"half-"* ]]; then
  pkg_installed=1
fi
pkg_version=$(dpkg-query -W -f='${Version}\n' fhem-studio 2>/dev/null || true)

configured_web_url=$(setting FHEM_WEB_BASE_URL || true)
configured_web_device=$(setting FHEM_WEB_DEVICE || true)
configured_data_dir=$(setting FHEMSTUDIO_DATA_DIR || true)
data_dir=${configured_data_dir:-/var/lib/fhem-studio}
data_dir=${data_dir%/}
[[ -n $data_dir ]] || data_dir=/var/lib/fhem-studio

detected_fhem_dir=$(detect_local_fhem_dir || true)
remote_host_hint=$(extract_url_host "${configured_web_url:-}" || true)
[[ -n $remote_host_hint ]] && name_ok "$remote_host_hint" || remote_host_hint=

printf '\nFHEM Studio deinstallieren%s\n\n' "${pkg_version:+ ($pkg_version)}"

remove_package=0
if ((pkg_installed)); then
  if yes_no 'Debian-Paket "fhem-studio" (inkl. Dienst fhem-studio.service) entfernen' j; then
    remove_package=1
  fi
else
  printf 'Hinweis: Das Debian-Paket "fhem-studio" ist aktuell nicht installiert.\n'
fi

remove_config=0
if [[ -e /etc/fhem-studio ]] || ((remove_package)); then
  if yes_no 'Konfiguration (/etc/fhem-studio) vollständig entfernen' j; then
    remove_config=1
  fi
fi

remove_data=0
if [[ -e $data_dir ]]; then
  if safe_data_dir "$data_dir"; then
    if yes_no "Gespeicherte Studio-Daten ($data_dir: Dashboards, Verläufe, Einstellungen) entfernen" j; then
      remove_data=1
    fi
  else
    printf 'Hinweis: Datenverzeichnis "%s" wird aus Sicherheitsgründen nicht automatisch gelöscht.\n' "$data_dir"
  fi
fi

# Earlier versions of 98_FHEMStudio.pm/fhemstudio-device.js, kept by the package update (fhem-studio-update-fhem).
backup_dir=/var/backups/fhem-studio
remove_backups=0
if [[ -d $backup_dir && ! -L $backup_dir ]]; then
  if yes_no "Sicherungen früherer FHEM-Moduldateien ($backup_dir) entfernen" j; then
    remove_backups=1
  fi
fi

has_user=0
has_group=0
getent passwd fhem-studio >/dev/null 2>&1 && has_user=1 || true
getent group fhem-studio >/dev/null 2>&1 && has_group=1 || true
remove_account=0
if ((has_user || has_group)); then
  if yes_no 'Systembenutzer und Gruppe "fhem-studio" entfernen' j; then
    remove_account=1
  fi
fi

remove_local_fhem_files=0
local_fhem=
remove_remote_fhem_files=0
remote_ssh_target=
remote_ssh_port=22
remote_fhem_dir=/opt/fhem

if [[ -n $detected_fhem_dir ]]; then
  if yes_no 'FHEM-Dateien (98_FHEMStudio.pm und fhemstudio-device.js) auf diesem Rechner entfernen' j; then
    ask 'Verzeichnis der lokalen FHEM-Installation' "$detected_fhem_dir"
    local_fhem=${REPLY%/}
    [[ $local_fhem == /* && -d $local_fhem/FHEM && -d $local_fhem/www/pgm2 ]] ||
      fail 'FHEM-Verzeichnis mit FHEM/ und www/pgm2/ erwartet.'
    remove_local_fhem_files=1
  fi
else
  if yes_no 'FHEM-Dateien (98_FHEMStudio.pm und fhemstudio-device.js) per SSH auf einem separaten FHEM-Rechner entfernen' j; then
    default_ssh=${remote_host_hint:+fhem@$remote_host_hint}
    while true; do
      ask 'SSH-Ziel des FHEM-Rechners (z. B. fhem@192.168.178.20 oder root@192.168.178.20)' "$default_ssh"
      remote_ssh_target=$REPLY
      if [[ $remote_ssh_target =~ ^([A-Za-z0-9._-]+@)?[A-Za-z0-9.:_-]+$ ]]; then
        break
      fi
      printf 'Ungültiges SSH-Ziel (erwartet Benutzer@Host oder Host).\n' >&2
    done
    while true; do
      ask 'SSH-Port des FHEM-Rechners' 22
      remote_ssh_port=$REPLY
      if port_ok "$remote_ssh_port"; then
        break
      fi
      printf 'Ungültiger SSH-Port (1-65535 erwartet).\n' >&2
    done
    while true; do
      ask 'FHEM-Verzeichnis auf dem entfernten Rechner' /opt/fhem
      remote_fhem_dir=${REPLY%/}
      [[ -n $remote_fhem_dir ]] || remote_fhem_dir=/opt/fhem
      if [[ $remote_fhem_dir =~ ^/[A-Za-z0-9._/@+-]+(/[A-Za-z0-9._/@+-]+)*$ ]] && [[ $remote_fhem_dir != *'/../'* && $remote_fhem_dir != *'/..' ]]; then
        break
      fi
      printf 'Ungültiges absolutes FHEM-Verzeichnis (z. B. /opt/fhem).\n' >&2
    done
    remove_remote_fhem_files=1
  fi
fi

clean_fhem_cfg=0
run_fhem_telnet=0
connector_name=FHEMStudio
protected_web_name=
fhemweb_name=WEB
fhem_telnet_host=
fhem_telnet_port=

if yes_no 'FHEM-Konfiguration bereinigen (Connector-Device, JavaScripts-Eintrag, save)' j; then
  clean_fhem_cfg=1
  cfg_probe=${local_fhem:-$detected_fhem_dir}
  default_connector=$(detect_local_connector "${cfg_probe:+$cfg_probe/fhem.cfg}")
  default_protected=$(detect_local_protected_web "${cfg_probe:+$cfg_probe/fhem.cfg}")
  default_fhemweb=$(detect_local_fhemweb_with_js "${cfg_probe:+$cfg_probe/fhem.cfg}")
  [[ -n $default_fhemweb ]] || default_fhemweb=${configured_web_device:-WEB}

  ask 'Name des FHEMStudio-Connectors in FHEM' "$default_connector"
  connector_name=$REPLY
  name_ok "$connector_name" || fail 'Ungültiger FHEM-Gerätename.'

  ask 'Name des FHEMWEB-Devices (für Entfernung von pgm2/fhemstudio-device.js aus JavaScripts)' "$default_fhemweb"
  fhemweb_name=$REPLY
  name_ok "$fhemweb_name" || fail 'Ungültiger FHEMWEB-Gerätename.'

  if [[ -n $default_protected ]]; then
    if yes_no "Vorhandenes altes Schutz-Device \"$default_protected\" in FHEM ebenfalls löschen" j; then
      protected_web_name=$default_protected
    fi
  fi

  if yes_no 'Diese FHEM-Bereinigungsbefehle automatisch über FHEM-Telnet ausführen (inkl. save)' j; then
    run_fhem_telnet=1
    if [[ -n $cfg_probe ]]; then
      default_telnet_host=127.0.0.1
      default_telnet_port=$(detect_local_telnet_port "$cfg_probe/fhem.cfg")
    else
      default_telnet_host=${remote_host_hint:-127.0.0.1}
      default_telnet_port=7072
    fi
    while true; do
      ask 'FHEM-Telnet-Adresse (Host:Port)' "${default_telnet_host}:${default_telnet_port}"
      if parse_telnet_target "$REPLY" "$default_telnet_host"; then
        break
      fi
      printf 'Ungültige FHEM-Telnet-Adresse (erwartet Host:Port, z. B. 127.0.0.1:7072).\n' >&2
    done
  fi
fi

fhem_commands=()
fhem_labels=()
if ((clean_fhem_cfg)); then
  printf -v clean_js_cmd '{ my $js = AttrVal("%s","JavaScripts","");; my @keep = grep { $_ ne "pgm2/fhemstudio-device.js" && $_ ne "pgm2/fhemnext-device.js" } split(/\\s+/, $js);; @keep ? CommandAttr(undef, "%s JavaScripts " . join(" ", @keep)) : ($js ne "" ? CommandDeleteAttr(undef, "%s JavaScripts") : undef) }' "$fhemweb_name" "$fhemweb_name" "$fhemweb_name"
  fhem_commands+=("$clean_js_cmd")
  fhem_labels+=("JavaScripts-Eintrag bei $fhemweb_name entfernen")

  printf -v del_conn_cmd '{ defined($defs{"%s"}) ? CommandDelete(undef, "%s") : undef }' "$connector_name" "$connector_name"
  fhem_commands+=("$del_conn_cmd")
  fhem_labels+=("Connector $connector_name löschen")

  if [[ -n $protected_web_name ]]; then
    printf -v del_prot_cmd '{ defined($defs{"%s"}) ? CommandDelete(undef, "%s") : undef }' "$protected_web_name" "$protected_web_name"
    fhem_commands+=("$del_prot_cmd")
    fhem_labels+=("Altes Schutz-Device $protected_web_name löschen")
  fi

  fhem_commands+=('save')
  fhem_labels+=('save')
fi

printf '\n--- Zusammenfassung der Deinstallation ---\n'
printf 'Debian-Paket & Dienst:  %s\n' "$( ((remove_package)) && echo 'entfernen (fhem-studio / fhem-studio.service)' || echo 'behalten / nicht installiert' )"
printf 'Konfiguration:          %s\n' "$( ((remove_config)) && echo 'entfernen (/etc/fhem-studio)' || echo 'behalten' )"
printf 'Studio-Daten:           %s\n' "$( ((remove_data)) && echo "entfernen ($data_dir)" || echo "behalten ($data_dir)" )"
if [[ -d $backup_dir && ! -L $backup_dir ]]; then
  printf 'Modul-Sicherungen:      %s\n' "$( ((remove_backups)) && echo "entfernen ($backup_dir)" || echo "behalten ($backup_dir)" )"
fi
printf 'Dienstkonto:            %s\n' "$( ((remove_account)) && echo 'entfernen (Benutzer & Gruppe fhem-studio)' || echo 'behalten / nicht vorhanden' )"
if ((remove_local_fhem_files)); then
  printf 'FHEM-Dateien:           lokal entfernen (%s/FHEM/98_FHEMStudio.pm & www/pgm2/fhemstudio-device.js, mit Sicherungen *.backup.*)\n' "$local_fhem"
elif ((remove_remote_fhem_files)); then
  printf 'FHEM-Dateien:           per SSH entfernen (%s:%s)\n' "$remote_ssh_target" "$remote_fhem_dir"
else
  printf 'FHEM-Dateien:           nicht automatisch entfernen\n'
fi
if ((clean_fhem_cfg)); then
  printf 'FHEM-Konfiguration:     %s\n' "$( ((run_fhem_telnet)) && printf 'automatisch über Telnet %s:%s bereinigen (inkl. save)' "$fhem_telnet_host" "$fhem_telnet_port" || echo 'Befehle zur manuellen Ausführung anzeigen' )"
else
  printf 'FHEM-Konfiguration:     unverändert lassen\n'
fi
printf 'Hinweis: Node.js, FHEM selbst und andere Systempakete bleiben unangetastet.\n'
printf -- '------------------------------------------\n'

if ((dry_run)); then
  if ((clean_fhem_cfg)); then
    printf '\n--- Vorbereitete FHEM-Bereinigungsbefehle ---\n'
    printf '%s\n' "${fhem_commands[@]}"
    printf -- '---------------------------------------------\n'
  fi
  printf 'Vorschau beendet. Es wurde nichts entfernt.\n'
  exit 0
fi

yes_no 'Diese Deinstallation jetzt ausführen' j || exit 0

print_fhem_cleanup_commands() {
  printf '\n--- FHEM-Bereinigungsbefehle (zum Kopieren in die FHEM-Konsole) ---\n'
  printf '%s\n' "${fhem_commands[@]}"
  printf -- '-------------------------------------------------------------------\n'
}

print_remote_remove_instructions() {
  local host_label=${remote_ssh_target:-fhem@${remote_host_hint:-<FHEM-HOST>}}
  printf '\n--- FHEM-Dateien manuell auf dem FHEM-Rechner entfernen ---\n'
  printf 'Auf dem FHEM-Rechner (%s) ausführen:\n' "$host_label"
  printf '  rm -f %s/FHEM/98_FHEMStudio.pm %s/www/pgm2/fhemstudio-device.js\n' "$remote_fhem_dir" "$remote_fhem_dir"
  printf -- '-----------------------------------------------------------\n'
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
const items = rawInput
  .slice(3)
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
        if (phase === "banner") sendCommand();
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
      if (sawPasswordPrompt) text = text.replace(/^\r?\n/, "");
      text = text.replace(/\r\n/g, "\n").trim();
      text = text.replace(/(?:^|\n)Bye\.\.\.$/, "").trim();
      return text;
    };

    socket.on("end", () => finish(null, formatOutput()));
    socket.on("close", () => { if (!settled) finish(null, formatOutput()); });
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
        console.log(safeOut ? `  [OK] ${item.label}: ${safeOut}` : `  [OK] ${item.label}`);
      } else {
        if (safeOut) {
          console.error(`FHEM-Befehl "${item.label}" fehlgeschlagen: ${safeOut}`);
          process.exit(1);
        }
        console.log(`  [OK] ${item.label}`);
      }
    }
  } catch (err) {
    if (err && err.exitCode === 20) process.exit(20);
    console.error(maskSecret(err && err.message ? err.message : String(err)));
    process.exit(1);
  }
})();
'
}

execute_fhem_cleanup() {
  local password= status=0
  printf '\nBereinige FHEM-Konfiguration über Telnet %s:%s ...\n' "$fhem_telnet_host" "$fhem_telnet_port"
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
      printf 'Automatische FHEM-Bereinigung abgebrochen.\n' >&2
      return 1
    fi
    if run_fhem_telnet_batch "$password"; then
      return 0
    fi
  fi
  return 1
}

remove_remote_fhem_via_ssh() {
  if ! command -v ssh >/dev/null 2>&1; then
    printf 'Hinweis: "ssh" ist auf diesem Rechner nicht installiert.\n' >&2
    return 1
  fi
  local remote_sh
  remote_sh='
    IFS= read -r remote_dir
    [ -d "$remote_dir/FHEM" ] && [ -d "$remote_dir/www/pgm2" ] || {
      printf "FHEM-Verzeichnis %s mit FHEM/ und www/pgm2/ auf dem Zielrechner nicht gefunden.\n" "$remote_dir" >&2
      exit 1
    }
    rm -f -- "$remote_dir/FHEM/98_FHEMStudio.pm" "$remote_dir/www/pgm2/fhemstudio-device.js"
  '
  printf '\nEntferne 98_FHEMStudio.pm und fhemstudio-device.js per SSH auf %s:%s ...\n' "$remote_ssh_target" "$remote_fhem_dir"
  if printf '%s\n' "$remote_fhem_dir" | ssh -p "$remote_ssh_port" -- "$remote_ssh_target" "sh -eu -c '$remote_sh'"; then
    printf '  [OK] %s:%s/FHEM/98_FHEMStudio.pm entfernt\n' "$remote_ssh_target" "$remote_fhem_dir"
    printf '  [OK] %s:%s/www/pgm2/fhemstudio-device.js entfernt\n' "$remote_ssh_target" "$remote_fhem_dir"
    return 0
  fi
  printf '\nWarnung: Entfernen per SSH fehlgeschlagen.\n' >&2
  return 1
}

# 1. FHEM-Konfiguration zuerst bereinigen (solange 98_FHEMStudio.pm noch vorhanden ist)
if ((clean_fhem_cfg)); then
  if ((run_fhem_telnet)); then
    if execute_fhem_cleanup; then
      printf 'Alle FHEM-Bereinigungsbefehle wurden erfolgreich ausgeführt.\n'
    else
      printf '\nWarnung: Die automatische FHEM-Bereinigung ist fehlgeschlagen.\n' >&2
      print_fhem_cleanup_commands
    fi
  else
    print_fhem_cleanup_commands
  fi
fi

# 2. FHEM-Modul und Widget-Skript entfernen
if ((remove_local_fhem_files)); then
  rm -f -- "$local_fhem/FHEM/98_FHEMStudio.pm" "$local_fhem/www/pgm2/fhemstudio-device.js" \
    "$local_fhem"/FHEM/98_FHEMStudio.pm.backup.* "$local_fhem"/www/pgm2/fhemstudio-device.js.backup.*
  printf 'Lokale FHEM-Dateien in %s entfernt.\n' "$local_fhem"
elif ((remove_remote_fhem_files)); then
  if ! remove_remote_fhem_via_ssh; then
    print_remote_remove_instructions
  fi
fi

# 3. Dienst stoppen/deaktivieren und Debian-Paket entfernen
if ((remove_package)); then
  if [[ -d /run/systemd/system ]] && command -v systemctl >/dev/null 2>&1; then
    systemctl stop fhem-studio.service 2>/dev/null || true
    systemctl disable fhem-studio.service 2>/dev/null || true
  fi
  if ((remove_config)); then
    apt-get -y purge fhem-studio
  else
    apt-get -y remove fhem-studio
  fi
  if [[ -d /run/systemd/system ]] && command -v systemctl >/dev/null 2>&1; then
    systemctl daemon-reload || true
  fi
fi

# 4. Konfiguration entfernen
if ((remove_config)) && [[ -e /etc/fhem-studio ]]; then
  rm -rf -- /etc/fhem-studio
  printf 'Konfiguration /etc/fhem-studio entfernt.\n'
fi

# 5. Studio-Daten entfernen (niemals Git-Entwicklungsordner)
if ((remove_data)) && [[ -e $data_dir ]]; then
  safe_data_dir "$data_dir" || fail "Unsicheres Datenverzeichnis abgebrochen: $data_dir"
  rm -rf -- "$data_dir"
  printf 'Studio-Daten %s entfernt.\n' "$data_dir"
fi
if ((remove_backups)) && [[ -d $backup_dir && ! -L $backup_dir ]]; then
  rm -rf -- "$backup_dir"
  printf 'Modul-Sicherungen %s entfernt.\n' "$backup_dir"
fi
if [[ -d /opt/fhem-studio && ! -d /opt/fhem-studio/.git ]]; then
  rmdir /opt/fhem-studio 2>/dev/null || true
fi

# 6. Dienstbenutzer und Gruppe entfernen
if ((remove_account)); then
  if getent passwd fhem-studio >/dev/null 2>&1; then
    if command -v deluser >/dev/null 2>&1; then
      if ! deluser --system fhem-studio >/dev/null 2>&1; then
        if command -v userdel >/dev/null 2>&1; then
          userdel fhem-studio
        else
          fail 'Systembenutzer "fhem-studio" konnte nicht entfernt werden (deluser fehlgeschlagen, userdel nicht gefunden).'
        fi
      fi
    elif command -v userdel >/dev/null 2>&1; then
      userdel fhem-studio
    else
      fail 'Systembenutzer "fhem-studio" konnte nicht entfernt werden (weder deluser noch userdel im PATH gefunden).'
    fi
    printf 'Systembenutzer "fhem-studio" entfernt.\n'
  fi
  if getent group fhem-studio >/dev/null 2>&1; then
    if command -v delgroup >/dev/null 2>&1; then
      if ! delgroup --system fhem-studio >/dev/null 2>&1; then
        if command -v groupdel >/dev/null 2>&1; then
          groupdel fhem-studio
        else
          fail 'Systemgruppe "fhem-studio" konnte nicht entfernt werden (delgroup fehlgeschlagen, groupdel nicht gefunden).'
        fi
      fi
    elif command -v groupdel >/dev/null 2>&1; then
      groupdel fhem-studio
    else
      fail 'Systemgruppe "fhem-studio" konnte nicht entfernt werden (weder delgroup noch groupdel im PATH gefunden).'
    fi
    printf 'Systemgruppe "fhem-studio" entfernt.\n'
  fi
fi

# Data of further instances (fhem-studio@<name>) is never removed here.
for instance_data in /var/lib/fhem-studio-*; do
  if [[ -d $instance_data ]]; then
    printf 'Hinweis: Daten einer weiteren Instanz bleiben erhalten: %s\n' "$instance_data"
  fi
done

printf '\nFHEM Studio Deinstallation abgeschlossen.\n'
