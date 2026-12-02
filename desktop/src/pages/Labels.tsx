import { useState } from 'react';
import type { Page } from '../App';
import { Badge, Card, EmptyState, Modal, SectionHeading } from '../components/ui';
import { SelectionBar, SelectionCheckbox } from '../components/Selection';
import { useSelection } from '../lib/useSelection';
import { api } from '../lib/api';
import { Icon } from '../components/icons';
import { useApp } from '../state/AppStore';
import type { Label } from '../lib/types';

const COLORS = ['#3F3F46', '#EF4444', '#F59E0B', '#22C55E', '#0EA5E9', '#A1A1AA', '#EC4899', '#64748B'];

export function Labels({ onNavigate }: { onNavigate: (page: Page) => void }) {
  const {
    labels,
    createLabel,
    updateLabel,
    deleteLabel,
    notify,
    setLibraryFilter,
    setSelectedStatementIds,
    statements,
    refresh,
  } = useApp();
  const [draft, setDraft] = useState<{ id?: string; name: string; color: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<Label | null>(null);
  const selection = useSelection();
  const [colourOpen, setColourOpen] = useState(false);
  const [bulkColour, setBulkColour] = useState(COLORS[0]);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);

  const labelIds = labels.map((label) => label.id);
  const selectedStatementCount = statements.filter((statement) =>
    statement.labelIds.some((id) => selection.has(id)),
  ).length;

  const analyseSelected = () => {
    const ids = statements
      .filter((statement) => statement.labelIds.some((id) => selection.has(id)))
      .map((statement) => statement.id);
    if (ids.length === 0) {
      notify('No statements carry the selected labels yet.', 'info');
      return;
    }
    setSelectedStatementIds(ids);
    onNavigate('analytics');
  };

  const runBulkColour = async () => {
    setBulkBusy(true);
    try {
      for (const id of selection.ids) await api.updateLabel(id, { color: bulkColour });
      await refresh();
      notify(`${selection.count} label${selection.count === 1 ? '' : 's'} recoloured`, 'success');
      setColourOpen(false);
      selection.clear();
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not recolour the labels', 'error');
    } finally {
      setBulkBusy(false);
    }
  };

  const runBulkDelete = async () => {
    setBulkBusy(true);
    try {
      for (const id of selection.ids) await api.deleteLabel(id);
      await refresh();
      notify(`${selection.count} label${selection.count === 1 ? '' : 's'} deleted — statements kept`, 'success');
      setBulkDeleteOpen(false);
      selection.clear();
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not delete the labels', 'error');
    } finally {
      setBulkBusy(false);
    }
  };

  const save = async () => {
    if (!draft || !draft.name.trim()) return;
    setSaving(true);
    try {
      if (draft.id) await updateLabel(draft.id, { name: draft.name.trim(), color: draft.color });
      else await createLabel({ name: draft.name.trim(), color: draft.color });
      notify(draft.id ? 'Label updated' : 'Label created', 'success');
      setDraft(null);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not save the label', 'error');
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!deleting) return;
    try {
      await deleteLabel(deleting.id);
      setDeleting(null);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not delete the label', 'error');
    }
  };

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="row">
        <SectionHeading
          title="Labels & tags"
          description="Many labels per statement, independent of groups. Colour-coded and searchable."
        />
        <div className="spacer" />
        <button className="btn primary" onClick={() => setDraft({ name: '', color: '#3F3F46' })}>
          <Icon name="plus" size={15} /> New label
        </button>
      </div>

      <Card flush>
        {labels.length === 0 ? (
          <EmptyState
            icon="filter"
            title="No labels yet"
            body="Try Important, Monthly, College, Family, Travel, Emergency or Reimbursement."
            action={<button className="btn primary" onClick={() => setDraft({ name: '', color: '#3F3F46' })}>Create a label</button>}
          />
        ) : (
          <div className="label-grid">
            {labels.map((label) => (
              <div
                key={label.id}
                className={`label-card ${selection.has(label.id) ? 'selected' : ''}`}
              >
                <div className="row">
                  <SelectionCheckbox
                    checked={selection.has(label.id)}
                    label={`Select ${label.name}`}
                    onChange={(event) => selection.toggle(label.id, labelIds, event)}
                  />
                  <span className="label-swatch" style={{ background: label.color }} />
                  <strong>{label.name}</strong>
                  <div className="spacer" />
                  <Badge>{label.count ?? 0}</Badge>
                </div>
                <div className="row tiny muted">
                  {label.count ?? 0} statement{label.count === 1 ? '' : 's'}
                </div>
                <div className="row">
                  <button
                    className="btn ghost small"
                    onClick={() => {
                      const ids = statements.filter((s) => s.labelIds.includes(label.id)).map((s) => s.id);
                      if (ids.length === 0) {
                        notify('No statements carry this label yet.', 'info');
                        return;
                      }
                      setSelectedStatementIds(ids);
                      onNavigate('analytics');
                    }}
                  >
                    Analyse
                  </button>
                  <button
                    className="btn ghost small"
                    onClick={() => { setLibraryFilter({ labelId: label.id }); onNavigate('library'); }}
                  >
                    View
                  </button>
                  <div className="spacer" />
                  <button
                    className="btn ghost icon small"
                    onClick={() => setDraft({ id: label.id, name: label.name, color: label.color })}
                    aria-label="Edit label"
                  >
                    <Icon name="edit" size={14} />
                  </button>
                  <button className="btn ghost icon small" onClick={() => setDeleting(label)} aria-label="Delete label">
                    <Icon name="trash" size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {selection.count > 0 && (
        <SelectionBar
          count={selection.count}
          total={labels.length}
          unit="label"
          onSelectAll={() => selection.selectAll(labelIds)}
          onClear={selection.clear}
        >
          <span className="tiny muted">
            {selectedStatementCount} statement{selectedStatementCount === 1 ? '' : 's'} tagged
          </span>
          <button className="btn small" onClick={analyseSelected}>
            <Icon name="sparkles" size={14} /> Analyse
          </button>
          <button className="btn small" onClick={() => setColourOpen(true)}>
            <Icon name="filter" size={14} /> Colour
          </button>
          <button className="btn danger small" onClick={() => setBulkDeleteOpen(true)}>
            <Icon name="trash" size={14} /> Delete
          </button>
        </SelectionBar>
      )}

      <Modal
        open={colourOpen}
        title={`Recolour ${selection.count} label${selection.count === 1 ? '' : 's'}`}
        onClose={() => setColourOpen(false)}
        actions={
          <>
            <button className="btn ghost" onClick={() => setColourOpen(false)}>Cancel</button>
            <button className="btn primary" onClick={() => void runBulkColour()} disabled={bulkBusy}>
              {bulkBusy ? 'Applying…' : 'Apply colour'}
            </button>
          </>
        }
      >
        <div className="field">
          <label>Colour</label>
          <div className="swatches">
            {COLORS.map((color) => (
              <button
                key={color}
                className={`swatch ${bulkColour === color ? 'active' : ''}`}
                style={{ background: color }}
                onClick={() => setBulkColour(color)}
                aria-label={`Colour ${color}`}
              />
            ))}
          </div>
        </div>
      </Modal>

      <Modal
        open={bulkDeleteOpen}
        title={`Delete ${selection.count} label${selection.count === 1 ? '' : 's'}?`}
        subtitle="Statements are kept"
        onClose={() => setBulkDeleteOpen(false)}
        actions={
          <>
            <button className="btn ghost" onClick={() => setBulkDeleteOpen(false)}>Cancel</button>
            <button className="btn danger" onClick={() => void runBulkDelete()} disabled={bulkBusy}>
              {bulkBusy ? 'Deleting…' : `Delete ${selection.count}`}
            </button>
          </>
        }
      >
        <p style={{ fontSize: 13 }}>
          The selected labels are removed from every statement that carries them.{' '}
          {selectedStatementCount} statement{selectedStatementCount === 1 ? '' : 's'} will keep their
          transactions, groups and files.
        </p>
      </Modal>

      <Modal
        open={Boolean(draft)}
        title={draft?.id ? 'Edit label' : 'New label'}
        onClose={() => setDraft(null)}
        actions={
          <>
            <button className="btn ghost" onClick={() => setDraft(null)}>Cancel</button>
            <button className="btn primary" onClick={() => void save()} disabled={saving || !draft?.name.trim()}>
              {saving ? 'Saving…' : draft?.id ? 'Save' : 'Create label'}
            </button>
          </>
        }
      >
        {draft && (
          <div className="stack">
            <div className="field">
              <label htmlFor="label-name">Name</label>
              <input
                id="label-name"
                className="input"
                value={draft.name}
                maxLength={40}
                placeholder="e.g. Reimbursement"
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </div>
            <div className="field">
              <label>Colour</label>
              <div className="swatches">
                {COLORS.map((color) => (
                  <button
                    key={color}
                    className={`swatch ${draft.color === color ? 'active' : ''}`}
                    style={{ background: color }}
                    onClick={() => setDraft({ ...draft, color })}
                    aria-label={`Colour ${color}`}
                  />
                ))}
              </div>
            </div>
            <div className="label-preview" style={{ borderColor: draft.color, color: draft.color }}>
              {draft.name || 'Preview'}
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(deleting)}
        title="Delete label?"
        subtitle={deleting?.name}
        onClose={() => setDeleting(null)}
        actions={
          <>
            <button className="btn ghost" onClick={() => setDeleting(null)}>Cancel</button>
            <button className="btn danger" onClick={() => void remove()}>Delete label</button>
          </>
        }
      >
        <p style={{ fontSize: 13 }}>
          The label is removed from every statement. Statements themselves are untouched.
        </p>
      </Modal>
    </div>
  );
}
