# Ajo on Stellar

**Live demo (testnet):** https://goodness2007.github.io/ajo-stellar/

**Demo video (4 min):** https://goodness2007.github.io/ajo-stellar/ajo_demo.mp4 · **Pitch deck:** [PDF](docs/pitch/ajo-on-stellar-deck.pdf) · [PPTX](docs/pitch/ajo-on-stellar-deck.pptx)

**A rotating savings circle (ajo · esusu · chama · tontine) where a Soroban smart contract, not a trusted collector, holds the money.**

Built for **Stellar Hacks: Full Orbit** (DoraHacks). Everything here runs on **Stellar testnet**. No mainnet, no real funds.

**Save together. Get paid on time. No collector to trust.**

![Ajo on Stellar: hero](docs/screenshot-hero.png)

### Screenshots

| Demo mode: a live circle on testnet | Recorded run: circle #0, one missed payment |
| --- | --- |
| ![Demo mode: ring of members, round clock, members table and activity feed; the contract has just refused an early payout](docs/screenshot-demo.png) | ![Recorded run: completed circle with Bayo's missed payment and every transaction linked to stellar.expert](docs/screenshot-recorded.png) |

**Mobile (iPhone, 390 px):** the members table becomes cards.

![Mobile at 390px: hero, circle ring and member cards](docs/screenshot-mobile.png)

All screenshots are of the real app talking to Stellar testnet (captured with headless Chromium via Playwright).

### Pitch deck

14 slides: the problem with trusted ajo collectors, how the Soroban contract enforces the circle, the live testnet demo, market and roadmap. [PDF](docs/pitch/ajo-on-stellar-deck.pdf) · [PPTX](docs/pitch/ajo-on-stellar-deck.pptx)

### Demo video

A 4-minute walkthrough of the live app on testnet (1920x1080, silent, burned-in captions): three friends, a real circle, an early payout the contract refuses, a missed payment, and payouts to the right member with explorer proof. Chapters are in [`media/chapters.txt`](media/chapters.txt); thumbnail in [`media/thumbnail.png`](media/thumbnail.png). Watch it at https://goodness2007.github.io/ajo-stellar/ajo_demo.mp4 (the mp4 is hosted on GitHub Pages rather than committed to `main`).

On-chain proof from the recorded video run (circle #12, test XLM, 60 s rounds):

| Step | Transaction |
| --- | --- |
| Circle #12 created | [cf4d583a…](https://stellar.expert/explorer/testnet/tx/cf4d583a8baffb7e14c65e9de3ace1b09de3328dc8480578939fe1fdb16c522d) |
| Round 1 payout: 30 XLM to Adaeze | [7be0d987…](https://stellar.expert/explorer/testnet/tx/7be0d9873962a501447365ebce802d531775b7a633a2fd2265198ce770f1969c) |
| Round 2 payout after the deadline: 20 XLM to Bayo, Chidi's miss recorded | [581109d2…](https://stellar.expert/explorer/testnet/tx/581109d24c8f007fb4b576d641be616b3cfb3b592e7f028f77991a083b29a613) |
| Round 3 payout: 30 XLM to Chidi, circle completed | [9daa896c…](https://stellar.expert/explorer/testnet/tx/9daa896cecf0478e7b34d9371f1727b3acae0c59a4807d3dddcf280f81a21b8e) |

---

## The problem: the ajo collector

Across Nigeria and much of Africa, millions of people save through **ajo** (Yoruba), **esusu**, **adashe** (Hausa), **isusu** (Igbo), **chama** (Kenya), **susu** (Ghana), **tontine** (francophone Africa). It works like this:

* A group agrees on a fixed amount, say ₦10,000 a week.
* Every week everyone pays in.
* Each week **one member takes the whole pot**, in an agreed order, until everyone has had a turn.

It is credit without a bank: the first person to collect gets an interest-free loan from the group, and the last gets disciplined savings. Market traders, artisans and salary earners all use it daily.

The weak point is the **collector** (the "alajo" or "baba ajo") who holds the cash. When a collector disappears with the contributions, or "forgets" whose turn it is, members have little recourse. Ajo-collector fraud is a familiar story in Nigerian news and markets, and members who stop paying after they've collected are the other common failure.

## The solution

Ajo on Stellar replaces the collector with a contract:

| Traditional ajo | Ajo on Stellar |
| --- | --- |
| Collector holds the cash | The contract holds the USDC; nobody can withdraw it |
| Payout order is a promise | Payout order is fixed on-chain when the circle is created |
| "Has everyone paid?" is a WhatsApp argument | Who paid each round is public on-chain state |
| Payout depends on the collector showing up | **Anyone** can trigger payout once everyone paid or the round ended; funds can only go to the scheduled recipient |
| Defaulters are gossip | Missed payments are recorded on-chain, per circle and in a **portable reputation** that follows the address to every circle on the contract |

USDC on Stellar fits: stable value (not naira inflation), ~5 s finality, fees of a fraction of a cent, and on/off ramps to local currency through Stellar anchors.

---

## How it works

```
create_circle(admin, token, contribution, [Adaeze, Bayo, Chidi], round_period)
        │                                  payout order = list order
        ▼
 ┌─────────── round 0 ───────────┐  ┌─────────── round 1 ───────────┐  ┌── round 2 ──┐
 │ contribute(Adaeze)  +10        │  │ contribute(...) x3   +30       │  │  ...        │
 │ contribute(Bayo)    +10        │  │ payout() → 30 to Bayo          │  │  → Chidi    │
 │ contribute(Chidi)   +10        │  └────────────────────────────────┘  └─────────────┘
 │ payout()  → 30 to Adaeze       │        circle status → Completed after the last round
 └────────────────────────────────┘
```

* `payout` is allowed **when every member has paid**, or **once `round_period_secs` has passed** since the round started, so one defaulter can't freeze everyone's money.
* Settling a round with unpaid members records a **missed payment** for each of them (`MemberStats.missed`, `Reputation.missed`) and costs **3 reputation points**; every paid round earns **+1**.
* Late payments are accepted until the round is settled (late, not missed).
* One contract hosts many circles, addressed by `circle_id`.

### Contract interface (`contracts/ajo`)

| Function | Auth | What it does |
| --- | --- | --- |
| `create_circle(admin, token, contribution, members, round_period_secs) -> u32` | `admin` | Validates (≥2 members, ≤50, no duplicates, amount > 0, period > 0), stores the circle, opens round 0, returns `circle_id` |
| `contribute(circle_id, member)` | `member` | Transfers exactly `contribution` of `token` from the member into the contract. Rejects non-members, double payment, and completed circles |
| `payout(circle_id) -> i128` | none (permissionless) | If everyone paid or the period ended: records misses, sends the pot to this round's recipient, advances the round or completes the circle |
| `get_circle(circle_id)` | view | Config + progress (`current_round`, `status`, `total_paid_out`) |
| `get_round(circle_id)` / `get_round_at(circle_id, round)` | view | Recipient, deadline, who paid, who missed, pot, settled |
| `get_member(circle_id, member)` | view | Contributions, missed, total contributed, amount received |
| `get_reputation(member)` | view | Circles joined/completed, on-time rounds, missed rounds, score |
| `circle_count()` | view | Number of circles |

**Events:** `circle_created`, `contributed`, `missed`, `paid_out`, `completed` (topic: event name + `circle_id`, + member/recipient where relevant).

**Errors** (typed `#[contracterror]`): `CircleNotFound`, `InvalidContribution`, `InvalidPeriod`, `TooFewMembers`, `TooManyMembers`, `DuplicateMember`, `NotMember`, `AlreadyContributed`, `RoundNotReady`, `CircleCompleted`, `RoundNotFound`.

**Design notes**
* State is updated before the outgoing token transfer (checks-effects-interactions).
* Persistent entries have their TTL extended on every write (~30 days), so an active circle never gets archived mid-way.
* The token is any Stellar Asset Contract: Circle's USDC SAC on mainnet, a test asset on testnet.
* The spec asked for `contribute(member)` / `payout()`. They take a `circle_id` as well so one deployed contract can host many circles (and the web demo can create new ones without deploying contracts).

---

## Architecture

```
contracts/ajo/          Soroban contract (Rust, soroban-sdk 30)
  src/lib.rs            entry points and business rules
  src/types.rs          Circle, RoundInfo, MemberStats, Reputation, Error
  src/storage.rs        storage keys + TTL handling
  src/events.rs         #[contractevent] definitions
  src/test.rs           19 unit tests
scripts/demo.sh         end-to-end testnet run with fresh keys (stellar CLI)
deployments/            testnet.json: contract ids + every tx hash; demo log
web/                    Vite + React + TypeScript, @stellar/stellar-sdk 17
  src/ajo.ts            chain layer: contract.Client built from on-chain spec
  src/DemoMode.tsx      no-wallet demo with in-browser throwaway testnet keys
  src/RecordedDemo.tsx  read-only view of the scripted circle
  src/WalletMode.tsx    Freighter: create / open / contribute / payout
  scripts/e2e.ts        headless testnet check of the chain layer
```

The web app has **no backend**. It reads and writes the contract straight through Soroban RPC (`https://soroban-testnet.stellar.org`). The contract interface is read from the deployed Wasm at runtime with `contract.Client.from`, so there are no generated bindings to drift out of sync.

---

## Testnet deployment

| | |
| --- | --- |
| **Ajo contract** | [`CBS5RNTWPW4X46C5FTOYTEJHXBE4CTHBYJMTUEL5G2XSS7XCEP65WHQZ`](https://stellar.expert/explorer/testnet/contract/CBS5RNTWPW4X46C5FTOYTEJHXBE4CTHBYJMTUEL5G2XSS7XCEP65WHQZ) |
| Wasm hash | `e5d4e6673d446eb01ebe748263c3780eaa5372c55d39e486ba682a7207b23349` |
| Token (scripted demo) | `TUSDC` SAC [`CDKPTFGSSC4WUAD3J43LVLXX3ZRXAIJXFZ22JB77WA6USJQF6EVDNTHD`](https://stellar.expert/explorer/testnet/contract/CDKPTFGSSC4WUAD3J43LVLXX3ZRXAIJXFZ22JB77WA6USJQF6EVDNTHD) |
| Token (web demo / wallet mode) | native XLM SAC `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` |
| Network | Stellar **testnet** (`Test SDF Network ; September 2015`) |

> **About the token:** Circle's testnet USDC needs a trustline plus their web faucet, which a script can't drive. So the scripted demo issues its own test asset **`TUSDC`** from a throwaway issuer (`GBK7MYJDXBZVTA2ZELL5EZ4YK4Q6UUB6V7FZS3J257LRCCWWL2SBNL6J`) and deploys its Stellar Asset Contract. It behaves exactly like USDC's SAC (7 decimals, trustlines, `transfer`), but **it is not Circle USDC**. The browser demo uses native test XLM so it needs no trustline and no issuer key.

### Recorded run: circle #0, 3 members, 3 rounds (2026-12-22)

`scripts/demo.sh` generated fresh keys, funded them with friendbot, and ran:

* **Round 1:** Adaeze, Bayo, Chidi each pay 10 TUSDC → **30 TUSDC to Adaeze**
* **Round 2:** all pay → **30 TUSDC to Bayo**
* **Round 3:** Bayo, having already collected, **skips**. An early `payout` is rejected (`RoundNotReady`). After the 90 s round period, Chidi triggers payout → **20 TUSDC to Chidi**, and **Bayo's missed payment is recorded on-chain** (reputation −1 vs. +3 for the others).

Members: Adaeze `GBB5RGFA47CADGWLYBCIKUEL2JRW6W53DWNNCOXRUMYJPFDKV7AR7TFJ`, Bayo `GCH4CHSETWZDLUGXYYVRZ2F5A5BAZQJDPZKURIHSDIPD5QT4R6WNK77I`, Chidi `GB5XZ4RC3QLH3DUZEJBZ7BRXQQ64XV2HXOMRP7ECXNDQF7XH5PABAVX4`.

| Step | Transaction |
| --- | --- |
| deploy ajo | [6daaea7687f977a7…](https://stellar.expert/explorer/testnet/tx/6daaea7687f977a7f13aa00e050f073123dd5696cda234fc16f3013be0bd74c2) |
| create_circle | [15afff0a70dc44be…](https://stellar.expert/explorer/testnet/tx/15afff0a70dc44be18ff9bc1507c3b42e0c17d0a517c291523a689a446f227df) |
| round 1 · contribute Adaeze | [e575074ef4b69a4e…](https://stellar.expert/explorer/testnet/tx/e575074ef4b69a4e3b210f1c784708cf00268cfc07e65c5b8b5898393f55b32e) |
| round 1 · contribute Bayo | [4280031f6cc2ce76…](https://stellar.expert/explorer/testnet/tx/4280031f6cc2ce768c55b783f8b41895553fd6d1f5a94d3236fdd9f393f4e405) |
| round 1 · contribute Chidi | [0c38d8f5ee54fef4…](https://stellar.expert/explorer/testnet/tx/0c38d8f5ee54fef4cbb6d7eff6848e83719f553b3d8e2fa1390d63ee71349135) |
| round 1 · **payout → Adaeze (30)** | [7591908435b174a7…](https://stellar.expert/explorer/testnet/tx/7591908435b174a7dea699df6055ac0f28a9bd570732141eec7f67b42fac19a1) |
| round 2 · contribute Adaeze | [95a3ffb8a594680d…](https://stellar.expert/explorer/testnet/tx/95a3ffb8a594680db4f53720f79734fe90cc51b29f14949343b570a3b277b6b6) |
| round 2 · contribute Bayo | [5338112305c0f615…](https://stellar.expert/explorer/testnet/tx/5338112305c0f61578e29d2ecabeaf02ed362ed0aec3794a4f34a6bd90b45cd5) |
| round 2 · contribute Chidi | [db0abe49f27360f7…](https://stellar.expert/explorer/testnet/tx/db0abe49f27360f7877bab0cd90400926bbf98c1efb51b6b232f67a6c90022a8) |
| round 2 · **payout → Bayo (30)** | [8776b6e0bdf0d623…](https://stellar.expert/explorer/testnet/tx/8776b6e0bdf0d623816c94c8fe1c81a2955b5b4d18a054af611b70ea238ab9c1) |
| round 3 · contribute Adaeze | [ced96d8d89a8910e…](https://stellar.expert/explorer/testnet/tx/ced96d8d89a8910e72f944c762d36b94d29dbe3f0fa751b637c9fd40a31199be) |
| round 3 · contribute Chidi | [df8129f66d854387…](https://stellar.expert/explorer/testnet/tx/df8129f66d8543874d9fc2e0885a9d7942f7c9e90ad6a85c040df38a23e29154) |
| round 3 · **payout after deadline → Chidi (20), Bayo missed** | [94505944cf4f6b34…](https://stellar.expert/explorer/testnet/tx/94505944cf4f6b34292995d8137ce115ebfd79b4667fe9308dc1bbcf70f9da7f) |

Trustline and TUSDC funding transactions, full hashes and the final on-chain state are in [`deployments/testnet.json`](deployments/testnet.json); raw CLI output is in [`deployments/testnet-demo.log`](deployments/testnet-demo.log). (The script names rounds 0–2, as the contract does; the table counts from 1.)

---

## How to run

**Prerequisites:** Node 20+ for the web app. For the contract: Rust (stable) with the `wasm32v1-none` target and [stellar-cli](https://github.com/stellar/stellar-cli/releases) ≥ 23 (built and tested with 30.1.0), plus `jq` for the demo script.

### The web app (one command)

```bash
make web          # = cd web && npm install && npm run dev
```

Open http://localhost:5173. It talks to the deployed testnet contract; no wallet or keys needed.

* **Demo mode (no wallet):** click **Start demo circle**. Your browser generates three throwaway **testnet** keys (Adaeze, Bayo, Chidi), funds them with friendbot and creates a real circle. Then use **Pay as …**, **Everyone pays** and **Trigger payout**. Each click is a real signed testnet transaction with an explorer link. Try paying for only two members, waiting out the round period, then paying out, to see a missed payment recorded. Keys stay in your browser's localStorage and only ever hold test XLM.
* **Recorded run:** read-only view of circle #0 from the scripted run above, with all its tx links.
* **Freighter wallet:** connect [Freighter](https://www.freighter.app) set to **Testnet**, fund with friendbot, create a circle with your friends' addresses (you collect first), or open any circle by id, then pay your share or trigger payout.

### Contract tests

```bash
make test         # = cargo test
```

### Full on-chain demo from scratch

```bash
make demo         # = ./scripts/demo.sh
```

Takes about 3 minutes, including the 90 s round-3 wait (`ROUND_PERIOD=60 make demo` to shorten). It generates new keys in `./.keys/` (gitignored), deploys a **new** contract and TUSDC token, runs all three rounds, and rewrites `deployments/testnet.json`, so the web app then points at your fresh deployment.

### Headless web check

```bash
make e2e          # = cd web && npm run e2e
```

Runs the web app's chain layer (`web/src/ajo.ts`) against testnet: creates a circle with fresh friendbot keys, has everyone pay, checks a double payment is rejected, pays out, checks an early payout is rejected, and reads the recorded circle.

### Other

```bash
make build        # stellar contract build → target/wasm32v1-none/release/ajo.wasm
make web-build    # type-check + production build of the web app
```

---

## Tests

`cargo test`: **19 passed, 0 failed.**

| Area | Tests |
| --- | --- |
| Creation | state is set and payout order = member order, sequential ids, rejects zero/negative amount, zero period, <2 members, >50 members, duplicates |
| Contribute | moves funds and requires **exactly** the member's auth (incl. the token-transfer sub-invocation), unsigned call fails, **double contribution rejected**, **non-member rejected**, unknown circle, insufficient balance |
| Payout | **payout before full rejected** (nobody paid; 2/3 paid one second before the deadline), happy path, `paid_out` event emitted, permissionless but only pays the scheduled recipient, after-deadline payout records missed payment + reputation, late payment accepted before settlement, empty round settles |
| Lifecycle | **3 rounds through to completion** (balances net to zero, each member collected once in order, completed circle rejects contribute/payout), circles are isolated, reputation follows a member across circles |

`npm run e2e` (web chain layer on live testnet): 9 checks passing.

---

## Done vs. mocked vs. roadmap

**Done (verifiable)**
* Soroban contract with the full circle lifecycle, missed-payment records, cross-circle reputation, events and typed errors; 19 unit tests.
* Deployed to testnet; scripted 3-member, 3-round run with real transactions (listed above).
* Web app reading live contract state and sending real signed transactions: demo mode, recorded run, Freighter wallet mode.
* Headless e2e of the web chain layer against testnet.

**Mocked / simplified (on purpose, for a testnet demo)**
* **Token:** `TUSDC` is a test asset we issued, not Circle's USDC. Demo/wallet modes use native test XLM. The contract is token-agnostic; on mainnet you'd pass Circle's USDC SAC.
* **Demo-mode keys** are generated in the browser and kept in localStorage. That's fine for throwaway testnet accounts and never acceptable for real money.
* **Membership consent:** the admin sets the member list; members accept by contributing. There is no separate on-chain "join" step yet.
* **Freighter** is integrated through `@stellar/freighter-api` (which now flags itself deprecated in favour of `@stellar/varial-sdk`). Stellar Wallets Kit (multi-wallet) is not wired in. Freighter signing was not tested end to end in this build environment, which has no browser extension; demo mode exercises the same transaction path with a keypair signer.

**Roadmap (not built, not faked)**
* **Collateral / stake:** the recorded run shows the classic ajo risk: Bayo collected early and then skipped, and Chidi got less. Next: members lock a deposit that covers their remaining contributions, slashed to make the round whole.
* **Passkey smart accounts** (WebAuthn / secp256r1 on Soroban) so members sign with their phone's fingerprint/face, no seed phrase.
* **Fee sponsorship** (fee-bump or a relayer) so members never need XLM.
* Naira on/off-ramp through a Stellar anchor (SEP-24) and real USDC.
* Join / consent flow, invite links, reminders (SMS/WhatsApp) before deadlines, and a keeper that triggers `payout` automatically.
* Reputation as a portable **savings credit score** that micro-lenders can read on-chain.
* Security review / audit before any mainnet use.

---

## License

[MIT](LICENSE) © 2026 Goodness John
