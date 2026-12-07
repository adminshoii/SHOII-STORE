// SHOII STORE — Supabase REST, Auth & Storage Client with Static Fallback
import {
  DEFAULT_DEVICE_CATALOG,
  DEFAULT_FEEDBACK_SCREENSHOTS,
  DEFAULT_HELP_ITEMS,
  DEFAULT_SITE_CONTENT
} from "./data-defaults.js";

const SESSION_KEY = "shoii_supabase_session";

export function getConfig() {
  const cfg = (typeof window !== "undefined" && window.SHOII_CONFIG) || {};
  return {
    supabaseUrl: (cfg.SUPABASE_URL || "").replace(/\/+$/, ""),
    supabaseAnonKey: cfg.SUPABASE_ANON_KEY || "",
    whatsappNumber: cfg.WHATSAPP_NUMBER || "94758600336",
    whatsappDisplay: cfg.WHATSAPP_DISPLAY || "075 860 0336"
  };
}

export function isSupabaseConfigured() {
  const { supabaseUrl, supabaseAnonKey } = getConfig();
  return Boolean(
    supabaseUrl &&
    supabaseAnonKey &&
    !supabaseUrl.includes("YOUR_PROJECT_REF") &&
    !supabaseAnonKey.includes("YOUR_SUPABASE")
  );
}

export function getStoredSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.access_token) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function setStoredSession(session) {
  if (!session) {
    localStorage.removeItem(SESSION_KEY);
  } else {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  }
}

async function sbFetch(path, { method = "GET", body, headers = {}, authToken } = {}) {
  const { supabaseUrl, supabaseAnonKey } = getConfig();
  const token = authToken || getStoredSession()?.access_token || supabaseAnonKey;

  const finalHeaders = {
    apikey: supabaseAnonKey,
    Authorization: `Bearer ${token}`,
    ...headers
  };

  if (body && !(body instanceof FormData) && !(body instanceof Blob) && !(body instanceof File)) {
    finalHeaders["Content-Type"] = "application/json";
  }

  const res = await fetch(`${supabaseUrl}${path}`, {
    method,
    headers: finalHeaders,
    body: body && typeof body === "object" && !(body instanceof FormData) && !(body instanceof Blob) && !(body instanceof File)
      ? JSON.stringify(body)
      : body
  });

  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { message: text };
  }

  if (!res.ok) {
    const msg = json?.msg || json?.message || json?.error_description || json?.error || `HTTP ${res.status}`;
    throw new Error(msg);
  }

  return json;
}

export async function signInWithPassword(email, password) {
  if (!isSupabaseConfigured()) {
    throw new Error("Supabase is not configured. Add SUPABASE_URL and SUPABASE_ANON_KEY to js/config.js.");
  }

  const data = await sbFetch("/auth/v1/token?grant_type=password", {
    method: "POST",
    body: { email, password },
    authToken: getConfig().supabaseAnonKey
  });

  setStoredSession(data);
  const isAdmin = await verifyAdminRole(data.access_token, data.user?.id);
  if (!isAdmin) {
    setStoredSession(null);
    throw new Error("This account does not have admin permissions in admin_users.");
  }
  return data;
}

export async function signOut() {
  const session = getStoredSession();
  if (session?.access_token && isSupabaseConfigured()) {
    try {
      await sbFetch("/auth/v1/logout", { method: "POST", authToken: session.access_token });
    } catch {
      // Clear local session regardless
    }
  }
  setStoredSession(null);
}

export async function verifyAdminRole(accessToken, userId) {
  if (!accessToken || !userId || !isSupabaseConfigured()) return false;
  try {
    const rows = await sbFetch(`/rest/v1/admin_users?user_id=eq.${encodeURIComponent(userId)}&select=user_id,role`, {
      authToken: accessToken
    });
    return Array.isArray(rows) && rows.length > 0;
  } catch {
    return false;
  }
}

export async function getActiveAdminSession() {
  if (!isSupabaseConfigured()) return null;
  const session = getStoredSession();
  if (!session?.access_token) return null;

  try {
    const user = await sbFetch("/auth/v1/user", { authToken: session.access_token });
    const isAdmin = await verifyAdminRole(session.access_token, user.id);
    if (!isAdmin) {
      setStoredSession(null);
      return null;
    }
    return { ...session, user };
  } catch {
    setStoredSession(null);
    return null;
  }
}

/**
 * Loads public store data from Supabase (or static fallback store-data.json + defaults).
 */
