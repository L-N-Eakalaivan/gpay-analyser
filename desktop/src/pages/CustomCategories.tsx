import { useEffect, useState } from 'react';
import { FolderPlus, Pencil, X } from 'lucide-react';
import type { Page } from '../App';
import { Badge, Card, EmptyState, Modal, SectionHeading } from '../components/ui';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { useApp } from '../state/AppStore';
import { formatDate, formatPaise, rupeesToPaise } from '../lib/format';
import { categoryColor, categoryName } from '../lib/ruleset';
import type { CustomCategory, CustomCategoryItem } from '../lib/types';

/** Rupee text for an adjustment, without trailing zeroes. */
function adjustmentText(paise: number): string {
  return (paise / 100).toFixed(2).replace(/\.00$/, '');
}

function AdjustmentField({
  value,
  maxRemoval,
  label,
  onCommit,
}: {
  value: number;
  maxRemoval: number;
  label: string;
  onCommit: (value: number) => Promise<void>;
}) {
  const [text, setText] = useState(adjustmentText(value));
  const [busy, setBusy] = useState(false);

  // A refreshed row (another edit, a reload) wins over local text.
  useEffect(() => setText(adjustmentText(value)), [value]);

  const commit = async () => {
    const next = Math.max(-maxRemoval, rupeesToPaise(text.trim() || '0'));
    setText(adjustmentText(next));
    if (next === value) return;
    setBusy(true);
    try {
      await onCommit(next);
    } catch {
      setText(adjustmentText(value));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Input
      className="w-[104px] text-right tabular-nums"
      inputMode="decimal"
      value={text}
      disabled={busy}
      aria-label={label}
      title="Positive adds money, negative removes it. Enter or click away to apply."
      onChange={(event) => setText(event.target.value)}
      onBlur={() => void commit()}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          event.currentTarget.blur();
        }
      }}
    />
  );
}

