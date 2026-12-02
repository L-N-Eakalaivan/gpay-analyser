import { useEffect, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { Icon } from './icons';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Button } from './ui/button';

export function Card({
  title,
  subtitle,
  actions,
  children,
  className = '',
  flush = false,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  flush?: boolean;
}) {
  return (
    <section className={`card ${flush ? 'flush' : ''} ${className}`}>
      {(title || actions) && (
        <header className="card-head" style={flush ? { padding: '18px 20px 0' } : undefined}>
          <div>
            {title && <h3>{title}</h3>}
            {subtitle && <div className="sub">{subtitle}</div>}
          </div>
          {actions && (
            <div className="spacer" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              {actions}
            </div>
          )}
        </header>
      )}
      {children}
    </section>
  );
}

export function Badge({
  tone = 'neutral',
  children,
  dot = false,
}: {
  tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'accent';
  children: ReactNode;
  dot?: boolean;
}) {
  return (
    <span className={`badge ${tone === 'neutral' ? '' : tone}`}>
      {dot && <span className="dot" />}
      {children}
    </span>
  );
}

export function Progress({
  value,
  tone = 'normal',
}: {
  value: number;
  tone?: 'normal' | 'watch' | 'over';
}) {
  const width = Math.max(0, Math.min(100, value));
  return (
    <div
      className={`progress ${tone === 'normal' ? '' : tone}`}
      role="progressbar"
      aria-valuenow={Math.round(width)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <span style={{ width: `${width}%` }} />
    </div>
  );
}

export function EmptyState({
  icon = 'info',
  title,
  body,
  action,
}: {
  icon?: string;
  title: string;
  body?: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <span className="grid size-11 place-items-center rounded-full border border-border bg-surface-2 text-muted-foreground">
        <Icon name={icon} size={22} />
      </span>
      <h4>{title}</h4>
      {body && <p>{body}</p>}
      {action}
    </div>
  );
}

export function Spinner() {
  return <span className="spinner" aria-label="Loading" role="status" />;
}

/**
 * Accessible modal (Radix dialog under the hood): focus is trapped, the page
 * behind is inert, Escape closes and the title labels the dialog. The prop
 * shape is unchanged so every page keeps working.
 */
export function Modal({
  open,
  title,
  subtitle,
  onClose,
  children,
  actions,
  size = 'default',
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  actions?: ReactNode;
  size?: 'default' | 'wide';
}) {
  useEffect(() => {
    if (!open) return;
    // Radix handles Escape; this keeps parity for callers that rely on it.
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className={size === 'wide' ? 'w-[min(760px,calc(100vw-32px))]' : undefined}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {subtitle && <DialogDescription>{subtitle}</DialogDescription>}
        </DialogHeader>
        <div className="grid gap-4">{children}</div>
        {actions && <DialogFooter>{actions}</DialogFooter>}
      </DialogContent>
    </Dialog>
  );
}

export function SectionHeading({
  eyebrow,
  title,
  description,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
}) {
  return (
    <div>
      {eyebrow && (
        <div className="text-[10px] uppercase tracking-[0.12em] text-muted-foreground">{eyebrow}</div>
      )}
      <h2 className="text-[19px] tracking-[-0.025em]">{title}</h2>
      {description && <p className="mt-1 text-xs text-muted-foreground">{description}</p>}
    </div>
  );
}

const TOAST_ICON = { success: CheckCircle2, error: AlertTriangle, info: Info };

export function Toasts({
  toasts,
  onDismiss,
}: {
  toasts: Array<{ id: string; tone: 'info' | 'success' | 'error'; message: string }>;
  onDismiss: (id: string) => void;
}) {
  return (
    <div className="toast-stack" role="status" aria-live="polite">
      <AnimatePresence initial={false}>
        {toasts.map((toast) => {
          const ToastIcon = TOAST_ICON[toast.tone];
          return (
            <motion.div
              key={toast.id}
              layout
              initial={{ opacity: 0, y: 12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, x: 24 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className={`toast ${toast.tone}`}
            >
              <ToastIcon
                className={`mt-0.5 size-4 shrink-0 ${
                  toast.tone === 'success'
                    ? 'text-success'
                    : toast.tone === 'error'
                      ? 'text-destructive'
                      : 'text-primary'
                }`}
                aria-hidden
              />
              <div className="flex-1 text-[12.5px] leading-snug">{toast.message}</div>
              <Button
                variant="ghost"
                size="icon-sm"
                className="-mr-1 -mt-0.5"
                onClick={() => onDismiss(toast.id)}
                aria-label="Dismiss notification"
              >
                <X />
              </Button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
