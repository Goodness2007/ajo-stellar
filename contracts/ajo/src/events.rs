//! Contract events. Indexers and the web app can follow a circle by
//! filtering on the event name topic plus the `circle_id` topic.

use soroban_sdk::{contractevent, Address, Env};

#[contractevent(topics = ["circle_created"])]
pub struct CircleCreated {
    #[topic]
    pub circle_id: u32,
    pub admin: Address,
    pub members: u32,
    pub contribution: i128,
    pub round_period_secs: u64,
}

#[contractevent(topics = ["contributed"])]
pub struct Contributed {
    #[topic]
    pub circle_id: u32,
    #[topic]
    pub member: Address,
    pub round: u32,
    pub amount: i128,
    pub pot: i128,
}

#[contractevent(topics = ["missed"])]
pub struct Missed {
    #[topic]
    pub circle_id: u32,
    #[topic]
    pub member: Address,
    pub round: u32,
}

#[contractevent(topics = ["paid_out"])]
pub struct PaidOut {
    #[topic]
    pub circle_id: u32,
    #[topic]
    pub recipient: Address,
    pub round: u32,
    pub amount: i128,
}

#[contractevent(topics = ["completed"])]
pub struct Completed {
    #[topic]
    pub circle_id: u32,
    pub total_paid_out: i128,
}

pub fn circle_created(
    env: &Env,
    circle_id: u32,
    admin: &Address,
    members: u32,
    contribution: i128,
    round_period_secs: u64,
) {
    CircleCreated {
        circle_id,
        admin: admin.clone(),
        members,
        contribution,
        round_period_secs,
    }
    .publish(env);
}

pub fn contributed(
    env: &Env,
    circle_id: u32,
    member: &Address,
    round: u32,
    amount: i128,
    pot: i128,
) {
    Contributed {
        circle_id,
        member: member.clone(),
        round,
        amount,
        pot,
    }
    .publish(env);
}

pub fn missed(env: &Env, circle_id: u32, member: &Address, round: u32) {
    Missed {
        circle_id,
        member: member.clone(),
        round,
    }
    .publish(env);
}

pub fn paid_out(env: &Env, circle_id: u32, recipient: &Address, round: u32, amount: i128) {
    PaidOut {
        circle_id,
        recipient: recipient.clone(),
        round,
        amount,
    }
    .publish(env);
}

pub fn completed(env: &Env, circle_id: u32, total_paid_out: i128) {
    Completed {
        circle_id,
        total_paid_out,
    }
    .publish(env);
}
