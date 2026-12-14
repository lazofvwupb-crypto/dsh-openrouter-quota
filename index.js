/**
 * Host half of @local/openrouter-quota.
 *
 * Registers a same-origin route `GET|POST|DELETE /openrouter-quota/*` that the
 * Client panel polls. All OpenRouter calls happen here so API keys never reach
 * the page: keys are resolved per request from the DSH credential store
 * (refs OPENROUTER_API_KEY / OPENROUTER_MANAGEMENT_KEY) and only sent to
 * https://openrouter.ai. Responses expose whitelisted fields only.
 */
import http from 'node:http';
import tls from 'node:tls';

export const inject = ['webServer', 'credentials'];

const INFERENCE_REF = 'OPENROUTER_API_KEY';
const MANAGEMENT_REF = 'OPENROUTER_MANAGEMENT_KEY';
const ROUTE_PREFIX = '/openrouter-quota';

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function upstreamErrorText(payload, status) {
  const upstream = payload && payload.error && typeof payload.error.message === 'string'
    ? payload.error.message
    : null;
  const message = upstream || (status ? 'HTTP ' + status + ' from OpenRouter' : 'OpenRouter request failed');
  return { status, message };
}

/* ------------------------------------------------------------------ *
 * Transport
 *
 * Node's global fetch ignores HTTP(S)_PROXY, and this host often reaches
 * openrouter.ai only through a local proxy (Clash TUN, or an explicit
 * HTTP proxy). So requests go over a hand-rolled HTTP/1.1 GET on a TLS
 * socket, trying "direct" and "explicit proxy" (CONNECT tunnel) in turn and
 * remembering whichever worked.
 * ------------------------------------------------------------------ */

const HOST = 'openrouter.ai';
const API_PREFIX = '/api/v1';
const REQUEST_TIMEOUT_MS = 12000;
let preferredTransport = null; // 'direct' | 'proxy'

export function readProxyUrl() {
  const env = process.env;
  const raw = env.HTTPS_PROXY || env.https_proxy || env.HTTP_PROXY || env.http_proxy
    || env.ALL_PROXY || env.all_proxy || '';
  if (!raw) return null;
  const noProxy = String(env.NO_PROXY || env.no_proxy || '')
    .split(',').map((entry) => entry.trim().replace(/^\./, '').toLowerCase()).filter(Boolean);
  const hostLower = HOST.toLowerCase();
  for (const entry of noProxy) {
    if (hostLower === entry || hostLower.endsWith('.' + entry)) return null;
  }
  try {
    const parsed = new URL(raw);
    if (!parsed.hostname) return null;
    return { host: parsed.hostname, port: Number(parsed.port) || (parsed.protocol === 'https:' ? 443 : 80), auth: parsed.username ? parsed.username + ':' + parsed.password : null };
  } catch {
    return null;
  }
}

export function openTunnel(proxy, timeoutMs) {
  return new Promise((resolve, reject) => {
    const headers = { host: HOST + ':443' };
    if (proxy.auth) headers['proxy-authorization'] = 'Basic ' + Buffer.from(proxy.auth).toString('base64');
    const req = http.request({
      host: proxy.host,
      port: proxy.port,
      method: 'CONNECT',
      path: HOST + ':443',
      headers,
      timeout: timeoutMs,
    });
    req.once('connect', (res, socket) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        reject(new Error('proxy CONNECT rejected: HTTP ' + res.statusCode));
        return;
      }
      resolve(socket);
    });
    req.once('timeout', () => { req.destroy(); reject(new Error('proxy CONNECT timeout')); });
    req.once('error', reject);
    req.end();
  });
}

function openTls(underlyingSocket, timeoutMs) {
  return new Promise((resolve, reject) => {
    const options = { servername: HOST, ALPNProtocols: ['http/1.1'] };
    if (underlyingSocket) options.socket = underlyingSocket;
    else { options.host = HOST; options.port = 443; }
    const socket = tls.connect(options);
    const fail = (error) => { socket.destroy(); reject(error); };
    const timer = setTimeout(() => fail(new Error('TLS handshake timeout')), timeoutMs);
    socket.once('secureConnect', () => { clearTimeout(timer); socket.setTimeout(timeoutMs); resolve(socket); });
    socket.once('error', (error) => { clearTimeout(timer); reject(error); });
  });
}

