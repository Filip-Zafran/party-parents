const encoder = new TextEncoder();
const SESSION_COOKIE = "__Host-kink_y_party_parents";
const SESSION_SECONDS = 12 * 60 * 60;
const LOGIN_PATH = "/_auth/login";
const LOGOUT_PATH = "/_auth/logout";

function base64UrlEncode(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
}

function base64UrlDecode(value) {
  const normalized = value.replaceAll("-", "+").replaceAll("_", "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
}

async function hmacKey(secret) {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

async function createSession(secret) {
  const expiresAt = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
  const nonce = new Uint8Array(24);
  crypto.getRandomValues(nonce);
  const payload = `${expiresAt}.${base64UrlEncode(nonce)}`;
  const signature = await crypto.subtle.sign("HMAC", await hmacKey(secret), encoder.encode(payload));
  return `${base64UrlEncode(encoder.encode(payload))}.${base64UrlEncode(new Uint8Array(signature))}`;
}

async function isValidSession(value, secret) {
  if (!value || value.length > 512) return false;
  try {
    const [payloadPart, signaturePart, extra] = value.split(".");
    if (!payloadPart || !signaturePart || extra !== undefined) return false;
    const payloadBytes = base64UrlDecode(payloadPart);
    const payload = new TextDecoder().decode(payloadBytes);
    const [expiryPart, nonce, rest] = payload.split(".");
    if (!/^\d+$/u.test(expiryPart) || !nonce || rest !== undefined) return false;
    if (Number(expiryPart) <= Math.floor(Date.now() / 1000)) return false;
    return await crypto.subtle.verify(
      "HMAC",
      await hmacKey(secret),
      base64UrlDecode(signaturePart),
      payloadBytes,
    );
  } catch {
    return false;
  }
}

function getCookie(request, name) {
  const cookieHeader = request.headers.get("Cookie") || "";
  for (const item of cookieHeader.split(";")) {
    const separator = item.indexOf("=");
    if (separator < 0) continue;
    if (item.slice(0, separator).trim() === name) return item.slice(separator + 1).trim();
  }
  return "";
}

async function passwordMatches(candidate, expected) {
  const [candidateHash, expectedHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(candidate)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);
  return crypto.subtle.timingSafeEqual(candidateHash, expectedHash);
}

function responseHeaders(extra = {}) {
  return {
    "Cache-Control": "no-store, private",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    ...extra,
  };
}

function loginPage(error = false) {
  return new Response(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex,nofollow,noarchive">
  <title>Welcome in · Kink-y Party Parents</title>
  <style>
    :root{color-scheme:light;--ink:#252d3b;--muted:#697284;--cream:#f8f5ef;--paper:#fffefa;--purple:#7358a5;--purple-dark:#594281;--line:#e9e4dc;--shadow:0 20px 60px rgba(58,45,77,.09)}
    *{box-sizing:border-box}body{min-height:100vh;margin:0;padding:24px;display:grid;place-items:center;background:var(--cream);color:var(--ink);font:16px/1.5 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}.card{width:min(100%,420px);padding:34px;background:var(--paper);border:1px solid var(--line);border-radius:26px;box-shadow:var(--shadow);text-align:center}.mark{width:50px;height:50px;margin:0 auto 17px;display:grid;place-items:center;border-radius:17px;background:var(--purple);color:#fff;font-size:1.35rem}.eyebrow{color:var(--purple);font-size:.73rem;font-weight:800;letter-spacing:.13em;text-transform:uppercase}h1{font-size:2rem;line-height:1.1;margin:11px 0}p{color:var(--muted);font-size:.9rem}.form{text-align:left;margin-top:22px}label{display:block;font-size:.8rem;font-weight:800;margin-bottom:7px}input{width:100%;margin-bottom:13px;border:1px solid #e6e2ec;background:#fffefa;border-radius:11px;padding:13px;color:var(--ink);font:inherit;outline:none}input:focus{border-color:#9c85c4;box-shadow:0 0 0 3px #7358a51c}button{width:100%;padding:13px 20px;border:0;border-radius:999px;background:var(--purple);color:white;font:700 1rem system-ui;cursor:pointer}button:hover{background:var(--purple-dark)}.error{margin:12px 0 0;color:#a63737;font-size:.82rem}
  </style>
</head>
<body>
  <main class="card">
    <div class="mark" aria-hidden="true">✦</div>
    <span class="eyebrow">A private little sleepover</span>
    <h1>Welcome in</h1>
    <p>Enter the family password to visit Kink-y Party Parents.</p>
    <form class="form" action="${LOGIN_PATH}" method="post">
      <label for="password">Password</label>
      <input id="password" name="password" type="password" autocomplete="current-password" required autofocus>
      <button type="submit">Unlock website&nbsp; →</button>
      ${error ? '<p class="error" role="alert">That password didn’t match. Please try again.</p>' : ""}
    </form>
  </main>
</body>
</html>`, {
    status: error ? 401 : 200,
    headers: responseHeaders({ "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'" }),
  });
}

function redirect(location, extra = {}) {
  return new Response(null, {
    status: 303,
    headers: responseHeaders({ Location: location, ...extra }),
  });
}

function originIsSame(request, url) {
  const origin = request.headers.get("Origin");
  return origin === url.origin;
}

async function handleLogin(request, env, url) {
  if (request.method === "GET") return loginPage();
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405, headers: responseHeaders({ Allow: "GET, POST" }) });
  if (!originIsSame(request, url)) return new Response("Forbidden", { status: 403, headers: responseHeaders() });

  const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
  const limit = await env.LOGIN_RATE_LIMIT.limit({ key: clientIp });
  if (!limit.success) {
    return new Response("Too many attempts. Please wait a minute and try again.", {
      status: 429,
      headers: responseHeaders({ "Retry-After": "60", "Content-Type": "text/plain; charset=utf-8" }),
    });
  }

  const contentLength = Number(request.headers.get("Content-Length") || "0");
  if (contentLength > 4096) return new Response("Request too large", { status: 413, headers: responseHeaders() });

  let form;
  try {
    form = await request.formData();
  } catch {
    return new Response("Invalid request", { status: 400, headers: responseHeaders() });
  }
  const supplied = form.get("password");
  if (typeof supplied !== "string" || supplied.length > 1024 || !(await passwordMatches(supplied, env.SITE_PASSWORD))) {
    return loginPage(true);
  }

  const session = await createSession(env.SESSION_SECRET);
  const cookie = `${SESSION_COOKIE}=${session}; Path=/; Max-Age=${SESSION_SECONDS}; Secure; HttpOnly; SameSite=Strict`;
  return redirect("/", { "Set-Cookie": cookie });
}

export default {
  async fetch(request, env) {
    if (
      !env.SITE_PASSWORD ||
      encoder.encode(env.SITE_PASSWORD).byteLength < 24 ||
      encoder.encode(env.SITE_PASSWORD).byteLength > 1024 ||
      !env.SESSION_SECRET ||
      encoder.encode(env.SESSION_SECRET).byteLength < 64
    ) {
      return new Response("Authentication is not configured with strong secrets.", {
        status: 503,
        headers: responseHeaders({ "Content-Type": "text/plain; charset=utf-8" }),
      });
    }

    const url = new URL(request.url);
    if (url.pathname === LOGIN_PATH) return handleLogin(request, env, url);

    if (url.pathname === LOGOUT_PATH) {
      if (request.method !== "POST") return new Response("Method not allowed", { status: 405, headers: responseHeaders({ Allow: "POST" }) });
      if (!originIsSame(request, url)) return new Response("Forbidden", { status: 403, headers: responseHeaders() });
      return redirect(LOGIN_PATH, { "Set-Cookie": `${SESSION_COOKIE}=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Strict` });
    }

    const session = getCookie(request, SESSION_COOKIE);
    if (!(await isValidSession(session, env.SESSION_SECRET))) return loginPage();
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", { status: 405, headers: responseHeaders({ Allow: "GET, HEAD" }) });
    }

    const asset = await env.ASSETS.fetch(request);
    const headers = new Headers(asset.headers);
    for (const [name, value] of Object.entries(responseHeaders({ "Content-Security-Policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data:; form-action 'self'; base-uri 'self'; frame-ancestors 'none'; object-src 'none'; upgrade-insecure-requests" }))) headers.set(name, value);
    return new Response(asset.body, { status: asset.status, statusText: asset.statusText, headers });
  },
};
