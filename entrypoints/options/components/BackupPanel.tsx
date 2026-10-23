import { useState, type ChangeEvent } from 'react';
import { Download, ShieldAlert, Trash2, Upload } from 'lucide-react';
import { sendAdminMessage, type BackupPreview } from '../../../lib/ui/rpc';

interface Props {
  onRefresh: () => Promise<void>;
  onNotify: (kind: 'success' | 'warn' | 'danger' | 'info', text: string) => void;
}

export function BackupPanel({ onRefresh, onNotify }: Props) {
  const [exportPass, setExportPass] = useState('');
  const [exportConfirm, setExportConfirm] = useState('');
  const [busy, setBusy] = useState(false);

  const [importJson, setImportJson] = useState('');
  const [importPass, setImportPass] = useState('');
  const [preview, setPreview] = useState<BackupPreview | null>(null);
  const [confirmDeleteStep, setConfirmDeleteStep] = useState(false);

  const handleExport = async () => {
    if (exportPass.length < 8) {
      onNotify('warn', 'Choose a passphrase of at least 8 characters.');
      return;
    }
    if (exportPass !== exportConfirm) {
      onNotify('warn', 'Passphrases do not match.');
      return;
    }
    setBusy(true);
    try {
      const res = await sendAdminMessage<{ ok: boolean; envelopeJson?: string; error?: string }>({
        type: 'admin:export-backup',
        passphrase: exportPass,
      });
      if (!res?.ok || !res.envelopeJson) {
        onNotify('danger', res?.error ?? 'Failed to export backup.');
        return;
      }
      const blob = new Blob([res.envelopeJson], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const stamp = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `form-filler-backup-${stamp}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setExportPass('');
      setExportConfirm('');
      onNotify('success', 'Encrypted backup downloaded.');
    } finally {
      setBusy(false);
    }
  };

  const handleFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      onNotify('danger', 'Backup file exceeds the 10 MB limit.');
      return;
    }
    const text = await file.text();
    setImportJson(text);
    setPreview(null);
  };

  const handlePreview = async () => {
    if (!importJson || !importPass) {
      onNotify('warn', 'Select a backup file and enter its passphrase.');
      return;
    }
    setBusy(true);
    try {
      const res = await sendAdminMessage<{ ok: boolean; preview?: BackupPreview; error?: string }>({
        type: 'admin:preview-backup',
        rawJson: importJson,
        passphrase: importPass,
      });
      if (!res?.ok || !res.preview) {
        setPreview(null);
        onNotify('danger', res?.error ?? 'Unable to decrypt backup.');
        return;
      }
      setPreview(res.preview);
      onNotify('info', 'Backup verified and decrypted. Review counts below before restoring.');
    } finally {
      setBusy(false);
    }
  };

  const handleApplyRestore = async () => {
    if (!preview || !importJson || !importPass) return;
    if (!window.confirm('Replace all local profile, answers, mappings, and rules with this backup?')) {
      return;
    }
    setBusy(true);
    try {
      const res = await sendAdminMessage<{ ok: boolean; error?: string }>({
        type: 'admin:apply-backup',
        rawJson: importJson,
        passphrase: importPass,
      });
      if (!res?.ok) {
        onNotify('danger', res?.error ?? 'Restore failed. Previous database is intact.');
        return;
      }
      setPreview(null);
      setImportJson('');
      setImportPass('');
      await onRefresh();
      onNotify('success', 'Backup restored. Autofill has been paused so you can review your data.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAll = async () => {
    if (!confirmDeleteStep) {
      setConfirmDeleteStep(true);
      return;
    }
    setBusy(true);
    try {
      await sendAdminMessage({ type: 'admin:clear-all-data' });
      setConfirmDeleteStep(false);
      await onRefresh();
      onNotify('info', 'All local profile data, answers, mappings, and history deleted.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="opt-page-header">
        <div>
          <h2>Encrypted Backup & Privacy</h2>
          <p>
            Export and restore portable encrypted archives using PBKDF2-SHA-256 (600,000 iterations)
            and AES-256-GCM with authenticated metadata.
          </p>
        </div>
      </div>

      <div className="opt-card">
        <h3>Export encrypted backup</h3>
        <p className="opt-card-desc">
          Includes profile, learned answers, custom mappings, and site rules. Excludes history,
          pending edits, and browser permission grants.
        </p>
        <div className="ff-alert ff-alert-warn" style={{ marginBottom: 12 }}>
          <ShieldAlert size={15} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>
            Your passphrase is never stored. <strong>Forgotten passphrases cannot be recovered.</strong>
          </span>
        </div>
        <div className="opt-grid-2">
          <div className="opt-field">
            <label htmlFor="bk-pass">Passphrase (min 8 chars)</label>
            <input id="bk-pass" type="password" className="ff-input" value={exportPass} onChange={(e) => setExportPass(e.target.value)} autoComplete="new-password" />
          </div>
          <div className="opt-field">
            <label htmlFor="bk-conf">Confirm passphrase</label>
            <input id="bk-conf" type="password" className="ff-input" value={exportConfirm} onChange={(e) => setExportConfirm(e.target.value)} autoComplete="new-password" />
          </div>
        </div>
        <div style={{ marginTop: 12 }}>
          <button className="ff-btn ff-btn-primary" disabled={busy} onClick={handleExport}>
            <Download size={14} /> Export encrypted file
          </button>
        </div>
      </div>

      <div className="opt-card">
        <h3>Restore encrypted backup</h3>
        <p className="opt-card-desc">
          Authenticates, decrypts, validates, and shows a count preview before replacing anything.
          Existing data stays untouched on wrong password or corruption. Autofill stays paused after
          restore.
        </p>
        <div className="opt-grid-2">
          <div className="opt-field">
            <label htmlFor="bk-file">Encrypted backup JSON</label>
            <input id="bk-file" type="file" accept="application/json,.json" className="ff-input" onChange={handleFileSelected} />
          </div>
          <div className="opt-field">
            <label htmlFor="bk-imp-pass">Backup passphrase</label>
            <input id="bk-imp-pass" type="password" className="ff-input" value={importPass} onChange={(e) => setImportPass(e.target.value)} autoComplete="off" />
          </div>
        </div>
        <div style={{ marginTop: 12 }}>
          <button className="ff-btn" disabled={busy || !importJson || !importPass} onClick={handlePreview}>
            <Upload size={14} /> Decrypt & preview
          </button>
        </div>

        {preview && (
          <div className="opt-subcard" style={{ marginTop: 14 }}>
            <strong style={{ fontSize: 13.5 }}>Verified backup preview</strong>
            <p style={{ margin: '6px 0 10px', fontSize: 12.5, color: 'var(--ff-text-muted)' }}>
              Exported: {new Date(preview.exportedAt).toLocaleString()} • Schema v{preview.schemaVersion}
            </p>
            <ul style={{ margin: '0 0 12px', paddingLeft: 18, fontSize: 13 }}>
              <li>Profile data: {preview.hasProfileData ? 'Included' : 'Empty'}</li>
              <li>Education entries: {preview.educationCount}</li>
              <li>Employment entries: {preview.employmentCount}</li>
              <li>Learned answers: {preview.answerCount}</li>
              <li>Custom mappings: {preview.mappingCount}</li>
              <li>Origin rules: {preview.originRuleCount} • Frame approvals: {preview.frameApprovalCount}</li>
              {preview.droppedSensitiveAnswers > 0 && (
                <li style={{ color: 'var(--ff-warn)' }}>
                  Excluded {preview.droppedSensitiveAnswers} sensitive-looking item(s) automatically.
                </li>
              )}
            </ul>
            <div className="opt-row-actions">
              <button className="ff-btn ff-btn-primary" disabled={busy} onClick={handleApplyRestore}>
                Confirm & replace local data
              </button>
              <button className="ff-btn" onClick={() => setPreview(null)}>
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="opt-card">
        <h3>Privacy Boundaries</h3>
        <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 13, color: 'var(--ff-text-muted)', lineHeight: 1.7 }}>
          <li>No backend, cloud sync, telemetry, analytics, remote AI, or extension-originated network requests.</li>
          <li>Never submits forms, advances steps, uploads files, accepts terms, or solves challenges.</li>
          <li>Never fills or learns passwords, OTPs, payment details, SSN/passport/IDs, health, demographics, immigration/sponsorship, salary, signatures, or essays.</li>
          <li>Local records rely on your browser profile and OS security; backup files are encrypted with AES-256-GCM.</li>
        </ul>
      </div>

      <div className="opt-card" style={{ borderColor: 'rgba(185, 28, 28, 0.3)' }}>
        <h3 style={{ color: 'var(--ff-danger)' }}>Danger Zone</h3>
        <p className="opt-card-desc">
          Permanently remove your profile, learned answers, custom mappings, history, and site rules from this browser.
        </p>
        <div className="opt-row-actions">
          <button className="ff-btn ff-btn-danger" disabled={busy} onClick={handleDeleteAll} data-testid="btn-delete-all">
            <Trash2 size={14} /> {confirmDeleteStep ? 'Click again to permanently delete all data' : 'Delete all local data'}
          </button>
          {confirmDeleteStep && (
            <button className="ff-btn" onClick={() => setConfirmDeleteStep(false)}>
              Cancel
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
