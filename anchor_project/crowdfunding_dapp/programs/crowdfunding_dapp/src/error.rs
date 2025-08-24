use anchor_lang::prelude::*;

#[error_code]
pub enum ErrorCode {
    #[msg("Goal must be greater than zero")]
    InvalidGoal,
    #[msg("Deadline slot must be in the future")]
    InvalidDeadline,
    #[msg("Contribution amount must be greater than zero")]
    ZeroAmount,
    #[msg("Campaign deadline has passed")]
    DeadlinePassed,
    #[msg("Campaign is closed")]
    CampaignClosed,
    #[msg("Goal not reached")]
    GoalNotReached,
    #[msg("Deadline not passed")]
    DeadlineNotPassed,
    #[msg("Goal reached or funds already withdrawn")]
    GoalReachedOrWithdrawn,
    #[msg("Nothing to refund")]
    NothingToRefund,
    #[msg("Unauthorized")]
    Unauthorized,
    #[msg("Math overflow")]
    Overflow,
}
