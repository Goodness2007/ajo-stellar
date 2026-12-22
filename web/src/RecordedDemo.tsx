/** Read-only view of the circle created by scripts/demo.sh, plus its tx hashes. */
import deployment from "../../deployments/testnet.json";
import { DEMO_ACCOUNTS, DEMO_CIRCLE_ID, EXPLORER } from "./ajo";
import { CircleView } from "./CircleView";
import { useCircle } from "./useCircle";

// Address -> persona name, e.g. { "GBB5…": "Adaeze" }.
const NAMES = Object.fromEntries(
  Object.entries(DEMO_ACCOUNTS)
    .filter(([k]) => k !== "deployer")
    .map(([k, v]) => [v, k[0].toUpperCase() + k.slice(1)]),
);

export function RecordedDemo() {
  const { state, error } = useCircle(DEMO_CIRCLE_ID, 30000);
  return (
    <>
      <div className="card">
        <p>
          This circle was run end-to-end on testnet by <code>scripts/demo.sh</code> with generated keys and a test
          asset <b>TUSDC</b> (issued by a throwaway testnet issuer; it is <i>not</i> Circle's USDC). Rounds 1 and 2:
          everyone paid. Round 3: <b>Bayo</b>, who had already collected, skipped; after the round period anyone
          could settle, Chidi got the 2 payments that came in, and Bayo's missed payment is now on-chain.
        </p>
      </div>
      {error && <div className="card err">Could not read circle: {error}</div>}
      {!state && !error && <div className="card muted">Reading circle from testnet…</div>}
      {state && <CircleView state={state} names={NAMES} />}
      <div className="card">
        <h3>Recorded transactions</h3>
        <ul className="log">
          {deployment.transactions.map((t) => (
            <li key={t.hash + t.label}>
              {t.label}{" "}
              {t.hash && (
                <a href={`${EXPLORER}/tx/${t.hash}`} target="_blank" rel="noreferrer">
                  {t.hash.slice(0, 10)}… ↗
                </a>
              )}
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
