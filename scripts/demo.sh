#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Ajo on Stellar: end-to-end TESTNET demo.
#
# What it does (every step is a real Stellar testnet transaction):
#   1. Generates fresh throwaway keys (deployer, test-USDC issuer, 3 members)
#      and funds them with friendbot.
#   2. Issues a test asset "TUSDC" and deploys its Stellar Asset Contract (SAC),
#      adds trustlines and sends each member 100 TUSDC.
#   3. Builds and deploys the Ajo contract.
#   4. Creates a 3-member circle (10 TUSDC per round, 90 s rounds) and runs
#      all 3 rounds:
#        round 0: everyone pays          -> pot of 30 to Adaeze
#        round 1: everyone pays          -> pot of 30 to Bayo
#        round 2: Bayo (already paid out) skips; after the round period
#                 anyone settles          -> pot of 20 to Chidi, Bayo gets a
#                                            missed-payment strike on-chain
#   5. Writes contract ids and every tx hash to deployments/testnet.json.
#
# Keys live in ./.keys (gitignored). TESTNET ONLY: this never touches mainnet.
#
# Usage:  ./scripts/demo.sh            (needs: stellar CLI, cargo + wasm32v1-none, jq)
#         ROUND_PERIOD=60 ./scripts/demo.sh
# ---------------------------------------------------------------------------
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

export STELLAR_NETWORK=testnet
# Keep this demo's identities inside the repo (gitignored), not in ~/.config.
export XDG_CONFIG_HOME="$ROOT/.keys"
mkdir -p "$XDG_CONFIG_HOME/stellar"
[ -f "$XDG_CONFIG_HOME/stellar/config.toml" ] ||
  printf '[settings]\ndotenv_parent_resolution = false\n' >"$XDG_CONFIG_HOME/stellar/config.toml"

ROUND_PERIOD="${ROUND_PERIOD:-90}"
CONTRIBUTION=100000000      # 10 TUSDC (7 decimals)
MEMBER_FUNDING=1000000000   # 100 TUSDC
ASSET_CODE="TUSDC"
EXPLORER="https://stellar.expert/explorer/testnet"
OUT="$ROOT/deployments/testnet.json"
LOG="$ROOT/deployments/testnet-demo.log"
: >"$LOG"

say() { printf '\n\033[1;32m==> %s\033[0m\n' "$*"; }
need() { command -v "$1" >/dev/null || { echo "missing dependency: $1" >&2; exit 1; }; }
need stellar; need cargo; need jq

TXS='[]'
# run_tx <label> <stellar args...>: run a tx, print its result, record its hash.
run_tx() {
  local label="$1"; shift
  local err out hash
  err="$(mktemp)"
  out="$(stellar "$@" 2>"$err")" || { cat "$err" >&2; exit 1; }
  # The CLI logs "Transaction hash is <hash>" / "Signing transaction: <hash>".
  hash="$(grep -oE '[0-9a-f]{64}' "$err" | tail -1 || true)"
  printf '%s\n%s\n%s\n\n' "### $label" "$(cat "$err")" "$out" >>"$LOG"
  rm -f "$err"
  echo "  $label${hash:+  tx=$hash}${out:+  -> $out}" >&2
  TXS="$(jq -c --arg l "$label" --arg h "$hash" --arg o "$out" \
    '. + [{label:$l, hash:$h, result:$o}]' <<<"$TXS")"
  LAST_OUT="$out"
}

addr() { stellar keys address "$1"; }

# ---------------------------------------------------------------- 1. keys
say "Generating throwaway testnet keys and funding them with friendbot"
for k in deployer issuer adaeze bayo chidi; do
  stellar keys generate "$k" --overwrite --fund >/dev/null 2>&1 ||
    stellar keys fund "$k" >/dev/null 2>&1
  echo "  $k = $(addr "$k")"
done
ISSUER="$(addr issuer)"
ASSET="$ASSET_CODE:$ISSUER"

# ---------------------------------------------------------------- 2. token
say "Deploying the $ASSET_CODE Stellar Asset Contract (test asset, not Circle USDC)"
TOKEN_ID="$(stellar contract asset deploy --asset "$ASSET" --source issuer 2>/dev/null ||
  stellar contract id asset --asset "$ASSET")"
echo "  token SAC = $TOKEN_ID"

say "Trustlines + funding each member with 100 $ASSET_CODE"
for m in adaeze bayo chidi; do
  run_tx "trustline $m" tx new change-trust --source "$m" --line "$ASSET"
  run_tx "fund $m" tx new payment --source issuer --destination "$(addr "$m")" \
    --asset "$ASSET" --amount "$MEMBER_FUNDING"
