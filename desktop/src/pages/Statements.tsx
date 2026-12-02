import { useRef, useState } from 'react';
import type { LocalPreview } from '../lib/parseFile';
import { previewStatement } from '../lib/parseFile';
import { useApp } from '../state/AppStore';
import { Badge, Card, EmptyState, Modal } from '../components/ui';
import { Icon } from '../components/icons';
import { formatDate, formatPaise, formatPercent } from '../lib/format';
import { categoryName } from '../lib/ruleset';
import type { ImportResponse } from '../lib/types';

export function Statements() {
  const { statements, uploadStatement, removeStatement, notify, refresh } = useApp();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [account, setAccount] = useState('');
  const [preview, setPreview] = useState<(LocalPreview & { file: File }) | null>(null);
  const [parsing, setParsing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState<ImportResponse | null>(null);
  const [detail, setDetail] = useState<ImportResponse | null>(null);

  const pickFile = async (file: File) => {
    setParsing(true);
    setResult(null);
    try {
      const parsed = await previewStatement(file, account || undefined);
      setPreview({ ...parsed, file });
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not read that file', 'error');
    } finally {
      setParsing(false);
    }
  };

  const onDrop = (event: React.DragEvent) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) void pickFile(file);
  };

  const commit = async () => {
    if (!preview) return;
    setUploading(true);
    try {
      const response = await uploadStatement(preview.file, account || undefined);
      setResult(response);
      setPreview(null);
      if (response.imported === 0) {
        notify(
          response.duplicates > 0
            ? 'Every transaction in this file is already in your ledger.'
            : 'No transactions were imported — check the parse report.',
          response.duplicates > 0 ? 'info' : 'error',
        );
      } else {
        notify(`${response.imported} transactions imported`, 'success');
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Import failed', 'error');
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const localCount = preview?.batch.transactions.length ?? 0;
  const localDuplicates = preview?.batch.duplicates.length ?? 0;

  return (
    <>
      {result && (
        <div className="card tight">
          <div className="row">
            <Icon name="check" size={17} style={{ color: 'hsl(var(--success))' }} />
            <div>
              <strong>{result.imported} transactions imported</strong>
              <div className="tiny muted">
                {result.duplicates} duplicate(s) skipped · {result.skipped} row issue(s) ·{' '}
                spent {formatPaise(result.totalExpense)} · received {formatPaise(result.totalIncome)}
              </div>
            </div>
            <div className="spacer" />
            {result.issues.length > 0 && (
              <button className="btn small ghost" onClick={() => setDetail(result)}>
                {result.issues.length} issue(s)
              </button>
            )}
          </div>
        </div>
      )}

      <div className="grid-2">
        <Card title="Import a statement" subtitle="GPay PDF, CSV or Excel export · parsed on this device">
          <div className="stack">
            <div className="field">
              <label htmlFor="account-label">Account label (optional)</label>
              <input
                id="account-label"
                className="input"
                placeholder="e.g. HDFC Savings · GPay"
                value={account}
                onChange={(e) => setAccount(e.target.value)}
              />
            </div>

            <div
              className={`upload-zone ${dragging ? 'dragging' : ''}`}
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              onClick={() => inputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => e.key === 'Enter' && inputRef.current?.click()}
            >
              <Icon name={parsing ? 'refresh' : 'upload'} size={24} />
              <div>
                <div style={{ fontWeight: 560 }}>
                  {parsing ? 'Parsing locally…' : 'Drop your statement here'}
                </div>
                <div className="tiny muted">PDF · CSV · XLSX — up to 12 MB. Nothing is uploaded to a third party.</div>
              </div>
              <button className="btn small" type="button" onClick={(e) => { e.stopPropagation(); inputRef.current?.click(); }}>
                Choose file
              </button>
            </div>

            <input
              ref={inputRef}
              type="file"
              accept=".pdf,.csv,.xlsx,.xls"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void pickFile(file);
              }}
            />

            {preview && (
              <div className="filter-panel">
                <div className="row">
                  <strong className="truncate">{preview.file.name}</strong>
                  <Badge tone="accent">{preview.parsed.meta.format.toUpperCase()}</Badge>
                  <div className="spacer" />
                  <button className="btn ghost icon small" onClick={() => setPreview(null)} aria-label="Discard preview">
                    <Icon name="close" size={13} />
                  </button>
                </div>

                <div className="row tiny">
                  <Badge tone="success">{localCount} new</Badge>
                  <Badge>{localDuplicates} duplicate(s)</Badge>
                  <Badge>{preview.parsed.issues.length} issue(s)</Badge>
                  {preview.parsed.meta.periodFrom && (
                    <span className="muted">
                      {formatDate(preview.parsed.meta.periodFrom)} → {formatDate(preview.parsed.meta.periodTo ?? '')}
                    </span>
                  )}
                </div>

                <div className="preview-list">
                  {preview.batch.transactions.slice(0, 40).map((txn) => (
                    <div className="preview-row" key={txn.id}>
                      <span className="mono tiny muted" style={{ width: 74 }}>{formatDate(txn.date).slice(0, 6)}</span>
                      <span className="truncate" style={{ flex: 1 }}>{txn.merchant}</span>
                      <span className="tiny muted truncate" style={{ maxWidth: 110 }}>{categoryName(txn.category)}</span>
                      <span className="num" style={{ width: 84 }}>{formatPaise(txn.amount)}</span>
                    </div>
                  ))}
                  {preview.batch.transactions.length === 0 && (
                    <div className="tiny muted">The shared engine could not find transactions in this file.</div>
                  )}
                </div>

                <div className="row">
                  <span className="tiny muted">
                    Local engine found {localCount} of {preview.parsed.transactions.length} parsed rows
                    {localDuplicates > 0 ? `, ${localDuplicates} already stored` : ''}.
                  </span>
                  <div className="spacer" />
                  <button className="btn primary" onClick={() => void commit()} disabled={uploading || localCount === 0}>
                    {uploading ? 'Importing…' : `Import ${localCount} transaction(s)`}
                  </button>
                </div>
              </div>
            )}
          </div>
        </Card>

        <Card title="Import quality" subtitle="What the parser does with tricky statements">
          <div className="stack">
            <div className="kv">
              <span className="k">Duplicate protection</span>
              <span className="v">Reference + content fingerprint</span>
            </div>
            <div className="kv">
              <span className="k">Failed payments</span>
              <span className="v">Skipped, reported as issues</span>
            </div>
            <div className="kv">
              <span className="k">Transfers</span>
              <span className="v">Detected, excluded from spending</span>
            </div>
            <div className="kv">
              <span className="k">Categorisation</span>
              <span className="v">Shared rules + your corrections</span>
            </div>
            <div className="divider" />
            <p className="tiny muted">
              Scanned (image-only) PDFs need OCR before import. Password-protected statements
              should be unlocked first — GPay Analyser never asks for bank credentials.
            </p>
            <button className="btn ghost small" onClick={() => void refresh()}>
              <Icon name="refresh" size={13} /> Refresh ledger
            </button>
          </div>
        </Card>
      </div>

      <Card
        title="Imported statements"
        subtitle={`${statements.length} file(s) on this device`}
        flush
      >
        {statements.length === 0 ? (
          <EmptyState
            icon="statement"
            title="No statements yet"
            body="Import your first GPay statement to build the dashboard."
          />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>File</th>
                  <th>Format</th>
                  <th>Period</th>
                  <th style={{ textAlign: 'right' }}>Imported</th>
                  <th style={{ textAlign: 'right' }}>Duplicates</th>
                  <th style={{ textAlign: 'right' }}>Issues</th>
                  <th>Imported at</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {statements.map((statement) => (
                  <tr key={statement.id}>
                    <td>
                      <div style={{ fontWeight: 540 }} className="truncate">{statement.filename}</div>
                      <div className="tiny muted">{statement.account ?? 'Unlabelled account'}</div>
                    </td>
                    <td><Badge>{statement.format.toUpperCase()}</Badge></td>
                    <td className="tiny dim">
                      {statement.periodFrom ? `${formatDate(statement.periodFrom)} → ${formatDate(statement.periodTo ?? '')}` : '—'}
                    </td>
                    <td className="num">{statement.importedCount}</td>
                    <td className="num muted">{statement.duplicateCount}</td>
                    <td className="num muted">{statement.skippedCount}</td>
                    <td className="tiny muted">{new Date(statement.importedAt).toLocaleString()}</td>
                    <td>
                      <button
                        className="btn ghost icon small"
                        aria-label="Delete statement"
                        onClick={() => {
                          if (window.confirm(`Remove ${statement.filename} and its ${statement.importedCount} transactions?`)) {
                            void removeStatement(statement.id);
                          }
                        }}
                      >
                        <Icon name="trash" size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={Boolean(detail)}
        title="Parse report"
        subtitle="Rows the engine skipped and why"
        onClose={() => setDetail(null)}
        actions={<button className="btn primary" onClick={() => setDetail(null)}>Close</button>}
      >
        {detail && (
          <div className="stack">
            {detail.issues.length === 0 && <p className="muted tiny">No issues — every row was imported.</p>}
            {detail.issues.map((issue) => (
              <div key={`${issue.line}-${issue.message}`} className="filter-panel">
                <div className="row">
                  <Badge tone="warning">Line {issue.line || '—'}</Badge>
                </div>
                <div className="tiny">{issue.message}</div>
                {issue.sample && <div className="tiny muted truncate">{issue.sample}</div>}
              </div>
            ))}
            <div className="kv">
              <span className="k">Rows scanned</span>
              <span className="v">{detail.meta.rowsScanned}</span>
            </div>
            <div className="kv">
              <span className="k">Uncategorised</span>
              <span className="v">{formatPercent(detail.uncategorised, 0)}</span>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
