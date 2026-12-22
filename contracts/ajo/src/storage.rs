//! Storage layout and TTL management.
//!
//! * Instance storage: the circle counter (small, lives as long as the contract).
//! * Persistent storage: circles, rounds, per-circle member stats and
//!   reputation. Every write extends the entry's TTL so an active circle never
//!   gets archived mid-way.

use soroban_sdk::{contracttype, Address, Env};

use crate::types::{Circle, Error, MemberStats, Reputation, RoundInfo};

/// ~1 day of ledgers at 5s/ledger.
const DAY_IN_LEDGERS: u32 = 17_280;
/// Extend entries to ~30 days whenever they drop below ~7 days.
const BUMP_TO: u32 = 30 * DAY_IN_LEDGERS;
const BUMP_THRESHOLD: u32 = 7 * DAY_IN_LEDGERS;

#[contracttype]
#[derive(Clone)]
enum DataKey {
    CircleCount,
    Circle(u32),
    Round(u32, u32),
    Member(u32, Address),
    Reputation(Address),
}

fn bump_instance(env: &Env) {
    env.storage().instance().extend_ttl(BUMP_THRESHOLD, BUMP_TO);
}

fn bump(env: &Env, key: &DataKey) {
    env.storage()
        .persistent()
        .extend_ttl(key, BUMP_THRESHOLD, BUMP_TO);
}

pub fn circle_count(env: &Env) -> u32 {
    env.storage()
        .instance()
        .get(&DataKey::CircleCount)
        .unwrap_or(0)
}

/// Reserve and return the next circle id.
pub fn next_circle_id(env: &Env) -> u32 {
    let id = circle_count(env);
    env.storage()
        .instance()
        .set(&DataKey::CircleCount, &(id + 1));
    bump_instance(env);
    id
}

pub fn get_circle(env: &Env, id: u32) -> Result<Circle, Error> {
    env.storage()
        .persistent()
        .get(&DataKey::Circle(id))
        .ok_or(Error::CircleNotFound)
}

pub fn set_circle(env: &Env, circle: &Circle) {
    let key = DataKey::Circle(circle.id);
    env.storage().persistent().set(&key, circle);
    bump(env, &key);
    bump_instance(env);
}

pub fn get_round(env: &Env, circle_id: u32, round: u32) -> Result<RoundInfo, Error> {
    env.storage()
        .persistent()
        .get(&DataKey::Round(circle_id, round))
        .ok_or(Error::RoundNotFound)
}

pub fn set_round(env: &Env, circle_id: u32, round: &RoundInfo) {
    let key = DataKey::Round(circle_id, round.round);
    env.storage().persistent().set(&key, round);
    bump(env, &key);
}

pub fn get_member(env: &Env, circle_id: u32, member: &Address) -> MemberStats {
    env.storage()
        .persistent()
        .get(&DataKey::Member(circle_id, member.clone()))
        .unwrap_or_default()
}

pub fn set_member(env: &Env, circle_id: u32, member: &Address, stats: &MemberStats) {
    let key = DataKey::Member(circle_id, member.clone());
    env.storage().persistent().set(&key, stats);
    bump(env, &key);
}

pub fn get_reputation(env: &Env, member: &Address) -> Reputation {
    env.storage()
        .persistent()
        .get(&DataKey::Reputation(member.clone()))
        .unwrap_or_default()
}

pub fn set_reputation(env: &Env, member: &Address, rep: &Reputation) {
    let key = DataKey::Reputation(member.clone());
    env.storage().persistent().set(&key, rep);
    bump(env, &key);
}
