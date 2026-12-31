const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function extractJson(text: string): Record<string, unknown> | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    const parsed: unknown = JSON.parse(text.slice(start, end + 1));
    return parsed && typeof parsed === "object" ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

interface GeminiPart {
  text?: string;
}
interface GeminiContent {
  parts?: GeminiPart[];
}
interface GeminiCandidate {
  content?: GeminiContent;
}
interface GeminiResponse {
  candidates?: GeminiCandidate[];
}

const banList = "Goa, Manali, Shimla, Jaipur, Rishikesh";

const optionsPrompt = (context: string) => [
  "You are a thoughtful group-trip planner for India.",
  "Return JSON only, no markdown, with this exact shape:",
  '{"options":[{"tier":"Compromise|Majority sweet spot|Wildcard offbeat","city":string,"budget":number,"days":number,"dates":string,"distance":number,"transit":string,"attendance":string,"budgetNote":string,"vibeHighlights":[string],"pacing":string}]}',
  "Exactly 3 options. budget is per person in INR for the whole trip. distance is km from the starting city.",
  `Never suggest these cities: ${banList}.`,
  `Group context: ${context}`,
].join("\n");

const itineraryPrompt = (context: string) => [
  "You are a thoughtful group-trip planner for India.",
  "Return JSON only, no markdown, with this exact shape:",
  '{"itinerary":[[{"time":"10:00 AM","title":string,"description":string,"cost":"~₹300 entry","vibe":"Adventure|Culture|Relax|Nightlife|Foodie","attribution":"For <member name> | For the group","transit":"↓ ~2 km • Walking (~15 mins)"}]]}',
  "Outer array = days. Each day has 3-4 stops. transit connects a stop to the NEXT one (omit on the last stop of the day).",
  "attribution must reference ONLY the real member names provided in the trip context (use their exact names, e.g. 'For Priya'), or 'For the group' when a stop suits everyone. Never invent names.",
  "Keep every cost budget-friendly and realistic for India.",
  `Trip context: ${context}`,
].join("\n");

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });
  try {
    if (request.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);
    const body: unknown = await request.json();
    const mode = (body as { mode?: unknown }).mode === "itinerary" ? "itinerary" : "options";
    const apiKey = Deno.env.get("GEMINI_API_KEY")?.trim();
    if (!apiKey) return jsonResponse({ mode: "error", message: "GEMINI_API_KEY is not configured" }, 500);

    const prompt = mode === "itinerary" ? itineraryPrompt(JSON.stringify(body).slice(0, 6000)) : optionsPrompt(JSON.stringify(body).slice(0, 6000));
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: mode === "itinerary" ? 0.7 : 0.5, responseMimeType: "application/json" },
      }),
    });
    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      return jsonResponse({ mode: "error", message: `Gemini API error ${response.status}: ${errorText.slice(0, 300)}` }, 502);
    }
    const result = await response.json() as GeminiResponse;
    const text = result.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    const parsed = extractJson(text);
    if (!parsed) return jsonResponse({ mode: "error", message: "Gemini returned an unparseable response" }, 502);

    if (mode === "itinerary") {
      const itinerary = Array.isArray(parsed.itinerary) ? parsed.itinerary : null;
      if (!itinerary) return jsonResponse({ mode: "error", message: "Gemini response was missing the itinerary array" }, 502);
      return jsonResponse({ mode: "gemini", itinerary });
    }
    const options = Array.isArray(parsed.options) ? parsed.options : null;
    if (!options) return jsonResponse({ mode: "error", message: "Gemini response was missing the options array" }, 502);
    return jsonResponse({ mode: "gemini", options });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Trip plan generation failed";
    return jsonResponse({ mode: "error", message }, 500);
  }
});
