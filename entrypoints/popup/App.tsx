import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Globe,
  Lock,
  Save,
  Settings as SettingsIcon,
  ShieldAlert,
  Sparkles,
  Undo2,
  Zap,
} from 'lucide-react';
import { originToMatchPattern, parseOriginInfo } from '../../lib/shared/origin';
import type { ReviewItem, SitePolicyStatus } from '../../lib/shared/schemas';
import {
  requestHostPermission,
  sendAdminMessage,
  sendTabMessage,
  type SiteStatusResponse,
  type TabStatusSnapshot,
} from '../../lib/ui/rpc';

interface PendingSaveCandidate {
  fieldId: string;
  label: string;
  sectionHint: string;
  valuePreview: string;
}

function badgeForStatus(status: SitePolicyStatus['status']): {
  label: string;
  cls: string;
} {
  switch (status) {
    case 'enabled':
      return { label: 'Active', cls: 'ff-badge-success' };
    case 'paused-global':
      return { label: 'Paused', cls: 'ff-badge-neutral' };
    case 'paused-site':
      return { label: 'Site paused', cls: 'ff-badge-warn' };
    case 'permission-needed':
      return { label: 'Access needed', cls: 'ff-badge-warn' };
    case 'http-opt-in-needed':
      return { label: 'HTTP opt-in', cls: 'ff-badge-warn' };
    case 'onboarding-needed':
      return { label: 'Setup needed', cls: 'ff-badge-info' };
    case 'frame-approval-needed':
      return { label: 'Frame blocked', cls: 'ff-badge-warn' };
    case 'blocked-url':
      return { label: 'Blocked', cls: 'ff-badge-danger' };
  }
}

