import { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  BookMarked,
  History,
  Link2,
  Shield,
  Sparkles,
  UserCircle2,
} from 'lucide-react';
import { sendAdminMessage, type FullExtensionState } from '../../lib/ui/rpc';
import { AnswersPanel } from './components/AnswersPanel';
import { BackupPanel } from './components/BackupPanel';
import { HistoryPanel } from './components/HistoryPanel';
import { MappingsPanel } from './components/MappingsPanel';
import { OnboardingPanel } from './components/OnboardingPanel';
import { ProfilePanel } from './components/ProfilePanel';
import { RulesPanel } from './components/RulesPanel';

type TabKey = 'onboarding' | 'profile' | 'answers' | 'mappings' | 'rules' | 'history' | 'backup';

const VALID_TABS: readonly TabKey[] = [
  'onboarding',
  'profile',
  'answers',
  'mappings',
  'rules',
  'history',
  'backup',
];

function readHashTab(): TabKey | null {
  const raw = window.location.hash.replace(/^#/, '').trim();
  return VALID_TABS.includes(raw as TabKey) ? (raw as TabKey) : null;
}

export default function App() {
  const [state, setState] = useState<FullExtensionState | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>(() => readHashTab() ?? 'onboarding');
  const [toast, setToast] = useState<{ kind: 'success' | 'warn' | 'danger' | 'info'; text: string } | null>(null);

  const notify = useCallback((kind: 'success' | 'warn' | 'danger' | 'info', text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  }, []);

  const refresh = useCallback(async () => {
    const res = await sendAdminMessage<FullExtensionState>({ type: 'admin:get-state' });
    if (res?.ok) {
      setState(res);
      if (!readHashTab() && res.settings.onboardingCompleted) {
        setActiveTab((prev) => (prev === 'onboarding' ? 'profile' : prev));
      }
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    sendAdminMessage<FullExtensionState>({ type: 'admin:get-state' })
      .then((res) => {
        if (cancelled || !res?.ok) return;
        setState(res);
        if (!readHashTab() && res.settings.onboardingCompleted) {
          setActiveTab((prev) => (prev === 'onboarding' ? 'profile' : prev));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!state) return;
    if (window.location.hash !== `#${activeTab}`) {
      window.history.replaceState(null, '', `#${activeTab}`);
    }
  }, [activeTab, state]);

  const navigate = (tab: string) => {
    if (!VALID_TABS.includes(tab as TabKey)) return;
    setActiveTab(tab as TabKey);
  };

  if (!state) {
    return (
      <div style={{ padding: 48, textAlign: 'center', color: 'var(--ff-text-subtle)' }}>
        Loading Form Filler workspace…
      </div>
    );
  }

  const navItems: Array<{ key: TabKey; label: string; icon: typeof UserCircle2; count?: number }> = [
    { key: 'onboarding', label: 'Setup & Privacy', icon: Sparkles },
    { key: 'profile', label: 'Profile', icon: UserCircle2 },
    { key: 'answers', label: 'Learned Answers', icon: BookMarked, count: state.answers.length },
    { key: 'mappings', label: 'Custom Mappings', icon: Link2, count: state.mappings.length },
    { key: 'rules', label: 'Rules & Access', icon: Shield },
    { key: 'history', label: 'History & Undo', icon: History, count: state.history.length },
    { key: 'backup', label: 'Backup & Restore', icon: Archive },
  ];

  return (
    <div className="opt-layout">
      <aside className="opt-sidebar" aria-label="Settings navigation">
        <div className="opt-brand">
          <img src="/icon/96.png" alt="Form Filler" />
          <div>
            <h1>Form Filler</h1>
            <p>v1.0.0 • Local-only</p>
          </div>
        </div>

        <nav className="opt-nav">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                className={`opt-nav-btn ${activeTab === item.key ? 'active' : ''}`}
                onClick={() => navigate(item.key)}
                aria-current={activeTab === item.key ? 'page' : undefined}
              >
                <Icon size={16} aria-hidden="true" />
                <span style={{ flex: 1 }}>{item.label}</span>
                {typeof item.count === 'number' && item.count > 0 && (
                  <span className="ff-badge ff-badge-neutral">{item.count}</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="opt-sidebar-footer">
          <span className={`ff-badge ${state.settings.masterEnabled ? 'ff-badge-success' : 'ff-badge-neutral'}`}>
            {state.settings.masterEnabled ? 'Autofill Active' : 'Autofill Paused'}
          </span>
          <p style={{ margin: '8px 0 0' }}>No network requests. No auto-submit.</p>
        </div>
      </aside>

      <main className="opt-main">
        {activeTab === 'onboarding' && (
          <OnboardingPanel
            settings={state.settings}
            grants={state.grants}
            onRefresh={refresh}
            onNavigate={navigate}
            onNotify={notify}
          />
        )}
        {activeTab === 'profile' && (
          <ProfilePanel
            key={state.profile.updatedAt}
            initialProfile={state.profile}
            onSaved={(p) => setState((prev) => (prev ? { ...prev, profile: p } : prev))}
            onNotify={notify}
          />
        )}
        {activeTab === 'answers' && (
          <AnswersPanel answers={state.answers} onRefresh={refresh} onNotify={notify} />
        )}
        {activeTab === 'mappings' && (
          <MappingsPanel mappings={state.mappings} onRefresh={refresh} onNotify={notify} />
        )}
        {activeTab === 'rules' && (
          <RulesPanel settings={state.settings} grants={state.grants} onRefresh={refresh} onNotify={notify} />
        )}
        {activeTab === 'history' && (
          <HistoryPanel history={state.history} onRefresh={refresh} onNotify={notify} />
        )}
        {activeTab === 'backup' && <BackupPanel onRefresh={refresh} onNotify={notify} />}
      </main>

      {toast && (
        <div className={`opt-toast ff-alert ff-alert-${toast.kind}`} role="status">
          <span>{toast.text}</span>
        </div>
      )}
    </div>
  );
}
