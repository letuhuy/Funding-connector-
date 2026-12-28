import type { PublicationEntity } from '../types/commons';
import { extractKeywordsFromText } from './matchingEngine';

export interface ImportedProfileDraft {
  name?: string;
  institution?: string;
  biography?: string;
  topics: string[];
  priorWork?: string;
  source: 'ORCID' | 'OpenAlex' | 'CV Upload';
  identifier?: string;
  workTitles: string[];
}

/**
 * Fetch real public researcher data from ORCID public API v3 (CORS-enabled, no key required).
 */
export async function importFromOrcid(rawOrcid: string): Promise<ImportedProfileDraft> {
  const cleaned = rawOrcid.trim().replace(/^https?:\/\/orcid\.org\//i, '');
  if (!/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/i.test(cleaned)) {
    throw new Error('Enter a valid ORCID identifier (e.g., 0000-0002-1825-0097).');
  }
  const res = await fetch(`https://pub.orcid.org/v3.0/${encodeURIComponent(cleaned)}/record`, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`ORCID lookup returned HTTP ${res.status}. Verify the identifier is public.`);
  }
  const data = await res.json();
  const given = data?.person?.name?.['given-names']?.value || '';
  const family = data?.person?.name?.['family-name']?.value || '';
  const fullName = `${given} ${family}`.trim();
  const bio = data?.person?.biography?.content || '';
  const keywordObjs = data?.person?.keywords?.keyword || [];
  const orcidKeywords = keywordObjs.map((k: any) => k?.content).filter(Boolean);

  const employments = data?.['activities-summary']?.employments?.['affiliation-group'] || [];
  let institution = '';
  if (employments.length > 0) {
    const first = employments[0]?.summaries?.[0]?.['employment-summary'];
    institution = first?.organization?.name || '';
  }

  const workGroups = data?.['activities-summary']?.works?.group || [];
  const workTitles: string[] = workGroups
    .slice(0, 12)
    .map((g: any) => g?.['work-summary']?.[0]?.title?.title?.value)
    .filter(Boolean);

  const extracted = extractKeywordsFromText(`${bio} ${workTitles.join(' ')}`, 10);
  const topics = [...new Set([...orcidKeywords, ...extracted])].slice(0, 12);

  return {
    name: fullName || undefined,
    institution: institution || undefined,
    biography: bio || undefined,
    topics,
    priorWork: workTitles.slice(0, 5).join('; '),
    source: 'ORCID',
    identifier: cleaned,
    workTitles,
  };
}

/**
 * Search real public authors from OpenAlex API (CC0, CORS-enabled, no key required).
 */
export async function searchOpenAlexAuthor(query: string): Promise<ImportedProfileDraft> {
  const q = query.trim();
  if (q.length < 2) throw new Error('Enter a researcher name or topic to search OpenAlex.');
  const res = await fetch(
    `https://api.openalex.org/authors?search=${encodeURIComponent(q)}&per_page=1`
  );
  if (!res.ok) {
    throw new Error(`OpenAlex returned HTTP ${res.status}.`);
  }
  const data = await res.json();
  const author = data?.results?.[0];
  if (!author) throw new Error(`No OpenAlex author record found for "${q}".`);

  const topics: string[] = (author.topics || author.x_concepts || [])
    .slice(0, 10)
    .map((t: any) => t?.display_name)
    .filter(Boolean);

  const inst = author.last_known_institutions?.[0]?.display_name || '';

  return {
    name: author.display_name || undefined,
    institution: inst || undefined,
    topics,
    priorWork: `OpenAlex record with ${Number(author.works_count || 0).toLocaleString('en-US')} indexed works and ${Number(author.cited_by_count || 0).toLocaleString('en-US')} citations.`,
    source: 'OpenAlex',
    identifier: author.id,
    workTitles: [],
  };
}

/**
 * Extract keywords & research focus locally from pasted CV text or uploaded .txt/.md file.
 */
export function parseLocalCvText(text: string): ImportedProfileDraft {
  const trimmed = text.trim();
  if (trimmed.length < 20) {
    throw new Error('Paste at least a short paragraph of CV text, abstract, or bio.');
  }
  const topics = extractKeywordsFromText(trimmed, 14);
  return {
    topics,
    priorWork: trimmed.slice(0, 260) + (trimmed.length > 260 ? '…' : ''),
    source: 'CV Upload',
    workTitles: [],
  };
}

/**
 * Live fetch of real scientific publications from OpenAlex (CC0, free, no API key).
 * Clearly labels records as live OpenAlex fetches rather than bundled ASEH snapshot rows.
 */
export async function fetchOpenAlexPublications(
  query: string,
  limit = 6
): Promise<PublicationEntity[]> {
  const q = query.trim();
  if (!q) return [];
  const res = await fetch(
    `https://api.openalex.org/works?search=${encodeURIComponent(q)}&per_page=${Math.min(12, limit)}&sort=cited_by_count:desc`
  );
  if (!res.ok) {
    throw new Error(`OpenAlex works lookup failed (HTTP ${res.status}).`);
  }
  const data = await res.json();
  return (data?.results || []).map((w: any) => ({
    id: w.id || `openalex:${Math.random().toString(36).slice(2)}`,
    title: w.title || 'Untitled publication',
    authors: (w.authorships || []).slice(0, 4).map((a: any) => a?.author?.display_name).filter(Boolean),
    year: w.publication_year || null,
    venue: w.primary_location?.source?.display_name || undefined,
    citedBy: typeof w.cited_by_count === 'number' ? w.cited_by_count : undefined,
    doi: w.doi || undefined,
    url: w.doi || w.id || undefined,
    concepts: (w.topics || w.concepts || []).slice(0, 4).map((t: any) => t?.display_name).filter(Boolean),
    source: 'OpenAlex (CC0 live)',
    kind: 'publication' as const,
  }));
}
