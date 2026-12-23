import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Image from '@tiptap/extension-image';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Placeholder } from '@tiptap/extensions';
import { Markdown } from '@tiptap/markdown';
import { EditorContent, mergeAttributes, ReactNodeViewRenderer, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import {
  Bold,
  Code,
  Code2,
  FileCode2,
  Heading2,
  Heading3,
  Italic,
  Link2,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  Quote,
  Redo2,
  Sparkles,
  Strikethrough,
  Underline as UnderlineIcon,
  Undo2,
  X,
} from 'lucide-react';
import { ATTACHMENT_URI_PREFIX } from '../../services/attachmentProcessor';
import type { DraftAttachmentRecord } from '../../services/storage/draftService';
import { EditorAttachmentsContext, EditorImageNodeView } from './EditorImageNodeView';

const RichImageExtension = Image.extend({
  parseHTML() {
    return [
      {
        tag: 'img[data-attachment-src]',
        getAttrs: (el) => {
          if (typeof el === 'string') return false;
          return {
            src: el.getAttribute('data-attachment-src'),
            alt: el.getAttribute('alt'),
            title: el.getAttribute('title'),
          };
        },
      },
      {
        tag: 'img[src]:not([src^="data:"])',
      },
    ];
  },
  renderHTML({ HTMLAttributes }) {
    const src = typeof HTMLAttributes.src === 'string' ? HTMLAttributes.src : '';
    if (src.startsWith(ATTACHMENT_URI_PREFIX)) {
      const { src: _ignored, ...rest } = HTMLAttributes;
      return [
        'img',
        mergeAttributes(this.options.HTMLAttributes, rest, { 'data-attachment-src': src }),
      ];
    }
    return ['img', mergeAttributes(this.options.HTMLAttributes, HTMLAttributes)];
  },
  addNodeView() {
    return ReactNodeViewRenderer(EditorImageNodeView);
  },
}).configure({
  inline: false,
  allowBase64: false,
});

function extractImageFilesFromDataTransfer(dt: DataTransfer | null | undefined): File[] {
  if (!dt) return [];
  const collected: File[] = [];

  if (dt.items && dt.items.length > 0) {
    for (const item of Array.from(dt.items)) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) collected.push(f);
      }
    }
  }

  if (collected.length === 0 && dt.files && dt.files.length > 0) {
    for (const f of Array.from(dt.files)) {
      if (f.type.startsWith('image/')) {
        collected.push(f);
      }
    }
  }

  return collected;
}

function normalizeIncomingMarkdown(md: string): string {
  // Normalize GitHub <ins> underline tags into <u> so Tiptap edits them cleanly as underlined text
  return (md || '').replace(/<ins>([\s\S]*?)<\/ins>/gi, '<u>$1</u>');
}