/** Decode a chunked HTTP/1.1 body. */
function decodeChunked(buffer) {
  const chunks = [];
  let index = 0;
  while (index < buffer.length) {
    const lineEnd = buffer.indexOf('\r\n', index);
    if (lineEnd === -1) break;
    const size = parseInt(buffer.subarray(index, lineEnd).toString('ascii').split(';')[0].trim(), 16);
    if (!Number.isFinite(size)) break;
    if (size === 0) break;
    const start = lineEnd + 2;
    const end = start + size;
    if (end > buffer.length) break;
    chunks.push(buffer.subarray(start, end));
    index = end + 2;
  }
  return Buffer.concat(chunks);
}

/** Parse a complete raw HTTP/1.1 response buffer into { status, payload, raw }. */
export function parseHttpResponse(raw) {
  const headerEnd = raw.indexOf('\r\n\r\n');
  if (headerEnd === -1) throw new Error('malformed HTTP response');
  const head = raw.subarray(0, headerEnd).toString('utf8').split('\r\n');
  const statusLine = head[0] || '';
  const status = Number((statusLine.match(/^HTTP\/1\.[01] (\d{3})/) || [])[1] || 0);
  const headerMap = {};
  for (const line of head.slice(1)) {
    const at = line.indexOf(':');
    if (at > 0) headerMap[line.slice(0, at).trim().toLowerCase()] = line.slice(at + 1).trim();
  }
  let body = raw.subarray(headerEnd + 4);
  if (String(headerMap['transfer-encoding'] || '').toLowerCase().includes('chunked')) body = decodeChunked(body);
  const text = body.toString('utf8');
  let payload = null;
  try { payload = text ? JSON.parse(text) : null; } catch { payload = null; }
  return { status, payload, raw: text };
}

/**
 * Minimal HTTP/1.1 GET over an established TLS socket. Implemented by hand so
 * the proxied path never depends on `https.request` agent internals: the same
 * function serves a direct socket and a CONNECT-tunnelled one.
 */
function httpGetOverTls(socket, path, headers) {
  return new Promise((resolve, reject) => {
    const lines = ['GET ' + path + ' HTTP/1.1', 'Host: ' + HOST];
    for (const [name, value] of Object.entries(headers)) lines.push(name + ': ' + value);
    lines.push('Accept-Encoding: identity', 'Connection: close', '', '');
    const buffers = [];
    let settled = false;
    const done = (fn, value) => { if (!settled) { settled = true; socket.destroy(); fn(value); } };
    socket.on('data', (chunk) => buffers.push(chunk));
    socket.once('end', () => {
      try {
        done(resolve, parseHttpResponse(Buffer.concat(buffers)));
      } catch (error) {
        done(reject, error);
      }
    });
    socket.once('timeout', () => done(reject, new Error('response timeout')));
    socket.once('error', (error) => done(reject, error));
    socket.write(lines.join('\r\n'));
  });
}

async function requestOnce(path, headers, transport, timeoutMs) {
  let underlying = null;
  if (transport === 'proxy') {
    const proxy = readProxyUrl();
    if (!proxy) throw new Error('no proxy configured');
    underlying = await openTunnel(proxy, timeoutMs);
  }
  let socket;
  try {
    socket = await openTls(underlying, timeoutMs);
  } catch (error) {
    if (underlying) underlying.destroy();
    throw error;
  }
  return httpGetOverTls(socket, path, headers);
}

