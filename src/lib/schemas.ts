import { z } from 'zod';

export const PlanCycleSchema = z.enum(['monthly', 'annual', 'onetime', 'custom']);
export const QuotaModeSchema = z.enum(['monthly_reset', 'annual_total_shared', 'onetime_no_expire']);

export const RawPlanSchema = z.object({
  id: z.string().min(1),
  brandSlug: z.string().min(1),
  brandName: z.string().min(1),
  name: z.string().min(1),
  cycleType: PlanCycleSchema,
  quotaMode: QuotaModeSchema,
  priceCny: z.number().positive(),
  trafficGb: z.number().positive(),
  resetNote: z.string().min(1),
  sourceSnapshotDate: z.string().min(1),
  status: z.literal('active_reference'),
});

export const FaqItemSchema = z.object({
  id: z.string().min(1),
  question: z.string().min(6),
  answer: z.string().min(40),
  topic: z.string().min(1),
  sourceType: z.enum(['home', 'brand', 'article']),
  sourceSlug: z.string().min(1),
  sourceTitle: z.string().min(1),
  sourceUrl: z.string().min(1),
});

export const BrandCoreSchema = z.object({
  slug: z.string().min(1),
  name: z.string().min(1),
  rank: z.number().int().min(1).max(20),
  lockRule: z.string().min(1),
  groupLabel: z.string().min(1),
  officialUrl: z.string().url().nullable(),
  affiliateUrl: z.string().url(),
  inviteCode: z.string().min(1),
  couponCode: z.string().nullable(),
  lineType: z.string().min(1),
  protocols: z.array(z.string().min(1)).min(1),
  protocolsLabel: z.string().min(1),
  planCount: z.number().int().positive(),
  hasHuanqiutiDiscount: z.boolean(),
  sourceSnapshotDate: z.string().min(1),
  dataUpdatedAt: z.string().min(1),
});

export const BrandProfileSchema = BrandCoreSchema.extend({
  tagline: z.string().min(8),
  summary: z.string().min(40),
  bestFor: z.array(z.string().min(2)).min(2),
  pricingObservation: z.string().min(30),
  selectionNote: z.string().min(30),
  caveat: z.string().min(15),
  faqs: z.array(FaqItemSchema).length(10),
});

export const ArticleSectionSchema = z.object({
  id: z.string().min(1),
  heading: z.string().min(2),
  answerFirst: z.string().min(25),
  paragraphs: z.array(z.string().min(30)).min(1),
  bullets: z.array(z.string().min(6)).optional(),
  table: z
    .object({
      caption: z.string().min(2),
      headers: z.array(z.string()).min(2),
      rows: z.array(z.array(z.string())).min(2),
    })
    .optional(),
});

export const ArticleSchema = z.object({
  id: z.string().min(1),
  slug: z.string().min(3),
  title: z.string().min(10),
  h1: z.string().min(8),
  description: z.string().min(40),
  category: z.string().min(2),
  articleType: z.enum(['guide', 'tutorial', 'troubleshooting', 'comparison', 'pricing', 'risk']),
  primaryKeyword: z.string().min(2),
  secondaryKeywords: z.array(z.string()).min(2),
  datePublished: z.string().min(10),
  dateModified: z.string().min(10),
  readingMinutes: z.number().int().min(3),
  summary: z.string().min(40),
  relatedBrands: z.array(z.string()).min(1),
  relatedLinks: z.array(z.object({ label: z.string(), href: z.string() })).min(2),
  sections: z.array(ArticleSectionSchema).min(3),
  conclusion: z.string().min(40),
  faqs: z.array(FaqItemSchema).length(10),
});

export type RawPlan = z.infer<typeof RawPlanSchema>;
export type FaqItem = z.infer<typeof FaqItemSchema>;
export type BrandCore = z.infer<typeof BrandCoreSchema>;
export type BrandProfile = z.infer<typeof BrandProfileSchema>;
export type Article = z.infer<typeof ArticleSchema>;
