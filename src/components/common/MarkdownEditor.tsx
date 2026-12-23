import { useRef, useState, type ReactNode } from 'react';
import { Bold, Code, Eye, Heading2, Italic, ListChecks, PenLine } from 'lucide-react';
import { MarkdownRenderer } from './MarkdownRenderer';

export function MarkdownEditor({
  id,
  label,
  value,
  onChange,
  placeholder = 'Write Markdown description…',
  rows = 8,
  disabled = false,
  testIdPrefix = 'markdown',
  footerActions,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  rows?: number;
  disabled?: boolean;
  testIdPrefix?: string;
  footerActions?: ReactNode;
}) {
  const [mode, setMode] = useState<'write' | 'preview'>('write');
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  function insertSnippet(before: string, after = '', placeholderText = '') {
    const el = textareaRef.current;
    if (!el) {
      onChange(`${value}${before}${placeholderText}${after}`);
      return;
    }
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const selected = value.slice(start, end) || placeholderText;
    const next = `${value.slice(0, start)}${before}${selected}${after}${value.slice(end)}`;
    onChange(next);
    window.requestAnimationFrame(() => {
      el.focus();
      const cursor = start + before.length + selected.length;
      el.setSelectionRange(cursor, cursor);
    });
  }

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>

        <div
          className="inline-flex rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-0.5"
          role="tablist"
          aria-label={`${label} mode`}
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'write'}
            data-testid={`${testIdPrefix}-write-tab`}
            onClick={() => setMode('write')}
            className={`inline-flex min-h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-medium ${
              mode === 'write'
                ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-text)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <PenLine className="h-3.5 w-3.5" aria-hidden="true" />
            Write
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'preview'}
            data-testid={`${testIdPrefix}-preview-tab`}
            onClick={() => setMode('preview')}
            className={`inline-flex min-h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-medium ${
              mode === 'preview'
                ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-text)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            Preview
          </button>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)]">
        {mode === 'write' && (
          <div className="flex flex-wrap items-center gap-1 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2 py-1.5">
            <button
              type="button"
              disabled={disabled}
              onClick={() => insertSnippet('## ', '', 'Heading')}
              aria-label="Insert heading"
              title="Heading"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
            >
              <Heading2 className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => insertSnippet('**', '**', 'bold')}
              aria-label="Bold"
              title="Bold"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
            >
              <Bold className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => insertSnippet('_', '_', 'italic')}
              aria-label="Italic"
              title="Italic"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
            >
              <Italic className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => insertSnippet('`', '`', 'code')}
              aria-label="Inline code"
              title="Code"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
            >
              <Code className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => insertSnippet('\n- [ ] ', '', 'Task item')}
              aria-label="Insert checklist item"
              title="Checklist"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
            >
              <ListChecks className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {mode === 'write' ? (
          <textarea
            ref={textareaRef}
            id={id}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            rows={rows}
            disabled={disabled}
            data-testid={`${testIdPrefix}-textarea`}
            className="w-full resize-y bg-transparent p-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
        ) : (
          <div
            data-testid={`${testIdPrefix}-preview`}
            className="min-h-40 p-3 bg-[var(--bg-surface)]"
          >
            <MarkdownRenderer content={value} emptyFallback="Nothing to preview yet." />
          </div>
        )}

        {footerActions && (
          <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-2">
            {footerActions}
          </div>
        )}
      </div>
    </div>
  );
}
