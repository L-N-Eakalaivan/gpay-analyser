import { useMemo } from 'react';
import { Area, AreaChart, ResponsiveContainer } from 'recharts';
import { ArrowDownRight, ArrowUpRight, Minus, type LucideIcon } from 'lucide-react';
import { motion, useReducedMotion } from 'framer-motion';
import { cn } from '../lib/utils';
import { AnimatedNumber } from './motion';
import { formatPercent } from '../lib/format';

export type MetricTone = 'neutral' | 'positive' | 'negative' | 'primary';

const TONE: Record<MetricTone, { text: string; stroke: string; icon: string }> = {
  neutral: { text: 'text-foreground', stroke: 'hsl(var(--muted-foreground))', icon: 'text-muted-foreground' },
  positive: { text: 'text-success', stroke: 'hsl(var(--success))', icon: 'text-success' },
  negative: { text: 'text-destructive', stroke: 'hsl(var(--destructive))', icon: 'text-destructive' },
  primary: { text: 'text-foreground', stroke: 'hsl(var(--primary))', icon: 'text-primary' },
};

function Sparkline({ data, color, id }: { data: number[]; color: string; id: string }) {
  const points = useMemo(() => data.map((value, index) => ({ index, value })), [data]);
  return (
    <div className="pointer-events-none h-9 w-full opacity-70" aria-hidden>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={points} margin={{ top: 2, right: 0, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id={`spark-${id}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.28} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <Area
            type="monotone"
            dataKey="value"
            stroke={color}
            strokeWidth={1.6}
            fill={`url(#spark-${id})`}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function MetricCard({
  label,
  value,
  format,
  icon: Icon,
  tone = 'neutral',
  delta,
  deltaLabel = 'vs last month',
  footnote,
  sparkline,
  invertDelta = false,
  index = 0,
}: {
  label: string;
  value: number;
  format: (n: number) => string;
  icon: LucideIcon;
  tone?: MetricTone;
  delta?: number;
  deltaLabel?: string;
  footnote?: string;
  sparkline?: number[];
  invertDelta?: boolean;
  index?: number;
}) {
  const reduced = useReducedMotion();
  const palette = TONE[tone];
  const hasDelta = typeof delta === 'number' && Number.isFinite(delta) && delta !== 0;
  const rising = (delta ?? 0) > 0;
  // For spending, "up" is bad; for income/savings, "up" is good.
  const good = invertDelta ? !rising : rising;

  return (
    <motion.div
      initial={reduced ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay: Math.min(index * 0.05, 0.25), ease: [0.22, 1, 0.36, 1] }}
      whileHover={reduced ? undefined : { y: -2 }}
      className={cn(
        'group relative flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-card p-4 shadow-card',
        'transition-colors duration-200 hover:border-border-strong',
      )}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute -right-14 -top-16 size-40 rounded-full bg-primary/[0.07] blur-2xl transition-opacity duration-300 group-hover:bg-primary/[0.11]"
      />
      <div className="flex items-center gap-2">
        <span className="grid size-6 place-items-center rounded-md bg-surface-2 text-muted-foreground">
          <Icon className={cn('size-3.5', palette.icon)} aria-hidden />
        </span>
        <span className="text-[10.5px] font-medium uppercase tracking-[0.1em] text-muted-foreground">
          {label}
        </span>
      </div>

      <div className={cn('mt-3 text-[26px] font-semibold leading-none tracking-[-0.035em] tabular-nums', palette.text)}>
        <AnimatedNumber value={value} format={format} />
      </div>

      <div className="mt-2.5 flex min-h-[18px] flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px]">
        {hasDelta ? (
          <span
            className={cn(
              'inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-medium',
              good ? 'bg-success/10 text-success' : 'bg-destructive/10 text-destructive',
            )}
          >
            {rising ? <ArrowUpRight className="size-3" /> : <ArrowDownRight className="size-3" />}
            {formatPercent(Math.abs(delta as number), 1)}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 text-muted-foreground">
            <Minus className="size-3" /> No change
          </span>
        )}
        <span className="text-muted-foreground">{deltaLabel}</span>
      </div>

      {sparkline && sparkline.length > 1 && (
        <div className="mt-2">
          <Sparkline data={sparkline} color={palette.stroke} id={label.replace(/\W+/g, '-').toLowerCase()} />
        </div>
      )}

      {footnote && <div className="mt-1 text-[11.5px] text-muted-foreground">{footnote}</div>}
    </motion.div>
  );
}
