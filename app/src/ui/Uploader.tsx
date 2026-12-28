import { useRef, useState } from 'react';
import { FileText, Film, Music, Star, Trash2, Upload } from 'lucide-react';
import { useApp } from '@/app/context';
import { ACCEPT_ALL, ACCEPT_IMAGES, mediaSrc, type Attachment, type UploadKind } from '@/core/media';
import { prepareImage } from './image';
import { Button } from './kit';

export interface Uploaded { path: string; kind: UploadKind; name: string }

/** Sends files one by one and reports each as it lands, so one refused file does not lose the rest. */
function useUpload(unit: string) {
  const { team, runAsync } = useApp(); const [busy, setBusy] = useState('');
  const send = async (files: File[], onDone: (u: Uploaded) => void) => {
    for (const [i, file] of files.entries()) {
      setBusy(files.length > 1 ? `${i + 1} من ${files.length}` : 'جارٍ الرفع');
      await runAsync(async () => { onDone(await team!.upload(await prepareImage(file), unit)); });
    }
    setBusy('');
  };
  return { busy, send, available: !!team };
}

function PickButton({ label, accept, multiple, unit, onDone }: { label: string; accept: string; multiple?: boolean; unit: string; onDone: (u: Uploaded) => void }) {
  const input = useRef<HTMLInputElement>(null); const { busy, send, available } = useUpload(unit);
  return (
    <>
      <input ref={input} type="file" hidden accept={accept} multiple={multiple} aria-label={label} onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; void send(files, onDone); }} />
      <Button type="button" variant="ghost" disabled={!available || !!busy} title={available ? undefined : 'الرفع متاح في النسخة المشتركة'} onClick={() => input.current?.click()}><Upload size={16} /> {busy || label}</Button>
    </>
  );
}

const ICONS = { video: Film, audio: Music, document: FileText };
export function AttachmentsField({ unit, images, files, cover, onChange }: { unit: string; images: string[]; files: Attachment[]; cover: string; onChange: (next: { images: string[]; files: Attachment[]; cover: string }) => void }) {
  const { team } = useApp();
  const latest = useRef({ images, files, cover }); latest.current = { images, files, cover };
  const [fresh] = useState(() => new Set<string>());
  const add = ({ path, kind, name }: Uploaded) => {
    fresh.add(path); const now = latest.current;
    latest.current = kind === 'image' ? { ...now, images: [...now.images, path] } : { ...now, files: [...now.files, { path, kind, name }] };
    onChange(latest.current);
  };
  const remove = (path: string) => {
    if (fresh.delete(path)) void team?.discard(path);
    onChange({ images: images.filter((x) => x !== path), files: files.filter((x) => x.path !== path), cover: cover === path ? '' : cover });
  };
  return (
    <fieldset>
      <legend className="label">الصور والملفات</legend>
      <div className="flex flex-wrap items-center gap-2"><PickButton label="رفع ملفات" accept={ACCEPT_ALL} multiple unit={unit} onDone={add} /><span className="text-xs text-muted">صور، فيديو، صوت، PDF حتى 50 ميجابايت. الملف المرفوع يفتحه أي شخص معه رابطه.</span></div>
      {images.length > 0 && <ul className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5">{images.map((path, i) => (
        <li key={path} className={`relative overflow-hidden rounded-xl border-2 ${(cover || images[0]) === path ? 'border-gold' : 'border-transparent'}`}>
          <img src={mediaSrc(path)} alt={`صورة ${i + 1}`} className="aspect-square w-full object-cover" />
          <span className="absolute inset-x-0 bottom-0 flex justify-between bg-black/60 p-1 text-white"><button type="button" className="p-1" aria-label={`جعل الصورة ${i + 1} غلافًا`} onClick={() => onChange({ images, files, cover: path })}><Star size={15} /></button><button type="button" className="p-1" aria-label={`حذف الصورة ${i + 1}`} onClick={() => remove(path)}><Trash2 size={15} /></button></span>
        </li>))}</ul>}
      {files.length > 0 && <ul className="mt-3 space-y-2">{files.map((f) => { const Icon = ICONS[f.kind]; return (
        <li key={f.path} className="glass flex items-center gap-2 px-3 py-2 text-sm"><Icon size={16} className="shrink-0 text-gold" /><a className="min-w-0 flex-1 truncate" href={mediaSrc(f.path)} target="_blank" rel="noopener noreferrer">{f.name}</a><button type="button" aria-label={`حذف ${f.name}`} onClick={() => remove(f.path)}><Trash2 size={15} /></button></li>); })}</ul>}
    </fieldset>
  );
}

export function ImageField({ label, unit, value, onChange }: { label: string; unit: string; value?: string; onChange: (path?: string) => void }) {
  return (
    <fieldset className="flex items-center gap-3"><legend className="label">{label}</legend>
      {value ? <img src={mediaSrc(value)} alt={label} className="h-16 w-16 rounded-xl object-cover" /> : <span className="card-blank h-16 w-16 rounded-xl" aria-hidden="true" />}
      <PickButton label={value ? `تغيير ${label}` : `رفع ${label}`} accept={ACCEPT_IMAGES} unit={unit} onDone={(u) => onChange(u.path)} />
      {value && <Button type="button" variant="ghost" onClick={() => onChange(undefined)}>إزالة</Button>}
    </fieldset>
  );
}
