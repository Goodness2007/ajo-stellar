# Ajo on Stellar: common tasks. TESTNET ONLY.
.PHONY: web web-build e2e test build demo fmt clippy

web:            ## Install and run the web app (http://localhost:5173)
	cd web && npm install && npm run dev

web-build:      ## Type-check and build the web app
	cd web && npm install && npm run build

e2e:            ## Headless check of the web chain layer against testnet
	cd web && npm install && npm run e2e

test:           ## Contract unit tests
	cargo test

build:          ## Build the contract Wasm
	stellar contract build

demo:           ## Fresh keys + deploy + 3-round circle on testnet (rewrites deployments/testnet.json)
	./scripts/demo.sh

fmt:
	cargo fmt --all

clippy:
	cargo clippy --all-targets -- -D warnings
