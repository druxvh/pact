import { useEffect, useId, useRef, useState } from 'react';
import { Textarea } from '@/components/ui';
import { cn } from '@/lib/cn';
import { MAX_OPTIONS, parseLines } from './options';

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** The options as plain lines: quick to type, and a list from anywhere can be pasted in. */
export function OptionsEditor({
  value,
  onChange,
  focus = false,
  className,
}: {
  value: readonly string[];
  onChange: (options: string[]) => void;
  focus?: boolean;
  className?: string;
}) {
  const id = useId();
  // what was typed, blank lines and all; the clean list is what gets saved
  const [text, setText] = useState(value.join('\n'));
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    setText((t) => (same(parseLines(t), value) ? t : value.join('\n'))); // changed elsewhere (undo, a template, another tab)
  }, [value]);
  useEffect(() => {
    if (!focus) return;
    const el = area.current;
    el?.focus({ preventScroll: true });
    el?.setSelectionRange(el.value.length, el.value.length);
  }, [focus]);
  return (
    <>
      <label htmlFor={id} className="mb-1 flex shrink-0 items-baseline justify-between text-xs text-muted-foreground">
        One per line
        <span className="tabular text-[11px]">
          {value.length}/{MAX_OPTIONS}
        </span>
      </label>
      <Textarea
        ref={area}
        id={id}
        value={text}
        spellCheck={false}
        dir="auto"
        onChange={(e) => {
          setText(e.target.value);
          onChange(parseLines(e.target.value));
        }}
        className={cn('px-2.5 py-1.5 text-[13px] leading-relaxed', className)}
      />
    </>
  );
}
