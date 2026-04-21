'use client';

import React, { createContext, useContext, useState, ReactNode } from 'react';
import { Session } from '@/types';

interface SessionContextType {
  session: Session | null;
  setSession: (session: Session | null) => void;
  error: string | null;
  setError: (error: string | null) => void;
}

const SessionContext = createContext<SessionContextType | undefined>(undefined);

interface SessionProviderProps {
  children: ReactNode;
}

export const SessionProvider: React.FC<SessionProviderProps> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState<string | null>(null);

  return (
    <SessionContext.Provider value={{ session, setSession, error, setError }}>
      {children}
    </SessionContext.Provider>
  );
};

export const useSession = (): SessionContextType => {
  const context = useContext(SessionContext);
  if (context === undefined) {
    throw new Error('useSession must be used within a SessionProvider');
  }
  return context;
};