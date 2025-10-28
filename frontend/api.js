/* api.js — robusto con timeout, 401 auto-logout y baseURL configurable */
const API = (() => {
  let token = null;
  let base = "http://localhost:3000"; // 👈 URL del backend
  let defaultTimeout = 12000;

  const setBase = (b) => { base = (b || "").replace(/\/+$/,""); };
  const getBase = () => base;

  const setToken = (t) => { token = t; localStorage.setItem("mm-token", t || ""); };
  const getToken = () => token || localStorage.getItem("mm-token") || null;

  const headers = (hasBody=false) => {
    const h = { "Accept": "application/json" };
    if (hasBody) h["Content-Type"] = "application/json";
    const t = getToken();
    if (t) h["Authorization"] = "Bearer " + t;
    return h;
  };

  async function request(method, path, { body, timeout } = {}) {
    const url = base + path;
    const ctrl = new AbortController();
    const id = setTimeout(() => ctrl.abort(), timeout ?? defaultTimeout);

    let res;
    try {
      res = await fetch(url, {
        method,
        headers: headers(!!body),
        body: body ? JSON.stringify(body) : undefined,
        signal: ctrl.signal
      });
    } catch (err) {
      clearTimeout(id);
      throw { status: 0, error: "Error de conexión", cause: err?.message };
    } finally {
      clearTimeout(id);
    }

    const data = await safeJson(res);
    if (!res.ok) {
      if (res.status === 401) {
        localStorage.removeItem("mm-token");
        if (!location.pathname.endsWith("index.html")) location.href = "index.html";
      }
      throw { status: res.status, error: data?.error || data?.message || "Error en la solicitud", details: data };
    }
    return data;
  }

  async function safeJson(res) {
    const text = await res.text();
    if (!text) return null;
    try { return JSON.parse(text); } catch { return { raw: text }; }
  }

  const get  = (p) => request("GET", p);
  const del  = (p) => request("DELETE", p);
  const post = (p, body) => request("POST", p, { body });
  const patch= (p, body) => request("PATCH", p, { body });

  return { setBase, getBase, setToken, getToken, get, post, del, patch };
})();
