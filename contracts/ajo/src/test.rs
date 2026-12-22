//! Unit tests for the Ajo contract, run with `cargo test`.
#![cfg(test)]
extern crate std;

use soroban_sdk::{
    testutils::{Address as _, AuthorizedFunction, AuthorizedInvocation, Events as _, Ledger},
    token::{StellarAssetClient, TokenClient},
    vec, Address, Env, IntoVal, Symbol, Vec,
};

use crate::{AjoContract, AjoContractClient, CircleStatus, Error, MISS_PENALTY};

/// 10 USDC with Stellar's 7 decimals.
const CONTRIB: i128 = 100_000_000; // 10 tokens
/// One week.
const PERIOD: u64 = 7 * 24 * 60 * 60;
/// Starting balance minted to each member.
const START_BAL: i128 = 10_000_000_000; // 1,000 tokens

struct Setup<'a> {
    env: Env,
    ajo: AjoContractClient<'a>,
    token: TokenClient<'a>,
    admin: Address,
    members: Vec<Address>,
}

/// A fresh environment with a USDC-like Stellar Asset Contract, a deployed
/// Ajo contract and `n` funded members. All auths are mocked; tests that
/// care about *who* authorised a call inspect `env.auths()`.
fn setup<'a>(n: u32) -> Setup<'a> {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|l| l.timestamp = 1_000_000);

    let issuer = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(issuer);
    let token = TokenClient::new(&env, &sac.address());
    let minter = StellarAssetClient::new(&env, &sac.address());

    let mut members = Vec::new(&env);
    for _ in 0..n {
        let m = Address::generate(&env);
        minter.mint(&m, &START_BAL);
        members.push_back(m);
    }

    let ajo_id = env.register(AjoContract, ());
    let ajo = AjoContractClient::new(&env, &ajo_id);
    let admin = Address::generate(&env);

    Setup {
        env,
        ajo,
        token,
        admin,
        members,
    }
}

impl<'a> Setup<'a> {
    fn create(&self) -> u32 {
        self.ajo.create_circle(
            &self.admin,
            &self.token.address,
            &CONTRIB,
            &self.members,
            &PERIOD,
        )
    }
    fn m(&self, i: u32) -> Address {
        self.members.get_unchecked(i)
    }
    fn pay_all(&self, id: u32) {
        for m in self.members.iter() {
            self.ajo.contribute(&id, &m);
        }
    }
    fn advance(&self, secs: u64) {
        self.env.ledger().with_mut(|l| l.timestamp += secs);
    }
}

// ----------------------------------------------------------------------
// create_circle
// ----------------------------------------------------------------------

#[test]
fn create_circle_sets_state() {
    let s = setup(3);
    let id = s.create();
    // Admin authorised creation (auths reflect the most recent invocation only).
    assert_eq!(s.env.auths()[0].0, s.admin);
    assert_eq!(id, 0);
    assert_eq!(s.ajo.circle_count(), 1);

    let c = s.ajo.get_circle(&id);
    assert_eq!(c.admin, s.admin);
    assert_eq!(c.token, s.token.address);
    assert_eq!(c.contribution, CONTRIB);
    assert_eq!(c.members, s.members);
    assert_eq!(c.current_round, 0);
    assert_eq!(c.status, CircleStatus::Active);

    let r = s.ajo.get_round(&id);
    assert_eq!(r.round, 0);
    assert_eq!(r.recipient, s.m(0)); // payout order = members order
    assert_eq!(r.deadline, 1_000_000 + PERIOD);
    assert_eq!(r.pot, 0);
    assert!(r.paid.is_empty());

    // Everyone's reputation records the new circle.
    assert_eq!(s.ajo.get_reputation(&s.m(2)).circles_joined, 1);
}

#[test]
fn second_circle_gets_next_id() {
    let s = setup(3);
    assert_eq!(s.create(), 0);
    assert_eq!(s.create(), 1);
    assert_eq!(s.ajo.circle_count(), 2);
    assert_eq!(s.ajo.get_reputation(&s.m(0)).circles_joined, 2);
}

