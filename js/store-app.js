// SHOII STORE — Customer Marketplace Application
import { fetchStoreData, getConfig } from "./supabase-client.js";
import { DEFAULT_DEVICE_CATALOG } from "./data-defaults.js";
import {
  formatSensitivityForClipboard,
  generateSensitivityPreset
} from "./sensitivity.js";

const state = {
  data: null,
  filterStatus: "all",
  sortOrder: "default",
  searchQuery: "",
  activeModalAccount: null,
  activeModalImageIdx: 0,
  lightboxItems: [],
  lightboxIdx: 0,
  lightboxZoom: 1,
  sensVariation: 0,
  lastSensResult: null
};


function resolveAssetUrl(path) {
  const embedded = typeof window !== "undefined" && window.SHOII_EMBEDDED_ASSETS;
  if (!embedded || !path) return path;
  const isLocalFile = typeof location !== "undefined" && (location.protocol === "file:" || location.protocol === "content:");
  if (isLocalFile && embedded[path]) return embedded[path];
  return path;
}

function hydrateLocalAssets() {
  const embedded = typeof window !== "undefined" && window.SHOII_EMBEDDED_ASSETS;
  if (!embedded) return;
  const isLocalFile = location.protocol === "file:" || location.protocol === "content:";
  document.querySelectorAll("img").forEach((img) => {
    const raw = img.getAttribute("src");
    if (raw && embedded[raw]) {
      if (isLocalFile) {
        img.src = embedded[raw];
      } else {
        img.addEventListener("error", () => {
          if (img.src !== embedded[raw]) img.src = embedded[raw];
        }, { once: true });
      }
    }
  });
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[ch]));
}

export function buildWhatsAppUrl(message) {
  const { whatsappNumber } = getConfig();
  return `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(message)}`;
}

export function formatPriceLkr(account) {
  if (account.price_lkr !== null && account.price_lkr !== undefined && account.price_lkr !== "") {
    const num = Number(account.price_lkr);
    if (!Number.isNaN(num)) {
      return `LKR ${num.toLocaleString("en-LK")}`;
    }
  }
  if (account.price_label && String(account.price_label).trim()) {
    return String(account.price_label).trim();
  }
  if (account.price && String(account.price).trim()) {
    return String(account.price).trim();
  }
  return "Ask for price";
}

function getAccountImages(account) {
  if (Array.isArray(account.images) && account.images.length > 0) {
    return account.images
      .map((img) => (typeof img === "string" ? img : img?.url))
      .filter(Boolean);
  }
  if (account.image) return [account.image];
  return [resolveAssetUrl("assets/shoii-logo.png")];
}

function buildAccountOrderMessage(account) {
  const code = account.account_code || account.id || "N/A";
  const priceText = formatPriceLkr(account);
  return [
    "Hello SHOII STORE! I would like to order this Free Fire account:",
    `• Account Name: ${account.title}`,
    `• Account ID: ${code}`,
    `• Displayed Price: ${priceText}`,
    "• Request: Please confirm current availability and payment details."
  ].join("\n");
}

/* 1. First-Visit Intro Animation */
function initIntroScreen() {
  const intro = document.getElementById("introScreen");
  const bar = document.getElementById("introProgressBar");
  const skipBtn = document.getElementById("introSkipBtn");
  if (!intro) return;

  const alreadySeen = sessionStorage.getItem("shoii_intro_seen") === "1";
  if (alreadySeen) {
    intro.classList.add("is-hidden");
    return;
  }

  const finish = () => {
    sessionStorage.setItem("shoii_intro_seen", "1");
    intro.classList.add("is-hidden");
  };

  requestAnimationFrame(() => {
    if (bar) bar.style.width = "100%";
  });

  const timer = setTimeout(finish, 1350);
  skipBtn?.addEventListener("click", () => {
    clearTimeout(timer);
    finish();
  });
}

