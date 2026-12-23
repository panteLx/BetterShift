/* BetterShift Android-only document-start transport. The server's actual React
 * components, CSS, fonts and icons are not replaced. */
(() => {
  "use strict";
  if (window.top !== window || window.__betterShiftOffline) return;
  window.__betterShiftOffline = true;
  const rawFetch = window.fetch.bind(window);
  const onlineGetter = Object.getOwnPropertyDescriptor(Navigator.prototype, "onLine")?.get;
  const physicalOnline = () => onlineGetter ? onlineGetter.call(navigator) : true;
  // React Query and the existing calendar's write controls must remain usable
  // while our durable transport is available. Actual connection state is
  // displayed separately below. Do not affect ordinary browser sessions.
  try {
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true });
    window.addEventListener("offline", e => { e.stopImmediatePropagation(); setStatus("offline"); }, true);
  } catch (_) { /* Some WebView versions do not permit overriding the property. */ }

  const DB_NAME = "bettershift-android-offline-v1";
  const db = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore("records");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  async function read(key) {
    const d = await db;
    return new Promise((resolve, reject) => {
      const req = d.transaction("records", "readonly").objectStore("records").get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function write(key, value) {
    const d = await db;
    return new Promise((resolve, reject) => {
      const tx = d.transaction("records", "readwrite");
      tx.objectStore("records").put(value, key);
      tx.oncomplete = () => resolve();
      tx.onabort = tx.onerror = () => reject(tx.error || Error("Offline storage failed"));
    });
  }
  let serial = Promise.resolve();
  const locked = task => {
    const next = serial.then(task, task);
    serial = next.catch(() => {});
    return next;
  };
  let account = null, active = null, sessionCheck = null, status = "connecting", replaying = false;
  const ready = read("active").then(async id => {
    if (typeof id !== "string" || !id) return;
    const previous = await read("account:" + id);
    if (!previous?.session?.user?.id || previous.session.user.id !== id) return;
    account = previous; active = id;
    // The server may have accepted an operation immediately before a crash.
    // Never blindly replay an ambiguous non-idempotent write.
    for (const op of account.queue) if (op.state === "sending") {
      op.state = "blocked"; op.reason = "Interrupted upload; verify the server before retrying.";
    }
    await save();
  }).catch(() => { account = null; active = null; });
  const save = async () => { if (account && active) await write("account:" + active, account); };
  const json = (data, code = 200) => new Response(JSON.stringify(data), {
    status: code, headers: { "Content-Type": "application/json", "X-BetterShift-Offline": "1" }
  });
  const fail = (message, code = 503) => json({ error: message }, code);
  const keyFor = u => {
    const q = new URLSearchParams(u.search); q.sort();
    return u.pathname + (q.size ? "?" + q : "");
  };
  const shiftPath = /^\/api\/shifts\/([^/]+)$/;
  const signupPath = /^\/api\/shifts\/([^/]+)\/signups(?:\/([^/]+))?$/;
  const allowedRead = p => [
    "/api/calendars", "/api/shifts", "/api/shifts/stats", "/api/presets", "/api/notes",
    "/api/external-syncs", "/api/user/view-settings", "/api/announcements",
    "/api/version", "/api/releases"
  ].includes(p) || /^\/api\/calendars\/[^/]+\/(?:members|custom-fields)$/.test(p)
    || shiftPath.test(p) || signupPath.test(p);
  const allowedWrite = (p,m) =>
    (p === "/api/shifts" && m === "POST") ||
    (shiftPath.test(p) && !p.endsWith("/stats") && ["PUT","DELETE"].includes(m)) ||
    (signupPath.test(p) && ["POST","DELETE"].includes(m));
  function cleanSession(data) {
    if (!data?.user?.id) return null;
    const session = { ...(data.session || {}) };
    delete session.token;
    return { user: data.user, session };
  }
  async function timedFetch(input, timeout = 6500) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try { return await rawFetch(new Request(input, { signal: controller.signal })); }
    finally { clearTimeout(timer); }
  }
  async function validateSession(force = false) {
    await ready;
    if (sessionCheck) return sessionCheck;
    if (!force && status === "online" && account) return true;
    sessionCheck = (async () => {
      if (!physicalOnline()) { setStatus("offline"); return false; }
      let r;
      try {
        r = await timedFetch(new Request(location.origin + "/api/auth/get-session", {
          credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" }
        }));
      } catch (_) { setStatus("offline"); return false; }
      if (!r.ok && r.status !== 401 && r.status !== 403) {
        setStatus([502,503,504].includes(r.status) ? "offline" : "unavailable"); return false;
      }
      let live = null;
      if (r.ok) { try { live = cleanSession(await r.json()); } catch (_) { setStatus("unavailable"); return false; } }
      await locked(async () => {
        if (!live) {
          // A live server said the session is invalid: never serve its old data.
          active = null; account = null; await write("active", null);
        } else {
          const id = live.user.id;
          const next = id === active && account ? account : await read("account:" + id);
          account = next || { session: live, cache: {}, queue: [], ids: {} };
          account.session = live; active = id;
          await save(); await write("active", id);
        }
      });
      setStatus(live ? "online" : "signin");
      return !!live;
    })().catch(() => { setStatus("unavailable"); return false; }).finally(() => { sessionCheck = null; });
    return sessionCheck;
  }
  // Cache only the scheduler API allowlist; never cache admin/auth credentials,
  // password requests, invitation links, exports, or arbitrary site responses.
  const copy = obj => JSON.parse(JSON.stringify(obj));
  function shiftRows() {
    const rows = new Map();
    if (!account) return rows;
    for (const [k,v] of Object.entries(account.cache)) {
      if (k.startsWith("/api/shifts?") && !new URL(k,location.origin).searchParams.has("date") && Array.isArray(v)) {
        for (const s of v) if (s?.id) rows.set(s.id, copy(s));
      }
    }
    return rows;
  }
  const lookup = id => shiftRows().get(id);
  function memberFor(id) {
    const self = account?.session?.user;
    if (self?.id === id) return { id, name: self.name, image: self.image };
    for (const [key, members] of Object.entries(account?.cache || {})) {
      if (key.endsWith("/members") && Array.isArray(members)) {
        const found = members.find(m => m.id === id);
        if (found) return found;
      }
    }
    return { id, name: id, image: null };
  }
  function overlay() {
    const rows = shiftRows();
    for (const op of account?.queue || []) {
      const path = op.path;
      const sm = path.match(shiftPath), gm = path.match(signupPath);
      const body = op.body || {};
      if (path === "/api/shifts" && op.method === "POST") {
        const cal = (account.cache["/api/calendars"] || []).find(c => c.id === body.calendarId);
        const preset = Object.entries(account.cache).filter(([key])=>key.startsWith("/api/presets?"))
          .flatMap(([,x]) => Array.isArray(x) ? x : []).find(x => x?.id === body.presetId);
        rows.set(op.tempId, { ...preset, ...body, id: op.tempId,
          calendar: cal ? {id:cal.id,name:cal.name,color:cal.color} : undefined,
          title: body.title || preset?.title || "Shift", color: body.color || preset?.color || "#2563eb",
          isAllDay: body.isAllDay ?? preset?.isAllDay ?? false,
          startTime: body.startTime || preset?.startTime || "00:00", endTime: body.endTime || preset?.endTime || "00:00",
          createdAt: op.at, updatedAt: op.at, createdBy: active,
          signups: (body.signupUserIds || []).map(memberFor) });
      } else if (gm) {
        const row = rows.get(decodeURIComponent(gm[1])); if (!row) continue;
        const id = op.method === "POST" ? (body.userId || active) : decodeURIComponent(gm[2] || "");
        const list = (row.signups || []).filter(m => m.id !== id);
        if (op.method === "POST") list.push(memberFor(id));
        row.signups = list;
      } else if (sm) {
        const id = decodeURIComponent(sm[1]), row = rows.get(id);
        if (op.method === "DELETE") rows.delete(id);
        else if (row) rows.set(id,{...row,...body,id,updatedAt:op.at});
      }
    }
    return rows;
  }
  function cached(u) {
    if (!account) return undefined;
    const key = keyFor(u);
    if (u.pathname === "/api/shifts" && u.searchParams.has("calendarId")) {
      const cal = u.searchParams.get("calendarId");
      const known = Object.keys(account.cache).some(k => {
        const x = new URL(k, location.origin);
        return x.pathname === "/api/shifts" && x.searchParams.get("calendarId") === cal && !x.searchParams.has("date");
      });
      if (!known) return account.cache[key];
      const date = u.searchParams.get("date");
      return [...overlay().values()].filter(s => s.calendarId === cal && (!date || String(s.date).slice(0,10) === date));
    }
    const gm = u.pathname.match(signupPath);
    if (gm) {
      const row = overlay().get(decodeURIComponent(gm[1]));
      return row ? row.signups || [] : account.cache[key];
    }
    const sm = u.pathname.match(shiftPath);
    if (sm && !u.pathname.endsWith("/stats")) return overlay().get(decodeURIComponent(sm[1]));
    return account.cache[key];
  }
  function setStatus(value) { status = value; renderStatus(); }
  function renderStatus() {
    if (!document.body) return;
    const queue = account?.queue || [];
    const blocked = queue.filter(op => op.state === "blocked").length;
    let bar = document.getElementById("bettershift-android-sync");
    if ((status === "online" || status === "signin") && !queue.length) { bar?.remove(); return; }
    if (!bar) {
      bar = document.createElement("button");
      bar.id = "bettershift-android-sync"; bar.type = "button";
      bar.setAttribute("aria-label", "Android offline synchronization status");
      // Use the original theme variables rather than native Android controls.
      Object.assign(bar.style, {position:"fixed",bottom:"max(70px, env(safe-area-inset-bottom))",
        right:"10px",zIndex:"2147483647",maxWidth:"85vw",border:"1px solid var(--line,#d0d5dd)",
        background:"var(--surface-card,#fff)",color:"var(--fg-strong,#101828)",borderRadius:"10px",
        padding:"8px 12px",font:"inherit",fontSize:"12px",boxShadow:"0 2px 8px #0002"});
      bar.onclick = async () => {
        if (blocked || account?.queue.some(op => op.state === "blocked")) {
          const blockedOp = account.queue.find(op => op.state === "blocked");
          if (confirm("Sync needs review: " + blockedOp.reason +
            "\n\nDiscard ALL pending local changes? Server records will not be deleted. Cancel to keep changes.")) {
            await locked(async () => { if (account) { account.queue = []; await save(); } });
            location.reload();
          }
        } else { await replay(); renderStatus(); }
      };
      document.body.appendChild(bar);
    }
    bar.textContent = blocked ? blocked + " sync conflict(s) · review" :
      status === "signin" ? "Sign in to enable offline sync" :
      status === "online" ? queue.length + " changes pending · sync" :
      status === "connecting" ? "Preparing offline access…" :
      "Offline / server unavailable" + (queue.length ? " · " + queue.length + " pending" : " · cached data");
  }
  document.addEventListener("DOMContentLoaded", renderStatus);
  function makeId() {
    const bytes = new Uint8Array(16); crypto.getRandomValues(bytes);
    return "offline-" + [...bytes].map(x => x.toString(16).padStart(2,"0")).join("");
  }
  async function enqueue(req, u) {
    if (!account || !active) return fail("Sign in online and load this calendar before working offline");
    let body = {};
    if (req.method !== "DELETE") {
      try { body = await req.clone().json(); } catch (_) { return fail("Invalid offline request",400); }
    }
    return locked(async () => {
      if (!account || !active) return fail("Sign in first");
      const gm = u.pathname.match(signupPath), sm = u.pathname.match(shiftPath);
      const id = gm ? decodeURIComponent(gm[1]) : sm ? decodeURIComponent(sm[1]) : null;
      const row = id ? overlay().get(id) : null;
      if (id && !row) return fail("This shift is not cached",404);
      if (row?.syncedFromExternal || row?.externalSyncId) return fail("Imported shifts are read-only",403);
      const calId = row?.calendarId || body.calendarId;
      const cal = (account.cache["/api/calendars"] || []).find(c => c.id === calId);
      if (!cal || !cached(new URL("/api/shifts?calendarId=" + encodeURIComponent(calId),location.origin)))
        return fail("Load the calendar online before editing it offline");
      const can = cap => cal.ownerId === active || (cal.capabilities || []).includes(cap);
      if (gm) {
        const target = req.method === "POST" ? body.userId || active : decodeURIComponent(gm[2] || "");
        if (!target || cal.signupsEnabled === false || !can(target === active ? "signUpSelf" : "signUpOthers"))
          return fail("Signup permission is not cached",403);
        if (req.method === "POST" && row.signupCapacity != null &&
          (row.signups || []).length >= row.signupCapacity &&
          !(row.signups || []).some(m => m.id === target)) return fail("Shift signup capacity reached",409);
      } else if (req.method === "POST") {
        if (!can("createShift") && !(body.presetId && can("stampPreset"))) return fail("Write access required",403);
      } else {
        const verb = req.method === "PUT" ? "edit" : "delete";
        if (!can(verb + "AnyShift") && !(can(verb + "OwnShift") && (!row.createdBy || row.createdBy === active)))
          return fail("Write access required",403);
      }
      const tempId = u.pathname === "/api/shifts" ? makeId() : null;
      const operation = { id:makeId(),method:req.method,path:u.pathname,body,tempId,
        at:new Date().toISOString(),baseUpdated:id ? lookup(id)?.updatedAt || null : null,state:"pending" };
      account.queue.push(operation);
      try { await save(); } catch (_) { account.queue.pop(); return fail("Offline storage full; change was not saved",507); }
      renderStatus();
      if (gm) return req.method === "DELETE" ? json({success:true}) : json(overlay().get(id).signups,201);
      if (req.method === "DELETE") return json({success:true});
      return json(overlay().get(tempId || id),req.method === "POST" ? 201 : 200);
    });
  }
  // Reconcile only when the current server session belongs to the queued account.
  // PUT/DELETE use last cached updatedAt; ambiguous creates are stopped for review.
  async function replay() {
    await ready;
    if (replaying || !physicalOnline()) return;
    replaying = true;
    try {
      if (!await validateSession(true) || !account) return;
      await locked(async () => {
        if (!account || !active) return;
        while (account.queue.length) {
          const op = account.queue[0];
          if (op.state !== "pending") break;
          let p = op.path;
          for (const [local,remote] of Object.entries(account.ids || {}))
            p = p.replace("/"+local, "/"+encodeURIComponent(remote));
          const gm = p.match(signupPath), sm = p.match(shiftPath);
          try {
            if (gm) {
              const listPath = "/api/shifts/" + gm[1] + "/signups";
              const check = await timedFetch(new Request(location.origin+listPath,{credentials:"same-origin",cache:"no-store"}));
              if (!check.ok) throw Error("Signup check HTTP " + check.status);
              const members = await check.json();
              const target = op.method === "POST" ? op.body.userId || active : decodeURIComponent(gm[2] || "");
              const exists = members.some(m => m.id === target);
              if (exists === (op.method === "POST")) { account.queue.shift(); await save(); continue; }
            } else if (sm) {
              const check = await timedFetch(new Request(location.origin+p,{credentials:"same-origin",cache:"no-store"}));
              if (check.status === 404 && op.method === "DELETE") { account.queue.shift(); await save(); continue; }
              if (!check.ok) throw Error("Shift check HTTP " + check.status);
              const remote = await check.json();
              if (!op.baseUpdated || String(remote.updatedAt) !== String(op.baseUpdated))
                throw Error("Shift was changed on the server; review the local edit");
            }
          } catch (e) {
            if (e.name === "TypeError" || e.name === "AbortError") { setStatus("offline"); break; }
            op.state = "blocked"; op.reason = String(e.message); await save(); break;
          }
          op.state = "sending";
          await save(); // durable before transmission
          try {
            const options = {method:op.method,credentials:"same-origin",headers:{"Content-Type":"application/json"}};
            if (op.method !== "DELETE") options.body = JSON.stringify(op.body);
            const result = await timedFetch(new Request(location.origin+p,options),20000);
            if (!result.ok) {
              op.state = "blocked"; op.reason = "Server rejected change (HTTP "+result.status+")";
              try { op.reason += ": "+(await result.json()).error; } catch (_) {}
              await save(); break;
            }
            const response = await result.json().catch(()=>null);
            if (op.tempId) {
              if (!response?.id) { op.state="blocked";op.reason="Create reply has no shift ID; verify server.";await save();break; }
              account.ids[op.tempId] = response.id;
            }
            // Keep subsequent edits of this same shift tied to its new version.
            if (response?.id && response?.updatedAt) {
              const oldId = op.tempId || (sm ? decodeURIComponent(sm[1]) : response.id);
              for (const next of account.queue.slice(1)) {
                if (next.path === "/api/shifts/"+oldId || next.path === "/api/shifts/"+response.id)
                  next.baseUpdated = response.updatedAt;
              }
            }
            // Refresh the affected base cache before removing the overlay.
            const id = gm ? decodeURIComponent(gm[1]) : sm ? decodeURIComponent(sm[1]) : response?.id;
            const previous = id ? lookup(id) : null;
            const calId = op.body.calendarId || response?.calendarId || previous?.calendarId;
            if (calId) {
              const u = new URL("/api/shifts?calendarId="+encodeURIComponent(calId),location.origin);
              try {
                const fresh = await timedFetch(new Request(u,{credentials:"same-origin",cache:"no-store"}));
                if (fresh.ok) account.cache[keyFor(u)] = await fresh.json();
              } catch (_) {}
            }
            account.queue.shift(); await save();
          } catch (e) {
            // A lost reply may mean the write actually succeeded. Signups can
            // be verified idempotently; other writes need explicit review.
            op.state = gm ? "pending" : "blocked";
            op.reason = "Upload interrupted; verify server before retrying.";
            await save(); setStatus("offline"); break;
          }
        }
      });
    } finally { replaying = false; renderStatus(); }
  }

  window.fetch = async function(input, init) {
    const req = new Request(input, init), u = new URL(req.url);
    if (u.origin !== location.origin || !u.pathname.startsWith("/api/")) return rawFetch(req);
    await ready;
    if (u.pathname === "/api/auth/get-session" && req.method === "GET") {
      const ok = await validateSession(true);
      if (ok) return json(account.session);
      if (status === "offline" && account) return json(account.session);
      if (status === "signin") return json(null);
      return fail("Session check unavailable");
    }
    if (u.pathname.startsWith("/api/auth/") && req.method !== "GET") {
      if (account?.queue.length && /sign-out|sign-in|delete-account/.test(u.pathname))
        return fail("Synchronize or discard pending changes before changing accounts",409);
      const result = await rawFetch(req);
      if (result.ok && /sign-out|delete-account/.test(u.pathname)) {
        await locked(async () => {
          if (active) await write("account:"+active, null);
          account=null; active=null; await write("active",null); setStatus("signin");
        });
      }
      if (result.ok && /sign-in|sign-up/.test(u.pathname)) await validateSession(true);
      return result;
    }
    if (req.method === "GET" && allowedRead(u.pathname)) {
      if (!account || status === "connecting") await validateSession(false);
      try {
        if (!physicalOnline()) throw new TypeError("No connection");
        const requestAccount = active;
        const r = await timedFetch(req.clone());
        if ([502,503,504].includes(r.status)) throw new TypeError("Server unavailable");
        if (r.ok && account && requestAccount === active) {
          try {
            const data = await r.clone().json();
            await locked(async () => {
              if (!account || requestAccount !== active) return;
              account.cache[keyFor(u)] = data; await save();
            });
          } catch (_) {}
          setStatus("online");
          if (account?.queue.length) {
            const value = cached(u); if (value !== undefined) return json(value);
          }
        } else if (r.status === 401 || r.status === 403) {
          await validateSession(true); // Never serve stale data over a real permission denial.
        }
        return r;
      } catch (_) {
        setStatus("offline");
        const value = cached(u); return value === undefined ? fail("This view has not been cached yet") : json(value);
      }
    }
    if (allowedWrite(u.pathname,req.method)) {
      // Do not try an online mutation and then silently queue it if its reply is
      // lost. Probe first; only known-disconnected requests are queued.
      const connected = await validateSession(true);
      if (!connected && status === "offline") return enqueue(req,u);
      if (!connected && status === "signin") return rawFetch(req); // Preserve original online guest/auth-disabled behavior.
      if (!connected) return fail("Sign in or reconnect to the server");
      if (account?.queue.length) {
        const queued = await enqueue(req,u);
        void replay(); return queued;
      }
      return rawFetch(req);
    }
    return rawFetch(req);
  };
  window.__betterShiftSyncNow = () => void replay();
  ready.then(() => { renderStatus(); void replay(); });
  window.addEventListener("online", () => void replay());
  document.addEventListener("visibilitychange", () => { if (!document.hidden) void replay(); });
  setInterval(() => { if (!document.hidden && (status !== "online" || account?.queue.length)) void replay(); }, 12000);
})();
