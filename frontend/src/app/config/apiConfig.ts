const env = import.meta.env;

export const API_BASE = String(env.VITE_API_BASE ?? "http://localhost:5000/api");
export const HUB_URL = String(env.VITE_HUB_URL ?? "http://localhost:5000/remotehub");
export const HUB_PORT = Number(env.VITE_HUB_PORT ?? 5000);

export function apiUrl(path: string) {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${API_BASE}${normalizedPath}`;
}

/** fetch() với Authorization header tự động từ localStorage */
export function authFetch(url: string, options?: RequestInit): Promise<Response> {
  const token = localStorage.getItem("rs_jwt_token");
  return fetch(url, {
    ...options,
    headers: {
      ...options?.headers,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
}

/** JWT token cho SignalR accessTokenFactory */
export function getAccessToken(): string {
  return localStorage.getItem("rs_jwt_token") ?? "";
}

export function buildHubUrl(path: string = "") {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${HUB_URL}${normalizedPath}`;
}

export function getHubUrlCandidates() {
  const urls = [HUB_URL];

  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    if (host) {
      urls.push(`http://${host}:${HUB_PORT}/remotehub`);
      urls.push(`${window.location.protocol}//${host}:${HUB_PORT}/remotehub`);
    }
  }

  return Array.from(new Set(urls));
}