#[test]
fn create_circle_rejects_bad_params() {
    let s = setup(3);
    let t = &s.token.address;

    assert_eq!(
        s.ajo
            .try_create_circle(&s.admin, t, &0, &s.members, &PERIOD),
        Err(Ok(Error::InvalidContribution))
    );
    assert_eq!(
        s.ajo
            .try_create_circle(&s.admin, t, &-5, &s.members, &PERIOD),
        Err(Ok(Error::InvalidContribution))
    );
    assert_eq!(
        s.ajo
            .try_create_circle(&s.admin, t, &CONTRIB, &s.members, &0),
        Err(Ok(Error::InvalidPeriod))
    );
    let one = vec![&s.env, s.m(0)];
    assert_eq!(
        s.ajo
            .try_create_circle(&s.admin, t, &CONTRIB, &one, &PERIOD),
        Err(Ok(Error::TooFewMembers))
    );
    let dup = vec![&s.env, s.m(0), s.m(1), s.m(0)];
    assert_eq!(
        s.ajo
            .try_create_circle(&s.admin, t, &CONTRIB, &dup, &PERIOD),
        Err(Ok(Error::DuplicateMember))
    );
    let mut many = Vec::new(&s.env);
    for _ in 0..(crate::MAX_MEMBERS + 1) {
        many.push_back(Address::generate(&s.env));
    }
    assert_eq!(
        s.ajo
            .try_create_circle(&s.admin, t, &CONTRIB, &many, &PERIOD),
        Err(Ok(Error::TooManyMembers))
    );
    assert_eq!(s.ajo.circle_count(), 0);
}

// ----------------------------------------------------------------------
// contribute
// ----------------------------------------------------------------------

#[test]
fn contribute_moves_funds_and_requires_member_auth() {
    let s = setup(3);
    let id = s.create();
    let alice = s.m(0);

    s.ajo.contribute(&id, &alice);

    // The member, and only the member, authorised the call and the token transfer.
    assert_eq!(
        s.env.auths(),
        std::vec![(
            alice.clone(),
            AuthorizedInvocation {
                function: AuthorizedFunction::Contract((
                    s.ajo.address.clone(),
                    Symbol::new(&s.env, "contribute"),
                    (id, alice.clone()).into_val(&s.env),
                )),
                sub_invocations: std::vec![AuthorizedInvocation {
                    function: AuthorizedFunction::Contract((
                        s.token.address.clone(),
                        Symbol::new(&s.env, "transfer"),
                        (alice.clone(), s.ajo.address.clone(), CONTRIB).into_val(&s.env),
                    )),
                    sub_invocations: std::vec![],
                }],
            }
        )]
    );

    assert_eq!(s.token.balance(&alice), START_BAL - CONTRIB);
    assert_eq!(s.token.balance(&s.ajo.address), CONTRIB);

    let r = s.ajo.get_round(&id);
    assert_eq!(r.pot, CONTRIB);
    assert_eq!(r.paid, vec![&s.env, alice.clone()]);

    let st = s.ajo.get_member(&id, &alice);
    assert_eq!(st.contributions, 1);
    assert_eq!(st.total_contributed, CONTRIB);
}

#[test]
fn contribute_without_auth_fails() {
    let s = setup(3);
    let id = s.create();
    // Drop the blanket auth mock: an unsigned contribution must be rejected.
    s.env.set_auths(&[]);
    assert!(s.ajo.try_contribute(&id, &s.m(0)).is_err());
    assert_eq!(s.token.balance(&s.ajo.address), 0);
}

#[test]
fn double_contribution_rejected() {
    let s = setup(3);
    let id = s.create();
    s.ajo.contribute(&id, &s.m(1));
    assert_eq!(
        s.ajo.try_contribute(&id, &s.m(1)),
        Err(Ok(Error::AlreadyContributed))
    );
    // Only charged once.
    assert_eq!(s.token.balance(&s.m(1)), START_BAL - CONTRIB);
    assert_eq!(s.ajo.get_round(&id).pot, CONTRIB);
}

#[test]
fn non_member_rejected() {
    let s = setup(3);
    let id = s.create();
    let stranger = Address::generate(&s.env);
    StellarAssetClient::new(&s.env, &s.token.address).mint(&stranger, &START_BAL);

    assert_eq!(
        s.ajo.try_contribute(&id, &stranger),
        Err(Ok(Error::NotMember))
    );
    assert_eq!(
        s.ajo.try_get_member(&id, &stranger),
        Err(Ok(Error::NotMember))
    );
    assert_eq!(s.token.balance(&stranger), START_BAL);
}

#[test]
fn unknown_circle_rejected() {
    let s = setup(3);
    assert_eq!(
        s.ajo.try_contribute(&7, &s.m(0)),
        Err(Ok(Error::CircleNotFound))
    );
    assert_eq!(s.ajo.try_payout(&7), Err(Ok(Error::CircleNotFound)));
    assert_eq!(s.ajo.try_get_circle(&7), Err(Ok(Error::CircleNotFound)));
}

