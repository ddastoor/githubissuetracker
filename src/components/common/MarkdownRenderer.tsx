import { useEffect, useMemo, useRef } from 'react';
import { useGitHub } from '../../context/GitHubContext';
import { parseGitHubRepoAssetUrl, renderSafeMarkdown } from '../../utils/markdown';

export function MarkdownRenderer({
  content,
  emptyFallback = 'No description provided.',
  className = '',
}: {
  content: string | null | undefined;
  emptyFallback?: string;
  className?: string;
}) {
  const { client } = useGitHub();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const html = useMemo(() => renderSafeMarkdown(content), [content]);

  // Resolve private-repository GitHub image URLs via authenticated Contents API fallback
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !client) return;

    const objectUrls: string[] = [];
    const controller = new AbortController();
    const images = Array.from(el.querySelectorAll('img'));

    const loadAuthenticatedImage = async (img: HTMLImageElement) => {
      const originalSrc = img.getAttribute('src');
      if (!originalSrc || img.dataset.authResolved === '1') return;
      const parsed = parseGitHubRepoAssetUrl(originalSrc);
      if (!parsed) return;
      img.dataset.authResolved = '1';
      try {
        const blob = await client.getRawContentBlob(
          parsed.owner,
          parsed.repo,
          parsed.path,
          parsed.ref,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        const blobUrl = URL.createObjectURL(blob);
        objectUrls.push(blobUrl);
        img.src = blobUrl;
      } catch {
        // Leave alt text visible cleanly if the user lacks Contents access
      }
    };

    const listeners: Array<{ img: HTMLImageElement; handler: () => void }> = [];
    for (const img of images) {
      const src = img.getAttribute('src') || '';
      if (!parseGitHubRepoAssetUrl(src)) continue;
      const onError = () => {
        void loadAuthenticatedImage(img);
      };
      img.addEventListener('error', onError, { once: true });
      listeners.push({ img, handler: onError });
      // If image already failed synchronously before effect ran
      if (img.complete && img.naturalWidth === 0) {
        void loadAuthenticatedImage(img);
      }
    }

    return () => {
      controller.abort();
      for (const { img, handler } of listeners) {
        img.removeEventListener('error', handler);
      }
      for (const url of objectUrls) {
        URL.revokeObjectURL(url);
      }
    };
  }, [html, client]);

  if (!html) {
    return <p className="text-sm italic text-[var(--text-muted)]">{emptyFallback}</p>;
  }

  return (
    <div
      ref={containerRef}
      className={`markdown-body ${className}`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
