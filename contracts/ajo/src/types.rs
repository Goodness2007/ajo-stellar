//! Data types stored by the contract and returned from its views.

use soroban_sdk::{contracterror, contracttype, Address, Vec};

/// Largest circle allowed. Keeps per-call loops (duplicate check, settling a
/// round) well inside Soroban's resource limits.
pub const MAX_MEMBERS: u32 = 50;

/// Reputation points lost for each missed payment (a paid round earns +1).
pub const MISS_PENALTY: i32 = 3;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// No circle with this id.
    CircleNotFound = 1,
    /// Contribution must be greater than zero.
    InvalidContribution = 2,
    /// Round period must be greater than zero seconds.
    InvalidPeriod = 3,
    /// A circle needs at least two members.
    TooFewMembers = 4,
    /// More than `MAX_MEMBERS` members.
    TooManyMembers = 5,
    /// The same address appears twice in the members list.
    DuplicateMember = 6,
    /// The address is not a member of this circle.
    NotMember = 7,
    /// The member has already paid in the current round.
    AlreadyContributed = 8,
    /// Not everybody has paid and the round period has not ended yet.
    RoundNotReady = 9,
    /// The circle has finished all its rounds.
    CircleCompleted = 10,
    /// No such round in this circle (yet).
    RoundNotFound = 11,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum CircleStatus {
    Active,
    Completed,
}

/// A savings circle.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Circle {
    pub id: u32,
    pub admin: Address,
    /// Token contract (Stellar Asset Contract) contributions are made in.
    pub token: Address,
    /// Amount each member pays per round, in the token's smallest unit.
    pub contribution: i128,
    /// Members in payout order.
    pub members: Vec<Address>,
    pub round_period_secs: u64,
    /// 0-based index of the round in progress (or the last round once completed).
    pub current_round: u32,
    pub status: CircleStatus,
    pub created_at: u64,
    pub total_paid_out: i128,
}

/// One round of a circle.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RoundInfo {
    pub round: u32,
    /// Who receives this round's pot.
    pub recipient: Address,
    pub started_at: u64,
    /// After this ledger timestamp the round can be settled even if not everyone paid.
    pub deadline: u64,
    /// Members who have paid this round, in payment order.
    pub paid: Vec<Address>,
    /// Members who had not paid when the round was settled.
    pub missed: Vec<Address>,
    /// Tokens collected so far this round.
    pub pot: i128,
    pub settled: bool,
    pub paid_out: i128,
    pub settled_at: u64,
}

/// A member's record inside one circle.
#[contracttype]
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct MemberStats {
    /// Rounds this member paid into.
    pub contributions: u32,
    /// Rounds that were settled without this member's payment.
    pub missed: u32,
    pub total_contributed: i128,
    /// Pot this member received on their turn (0 until then).
    pub received: i128,
}

/// Contract-wide savings reputation for an address: a portable record of
/// how reliably it has saved, across every circle hosted by this contract.
#[contracttype]
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct Reputation {
    pub circles_joined: u32,
    pub circles_completed: u32,
    /// Rounds paid before settlement.
    pub on_time: u32,
    /// Rounds settled without payment.
    pub missed: u32,
    /// `on_time - MISS_PENALTY * missed`.
    pub score: i32,
}
