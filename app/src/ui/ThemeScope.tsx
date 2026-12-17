import type { ReactNode } from 'react';
import { scopedStyle, type DesignTokens } from '@/core/design';

/**
 * Renders children with a theme applied to THIS container only (Design Lab / Brand Studio previews).
 * The same CSS variables the live page uses are set inline, so what you see here is what activation would produce.
 */
export function ThemeScope({ tokens, mode, children, width, label }: { tokens: DesignTokens; mode: 'dark' | 'light'; children: ReactNode; width?: number | string; label: string }) {
  return (
    <div role="group" aria-label={label} data-theme={mode} data-testid="theme-scope" className="rounded-2xl overflow-hidden border border-white/10 mx-auto"
      style={{ ...scopedStyle(tokens, mode), width: width ?? '100%', maxWidth: '100%', background: 'rgb(var(--c-paper))', color: 'rgb(var(--c-ink))', fontFamily: 'var(--hm-font)', colorScheme: mode }}>
      {children}
    </div>
  );
}
