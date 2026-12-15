import { AlertTriangle, ClipboardCopy, RotateCcw } from 'lucide-react';
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from '@/components/ui';
import { reportClientError } from '@/lib/analytics/errors';
import { copyText } from '@/lib/clipboard';

type Props = {
  /** Which tool this is (`pdf-merge`) — part of the details someone can copy. */
  toolId: string;
  /** Shown in the heading: "Merge PDFs hit a problem". */
  title: string;
  /** Called by "Try again" before the tool is shown again (ToolsView uses it to forget a lazy chunk that failed to load). */
  onRetry?: () => void;
  children?: ReactNode;
};
type State = { error: Error | null; attempt: number };

/** Details for a bug report: what failed and where — never what the person typed or opened. */
export function toolErrorDetails(toolId: string, error: Error, componentStack?: string | null): string {
  return [
    `pact tool: ${toolId}`,
    `error: ${error.name}: ${error.message}`,
    `time: ${new Date().toISOString()}`,
    `page: ${typeof location === 'undefined' ? '?' : location.hash}`,
    `browser: ${typeof navigator === 'undefined' ? '?' : navigator.userAgent}`,
    '',
    (error.stack ?? '').split('\n').slice(0, 14).join('\n'),
    componentStack ? `\ncomponent stack:${componentStack.split('\n').slice(0, 10).join('\n')}` : '',
  ].join('\n');
}

/**
 * One tool's own safety net. A crash inside a tool (a render error, a failed lazy chunk) shows this card in place of the tool; the page
 * around it — the tools strip, the sidebar, every other section — keeps working, and "Try again" mounts a fresh copy of the tool.
 */
export class ToolBoundary extends Component<Props, State> {
  override state: State = { error: null, attempt: 0 };
  private stack: string | null = null;

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    this.stack = info.componentStack ?? null;
    console.error(`[pact] tool "${this.props.toolId}" crashed`, error, info.componentStack);
    reportClientError(error);
  }

  private retry = () => {
    this.props.onRetry?.();
    this.stack = null;
    this.setState((s) => ({ error: null, attempt: s.attempt + 1 }));
  };

  override render() {
    const { error, attempt } = this.state;
    // `key` makes "Try again" a brand-new tool (fresh state), not a re-render of whatever broke.
    if (!error) return <div key={attempt}>{this.props.children}</div>;
    return (
      <div role="alert" className="grid min-h-48 place-items-center p-4">
        <div className="max-w-sm text-center">
          <span className="mx-auto mb-3 grid size-11 place-items-center rounded-lg bg-destructive-soft text-destructive-text">
            <AlertTriangle className="size-5" />
          </span>
          <h3 className="text-base font-semibold tracking-tight">This tool hit a problem</h3>
          <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
            {this.props.title} stopped, but everything else in pact is fine and nothing you have saved was touched. Files you opened here stay on your device —
            you may need to add them again.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Button variant="primary" onClick={this.retry}>
              <RotateCcw /> Try again
            </Button>
            <Button variant="outline" onClick={() => void copyText(toolErrorDetails(this.props.toolId, error, this.stack), 'Details copied')}>
              <ClipboardCopy /> Copy details
            </Button>
          </div>
        </div>
      </div>
    );
  }
}