export async function requestOpenRouter(path, apiKey) {
  const headers = { authorization: 'Bearer ' + apiKey, accept: 'application/json' };
  const candidates = preferredTransport
    ? [preferredTransport, preferredTransport === 'direct' ? 'proxy' : 'direct']
    : ['direct', 'proxy'];
  const failures = [];
  for (const transport of candidates) {
    if (transport === 'proxy' && !readProxyUrl()) continue;
    try {
      const result = await requestOnce(API_PREFIX + path, headers, transport, REQUEST_TIMEOUT_MS);
      preferredTransport = transport;
      return result;
    } catch (error) {
      failures.push(transport + ': ' + (error && error.message ? error.message : String(error)));
    }
  }
  return { status: 0, payload: null, error: failures.join(' | ') || 'network unreachable' };
}

function num(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function pickKeyData(data) {
  if (!data || typeof data !== 'object') return null;
  return {
    label: typeof data.label === 'string' ? data.label : null,
    isManagementKey: data.is_management_key === true,
    limit: num(data.limit),
    limitRemaining: num(data.limit_remaining),
    limitReset: typeof data.limit_reset === 'string' ? data.limit_reset : null,
    usage: num(data.usage),
    usageDaily: num(data.usage_daily),
    usageWeekly: num(data.usage_weekly),
    usageMonthly: num(data.usage_monthly),
    isFreeTier: data.is_free_tier === true,
    freeModelDaily: pickFreeModelDaily(data.free_model_daily_requests),
  };
}

/** `free_model_daily_requests: { used, limit, remaining }` — the Free-model day cap. */
function pickFreeModelDaily(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const used = num(raw.used);
  const limit = num(raw.limit);
  const remaining = num(raw.remaining) ?? (used !== null && limit !== null ? Math.max(0, limit - used) : null);
  if (used === null && limit === null) return null;
  return { used, limit, remaining };
}

function pickCredits(data) {
  if (!data || typeof data !== 'object') return null;
  const totalCredits = num(data.total_credits);
  const totalUsage = num(data.total_usage);
  return {
    totalCredits,
    totalUsage,
    balance: totalCredits !== null && totalUsage !== null ? totalCredits - totalUsage : null,
  };
}

function aggregateActivity(rows) {
  const byDate = new Map();
  const byModel = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row || typeof row !== 'object') continue;
    const date = typeof row.date === 'string' ? row.date : null;
    const usage = num(row.usage) ?? 0;
    if (date) byDate.set(date, (byDate.get(date) ?? 0) + usage);
    const model = typeof row.model === 'string' && row.model ? row.model : 'unknown';
    const requests = num(row.requests) ?? 0;
    const entry = byModel.get(model) ?? { model, usage: 0, requests: 0 };
    entry.usage += usage;
    entry.requests += requests;
    byModel.set(model, entry);
  }
  const daily = [...byDate.entries()]
    .map(([date, usage]) => ({ date, usage: Math.round(usage * 10000) / 10000 }))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  const models = [...byModel.values()]
    .map((entry) => ({ ...entry, usage: Math.round(entry.usage * 10000) / 10000 }))
    .sort((a, b) => b.usage - a.usage)
    .slice(0, 5);
  return { daily, models };
}

async function resolveValue(ctx, ref) {
  const resolved = await ctx.credentials.resolve(ref);
  const value = resolved && typeof resolved.value === 'string' ? resolved.value.trim() : '';
  return value || null;
}

async function statusPayload(ctx) {
  const inference = await ctx.credentials.describe(INFERENCE_REF);
  const management = await ctx.credentials.describe(MANAGEMENT_REF);
  return {
    inferenceConfigured: inference.configured === true,
    managementConfigured: management.configured === true,
    inferenceMasked: inference.masked ?? null,
    managementMasked: management.masked ?? null,
  };
}

/** `/credits` with the inference key first, the management key as a fallback. */
async function requestCredits(primaryKey, managementKey) {
  if (!primaryKey) return null;
  const first = await requestOpenRouter('/credits', primaryKey);
  if (first.status >= 200 && first.status < 300) return first;
  if (managementKey && managementKey !== primaryKey) {
    return requestOpenRouter('/credits', managementKey);
  }
  return first;
}