export function MarkdownEditor({
  id,
  label,
  value,
  onChange,
  placeholder = 'Write description… (format visually or paste screenshots directly)',
  rows = 8,
  disabled = false,
  testIdPrefix = 'markdown',
  footerActions,
  attachments = [],
  onPasteFiles,
  onRemoveAttachment,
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
  attachments?: DraftAttachmentRecord[];
  onPasteFiles?: (files: File[]) => Promise<DraftAttachmentRecord[]>;
  onRemoveAttachment?: (id: string) => void;
}) {
  const [mode, setMode] = useState<'rich' | 'markdown'>('rich');
  const [pasteNotice, setPasteNotice] = useState<string | null>(null);
  const [showLinkInput, setShowLinkInput] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [toolbarTick, setToolbarTick] = useState(0);

  const lastEmittedMarkdownRef = useRef<string>(value);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const onPasteFilesRef = useRef(onPasteFiles);
  onPasteFilesRef.current = onPasteFiles;

  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;

  const pasteTimerRef = useRef<number | null>(null);
  const showTemporaryNotice = useCallback((message: string) => {
    setPasteNotice(message);
    if (pasteTimerRef.current !== null) {
      window.clearTimeout(pasteTimerRef.current);
    }
    pasteTimerRef.current = window.setTimeout(() => {
      setPasteNotice(null);
      pasteTimerRef.current = null;
    }, 3500);
  }, []);

  useEffect(() => {
    return () => {
      if (pasteTimerRef.current !== null) {
        window.clearTimeout(pasteTimerRef.current);
      }
    };
  }, []);

  const extensions = useMemo(
    () => [
      StarterKit.configure({
        heading: { levels: [1, 2, 3, 4] },
        link: {
          openOnClick: false,
          autolink: true,
          HTMLAttributes: { rel: 'noopener noreferrer', target: '_blank' },
        },
      }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Placeholder.configure({ placeholder }),
      RichImageExtension,
      Markdown.configure({
        markedOptions: { gfm: true, breaks: true },
      }),
    ],
    [placeholder],
  );

  const handleIncomingImages = useCallback(
    async (
      files: File[],
      insertAt: (nodes: Array<{ src: string; alt: string }>) => void,
    ) => {
      if (disabledRef.current) return;
      const handler = onPasteFilesRef.current;
      if (!handler) {
        showTemporaryNotice(
          'Image attachments are not supported in this field — edit the issue or add a new comment to attach screenshots.',
        );
        return;
      }
      const addedOrMatched = await handler(files);
      if (addedOrMatched.length > 0) {
        insertAt(
          addedOrMatched.map((att) => ({
            src: `${ATTACHMENT_URI_PREFIX}${att.id}`,
            alt: att.name,
          })),
        );
        showTemporaryNotice(
          addedOrMatched.length === 1
            ? `Pasted "${addedOrMatched[0].name}" and added to attachments.`
            : `Pasted ${addedOrMatched.length} images and added to attachments.`,
        );
      }
    },
    [showTemporaryNotice],
  );

  const editor = useEditor({
    extensions,
    content: normalizeIncomingMarkdown(value),
    contentType: 'markdown',
    editable: !disabled,
    onUpdate: ({ editor: ed }) => {
      const md = ed.getMarkdown();
      lastEmittedMarkdownRef.current = md;
      onChangeRef.current(md);
    },
    onSelectionUpdate: () => {
      setToolbarTick((t) => t + 1);
    },
    onTransaction: () => {
      setToolbarTick((t) => t + 1);
    },
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-labelledby': `${id}-label`,
        'data-testid': `${testIdPrefix}-editor`,
        class: 'tiptap-editor focus:outline-none',
      },
      handlePaste: (view, event) => {
        const imageFiles = extractImageFilesFromDataTransfer(event.clipboardData);
        if (imageFiles.length === 0) return false;
        event.preventDefault();
        void handleIncomingImages(imageFiles, (items) => {
          const { schema } = view.state;
          const imageType = schema.nodes.image;
          if (!imageType) return;
          let tr = view.state.tr;
          let pos = tr.selection.to;
          for (const item of items) {
            const node = imageType.create({ src: item.src, alt: item.alt });
            tr = tr.insert(pos, node);
            pos += node.nodeSize;
          }
          view.dispatch(tr.scrollIntoView());
        });
        return true;
      },
      handleDrop: (view, event, _slice, moved) => {
        if (moved) return false;
        const imageFiles = extractImageFilesFromDataTransfer(event.dataTransfer);
        if (imageFiles.length === 0) return false;
        event.preventDefault();
        const coords = view.posAtCoords({ left: event.clientX, top: event.clientY });
        void handleIncomingImages(imageFiles, (items) => {
          const { schema } = view.state;
          const imageType = schema.nodes.image;
          if (!imageType) return;
          let tr = view.state.tr;
          let pos = coords?.pos ?? tr.selection.to;
          for (const item of items) {
            const node = imageType.create({ src: item.src, alt: item.alt });
            tr = tr.insert(pos, node);
            pos += node.nodeSize;
          }
          view.dispatch(tr.scrollIntoView());
        });
        return true;
      },
    },
  });

  // Sync editable state cleanly
  useEffect(() => {
    if (!editor) return;
    editor.setEditable(!disabled);
  }, [editor, disabled]);

  // Synchronize external programmatic value changes (template applied, draft restored/discarded, comment cleared, or Markdown tab edited)
  useEffect(() => {
    if (!editor) return;
    if (value === lastEmittedMarkdownRef.current) return;
    lastEmittedMarkdownRef.current = value;
    editor.commands.setContent(normalizeIncomingMarkdown(value), {
      contentType: 'markdown',
      emitUpdate: false,
    });
  }, [editor, value]);

  function handleMarkdownTextareaPaste(event: React.ClipboardEvent<HTMLTextAreaElement>) {
    const imageFiles = extractImageFilesFromDataTransfer(event.clipboardData);
    if (imageFiles.length === 0) return;
    event.preventDefault();
    const target = event.currentTarget;
    const start = target.selectionStart ?? value.length;
    const end = target.selectionEnd ?? value.length;
    void handleIncomingImages(imageFiles, (items) => {
      const snippet = items.map((it) => `![${it.alt}](${it.src})`).join('\n\n');
      const next = `${value.slice(0, start)}${snippet}${value.slice(end)}`;
      lastEmittedMarkdownRef.current = next;
      onChange(next);
      if (editor) {
        editor.commands.setContent(normalizeIncomingMarkdown(next), {
          contentType: 'markdown',
          emitUpdate: false,
        });
      }
    });
  }

  function handleApplyLink() {
    if (!editor) return;
    const trimmed = linkUrl.trim();
    if (!trimmed) {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
    } else {
      const normalized = /^https?:\/\/|^mailto:/i.test(trimmed) ? trimmed : `https://${trimmed}`;
      editor.chain().focus().extendMarkRange('link').setLink({ href: normalized }).run();
    }
    setShowLinkInput(false);
    setLinkUrl('');
  }

  function openLinkPopover() {
    if (!editor) return;
    const currentHref = (editor.getAttributes('link').href as string | undefined) || '';
    setLinkUrl(currentHref);
    setShowLinkInput((v) => !v);
  }

  const attachmentsCtxValue = useMemo(
    () => ({
      attachments,
      onRemoveAttachment,
      disabled,
    }),
    [attachments, onRemoveAttachment, disabled],
  );

  // Use toolbarTick so TypeScript knows it triggers active-button updates
  void toolbarTick;

  const minHeightStyle = { minHeight: `${Math.max(rows, 4) * 1.5}rem` };

  const toolbarButtons: ReadonlyArray<{
    key: string;
    label: string;
    title: string;
    icon: typeof Bold;
    active: boolean;
    disabled?: boolean;
    onClick: () => void;
    testId: string;
  }> = [
    {
      key: 'undo',
      label: 'Undo',
      title: 'Undo (Ctrl+Z)',
      icon: Undo2,
      active: false,
      disabled: disabled || !editor?.can().undo(),
      onClick: () => editor?.chain().focus().undo().run(),
      testId: `${testIdPrefix}-btn-undo`,
    },
    {
      key: 'redo',
      label: 'Redo',
      title: 'Redo (Ctrl+Shift+Z)',
      icon: Redo2,
      active: false,
      disabled: disabled || !editor?.can().redo(),
      onClick: () => editor?.chain().focus().redo().run(),
      testId: `${testIdPrefix}-btn-redo`,
    },
    {
      key: 'h2',
      label: 'Heading 2',
      title: 'Heading 2',
      icon: Heading2,
      active: Boolean(editor?.isActive('heading', { level: 2 })),
      onClick: () => editor?.chain().focus().toggleHeading({ level: 2 }).run(),
      testId: `${testIdPrefix}-btn-h2`,
    },
    {
      key: 'h3',
      label: 'Heading 3',
      title: 'Heading 3',
      icon: Heading3,
      active: Boolean(editor?.isActive('heading', { level: 3 })),
      onClick: () => editor?.chain().focus().toggleHeading({ level: 3 }).run(),
      testId: `${testIdPrefix}-btn-h3`,
    },
    {
      key: 'bold',
      label: 'Bold',
      title: 'Bold (Ctrl+B)',
      icon: Bold,
      active: Boolean(editor?.isActive('bold')),
      onClick: () => editor?.chain().focus().toggleBold().run(),
      testId: `${testIdPrefix}-btn-bold`,
    },
    {
      key: 'italic',
      label: 'Italic',
      title: 'Italic (Ctrl+I)',
      icon: Italic,
      active: Boolean(editor?.isActive('italic')),
      onClick: () => editor?.chain().focus().toggleItalic().run(),
      testId: `${testIdPrefix}-btn-italic`,
    },
    {
      key: 'underline',
      label: 'Underline',
      title: 'Underline (Ctrl+U)',
      icon: UnderlineIcon,
      active: Boolean(editor?.isActive('underline')),
      onClick: () => editor?.chain().focus().toggleUnderline().run(),
      testId: `${testIdPrefix}-btn-underline`,
    },
    {
      key: 'strike',
      label: 'Strikethrough',
      title: 'Strikethrough',
      icon: Strikethrough,
      active: Boolean(editor?.isActive('strike')),
      onClick: () => editor?.chain().focus().toggleStrike().run(),
      testId: `${testIdPrefix}-btn-strike`,
    },
    {
      key: 'code',
      label: 'Inline code',
      title: 'Inline code',
      icon: Code,
      active: Boolean(editor?.isActive('code')),
      onClick: () => editor?.chain().focus().toggleCode().run(),
      testId: `${testIdPrefix}-btn-code`,
    },
    {
      key: 'bulletList',
      label: 'Bullet list',
      title: 'Bullet list',
      icon: List,
      active: Boolean(editor?.isActive('bulletList')),
      onClick: () => editor?.chain().focus().toggleBulletList().run(),
      testId: `${testIdPrefix}-btn-bullet-list`,
    },
    {
      key: 'orderedList',
      label: 'Numbered list',
      title: 'Numbered list',
      icon: ListOrdered,
      active: Boolean(editor?.isActive('orderedList')),
      onClick: () => editor?.chain().focus().toggleOrderedList().run(),
      testId: `${testIdPrefix}-btn-ordered-list`,
    },
    {
      key: 'taskList',
      label: 'Checklist',
      title: 'Checklist',
      icon: ListChecks,
      active: Boolean(editor?.isActive('taskList')),
      onClick: () => editor?.chain().focus().toggleTaskList().run(),
      testId: `${testIdPrefix}-btn-task-list`,
    },
    {
      key: 'blockquote',
      label: 'Quote',
      title: 'Blockquote',
      icon: Quote,
      active: Boolean(editor?.isActive('blockquote')),
      onClick: () => editor?.chain().focus().toggleBlockquote().run(),
      testId: `${testIdPrefix}-btn-quote`,
    },
    {
      key: 'codeBlock',
      label: 'Code block',
      title: 'Code block',
      icon: Code2,
      active: Boolean(editor?.isActive('codeBlock')),
      onClick: () => editor?.chain().focus().toggleCodeBlock().run(),
      testId: `${testIdPrefix}-btn-code-block`,
    },
    {
      key: 'link',
      label: 'Link',
      title: 'Insert or edit link',
      icon: Link2,
      active: Boolean(editor?.isActive('link')) || showLinkInput,
      onClick: openLinkPopover,
      testId: `${testIdPrefix}-btn-link`,
    },
    {
      key: 'hr',
      label: 'Divider',
      title: 'Horizontal rule',
      icon: Minus,
      active: false,
      onClick: () => editor?.chain().focus().setHorizontalRule().run(),
      testId: `${testIdPrefix}-btn-hr`,
    },
  ];

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label
          id={`${id}-label`}
          htmlFor={mode === 'markdown' ? id : undefined}
          onClick={() => {
            if (mode === 'rich') editor?.commands.focus();
          }}
          className="cursor-pointer text-sm font-medium"
        >
          {label}
        </label>

        <div
          className="inline-flex rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-0.5"
          role="tablist"
          aria-label={`${label} editor mode`}
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'rich'}
            data-testid={`${testIdPrefix}-rich-tab`}
            onClick={() => setMode('rich')}
            className={`inline-flex min-h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-medium ${
              mode === 'rich'
                ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-text)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            Rich Text
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'markdown'}
            data-testid={`${testIdPrefix}-markdown-tab`}
            onClick={() => setMode('markdown')}
            className={`inline-flex min-h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-medium ${
              mode === 'markdown'
                ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-text)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <FileCode2 className="h-3.5 w-3.5" aria-hidden="true" />
            Markdown
          </button>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] focus-within:border-[var(--accent-primary)] focus-within:ring-2 focus-within:ring-[var(--accent-primary)]/20">
        {mode === 'rich' && (
          <div
            role="toolbar"
            aria-label={`${label} formatting toolbar`}
            className="flex flex-wrap items-center gap-0.5 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-1.5 py-1.5"
          >
            {toolbarButtons.map((btn) => {
              const Icon = btn.icon;
              return (
                <button
                  key={btn.key}
                  type="button"
                  disabled={btn.disabled ?? disabled}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={btn.onClick}
                  aria-label={btn.label}
                  aria-pressed={btn.active}
                  title={btn.title}
                  data-testid={btn.testId}
                  className={`flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-lg disabled:opacity-40 ${
                    btn.active
                      ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-text)] ring-1 ring-[var(--accent-primary)]/40'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </button>
              );
            })}
          </div>
        )}

        {mode === 'rich' && showLinkInput && (
          <div
            role="group"
            aria-label="Insert or edit link"
            className="flex flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2"
          >
            <label htmlFor={`${id}-link-url`} className="sr-only">
              Link URL
            </label>
            <input
              id={`${id}-link-url`}
              type="url"
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleApplyLink();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setShowLinkInput(false);
                }
              }}
              placeholder="https://example.com (leave empty to remove link)"
              data-testid={`${testIdPrefix}-link-input`}
              className="min-h-9 flex-1 min-w-0 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 text-xs text-[var(--text-primary)]"
            />
            <button
              type="button"
              onClick={handleApplyLink}
              data-testid={`${testIdPrefix}-link-apply`}
              className="min-h-9 rounded-lg bg-[var(--accent-primary)] px-3 text-xs font-semibold text-[var(--accent-contrast)]"
            >
              Apply
            </button>
            <button
              type="button"
              onClick={() => setShowLinkInput(false)}
              aria-label="Close link input"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-default)] text-[var(--text-secondary)]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {pasteNotice && (
          <div
            role="status"
            data-testid={`${testIdPrefix}-paste-notice`}
            className="border-b border-[var(--border-subtle)] bg-[var(--accent-soft)] px-3 py-1.5 text-xs font-medium text-[var(--accent-soft-text)]"
          >
            {pasteNotice}
          </div>
        )}

        {mode === 'rich' ? (
          <EditorAttachmentsContext.Provider value={attachmentsCtxValue}>
            <div
              style={minHeightStyle}
              onClick={(e) => {
                if (e.target === e.currentTarget) {
                  editor?.commands.focus('end');
                }
              }}
              className="cursor-text bg-[var(--bg-surface)] px-3.5 py-3"
            >
              <EditorContent editor={editor} />
            </div>
          </EditorAttachmentsContext.Provider>
        ) : (
          <textarea
            id={id}
            value={value}
            onChange={(e) => {
              const next = e.target.value;
              lastEmittedMarkdownRef.current = next;
              onChange(next);
              if (editor) {
                editor.commands.setContent(normalizeIncomingMarkdown(next), {
                  contentType: 'markdown',
                  emitUpdate: false,
                });
              }
            }}
            onPaste={handleMarkdownTextareaPaste}
            placeholder={placeholder}
            rows={rows}
            disabled={disabled}
            data-testid={`${testIdPrefix}-textarea`}
            className="w-full resize-y bg-[var(--bg-canvas)] p-3 font-mono text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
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
