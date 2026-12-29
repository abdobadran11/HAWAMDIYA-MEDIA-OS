import { useMemo } from 'react';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/daygrid';
import listPlugin from '@fullcalendar/list';
import arLocale from '@fullcalendar/core/locales/ar';
import { useApp } from '@/app/context';
import { Card, PageHeader } from '@/ui/kit';
import { publicCalendar } from '@/data/selectors';
import { Wrap } from './cards';

export default function CalendarPublic() {
  const { db } = useApp();
  const events = useMemo(() => publicCalendar(db).map((e) => ({ id: e.id, title: e.title, start: e.startAt, end: e.endAt })), [db]);
  return (
    <Wrap>
      <PageHeader title="التقويم العام" subtitle="الفعاليات والمواعيد العامة المعتمدة فقط." />
      <Card><FullCalendar plugins={[dayGridPlugin, listPlugin]} locale={arLocale} direction="rtl" initialView="dayGridMonth" events={events} height="auto" headerToolbar={{ start: 'title', end: 'dayGridMonth,listMonth prev,next' }} /></Card>
    </Wrap>
  );
}
