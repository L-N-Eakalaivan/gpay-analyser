import { useMemo, useState } from 'react';
import type { Page } from '../App';
import { Badge, Card, EmptyState, Modal, SectionHeading } from '../components/ui';
import { SelectionBar, SelectionCheckbox } from '../components/Selection';
import { useSelection } from '../lib/useSelection';
import { api } from '../lib/api';
import { Icon } from '../components/icons';
import { formatPaise } from '../lib/format';
import { useApp } from '../state/AppStore';
import type { Group } from '../lib/types';

const COLORS = ['#3F3F46', '#22C55E', '#F59E0B', '#EF4444', '#0EA5E9', '#A1A1AA', '#14B8A6', '#64748B'];
const ICONS = ['folder', 'statement', 'wallet', 'budget', 'store', 'calendar', 'shield', 'sparkles'];

interface Draft {
  id?: string;
  name: string;
  parentId: string | null;
  color: string;
  icon: string;
  description: string;
}

const EMPTY_DRAFT: Draft = {
  name: '',
  parentId: null,
  color: '#3F3F46',
  icon: 'folder',
  description: '',
};

export function Groups({ onNavigate }: { onNavigate: (page: Page) => void }) {
  const {
    groups,
    statements,
    createGroup,
    updateGroup,
    deleteGroup,
    notify,
    setSelectedStatementIds,
    setLibraryFilter,
    refresh,
  } = useApp();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<Group | null>(null);
  const selection = useSelection();
  const [bulkParentOpen, setBulkParentOpen] = useState(false);
  const [bulkParent, setBulkParent] = useState('');
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);

  const totals = useMemo(() => {
    const map = new Map<string, { count: number; expense: number }>();
    for (const statement of statements) {
      if (!statement.groupId) continue;
      const bucket = map.get(statement.groupId) ?? { count: 0, expense: 0 };
      bucket.count += 1;
      bucket.expense += statement.expense;
      map.set(statement.groupId, bucket);
    }
    return map;
  }, [statements]);

  const descendants = (id: string): Set<string> => {
    const ids = new Set([id]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const group of groups) {
        if (group.parentId && ids.has(group.parentId) && !ids.has(group.id)) {
          ids.add(group.id);
          changed = true;
        }
      }
    }
    return ids;
  };

  const analyseGroup = (group: Group) => {
    const ids = descendants(group.id);
    const selected = statements.filter((s) => s.groupId && ids.has(s.groupId)).map((s) => s.id);
    if (selected.length === 0) {
      notify('This group has no statements yet.', 'info');
      return;
    }
    setSelectedStatementIds(selected);
    onNavigate('analytics');
  };

  const save = async () => {
    if (!draft || !draft.name.trim()) return;
    setSaving(true);
    try {
      if (draft.id) {
        await updateGroup(draft.id, {
          name: draft.name.trim(),
          parentId: draft.parentId,
          color: draft.color,
          icon: draft.icon,
          description: draft.description.trim() || null,
        });
        notify('Group updated', 'success');
      } else {
        await createGroup({
          name: draft.name.trim(),
          parentId: draft.parentId,
          color: draft.color,
          icon: draft.icon,
          description: draft.description.trim() || null,
        });
        notify('Group created', 'success');
      }
      setDraft(null);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not save the group', 'error');
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    try {
      await deleteGroup(deleting.id);
      setDeleting(null);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not delete the group', 'error');
    }
  };

  const rows = groupTree(groups);
  const rowIds = rows.map((row) => row.group.id);

  const selectedStatementCount = useMemo(() => {
    const wanted = new Set<string>();
    for (const id of selection.ids) {
      for (const gid of descendants(id)) wanted.add(gid);
    }
    return statements.filter((s) => s.groupId && wanted.has(s.groupId)).length;
  }, [groups, selection.ids, statements]);

  const analyseSelected = () => {
    if (selection.count === 0) return;
    const wanted = new Set<string>();
    for (const id of selection.ids) {
      for (const gid of descendants(id)) wanted.add(gid);
    }
    const ids = statements.filter((s) => s.groupId && wanted.has(s.groupId)).map((s) => s.id);
    if (ids.length === 0) {
      notify('The selected groups contain no statements yet.', 'info');
      return;
    }
    setSelectedStatementIds(ids);
    onNavigate('analytics');
  };

  const runBulkParent = async () => {
    setBulkBusy(true);
    try {
      for (const id of selection.ids) {
        await api.updateGroup(id, { parentId: bulkParent || null });
      }
      await refresh();
      notify(`${selection.count} group${selection.count === 1 ? '' : 's'} moved`, 'success');
      setBulkParentOpen(false);
      selection.clear();
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not move the groups', 'error');
    } finally {
      setBulkBusy(false);
    }
  };

  const runBulkDelete = async () => {
    setBulkBusy(true);
    try {
      for (const id of selection.ids) {
        await api.deleteGroup(id);
      }
      await refresh();
      notify(
        `${selection.count} group${selection.count === 1 ? '' : 's'} removed — statements kept`,
        'success',
      );
      setBulkDeleteOpen(false);
      selection.clear();
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not delete the groups', 'error');
    } finally {
      setBulkBusy(false);
    }
  };

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="row">
        <SectionHeading
          title="Custom groups"
          description="Unlimited nesting. A statement has one primary group; deleting a group never deletes statements."
        />
        <div className="spacer" />
        <button className="btn primary" onClick={() => setDraft({ ...EMPTY_DRAFT })}>
          <Icon name="plus" size={15} /> New group
        </button>
      </div>

      <Card flush>
        {rows.length === 0 ? (
          <EmptyState
            icon="budget"
            title="No groups yet"
            body="Create groups like College → Semester 1, or Personal → Subscriptions. You can nest them freely."
            action={
              <button className="btn primary" onClick={() => setDraft({ ...EMPTY_DRAFT })}>
                <Icon name="plus" size={15} /> Create your first group
              </button>
            }
          />
        ) : (
          <div className="stack" style={{ gap: 0 }}>
            {rows.map(({ group, depth }) => {
              const subtree = descendants(group.id);
              const count = statements.filter((s) => s.groupId && subtree.has(s.groupId)).length;
              const spend = statements
                .filter((s) => s.groupId && subtree.has(s.groupId))
                .reduce((sum, s) => sum + s.expense, 0);
              return (
                <div
                  key={group.id}
                  className={`group-row ${selection.has(group.id) ? 'selected' : ''}`}
                  style={{ paddingLeft: 16 + depth * 22 }}
                >
                  <SelectionCheckbox
                    checked={selection.has(group.id)}
                    label={`Select ${group.name}`}
                    onChange={(event) => selection.toggle(group.id, rowIds, event)}
                  />
                  <span className="group-icon" style={{ background: `${group.color}22`, color: group.color }}>
                    <Icon name={group.icon} size={15} />
                  </span>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="row" style={{ gap: 8 }}>
                      <strong>{group.name}</strong>
                      <Badge>{count} statement{count === 1 ? '' : 's'}</Badge>
                      {totals.get(group.id)?.expense ? (
                        <span className="tiny muted">{formatPaise(totals.get(group.id)!.expense)} direct spend</span>
                      ) : null}
                    </div>
                    {group.description && <div className="tiny muted truncate">{group.description}</div>}
                    {depth > 0 && <div className="tiny muted">Subgroup</div>}
                  </div>
                  <span className="tiny muted">{formatPaise(spend)} total spend</span>
                  <button className="btn ghost small" onClick={() => { setLibraryFilter({ groupId: group.id }); onNavigate('library'); }}>
                    Open
                  </button>
                  <button className="btn ghost small" onClick={() => analyseGroup(group)}>
                    Analyse
                  </button>
                  <button
                    className="btn ghost small"
                    onClick={() => setDraft({
                      id: group.id,
                      name: group.name,
                      parentId: group.parentId,
                      color: group.color,
                      icon: group.icon,
                      description: group.description ?? '',
                    })}
                  >
                    <Icon name="edit" size={13} /> Edit
                  </button>
                  <button className="btn ghost small" onClick={() => setDraft({ ...EMPTY_DRAFT, parentId: group.id, color: group.color })}>
                    <Icon name="plus" size={13} /> Subgroup
                  </button>
                  <button className="btn ghost icon small" onClick={() => setDeleting(group)} aria-label="Delete group">
                    <Icon name="trash" size={14} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {selection.count > 0 && (
        <SelectionBar
          count={selection.count}
          total={rows.length}
          unit="group"
          onSelectAll={() => selection.selectAll(rowIds)}
          onClear={selection.clear}
        >
          <span className="tiny muted">
            {selectedStatementCount} statement{selectedStatementCount === 1 ? '' : 's'} inside
          </span>
          <button className="btn small" onClick={analyseSelected}>
            <Icon name="sparkles" size={14} /> Analyse
          </button>
          <button
            className="btn small"
            onClick={() => {
              setBulkParent('');
              setBulkParentOpen(true);
            }}
          >
            <Icon name="folder" size={14} /> Move under…
          </button>
          <button className="btn danger small" onClick={() => setBulkDeleteOpen(true)}>
            <Icon name="trash" size={14} /> Delete
          </button>
        </SelectionBar>
      )}

      <Modal
        open={bulkParentOpen}
        title={`Move ${selection.count} group${selection.count === 1 ? '' : 's'}`}
        subtitle="Choose the parent that should contain every selected group."
        onClose={() => setBulkParentOpen(false)}
        actions={
          <>
            <button className="btn ghost" onClick={() => setBulkParentOpen(false)}>Cancel</button>
            <button className="btn primary" onClick={() => void runBulkParent()} disabled={bulkBusy}>
              {bulkBusy ? 'Moving…' : 'Move'}
            </button>
          </>
        }
      >
        <div className="field">
          <label htmlFor="bulk-group-parent">Parent group</label>
          <select
            id="bulk-group-parent"
            className="select"
            value={bulkParent}
            onChange={(e) => setBulkParent(e.target.value)}
          >
            <option value="">No parent (top level)</option>
            {groupOptions(groups)
              .filter((option) => !selection.has(option.id))
              .map((option) => (
                <option key={option.id} value={option.id}>{option.label}</option>
              ))}
          </select>
        </div>
        <p className="tiny muted">
          Statements keep their group membership. Removing a parent later never deletes anything.
        </p>
      </Modal>

      <Modal
        open={bulkDeleteOpen}
        title={`Delete ${selection.count} group${selection.count === 1 ? '' : 's'}?`}
        subtitle="Statements and subgroups are kept"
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
          {selectedStatementCount} statement{selectedStatementCount === 1 ? '' : 's'} in these groups
          will become ungrouped. Subgroups move up one level. No statement or transaction is deleted.
        </p>
      </Modal>

      <Modal
        open={Boolean(draft)}
        title={draft?.id ? 'Edit group' : 'New group'}
        subtitle="Groups and labels work independently"
        onClose={() => setDraft(null)}
        actions={
          <>
            <button className="btn ghost" onClick={() => setDraft(null)}>Cancel</button>
            <button className="btn primary" onClick={() => void save()} disabled={saving || !draft?.name.trim()}>
              {saving ? 'Saving…' : draft?.id ? 'Save changes' : 'Create group'}
            </button>
          </>
        }
      >
        {draft && (
          <div className="stack">
            <div className="field">
              <label htmlFor="group-name">Name</label>
              <input
                id="group-name"
                className="input"
                value={draft.name}
                maxLength={60}
                placeholder="e.g. College"
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor="group-parent">Parent group</label>
              <select
                id="group-parent"
                className="select"
                value={draft.parentId ?? ''}
                onChange={(e) => setDraft({ ...draft, parentId: e.target.value || null })}
              >
                <option value="">No parent (top level)</option>
                {groupOptions(groups, draft.id).map((option) => (
                  <option key={option.id} value={option.id}>{option.label}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="group-desc">Description</label>
              <textarea
                id="group-desc"
                className="input"
                rows={2}
                value={draft.description}
                maxLength={400}
                placeholder="What belongs in this group?"
                onChange={(e) => setDraft({ ...draft, description: e.target.value })}
              />
            </div>
            <div className="grid-2">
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
              <div className="field">
                <label>Icon</label>
                <div className="swatches">
                  {ICONS.map((icon) => (
                    <button
                      key={icon}
                      className={`swatch icon ${draft.icon === icon ? 'active' : ''}`}
                      onClick={() => setDraft({ ...draft, icon })}
                      aria-label={`Icon ${icon}`}
                    >
                      <Icon name={icon} size={14} />
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(deleting)}
        title="Delete group?"
        subtitle={deleting?.name}
        onClose={() => setDeleting(null)}
        actions={
          <>
            <button className="btn ghost" onClick={() => setDeleting(null)}>Cancel</button>
            <button className="btn danger" onClick={() => void confirmDelete()}>Delete group</button>
          </>
        }
      >
        <p style={{ fontSize: 13 }}>
          The group is removed but every statement and subgroup is kept. Subgroups move up a level
          and statements in this group become ungrouped.
        </p>
      </Modal>
    </div>
  );
}

function groupOptions(groups: Group[], excludeId?: string, depth = 0, parentId: string | null = null): Array<{ id: string; label: string }> {
  if (depth > 12) return [];
  return groups
    .filter((g) => (g.parentId ?? null) === parentId && g.id !== excludeId)
    .flatMap((group) => [
      { id: group.id, label: `${'— '.repeat(depth)}${group.name}` },
      ...groupOptions(groups, excludeId, depth + 1, group.id),
    ]);
}

function groupTree(groups: Group[], parentId: string | null = null, depth = 0): Array<{ group: Group; depth: number }> {
  if (depth > 12) return [];
  return groups
    .filter((g) => (g.parentId ?? null) === parentId)
    .flatMap((group) => [
      { group, depth },
      ...groupTree(groups, group.id, depth + 1),
    ]);
}
