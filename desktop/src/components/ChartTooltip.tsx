import type { TooltipProps } from 'recharts';
import { cn } from '../lib/utils';

/**
 * Shared Recharts tooltip: one glass panel, aligned figures, a colour key per
 * series. `valueFormat` keeps money formatting in the caller's hands.
 */
export function ChartTooltip({
  active,
  payload,
  label,
  valueFormat,
  labelFormat,
  total,
  className,
}: TooltipProps<number, string> & {
  valueFormat?: (value: number) => string;
  labelFormat?: (label: string) => string;
  total?: boolean;
  className?: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const rows = payload.filter((item) => item.value !== undefined && item.value !== null);
  const sum = rows.reduce((acc, item) => acc + Number(item.value ?? 0), 0);
  const format = valueFormat ?? ((value: number) => new Intl.NumberFormat('en-IN').format(value));

  return (
    <div
      className={cn(
        'min-w-[168px] rounded-lg border border-border-strong bg-popover/95 px-3 py-2 text-popover-foreground shadow-lifted backdrop-blur',
        className,
      )}
      role="tooltip"
    >
      {label !== undefined && (
        <div className="mb-1.5 text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
          {labelFormat ? labelFormat(String(label)) : String(label)}
        </div>
      )}
      <div className="grid gap-1">
        {rows.map((item) => (
          <div key={`${item.dataKey}`} className="flex items-center justify-between gap-4 text-[12px]">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <span
                className="size-2 rounded-[3px]"
                style={{ background: (item.color as string) ?? item.stroke ?? 'hsl(var(--primary))' }}
                aria-hidden
              />
              {item.name}
            </span>
            <span className="font-medium tabular-nums">{format(Number(item.value ?? 0))}</span>
          </div>
        ))}
        {total && rows.length > 1 && (
          <div className="mt-1 flex items-center justify-between gap-4 border-t border-border pt-1 text-[12px]">
            <span className="text-muted-foreground">Total</span>
            <span className="font-semibold tabular-nums">{format(sum)}</span>
          </div>
        )}
      </div>
    </div>
  );
}
