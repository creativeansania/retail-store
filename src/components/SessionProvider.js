'use client';

import { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { getSavedOutletId, saveOutletId } from '@/lib/clientUtils';

const SessionContext = createContext({
  user: null,
  outlets: [],
  selectedOutletId: null,
  setSelectedOutletId: () => {},
  loadingSession: true,
  refreshSession: async () => {},
  clearSession: () => {}
});

export function SessionProvider({ children }) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState(null);
  const [outlets, setOutlets] = useState([]);
  const [selectedOutletId, setSelectedOutletIdState] = useState(null);
  const [loadingSession, setLoadingSession] = useState(true);
  const inflightRef = useRef(null);

  const setSelectedOutletId = useCallback((id) => {
    const num = id ? Number(id) : null;
    setSelectedOutletIdState(num);
    if (num) saveOutletId(num);
  }, []);

  const refreshSession = useCallback(async () => {
    if (inflightRef.current) return inflightRef.current;

    const task = (async () => {
      try {
        const res = await fetch('/api/auth/me');
        if (res.status === 401) {
          setUser(null);
          setOutlets([]);
          setSelectedOutletIdState(null);
          if (pathname !== '/login') router.replace('/login');
          return null;
        }
        if (!res.ok) return null;

        const data = await res.json();
        setUser(data.user || null);
        setOutlets(data.outlets || []);

        const saved = getSavedOutletId();
        let nextOutletId = data.user?.outlet_id || null;
        if (data.user?.role === 'super_admin' && data.outlets?.length) {
          const match = data.outlets.find((o) => Number(o.id) === Number(saved));
          nextOutletId = match ? match.id : data.outlets[0].id;
        }
        if (nextOutletId) {
          setSelectedOutletIdState(Number(nextOutletId));
          saveOutletId(Number(nextOutletId));
        }
        return data;
      } finally {
        setLoadingSession(false);
        inflightRef.current = null;
      }
    })();

    inflightRef.current = task;
    return task;
  }, [pathname, router]);

  const clearSession = useCallback(() => {
    setUser(null);
    setOutlets([]);
    setSelectedOutletIdState(null);
    setLoadingSession(false);
  }, []);

  useEffect(() => {
    if (pathname === '/login') {
      setLoadingSession(false);
      return;
    }
    if (!user) {
      refreshSession();
    }
  }, [pathname, user, refreshSession]);

  return (
    <SessionContext.Provider
      value={{
        user,
        outlets,
        selectedOutletId,
        setSelectedOutletId,
        loadingSession,
        refreshSession,
        clearSession
      }}
    >
      {children}
    </SessionContext.Provider>
  );
}

export function useSession() {
  return useContext(SessionContext);
}
