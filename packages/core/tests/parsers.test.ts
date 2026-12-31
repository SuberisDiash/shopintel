import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveTarget } from '../dist/adapters/index.js';
import { ShopIntelError } from '../dist/types.js';
import {
  decodeHtmlEntities,
  parseBsrEntries,
  parseBsrItemSnapshot,
  parseLivePricing,
  parseProductSpecs,
  parseReviewSentiment,
} from '../dist/parsers/amazon.js';

const SAMPLE_PRODUCT_HTML = `<!doctype html>
<html>
<head><title>ExampleAudio QuietPro Headphones : Amazon.com</title></head>
<body>
  <div id="wayfinding-breadcrumbs_feature_div">
    <ul>
      <li><a href="/electronics">Electronics</a></li>
      <li><a href="/headphones">Headphones</a></li>
      <li><a href="/over-ear">Over-Ear Headphones</a></li>
    </ul>
  </div>
  <h1 id="title"><span id="productTitle">Wireless Noise Canceling Headphones</span></h1>
  <a id="bylineInfo" href="/stores/ExampleAudio">Visit the ExampleAudio Store</a>
  <div id="acrPopover" title="4.6 out of 5 stars"><span>4.6 out of 5 stars</span></div>
  <span id="acrCustomerReviewText">14,820 global ratings</span>

  <div id="corePrice_feature_div">
    <span class="a-price"><span class="a-offscreen">$278.00</span></span>
    <span class="basisPrice"><span class="a-price a-text-price"><span class="a-offscreen">$399.99</span></span></span>
  </div>
  <div id="dealBadge_feature_div"><span class="dealBadgeText">Limited time deal</span></div>
  <div id="couponBadgeRegularVpc"><span>Apply $20 coupon</span></div>
  <div id="snsAccordionRowMiddle"><span>Save 10% with Subscribe &amp; Save</span></div>
  <div id="availability"><span>In Stock</span></div>
  <div id="olp_feature_div"><span>New (4) from $275.00</span></div>
  <div id="tabular-buybox">
    <span>Ships from Amazon</span>
    <span>Sold by ExampleAudio Direct</span>
  </div>

  <div id="feature-bullets">
    <ul>
      <li><span class="a-list-item">Make sure this fits by entering your model number.</span></li>
      <li><span class="a-list-item">30-hour battery life with active noise cancellation</span></li>
      <li><span class="a-list-item">Bluetooth 5.2 multipoint connectivity</span></li>
    </ul>
  </div>

  <div id="twister">
    <div id="variation_color_name">
      <label>Color:</label>
      <img alt="Midnight Black" />
      <img alt="Silver" />
    </div>
  </div>

  <table id="productDetails_techSpec_section_1">
    <tr><th>Battery Life</th><td>30 Hours</td></tr>
    <tr><th>Connectivity</th><td>Bluetooth 5.2</td></tr>
    <tr><th>Item Weight</th><td>250 Grams</td></tr>
    <tr><th>Noise Canceling</th><td>true</td></tr>
  </table>

  <table id="productDetails_detailBullets_sections1">
    <tr>
      <th>Best Sellers Rank</th>
      <td>
        <span>#42 in Electronics (See Top 100 in Electronics)</span><br>
        <span>#3 in Over-Ear Headphones</span>
      </td>
    </tr>
    <tr>
      <th>Date First Available</th>
      <td>January 15, 2026</td>
    </tr>
  </table>

  <table id="histogramTable">
    <tr><td>5 star</td><td>76%</td></tr>
    <tr><td>4 star</td><td>14%</td></tr>
    <tr><td>3 star</td><td>5%</td></tr>
    <tr><td>2 star</td><td>2%</td></tr>
    <tr><td>1 star</td><td>3%</td></tr>
  </table>

  <div data-hook="review">
    <i data-hook="review-star-rating"><span>5.0 out of 5 stars</span></i>
    <a data-hook="review-title"><span>5.0 out of 5 stars Outstanding ANC isolation</span></a>
    <span data-hook="avp-badge">Verified Purchase</span>
    <span data-hook="review-date">Reviewed in the United States on December 1, 2026</span>
    <span data-hook="review-body">Earcup comfort is great on long flights.</span>
  </div>
  <div data-hook="review">
    <i data-hook="review-star-rating"><span>2.0 out of 5 stars</span></i>
    <a data-hook="review-title"><span>2.0 out of 5 stars Hinge creak after 6mo</span></a>
    <span data-hook="review-date">Reviewed in the United States on December 5, 2026</span>
    <span data-hook="review-body">Multipoint switch lag when switching laptops.</span>
  </div>
</body>
</html>`;

