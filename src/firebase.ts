import { initializeApp, type FirebaseOptions } from 'firebase/app';
import {
  browserLocalPersistence,
  connectAuthEmulator,
  getAuth,
  setPersistence,
} from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore';

const env = import.meta.env;
const useEmulators = env.VITE_USE_EMULATORS === 'true';
const projectId = env.VITE_FIREBASE_PROJECT_ID || (useEmulators ? 'demo-horizon' : '');

export const firebaseConfigured = Boolean(
  projectId && (env.VITE_FIREBASE_API_KEY || useEmulators),
);

const firebaseConfig: FirebaseOptions = {
  apiKey: env.VITE_FIREBASE_API_KEY || (useEmulators ? 'demo-api-key' : 'not-configured'),
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || `${projectId || 'demo-horizon'}.firebaseapp.com`,
  projectId: projectId || 'demo-horizon',
  storageBucket:
    env.VITE_FIREBASE_STORAGE_BUCKET || `${projectId || 'demo-horizon'}.firebasestorage.app`,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || '0',
  appId: env.VITE_FIREBASE_APP_ID || '1:0:web:0',
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const db = getFirestore(app);

if (useEmulators) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
}

void setPersistence(auth, browserLocalPersistence).catch(() => {
  // Private-mode browsers can reject persistence. Session persistence still works.
});
