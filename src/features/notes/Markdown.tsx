import { type ComponentProps, createContext, useContext } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';

const LineContext = createContext<number | null>(null);
const ToggleContext = createContext<((line: number) => void) | null>(null);

function TaskInput({ type, checked }: ComponentProps<'input'>) {
  const line = useContext(LineContext);
  const toggle = useContext(ToggleContext);
  if (type !== 'checkbox') return <input type={type} readOnly />;
  return <input type="checkbox" checked={Boolean(checked)} aria-label="Toggle task" onChange={() => line != null && toggle?.(line)} />;
}

function SafeLink({ href, children }: ComponentProps<'a'>) {
  const safe = Boolean(href && /^(https?:|mailto:)/i.test(href));
  return (
    <a href={safe ? href : undefined} target="_blank" rel="noreferrer noopener">
      {children}
    </a>
  );
}

// A picture in a note is fetched from whatever host the note names (a pasted backup or Markdown can carry a tracking pixel): never send a Referer.
function NoteImage({ src, alt, title }: ComponentProps<'img'>) {
  return <img src={src} alt={alt ?? ''} title={title} referrerPolicy="no-referrer" loading="lazy" decoding="async" />;
}

// Static, so React never remounts checkboxes between renders.
const components: Components = {
  li({ node, className, children }) {
    return (
      <LineContext.Provider value={node?.position?.start.line ?? null}>
        <li className={className}>{children}</li>
      </LineContext.Provider>
    );
  },
  input: TaskInput,
  a: SafeLink,
  img: NoteImage,
};

export default function Markdown({ source, onToggleLine }: { source: string; onToggleLine: (line: number) => void }) {
  return (
    <ToggleContext.Provider value={onToggleLine}>
      <div className="prose-pact" dir="auto">
        <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
          {source}
        </ReactMarkdown>
      </div>
    </ToggleContext.Provider>
  );
}
