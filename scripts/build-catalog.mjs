// Builds catalog.json from Apify's public API, no token needed.
// Sources: every Actor of USER listed in Apify Store, plus every name in extras.json
// (that covers public Actors that Store search does not list yet).
// extras.json adds what Apify does not know: category, unit, field list, icon, migration pages.
import { readFileSync, writeFileSync } from 'node:fs';

const USER = 'miskic';
const CATEGORY_NAMES = { ECOMMERCE: 'e-commerce', JOBS: 'jobs', REAL_ESTATE: 'real estate', SOCIAL_MEDIA: 'social media', LEAD_GENERATION: 'leads', TRAVEL: 'travel', NEWS: 'news', SEO_TOOLS: 'seo', MARKETING: 'marketing', AI: 'ai', DEVELOPER_TOOLS: 'developer tools' };

const extras = JSON.parse(readFileSync('extras.json', 'utf8'));

async function get(url) {
    const res = await fetch(url);
    if (!res.ok) return null;
    return JSON.parse((await res.text()).replace(/[\u0000-\u001f]+/g, ' '));
}

// Newest pricing record that has already started.
function currentPricing(infos) {
    const now = Date.now();
    return (infos ?? []).filter((p) => !p.startedAt || Date.parse(p.startedAt) <= now).at(-1) ?? null;
}

function priceLabel(pricing, unit) {
    const events = pricing?.pricingPerEvent?.actorChargeEvents ?? {};
    const primary = Object.values(events).find((e) => e.isPrimaryEvent) ?? events['apify-default-dataset-item'];
    if (!primary) return 'pay per result';
    const perItem = primary.eventTieredPricingUsd?.BRONZE?.tieredEventPriceUsd ?? primary.eventPriceUsd;
    if (perItem == null) return 'pay per result';
    return `$${(perItem * 1000).toFixed(2)} / 1,000 ${unit}`;
}

const store = (await get(`https://api.apify.com/v2/store?username=${USER}&limit=1000`))?.data?.items ?? [];
const actors = new Map(store.map((a) => [a.name, { ...a, pricing: a.currentPricingInfo }]));
for (const name of Object.keys(extras)) {
    if (actors.has(name)) continue;
    const a = (await get(`https://api.apify.com/v2/acts/${USER}~${name}`))?.data;
    if (a?.isPublic) actors.set(name, { ...a, pricing: currentPricing(a.pricingInfos) });
}

const items = [...actors.values()].map((a) => {
    const x = extras[a.name] ?? {};
    const unit = x.unit ?? 'results';
    return {
        id: a.name,
        title: String(a.title ?? a.name).split(' · ')[0],
        category: x.category ?? CATEGORY_NAMES[(a.categories ?? [])[0]] ?? 'other',
        summary: x.summary ?? a.description ?? '',
        outputs: x.outputs ?? [],
        price: priceLabel(a.pricing, unit),
        icon: x.icon ?? a.pictureUrl ?? 'favicon.svg',
        link: `https://apify.com/${USER}/${a.name}`,
        replaces: x.replaces ?? [],
        status: 'live',
        users30: a.stats?.totalUsers30Days ?? 0,
        rating: a.stats?.actorReviewRating ?? null,
    };
});
items.sort((a, b) => b.users30 - a.users30 || a.title.localeCompare(b.title));

// A failed Apify call must not wipe the live catalog: keep the old file when nothing came back.
if (items.length === 0) {
    console.log('catalog: no Actors returned, keeping the existing catalog.json');
} else {
    writeFileSync('catalog.json', JSON.stringify({ updatedAt: new Date().toISOString(), count: items.length, items }, null, 2) + '\n');
    console.log(`catalog: ${items.length} Actor(s)`);
}