export async function fetchStoreData({ includeHidden = false } = {}) {
  if (!isSupabaseConfigured()) {
    let staticJson = { accounts: [], proofs: [], feedback: [] };
    try {
      const res = await fetch("store-data.json", { cache: "no-store" });
      if (res.ok) staticJson = await res.json();
    } catch {
      // Use empty defaults
    }

    const accounts = Array.isArray(staticJson.accounts) ? staticJson.accounts : [];
    const customProofs = Array.isArray(staticJson.proofs) && staticJson.proofs.length > 0
      ? staticJson.proofs.map((p, idx) => ({
          id: p.id || `proof-${idx}`,
          title: p.title || `Customer Feedback #${idx + 1}`,
          image_url: p.image_url || p.image,
          is_visible: true,
          sort_order: idx + 1
        }))
      : DEFAULT_FEEDBACK_SCREENSHOTS;

    return {
      mode: "static",
      accounts,
      feedbackScreenshots: customProofs,
      textReviews: Array.isArray(staticJson.feedback) ? staticJson.feedback : [],
      helpItems: DEFAULT_HELP_ITEMS,
      siteContent: DEFAULT_SITE_CONTENT,
      deviceCatalog: DEFAULT_DEVICE_CATALOG,
      sensitivityPresets: []
    };
  }

  const visibleFilter = includeHidden ? "" : "&is_visible=eq.true";
  const [
    accounts,
    feedbackRows,
    helpRows,
    contentRows,
    brandRows,
    modelRows,
    presetRows
  ] = await Promise.all([
    sbFetch("/rest/v1/accounts?select=*&order=sort_order.asc,created_at.desc"),
    sbFetch(`/rest/v1/feedback_items?select=*${visibleFilter}&order=sort_order.asc,created_at.desc`),
    sbFetch(`/rest/v1/help_items?select=*${visibleFilter}&order=sort_order.asc`),
    sbFetch("/rest/v1/site_content?select=*"),
    sbFetch("/rest/v1/device_brands?select=*&is_active=eq.true&order=sort_order.asc,name.asc"),
    sbFetch("/rest/v1/device_models?select=*&is_active=eq.true&order=sort_order.asc,name.asc"),
    sbFetch("/rest/v1/sensitivity_presets?select=*&order=created_at.desc")
  ]);

  const siteContent = { ...DEFAULT_SITE_CONTENT };
  for (const row of contentRows || []) {
    if (row.key) siteContent[row.key] = row.value;
  }

  // Merge DB brands/models with defaults if DB catalog is empty
  let deviceCatalog = DEFAULT_DEVICE_CATALOG;
  if (Array.isArray(brandRows) && brandRows.length > 0) {
    deviceCatalog = { android: {}, ios: {} };
    for (const b of brandRows) {
      const models = (modelRows || [])
        .filter((m) => m.brand_id === b.id)
        .map((m) => m.name);
      if (!models.includes("Other Model")) models.push("Other Model");
      if (deviceCatalog[b.os_type]) {
        deviceCatalog[b.os_type][b.name] = models;
      }
    }
    if (Object.keys(deviceCatalog.android).length === 0) deviceCatalog.android = DEFAULT_DEVICE_CATALOG.android;
    if (Object.keys(deviceCatalog.ios).length === 0) deviceCatalog.ios = DEFAULT_DEVICE_CATALOG.ios;
  }

  const screenshots = (feedbackRows || []).filter((f) => f.image_url);
  const textReviews = (feedbackRows || []).filter((f) => f.message && !f.image_url);

  return {
    mode: "supabase",
    accounts: accounts || [],
    feedbackScreenshots: screenshots.length > 0 ? screenshots : DEFAULT_FEEDBACK_SCREENSHOTS,
    textReviews,
    helpItems: (helpRows && helpRows.length > 0) ? helpRows : DEFAULT_HELP_ITEMS,
    siteContent,
    deviceCatalog,
    sensitivityPresets: presetRows || [],
    rawBrands: brandRows || [],
    rawModels: modelRows || []
  };
}

/**
 * Uploads an original file directly to Supabase Storage WITHOUT recompressing or resizing.
 */
export async function uploadOriginalFile(bucket, file, folder = "") {
  const { supabaseUrl } = getConfig();
  const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "");
  const safeName = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const objectPath = folder ? `${folder}/${safeName}` : safeName;

  await sbFetch(`/storage/v1/object/${bucket}/${objectPath}`, {
    method: "POST",
    body: file,
    headers: {
      "Content-Type": file.type || "application/octet-stream",
      "x-upsert": "false"
    }
  });

  return {
    path: objectPath,
    url: `${supabaseUrl}/storage/v1/object/public/${bucket}/${objectPath}`
  };
}

export async function dbInsert(table, payload) {
  return sbFetch(`/rest/v1/${table}`, {
    method: "POST",
    body: payload,
    headers: { Prefer: "return=representation" }
  });
}

export async function dbUpdate(table, matchQuery, payload) {
  return sbFetch(`/rest/v1/${table}?${matchQuery}`, {
    method: "PATCH",
    body: payload,
    headers: { Prefer: "return=representation" }
  });
}

export async function dbUpsert(table, payload) {
  return sbFetch(`/rest/v1/${table}`, {
    method: "POST",
    body: payload,
    headers: { Prefer: "resolution=merge-duplicates,return=representation" }
  });
}

export async function dbDelete(table, matchQuery) {
  return sbFetch(`/rest/v1/${table}?${matchQuery}`, {
    method: "DELETE"
  });
}
