import axios from "axios";

/**
 * Where the API lives. NEXT_PUBLIC_API_URL is fixed when the image is built, and
 * its default ("localhost") only works on the server itself. When the dashboard
 * is opened from another computer (http://192.168.1.20:3000), "localhost" would
 * be *that* computer, so point at port 8000 on the address the page came from.
 * An address with no port (https://study.example.org) means a reverse proxy is in
 * front, and that serves the API under the same address.
 */
export function resolveApiUrl(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api/v1";
  if (typeof window === "undefined") return configured;
  try {
    const u = new URL(configured);
    const local = (h: string) => h === "localhost" || h.startsWith("127.");
    if (local(u.hostname) && !local(window.location.hostname)) {
      if (!window.location.port) return `${window.location.origin}/api/v1`;
      u.hostname = window.location.hostname;
      return u.toString().replace(/\/$/, "");
    }
  } catch {
    // relative or odd value: use as given
  }
  return configured;
}

const api = axios.create({
  baseURL: resolveApiUrl(),
  withCredentials: true,
});

// ---------------------------------------------------------------------------
// Cookie helpers
// ---------------------------------------------------------------------------

export function setAuthCookies(access: string, refresh: string): void {
  if (typeof document === "undefined") return;
  document.cookie = `access_token=${access}; path=/; SameSite=Lax`;
  document.cookie = `refresh_token=${refresh}; path=/; SameSite=Lax`;
}

export function clearAuthCookies(): void {
  if (typeof document === "undefined") return;
  document.cookie = "access_token=; path=/; max-age=0; SameSite=Lax";
  document.cookie = "refresh_token=; path=/; max-age=0; SameSite=Lax";
}

function getCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
  return match ? decodeURIComponent(match[1]) : null;
}

// ---------------------------------------------------------------------------
// Response interceptor: auto-refresh on 401
// ---------------------------------------------------------------------------

let isRefreshing = false;
let failedQueue: Array<{ resolve: (token: string) => void; reject: (err: unknown) => void }> = [];

function processQueue(error: unknown, token: string | null) {
  for (const prom of failedQueue) {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve(token!);
    }
  }
  failedQueue = [];
}

api.interceptors.request.use((config) => {
  const token = getCookie("access_token");
  if (token) {
    config.headers = config.headers ?? {};
    config.headers["Authorization"] = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (res) => res,
  async (error) => {
    const originalRequest = error.config;

    // A 401 from signing in or changing the password means "wrong password",
    // not "session expired": let the page show its own message.
    const url: string = originalRequest?.url ?? "";
    const isCredentialCheck = /\/auth\/(login|change-password)/.test(url);

    if (
      error.response?.status === 401 &&
      !isCredentialCheck &&
      !originalRequest._retry &&
      typeof window !== "undefined"
    ) {
      const refreshToken = getCookie("refresh_token");
      if (!refreshToken) {
        clearAuthCookies();
        window.location.href = "/login";
        return Promise.reject(error);
      }

      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        }).then((token) => {
          originalRequest.headers["Authorization"] = `Bearer ${token}`;
          return api(originalRequest);
        });
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        const res = await axios.post(
          `${resolveApiUrl()}/auth/refresh`,
          { refresh_token: refreshToken }
        );
        const { access_token, refresh_token } = res.data;
        setAuthCookies(access_token, refresh_token);
        processQueue(null, access_token);
        originalRequest.headers["Authorization"] = `Bearer ${access_token}`;
        return api(originalRequest);
      } catch (refreshError) {
        processQueue(refreshError, null);
        clearAuthCookies();
        window.location.href = "/login";
        return Promise.reject(refreshError);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  }
);

/** The server's own words for what went wrong, or a fallback. */
export function errorText(e: unknown, fallback: string): string {
  const err = e as { response?: { data?: { detail?: unknown } } };
  if (!err?.response) return "Can't reach the server. Check that it's running and that you're on its network.";
  const d = err.response.data?.detail;
  if (typeof d === "string") return d;
  if (Array.isArray(d)) return d.map((x) => (typeof x === "string" ? x : String(x?.msg ?? "").replace(/^Value error, /, ""))).filter(Boolean).join(" ") || fallback;
  return fallback;
}

/** Download a file from the API, named by the server. */
export async function download(path: string, fallbackName: string): Promise<void> {
  const res = await api.get(path, { responseType: "blob" });
  const name = /filename="([^"]+)"/.exec(res.headers["content-disposition"] ?? "")?.[1] ?? fallbackName;
  const url = URL.createObjectURL(res.data);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export default api;
