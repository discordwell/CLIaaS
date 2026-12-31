import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { SAMPLE_HEADER, isSampleId } from '@/lib/desk/sample-id';
import Import from './Import';

export const metadata: Metadata = { title: 'Import | CLIaaS' };
export const dynamic = 'force-dynamic';

export default async function ImportPage() {
  return <Import sample={isSampleId((await headers()).get(SAMPLE_HEADER))} />;
}