export default function App() {
  const [tabId, setTabId] = useState<number | null>(null);
  const [policy, setPolicy] = useState<SitePolicyStatus | null>(null);
  const [stats, setStats] = useState<TabStatusSnapshot>({
    filledCount: 0,
    skippedCount: 0,
    pendingEditCount: 0,
    lastSavedCount: 0,
    updatedAt: 0,
  });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'info' | 'warn' | 'success' | 'danger'; text: string } | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewItems, setReviewItems] = useState<ReviewItem[]>([]);
  const [saveOpen, setSaveOpen] = useState(false);
  const [pendingCandidates, setPendingCandidates] = useState<PendingSaveCandidate[]>([]);
  const [selectedSaveIds, setSelectedSaveIds] = useState<Set<string>>(new Set());

  const loadState = useCallback(async () => {
    try {
      const [activeTab] = await browser.tabs.query({ active: true, currentWindow: true });
      const activeId = typeof activeTab?.id === 'number' ? activeTab.id : null;
      const activeUrl = activeTab?.url ?? '';
      setTabId(activeId);

      const res = await sendAdminMessage<SiteStatusResponse>({
        type: 'admin:get-site-status',
        url: activeUrl,
        tabId: activeId ?? undefined,
      });
      if (res?.ok) {
        setPolicy(res.policy);
        setStats(res.tabStatus);
      }
    } catch {
      setNotice({ kind: 'danger', text: 'Could not reach extension background context.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [activeTab] = await browser.tabs.query({ active: true, currentWindow: true });
        const activeId = typeof activeTab?.id === 'number' ? activeTab.id : null;
        const activeUrl = activeTab?.url ?? '';
        if (!cancelled) setTabId(activeId);

        const res = await sendAdminMessage<SiteStatusResponse>({
          type: 'admin:get-site-status',
          url: activeUrl,
          tabId: activeId ?? undefined,
        });
        if (!cancelled && res?.ok) {
          setPolicy(res.policy);
          setStats(res.tabStatus);
        }
      } catch {
        if (!cancelled) {
          setNotice({ kind: 'danger', text: 'Could not reach extension background context.' });
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleToggleMaster = async (checked: boolean) => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await sendAdminMessage<{ ok: boolean; syncResult?: { needsReload?: boolean } }>({
        type: 'admin:update-settings',
        patch: { masterEnabled: checked },
      });
      if (res?.syncResult?.needsReload) {
        setNotice({ kind: 'warn', text: 'Reload open tabs to apply content script changes.' });
      }
      await loadState();
    } finally {
      setBusy(false);
    }
  };

  const handleToggleSitePause = async (paused: boolean) => {
    if (!policy?.origin) return;
    setBusy(true);
    setNotice(null);
    try {
      await sendAdminMessage({
        type: 'admin:set-origin-rule',
        origin: policy.origin,
        rule: { mode: paused ? 'pause' : 'inherit' },
      });
      await loadState();
    } finally {
      setBusy(false);
    }
  };

  const handleAllowHttp = async () => {
    if (!policy?.origin) return;
    setBusy(true);
    setNotice(null);
    try {
      const pattern = originToMatchPattern(policy.origin);
      if (pattern && !policy.hasHostPermission) {
        const granted = await requestHostPermission([pattern]);
        if (!granted) {
          setNotice({ kind: 'warn', text: 'Host permission was not granted.' });
          return;
        }
        await sendAdminMessage({ type: 'admin:sync-permissions', injectOpenTabs: true });
      }
      await sendAdminMessage({
        type: 'admin:set-origin-rule',
        origin: policy.origin,
        rule: { allowHttp: true, mode: 'allow' },
      });
      setNotice({ kind: 'success', text: 'Opted in for this HTTP origin.' });
      await loadState();
    } finally {
      setBusy(false);
    }
  };

  const handleGrantAccess = async () => {
    if (!policy?.origin) return;
    const info = parseOriginInfo(policy.origin);
    const pattern = info.protocol === 'https:' ? 'https://*/*' : info.matchPattern;
    setBusy(true);
    setNotice(null);
    try {
      const granted = await requestHostPermission([pattern]);
      if (!granted) {
        setNotice({ kind: 'warn', text: 'Access request was declined.' });
        return;
      }
      await sendAdminMessage({ type: 'admin:sync-permissions', injectOpenTabs: true });
      setNotice({ kind: 'success', text: 'Access granted! Open tabs are ready.' });
      await loadState();
    } finally {
      setBusy(false);
    }
  };

  const handleFillNow = async () => {
    if (tabId === null) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await sendTabMessage<{
        ok: boolean;
        filled?: number;
        skipped?: number;
        review?: ReviewItem[];
      }>(tabId, { type: 'tab:fill-now' });
      if (res?.ok) {
        setStats((prev) => ({
          ...prev,
          filledCount: res.filled ?? prev.filledCount,
          skippedCount: res.skipped ?? prev.skippedCount,
        }));
        if (res.review) setReviewItems(res.review);
        setNotice({
          kind: 'success',
          text: `Filled ${res.filled ?? 0} field(s); skipped ${res.skipped ?? 0}.`,
        });
      }
    } catch {
      setNotice({
        kind: 'warn',
        text: 'Content script not active on this tab yet. Grant access or reload the page.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleReview = async () => {
    if (reviewOpen) {
      setReviewOpen(false);
      return;
    }
    if (tabId === null) return;
    try {
      const res = await sendTabMessage<{ ok: boolean; review?: ReviewItem[] }>(tabId, {
        type: 'tab:get-review',
      });
      if (res?.ok && res.review) {
        setReviewItems(res.review);
        setReviewOpen(true);
        setSaveOpen(false);
      }
    } catch {
      setNotice({ kind: 'warn', text: 'Reload this page or grant access to inspect fields.' });
    }
  };

  const handleUndoFill = async () => {
    if (tabId === null) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await sendTabMessage<{ ok: boolean; reverted?: number; skipped?: number }>(tabId, {
        type: 'tab:undo-fill',
      });
      if (res?.ok) {
        setNotice({
          kind: 'info',
          text: `Reverted ${res.reverted ?? 0} field(s); kept ${res.skipped ?? 0} edited value(s).`,
        });
      }
    } catch {
      setNotice({ kind: 'warn', text: 'Nothing to undo on this tab.' });
    } finally {
      setBusy(false);
    }
  };

  const handleUndoSavedBatch = async () => {
    if (!stats.lastSavedBatchId) return;
    setBusy(true);
    try {
      const res = await sendAdminMessage<{ ok: boolean; reverted?: number }>({
        type: 'admin:undo-batch',
        batchId: stats.lastSavedBatchId,
      });
      if (res?.ok) {
        setStats((prev) => ({ ...prev, lastSavedCount: 0, lastSavedBatchId: undefined }));
        setNotice({ kind: 'info', text: `Undid ${res.reverted ?? 0} saved learning update(s).` });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleOpenPendingSaves = async () => {
    if (saveOpen) {
      setSaveOpen(false);
      return;
    }
    if (tabId === null) return;
    try {
      const res = await sendTabMessage<{ ok: boolean; candidates?: PendingSaveCandidate[] }>(tabId, {
        type: 'tab:get-pending-saves',
      });
      if (res?.ok) {
        const list = res.candidates ?? [];
        setPendingCandidates(list);
        setSelectedSaveIds(new Set(list.map((c) => c.fieldId)));
        setSaveOpen(true);
        setReviewOpen(false);
      }
    } catch {
      setNotice({ kind: 'warn', text: 'No pending edits found on this page.' });
    }
  };

  const handleCommitManualSave = async () => {
    if (tabId === null || selectedSaveIds.size === 0) return;
    setBusy(true);
    try {
      const res = await sendTabMessage<{ ok: boolean; savedCount?: number; batchId?: string }>(tabId, {
        type: 'tab:save-selected-answers',
        fieldIds: [...selectedSaveIds],
      });
      if (res?.ok) {
        setSaveOpen(false);
        setPendingCandidates([]);
        setStats((prev) => ({
          ...prev,
          lastSavedCount: res.savedCount ?? 0,
          lastSavedBatchId: res.batchId,
          pendingEditCount: Math.max(0, prev.pendingEditCount - (res.savedCount ?? 0)),
        }));
        setNotice({ kind: 'success', text: `Saved ${res.savedCount ?? 0} selected answer(s).` });
      }
    } finally {
      setBusy(false);
    }
  };

  const openOptions = async (section?: string) => {
    await sendAdminMessage({ type: 'admin:open-options', section });
    window.close();
  };

  if (loading) {
    return (
      <div className="popup-shell">
        <p style={{ margin: '24px 0', textAlign: 'center', color: 'var(--ff-text-subtle)' }}>
          Loading Form Filler…
        </p>
      </div>
    );
  }

  const badge = badgeForStatus(policy?.status ?? 'blocked-url');
  const isBlocked = policy?.status === 'blocked-url';
  const showOriginToggle = Boolean(policy?.origin && !isBlocked);

  return (
    <div className="popup-shell">
      <header className="popup-header">
        <div className="popup-brand">
          <img className="popup-brand-icon" src="/icon/48.png" alt="Form Filler" />
          <div>
            <h1 className="popup-title">Form Filler</h1>
            <p className="popup-subtitle">Local-only • Self-learning</p>
          </div>
        </div>
        <span className={`ff-badge ${badge.cls}`} data-testid="popup-status-badge">
          <span className="status-dot" />
          {badge.label}
        </span>
      </header>

      <section className="popup-card">
        <div className="origin-row">
          <div className="origin-text" title={policy?.origin || 'Protected page'}>
            {policy?.protocol === 'https' ? (
              <Lock size={14} color="var(--ff-success)" aria-hidden="true" />
            ) : policy?.protocol === 'http' ? (
              <AlertTriangle size={14} color="var(--ff-warn)" aria-hidden="true" />
            ) : (
              <ShieldAlert size={14} color="var(--ff-danger)" aria-hidden="true" />
            )}
            <span data-testid="popup-origin">{policy?.origin || 'Protected browser page'}</span>
          </div>
          {policy?.protocol === 'http' && (
            <span className="ff-badge ff-badge-warn">{policy.isLocalhost ? 'Local HTTP' : 'HTTP'}</span>
          )}
        </div>

        <div className="switch-row">
          <div className="switch-row-label">
            <span>Autofill everywhere</span>
            <small>{policy?.masterEnabled ? 'Filling & learning follow site rules' : 'Paused on all sites'}</small>
          </div>
          <label className="ff-switch">
            <input
              type="checkbox"
              data-testid="toggle-master"
              checked={Boolean(policy?.masterEnabled)}
              disabled={busy || !policy?.onboardingCompleted}
              onChange={(e) => handleToggleMaster(e.target.checked)}
              aria-label="Toggle autofill everywhere"
            />
            <span className="ff-switch-track" />
          </label>
        </div>

        {showOriginToggle && (
          <div className="switch-row">
            <div className="switch-row-label">
              <span>Active on this site</span>
              <small>{policy?.sitePaused ? 'Filling & learning paused here' : 'Follows global switch'}</small>
            </div>
            <label className="ff-switch">
              <input
                type="checkbox"
                data-testid="toggle-site"
                checked={!policy?.sitePaused}
                disabled={busy}
                onChange={(e) => handleToggleSitePause(!e.target.checked)}
                aria-label="Toggle autofill on this site"
              />
              <span className="ff-switch-track" />
            </label>
          </div>
        )}
      </section>

      {policy && !policy.onboardingCompleted && (
        <div className="ff-alert ff-alert-info">
          <Sparkles size={16} style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <strong>Finish setup</strong> to review local privacy boundaries, add your profile, and enable autofill.
            <div style={{ marginTop: 8 }}>
              <button className="ff-btn ff-btn-primary ff-btn-sm" onClick={() => openOptions('onboarding')}>
                Open setup
              </button>
            </div>
          </div>
        </div>
      )}

      {policy?.status === 'permission-needed' && (
        <div className="ff-alert ff-alert-warn">
          <Globe size={16} style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            {policy.reason}
            <div style={{ marginTop: 8 }}>
              <button className="ff-btn ff-btn-primary ff-btn-sm" disabled={busy} onClick={handleGrantAccess}>
                Grant site access
              </button>
            </div>
          </div>
        </div>
      )}

      {policy?.status === 'http-opt-in-needed' && (
        <div className="ff-alert ff-alert-warn">
          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            {policy.reason}
            <div style={{ marginTop: 8 }}>
              <button className="ff-btn ff-btn-primary ff-btn-sm" disabled={busy} onClick={handleAllowHttp}>
                Allow this HTTP origin
              </button>
            </div>
          </div>
        </div>
      )}

      {policy?.status === 'frame-approval-needed' && (
        <div className="ff-alert ff-alert-warn">
          <ShieldAlert size={16} style={{ flexShrink: 0, marginTop: 2 }} />
          <div>{policy.reason}</div>
        </div>
      )}

      {stats.lastSavedCount > 0 && stats.lastSavedBatchId && (
        <div className="ff-alert ff-alert-success">
          <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: 2 }} />
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span>Learned {stats.lastSavedCount} submitted answer(s).</span>
            <button className="ff-btn ff-btn-sm" disabled={busy} onClick={handleUndoSavedBatch}>
              <Undo2 size={12} /> Undo
            </button>
          </div>
        </div>
      )}

      {notice && (
        <div className={`ff-alert ff-alert-${notice.kind}`} role="status">
          <span>{notice.text}</span>
        </div>
      )}

      <div className="stats-grid">
        <div className="stat-tile">
          <div className="stat-value" data-testid="stat-filled">{stats.filledCount}</div>
          <div className="stat-label">Filled</div>
        </div>
        <div className="stat-tile">
          <div className="stat-value" data-testid="stat-skipped">{stats.skippedCount}</div>
          <div className="stat-label">Skipped</div>
        </div>
        <div className="stat-tile">
          <div className="stat-value" data-testid="stat-pending">{stats.pendingEditCount}</div>
          <div className="stat-label">Pending</div>
        </div>
      </div>

      <div className="actions-grid">
        <button
          className="ff-btn ff-btn-primary"
          disabled={busy || !policy?.canFill}
          onClick={handleFillNow}
          data-testid="btn-fill-now"
        >
          <Zap size={14} /> Fill now
        </button>
        <button
          className="ff-btn"
          disabled={busy || isBlocked}
          onClick={handleToggleReview}
          data-testid="btn-review"
        >
          <ClipboardList size={14} /> {reviewOpen ? 'Hide review' : 'Review'}
        </button>
        <button
          className="ff-btn"
          disabled={busy || isBlocked}
          onClick={handleOpenPendingSaves}
          data-testid="btn-save-selected"
        >
          <Save size={14} /> Save answers
        </button>
        <button
          className="ff-btn"
          disabled={busy || isBlocked}
          onClick={handleUndoFill}
          data-testid="btn-undo-fill"
        >
          <Undo2 size={14} /> Undo fill
        </button>
      </div>

      {reviewOpen && (
        <section className="popup-card" aria-label="Field review">
          <div className="origin-row">
            <strong style={{ fontSize: 12.5 }}>Detected fields ({reviewItems.length})</strong>
            <button className="ff-btn ff-btn-ghost ff-btn-sm" onClick={() => openOptions('mappings')}>
              Manage mappings
            </button>
          </div>
          {reviewItems.length === 0 ? (
            <p style={{ margin: 0, fontSize: 12, color: 'var(--ff-text-subtle)' }}>
              No eligible form fields detected on this page.
            </p>
          ) : (
            <div className="review-panel">
              {reviewItems.map((item) => (
                <div key={item.fieldId} className="review-item">
                  <div className="review-item-head">
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {item.label}
                    </span>
                    <span
                      className={`ff-badge ${
                        item.status === 'filled'
                          ? 'ff-badge-success'
                          : item.status === 'protected'
                            ? 'ff-badge-info'
                            : item.status === 'deferred'
                              ? 'ff-badge-warn'
                              : 'ff-badge-neutral'
                      }`}
                    >
                      {item.status}
                    </span>
                  </div>
                  <div className="review-item-reason">
                    {item.score > 0 ? `Score ${item.score} • ` : ''}
                    {item.reason}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {saveOpen && (
        <section className="popup-card" aria-label="Save selected answers">
          <strong style={{ fontSize: 12.5 }}>Save selected answers</strong>
          {pendingCandidates.length === 0 ? (
            <p style={{ margin: 0, fontSize: 12, color: 'var(--ff-text-subtle)' }}>
              No eligible manually edited fields waiting to be saved.
            </p>
          ) : (
            <>
              <div className="review-panel">
                {pendingCandidates.map((c) => (
                  <label key={c.fieldId} className="save-candidate">
                    <input
                      type="checkbox"
                      checked={selectedSaveIds.has(c.fieldId)}
                      onChange={(e) => {
                        const next = new Set(selectedSaveIds);
                        if (e.target.checked) next.add(c.fieldId);
                        else next.delete(c.fieldId);
                        setSelectedSaveIds(next);
                      }}
                    />
                    <span>
                      <strong>{c.label}</strong>
                      <span className="save-candidate-val">{c.valuePreview}</span>
                    </span>
                  </label>
                ))}
              </div>
              <button
                className="ff-btn ff-btn-primary ff-btn-sm"
                disabled={busy || selectedSaveIds.size === 0}
                onClick={handleCommitManualSave}
              >
                Save {selectedSaveIds.size} selected
              </button>
            </>
          )}
        </section>
      )}

      <footer className="popup-footer">
        <span>Never submits or uploads files</span>
        <button className="ff-btn ff-btn-ghost ff-btn-sm" onClick={() => openOptions('profile')}>
          <SettingsIcon size={13} /> Settings
        </button>
      </footer>
    </div>
  );
}
