import {
  GoogleAuthProvider,
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type Unsubscribe,
  type User,
} from 'firebase/auth';
import { auth } from '../firebase';

const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: 'select_account' });

export type SignInOutcome = 'signed-in' | 'redirected' | 'cancelled';

export class AuthFlowError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'AuthFlowError';
    this.code = code;
  }
}

function errorCode(error: unknown): string {
  return (error as { code?: string })?.code ?? '';
}

export function authErrorMessage(error: unknown): string {
  const code = errorCode(error);
  switch (code) {
    case 'auth/unauthorized-domain':
      return "This site's domain isn't authorised for Google sign-in. Add it in Firebase Console → Authentication → Settings → Authorized domains.";
    case 'auth/operation-not-allowed':
      return 'Google sign-in is not enabled for this Firebase project. Enable Google under Authentication → Sign-in method.';
    case 'auth/network-request-failed':
      return 'Network error while contacting Google. Check your connection and try again.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Wait a moment and try again.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the Google sign-in popup. Allow popups for this site and try again.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
    case 'auth/user-cancelled':
      return 'Sign-in was cancelled.';
    case 'auth/web-storage-unsupported':
      return 'Your browser is blocking storage for sign-in. Turn off private mode or allow site data and try again.';
    case 'auth/internal-error':
      return 'Google sign-in hit an internal error. Try again.';
    case 'permission-denied':
      return "Firestore denied the request. Make sure the project's security rules have been deployed.";
    default:
      return `Sign-in failed${code ? ` (${code})` : ''}. Try again.`;
  }
}

export async function completeRedirectSignIn(): Promise<void> {
  try {
    await getRedirectResult(auth);
  } catch (error) {
    throw new AuthFlowError(errorCode(error), authErrorMessage(error));
  }
}

export async function signInWithGoogle(): Promise<SignInOutcome> {
  try {
    await signInWithPopup(auth, provider);
    return 'signed-in';
  } catch (error) {
    const code = errorCode(error);
    if (
      code === 'auth/popup-closed-by-user' ||
      code === 'auth/cancelled-popup-request' ||
      code === 'auth/user-cancelled'
    ) {
      return 'cancelled';
    }
    if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
      try {
        await signInWithRedirect(auth, provider);
        return 'redirected';
      } catch (redirectError) {
        throw new AuthFlowError(errorCode(redirectError), authErrorMessage(redirectError));
      }
    }
    throw new AuthFlowError(code, authErrorMessage(error));
  }
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

export function subscribeAuth(callback: (user: User | null) => void): Unsubscribe {
  return onAuthStateChanged(auth, callback);
}
