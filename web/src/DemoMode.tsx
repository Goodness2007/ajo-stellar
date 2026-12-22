/**
 * Demo mode: click through a full circle without a wallet.
 *
 * The browser generates three throwaway TESTNET keypairs (Adaeze, Bayo,
 * Chidi), funds them with friendbot, and creates a real circle on the
 * deployed contract that saves in native test XLM (no trustlines needed).
 * Every button sends a real, signed testnet transaction. Keys are kept in
 * this browser's localStorage only; nothing secret is committed to the repo.
 */
import { useState } from "react";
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
import { CircleView } from "./CircleView";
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

export function DemoMode() {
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
      log(`${label} failed: ${explainError(e)}`, "err");
    } finally {
      setBusy(null);
    }
  }

  const start = () =>
    step("Start demo", async () => {
      const kps = PERSONAS.map(() => Keypair.random());
      log("Generated 3 throwaway testnet keys. Funding them with friendbot…");
      await Promise.all(kps.map((k) => friendbot(k.publicKey())));
      log("Funded Adaeze, Bayo and Chidi with 10,000 test XLM each", "ok");
      const admin = keypairSigner(kps[0]);
      const { hash, result: circleId } = await createCircle(admin, {
        token: XLM_SAC,
        contribution: toUnits(amount),
        members: kps.map((k) => k.publicKey()),
        roundPeriodSecs: period,
      });
      log(`Created circle #${circleId}: ${amount} XLM per round, ${period}s rounds, order Adaeze → Bayo → Chidi`, "ok", hash);
      const s = { circleId, secrets: kps.map((k) => k.secret()) };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
      setSession(s);
    });

  const pay = (i: number) =>
    step(`${PERSONAS[i]} pays`, async () => {
      const { hash } = await contribute(signers[i], session!.circleId);
      log(`${PERSONAS[i]} paid ${amount} XLM into the circle`, "ok", hash);
    });

  const settle = () =>
    step("Payout", async () => {
      // Payout is permissionless; we just need some account to pay the fee.
      const { hash, result } = await payout(signers[0], session!.circleId);
      const who = state ? names[state.round.recipient] : "recipient";
      log(`Payout: ${fromUnits(BigInt(result))} XLM sent to ${who}`, "ok", hash);
    });

  const reset = () => {
    localStorage.removeItem(STORAGE_KEY);
    setSession(null);
  };

  if (!session) {
    return (
      <>
        <div className="card">
          <h3>Try a circle in one click</h3>
          <p>
            This creates three throwaway <b>testnet</b> members in your browser, funds them with friendbot and opens a
            real circle on the deployed contract. Each button below then sends a real signed testnet transaction. It
            saves in test XLM so nobody needs a trustline; the contract works the same with USDC.
          </p>
          <div className="form-row">
            <label>
              Contribution (XLM)
              <input value={amount} onChange={(e) => setAmount(e.target.value)} />
            </label>
            <label>
              Round period (seconds)
              <input type="number" min={10} value={period} onChange={(e) => setPeriod(Number(e.target.value))} />
            </label>
            <button className="primary" disabled={!!busy} onClick={start}>
              {busy ? "Setting up… (≈20s)" : "Start demo circle"}
            </button>
          </div>
        </div>
        <ActivityLog entries={entries} />
      </>
    );
  }

  return (
    <>
      <div className="card actions">
        <button
          className="primary"
          disabled={!!busy || done || !state}
          onClick={() =>
            step("Everyone pays", async () => {
              for (let i = 0; i < signers.length; i++) {
                if (state?.round.paid.includes(signers[i].publicKey)) continue;
                const { hash } = await contribute(signers[i], session.circleId);
                log(`${PERSONAS[i]} paid ${amount} XLM`, "ok", hash);
              }
            })
          }
        >
          Everyone pays
        </button>
        <button className="primary" disabled={!!busy || done || !state} onClick={settle}>
          Trigger payout
        </button>
        <button disabled={!!busy} onClick={reset}>
          New demo circle
        </button>
        {busy && <span className="muted">⏳ {busy}… (testnet takes ~5s per transaction)</span>}
        <p className="muted small">
          Try skipping someone: pay for two members only, wait for the round period, then trigger payout. The
          missed payment is recorded on-chain and hits that member's reputation. Payout before everyone paid and
          before the period ends is rejected by the contract.
        </p>
      </div>
      {!state && <div className="card muted">Reading circle #{session.circleId} from testnet…</div>}
      {state && (
        <CircleView
          state={state}
          names={names}
          memberAction={(addr) => {
            const i = signers.findIndex((s) => s.publicKey === addr);
            const paid = state.round.paid.includes(addr);
            return (
              <button disabled={!!busy || done || paid} onClick={() => pay(i)}>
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
