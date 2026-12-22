/** Read-only view of one circle: a ring of members, the round clock, the pot and every member's record. */
import { useEffect, useState } from "react";
import { EXPLORER, fromUnits, short, tokenSymbol, AJO_CONTRACT_ID } from "./ajo";
import type { CircleState, MemberView } from "./useCircle";
import { ExternalIcon } from "./icons";

interface Props {
  state: CircleState;
  /** Optional display names for addresses (demo personas). */
  names?: Record<string, string>;
  /** Optional per-member action (e.g. "Pay as Adaeze"). */
  memberAction?: (address: string) => React.ReactNode;
}

function useCountdown(deadline: number, ledgerNow: number) {
  // Interpolate between polls using the local clock, anchored to ledger time.
  const [offset, setOffset] = useState(() => ledgerNow - Date.now() / 1000);
  useEffect(() => setOffset(ledgerNow - Date.now() / 1000), [ledgerNow]);
  const [now, setNow] = useState(Date.now() / 1000 + offset);
  useEffect(() => {
    setNow(Date.now() / 1000 + offset);
    const t = setInterval(() => setNow(Date.now() / 1000 + offset), 500);
    return () => clearInterval(t);
  }, [offset]);
  return Math.max(0, Math.round(deadline - now));
}

const fmtSecs = (s: number) =>
  s >= 60 ? (s % 60 ? `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s` : `${s / 60} min`) : `${s}s`;
const initials = (name: string) => (/^[A-Z]/i.test(name) && !name.includes("…") ? name.slice(0, 1).toUpperCase() : name.slice(0, 2));

type MState = "collected" | "recipient" | "paid" | "due" | "late" | "done";

