use anchor_lang::prelude::*;
use anchor_lang::system_program::{transfer, Transfer};

declare_id!("C3GoNEEjQuqMTV24UbctN11x8D9tv9qH7QbXeCE2eBEz");

#[program]
pub mod crowdfunding {
    use super::*;

    pub fn initialize_campaign(
        ctx: Context<InitializeCampaign>,
        title: String,
        description: String,
        goal_lamports: u64,
        deadline_unix: i64,
        campaign_seed: u64,
    ) -> Result<()> {
        require!(goal_lamports > 0, ErrorCode::InvalidGoal);
        let now = Clock::get()?.unix_timestamp;
        require!(deadline_unix > now, ErrorCode::InvalidDeadline);
        require!(
            title.len() <= 64 && description.len() <= 256,
            ErrorCode::TextTooLong
        );

        let campaign = &mut ctx.accounts.campaign;
        campaign.creator = ctx.accounts.creator.key();
        campaign.bump = ctx.bumps.campaign;
        campaign.goal_lamports = goal_lamports;
        campaign.deadline_unix = deadline_unix;
        campaign.total_raised = 0;
        campaign.title = title;
        campaign.description = description;
        campaign.is_withdrawn = false;
        campaign.campaign_seed = campaign_seed;
        Ok(())
    }

    pub fn contribute(ctx: Context<Contribute>, amount_lamports: u64) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let campaign = &mut ctx.accounts.campaign;
        require!(now <= campaign.deadline_unix, ErrorCode::CampaignEnded);
        require!(amount_lamports > 0, ErrorCode::InvalidAmount);

        // Transfer SOL from contributor to campaign PDA
        let ix = Transfer {
            from: ctx.accounts.contributor.to_account_info(),
            to: campaign.to_account_info(),
        };
        let cpi_ctx = CpiContext::new(ctx.accounts.system_program.to_account_info(), ix);
        transfer(cpi_ctx, amount_lamports)?;

        // update total
        campaign.total_raised = campaign
            .total_raised
            .checked_add(amount_lamports)
            .ok_or(ErrorCode::MathOverflow)?;
        Ok(())
    }

    pub fn withdraw(ctx: Context<Withdraw>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let campaign = &mut ctx.accounts.campaign;

        require_keys_eq!(
            campaign.creator,
            ctx.accounts.creator.key(),
            ErrorCode::Unauthorized
        );
        require!(!campaign.is_withdrawn, ErrorCode::AlreadyWithdrawn);
        require!(now >= campaign.deadline_unix, ErrorCode::TooEarlyToWithdraw);
        require!(
            campaign.total_raised >= campaign.goal_lamports,
            ErrorCode::GoalNotReached
        );

        // Keep rent-exempt minimum; only transfer the “excess” above it.
        let amount = campaign.to_account_info().lamports();
        let rent_exempt = Rent::get()?.minimum_balance(Campaign::SPACE);
        let transferable = amount.saturating_sub(rent_exempt);
        require!(transferable > 0, ErrorCode::NothingToWithdraw);

        // === Move lamports directly (program owns `campaign`) ===
        let from_info = campaign.to_account_info();
        let to_info = ctx.accounts.creator.to_account_info();

        **from_info.try_borrow_mut_lamports()? -= transferable;
        **to_info.try_borrow_mut_lamports()? += transferable;

        campaign.is_withdrawn = true;
        Ok(())
    }
}

#[derive(Accounts)]
#[instruction(title: String, description: String, goal_lamports: u64, deadline_unix: i64, campaign_seed: u64)]
pub struct InitializeCampaign<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,
    #[account(
        init,
        payer = creator,
        space = Campaign::SPACE,
        seeds = [b"campaign", creator.key().as_ref(), &campaign_seed.to_le_bytes()],
        bump
    )]
    pub campaign: Account<'info, Campaign>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Contribute<'info> {
    #[account(mut)]
    pub contributor: Signer<'info>,
    #[account(
        mut,
        seeds = [b"campaign", campaign.creator.as_ref(), &campaign.campaign_seed.to_le_bytes()],
        bump = campaign.bump
    )]
    pub campaign: Account<'info, Campaign>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Withdraw<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,
    #[account(
        mut,
        has_one = creator @ ErrorCode::Unauthorized,
        seeds = [b"campaign", campaign.creator.as_ref(), &campaign.campaign_seed.to_le_bytes()],
        bump = campaign.bump
    )]
    pub campaign: Account<'info, Campaign>,
    pub system_program: Program<'info, System>,
}

#[account]
pub struct Campaign {
    pub creator: Pubkey,
    pub bump: u8,
    pub goal_lamports: u64,
    pub deadline_unix: i64,
    pub total_raised: u64,
    pub title: String,
    pub description: String,
    pub is_withdrawn: bool,
    pub campaign_seed: u64,
}
impl Campaign {
    pub const TITLE_MAX: usize = 64;
    pub const DESC_MAX: usize = 256;
    pub const SPACE: usize =
        8 + 32 + 1 + 8 + 8 + 8 + 4 + Self::TITLE_MAX + 4 + Self::DESC_MAX + 1 + 8; // campaign_seed u64
}

#[error_code]
pub enum ErrorCode {
    #[msg("Goal must be > 0")]
    InvalidGoal,
    #[msg("Deadline must be in the future")]
    InvalidDeadline,
    #[msg("Text too long")]
    TextTooLong,
    #[msg("Campaign already ended")]
    CampaignEnded,
    #[msg("Invalid amount")]
    InvalidAmount,
    #[msg("Math overflow")]
    MathOverflow,
    #[msg("Only creator can do this")]
    Unauthorized,
    #[msg("Too early to withdraw")]
    TooEarlyToWithdraw,
    #[msg("Funding goal not reached")]
    GoalNotReached,
    #[msg("Already withdrawn")]
    AlreadyWithdrawn,
    #[msg("Nothing to withdraw")]
    NothingToWithdraw,
}
