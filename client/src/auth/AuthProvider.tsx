import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from './supabase';

interface AuthState {
  session: Session | null;
  user: User | null;
  loading: boolean;
  recovering: boolean; // arrived from a password-reset email
  signOut: () => Promise<void>;
}

const Ctx = createContext<AuthState>({ session: null, user: null, loading: true, recovering: false, signOut: async () => {} });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [recovering, setRecovering] = useState(false);

  useEffect(() => {
    if (!supabase) { setLoading(false); return; }
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setLoading(false); });
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === 'PASSWORD_RECOVERY') setRecovering(true);
      if (event === 'SIGNED_OUT') setRecovering(false);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const signOut = async () => { await supabase?.auth.signOut(); };

  return (
    <Ctx.Provider value={{ session, user: session?.user ?? null, loading, recovering, signOut }}>
      {children}
    </Ctx.Provider>
  );
}

export const useAuth = () => useContext(Ctx);

export function displayName(user: User | null): string {
  const n = (user?.user_metadata?.full_name as string | undefined)?.trim();
  return n || user?.email?.split('@')[0] || 'You';
}
export function initials(user: User | null): string {
  return displayName(user).split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase();
}
