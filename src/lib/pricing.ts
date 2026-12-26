import type { RawPlan } from './schemas';

export const HUANQIUTI_SLUG = 'huanqiuti' as const;
export const HUANQIUTI_DISCOUNT_MULTIPLIER = 0.8 as const;

export function roundMoney(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

export function formatCny(val: number): string {
  const r = roundMoney(val);
  return Number.isInteger(r) ? `¥${r}` : `¥${r.toFixed(2).replace(/0$/, '')}`;
}

export function formatUnitGb(cnyPerGb: number): string {
  const r = Math.round((cnyPerGb + Number.EPSILON) * 1000) / 1000;
  return `¥${r.toFixed(3).replace(/0$/, '')}/GB`;
}

/**
 * Strictly scoped by immutable brandSlug === 'huanqiuti'.
 * Other 19 brands MUST never pass through this discount multiplier.
 */
export function isHuanqiutiBrand(brandSlug: string): boolean {
  return brandSlug === HUANQIUTI_SLUG;
}

function applyHuanqiutiDiscount(originalPriceCny: number): number {
  return roundMoney(originalPriceCny * HUANQIUTI_DISCOUNT_MULTIPLIER);
}

export interface ComputedPlanPrice {
  brandSlug: string;
  originalPriceCny: number;
  displayPriceCny: number;
  hasDiscount: boolean;
  discountLabel: string | null;
  discountNote: string | null;
  isAnnualBilling: boolean;
  monthlyAvgCny: number | null;
  originalMonthlyAvgCny: number | null;
  totalAnnualGb: number | null;
  unitPricePerGb: number;
  cycleLabel: string;
  trafficDisplay: string;
  headlinePriceText: string;
  secondaryPriceText: string | null;
}

export function computePlanPrice(plan: RawPlan): ComputedPlanPrice {
  const hasDiscount = isHuanqiutiBrand(plan.brandSlug);
  const originalPriceCny = roundMoney(plan.priceCny);
  const displayPriceCny = hasDiscount ? applyHuanqiutiDiscount(originalPriceCny) : originalPriceCny;

  const isAnnualBilling = plan.cycleType === 'annual' || plan.quotaMode === 'annual_total_shared';
  const monthlyAvgCny = isAnnualBilling ? roundMoney(displayPriceCny / 12) : null;
  const originalMonthlyAvgCny = isAnnualBilling ? roundMoney(originalPriceCny / 12) : null;

  let totalAnnualGb: number | null = null;
  let effectiveGbForUnit = plan.trafficGb;
  let trafficDisplay = '';

  if (plan.quotaMode === 'onetime_no_expire') {
    trafficDisplay = `总计 ${plan.trafficGb}GB（不限时）`;
    effectiveGbForUnit = plan.trafficGb;
  } else if (plan.quotaMode === 'annual_total_shared') {
    // NEVER divide annual shared quota by 12!
    totalAnnualGb = plan.trafficGb;
    trafficDisplay = `全年共用 ${plan.trafficGb}GB`;
    effectiveGbForUnit = plan.trafficGb;
  } else if (plan.cycleType === 'annual') {
    totalAnnualGb = plan.trafficGb * 12;
    trafficDisplay = `${plan.trafficGb}GB/月（年计 ${totalAnnualGb}GB）`;
    effectiveGbForUnit = totalAnnualGb;
  } else {
    trafficDisplay = `${plan.trafficGb}GB/月`;
    effectiveGbForUnit = plan.trafficGb;
  }

  const unitPricePerGb = effectiveGbForUnit > 0 ? displayPriceCny / effectiveGbForUnit : 0;

  let cycleLabel = '月付';
  if (plan.cycleType === 'onetime') cycleLabel = '不限时包';
  else if (plan.quotaMode === 'annual_total_shared') cycleLabel = '年付总量';
  else if (plan.cycleType === 'annual') cycleLabel = '年付';

  let headlinePriceText = '';
  let secondaryPriceText: string | null = null;

  if (isAnnualBilling && monthlyAvgCny !== null) {
    // Annual plans MUST visually prioritize monthly average cost!
    headlinePriceText = `约 ${formatCny(monthlyAvgCny)}/月`;
    if (hasDiscount) {
      secondaryPriceText = `8折参考年付 ${formatCny(displayPriceCny)}（原 ${formatCny(originalPriceCny)}，一次支付）`;
    } else {
      secondaryPriceText = `年付 ${formatCny(displayPriceCny)}（一次支付）`;
    }
  } else if (plan.cycleType === 'onetime') {
    headlinePriceText = formatCny(displayPriceCny);
    secondaryPriceText = hasDiscount ? `8折参考（原 ${formatCny(originalPriceCny)}）· 一次买断` : '一次买断';
  } else {
    headlinePriceText = `${formatCny(displayPriceCny)}/月`;
    secondaryPriceText = hasDiscount ? `8折参考（原 ${formatCny(originalPriceCny)}/月）` : '按月续费';
  }

  return {
    brandSlug: plan.brandSlug,
    originalPriceCny,
    displayPriceCny,
    hasDiscount,
    discountLabel: hasDiscount ? '8折参考价' : null,
    discountNote: hasDiscount ? '参考价按原价×0.8测算，成交金额以结算页实显为准' : null,
    isAnnualBilling,
    monthlyAvgCny,
    originalMonthlyAvgCny,
    totalAnnualGb,
    unitPricePerGb,
    cycleLabel,
    trafficDisplay,
    headlinePriceText,
    secondaryPriceText,
  };
}

export function getBrandEntrySummary(plans: RawPlan[], brandSlug: string) {
  const brandPlans = plans.filter((p) => p.brandSlug === brandSlug);
  const computed = brandPlans.map((p) => ({ plan: p, price: computePlanPrice(p) }));
  const monthly = computed.filter((x) => x.plan.cycleType === 'monthly').sort((a, b) => a.price.displayPriceCny - b.price.displayPriceCny);
  const annual = computed.filter((x) => x.price.isAnnualBilling).sort((a, b) => (a.price.monthlyAvgCny ?? 9999) - (b.price.monthlyAvgCny ?? 9999));
  const onetime = computed.filter((x) => x.plan.cycleType === 'onetime').sort((a, b) => a.price.displayPriceCny - b.price.displayPriceCny);

  // Pick lowest monthly-equivalent entry for display clarity
  const primaryEntry = annual[0] ?? monthly[0] ?? onetime[0];
  const minMonthly = monthly[0] ?? null;
  const minAnnual = annual[0] ?? null;
  const minOnetime = onetime[0] ?? null;

  return {
    planCount: brandPlans.length,
    primaryEntry,
    minMonthly,
    minAnnual,
    minOnetime,
    hasMonthly: monthly.length > 0,
    hasAnnual: annual.length > 0,
    hasOnetime: onetime.length > 0,
    lowestMonthlyAvgCost: Math.min(
      ...computed.map((x) => (x.price.isAnnualBilling && x.price.monthlyAvgCny !== null ? x.price.monthlyAvgCny : x.plan.cycleType === 'monthly' ? x.price.displayPriceCny : 9999))
    ),
  };
}

export function countHanzi(text: string): number {
  const matches = text.match(/[\u4e00-\u9fff]/g);
  return matches ? matches.length : 0;
}
