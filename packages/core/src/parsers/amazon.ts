import {
  type BsrEntry,
  type BsrItemSnapshot,
  type LivePricingResult,
  type ProductSpecsResult,
  type RawExtractionPayload,
  type ReviewSentimentResult,
  type ShopIntelMode,
  type TransportMeta,
} from '../types.js';

const MARKETPLACE_CURRENCIES: Record<string, string> = {
  US: 'USD',
  UK: 'GBP',
  GB: 'GBP',
  DE: 'EUR',
  FR: 'EUR',
  IT: 'EUR',
  ES: 'EUR',
  NL: 'EUR',
  CA: 'CAD',
  JP: 'JPY',
  AU: 'AUD',
  IN: 'INR',
  MX: 'MXN',
  BR: 'BRL',
  SE: 'SEK',
  PL: 'PLN',
  SG: 'SGD',
  AE: 'AED',
  SA: 'SAR',
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function safeCodePoint(cp: number, fallback: string): string {
  if (!Number.isFinite(cp) || cp < 0 || cp > 0x10ffff) {
    return fallback;
  }
  return String.fromCodePoint(cp);
}

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (match, dec) => safeCodePoint(Number(dec), match))
    .replace(/&#x([0-9a-f]+);/gi, (match, hex) => safeCodePoint(parseInt(hex, 16), match));
}

export function stripTags(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function extractElementById(html: string, id: string): string | null {
  const escapedId = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const openRe = new RegExp(
    `<([a-z0-9]+)\\b[^>]*\\bid\\s*=\\s*["']${escapedId}["'][^>]*>`,
    'i',
  );
  const match = openRe.exec(html);
  if (!match) return null;

  const tagName = match[1].toLowerCase();
  const contentStart = match.index + match[0].length;
  const tagRe = new RegExp(`<(\\/)?${tagName}\\b[^>]*>`, 'gi');
  tagRe.lastIndex = contentStart;

  let depth = 1;
  let tagMatch: RegExpExecArray | null;
  while ((tagMatch = tagRe.exec(html)) !== null) {
    if (tagMatch[1]) {
      depth -= 1;
      if (depth === 0) {
        return html.slice(contentStart, tagMatch.index);
      }
    } else if (!tagMatch[0].endsWith('/>')) {
      depth += 1;
    }
  }
  return html.slice(contentStart);
}

function extractAllByDataHook(html: string, hook: string): string[] {
  const escapedHook = hook.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const openRe = new RegExp(
    `<([a-z0-9]+)\\b[^>]*\\bdata-hook\\s*=\\s*["']${escapedHook}["'][^>]*>`,
    'gi',
  );
  const results: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = openRe.exec(html)) !== null) {
    const tagName = match[1].toLowerCase();
    const contentStart = match.index + match[0].length;
    const tagRe = new RegExp(`<(\\/)?${tagName}\\b[^>]*>`, 'gi');
    tagRe.lastIndex = contentStart;

    let depth = 1;
    let tagMatch: RegExpExecArray | null;
    let endIdx = html.length;
    while ((tagMatch = tagRe.exec(html)) !== null) {
      if (tagMatch[1]) {
        depth -= 1;
        if (depth === 0) {
          endIdx = tagMatch.index;
          break;
        }
      } else if (!tagMatch[0].endsWith('/>')) {
        depth += 1;
      }
    }
    results.push(html.slice(contentStart, endIdx));
  }
  return results;
}

function parseNumber(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/,/g, '');
  const match = cleaned.match(/-?\d+(?:\.\d+)?/);
  if (!match) return null;
  const n = Number(match[0]);
  return Number.isFinite(n) ? n : null;
}

function inferCurrency(text: string | undefined, marketplace: string): string {
  if (text) {
    if (/£|GBP/i.test(text)) return 'GBP';
    if (/€|EUR/i.test(text)) return 'EUR';
    if (/CA\$|CAD/i.test(text)) return 'CAD';
    if (/AU\$|AUD/i.test(text)) return 'AUD';
    if (/¥|JPY/i.test(text)) return 'JPY';
    if (/₹|INR/i.test(text)) return 'INR';
    if (/\$|USD/i.test(text)) return MARKETPLACE_CURRENCIES[marketplace.toUpperCase()] ?? 'USD';
  }
  return MARKETPLACE_CURRENCIES[marketplace.toUpperCase()] ?? 'USD';
}

function normalizeSpecValue(raw: string): string | number | boolean {
  const trimmed = raw.trim();
  if (/^true$/i.test(trimmed)) return true;
  if (/^false$/i.test(trimmed)) return false;
  if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) {
    const n = Number(trimmed);
    if (Number.isFinite(n)) return n;
  }
  return trimmed;
}

