import { useMemo, type ReactNode } from 'react';
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type OnChangeFn,
  type SortingState,
} from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react';
import { cn } from '../lib/utils';
import { Skeleton } from './ui/skeleton';

export interface DataTableProps<T> {
  data: T[];
  columns: ColumnDef<T, any>[];
  getRowId: (row: T) => string;
  sorting?: SortingState;
  onSortingChange?: OnChangeFn<SortingState>;
  manualSorting?: boolean;
  selectedIds?: Set<string>;
  onRowClick?: (row: T) => void;
  rowClassName?: (row: T) => string | undefined;
  empty?: ReactNode;
  loading?: boolean;
  skeletonRows?: number;
  maxHeight?: number | string;
  ariaLabel: string;
  dense?: boolean;
  className?: string;
}

export function DataTable<T>({
  data,
  columns,
  getRowId,
  sorting,
  onSortingChange,
  manualSorting = true,
  selectedIds,
  onRowClick,
  rowClassName,
  empty,
  loading = false,
  skeletonRows = 8,
  maxHeight,
  ariaLabel,
  dense = false,
  className,
}: DataTableProps<T>) {
  const columnDefs = useMemo(() => columns, [columns]);
  const table = useReactTable({
    data,
    columns: columnDefs,
    getRowId,
    state: { sorting: sorting ?? [] },
    onSortingChange,
    manualSorting,
    enableSortingRemoval: false,
    getCoreRowModel: getCoreRowModel(),
  });

  const rows = table.getRowModel().rows;
  const cellPad = dense ? 'px-3 py-2' : 'px-3.5 py-2.5';

  return (
    <div
      className={cn('relative w-full min-w-0 overflow-auto overscroll-contain', className)}
      style={maxHeight ? { maxHeight } : undefined}
    >
      <table className="w-full border-collapse text-[13px]" aria-label={ariaLabel}>
        <thead>
          {table.getHeaderGroups().map((group) => (
            <tr key={group.id}>
              {group.headers.map((header) => {
                const canSort = header.column.getCanSort();
                const sorted = header.column.getIsSorted();
                return (
                  <th
                    key={header.id}
                    scope="col"
                    aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : 'none'}
                    className={cn(
                      'sticky top-0 z-[2] whitespace-nowrap border-b border-border bg-card/95 text-left text-[10.5px] font-medium uppercase tracking-[0.09em] text-muted-foreground backdrop-blur',
                      cellPad,
                      header.column.columnDef.meta?.align === 'right' && 'text-right',
                      header.column.columnDef.meta?.align === 'center' && 'text-center',
                      header.column.columnDef.meta?.className,
                    )}
                    style={{ width: header.column.columnDef.size ? `${header.column.columnDef.size}px` : undefined }}
                  >
                    {header.isPlaceholder ? null : canSort && onSortingChange ? (
                      <button
                        type="button"
                        onClick={header.column.getToggleSortingHandler()}
                        className={cn(
                          'inline-flex items-center gap-1 rounded-sm transition-colors hover:text-foreground',
                          header.column.columnDef.meta?.align === 'right' && 'flex-row-reverse',
                        )}
                      >
                        {flexRender(header.column.columnDef.header, header.getContext())}
                        {sorted === 'asc' ? (
                          <ArrowUp className="size-3" aria-hidden />
                        ) : sorted === 'desc' ? (
                          <ArrowDown className="size-3" aria-hidden />
                        ) : (
                          <ChevronsUpDown className="size-3 opacity-0 transition-opacity group-hover:opacity-50" aria-hidden />
                        )}
                      </button>
                    ) : (
                      flexRender(header.column.columnDef.header, header.getContext())
                    )}
                  </th>
                );
              })}
            </tr>
          ))}
        </thead>
        <tbody>
          {loading &&
            Array.from({ length: skeletonRows }).map((_, rowIndex) => (
              <tr key={`skeleton-${rowIndex}`} className="border-b border-border/60">
                {table.getVisibleLeafColumns().map((column, cellIndex) => (
                  <td key={`${column.id}-${cellIndex}`} className={cellPad}>
                    <Skeleton className={cn('h-4', cellIndex === 0 ? 'w-4' : 'w-full max-w-[180px]')} />
                  </td>
                ))}
              </tr>
            ))}

          {!loading &&
            rows.map((row) => {
              const selected = selectedIds?.has(row.id) ?? false;
              return (
                <tr
                  key={row.id}
                  aria-selected={selected || undefined}
                  tabIndex={onRowClick ? 0 : undefined}
                  onClick={onRowClick ? () => onRowClick(row.original) : undefined}
                  onKeyDown={
                    onRowClick
                      ? (event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            onRowClick(row.original);
                          }
                        }
                      : undefined
                  }
                  className={cn(
                    'border-b border-border/60 transition-colors duration-100 last:border-0',
                    onRowClick && 'cursor-pointer',
                    'hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none',
                    selected && 'bg-primary/[0.09] hover:bg-primary/[0.13]',
                    rowClassName?.(row.original),
                  )}
                >
                  {row.getVisibleCells().map((cell) => (
                    <td
                      key={cell.id}
                      className={cn(
                        cellPad,
                        'align-middle',
                        cell.column.columnDef.meta?.align === 'right' && 'text-right',
                        cell.column.columnDef.meta?.align === 'center' && 'text-center',
                        cell.column.columnDef.meta?.className,
                      )}
                    >
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  ))}
                </tr>
              );
            })}
        </tbody>
      </table>

      {!loading && rows.length === 0 && empty}
    </div>
  );
}

/** Column meta contract used for alignment and responsive hiding. */
declare module '@tanstack/react-table' {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface ColumnMeta<TData extends unknown, TValue> {
    align?: 'left' | 'right' | 'center';
    /** Extra cell classes, e.g. `hidden md:table-cell` for secondary columns. */
    className?: string;
  }
}
