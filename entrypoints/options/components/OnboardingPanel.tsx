import { useState } from 'react';
import { CheckCircle2, Globe, Lock, ShieldCheck, Sparkles } from 'lucide-react';
import type { Settings } from '../../../lib/shared/schemas';
import {
  requestHostPermission,
  sendAdminMessage,
  type GrantedOriginsSummary,
} from '../../../lib/ui/rpc';

interface Props {
  settings: Settings;
  grants: GrantedOriginsSummary;
  onRefresh: () => Promise<void>;
  onNavigate: (tab: string) => void;
  onNotify: (kind: 'success' | 'warn' | 'danger' | 'info', text: string) => void;
}

export function OnboardingPanel({ settings, grants, onRefresh, onNavigate, onNotify }: Props) {
  const [busy, setBusy] = useState(false);

  const handleGrantHttps = async () => {
    setBusy(true);
    try {
      const ok = await requestHostPermission(['https://*/*']);
      if (!ok) {
        onNotify('warn', 'HTTPS site access was declined. You can grant individual sites later.');
        return;
      }
      await sendAdminMessage({ type: 'admin:sync-permissions', injectOpenTabs: true });
      onNotify('success', 'HTTPS site access granted.');
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleGrantHttpAndHttps = async () => {
    setBusy(true);
    try {
      const ok = await requestHostPermission(['https://*/*', 'http://*/*']);
      if (!ok) {
        onNotify('warn', 'Site access request was declined.');
        return;
      }
      await sendAdminMessage({ type: 'admin:sync-permissions', injectOpenTabs: true });
      onNotify('success', 'Access granted. Plain HTTP sites still require per-origin opt-in.');
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleCompleteOnboarding = async (enableNow: boolean) => {
    setBusy(true);
    try {
      const res = await sendAdminMessage<{ ok: boolean; error?: string }>({
        type: 'admin:update-settings',
        patch: {
          onboardingCompleted: true,
          masterEnabled: enableNow,
        },
        expectedRevision: settings.revision,
      });
      if (!res?.ok) {
        onNotify('danger', res?.error ?? 'Failed to save setup state.');
        return;
      }
      await onRefresh();
      onNotify(
        'success',
        enableNow
          ? 'Setup complete — Form Filler is active on permitted sites.'
          : 'Setup complete — Form Filler is paused until you enable it.',
      );
      onNavigate('profile');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="opt-page-header">
        <div>
          <h2>Welcome to Form Filler</h2>
          <p>Review local storage, site access, and privacy boundaries before enabling autofill.</p>
        </div>
        {settings.onboardingCompleted && (
          <span className="ff-badge ff-badge-success">
            <CheckCircle2 size={13} /> Setup complete
          </span>
        )}
      </div>

      <div className="opt-hero">
        <h3>One reusable profile, zero cloud sync, full user control</h3>
        <p style={{ margin: 0, color: 'var(--ff-text-muted)', fontSize: 13.5 }}>
          Form Filler discovers form fields as they appear, fills confident matches, and learns
          eligible manually entered answers after submission. It never submits forms, advances steps,
          uploads files, accepts terms, or sends your data anywhere.
        </p>
        <div className="opt-pillars">
          <div className="opt-pillar">
            <strong>
              <Lock size={14} style={{ verticalAlign: 'middle', marginRight: 4 }} /> Local device storage
            </strong>
            Records stay in your browser profile IndexedDB and rely on device security. Only
            exported backup files are encrypted with your passphrase.
          </div>
          <div className="opt-pillar">
            <strong>
              <Globe size={14} style={{ verticalAlign: 'middle', marginRight: 4 }} /> Page read notice
            </strong>
            A website can read field values as soon as they are filled, even before you submit the
            form. Pause any site anytime from the popup.
          </div>
          <div className="opt-pillar">
            <strong>
              <ShieldCheck size={14} style={{ verticalAlign: 'middle', marginRight: 4 }} /> Sensitive guard
            </strong>
            Passwords, OTPs, payment cards, government IDs, health, demographics, sponsorship,
            salary, consent checkboxes, and essays are never filled or learned.
          </div>
        </div>
      </div>

      <div className="opt-card">
        <h3>1. Grant optional website access</h3>
        <p className="opt-card-desc">
          Automatic actions default to <strong>HTTPS</strong>. Plain HTTP origins (including{' '}
          <code>http://localhost</code> for development) require explicit per-origin opt-in.
        </p>
        <div className="opt-row-actions" style={{ marginBottom: 12 }}>
          <button className="ff-btn ff-btn-primary" disabled={busy} onClick={handleGrantHttps}>
            <Lock size={14} /> Grant HTTPS sites
          </button>
          <button className="ff-btn" disabled={busy} onClick={handleGrantHttpAndHttps}>
            <Globe size={14} /> Grant HTTP + HTTPS sites
          </button>
        </div>
        <div style={{ fontSize: 12.5, color: 'var(--ff-text-muted)' }}>
          Current grants:{' '}
          {grants.origins.length === 0 ? (
            <span className="ff-badge ff-badge-warn">None granted yet</span>
          ) : (
            grants.origins.map((o) => (
              <span key={o} className="ff-badge ff-badge-info" style={{ marginRight: 6 }}>
                {o}
              </span>
            ))
          )}
        </div>
      </div>

      <div className="opt-card">
        <h3>2. Set up your profile & choose initial mode</h3>
        <p className="opt-card-desc">
          Add contact details, education, and employment in the Profile tab. You can turn autofill
          on right now or leave it paused while reviewing.
        </p>
        <div className="opt-row-actions">
          <button
            className="ff-btn ff-btn-primary"
            disabled={busy}
            onClick={() => handleCompleteOnboarding(true)}
            data-testid="btn-onboarding-enable"
          >
            <Sparkles size={14} /> Complete setup & enable autofill
          </button>
          <button
            className="ff-btn"
            disabled={busy}
            onClick={() => handleCompleteOnboarding(false)}
            data-testid="btn-onboarding-pause"
          >
            Complete setup (start paused)
          </button>
          <button className="ff-btn ff-btn-ghost" onClick={() => onNavigate('profile')}>
            Edit profile first
          </button>
        </div>
      </div>
    </div>
  );
}
