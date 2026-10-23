import { useMemo, useState } from 'react';
import { ArrowUpRight, Pencil, Search, Trash2 } from 'lucide-react';
import type { AnswerRecord } from '../../../lib/shared/schemas';
import { formatRelativeTime, sendAdminMessage } from '../../../lib/ui/rpc';

interface Props {
  answers: AnswerRecord[];
  onRefresh: () => Promise<void>;
  onNotify: (kind: 'success' | 'danger' | 'info', text: string) => void;
}

export function AnswersPanel({ answers, onRefresh, onNotify }: Props) {
  const [query, setQuery] = useState('');
  const [scopeFilter, setScopeFilter] = useState<'all' | 'global' | 'origin'>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return answers.filter((a) => {
      if (scopeFilter !== 'all' && a.scope !== scopeFilter) return false;
      if (!q) return true;
      return (
        a.questionLabel.toLowerCase().includes(q) ||
        a.value.toLowerCase().includes(q) ||
        (a.origin ?? '').toLowerCase().includes(q)
      );
    });
  }, [answers, query, scopeFilter]);

  const handleSaveEdit = async (ans: AnswerRecord) => {
    const res = await sendAdminMessage<{ ok: boolean; error?: string }>({
      type: 'admin:upsert-answer',
      answer: { ...ans, value: editValue, source: 'manual' },
    });
    if (!res?.ok) {
      onNotify('danger', res?.error ?? 'Could not update answer.');
      return;
    }
    setEditingId(null);
    await onRefresh();
    onNotify('success', 'Answer updated.');
  };

  const handlePromote = async (id: string) => {
    const res = await sendAdminMessage<{ ok: boolean }>({ type: 'admin:promote-answer', answerId: id });
    if (res?.ok) {
      await onRefresh();
      onNotify('success', 'Promoted to reusable global answer.');
    }
  };

  const handleForget = async (ans: AnswerRecord) => {
    if (!window.confirm(`Forget "${ans.questionLabel}" and purge matching history?`)) return;
    const res = await sendAdminMessage<{ ok: boolean; purgedHistory?: number }>({
      type: 'admin:forget-answer',
      answerId: ans.id,
    });
    if (res?.ok) {
      await onRefresh();
      onNotify('info', `Forgot answer and purged ${res.purgedHistory ?? 0} history record(s).`);
    }
  };

  return (
    <div>
      <div className="opt-page-header">
        <div>
          <h2>Learned Answers</h2>
          <p>
            Review, edit, promote origin-scoped answers to global, or forget them along with their
            undo history.
          </p>
        </div>
      </div>

      <div className="opt-card">
        <div className="opt-toolbar">
          <div style={{ position: 'relative', flex: '1 1 240px' }}>
            <Search size={14} style={{ position: 'absolute', left: 10, top: 10, color: 'var(--ff-text-subtle)' }} />
            <input
              className="ff-input"
              style={{ paddingLeft: 32 }}
              placeholder="Search questions, answers, or origins…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <select
            className="ff-select"
            style={{ width: 'auto' }}
            value={scopeFilter}
            onChange={(e) => setScopeFilter(e.target.value as 'all' | 'global' | 'origin')}
            aria-label="Filter by scope"
          >
            <option value="all">All scopes ({answers.length})</option>
            <option value="global">Global</option>
            <option value="origin">Site-only</option>
          </select>
        </div>

        {filtered.length === 0 ? (
          <p style={{ margin: '18px 0', color: 'var(--ff-text-subtle)', fontSize: 13 }}>
            No learned answers match your filter yet. Submit a form with a new eligible answer to see it here.
          </p>
        ) : (
          <table className="opt-table">
            <thead>
              <tr>
                <th>Question & Provenance</th>
                <th>Answer</th>
                <th>Scope</th>
                <th>Updated</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((ans) => (
                <tr key={ans.id}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{ans.questionLabel}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--ff-text-subtle)' }}>
                      {ans.section} • {ans.source} • used {ans.useCount}×
                      {ans.conflictWithGlobal && (
                        <span className="ff-badge ff-badge-warn" style={{ marginLeft: 6 }}>
                          Local override
                        </span>
                      )}
                    </div>
                  </td>
                  <td style={{ maxWidth: 240 }}>
                    {editingId === ans.id ? (
                      <div style={{ display: 'flex', gap: 6 }}>
                        <input
                          className="ff-input"
                          value={editValue}
                          onChange={(e) => setEditValue(e.target.value)}
                        />
                        <button className="ff-btn ff-btn-primary ff-btn-sm" onClick={() => handleSaveEdit(ans)}>
                          Save
                        </button>
                        <button className="ff-btn ff-btn-sm" onClick={() => setEditingId(null)}>
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <span style={{ wordBreak: 'break-word' }}>{ans.value}</span>
                    )}
                  </td>
                  <td>
                    <span className={`ff-badge ${ans.scope === 'global' ? 'ff-badge-success' : 'ff-badge-info'}`}>
                      {ans.scope === 'global' ? 'Global' : ans.origin || 'Origin'}
                    </span>
                  </td>
                  <td style={{ whiteSpace: 'nowrap', fontSize: 12, color: 'var(--ff-text-subtle)' }}>
                    {formatRelativeTime(ans.updatedAt)}
                  </td>
                  <td>
                    <div className="opt-row-actions">
                      <button
                        className="ff-btn ff-btn-sm"
                        onClick={() => {
                          setEditingId(ans.id);
                          setEditValue(ans.value);
                        }}
                      >
                        <Pencil size={12} /> Edit
                      </button>
                      {ans.scope === 'origin' && (
                        <button className="ff-btn ff-btn-sm" onClick={() => handlePromote(ans.id)}>
                          <ArrowUpRight size={12} /> Promote
                        </button>
                      )}
                      <button className="ff-btn ff-btn-danger ff-btn-sm" onClick={() => handleForget(ans)}>
                        <Trash2 size={12} /> Forget
                      </button>
                    </div>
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
