import { useState } from 'react';
import { Globe, Plus, Trash2 } from 'lucide-react';
import { normalizeOriginString } from '../../../lib/shared/origin';
import type { Settings } from '../../../lib/shared/schemas';
import {
  removeHostPermission,
  requestHostPermission,
  sendAdminMessage,
  type GrantedOriginsSummary,
} from '../../../lib/ui/rpc';

interface Props {
  settings: Settings;
  grants: GrantedOriginsSummary;
  onRefresh: () => Promise<void>;
  onNotify: (kind: 'success' | 'warn' | 'danger', text: string) => void;
}

export function RulesPanel({ settings, grants, onRefresh, onNotify }: Props) {
  const [newOrigin, setNewOrigin] = useState('');
  const [newHttpOptIn, setNewHttpOptIn] = useState(false);
  const [topOrigin, setTopOrigin] = useState('');
  const [frameOrigin, setFrameOrigin] = useState('');

  const handlePatch = async (patch: { masterEnabled?: boolean; learningEnabled?: boolean }) => {
    const res = await sendAdminMessage<{ ok: boolean; error?: string }>({
      type: 'admin:update-settings',
      patch,
      expectedRevision: settings.revision,
    });
    if (!res?.ok) {
      onNotify('danger', res?.error ?? 'Failed to update settings.');
      return;
    }
    await onRefresh();
    onNotify('success', 'Settings updated.');
  };

  const handleAddOriginRule = async () => {
    const norm = normalizeOriginString(newOrigin.trim());
    if (!norm) {
      onNotify('danger', 'Enter a valid origin (e.g. https://example.com or http://localhost:4173).');
      return;
    }
    await sendAdminMessage({
      type: 'admin:set-origin-rule',
      origin: norm,
      rule: {
        mode: newHttpOptIn ? 'allow' : 'pause',
        allowHttp: norm.startsWith('http://') ? newHttpOptIn : false,
      },
    });
    setNewOrigin('');
    setNewHttpOptIn(false);
    await onRefresh();
    onNotify('success', 'Site rule saved.');
  };

  const handleAddFrameApproval = async () => {
    const top = normalizeOriginString(topOrigin.trim());
    const frame = normalizeOriginString(frameOrigin.trim());
    if (!top || !frame) {
      onNotify('danger', 'Enter valid top-level and embedded frame origins.');
      return;
    }
    await sendAdminMessage({
      type: 'admin:set-frame-approval',
      topOrigin: top,
      frameOrigin: frame,
      approved: true,
    });
    setTopOrigin('');
    setFrameOrigin('');
    await onRefresh();
    onNotify('success', 'Embedded frame pair approved.');
  };

  const handleRevoke = async (pattern: string) => {
    await removeHostPermission([pattern]);
    await sendAdminMessage({ type: 'admin:sync-permissions', injectOpenTabs: false });
    await onRefresh();
    onNotify('warn', `Revoked permission for ${pattern}.`);
  };

  const handleGrantHttps = async () => {
    const ok = await requestHostPermission(['https://*/*']);
    if (ok) {
      await sendAdminMessage({ type: 'admin:sync-permissions', injectOpenTabs: true });
      await onRefresh();
      onNotify('success', 'Granted HTTPS site access.');
    }
  };

  const originEntries = Object.entries(settings.originRules);

  return (
    <div>
      <div className="opt-page-header">
        <div>
          <h2>Rules & Site Access</h2>
          <p>Control global switches, host permissions, plain HTTP opt-ins, and embedded frame approvals.</p>
        </div>
      </div>

      <div className="opt-card">
        <h3>Global Controls</h3>
        <div className="switch-row" style={{ marginTop: 12 }}>
          <div className="switch-row-label">
            <strong>Master autofill switch</strong>
            <small>Turning this off immediately stops filling and learning everywhere.</small>
          </div>
          <label className="ff-switch">
            <input
              type="checkbox"
              checked={settings.masterEnabled}
              onChange={(e) => handlePatch({ masterEnabled: e.target.checked })}
            />
            <span className="ff-switch-track" />
          </label>
        </div>
        <div className="switch-row" style={{ marginTop: 14 }}>
          <div className="switch-row-label">
            <strong>Learn eligible submitted answers</strong>
            <small>Only tracks trusted human edits submitted successfully. Sensitive fields are always ignored.</small>
          </div>
          <label className="ff-switch">
            <input
              type="checkbox"
              checked={settings.learningEnabled}
              onChange={(e) => handlePatch({ learningEnabled: e.target.checked })}
            />
            <span className="ff-switch-track" />
          </label>
        </div>
      </div>

      <div className="opt-card">
        <h3>Browser Host Permissions</h3>
        <p className="opt-card-desc">
          Granted dynamically via user gesture. No static broad host permissions are declared in the manifest.
        </p>
        <div className="opt-row-actions" style={{ marginBottom: 12 }}>
          <button className="ff-btn ff-btn-primary ff-btn-sm" onClick={handleGrantHttps}>
            <Globe size={13} /> Grant HTTPS sites
          </button>
          <button
            className="ff-btn ff-btn-sm"
            onClick={async () => {
              const ok = await requestHostPermission(['http://*/*', 'https://*/*']);
              if (ok) {
                await sendAdminMessage({ type: 'admin:sync-permissions', injectOpenTabs: true });
                await onRefresh();
                onNotify('success', 'Granted HTTP + HTTPS access.');
              }
            }}
          >
            Grant HTTP + HTTPS
          </button>
        </div>
        {grants.origins.length === 0 ? (
          <p style={{ margin: 0, fontSize: 13, color: 'var(--ff-text-subtle)' }}>No active host grants.</p>
        ) : (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {grants.origins.map((o) => (
              <span key={o} className="ff-badge ff-badge-info" style={{ gap: 8, padding: '5px 10px' }}>
                {o}
                <button
                  type="button"
                  onClick={() => handleRevoke(o)}
                  style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 0, color: 'inherit' }}
                  aria-label={`Revoke ${o}`}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="opt-card">
        <h3>Per-Origin Rules ({originEntries.length})</h3>
        <p className="opt-card-desc">Pause specific origins or explicitly opt in plain HTTP origins (e.g. localhost).</p>
        <div className="opt-toolbar">
          <input
            className="ff-input"
            style={{ flex: '1 1 240px' }}
            placeholder="https://example.com or http://localhost:4173"
            value={newOrigin}
            onChange={(e) => setNewOrigin(e.target.value)}
          />
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5 }}>
            <input type="checkbox" checked={newHttpOptIn} onChange={(e) => setNewHttpOptIn(e.target.checked)} />
            Allow (HTTP opt-in)
          </label>
          <button className="ff-btn ff-btn-sm" onClick={handleAddOriginRule}>
            <Plus size={13} /> Add rule
          </button>
        </div>
        {originEntries.length > 0 && (
          <table className="opt-table">
            <thead>
              <tr>
                <th>Origin</th>
                <th>Mode</th>
                <th>HTTP opt-in</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {originEntries.map(([orig, rule]) => (
                <tr key={orig}>
                  <td>{orig}</td>
                  <td>
                    <span className={`ff-badge ${rule.mode === 'pause' ? 'ff-badge-warn' : 'ff-badge-success'}`}>
                      {rule.mode}
                    </span>
                  </td>
                  <td>{rule.allowHttp ? 'Allowed' : '—'}</td>
                  <td>
                    <button
                      className="ff-btn ff-btn-danger ff-btn-sm"
                      onClick={async () => {
                        await sendAdminMessage({
                          type: 'admin:set-origin-rule',
                          origin: orig,
                          rule: { mode: 'inherit', allowHttp: false },
                        });
                        await onRefresh();
                      }}
                    >
                      <Trash2 size={12} /> Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="opt-card">
        <h3>Approved Embedded Third-Party Frames ({settings.frameApprovals.length})</h3>
        <p className="opt-card-desc">
          Same-origin frames work automatically. Third-party embedded frames require pairing with their top-level origin.
        </p>
        <div className="opt-grid-2" style={{ marginBottom: 10 }}>
          <input className="ff-input" placeholder="Top origin (https://company.example)" value={topOrigin} onChange={(e) => setTopOrigin(e.target.value)} />
          <input className="ff-input" placeholder="Frame origin (https://ats.example)" value={frameOrigin} onChange={(e) => setFrameOrigin(e.target.value)} />
        </div>
        <button className="ff-btn ff-btn-sm" onClick={handleAddFrameApproval}>
          <Plus size={13} /> Approve frame pair
        </button>

        {settings.frameApprovals.length > 0 && (
          <table className="opt-table" style={{ marginTop: 10 }}>
            <thead>
              <tr>
                <th>Top Origin</th>
                <th>Embedded Frame Origin</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {settings.frameApprovals.map((f) => (
                <tr key={`${f.topOrigin}|${f.frameOrigin}`}>
                  <td>{f.topOrigin}</td>
                  <td>{f.frameOrigin}</td>
                  <td>
                    <button
                      className="ff-btn ff-btn-danger ff-btn-sm"
                      onClick={async () => {
                        await sendAdminMessage({
                          type: 'admin:set-frame-approval',
                          topOrigin: f.topOrigin,
                          frameOrigin: f.frameOrigin,
                          approved: false,
                        });
                        await onRefresh();
                      }}
                    >
                      Revoke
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