test('resolveTarget normalizes ASINs, extracts URLs, and rejects unsafe schemes', () => {
  const asinTarget = resolveTarget('b09xs7jwhh', 'US');
  assert.equal(asinTarget.asin, 'B09XS7JWHH');
  assert.equal(asinTarget.url, 'https://www.amazon.com/dp/B09XS7JWHH');
  assert.equal(asinTarget.marketplace, 'US');
  assert.equal(asinTarget.isAmazon, true);

  const ukUrl = resolveTarget('https://www.amazon.co.uk/gp/product/B09XS7JWHH?ref=1');
  assert.equal(ukUrl.asin, 'B09XS7JWHH');
  assert.equal(ukUrl.marketplace, 'UK');
  assert.equal(ukUrl.domain, 'www.amazon.co.uk');

  const nonAmazon = resolveTarget('https://shop.example.com/products/widget-pro');
  assert.equal(nonAmazon.isAmazon, false);
  assert.equal(nonAmazon.asin, 'widget-pro');

  for (const bad of [
    '',
    '   ',
    'short',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
  ]) {
    assert.throws(
      () => resolveTarget(bad),
      (err: unknown) => err instanceof ShopIntelError && err.code === 'INVALID_TARGET',
      `Expected INVALID_TARGET for ${bad}`,
    );
  }
});

test('parseProductSpecs extracts specs, breadcrumbs, variations, and fulfillment from HTML', () => {
  const fixedNow = new Date('2026-12-13T10:00:00Z');
  const res = parseProductSpecs(
    { html: SAMPLE_PRODUCT_HTML, engineUsed: 'fetch' },
    {
      asin: 'B09XS7JWHH',
      url: 'https://www.amazon.com/dp/B09XS7JWHH',
      marketplace: 'US',
      mode: 'local',
      now: fixedNow,
    },
  );

  assert.equal(res.asin, 'B09XS7JWHH');
  assert.equal(res.title, 'Wireless Noise Canceling Headphones');
  assert.equal(res.brand, 'ExampleAudio');
  assert.equal(res.fulfillment, 'FBA');
  assert.equal(res.seller, 'ExampleAudio Direct');
  assert.deepEqual(res.categoryPath, ['Electronics', 'Headphones', 'Over-Ear Headphones']);
  assert.deepEqual(res.bulletPoints, [
    '30-hour battery life with active noise cancellation',
    'Bluetooth 5.2 multipoint connectivity',
  ]);
  assert.equal(res.specs['Battery Life'], '30 Hours');
  assert.equal(res.specs['Connectivity'], 'Bluetooth 5.2');
  assert.equal(res.specs['Noise Canceling'], true);
  assert.deepEqual(res.variations, [
    { name: 'Color', values: ['Midnight Black', 'Silver'] },
  ]);
  assert.equal(res.capturedAt, '2026-12-13T10:00:00.000Z');
  assert.deepEqual(res.transport, { mode: 'local', provider: 'fetch', cached: false });
});

