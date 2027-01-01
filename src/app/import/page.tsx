import type { Metadata } from 'next';
import { deskOfPage } from '@/lib/desk/page';
import { homeOf } from '@/lib/desk/visit';
import { repliesAt } from '@/lib/import/replies';
import Import from './Import';

export const metadata: Metadata = { title: 'Import' };
export const dynamic = 'force-dynamic';

export default async function ImportPage() {
  const desk = await deskOfPage();
  return <Import sample={desk.sample ? ((await homeOf()) ? 'home' : 'visitor') : null} replies={await repliesAt(desk)} accounts={!!process.env.DATABASE_URL} />;
}
