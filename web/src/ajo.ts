/**
 * Chain layer: everything that talks to Stellar testnet lives here.
 *
 * We use `contract.Client` from @stellar/stellar-sdk, which reads the Ajo
 * contract's interface (spec) straight from its on-chain Wasm, so there is no
 * generated binding to keep in sync. One base client is fetched once; signer-
 * specific clients reuse its spec.
 */
import { contract, Keypair, Networks, rpc } from "@stellar/stellar-sdk";
import deployment from "../../deployments/testnet.json";

export const NETWORK_PASSPHRASE = Networks.TESTNET;
export const RPC_URL: string = import.meta.env.VITE_RPC_URL || "https://soroban-testnet.stellar.org";
export const AJO_CONTRACT_ID: string = import.meta.env.VITE_AJO_CONTRACT_ID || deployment.ajo_contract;
export const EXPLORER = "https://stellar.expert/explorer/testnet";

/** Native XLM's Stellar Asset Contract on testnet (used by demo + wallet mode). */
export const XLM_SAC = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
/** The scripted demo's test asset (TUSDC, issued by our throwaway issuer). */
export const DEMO_TOKEN = deployment.token_contract;
export const DEMO_CIRCLE_ID: number = deployment.circle_id;
export const DEMO_ACCOUNTS: Record<string, string> = deployment.accounts;

/** All Stellar assets use 7 decimals. */
export const DECIMALS = 7n;
const UNIT = 10n ** DECIMALS;

export function tokenSymbol(token: string): string {
  if (token === XLM_SAC) return "XLM";
  if (token === DEMO_TOKEN) return "TUSDC";
  return "tokens";
}

/** Format token base units (7 decimals) for display, optionally capping decimals. */
export function fromUnits(v: bigint, maxDecimals = 7): string {
  const whole = v / UNIT;
  const frac = (v < 0n ? -v : v) % UNIT;
  const digits = frac.toString().padStart(7, "0").slice(0, maxDecimals).replace(/0+$/, "");
  return digits ? `${whole}.${digits}` : whole.toString();
}

export function toUnits(amount: string): bigint {
  const [w, f = ""] = amount.trim().split(".");
  return BigInt(w || "0") * UNIT + BigInt((f + "0000000").slice(0, 7));
}

export const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

// --------------------------------------------------------------------------
// Types mirroring contracts/ajo/src/types.rs as decoded by the SDK
// (u32 -> number, u64/i128 -> bigint, Address -> string, unit enum -> {tag}).
// --------------------------------------------------------------------------
export interface Circle {
  id: number;
  admin: string;
  token: string;
  contribution: bigint;
  members: string[];
  round_period_secs: bigint;
  current_round: number;
  status: { tag: "Active" | "Completed" };
  created_at: bigint;
  total_paid_out: bigint;
}
export interface RoundInfo {
  round: number;
  recipient: string;
  started_at: bigint;
  deadline: bigint;
  paid: string[];
  missed: string[];
  pot: bigint;
  settled: boolean;
  paid_out: bigint;
  settled_at: bigint;
}
export interface MemberStats {
  contributions: number;
  missed: number;
  total_contributed: bigint;
  received: bigint;
}
export interface Reputation {
  circles_joined: number;
  circles_completed: number;
  on_time: number;
  missed: number;
  score: number;
}

/** Contract error codes, mirroring `Error` in types.rs. */
const ERRORS: Record<number, string> = {
  1: "Circle not found",
  2: "Contribution must be greater than zero",
  3: "Round period must be greater than zero",
  4: "A circle needs at least two members",
  5: "Too many members (max 50)",
  6: "The same address appears twice",
  7: "This address is not a member of the circle",
  8: "Already contributed this round",
  9: "Round not ready: not everyone has paid and the round period has not ended",
  10: "This circle has completed all its rounds",
  11: "Round not found",
};

/**
 * Turn SDK / host errors into a readable sentence. The SDK already maps typed
 * contract errors to their doc comments from the contract spec; raw host
 * errors (`Error(Contract, #n)`) are mapped here as a fallback.
 */