test('parseReviewSentiment extracts ratings, star distribution, verified ratio, and themes', () => {
  const res = parseReviewSentiment(
    { html: SAMPLE_PRODUCT_HTML, engineUsed: 'firecrawl' },
    {
      asin: 'B09XS7JWHH',
      url: 'https://www.amazon.com/dp/B09XS7JWHH',
      marketplace: 'US',
      mode: 'provider',
    },
  );

  assert.equal(res.averageRating, 4.6);
  assert.equal(res.reviewCount, 14820);
  assert.equal(res.verifiedPurchaseRatio, 0.5);
  assert.deepEqual(res.starDistribution, {
    '5': 76,
    '4': 14,
    '3': 5,
    '2': 2,
    '1': 3,
  });
  assert.equal(res.sampleReviews.length, 2);
  assert.equal(res.sampleReviews[0].verified, true);
  assert.equal(res.sampleReviews[1].verified, false);
  assert.ok(res.sentimentSummary.praiseThemes.includes('Outstanding ANC isolation'));
  assert.ok(res.sentimentSummary.defectThemes.includes('Hinge creak after 6mo'));
});

test('parseLivePricing extracts buy box, list price, coupon, SnS, deal badge, and offers', () => {
  const res = parseLivePricing(
    { html: SAMPLE_PRODUCT_HTML, engineUsed: 'brightdata' },
    {
      asin: 'B09XS7JWHH',
      url: 'https://www.amazon.com/dp/B09XS7JWHH',
      marketplace: 'US',
      mode: 'provider',
    },
  );

  assert.equal(res.currency, 'USD');
  assert.equal(res.buyBoxPrice, 278);
  assert.equal(res.listPrice, 399.99);
  assert.deepEqual(res.coupon, { type: 'fixed', amount: 20 });
  assert.equal(res.subscribeAndSavePercent, 10);
  assert.equal(res.dealBadge, 'Limited time deal');
  assert.equal(res.inStock, true);
  assert.equal(res.offerCount, 4);
  assert.equal(res.lowestOfferPrice, 275);
});

test('parseBsrEntries and parseBsrItemSnapshot extract clean BSR ranks without table row bleed', () => {
  const bsr = parseBsrEntries(SAMPLE_PRODUCT_HTML);
  assert.deepEqual(bsr, [
    { category: 'Electronics', rank: 42 },
    { category: 'Over-Ear Headphones', rank: 3 },
  ]);

  const snap = parseBsrItemSnapshot(
    { html: SAMPLE_PRODUCT_HTML, engineUsed: 'apify' },
    {
      asin: 'B09XS7JWHH',
      url: 'https://www.amazon.com/dp/B09XS7JWHH',
      marketplace: 'US',
      mode: 'provider',
    },
  );
  assert.equal(snap.title, 'Wireless Noise Canceling Headphones');
  assert.equal(snap.price, 278);
  assert.equal(snap.averageRating, 4.6);
  assert.equal(snap.reviewCount, 14820);
  assert.equal(snap.bsr.length, 2);
});

test('parsers handle structured Apify-style payloads and Firecrawl markdown', () => {
  const structuredPayload = {
    engineUsed: 'apify' as const,
    structured: {
      title: 'Structured Studio Monitor',
      brand: 'AudioLab',
      fulfillment: 'Amazon',
      price: { value: 199.5, currency: 'EUR' },
      listPrice: 249.99,
      inStock: false,
      stockText: 'Currently unavailable',
      stars: 4.8,
      reviewsCount: 320,
      bestsellerRanks: [{ category: 'Musical Instruments', rank: 12 }],
    },
  };

  const specs = parseProductSpecs(structuredPayload, {
    asin: 'B000000001',
    url: 'https://www.amazon.de/dp/B000000001',
    marketplace: 'DE',
    mode: 'provider',
  });
  assert.equal(specs.title, 'Structured Studio Monitor');
  assert.equal(specs.brand, 'AudioLab');
  assert.equal(specs.fulfillment, 'Amazon');

  const pricing = parseLivePricing(structuredPayload, {
    asin: 'B000000001',
    url: 'https://www.amazon.de/dp/B000000001',
    marketplace: 'DE',
    mode: 'provider',
  });
  assert.equal(pricing.currency, 'EUR');
  assert.equal(pricing.buyBoxPrice, 199.5);
  assert.equal(pricing.inStock, false);

  const mdSpecs = parseProductSpecs(
    {
      engineUsed: 'firecrawl',
      markdown: '# Markdown Espresso Scale\n**Brand:** BrewTech\n- 0.1g precision\n- USB-C rechargeable\n',
    },
    {
      asin: 'B000000002',
      url: 'https://www.amazon.com/dp/B000000002',
      marketplace: 'US',
      mode: 'provider',
    },
  );
  assert.equal(mdSpecs.title, 'Markdown Espresso Scale');
  assert.equal(mdSpecs.brand, 'BrewTech');
  assert.deepEqual(mdSpecs.bulletPoints, ['0.1g precision', 'USB-C rechargeable']);
});

