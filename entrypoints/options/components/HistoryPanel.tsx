import { Trash2, Undo2 } from 'lucide-react';
import type { HistoryEntry } from '../../../lib/shared/schemas';
import { formatRelativeTime, sendAdminMessage } from '../../../lib/ui/rpc';

interface Props {
  history: HistoryEntry[];
  onRefresh: () => Promise<void>;
  onNotify: (kind: 'success' | 'info', text: string) => void;
}

export function HistoryPanel({ history, onRefresh, onNotify }: Props) {
  const handleUndo = async (batchId: string) => {
    const res = await sendAdminMessage<{ ok: boolean; reverted?: number }>({
      type: 'admin:undo-batch',
      batchId,
    });
    if (res?.ok) {
      await onRefresh();
      onNotify('success', `Reverted ${res.reverted ?? 0} change(s).`);
    }
  };

  const handleClear = async () => {
    if (!window.confirm('Clear change history? This does not delete saved profile or answers.')) return;
    await sendAdminMessage({ type: 'admin:clear-history' });
    await onRefresh();
    onNotify('info', 'History cleared.');
  };

  return (
    <div>
      <div className="opt-page-header">
        <div>
          <h2>Change History & Undo</h2>
          <p>Bounded recent versions for reverting learned updates. Purged automatically when answers are forgotten.</p>
        </div>
        {history.length > 0 && (
          <button className="ff-btn ff-btn-danger ff-btn-sm" onClick={handleClear}>
            <Trash2 size={13} /> Clear history
          </button>
        )}
      </div>

      <div className="opt-card">
        {history.length === 0 ? (
          <p style={{ margin: 0, fontSize: 13, color: 'var(--ff-text-subtle)' }}>No recorded changes yet.</p>
        ) : (
          <table className="opt-table">
            <thead>
              <tr>
                <th>Summary</th>
                <th>Origin</th>
                <th>Action</th>
                <th>When</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {history.map((h) => (
                <tr key={h.id}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{h.summary}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--ff-text-subtle)' }}>
                      {h.previousValue ? `"${h.previousValue}" → ` : ''}
                      {h.newValue ? `"${h.newValue}"` : ''}
                    </div>
                  </td>
                  <td>{h.origin}</td>
                  <td><span className="ff-badge ff-badge-neutral">{h.action}</span></td>
                  <td style={{ whiteSpace: 'nowrap', fontSize: 12, color: 'var(--ff-text-subtle)' }}>
                    {formatRelativeTime(h.createdAt)}
                  </td>
                  <td>
                    <button className="ff-btn ff-btn-sm" onClick={() => handleUndo(h.batchId)}>
                      <Undo2 size={12} /> Undo
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
