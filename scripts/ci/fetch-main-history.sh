#!/bin/sh
# CI calls this before dependency installation. Keep the blobless history/refspec
# intact and avoid HTTP/2 framing failures. Callers bound this step to 9 minutes:
# room for two attempts that each use their whole limit.
set -eu
# Start of the step's time, for the retry loop. Empty where `date` is unavailable.
started=$(date +%s 2>/dev/null) || started=''
# Optional local mirror: verify outside the shallow checkout, then own only new files.
verify_contents() {
  git init --bare -q "$verify_tmp" || return 1
  reason=verify-copy
  cp "$1"/*.pack "$1"/*.idx "$verify_tmp/objects/pack/" || return 1
  reason=verify-pack
  for idx in "$verify_tmp"/objects/pack/*.idx; do
    git --git-dir="$verify_tmp" verify-pack "$idx" >/dev/null || return 1
  done
  reason=not-a-commit
  git --git-dir="$verify_tmp" cat-file -e "$2^{commit}" || return 1
  reason=missing-object
  git --git-dir="$verify_tmp" rev-list --objects --filter=blob:none --missing=error "$2" >/dev/null || return 1
}
verify_mirror() {
  reason=verify-init
  verify_tmp=$(mktemp -d "${TMPDIR:-/tmp}/main-history-verify.XXXXXX") || return 1
  if verify_contents "$1" "$2"; then verified=0; else verified=1; fi
  rm -rf "$verify_tmp" || :
  return "$verified"
}
save_fail() {
  rm -rf "$cache.tmp.d" || :
  echo "ci: main history mirror save failed ($1)" >&2
  exit 1
}
save_mirror() {
  if ! rm -rf "$cache.tmp.d" "$cache.old"; then
    echo 'ci: main history mirror save failed (pre-clean)' >&2; exit 1
  fi
  tip=$(git rev-parse refs/remotes/origin/main) || save_fail rev-parse
  mkdir "$cache.tmp.d" || save_fail mkdir
  git rev-list --objects --filter=blob:none "$tip" > "$cache.tmp.d/objects.list" || save_fail rev-list
  git pack-objects -q "$cache.tmp.d/pack" < "$cache.tmp.d/objects.list" || save_fail pack-objects
  rm "$cache.tmp.d/objects.list" || save_fail pack-objects
  for pack in "$cache.tmp.d"/*.pack; do
    printf '' > "${pack%.pack}.promisor" || save_fail promisor
  done
  printf '%s\n' "$tip" > "$cache.tmp.d/sha" || save_fail sha
  verify_mirror "$cache.tmp.d" "$tip" || save_fail "$reason"
  moved=0
  if [ -e "$cache" ]; then
    mv "$cache" "$cache.old" || save_fail move-old
    moved=1
  fi
  if ! mv "$cache.tmp.d" "$cache"; then
    if [ "$moved" -eq 1 ] && ! mv "$cache.old" "$cache"; then
      echo "ci: main history mirror rollback failed; no mirror at $cache" >&2
    fi
    save_fail publish
  fi
  rm -rf "$cache.old" || echo "ci: warning: could not remove $cache.old; next save removes it" >&2
  exit 0
}
install_mirror() {
  reason=install
  packdir=$(git rev-parse --git-path objects/pack) || return 1
  mkdir -p "$packdir" || return 1
  for file in "$cache"/*.pack "$cache"/*.idx "$cache"/*.promisor; do
    [ -e "$file" ] || continue
    dest="$packdir/${file##*/}"
    if [ -e "$dest" ]; then
      reason=collision
      cmp -s "$file" "$dest" || return 1
    else
      reason=install-list
      printf '%s\n' "$dest" >> "$list" || return 1
      reason=install
      cp "$file" "$dest" || return 1
    fi
  done
  reason=update-ref
  git update-ref refs/remotes/origin/main "$tip" || return 1
}
restore_mirror() {
  if [ ! -d "$cache" ] || [ ! -e "$cache/sha" ]; then
    echo 'ci: no cached main history; doing the full fetch'; return 0
  fi
  reason=bad-sha
  tip=$(cat "$cache/sha") || return 1
  case "$tip" in ''|*[!0-9a-f]*) return 1 ;; esac
  [ "${#tip}" -eq 40 ] || return 1
  verify_mirror "$cache" "$tip" || return 1
  reason=install-list
  list=$(mktemp "${TMPDIR:-/tmp}/main-history-install.XXXXXX") || return 1
  if install_mirror; then
    rm -f "$list" || :
    echo "ci: seeded main history from cache ($tip)"; return 0
  fi
  while IFS= read -r dest; do
    rm -f "$dest" || :
    if [ -e "$dest" ]; then echo "ci: warning: could not remove seeded file $dest" >&2; fi
  done < "$list"
  rm -f "$list" || :
  return 1
}
if [ -n "${MAIN_HISTORY_CACHE_DIR:-}" ]; then
  cache=$MAIN_HISTORY_CACHE_DIR
  if [ "${1:-}" = save ]; then save_mirror; fi
  restore_mirror || echo "ci: cached main history unusable ($reason); doing the full fetch" >&2
fi

