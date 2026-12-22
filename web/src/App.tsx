import { useState } from "react";
import { AJO_CONTRACT_ID, DEMO_CIRCLE_ID, EXPLORER, short } from "./ajo";
import { DemoMode } from "./DemoMode";
import { WalletMode } from "./WalletMode";
import { RecordedDemo } from "./RecordedDemo";

type Tab = "demo" | "recorded" | "wallet";

export default function App() {
  const [tab, setTab] = useState<Tab>("demo");
  return (
    <>
      <div className="testnet-banner">
        TESTNET ONLY · test XLM / test TUSDC with no real value · never use a real-money key here
      </div>
      <header>
        <h1>⭕ Ajo on Stellar</h1>
        <p className="tagline">
          A rotating savings circle (ajo · esusu · chama · tontine) where the rules, not a collector, hold the
          money. Everyone pays in each round; one member takes the whole pot, in an order fixed on-chain.
        </p>
        <p className="muted small">
          Contract{" "}
          <a href={`${EXPLORER}/contract/${AJO_CONTRACT_ID}`} target="_blank" rel="noreferrer">
            {short(AJO_CONTRACT_ID)} ↗
          </a>{" "}
          on Stellar testnet
        </p>
      </header>

      <nav className="tabs">
        <button className={tab === "demo" ? "active" : ""} onClick={() => setTab("demo")}>
          Demo mode (no wallet)
        </button>
        <button className={tab === "recorded" ? "active" : ""} onClick={() => setTab("recorded")}>
          Recorded run (circle #{DEMO_CIRCLE_ID})
        </button>
        <button className={tab === "wallet" ? "active" : ""} onClick={() => setTab("wallet")}>
          Freighter wallet
        </button>
      </nav>

      <main>
        {tab === "demo" && <DemoMode />}
        {tab === "recorded" && <RecordedDemo />}
        {tab === "wallet" && <WalletMode />}
      </main>

      <footer className="muted small">
        MIT licensed · built for Stellar Hacks: Full Orbit · source code in this repo
      </footer>
    </>
  );
}