function parseSpecsFromHtml(html: string): Record<string, string | number | boolean> {
  const specs: Record<string, string | number | boolean> = {};

  // Parse <tr><th>Key</th><td>Value</td></tr> rows
  const rowRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRe.exec(html)) !== null) {
    const rowHtml = rowMatch[1];
    const thMatch = rowHtml.match(/<th\b[^>]*>([\s\S]*?)<\/th>/i);
    const tdMatch = rowHtml.match(/<td\b[^>]*>([\s\S]*?)<\/td>/i);
    if (thMatch && tdMatch) {
      const key = stripTags(thMatch[1]).replace(/[:\u200f\u200e]+$/g, '').trim();
      const val = stripTags(tdMatch[1]).replace(/[\u200f\u200e]/g, '').trim();
      if (
        key &&
        val &&
        key.length <= 80 &&
        !/best sellers rank/i.test(key) &&
        !/customer reviews/i.test(key)
      ) {
        specs[key] = normalizeSpecValue(val);
      }
      continue;
    }

    // Two-column <td>Key</td><td>Value</td> (productOverview / prodDet)
    const tds = [...rowHtml.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)];
    if (tds.length === 2) {
      const key = stripTags(tds[0][1]).replace(/[:\u200f\u200e]+$/g, '').trim();
      const val = stripTags(tds[1][1]).replace(/[\u200f\u200e]/g, '').trim();
      if (key && val && key.length <= 80 && !/best sellers rank/i.test(key)) {
        specs[key] = normalizeSpecValue(val);
      }
    }
  }

  // Parse #detailBullets_feature_div list items: <span>Key :</span> <span>Value</span>
  const detailBullets = extractElementById(html, 'detailBullets_feature_div');
  if (detailBullets) {
    const liMatches = [...detailBullets.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)];
    for (const li of liMatches) {
      const text = stripTags(li[1]).replace(/[\u200f\u200e]/g, '');
      const colonIdx = text.indexOf(':');
      if (colonIdx > 0) {
        const key = text.slice(0, colonIdx).trim();
        const val = text.slice(colonIdx + 1).trim();
        if (
          key &&
          val &&
          key.length <= 80 &&
          !/best sellers rank/i.test(key) &&
          !/customer reviews/i.test(key)
        ) {
          specs[key] = normalizeSpecValue(val);
        }
      }
    }
  }

  return specs;
}

