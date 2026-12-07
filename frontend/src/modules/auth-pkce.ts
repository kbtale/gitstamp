import { UserProfile } from '../types';

const KEYS = {
  verifier: 'gitstamp_pkce_verifier',
  state: 'gitstamp_oauth_state',
  token: 'gitstamp_auth_token',
  profile: 'gitstamp_user_profile'
} as const;

export interface PkceConfig {
  clientId: string;
  appSlug?: string;
  redirectUri: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isLocalhost(): boolean {
  return window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
}

export function generateRandomString(length: number = 64): string {
  const charset = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
  const values = new Uint8Array(length);
  crypto.getRandomValues(values);
  let result = '';
  for (const val of values) {
    result += charset[val % charset.length] ?? 'A';
  }
  return result;
}

export async function generateCodeChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  let binary = '';
  for (const byte of new Uint8Array(digest)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function initiatePkceLogin(config: PkceConfig): Promise<void> {
  const verifier = generateRandomString(64);
  const state = generateRandomString(32);
  const challenge = await generateCodeChallenge(verifier);

  sessionStorage.setItem(KEYS.verifier, verifier);
  sessionStorage.setItem(KEYS.state, state);

  const params = new URLSearchParams({
    client_id: config.clientId,
    response_type: 'code',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256'
  });
  if (isLocalhost() && config.redirectUri) {
    params.set('redirect_uri', config.redirectUri);
  }
  window.location.href = `https://github.com/login/oauth/authorize?${params.toString()}`;
}

async function exchangeToken(url: string, body: Record<string, string>): Promise<Record<string, unknown> | null> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!res.ok) return null;
  const data: unknown = await res.json().catch(() => null);
  return isRecord(data) ? data : null;
}

async function requestAccessToken(payload: Record<string, string>, redirectUri: string): Promise<string> {
  const proxyData = await exchangeToken('/api/token', payload).catch(() => null);
  if (proxyData && typeof proxyData.access_token === 'string') return proxyData.access_token;

  const direct = await exchangeToken('https://github.com/login/oauth/access_token', { ...payload, redirect_uri: redirectUri });
  if (!direct) throw new Error('Token request failed');
  if (typeof direct.error === 'string') {
    throw new Error(typeof direct.error_description === 'string' ? direct.error_description : direct.error);
  }
  if (typeof direct.access_token !== 'string' || !direct.access_token) {
    throw new Error('No access token returned from GitHub');
  }
  return direct.access_token;
}

export async function handlePkceCallback(config: PkceConfig): Promise<string | null> {
  const urlParams = new URLSearchParams(window.location.search);
  const code = urlParams.get('code');
  const state = urlParams.get('state');
  if (!code || !state) return null;

  const storedState = sessionStorage.getItem(KEYS.state);
  const verifier = sessionStorage.getItem(KEYS.verifier);
  if (!storedState || state !== storedState || !verifier) {
    throw new Error('OAuth state or PKCE verifier mismatch');
  }

  sessionStorage.removeItem(KEYS.state);
  sessionStorage.removeItem(KEYS.verifier);
  window.history.replaceState({}, document.title, window.location.pathname);

  const payload: Record<string, string> = { client_id: config.clientId, code, code_verifier: verifier };
  if (isLocalhost() && config.redirectUri) payload.redirect_uri = config.redirectUri;

  const token = await requestAccessToken(payload, config.redirectUri);
  setStoredToken(token);
  return token;
}

export async function fetchUserProfile(token: string): Promise<UserProfile> {
  const res = await fetch('https://api.github.com/user', {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github.v3+json' }
  });
  if (!res.ok) {
    if (res.status === 401) {
      clearAuth();
      window.dispatchEvent(new CustomEvent('gitstamp:auth-expired'));
    }
    throw new Error(`Failed to fetch user profile: ${res.statusText}`);
  }

  const data: unknown = await res.json();
  if (!isRecord(data) || typeof data.login !== 'string' || typeof data.id !== 'number') {
    throw new Error('Invalid GitHub user profile response');
  }
  const user: UserProfile = {
    id: data.id,
    login: data.login,
    name: typeof data.name === 'string' && data.name ? data.name : data.login,
    avatar_url: typeof data.avatar_url === 'string' ? data.avatar_url : '',
    noreply_email: `${data.id}+${data.login}@users.noreply.github.com`
  };
  sessionStorage.setItem(KEYS.profile, JSON.stringify(user));
  return user;
}

export function getStoredToken(): string | null {
  return sessionStorage.getItem(KEYS.token) ?? localStorage.getItem(KEYS.token);
}

export function setStoredToken(token: string): void {
  sessionStorage.setItem(KEYS.token, token);
}

export function getStoredUser(): UserProfile | null {
  const raw = sessionStorage.getItem(KEYS.profile);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || typeof parsed.login !== 'string') return null;
    return {
      id: typeof parsed.id === 'number' ? parsed.id : undefined,
      login: parsed.login,
      name: typeof parsed.name === 'string' ? parsed.name : parsed.login,
      avatar_url: typeof parsed.avatar_url === 'string' ? parsed.avatar_url : '',
      noreply_email: typeof parsed.noreply_email === 'string' ? parsed.noreply_email : ''
    };
  } catch {
    return null;
  }
}

export function clearAuth(): void {
  sessionStorage.removeItem(KEYS.token);
  sessionStorage.removeItem(KEYS.profile);
  localStorage.removeItem(KEYS.token);
}
