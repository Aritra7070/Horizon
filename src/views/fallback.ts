import type { User } from 'firebase/auth';
import { escapeHtml, formatDateRange } from '../lib/format';
import { brandMark, icon } from '../lib/icons';
import { setButtonBusy } from '../lib/ui';
import type { EventConfig } from '../types';
import { avatarHTML, brandHTML } from './chrome';
import type { ViewInstance } from './types';

export function renderSplash(root: HTMLElement, message = "Opening HORIZON '26"): void {
  document.body.dataset.view = 'loading';
  document.body.classList.remove('theme-dark');
  document.body.classList.remove('modal-open');
  root.innerHTML = `
    <div class="boot-splash" aria-live="polite">
      <span class="boot-mark">${brandMark(30, 2.3)}</span>
      <p>${escapeHtml(message)}</p>
      <span class="boot-bar" aria-hidden="true"><i></i></span>
    </div>
  `;
}

export interface SetupOptions {
  user: User;
  event: EventConfig;
  setupUnlocked: boolean;
  onUnlockSetup: () => void;
  onClaim: () => Promise<void>;
  onSignOut: () => void;
}

export function renderSetupView(root: HTMLElement, opts: SetupOptions): ViewInstance {
  const { user, event } = opts;
  document.body.dataset.view = 'setup';
  document.body.classList.remove('theme-dark');

  const name = user.displayName || user.email || 'Organizer';

  root.innerHTML = `
    <div class="setup-shell">
      <header class="setup-top">
        ${brandHTML(false)}
        <button type="button" class="btn btn-outline btn-sm" data-action="sign-out">
          ${icon('logout', 15)} Sign out
        </button>
      </header>
      <main class="setup-main">
        <div class="setup-panel">
          <p class="kicker"><span>${opts.setupUnlocked ? 'First-time setup' : 'Setup pending'}</span></p>
          <h1>${opts.setupUnlocked ? 'Claim the <em>organizer desk.</em>' : 'This event isn\'t <em>set up yet.</em>'}</h1>
          ${
            opts.setupUnlocked
              ? `
            <p class="setup-lede">
              You're one click away. Claiming access creates the event configuration and makes
              <strong>${escapeHtml(user.email ?? 'this account')}</strong> the first organizer. You can add more organizers later from Desk settings.
            </p>
            <div class="setup-account">
              ${avatarHTML(name, user.photoURL, 'md')}
              <div>
                <strong>${escapeHtml(name)}</strong>
                <span>${escapeHtml(user.email ?? '')}</span>
              </div>
              <span class="verified-pill">${icon('check', 13)} Google verified</span>
            </div>
            <div class="setup-preview">
              <div><span>Event</span><strong>${escapeHtml(event.name)}</strong></div>
              <div><span>Dates</span><strong>${escapeHtml(formatDateRange(event.start, event.end, event.timezone))}</strong></div>
              <div><span>Venue</span><strong>${escapeHtml(event.venue)}</strong></div>
            </div>
            <div class="setup-error" data-setup-error hidden></div>
            <button type="button" class="btn btn-orange btn-lg" data-action="claim" data-busy-label="Claiming access…">
              <span>Claim organizer access</span>${icon('arrow-right', 18)}
            </button>
            <p class="setup-fine">
              ${icon('shield', 14)} Only do this if you're running the event. If a teammate already set it up, sign in with the account they added and the desk will open automatically.
            </p>
          `
              : `
            <p class="setup-lede">
              No organizer account has been configured for this Firebase project yet. If you're running
              the event, you can claim the desk with your Google account — it takes one click.
            </p>
            <div class="setup-account">
              ${avatarHTML(name, user.photoURL, 'md')}
              <div>
                <strong>${escapeHtml(name)}</strong>
                <span>${escapeHtml(user.email ?? '')}</span>
              </div>
            </div>
            <button type="button" class="btn btn-ink btn-lg" data-action="unlock">
              <span>I'm the organizer — continue</span>${icon('arrow-right', 18)}
            </button>
            <p class="setup-fine">
              ${icon('info', 14)} Students don't need to do anything here. Once the organizer claims the desk, this page opens for registration.
            </p>
          `
          }
        </div>
      </main>
      <footer class="setup-foot">${escapeHtml(event.name)} · Powered by Firebase</footer>
    </div>
  `;

  const errorEl = root.querySelector<HTMLElement>('[data-setup-error]');
  const signOutBtn = root.querySelector<HTMLButtonElement>('[data-action="sign-out"]');
  signOutBtn?.addEventListener('click', () => opts.onSignOut());

  root.querySelector<HTMLButtonElement>('[data-action="unlock"]')?.addEventListener('click', () => {
    opts.onUnlockSetup();
  });

  const claimBtn = root.querySelector<HTMLButtonElement>('[data-action="claim"]');
  claimBtn?.addEventListener('click', async () => {
    if (!errorEl) return;
    errorEl.hidden = true;
    setButtonBusy(claimBtn, true, 'Claiming access…');
    try {
      await opts.onClaim();
    } catch (error) {
      const code = (error as { code?: string })?.code;
      errorEl.hidden = false;
      errorEl.textContent =
        code === 'permission-denied'
          ? "That didn't work. The event may already have an organizer, or the Firestore rules haven't been deployed yet."
          : error instanceof Error && error.message
            ? error.message
            : 'Could not claim organizer access. Try again.';
      setButtonBusy(claimBtn, false);
    }
  });

  return { destroy: () => {} };
}

