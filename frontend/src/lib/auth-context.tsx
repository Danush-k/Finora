"use client";

import React, { createContext, useContext, useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  onAuthStateChanged,
  signInWithPopup,
  signInWithEmailAndPassword,
  signOut,
  User,
} from "firebase/auth";
import { auth, googleProvider } from "./firebase";
import { apiCache } from "./api-cache";
import { invalidateFirestoreCache } from "./firestore-service";

export interface UserProfile {
  uid?: string;
  name: string;
  email: string;
  avatar?: string;
  role: string;
  lastLogin?: string;
}

interface AuthContextType {
  user: UserProfile | null;
  isAuthenticated: boolean;
  isLocked: boolean;
  isLoading: boolean;
  authError: string | null;
  login: (email: string, password?: string, rememberMe?: boolean) => Promise<boolean>;
  loginWithFaceId: () => Promise<boolean>;
  loginWithPasscode: (passcode: string) => Promise<boolean>;
  loginWithGoogle: () => Promise<boolean>;
  lock: () => void;
  unlock: () => void;
  logout: () => void;
  clearError: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function mapFirebaseUser(fbUser: User): UserProfile {
  return {
    uid: fbUser.uid,
    name: fbUser.displayName || fbUser.email?.split("@")[0] || "Danush",
    email: fbUser.email || "",
    avatar: fbUser.photoURL || "/finora-fox-mascot.png",
    role: "Account Owner",
    lastLogin: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
  };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<UserProfile | null>(null);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [isLocked, setIsLocked] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [authError, setAuthError] = useState<string | null>(null);

  // Optimistically hydrate cached profile on Frame 1 so route reloads don't flash a loading screen
  useEffect(() => {
    try {
      const storedUser = localStorage.getItem("finora_user_profile");
      const storedLockState = localStorage.getItem("finora_app_locked");
      if (storedUser) {
        setUser(JSON.parse(storedUser));
        setIsAuthenticated(true);
        setIsLocked(storedLockState === "true");
        setIsLoading(false);
      }
    } catch {
      // ignore storage errors
    }

    const unsubscribe = onAuthStateChanged(auth, (fbUser) => {
      if (fbUser) {
        const profile = mapFirebaseUser(fbUser);
        setUser(profile);
        setIsAuthenticated(true);
        const storedLockState = typeof window !== "undefined" ? localStorage.getItem("finora_app_locked") : null;
        setIsLocked(storedLockState === "true");
        if (typeof window !== "undefined") {
          localStorage.setItem("finora_user_profile", JSON.stringify(profile));
        }
      } else {
        setUser(null);
        setIsAuthenticated(false);
        setIsLocked(false);
        if (typeof window !== "undefined") {
          localStorage.removeItem("finora_user_profile");
        }
      }
      setIsLoading(false);
    });

    return () => unsubscribe();
  }, []);

  const clearError = () => setAuthError(null);

  const login = async (email: string, password?: string): Promise<boolean> => {
    setAuthError(null);
    if (!password) {
      setAuthError("Please enter your password, or use Continue with Google.");
      return false;
    }
    try {
      const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
      setUser(mapFirebaseUser(cred.user));
      setIsAuthenticated(true);
      setIsLocked(false);
      localStorage.removeItem("finora_app_locked");
      return true;
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : "Email sign-in failed. Try Continue with Google.";
      setAuthError(message.replace(/^Firebase:\s*/i, ""));
      return false;
    }
  };

  const loginWithGoogle = async (): Promise<boolean> => {
    setAuthError(null);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      setUser(mapFirebaseUser(cred.user));
      setIsAuthenticated(true);
      setIsLocked(false);
      localStorage.removeItem("finora_app_locked");
      return true;
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Google Sign-In was cancelled or failed.";
      setAuthError(message.replace(/^Firebase:\s*/i, ""));
      return false;
    }
  };

  // Face ID & PIN act as quick unlock if a Firebase session is active; otherwise prompt Google Sign-In
  const loginWithFaceId = async (): Promise<boolean> => {
    if (auth.currentUser) {
      setIsLocked(false);
      localStorage.removeItem("finora_app_locked");
      return true;
    }
    return loginWithGoogle();
  };

  const loginWithPasscode = async (passcode: string): Promise<boolean> => {
    if (passcode.length < 4) return false;
    if (auth.currentUser) {
      setIsLocked(false);
      localStorage.removeItem("finora_app_locked");
      return true;
    }
    return loginWithGoogle();
  };

  const lock = () => {
    setIsLocked(true);
    localStorage.setItem("finora_app_locked", "true");
  };

  const unlock = () => {
    setIsLocked(false);
    localStorage.removeItem("finora_app_locked");
  };

  const logout = () => {
    localStorage.removeItem("finora_auth_token");
    localStorage.removeItem("finora_user_profile");
    localStorage.removeItem("finora_app_locked");
    apiCache.invalidate();
    invalidateFirestoreCache();
    signOut(auth).finally(() => {
      setUser(null);
      setIsAuthenticated(false);
      setIsLocked(false);
      router.push("/login");
    });
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated,
        isLocked,
        isLoading,
        authError,
        login,
        loginWithFaceId,
        loginWithPasscode,
        loginWithGoogle,
        lock,
        unlock,
        logout,
        clearError,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
