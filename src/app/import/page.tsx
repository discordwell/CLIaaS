import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { SAMPLE_HEADER, isSampleId } from '@/lib/desk/sample-id';
import { homeOf } from '@/lib/desk/visit';
import Import from './Import';

export const metadata: Metadata = { title: 'Import | CLIaaS' };
export const dynamic = 'force-dynamic';

export default async function ImportPage() {
  const sample = isSampleId((await headers()).get(SAMPLE_HEADER));
  return <Import sample={sample ? ((await homeOf()) ? 'home' : 'visitor') : null} />;
}
