/**
 * Headless end-to-end check of the web app's chain layer (src/ajo.ts) against
 * Stellar TESTNET: exactly what "Demo mode" does in the browser.
 *
 *   npm run e2e
 *
 * Generates 3 throwaway keys, funds them with friendbot, creates a circle in
 * test XLM, runs round 1 (everyone pays -> payout) and checks that early
 * payout is rejected in round 2.
 */
import { Keypair } from "@stellar/stellar-sdk";
import * as ajo from "../src/ajo";

const assert = (cond: unknown, msg: string) => {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
  console.log(`  ✓ ${msg}`);
};

async function main() {
  console.log(`contract ${ajo.AJO_CONTRACT_ID} on testnet`);
  const kps = [0, 1, 2].map(() => Keypair.random());
  await Promise.all(kps.map((k) => ajo.friendbot(k.publicKey())));
  const signers = kps.map(ajo.keypairSigner);
  console.log("funded 3 throwaway members");

  const created = await ajo.createCircle(signers[0], {
    token: ajo.XLM_SAC,
    contribution: ajo.toUnits("10"),
    members: signers.map((s) => s.publicKey),
    roundPeriodSecs: 600,
  });
  const id = created.result;
  console.log(`create_circle -> #${id}  tx ${created.hash}`);
  assert((await ajo.getCircle(id)).members.length === 3, "circle has 3 members");

  for (const [i, s] of signers.entries()) {
    const r = await ajo.contribute(s, id);
    console.log(`contribute member ${i}  tx ${r.hash}`);
  }
  const round = await ajo.getRound(id);
  assert(round.paid.length === 3 && round.pot === ajo.toUnits("30"), "pot is 30 XLM with 3 payers");

  try {
    await ajo.contribute(signers[1], id);
    assert(false, "double contribution rejected");
  } catch (e) {
    assert(/already (paid|contributed)/i.test(ajo.explainError(e)), "double contribution rejected");
  }

  const p = await ajo.payout(signers[2], id);
  console.log(`payout  tx ${p.hash}`);
  assert(BigInt(p.result) === ajo.toUnits("30"), "payout returned 30 XLM");
  const stats = await ajo.getMember(id, signers[0].publicKey);
  assert(stats.received === ajo.toUnits("30"), "member 0 received the pot");
  assert((await ajo.getCircle(id)).current_round === 1, "circle advanced to round 2");

  try {
    await ajo.payout(signers[0], id);
    assert(false, "early payout rejected");
  } catch (e) {
    assert(/not ready|not everybody has paid/i.test(ajo.explainError(e)), "early payout rejected (RoundNotReady)");
  }
  // Reads the UI uses for the recorded circle and balances.
  const recorded = await ajo.getCircle(ajo.DEMO_CIRCLE_ID);
  assert(recorded.status.tag === "Completed", `recorded circle #${ajo.DEMO_CIRCLE_ID} is Completed`);
  const bayo = ajo.DEMO_ACCOUNTS.bayo;
  assert((await ajo.getReputation(bayo)).missed === 1, "recorded run: Bayo has 1 missed payment on-chain");
  assert((await ajo.tokenBalance(ajo.DEMO_TOKEN, bayo)) > 0n, "TUSDC balance readable via SAC");
  assert((await ajo.ledgerTime()) > 1_700_000_000, "ledger time readable");
  console.log("\nE2E OK");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
