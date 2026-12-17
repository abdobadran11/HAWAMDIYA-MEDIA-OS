import { ExternalLink } from 'lucide-react';
import type { ParsedLink } from '@/core/links';
import { isAllowedEmbedUrl } from '@/core/links';

/** Official embed when the platform allows it, always with an "open original" fallback. */
export function MediaEmbed({ link, title }: { link: ParsedLink; title: string }) {
  const canEmbed = link.embeddable && link.embedUrl && isAllowedEmbedUrl(link.embedUrl);
  return (
    <div className="space-y-2">
      {canEmbed ? (
        <div className="aspect-video w-full overflow-hidden rounded-xl border border-gold/30 bg-black">
          <iframe src={link.embedUrl} title={title} loading="lazy" className="h-full w-full" allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin" sandbox="allow-scripts allow-same-origin allow-presentation allow-popups" />
        </div>
      ) : (
        <div className="rounded-xl border border-gold/30 p-4 text-sm text-muted">تعذر التضمين لهذا الرابط — افتح المصدر الأصلي.</div>
      )}
      <div className="flex items-center justify-between text-xs text-muted">
        <span>{link.label}</span>
        <a className="link inline-flex items-center gap-1" href={link.url} target="_blank" rel="noopener noreferrer">فتح المصدر الأصلي <ExternalLink size={13} /></a>
      </div>
    </div>
  );
}
