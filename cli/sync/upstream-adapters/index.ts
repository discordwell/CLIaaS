/**
 * Upstream adapter factory.
 *
 * Returns the appropriate ConnectorWriteAdapter for a given connector name,
 * or null for unknown connector names.
 */

import type { ConnectorWriteAdapter } from '../upstream-adapter';

import { createZendeskAdapter } from './zendesk';
import { createFreshdeskAdapter } from './freshdesk';
import { createGrooveAdapter } from './groove';
import { createHelpcrunchAdapter } from './helpcrunch';
import { createIntercomAdapter } from './intercom';
import { createHelpscoutAdapter } from './helpscout';
import { createZohoDeskAdapter } from './zoho-desk';
import { createHubspotAdapter } from './hubspot';
import { createKayakoAdapter } from './kayako';
import { createKayakoClassicAdapter } from './kayako-classic';

/**
 * Get an upstream write adapter for the given connector.
 *
 * Returns null for unknown connector names.
 */
export function getUpstreamAdapter(
  connector: string,
  auth: Record<string, string>,
): ConnectorWriteAdapter | null {
  switch (connector) {
    case 'zendesk':
      return createZendeskAdapter(auth);
    case 'freshdesk':
      return createFreshdeskAdapter(auth);
    case 'groove':
      return createGrooveAdapter(auth);
    case 'helpcrunch':
      return createHelpcrunchAdapter(auth);
    case 'intercom':
      return createIntercomAdapter(auth);
    case 'helpscout':
      return createHelpscoutAdapter(auth);
    case 'zoho-desk':
      return createZohoDeskAdapter(auth);
    case 'hubspot':
      return createHubspotAdapter(auth);
    case 'kayako':
      return createKayakoAdapter(auth);
    case 'kayako-classic':
      return createKayakoClassicAdapter(auth);
    default:
      return null;
  }
}
