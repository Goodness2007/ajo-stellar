# AGENTS.md

Guide for coding agents (and humans) working in this repo. **Testnet only:** never point anything at mainnet or use a real-funds key.

## Layout
- `contracts/ajo/`: Soroban contract (Rust, `soroban-sdk` 30). Entry points in `src/lib.rs`, types/errors in `src/types.rs`, storage + TTL in `src/storage.rs`, events in `src/events.rs`, tests in `src/test.rs`.
- `scripts/demo.sh`: end-to-end testnet run with fresh keys; writes `deployments/testnet.json`.
- `deployments/testnet.json`: deployed contract id, token id, accounts, tx hashes. **The web app imports this file**, so redeploying updates the app.
- `web/`: Vite + React + TS app. All chain access is in `web/src/ajo.ts`.

## Setup
```bash
rustup target add wasm32v1-none          # Rust stable
# stellar-cli >= 23: cargo install --locked stellar-cli
#   or a prebuilt binary from https://github.com/stellar/stellar-cli/releases
# Node 20+, jq
```

## Run
```bash
make test        # cargo test (19 unit tests)
make build       # stellar contract build -> target/wasm32v1-none/release/ajo.wasm
make web         # web app on http://localhost:5173 (uses the deployed testnet contract)
make e2e         # headless testnet check of web/src/ajo.ts
make demo        # NEW deployment + 3-round circle on testnet (~3 min); rewrites deployments/testnet.json
make clippy fmt
```

## Rules
- Secrets: `scripts/demo.sh` stores keys in `./.keys/` (gitignored). Never commit `.keys/`, `.env`, or any `S…` secret. Check with `git status` before committing.
- Contract changes: add or adjust a test in `src/test.rs` for every behaviour change, and keep `cargo clippy --all-targets` warning-free.
- If you change a contract function signature, update `web/src/ajo.ts` (types + wrappers), then redeploy with `make demo`. The web client reads the spec from the chain, so it must match the deployed Wasm.
- Keep README's "Done vs. mocked vs. roadmap" honest.
- Commit author: `Goodness John <195895239+Goodness2007@users.noreply.github.com>`.
