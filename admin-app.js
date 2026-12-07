// SHOII STORE — Secure Admin Dashboard Controller
import {
  dbDelete,
  dbInsert,
  dbUpdate,
  dbUpsert,
  fetchStoreData,
  getActiveAdminSession,
  getConfig,
  isSupabaseConfigured,
  signInWithPassword,
  signOut,
  uploadOriginalFile
} from "./supabase-client.js";

const adminState = {
  session: null,
  data: null,
  activeTab: "overview",
  editingAccountImages: [],
  pendingAccountFiles: [],
  submitting: false
};


function hydrateLocalAssets() {
  const embedded = typeof window !== "undefined" && window.SHOII_EMBEDDED_ASSETS;
  if (!embedded) return;
  const isLocalFile = location.protocol === "file:" || location.protocol === "content:";
  document.querySelectorAll("img").forEach((img) => {
    const raw = img.getAttribute("src");
    if (raw && embedded[raw]) {
      if (isLocalFile) img.src = embedded[raw];
      else img.addEventListener("error", () => { if (img.src !== embedded[raw]) img.src = embedded[raw]; }, { once: true });
    }
  });
}

function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

function showBanner(elId, message, type = "info") {
  const el = document.getElementById(elId);
  if (!el) return;
  if (!message) {
    el.className = "hidden";
    el.textContent = "";
    return;
  }
  el.className = `admin-alert admin-alert-${type}`;
  el.textContent = message;
}

function switchTab(tabId) {
  adminState.activeTab = tabId;
  document.querySelectorAll("[data-admin-tab]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.adminTab === tabId);
  });
  document.querySelectorAll("[data-admin-panel]").forEach((panel) => {
    panel.classList.toggle("hidden", panel.dataset.adminPanel !== tabId);
  });
  document.getElementById("adminSidebar")?.classList.remove("open");
}

async function refreshData() {
  adminState.data = await fetchStoreData({ includeHidden: true });
  renderAll();
}

function renderAll() {
  const d = adminState.data;
  if (!d) return;

  // Overview stats
  const totalAcc = d.accounts.length;
  const availAcc = d.accounts.filter((a) => String(a.status).toLowerCase() === "available").length;
  const soldAcc = d.accounts.filter((a) => String(a.status).toLowerCase() === "sold").length;
  const fbCount = d.feedbackScreenshots.length;

  document.getElementById("statTotalAccounts").textContent = String(totalAcc);
  document.getElementById("statAvailableAccounts").textContent = String(availAcc);
  document.getElementById("statSoldAccounts").textContent = String(soldAcc);
  document.getElementById("statFeedbackCount").textContent = String(fbCount);

  renderAccountsList();
  renderFeedbackList();
  renderSensitivityAdmin();
  renderHelpList();
  renderContentForm();
}

/* Accounts */
function renderAccountImagePreviews() {
  const wrap = document.getElementById("accImagePreviews");
  if (!wrap) return;
  const existing = adminState.editingAccountImages.map((img, i) => `
    <div class="image-preview-item">
      <img src="${esc(img.url || img)}" alt="">
      <button type="button" class="image-preview-remove" data-remove-existing-img="${i}" title="Remove">×</button>
    </div>
  `);
  const pending = adminState.pendingAccountFiles.map((file, i) => `
    <div class="image-preview-item">
      <img src="${URL.createObjectURL(file)}" alt="">
      <button type="button" class="image-preview-remove" data-remove-pending-img="${i}" title="Remove">×</button>
    </div>
  `);
  wrap.innerHTML = [...existing, ...pending].join("");

  wrap.querySelectorAll("[data-remove-existing-img]").forEach((btn) => {
    btn.addEventListener("click", () => {
      adminState.editingAccountImages.splice(Number(btn.dataset.removeExistingImg), 1);
      renderAccountImagePreviews();
    });
  });
  wrap.querySelectorAll("[data-remove-pending-img]").forEach((btn) => {
    btn.addEventListener("click", () => {
      adminState.pendingAccountFiles.splice(Number(btn.dataset.removePendingImg), 1);
      renderAccountImagePreviews();
    });
  });
}

