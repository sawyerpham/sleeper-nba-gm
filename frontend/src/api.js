
const BASE = "/api";

/** One rejected form value as a sentence: our own messages as they are, a generic one ("Input should be a valid integer") behind its field's name. */
const fieldError = ({ msg, loc, type }) => (type === "value_error" ? msg.replace(/^Value error, /, "") : `${String(loc?.at(-1) ?? "").replace(/_/g, " ")}: ${msg}`);

async function request(method, path, body) {
  const init = { method, headers: {} };
  if (body !== undefined) {
    init.headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  const res = await fetch(BASE + path, init).catch(() => { throw new Error("Can't connect. Check your internet and try again."); });
  if (res.status === 204) return null;
  // Session gone mid-use: reload so the sign-in gate shows (the gate's own /auth/me check is exempt).
  if (res.status === 401 && !path.startsWith("/auth/")) window.location.reload();
  let data = null;
  const text = await res.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  if (!res.ok) {
    const detail = data && data.detail !== undefined ? data.detail : "Something went wrong, try again in a minute.";
    throw new Error(Array.isArray(detail) ? detail.map(fieldError).join(" · ") : typeof detail === "string" ? detail : "Something went wrong, try again in a minute.");
  }
  return data;
}

export const api = {
  get: (path) => request("GET", path),
  post: (path, body = {}) => request("POST", path, body),
  put: (path, body) => request("PUT", path, body),
  patch: (path, body) => request("PATCH", path, body),
  del: (path) => request("DELETE", path),
};

export const qs = (params) => {
  const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== "");
  return entries.length ? "?" + new URLSearchParams(entries).toString() : "";
};
