import { ExternalLink, Info, Keyboard } from 'lucide-react';
import { Button, buttonClass } from '@/components/ui';
import { guidelinesUrl, privacyUrl, termsUrl } from '@/features/safety/links';
import { SettingsRow, SettingsSection } from '@/features/settings/ui';
import { HelpRows } from '@/features/tour/HelpRows';
import { ArtCredits } from '@/features/ultramarine/ArtCredits';
import { appVersion } from '@/lib/ext';
import { useUiStore } from '@/store/useUiStore';

export function AboutSection() {
  const setShortcutsOpen = useUiStore((s) => s.setShortcutsOpen);
  const togglePalette = useUiStore((s) => s.togglePalette);
  return (
    <SettingsSection
      id="about"
      icon={Info}
      title="About"
      description="A new tab for notes, tasks, focus, tools and company."
      action={<span className="font-mono text-xs text-muted-foreground">pact {appVersion()}</span>}
    >
      <SettingsRow label="Keyboard" description="⌘K jumps anywhere, g then a letter switches pages, ? lists every shortcut.">
        <Button variant="outline" size="sm" onClick={togglePalette}>
          Command palette
        </Button>
        <Button variant="outline" size="sm" onClick={() => setShortcutsOpen(true)}>
          <Keyboard /> Shortcuts
        </Button>
      </SettingsRow>
      <HelpRows />
      <SettingsRow label="Terms and guidelines" description="The rules for using pact, how your data is handled, and what is and isn’t allowed in communities.">
        {[
          { label: 'Terms', href: termsUrl() },
          { label: 'Privacy', href: privacyUrl() },
          { label: 'Community guidelines', href: guidelinesUrl() },
        ].map((l) => (
          <a key={l.label} href={l.href} target="_blank" rel="noopener noreferrer" className={buttonClass('outline', 'sm')}>
            <ExternalLink /> {l.label}
          </a>
        ))}
      </SettingsRow>
      <SettingsRow label="Image credits" description={<ArtCredits />} className="items-start py-3" />
    </SettingsSection>
  );
}