function CategoryTable({
  category,
  onAdjust,
  onRemove,
}: {
  category: CustomCategory;
  onAdjust: (item: CustomCategoryItem, adjustment: number) => Promise<void>;
  onRemove: (item: CustomCategoryItem) => Promise<void>;
}) {
  if (category.items.length === 0) {
    return (
      <div className="px-5 py-6 text-center text-[12px] text-muted-foreground">
        Every transaction was removed from this category.
      </div>
    );
  }

  return (
    <div className="table-wrap" style={{ maxHeight: 360 }}>
      <table className="data">
        <thead>
          <tr>
            <th>Date</th>
            <th>Transaction</th>
            <th style={{ textAlign: 'right' }}>Absolute</th>
            <th style={{ textAlign: 'right' }}>Add / remove ₹</th>
            <th style={{ textAlign: 'right' }}>After editing</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {category.items.map((item) => (
            <tr key={item.id}>
              <td className="mono tiny whitespace-nowrap">{formatDate(item.date)}</td>
              <td>
                <div className="truncate" style={{ fontWeight: 540 }}>{item.merchant}</div>
                <div className="row tiny muted" style={{ gap: 5 }}>
                  <span className="dot" style={{ background: categoryColor(item.category) }} />
                  {categoryName(item.category)}
                  <span>·</span>
                  <span className="truncate" style={{ maxWidth: 220 }}>{item.subcategory}</span>
                </div>
              </td>
              <td className="num">{formatPaise(item.absoluteAmount)}</td>
              <td style={{ textAlign: 'right' }}>
                <AdjustmentField
                  value={item.adjustment}
                  maxRemoval={item.absoluteAmount}
                  label={`Adjust money for ${item.merchant}`}
                  onCommit={(next) => onAdjust(item, next)}
                />
              </td>
              <td className="num">
                <strong>{formatPaise(item.editedAmount)}</strong>
                {item.adjustment !== 0 && (
                  <div className="tiny muted">{formatPaise(item.adjustment, { sign: true })}</div>
                )}
              </td>
              <td>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="hover:text-destructive"
                  aria-label={`Remove ${item.merchant} from ${category.name}`}
                  onClick={() => void onRemove(item)}
                >
                  <X />
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function CustomCategories({ onNavigate }: { onNavigate: (page: Page) => void }) {
  const {
    customCategories,
    renameCustomCategory,
    deleteCustomCategory,
    setCustomCategoryAdjustment,
    removeCustomCategoryItem,
    notify,
  } = useApp();

  const [renaming, setRenaming] = useState<CustomCategory | null>(null);
  const [nameDraft, setNameDraft] = useState('');
  const [deleting, setDeleting] = useState<CustomCategory | null>(null);
  const [busy, setBusy] = useState(false);

  const openRename = (category: CustomCategory) => {
    setRenaming(category);
    setNameDraft(category.name);
  };

  const saveName = async () => {
    if (!renaming) return;
    const name = nameDraft.trim();
    if (!name) {
      notify('Enter a name for the category.', 'error');
      return;
    }
    setBusy(true);
    try {
      await renameCustomCategory(renaming.id, name);
      notify('Category renamed', 'success');
      setRenaming(null);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not rename the category', 'error');
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await deleteCustomCategory(deleting.id);
      setDeleting(null);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not delete the category', 'error');
    } finally {
      setBusy(false);
    }
  };

  const adjust = (category: CustomCategory) => async (item: CustomCategoryItem, value: number) => {
    try {
      await setCustomCategoryAdjustment(category.id, item.id, value);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not adjust the amount', 'error');
      throw error;
    }
  };

  const removeItem = (category: CustomCategory) => async (item: CustomCategoryItem) => {
    try {
      await removeCustomCategoryItem(category.id, item.id);
      notify(`${item.merchant} removed from ${category.name} — the transaction is kept.`, 'success');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not remove the transaction', 'error');
    }
  };

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <SectionHeading
          title="My categories"
          description="Your own named groups, built from transactions in any category. Rename them, delete them, or adjust what each transaction is worth inside the group."
        />
        <div className="spacer" />
        <Button variant="secondary" onClick={() => onNavigate('transactions')}>
          <FolderPlus /> Group selected
        </Button>
      </div>

      {customCategories.length === 0 ? (
        <Card>
          <EmptyState
            icon="filter"
            title="No custom categories yet"
            body="Select transactions on the Transactions page — across any categories — then choose Group to name a new category."
            action={
              <Button variant="default" onClick={() => onNavigate('transactions')}>
                Open transactions
              </Button>
            }
          />
        </Card>
      ) : (
        customCategories.map((category) => (
          <Card
            key={category.id}
            flush
            title={
              <span className="flex items-center gap-2">
                <span className="size-2 rounded-full" style={{ background: category.color }} aria-hidden />
                {category.name}
              </span>
            }
            subtitle={`${category.transactionCount} transaction${category.transactionCount === 1 ? '' : 's'} · created ${formatDate(category.createdAt.slice(0, 10))}`}
            actions={
              <>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => openRename(category)}
                  aria-label={`Rename ${category.name}`}
                >
                  <Pencil />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="hover:text-destructive"
                  onClick={() => setDeleting(category)}
                  aria-label={`Delete ${category.name}`}
                >
                  <X />
                </Button>
              </>
            }
          >
            <div className="flex flex-wrap items-center gap-2 px-5 pb-3 pt-1 text-[11.5px] text-muted-foreground">
              <Badge>{category.transactionCount} selected</Badge>
              <span>
                Absolute <strong className="text-foreground">{formatPaise(category.absoluteTotal)}</strong>
              </span>
              <span>
                Added / removed{' '}
                <strong className="text-foreground">
                  {formatPaise(category.adjustmentTotal, { sign: true })}
                </strong>
              </span>
              <span>
                After editing{' '}
                <strong className="text-foreground">{formatPaise(category.editedTotal)}</strong>
              </span>
            </div>
            <CategoryTable
              category={category}
              onAdjust={adjust(category)}
              onRemove={removeItem(category)}
            />
          </Card>
        ))
      )}

      <Modal
        open={Boolean(renaming)}
        title="Rename category"
        subtitle={renaming?.name}
        onClose={() => setRenaming(null)}
        actions={
          <>
            <button className="btn ghost" onClick={() => setRenaming(null)}>Cancel</button>
            <button className="btn primary" onClick={() => void saveName()} disabled={busy || !nameDraft.trim()}>
              {busy ? 'Saving…' : 'Save name'}
            </button>
          </>
        }
      >
        <div className="field">
          <label htmlFor="rename-custom-category">Name</label>
          <input
            id="rename-custom-category"
            className="input"
            value={nameDraft}
            maxLength={60}
            autoFocus
            onChange={(event) => setNameDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void saveName();
            }}
          />
        </div>
      </Modal>

      <Modal
        open={Boolean(deleting)}
        title="Delete this category?"
        subtitle={deleting?.name}
        onClose={() => setDeleting(null)}
        actions={
          <>
            <button className="btn ghost" onClick={() => setDeleting(null)}>Cancel</button>
            <button className="btn danger" onClick={() => void confirmDelete()} disabled={busy}>
              {busy ? 'Deleting…' : 'Delete category'}
            </button>
          </>
        }
      >
        <p style={{ fontSize: 13 }}>
          “{deleting?.name}” and its {deleting?.transactionCount ?? 0} grouping
          {(deleting?.transactionCount ?? 0) === 1 ? '' : 's'} will be removed. The transactions
          themselves, their categories and your statements are kept.
        </p>
      </Modal>
    </div>
  );
}
