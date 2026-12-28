import { useEffect, useId, useRef } from 'react';
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';
import { X } from 'lucide-react';

export function Card({ children, className = '', as: Tag = 'section', ...rest }: { children: ReactNode; className?: string; as?: 'section' | 'div' | 'article' } & React.HTMLAttributes<HTMLElement>) {
  return <Tag className={`glass p-4 md:p-5 ${className}`} {...rest}>{children}</Tag>;
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
      <div>
        <h1 className="text-2xl md:text-3xl font-black gold-text">{title}</h1>
        {subtitle && <p className="text-sm text-muted mt-1 max-w-3xl">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2 no-print">{actions}</div>}
    </div>
  );
}

type Tone = 'gold' | 'red' | 'green' | 'blue' | 'gray' | 'amber';
const TONES: Record<Tone, string> = {
  gold: 'bg-gold/15 text-gold-300 border-gold/40', red: 'bg-brandred/20 text-red-300 border-brandred/50', green: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
  blue: 'bg-sky-500/15 text-sky-300 border-sky-500/40', gray: 'bg-white/10 text-muted border-white/15', amber: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
};
export function Badge({ tone = 'gray', children }: { tone?: Tone; children: ReactNode }) { return <span className={`badge ${TONES[tone]}`}>{children}</span>; }

export const STATUS_TONE: Record<string, Tone> = {
  approved: 'green', done: 'green', published: 'green', active: 'green', paid: 'green', confirmed: 'green', ready: 'green', held: 'green', implemented: 'green', accepted: 'green',
  pending: 'amber', in_review: 'amber', submitted: 'amber', in_progress: 'blue', in_execution: 'blue', scheduled: 'blue', doing: 'blue', acknowledged: 'blue', assigned: 'gray', planned: 'gray', draft: 'gray', todo: 'gray', open: 'amber',
  rejected: 'red', banned: 'red', faulty: 'red', cancelled: 'red', suspended: 'red', changes_requested: 'amber', unpublished: 'gray', maintenance: 'amber', withdrawn: 'gray', in_use: 'blue', closed: 'gray',
};

export function Button({ variant = 'gold', className = '', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'gold' | 'ghost' | 'red' }) {
  return <button type="button" className={`btn btn-${variant} ${className}`} {...p} />;
}

export function Field({ label, children, hint }: { label: string; children: (id: string) => ReactNode; hint?: string }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="label">{label}</label>
      {children(id)}
      {hint && <p className="text-xs text-muted mt-1">{hint}</p>}
    </div>
  );
}
export const Input = ({ className = '', ...p }: InputHTMLAttributes<HTMLInputElement>) => <input className={`input ${className}`} {...p} />;
export const Textarea = ({ className = '', ...p }: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea className={`input ${className}`} rows={4} {...p} />;
export const Select = ({ className = '', ...p }: SelectHTMLAttributes<HTMLSelectElement>) => <select className={`input ${className}`} {...p} />;

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); prev?.focus(); };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[80] flex items-end md:items-center justify-center bg-black/60 p-0 md:p-4 no-print" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId} className={`glass w-full ${wide ? 'md:max-w-3xl' : 'md:max-w-xl'} max-h-[92vh] overflow-auto p-5 rounded-b-none md:rounded-b-2xl`} style={{ background: 'rgb(var(--c-paper) / .96)' }}>
        <div className="flex items-center justify-between mb-4">
          <h2 id={titleId} className="text-lg font-black gold-text">{title}</h2>
          <button className="btn btn-ghost !min-h-0 !p-2" onClick={onClose} aria-label="إغلاق"><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Empty({ icon, title, text }: { icon?: ReactNode; title: string; text?: string }) {
  return (
    <div className="text-center py-10 text-muted">
      {icon && <div className="flex justify-center mb-3 text-gold/70">{icon}</div>}
      <p className="font-bold text-ink">{title}</p>
      {text && <p className="text-sm mt-1">{text}</p>}
    </div>
  );
}

export function Progress({ value, label }: { value: number; label?: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div role="progressbar" aria-valuenow={v} aria-valuemin={0} aria-valuemax={100} aria-label={label ?? 'نسبة الإنجاز'} className="h-2 rounded-full bg-white/10 overflow-hidden">
      <div className="h-full rounded-full" style={{ width: `${v}%`, background: 'linear-gradient(90deg,#B8962C,#E6CB6E)' }} />
    </div>
  );
}

export function Stat({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: string; tone?: Tone }) {
  return (
    <div className="glass p-4">
      <div className="text-xs text-muted font-semibold">{label}</div>
      <div className={`text-3xl font-black mt-1 ${tone === 'red' ? 'text-red-300' : 'gold-text'}`}>{value}</div>
      {hint && <div className="text-xs text-muted mt-1">{hint}</div>}
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string; count?: number }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div role="tablist" className="flex gap-1 overflow-x-auto mb-4 no-print">
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)}
          className={`px-4 py-2 rounded-xl text-sm font-bold whitespace-nowrap transition ${value === t.id ? 'bg-gold text-navy-900' : 'btn-ghost border border-gold/30'}`}>
          {t.label}{t.count != null && <span className="ms-1 opacity-70">({t.count})</span>}
        </button>
      ))}
    </div>
  );
}

export function DemoNotice({ children }: { children?: ReactNode }) {
  return <p className="text-xs rounded-lg border border-brandred/50 bg-brandred/10 text-red-200 px-3 py-2 my-3">{children ?? 'بيانات صناعية لأغراض التجربة (Preview) — ليست بيانات حقيقية.'}</p>;
}

export function ConfirmButton({ onConfirm, children, message = 'هل أنت متأكد؟', variant = 'red', className = '' }: { onConfirm: () => void; children: ReactNode; message?: string; variant?: 'gold' | 'ghost' | 'red'; className?: string }) {
  return <Button variant={variant} className={className} onClick={() => { if (window.confirm(message)) onConfirm(); }}>{children}</Button>;
}
