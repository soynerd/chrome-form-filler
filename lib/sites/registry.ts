import type { FieldDescriptor } from '../shared/schemas';

/**
 * Small, shared-policy site adapter interface.
 * Adapters may ONLY provide harmless container/label hints and MUST go through
 * the shared sensitivity, permission, matching, and learning policies.
 */
export interface SiteAdapter {
  id: string;
  hostPatterns: readonly string[];
  adjustDescriptor?: (field: FieldDescriptor) => FieldDescriptor;
  extraFormContainerSelectors?: readonly string[];
}

const ADAPTERS: readonly SiteAdapter[] = [
  // Generic engine runs everywhere. Origin-specific adapters should only be
  // added for reproduced failures with regression fixtures.
  {
    id: 'linkedin-jobs-hints',
    hostPatterns: ['linkedin.com', 'www.linkedin.com'],
    extraFormContainerSelectors: ['.jobs-easy-apply-content', '[data-test-modal-id="easy-apply-modal"]'],
  },
  {
    id: 'glassdoor-hints',
    hostPatterns: ['glassdoor.com', 'www.glassdoor.com'],
    extraFormContainerSelectors: ['[data-test="apply-modal"]', '[role="dialog"]'],
  },
  {
    id: 'wellfound-hints',
    hostPatterns: ['wellfound.com', 'www.wellfound.com'],
    extraFormContainerSelectors: ['[data-test="JobApplicationForm"]', '[role="dialog"]'],
  },
];

export function getSiteAdapterForHostname(hostname: string): SiteAdapter | null {
  const lower = hostname.toLowerCase();
  for (const adapter of ADAPTERS) {
    if (adapter.hostPatterns.some((h) => lower === h || lower.endsWith(`.${h}`))) {
      return adapter;
    }
  }
  return null;
}
