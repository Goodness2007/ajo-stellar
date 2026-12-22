//! # Ajo on Stellar
//!
//! A rotating savings circle (ajo / esusu / chama / tontine) enforced by a
//! Soroban smart contract instead of a trusted "ajo collector".
//!
//! * A group of `N` members agrees on a fixed `contribution` (e.g. 10 USDC) and a
//!   round length (`round_period_secs`).
//! * Every round each member pays the contribution into the contract.
//! * Each round, one member receives the whole pot. The payout order is the
//!   order of the `members` list, fixed when the circle is created.
//! * A round can be paid out as soon as everybody has paid, or once the round
//!   period has ended (so one defaulter cannot block everyone else).
//!   Anybody can trigger `payout`: the money can only ever go to the recipient
//!   the rules say, so there is nothing to steal by calling it.
//! * Members who had not paid when a round is settled get a *missed payment*
//!   recorded against them, both in this circle and in a contract-wide
//!   reputation record that follows their address across circles.
//!
//! One deployed contract hosts many circles; each is addressed by a `circle_id`
//! returned from [`AjoContract::create_circle`].
#![no_std]

mod events;
mod storage;
mod types;

#[cfg(test)]
mod test;

use soroban_sdk::{contract, contractimpl, token, Address, Env, Vec};

pub use crate::types::{
    Circle, CircleStatus, Error, MemberStats, Reputation, RoundInfo, MAX_MEMBERS, MISS_PENALTY,
};

#[contract]
pub struct AjoContract;

#[contractimpl]
impl AjoContract {
    // ------------------------------------------------------------------
    // Writes
    // ------------------------------------------------------------------

    /// Create a new savings circle and return its id.
    ///
    /// * `admin` – the organiser; must authorise the call.
    /// * `token` – the Stellar Asset Contract (e.g. USDC) members pay in.
    /// * `contribution` – amount each member pays per round, in the token's
    ///   smallest unit (7 decimals for Stellar assets: 10 USDC = 100_000_000).
    /// * `members` – the members **in payout order**: `members[0]` receives the
    ///   pot of round 0, `members[1]` round 1, and so on. The circle therefore
    ///   lasts exactly `members.len()` rounds.
    /// * `round_period_secs` – how long each round lasts before it may be
    ///   settled even if someone has not paid.
    pub fn create_circle(
        env: Env,
        admin: Address,
        token: Address,
        contribution: i128,
        members: Vec<Address>,
        round_period_secs: u64,
    ) -> Result<u32, Error> {
        admin.require_auth();

        if contribution <= 0 {
            return Err(Error::InvalidContribution);
        }
        if round_period_secs == 0 {
            return Err(Error::InvalidPeriod);
        }
        let n = members.len();
        if n < 2 {
            return Err(Error::TooFewMembers);
        }
        if n > MAX_MEMBERS {
            return Err(Error::TooManyMembers);
        }
        // Reject duplicates: each member gets exactly one payout slot.
        for i in 0..n {
            let a = members.get_unchecked(i);
            for j in (i + 1)..n {
                if a == members.get_unchecked(j) {
                    return Err(Error::DuplicateMember);
                }
            }
        }

        let now = env.ledger().timestamp();
        let id = storage::next_circle_id(&env);
        let circle = Circle {
            id,
            admin: admin.clone(),
            token,
            contribution,
            members: members.clone(),
            round_period_secs,
            current_round: 0,
            status: CircleStatus::Active,
            created_at: now,
            total_paid_out: 0,
        };
        storage::set_circle(&env, &circle);
        storage::set_round(&env, id, &new_round(&env, &circle, 0, now));

        for m in members.iter() {
            storage::set_member(&env, id, &m, &MemberStats::default());
            let mut rep = storage::get_reputation(&env, &m);
            rep.circles_joined += 1;
            storage::set_reputation(&env, &m, &rep);
        }

        events::circle_created(&env, id, &admin, n, contribution, round_period_secs);
        Ok(id)
    }

    /// Pay this round's contribution. Must be authorised by `member`, and
    /// moves exactly `contribution` tokens from the member into the contract.
    ///
    /// Contributions are accepted until the round is settled by [`payout`],
    /// even after the round period has ended (late, but not missed).
    pub fn contribute(env: Env, circle_id: u32, member: Address) -> Result<(), Error> {
        member.require_auth();

        let circle = storage::get_circle(&env, circle_id)?;
        if circle.status != CircleStatus::Active {
            return Err(Error::CircleCompleted);
        }
        if !circle.members.contains(&member) {
            return Err(Error::NotMember);
        }

        let mut round = storage::get_round(&env, circle_id, circle.current_round)?;
        if round.paid.contains(&member) {
            return Err(Error::AlreadyContributed);
        }

        // Pull the funds. The member's auth above covers this sub-invocation.
        token::Client::new(&env, &circle.token).transfer(
            &member,
            env.current_contract_address(),
            &circle.contribution,
        );

        round.paid.push_back(member.clone());
        round.pot += circle.contribution;
        storage::set_round(&env, circle_id, &round);

        let mut stats = storage::get_member(&env, circle_id, &member);
        stats.contributions += 1;
        stats.total_contributed += circle.contribution;
        storage::set_member(&env, circle_id, &member, &stats);

        events::contributed(
            &env,
            circle_id,
            &member,
            round.round,
            circle.contribution,
            round.pot,
        );
        Ok(())
    }

