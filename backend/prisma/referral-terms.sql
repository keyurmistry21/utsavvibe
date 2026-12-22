-- Apply once to existing referral tables. Existing orders retain the original terms.
ALTER TABLE ReferralMember
  ADD COLUMN rewardMinor INT NOT NULL DEFAULT 500,
  ADD COLUMN waitDays INT NOT NULL DEFAULT 14;
