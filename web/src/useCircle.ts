/** React hook that polls a circle's full on-chain state. */
import { useCallback, useEffect, useState } from "react";
import {
  getCircle,
  getMember,
  getReputation,
  getRound,
  ledgerTime,
  tokenBalance,
  type Circle,
  type MemberStats,
  type Reputation,
  type RoundInfo,
} from "./ajo";

export interface MemberView {
  address: string;
  stats: MemberStats;
  reputation: Reputation;
  balance: bigint | null;
}

export interface CircleState {
  circle: Circle;
  round: RoundInfo;
  members: MemberView[];
  /** Ledger close time when this snapshot was read (seconds). */
  now: number;
}

export function useCircle(circleId: number | null, pollMs = 6000) {
  const [state, setState] = useState<CircleState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    if (circleId === null) return;
    setLoading(true);
    try {
      const [circle, round, now] = await Promise.all([getCircle(circleId), getRound(circleId), ledgerTime()]);
      const members = await Promise.all(
        circle.members.map(async (address) => {
          const [stats, reputation, balance] = await Promise.all([
            getMember(circleId, address),
            getReputation(address),
            tokenBalance(circle.token, address).catch(() => null),
          ]);
          return { address, stats, reputation, balance };
        }),
      );
      setState({ circle, round, members, now });
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [circleId]);

  useEffect(() => {
    setState(null);
    if (circleId === null) return;
    refresh();
    const t = setInterval(refresh, pollMs);
    return () => clearInterval(t);
  }, [circleId, pollMs, refresh]);

  return { state, error, loading, refresh };
}
