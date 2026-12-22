/** Read-only view of one circle: round, pot, recipient, and every member's record. */
import { useEffect, useState } from "react";
import { EXPLORER, fromUnits, short, tokenSymbol, AJO_CONTRACT_ID } from "./ajo";
import type { CircleState } from "./useCircle";

interface Props {
  state: CircleState;
  /** Optional display names for addresses (demo personas). */
  names?: Record<string, string>;
  /** Optional per-member action (e.g. "Pay as Adaeze") rendered in the table. */
  memberAction?: (address: string) => React.ReactNode;
}

function useCountdown(deadline: number, ledgerNow: number) {
  // Interpolate between polls using the local clock, anchored to ledger time.
  const [offset] = useState(() => ledgerNow - Date.now() / 1000);
  const [now, setNow] = useState(Date.now() / 1000 + offset);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() / 1000 + offset), 1000);
    return () => clearInterval(t);
  }, [offset]);
  return Math.max(0, Math.round(deadline - now));
}

export function CircleView({ state, names = {}, memberAction }: Props) {
  const { circle, round, members } = state;
  const sym = tokenSymbol(circle.token);
  const done = circle.status.tag === "Completed";
  const n = circle.members.length;
  const left = useCountdown(Number(round.deadline), state.now);
  const label = (a: string) => names[a] ?? short(a);
  const everyonePaid = round.paid.length === n;

  return (
    <div className="card">
      <div className="circle-head">
        <div>
          <h2>
            Circle #{circle.id} <span className={`pill ${done ? "done" : "live"}`}>{circle.status.tag}</span>
          </h2>
          <p className="muted">
            {fromUnits(circle.contribution)} {sym} per member per round · {n} members · {n} rounds ·{" "}
            {String(circle.round_period_secs)}s round period ·{" "}
            <a href={`${EXPLORER}/contract/${AJO_CONTRACT_ID}`} target="_blank" rel="noreferrer">
              contract ↗
            </a>
          </p>
        </div>
      </div>

      <div className="stats">
        <div>
          <span className="k">Round</span>
          <span className="v">
            {round.round + 1} / {n}
          </span>
        </div>
        <div>
          <span className="k">{done ? "Last recipient" : "This round's recipient"}</span>
          <span className="v">{label(round.recipient)}</span>
        </div>
        <div>
          <span className="k">Pot</span>
          <span className="v">
            {fromUnits(done ? round.paid_out : round.pot)} {sym}
          </span>
        </div>
        <div>
          <span className="k">{done ? "Total paid out" : "Payout"}</span>
          <span className="v">
            {done
              ? `${fromUnits(circle.total_paid_out)} ${sym}`
              : everyonePaid
                ? "ready: all paid"
                : left > 0
                  ? `in ${left}s or when all pay`
                  : "ready: period ended"}
          </span>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>Member</th>
            <th>This round</th>
            <th>Paid rounds</th>
            <th>Missed</th>
            <th>Received</th>
            <th>Balance</th>
            <th title="Contract-wide: +1 per paid round, -3 per missed one">Reputation</th>
            {memberAction && <th />}
          </tr>
        </thead>
        <tbody>
          {members.map((m, i) => {
            const paid = round.paid.includes(m.address);
            return (
              <tr key={m.address} className={m.address === round.recipient && !done ? "recipient" : ""}>
                <td>{i + 1}</td>
                <td>
                  <a href={`${EXPLORER}/account/${m.address}`} target="_blank" rel="noreferrer">
                    {label(m.address)}
                  </a>
                  {i < circle.current_round || (done && i <= circle.current_round) ? " ✅ collected" : ""}
                  {m.address === round.recipient && !done ? " ⭐ collects now" : ""}
                </td>
                <td>{done ? "-" : paid ? <span className="ok">paid</span> : <span className="warn">not yet</span>}</td>
                <td>{m.stats.contributions}</td>
                <td className={m.stats.missed ? "bad" : ""}>{m.stats.missed}</td>
                <td>{m.stats.received ? `${fromUnits(m.stats.received)} ${sym}` : "-"}</td>
                <td>{m.balance === null ? "?" : `${fromUnits(m.balance, 2)} ${sym}`}</td>
                <td className={m.reputation.score < 0 ? "bad" : ""}>
                  {m.reputation.score} <span className="muted">({m.reputation.on_time}✓ {m.reputation.missed}✗)</span>
                </td>
                {memberAction && <td>{memberAction(m.address)}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
