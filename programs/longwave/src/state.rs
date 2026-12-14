use crate::maths::*;
use crate::LongwaveError;
use anchor_lang::prelude::*;

pub const FEED_SEED: &[u8] = b"feed";
pub const FEED_VERSION: u8 = 1;
/// Points kept for a chart. The oldest is overwritten.
pub const TRAIL: usize = 48;
/// A new trail point at most this often, so the trail covers about four minutes.
pub const TRAIL_STEP_MS: u64 = 5_000;
pub const TAU_1M: u64 = 60_000;
pub const TAU_5M: u64 = 300_000;
/// Clocks differ a little between a price source and the rollup.
pub const MAX_AHEAD_MS: u64 = 10_000;

#[account]
#[derive(InitSpace)]
pub struct Feed {
    pub version: u8,
    pub bump: u8,
    pub publisher: Pubkey,
    pub mint: Pubkey,
    /// Paid the deposit, and gets it back.
    pub opener: Pubkey,
    /// Latest price, in 1e-15 USD.
    pub price: u128,
    /// Time-weighted averages with one and five minute memories.
    pub avg_1m: u128,
    pub avg_5m: u128,
    /// Variance of returns per minute, ppm squared. See `maths::variance`.
    pub variance: u128,
    /// When the source saw the price, in unix milliseconds.
    pub source_ms: u64,
    /// The rollup's clock when it was posted, in unix milliseconds.
    pub posted_ms: u64,
    /// Dollars in the coin's pools, as the source reports it.
    pub reserve_usd: u64,
    pub updates: u64,
    pub trail_head: u8,
    pub trail_len: u8,
    pub trail: [Point; TRAIL],
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Default, InitSpace, Debug, PartialEq)]
pub struct Point {
    pub price: u128,
    pub at_ms: u64,
}

/// What a caller needs from a price. Zero switches a rule off, except `max_age_s`.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Default)]
pub struct Rules {
    pub max_age_s: u32,
    pub max_gap_bps: u32,
    pub max_jitter_bps: u32,
    pub min_reserve_usd: u64,
    pub low: u128,
    pub high: u128,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq)]
pub struct Quote {
    pub price: u128,
    pub avg_1m: u128,
    pub age_ms: u64,
    pub jitter_bps: u32,
}

impl Feed {
    pub fn owned_by(&self, key: &Pubkey) -> bool {
        *key == self.publisher || *key == self.opener
    }

    pub fn record(&mut self, price: u128, source_ms: u64, reserve_usd: u64, now_ms: u64) -> Result<()> {
        require!(price > 0 && price <= MAX_PRICE, LongwaveError::BadPrice);
        require!(source_ms >= self.source_ms, LongwaveError::OutOfOrder);
        require!(source_ms <= now_ms.saturating_add(MAX_AHEAD_MS), LongwaveError::FromTheFuture);

        if self.updates == 0 {
            self.avg_1m = price;
            self.avg_5m = price;
        } else {
            let dt = source_ms - self.source_ms;
            self.avg_1m = average(self.avg_1m, self.price, dt, TAU_1M);
            self.avg_5m = average(self.avg_5m, self.price, dt, TAU_5M);
            self.variance = variance(self.variance, gap_ppm(self.price, price), dt, TAU_5M);
        }
        self.price = price;
        self.source_ms = source_ms;
        self.posted_ms = now_ms;
        self.reserve_usd = reserve_usd;
        self.updates = self.updates.saturating_add(1);
        self.mark(price, source_ms);
        Ok(())
    }

    fn mark(&mut self, price: u128, at_ms: u64) {
        let newest = (self.trail_head as usize + TRAIL - 1) % TRAIL;
        if self.trail_len > 0 && at_ms.saturating_sub(self.trail[newest].at_ms) < TRAIL_STEP_MS {
            return;
        }
        self.trail[self.trail_head as usize] = Point { price, at_ms };
        self.trail_head = ((self.trail_head as usize + 1) % TRAIL) as u8;
        self.trail_len = (self.trail_len + 1).min(TRAIL as u8);
    }

    pub fn check(&self, rules: &Rules, now_ms: u64) -> Result<Quote> {
        require!(self.updates > 0, LongwaveError::Empty);
        let age_ms = now_ms.saturating_sub(self.source_ms);
        require!(age_ms <= rules.max_age_s as u64 * 1_000, LongwaveError::TooOld);
        let jitter = jitter_bps(self.variance);
        if rules.max_gap_bps > 0 {
            require!(gap_ppm(self.avg_1m, self.price) <= rules.max_gap_bps as u64 * 100, LongwaveError::TooFarFromAverage);
        }
        if rules.max_jitter_bps > 0 {
            require!(jitter <= rules.max_jitter_bps, LongwaveError::TooJumpy);
        }
        require!(self.reserve_usd >= rules.min_reserve_usd, LongwaveError::TooThin);
        require!(self.price >= rules.low && (rules.high == 0 || self.price <= rules.high), LongwaveError::OutOfRange);
        Ok(Quote { price: self.price, avg_1m: self.avg_1m, age_ms, jitter_bps: jitter })
    }