#[test]
fn contribute_with_insufficient_balance_fails() {
    let s = setup(3);
    let id = s.create();
    let alice = s.m(0);
    let bob = s.m(1);
    // Alice moves almost everything away so she can't cover the contribution.
    s.token.transfer(&alice, &bob, &(START_BAL - 1));
    assert!(s.ajo.try_contribute(&id, &alice).is_err());
    assert!(s.ajo.get_round(&id).paid.is_empty());
}

// ----------------------------------------------------------------------
// payout
// ----------------------------------------------------------------------

#[test]
fn payout_before_full_rejected() {
    let s = setup(3);
    let id = s.create();

    // Nobody paid.
    assert_eq!(s.ajo.try_payout(&id), Err(Ok(Error::RoundNotReady)));

    // Two of three paid, period not over.
    s.ajo.contribute(&id, &s.m(0));
    s.ajo.contribute(&id, &s.m(1));
    s.advance(PERIOD - 1);
    assert_eq!(s.ajo.try_payout(&id), Err(Ok(Error::RoundNotReady)));
    assert_eq!(s.token.balance(&s.ajo.address), 2 * CONTRIB);
}

#[test]
fn happy_path_single_round() {
    let s = setup(3);
    let id = s.create();
    s.pay_all(id);

    let paid = s.ajo.payout(&id);
    assert_eq!(paid, 3 * CONTRIB);

    // Recipient of round 0 = members[0]: paid 10, received 30.
    assert_eq!(s.token.balance(&s.m(0)), START_BAL - CONTRIB + 3 * CONTRIB);
    assert_eq!(s.token.balance(&s.m(1)), START_BAL - CONTRIB);
    assert_eq!(s.token.balance(&s.ajo.address), 0);

    let settled = s.ajo.get_round_at(&id, &0);
    assert!(settled.settled);
    assert_eq!(settled.paid_out, 3 * CONTRIB);
    assert!(settled.missed.is_empty());

    let c = s.ajo.get_circle(&id);
    assert_eq!(c.current_round, 1);
    assert_eq!(c.total_paid_out, 3 * CONTRIB);
    assert_eq!(s.ajo.get_round(&id).recipient, s.m(1));
    assert_eq!(s.ajo.get_member(&id, &s.m(0)).received, 3 * CONTRIB);
}

#[test]
fn payout_emits_event() {
    let s = setup(3);
    let id = s.create();
    s.pay_all(id);
    s.ajo.payout(&id);

    // The last events are: the SAC transfer to the recipient, then our paid_out event.
    let events = s.env.events().all();
    let last = events.events().last().unwrap().clone();
    let expected = crate::events::PaidOut {
        circle_id: id,
        recipient: s.m(0),
        round: 0,
        amount: 3 * CONTRIB,
    };
    use soroban_sdk::Event as _;
    assert_eq!(last, expected.to_xdr(&s.env, &s.ajo.address));
}

#[test]
fn payout_is_permissionless_but_only_pays_recipient() {
    let s = setup(3);
    let id = s.create();
    s.pay_all(id);
    // No auth at all needed to trigger settlement...
    s.env.set_auths(&[]);
    s.ajo.payout(&id);
    // ...and the money still went to the scheduled recipient.
    assert_eq!(s.token.balance(&s.m(0)), START_BAL + 2 * CONTRIB);
}

#[test]
fn payout_after_deadline_records_missed_payment() {
    let s = setup(3);
    let id = s.create();
    let (a, b, c) = (s.m(0), s.m(1), s.m(2));

    s.ajo.contribute(&id, &a);
    s.ajo.contribute(&id, &b);
    // Carol doesn't pay. After the period ends anyone can settle.
    s.advance(PERIOD);
    assert_eq!(s.ajo.payout(&id), 2 * CONTRIB);

    assert_eq!(s.token.balance(&a), START_BAL + CONTRIB); // paid 10, got 20
    let r0 = s.ajo.get_round_at(&id, &0);
    assert_eq!(r0.missed, vec![&s.env, c.clone()]);

    let cs = s.ajo.get_member(&id, &c);
    assert_eq!(cs.missed, 1);
    assert_eq!(cs.contributions, 0);

    let rep_c = s.ajo.get_reputation(&c);
    assert_eq!(rep_c.missed, 1);
    assert_eq!(rep_c.score, -MISS_PENALTY);
    let rep_a = s.ajo.get_reputation(&a);
    assert_eq!(rep_a.on_time, 1);
    assert_eq!(rep_a.score, 1);

    // Round 1 deadline is measured from settlement time.
    let r1 = s.ajo.get_round(&id);
    assert_eq!(r1.started_at, 1_000_000 + PERIOD);
    assert_eq!(r1.recipient, b);
}

