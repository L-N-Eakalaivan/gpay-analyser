import { forwardRef } from 'react';
import { cn } from '../../lib/utils';

export const Input = forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        'h-9 w-full min-w-0 rounded-md border border-border-strong bg-surface-2 px-2.5 text-[13px] text-foreground placeholder:text-muted-foreground transition-[border-color,box-shadow,background] duration-150 hover:bg-surface-3/60 focus:border-primary focus:bg-surface-2 focus:outline-none focus:ring-[3px] focus:ring-primary/20 disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = 'Input';