function renderAccountsList() {
  const list = document.getElementById("adminAccountList");
  if (!list) return;
  const accounts = adminState.data?.accounts || [];
  if (accounts.length === 0) {
    list.innerHTML = `<p class="admin-panel-sub">No accounts in database yet.</p>`;
    return;
  }

  list.innerHTML = accounts.map((a, idx) => {
    const thumb = (Array.isArray(a.images) && a.images[0]?.url) || a.image || "assets/shoii-logo.png";
    const price = a.price_lkr ? `LKR ${Number(a.price_lkr).toLocaleString("en-LK")}` : (a.price_label || "Ask for price");
    return `
      <div class="admin-row">
        <div class="admin-row-main">
          <img class="admin-row-thumb" src="${esc(thumb)}" alt="">
          <div class="admin-row-meta">
            <strong>${esc(a.title)}</strong>
            <small>${esc(a.account_code || "")} • ${esc(a.status)} • ${esc(price)} • ${Array.isArray(a.images) ? a.images.length : 0} photo(s)</small>
          </div>
        </div>
        <div class="admin-row-actions">
          <button type="button" class="btn btn-secondary btn-sm" data-move-acc="${esc(a.id)}" data-dir="-1" ${idx === 0 ? "disabled" : ""}>↑</button>
          <button type="button" class="btn btn-secondary btn-sm" data-move-acc="${esc(a.id)}" data-dir="1" ${idx === accounts.length - 1 ? "disabled" : ""}>↓</button>
          <button type="button" class="btn btn-secondary btn-sm" data-edit-acc="${esc(a.id)}">Edit</button>
          <button type="button" class="btn btn-danger btn-sm" data-del-acc="${esc(a.id)}">Delete</button>
        </div>
      </div>
    `;
  }).join("");

  list.querySelectorAll("[data-edit-acc]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const acc = accounts.find((x) => String(x.id) === btn.dataset.editAcc);
      if (!acc) return;
      document.getElementById("accEditId").value = acc.id;
      document.getElementById("accCode").value = acc.account_code || "";
      document.getElementById("accTitle").value = acc.title || "";
      document.getElementById("accPrice").value = acc.price_lkr ?? "";
      document.getElementById("accStatus").value = acc.status || "Available";
      document.getElementById("accDesc").value = acc.description || "";
      document.getElementById("accFeatured").checked = Boolean(acc.is_featured);
      adminState.editingAccountImages = Array.isArray(acc.images) ? [...acc.images] : [];
      adminState.pendingAccountFiles = [];
      renderAccountImagePreviews();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  });

  list.querySelectorAll("[data-del-acc]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm("Delete this account listing permanently?")) return;
      await dbDelete("accounts", `id=eq.${encodeURIComponent(btn.dataset.delAcc)}`);
      await refreshData();
    });
  });

  list.querySelectorAll("[data-move-acc]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const idx = accounts.findIndex((x) => String(x.id) === btn.dataset.moveAcc);
      const swapIdx = idx + Number(btn.dataset.dir);
      if (idx < 0 || swapIdx < 0 || swapIdx >= accounts.length) return;
      await Promise.all([
        dbUpdate("accounts", `id=eq.${accounts[idx].id}`, { sort_order: swapIdx }),
        dbUpdate("accounts", `id=eq.${accounts[swapIdx].id}`, { sort_order: idx })
      ]);
      await refreshData();
    });
  });
}