    /// Everything the source told us, gone. The identity stays so the account can be reused.
    pub fn wipe(&mut self) {
        *self = Feed {
            version: self.version,
            bump: self.bump,
            publisher: self.publisher,
            mint: self.mint,
            opener: self.opener,
            price: 0,
            avg_1m: 0,
            avg_5m: 0,
            variance: 0,
            source_ms: 0,
            posted_ms: 0,
            reserve_usd: 0,
            updates: 0,
            trail_head: 0,
            trail_len: 0,
            trail: [Point::default(); TRAIL],
        };
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const T0: u64 = 1_800_000_000_000;

    fn feed() -> Feed {
        let mut f = Feed {
            version: 1, bump: 0, publisher: Pubkey::default(), mint: Pubkey::default(), opener: Pubkey::default(), price: 0, avg_1m: 0, avg_5m: 0,
            variance: 0, source_ms: 0, posted_ms: 0, reserve_usd: 0, updates: 0, trail_head: 0, trail_len: 0,
            trail: [Point::default(); TRAIL],
        };
        f.wipe();
        f
    }
    fn rules() -> Rules {
        Rules { max_age_s: 30, ..Default::default() }
    }
    fn code(r: Result<impl core::fmt::Debug>) -> String {
        format!("{:?}", r.unwrap_err())
    }

    #[test]
    fn empty_feed_is_refused() {
        assert!(code(feed().check(&rules(), T0)).contains("Empty"));
    }

    #[test]
    fn rejects_bad_old_and_future_prices() {
        let mut f = feed();
        assert!(code(f.record(0, T0, 0, T0)).contains("BadPrice"));
        assert!(code(f.record(MAX_PRICE + 1, T0, 0, T0)).contains("BadPrice"));
        assert!(code(f.record(USD, T0 + 10_001, 0, T0)).contains("FromTheFuture"));
        f.record(USD, T0, 0, T0).unwrap();
        assert!(code(f.record(USD, T0 - 1, 0, T0)).contains("OutOfOrder"));
        assert_eq!(f.updates, 1);
    }

    #[test]
    fn guard_checks_age() {
        let mut f = feed();
        f.record(USD, T0, 0, T0).unwrap();
        assert!(f.check(&rules(), T0 + 30_000).is_ok());
        assert!(code(f.check(&rules(), T0 + 30_001)).contains("TooOld"));
    }

    #[test]
    fn one_odd_print_trips_the_guard_without_moving_the_average() {
        let mut f = feed();
        for i in 0..60 {
            f.record(USD, T0 + i * 1_000, 50_000, T0 + i * 1_000).unwrap();
        }
        f.record(2 * USD, T0 + 60_000, 50_000, T0 + 60_000).unwrap();
        assert_eq!(f.avg_1m, USD);
        let r = Rules { max_gap_bps: 500, ..rules() };
        assert!(code(f.check(&r, T0 + 60_000)).contains("TooFarFromAverage"));
        let r = Rules { max_jitter_bps: 200, ..rules() };
        assert!(code(f.check(&r, T0 + 60_000)).contains("TooJumpy"));
    }

    #[test]
    fn guard_checks_liquidity_and_range() {
        let mut f = feed();
        f.record(USD, T0, 900, T0).unwrap();
        assert!(code(f.check(&Rules { min_reserve_usd: 901, ..rules() }, T0)).contains("TooThin"));
        assert!(code(f.check(&Rules { low: USD + 1, ..rules() }, T0)).contains("OutOfRange"));
        assert!(code(f.check(&Rules { high: USD - 1, ..rules() }, T0)).contains("OutOfRange"));
        assert!(f.check(&Rules { low: USD, high: USD, min_reserve_usd: 900, ..rules() }, T0).is_ok());
    }

    #[test]
    fn trail_is_spaced_and_wraps() {
        let mut f = feed();
        for i in 0..600u64 {
            f.record(USD + i as u128, T0 + i * 1_000, 0, T0 + i * 1_000).unwrap();
        }
        assert_eq!(f.trail_len as usize, TRAIL);
        let newest = (f.trail_head as usize + TRAIL - 1) % TRAIL;
        assert_eq!(f.trail[newest].at_ms, T0 + 595_000);
        assert_eq!(f.trail[f.trail_head as usize].at_ms, T0 + 595_000 - 47 * 5_000);
    }

    #[test]
    fn wipe_leaves_no_price_behind() {
        let mut f = feed();
        f.record(USD, T0, 5, T0).unwrap();
        f.wipe();
        assert_eq!((f.price, f.avg_1m, f.avg_5m, f.reserve_usd, f.updates, f.trail_len), (0, 0, 0, 0, 0, 0));
        assert!(f.trail.iter().all(|p| *p == Point::default()));
    }
}
