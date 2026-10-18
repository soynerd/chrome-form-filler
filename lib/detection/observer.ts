import { LIMITS } from '../shared/constants';

export interface FormObserverCallbacks {
  onRescanNeeded: (reason: 'mutation' | 'scroll' | 'visibility' | 'navigation') => void;
  isIgnoringMutations: () => boolean;
}

export class FormObserver {
  private observers: MutationObserver[] = [];
  private observedRoots = new WeakSet<Node>();
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private scrollTimer: ReturnType<typeof setTimeout> | null = null;
  private lastHref = '';
  private active = false;
  private callbacks: FormObserverCallbacks;

  private readonly handleVisibility = () => {
    if (!this.active || document.visibilityState !== 'visible') return;
    this.scheduleRescan('visibility');
  };

  private readonly handleScroll = () => {
    if (!this.active) return;
    if (this.scrollTimer) clearTimeout(this.scrollTimer);
    this.scrollTimer = setTimeout(() => {
      this.scrollTimer = null;
      if (this.active) this.callbacks.onRescanNeeded('scroll');
    }, 220);
  };

  private readonly handleNavigation = () => {
    if (!this.active) return;
    this.lastHref = window.location.href;
    this.scheduleRescan('navigation');
  };

  constructor(callbacks: FormObserverCallbacks) {
    this.callbacks = callbacks;
  }

  start(extraShadowRoots: ShadowRoot[] = []): void {
    if (this.active) {
      this.observeShadowRoots(extraShadowRoots);
      return;
    }
    this.active = true;
    this.lastHref = window.location.href;

    const target = document.body ?? document.documentElement;
    if (target) {
      this.attachObserver(target);
    }
    this.observeShadowRoots(extraShadowRoots);

    document.addEventListener('visibilitychange', this.handleVisibility, { passive: true });
    window.addEventListener('scroll', this.handleScroll, { passive: true, capture: true });
    window.addEventListener('popstate', this.handleNavigation, { passive: true });
    window.addEventListener('hashchange', this.handleNavigation, { passive: true });
  }

  observeShadowRoots(roots: ShadowRoot[]): void {
    if (!this.active) return;
    for (const root of roots) {
      this.attachObserver(root);
    }
  }

  private attachObserver(node: Node): void {
    if (this.observedRoots.has(node)) return;
    this.observedRoots.add(node);

    const mo = new MutationObserver((records) => {
      if (!this.active || this.callbacks.isIgnoringMutations()) return;

      // Detect SPA route change triggered alongside DOM updates
      if (window.location.href !== this.lastHref) {
        this.lastHref = window.location.href;
        this.scheduleRescan('navigation');
        return;
      }

      // Only trigger rescan on meaningful structural or control attribute changes
      const relevant = records.some((r) => {
        if (r.type === 'childList') {
          return r.addedNodes.length > 0 || r.removedNodes.length > 0;
        }
        if (r.type === 'attributes') {
          return ['hidden', 'class', 'style', 'disabled', 'aria-hidden', 'open', 'inert'].includes(
            r.attributeName ?? '',
          );
        }
        return false;
      });

      if (relevant) {
        this.scheduleRescan('mutation');
      }
    });

    mo.observe(node, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['hidden', 'class', 'style', 'disabled', 'aria-hidden', 'open', 'inert'],
    });
    this.observers.push(mo);
  }

  private scheduleRescan(reason: 'mutation' | 'scroll' | 'visibility' | 'navigation'): void {
    if (!this.active) return;
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      if (this.active) this.callbacks.onRescanNeeded(reason);
    }, LIMITS.MUTATION_DEBOUNCE_MS);
  }

  stop(): void {
    this.active = false;
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.scrollTimer) {
      clearTimeout(this.scrollTimer);
      this.scrollTimer = null;
    }
    for (const mo of this.observers) {
      mo.disconnect();
    }
    this.observers = [];
    this.observedRoots = new WeakSet<Node>();

    document.removeEventListener('visibilitychange', this.handleVisibility);
    window.removeEventListener('scroll', this.handleScroll, true);
    window.removeEventListener('popstate', this.handleNavigation);
    window.removeEventListener('hashchange', this.handleNavigation);
  }
}
