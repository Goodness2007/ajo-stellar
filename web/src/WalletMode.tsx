/**
 * Wallet mode: use your own Freighter wallet (set to TESTNET).
 *
 * Create a circle (you are the admin and the first member by default), open
 * any existing circle by id, pay your contribution and trigger payouts. The
 * transaction is signed in Freighter; this app never sees your key.
 */
import { useState } from "react";
import * as freighter from "@stellar/freighter-api";
import { StrKey } from "@stellar/stellar-sdk";
import {
  contribute,
  createCircle,
  explainError,
  friendbot,
  fromUnits,
  NETWORK_PASSPHRASE,
  payout,
  short,
  toUnits,
  XLM_SAC,
  type Signer,
} from "./ajo";
import { ActivityLog, useActivity } from "./ActivityLog";
import { CircleSkeleton, CircleView } from "./CircleView";
import { useCircle } from "./useCircle";

/** Wrap Freighter as an SDK signer for `address`. */
function freighterSigner(address: string): Signer {
  return {
    publicKey: address,
    signTransaction: async (xdr, opts) => {
      const res = await freighter.signTransaction(xdr, {
        networkPassphrase: opts?.networkPassphrase ?? NETWORK_PASSPHRASE,
        address,
      });
      if (res.error) throw new Error(res.error.message ?? "Freighter refused to sign");
      return { signedTxXdr: res.signedTxXdr, signerAddress: res.signerAddress };
    },
  };
}

export function WalletMode() {
  const [address, setAddress] = useState<string | null>(null);
  const [circleId, setCircleId] = useState<number | null>(null);
  const [openId, setOpenId] = useState("");
  const [others, setOthers] = useState("");
  const [amount, setAmount] = useState("10");
  const [period, setPeriod] = useState(300);
  const [busy, setBusy] = useState<string | null>(null);
  const { entries, log } = useActivity();
  const { state, refresh } = useCircle(circleId);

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

  const connect = () =>
    step("Connect", async () => {
      const c = await freighter.isConnected();
      if (!c.isConnected) throw new Error("We couldn't find Freighter in this browser. Install it from freighter.app, or try Demo mode instead.");
      const net = await freighter.getNetworkDetails();
      if (net.networkPassphrase && net.networkPassphrase !== NETWORK_PASSPHRASE)
        throw new Error(`Freighter is set to ${net.network}. Switch it to Testnet in Freighter's settings, then connect again.`);
      const r = await freighter.requestAccess();
      if (r.error || !r.address) throw new Error(r.error?.message ?? "Access denied");
      setAddress(r.address);
      log(`Connected ${short(r.address)}`, "ok");
    });

  if (!address) {
    return (
      <>
        <section className="card setup-simple">
          <div className="eyebrow">Freighter · testnet</div>
          <h3>Use your own wallet</h3>
          <p>
            Connect <a href="https://www.freighter.app" target="_blank" rel="noreferrer">Freighter</a> set to{" "}
            <b>Testnet</b>. Circles here save in test XLM, so any friendbot-funded testnet account can join.
          </p>
          <p className="muted small">Transactions are signed inside Freighter. This app never sees your key.</p>
          <button className="btn btn-primary" disabled={!!busy} onClick={connect}>
            {busy ? <><span className="spinner" /> Connecting…</> : "Connect Freighter"}
          </button>
        </section>
        <ActivityLog entries={entries} />
      </>
    );
  }

  const me = freighterSigner(address);
  const isMember = !!state?.circle.members.includes(address);
  const paid = !!state?.round.paid.includes(address);
  const done = state?.circle.status.tag === "Completed";

  return (
    <>
      <section className="card">
        <p className="connected">
          <span className="dot-ok" /> Connected as <code>{short(address)}</code>{" "}
          <button
            className="btn btn-ghost btn-sm"
            disabled={!!busy}
            onClick={() =>
              step("Friendbot", async () => {
                await friendbot(address);
                log("Requested 10,000 test XLM from friendbot", "ok");
              })
            }
          >
            Fund with friendbot
          </button>
        </p>
        <div className="grid2">
          <div>
            <h3>Create a circle</h3>
            <p className="muted small">You are member #1 (you collect first). Add the others in payout order.</p>
            <label>
              Other members' G… addresses, one per line
              <textarea rows={3} value={others} onChange={(e) => setOthers(e.target.value)} />
            </label>
            <div className="form-row">
              <label>
                XLM per round
                <input value={amount} onChange={(e) => setAmount(e.target.value)} />
              </label>
              <label>
                Round period (s)
                <input type="number" value={period} onChange={(e) => setPeriod(Number(e.target.value))} />
              </label>
            </div>
            <button
              className="btn btn-primary"
              disabled={!!busy}
              onClick={() =>
                step("Create circle", async () => {
                  const rest = others.split(/\s+/).filter(Boolean);
                  const bad = rest.find((a) => !StrKey.isValidEd25519PublicKey(a));
                  if (bad) throw new Error(`Not a valid Stellar address: ${bad}`);
                  const { hash, result } = await createCircle(me, {
                    token: XLM_SAC,
                    contribution: toUnits(amount),
                    members: [address, ...rest],
                    roundPeriodSecs: period,
                  });
                  log(`Created circle #${result} with ${rest.length + 1} members`, "ok", hash, `Circle #${result} is live`);
                  setCircleId(result);
                })
              }
            >
              Create circle
            </button>
          </div>
          <div>
            <h3>Open a circle</h3>
            <div className="form-row">
              <label>
                Circle id
                <input value={openId} onChange={(e) => setOpenId(e.target.value)} placeholder="0" />
              </label>
              <button className="btn btn-secondary" disabled={!openId} onClick={() => setCircleId(Number(openId))}>
                Open
              </button>
            </div>
          </div>
        </div>
      </section>

      {circleId !== null && !state && <CircleSkeleton label={`Reading circle #${circleId} from testnet…`} />}
      {state && (
        <section className="card controls">
          <div className="controls-buttons">
          <button
            className="btn btn-primary"
            disabled={!!busy || !isMember || paid || done}
            onClick={() =>
              step("Contribute", async () => {
                const { hash } = await contribute(me, state.circle.id);
                log(`You paid ${fromUnits(state.circle.contribution)} into circle #${state.circle.id}`, "ok", hash);
              })
            }
          >
            {isMember ? (paid ? "You've paid this round" : "Pay my contribution") : "Not a member"}
          </button>
          <button
            className="btn btn-gold-outline"
            disabled={!!busy || done}
            onClick={() =>
              step("Payout", async () => {
                const { hash, result } = await payout(me, state.circle.id);
                log(`Payout of ${fromUnits(BigInt(result))} sent to ${short(state.round.recipient)}`, "ok", hash);
              })
            }
          >
            Trigger payout
          </button>
          {busy && (
            <span className="busy">
              <span className="spinner" /> {busy}…
            </span>
          )}
          </div>
        </section>
      )}
      {state && <CircleView state={state} names={{ [address]: "You" }} />}
      <ActivityLog entries={entries} />
    </>
  );
}