function parseVariationsFromHtml(html: string): Array<{ name: string; values: string[] }> {
  const variations: Array<{ name: string; values: string[] }> = [];
  const twister = extractElementById(html, 'twister') ?? html;

  const groupRe = /<div\b[^>]*\bid\s*=\s*["']variation_([a-z0-9_]+)["'][^>]*>([\s\S]*?)(?=<div\b[^>]*\bid\s*=\s*["']variation_|<\/form>|<\/div>\s*<\/div>\s*<\/div>|$)/gi;
  let match: RegExpExecArray | null;
  while ((match = groupRe.exec(twister)) !== null) {
    const rawName = match[1].replace(/_name$/i, '').replace(/_/g, ' ').trim();
    const block = match[2];
    const labelMatch = block.match(/<label\b[^>]*>([\s\S]*?)<\/label>/i);
    const name = labelMatch
      ? stripTags(labelMatch[1]).replace(/:\s*$/, '') || rawName
      : rawName;

    const valuesSet = new Set<string>();
    for (const opt of block.matchAll(/<option\b[^>]*>([\s\S]*?)<\/option>/gi)) {
      const val = stripTags(opt[1]);
      if (val && !/^select$/i.test(val)) valuesSet.add(val);
    }
    for (const img of block.matchAll(/\balt\s*=\s*["']([^"']+)["']/gi)) {
      const val = decodeHtmlEntities(img[1]).trim();
      if (val) valuesSet.add(val);
    }
    for (const span of block.matchAll(/<span\b[^>]*class\s*=\s*["'][^"']*swatch[^"']*["'][^>]*>([\s\S]*?)<\/span>/gi)) {
      const val = stripTags(span[1]);
      if (val) valuesSet.add(val);
    }
    for (const btn of block.matchAll(/<p\b[^>]*class\s*=\s*["'][^"']*a-text-left[^"']*["'][^>]*>([\s\S]*?)<\/p>/gi)) {
      const val = stripTags(btn[1]);
      if (val) valuesSet.add(val);
    }
    if (valuesSet.size === 0) {
      const selMatch = block.match(/<span\b[^>]*class\s*=\s*["'][^"']*selection[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
      if (selMatch) {
        const val = stripTags(selMatch[1]);
        if (val) valuesSet.add(val);
      }
    }

    if (name && valuesSet.size > 0) {
      variations.push({ name, values: [...valuesSet] });
    }
  }

  return variations;
}

function parseFulfillment(
  html: string,
  markdown?: string,
  structured?: Record<string, unknown>,
): { fulfillment: 'FBA' | 'FBM' | 'Amazon' | 'Unknown'; seller?: string } {
  if (structured) {
    const rawFulfillment =
      typeof structured.fulfillment === 'string'
        ? structured.fulfillment.trim().toUpperCase()
        : undefined;
    const seller =
      typeof structured.seller === 'string' && structured.seller.trim()
        ? structured.seller.trim()
        : isPlainObject(structured.seller) &&
            typeof structured.seller.name === 'string' &&
            structured.seller.name.trim()
          ? structured.seller.name.trim()
          : undefined;
    if (
      rawFulfillment === 'FBA' ||
      rawFulfillment === 'FBM' ||
      rawFulfillment === 'AMAZON'
    ) {
      return {
        fulfillment: rawFulfillment === 'AMAZON' ? 'Amazon' : rawFulfillment,
        seller,
      };
    }
    if (seller && /^amazon(?:\.[a-z.]+)?$/i.test(seller)) {
      return { fulfillment: 'Amazon', seller };
    }
  }

  const buyboxArea =
    extractElementById(html, 'tabular-buybox') ??
    extractElementById(html, 'merchant-info') ??
    extractElementById(html, 'shipsFromSoldByInsideBuyBox_feature_div') ??
    extractElementById(html, 'fulfillerInfoFeature_feature_div') ??
    '';

  const toLineText = (fragment: string) =>
    decodeHtmlEntities(
      fragment
        .replace(/<\/(?:span|div|tr|td|th|li|p|a)\s*>|<br\s*\/?>/gi, '\n')
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' '),
    )
      .replace(/[ \t\r]+/g, ' ')
      .replace(/\n+/g, '\n');

  const buyboxLines = toLineText(buyboxArea);
  const htmlLines = toLineText(html.slice(0, 16000));
  const combinedText = `${buyboxLines}\n${markdown ?? ''}\n${htmlLines}`;

  let seller: string | undefined;
  const sellerSource = buyboxLines.trim() ? buyboxLines : combinedText;
  const soldByMatch = sellerSource.match(
    /Sold by\s+([A-Za-z0-9 &.,'’\-()]+?)(?=\s+and\s+Fulfilled|\s+Ships from|[.\n<]|$)/i,
  );
  if (soldByMatch?.[1]) {
    seller = soldByMatch[1].trim();
  }

  const shipsFromAmazon = /ships from\s+amazon/i.test(combinedText) || /fulfilled by amazon/i.test(combinedText);
  const soldByAmazon = /sold by\s+amazon/i.test(combinedText) || /ships from and sold by amazon/i.test(combinedText);

  if (soldByAmazon) {
    return { fulfillment: 'Amazon', seller: seller ?? 'Amazon' };
  }
  if (shipsFromAmazon) {
    return { fulfillment: 'FBA', seller };
  }
  if (/sold by\s+/i.test(combinedText) && /ships from\s+/i.test(combinedText)) {
    return { fulfillment: 'FBM', seller };
  }

  return { fulfillment: 'Unknown', seller };
}

function buildTransportMeta(
  mode: ShopIntelMode,
  payload: RawExtractionPayload,
): TransportMeta {
  return {
    mode,
    provider: payload.engineUsed,
    cached: false,
  };
}

export function parseProductSpecs(
  payload: RawExtractionPayload,
  ctx: { asin: string; url: string; marketplace: string; mode: ShopIntelMode; now?: Date },
): ProductSpecsResult {
  const html = payload.html ?? '';
  const markdown = payload.markdown ?? '';
  const structured = payload.structured;

  let title = '';
  if (structured && typeof structured.title === 'string') {
    title = structured.title.trim();
  }
  if (!title && html) {
    const titleEl =
      extractElementById(html, 'productTitle') ??
      extractElementById(html, 'title');
    if (titleEl) {
      title = stripTags(titleEl);
    } else {
      const h1Match = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
      if (h1Match) title = stripTags(h1Match[1]);
      else {
        const metaTitle = html.match(/<title>([\s\S]*?)<\/title>/i);
        if (metaTitle) title = stripTags(metaTitle[1]).replace(/\s*:\s*Amazon\.[^:]+$/i, '').trim();
      }
    }
  }
  if (!title && markdown) {
    const h1Md = markdown.match(/^#\s+(.+)$/m);
    if (h1Md) title = h1Md[1].trim();
  }

  const specs = parseSpecsFromHtml(html);
  if (structured && isPlainObject(structured.specs)) {
    for (const [k, v] of Object.entries(structured.specs)) {
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
        specs[k] = v;
      }
    }
  }
  if (structured && Array.isArray(structured.attributes)) {
    for (const item of structured.attributes) {
      if (isPlainObject(item) && typeof item.key === 'string' && item.value !== undefined) {
        specs[item.key] = normalizeSpecValue(String(item.value));
      }
    }
  }
  if (
    structured &&
    typeof structured.thumbnailImage === 'string' &&
    structured.thumbnailImage.trim() &&
    !('Image URL' in specs)
  ) {
    specs['Image URL'] = structured.thumbnailImage.trim();
  }
  if (
    structured &&
    typeof structured.description === 'string' &&
    structured.description.trim() &&
    !('Description' in specs)
  ) {
    specs['Description'] = structured.description.trim();
  }

  let brand = '';
  if (structured && typeof structured.brand === 'string') {
    brand = structured.brand.trim();
  }
  if (!brand && html) {
    const byline = extractElementById(html, 'bylineInfo') ?? extractElementById(html, 'brand');
    if (byline) {
      brand = stripTags(byline)
        .replace(/^Visit the\s+/i, '')
        .replace(/\s+Store$/i, '')
        .replace(/^Brand:\s*/i, '')
        .trim();
    }
  }
  if (!brand && typeof specs.Brand === 'string') {
    brand = specs.Brand;
  }
  if (!brand && markdown) {
    const brandMd = markdown.match(/(?:^|\n)\*\*?Brand:?\*\*?\s*([^\n]+)/i);
    if (brandMd) brand = brandMd[1].trim();
  }

  const categoryPath: string[] = [];
  if (structured && Array.isArray(structured.categoryPath)) {
    for (const c of structured.categoryPath) {
      if (typeof c === 'string' && c.trim()) categoryPath.push(c.trim());
    }
  } else if (structured && Array.isArray(structured.breadCrumbs)) {
    for (const c of structured.breadCrumbs) {
      if (typeof c === 'string' && c.trim()) categoryPath.push(c.trim());
    }
  } else if (structured && typeof structured.breadCrumbs === 'string' && structured.breadCrumbs.trim()) {
    for (const part of structured.breadCrumbs.split(/[>›]/)) {
      const cleaned = part.trim();
      if (cleaned) categoryPath.push(cleaned);
    }
  }
  if (categoryPath.length === 0 && html) {
    const breadcrumbs = extractElementById(html, 'wayfinding-breadcrumbs_feature_div');
    if (breadcrumbs) {
      for (const a of breadcrumbs.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)) {
        const text = stripTags(a[1]);
        if (text) categoryPath.push(text);
      }
    }
  }

  const bulletPoints: string[] = [];
  if (structured && Array.isArray(structured.bulletPoints)) {
    for (const b of structured.bulletPoints) {
      if (typeof b === 'string' && b.trim()) bulletPoints.push(b.trim());
    }
  } else if (structured && Array.isArray(structured.features)) {
    for (const b of structured.features) {
      if (typeof b === 'string' && b.trim()) bulletPoints.push(b.trim());
    }
  }
  if (bulletPoints.length === 0 && html) {
    const bulletsEl = extractElementById(html, 'feature-bullets');
    if (bulletsEl) {
      for (const li of bulletsEl.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)) {
        const text = stripTags(li[1]);
        if (text && !/make sure this fits/i.test(text)) {
          bulletPoints.push(text);
        }
      }
    }
  }
  if (bulletPoints.length === 0 && markdown) {
    for (const line of markdown.split('\n')) {
      const m = line.match(/^\s*[-*]\s+(.+)/);
      if (m?.[1]) bulletPoints.push(m[1].trim());
    }
  }

  let variations = parseVariationsFromHtml(html);
  if (variations.length === 0 && structured && Array.isArray(structured.variations)) {
    variations = structured.variations
      .filter((v): v is { name: string; values: string[] } =>
        isPlainObject(v) && typeof v.name === 'string' && Array.isArray(v.values),
      )
      .map((v) => ({
        name: v.name,
        values: v.values.map((x) => String(x)),
      }));
  }

  const { fulfillment, seller } = parseFulfillment(html, markdown, structured);

  return {
    asin: ctx.asin,
    url: ctx.url,
    marketplace: ctx.marketplace,
    title,
    brand,
    fulfillment,
    ...(seller ? { seller } : {}),
    categoryPath,
    bulletPoints,
    specs,
    variations,
    transport: buildTransportMeta(ctx.mode, payload),
    capturedAt: (ctx.now ?? new Date()).toISOString(),
  };
}

function deriveThemesFromReviews(
  reviews: ReviewSentimentResult['sampleReviews'],
  html: string,
  structured?: Record<string, unknown>,
): ReviewSentimentResult['sentimentSummary'] {
  if (structured && isPlainObject(structured.sentimentSummary)) {
    const ss = structured.sentimentSummary;
    return {
      praiseThemes: Array.isArray(ss.praiseThemes) ? ss.praiseThemes.map(String) : [],
      defectThemes: Array.isArray(ss.defectThemes) ? ss.defectThemes.map(String) : [],
      ...(Array.isArray(ss.unansweredQuestions)
        ? { unansweredQuestions: ss.unansweredQuestions.map(String) }
        : {}),
    };
  }

  const praiseThemes: string[] = [];
  const defectThemes: string[] = [];

  for (const rev of reviews) {
    const phrase = (rev.title || rev.body.split(/[.!?]/)[0] || '').trim();
    if (!phrase) continue;
    if (rev.rating >= 4 && !praiseThemes.includes(phrase) && praiseThemes.length < 5) {
      praiseThemes.push(phrase);
    } else if (rev.rating <= 3 && !defectThemes.includes(phrase) && defectThemes.length < 5) {
      defectThemes.push(phrase);
    }
  }

  if (praiseThemes.length === 0 && html) {
    for (const aspect of extractAllByDataHook(html, 'cr-insights-widget-aspects')) {
      const text = stripTags(aspect);
      if (text && praiseThemes.length < 5) praiseThemes.push(text);
    }
  }

  return {
    praiseThemes,
    defectThemes,
  };
}

export function parseReviewSentiment(
  payload: RawExtractionPayload,
  ctx: { asin: string; url: string; marketplace: string; mode: ShopIntelMode; now?: Date },
): ReviewSentimentResult {
  const html = payload.html ?? '';
  const markdown = payload.markdown ?? '';
  const structured = payload.structured;

  let averageRating: number | null = null;
  if (structured) {
    averageRating =
      parseNumber(structured.averageRating) ??
      parseNumber(structured.stars) ??
      parseNumber(structured.rating);
  }
  if (averageRating === null && html) {
    const ratingHooks = extractAllByDataHook(html, 'rating-out-of-text');
    const acrPopover = extractElementById(html, 'acrPopover');
    const ratingSource = ratingHooks[0] ?? acrPopover ?? html;
    const m = stripTags(ratingSource).match(/(\d(?:\.\d)?)\s+out of\s+5/i);
    if (m) averageRating = Number(m[1]);
  }
  if (averageRating === null && markdown) {
    const m = markdown.match(/(\d(?:\.\d)?)\s+out of\s+5/i);
    if (m) averageRating = Number(m[1]);
  }

  let reviewCount: number | null = null;
  if (structured) {
    reviewCount =
      parseNumber(structured.reviewCount) ??
      parseNumber(structured.reviewsCount) ??
      parseNumber(structured.totalReviews);
  }
  if (reviewCount === null && html) {
    const totalHook = extractAllByDataHook(html, 'total-review-count')[0];
    const acrCount = extractElementById(html, 'acrCustomerReviewText');
    const countSource = totalHook ?? acrCount ?? '';
    if (countSource) {
      reviewCount = parseNumber(stripTags(countSource));
    } else {
      const m = stripTags(html).match(/([\d,]+)\s+(?:global\s+)?(?:ratings|customer reviews)/i);
      if (m) reviewCount = parseNumber(m[1]);
    }
  }
  if (reviewCount === null && markdown) {
    const m = markdown.match(/([\d,]+)\s+(?:global\s+)?(?:ratings|reviews)/i);
    if (m) reviewCount = parseNumber(m[1]);
  }

  const starDistribution: Record<'5' | '4' | '3' | '2' | '1', number> = {
    '5': 0,
    '4': 0,
    '3': 0,
    '2': 0,
    '1': 0,
  };
  if (structured && isPlainObject(structured.starDistribution)) {
    for (const k of ['5', '4', '3', '2', '1'] as const) {
      const val = parseNumber(structured.starDistribution[k]);
      if (val !== null) starDistribution[k] = val;
    }
  } else if (structured && isPlainObject(structured.starsBreakdown)) {
    for (const k of ['5', '4', '3', '2', '1'] as const) {
      const val =
        parseNumber(structured.starsBreakdown[`${k}star`]) ??
        parseNumber(structured.starsBreakdown[k]);
      if (val !== null) starDistribution[k] = val;
    }
  } else if (html) {
    const hist = extractElementById(html, 'histogramTable') ?? html;
    const rowText = stripTags(hist);
    for (const star of ['5', '4', '3', '2', '1'] as const) {
      const re = new RegExp(`${star}\\s*star\\s*(\\d+)%`, 'i');
      const m = rowText.match(re);
      if (m) starDistribution[star] = Number(m[1]);
    }
  }

  const sampleReviews: ReviewSentimentResult['sampleReviews'] = [];
  if (structured && Array.isArray(structured.sampleReviews)) {
    for (const r of structured.sampleReviews) {
      if (isPlainObject(r)) {
        sampleReviews.push({
          rating: parseNumber(r.rating) ?? 0,
          title: typeof r.title === 'string' ? r.title.trim() : '',
          body: typeof r.body === 'string' ? r.body.trim() : '',
          verified: Boolean(r.verified),
          ...(typeof r.date === 'string' ? { date: r.date } : {}),
        });
      }
    }
  } else if (structured && Array.isArray(structured.reviews)) {
    for (const r of structured.reviews) {
      if (isPlainObject(r)) {
        sampleReviews.push({
          rating: parseNumber(r.rating ?? r.stars) ?? 0,
          title: typeof r.title === 'string' ? r.title.trim() : '',
          body: typeof (r.body ?? r.text) === 'string' ? String(r.body ?? r.text).trim() : '',
          verified: Boolean(r.verified ?? r.isVerified),
          ...(typeof r.date === 'string' ? { date: r.date } : {}),
        });
      }
    }
  }

  if (sampleReviews.length === 0 && html) {
    const reviewBlocks = extractAllByDataHook(html, 'review');
    for (const block of reviewBlocks.slice(0, 10)) {
      const starBlock =
        extractAllByDataHook(block, 'review-star-rating')[0] ??
        extractAllByDataHook(block, 'cmps-review-star-rating')[0] ??
        '';
      const starMatch = stripTags(starBlock).match(/(\d(?:\.\d)?)\s+out of\s+5/i);
      const rating = starMatch ? Number(starMatch[1]) : 0;

      const titleBlock = extractAllByDataHook(block, 'review-title')[0] ?? '';
      const rawTitle = stripTags(titleBlock)
        .replace(/^\d(?:\.\d)?\s+out of\s+5\s+stars\s*/i, '')
        .trim();

      const bodyBlock = extractAllByDataHook(block, 'review-body')[0] ?? '';
      const body = stripTags(bodyBlock);

      const avpBlock = extractAllByDataHook(block, 'avp-badge')[0] ?? '';
      const verified = /verified purchase/i.test(avpBlock) || /verified purchase/i.test(block);

      const dateBlock = extractAllByDataHook(block, 'review-date')[0] ?? '';
      const date = stripTags(dateBlock) || undefined;

      if (rawTitle || body) {
        sampleReviews.push({
          rating,
          title: rawTitle,
          body,
          verified,
          ...(date ? { date } : {}),
        });
      }
    }
  }

  let verifiedPurchaseRatio: number | null = null;
  if (structured && typeof structured.verifiedPurchaseRatio === 'number') {
    verifiedPurchaseRatio = structured.verifiedPurchaseRatio;
  } else if (sampleReviews.length > 0) {
    const verifiedCount = sampleReviews.filter((r) => r.verified).length;
    verifiedPurchaseRatio = Math.round((verifiedCount / sampleReviews.length) * 100) / 100;
  }

  const sentimentSummary = deriveThemesFromReviews(sampleReviews, html, structured);

  return {
    asin: ctx.asin,
    url: ctx.url,
    marketplace: ctx.marketplace,
    averageRating,
    reviewCount,
    verifiedPurchaseRatio,
    starDistribution,
    sentimentSummary,
    sampleReviews,
    transport: buildTransportMeta(ctx.mode, payload),
    capturedAt: (ctx.now ?? new Date()).toISOString(),
  };
}

export function parseLivePricing(
  payload: RawExtractionPayload,
  ctx: { asin: string; url: string; marketplace: string; mode: ShopIntelMode; now?: Date },
): LivePricingResult {
  const html = payload.html ?? '';
  const markdown = payload.markdown ?? '';
  const structured = payload.structured;

  let buyBoxPrice: number | null = null;
  let priceCurrencyText = '';
  if (structured) {
    if (isPlainObject(structured.price)) {
      buyBoxPrice = parseNumber(structured.price.value ?? structured.price.amount);
      if (typeof structured.price.currency === 'string') {
        priceCurrencyText = structured.price.currency;
      }
    } else {
      buyBoxPrice = parseNumber(structured.buyBoxPrice ?? structured.price);
    }
  }

  if (buyBoxPrice === null && html) {
    const priceRegion =
      extractElementById(html, 'corePrice_feature_div') ??
      extractElementById(html, 'corePriceDisplay_desktop_feature_div') ??
      extractElementById(html, 'apex_desktop') ??
      extractElementById(html, 'priceblock_ourprice') ??
      extractElementById(html, 'priceblock_dealprice') ??
      html;

    const offscreen = priceRegion.match(
      /<span\b[^>]*class\s*=\s*["'][^"']*a-offscreen[^"']*["'][^>]*>([\s\S]*?)<\/span>/i,
    );
    if (offscreen) {
      const txt = stripTags(offscreen[1]);
      priceCurrencyText = txt;
      buyBoxPrice = parseNumber(txt);
    } else {
      const wholeMatch = priceRegion.match(/class\s*=\s*["'][^"']*a-price-whole[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
      const fracMatch = priceRegion.match(/class\s*=\s*["'][^"']*a-price-fraction[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
      if (wholeMatch) {
        const whole = stripTags(wholeMatch[1]).replace(/[^\d]/g, '');
        const frac = fracMatch ? stripTags(fracMatch[1]).replace(/[^\d]/g, '') : '00';
        buyBoxPrice = parseNumber(`${whole}.${frac}`);
        priceCurrencyText = stripTags(priceRegion).slice(0, 60);
      } else {
        const plainMatch = stripTags(priceRegion).match(/(?:US\$|CA\$|AU\$|[$£€¥₹])\s*[\d,]+(?:\.\d{2})?/);
        if (plainMatch) {
          priceCurrencyText = plainMatch[0];
          buyBoxPrice = parseNumber(plainMatch[0]);
        }
      }
    }
  }

  if (buyBoxPrice === null && markdown) {
    const m = markdown.match(/(?:US\$|CA\$|AU\$|[$£€¥₹])\s*[\d,]+(?:\.\d{2})?/);
    if (m) {
      priceCurrencyText = m[0];
      buyBoxPrice = parseNumber(m[0]);
    }
  }

  let listPrice: number | null = null;
  if (structured) {
    if (isPlainObject(structured.listPrice)) {
      listPrice = parseNumber(structured.listPrice.value ?? structured.listPrice.amount);
    } else {
      listPrice = parseNumber(structured.listPrice ?? structured.originalPrice);
    }
  }
  if (listPrice === null && html) {
    const basisMatch = html.match(
      /(?:basisPrice|a-text-price)[^>]*>[\s\S]*?<span\b[^>]*class\s*=\s*["'][^"']*a-offscreen[^"']*["'][^>]*>([\s\S]*?)<\/span>/i,
    );
    if (basisMatch) {
      listPrice = parseNumber(stripTags(basisMatch[1]));
    } else {
      const listMatch = stripTags(html).match(/(?:List Price|Typical price|Was):\s*(?:US\$|CA\$|AU\$|[$£€¥₹])?\s*([\d,]+(?:\.\d{2})?)/i);
      if (listMatch) listPrice = parseNumber(listMatch[1]);
    }
  }

  let coupon: { type: 'fixed' | 'percent'; amount: number } | null = null;
  if (structured && isPlainObject(structured.coupon)) {
    const type = structured.coupon.type === 'percent' ? 'percent' : 'fixed';
    const amount = parseNumber(structured.coupon.amount);
    if (amount !== null) coupon = { type, amount };
  }
  if (!coupon && html) {
    const couponRegion =
      extractElementById(html, 'couponBadgeRegularVpc') ??
      extractElementById(html, 'promoPriceBlockMessage_feature_div') ??
      '';
    const couponText = stripTags(couponRegion || html);
    const pctMatch = couponText.match(/(?:Apply|Save)\s+(\d+(?:\.\d+)?)%\s+coupon|(\d+(?:\.\d+)?)%\s+off\s+coupon/i);
    const fixedMatch = couponText.match(/(?:Apply|Save)\s+(?:[$£€¥₹]|USD\s*)(\d+(?:\.\d+)?)\s+coupon/i);
    if (pctMatch) {
      coupon = { type: 'percent', amount: Number(pctMatch[1] ?? pctMatch[2]) };
    } else if (fixedMatch) {
      coupon = { type: 'fixed', amount: Number(fixedMatch[1]) };
    }
  }

  let subscribeAndSavePercent: number | null = null;
  if (structured && structured.subscribeAndSavePercent !== undefined) {
    subscribeAndSavePercent = parseNumber(structured.subscribeAndSavePercent);
  } else if (html) {
    const snsEl = extractElementById(html, 'snsAccordionRowMiddle') ?? html;
    const snsMatch = stripTags(snsEl).match(/Save\s+(\d+(?:\.\d+)?)%\s+(?:with|on)\s+Subscribe\s*&\s*Save/i);
    if (snsMatch) subscribeAndSavePercent = Number(snsMatch[1]);
  }

  let dealBadge: string | null = null;
  if (structured && typeof structured.dealBadge === 'string') {
    dealBadge = structured.dealBadge.trim() || null;
  } else if (html) {
    const dealEl = extractElementById(html, 'dealBadge_feature_div');
    if (dealEl) {
      const txt = stripTags(dealEl);
      if (txt) dealBadge = txt;
    } else {
      const badgeMatch = html.match(/class\s*=\s*["'][^"']*dealBadgeText[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
      if (badgeMatch) dealBadge = stripTags(badgeMatch[1]) || null;
    }
  }

  let stockText: string | undefined;
  let inStock = true;
  if (structured && typeof structured.inStock === 'boolean') {
    inStock = structured.inStock;
    if (typeof structured.stockText === 'string' && structured.stockText.trim()) {
      stockText = structured.stockText.trim();
    } else if (typeof structured.inStockText === 'string' && structured.inStockText.trim()) {
      stockText = structured.inStockText.trim();
    } else if (typeof structured.availability === 'string' && structured.availability.trim()) {
      stockText = structured.availability.trim();
    }
  } else if (html) {
    const availEl = extractElementById(html, 'availability');
    if (availEl) {
      stockText = stripTags(availEl);
      if (/currently unavailable|out of stock|temporarily out of stock/i.test(stockText)) {
        inStock = false;
      } else if (/in stock|available/i.test(stockText)) {
        inStock = true;
      }
    } else if (/currently unavailable/i.test(html)) {
      inStock = false;
      stockText = 'Currently unavailable';
    } else {
      inStock = buyBoxPrice !== null;
    }
  }

  let offerCount: number | null = null;
  let lowestOfferPrice: number | null = null;
  if (structured) {
    offerCount = parseNumber(structured.offerCount);
    lowestOfferPrice = parseNumber(structured.lowestOfferPrice);
  }
  if ((offerCount === null || lowestOfferPrice === null) && html) {
    const olpEl = extractElementById(html, 'olp_feature_div') ?? html;
    const olpText = stripTags(olpEl);
    const olpMatch = olpText.match(/(?:New|All Offers)\s*\((\d+)\)\s*from\s*(?:US\$|CA\$|AU\$|[$£€¥₹])?\s*([\d,]+(?:\.\d{2})?)/i);
    if (olpMatch) {
      if (offerCount === null) offerCount = Number(olpMatch[1]);
      if (lowestOfferPrice === null) lowestOfferPrice = parseNumber(olpMatch[2]);
    }
  }

  const rawStructuredCurrency =
    structured && typeof structured.currency === 'string' ? structured.currency.trim() : '';
  const currency =
    /^[A-Z]{3}$/.test(rawStructuredCurrency)
      ? rawStructuredCurrency
      : inferCurrency(rawStructuredCurrency || priceCurrencyText, ctx.marketplace);

  return {
    asin: ctx.asin,
    url: ctx.url,
    marketplace: ctx.marketplace,
    currency,
    buyBoxPrice,
    listPrice,
    coupon,
    subscribeAndSavePercent,
    dealBadge,
    inStock,
    ...(stockText ? { stockText } : {}),
    offerCount,
    lowestOfferPrice,
    transport: buildTransportMeta(ctx.mode, payload),
    capturedAt: (ctx.now ?? new Date()).toISOString(),
  };
}

export function parseBsrEntries(
  html: string,
  markdown?: string,
  structured?: Record<string, unknown>,
): BsrEntry[] {
  const entries: BsrEntry[] = [];
  const seen = new Set<string>();

  const pushEntry = (category: string, rank: number) => {
    const cleanCat = category.replace(/\s*\(See Top \d+.*?\)/gi, '').trim();
    if (!cleanCat || !Number.isFinite(rank) || rank <= 0) return;
    const key = `${cleanCat.toLowerCase()}::${rank}`;
    if (!seen.has(key)) {
      seen.add(key);
      entries.push({ category: cleanCat, rank });
    }
  };

  if (structured) {
    const rawList = Array.isArray(structured.bsr)
      ? structured.bsr
      : Array.isArray(structured.bestsellerRanks)
        ? structured.bestsellerRanks
        : Array.isArray(structured.bestSellersRank)
          ? structured.bestSellersRank
          : [];
    for (const item of rawList) {
      if (isPlainObject(item)) {
        const rank = parseNumber(item.rank);
        const category =
          typeof item.category === 'string'
            ? item.category
            : typeof item.categoryName === 'string'
              ? item.categoryName
              : typeof item.category_name === 'string'
                ? item.category_name
                : '';
        if (rank !== null && category) {
          pushEntry(category, rank);
        }
      } else if (typeof item === 'string') {
        const m = item.match(/#([\d,]+)\s+in\s+([^(#\n]{2,80}?)(?=\s*\(See Top|$)/i);
        if (m) {
          const rank = parseNumber(m[1]);
          if (rank !== null) pushEntry(m[2], rank);
        }
      }
    }
  }

  if (entries.length === 0 && html) {
    const bsrArea =
      extractElementById(html, 'SalesRank') ??
      extractElementById(html, 'productDetails_detailBullets_sections1') ??
      extractElementById(html, 'detailBulletsWrapper_feature_div') ??
      html;
    const lineNormalized = decodeHtmlEntities(
      bsrArea
        .replace(/<\/(?:tr|td|th|li|div|p)\s*>|<br\s*\/?>/gi, '\n')
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' '),
    )
      .replace(/[ \t\r]+/g, ' ')
      .replace(/\n+/g, '\n');
    const rankRe = /#([\d,]+)\s+in\s+([^(#\n]{2,80}?)(?=\s*\(See Top|\s*#[\d,]+\s+in\s+|\n|$)/gi;
    let match: RegExpExecArray | null;
    while ((match = rankRe.exec(lineNormalized)) !== null) {
      const rank = parseNumber(match[1]);
      if (rank !== null) pushEntry(match[2], rank);
    }
  }

  if (entries.length === 0 && markdown) {
    const rankRe = /#([\d,]+)\s+in\s+([^(#\n]{2,80}?)(?=\s*\(See Top|\s*#[\d,]+\s+in\s+|$)/gi;
    let match: RegExpExecArray | null;
    while ((match = rankRe.exec(markdown)) !== null) {
      const rank = parseNumber(match[1]);
      if (rank !== null) pushEntry(match[2], rank);
    }
  }

  return entries;
}

export function parseBsrItemSnapshot(
  payload: RawExtractionPayload,
  ctx: { asin: string; url: string; marketplace: string; mode: ShopIntelMode; now?: Date },
): BsrItemSnapshot {
  const specs = parseProductSpecs(payload, ctx);
  const pricing = parseLivePricing(payload, ctx);
  const reviews = parseReviewSentiment(payload, ctx);
  const bsr = parseBsrEntries(payload.html ?? '', payload.markdown, payload.structured);

  return {
    asin: ctx.asin,
    url: ctx.url,
    ...(specs.title ? { title: specs.title } : {}),
    price: pricing.buyBoxPrice,
    currency: pricing.currency,
    averageRating: reviews.averageRating,
    reviewCount: reviews.reviewCount,
    bsr,
  };
}
