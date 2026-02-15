const CATEGORIES = [
  { id: "all", label: "All Categories", ticketmaster: {} },
  { id: "arts", label: "Arts", ticketmaster: { classificationName: "Arts,Theatre,Dance" } },
  { id: "beyond", label: "Beyond the Hill", ticketmaster: {} },
  { id: "campus", label: "Campus Life", ticketmaster: { keyword: "Syracuse University" } },
  { id: "food", label: "Food and Drink", ticketmaster: { classificationName: "Food & Drink" } },
  { id: "music", label: "Music Column", ticketmaster: { classificationName: "Music" } },
  { id: "screen", label: "Screentime Column", ticketmaster: { classificationName: "Film" } },
  { id: "trackers", label: "Trackers", ticketmaster: {}, forceEventsDays: 7 },
];

function getCategoryById(id) {
  return CATEGORIES.find((c) => c.id === id) || CATEGORIES[0];
}

function tmIsoNoMs(d) {
  return new Date(d).toISOString().replace(/\.\d{3}Z$/, "Z");
}

function isSportsTicketmasterEvent(rawEvent) {
  const classifications = rawEvent?.classifications || [];
  const parts = [];
  for (const c of classifications) {
    for (const v of [c?.segment?.name, c?.genre?.name, c?.subGenre?.name, c?.type?.name, c?.subType?.name]) {
      const s = String(v ?? "").trim();
      if (s) parts.push(s);
    }
  }
  return /\bsports?\b/i.test(parts.join(" "));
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

module.exports = async (req, res) => {
  try {
    if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });

    const TM_KEY = process.env.TICKETMASTER_API_KEY;
    if (!TM_KEY) return res.status(500).json({ error: "Missing server env: TICKETMASTER_API_KEY" });

    const categoryId = String(req.query.categoryId || "all");
    const daysRaw = parseInt(String(req.query.days || "30"), 10);
    const days = [7, 30, 90].includes(daysRaw) ? daysRaw : 30;

    const cat = getCategoryById(categoryId);
    const effectiveDays = cat.forceEventsDays || days;

    const now = new Date();
    const end = new Date(now);
    end.setDate(end.getDate() + effectiveDays);

    // Build URL manually (Ticketmaster can be picky about encoded colons)
    const qs = [];
    const add = (k, v, { encode = true } = {}) => {
      if (v === undefined || v === null) return;
      const s = String(v).trim();
      if (!s) return;
      qs.push(`${encodeURIComponent(k)}=${encode ? encodeURIComponent(s) : s}`);
    };

    add("apikey", TM_KEY);
    add("city", "Syracuse");
    add("stateCode", "NY");
    add("startDateTime", tmIsoNoMs(now), { encode: false });
    add("endDateTime", tmIsoNoMs(end), { encode: false });
    add("size", 30);
    add("sort", "date,asc", { encode: false });
    for (const [k, v] of Object.entries(cat.ticketmaster || {})) add(k, v);

    const url = `https://app.ticketmaster.com/discovery/v2/events.json?${qs.join("&")}`;

    const r = await fetch(url);
    const json = await r.json().catch(() => ({}));
    if (!r.ok) return res.status(r.status).json({ error: "Ticketmaster error", detail: json });

    if (json?.errors?.length) {
      const detail = json.errors?.[0]?.detail || "Ticketmaster request failed.";
      return res.status(502).json({ error: detail });
    }

    const events = json?._embedded?.events || [];
    const nonSports = events.filter((ev) => !isSportsTicketmasterEvent(ev));

    const items = nonSports.map((ev) => {
      const venue = ev?._embedded?.venues?.[0];
      const addressParts = [venue?.address?.line1, venue?.city?.name, venue?.state?.stateCode, venue?.postalCode].filter(Boolean);

      const dateTime =
        ev?.dates?.start?.dateTime ||
        (ev?.dates?.start?.localDate ? `${ev.dates.start.localDate}T${ev.dates.start.localTime || "19:00:00"}` : "");

      const classificationName =
        ev?.classifications?.[0]?.segment?.name ||
        ev?.classifications?.[0]?.genre?.name ||
        ev?.classifications?.[0]?.type?.name ||
        "Event";

      return {
        kind: "events",
        id: ev?.id || ev?.url || `${ev?.name || "event"}-${dateTime}`,
        title: ev?.name || "Untitled event",
        dateTime,
        venue: venue?.name || "Venue TBD",
        venueAddress: addressParts.join(", "),
        info: ev?.info || ev?.pleaseNote || "",
        categoryBadge: cat.label === "All Categories" ? classificationName : cat.label,
        url: ev?.url || "",
        imagesCategoryId: categoryId === "all" ? deriveCategoryIdFromEvent(ev) : categoryId,
      };
    });

    res.setHeader("Cache-Control", "s-maxage=300, stale-while-revalidate=600");
    return res.status(200).json(items);
  } catch (e) {
    return res.status(500).json({ error: "Server error", detail: String(e?.message || e) });
  }
};

