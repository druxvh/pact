import type { Metadata } from 'next';
import Link from 'next/link';
import { Mark } from '~/components/ui/logo';

export const metadata: Metadata = { title: 'An empty tab · pact' };

export default function NotFound() {
  return (
    <main className="lost">
      <Mark />
      <h1>
        You found the one <i>empty</i> tab.
      </h1>
      <p>There’s nothing at this address.</p>
      <Link href="/">Open something</Link>
    </main>
  );
}
