
const BASE = "/api";

/** One rejected form value as a sentence: our own messages as they are, a generic one ("Input should be a valid integer") behind its field's name. */
const fieldError = ({ msg, loc, type }) => (type === "value_error" ? msg.replace(/^Value error, /, "") : `${String(loc?.at(-1) ?? "").replace(/_/g, " ")}: ${msg}`);

async function request(method, path, body, quiet = false) {
  const init = { method, headers: {} };
  if (body !== undefined) {
    init.headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  const res = await fetch(BASE + path, init).catch(() => { throw new Error("Can't connect. Check your internet and try again."); });
  if (res.status === 204) return null;
  // Session gone mid-use: reload so the sign-in gate shows (the gate's own /auth/me check is exempt).
  if (res.status === 401 && !quiet && !path.startsWith("/auth/")) window.location.reload();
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
    throw new Error(Array.isArray(detail) ? detail.map(fieldError).join("; ") : typeof detail === "string" ? detail : "Something went wrong, try again in a minute.");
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

const kept = new Map();   // path -> {at, data}: the last answer, for this visit to the site
const KEEP_MS = 15 * 60000, early = new Map();
/** The last answer to this GET if it is under 15 minutes old, else null: shown at once while a fresh one loads. */
export const peek = (path) => { const k = kept.get(path); return k && Date.now() - k.at < KEEP_MS ? k.data : null; };
/** Start a GET before the app is up, while it still checks who is signed in. A refusal is quiet: getKeep(path, true) then asks again. */
export const startEarly = (path) => { const p = request("GET", path, undefined, true); p.catch(() => {}); early.set(path, p); };
/** GET that remembers its answer for peek. `useEarly` takes the answer to a startEarly of the same path, once. */
export const getKeep = (path, useEarly = false) => {
  const p = useEarly && early.has(path) ? early.get(path).catch(() => request("GET", path)) : request("GET", path);
  early.delete(path);
  return p.then((data) => { kept.set(path, { at: Date.now(), data }); return data; });
};

export const qs = (params) => {
  const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== "");
  return entries.length ? "?" + new URLSearchParams(entries).toString() : "";
};