test('decodeHtmlEntities and parseProductSpecs handle out-of-range numeric entities without throwing', () => {
  assert.equal(
    decodeHtmlEntities('Valid &#65; &#x42; and out-of-range &#99999999; &#x110000;'),
    'Valid A B and out-of-range &#99999999; &#x110000;',
  );

  const res = parseProductSpecs(
    {
      engineUsed: 'fetch',
      html: `<h1 id="productTitle">Widget &#99999999; Pro &#x110000;</h1>
             <a id="bylineInfo">Brand &#99999999; Co</a>`,
    },
    {
      asin: 'B000000003',
      url: 'https://www.amazon.com/dp/B000000003',
      marketplace: 'US',
      mode: 'local',
    },
  );
  assert.equal(res.title, 'Widget &#99999999; Pro &#x110000;');
  assert.equal(res.brand, 'Brand &#99999999; Co');
});

test('parsers normalize junglee~Amazon-crawler Apify payloads cleanly', () => {
  const crawlerPayload = {
    engineUsed: 'apify' as const,
    structured: {
      title: 'Crawler Noise Canceling Earbuds',
      brand: 'SoundCore',
      price: { value: 79.99, currency: '$' },
      listPrice: { value: 99.99, currency: '$' },
      stars: 4.5,
      reviewsCount: 4210,
      breadCrumbs: 'Electronics > Headphones > Earbud Headphones',
      bestSellersRank: [
        { category: 'Electronics', rank: 88 },
        '#4 in Earbud Headphones (See Top 100 in Electronics)',
      ],
      inStock: true,
      inStockText: 'In Stock.',
      thumbnailImage: 'https://images.example.com/earbuds.jpg',
      seller: { name: 'Amazon.com' },
    },
  };

  const ctx = {
    asin: 'B0C33XXS56',
    url: 'https://www.amazon.com/dp/B0C33XXS56',
    marketplace: 'US',
    mode: 'provider' as const,
  };

  const specs = parseProductSpecs(crawlerPayload, ctx);
  assert.equal(specs.title, 'Crawler Noise Canceling Earbuds');
  assert.equal(specs.brand, 'SoundCore');
  assert.equal(specs.fulfillment, 'Amazon');
  assert.deepEqual(specs.categoryPath, ['Electronics', 'Headphones', 'Earbud Headphones']);
  assert.equal(specs.specs['Image URL'], 'https://images.example.com/earbuds.jpg');

  const pricing = parseLivePricing(crawlerPayload, ctx);
  assert.equal(pricing.currency, 'USD');
  assert.equal(pricing.buyBoxPrice, 79.99);
  assert.equal(pricing.listPrice, 99.99);
  assert.equal(pricing.inStock, true);
  assert.equal(pricing.stockText, 'In Stock.');

  const reviews = parseReviewSentiment(crawlerPayload, ctx);
  assert.equal(reviews.averageRating, 4.5);
  assert.equal(reviews.reviewCount, 4210);

  const bsr = parseBsrItemSnapshot(crawlerPayload, ctx);
  assert.deepEqual(bsr.bsr, [
    { category: 'Electronics', rank: 88 },
    { category: 'Earbud Headphones', rank: 4 },
  ]);
});
