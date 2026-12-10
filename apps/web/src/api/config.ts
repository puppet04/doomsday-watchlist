const API_STORAGE_KEY = 'doomsday_custom_api_url_v1';

export interface BackendEndpointConfig {
  apiBaseUrl: string;
  wsUrl: string;
  isCustomOverride: boolean;
  isStaticWithoutBackend: boolean;
}

export function normalizeOriginUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.origin;
    }
  } catch {
    // ignore invalid URL
  }
  return '';
}

export function getSavedCustomApiUrl(): string {
  try {
    return localStorage.getItem(API_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveCustomApiUrl(url: string): void {
  try {
    const normalized = normalizeOriginUrl(url);
    if (normalized) {
      localStorage.setItem(API_STORAGE_KEY, normalized);
    } else {
      localStorage.removeItem(API_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function isLocalDevHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  return (
    normalized === 'localhost' ||
    normalized === '127.0.0.1' ||
    normalized === '[::1]' ||
    normalized === '::1'
  );
}

export function resolveBackendConfig(): BackendEndpointConfig {
  const hostname = typeof window !== 'undefined' ? window.location.hostname : '';
  const allowLocalOverride = isLocalDevHostname(hostname);

  let queryApi = '';
  if (allowLocalOverride && typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const paramVal = params.get('api');
    if (paramVal !== null) {
      if (paramVal.trim() === '' || paramVal.trim().toLowerCase() === 'reset') {
        saveCustomApiUrl('');
      } else {
        const normalized = normalizeOriginUrl(paramVal);
        if (normalized) {
          queryApi = normalized;
        }
      }
    }
  }

  const savedApi = allowLocalOverride ? normalizeOriginUrl(getSavedCustomApiUrl()) : '';
  const envApi = normalizeOriginUrl(import.meta.env.VITE_API_URL ?? '');
  const chosenApi = queryApi || savedApi || envApi;

  const isGithubPages =
    typeof window !== 'undefined' && window.location.hostname.endsWith('github.io');

  if (chosenApi) {
    const explicitWs = (import.meta.env.VITE_WS_URL ?? '').trim();
    const wsUrl =
      !queryApi && !savedApi && explicitWs
        ? explicitWs
        : `${chosenApi.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:')}/ws`;

    return {
      apiBaseUrl: chosenApi,
      wsUrl,
      isCustomOverride: Boolean(queryApi || savedApi),
      isStaticWithoutBackend: false,
    };
  }

  if (isGithubPages) {
    return {
      apiBaseUrl: '',
      wsUrl: '',
      isCustomOverride: false,
      isStaticWithoutBackend: true,
    };
  }

  const origin =
    typeof window !== 'undefined' && window.location.origin.startsWith('http')
      ? window.location.origin
      : 'http://127.0.0.1:3000';
  const wsOrigin = origin.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');

  return {
    apiBaseUrl: '',
    wsUrl: `${wsOrigin}/ws`,
    isCustomOverride: false,
    isStaticWithoutBackend: false,
  };
}
