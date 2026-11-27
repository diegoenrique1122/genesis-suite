import { useId } from 'react';
import { useLocale } from '../contexts/LocaleContext';

const COPY = {
  es: {
    title: 'Próximas aplicaciones',
    status: 'En desarrollo',
    running: 'Running',
    triathlon: 'Triatlón / Ironman',
  },
  en: {
    title: 'Upcoming applications',
    status: 'In development',
    running: 'Running',
    triathlon: 'Triathlon / Ironman',
  },
};

export default function UpcomingSports() {
  const { locale } = useLocale();
  const text = COPY[locale] || COPY.es;
  const id = useId();
  const sports = [
    { id: 'running', label: text.running },
    { id: 'triathlon', label: text.triathlon },
  ];

  return (
    <section className="rounded-2xl border border-current/15 p-5" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="text-sm font-bold">{text.title}</h2>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {sports.map((sport) => (
          <div key={sport.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-current/20 p-4">
            <span className="font-semibold">{sport.label}</span>
            <span className="rounded-full border border-current/20 px-2 py-1 text-[10px] font-bold uppercase tracking-wide">{text.status}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
