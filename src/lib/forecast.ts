import {
  renewalCalendarFromAssets,
  renewableAssets,
  type BillingCurrency,
  type RenewableAsset,
  type RenewalEntry,
} from "../../electron/services/renewals.mjs";
import { localDay } from "../../electron/services/reminders.mjs";
import type { Snapshot } from "./types";

export type CostSnapshot = Pick<
  Snapshot,
  "servers" | "domains" | "phoneNumbers" | "aiAssets" | "certs" | "services"
>;

type Subscription = RenewableAsset & {
  billing: NonNullable<RenewableAsset["billing"]>;
  annual: number;
};
type ForecastEntry = RenewalEntry & { billing: Subscription["billing"]; projected: boolean };
const FORECAST_MONTHS = 6;

export function forecast(snapshot: CostSnapshot, today: string, currency: BillingCurrency) {
  const { undated, ...summary } = forecastByCurrency(snapshot, today)[currency];
  return { ...summary, undated: undated.length };
}

export function forecastByCurrency(snapshot: CostSnapshot, today: string) {
  const now = new Date(today + "T12:00:00");
  const start = now.getMonth();
  const year = now.getFullYear();
  const months = Array.from({ length: FORECAST_MONTHS }, (_, i) =>
    localDay(new Date(year, start + i, 1)).slice(0, 7),
  );
  const subscriptions = { CNY: [] as Subscription[], USD: [] as Subscription[] };
  const dated: RenewableAsset[] = [];
  for (const asset of renewableAssets(snapshot)) {
    const { billing } = asset;
    if (!billing || billing.cycle === "once") continue;
    const annual = (Math.round(billing.amount * 100) * (billing.cycle === "month" ? 12 : 1)) / 100;
    subscriptions[billing.currency].push({ ...asset, billing, annual });
    if (asset.date) dated.push(asset);
  }
  const events = renewalCalendarFromAssets(dated, {
    from: today,
    to: localDay(new Date(year, start + FORECAST_MONTHS, 0)),
    now,
  });
  const buckets = {
    CNY: new Map<string, ForecastEntry[]>(),
    USD: new Map<string, ForecastEntry[]>(),
  };
  for (const event of events) {
    const { billing } = event;
    if (!billing) continue;
    const byMonth = buckets[billing.currency];
    const month = event.date.slice(0, 7);
    const entry = { ...event, billing };
    const items = byMonth.get(month);
    if (items) items.push(entry);
    else byMonth.set(month, [entry]);
  }

  const forCurrency = (currency: BillingCurrency) => {
    const ranked = subscriptions[currency].sort((a, b) => b.annual - a.annual);
    const annual = Math.round(ranked.reduce((sum, item) => sum + item.annual, 0) * 100) / 100;
    const plan = months.map((month) => {
      const items = buckets[currency].get(month) ?? [];
      const cents = items.reduce((sum, item) => sum + Math.round(item.billing.amount * 100), 0);
      return { month, items, amount: cents / 100 };
    });
    return { plan, subscriptions: ranked, annual, undated: ranked.filter((item) => !item.date) };
  };
  return { CNY: forCurrency("CNY"), USD: forCurrency("USD") };
}

/** 仅汇总有金额的续费标记。空月份没有可用记录，不代表没有消费。 */
export function recordedSpending(
  activity: import("./types").ActivityItem[],
  today: string,
  currency: BillingCurrency,
) {
  const now = new Date(today + "T12:00:00");
  const months = Array.from({ length: 3 }, (_, i) => ({
    month: localDay(new Date(now.getFullYear(), now.getMonth() - 2 + i, 1)).slice(0, 7),
    amount: 0,
    count: 0,
  }));
  for (const record of activity) {
    const payment = record.renewal;
    if (
      !payment ||
      payment.currency !== currency ||
      !Number.isFinite(payment.amount) ||
      payment.amount < 0
    )
      continue;
    const month = localDay(new Date(record.at)).slice(0, 7);
    const bucket = months.find((m) => m.month === month);
    if (bucket) {
      bucket.amount += Math.round(payment.amount * 100);
      bucket.count++;
    }
  }
  return months.map((m) => ({ ...m, amount: m.amount / 100 }));
}
