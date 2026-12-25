import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  clearSession,
  getStoredRefreshToken,
  getStoredUser,
  ApiError,
  refreshSession,
  saveSession,
  saveUser,
  settle,
  SelfUser,
  Session,
  setSessionLostHandler,
} from '@/api/client';
import { openNext, openSlot, otherSlot } from '@/accounts/slots';
import { restart } from '@/accounts/restart';
import { notice } from '@/lib/confirm';
import { authApi, NewAccount } from '@/api/endpoints';

type AuthState =
  { status: 'loading'; user: null } | { status: 'signedOut'; user: null } | { status: 'signedIn'; user: SelfUser };

interface AuthContextValue {
  state: AuthState;
  login: (username: string, password: string, secondPassword?: string) => Promise<void>;
  /** Creates the account and signs in with it at once. */
  register: (account: NewAccount) => Promise<void>;
  logout: () => Promise<void>;
  changePassword: (current: string, next: string) => Promise<void>;
  /** After «الحساب» changes: the server's fresh copy of me. */
  setUser: (user: SelfUser) => void;
  /** My second account on this phone, if there is one. */
  other: SelfUser | null;
  /** The sign-in screen for a second account. */
  addAccount: () => Promise<void>;
  /** Opens the other account (also «رجوع» while adding). */
  switchAccount: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading', user: null });

  const [other, setOther] = useState<SelfUser | null>(null);

  /** Restarts the app in the other slot. */
  const move = useCallback(async (adding: boolean) => {
    setState({ status: 'loading', user: null });
    await settle();
    await openNext(otherSlot((await openSlot()).slot), adding);
    await restart().catch(() => notice('أغلق التطبيق وافتحه مرة ثانية'));
  }, []);
  const addAccount = useCallback(() => move(true), [move]);
  const switchAccount = useCallback(() => move(false), [move]);

  /** Signed out of this account only: the other one opens if there is one. */
  const signOutLocal = useCallback(async () => {
    await clearSession();
    if (!(await openSlot()).adding && (await getStoredUser(true))) return move(false);
    setState({ status: 'signedOut', user: null });
  }, [move]);

  // Restore the session on launch: open at once from what this phone knows
  // (works without internet), then check with the server.
  useEffect(() => {
    setSessionLostHandler(() => void signOutLocal());
    void (async () => {
      const [saved, second] = [await getStoredUser(), await getStoredUser(true)];
      setOther(second);
      if (saved) setState({ status: 'signedIn', user: saved });
      try {
        const session = await refreshSession();
        if (session) setState({ status: 'signedIn', user: session.user });
        else await signOutLocal();
      } catch {
        // Can't reach the server: stay signed in (first launch after updating
        // from an older build has no saved user yet → sign-in screen).
        if (!saved) setState({ status: 'signedOut', user: null });
      }
    })();
  }, [signOutLocal]);

  const enter = useCallback(async (session: Session) => {
    if ((await getStoredUser(true))?.id === session.user.id) {
      // The same account twice on one phone: that new session is closed again.
      await authApi.logout(session.refreshToken).catch(() => undefined);
      throw new ApiError(0, 'ALREADY_ADDED');
    }
    await saveSession(session);
    (await openSlot()).adding = false;
    setState({ status: 'signedIn', user: session.user });
  }, []);

  const login = useCallback(
    async (username: string, password: string, secondPassword?: string) => {
      await enter(await authApi.login(username, password, secondPassword));
    },
    [enter],
  );

  const register = useCallback(
    async (account: NewAccount) => {
      await enter(await authApi.register(account));
    },
    [enter],
  );

  const logout = useCallback(async () => {
    const token = await getStoredRefreshToken();
    if (token) await authApi.logout(token).catch(() => undefined);
    await signOutLocal();
  }, [signOutLocal]);

  const changePassword = useCallback(async (current: string, next: string) => {
    const session = await authApi.changePassword(current, next);
    await saveSession(session);
    setState({ status: 'signedIn', user: session.user });
  }, []);

  const setUser = useCallback((user: SelfUser) => {
    setState({ status: 'signedIn', user });
    void saveUser(user).catch(() => undefined);
  }, []);

  const value = useMemo(
    () => ({ state, login, register, logout, changePassword, setUser, other, addAccount, switchAccount }),
    [state, login, register, logout, changePassword, setUser, other, addAccount, switchAccount],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
