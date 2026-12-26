import rankingsLock from '../data/rankings.lock.json';
import brandsCoreRaw from '../data/brands-core.json';
import brandsEd1 from '../data/brands-editorial-1-10.json';
import brandsEd2 from '../data/brands-editorial-11-20.json';
import plansRaw from '../data/plans.json';
import articlesPart1 from '../data/articles-part1.json';
import articlesPart2 from '../data/articles-part2.json';
import articlesB2S1 from '../data/articles-b2-s1.json';
import articlesB2S2 from '../data/articles-b2-s2.json';
import articlesB2S3 from '../data/articles-b2-s3.json';
import articlesB2S4 from '../data/articles-b2-s4.json';
import articlesB2S5 from '../data/articles-b2-s5.json';
import articlesB3S1 from '../data/articles-b3-s1.json';
import articlesB3S2 from '../data/articles-b3-s2.json';
import articlesB3S3 from '../data/articles-b3-s3.json';
import articlesB3S4 from '../data/articles-b3-s4.json';
import articlesB3S5 from '../data/articles-b3-s5.json';
import articlesB4S1 from '../data/articles-b4-s1.json';
import articlesB4S2 from '../data/articles-b4-s2.json';
import articlesB4S3 from '../data/articles-b4-s3.json';
import articlesB4S4 from '../data/articles-b4-s4.json';
import articlesB4S5 from '../data/articles-b4-s5.json';
import articlesB5S1 from '../data/articles-b5-s1.json';
import articlesB5S2 from '../data/articles-b5-s2.json';
import articlesB5S3 from '../data/articles-b5-s3.json';
import articlesB5S4 from '../data/articles-b5-s4.json';
import homeFaqsRaw from '../data/home-faqs.json';
import {
  BrandProfileSchema,
  RawPlanSchema,
  ArticleSchema,
  FaqItemSchema,
  type BrandProfile,
  type RawPlan,
  type Article,
  type FaqItem,
} from './schemas';
import { computePlanPrice, getBrandEntrySummary } from './pricing';

const editorialMap: Record<string, Record<string, unknown>> = {
  ...(brandsEd1 as Record<string, Record<string, unknown>>),
  ...(brandsEd2 as Record<string, Record<string, unknown>>),
};

export const RANKINGS_LOCK = rankingsLock;

export function getPlans(): RawPlan[] {
  return (plansRaw as unknown[]).map((p) => RawPlanSchema.parse(p));
}

export function getBrands(): BrandProfile[] {
  const rankMap = new Map(rankingsLock.rankings.map((r) => [r.slug, r.rank]));
  return (brandsCoreRaw as Array<Record<string, unknown>>)
    .map((core) => {
      const slug = String(core.slug);
      const ed = editorialMap[slug];
      if (!ed) throw new Error(`Missing editorial profile for brand: ${slug}`);
      return BrandProfileSchema.parse({
        ...core,
        ...ed,
        rank: rankMap.get(slug) ?? core.rank,
      });
    })
    .sort((a, b) => a.rank - b.rank);
}

export function getBrandBySlug(slug: string): BrandProfile | undefined {
  return getBrands().find((b) => b.slug === slug);
}

export function getBrandPlans(slug: string) {
  return getPlans()
    .filter((p) => p.brandSlug === slug)
    .map((plan) => ({ plan, price: computePlanPrice(plan) }));
}

export function getBrandEntry(slug: string) {
  return getBrandEntrySummary(getPlans(), slug);
}

export function getArticles(): Article[] {
  return [
    ...(articlesPart1 as unknown[]),
    ...(articlesPart2 as unknown[]),
    ...(articlesB2S1 as unknown[]),
    ...(articlesB2S2 as unknown[]),
    ...(articlesB2S3 as unknown[]),
    ...(articlesB2S4 as unknown[]),
    ...(articlesB2S5 as unknown[]),
    ...(articlesB3S1 as unknown[]),
    ...(articlesB3S2 as unknown[]),
    ...(articlesB3S3 as unknown[]),
    ...(articlesB3S4 as unknown[]),
    ...(articlesB3S5 as unknown[]),
    ...(articlesB4S1 as unknown[]),
    ...(articlesB4S2 as unknown[]),
    ...(articlesB4S3 as unknown[]),
    ...(articlesB4S4 as unknown[]),
    ...(articlesB4S5 as unknown[]),
    ...(articlesB5S1 as unknown[]),
    ...(articlesB5S2 as unknown[]),
    ...(articlesB5S3 as unknown[]),
    ...(articlesB5S4 as unknown[]),
  ]
    .map((a) => ArticleSchema.parse(a))
    .sort((a, b) => {
      if (a.datePublished !== b.datePublished) return b.datePublished.localeCompare(a.datePublished);
      return a.id.localeCompare(b.id);
    });
}

export function getArticleBySlug(slug: string): Article | undefined {
  return getArticles().find((a) => a.slug === slug);
}

export function getHomeFaqs(): FaqItem[] {
  return (homeFaqsRaw as unknown[]).map((f) => FaqItemSchema.parse(f));
}

export function getAllUniqueFaqs(): FaqItem[] {
  const home = getHomeFaqs();
  const brandFaqs = getBrands().flatMap((b) => b.faqs);
  const articleFaqs = getArticles().flatMap((a) => a.faqs);
  const all = [...home, ...brandFaqs, ...articleFaqs];
  const seen = new Set<string>();
  const unique: FaqItem[] = [];
  for (const item of all) {
    const key = item.question.trim();
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(item);
    }
  }
  return unique;
}

export function getSiteCounts() {
  const brands = getBrands();
  const plans = getPlans();
  const articles = getArticles();
  const homeFaqs = getHomeFaqs();
  const brandFaqCount = brands.reduce((acc, b) => acc + b.faqs.length, 0);
  const articleFaqCount = articles.reduce((acc, a) => acc + a.faqs.length, 0);
  const uniqueFaqs = getAllUniqueFaqs();
  return {
    brandCount: brands.length,
    planCount: plans.length,
    articleCount: articles.length,
    homeFaqCount: homeFaqs.length,
    brandFaqCount,
    articleFaqCount,
    totalFaqSum: homeFaqs.length + brandFaqCount + articleFaqCount,
    uniqueFaqCount: uniqueFaqs.length,
  };
}

export function buildFaqJsonLd(faqs: FaqItem[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: item.answer,
      },
    })),
  };
}
