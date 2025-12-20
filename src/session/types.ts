/**
 * Session types for Southleft MCP
 */

export interface Session {
  id: string;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;

  // WordPress connection
  wpSiteUrl?: string;
  wpUsername?: string;
  wpAppPassword?: string;
  wpUserId?: number;
  wpUserEmail?: string;

  // MCP state
  mcpInitialized: boolean;

  // Connect flow state
  pendingConnectState?: string;
}

export interface SessionStore {
  get(sessionId: string): Promise<Session | null>;
  set(sessionId: string, session: Session): Promise<void>;
  delete(sessionId: string): Promise<void>;
  isMcpInitialized(sessionId: string): Promise<boolean>;
  setMcpInitialized(sessionId: string): Promise<void>;
}

export function createEmptySession(id: string, ttlHours: number = 24): Session {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlHours * 60 * 60 * 1000);

  return {
    id,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
    mcpInitialized: false,
  };
}

export function isSessionExpired(session: Session): boolean {
  return new Date(session.expiresAt) <= new Date();
}

export function isSessionAuthenticated(session: Session): boolean {
  return !!(session.wpSiteUrl && session.wpUsername && session.wpAppPassword);
}
