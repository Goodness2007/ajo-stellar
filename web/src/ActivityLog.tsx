/** A running, human-readable list of what the app did, with explorer links for each transaction. */
import { useCallback, useState } from "react";
import { EXPLORER } from "./ajo";
import { AlertIcon, CheckIcon, ExternalIcon, InfoIcon } from "./icons";
import { toast } from "./toast";

export interface LogEntry {
  at: string;
  text: string;
  hash?: string;
  kind: "info" | "ok" | "err";
}

/**
 * `log(text, kind, hash, title)` adds an entry; "ok" and "err" entries also
 * raise a toast (titled `title`, or a sensible default).
 */
export function useActivity() {
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const log = useCallback((text: string, kind: LogEntry["kind"] = "info", hash?: string, title?: string) => {
    setEntries((e) =>
      [{ at: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }), text, hash, kind }, ...e].slice(0, 50),
    );
    if (kind === "err") toast("err", title ?? "That didn't go through", text);
    else if (kind === "ok") toast("ok", title ?? text, title ? text : undefined, hash);
  }, []);
  return { entries, log };
}

export function ActivityLog({ entries, title = "Activity" }: { entries: LogEntry[]; title?: string }) {
  return (
    <section className="card activity">
      <div className="card-title">
        <h3>{title}</h3>
        {entries.length > 0 && <span className="muted small">{entries.length} events · newest first</span>}
      </div>
      {entries.length === 0 ? (
        <div className="empty">
          <InfoIcon />
          <p>Nothing yet. Every transaction you send shows up here, with a link to see it on the Stellar explorer.</p>
        </div>
      ) : (
        <ul className="feed">
          {entries.map((e, i) => (
            <li key={entries.length - i} className={`feed-item ${e.kind}`}>
              <span className="feed-dot">{e.kind === "ok" ? <CheckIcon /> : e.kind === "err" ? <AlertIcon /> : <InfoIcon />}</span>
              <span className="feed-text">{e.text}</span>
              <span className="feed-meta">
                <time>{e.at}</time>
                {e.hash && (
                  <a className="tx-link" href={`${EXPLORER}/tx/${e.hash}`} target="_blank" rel="noreferrer" title="View transaction on stellar.expert">
                    {e.hash.slice(0, 6)}…{e.hash.slice(-4)} <ExternalIcon />
                  </a>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
