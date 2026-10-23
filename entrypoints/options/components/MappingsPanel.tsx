import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { CANONICAL_KEYS, CANONICAL_KEY_META, type FormSection } from '../../../lib/shared/canonicalKeys';
import { computeLabelFingerprint, makeId } from '../../../lib/shared/normalize';
import { normalizeOriginString } from '../../../lib/shared/origin';
import type { MappingRecord } from '../../../lib/shared/schemas';
import { sendAdminMessage } from '../../../lib/ui/rpc';

interface Props {
  mappings: MappingRecord[];
  onRefresh: () => Promise<void>;
  onNotify: (kind: 'success' | 'danger', text: string) => void;
}

const SECTIONS: FormSection[] = [
  'general',
  'personal',
  'address',
  'shipping',
  'billing',
  'professional',
  'education',
  'employment',
  'reference',
  'custom',
];

export function MappingsPanel({ mappings, onRefresh, onNotify }: Props) {
  const [origin, setOrigin] = useState('');
  const [label, setLabel] = useState('');
  const [section, setSection] = useState<FormSection>('general');
  const [targetKey, setTargetKey] = useState<string>('portfolioUrl');

  const handleAdd = async () => {
    const normOrigin = normalizeOriginString(origin.trim());
    if (!normOrigin) {
      onNotify('danger', 'Enter a valid origin such as https://example.com');
      return;
    }
    if (!label.trim()) {
      onNotify('danger', 'Enter the visible field label to match.');
      return;
    }
    const now = new Date().toISOString();
    const mapping: MappingRecord = {
      id: makeId('map'),
      origin: normOrigin,
      labelFingerprint: computeLabelFingerprint(label, section),
      labelPreview: label.trim(),
      section,
      targetType: 'profile',
      targetKey,
      approvedAt: now,
      updatedAt: now,
    };
    const res = await sendAdminMessage<{ ok: boolean }>({ type: 'admin:upsert-mapping', mapping });
    if (res?.ok) {
      setLabel('');
      await onRefresh();
      onNotify('success', 'Custom mapping saved.');
    }
  };

  const handleDelete = async (id: string) => {
    const res = await sendAdminMessage<{ ok: boolean }>({ type: 'admin:delete-mapping', mappingId: id });
    if (res?.ok) {
      await onRefresh();
      onNotify('success', 'Mapping removed.');
    }
  };

  return (
    <div>
      <div className="opt-page-header">
        <div>
          <h2>Custom Mappings</h2>
          <p>
            Create exact origin-specific mappings (score 100) for ambiguous labels or repeated
            groups.
          </p>
        </div>
      </div>

      <div className="opt-card">
        <h3>Add mapping</h3>
        <div className="opt-grid-2" style={{ marginTop: 10 }}>
          <div className="opt-field">
            <label htmlFor="m-origin">Origin</label>
            <input id="m-origin" className="ff-input" placeholder="https://jobs.example.com" value={origin} onChange={(e) => setOrigin(e.target.value)} />
          </div>
          <div className="opt-field">
            <label htmlFor="m-label">Exact Field Label</label>
            <input id="m-label" className="ff-input" placeholder="Website" value={label} onChange={(e) => setLabel(e.target.value)} />
          </div>
          <div className="opt-field">
            <label htmlFor="m-section">Section</label>
            <select id="m-section" className="ff-select" value={section} onChange={(e) => setSection(e.target.value as FormSection)}>
              {SECTIONS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div className="opt-field">
            <label htmlFor="m-target">Target Profile Field</label>
            <select id="m-target" className="ff-select" value={targetKey} onChange={(e) => setTargetKey(e.target.value)}>
              {CANONICAL_KEYS.filter((k) => !k.startsWith('custom.')).map((k) => (
                <option key={k} value={k}>
                  {CANONICAL_KEY_META[k].label} ({k})
                </option>
              ))}
            </select>
          </div>
        </div>
        <div style={{ marginTop: 12 }}>
          <button className="ff-btn ff-btn-primary ff-btn-sm" onClick={handleAdd}>
            <Plus size={14} /> Save mapping
          </button>
        </div>
      </div>

      <div className="opt-card">
        <h3>Active mappings ({mappings.length})</h3>
        {mappings.length === 0 ? (
          <p style={{ margin: '10px 0 0', fontSize: 13, color: 'var(--ff-text-subtle)' }}>
            No custom mappings configured yet.
          </p>
        ) : (
          <table className="opt-table" style={{ marginTop: 8 }}>
            <thead>
              <tr>
                <th>Origin</th>
                <th>Label</th>
                <th>Section</th>
                <th>Target</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {mappings.map((m) => (
                <tr key={m.id}>
                  <td>{m.origin}</td>
                  <td>{m.labelPreview}</td>
                  <td><span className="ff-badge ff-badge-neutral">{m.section}</span></td>
                  <td><code>{m.targetKey}</code></td>
                  <td>
                    <button className="ff-btn ff-btn-danger ff-btn-sm" onClick={() => handleDelete(m.id)}>
                      <Trash2 size={12} /> Remove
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
