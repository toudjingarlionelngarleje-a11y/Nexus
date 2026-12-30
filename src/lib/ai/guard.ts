import { styleIds } from '../catalog';
import { asAdText, type Brief, type VariantSet } from '../domain';

function simplify(value: string) {
  return value
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\p{M}|\u0640/gu, '')
    .replace(/[٠-٩۰-۹]/g, (digit) => String(digit.charCodeAt(0) % 16))
    .replace(/\s+/g, ' ')
    .trim();
}
const numberPattern = /\d{1,3}(?:[ ,.\u066C]\d{3})+(?:[.,\u066B]\d{1,2})?|\d+(?:[.,\u066B]\d+)?/g;
function numberKey(number: string) {
  return number
    .replace(/[ \u066C]/g, '')
    .replace(/[.,](?=\d{3}(?:\D|$))/g, '')
    .replace(/[,\u066B]/g, '.')
    .replace(/^0+(?=\d)/, '');
}
function numberKeys(value: string) {
  return Array.from(simplify(value).matchAll(numberPattern), ([number]) => numberKey(number));
}
const sensitive = [
  /(?:\b(?:garanti(?:e|es|s)?|garanties?|warrant(?:y|ies)|guaranteed?|refund(?:s|ed)?|remboursement|rembourse|satisfait ou rembourse)\b|ضمان|مضمون|استرداد)/giu,
  /(?:\b(?:certifi(?:e|ee|ees|es|cation|cations)|certifi(?:ed|cation|cations)|accredit(?:e|ed|ation)|organic|biologique|approuve|approved|iso\s?\d+|label bio)\b|معتمد|شهادة|عضوي|مرخص)/giu,
  /(?:\b(?:reduction(?:s)?|remise(?:s)?|rabais|soldes|promo(?:tion)?|discount(?:s|ed)?|sale price|limited offer|limited time|last chance|derniere chance|offre limitee|temps limite|stock limite|in stock|en stock|stock epuisable)\b|خصم|تخفيض|لفترة محدودة|كمية محدودة|متوفر في المخزون)/giu,
  /(?:\b(?:gratuit(?:e|s|es)?|free(?: of charge)?|complimentary|livraison [\p{L}]+|delivery [\p{L}]+|next.day shipping)\b|مجانا|مجاني|توصيل مجاني|شحن مجاني)/giu,
  /(?:\b(?:waterproof|etanche|handmade|fait main|sans gluten|gluten.free|vegan|vegetalien|hypoallergen(?:ique|ic)|antibacterien|antibacterial|tested|teste cliniquement|clinically proven|best.selling|numero un|number one)\b|مقاوم للماء|صناعة يدوية|خال من الغلوتين|نباتي|مثبت سريريا)/giu,
];
const moneyWords =
  /(?:\b(?:fcfa|xaf|xof|usd|eur|cad|gbp|ngn|kes|egp|mad|dollars?|euros?|francs? cfa|dirhams?)\b|[$€£₦]|فرنك (?:افريقي|سي اف ايه)|دولار|يورو)/giu;
function anchoredCurrency(value: string) {
  return value
    .replace(/francs? cfa|فرنك (?:افريقي|سي اف ايه)/g, 'fcfa')
    .replace(/euros?|يورو|€/g, 'eur')
    .replace(/dollars?|دولار|\$/g, 'usd');
}
function moneyPairs(value: string) {
  const amounts = [...value.matchAll(numberPattern)];
  const pairs: string[] = [];
  for (const match of value.matchAll(moneyWords)) {
    const start = match.index,
      end = start + match[0].length;
    const adjacent = amounts.filter((amount) => {
      const left = amount.index,
        right = left + amount[0].length;
      return (
        (right <= start && value.slice(right, start).trim() === '') ||
        (end <= left && value.slice(end, left).trim() === '')
      );
    });
    for (const amount of adjacent) pairs.push(`${numberKey(amount[0])}:${anchoredCurrency(match[0])}`);
  }
  return pairs;
}
function wordSet(value: string) {
  return new Set(simplify(value).match(/[\p{L}\p{N}]+/gu) ?? []);
}
function similarity(left: string, right: string) {
  const a = wordSet(left),
    b = wordSet(right);
  let same = 0;
  for (const word of a) if (b.has(word)) same++;
  return same / (a.size + b.size - same || 1);
}
function inExpectedLanguage(value: string, language: Brief['language']) {
  const arabic = value.match(/\p{Script=Arabic}/gu)?.length ?? 0;
  const latin = value.match(/\p{Script=Latin}/gu)?.length ?? 0;
  if (language === 'ar') return arabic >= 20 && arabic > latin * 0.5;
  if (!latin || arabic > latin * 0.45) return false;
  const fr = (
    simplify(value).match(/\b(?:avec|vous|votre|vos|pour|est|une|les|dans|sur|decouvrez|choisissez)\b/g) ?? []
  ).length;
  const en = (
    simplify(value).match(/\b(?:with|your|you|this|our|the|from|for|discover|choose|into|about)\b/g) ?? []
  ).length;
  return language === 'fr' ? !(en >= 4 && en > fr * 2) : !(fr >= 4 && fr > en * 2);
}

/** Deterministic checks supplement the prompt; open-ended commercial claims still need human review. */
export function checkVariants(brief: Brief, variants: VariantSet, avoid: string[]) {
  const source = simplify([brief.productName, brief.price, brief.description, brief.features].join(' '));
  const supplied = new Set(numberKeys(source));
  const approvedCurrencies = new Set(
    [...source.matchAll(moneyWords)].map(([currency]) => anchoredCurrency(currency)),
  );
  const approvedPairs = new Set(moneyPairs(source));
  const normalizedTitles = new Set(avoid.map(simplify));
  const previousBodies: string[] = [];
  for (const style of styleIds) {
    const ad = variants[style];
    const rawText = asAdText(ad);
    const combined = simplify(rawText);
    const title = simplify(ad.title);
    if (normalizedTitles.has(title) || previousBodies.some((body) => similarity(ad.body, body) > 0.88))
      return false;
    if (!inExpectedLanguage(`${ad.intro} ${ad.body} ${ad.cta}`, brief.language)) return false;
    if (numberKeys(combined).some((number) => !supplied.has(number))) return false;
    if (
      [...combined.matchAll(moneyWords)].some(
        ([currency]) => !approvedCurrencies.has(anchoredCurrency(currency)),
      )
    )
      return false;
    if (moneyPairs(combined).some((pair) => !approvedPairs.has(pair))) return false;
    if (sensitive.some((rule) => [...combined.matchAll(rule)].some(([claim]) => !source.includes(claim))))
      return false;
    // When a numeric discount is mentioned, require the exact percentage in the factual source.
    if (
      [...combined.matchAll(/(\d+(?:[.,]\d+)?)\s*[%٪]/g)].some(
        ([_, amount]) => !new RegExp(`(?:^|[^0-9])${amount.replace(/[.]/g, '\\.')}\\s*[%٪]`).test(source),
      )
    )
      return false;
    if (/https?:\/\/|www\.|<\/?[a-z]+[\s>]/i.test(rawText)) return false;
    if (brief.platform === 'whatsapp' && ad.hashtags.length) return false;
    normalizedTitles.add(title);
    previousBodies.push(ad.body);
  }
  return true;
}