#[test]
fn late_contribution_accepted_until_settled() {
    let s = setup(3);
    let id = s.create();
    s.ajo.contribute(&id, &s.m(0));
    s.ajo.contribute(&id, &s.m(1));
    s.advance(PERIOD + 100);
    // Period over but nobody has settled yet: Carol can still pay.
    s.ajo.contribute(&id, &s.m(2));
    assert_eq!(s.ajo.payout(&id), 3 * CONTRIB);
    assert_eq!(s.ajo.get_member(&id, &s.m(2)).missed, 0);
}

#[test]
fn empty_round_can_be_settled_after_deadline() {
    let s = setup(2);
    let id = s.create();
    s.advance(PERIOD);
    assert_eq!(s.ajo.payout(&id), 0);
    assert_eq!(s.ajo.get_member(&id, &s.m(0)).missed, 1);
    assert_eq!(s.ajo.get_member(&id, &s.m(1)).missed, 1);
    assert_eq!(s.ajo.get_circle(&id).current_round, 1);
}

// ----------------------------------------------------------------------
// Full lifecycle
// ----------------------------------------------------------------------

#[test]
fn multiple_rounds_to_completion() {
    let s = setup(3);
    let id = s.create();

    for round in 0..3u32 {
        assert_eq!(s.ajo.get_round(&id).recipient, s.m(round));
        s.pay_all(id);
        assert_eq!(s.ajo.payout(&id), 3 * CONTRIB);
        s.advance(60);
    }

    let c = s.ajo.get_circle(&id);
    assert_eq!(c.status, CircleStatus::Completed);
    assert_eq!(c.current_round, 2);
    assert_eq!(c.total_paid_out, 9 * CONTRIB);

    // Everyone paid 3 x 10 and received 30 once: net zero, contract empty.
    for m in s.members.iter() {
        assert_eq!(s.token.balance(&m), START_BAL);
        let st = s.ajo.get_member(&id, &m);
        assert_eq!(st.contributions, 3);
        assert_eq!(st.received, 3 * CONTRIB);
        let rep = s.ajo.get_reputation(&m);
        assert_eq!(rep.on_time, 3);
        assert_eq!(rep.circles_completed, 1);
        assert_eq!(rep.score, 3);
    }
    assert_eq!(s.token.balance(&s.ajo.address), 0);

    // Each round was paid to a different member, in order.
    for i in 0..3u32 {
        let r = s.ajo.get_round_at(&id, &i);
        assert!(r.settled);
        assert_eq!(r.recipient, s.m(i));
    }

    // A completed circle accepts nothing more.
    assert_eq!(
        s.ajo.try_contribute(&id, &s.m(0)),
        Err(Ok(Error::CircleCompleted))
    );
    assert_eq!(s.ajo.try_payout(&id), Err(Ok(Error::CircleCompleted)));
    assert_eq!(
        s.ajo.try_get_round_at(&id, &3),
        Err(Ok(Error::RoundNotFound))
    );
}

#[test]
fn circles_are_isolated() {
    let s = setup(3);
    let c0 = s.create();
    let c1 = s.create();

    s.pay_all(c0);
    // Paying circle 0 says nothing about circle 1.
    assert!(s.ajo.get_round(&c1).paid.is_empty());
    assert_eq!(s.ajo.try_payout(&c1), Err(Ok(Error::RoundNotReady)));
    s.ajo.payout(&c0);
    assert_eq!(s.ajo.get_circle(&c1).current_round, 0);
    // Contract holds nothing for circle 1 yet; circle 0 fully paid out.
    assert_eq!(s.token.balance(&s.ajo.address), 0);
}

#[test]
fn reputation_follows_member_across_circles() {
    let s = setup(2);
    let c0 = s.create();
    let c1 = s.create();
    let (a, b) = (s.m(0), s.m(1));

    // Circle 0: Bob skips round 0.
    s.ajo.contribute(&c0, &a);
    s.advance(PERIOD);
    s.ajo.payout(&c0);
    // Circle 1: both pay round 0.
    s.ajo.contribute(&c1, &a);
    s.ajo.contribute(&c1, &b);
    s.ajo.payout(&c1);

    let rb = s.ajo.get_reputation(&b);
    assert_eq!(rb.circles_joined, 2);
    assert_eq!(rb.on_time, 1);
    assert_eq!(rb.missed, 1);
    assert_eq!(rb.score, 1 - MISS_PENALTY);
    assert_eq!(s.ajo.get_reputation(&a).score, 2);
}
