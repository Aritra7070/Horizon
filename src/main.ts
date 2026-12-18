import './styles.css';
import type { User } from 'firebase/auth';
import type { Unsubscribe } from 'firebase/firestore';
import { DEFAULT_EVENT, SETUP_PARAM } from './config';
import { firebaseConfigured } from './firebase';
import { closeAllModals, showToast } from './lib/ui';
import {
  authErrorMessage,
  completeRedirectSignIn,
  signInWithGoogle,
  signOutUser,
  subscribeAuth,
} from './services/auth';
import {
  claimOrganizer,
  fetchOrganizerEmails,
  isOrganizerEmail,
  subscribeEventConfig,
} from './services/events';
import { getRegistration, subscribeOwnRegistration } from './services/registrations';
import type { EventConfig, Registration } from './types';
import {
  renderConfigError,
  renderErrorView,
  renderSetupView,
  renderSplash,
} from './views/fallback';
import { renderLanding } from './views/landing';
import { renderOrganizer } from './views/organizer';
import { renderPass, type PassInstance } from './views/pass';
import { renderRegister } from './views/register';
import type { ViewInstance } from './views/types';

const root = document.getElementById('app') as HTMLElement;

type ViewName =
  | 'boot'
  | 'landing'
  | 'loading'
  | 'register'
  | 'pass'
  | 'organizer'
  | 'setup'
  | 'error'
  | 'config-error';

let currentInstance: ViewInstance | null = null;
let passInstance: PassInstance | null = null;
let ownUnsub: Unsubscribe | null = null;
let currentUser: User | null = null;
let currentEvent: EventConfig = { ...DEFAULT_EVENT };
let organizerEmails: string[] | null = null;
let generation = 0;
let view: ViewName = 'boot';
let setupUser: User | null = null;

/* ------------------------------------------------------------------ */
/* Lifecycle helpers                                                   */
/* ------------------------------------------------------------------ */

function cleanupView(): void {
  closeAllModals();
  if (currentInstance) {
    try {
      currentInstance.destroy();
    } catch (error) {
      console.error('View cleanup failed', error);
    }
  }
  currentInstance = null;
  passInstance = null;
}

function stopOwnSubscription(): void {
  ownUnsub?.();
  ownUnsub = null;
}

function firestoreErrorMessage(error: unknown): string {
  const code = (error as { code?: string })?.code ?? '';
  if (code === 'permission-denied') {
    return 'Firestore denied the request. Make sure the latest security rules are deployed for this project.';
  }
  if (code === 'unavailable' || code === 'failed-precondition') {
    return "Can't reach Firestore right now. Check your connection and try again.";
  }
  if (code === 'unauthenticated') {
    return 'Your session expired. Sign in again.';
  }
  return error instanceof Error && error.message
    ? error.message
    : 'An unexpected error occurred while loading your account.';
}

/* ------------------------------------------------------------------ */
/* Auth actions                                                        */
/* ------------------------------------------------------------------ */

async function handleSignIn(): Promise<'signed-in' | 'redirected' | 'cancelled'> {
  try {
    const outcome = await signInWithGoogle();
    if (outcome === 'cancelled') showToast('Sign-in was cancelled.');
    return outcome;
  } catch (error) {
    showToast(authErrorMessage(error), { tone: 'error', duration: 7000 });
    return 'cancelled';
  }
}

async function handleSignOut(): Promise<void> {
  try {
    await signOutUser();
    showToast('Signed out.');
  } catch (error) {
    showToast(authErrorMessage(error), { tone: 'error' });
  }
}

/* ------------------------------------------------------------------ */
/* View renderers                                                      */
/* ------------------------------------------------------------------ */

function renderLandingView(): void {
  cleanupView();
  view = 'landing';
  document.title = `${currentEvent.name} — Student Pass`;
  currentInstance = renderLanding(root, {
    event: currentEvent,
    onSignIn: handleSignIn,
  });
}

function renderSetup(user: User, gen: number): void {
  cleanupView();
  view = 'setup';
  setupUser = user;
  document.title = `Set up the desk — ${currentEvent.name}`;
  const unlocked = new URLSearchParams(window.location.search).has(SETUP_PARAM);
  currentInstance = renderSetupView(root, {
    user,
    event: currentEvent,
    setupUnlocked: unlocked,
    onUnlockSetup: () => {
      const url = new URL(window.location.href);
      url.searchParams.set(SETUP_PARAM, '1');
      window.history.replaceState(null, '', url.toString());
      renderSetup(user, gen);
    },
    onClaim: async () => {
      await claimOrganizer(user);
      if (gen !== generation) return;
      setupUser = null;
      const url = new URL(window.location.href);
      url.searchParams.delete(SETUP_PARAM);
      window.history.replaceState(null, '', url.toString());
      showToast("You're the organizer. Welcome to the desk.", { tone: 'success' });
      await handleUser(user);
    },
    onSignOut: () => {
      void handleSignOut();
    },
  });
}

function renderOrganizerView(user: User): void {
  cleanupView();
  view = 'organizer';
  document.title = `Organizer desk — ${currentEvent.name}`;
  currentInstance = renderOrganizer(root, {
    user,
    event: currentEvent,
    organizerEmails: organizerEmails ?? [],
    onSignOut: () => {
      void handleSignOut();
    },
    onAccessLost: (message) => {
      void handleAccessLost(message);
    },
    onEventChange: (event) => {
      currentEvent = event;
    },
    onOrganizersChange: (emails) => {
      organizerEmails = emails;
    },
  });
}