/* Feedback */
function renderFeedbackList() {
  const list = document.getElementById("adminFeedbackList");
  if (!list) return;
  const items = adminState.data?.feedbackScreenshots || [];
  if (items.length === 0) {
    list.innerHTML = `<p class="admin-panel-sub">No feedback screenshots uploaded yet.</p>`;
    return;
  }

  list.innerHTML = items.map((fb, idx) => `
    <div class="admin-row">
      <div class="admin-row-main">
        <img class="admin-row-thumb contain" src="${esc(fb.image_url)}" alt="">
        <div class="admin-row-meta">
          <strong>${esc(fb.title)}</strong>
          <small>${fb.is_visible === false ? "Hidden from public" : "Visible on website"} • Order #${idx + 1}</small>
        </div>
      </div>
      <div class="admin-row-actions">
        <button type="button" class="btn btn-secondary btn-sm" data-toggle-fb="${esc(fb.id)}" data-vis="${fb.is_visible === false ? "true" : "false"}">
          ${fb.is_visible === false ? "Show" : "Hide"}
        </button>
        <button type="button" class="btn btn-secondary btn-sm" data-rename-fb="${esc(fb.id)}">Rename</button>
        <button type="button" class="btn btn-danger btn-sm" data-del-fb="${esc(fb.id)}">Delete</button>
      </div>
    </div>
  `).join("");

  list.querySelectorAll("[data-toggle-fb]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (String(btn.dataset.toggleFb).startsWith("default-")) {
        alert("Default bundled screenshots cannot be edited in DB. Upload new screenshots to replace them.");
        return;
      }
      await dbUpdate("feedback_items", `id=eq.${encodeURIComponent(btn.dataset.toggleFb)}`, {
        is_visible: btn.dataset.vis === "true"
      });
      await refreshData();
    });
  });

  list.querySelectorAll("[data-rename-fb]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (String(btn.dataset.renameFb).startsWith("default-")) {
        alert("Default bundled screenshots cannot be edited in DB. Upload new screenshots to manage them.");
        return;
      }
      const next = prompt("Enter updated feedback title:");
      if (!next || !next.trim()) return;
      await dbUpdate("feedback_items", `id=eq.${encodeURIComponent(btn.dataset.renameFb)}`, { title: next.trim() });
      await refreshData();
    });
  });

  list.querySelectorAll("[data-del-fb]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (String(btn.dataset.delFb).startsWith("default-")) {
        alert("Default bundled screenshots are shown when DB feedback_items is empty.");
        return;
      }
      if (!confirm("Delete this feedback screenshot?")) return;
      await dbDelete("feedback_items", `id=eq.${encodeURIComponent(btn.dataset.delFb)}`);
      await refreshData();
    });
  });
}

/* Sensitivity Presets */
function renderSensitivityAdmin() {
  const list = document.getElementById("adminPresetList");
  if (!list) return;
  const presets = adminState.data?.sensitivityPresets || [];
  if (presets.length === 0) {
    list.innerHTML = `<p class="admin-panel-sub">No custom model presets added yet. General rule-based presets are active.</p>`;
    return;
  }

  list.innerHTML = presets.map((p) => `
    <div class="admin-row">
      <div class="admin-row-meta">
        <strong>${esc(p.brand_name)} — ${esc(p.model_name)} (${esc(p.os_type.toUpperCase())})</strong>
        <small>Gen ${p.general} | Red ${p.red_dot} | 2X ${p.scope_2x} | 4X ${p.scope_4x} | Sniper ${p.sniper_scope} | Free ${p.free_look}</small>
      </div>
      <div class="admin-row-actions">
        <button type="button" class="btn btn-danger btn-sm" data-del-preset="${esc(p.id)}">Delete</button>
      </div>
    </div>
  `).join("");

  list.querySelectorAll("[data-del-preset]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm("Delete this custom sensitivity preset?")) return;
      await dbDelete("sensitivity_presets", `id=eq.${encodeURIComponent(btn.dataset.delPreset)}`);
      await refreshData();
    });
  });
}

/* Help Center */
function renderHelpList() {
  const list = document.getElementById("adminHelpList");
  if (!list) return;
  const items = adminState.data?.helpItems || [];
  list.innerHTML = items.map((h) => `
    <div class="admin-row">
      <div class="admin-row-meta" style="flex:1">
        <strong>[${esc(h.category)}] ${esc(h.question)}</strong>
        <small>${esc(h.answer)}</small>
      </div>
      <div class="admin-row-actions">
        <button type="button" class="btn btn-secondary btn-sm" data-edit-help="${esc(h.id)}">Edit</button>
        <button type="button" class="btn btn-danger btn-sm" data-del-help="${esc(h.id)}">Delete</button>
      </div>
    </div>
  `).join("");

  list.querySelectorAll("[data-edit-help]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const item = items.find((x) => String(x.id) === btn.dataset.editHelp);
      if (!item) return;
      document.getElementById("helpEditId").value = item.id;
      document.getElementById("helpCategory").value = item.category || "General";
      document.getElementById("helpQuestion").value = item.question || "";
      document.getElementById("helpAnswer").value = item.answer || "";
    });
  });

  list.querySelectorAll("[data-del-help]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (String(btn.dataset.delHelp).startsWith("help-")) {
        alert("Default help items are shown until you save custom items in Supabase.");
        return;
      }
      if (!confirm("Delete this help item?")) return;
      await dbDelete("help_items", `id=eq.${encodeURIComponent(btn.dataset.delHelp)}`);
      await refreshData();
    });
  });
}

