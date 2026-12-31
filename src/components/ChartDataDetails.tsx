import { useState } from 'react';
import { useI18n } from '../store/useLanguageStore';
import { useFinerraView } from '../store/useFinerraView';

interface ChartDataRow { key: string; label: string; values: string[] }

/** Text and exact displayed values are available without hovering a chart.
 * Never mount values in privacy mode; a collapsed table renders no long history. */
export function ChartDataDetails({ title, columns, rows }: {
  title: string; columns: string[]; rows: ChartDataRow[];
}) {
  const { t } = useI18n();
  const hidden = useFinerraView((s) => s.privacyBlur);
  const [open, setOpen] = useState(false);
  if (hidden || rows.length === 0) return null;
  const latest = rows[rows.length - 1]!;
  return <div className="chart-data mt-3 border-t border-border-hairline pt-3 text-[14px] leading-relaxed">
    <p className="text-ink-muted tabular-nums [overflow-wrap:anywhere]">{t.chartData.latest(latest.label, columns[0]!, latest.values[0]!)}</p>
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="min-h-erra-control-touch cursor-pointer content-center rounded-lg py-2 font-medium text-ink-primary min-[60rem]:min-h-erra-control-desktop">{t.chartData.view}</summary>
      {open && <>
        <p className="mb-2 text-ink-muted">{t.chartData.records(rows.length)}</p>
        <div tabIndex={0} role="region" aria-label={t.chartData.table(title)} className="max-h-72 overflow-auto rounded-lg border border-border-hairline">
          <table className="w-full border-collapse tabular-nums">
            <caption className="sr-only">{t.chartData.table(title)}</caption>
            <thead><tr className="bg-subtle text-ink-primary">
              <th scope="col" className="p-3 text-left font-medium">{t.chartData.month}</th>
              {columns.map((column) => <th key={column} scope="col" className="p-3 text-right font-medium">{column}</th>)}
            </tr></thead>
            <tbody>{rows.map((row) => <tr key={row.key} className="border-t border-border-hairline">
              <th scope="row" className="p-3 text-left font-medium whitespace-nowrap">{row.label}</th>
              {row.values.map((value, index) => <td key={index} className="p-3 text-right whitespace-nowrap">{value}</td>)}
            </tr>)}</tbody>
          </table>
        </div>
      </>}
    </details>
  </div>;
}
