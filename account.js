// Accounts: sign up / log in as a tenant or landlord, save the heat log to the database,
// and the landlord dashboard. Turned off until config.js has the Supabase project's URL and key.
(() => {
  const cfg = window.HR_CONFIG || {};
  const HL = window.__heatLog;
  if (!cfg.url || !cfg.anonKey || !window.supabase || !HL || location.hash.startsWith("#share=")) return;

  const sb = window.supabase.createClient(cfg.url, cfg.anonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });
  const { esc, fmt, deg, checkHeat, issueText, toast } = HL;
  const $ = (id) => document.getElementById(id);
  const SYNCED = "hr-synced-v1";       // id -> JSON of the reading as last saved to the server
  const DELETES = "hr-sync-deletes-v1"; // ids deleted on this phone, still to delete on the server
  const JOIN = "hr-pending-join-v1";    // invite code typed at sign up, used at first log in
  const store = {
    get: (k, f) => { try { return JSON.parse(localStorage.getItem(k)) ?? f; } catch { return f; } },
    set: (k, v) => localStorage.setItem(k, JSON.stringify(v)),
  };

  let session = null, profile = null, building = null, lastSync = null, syncing = false, recovering = false;

  // ---------- Page pieces ----------
  const btn = $("acct-btn");
  btn.hidden = false;
  document.body.insertAdjacentHTML("beforeend", `
    <div class="sheet-backdrop" id="acct-backdrop"></div>
    <section class="card sheet" id="acct-sheet" role="dialog" aria-modal="true" aria-labelledby="acct-h">
      <div class="sheet-grab" aria-hidden="true"></div>
      <div class="sheet-head"><h2 id="acct-h">Your account</h2><button type="button" class="sheet-x" id="acct-close" aria-label="Close">✕</button></div>
      <div id="acct-body"></div>
    </section>
    <main id="dash" aria-label="Landlord dashboard"></main>`);
  const body = $("acct-body");
  const open = () => { render(); $("acct-sheet").classList.add("open"); $("acct-backdrop").classList.add("open"); };
  const close = () => { $("acct-sheet").classList.remove("open"); $("acct-backdrop").classList.remove("open"); };
  btn.addEventListener("click", open);
  $("acct-close").addEventListener("click", close);
  $("acct-backdrop").addEventListener("click", close);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });

  const msg = (text, kind = "") => { const m = body.querySelector(".acct-msg"); if (m) { m.textContent = text; m.className = "acct-msg " + kind; } };
  const busy = (form, on) => form.querySelectorAll("button, input").forEach((x) => { x.disabled = on; });
  const nice = (err) => {
    const m = (err && err.message) || String(err);
    if (/Invalid login/i.test(m)) return "Wrong email or password.";
    if (/Email not confirmed/i.test(m)) return "Please confirm your email first. Check your inbox for the link.";
    if (/already registered/i.test(m)) return "There's already an account with that email. Try logging in.";
    if (/Failed to fetch|NetworkError/i.test(m)) return "No connection. Try again when you're online.";
    return m;
  };
  const seg = (name, opts, val) => `<div class="seg" role="group" data-seg="${name}">${opts.map(([v, t]) =>
    `<button type="button" data-v="${v}" class="${v === val ? "on" : ""}" aria-pressed="${v === val}">${t}</button>`).join("")}</div>`;
  body.addEventListener("click", (e) => {
    const b = e.target.closest(".seg button");
    if (!b) return;
    const g = b.parentElement;
    g.querySelectorAll("button").forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", x === b); });
    g.dataset.val = b.dataset.v;
    g.dispatchEvent(new Event("change", { bubbles: true }));
  });
  const segVal = (root, name) => { const g = root.querySelector(`[data-seg="${name}"]`); return g.dataset.val || g.querySelector(".on").dataset.v; };

  // ---------- Signed out: log in, sign up, forgot password ----------
  let view = "login";
  function render() {
    if (recovering) return renderNewPassword();
    if (!session) return view === "signup" ? renderSignup() : view === "forgot" ? renderForgot() : renderLogin();
    if (!profile) { body.innerHTML = `<p class="hint">Loading your account…</p><p class="acct-msg"></p>`; return; }
    return profile.role === "landlord" ? renderLandlordAccount() : renderTenantAccount();
  }

  function renderLogin() {
    body.innerHTML = `
      <p class="hint">Log in to save your heat log to your account, so it's safe if you lose your phone and your landlord can see it.</p>
      <form class="acct-form" id="f-login">
        <div><label for="li-email">Email</label><input id="li-email" type="email" autocomplete="email" required></div>
        <div><label for="li-pass">Password</label><input id="li-pass" type="password" autocomplete="current-password" required></div>
        <p class="acct-msg"></p>
        <button class="primary" type="submit">Log in</button>
        <button type="button" class="linkish" data-go="forgot">Forgot password?</button>
        <p>New here? <button type="button" class="linkish" data-go="signup">Create an account</button></p>
      </form>`;
    const f = $("f-login");
    f.addEventListener("submit", async (e) => {
      e.preventDefault(); busy(f, true);
      const { error } = await sb.auth.signInWithPassword({ email: $("li-email").value.trim(), password: $("li-pass").value });
      busy(f, false);
      if (error) msg(nice(error), "err");
    });
  }

  function renderSignup() {
    body.innerHTML = `
      <form class="acct-form" id="f-signup">
        <div><label>I am a</label>${seg("role", [["tenant", "Tenant"], ["landlord", "Landlord"]], "tenant")}</div>
        <div><label for="su-name">Your name</label><input id="su-name" autocomplete="name" maxlength="120" required></div>
        <div><label for="su-email">Email</label><input id="su-email" type="email" autocomplete="email" required></div>
        <div><label for="su-pass">Password (8 or more characters)</label><input id="su-pass" type="password" autocomplete="new-password" minlength="8" required></div>
        <div class="tenant-fields" style="display:grid;gap:12px">
          <div><label>Where do you live?</label>${seg("home", [["building", "Apartment building"], ["house", "Private home"]], "building")}</div>
          <div><label for="su-addr">Street address</label><input id="su-addr" autocomplete="street-address" maxlength="200" placeholder="123 Main St, Bronx, NY"></div>
          <div><label for="su-unit" id="su-unit-l">Apartment number</label><input id="su-unit" maxlength="40" placeholder="4B"></div>
          <div><label for="su-code">Invite code from your landlord (optional)</label><input id="su-code" maxlength="12" autocapitalize="characters" placeholder="e.g. K7M2QX">
            <p class="hint">If your landlord uses Heat Receipts, this links your log to your building. You can add it later.</p></div>
        </div>
        <p class="hint ll-note" hidden>After you sign up you can add your buildings and get a code to give your tenants.</p>
        <p class="acct-msg"></p>
        <button class="primary" type="submit">Create account</button>
        <p>Have an account? <button type="button" class="linkish" data-go="login">Log in</button></p>
      </form>`;
    const f = $("f-signup");
    f.addEventListener("change", () => {
      const tenant = segVal(f, "role") === "tenant";
      f.querySelector(".tenant-fields").style.display = tenant ? "grid" : "none";
      f.querySelector(".ll-note").hidden = tenant;
      const house = segVal(f, "home") === "house";
      $("su-unit-l").textContent = house ? "Room or floor (optional)" : "Apartment number";
      $("su-unit").placeholder = house ? "2nd floor" : "4B";
    });
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const role = segVal(f, "role"), tenant = role === "tenant";
      const data = { role, full_name: $("su-name").value.trim() };
      if (tenant) Object.assign(data, { home_type: segVal(f, "home"), address: $("su-addr").value.trim(), unit: $("su-unit").value.trim() });
      busy(f, true);
      const { data: res, error } = await sb.auth.signUp({
        email: $("su-email").value.trim(), password: $("su-pass").value,
        options: { data, emailRedirectTo: location.origin + location.pathname },
      });
      busy(f, false);
      if (error) return msg(nice(error), "err");
      const code = tenant ? $("su-code").value.trim() : "";
      if (code) store.set(JOIN, { code, unit: data.unit });
      if (!res.session) {
        view = "login"; render();
        msg("Almost done: we sent you an email. Tap the link in it, then log in here.", "ok");
      }
    });
  }

  function renderForgot() {
    body.innerHTML = `
      <form class="acct-form" id="f-forgot">
        <p class="hint">We'll email you a link to set a new password.</p>
        <div><label for="fp-email">Email</label><input id="fp-email" type="email" autocomplete="email" required></div>
        <p class="acct-msg"></p>
        <button class="primary" type="submit">Send link</button>
        <button type="button" class="linkish" data-go="login">Back to log in</button>
      </form>`;
    const f = $("f-forgot");
    f.addEventListener("submit", async (e) => {
      e.preventDefault(); busy(f, true);
      const { error } = await sb.auth.resetPasswordForEmail($("fp-email").value.trim(), { redirectTo: location.origin + location.pathname });
      busy(f, false);
      msg(error ? nice(error) : "Check your email for the link.", error ? "err" : "ok");
    });
  }

  function renderNewPassword() {
    body.innerHTML = `
      <form class="acct-form" id="f-newpass">
        <div><label for="np-pass">New password (8 or more characters)</label><input id="np-pass" type="password" autocomplete="new-password" minlength="8" required></div>
        <p class="acct-msg"></p>
        <button class="primary" type="submit">Save new password</button>
      </form>`;
    const f = $("f-newpass");
    f.addEventListener("submit", async (e) => {
      e.preventDefault(); busy(f, true);
      const { error } = await sb.auth.updateUser({ password: $("np-pass").value });
      busy(f, false);
      if (error) return msg(nice(error), "err");
      recovering = false; render(); toast("Password changed.");
    });
  }
  body.addEventListener("click", (e) => { const g = e.target.closest("[data-go]"); if (g) { view = g.dataset.go; render(); } });

  // ---------- Signed in: tenant ----------
  function renderTenantAccount() {
    const p = profile, house = p.home_type === "house";
    const where = building
      ? `<p><b>Linked to ${esc(building.name)}</b>${building.address ? `<br><span class="hint">${esc(building.address)}</span>` : ""}</p>
         <label class="check-row"><input type="checkbox" id="ta-share" ${p.share_with_landlord ? "checked" : ""}> <span>Let my landlord see my heat log</span></label>
         <p class="hint">Turn this off any time. Your log stays saved in your account either way.</p>
         <button type="button" class="linkish" id="ta-leave">Unlink from this building</button>`
      : `<p class="hint">Not linked to a landlord yet. If your landlord uses Heat Receipts, ask them for their building's invite code.</p>
         <form class="acct-form" id="f-join" style="grid-template-columns:1fr auto;align-items:end">
           <div><label for="tj-code">Invite code</label><input id="tj-code" maxlength="12" autocapitalize="characters" required placeholder="K7M2QX"></div>
           <button type="submit" class="ghost" style="min-height:46px">Link</button>
         </form>`;
    body.innerHTML = `
      <p>Hi${p.full_name ? ", " + esc(p.full_name.split(" ")[0]) : ""}. You're logged in as a <b>tenant</b>.</p>
      <div class="acct-row"><div><span class="sync-dot${lastSync ? "" : " off"}"></span><span id="ta-sync">${syncText()}</span></div>
        <button type="button" class="ghost" id="ta-syncnow" style="min-height:40px">Sync now</button></div>
      <form class="acct-form" id="f-home">
        <div><label>Where you live</label>${seg("home", [["building", "Apartment building"], ["house", "Private home"]], house ? "house" : "building")}</div>
        <div><label for="ta-name">Your name</label><input id="ta-name" maxlength="120" value="${esc(p.full_name)}"></div>
        <div><label for="ta-addr">Street address</label><input id="ta-addr" maxlength="200" value="${esc(p.address)}"></div>
        <div><label for="ta-unit" id="ta-unit-l">${house ? "Room or floor (optional)" : "Apartment number"}</label><input id="ta-unit" maxlength="40" value="${esc(p.unit)}"></div>
        <button type="submit" class="ghost">Save details</button>
      </form>
      <h2 style="margin-top:20px">Your landlord</h2>
      ${where}
      <p class="acct-msg"></p>
      <button type="button" class="ghost" id="ta-out" style="width:100%;margin-top:16px">Log out</button>
      <p class="hint">Photos stay on this phone for now. Readings sync to your account.</p>`;
    const f = $("f-home");
    f.addEventListener("change", () => { $("ta-unit-l").textContent = segVal(f, "home") === "house" ? "Room or floor (optional)" : "Apartment number"; });
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const upd = { home_type: segVal(f, "home"), full_name: $("ta-name").value.trim(), address: $("ta-addr").value.trim(), unit: $("ta-unit").value.trim() };
      const { error } = await sb.from("profiles").update(upd).eq("id", session.user.id);
      if (error) return msg(nice(error), "err");
      Object.assign(profile, upd); msg("Saved.", "ok");
    });
    $("ta-syncnow").addEventListener("click", () => sync(true));
    $("ta-out").addEventListener("click", logOut);
    const j = $("f-join");
    if (j) j.addEventListener("submit", async (e) => {
      e.preventDefault(); busy(j, true);
      const err = await join($("tj-code").value, null);
      busy(j, false);
      if (err) msg(err, "err"); else { render(); toast("Linked to " + building.name + "."); }
    });
    const s = $("ta-share");
    if (s) s.addEventListener("change", async () => {
      const { error } = await sb.from("profiles").update({ share_with_landlord: s.checked }).eq("id", session.user.id);
      if (error) { s.checked = !s.checked; return msg(nice(error), "err"); }
      profile.share_with_landlord = s.checked;
      msg(s.checked ? "Your landlord can see your heat log." : "Your landlord can no longer see your heat log.", "ok");
    });
    const l = $("ta-leave");
    if (l) l.addEventListener("click", async () => {
      if (!confirm("Unlink from " + building.name + "? Your landlord will no longer see your log.")) return;
      const { error } = await sb.rpc("leave_building");
      if (error) return msg(nice(error), "err");
      building = null; profile.building_id = null; render();
    });
  }

  async function join(code, unit) {
    const { data, error } = await sb.rpc("join_building", { code: code.trim(), unit_no: unit || null });
    if (error) return nice(error);
    building = { id: data[0].building_id, name: data[0].name, address: data[0].address, kind: data[0].kind };
    await loadProfile();
    return null;
  }

  function syncText() {
    if (!navigator.onLine) return "Offline. Will sync when you're back online.";
    if (syncing) return "Syncing…";
    return lastSync ? "Saved to your account · " + lastSync.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : "Not synced yet";
  }
  function showSync() { const t = $("ta-sync"); if (t) { t.textContent = syncText(); t.previousElementSibling.classList.toggle("off", !lastSync); } }

  // Send new and changed readings up, delete removed ones, and bring down readings saved on other devices.
  async function sync(loud) {
    if (!session || !profile || profile.role !== "tenant" || syncing) return;
    if (!navigator.onLine) { showSync(); return; }
    syncing = true; showSync();
    try {
      const uid = session.user.id;
      const synced = store.get(SYNCED, {});
      const dels = store.get(DELETES, []);
      if (dels.length) {
        for (let i = 0; i < dels.length; i += 200) {
          const { error } = await sb.from("readings").delete().eq("tenant_id", uid).in("id", dels.slice(i, i + 200));
          if (error) throw error;
        }
        dels.forEach((id) => delete synced[id]);
        store.set(DELETES, []);
      }
      const local = HL.getReadings();
      const changed = local.filter((r) => synced[r.id] !== JSON.stringify(r));
      for (let i = 0; i < changed.length; i += 200) {
        const rows = changed.slice(i, i + 200).map((r) => ({ tenant_id: uid, id: r.id, when_at: r.when, inside: r.inside, data: r }));
        const { error } = await sb.from("readings").upsert(rows, { onConflict: "tenant_id,id" });
        if (error) throw error;
        rows.forEach((row) => { synced[row.id] = JSON.stringify(row.data); });
      }
      const { data: remote, error } = await sb.from("readings").select("id,data").eq("tenant_id", uid).order("when_at", { ascending: false }).limit(2000);
      if (error) throw error;
      const added = HL.mergeRemote(remote.map((x) => x.data));
      HL.getReadings().forEach((r) => { if (remote.some((x) => x.id === r.id) && !synced[r.id]) synced[r.id] = JSON.stringify(r); });
      store.set(SYNCED, synced);
      lastSync = new Date();
      if (loud || added) toast(added ? `Brought in ${added} reading${added > 1 ? "s" : ""} from your account.` : "Your log is saved to your account.");
    } catch (err) {
      if (loud) toast("Couldn't sync: " + nice(err));
    } finally {
      syncing = false; showSync();
    }
  }
  let syncTimer = 0;
  const syncSoon = () => { clearTimeout(syncTimer); syncTimer = setTimeout(() => sync(false), 1500); };
  window.addEventListener("heatlog:saved", syncSoon);
  window.addEventListener("heatlog:deleted", (e) => { store.set(DELETES, [...new Set(store.get(DELETES, []).concat(e.detail))]); });
  window.addEventListener("online", () => sync(false));

  // ---------- Signed in: landlord ----------
  function renderLandlordAccount() {
    body.innerHTML = `
      <p>Hi${profile.full_name ? ", " + esc(profile.full_name.split(" ")[0]) : ""}. You're logged in as a <b>landlord</b>.</p>
      <form class="acct-form" id="f-llname"><div><label for="la-name">Your name or company</label><input id="la-name" maxlength="120" value="${esc(profile.full_name)}"></div>
        <button type="submit" class="ghost">Save</button></form>
      <p class="acct-msg"></p>
      <button type="button" class="ghost" id="la-out" style="width:100%;margin-top:16px">Log out</button>`;
    $("f-llname").addEventListener("submit", async (e) => {
      e.preventDefault();
      const full_name = $("la-name").value.trim();
      const { error } = await sb.from("profiles").update({ full_name }).eq("id", session.user.id);
      if (error) return msg(nice(error), "err");
      profile.full_name = full_name; msg("Saved.", "ok"); renderDash();
    });
    $("la-out").addEventListener("click", logOut);
  }

  let ll = { buildings: [], tenants: [], readings: [] }, openTenant = null, dashErr = "";
  async function loadDash() {
    const [b, t, r] = await Promise.all([
      sb.from("buildings").select("*").order("created_at"),
      sb.from("profiles").select("id,full_name,unit,address,building_id,share_with_landlord,home_type").neq("id", session.user.id),
      sb.from("readings").select("tenant_id,id,data,created_at").order("when_at", { ascending: false }).limit(2000),
    ]);
    const err = b.error || t.error || r.error;
    dashErr = err ? nice(err) : "";
    if (!err) ll = { buildings: b.data, tenants: t.data, readings: r.data };
    renderDash();
  }
  const isProblem = (row) => checkHeat(row.data).status === "bad" || (row.data.issues || []).length > 0;
  const logged = (iso) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  function issueHtml(row, showWho) {
    const r = row.data, c = checkHeat(r), t = ll.tenants.find((x) => x.id === row.tenant_id) || {};
    const b = ll.buildings.find((x) => x.id === t.building_id) || {};
    const tags = issueText(r);
    return `<div class="issue">
      <div class="temp ${c.status}">${esc(deg(r.inside))}</div>
      <div>
        ${showWho ? `<div class="who">${esc(t.full_name || "Tenant")}${t.unit ? " · " + esc(b.kind === "house" ? t.unit : "Apt " + t.unit) : ""}</div><div class="sub">${esc(b.name || "")}</div>` : ""}
        <div class="sub">${esc(fmt(r.when))} · ${esc(r.room || "")}</div>
        <div class="sub">${esc(c.reason)}</div>
        ${tags.length ? `<div class="issue-tags">${tags.map((x) => `<span>${esc(x)}</span>`).join("")}</div>` : ""}
        ${r.note ? `<div class="sub">“${esc(r.note)}”</div>` : ""}
        <div class="sub">Logged ${esc(logged(row.created_at))} (server time)</div>
      </div></div>`;
  }
  function renderDash() {
    if (!profile || profile.role !== "landlord") return;
    const d = $("dash");
    const since = Date.now() - 30 * 864e5;
    const problems = ll.readings.filter((x) => isProblem(x) && new Date(x.data.when) >= since);
    const shared = ll.tenants.filter((t) => t.share_with_landlord).length;
    d.innerHTML = `
      <header><div class="head-row"><h1><span class="mark" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M14 14.76V3.5a2.5 2.5 0 0 0-5 0v11.26a4.5 4.5 0 1 0 5 0z"/></svg></span><span>Heat <em>Receipts</em></span></h1>
        <div class="head-tools"><button type="button" class="acct-btn in" id="dash-acct" aria-label="Your account">${esc((profile.full_name || "?").trim().charAt(0).toUpperCase() || "?")}</button></div></div>
        <p>Landlord dashboard${profile.full_name ? " · " + esc(profile.full_name) : ""}</p></header>
      ${dashErr ? `<p class="acct-msg err">${esc(dashErr)}</p>` : ""}
      <div class="dash-stats">
        <div class="${problems.length ? "hot" : ""}"><b>${problems.length}</b><span>Problems, last 30 days</span></div>
        <div><b>${ll.tenants.length}</b><span>Tenants</span></div>
        <div><b>${ll.buildings.length}</b><span>Buildings</span></div>
      </div>
      <section class="card"><div class="sheet-head"><h2>Reported problems</h2><button type="button" class="ghost" id="dash-refresh" style="min-height:36px;padding:6px 12px">Refresh</button></div>
        ${problems.length ? problems.slice(0, 50).map((x) => issueHtml(x, true)).join("")
          : `<p class="hint">${ll.tenants.length ? "No problems reported in the last 30 days." : "Once tenants link to your building, problems they log show up here."}</p>`}
        ${ll.tenants.length > shared ? `<p class="hint">${ll.tenants.length - shared} tenant(s) chose not to share their log.</p>` : ""}
      </section>
      <section class="card"><h2>Your buildings</h2>
        ${ll.buildings.length ? "" : `<p class="hint">Add your first building or home below. You'll get a short code to give your tenants, so they can link to it when they sign up.</p>`}
        ${ll.buildings.map(bldHtml).join("")}
      </section>
      <section class="card"><h2>Add a building or home</h2>
        <form class="acct-form" id="f-bld">
          ${seg("kind", [["building", "Apartment building"], ["house", "Private home"]], "building")}
          <div><label for="nb-name">Name</label><input id="nb-name" maxlength="120" required placeholder="e.g. 450 Grand Concourse"></div>
          <div><label for="nb-addr">Street address</label><input id="nb-addr" maxlength="200" placeholder="450 Grand Concourse, Bronx, NY 10451"></div>
          <button type="submit" class="primary">Add</button>
        </form>
      </section>`;
    $("dash-acct").addEventListener("click", open);
    $("dash-refresh").addEventListener("click", loadDash);
    const f = $("f-bld");
    f.addEventListener("click", (e) => { const b = e.target.closest(".seg button"); if (!b) return; f.querySelectorAll(".seg button").forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", x === b); }); });
    f.addEventListener("submit", async (e) => {
      e.preventDefault(); busy(f, true);
      const kind = f.querySelector(".seg .on").dataset.v;
      const { error } = await sb.from("buildings").insert({ name: $("nb-name").value.trim(), address: $("nb-addr").value.trim(), kind });
      busy(f, false);
      if (error) return toast("Couldn't add it: " + nice(error));
      toast("Added. Give your tenants the invite code."); loadDash();
    });
    d.querySelectorAll("[data-copy]").forEach((b) => b.addEventListener("click", () => shareCode(b.dataset.copy, b.dataset.name)));
    d.querySelectorAll("[data-tenant]").forEach((b) => b.addEventListener("click", () => { openTenant = openTenant === b.dataset.tenant ? null : b.dataset.tenant; renderDash(); }));
  }
  function bldHtml(b) {
    const tenants = ll.tenants.filter((t) => t.building_id === b.id).sort((x, y) => (x.unit || "").localeCompare(y.unit || "", undefined, { numeric: true }));
    return `<div class="bld">
      <h3>${esc(b.name)}</h3><div class="addr">${esc(b.address || (b.kind === "house" ? "Private home" : "Apartment building"))}</div>
      <div class="code-box"><div><div class="hint" style="margin:0">Tenant invite code</div><code>${esc(b.invite_code)}</code></div>
        <button type="button" class="ghost" data-copy="${esc(b.invite_code)}" data-name="${esc(b.name)}" style="min-height:40px">Share</button></div>
      ${tenants.length ? tenants.map((t) => {
        const rows = ll.readings.filter((r) => r.tenant_id === t.id);
        const probs = rows.filter(isProblem).length;
        const label = t.unit ? (b.kind === "house" ? t.unit : "Apt " + t.unit) : "No unit given";
        return `<button type="button" class="tenant-row" data-tenant="${esc(t.id)}" aria-expanded="${openTenant === t.id}">
            <span><span class="n">${esc(label)}</span> · ${esc(t.full_name || "Tenant")}<br><span class="hint">${t.share_with_landlord ? rows.length + (rows.length === 1 ? " reading" : " readings") + (rows[0] ? " · last " + esc(logged(rows[0].data.when)) : "") : "Log not shared"}</span></span>
            <span class="c ${probs ? "bad" : ""}">${probs} problem${probs === 1 ? "" : "s"}</span></button>
          ${openTenant === t.id ? `<div class="tenant-log">${rows.length ? rows.slice(0, 100).map((x) => issueHtml(x, false)).join("") : `<p class="hint">No readings yet.</p>`}</div>` : ""}`;
      }).join("") : `<p class="hint">No tenants linked yet.</p>`}
    </div>`;
  }
  async function shareCode(code, name) {
    const url = location.origin + location.pathname;
    const text = `Report heat and repair problems for ${name} on Heat Receipts: ${url}\nSign up as a tenant and enter invite code ${code}.`;
    if (navigator.share) { try { await navigator.share({ text }); return; } catch { /* closed */ } }
    try { await navigator.clipboard.writeText(text); toast("Copied. Paste it in a text or email to your tenants."); } catch { toast("Invite code: " + code); }
  }

  // ---------- Session ----------
  async function loadProfile() {
    const { data, error } = await sb.from("profiles").select("*").eq("id", session.user.id).maybeSingle();
    if (error || !data) { profile = null; return; }
    profile = data;
    building = null;
    if (profile.building_id) {
      const { data: b } = await sb.from("buildings").select("id,name,address,kind").eq("id", profile.building_id).maybeSingle();
      building = b || null;
    }
  }
  async function onSession(s) {
    const was = session && session.user.id;
    session = s;
    if (!s) {
      profile = building = null; view = "login";
      document.documentElement.classList.remove("ll-mode");
      btn.textContent = "Sign in"; btn.classList.remove("in"); btn.setAttribute("aria-label", "Sign in");
      render(); return;
    }
    if (was === s.user.id && profile) return; // token refresh
    await loadProfile();
    const initial = ((profile && profile.full_name) || s.user.email || "?").trim().charAt(0).toUpperCase();
    btn.textContent = initial; btn.classList.add("in"); btn.setAttribute("aria-label", "Your account");
    const pending = store.get(JOIN, null);
    if (pending && profile && profile.role === "tenant" && !profile.building_id) {
      store.set(JOIN, null);
      const err = await join(pending.code, pending.unit);
      if (err) toast("Couldn't link to your building: " + err);
    }
    if (profile && profile.role === "landlord") {
      document.documentElement.classList.add("ll-mode");
      renderDash(); loadDash(); close();
      if (!was) toast("Logged in. Here are your buildings.");
    } else {
      document.documentElement.classList.remove("ll-mode");
      if (!was) close();
      if (!was) toast("Logged in. Saving your log to your account…");
      sync(false);
    }
    render();
  }
  async function logOut() {
    await sb.auth.signOut();
    store.set(SYNCED, {}); // next account starts fresh; readings stay on this phone
    close(); toast("Logged out. Your readings are still on this phone.");
  }
  sb.auth.onAuthStateChange((event, s) => {
    if (event === "PASSWORD_RECOVERY") { recovering = true; open(); }
    setTimeout(() => onSession(s), 0); // don't call Supabase inside this callback
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || !profile) return;
    if (profile.role === "landlord") loadDash(); else sync(false);
  });
})();
