/** A running list of what the app did, with explorer links for each transaction. */
import { useCallback, useState } from "react";
import { EXPLORER } from "./ajo";

export interface LogEntry {
  at: string;
  text: string;
  hash?: string;
  kind: "info" | "ok" | "err";
}

export function useActivity() {
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const log = useCallback((text: string, kind: LogEntry["kind"] = "info", hash?: string) => {
    setEntries((e) => [{ at: new Date().toLocaleTimeString(), text, hash, kind }, ...e].slice(0, 50));
  }, []);
  return { entries, log };
}

export function ActivityLog({ entries }: { entries: LogEntry[] }) {
  if (!entries.length) return null;
  return (
    <div className="card">
      <h3>Activity</h3>
      <ul className="log">
        {entries.map((e, i) => (
          <li key={i} className={e.kind}>
            <span className="muted">{e.at}</span> {e.text}
            {e.hash && (
              <>
                {" "}
                <a href={`${EXPLORER}/tx/${e.hash}`} target="_blank" rel="noreferrer">
                  tx {e.hash.slice(0, 8)}… ↗
                </a>
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
