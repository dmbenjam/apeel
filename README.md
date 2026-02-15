# apeel — Syracuse Culture Dashboard

## Product Brief

apeel is a multi-source content dashboard designed for The Daily Orange (DO) culture writers who need to pitch and report timely Syracuse-area stories under tight deadlines. In a typical workflow, writers bounce between event listings, venue pages, and news sites to find what’s happening, confirm details, and spot emerging conversations worth covering. That scavenger hunt costs time and makes it harder to connect local happenings to bigger cultural themes.

apeel streamlines that workflow by aggregating three content sources into one scannable feed: upcoming Syracuse events, pop culture news headlines for context and angles, and category-based image inspiration. Writers can search across events and headlines, filter by beat category (music, arts, food/drink, screen, campus life, etc.), and adjust date windows for both upcoming events and recent headlines. A simple refresh control pulls updated results, and each item is clearly labeled with source attribution. Selecting a card opens a detail view with key metadata and an “image inspiration” panel that helps writers quickly imagine framing, visuals, and story packaging.

Unlike generic “what’s on” calendars or broad news aggregators, apeel is tuned for the specific needs of a culture desk: fast discovery, beat-aware filtering, and an intentional mix of local event leads plus adjacent headlines that can inform smarter pitches.

## User Stories

- As a D.O. culture writer, I want to see upcoming Syracuse-area events in one place so that I can quickly identify potential stories without checking multiple websites.
- As a D.O. culture writer, I want to see pop culture news headlines alongside events so that I can understand what topics are generating buzz and tie my coverage to timely conversations.
- As a D.O. culture writer, I want to filter content by category (music, art, food, theater, etc.) so that I can focus on my specific beat or assignment.
- As a D.O. culture writer, I want to see relevant images related to event categories so that I can get visual inspiration for how to frame or pitch my story
- As a D.O. culture writer, I want to search for a keyword across all content (events and news) so that I can quickly find everything related to a specific topic, venue, or artist.

## APIs Used

### Ticketmaster Discovery API (Events)

- API name + docs: [Ticketmaster Developer Portal](https://developer.ticketmaster.com/) (Events search tutorial: [Events Search Tutorials](https://developer.ticketmaster.com/products-and-docs/tutorials/events-search))
- Data pulled: Syracuse-area event listings (event name, date/time, venue, ticket link).
- Why I chose it: It pulls Ticketmaster events and also includes events from Ticketmaster “partner” sites (like Ticketweb), which increases coverage without scraping multiple calendars.
- Limitations encountered: Requires an API key; some event metadata can be inconsistent (categories/classifications vary), and browser requests may run into CORS issues depending on hosting.

### Unsplash API (Images)

- API name + docs: [Unsplash API Documentation](https://unsplash.com/documentation)
- Data pulled: Category-based image results to give visual inspiration that matches event/story themes.
- Why I chose it: Few limitations compared to other image sources, straightforward integration, and reliable results for broad creative categories.
- Limitations encountered: Requires an access key and adherence to Unsplash guidelines/attribution expectations; results are keyword-based and may not be Syracuse-specific.

### The Guardian Open Platform (News)

- API name + docs: [The Guardian Open Platform Documentation](https://open-platform.theguardian.com/documentation/)
- Data pulled: Pop culture/news headlines and article metadata to provide context and angle ideas alongside local events.
- Why I chose it: After testing Currents as a news API, I switched to The Guardian as an alternative that better fit my needs for consistent access.
- Limitations encountered: Not Syracuse-local by default; relevance depends on query keywords and filtering choices; requires an API key.

### Considered but not used: Currents API

- Reason: Rate limits made it hard to rely on for repeated refreshing/testing during development, so I pivoted to The Guardian as a news alternative.

## Tech Stack

- Development environment: Cursor (model: GPT-5.2)
- Front end: HTML, CSS, and vanilla JavaScript (single-page dashboard)
- Data fetching: Browser `fetch()` to call same-origin `/api/*` endpoints (Vercel Serverless Functions)
- Deployment: Vercel (static site + serverless API routes)

## Deployment (Vercel)

This project uses server-side API routes so API keys are **not shipped to the browser**.

### Environment variables

Set these in Vercel: Project → Settings → Environment Variables:

- `TICKETMASTER_API_KEY`
- `GUARDIAN_API_KEY`
- `UNSPLASH_ACCESS_KEY`

For local development, copy `env.example` to `.env.local` and fill in values (do not commit `.env.local`).

### Notes

- Opening `index.html` via `file://` will not load data because it relies on `/api/*`. Use a local server (or `vercel dev`) instead.

## Success Metrics

- Time-to-first-story-lead: Average time (minutes) from opening apeel to clicking an event/news item you’d consider pitching.
- Useful-click rate: Percent of sessions where a writer clicks through to at least one event ticket page or one article link.
- Search + filter engagement: Percent of sessions that use search and/or category/date filters to narrow the feed.

## Reflection

The most challenging part of this project was evaluating each API’s real limitations early enough. With Currents, I thought I had done sufficient research, but I only discovered it wouldn’t suit my needs once I actually tried to incorporate it into the dashboard and ran into rate limits. Ticketmaster was the opposite experience. At first I was skeptical and assumed it would mostly surface major JMA Dome listings, but after integration I learned it also aggregates events from partner ticketing sites like Ticketweb, which fit my goals even better than expected.

Overall, I learned how important it is to validate APIs first before moving on to the “fun” work like features and UI because the data source ultimately determines what the product can be. For version 2.0, I would replace the current news source with an API that better matches DO culture writers’ needs (more local and Syracuse-relevant). I’d also add a social component, ideally a feed of Threads posts, since it skews toward 18–24 year olds and is text-forward and pop-culture oriented. Finally, a Spotify integration could highlight popular songs in the area to support music-related coverage and pitches.
