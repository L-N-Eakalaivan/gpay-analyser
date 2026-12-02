import { useMemo, useState } from 'react';
import { suggestBudgets } from '@gpay-analyser/engine';
import { useApp } from '../state/AppStore';
import { Badge, Card, EmptyState, Modal, Progress } from '../components/ui';
import { Icon } from '../components/icons';
import { formatCompact, formatMonth, formatPaise, monthOptions, paiseToRupeesInput, rupeesToPaise } from '../lib/format';
import { categoryColor, categoryName, ruleset } from '../lib/ruleset';
import { asEngineTransactions, latestMonth, useBudgetStatus } from '../lib/useFinance';

export function Budgets() {
  const { transactions, budgets, upsertBudget, removeBudget, notify } = useApp();
  const [month, setMonth] = useState(() => latestMonth(transactions));
  const [editing, setEditing] = useState<{ category: string; limit: number } | null>(null);
  const [creating, setCreating] = useState(false);
  const [category, setCategory] = useState('food_dining');
  const [amount, setAmount] = useState('');
  const [saving, setSaving] = useState(false);

  const { status, totalLimit, totalSpent, overallPercent } = useBudgetStatus(transactions, budgets, month);

  const usedCategories = new Set(budgets.map((b) => b.category));
  const available = ruleset.categories.filter((c) => !usedCategories.has(c.id));

  const suggestions = useMemo(
    () => suggestBudgets(asEngineTransactions(transactions), ruleset).filter((s) => !usedCategories.has(s.category)),
    [transactions, usedCategories],
  );

  const openCreate = (preset?: { category: string; limit: number }) => {
    setEditing(preset ?? null);
    setCategory(preset?.category ?? available[0]?.id ?? 'food_dining');
    setAmount(preset ? paiseToRupeesInput(preset.limit) : '');
    setCreating(true);
  };

  const save = async () => {
    const paise = rupeesToPaise(amount);
    if (paise <= 0) {
      notify('Enter a budget above ₹0', 'error');
      return;
    }
    setSaving(true);
    try {
      await upsertBudget(editCategoryValue(), paise);
      setCreating(false);
      setEditing(null);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not save budget', 'error');
    } finally {
      setSaving(false);
    }
  };

  const editCategoryValue = () => editing?.category ?? category;

  return (
    <>
      <div className="row">
        <select className="select" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Budget month">
          {[...new Set([month, ...monthOptions(24)])].map((option) => (
            <option key={option} value={option}>{formatMonth(option)}</option>
          ))}
        </select>
        <span className="tiny muted">{budgets.length} monthly budget(s)</span>
        <div className="spacer" />
        <button className="btn primary" onClick={() => openCreate()} disabled={available.length === 0}>
          <Icon name="plus" size={15} /> New budget
        </button>
      </div>

      <div className="stat-grid">
        <div className="stat">
          <div className="label"><Icon name="budget" size={13} /> Budgeted</div>
          <div className="value">{formatPaise(totalLimit)}</div>
          <div className="delta"><span>across {budgets.length} categories</span></div>
        </div>
        <div className="stat">
          <div className="label"><Icon name="arrowUp" size={13} /> Spent</div>
          <div className="value">{formatPaise(totalSpent)}</div>
          <div className="delta"><span>{overallPercent.toFixed(1)}% of total budget</span></div>
        </div>
        <div className="stat">
          <div className="label"><Icon name="wallet" size={13} /> Remaining</div>
          <div className={`value ${totalLimit - totalSpent < 0 ? 'negative' : 'positive'}`}>
            {formatPaise(totalLimit - totalSpent)}
          </div>
          <div className="delta"><span>{formatMonth(month)}</span></div>
        </div>
        <div className="stat">
          <div className="label"><Icon name="alert" size={13} /> Alerts</div>
          <div className="value">{status.filter((s) => s.status !== 'healthy').length}</div>
          <div className="delta"><span>categories need attention</span></div>
        </div>
      </div>

      {status.length === 0 ? (
        <Card>
          <EmptyState
            icon="budget"
            title="No budgets for this month"
            body="Set monthly limits per category. Projects are calculated from your actual spending pace."
            action={<button className="btn primary" onClick={() => openCreate()}>Create your first budget</button>}
          />
        </Card>
      ) : (
        <div className="grid-3">
          {status.map((item) => {
            const tone = item.status === 'over' ? 'over' : item.status === 'watch' ? 'watch' : 'normal';
            return (
              <Card key={item.budgetId} className="tight">
                <div className="row" style={{ marginBottom: 12 }}>
                  <span className="dot" style={{ background: item.color, width: 9, height: 9, borderRadius: 99 }} />
                  <strong>{item.name}</strong>
                  <div className="spacer" />
                  <Badge tone={item.status === 'over' ? 'danger' : item.status === 'watch' ? 'warning' : 'success'}>
                    {item.status === 'over' ? 'Over budget' : item.status === 'watch' ? 'Watch' : 'On track'}
                  </Badge>
                </div>

                <div className="row" style={{ alignItems: 'baseline' }}>
                  <span style={{ fontSize: 21, fontWeight: 620, fontVariantNumeric: 'tabular-nums' }}>
                    {formatPaise(item.spent)}
                  </span>
                  <span className="tiny muted">of {formatPaise(item.limit)}</span>
                </div>

                <div style={{ margin: '10px 0 8px' }}>
                  <Progress value={item.percentUsed} tone={tone} />
                </div>

                <div className="row tiny muted">
                  <span>{item.percentUsed.toFixed(0)}% used</span>
                  <span className="spacer" />
                  <span>
                    {item.remaining >= 0
                      ? `${formatPaise(item.remaining)} left`
                      : `${formatPaise(Math.abs(item.remaining))} over`}
                  </span>
                </div>

                <div className="divider" style={{ margin: '12px 0' }} />

                <div className="row tiny">
                  <span className="muted">Projected month-end</span>
                  <span className="spacer" />
                  <span style={{ color: item.projected > item.limit ? 'hsl(var(--destructive))' : 'hsl(var(--foreground))' }}>
                    {formatPaise(item.projected)}
                  </span>
                </div>

                <div className="row" style={{ marginTop: 12 }}>
                  <button
                    className="btn ghost small"
                    onClick={() => {
                      setCategory(item.category);
                      setAmount(paiseToRupeesInput(item.limit));
                      setEditing({ category: item.category, limit: item.limit });
                      setCreating(true);
                    }}
                  >
                    <Icon name="edit" size={13} /> Edit
                  </button>
                  <div className="spacer" />
                  <button
                    className="btn ghost icon small"
                    aria-label={`Delete ${item.name} budget`}
                    onClick={() => {
                      if (window.confirm(`Delete the ${item.name} budget?`)) void removeBudget(item.budgetId);
                    }}
                  >
                    <Icon name="trash" size={13} />
                  </button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {suggestions.length > 0 && (
        <Card title="Suggested budgets" subtitle="Based on your average spend over the last three months">
          <div className="stack">
            {suggestions.slice(0, 6).map((suggestion) => (
              <div className="row" key={suggestion.category} style={{ padding: '7px 0', borderBottom: '1px solid hsl(var(--border))' }}>
                <span className="dot" style={{ background: categoryColor(suggestion.category), width: 8, height: 8, borderRadius: 99 }} />
                <span>{suggestion.name}</span>
                <span className="tiny muted">avg {formatCompact(suggestion.average)}</span>
                <div className="spacer" />
                <span className="tiny">suggest {formatCompact(suggestion.suggested)}</span>
                <button
                  className="btn small"
                  onClick={() => openCreate({ category: suggestion.category, limit: suggestion.suggested })}
                >
                  Use
                </button>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Modal
        open={creating}
        title={editing ? 'Edit budget' : 'New budget'}
        subtitle={`Monthly limit · ${formatMonth(month)}`}
        onClose={() => { setCreating(false); setEditing(null); }}
        actions={
          <>
            <button className="btn ghost" onClick={() => { setCreating(false); setEditing(null); }}>Cancel</button>
            <button className="btn primary" onClick={() => void save()} disabled={saving}>
              {saving ? 'Saving…' : 'Save budget'}
            </button>
          </>
        }
      >
        <div className="field">
          <label htmlFor="budget-category">Category</label>
          <select
            id="budget-category"
            className="select"
            value={editCategoryValue()}
            disabled={Boolean(editing)}
            onChange={(e) => setCategory(e.target.value)}
          >
            {(editing ? ruleset.categories.filter((c) => c.id === editing.category) : available).map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="budget-amount">Monthly limit (₹)</label>
          <input
            id="budget-amount"
            className="input"
            inputMode="numeric"
            placeholder="5000"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </div>
        <p className="tiny muted">
          Limits apply to every month. Spending is counted from transactions categorised as{' '}
          {categoryName(editCategoryValue())}.
        </p>
      </Modal>
    </>
  );
}
