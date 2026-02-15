const CATEGORIES = [
  { id: "all", unsplashQuery: "syracuse new york culture" },
  { id: "arts", unsplashQuery: "theater stage art gallery museum" },
  { id: "beyond", unsplashQuery: "syracuse city local community" },
  { id: "campus", unsplashQuery: "college campus university students" },
  { id: "food", unsplashQuery: "restaurant food cafe dining" },
  { id: "music", unsplashQuery: "live concert music performance" },
  { id: "screen", unsplashQuery: "movie theater cinema film" },
  { id: "trackers", unsplashQuery: "event festival weekend activities" },
];

function getCategoryById(id) {
  return CATEGORIES.find((c) => c.id === id) || CATEGORIES[0];
}

module.exports = async (req, res) => {
  try {
    if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });

    const UNSPLASH_KEY = process.env.UNSPLASH_ACCESS_KEY;
    if (!UNSPLASH_KEY) return res.status(500).json({ error: "Missing server env: UNSPLASH_ACCESS_KEY" });

    const categoryId = String(req.query.categoryId || "all");
    const cat = getCategoryById(categoryId);

    const url = new URL("https://api.unsplash.com/search/photos");
    url.search = new URLSearchParams({ query: cat.unsplashQuery, per_page: "4" }).toString();

    const r = await fetch(url.toString(), {
      headers: { Authorization: `Client-ID ${UNSPLASH_KEY}` },
    });
    const json = await r.json().catch(() => ({}));
    if (!r.ok) return res.status(r.status).json({ error: "Unsplash error", detail: json });

    const photos = (json?.results || []).map((p) => ({
      id: p?.id,
      alt_description: p?.alt_description,
      urls: { small: p?.urls?.small, regular: p?.urls?.regular },
      links: { html: p?.links?.html },
      user: { name: p?.user?.name, links: { html: p?.user?.links?.html } },
    }));

    res.setHeader("Cache-Control", "s-maxage=3600, stale-while-revalidate=86400");
    return res.status(200).json(photos);
  } catch (e) {
    return res.status(500).json({ error: "Server error", detail: String(e?.message || e) });
  }
};