done

# ---------------------------------------------------------------- 3. contract
say "Building and deploying the Ajo contract"
stellar contract build --manifest-path contracts/ajo/Cargo.toml >/dev/null 2>&1
WASM="${CARGO_TARGET_DIR:-$ROOT/target}/wasm32v1-none/release/ajo.wasm"
run_tx "deploy ajo" contract deploy --wasm "$WASM" --source deployer --alias ajo
AJO_ID="$LAST_OUT"
echo "  ajo contract = $AJO_ID"

invoke() { # invoke <label> <source> <fn> [args...]
  local label="$1" src="$2" fn="$3"; shift 3
  run_tx "$label" contract invoke --id "$AJO_ID" --source "$src" --send=yes -- "$fn" "$@"
}
view() { stellar contract invoke --id "$AJO_ID" --source deployer --send=no -- "$@" 2>/dev/null; }

# ---------------------------------------------------------------- 4. circle
say "Creating a 3-member circle: 10 $ASSET_CODE / round, ${ROUND_PERIOD}s rounds, order Adaeze -> Bayo -> Chidi"
MEMBERS="[\"$(addr adaeze)\",\"$(addr bayo)\",\"$(addr chidi)\"]"
invoke "create_circle" deployer create_circle \
  --admin "$(addr deployer)" --token "$TOKEN_ID" --contribution "$CONTRIBUTION" \
  --members "$MEMBERS" --round_period_secs "$ROUND_PERIOD"
CIRCLE_ID="$LAST_OUT"

for r in 0 1; do
  say "Round $r: everyone contributes, then payout"
  for m in adaeze bayo chidi; do
    invoke "round $r contribute $m" "$m" contribute --circle_id "$CIRCLE_ID" --member "$(addr "$m")"
  done
  invoke "round $r payout" deployer payout --circle_id "$CIRCLE_ID"
done

say "Round 2: Bayo has already collected and skips; wait ${ROUND_PERIOD}s, then settle"
invoke "round 2 contribute adaeze" adaeze contribute --circle_id "$CIRCLE_ID" --member "$(addr adaeze)"
invoke "round 2 contribute chidi" chidi contribute --circle_id "$CIRCLE_ID" --member "$(addr chidi)"
echo "  early payout should be rejected (RoundNotReady):"
if view payout --circle_id "$CIRCLE_ID" >/dev/null; then
  echo "  !! unexpected: early payout simulated OK" >&2
else
  echo "  rejected as expected"
fi
sleep $((ROUND_PERIOD + 10))
invoke "round 2 payout (after deadline)" chidi payout --circle_id "$CIRCLE_ID"

# ---------------------------------------------------------------- 5. results
say "Final on-chain state"
CIRCLE_JSON="$(view get_circle --circle_id "$CIRCLE_ID")"
echo "$CIRCLE_JSON" | jq .
for m in adaeze bayo chidi; do
  echo "  $m reputation: $(view get_reputation --member "$(addr "$m")")"
  echo "  $m TUSDC balance: $(stellar contract invoke --id "$TOKEN_ID" --source deployer --send=no -- balance --id "$(addr "$m")" 2>/dev/null)"
done

jq -n \
  --arg network testnet \
  --arg ajo "$AJO_ID" --arg token "$TOKEN_ID" --arg asset "$ASSET" \
  --arg circle "$CIRCLE_ID" --arg period "$ROUND_PERIOD" \
  --arg deployer "$(addr deployer)" --arg adaeze "$(addr adaeze)" \
  --arg bayo "$(addr bayo)" --arg chidi "$(addr chidi)" \
  --arg ran_at "$(date -u +%Y-%m-%dT%H:%M:%SZ)" --arg explorer "$EXPLORER" \
  --argjson txs "$TXS" --argjson final "$CIRCLE_JSON" \
  '{network:$network, ran_at:$ran_at, ajo_contract:$ajo, token_contract:$token,
    token_asset:$asset, circle_id:($circle|tonumber), round_period_secs:($period|tonumber),
    accounts:{deployer:$deployer, adaeze:$adaeze, bayo:$bayo, chidi:$chidi},
    explorer:{contract:($explorer+"/contract/"+$ajo)},
    transactions:($txs|map(. + {url:(if .hash != "" then $explorer+"/tx/"+.hash else null end)})),
    final_circle:$final}' >"$OUT"

say "Done. Contract: $EXPLORER/contract/$AJO_ID"
echo "  wrote $OUT and $LOG"
