(() => {
  "use strict";

  // ======================
  // Config + helpers
  // ======================
  const KIND = Object.freeze({ EVENTS: "events", NEWS: "news" });

  const CATEGORIES = [
    {
      id: "all",
      label: "All Categories",
      ticketmaster: {},
      unsplashQuery: "syracuse new york culture",
    },
    {
      id: "arts",
      label: "Arts",
      ticketmaster: { classificationName: "Arts,Theatre,Dance" },
      unsplashQuery: "theater stage art gallery museum",
    },
    {
      id: "beyond",
      label: "Beyond the Hill",
      ticketmaster: {},
      unsplashQuery: "syracuse city local community",
    },
    {
      id: "campus",
      label: "Campus Life",
      ticketmaster: { keyword: "Syracuse University" },
      unsplashQuery: "college campus university students",
    },
    {
      id: "food",
      label: "Food and Drink",
      ticketmaster: { classificationName: "Food & Drink" },
      unsplashQuery: "restaurant food cafe dining",
    },
    {
      id: "music",
      label: "Music Column",
      ticketmaster: { classificationName: "Music" },
      unsplashQuery: "live concert music performance",
    },
    {
      id: "screen",
      label: "Screentime Column",
      ticketmaster: { classificationName: "Film" },
      unsplashQuery: "movie theater cinema film",
    },
    {
      id: "trackers",
      label: "Trackers",
      ticketmaster: {},
      unsplashQuery: "event festival weekend activities",
      forceEventsDays: 7,
    },
  ];

  const DATE_OPTIONS_EVENTS = [
    { days: 7, label: "Next 7 days" },
    { days: 30, label: "Next 30 days" },
    { days: 90, label: "Next 90 days" },
  ];

  const DATE_OPTIONS_NEWS = [
    { days: 7, label: "Last 7 days" },
    { days: 30, label: "Last 30 days" },
    { days: 90, label: "Last 90 days" },
  ];

  const imageCache = new Map(); // key: `${categoryId}` -> unsplash response array
  const responseCache = new Map(); // key: `${mode}|${categoryId}|${days}` -> { ts, items }
  const CACHE_TTL_MS = 3 * 60 * 1000;
  // Bump cache version after switching to server-backed APIs (no more raw vendor payloads in cache).
  const LS_PREFIX = "apeel_cache_v2:";

  function readLsJson(key) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  function writeLsJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // ignore quota / privacy mode
    }
  }

  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtml(s) {
    return String(s ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function stripHtml(html) {
    const s = String(html ?? "");
    // Fast, simple tag stripper for Guardian trailText.
    return s.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
  }

  function buildUrl(base, params = {}) {
    const url = new URL(base);
    for (const [k, v] of Object.entries(params)) {
      if (v === undefined || v === null) continue;
      const value = String(v).trim();
      if (!value) continue;
      url.searchParams.set(k, value);
    }
    return url.toString();
  }

  function uniqueNonEmpty(arr) {
    const out = [];
    const seen = new Set();
    for (const x of arr) {
      const v = String(x || "").trim();
      if (!v) continue;
      if (seen.has(v)) continue;
      seen.add(v);
      out.push(v);
    }
    return out;
  }

  // This app now calls same-origin `/api/*` endpoints (Vercel Serverless Functions),
  // so we don't need CORS proxies anymore.

  class HttpError extends Error {
    constructor(message, { status, retryAfter } = {}) {
      super(message);
      this.name = "HttpError";
      this.status = status;
      this.retryAfter = retryAfter;
    }
  }

  async function fetchJson(originalUrl, { timeoutMs, headers = {} } = {}) {
    const effectiveTimeoutMs = Number(timeoutMs) || 15000;
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), effectiveTimeoutMs);
    try {
      const res = await fetch(originalUrl, { headers, signal: ctrl.signal });
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        const ra = res.headers.get("retry-after");
        const retryAfter = ra ? Number(ra) : undefined;
        throw new HttpError(
          `HTTP ${res.status} ${res.statusText}${text ? ` — ${text.slice(0, 180)}` : ""}`,
          { status: res.status, retryAfter: Number.isFinite(retryAfter) ? retryAfter : undefined }
        );
      }
      return await res.json();
    } finally {
      clearTimeout(t);
    }
  }

  function startOfDay(d) {
    const x = new Date(d);
    x.setHours(0, 0, 0, 0);
    return x;
  }

  function formatEventDate(isoLike) {
    if (!isoLike) return "Date TBD";
    const d = new Date(isoLike);
    if (Number.isNaN(d.getTime())) return "Date TBD";
    const weekday = new Intl.DateTimeFormat(undefined, { weekday: "short" }).format(d);
    const monthDay = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(d);
    const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(d);
    return `${weekday}, ${monthDay} at ${time}`;
  }

  function formatNewsDate(iso) {
    if (!iso) return "Date unknown";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "Date unknown";
    return new Intl.DateTimeFormat(undefined, {
      weekday: "short",
      year: "numeric",
      month: "short",
      day: "numeric",
    }).format(d);
  }

  function isoUtc(d) {
    return new Date(d).toISOString();
  }

  function tmIsoNoMs(d) {
    // Ticketmaster is picky: it expects literal ":" and a seconds-based ISO string like 2020-08-01T14:00:00Z
    // (it may reject percent-encoded colons, and some proxies do not decode them the way Ticketmaster expects).
    return new Date(d).toISOString().replace(/\.\d{3}Z$/, "Z");
  }

  function ymd(d) {
    const x = new Date(d);
    if (Number.isNaN(x.getTime())) return "";
    const yyyy = x.getFullYear();
    const mm = String(x.getMonth() + 1).padStart(2, "0");
    const dd = String(x.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
  }

  function getCategoryById(id) {
    return CATEGORIES.find((c) => c.id === id) || CATEGORIES[0];
  }

  function isSportsTicketmasterEvent(rawEvent) {
    // Ticketmaster typically classifies sports with segment.name === "Sports"
    // We keep this conservative (classification-driven) to avoid false positives.
    const classifications = rawEvent?.classifications || [];
    const parts = [];
    const add = (v) => {
      const s = String(v ?? "").trim();
      if (s) parts.push(s);
    };
    for (const c of classifications) {
      add(c?.segment?.name);
      add(c?.genre?.name);
      add(c?.subGenre?.name);
      add(c?.type?.name);
      add(c?.subType?.name);
    }
    return /\bsports?\b/i.test(parts.join(" "));
  }

  function applyItemFilters(items) {
    // Server now filters + shapes responses. Client just guards types.
    return Array.isArray(items) ? items : [];
  }

  function deriveCategoryIdFromEvent(rawEvent) {
    const segment =
      rawEvent?.classifications?.[0]?.segment?.name ||
      rawEvent?.classifications?.[0]?.genre?.name ||
      rawEvent?.classifications?.[0]?.type?.name ||
      "";
    const s = String(segment).toLowerCase();
    if (s.includes("music")) return "music";
    if (s.includes("film") || s.includes("movie") || s.includes("cinema")) return "screen";
    if (s.includes("food") || s.includes("drink")) return "food";
    if (s.includes("theatre") || s.includes("theater") || s.includes("dance") || s.includes("arts")) return "arts";
    return "all";
  }

  function deriveImagesCategoryIdForItem(item) {
    // If user selected a specific beat category, use it.
    if (state.categoryId !== "all") return state.categoryId;
    // Otherwise, use server-provided best-effort category.
    return item?.imagesCategoryId || "all";
  }

  // ======================
  // State
  // ======================
  const state = {
    categoryId: "all",
    eventsDays: 30,
    newsDays: 30,
    showKind: "all", // all | events | news
    query: "",
    items: [],
    visibleItems: [],
    lastError: "",
    lastUpdatedAt: null,
  };

  // ======================
  // DOM refs
  // ======================
  const els = {
    searchInput: $("searchInput"),
    categorySelect: $("categorySelect"),
    eventsDateSelect: $("eventsDateSelect"),
    newsDateSelect: $("newsDateSelect"),
    showAll: $("showAll"),
    showEvents: $("showEvents"),
    showNews: $("showNews"),
    refreshBtn: $("refreshBtn"),
    lastUpdated: $("lastUpdated"),
    grid: $("grid"),
    status: $("status"),

    modalOverlay: $("modalOverlay"),
    modalClose: $("modalClose"),
    modalTitle: $("modalTitle"),
    modalMeta: $("modalMeta"),
    modalLinks: $("modalLinks"),
    modalImages: $("modalImages"),
    modalImagesStatus: $("modalImagesStatus"),
    modalSeeMore: $("modalSeeMore"),
  };

  // ======================
  // API fetchers
  // ======================
  async function getEvents({ categoryId, days }) {
    const url = buildUrl(`${window.location.origin}/api/events`, { categoryId, days });
    const items = await fetchJson(url, { timeoutMs: 30000 });
    return applyItemFilters(items);
  }

  function guardianQueryForCategory(categoryId) {
    // These are based on the user's definitions for each beat.
    // Note: Guardian is not Syracuse-local, so Syracuse-specific beats use broader keywords.
    switch (categoryId) {
      case "arts":
        return {
          q: "theatre theater dance museum gallery exhibition ballet fine arts stage",
          section: "culture",
        };
      case "beyond":
        return {
          q: "Syracuse community local business city festival local artist neighborhood",
          section: "culture",
        };
      case "campus":
        return {
          q: "Syracuse University students campus college student life",
          section: "education",
        };
      case "food":
        return {
          q: "restaurant dining food festival cafe bar culinary review",
          section: "food",
        };
      case "music":
        return {
          q: "music concert album review artist live performance",
          section: "music",
        };
      case "screen":
        return {
          q: "film movie television streaming review Netflix cinema",
          section: "film",
        };
      case "trackers":
        return {
          q: "things to do events festival weekend guide",
          section: "culture",
        };
      case "all":
      default:
        // When All Categories is selected, include signals for all beats.
        return {
          q: [
            "theatre",
            "museum",
            "gallery",
            "exhibition",
            "dance",
            "ballet",
            "community",
            "local",
            "festival",
            "restaurant",
            "dining",
            "music",
            "concert",
            "album",
            "film",
            "movie",
            "television",
            "streaming",
            "events",
            "things to do",
            "university",
            "students",
          ].join(" "),
          section: "culture",
        };
    }
  }

  async function getNews({ categoryId, days }) {
    const url = buildUrl(`${window.location.origin}/api/news`, { categoryId, days });
    const items = await fetchJson(url, { timeoutMs: 30000 });
    return applyItemFilters(items);
  }

  async function getImagesForCategory(categoryId) {
    if (imageCache.has(categoryId)) return imageCache.get(categoryId);

    const url = buildUrl(`${window.location.origin}/api/images`, { categoryId });
    const photos = await fetchJson(url, { timeoutMs: 30000 });
    const safePhotos = Array.isArray(photos) ? photos : [];
    imageCache.set(categoryId, safePhotos);
    return safePhotos;
  }

  // ======================
  // Rendering
  // ======================
  function setStatus({ kind, message }) {
    if (!message) {
      els.status.hidden = true;
      els.status.innerHTML = "";
      return;
    }

    els.status.hidden = false;
    if (kind === "loading") {
      els.status.innerHTML = `<span class="spinner" aria-hidden="true"></span><span>${escapeHtml(message)}</span>`;
    } else {
      els.status.innerHTML = `<span>${escapeHtml(message)}</span>`;
    }
  }

  function renderCards(items) {
    if (!items?.length) {
      els.grid.innerHTML = `<div class="status">No results found for this category, date ranges, and search.</div>`;
      return;
    }

    els.grid.innerHTML = items
      .map((item) => {
        if (item.kind === KIND.EVENTS) {
          return `
            <article class="card" data-id="${escapeHtml(item.id)}" data-kind="${KIND.EVENTS}">
              <div class="card-top">
                <h3 class="card-title">${escapeHtml(item.title)}</h3>
                <span class="tag tag-event">Event</span>
              </div>
              <div class="card-meta">
                <div class="meta-row"><span class="meta-label">Source</span><span>Ticketmaster</span></div>
                <div class="meta-row"><span class="meta-label">Category</span><span>${escapeHtml(item.categoryBadge)}</span></div>
                <div class="meta-row"><span class="meta-label">When</span><span>${escapeHtml(
                  formatEventDate(item.dateTime)
                )}</span></div>
                <div class="meta-row"><span class="meta-label">Where</span><span>${escapeHtml(item.venue)}</span></div>
              </div>
              <div class="card-actions">
                ${
                  item.url
                    ? `<a href="${escapeHtml(item.url)}" target="_blank" rel="noopener">Get Tickets</a>`
                    : ""
                }
              </div>
            </article>
          `;
        }

        return `
          <article class="card" data-id="${escapeHtml(item.id)}" data-kind="${KIND.NEWS}">
            <div class="card-top">
              <h3 class="card-title">${escapeHtml(item.title)}</h3>
              <span class="tag tag-news">News</span>
            </div>
            <div class="card-meta">
              <div class="meta-row"><span class="meta-label">Source</span><span>${escapeHtml(item.source)}</span></div>
              <div class="meta-row"><span class="meta-label">Category</span><span>${escapeHtml(item.categoryBadge)}</span></div>
              <div class="meta-row"><span class="meta-label">Date</span><span>${escapeHtml(
                formatNewsDate(item.published)
              )}</span></div>
            </div>
            <div class="card-actions">
              ${item.url ? `<a href="${escapeHtml(item.url)}" target="_blank" rel="noopener">Read More</a>` : ""}
            </div>
          </article>
        `;
      })
      .join("");
  }

  function openModalForItem(item) {
    els.modalTitle.textContent = item.title || "";

    const imagesCategoryId = deriveImagesCategoryIdForItem(item);
    const cat = getCategoryById(imagesCategoryId);
    const badge = cat.label || "All Categories";
    if (item.kind === KIND.EVENTS) {
      const when = formatEventDate(item.dateTime);
      const where = item.venue || "Venue TBD";
      const address = item.venueAddress || "";
      const info = (item.info || "").trim();
      const infoShort = info ? (info.length > 320 ? `${info.slice(0, 320)}…` : info) : "";
      els.modalMeta.innerHTML = `
        <div><span class="badge">${escapeHtml(badge)}</span></div>
        <div><strong>Source:</strong> Ticketmaster</div>
        <div><strong>When:</strong> ${escapeHtml(when)}</div>
        <div><strong>Where:</strong> ${escapeHtml(where)}</div>
        ${address ? `<div><strong>Address:</strong> ${escapeHtml(address)}</div>` : ""}
        ${infoShort ? `<div><strong>Notes:</strong> ${escapeHtml(infoShort)}</div>` : ""}
      `;
      els.modalLinks.innerHTML = item.url
        ? `<a href="${escapeHtml(item.url)}" target="_blank" rel="noopener">Get Tickets</a>`
        : "";
    } else {
      const desc = (item.description || "").trim();
      const descShort = desc ? (desc.length > 360 ? `${desc.slice(0, 360)}…` : desc) : "";
      els.modalMeta.innerHTML = `
        <div><span class="badge">${escapeHtml(badge)}</span></div>
        <div><strong>Source:</strong> ${escapeHtml(item.source || "Source")}</div>
        <div><strong>Published:</strong> ${escapeHtml(formatNewsDate(item.published))}</div>
        ${descShort ? `<div><strong>Summary:</strong> ${escapeHtml(descShort)}</div>` : ""}
      `;
      els.modalLinks.innerHTML = item.url
        ? `<a href="${escapeHtml(item.url)}" target="_blank" rel="noopener">Read More</a>`
        : "";
    }

    // Unsplash "see more" link
    const unsplashQuery = cat.unsplashQuery || "syracuse new york culture";
    els.modalSeeMore.href = `https://unsplash.com/s/photos/${encodeURIComponent(unsplashQuery)}`;

    // Reset image area then load
    els.modalImages.innerHTML = "";
    els.modalImagesStatus.textContent = "Loading images…";

    showModal();
    void loadModalImages(imagesCategoryId);
  }

  async function loadModalImages(categoryId) {
    try {
      const photos = await getImagesForCategory(categoryId);
      if (!photos.length) {
        els.modalImagesStatus.textContent = "No images found.";
        els.modalImages.innerHTML = "";
        return;
      }

      els.modalImagesStatus.textContent = "";
      els.modalImages.innerHTML = photos
        .map((p) => {
          const thumb = p?.urls?.small || p?.urls?.regular || "";
          const page = p?.links?.html || "";
          const name = p?.user?.name || "Photographer";
          const photographerUrl = p?.user?.links?.html || "https://unsplash.com";
          return `
            <div class="image-card">
              <a href="${escapeHtml(page)}" target="_blank" rel="noopener">
                <img class="image-thumb" src="${escapeHtml(thumb)}" alt="${escapeHtml(p?.alt_description || "Unsplash photo")}" />
              </a>
              <div class="image-credit">
                Photo by
                <a href="${escapeHtml(photographerUrl)}" target="_blank" rel="noopener">${escapeHtml(name)}</a>
                on
                <a href="https://unsplash.com" target="_blank" rel="noopener">Unsplash</a>
              </div>
            </div>
          `;
        })
        .join("");
    } catch (err) {
      els.modalImagesStatus.textContent = "Unable to load images. Please try again.";
      els.modalImages.innerHTML = "";
    }
  }

  function showModal() {
    els.modalOverlay.hidden = false;
    document.body.classList.add("modal-open");
  }

  function closeModal() {
    els.modalOverlay.hidden = true;
    document.body.classList.remove("modal-open");
  }

  // ======================
  // Controls + lifecycle
  // ======================
  function renderCategoryOptions() {
    els.categorySelect.innerHTML = CATEGORIES.map(
      (c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.label)}</option>`
    ).join("");
    els.categorySelect.value = state.categoryId;
  }

  function renderEventsDateOptions() {
    const cat = getCategoryById(state.categoryId);
    const isTrackers = cat.id === "trackers";
    const effectiveDays = isTrackers ? cat.forceEventsDays : state.eventsDays;
    if (isTrackers) state.eventsDays = cat.forceEventsDays;

    els.eventsDateSelect.innerHTML = DATE_OPTIONS_EVENTS.map(
      (o) => `<option value="${o.days}">${escapeHtml(o.label)}</option>`
    ).join("");
    els.eventsDateSelect.value = String(effectiveDays);

    els.eventsDateSelect.disabled = Boolean(isTrackers);
    els.eventsDateSelect.title = isTrackers ? "Trackers always shows the next 7 days." : "";
  }

  function renderNewsDateOptions() {
    els.newsDateSelect.innerHTML = DATE_OPTIONS_NEWS.map(
      (o) => `<option value="${o.days}">${escapeHtml(o.label)}</option>`
    ).join("");
    els.newsDateSelect.value = String(state.newsDays);
    els.newsDateSelect.disabled = false;
    els.newsDateSelect.title = "";
  }

  function formatLastUpdated(d) {
    if (!d) return "—";
    const dt = d instanceof Date ? d : new Date(d);
    if (Number.isNaN(dt.getTime())) return "—";
    return new Intl.DateTimeFormat(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(dt);
  }

  function setLastUpdated(d) {
    state.lastUpdatedAt = d ? new Date(d) : null;
    if (els.lastUpdated) els.lastUpdated.textContent = formatLastUpdated(state.lastUpdatedAt);
  }

  function normalizeForSearch(s) {
    return String(s || "").toLowerCase();
  }

  function itemSearchText(item) {
    if (!item) return "";
    if (item.kind === KIND.EVENTS) {
      return [
        item.title,
        item.venue,
        item.venueAddress,
        item.info,
        "ticketmaster",
        item.categoryBadge,
      ]
        .filter(Boolean)
        .join(" ");
    }
    return [item.title, item.description, item.source, item.categoryBadge].filter(Boolean).join(" ");
  }

  function applyQueryFilter(items, query) {
    const q = normalizeForSearch(query).trim();
    if (!q) return items;
    return items.filter((item) => normalizeForSearch(itemSearchText(item)).includes(q));
  }

  function applyKindFilter(items, showKind) {
    const k = String(showKind || "all").toLowerCase();
    if (k === "events") return items.filter((x) => x?.kind === KIND.EVENTS);
    if (k === "news") return items.filter((x) => x?.kind === KIND.NEWS);
    return items;
  }

  function toTimeMs(item) {
    const now = Date.now();
    if (item.kind === KIND.EVENTS) {
      const t = new Date(item.dateTime || "").getTime();
      return Number.isFinite(t) ? t : now;
    }
    const t = new Date(item.published || "").getTime();
    return Number.isFinite(t) ? t : now;
  }

  function relevanceMs(item) {
    // Unified ranking: closest-to-now items float to the top, regardless of being future (events) or past (news).
    return Math.abs(toTimeMs(item) - Date.now());
  }

  function sortUnified(items) {
    return [...items].sort((a, b) => {
      const ra = relevanceMs(a);
      const rb = relevanceMs(b);
      if (ra !== rb) return ra - rb;
      // tie-breaker: events first, then newest time
      if (a.kind !== b.kind) return a.kind === KIND.EVENTS ? -1 : 1;
      return toTimeMs(b) - toTimeMs(a);
    });
  }

  function renderFromState() {
    const kindFiltered = applyKindFilter(state.items, state.showKind);
    const filtered = applyQueryFilter(kindFiltered, state.query);
    state.visibleItems = filtered;
    renderCards(filtered);
  }

  function setShowKind(kind) {
    const next = String(kind || "all").toLowerCase();
    state.showKind = next === "events" || next === "news" ? next : "all";

    const isAll = state.showKind === "all";
    const isEvents = state.showKind === "events";
    const isNews = state.showKind === "news";

    els.showAll?.classList.toggle("is-active", isAll);
    els.showEvents?.classList.toggle("is-active", isEvents);
    els.showNews?.classList.toggle("is-active", isNews);

    els.showAll?.setAttribute("aria-pressed", String(isAll));
    els.showEvents?.setAttribute("aria-pressed", String(isEvents));
    els.showNews?.setAttribute("aria-pressed", String(isNews));

    renderFromState();
  }

  let refreshSeq = 0;
  let refreshTimer = null;

  async function refresh({ force = false } = {}) {
    // debounce rapid toggles/changes (helps avoid 429s)
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => void refreshNow({ force }), 150);
  }

  async function refreshNow({ force = false } = {}) {
    refreshSeq += 1;
    const mySeq = refreshSeq;

    setStatus({ kind: "loading", message: "Loading content…" });
    els.grid.innerHTML = "";

    try {
      const cacheKey = `${state.categoryId}|e${state.eventsDays}|n${state.newsDays}`;
      const lsKey = `${LS_PREFIX}${cacheKey}`;

      const lsCached = readLsJson(lsKey);
      if (lsCached?.items?.length && Date.now() - (lsCached.ts || 0) < 24 * 60 * 60 * 1000) {
        // Show cached results immediately (even if stale), then try to refresh.
        const filtered = applyItemFilters(lsCached.items);
        state.items = filtered;
        setStatus({ kind: "ok", message: "" });
        setLastUpdated(new Date(lsCached.ts || Date.now()));
        renderFromState();
      }

      const cached = responseCache.get(cacheKey);
      if (!force && cached && Date.now() - cached.ts < CACHE_TTL_MS) {
        const filtered = applyItemFilters(cached.items);
        state.items = filtered;
        setStatus({ kind: "ok", message: "" });
        setLastUpdated(new Date(cached.ts));
        renderFromState();
        return;
      }

      const [eventsRes, newsRes] = await Promise.allSettled([
        getEvents({ categoryId: state.categoryId, days: state.eventsDays }),
        getNews({ categoryId: state.categoryId, days: state.newsDays }),
      ]);

      // ignore stale responses
      if (mySeq !== refreshSeq) return;

      const errors = [];
      const combined = [];

      if (eventsRes.status === "fulfilled") combined.push(...eventsRes.value);
      else errors.push(`Events: ${eventsRes.reason instanceof Error ? eventsRes.reason.message : String(eventsRes.reason)}`);

      if (newsRes.status === "fulfilled") combined.push(...newsRes.value);
      else errors.push(`News: ${newsRes.reason instanceof Error ? newsRes.reason.message : String(newsRes.reason)}`);

      const unified = sortUnified(applyItemFilters(combined));
      state.items = unified;

      const ts = Date.now();
      responseCache.set(cacheKey, { ts, items: unified });
      writeLsJson(lsKey, { ts, items: unified });
      setLastUpdated(new Date(ts));

      if (errors.length && unified.length) {
        setStatus({ kind: "error", message: `Some sources failed to load. Showing what we could.` });
      } else if (errors.length && !unified.length) {
        setStatus({ kind: "error", message: "Unable to load content. Please try again." });
      } else {
        setStatus({ kind: "ok", message: "" });
      }

      renderFromState();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      state.lastError = msg;
      const friendly = "Unable to load content. Please try again.";
      setStatus({ kind: "error", message: friendly });
      els.grid.innerHTML = `<div class="status">${escapeHtml(friendly)}</div>`;

      const isFile = window.location.protocol === "file:";
      if (isFile) {
        const hint =
          "Tip: This app won't load data when opened via file://. Run a local server (or `vercel dev`) so `/api/*` endpoints work.";
        els.grid.innerHTML += `<div class="status" style="margin-top:12px;">${escapeHtml(hint)}</div>`;
      }
      console.warn("[apeel] refresh error:", msg);
    }
  }

  function cryptoRandomId() {
    // Works even in older browsers.
    return `id_${Math.random().toString(16).slice(2)}_${Date.now()}`;
  }

  function findItemById(id) {
    // Search across all items, not only the visible subset
    return state.items.find((x) => String(x.id) === String(id));
  }

  function onGridClick(e) {
    const card = e.target?.closest?.(".card");
    if (!card) return;

    // Let links open normally in new tab
    const link = e.target?.closest?.("a");
    if (link) return;

    const id = card.getAttribute("data-id");
    const item = findItemById(id);
    if (!item) return;
    openModalForItem(item);
  }

  function init() {
    renderCategoryOptions();
    renderEventsDateOptions();
    renderNewsDateOptions();
    setLastUpdated(null);
    setShowKind("all");

    els.categorySelect.addEventListener("change", () => {
      state.categoryId = els.categorySelect.value;
      // If user picks Trackers while in events mode, force days=7 and disable date dropdown
      renderEventsDateOptions();
      void refresh();
    });

    els.eventsDateSelect.addEventListener("change", () => {
      state.eventsDays = Number(els.eventsDateSelect.value) || 30;
      void refresh();
    });

    els.newsDateSelect.addEventListener("change", () => {
      state.newsDays = Number(els.newsDateSelect.value) || 30;
      void refresh();
    });

    els.searchInput?.addEventListener("input", () => {
      state.query = els.searchInput.value || "";
      renderFromState();
    });

    els.showAll?.addEventListener("click", () => setShowKind("all"));
    els.showEvents?.addEventListener("click", () => setShowKind("events"));
    els.showNews?.addEventListener("click", () => setShowKind("news"));

    els.refreshBtn?.addEventListener("click", () => {
      void refresh({ force: true });
    });

    els.grid.addEventListener("click", onGridClick);

    els.modalClose.addEventListener("click", closeModal);
    els.modalOverlay.addEventListener("click", (e) => {
      if (e.target === els.modalOverlay) closeModal();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !els.modalOverlay.hidden) closeModal();
    });

    // Initial load
    void refresh();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();