/* Website Content */
function renderContentForm() {
  const c = adminState.data?.siteContent || {};
  const fields = {
    contentAnnouncement: c.announcement_text,
    contentHeroBadge: c.hero_badge,
    contentHeroTitle: c.hero_title,
    contentHeroDesc: c.hero_description,
    contentFeaturedNote: c.featured_note,
    contentPhone: c.contact_phone
  };
  Object.entries(fields).forEach(([id, val]) => {
    const el = document.getElementById(id);
    if (el && val !== undefined) el.value = val;
  });
}

function bindForms() {
  // Account images input
  document.getElementById("accFiles")?.addEventListener("change", (e) => {
    const files = Array.from(e.target.files || []);
    adminState.pendingAccountFiles.push(...files);
    renderAccountImagePreviews();
    e.target.value = "";
  });

  // Save Account
  document.getElementById("adminAccountForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (adminState.submitting) return;
    adminState.submitting = true;
    const submitBtn = e.target.querySelector("button[type='submit']");
    if (submitBtn) submitBtn.disabled = true;

    try {
      const uploaded = [];
      for (const file of adminState.pendingAccountFiles) {
        const res = await uploadOriginalFile("account-images", file, "accounts");
        uploaded.push(res);
      }

      const allImages = [...adminState.editingAccountImages, ...uploaded];
      const editId = document.getElementById("accEditId").value.trim();
      const priceRaw = document.getElementById("accPrice").value.trim();
      const payload = {
        account_code: document.getElementById("accCode").value.trim() || undefined,
        title: document.getElementById("accTitle").value.trim(),
        price_lkr: priceRaw ? Number(priceRaw) : null,
        status: document.getElementById("accStatus").value,
        description: document.getElementById("accDesc").value.trim(),
        is_featured: document.getElementById("accFeatured").checked,
        images: allImages
      };

      if (editId) {
        await dbUpdate("accounts", `id=eq.${encodeURIComponent(editId)}`, payload);
      } else {
        await dbInsert("accounts", payload);
      }

      e.target.reset();
      document.getElementById("accEditId").value = "";
      adminState.editingAccountImages = [];
      adminState.pendingAccountFiles = [];
      renderAccountImagePreviews();
      await refreshData();
      showBanner("adminStatusBanner", "Account listing saved to Supabase.", "success");
    } catch (err) {
      showBanner("adminStatusBanner", `Failed to save account: ${err.message}`, "error");
    } finally {
      adminState.submitting = false;
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  document.getElementById("accClearBtn")?.addEventListener("click", () => {
    document.getElementById("adminAccountForm")?.reset();
    document.getElementById("accEditId").value = "";
    adminState.editingAccountImages = [];
    adminState.pendingAccountFiles = [];
    renderAccountImagePreviews();
  });

  // Upload Original-Quality Feedback Screenshots (Multiple)
  document.getElementById("adminFeedbackForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (adminState.submitting) return;
    const files = Array.from(document.getElementById("fbFiles")?.files || []);
    const baseTitle = document.getElementById("fbTitle").value.trim();
    if (files.length === 0) return;

    adminState.submitting = true;
    try {
      for (let i = 0; i < files.length; i++) {
        const res = await uploadOriginalFile("feedback-images", files[i], "screenshots");
        await dbInsert("feedback_items", {
          title: files.length > 1 ? `${baseTitle} (${i + 1})` : baseTitle,
          image_url: res.url,
          storage_path: res.path,
          is_visible: true
        });
      }
      e.target.reset();
      await refreshData();
      showBanner("adminStatusBanner", `${files.length} original-quality feedback screenshot(s) uploaded.`, "success");
    } catch (err) {
      showBanner("adminStatusBanner", `Feedback upload failed: ${err.message}`, "error");
    } finally {
      adminState.submitting = false;
    }
  });

  // Save Custom Sensitivity Preset
  document.getElementById("adminPresetForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await dbInsert("sensitivity_presets", {
        os_type: document.getElementById("presetOs").value,
        brand_name: document.getElementById("presetBrand").value.trim(),
        model_name: document.getElementById("presetModel").value.trim(),
        general: Number(document.getElementById("presetGeneral").value),
        red_dot: Number(document.getElementById("presetRed").value),
        scope_2x: Number(document.getElementById("preset2x").value),
        scope_4x: Number(document.getElementById("preset4x").value),
        sniper_scope: Number(document.getElementById("presetSniper").value),
        free_look: Number(document.getElementById("presetFree").value),
        notes: document.getElementById("presetNotes").value.trim(),
        is_active: true
      });
      e.target.reset();
      await refreshData();
      showBanner("adminStatusBanner", "Custom sensitivity preset saved.", "success");
    } catch (err) {
      showBanner("adminStatusBanner", `Failed to save preset: ${err.message}`, "error");
    }
  });

  // Save Help Item
  document.getElementById("adminHelpForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const id = document.getElementById("helpEditId").value.trim();
      const payload = {
        category: document.getElementById("helpCategory").value.trim() || "General",
        question: document.getElementById("helpQuestion").value.trim(),
        answer: document.getElementById("helpAnswer").value.trim(),
        is_visible: true
      };
      if (id && !id.startsWith("help-")) {
        await dbUpdate("help_items", `id=eq.${encodeURIComponent(id)}`, payload);
      } else {
        await dbInsert("help_items", payload);
      }
      e.target.reset();
      document.getElementById("helpEditId").value = "";
      await refreshData();
      showBanner("adminStatusBanner", "Help Center item saved.", "success");
    } catch (err) {
      showBanner("adminStatusBanner", `Failed to save Help item: ${err.message}`, "error");
    }
  });

  // Save Website Content
  document.getElementById("adminContentForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const pairs = [
        { key: "announcement_text", value: document.getElementById("contentAnnouncement").value.trim() },
        { key: "hero_badge", value: document.getElementById("contentHeroBadge").value.trim() },
        { key: "hero_title", value: document.getElementById("contentHeroTitle").value.trim() },
        { key: "hero_description", value: document.getElementById("contentHeroDesc").value.trim() },
        { key: "featured_note", value: document.getElementById("contentFeaturedNote").value.trim() },
        { key: "contact_phone", value: document.getElementById("contentPhone").value.trim() }
      ];
      await dbUpsert("site_content", pairs);
      await refreshData();
      showBanner("adminStatusBanner", "Website content updated across all devices.", "success");
    } catch (err) {
      showBanner("adminStatusBanner", `Failed to update site content: ${err.message}`, "error");
    }
  });

  // Export JSON Backup
  document.getElementById("exportBackupBtn")?.addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(adminState.data || {}, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `shoii-store-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });
}

async function bootAdmin() {
  hydrateLocalAssets();
  const loginScreen = document.getElementById("adminLoginScreen");
  const appScreen = document.getElementById("adminAppShell");
  const cfgNotice = document.getElementById("loginConfigNotice");
  const loginForm = document.getElementById("adminLoginForm");
  const loginBtn = document.getElementById("adminLoginBtn");

  document.querySelectorAll("[data-admin-tab]").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.adminTab));
  });

  document.getElementById("adminMobileMenuBtn")?.addEventListener("click", () => {
    document.getElementById("adminSidebar")?.classList.toggle("open");
  });

  document.getElementById("adminLogoutBtn")?.addEventListener("click", async () => {
    await signOut();
    location.reload();
  });

  if (!isSupabaseConfigured()) {
    cfgNotice?.classList.remove("hidden");
    if (loginBtn) loginBtn.disabled = true;
    document.getElementById("settingsConnectionStatus").textContent = "Not Configured (Static Mode)";
    return;
  }

  const session = await getActiveAdminSession();
  if (session) {
    adminState.session = session;
    loginScreen?.classList.add("hidden");
    appScreen?.classList.remove("hidden");
    document.getElementById("adminUserEmail").textContent = session.user?.email || "Owner";
    document.getElementById("settingsConnectionStatus").textContent = `Connected (${getConfig().supabaseUrl})`;
    bindForms();
    await refreshData();
  } else {
    loginForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = document.getElementById("loginEmail").value.trim();
      const password = document.getElementById("loginPassword").value;
      showBanner("loginErrorBanner", "");
      if (loginBtn) loginBtn.disabled = true;

      try {
        const auth = await signInWithPassword(email, password);
        adminState.session = auth;
        loginScreen?.classList.add("hidden");
        appScreen?.classList.remove("hidden");
        document.getElementById("adminUserEmail").textContent = auth.user?.email || email;
        document.getElementById("settingsConnectionStatus").textContent = `Connected (${getConfig().supabaseUrl})`;
        bindForms();
        await refreshData();
      } catch (err) {
        showBanner("loginErrorBanner", err.message || "Invalid admin credentials.", "error");
      } finally {
        if (loginBtn) loginBtn.disabled = false;
      }
    });
  }
}

bootAdmin();