function renderPassView(user: User, registration: Registration): void {
  cleanupView();
  view = 'pass';
  document.title = `Your pass — ${currentEvent.name}`;
  const instance = renderPass(root, {
    user,
    event: currentEvent,
    registration,
    onSignOut: () => {
      void handleSignOut();
    },
  });
  currentInstance = instance;
  passInstance = instance;
}

function renderRegisterView(user: User): void {
  cleanupView();
  view = 'register';
  document.title = `Create your pass — ${currentEvent.name}`;
  currentInstance = renderRegister(root, {
    user,
    event: currentEvent,
    onSignOut: () => {
      void handleSignOut();
    },
    onRegistered: () => {
      void refreshRegistration(user);
    },
  });
}

function showErrorView(title: string, message: string, detail?: string): void {
  cleanupView();
  stopOwnSubscription();
  view = 'error';
  document.title = `${title} — ${currentEvent.name}`;
  currentInstance = renderErrorView(root, {
    title,
    message,
    detail,
    onRetry: () => {
      if (currentUser) void handleUser(currentUser);
      else window.location.reload();
    },
    onSignOut: () => {
      void handleSignOut();
    },
  });
}

async function refreshRegistration(user: User): Promise<void> {
  try {
    const registration = await getRegistration(user.uid);
    if (registration && view === 'register') {
      renderPassView(user, registration);
    }
  } catch (error) {
    console.error('Could not refresh registration', error);
  }
}

function startOwnSubscription(user: User, gen: number): void {
  stopOwnSubscription();
  ownUnsub = subscribeOwnRegistration(
    user.uid,
    (registration) => {
      if (gen !== generation) return;
      if (view === 'organizer') return;
      if (registration) {
        if (view === 'pass' && passInstance) {
          passInstance.updateRegistration(registration);
        } else if (view === 'register' || view === 'pass') {
          renderPassView(user, registration);
        }
      } else if (view === 'pass') {
        renderRegisterView(user);
      }
    },
    (error) => {
      console.error('Registration listener failed', error);
    },
  );
}

/* ------------------------------------------------------------------ */
/* Auth + data orchestration                                           */
/* ------------------------------------------------------------------ */

async function handleUser(user: User): Promise<void> {
  const gen = ++generation;
  cleanupView();
  stopOwnSubscription();
  currentUser = user;
  setupUser = null;
  view = 'loading';
  document.title = `Checking your pass — ${currentEvent.name}`;
  renderSplash(root, 'Checking your pass');

  try {
    const emails = await fetchOrganizerEmails();
    if (gen !== generation) return;
    organizerEmails = emails;

    if (emails === null) {
      renderSetup(user, gen);
      return;
    }

    if (isOrganizerEmail(user.email, emails)) {
      renderOrganizerView(user);
      return;
    }

    const registration = await getRegistration(user.uid);
    if (gen !== generation) return;

    if (registration) renderPassView(user, registration);
    else renderRegisterView(user);

    startOwnSubscription(user, gen);
  } catch (error) {
    if (gen !== generation) return;
    console.error('Could not open account', error);
    showErrorView("We couldn't open your account.", firestoreErrorMessage(error));
  }
}

async function handleAccessLost(message: string): Promise<void> {
  showToast(message);
  if (!currentUser) return;
  const user = currentUser;
  try {
    const emails = await fetchOrganizerEmails();
    if (!isOrganizerEmail(user.email, emails)) {
      organizerEmails = emails;
      await handleUser(user);
      return;
    }
    // The account is still listed, so the denial is not from being removed.
    showErrorView(
      "We couldn't load the guest list.",
      'Firestore denied the organizer query. Deploy the latest security rules, or make sure this account is listed as an organizer.',
    );
  } catch (error) {
    showErrorView("We couldn't load the guest list.", firestoreErrorMessage(error));
  }
}

function applyEventSnapshot(event: EventConfig): void {
  currentEvent = event;
  if (view === 'landing') {
    renderLandingView();
    return;
  }
  if (view === 'organizer' || view === 'pass' || view === 'register') {
    currentInstance?.updateEvent?.(event);
  }
}

/* ------------------------------------------------------------------ */
/* Boot                                                                */
/* ------------------------------------------------------------------ */

function boot(): void {
  if (!firebaseConfigured) {
    view = 'config-error';
    document.title = 'Firebase setup — HORIZON ’26';
    renderConfigError(root);
    return;
  }

  view = 'loading';
  renderSplash(root, "Opening HORIZON '26");

  subscribeEventConfig(
    (event) => applyEventSnapshot(event),
    (error) => {
      console.warn('Event config unavailable; using defaults.', error);
    },
  );

  void (async () => {
    try {
      await completeRedirectSignIn();
    } catch (error) {
      showToast(authErrorMessage(error), { tone: 'error', duration: 7000 });
    }

    subscribeAuth((user) => {
      if (user) {
        void handleUser(user);
        return;
      }
      generation += 1;
      currentUser = null;
      organizerEmails = null;
      setupUser = null;
      cleanupView();
      stopOwnSubscription();
      renderLandingView();
    });
  })();
}

boot();
