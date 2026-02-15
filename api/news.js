const CATEGORIES = [
  { id: "all", label: "All Categories" },
  { id: "arts", label: "Arts" },
  { id: "beyond", label: "Beyond the Hill" },
  { id: "campus", label: "Campus Life" },
  { id: "food", label: "Food and Drink" },
  { id: "music", label: "Music Column" },
  { id: "screen", label: "Screentime Column" },
  { id: "trackers", label: "Trackers" },
];

function getCategoryById(id) {
  return CATEGORIES.find((c) => c.id === id) || CATEGORIES[0];
}

function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function ymd(d) {
  const x = new Date(d);
  if (Number.isNaN(x.getTime())) return "";
  const yyyy = x.getFullYear();
  const mm = String(x.getMonth() + 1).padStart(2, "0");
  const dd = String(x.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function stripHtml(html) {
  return String(html ?? "").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
}

function guardianQueryForCategory(categoryId) {
  switch (categoryId) {
    case "arts":
      return { q: "theatre theater dance museum gallery exhibition ballet fine arts stage", section: "culture" };
    case "beyond":
      return { q: "Syracuse community local business city festival local artist neighborhood", section: "culture" };
    case "campus":
      return { q: "Syracuse University students campus college student life", section: "education" };
    case "food":
      return { q: "restaurant dining food festival cafe bar culinary review", section: "food" };
    case "music":
      return { q: "music concert album review artist live performance", section: "music" };
    case "screen":
      return { q: "film movie television streaming review Netflix cinema", section: "film" };
    case "trackers":
      return { q: "things to do events festival weekend guide", section: "culture" };
    case "all":
    default:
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

function imagesCategoryIdFromSection(sectionId) {
  const s = String(sectionId || "").toLowerCase();
  if (s.includes("music")) return "music";
  if (s.includes("film") || s.includes("tv")) return "screen";
  if (s.includes("food")) return "food";
  if (s.includes("culture") || s.includes("stage") || s.includes("art")) return "arts";
  return "all";
}

module.exports = async (req, res) => {
  try {
    if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });

    const GUARDIAN_KEY = process.env.GUARDIAN_API_KEY;
    if (!GUARDIAN_KEY) return res.status(500).json({ error: "Missing server env: GUARDIAN_API_KEY" });

    const categoryId = String(req.query.categoryId || "all");
    const daysRaw = parseInt(String(req.query.days || "30"), 10);
    const days = [7, 30, 90].includes(daysRaw) ? daysRaw : 30;

    const cat = getCategoryById(categoryId);
    const today = startOfDay(new Date());
    const start = new Date(today);
    start.setDate(start.getDate() - days);

    const { q, section } = guardianQueryForCategory(categoryId);

    const url = new URL("https://content.guardianapis.com/search");
    url.search = new URLSearchParams({
      "api-key": GUARDIAN_KEY,
      q,
      section,
      "from-date": ymd(start),
      "to-date": ymd(today),
      "page-size": "30",
      "order-by": "newest",
      "show-fields": "trailText,byline",
    }).toString();

    const r = await fetch(url.toString());
    const json = await r.json().catch(() => ({}));
    if (!r.ok) return res.status(r.status).json({ error: "Guardian error", detail: json });

    const results = json?.response?.results || [];
    const items = results.map((r) => ({
      kind: "news",
      id: r?.id || r?.webUrl || `${r?.webTitle || "story"}-${r?.webPublicationDate || ""}`,
      title: r?.webTitle || "Untitled story",
      source: "The Guardian",
      published: r?.webPublicationDate || "",
      description: r?.fields?.trailText ? stripHtml(r.fields.trailText) : "",
      url: r?.webUrl || "",
      categoryBadge: cat.label,
      imagesCategoryId: categoryId === "all" ? imagesCategoryIdFromSection(r?.sectionId) : categoryId,
    }));

    res.setHeader("Cache-Control", "s-maxage=300, stale-while-revalidate=600");
    return res.status(200).json(items);
  } catch (e) {
    return res.status(500).json({ error: "Server error", detail: String(e?.message || e) });
  }
};

