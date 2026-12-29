import { Button } from '@/ui/kit';

export type Mode = 'dark' | 'light';
const MODES: [Mode, string][] = [['dark', 'داكن'], ['light', 'فاتح']];

export function ModeSwitch({ label, value, onChange, className = '' }: { label: string; value: Mode; onChange: (m: Mode) => void; className?: string }) {
  return (
    <div role="group" aria-label={label} className={`flex gap-1 ${className}`}>
      {MODES.map(([m, text]) => <Button key={m} variant={value === m ? 'gold' : 'ghost'} aria-pressed={value === m} onClick={() => onChange(m)}>{text}</Button>)}
    </div>
  );
}
