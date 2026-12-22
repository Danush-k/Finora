import { initializeApp, getApps, getApp, FirebaseApp } from "firebase/app";
import { getAuth, GoogleAuthProvider, Auth } from "firebase/auth";
import {
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  Firestore,
} from "firebase/firestore";

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || "AIzaSyCzo_fMB-4TeLkHPiD-cLX-w3KmCrFLr7M",
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || "finora-app-13673.firebaseapp.com",
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "finora-app-13673",
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || "finora-app-13673.firebasestorage.app",
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || "790625094070",
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID || "1:790625094070:web:ebae28b70915fa676e9917",
};

let appInstance: FirebaseApp;
let dbInstance: Firestore;
let authInstance: Auth;

if (getApps().length === 0) {
  appInstance = initializeApp(firebaseConfig);
  if (typeof window !== "undefined") {
    try {
      // Use memoryLocalCache + auto-detect long polling to avoid Safari/PWA
      // IndexedDB multi-tab lock deadlocks when reading thousands of docs.
      // Cross-session instant rendering is handled by our localStorage SWR cache.
      dbInstance = initializeFirestore(appInstance, {
        localCache: memoryLocalCache(),
        experimentalAutoDetectLongPolling: true,
      });
    } catch {
      dbInstance = getFirestore(appInstance);
    }
  } else {
    dbInstance = getFirestore(appInstance);
  }
} else {
  appInstance = getApp();
  dbInstance = getFirestore(appInstance);
}

authInstance = getAuth(appInstance);

export const firebaseApp = appInstance;
export const db = dbInstance;
export const auth = authInstance;
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });
