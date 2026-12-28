import { ChevronDown, PencilRuler, Sparkles } from 'lucide-react';
import { Button, Popover, PopoverTrigger, Segmented } from '@/components/ui';
import { useEditor } from '@/features/home/canvas/editor';
import { KeyField } from '@/features/home/canvas/KeyField';
import { PROVIDER_IDS, useKeysStore } from '@/features/home/canvas/keys';
import { type HomeMode, useCustomHome, useHomeCanvasStore } from '@/features/home/canvas/store';
import { useHomeLayoutStore } from '@/features/home/layout';
import { LayoutRow } from '@/features/settings/HomePresetPicker';
import { ClockRow, ClockSizeRow, PageRow, SearchSizeRow, WidgetsRow } from '@/features/settings/HomeRows';
import { pluralize } from '@/lib/format';
import { notify } from '@/lib/toast';
import { useNavStore } from '@/store/useNavStore';
import { Panel, SettingsRow, SettingsSection } from './ui';

/** Which Home is on. The rows under it describe the simple one, so with the custom Home on they step aside. */
function ModeRow({ custom }: { custom: boolean }) {
  const go = useNavStore((s) => s.go);
  const setMode = useHomeCanvasStore((s) => s.setMode);
  return (
    <SettingsRow
      label="Home style"
      description={
        custom
          ? 'Custom: everything sits where you put it. Your simple Home is kept for when you switch back.'
          : 'Simple: a tidy column. Switch to Custom to place and resize everything yourself.'
      }
    >
      <Segmented<HomeMode>
        aria-label="Home style"
        value={custom ? 'custom' : 'simple'}
        onValueChange={setMode}
        options={[
          { value: 'simple', label: 'Simple' },
          { value: 'custom', label: 'Custom' },
        ]}
      />
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          go('home');
          useEditor.getState().start({ panel: 'widgets' });
        }}
      >
        <PencilRuler />
        Customise…
      </Button>
    </SettingsRow>
  );
}

function KeysRow() {
  const count = useKeysStore((s) => Object.keys(s.keys).length);
  return (
    <SettingsRow
      label="API keys for widgets"
      description={
        count
          ? `${pluralize(count, 'service')} connected. Keys stay in this browser and are never backed up.`
          : 'For widgets that use your own account: stocks, Todoist, films…'
      }
    >
      <Popover>
        <PopoverTrigger render={<Button variant="outline" size="sm" />}>
          Manage…
          <ChevronDown />
        </PopoverTrigger>
        <Panel align="end" className="w-[min(24rem,calc(100vw-1.5rem))] space-y-4">
          {PROVIDER_IDS.map((id) => (
            <KeyField key={id} provider={id} />
          ))}
        </Panel>
      </Popover>
    </SettingsRow>
  );
}

export function HomeSection() {
  const custom = useCustomHome();
  const resetLayout = useHomeLayoutStore((s) => s.resetLayout);
  return (
    <SettingsSection
      id="home"
      icon={Sparkles}
      title="Home"
      description="What you see on every new tab."
      action={
        custom ? undefined : (
          <Button
            variant="ghost"
            size="xs"
            title="Back to the Classic layout, with the clock and search box at their usual size. Your shortcuts and notes aren’t touched."
            onClick={() => {
              resetLayout();
              notify.success('Home layout reset');
            }}
          >
            Reset
          </Button>
        )
      }
    >
      <ModeRow custom={custom} />
      {!custom && (
        <>
          <LayoutRow />
          <ClockRow />
          <ClockSizeRow />
          <PageRow />
          <SearchSizeRow />
          <WidgetsRow />
        </>
      )}
      {custom && <PageRow />}
      <KeysRow />
    </SettingsSection>
  );
}