export interface ErrorViewOptions {
  title: string;
  message: string;
  detail?: string;
  onRetry?: () => void;
  onSignOut: () => void;
}

export function renderErrorView(root: HTMLElement, opts: ErrorViewOptions): ViewInstance {
  document.body.dataset.view = 'error';
  document.body.classList.remove('theme-dark');
  root.innerHTML = `
    <div class="setup-shell">
      <header class="setup-top">
        ${brandHTML(true)}
      </header>
      <main class="setup-main">
        <div class="setup-panel">
          <p class="kicker"><span>Something went wrong</span></p>
          <h1>${escapeHtml(opts.title)}</h1>
          <p class="setup-lede">${escapeHtml(opts.message)}</p>
          ${opts.detail ? `<pre class="error-detail">${escapeHtml(opts.detail)}</pre>` : ''}
          <div class="error-actions">
            <button type="button" class="btn btn-ink" data-action="retry">${icon('refresh', 16)} Try again</button>
            <button type="button" class="btn btn-outline" data-action="sign-out">${icon('logout', 16)} Sign out</button>
          </div>
        </div>
      </main>
      <footer class="setup-foot">HORIZON '26 · Student Pass</footer>
    </div>
  `;

  const retryBtn = root.querySelector<HTMLButtonElement>('[data-action="retry"]');
  const signOutBtn = root.querySelector<HTMLButtonElement>('[data-action="sign-out"]');
  retryBtn?.addEventListener('click', () => {
    if (opts.onRetry) opts.onRetry();
    else window.location.reload();
  });
  signOutBtn?.addEventListener('click', () => opts.onSignOut());

  return { destroy: () => {} };
}

export function renderConfigError(root: HTMLElement): void {
  document.body.dataset.view = 'config-error';
  document.body.classList.remove('theme-dark');
  root.innerHTML = `
    <div class="setup-shell">
      <header class="setup-top">${brandHTML(false)}</header>
      <main class="setup-main">
        <div class="setup-panel setup-panel-wide">
          <p class="kicker"><span>Configuration needed</span></p>
          <h1>Connect your <em>Firebase project.</em></h1>
          <p class="setup-lede">
            This app needs a Firebase web app configuration before it can sign students in. Create
            <code>.env.local</code> (or <code>.env</code>) in the project root with these values from
            Firebase Console → Project settings → Your apps → Web app:
          </p>
          <pre class="error-detail">VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your-project
VITE_FIREBASE_STORAGE_BUCKET=your-project.firebasestorage.app
VITE_FIREBASE_MESSAGING_SENDER_ID=...
VITE_FIREBASE_APP_ID=1:...:web:...</pre>
          <p class="setup-lede">Then rebuild with <code>npm run build</code> or start the dev server with <code>npm run dev</code>. For local testing without a project, use <code>npm run emulators</code>.</p>
        </div>
      </main>
      <footer class="setup-foot">HORIZON '26 · Student Pass</footer>
    </div>
  `;
}