export function CircleView({ state, names = {}, memberAction }: Props) {
  const { circle, round, members } = state;
  const sym = tokenSymbol(circle.token);
  const done = circle.status.tag === "Completed";
  const n = circle.members.length;
  const period = Number(circle.round_period_secs);
  const left = useCountdown(Number(round.deadline), state.now);
  const label = (a: string) => names[a] ?? short(a);
  const everyonePaid = round.paid.length === n;
  const elapsedPct = done ? 100 : Math.min(100, Math.max(0, ((period - left) / period) * 100));

  const status = (m: MemberView): MState => {
    if (done) return "done";
    const paid = round.paid.includes(m.address);
    if (paid) return "paid";
    return left === 0 ? "late" : "due";
  };
  const collected = (i: number) => i < circle.current_round || (done && i <= circle.current_round);
  const isRecipient = (a: string) => a === round.recipient && !done;

  let readiness: { tone: string; text: string };
  if (done) readiness = { tone: "muted", text: `All ${n} rounds complete · ${fromUnits(circle.total_paid_out)} ${sym} paid out in total` };
  else if (everyonePaid) readiness = { tone: "ok", text: "Everyone has paid. The payout is ready to send." };
  else if (left === 0)
    readiness = { tone: "warn", text: "Round time is up. Anyone can trigger the payout; unpaid members are marked as missed." };
  else readiness = { tone: "muted", text: `${n - round.paid.length} of ${n} still to pay · payout unlocks when everyone pays or the clock runs out` };

  return (
    <section className="card circle">
      <div className="circle-head">
        <div>
          <div className="eyebrow">Savings circle</div>
          <h2>
            Circle #{circle.id}
            <span className={`pill ${done ? "pill-done" : "pill-live"}`}>{done ? "Completed" : "Active"}</span>
          </h2>
        </div>
        <div className="chips">
          <span className="chip">
            <b>{fromUnits(circle.contribution)} {sym}</b> each, per round
          </span>
          <span className="chip">{n} members</span>
          <span className="chip">{fmtSecs(period)} rounds</span>
          <a className="chip chip-link" href={`${EXPLORER}/contract/${AJO_CONTRACT_ID}`} target="_blank" rel="noreferrer">
            Contract <ExternalIcon />
          </a>
        </div>
      </div>

      <div className="circle-body">
        <Ring state={state} label={label} status={status} collected={collected} />

        <div className="circle-side">
          <div className="stat-grid">
            <div className="stat">
              <span className="k">Round</span>
              <span className="v">
                {round.round + 1}
                <span className="of"> / {n}</span>
              </span>
            </div>
            <div className="stat">
              <span className="k">{done ? "Last pot" : "In the pot"}</span>
              <span className="v">
                {fromUnits(done ? round.paid_out : round.pot)} <span className="of">{sym}</span>
              </span>
            </div>
            <div className="stat stat-wide recipient-stat">
              <span className="k">{done ? "Last to collect" : "Collects this round"}</span>
              <span className="v">
                <span className="avatar avatar-gold">{initials(label(round.recipient))}</span>
                {label(round.recipient)}
              </span>
            </div>
          </div>

          <div className="clock">
            <div className="clock-row">
              <span className="k">{done ? "Circle finished" : "Round clock"}</span>
              <span className="clock-left">{done ? "—" : left > 0 ? `${fmtSecs(left)} left` : "Time's up"}</span>
            </div>
            <div className="bar" role="progressbar" aria-valuenow={Math.round(elapsedPct)} aria-valuemin={0} aria-valuemax={100}>
              <div className={`bar-fill ${done ? "bar-done" : left === 0 ? "bar-ended" : ""}`} style={{ width: `${elapsedPct}%` }} />
            </div>
            <p className={`readiness ${readiness.tone}`}>{readiness.text}</p>
          </div>
        </div>
      </div>

      <div className="members-head">
        <h3>Members</h3>
        <span className="muted small">Payout order is fixed on-chain · reputation: +1 per round paid, −3 per missed round</span>
      </div>

      {/* Desktop: table */}
      <div className="table-wrap">
        <table className="members-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Member</th>
              <th>This round</th>
              <th className="num">Paid</th>
              <th className="num">Missed</th>
              <th className="num">Received</th>
              <th className="num">Balance</th>
              <th className="num" title="Contract-wide: +1 per paid round, -3 per missed one">
                Reputation
              </th>
              {memberAction && <th />}
            </tr>
          </thead>
          <tbody>
            {members.map((m, i) => (
              <tr key={m.address} className={isRecipient(m.address) ? "is-recipient" : ""}>
                <td className="muted">{i + 1}</td>
                <td>
                  <MemberName m={m} name={label(m.address)} gold={isRecipient(m.address)} collected={collected(i)} />
                </td>
                <td>
                  <StatusChip s={status(m)} />
                </td>
                <td className="num">{m.stats.contributions}</td>
                <td className={`num ${m.stats.missed ? "bad" : ""}`}>{m.stats.missed}</td>
                <td className="num">{m.stats.received ? `${fromUnits(m.stats.received)} ${sym}` : "—"}</td>
                <td className="num">{m.balance === null ? "—" : `${fromUnits(m.balance, 2)} ${sym}`}</td>
                <td className="num">
                  <Rep m={m} />
                </td>
                {memberAction && <td className="action-cell">{memberAction(m.address)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile: cards */}
      <div className="member-cards">
        {members.map((m, i) => (
          <div key={m.address} className={`member-card ${isRecipient(m.address) ? "is-recipient" : ""}`}>
            <div className="member-card-top">
              <MemberName m={m} name={label(m.address)} gold={isRecipient(m.address)} collected={collected(i)} order={i + 1} />
              <StatusChip s={status(m)} />
            </div>
            <dl className="member-stats">
              <div>
                <dt>Paid</dt>
                <dd>{m.stats.contributions}</dd>
              </div>
              <div>
                <dt>Missed</dt>
                <dd className={m.stats.missed ? "bad" : ""}>{m.stats.missed}</dd>
              </div>
              <div>
                <dt>Received</dt>
                <dd>{m.stats.received ? `${fromUnits(m.stats.received)}` : "—"}</dd>
              </div>
              <div>
                <dt>Reputation</dt>
                <dd>
                  <Rep m={m} />
                </dd>
              </div>
            </dl>
            <div className="member-card-foot">
              <span className="muted small">Balance {m.balance === null ? "—" : `${fromUnits(m.balance, 2)} ${sym}`}</span>
              {memberAction && memberAction(m.address)}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function MemberName({ m, name, gold, collected, order }: { m: MemberView; name: string; gold: boolean; collected: boolean; order?: number }) {
  return (
    <span className="member-name">
      <span className={`avatar ${gold ? "avatar-gold" : collected ? "avatar-collected" : ""}`}>{initials(name)}</span>
      <span>
        <a href={`${EXPLORER}/account/${m.address}`} target="_blank" rel="noreferrer" className="name-link">
          {order ? `${order}. ` : ""}
          {name}
        </a>
        <span className="member-sub">
          {short(m.address)}
          {gold && <span className="tag tag-gold">Collects now</span>}
          {collected && <span className="tag tag-collected">Collected</span>}
        </span>
      </span>
    </span>
  );
}

function StatusChip({ s }: { s: MState }) {
  const map: Record<MState, [string, string]> = {
    paid: ["status-paid", "Paid"],
    due: ["status-due", "Not yet"],
    late: ["status-late", "Late"],
    done: ["status-done", "Finished"],
    collected: ["status-done", "Collected"],
    recipient: ["status-due", "Collects"],
  };
  const [cls, text] = map[s];
  return <span className={`status ${cls}`}>{text}</span>;
}

function Rep({ m }: { m: MemberView }) {
  const r = m.reputation;
  return (
    <span className={`rep ${r.score < 0 ? "rep-bad" : r.score > 0 ? "rep-good" : ""}`} title={`${r.on_time} on time, ${r.missed} missed, contract-wide`}>
      {r.score > 0 ? `+${r.score}` : r.score}
      <span className="rep-sub">
        {r.on_time}✓ {r.missed}✗
      </span>
    </span>
  );
}

/** The circle as a ring of members: gold = collects this round, green = paid, outline = not yet. */
function Ring({
  state,
  label,
  status,
  collected,
}: {
  state: CircleState;
  label: (a: string) => string;
  status: (m: MemberView) => MState;
  collected: (i: number) => boolean;
}) {
  const { circle, round, members } = state;
  const sym = tokenSymbol(circle.token);
  const done = circle.status.tag === "Completed";
  const n = members.length;
  const C = 170;
  const R = 118;
  const nodeR = Math.max(9, Math.min(30, R * Math.sin(Math.PI / n) * 0.62));
  const showNames = n <= 8;
  const pos = (i: number) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    return [C + R * Math.cos(a), C + R * Math.sin(a)];
  };
  // Badges sit on the outer edge of each node (paid clockwise, missed counter-clockwise).
  const ang = (i: number) => -Math.PI / 2 + (i * 2 * Math.PI) / n;
  const bx = (i: number, side: number) => nodeR * 0.95 * Math.cos(ang(i) + side * 0.75);
  const by = (i: number, side: number) => nodeR * 0.95 * Math.sin(ang(i) + side * 0.75);
  const recIdx = members.findIndex((m) => m.address === round.recipient);
  const paidFrac = round.paid.length / n;
  const circ = 2 * Math.PI * R;

  return (
    <div className="ring-wrap">
      <svg viewBox="0 0 340 340" className="ring" role="img" aria-label={`Circle of ${n} members; ${label(round.recipient)} collects this round`}>
        <defs>
          <radialGradient id="ringGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="var(--gold)" stopOpacity=".16" />
            <stop offset="100%" stopColor="var(--gold)" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle cx={C} cy={C} r={R - 34} fill="url(#ringGlow)" />
        <circle cx={C} cy={C} r={R} fill="none" stroke="var(--line-strong)" strokeWidth="2" />
        {!done && (
          <circle
            cx={C}
            cy={C}
            r={R}
            fill="none"
            stroke="var(--emerald)"
            strokeWidth="3"
            strokeLinecap="round"
            strokeDasharray={`${circ * paidFrac} ${circ}`}
            transform={`rotate(-90 ${C} ${C})`}
            className="ring-progress"
          />
        )}
        <text x={C} y={C - 22} textAnchor="middle" className="ring-k">
          {done ? "paid out" : `round ${round.round + 1} of ${n}`}
        </text>
        <text x={C} y={C + 12} textAnchor="middle" className="ring-v">
          {fromUnits(done ? circle.total_paid_out : round.pot)}
        </text>
        <text x={C} y={C + 32} textAnchor="middle" className="ring-k">
          {done ? `${sym} in total` : `${sym} in the pot`}
        </text>
        {members.map((m, i) => {
          const [x, y] = pos(i);
          const s = status(m);
          const rec = i === recIdx && !done;
          const cls = rec ? "node-rec" : collected(i) ? "node-collected" : s === "paid" ? "node-paid" : s === "late" ? "node-late" : "node-due";
          const name = label(m.address);
          const below = y >= C - 1;
          return (
            <g key={m.address} className={`node ${cls}`}>
              {rec && <circle cx={x} cy={y} r={nodeR + 7} className="node-halo" />}
              <circle cx={x} cy={y} r={nodeR} className="node-disc" />
              <text x={x} y={y + nodeR * 0.36} textAnchor="middle" className="node-initial" style={{ fontSize: nodeR * 0.95 }}>
                {name.includes("…") ? i + 1 : name.slice(0, 1)}
              </text>
              {s === "paid" && <circle cx={x + bx(i, 1)} cy={y + by(i, 1)} r={nodeR * 0.3} className="node-badge-paid" />}
              {m.stats.missed > 0 && <circle cx={x + bx(i, -1)} cy={y + by(i, -1)} r={nodeR * 0.3} className="node-badge-missed" />}
              {showNames && (
                <text x={x} y={below ? y + nodeR + 18 : y - nodeR - 9} textAnchor="middle" className={`node-name ${rec ? "gold" : ""}`}>
                  {name}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <div className="legend">
        <span>
          <i className="lg lg-rec" /> Collects now
        </span>
        <span>
          <i className="lg lg-paid" /> Paid this round
        </span>
        <span>
          <i className="lg lg-due" /> Not yet
        </span>
        <span>
          <i className="lg lg-missed" /> Has missed
        </span>
      </div>
    </div>
  );
}

/** Placeholder shown while a circle is read from testnet. */
export function CircleSkeleton({ label = "Reading the circle from Stellar testnet…" }: { label?: string }) {
  return (
    <section className="card circle skeleton-card" aria-busy="true">
      <div className="sk sk-line" style={{ width: 120 }} />
      <div className="sk sk-title" />
      <div className="circle-body">
        <div className="ring-wrap">
          <div className="sk sk-ring" />
        </div>
        <div className="circle-side">
          <div className="stat-grid">
            <div className="sk sk-stat" />
            <div className="sk sk-stat" />
            <div className="sk sk-stat stat-wide" />
          </div>
          <div className="sk sk-bar" />
          <p className="muted small">{label}</p>
        </div>
      </div>
      <div className="sk sk-row" />
      <div className="sk sk-row" />
      <div className="sk sk-row" />
    </section>
  );
}
