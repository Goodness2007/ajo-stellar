/** Read-only view of the circle created by scripts/demo.sh, plus its tx hashes. */
import deployment from "../../deployments/testnet.json";
import { DEMO_ACCOUNTS, DEMO_CIRCLE_ID, EXPLORER } from "./ajo";
import { CircleSkeleton, CircleView } from "./CircleView";
import { AlertIcon, ExternalIcon } from "./icons";
import { useCircle } from "./useCircle";

// Address -> persona name, e.g. { "GBB5…": "Adaeze" }.
const NAMES = Object.fromEntries(
  Object.entries(DEMO_ACCOUNTS)
    .filter(([k]) => k !== "deployer")
    .map(([k, v]) => [v, k[0].toUpperCase() + k.slice(1)]),
);

/** "round 0 contribute adaeze" -> "Round 1 · Adaeze paid in" */
function humanLabel(label: string): string {
  const cap = (w: string) => w[0].toUpperCase() + w.slice(1);
  let m = label.match(/^round (\d+) contribute (\w+)/);
  if (m) return `Round ${Number(m[1]) + 1} · ${cap(m[2])} paid in`;
  m = label.match(/^round (\d+) payout(.*)/);
  if (m) return `Round ${Number(m[1]) + 1} · payout${m[2] ? " after the deadline" : ""}`;
  m = label.match(/^(trustline|fund) (\w+)/);
  if (m) return m[1] === "trustline" ? `${cap(m[2])} opened a TUSDC trustline` : `${cap(m[2])} funded with test TUSDC`;
  if (label === "deploy ajo") return "Ajo contract deployed";
  if (label === "create_circle") return "Circle #0 created";
  return label;
}

function fmtDate(s: string): string {
  const m = s.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return s;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${Number(m[3])} ${months[Number(m[2]) - 1]} ${m[1]}`;
}

export function RecordedDemo() {
  const { state, error } = useCircle(DEMO_CIRCLE_ID, 30000);
  return (
    <>
      <section className="card story">
        <div className="eyebrow">Recorded run · {fmtDate(deployment.ran_at)} · Stellar testnet</div>
        <h3>Three friends, three rounds, one missed payment</h3>
        <p>
          This circle was run end-to-end on testnet by <code>scripts/demo.sh</code> with generated keys and a test asset,{" "}
          <b>TUSDC</b> (issued by a throwaway testnet issuer; it is <i>not</i> Circle's USDC). In rounds 1 and 2 everyone
          paid. In round 3, <b>Bayo</b>, who had already collected, skipped. After the round time ran out anyone could
          settle: Chidi got the two payments that came in, and Bayo's missed payment is now on-chain.
        </p>
      </section>
      {error && (
        <section className="card card-error">
          <AlertIcon /> We couldn't read this circle from testnet right now. It may be a network hiccup; it refreshes on its own.
        </section>
      )}
      {!state && !error && <CircleSkeleton />}
      {state && <CircleView state={state} names={NAMES} />}
      <section className="card activity">
        <div className="card-title">
          <h3>Every transaction in the run</h3>
          <span className="muted small">{deployment.transactions.length} transactions on testnet</span>
        </div>
        <ul className="feed">
          {deployment.transactions.map((t) => (
            <li key={t.hash + t.label} className="feed-item ok">
              <span className="feed-dot">✓</span>
              <span className="feed-text">{humanLabel(t.label)}</span>
              <span className="feed-meta">
                {t.hash && (
                  <a className="tx-link" href={`${EXPLORER}/tx/${t.hash}`} target="_blank" rel="noreferrer">
                    {t.hash.slice(0, 6)}…{t.hash.slice(-4)} <ExternalIcon />
                  </a>
                )}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