export function explainError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  const m = msg.match(/Error\(Contract, #(\d+)\)/);
  if (m) return ERRORS[Number(m[1])] ?? `Contract error #${m[1]}`;
  if (/resulting balance is not within the allowed range|balance is not sufficient/i.test(msg))
    return "Insufficient token balance";
  if (/trustline entry is missing/i.test(msg)) return "This account has no trustline for the token";
  return msg.length > 300 ? msg.slice(0, 300) + "…" : msg;
}

// --------------------------------------------------------------------------
// Clients and signers
// --------------------------------------------------------------------------
export interface Signer {
  publicKey: string;
  signTransaction: contract.SignTransaction;
}

/** A signer backed by a raw testnet keypair (demo mode only). */
export function keypairSigner(kp: Keypair): Signer {
  return { publicKey: kp.publicKey(), ...contract.basicNodeSigner(kp, NETWORK_PASSPHRASE) };
}

const baseOptions = { contractId: AJO_CONTRACT_ID, rpcUrl: RPC_URL, networkPassphrase: NETWORK_PASSPHRASE };
let basePromise: Promise<contract.Client> | null = null;
const base = () => (basePromise ??= contract.Client.from(baseOptions));
const tokenClients = new Map<string, Promise<contract.Client>>();

async function ajoClient(signer?: Signer): Promise<contract.Client> {
  const b = await base();
  if (!signer) return b;
  return new contract.Client(b.spec, { ...baseOptions, ...signer });
}

/** Unwrap the SDK's Rust-style Result for contract fns returning Result<T, Error>. */
function unwrap<T>(r: unknown): T {
  const res = r as { isErr?: () => boolean; unwrap?: () => T; unwrapErr?: () => { message: string } };
  if (typeof res?.isErr === "function") {
    if (res.isErr()) throw new Error(res.unwrapErr!().message);
    return res.unwrap!();
  }
  return r as T;
}

async function read<T>(method: string, args: Record<string, unknown>): Promise<T> {
  const tx = await contract.Client.invoke(await ajoClient(), method, args);
  return unwrap<T>(tx.result);
}

export interface TxResult<T> {
  hash: string;
  result: T;
}

/** Simulate, sign with `signer`, submit and wait for a contract call. */
async function write<T>(signer: Signer, method: string, args: Record<string, unknown>): Promise<TxResult<T>> {
  const tx = await contract.Client.invoke(await ajoClient(signer), method, args);
  // Surface contract errors from simulation before asking anyone to sign.
  unwrap(tx.result);
  const sent = await tx.signAndSend();
  const hash =
    (sent.getTransactionResponse as { txHash?: string } | undefined)?.txHash ??
    sent.sendTransactionResponse?.hash ??
    "";
  return { hash, result: unwrap<T>(sent.result) };
}

// --------------------------------------------------------------------------
// Contract API
// --------------------------------------------------------------------------
export const getCircle = (id: number) => read<Circle>("get_circle", { circle_id: id });
export const getRound = (id: number) => read<RoundInfo>("get_round", { circle_id: id });
export const getRoundAt = (id: number, round: number) => read<RoundInfo>("get_round_at", { circle_id: id, round });
export const getMember = (id: number, member: string) => read<MemberStats>("get_member", { circle_id: id, member });
export const getReputation = (member: string) => read<Reputation>("get_reputation", { member });
export const circleCount = () => read<number>("circle_count", {});

export const createCircle = (
  signer: Signer,
  p: { token: string; contribution: bigint; members: string[]; roundPeriodSecs: number },
) =>
  write<number>(signer, "create_circle", {
    admin: signer.publicKey,
    token: p.token,
    contribution: p.contribution,
    members: p.members,
    round_period_secs: BigInt(p.roundPeriodSecs),
  });

export const contribute = (signer: Signer, circleId: number) =>
  write<null>(signer, "contribute", { circle_id: circleId, member: signer.publicKey });

export const payout = (signer: Signer, circleId: number) => write<bigint>(signer, "payout", { circle_id: circleId });

/** Token balance via the token's Stellar Asset Contract. */
export async function tokenBalance(token: string, who: string): Promise<bigint> {
  let c = tokenClients.get(token);
  if (!c) {
    c = contract.Client.from({ ...baseOptions, contractId: token });
    tokenClients.set(token, c);
  }
  const tx = await contract.Client.invoke(await c, "balance", { id: who });
  return BigInt(tx.result as bigint);
}

/** Fund a testnet account with friendbot (10,000 test XLM). */
export async function friendbot(address: string): Promise<void> {
  const res = await fetch(`https://friendbot.stellar.org/?addr=${encodeURIComponent(address)}`);
  if (!res.ok) {
    // Already-funded accounts return 400; that's fine for us.
    const body = await res.text();
    if (!/createAccountAlreadyExist|op_already_exists/.test(body)) throw new Error(`friendbot failed: ${res.status}`);
  }
}

/** Current ledger close time (seconds): the clock the contract's deadlines use. */
export async function ledgerTime(): Promise<number> {
  const server = new rpc.Server(RPC_URL);
  const latest = await server.getLatestLedger();
  const ledger = await server.getLedgers({ startLedger: latest.sequence, pagination: { limit: 1 } });
  return Number(ledger.ledgers[0]?.ledgerCloseTime ?? Math.floor(Date.now() / 1000));
}