# A stalled attempt must end so that the retry below can take over.
# git's low-speed limits end a transfer under 1000 bytes/s for 60s. A server
# preparing the pack sends only keep-alives (about 1 byte/s), so the 60s must
# outlast that preparation. They do not cover a silent TLS handshake: `timeout`
# (absent on some macOS) caps the whole attempt at 240s.
# Keep that full limit for healthy fetches, including observed 195s/199s runs;
# low-speed transfers can still fail sooner and retry within the step.
# A retry starts from nothing: git cannot resume an interrupted fetch.
# Both limits are whole seconds; unset or empty is the default. Anything else ends the script before a fetch.
# Leading zeros are taken off first: shell arithmetic reads them as octal.
read_seconds() {
  seconds=$2
  while [ "${#seconds}" -gt 1 ] && [ "$seconds" != "${seconds#0}" ]; do seconds=${seconds#0}; done
  case $seconds in
    *[!0-9]*|??????????*)
      echo "ci: $1 must be a whole number of seconds below 1000000000; refusing to fetch" >&2
      exit 1 ;;
  esac
}
read_seconds MAIN_FETCH_TIMEOUT_SECONDS "${MAIN_FETCH_TIMEOUT_SECONDS:-240}"
attempt_cap=$seconds
# To timeout, 0 is no limit at all, and an attempt must have an end.
if [ "$attempt_cap" -eq 0 ]; then
  echo "ci: MAIN_FETCH_TIMEOUT_SECONDS must not be 0, which gives an attempt no end; refusing to fetch" >&2
  exit 1
fi
# The deadline for all attempts.
read_seconds MAIN_FETCH_BUDGET_SECONDS "${MAIN_FETCH_BUDGET_SECONDS:-520}"
budget=$seconds
# In supervised mode timeout signals git alone, so a helper of a failed attempt can stay. The caller's group is led
# by this script, so the other members of that group are its own descendants. End them by process number.
# Fails when they cannot be listed or do not end: the caller then ends the group.
list_processes() {
  # The first line names the two processes that make the list, which are members too and end with it.
  processes=$(sh -c 'echo "$$ $PPID"; exec ps -A -o pid= -o pgid= -o stat=') || return 1
  # A list without this script in it was not read.
  [ -n "$(printf '%s\n' "$processes" | sed 1d | while read -r pid group stat; do
    if [ "$pid" = "$$" ]; then echo here; fi
  done)" ]
}
end_leftovers() {
  [ "${MAIN_FETCH_SUPERVISED:-}" = 1 ] || return 0
  # A process can start another one after it was listed, so this ends only with a list that holds no other member.
  for pass in 1 2 3 4 5 6 7 8 9; do
    # The first passes follow at once; after that a process gets time to end.
    if [ "$pass" -gt 3 ]; then sleep 1; fi
    list_processes || return 1
    left=$(printf '%s\n' "$processes" | {
      read -r lister parent
      while read -r pid group stat; do
        case $stat in (Z*) continue ;; esac
        if [ "$group" = "$$" ] && [ "$pid" != "$$" ] && [ "$pid" != "$lister" ] && [ "$pid" != "$parent" ]; then echo "$pid"; fi
      done
    })
    [ -n "$left" ] || return 0
    # One that is gone already, or cannot be ended, shows in the next list.
    for pid in $left; do kill -KILL "$pid" 2>/dev/null || :; done
  done
  return 1
}
fetch_main() {
  set -- git -c http.version=HTTP/1.1 fetch --no-tags --filter=blob:none --depth=1000000 origin '+refs/heads/main:refs/remotes/origin/main'
  if command -v timeout >/dev/null 2>&1; then
    # timeout makes a process group of its own. A caller that ends this script's whole group at its own deadline
    # sets MAIN_FETCH_SUPERVISED=1, so that the fetch stays in that group and ends with it.
    if [ "${MAIN_FETCH_SUPERVISED:-}" = 1 ]; then
      set -- timeout --foreground -k 10 "$attempt_cap" "$@"
    else
      set -- timeout -k 10 "$attempt_cap" "$@"
    fi
  fi
  GIT_HTTP_LOW_SPEED_LIMIT="${GIT_HTTP_LOW_SPEED_LIMIT:-1000}" \
    GIT_HTTP_LOW_SPEED_TIME="${GIT_HTTP_LOW_SPEED_TIME:-60}" "$@"
}

for attempt in 1 2 3; do
  if fetch_main; then
    exit 0
  else
    status=$?
  fi
  if ! end_leftovers; then
    echo "ci: main history fetch failed; cannot end what the attempt left running; refusing unavailable history" >&2
    exit "$status"
  fi
  if [ "$attempt" -eq 3 ]; then
    echo "ci: main history fetch failed after 3 attempts; refusing unavailable history" >&2
    exit "$status"
  fi
  delay=$((attempt * 5))
  # Start another attempt only if it can still use its whole limit (plus the 10s
  # kill grace) before the step ends; 520s leaves 20s of the 9 minutes spare.
  if [ -n "$started" ] &&
    [ $(($(date +%s) - started + delay + attempt_cap + 10)) -gt "$budget" ]; then
    echo "ci: main history fetch failed; no time left for another attempt; refusing unavailable history" >&2
    exit "$status"
  fi
  echo "ci: main history fetch attempt $attempt failed; retrying in ${delay}s" >&2
  sleep "$delay"
done
