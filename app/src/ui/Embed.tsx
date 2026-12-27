import { ExternalLink } from 'lucide-react';
import type { ParsedLink } from '@/core/links';
import { isAllowedEmbedUrl, linkAdvice } from '@/core/links';

/** Official embed when the platform allows it, always with an "open original" fallback. */
/** `advice` is guidance for the author at edit and review time (sharing rules, what may not show); the public page never passes it. */
export function MediaEmbed({ link, title, advice: showAdvice = false }: { link: ParsedLink; title: string; advice?: boolean }) {
  const canEmbed = link.embeddable && link.embedUrl && isAllowedEmbedUrl(link.embedUrl);
  const tall = link.kind === 'google_drive_folder' || link.kind === 'google_doc' || link.kind === 'google_sheet';   // lists and pages need height, not a 16:9 player
  const advice = showAdvice ? linkAdvice(link) : null;
  return (
    <div className="space-y-2">
      {canEmbed ? (
        <div className={`${tall ? 'h-[26rem]' : 'aspect-video'} w-full overflow-hidden rounded-xl border border-gold/30 ${tall ? 'bg-white' : 'bg-black'}`}>
          <iframe src={link.embedUrl} title={title} loading="lazy" className="h-full w-full" allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin" sandbox="allow-scripts allow-same-origin allow-presentation allow-popups" />
        </div>
      ) : (
        <div className="rounded-xl border border-gold/30 p-4 text-sm text-muted">{link.kind === 'external_link' ? 'رابط خارجي لا يُحمَّل داخل الموقع — افتحه في موقعه الأصلي.' : 'تعذر التضمين لهذا الرابط — افتح المصدر الأصلي.'}</div>
      )}
      {advice && <p className="text-xs text-muted">{advice}</p>}
      <div className="flex items-center justify-between text-xs text-muted">
        <span>{link.label}</span>
        <a className="link inline-flex items-center gap-1" href={link.url} target="_blank" rel="noopener noreferrer">فتح المصدر الأصلي <ExternalLink size={13} /></a>
      </div>
    </div>
  );
}
