/**
 * Demo mode: click through a full circle without a wallet.
 *
 * The browser generates three throwaway TESTNET keypairs (Adaeze, Bayo,
 * Chidi), funds them with friendbot, and creates a real circle on the
 * deployed contract that saves in native test XLM (no trustlines needed).
 * Every button sends a real, signed testnet transaction. Keys are kept in
 * this browser's localStorage only; nothing secret is committed to the repo.
 */
import { useEffect, useRef, useState } from "react";
import { Keypair } from "@stellar/stellar-sdk";
import {
  contribute,
  createCircle,
  explainError,
  friendbot,
  fromUnits,
  keypairSigner,
  payout,
  toUnits,
  XLM_SAC,
  type Signer,
} from "./ajo";
import { ActivityLog, useActivity } from "./ActivityLog";
import { CircleSkeleton, CircleView } from "./CircleView";
import { useCircle } from "./useCircle";

const PERSONAS = ["Adaeze", "Bayo", "Chidi"];
const STORAGE_KEY = "ajo-demo-v1";

interface DemoSession {
  circleId: number;
  /** Testnet-only secrets, in payout order. */
  secrets: string[];
}

function loadSession(): DemoSession | null {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
  } catch {
    return null;
  }
}

export function DemoMode({ autoStart = 0 }: { autoStart?: number }) {
  const [session, setSession] = useState<DemoSession | null>(loadSession);
  const [busy, setBusy] = useState<string | null>(null);
  const [period, setPeriod] = useState(60);
  const [amount, setAmount] = useState("10");
  const { entries, log } = useActivity();
  const { state, refresh } = useCircle(session?.circleId ?? null);

  const signers: Signer[] = session ? session.secrets.map((s) => keypairSigner(Keypair.fromSecret(s))) : [];
  const names = Object.fromEntries(signers.map((s, i) => [s.publicKey, PERSONAS[i]]));
  const done = state?.circle.status.tag === "Completed";

  /** Run one step with a busy flag and log any error in plain words. */
  async function step(label: string, fn: () => Promise<void>) {
    setBusy(label);
    try {
      await fn();
      await refresh();
    } catch (e) {
      log(explainError(e), "err", undefined, `${label} didn't go through`);
    } finally {
      setBusy(null);
    }
  }

  const start = () =>
    step("Start demo", async () => {
      const kps = PERSONAS.map(() => Keypair.random());
      log("Generated 3 throwaway testnet keys. Funding them with friendbot…");
      await Promise.all(kps.map((k) => friendbot(k.publicKey())));
      log("Funded Adaeze, Bayo and Chidi with 10,000 test XLM each", "info");
      const admin = keypairSigner(kps[0]);
      const { hash, result: circleId } = await createCircle(admin, {
        token: XLM_SAC,
        contribution: toUnits(amount),
        members: kps.map((k) => k.publicKey()),
        roundPeriodSecs: period,
      });
      log(`Created circle #${circleId}: ${amount} XLM per round, ${period}s rounds, order Adaeze → Bayo → Chidi`, "ok", hash, `Circle #${circleId} is live`);
      const s = { circleId, secrets: kps.map((k) => k.secret()) };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
      setSession(s);
    });

  const pay = (i: number) =>
    step(`${PERSONAS[i]} pays`, async () => {
      const { hash } = await contribute(signers[i], session!.circleId);
      log(`${PERSONAS[i]} paid ${amount} XLM into the circle`, "ok", hash, `${PERSONAS[i]} paid ${amount} XLM`);
    });

  const settle = () =>
    step("Payout", async () => {
      // Payout is permissionless; we just need some account to pay the fee.
      const { hash, result } = await payout(signers[0], session!.circleId);
      const who = state ? names[state.round.recipient] : "recipient";
      log(`The contract paid ${fromUnits(BigInt(result))} XLM to ${who}`, "ok", hash, `Payout sent to ${who}`);
    });

  const reset = () => {
    localStorage.removeItem(STORAGE_KEY);
    setSession(null);
  };

  // The hero's "Try the live demo" button bumps `autoStart` to start a circle.
  const lastAuto = useRef(autoStart);
  useEffect(() => {
    if (autoStart === lastAuto.current) return;
    lastAuto.current = autoStart;
    if (!session && !busy) start();
  }, [autoStart]);

  if (!session) {
    return (
      <>
        <section className="card setup">
          <div className="setup-copy">
            <div className="eyebrow">Demo mode · no wallet needed</div>
            <h3>Start a real circle in one click</h3>
            <p>
              We create three throwaway <b>testnet</b> members in your browser (Adaeze, Bayo and Chidi), fund them from
              friendbot and open a real circle on the deployed contract. Every button after that sends a real, signed
              testnet transaction you can inspect on the explorer.
            </p>
            <ul className="personas">
              {PERSONAS.map((p, i) => (
                <li key={p}>
                  <span className={`avatar ${i === 0 ? "avatar-gold" : ""}`}>{p[0]}</span>
                  <span>
                    <b>{p}</b>
                    <span className="muted small">Collects in round {i + 1}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <div className="setup-form">
            <label>
              Contribution per round
              <span className="input-suffix">
                <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
                <span>XLM</span>
              </span>
            </label>
            <label>
              Round length
              <span className="input-suffix">
                <input type="number" min={10} value={period} onChange={(e) => setPeriod(Number(e.target.value))} />
                <span>seconds</span>
              </span>
            </label>
            <button className="btn btn-primary btn-lg" disabled={!!busy} onClick={start}>
              {busy ? (
                <>
                  <span className="spinner" /> Setting up on testnet… (≈20s)
                </>
              ) : (
                "Start demo circle"
              )}
            </button>
            <p className="muted small">Saves in test XLM so nobody needs a trustline. The contract works the same with USDC.</p>
          </div>
        </section>
        {busy && <CircleSkeleton label="Funding members and creating your circle on testnet…" />}
        <ActivityLog entries={entries} />
      </>
    );
  }

  return (
    <>
      <section className="card controls">
        <div className="controls-buttons">
          <button
            className="btn btn-primary"
            disabled={!!busy || done || !state}
            onClick={() =>
              step("Everyone pays", async () => {
                for (let i = 0; i < signers.length; i++) {
                  if (state?.round.paid.includes(signers[i].publicKey)) continue;
                  const { hash } = await contribute(signers[i], session.circleId);
                  log(`${PERSONAS[i]} paid ${amount} XLM into the circle`, "ok", hash, `${PERSONAS[i]} paid ${amount} XLM`);
                }
              })
            }
          >
            Everyone pays
          </button>
          <button className="btn btn-gold-outline" disabled={!!busy || done || !state} onClick={settle}>
            Trigger payout
          </button>
          <button className="btn btn-ghost" disabled={!!busy} onClick={reset}>
            New demo circle
          </button>
          {busy && (
            <span className="busy">
              <span className="spinner" /> {busy}… testnet takes about 5s per transaction
            </span>
          )}
        </div>
        <details className="hint" open>
          <summary>Things to try</summary>
          <ol>
            <li>
              <b>Early payout:</b> pay for one or two members, then press <i>Trigger payout</i>. The contract refuses.
            </li>
            <li>
              <b>Missed payment:</b> skip someone and wait for the round clock to run out, then trigger the payout. The miss
              is written on-chain and costs that member reputation.
            </li>
            <li>
              <b>Full round:</b> everyone pays and the pot goes straight to whoever is next in line.
            </li>
          </ol>
        </details>
      </section>
      {!state && <CircleSkeleton label={`Reading circle #${session.circleId} from testnet…`} />}
      {state && (
        <CircleView
          state={state}
          names={names}
          memberAction={(addr) => {
            const i = signers.findIndex((s) => s.publicKey === addr);
            const paid = state.round.paid.includes(addr);
            return (
              <button className={`btn btn-sm ${paid ? "btn-paid" : "btn-secondary"}`} disabled={!!busy || done || paid} onClick={() => pay(i)}>
                {paid ? "Paid" : `Pay as ${PERSONAS[i]}`}
              </button>
            );
          }}
        />
      )}
      <ActivityLog entries={entries} />
    </>
  );
}
