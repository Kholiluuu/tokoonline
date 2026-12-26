import type { AuthUserProfile } from '../types/domain.ts';

// Keep session token strictly in memory (never stored in localStorage or sessionStorage).
let memoryToken: string | null = null;

export function setSessionToken(token: string | null): void {
  memoryToken = token;
}

export function getSessionToken(): string | null {
  return memoryToken;
}

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  if (!memoryToken) {
    throw new Error('Please sign in first.');
  }
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${memoryToken}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, headers });
}

export async function fetchAuthStatus(): Promise<{
  setupRequired: boolean;
  envAdminConfigured: boolean;
}> {
  const res = await fetch('/api/auth/status');
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Unable to check authentication status.');
  }
  return {
    setupRequired: Boolean(data.setupRequired),
    envAdminConfigured: Boolean(data.envAdminConfigured),
  };
}

export async function setupInitialAdmin(params: {
  name: string;
  username: string;
  password: string;
  email?: string;
}): Promise<{ token: string; user: AuthUserProfile }> {
  const res = await fetch('/api/auth/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to create admin account.');
  }
  setSessionToken(data.token);
  return { token: data.token, user: data.user };
}

export async function loginWithPassword(
  username: string,
  password: string,
): Promise<{ token: string; user: AuthUserProfile }> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Invalid username or password.');
  }
  setSessionToken(data.token);
  return { token: data.token, user: data.user };
}

export async function logoutSession(): Promise<void> {
  if (memoryToken) {
    try {
      await authFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network errors during logout
    }
  }
  setSessionToken(null);
}

export async function changeOwnPassword(
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  const res = await authFetch('/api/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to change password.');
  }
}
