import { ArcElement, BarElement, CategoryScale, Chart as ChartJS, Legend, LinearScale, Tooltip } from 'chart.js';
import { Bar, Doughnut } from 'react-chartjs-2';

ChartJS.register(ArcElement, BarElement, CategoryScale, LinearScale, Tooltip, Legend);
ChartJS.defaults.font.family = 'Cairo, system-ui, sans-serif';
ChartJS.defaults.color = '#A8AFD2';
const PALETTE = ['#D4AF37', '#C8102E', '#4F6BED', '#2BB673', '#E6CB6E', '#8A93C9', '#F0883E'];

/** Charts always ship with a textual equivalent (`summary`) for screen readers. */
export function DoughnutChart({ labels, data, summary }: { labels: string[]; data: number[]; summary: string }) {
  return (
    <figure>
      <div className="h-56"><Doughnut aria-label={summary} role="img" data={{ labels, datasets: [{ data, backgroundColor: PALETTE, borderColor: 'rgba(7,11,46,.8)' }] }} options={{ maintainAspectRatio: false, plugins: { legend: { position: 'bottom', rtl: true } } }} /></div>
      <figcaption className="sr-only">{summary}</figcaption>
    </figure>
  );
}
export function BarChart({ labels, series, summary }: { labels: string[]; series: { label: string; data: number[] }[]; summary: string }) {
  return (
    <figure>
      <div className="h-60"><Bar aria-label={summary} role="img" data={{ labels, datasets: series.map((s, i) => ({ ...s, backgroundColor: PALETTE[i % PALETTE.length], borderRadius: 6 })) }}
        options={{ maintainAspectRatio: false, plugins: { legend: { position: 'bottom', rtl: true } }, scales: { x: { grid: { display: false } }, y: { beginAtZero: true, grid: { color: 'rgba(212,175,55,.12)' } } } }} /></div>
      <figcaption className="sr-only">{summary}</figcaption>
    </figure>
  );
}
