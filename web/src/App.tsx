import { useRef, useState } from "react";
import { AJO_CONTRACT_ID, DEMO_CIRCLE_ID, EXPLORER, short } from "./ajo";
import { DemoMode } from "./DemoMode";
import { WalletMode } from "./WalletMode";
import { RecordedDemo } from "./RecordedDemo";
import { CopyIcon, ExternalIcon, GitHubIcon, LogoMark, Wordmark } from "./icons";
import { toast, Toaster } from "./toast";

type Tab = "demo" | "recorded" | "wallet";

const REPO = "https://github.com/Goodness2007/ajo-stellar";

const STEPS = [
  {
    title: "Form a circle",
    body: "Friends agree on an amount, a round length and the payout order. The contract stores all of it on Stellar.",
  },
  {
    title: "Everyone pays in",
    body: "Each round, every member pays the same amount into the contract. Nobody holds the pot but the code.",
  },
  {
    title: "The contract pays out",
    body: "When everyone has paid, or the round time is up, the pot goes to the next person in line. Misses are recorded.",
  },
];

export default function App() {
  const [tab, setTab] = useState<Tab>("demo");
  const [autoStart, setAutoStart] = useState(0);
  const appRef = useRef<HTMLDivElement>(null);

  const tryDemo = () => {
    setTab("demo");
    setAutoStart((n) => n + 1);
    appRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const copyContract = async () => {
    try {
      await navigator.clipboard.writeText(AJO_CONTRACT_ID);
      toast("ok", "Contract ID copied");
    } catch {
      toast("err", "Couldn't copy", "Your browser blocked clipboard access. Select the ID and copy it by hand.");
    }
  };

  return (
    <>
      <div className="testnet-banner" role="note">
        <span className="testnet-dot" />
        <span>
          <b>Testnet only.</b> Test tokens with no real value<span className="tb-long">. Never use a real-money key here</span>.
        </span>
      </div>

      <header className="topbar">
        <div className="container topbar-inner">
          <a href="#top" className="brand" aria-label="Ajo on Stellar home">
            <Wordmark />
          </a>
          <nav className="topnav">
            <a href="#how">How it works</a>
            <a href="#app">Demo</a>
            <a href={REPO} target="_blank" rel="noreferrer" className="topnav-gh">
              <GitHubIcon /> <span>GitHub</span>
            </a>
          </nav>
        </div>
      </header>

      <main id="top">
        <section className="hero">
          <div className="container hero-inner">
            <div className="hero-copy">
              <div className="eyebrow eyebrow-gold">Rotating savings · ajo · esusu · chama · tontine</div>
              <h1>
                <span className="h1-line">Save together.</span> <span className="h1-line">Get paid on time.</span>{" "}
                <span className="h1-line gold">No collector to trust.</span>
              </h1>
              <p className="lede">
                Ajo is the savings circle your community already knows, run by a Soroban smart contract on Stellar. Everyone
                pays in each round, one member takes the whole pot, and the order is fixed on-chain.
              </p>
              <div className="hero-cta">
                <button className="btn btn-primary btn-lg" onClick={tryDemo}>
                  Try the live demo
                </button>
                <a className="btn btn-ghost btn-lg" href={REPO} target="_blank" rel="noreferrer">
                  <GitHubIcon /> View source
                </a>
              </div>
              <p className="muted small hero-note">Runs on Stellar testnet with real signed transactions. No wallet needed for the demo.</p>
            </div>
            <div className="hero-art" aria-hidden="true">
              <HeroRing />
            </div>
          </div>
        </section>

        <section className="how" id="how">
          <div className="container">
            <div className="eyebrow">How it works</div>
            <h2 className="section-title">Three steps, enforced by code</h2>
            <ol className="steps">
              {STEPS.map((s, i) => (
                <li key={s.title} className="step">
                  <span className="step-n">{i + 1}</span>
                  <h3>{s.title}</h3>
                  <p>{s.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="app-section" id="app" ref={appRef}>
          <div className="container">
            <div className="app-head">
              <div>
                <div className="eyebrow">Live on testnet</div>
                <h2 className="section-title">Run a circle</h2>
              </div>
              <div className="segmented" role="tablist">
                <button role="tab" aria-selected={tab === "demo"} className={tab === "demo" ? "active" : ""} onClick={() => setTab("demo")}>
                  Demo mode
                </button>
                <button role="tab" aria-selected={tab === "recorded"} className={tab === "recorded" ? "active" : ""} onClick={() => setTab("recorded")}>
                  Recorded run <span className="seg-sub">#{DEMO_CIRCLE_ID}</span>
                </button>
                <button role="tab" aria-selected={tab === "wallet"} className={tab === "wallet" ? "active" : ""} onClick={() => setTab("wallet")}>
                  Freighter
                </button>
              </div>
            </div>

            <div className="app-body">
              {/* Keep demo mounted so its session and activity survive tab switches. */}
              <div hidden={tab !== "demo"}>
                <DemoMode autoStart={autoStart} />
              </div>
              {tab === "recorded" && <RecordedDemo />}
              {tab === "wallet" && <WalletMode />}
            </div>
          </div>
        </section>
      </main>

      <footer className="footer">
        <div className="container footer-inner">
          <div className="footer-brand">
            <LogoMark size={22} />
            <span>
              <b>Ajo on Stellar</b> · Built for Stellar Hacks: Full Orbit
            </span>
          </div>
          <div className="footer-contract">
            <span className="muted small">Contract (testnet)</span>
            <code title={AJO_CONTRACT_ID}>{short(AJO_CONTRACT_ID)}</code>
            <button className="icon-btn" onClick={copyContract} aria-label="Copy contract ID" title="Copy contract ID">
              <CopyIcon />
            </button>
            <a className="icon-btn" href={`${EXPLORER}/contract/${AJO_CONTRACT_ID}`} target="_blank" rel="noreferrer" aria-label="View contract on stellar.expert">
              <ExternalIcon />
            </a>
          </div>
          <div className="footer-links">
            <a href={REPO} target="_blank" rel="noreferrer">
              <GitHubIcon /> GitHub
            </a>
            <span className="muted small">MIT licensed</span>
          </div>
        </div>
      </footer>
      <Toaster />
    </>
  );
}

/** Decorative ring for the hero: six members, one collecting. */
function HeroRing() {
  const names = ["Adaeze", "Bayo", "Chidi", "Dami", "Efe", "Funmi"];
  const C = 200;
  const R = 140;
  return (
    <svg viewBox="0 0 400 400" className="hero-ring">
      <defs>
        <radialGradient id="heroGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="var(--gold)" stopOpacity=".22" />
          <stop offset="70%" stopColor="var(--gold)" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx={C} cy={C} r={190} fill="url(#heroGlow)" />
      <circle cx={C} cy={C} r={R} fill="none" stroke="var(--line-strong)" strokeWidth="2" />
      <circle cx={C} cy={C} r={R} fill="none" stroke="var(--emerald)" strokeWidth="3" strokeLinecap="round" strokeDasharray={`${2 * Math.PI * R * 0.66} 2000`} transform={`rotate(-90 ${C} ${C})`} />
      <text x={C} y={C - 8} textAnchor="middle" className="ring-k">
        in the pot
      </text>
      <text x={C} y={C + 26} textAnchor="middle" className="ring-v" style={{ fontSize: 40 }}>
        60 XLM
      </text>
      {names.map((n, i) => {
        const a = -Math.PI / 2 + (i * 2 * Math.PI) / names.length;
        const x = C + R * Math.cos(a);
        const y = C + R * Math.sin(a);
        const cls = i === 0 ? "node-rec" : i < 4 ? "node-paid" : "node-due";
        return (
          <g key={n} className={`node ${cls}`}>
            {i === 0 && <circle cx={x} cy={y} r={36} className="node-halo" />}
            <circle cx={x} cy={y} r={28} className="node-disc" />
            <text x={x} y={y + 9} textAnchor="middle" className="node-initial" style={{ fontSize: 24 }}>
              {n[0]}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
