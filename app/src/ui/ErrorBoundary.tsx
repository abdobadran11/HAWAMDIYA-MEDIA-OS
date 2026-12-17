import { Component, type ErrorInfo, type ReactNode } from 'react';

const isChunkError = (e: unknown) => e instanceof Error && /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|ChunkLoadError/i.test(`${e.name} ${e.message}`);

/** Catches render errors. A missing lazy chunk (a newer version was published while this tab was open) gets a clear message and a safe reload instead of a blank page. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('[ui]', error.message, info.componentStack?.split('\n')[1]?.trim()); }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const chunk = isChunkError(error);
    return (
      <div role="alert" className="glass p-6 m-6 max-w-xl mx-auto text-center">
        <h1 className="font-black text-lg mb-2">{chunk ? 'نُشر إصدار أحدث أثناء فتح هذه الصفحة' : 'حدث خطأ غير متوقع'}</h1>
        <p className="text-sm text-muted mb-4">{chunk ? 'تعذر تحميل جزء من الصفحة لأنه تغيّر. أعد التحميل للحصول على الإصدار الحالي، وسيبقى دخولك وبياناتك.' : 'يمكنك إعادة المحاولة. لم تُفقد أي بيانات محفوظة.'}</p>
        <button className="btn btn-gold" onClick={() => { this.setState({ error: null }); if (chunk) window.location.reload(); }}>{chunk ? 'إعادة التحميل' : 'إعادة المحاولة'}</button>
      </div>
    );
  }
}
