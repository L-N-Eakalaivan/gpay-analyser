import type { LucideIcon } from 'lucide-react';
import { cn } from '../../lib/utils';
import type { ReactNode } from 'react';

export function EmptyState({
  icon: Icon,
  title,
  body,
  action,
  className,
}: {
  icon: LucideIcon;
  title: string;
  body?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('grid place-items-center gap-2 px-5 py-12 text-center', className)}>
      <span className="grid size-11 place-items-center rounded-full border border-border bg-surface-2 text-muted-foreground">
        <Icon className="size-5" aria-hidden />
      </span>
      <h4 className="mt-1 text-[13.5px] font-medium text-foreground">{title}</h4>
      {body && <p className="max-w-[340px] text-[12.5px] leading-relaxed text-muted-foreground">{body}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
