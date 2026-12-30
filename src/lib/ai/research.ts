import { z } from 'zod';
import { publicSource, researchReport, type ResearchReport } from '../assistant';
import { ProviderFault } from './provider';
import type { OutputPart } from './responses';

const citation = z.object({
  type: z.literal('url_citation'),
  url: z.string(),
  title: z.string().nullish(),
  start_index: z.number().int().nonnegative(),
  end_index: z.number().int().nonnegative(),
});
const stripControls = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u202A-\u202E\u2066-\u2069]/gu;

function plain(text: string) {
  return text
    .replace(/\uE200[^\uE201]{0,1200}\uE201/gu, '')
    .replace(/\[([^\]\n]{1,180})\]\(https?:\/\/[^\s)]+\)/gi, '$1')
    .replace(/https?:\/\/[^\s<>]+/gi, '')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(stripControls, '')
    .trim();
}

// Source positions are character offsets in the original part. Split before stripping formatting.
function paragraphs(value: string) {
  const spans: { start: number; end: number; text: string }[] = [];
  let start = 0;
  for (const br of value.matchAll(/\r?\n[\t \r]*\n(?:[\t \r]*\n)*/g)) {
    if (br.index > start) spans.push({ start, end: br.index, text: value.slice(start, br.index) });
    start = br.index + br[0].length;
  }
  if (start < value.length) spans.push({ start, end: value.length, text: value.slice(start) });
  return spans;
}

export function assembleResearch(parts: OutputPart[], didSearch: boolean, now = new Date()): ResearchReport {
  if (!didSearch) throw new ProviderFault('sources');
  if (parts.reduce((sum, part) => sum + part.text.length, 0) > 12_000) throw new ProviderFault('shape');
  const sources: ResearchReport['sources'] = [];
  const blocks: ResearchReport['blocks'] = [];
  const sourceIds = new Map<string, number>();
  for (const part of parts) {
    // Convert Unicode code-point offsets into JS string offsets without rescanning the whole part per citation.
    const offsets = [0];
    for (const character of part.text) offsets.push(offsets[offsets.length - 1] + character.length);
    const spans = paragraphs(part.text).map((span) => ({ ...span, text: plain(span.text) }));
    const byBlock = new Map<number, number[]>();
    for (const annotation of part.annotations) {
      const valid = citation.safeParse(annotation);
      if (!valid.success) continue;
      const { start_index, end_index, url, title } = valid.data;
      const href = publicSource(url);
      if (!href || end_index <= start_index || end_index >= offsets.length) continue;
      const position = offsets[end_index] - 1;
      const block = spans.findIndex(({ start, end }) => start <= position && position < end);
      if (block === -1 || !spans[block].text) continue;
      let id = sourceIds.get(href);
      if (id === undefined) {
        if (sources.length >= 12) continue;
        id = sources.length;
        sourceIds.set(href, id);
        sources.push({ url: href, title: (plain(title ?? '') || new URL(href).hostname).slice(0, 220) });
      }
      const indices = byBlock.get(block) ?? [];
      if (!indices.includes(id)) byBlock.set(block, [...indices, id]);
    }
    for (const [index, span] of spans.entries()) {
      const text = span.text;
      if (text) blocks.push({ text, citations: byBlock.get(index) ?? [] });
    }
  }
  const result = researchReport.safeParse({ blocks, sources, checkedAt: now.toISOString() });
  if (!result.success) throw new ProviderFault(sources.length ? 'shape' : 'sources');
  return result.data;
}
