export const referralCurrencies = ["GBP", "USD", "CAD"] as const;
export type ReferralCurrency = typeof referralCurrencies[number];
export type ReferralAmounts = { minimum: number; maximum: number; reward: number };
export type ReferralSettings = {
  enabled: boolean;
  percent: number;
  days: number;
  amounts: Record<ReferralCurrency, ReferralAmounts>;
};

const initial = { minimum: 5000, maximum: 1000, reward: 500 };
export const defaultReferrals: ReferralSettings = {
  enabled: false, percent: 10, days: 14,
  amounts: { GBP: { ...initial }, USD: { ...initial }, CAD: { ...initial } },
};
