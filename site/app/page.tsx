import { Ask } from '~/components/ask/ask';
import { Focus } from '~/components/focus/focus';
import { Hero } from '~/components/hero/hero';
import { InstallTab } from '~/components/install/install-tab';
import { People } from '~/components/people/people';
import { Shell } from '~/components/shell/shell';
import { StyleTab } from '~/components/style/style-tab';
import { Tools } from '~/components/tools/tools';
import { Watch } from '~/components/watch/watch';
import { DESCRIPTION, SITE_URL } from '~/lib/site';

/** What the page is about, for search engines. No ratings: there are none yet. */
const ABOUT = {
  '@context': 'https://schema.org',
  '@type': 'SoftwareApplication',
  name: 'pact',
  description: DESCRIPTION,
  url: SITE_URL,
  applicationCategory: 'BrowserApplication',
  operatingSystem: 'Chrome, Edge, Firefox',
  offers: { '@type': 'Offer', price: 0, priceCurrency: 'USD' },
};

export default function Page() {
  return (
    <>
      {/* biome-ignore lint/security/noDangerouslySetInnerHtml: our own constant data, with "<" escaped as Next's JSON-LD guide asks */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ABOUT).replace(/</g, '\\u003c') }} />
      <Shell />
      <main id="main">
        <Hero />
        <Ask />
        <Focus />
        <Tools />
        <People />
        <Watch />
        <StyleTab />
        <InstallTab />
      </main>
    </>
  );
}
