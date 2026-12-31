#!/usr/bin/env bash
# Build the program three times, side by side:
#   target/deploy/wave_duel.so        what mainnet gets: the shop, the mint registry, the config
#   target/deploy/wave_duel_rooms.so  the same with `--features rooms`: staked 1v1 rooms too
#   target/deploy/wave_duel_halls.so  with `--features halls`: rooms and halls, for devnet and the tests
# All fail on a stack-frame warning: the SBF linker only warns, and the program then crashes on chain.
set -euo pipefail
cd "$(dirname "$0")"
TOOLS="${PLATFORM_TOOLS:-v1.57}"
mkdir -p target/deploy
build() { # name, extra cargo args...
  local name=$1; shift
  local out="target/build-$name" log="target/build-$name.log"
  mkdir -p "$out"
  if ! CARGO_TARGET_DIR="$out" cargo build-sbf --tools-version "$TOOLS" --sbf-out-dir "$out/deploy" "$@" >"$log" 2>&1; then
    tail -40 "$log"; return 1
  fi
  if grep -qE "overwrites values in the frame|Stack offset of|exceeded max offset" "$log"; then
    grep -E "overwrites values in the frame|Stack offset of|exceeded max offset" "$log" | sort -u
    echo "$name: a stack frame is too large; Box the accounts of that context" >&2
    return 1
  fi
  cp "$out/deploy/wave_duel.so" "target/deploy/$name.so"
}
build wave_duel & a=$!
build wave_duel_rooms --features rooms & b=$!
build wave_duel_halls --features halls & c=$!
wait $a; wait $b; wait $c
sha256sum target/deploy/wave_duel.so target/deploy/wave_duel_rooms.so target/deploy/wave_duel_halls.so
wc -c target/deploy/wave_duel.so target/deploy/wave_duel_rooms.so target/deploy/wave_duel_halls.so
