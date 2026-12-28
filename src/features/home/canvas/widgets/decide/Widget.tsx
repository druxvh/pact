import { Check, CircleDollarSign, Dices, LoaderPinwheel, Minus, Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { Button, IconButton, Segmented } from '@/components/ui';
import { WidgetCard } from '@/features/home/widgets/WidgetCard';
import { cn } from '@/lib/cn';
import { useWidgetData } from '../../data';
import { useBody } from '../../frame';
import { WidgetNote } from '../../RemoteView';
import type { WidgetProps } from '../../types';
import { Coin, type Side } from './Coin';
import { Dice } from './Dice';
import { clean, DEMO, MAX_DICE, type Mode, remember, SIDES, widthEm } from './logic';
import { meta } from './meta';
import { OptionsEditor } from './OptionsEditor';
import { DEFAULT_OPTIONS } from './options';
import { Wheel } from './Wheel';
import './decide.css';

type Config = { options: string[] };
const COIN: Record<Side, string> = { heads: 'Heads', tails: 'Tails' };
const IDLE: Record<Mode, string> = { wheel: 'Tap the wheel', dice: 'Tap to roll', coin: 'Tap to flip' };
const TABS = [
  { value: 'wheel', label: 'Wheel', Icon: LoaderPinwheel },
  { value: 'dice', label: 'Dice', Icon: Dices },
  { value: 'coin', label: 'Coin', Icon: CircleDollarSign },
] as const;

export default function Widget({ id, config, setConfig }: WidgetProps<Config>) {
  const body = useBody();
  // Grind's frame is 2px thick
  const [w, h] = [body.w - 2, body.h - 2];
  const [data, setData] = useWidgetData(id, clean, DEMO);
  const [editing, setEditing] = useState(false);
  /** What was decided just now (cleared while deciding again). The id makes the same answer twice arrive twice. */
  const [answer, setAnswer] = useState<{ mode: Mode; text: string; n: number } | null>(null);
  const { mode, sides, count, last } = data;
  const { options } = config;

  const decided = (m: Mode, result: string, text = result) => {
    setAnswer((a) => ({ mode: m, text, n: (a?.n ?? 0) + 1 }));
    setData((d) => remember(d, m, result));
  };
  const clear = () => setAnswer(null);
  const go = (m: Mode) => {
    setEditing(false);
    clear();
    setData((d) => ({ ...d, mode: m }));
  };

  const aside = w >= 300 && w > h * 1.3;
  const HEAD = 36;
  const chips = mode === 'dice' ? 32 : 0;
  const tall = h - HEAD - chips;
  const answerH = aside ? 0 : tall > 330 ? 52 : tall > 165 ? 36 : 26;
  const pastH = !aside && tall > 230 ? 22 : 0;
  const room = aside ? h : tall - answerH - pastH;
  const stageW = aside ? (mode === 'dice' ? Math.min(w - 170, Math.max(h, w * 0.5)) : Math.min(h, w - 170)) : w;
  // a tall box keeps the picture, the answer and what came before together in the middle
  const stageH = Math.max(40, aside ? h : Math.min(room, mode === 'dice' ? w * 1.1 : w + 8));
  const round = Math.floor(Math.min(stageW, stageH, 560));
  const panel = aside ? w - stageW - 20 : w;
  const named = panel >= 250;

  const shown = answer?.mode === mode ? answer : null;
  const past = last[mode].slice(shown ? 1 : 0);
  const size = aside ? Math.min(72, Math.max(20, panel / 6, h / 5)) : answerH >= 52 ? 34 : answerH >= 36 ? 25 : 18;
  // a long answer in a small box is set smaller
  const fitted = shown ? Math.max(15, Math.min(size, (panel * (aside && h > 150 ? 1.8 : 0.96)) / Math.max(1, widthEm(shown.text)))) : size;

  const tabs = (
    <div className="mb-1.5 flex h-[30px] shrink-0 items-center justify-between gap-1.5">
      <Segmented<Mode>
        size="sm"
        aria-label="How to decide"
        value={mode}
        onValueChange={go}
        options={TABS.map(({ value, label, Icon }) => (named ? { value, label, icon: <Icon /> } : { value, label: <Icon />, ariaLabel: label }))}
        className={named ? '[&>[role=tab]]:px-2' : '[&>[role=tab]]:px-1.5'}
      />
      {mode === 'wheel' && (
        <IconButton label={editing ? 'Done' : 'Edit the options'} size="icon-xs" onClick={() => setEditing((e) => !e)} data-edit>
          {editing ? <Check /> : <Pencil />}
        </IconButton>
      )}
      {mode === 'dice' && (
        <span className="flex items-center">
          <IconButton
            label="One die fewer"
            tooltip={false}
            size="icon-xs"
            disabled={count <= 1}
            onClick={() => {
              clear();
              setData((d) => ({ ...d, count: Math.max(1, d.count - 1) }));
            }}
          >
            <Minus />
          </IconButton>
          <span role="status" aria-label={`${count} dice`} className="tabular w-3 text-center text-xs font-medium">
            {count}
          </span>
          <IconButton
            label="One die more"
            tooltip={false}
            size="icon-xs"
            disabled={count >= MAX_DICE}
            onClick={() => {
              clear();
              setData((d) => ({ ...d, count: Math.min(MAX_DICE, d.count + 1) }));
            }}
          >
            <Plus />
          </IconButton>
        </span>
      )}
    </div>
  );
  const kinds = mode === 'dice' && (
    <fieldset className="mb-2 flex h-6 shrink-0 gap-0.5">
      <legend className="sr-only">Sides</legend>
      {SIDES.map((s) => (
        <button
          key={s}
          type="button"
          aria-pressed={s === sides}
          onClick={() => {
            clear();
            setData((d) => ({ ...d, sides: s }));
          }}
          className={cn(
            'tabular h-6 min-w-0 flex-1 rounded-sm text-[11px] font-medium transition-colors focus-visible:-outline-offset-2',
            s === sides ? 'bg-foreground text-background' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
          )}
        >
          d{s}
        </button>
      ))}
    </fieldset>
  );
  const result = (
    <div
      className={cn('flex min-w-0 shrink-0 items-center', aside ? 'min-h-0 flex-1' : 'justify-center')}
      style={aside ? undefined : { height: answerH }}
      role="status"
      data-answer
    >
      {shown ? (
        <p
          key={shown.n}
          dir="auto"
          data-display
          title={shown.text}
          className={cn('decide-answer min-w-0 font-light leading-[1.3] tracking-tighter text-foreground', aside ? 'line-clamp-3 break-words' : 'truncate')}
          style={{ fontSize: fitted }}
        >
          {shown.text}
        </p>
      ) : (
        <p className="truncate text-[13px] text-muted-foreground">{IDLE[mode]}</p>
      )}
    </div>
  );
  const history = (aside || pastH > 0) && (
    <p className={cn('h-[22px] shrink-0 truncate text-xs leading-[22px] text-subtle-foreground', !aside && 'text-center')}>
      {past.length > 0 &&
        `Before: ${past
          .slice(0, 6)
          .map((p) => (mode === 'coin' ? COIN[p as Side] : p))
          .join(', ')}`}
    </p>
  );

  let stage: React.ReactNode;
  if (mode === 'wheel') {
    stage =
      options.length < 2 ? (
        <WidgetNote
          action={
            <Button size="sm" variant="primary" onClick={() => setEditing(true)}>
              Add options
            </Button>
          }
        >
          The wheel needs at least two options.
        </WidgetNote>
      ) : (
        <Wheel options={options} size={round} start={options.indexOf(last.wheel[0] ?? '')} onStart={clear} onResult={(o) => decided('wheel', o)} />
      );
  } else if (mode === 'dice') {
    stage = <Dice sides={sides} count={count} w={stageW} h={stageH} onStart={clear} onResult={(total) => decided('dice', String(total))} />;
  } else {
    stage = (
      <Coin
        size={Math.min(Math.round(round * 0.84), 260)}
        side={last.coin[0] === 'tails' ? 'tails' : 'heads'}
        onStart={clear}
        onResult={(s) => decided('coin', s, COIN[s])}
      />
    );
  }

  const editor = (
    <form
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        setEditing(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          setEditing(false);
        }
      }}
    >
      <OptionsEditor focus value={options} onChange={(o) => setConfig({ options: o })} className="min-h-0 flex-1" />
    </form>
  );

  return (
    <WidgetCard icon={meta.icon} title={meta.label}>
      {aside ? (
        <div className="flex min-h-0 flex-1 gap-5">
          <div className="grid shrink-0 place-items-center" style={{ width: stageW }}>
            {stage}
          </div>
          <div className="flex min-w-0 flex-1 flex-col">
            {tabs}
            {editing ? (
              editor
            ) : (
              <>
                {kinds}
                {result}
                {history}
              </>
            )}
          </div>
        </div>
      ) : (
        <>
          {tabs}
          {editing ? (
            editor
          ) : (
            <>
              {kinds}
              <div className="flex min-h-0 flex-1 flex-col justify-center">
                <div className="grid shrink-0 place-items-center" style={{ height: stageH }}>
                  {stage}
                </div>
                {result}
                {history}
              </div>
            </>
          )}
        </>
      )}
    </WidgetCard>
  );
}

const IDEAS: ReadonlyArray<{ label: string; options: readonly string[] }> = [
  { label: 'Dinner', options: DEFAULT_OPTIONS },
  { label: 'Yes or no', options: ['Yes', 'No'] },
  { label: 'A break', options: ['Stretch', 'Walk outside', 'Drink water', 'Look far away', 'Tidy the desk', 'Call a friend'] },
  { label: 'Numbers', options: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'] },
];

export function Settings({ config, setConfig }: WidgetProps<Config>) {
  return (
    <div>
      <OptionsEditor value={config.options} onChange={(options) => setConfig({ options })} className="min-h-36" />
      <div className="mt-2 flex flex-wrap gap-1.5">
        {IDEAS.map((i) => (
          <Button key={i.label} size="xs" variant="outline" onClick={() => setConfig({ options: [...i.options] })}>
            {i.label}
          </Button>
        ))}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">A line written twice has two chances.</p>
    </div>
  );
}
