// Vercel Node.js function: POST /api/generate-trip-plan
// Since 2026-12-01 Google reportedly routes gemini-2.5-flash to gemini-3.5-flash-lite.
const MODEL = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";
const BANNED = "Goa, Manali, Shimla, Jaipur, Rishikesh";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const json = (data: unknown, status = 200) => Response.json(data, { status });
const fail = (message: string, status: number) => {
  console.error(message);
  return json({ mode: "error", message }, status);
};

const OPTION_TEXT = ["tier", "city", "dates", "transit", "attendance", "budgetNote", "pacing"];
const OPTION_NUMBERS = ["budget", "days", "distance"];
const STOP_TEXT = ["time", "title", "description", "cost", "vibe"];

function buildPrompt(mode: "options" | "itinerary", context: string): string {
  const intro = [
    "You are a thoughtful group-trip planner for India.",
    "Return JSON only, no markdown, with this exact shape:",
  ];
  const rules = mode === "options"
    ? [
        '{"options":[{"tier":"Compromise|Majority sweet spot|Wildcard offbeat","city":string,"budget":number,"days":number,"dates":string,"distance":number,"transit":string,"attendance":string,"budgetNote":string,"vibeHighlights":[string],"pacing":string}]}',
        "Exactly 3 options. budget is per person in INR for the whole trip. distance is km from the starting city.",
        `Never suggest these cities: ${BANNED}.`,
      ]
    : [
        '{"itinerary":[[{"time":"10:00 AM","title":string,"description":string,"cost":"~₹300 entry","vibe":"Adventure|Culture|Relax|Nightlife|Foodie","attribution":"For <member name> | For the group","transit":"↓ ~2 km • Walking (~15 mins)"}]]}',
        "Outer array = days, matching option.days. Each day has 3-4 stops. transit leads to the next stop (omit on the last stop of a day).",
        "attribution is 'For <exact member name from trip.members>' or 'For the group'. Never invent names, including in descriptions.",
        "Keep every cost budget-friendly and realistic for India.",
      ];
  return [...intro, ...rules, `Trip context: ${context}`].join("\n");
}

function cleanOptions(value: unknown): Obj[] | null {
  if (!Array.isArray(value) || value.length < 3) return null;
  const options = value.slice(0, 3);
  const valid = options.every((o) =>
    isObj(o) &&
    OPTION_TEXT.every((k) => typeof o[k] === "string") &&
    OPTION_NUMBERS.every((k) => Number.isFinite(o[k])) &&
    Array.isArray(o.vibeHighlights) &&
    o.vibeHighlights.every((v) => typeof v === "string"));
  return valid ? (options as Obj[]) : null;
}

function cleanItinerary(value: unknown, names: string[]): Obj[][] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const allowed = new Map(names.map((n) => [`for ${n.toLowerCase()}`, `For ${n}`]));
  const days: Obj[][] = [];
  for (const day of value) {
    if (!Array.isArray(day) || day.length === 0) return null;
    const stops: Obj[] = [];
    for (const s of day) {
      if (!isObj(s) || !STOP_TEXT.every((k) => typeof s[k] === "string")) return null;
      const who = typeof s.attribution === "string" ? s.attribution.trim().toLowerCase() : "";
      stops.push({
        time: s.time, title: s.title, description: s.description, cost: s.cost, vibe: s.vibe,
        // Anything that isn't a real member becomes a group stop.
        attribution: allowed.get(who) ?? "For the group",
        ...(typeof s.transit === "string" ? { transit: s.transit } : {}),
      });
    }
    days.push(stops);
  }
  return days;
}

export async function POST(request: Request): Promise<Response> {
  const body: unknown = await request.json().catch(() => null);
  if (!isObj(body) || (body.mode !== "options" && body.mode !== "itinerary")) {
    return fail('Body must be JSON with mode "options" or "itinerary"', 400);
  }
  const mode = body.mode;
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return fail("GEMINI_API_KEY is not configured", 500);

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          contents: [{ parts: [{ text: buildPrompt(mode, JSON.stringify(body).slice(0, 6000)) }] }],
          generationConfig: { responseMimeType: "application/json" },
        }),
      },
    );
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 300);
      return fail(`Gemini API error ${response.status}: ${detail}`, 502);
    }
    const result = (await response.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const text = result.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    const parsed: unknown = JSON.parse(text.replace(/^\s*```(?:json)?|```\s*$/g, ""));
    const data = isObj(parsed) ? parsed : {};

    if (mode === "options") {
      const options = cleanOptions(data.options);
      return options ? json({ mode: "gemini", options }) : fail("Gemini returned invalid options", 502);
    }
    const members = isObj(body.trip) && Array.isArray(body.trip.members) ? body.trip.members : [];
    const names = members.flatMap((m) => (isObj(m) && typeof m.name === "string" && m.name.trim() ? [m.name.trim()] : []));
    const itinerary = cleanItinerary(data.itinerary, names);
    return itinerary ? json({ mode: "gemini", itinerary }) : fail("Gemini returned an invalid itinerary", 502);
  } catch (error) {
    return fail(error instanceof Error ? error.message : "Trip plan generation failed", 502);
  }
}
