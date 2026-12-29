"use client";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api, tokenStore, UNAUTHORIZED, type User } from "./api";

interface AuthCtx {
  user: User | null;
  ready: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => void;
}

const Ctx = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!tokenStore.get()) return setReady(true);
    api<{ user: User }>("/api/auth/me").then((r) => setUser(r.user)).catch(() => tokenStore.clear()).finally(() => setReady(true));
  }, []);

  const logout = useCallback(() => { tokenStore.clear(); setUser(null); }, []);
  useEffect(() => {
    window.addEventListener(UNAUTHORIZED, logout);
    return () => window.removeEventListener(UNAUTHORIZED, logout);
  }, [logout]);

  const finish = (r: { user: User; token: string }) => { tokenStore.set(r.token); setUser(r.user); };
  const login = async (email: string, password: string) => finish(await api("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) }));
  const register = async (name: string, email: string, password: string) => finish(await api("/api/auth/register", { method: "POST", body: JSON.stringify({ name, email, password }) }));

  return <Ctx.Provider value={{ user, ready, login, register, logout }}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useAuth outside AuthProvider");
  return c;
}