/* 2. Sidebar & Portal View Navigation */
const VALID_PORTALS = ["home", "accounts", "sensitivity", "help", "feedback", "contact"];

function navigateToPortal(portalId, updateHash = true) {
  const targetId = VALID_PORTALS.includes(portalId) ? portalId : "home";
  const views = document.querySelectorAll(".portal-view");
  const navLinks = document.querySelectorAll("[data-nav-section]");

  views.forEach((view) => {
    view.classList.toggle("is-active", view.id === targetId);
  });

  navLinks.forEach((el) => {
    el.classList.toggle("active", el.dataset.navSection === targetId);
  });

  if (updateHash && typeof history !== "undefined" && history.replaceState) {
    history.replaceState(null, "", `#${targetId}`);
  }

  window.scrollTo({ top: 0, behavior: "smooth" });
}

function initNavigation() {
  const sidebar = document.getElementById("sidebar");
  const backdrop = document.getElementById("sidebarBackdrop");
  const menuBtn = document.getElementById("mobileMenuBtn");

  const closeSidebar = () => {
    sidebar?.classList.remove("open");
    backdrop?.classList.remove("open");
    menuBtn?.setAttribute("aria-expanded", "false");
  };

  menuBtn?.addEventListener("click", () => {
    const isOpen = sidebar?.classList.toggle("open");
    backdrop?.classList.toggle("open", Boolean(isOpen));
    menuBtn.setAttribute("aria-expanded", String(Boolean(isOpen)));
  });

  backdrop?.addEventListener("click", closeSidebar);

  // Intercept all portal links (#home, #accounts, #sensitivity, #help, #feedback, #contact)
  document.querySelectorAll("a[href^='#']").forEach((link) => {
    link.addEventListener("click", (e) => {
      const target = (link.getAttribute("href") || "").replace(/^#/, "");
      if (VALID_PORTALS.includes(target)) {
        e.preventDefault();
        closeSidebar();
        navigateToPortal(target, true);
      }
    });
  });

  window.addEventListener("hashchange", () => {
    const hashId = (location.hash || "").replace(/^#/, "");
    if (VALID_PORTALS.includes(hashId)) {
      navigateToPortal(hashId, false);
    }
  });

  const initialHash = (location.hash || "").replace(/^#/, "");
  navigateToPortal(VALID_PORTALS.includes(initialHash) ? initialHash : "home", false);
}

/* 3. Hero Showcase Switcher */
function initHeroShowcase() {
  const mainImg = document.getElementById("heroMainImg");
  const captionTitle = document.getElementById("heroVisualTitle");
  const captionSub = document.getElementById("heroVisualSub");
  const thumbs = document.querySelectorAll(".hero-thumb-btn");

  thumbs.forEach((btn) => {
    btn.addEventListener("click", () => {
      thumbs.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      if (mainImg) mainImg.src = resolveAssetUrl(btn.dataset.src || "assets/shoii-logo.png");
      if (captionTitle) captionTitle.textContent = btn.dataset.title || "SHOII STORE";
      if (captionSub) captionSub.textContent = btn.dataset.sub || "";
    });
  });
}

/* 4. Render Site Content */
function renderSiteContent(siteContent) {
  const map = {
    announcementText: siteContent.announcement_text,
    heroBadge: siteContent.hero_badge,
    heroTitle: siteContent.hero_title,
    heroDescription: siteContent.hero_description,
    storeNote: siteContent.featured_note,
    contactPhoneDisplay: siteContent.contact_phone
  };

  Object.entries(map).forEach(([id, val]) => {
    const el = document.getElementById(id);
    if (el && val) el.textContent = val;
  });
}

/* 5. Render Accounts (Featured + Full Marketplace) */
function getFilteredAccounts() {
  const list = [...(state.data?.accounts || [])];
  const q = state.searchQuery.trim().toLowerCase();

  let filtered = list.filter((acc) => {
    if (state.filterStatus !== "all") {
      const st = String(acc.status || "Available").toLowerCase();
      if (st !== state.filterStatus) return false;
    }
    if (q) {
      const hay = `${acc.title || ""} ${acc.description || acc.desc || ""} ${acc.account_code || ""} ${formatPriceLkr(acc)}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (state.sortOrder === "price_asc") {
    filtered.sort((a, b) => (Number(a.price_lkr) || 99999999) - (Number(b.price_lkr) || 99999999));
  } else if (state.sortOrder === "price_desc") {
    filtered.sort((a, b) => (Number(b.price_lkr) || 0) - (Number(a.price_lkr) || 0));
  }

  return filtered;
}

function renderEmptyStoreHtml(message) {
  const waHref = buildWhatsAppUrl("Hello SHOII STORE! Please let me know which Free Fire accounts are currently available.");
  return `
    <div class="empty-state">
      <div class="empty-state-icon" aria-hidden="true">
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <rect x="2" y="6" width="20" height="12" rx="3"></rect>
          <path d="M6 12h4M8 10v4M15 11h.01M18 13h.01"></path>
        </svg>
      </div>
      <h3>No Account Listings Available Right Now</h3>
      <p>${esc(message || "Admin SHOII has not published any active Free Fire accounts yet, or your filter matched 0 listings. Message us on WhatsApp for incoming stock.")}</p>
      <a class="btn btn-whatsapp" href="${waHref}" target="_blank" rel="noopener">
        Ask Admin on WhatsApp
      </a>
    </div>
  `;
}

function renderAccountCard(account) {
  const images = getAccountImages(account);
  const cover = images[0];
  const status = String(account.status || "Available");
  const isSold = status.toLowerCase() === "sold";
  const badgeClass = isSold ? "badge-sold" : "badge-available";
  const code = account.account_code || String(account.id || "").slice(0, 8) || "FF-ACC";
  const priceText = formatPriceLkr(account);
  const desc = account.description || account.desc || "Verified Free Fire account listing. Click View Details for full images and specs.";
  const orderHref = buildWhatsAppUrl(buildAccountOrderMessage(account));

  return `
    <article class="account-card">
      <div class="account-card-media">
        <img src="${esc(cover)}" alt="${esc(account.title)} preview" loading="lazy">
        <div class="account-card-badges">
          <span class="badge ${badgeClass}">${esc(status)}</span>
          ${images.length > 1 ? `<span class="account-photo-count">${images.length} Photos</span>` : ""}
        </div>
      </div>
      <div class="account-card-body">
        <div class="account-code">ID: ${esc(code)}</div>
        <h3 class="account-card-title">${esc(account.title)}</h3>
        <p class="account-card-desc">${esc(desc)}</p>
        <div class="account-card-footer">
          <span class="account-price">${esc(priceText)}</span>
          <div class="account-card-actions">
            <button type="button" class="btn btn-secondary btn-sm" data-view-account="${esc(account.id)}">View Details</button>
            <a class="btn btn-whatsapp btn-sm" href="${orderHref}" target="_blank" rel="noopener">Order</a>
          </div>
        </div>
      </div>
    </article>
  `;
}

function renderAccounts() {
  const grid = document.getElementById("accountsGrid");
  const featuredGrid = document.getElementById("featuredAccountsGrid");
  const allAccounts = state.data?.accounts || [];

  if (featuredGrid) {
    const featured = allAccounts.filter((a) => a.is_featured).slice(0, 3);
    const previewList = featured.length > 0 ? featured : allAccounts.slice(0, 3);
    featuredGrid.innerHTML = previewList.length > 0
      ? previewList.map(renderAccountCard).join("")
      : renderEmptyStoreHtml("New Free Fire account listings will appear here as soon as Admin SHOII publishes them.");
  }

  if (grid) {
    const filtered = getFilteredAccounts();
    grid.innerHTML = filtered.length > 0
      ? filtered.map(renderAccountCard).join("")
      : renderEmptyStoreHtml(
          state.searchQuery || state.filterStatus !== "all"
            ? "No accounts matched your current search or filter."
            : "No Free Fire account listings are published yet. Message Admin SHOII on WhatsApp for upcoming stock."
        );
  }

  document.querySelectorAll("[data-view-account]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-view-account");
      const acc = allAccounts.find((a) => String(a.id) === String(id));
      if (acc) openAccountModal(acc);
    });
  });
}

/* 6. Account Details Modal */
function openAccountModal(account) {
  const modal = document.getElementById("accountModal");
  if (!modal) return;

  state.activeModalAccount = account;
  state.activeModalImageIdx = 0;

  const images = getAccountImages(account);
  const status = String(account.status || "Available");
  const isSold = status.toLowerCase() === "sold";
  const code = account.account_code || String(account.id || "").slice(0, 8) || "FF-ACC";
  const priceText = formatPriceLkr(account);

  document.getElementById("modalAccountCode").textContent = `Account ID: ${code}`;
  document.getElementById("modalAccountTitle").textContent = account.title;
  document.getElementById("modalAccountPrice").textContent = priceText;
  document.getElementById("modalAccountDesc").textContent = account.description || account.desc || "Contact Admin SHOII on WhatsApp for complete account details.";

  const badge = document.getElementById("modalAccountStatus");
  badge.textContent = status;
  badge.className = `badge ${isSold ? "badge-sold" : "badge-available"}`;

  const waBtn = document.getElementById("modalWhatsappOrderBtn");
  waBtn.href = buildWhatsAppUrl(buildAccountOrderMessage(account));

  const mainImg = document.getElementById("modalMainImage");
  const thumbsWrap = document.getElementById("modalThumbs");

  const setActiveImage = (idx) => {
    state.activeModalImageIdx = idx;
    mainImg.src = images[idx];
    thumbsWrap.querySelectorAll(".modal-thumb-btn").forEach((b, i) => {
      b.classList.toggle("active", i === idx);
    });
  };

  mainImg.src = images[0];
  thumbsWrap.innerHTML = images
    .map(
      (src, i) => `
      <button type="button" class="modal-thumb-btn ${i === 0 ? "active" : ""}" data-thumb-idx="${i}" aria-label="View image ${i + 1}">
        <img src="${esc(src)}" alt="">
      </button>`
    )
    .join("");

  thumbsWrap.querySelectorAll(".modal-thumb-btn").forEach((btn) => {
    btn.addEventListener("click", () => setActiveImage(Number(btn.dataset.thumbIdx)));
  });

  modal.classList.add("open");
  modal.setAttribute("aria-hidden", "false");
}

function initAccountModal() {
  const modal = document.getElementById("accountModal");
  const closeBtn = document.getElementById("accountModalClose");
  if (!modal) return;

  const close = () => {
    modal.classList.remove("open");
    modal.setAttribute("aria-hidden", "true");
  };

  closeBtn?.addEventListener("click", close);
  modal.addEventListener("click", (e) => {
    if (e.target === modal) close();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && modal.classList.contains("open")) close();
  });
}

/* 7. Sensitivity Generator */
function initSensitivityGenerator(catalog, adminPresets) {
  const osEl = document.getElementById("sensOs");
  const brandEl = document.getElementById("sensBrand");
  const modelEl = document.getElementById("sensModel");
  const customWrap = document.getElementById("sensCustomModelWrap");
  const customInput = document.getElementById("sensCustomModel");
  const ramEl = document.getElementById("sensRam");
  const perfEl = document.getElementById("sensPerf");
  const styleEl = document.getElementById("sensStyle");
  const generateBtn = document.getElementById("sensGenerateBtn");
  const againBtn = document.getElementById("sensAgainBtn");
  const copyBtn = document.getElementById("sensCopyBtn");
  const resetBtn = document.getElementById("sensResetBtn");
  const resultsBox = document.getElementById("sensResultsBox");

  if (!osEl || !brandEl || !modelEl) return;

  // Always keep a usable device catalog, even if Supabase returns an empty or
  // partially configured brand/model table.
  const safeCatalog = catalog && typeof catalog === "object" ? catalog : DEFAULT_DEVICE_CATALOG;

  const populateBrands = () => {
    const previousBrand = brandEl.value;
    const osCatalog = safeCatalog[osEl.value];
    const fallbackCatalog = DEFAULT_DEVICE_CATALOG[osEl.value] || {};
    const source = osCatalog && Object.keys(osCatalog).length ? osCatalog : fallbackCatalog;
    const brands = Object.keys(source);

    brandEl.innerHTML = brands.map((b) => `<option value="${esc(b)}">${esc(b)}</option>`).join("");
    brandEl.disabled = brands.length === 0;
    if (brands.includes(previousBrand)) brandEl.value = previousBrand;
    populateModels(source);
  };

  const populateModels = (sourceCatalog) => {
    const osCatalog = sourceCatalog || safeCatalog[osEl.value] || {};
    const fallbackCatalog = DEFAULT_DEVICE_CATALOG[osEl.value] || {};
    const previousModel = modelEl.value;
    const selectedBrand = brandEl.value;
    const configuredModels = osCatalog[selectedBrand];
    const fallbackModels = fallbackCatalog[selectedBrand];
    const models = Array.isArray(configuredModels) && configuredModels.length
      ? configuredModels
      : (Array.isArray(fallbackModels) && fallbackModels.length ? fallbackModels : ["Other Model"]);

    modelEl.innerHTML = models.map((m) => `<option value="${esc(m)}">${esc(m)}</option>`).join("");
    modelEl.disabled = models.length === 0 || brandEl.disabled;
    if (models.includes(previousModel)) modelEl.value = previousModel;
    toggleCustomModel();
  };

  const toggleCustomModel = () => {
    if (!customWrap) return;
    customWrap.classList.toggle("hidden", modelEl.value !== "Other Model");
  };

  const runGeneration = (incrementVariation = false) => {
    if (incrementVariation) state.sensVariation += 1;
    else state.sensVariation = 0;

    const result = generateSensitivityPreset({
      osType: osEl.value,
      brand: brandEl.value,
      model: modelEl.value,
      customModel: customInput?.value || "",
      ramGb: Number(ramEl.value),
      performance: perfEl.value,
      playStyle: styleEl.value,
      adminPresets,
      variationIndex: state.sensVariation
    });

    state.lastSensResult = result;
    const { values, profile, sourceLabel, notes } = result;

    const fields = [
      ["sensValGeneral", "sensBarGeneral", values.general],
      ["sensValRed", "sensBarRed", values.redDot],
      ["sensVal2x", "sensBar2x", values.scope2x],
      ["sensVal4x", "sensBar4x", values.scope4x],
      ["sensValSniper", "sensBarSniper", values.sniper],
      ["sensValFree", "sensBarFree", values.freeLook]
    ];

    fields.forEach(([valId, barId, num]) => {
      const valNode = document.getElementById(valId);
      const barNode = document.getElementById(barId);
      if (valNode) valNode.textContent = String(num);
      if (barNode) barNode.style.width = `${Math.min(100, Math.round((num / 200) * 100))}%`;
    });

    const profileSummary = document.getElementById("sensProfileSummary");
    const sourceBadge = document.getElementById("sensSourceBadge");
    const noteEl = document.getElementById("sensResultNote");

    if (profileSummary) {
      profileSummary.textContent = `${profile.osType === "ios" ? "iPhone / iOS" : "Android"} • ${profile.brand} • ${profile.model} • ${profile.ramGb}GB RAM • ${profile.performance} • ${profile.playStyle.replace("_", " ")}`;
    }
    if (sourceBadge) sourceBadge.textContent = sourceLabel;
    if (noteEl) noteEl.textContent = notes;

    resultsBox?.classList.remove("hidden");
    resultsBox?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  osEl.addEventListener("change", populateBrands);
  brandEl.addEventListener("change", () => populateModels());
  modelEl.addEventListener("change", toggleCustomModel);
  generateBtn?.addEventListener("click", () => runGeneration(false));
  againBtn?.addEventListener("click", () => runGeneration(true));

  copyBtn?.addEventListener("click", async () => {
    if (!state.lastSensResult) return;
    const text = formatSensitivityForClipboard(state.lastSensResult);
    try {
      await navigator.clipboard.writeText(text);
      const orig = copyBtn.textContent;
      copyBtn.textContent = "Copied to Clipboard!";
      setTimeout(() => {
        copyBtn.textContent = orig;
      }, 1800);
    } catch {
      alert(text);
    }
  });

  resetBtn?.addEventListener("click", () => {
    osEl.value = "android";
    populateBrands();
    ramEl.value = "6";
    perfEl.value = "medium";
    styleEl.value = "balanced";
    if (customInput) customInput.value = "";
    state.sensVariation = 0;
    state.lastSensResult = null;
    resultsBox?.classList.add("hidden");
  });

  populateBrands();
}

/* 8. Customer Feedback Gallery & Fullscreen Zoomable Lightbox */
function renderFeedback(screenshots, textReviews) {
  const gallery = document.getElementById("feedbackGallery");
  const previewGallery = document.getElementById("homeFeedbackPreview");
  const reviewsGrid = document.getElementById("feedbackReviewsGrid");

  state.lightboxItems = screenshots || [];

  const renderItem = (item, idx) => `
    <figure class="feedback-shot">
      <button type="button" class="feedback-shot-btn" data-lightbox-idx="${idx}" aria-label="View ${esc(item.title)} fullscreen">
        <img src="${esc(resolveAssetUrl(item.image_url))}" alt="${esc(item.title)}" loading="lazy">
      </button>
      <figcaption>
        <span>${esc(item.title)}</span>
        <span class="badge badge-cyan">View</span>
      </figcaption>
    </figure>
  `;

  if (gallery) {
    gallery.innerHTML = state.lightboxItems.map(renderItem).join("");
  }

  if (previewGallery) {
    previewGallery.innerHTML = state.lightboxItems.slice(0, 4).map(renderItem).join("");
  }

  if (reviewsGrid) {
    if (textReviews && textReviews.length > 0) {
      reviewsGrid.classList.remove("hidden");
      reviewsGrid.innerHTML = textReviews
        .map(
          (r) => `
        <article class="review-card">
          <div class="review-stars">${"★".repeat(Math.max(1, Math.min(5, Number(r.rating) || 5)))}</div>
          <strong>${esc(r.customer_name || r.name || "Verified Customer")}</strong>
          <p style="margin:6px 0 0;color:var(--text-secondary);font-size:13px">${esc(r.message)}</p>
        </article>`
        )
        .join("");
    } else {
      reviewsGrid.classList.add("hidden");
    }
  }

  document.querySelectorAll("[data-lightbox-idx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      openLightbox(Number(btn.dataset.lightboxIdx));
    });
  });
}

function openLightbox(index) {
  const box = document.getElementById("feedbackLightbox");
  if (!box || state.lightboxItems.length === 0) return;
  state.lightboxIdx = (index + state.lightboxItems.length) % state.lightboxItems.length;
  state.lightboxZoom = 1;
  updateLightboxView();
  box.classList.add("open");
  box.setAttribute("aria-hidden", "false");
}

function updateLightboxView() {
  const item = state.lightboxItems[state.lightboxIdx];
  if (!item) return;
  const img = document.getElementById("lightboxImg");
  const title = document.getElementById("lightboxTitle");
  const zoomLabel = document.getElementById("lightboxZoomLabel");
  if (img) {
    img.src = resolveAssetUrl(item.image_url);
    img.alt = item.title;
    img.style.transform = `scale(${state.lightboxZoom})`;
  }
  if (title) title.textContent = `${item.title} (${state.lightboxIdx + 1} / ${state.lightboxItems.length})`;
  if (zoomLabel) zoomLabel.textContent = `${Math.round(state.lightboxZoom * 100)}%`;
}

function initLightbox() {
  const box = document.getElementById("feedbackLightbox");
  if (!box) return;

  const close = () => {
    box.classList.remove("open");
    box.setAttribute("aria-hidden", "true");
  };

  document.getElementById("lightboxClose")?.addEventListener("click", close);
  document.getElementById("lightboxPrev")?.addEventListener("click", () => openLightbox(state.lightboxIdx - 1));
  document.getElementById("lightboxNext")?.addEventListener("click", () => openLightbox(state.lightboxIdx + 1));

  document.getElementById("lightboxZoomIn")?.addEventListener("click", () => {
    state.lightboxZoom = Math.min(3, +(state.lightboxZoom + 0.35).toFixed(2));
    updateLightboxView();
  });
  document.getElementById("lightboxZoomOut")?.addEventListener("click", () => {
    state.lightboxZoom = Math.max(0.75, +(state.lightboxZoom - 0.35).toFixed(2));
    updateLightboxView();
  });
  document.getElementById("lightboxZoomReset")?.addEventListener("click", () => {
    state.lightboxZoom = 1;
    updateLightboxView();
  });

  document.addEventListener("keydown", (e) => {
    if (!box.classList.contains("open")) return;
    if (e.key === "Escape") close();
    if (e.key === "ArrowLeft") openLightbox(state.lightboxIdx - 1);
    if (e.key === "ArrowRight") openLightbox(state.lightboxIdx + 1);
  });
}

/* 9. Help Center Accordion */
function renderHelpCenter(items) {
  const container = document.getElementById("helpAccordion");
  if (!container) return;

  container.innerHTML = (items || [])
    .map(
      (item, idx) => `
    <details class="help-item" ${idx === 0 ? "open" : ""}>
      <summary>${esc(item.question)}</summary>
      <div class="help-item-body">${esc(item.answer)}</div>
    </details>`
    )
    .join("");
}

/* 10. Search, Filters, Contact Form */
function initInteractions() {
  const searchInput = document.getElementById("globalSearchInput");
  searchInput?.addEventListener("input", (e) => {
    state.searchQuery = e.target.value;
    renderAccounts();
  });
  searchInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      navigateToPortal("accounts", true);
    }
  });

  document.querySelectorAll("[data-filter-status]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-filter-status]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.filterStatus = btn.dataset.filterStatus;
      renderAccounts();
    });
  });

  document.getElementById("storeSortSelect")?.addEventListener("change", (e) => {
    state.sortOrder = e.target.value;
    renderAccounts();
  });

  document.getElementById("contactWaForm")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const form = new FormData(e.target);
    const msg = [
      "Hello SHOII STORE!",
      `Name: ${form.get("name")}`,
      `Inquiry: ${form.get("topic")}`,
      `Message: ${form.get("message") || "Please share available Free Fire accounts."}`
    ].join("\n");
    window.open(buildWhatsAppUrl(msg), "_blank", "noopener");
  });

  const yearEl = document.getElementById("footerYear");
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());
}

/* Boot Application */
async function boot() {
  hydrateLocalAssets();
  initIntroScreen();
  initNavigation();
  initHeroShowcase();
  initAccountModal();
  initLightbox();
  initInteractions();

  const data = await fetchStoreData();
  state.data = data;

  renderSiteContent(data.siteContent);
  renderAccounts();
  renderFeedback(data.feedbackScreenshots, data.textReviews);
  renderHelpCenter(data.helpItems);
  initSensitivityGenerator(data.deviceCatalog, data.sensitivityPresets);
}

boot();
