//! Longwave: a live price for any Solana coin, readable by programs inside a MagicBlock rollup.
//!
//! MagicBlock's own oracle republishes Pyth Lazer. A coin Pyth does not list has no price there.
//! Here anyone can open a feed for any mint and publish to it; a reader picks the publisher it
//! trusts, because the publisher is part of the feed's address.
//!
//! Life of a feed: `open_feed` and `delegate_feed` on Solana, then `publish` and `guard` in the
//! rollup. Prices never reach Solana: `retire_feed` wipes them before the account goes back.
use anchor_lang::prelude::*;
use ephemeral_rollups_sdk::anchor::{delegate, ephemeral};
use ephemeral_rollups_sdk::consts::{MAGIC_CONTEXT_ID, MAGIC_PROGRAM_ID};
use ephemeral_rollups_sdk::cpi::DelegateConfig;
use ephemeral_rollups_sdk::ephem::MagicIntentBundleBuilder;

pub mod maths;
pub mod state;

pub use state::*;

declare_id!("3SqyrGEYaHN8CUXUU6aFQV7zrUa7FNCWLnd5cqjryJNy");

#[ephemeral]
#[program]
pub mod longwave {
    use super::*;

    /// On Solana: create an empty feed for `mint`. The publisher signs because the feed carries its
    /// name; the opener pays the deposit and can always get it back.
    pub fn open_feed(ctx: Context<OpenFeed>) -> Result<()> {
        let feed = &mut ctx.accounts.feed;
        feed.publisher = ctx.accounts.publisher.key();
        feed.opener = ctx.accounts.opener.key();
        feed.mint = ctx.accounts.mint.key();
        feed.bump = ctx.bumps.feed;
        feed.version = FEED_VERSION;
        Ok(())
    }

    /// On Solana: hand the feed to a rollup.
    pub fn delegate_feed(ctx: Context<DelegateFeed>, mint: Pubkey) -> Result<()> {
        let publisher = ctx.accounts.publisher.key();
        let seeds: &[&[u8]] = &[FEED_SEED, publisher.as_ref(), mint.as_ref()];
        let (pda, _) = Pubkey::find_program_address(seeds, &crate::ID);
        require_keys_eq!(ctx.accounts.pda.key(), pda, LongwaveError::WrongFeed);
        let validator = ctx.accounts.validator.as_ref().map(|v| v.key());
        ctx.accounts.delegate_pda(&ctx.accounts.opener, seeds, DelegateConfig { validator, ..Default::default() })?;
        Ok(())
    }

    /// In the rollup: the publisher posts what its source said, and the feed updates its own
    /// averages. `source_ms` is when the source saw the price, not when it was posted.
    pub fn publish(ctx: Context<Publish>, price: u128, source_ms: u64, reserve_usd: u64) -> Result<()> {
        let now_ms = now_ms()?;
        ctx.accounts.feed.record(price, source_ms, reserve_usd, now_ms)
    }

    /// In the rollup: fail unless the feed is good enough for the caller. Put it in front of any
    /// instruction that trades on the price; if it fails, the whole transaction does.
    /// Returns the price, so it can also be called by CPI.
    pub fn guard(ctx: Context<Guard>, rules: Rules) -> Result<Quote> {
        let quote = ctx.accounts.feed.check(&rules, now_ms()?)?;
        Ok(quote)
    }

    /// In the rollup: wipe the prices, then give the account back to Solana.
    pub fn retire_feed(ctx: Context<RetireFeed>) -> Result<()> {
        ctx.accounts.feed.wipe();
        ctx.accounts.feed.exit(&crate::ID)?;
        let ai = ctx.accounts.feed.to_account_info();
        MagicIntentBundleBuilder::new(
            ctx.accounts.authority.to_account_info(),
            ctx.accounts.magic_context.to_account_info(),
            ctx.accounts.magic_program.to_account_info(),
        )
        .commit_and_undelegate(&[ai])
        .build_and_invoke()?;
        Ok(())
    }

    /// On Solana, after `retire_feed`: the deposit goes back to whoever opened the feed.
    pub fn close_feed(_ctx: Context<CloseFeed>) -> Result<()> {
        Ok(())
    }
}

fn now_ms() -> Result<u64> {
    Ok((Clock::get()?.unix_timestamp.max(0) as u64).saturating_mul(1_000))
}

#[derive(Accounts)]
pub struct OpenFeed<'info> {
    #[account(init, payer = opener, space = 8 + Feed::INIT_SPACE,
        seeds = [FEED_SEED, publisher.key().as_ref(), mint.key().as_ref()], bump)]
    pub feed: Box<Account<'info, Feed>>,
    /// CHECK: only its address is used. A feed may price a mint that lives on another cluster,
    /// which is how the devnet deployment prices mainnet coins.
    pub mint: UncheckedAccount<'info>,
    pub publisher: Signer<'info>,
    #[account(mut)]
    pub opener: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[delegate]
#[derive(Accounts)]
pub struct DelegateFeed<'info> {
    /// CHECK: the feed PDA, checked in the handler
    #[account(mut, del)]
    pub pda: UncheckedAccount<'info>,
    pub publisher: Signer<'info>,
    #[account(mut)]
    pub opener: Signer<'info>,
    /// CHECK: the rollup validator to delegate to
    pub validator: Option<UncheckedAccount<'info>>,
}

#[derive(Accounts)]
pub struct Publish<'info> {
    #[account(mut, has_one = publisher @ LongwaveError::NotPublisher)]
    pub feed: Box<Account<'info, Feed>>,
    pub publisher: Signer<'info>,
}

#[derive(Accounts)]
pub struct Guard<'info> {
    pub feed: Box<Account<'info, Feed>>,
}

#[derive(Accounts)]
pub struct RetireFeed<'info> {
    #[account(mut, constraint = feed.owned_by(authority.key) @ LongwaveError::NotPublisher)]
    pub feed: Box<Account<'info, Feed>>,
    /// The publisher or the opener.
    #[account(mut)]
    pub authority: Signer<'info>,
    /// CHECK: magic program
    #[account(address = MAGIC_PROGRAM_ID)]
    pub magic_program: UncheckedAccount<'info>,
    /// CHECK: magic context
    #[account(mut, address = MAGIC_CONTEXT_ID)]
    pub magic_context: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct CloseFeed<'info> {
    #[account(mut, close = opener, has_one = opener, constraint = feed.owned_by(authority.key) @ LongwaveError::NotPublisher)]
    pub feed: Box<Account<'info, Feed>>,
    /// CHECK: matched against the feed; it only receives the deposit
    #[account(mut)]
    pub opener: UncheckedAccount<'info>,
    pub authority: Signer<'info>,
}

#[error_code]
pub enum LongwaveError {
    #[msg("Only this feed's publisher or opener can do that")]
    NotPublisher,
    #[msg("That account is not the feed for this mint and publisher")]
    WrongFeed,
    #[msg("Price must be above zero and below ten billion dollars")]
    BadPrice,
    #[msg("This price is older than the one already in the feed")]
    OutOfOrder,
    #[msg("The source time is in the future")]
    FromTheFuture,
    #[msg("The feed has no price yet")]
    Empty,
    #[msg("The price is too old")]
    TooOld,
    #[msg("The price is too far from its one-minute average")]
    TooFarFromAverage,
    #[msg("The price is too jumpy")]
    TooJumpy,
    #[msg("There is too little liquidity behind this price")]
    TooThin,
    #[msg("The price is outside the range the caller asked for")]
    OutOfRange,
}
