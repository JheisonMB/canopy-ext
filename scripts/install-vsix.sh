#!/usr/bin/env bash
# Force-install a local .vsix into:
#   1) Windows-host Cursor + Windows-host VS Code (via cmd.exe)
#   2) WSL remote extension hosts: ~/.vscode-server and ~/.cursor-server
#      (Remote–WSL windows use these, not the Windows extension folder)
#
# Resolves cmd.exe via PATH, then hard-coded WSL System32 paths (graph/check
# environments often lack Windows dirs on PATH). Falls back to WSL `cursor`/`code`
# only if Windows cmd cannot be found (still also installs into WSL servers).
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"
vsix="${1:-./canopy-ext-feature.vsix}"
if [[ ! -s "$vsix" ]]; then
  echo "install-vsix: missing or empty vsix: $vsix" >&2
  exit 1
fi
vsix_abs="$(cd "$(dirname "$vsix")" && pwd)/$(basename "$vsix")"

resolve_cmd_exe() {
  local candidate
  if candidate="$(command -v cmd.exe 2>/dev/null)" && [[ -n "$candidate" ]]; then
    printf '%s\n' "$candidate"
    return 0
  fi
  for candidate in \
    /mnt/c/Windows/System32/cmd.exe \
    /mnt/c/Windows/system32/cmd.exe
  do
    if [[ -x "$candidate" ]]; then
      printf '%s\n' "$candidate"
      return 0
    fi
  done
  return 1
}

# Newest executable matching a glob (by mtime). Prints nothing if none.
newest_server_bin() {
  local pattern="$1"
  local newest="" newest_mtime=0 path mtime
  # shellcheck disable=SC2086
  for path in $pattern; do
    [[ -x "$path" ]] || continue
    mtime=$(stat -c '%Y' "$path" 2>/dev/null || echo 0)
    if [[ -z "$newest" || "$mtime" -gt "$newest_mtime" ]]; then
      newest="$path"
      newest_mtime="$mtime"
    fi
  done
  if [[ -n "$newest" ]]; then
    printf '%s\n' "$newest"
  fi
}

install_wsl_cli() {
  local label="$1"
  local cli="$2"
  if ! command -v "$cli" >/dev/null 2>&1; then
    echo "install-vsix: WSL ${cli} not found on PATH" >&2
    return 1
  fi
  echo "install-vsix: ${label} (WSL CLI) <- ${vsix_abs} via ${cli}"
  if ! "$cli" --install-extension "$vsix_abs" --force; then
    echo "install-vsix: WSL ${cli} --install-extension failed" >&2
    return 1
  fi
}

install_wsl_server() {
  local label="$1"
  local required="$2" # required|optional
  local pattern="$3"
  local bin
  bin="$(newest_server_bin "$pattern" || true)"
  if [[ -z "$bin" ]]; then
    if [[ "$required" == "required" ]]; then
      echo "install-vsix: ${label}: no server binary matched ${pattern}" >&2
      return 1
    fi
    echo "install-vsix: ${label}: no server binary (skipping; mid-update or unused)" >&2
    return 0
  fi
  echo "install-vsix: ${label} (WSL remote) <- ${vsix_abs} via ${bin}"
  if ! "$bin" --install-extension "$vsix_abs" --force; then
    echo "install-vsix: ${label} --install-extension failed" >&2
    return 1
  fi
}

# --- Windows host editors (when cmd.exe is available) ---
windows_ok=0
if CMD_EXE="$(resolve_cmd_exe)"; then
  win_profile=$(cd /mnt/c/Windows && "$CMD_EXE" /c "echo %USERPROFILE%" 2>/dev/null | tr -d '\r')
  if [[ -z "${win_profile}" ]]; then
    echo "install-vsix: could not resolve Windows %USERPROFILE% via ${CMD_EXE}" >&2
    exit 1
  fi

  win_temp_dir="${win_profile}\\AppData\\Local\\Temp\\canopy-ext-vsix"
  win_vsix="${win_temp_dir}\\$(basename "$vsix_abs")"
  win_temp_wsl=$(wslpath -u "$win_temp_dir")
  mkdir -p "$win_temp_wsl"
  cp -f "$vsix_abs" "$win_temp_wsl/$(basename "$vsix_abs")"

  install_windows_cli() {
    local label="$1"
    local cli="$2"
    echo "install-vsix: ${label} (Windows) <- ${win_vsix} via ${CMD_EXE} ${cli}"
    cd /mnt/c/Windows
    if ! "$CMD_EXE" /c "${cli} --install-extension ${win_vsix} --force"; then
      echo "install-vsix: Windows ${cli} --install-extension failed" >&2
      exit 1
    fi
    cd "$root"
  }

  install_windows_cli "Cursor" "cursor"
  install_windows_cli "VS Code" "code"
  rm -rf "$win_temp_wsl"
  windows_ok=1
  echo "install-vsix: Windows Cursor + VS Code OK via ${CMD_EXE}"
else
  echo "install-vsix: Windows cmd.exe not found; trying WSL cursor/code CLI fallback" >&2
  install_wsl_cli "Cursor" "cursor"
  install_wsl_cli "VS Code" "code"
fi

# --- WSL remote extension hosts (Remote–WSL / Cursor remote) ---
# VS Code remote is required when code-server exists; Cursor remote is optional
# (binary often missing mid-update).
install_wsl_server "VS Code Server" "required" \
  "${HOME}/.vscode-server/bin/*/bin/code-server"
install_wsl_server "Cursor Server" "optional" \
  "${HOME}/.cursor-server/bin/*/bin/cursor-server"

if [[ "$windows_ok" -eq 1 ]]; then
  echo "install-vsix: installed ${vsix} into Windows Cursor/Code + WSL vscode-server (cursor-server if present)"
else
  echo "install-vsix: installed ${vsix} via WSL CLIs + WSL vscode-server (cursor-server if present)"
fi