async function overview(ctx) {
  const managementKey = await resolveValue(ctx, MANAGEMENT_REF);
  const inferenceKey = await resolveValue(ctx, INFERENCE_REF);
  const keyForAccount = managementKey ?? inferenceKey;
  if (!keyForAccount) {
    return jsonResponse({ error: { code: 'not-configured', message: 'No OpenRouter key configured. Paste a key in the panel settings.' } }, 200);
  }
  const [keyResult, creditsResult, activityResult] = await Promise.all([
    requestOpenRouter('/key', inferenceKey ?? managementKey),
    // `/credits` answers for ordinary inference keys on accounts that predate
    // provisioning keys; fall back to the management key when it does not.
    requestCredits(inferenceKey ?? managementKey, managementKey),
    managementKey ? requestOpenRouter('/activity', managementKey) : Promise.resolve(null),
  ]);
  if (keyResult.status === 401) {
    return jsonResponse({ error: { code: 'invalid-key', message: 'OpenRouter rejected the key (401). Check the key in settings.' } }, 200);
  }
  if (keyResult.status === 0 || keyResult.status < 200 || keyResult.status >= 300) {
    const detail = keyResult.error ? String(keyResult.error) : upstreamErrorText(keyResult.payload, keyResult.status).message;
    return jsonResponse({ error: { code: 'upstream', message: 'OpenRouter /key request failed: ' + detail } }, 200);
  }
  const key = pickKeyData(keyResult.payload && keyResult.payload.data);
  let credits = null;
  let creditsError = null;
  if (creditsResult) {
    if (creditsResult.status >= 200 && creditsResult.status < 300) {
      credits = pickCredits(creditsResult.payload && creditsResult.payload.data);
    } else {
      creditsError = upstreamErrorText(creditsResult.payload, creditsResult.status).message;
    }
  }
  let activity = null;
  let activityError = null;
  if (activityResult) {
    if (activityResult.status >= 200 && activityResult.status < 300) {
      activity = aggregateActivity(activityResult.payload && activityResult.payload.data);
    } else {
      activityError = upstreamErrorText(activityResult.payload, activityResult.status).message;
    }
  }
  return jsonResponse({
    key,
    credits,
    creditsError,
    activity,
    activityError,
    needsManagementKey: !managementKey,
    transport: preferredTransport,
    proxyConfigured: readProxyUrl() !== null,
    fetchedAt: new Date().toISOString(),
  });
}

export function apply(ctx) {
  const dispose = ctx.webServer.register({
    kind: 'prefix',
    path: ROUTE_PREFIX,
    resource: async (request) => {
      const url = new URL(request.url);
      const sub = url.pathname.slice(ROUTE_PREFIX.length) || '/';
      try {
        if (request.method === 'GET' && sub === '/status') {
          return jsonResponse(await statusPayload(ctx));
        }
        if (request.method === 'GET' && sub === '/overview') {
          return await overview(ctx);
        }
        if (request.method === 'POST' && sub === '/key') {
          const body = await request.json().catch(() => null);
          const apiKey = body && typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
          const managementKey = body && typeof body.managementKey === 'string' ? body.managementKey.trim() : '';
          if (apiKey) await ctx.credentials.set(INFERENCE_REF, apiKey);
          if (managementKey) await ctx.credentials.set(MANAGEMENT_REF, managementKey);
          if (!apiKey && !managementKey) {
            return jsonResponse({ error: { code: 'bad-request', message: 'Empty key.' } }, 400);
          }
          return jsonResponse(await statusPayload(ctx));
        }
        if (request.method === 'DELETE' && sub === '/key') {
          await ctx.credentials.unset(INFERENCE_REF).catch(() => {});
          await ctx.credentials.unset(MANAGEMENT_REF).catch(() => {});
          return jsonResponse(await statusPayload(ctx));
        }
        return jsonResponse({ error: { code: 'not-found', message: 'Unknown route: ' + request.method + ' ' + sub } }, 404);
      } catch (error) {
        return jsonResponse({ error: { code: 'internal', message: String(error) } }, 500);
      }
    },
  });
  ctx.effect(() => dispose);
}
