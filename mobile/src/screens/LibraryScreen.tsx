import { useMemo, useRef, useState } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { analyzeSelection, formatDate, formatPaise } from '@gpay-analyser/engine';
import { useApp } from '../state/AppStore';
import { Button, Card, Chip, EmptyState, SectionTitle } from '../components/ui';
import { radius, spacing, swatches } from '../theme';
import { ruleset } from '../lib/ruleset';
import type { PreparedImport } from '../lib/importers';
import type { GroupRecord, LabelRecord, StatementRecord } from '../lib/db';

// Group colours stay inside the theme's neutral ramp, matching the desktop picker.
const COLORS = swatches;

export function LibraryScreen({ onAnalyse }: { onAnalyse: () => void }) {
  const {
    palette,
    statements,
    groups,
    labels,
    transactions,
    selectedStatementIds,
    toggleStatement,
    setSelectedStatementIds,
    clearSelection,
    updateStatement,
    removeStatements,
    createGroup,
    editGroup,
    removeGroup,
    createLabel,
    editLabel,
    removeLabel,
    pickAndPrepare,
    commitImport,
    notify,
  } = useApp();

  const [search, setSearch] = useState('');
  const [groupId, setGroupId] = useState<string | null>(null);
  const [labelId, setLabelId] = useState<string | null>(null);
  const [prepared, setPrepared] = useState<PreparedImport | null>(null);
  const [busy, setBusy] = useState(false);
  const longPressed = useRef(false);
  const [editing, setEditing] = useState<StatementRecord | null>(null);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editGroupId, setEditGroupId] = useState<string | null>(null);
  const [editLabels, setEditLabels] = useState<string[]>([]);
  const [organise, setOrganise] = useState<'groups' | 'labels' | null>(null);
  const [newGroup, setNewGroup] = useState('');
  const [newGroupParent, setNewGroupParent] = useState<string | null>(null);
  const [newLabel, setNewLabel] = useState('');
  const [newLabelColor, setNewLabelColor] = useState(COLORS[0]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return statements.filter((statement) => {
      if (groupId && statement.groupId !== groupId) return false;
      if (labelId && !statement.labelIds.includes(labelId)) return false;
      if (!needle) return true;
      const labelNames = statement.labelIds
        .map((id) => labels.find((label) => label.id === id)?.name ?? '')
        .join(' ');
      return [statement.name, statement.filename, statement.description ?? '', labelNames]
        .join(' ')
        .toLowerCase()
        .includes(needle);
    });
  }, [statements, groups, labels, search, groupId, labelId]);

  const selected = useMemo(
    () => filtered.filter((statement) => selectedStatementIds.includes(statement.id)),
    [filtered, selectedStatementIds],
  );

  const selectedTransactions = useMemo(() => {
    const ids = new Set(selectedStatementIds);
    return transactions.filter((txn) => txn.statementId && ids.has(txn.statementId));
  }, [transactions, selectedStatementIds]);

  const combined = useMemo(() => {
    if (selectedTransactions.length === 0) return null;
    return analyzeSelection(selectedTransactions, ruleset, {
      statementIds: selectedStatementIds,
      statements: statements
        .filter((statement) => selectedStatementIds.includes(statement.id))
        .map((statement) => ({
          id: statement.id,
          name: statement.name,
          filename: statement.filename,
          format: statement.format,
          importedAt: statement.createdAt,
          periodFrom: statement.periodFrom,
          periodTo: statement.periodTo,
          groupId: statement.groupId,
          labelIds: statement.labelIds,
        })),
    });
  }, [selectedStatementIds, selectedTransactions, statements]);

  const pick = async () => {
    setBusy(true);
    try {
      const result = await pickAndPrepare();
      setPrepared(result);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not read that file', 'error');
    } finally {
      setBusy(false);
    }
  };

  const saveImport = async () => {
    if (!prepared) return;
    setBusy(true);
    try {
      await commitImport(prepared, { groupId, labelIds: labelId ? [labelId] : [] });
      setPrepared(null);
    } finally {
      setBusy(false);
    }
  };

  const openEditor = (statement: StatementRecord) => {
    setEditing(statement);
    setEditName(statement.name);
    setEditDescription(statement.description ?? '');
    setEditGroupId(statement.groupId);
    setEditLabels(statement.labelIds);
  };

  const saveEditor = () => {
    if (!editing) return;
    updateStatement(
      editing.id,
      {
        name: editName.trim() || editing.name,
        description: editDescription.trim() || null,
        groupId: editGroupId,
      },
      editLabels,
    );
    setEditing(null);
  };

  const deleteSelected = () => {
    Alert.alert(
      'Delete selected statements?',
      `${selectedStatementIds.length} statement(s) and ${selected.reduce((sum, s) => sum + s.transactionCount, 0)} transactions will be removed from this device.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => removeStatements(selectedStatementIds) },
      ],
    );
  };

  const moveSelected = (target: string | null) => {
    for (const id of selectedStatementIds) updateStatement(id, { groupId: target });
    notify(`Moved ${selectedStatementIds.length} statement(s)`, 'success');
  };

  const addLabelToSelected = (target: string) => {
    for (const statement of selected) {
      updateStatement(statement.id, {}, [...new Set([...statement.labelIds, target])]);
    }
    notify('Label added', 'success');
  };

  const exportSelection = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      statements: selected.map((statement) => ({
        id: statement.id,
        name: statement.name,
        filename: statement.filename,
        period: [statement.periodFrom, statement.periodTo],
        transactions: selectedTransactions.filter((txn) => txn.statementId === statement.id),
      })),
      summary: combined?.summary ?? null,
    };
    notify(
      `Selection backup prepared (${payload.statements.length} statements, ${selectedTransactions.length} transactions). Use Settings → Export backup for the full file.`,
      'info',
    );
  };

  return (
    <ScrollView contentContainerStyle={{ padding: spacing.lg, gap: spacing.md, paddingBottom: 140 }}>
      <Card>
        <SectionTitle
          title="Statement library"
          subtitle={`${statements.length} file(s) · ${transactions.length} transactions on this device`}
          right={
            <Button label={busy ? '…' : 'Import'} onPress={pick} loading={busy} />
          }
        />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search statements, files, labels…"
          placeholderTextColor={palette.muted}
          style={{
            backgroundColor: palette.surfaceAlt,
            borderRadius: radius.md,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: palette.border,
            paddingHorizontal: spacing.md,
            paddingVertical: 10,
            color: palette.text,
          }}
        />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: spacing.sm }}>
          <Chip label="All" active={!groupId && !labelId} onPress={() => { setGroupId(null); setLabelId(null); }} />
          <Chip label="Ungrouped" active={groupId === 'ungrouped'} onPress={() => setGroupId(groupId === 'ungrouped' ? null : 'ungrouped')} />
          {groups.map((group) => (
            <Chip
              key={group.id}
              label={group.name}
              active={groupId === group.id}
              onPress={() => setGroupId(groupId === group.id ? null : group.id)}
            />
          ))}
          {labels.map((label) => (
            <Chip
              key={label.id}
              label={label.name}
              active={labelId === label.id}
              onPress={() => setLabelId(labelId === label.id ? null : label.id)}
            />
          ))}
        </View>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: spacing.md, flexWrap: 'wrap' }}>
          <Button label="Groups" variant="ghost" onPress={() => setOrganise('groups')} />
          <Button label="Labels" variant="ghost" onPress={() => setOrganise('labels')} />
          <Button label="Select all" variant="ghost" onPress={() => setSelectedStatementIds(filtered.map((s) => s.id))} />
          <Button label="Clear" variant="ghost" onPress={clearSelection} />
        </View>
      </Card>

      {selectedStatementIds.length > 0 && (
        <Card>
          <SectionTitle
            title={`${selectedStatementIds.length} selected`}
            subtitle={`${selected.length} in this view · ${combined?.duplicateCount ?? 0} duplicate(s) excluded`}
          />
          <View style={{ flexDirection: 'row', gap: spacing.md, flexWrap: 'wrap' }}>
            <Mini label="Spent" value={formatPaise(combined?.summary.sent ?? 0)} />
            <Mini label="Received" value={formatPaise(combined?.summary.income ?? 0)} />
            <Mini label="Net" value={formatPaise(combined?.summary.net ?? 0)} />
            <Mini label="Txns" value={String(combined?.summary.count ?? 0)} />
          </View>
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginTop: spacing.md }}>
            <Button label="Analyse" onPress={onAnalyse} />
            <Button label="Export" variant="ghost" onPress={exportSelection} />
            <Button label="Delete" variant="danger" onPress={deleteSelected} />
          </View>
          {groups.length > 0 && (
            <>
              <Text style={{ color: palette.muted, fontSize: 10.5, marginTop: spacing.md }}>Move to group</Text>
              <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                <Chip label="Ungrouped" onPress={() => moveSelected(null)} />
                {groups.map((group) => (
                  <Chip key={group.id} label={group.name} onPress={() => moveSelected(group.id)} />
                ))}
              </View>
            </>
          )}
          {labels.length > 0 && (
            <>
              <Text style={{ color: palette.muted, fontSize: 10.5, marginTop: spacing.md }}>Add label</Text>
              <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                {labels.map((label) => (
                  <Chip key={label.id} label={label.name} onPress={() => addLabelToSelected(label.id)} />
                ))}
              </View>
            </>
          )}
        </Card>
      )}

      <Card>
        <SectionTitle title="Statements" subtitle={`${filtered.length} shown`} />
        {filtered.length === 0 ? (
          <EmptyState
            title={statements.length === 0 ? 'No statements yet' : 'Nothing matches these filters'}
            body={statements.length === 0 ? 'Import a GPay PDF, CSV or Excel export.' : 'Try clearing the search or group filter.'}
          />
        ) : (
          <View style={{ gap: spacing.md }}>
            {filtered.map((statement) => {
              const active = selectedStatementIds.includes(statement.id);
              const group = groups.find((g) => g.id === statement.groupId);
              return (
                <Pressable
                  key={statement.id}
                  onPress={() => {
                    if (longPressed.current) {
                      longPressed.current = false;
                      return;
                    }
                    if (selectedStatementIds.length > 0) toggleStatement(statement.id);
                    else openEditor(statement);
                  }}
                  onLongPress={() => {
                    longPressed.current = true;
                    toggleStatement(statement.id);
                  }}
                  delayLongPress={280}
                  style={{
                    borderWidth: 1,
                    borderColor: active ? palette.accent : palette.border,
                    backgroundColor: active ? palette.surfaceAlt : 'transparent',
                    borderRadius: radius.md,
                    padding: spacing.md,
                    gap: 5,
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <View
                      style={{
                        width: 16, height: 16, borderRadius: 4,
                        borderWidth: 1, borderColor: active ? palette.accent : palette.border,
                        backgroundColor: active ? palette.accent : 'transparent',
                        alignItems: 'center', justifyContent: 'center',
                      }}
                    >
                      {active && <Text style={{ color: palette.accentFg, fontSize: 10 }}>✓</Text>}
                    </View>
                    <Text style={{ color: palette.text, fontSize: 13, fontWeight: '600', flex: 1 }} numberOfLines={1}>
                      {statement.name}
                    </Text>
                    <Text style={{ color: palette.muted, fontSize: 9.5 }}>{statement.format.toUpperCase()}</Text>
                  </View>
                  <Text style={{ color: palette.muted, fontSize: 10.5 }} numberOfLines={1}>
                    {statement.filename} · {group ? group.name : 'Ungrouped'} ·{' '}
                    {statement.periodFrom
                      ? `${formatDate(statement.periodFrom)} → ${formatDate(statement.periodTo ?? '')}`
                      : 'period unknown'}
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 12, marginTop: 2 }}>
                    <Mini label="Txns" value={String(statement.transactionCount)} small />
                    <Mini label="Spent" value={formatPaise(statement.expense)} small />
                    <Mini label="Received" value={formatPaise(statement.income)} small />
                    <Mini label="Net" value={formatPaise(statement.net)} small />
                  </View>
                  <View style={{ flexDirection: 'row', gap: 4, flexWrap: 'wrap', marginTop: 4 }}>
                    {statement.labelIds.map((id) => {
                      const label = labels.find((entry) => entry.id === id);
                      return label ? (
                        <Text key={id} style={{ color: label.color, fontSize: 9.5, borderWidth: 1, borderColor: label.color, borderRadius: 99, paddingHorizontal: 6, paddingVertical: 1 }}>
                          {label.name}
                        </Text>
                      ) : null;
                    })}
                  </View>
                  <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
                    <Text style={{ color: palette.accent, fontSize: 11 }} onPress={() => openEditor(statement)}>
                      Edit details
                    </Text>
                    <Text
                      style={{ color: palette.negative, fontSize: 11 }}
                      onPress={() =>
                        Alert.alert('Delete statement?', `${statement.transactionCount} transactions will be removed.`, [
                          { text: 'Cancel', style: 'cancel' },
                          { text: 'Delete', style: 'destructive', onPress: () => removeStatements([statement.id]) },
                        ])
                      }
                    >
                      Delete
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        )}
      </Card>

      <Modal visible={Boolean(prepared)} animationType="slide" transparent onRequestClose={() => setPrepared(null)}>
        <View style={[styles.sheetBackdrop, { backgroundColor: palette.overlay }]}>
          <View style={[styles.sheet, { backgroundColor: palette.surface }]}>
            <ScrollView contentContainerStyle={{ gap: spacing.md, padding: spacing.lg }}>
              {prepared && (
                <>
                  <SectionTitle
                    title={prepared.file.name}
                    subtitle={`${prepared.format.toUpperCase()} · ${prepared.batch.transactions.length} new · ${prepared.batch.duplicates.length} duplicate(s) · ${prepared.parsed.issues.length} issue(s)`}
                  />
                  {prepared.batch.transactions.slice(0, 8).map((txn) => (
                    <View key={txn.id} style={{ flexDirection: 'row', gap: 8 }}>
                      <Text style={{ color: palette.muted, fontSize: 10.5, width: 64 }}>{txn.date.slice(5)}</Text>
                      <Text style={{ color: palette.textDim, fontSize: 11.5, flex: 1 }} numberOfLines={1}>{txn.merchant}</Text>
                      <Text style={{ color: palette.text, fontSize: 11.5 }}>{formatPaise(txn.amount)}</Text>
                    </View>
                  ))}
                  <Button
                    label={`Import ${prepared.batch.transactions.length} transaction(s)`}
                    onPress={saveImport}
                    loading={busy}
                    disabled={prepared.batch.transactions.length === 0}
                  />
                  <Button label="Cancel" variant="ghost" onPress={() => setPrepared(null)} />
                </>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Modal visible={Boolean(editing)} animationType="slide" transparent onRequestClose={() => setEditing(null)}>
        <View style={[styles.sheetBackdrop, { backgroundColor: palette.overlay }]}>
          <View style={[styles.sheet, { backgroundColor: palette.surface }]}>
            <ScrollView contentContainerStyle={{ gap: spacing.md, padding: spacing.lg }}>
              <SectionTitle title="Statement details" subtitle={editing?.filename} />
              <TextInput
                value={editName}
                onChangeText={setEditName}
                placeholder="Statement name"
                placeholderTextColor={palette.muted}
                style={[styles.input, { backgroundColor: palette.surfaceAlt, borderColor: palette.border, color: palette.text }]}
              />
              <TextInput
                value={editDescription}
                onChangeText={setEditDescription}
                placeholder="Description"
                multiline
                placeholderTextColor={palette.muted}
                style={[styles.input, { backgroundColor: palette.surfaceAlt, borderColor: palette.border, color: palette.text, minHeight: 64 }]}
              />
              <Text style={{ color: palette.muted, fontSize: 10.5 }}>Group</Text>
              <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                <Chip label="Ungrouped" active={!editGroupId} onPress={() => setEditGroupId(null)} />
                {groups.map((group) => (
                  <Chip
                    key={group.id}
                    label={group.name}
                    active={editGroupId === group.id}
                    onPress={() => setEditGroupId(group.id)}
                  />
                ))}
              </View>
              <Text style={{ color: palette.muted, fontSize: 10.5 }}>Labels</Text>
              <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                {labels.length === 0 && <Text style={{ color: palette.muted, fontSize: 10.5 }}>No labels yet</Text>}
                {labels.map((label) => {
                  const active = editLabels.includes(label.id);
                  return (
                    <Chip
                      key={label.id}
                      label={label.name}
                      active={active}
                      onPress={() =>
                        setEditLabels(active ? editLabels.filter((id) => id !== label.id) : [...editLabels, label.id])
                      }
                    />
                  );
                })}
              </View>
              <Button label="Save" onPress={saveEditor} />
              <Button label="Cancel" variant="ghost" onPress={() => setEditing(null)} />
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Modal visible={organise === 'groups'} animationType="slide" transparent onRequestClose={() => setOrganise(null)}>
        <View style={[styles.sheetBackdrop, { backgroundColor: palette.overlay }]}>
          <View style={[styles.sheet, { backgroundColor: palette.surface }]}>
            <ScrollView contentContainerStyle={{ gap: spacing.md, padding: spacing.lg }}>
              <SectionTitle title="Groups" subtitle="Nested folders · deleting keeps statements" />
              {groups.map((group) => (
                <GroupEditor
                  key={group.id}
                  group={group}
                  groups={groups}
                  onRename={(name) => editGroup(group.id, { name })}
                  onParent={(parentId) => {
                    if (parentId === group.id) {
                      notify('A group cannot contain itself', 'error');
                      return;
                    }
                    editGroup(group.id, { parentId });
                  }}
                  onDelete={() =>
                    Alert.alert('Delete group?', 'Statements and subgroups are kept.', [
                      { text: 'Cancel', style: 'cancel' },
                      { text: 'Delete', style: 'destructive', onPress: () => removeGroup(group.id) },
                    ])
                  }
                />
              ))}
              <TextInput
                value={newGroup}
                onChangeText={setNewGroup}
                placeholder="New group name"
                placeholderTextColor={palette.muted}
                style={[styles.input, { backgroundColor: palette.surfaceAlt, borderColor: palette.border, color: palette.text }]}
              />
              <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                <Chip label="Top level" active={!newGroupParent} onPress={() => setNewGroupParent(null)} />
                {groups.map((group) => (
                  <Chip
                    key={group.id}
                    label={`inside ${group.name}`}
                    active={newGroupParent === group.id}
                    onPress={() => setNewGroupParent(group.id)}
                  />
                ))}
              </View>
              <Button
                label="Create group"
                onPress={() => {
                  if (!newGroup.trim()) return;
                  createGroup({ name: newGroup.trim(), parentId: newGroupParent });
                  setNewGroup('');
                }}
              />
              <Button label="Done" variant="ghost" onPress={() => setOrganise(null)} />
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Modal visible={organise === 'labels'} animationType="slide" transparent onRequestClose={() => setOrganise(null)}>
        <View style={[styles.sheetBackdrop, { backgroundColor: palette.overlay }]}>
          <View style={[styles.sheet, { backgroundColor: palette.surface }]}>
            <ScrollView contentContainerStyle={{ gap: spacing.md, padding: spacing.lg }}>
              <SectionTitle title="Labels" subtitle={`${labels.length} label(s)`} />
              {labels.map((label) => (
                <LabelEditor
                  key={label.id}
                  label={label}
                  onRename={(name) => editLabel(label.id, { name })}
                  onColor={(color) => editLabel(label.id, { color })}
                  onDelete={() =>
                    Alert.alert('Delete label?', 'Statements are kept.', [
                      { text: 'Cancel', style: 'cancel' },
                      { text: 'Delete', style: 'destructive', onPress: () => removeLabel(label.id) },
                    ])
                  }
                />
              ))}
              <TextInput
                value={newLabel}
                onChangeText={setNewLabel}
                placeholder="New label name"
                placeholderTextColor={palette.muted}
                style={[styles.input, { backgroundColor: palette.surfaceAlt, borderColor: palette.border, color: palette.text }]}
              />
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {COLORS.map((color) => (
                  <Pressable
                    key={color}
                    onPress={() => setNewLabelColor(color)}
                    style={{
                      width: 22, height: 22, borderRadius: 7, backgroundColor: color,
                      borderWidth: newLabelColor === color ? 2 : 0,
                      borderColor: palette.text,
                    }}
                  />
                ))}
              </View>
              <Button
                label="Create label"
                onPress={() => {
                  if (!newLabel.trim()) return;
                  createLabel({ name: newLabel.trim(), color: newLabelColor });
                  setNewLabel('');
                }}
              />
              <Button label="Done" variant="ghost" onPress={() => setOrganise(null)} />
            </ScrollView>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

function Mini({ label, value, small }: { label: string; value: string; small?: boolean }) {
  const { palette } = useApp();
  return (
    <View style={{ minWidth: 64 }}>
      <Text style={{ color: palette.muted, fontSize: 9.5 }}>{label}</Text>
      <Text style={{ color: palette.text, fontSize: small ? 11 : 13, fontWeight: '600' }} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

function GroupEditor({
  group,
  groups,
  onRename,
  onParent,
  onDelete,
}: {
  group: GroupRecord;
  groups: GroupRecord[];
  onRename: (name: string) => void;
  onParent: (parentId: string | null) => void;
  onDelete: () => void;
}) {
  const { palette } = useApp();
  const [name, setName] = useState(group.name);
  const [open, setOpen] = useState(false);
  return (
    <View style={{ borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: palette.border, paddingBottom: 8, gap: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: group.color }} />
        <TextInput
          value={name}
          onChangeText={setName}
          onEndEditing={() => name.trim() && onRename(name.trim())}
          style={{ color: palette.text, fontSize: 12.5, flex: 1 }}
        />
        <Text style={{ color: palette.muted, fontSize: 10 }}>{group.count}</Text>
        <Text style={{ color: palette.muted, fontSize: 11 }} onPress={() => setOpen(!open)}>{open ? 'hide' : 'move'}</Text>
        <Text style={{ color: palette.negative, fontSize: 11 }} onPress={onDelete}>delete</Text>
      </View>
      {open && (
        <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
          <Chip label="Top level" active={!group.parentId} onPress={() => onParent(null)} />
          {groups.filter((g) => g.id !== group.id).map((option) => (
            <Chip
              key={option.id}
              label={option.name}
              active={group.parentId === option.id}
              onPress={() => onParent(option.id)}
            />
          ))}
        </View>
      )}
    </View>
  );
}

function LabelEditor({
  label,
  onRename,
  onColor,
  onDelete,
}: {
  label: LabelRecord;
  onRename: (name: string) => void;
  onColor: (color: string) => void;
  onDelete: () => void;
}) {
  const { palette } = useApp();
  const [name, setName] = useState(label.name);
  return (
    <View style={{ borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: palette.border, paddingBottom: 8, gap: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: label.color }} />
        <TextInput
          value={name}
          onChangeText={setName}
          onEndEditing={() => name.trim() && onRename(name.trim())}
          style={{ color: palette.text, fontSize: 12.5, flex: 1 }}
        />
        <Text style={{ color: palette.muted, fontSize: 10 }}>{label.count}</Text>
        <Text style={{ color: palette.negative, fontSize: 11 }} onPress={onDelete}>delete</Text>
      </View>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        {COLORS.map((color) => (
          <Pressable
            key={color}
            onPress={() => onColor(color)}
            style={{
              width: 18, height: 18, borderRadius: 6, backgroundColor: color,
              borderWidth: label.color === color ? 2 : 0, borderColor: palette.text,
            }}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  sheetBackdrop: { flex: 1, justifyContent: 'flex-end' },
  sheet: { maxHeight: '88%', borderTopLeftRadius: 22, borderTopRightRadius: 22 },
  input: {
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    fontSize: 13,
  },
});