    /// Settle the current round: send the pot to this round's recipient,
    /// record a missed payment for every member who has not paid, and move on
    /// to the next round (or mark the circle completed after the last one).
    ///
    /// Callable by anyone once every member has paid **or** the round period
    /// has ended. Returns the amount paid out.
    pub fn payout(env: Env, circle_id: u32) -> Result<i128, Error> {
        let mut circle = storage::get_circle(&env, circle_id)?;
        if circle.status != CircleStatus::Active {
            return Err(Error::CircleCompleted);
        }

        let mut round = storage::get_round(&env, circle_id, circle.current_round)?;
        let now = env.ledger().timestamp();
        let everyone_paid = round.paid.len() == circle.members.len();
        if !everyone_paid && now < round.deadline {
            return Err(Error::RoundNotReady);
        }

        // Effects before the external call (checks-effects-interactions).
        let pot = round.pot;
        let recipient = round.recipient.clone();

        // Everyone who did not pay this round gets a strike.
        let mut missed = Vec::new(&env);
        for m in circle.members.iter() {
            if !round.paid.contains(&m) {
                let mut stats = storage::get_member(&env, circle_id, &m);
                stats.missed += 1;
                storage::set_member(&env, circle_id, &m, &stats);

                let mut rep = storage::get_reputation(&env, &m);
                rep.missed += 1;
                rep.score -= MISS_PENALTY;
                storage::set_reputation(&env, &m, &rep);

                events::missed(&env, circle_id, &m, round.round);
                missed.push_back(m);
            } else {
                let mut rep = storage::get_reputation(&env, &m);
                rep.on_time += 1;
                rep.score += 1;
                storage::set_reputation(&env, &m, &rep);
            }
        }

        round.missed = missed;
        round.settled = true;
        round.paid_out = pot;
        round.settled_at = now;
        storage::set_round(&env, circle_id, &round);

        let mut stats = storage::get_member(&env, circle_id, &recipient);
        stats.received = pot;
        storage::set_member(&env, circle_id, &recipient, &stats);

        circle.total_paid_out += pot;
        let finished_round = circle.current_round;
        if finished_round + 1 >= circle.members.len() {
            circle.status = CircleStatus::Completed;
            for m in circle.members.iter() {
                let mut rep = storage::get_reputation(&env, &m);
                rep.circles_completed += 1;
                storage::set_reputation(&env, &m, &rep);
            }
        } else {
            circle.current_round += 1;
            storage::set_round(
                &env,
                circle_id,
                &new_round(&env, &circle, circle.current_round, now),
            );
        }
        storage::set_circle(&env, &circle);

        // Interaction: move the money last.
        if pot > 0 {
            token::Client::new(&env, &circle.token).transfer(
                &env.current_contract_address(),
                &recipient,
                &pot,
            );
        }

        events::paid_out(&env, circle_id, &recipient, finished_round, pot);
        if circle.status == CircleStatus::Completed {
            events::completed(&env, circle_id, circle.total_paid_out);
        }
        Ok(pot)
    }

    // ------------------------------------------------------------------
    // Views
    // ------------------------------------------------------------------

    /// Full circle configuration and progress.
    pub fn get_circle(env: Env, circle_id: u32) -> Result<Circle, Error> {
        storage::get_circle(&env, circle_id)
    }

    /// The current round (for a completed circle: the last, settled round).
    pub fn get_round(env: Env, circle_id: u32) -> Result<RoundInfo, Error> {
        let circle = storage::get_circle(&env, circle_id)?;
        storage::get_round(&env, circle_id, circle.current_round)
    }

    /// Any round of a circle by index (0-based), including settled ones.
    pub fn get_round_at(env: Env, circle_id: u32, round: u32) -> Result<RoundInfo, Error> {
        storage::get_round(&env, circle_id, round)
    }

    /// A member's record within one circle (contributions, missed payments, payout received).
    pub fn get_member(env: Env, circle_id: u32, member: Address) -> Result<MemberStats, Error> {
        let circle = storage::get_circle(&env, circle_id)?;
        if !circle.members.contains(&member) {
            return Err(Error::NotMember);
        }
        Ok(storage::get_member(&env, circle_id, &member))
    }

    /// Contract-wide savings reputation for an address, across every circle.
    pub fn get_reputation(env: Env, member: Address) -> Reputation {
        storage::get_reputation(&env, &member)
    }

    /// Number of circles created so far (ids are `0..count`).
    pub fn circle_count(env: Env) -> u32 {
        storage::circle_count(&env)
    }
}

/// Build the bookkeeping record for round `index` starting at `now`.
fn new_round(env: &Env, circle: &Circle, index: u32, now: u64) -> RoundInfo {
    RoundInfo {
        round: index,
        recipient: circle.members.get_unchecked(index),
        started_at: now,
        deadline: now + circle.round_period_secs,
        paid: Vec::new(env),
        missed: Vec::new(env),
        pot: 0,
        settled: false,
        paid_out: 0,
        settled_at: 0,
    }
}
