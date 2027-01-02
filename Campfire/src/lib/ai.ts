export type AiOption = {
tier: string;
city: string;
budget: number;
days: number;
dates: string;
distance: number;
transit: string;
attendance: string;
budgetNote: string;
vibeHighlights: string[];
pacing: string;
};
export type AiStop = {
time: string;
title: string;
description: string;
cost: string;
vibe: string;
attribution: string;
transit?: string;
};
export type AiPlanResponse = {
mode?: string;
destinations?: string[];
options?: AiOption[];
itinerary?: AiStop[][];
};
function isAiOption(value: unknown): value is AiOption {
if (!value || typeof value !== 'object') return false;
const item = value as Partial<AiOption>;
return typeof item.tier === 'string'
&& typeof item.city === 'string'
&& typeof item.budget === 'number'
&& typeof item.days === 'number'
&& typeof item.dates === 'string'
&& typeof item.distance === 'number'
&& typeof item.transit === 'string'
&& typeof item.attendance === 'string'
&& typeof item.budgetNote === 'string'
&& Array.isArray(item.vibeHighlights)
&& item.vibeHighlights.every((vibe) => typeof vibe === 'string')
&& typeof item.pacing === 'string';
}
function isAiStop(value: unknown): value is AiStop {
if (!value || typeof value !== 'object') return false;
const item = value as Partial<AiStop>;
return typeof item.time === 'string'
&& typeof item.title === 'string'
&& typeof item.description === 'string'
&& typeof item.cost === 'string'
&& typeof item.vibe === 'string'
&& typeof item.attribution === 'string'
&& (item.transit === undefined || typeof item.transit === 'string');
}
export async function requestAiPlan(input: unknown): Promise<AiPlanResponse | null> {
try {
const response = await fetch('/api/generate-trip-plan', {
method: 'POST',
headers: {
'Content-Type': 'application/json',
},
body: JSON.stringify(input),
});
if (!response.ok) return null;
const data: unknown = await response.json();
if (!data || typeof data !== 'object') return null;
const candidate = data as {
mode?: unknown;
destinations?: unknown;
options?: unknown;
itinerary?: unknown;
};
const destinations = Array.isArray(candidate.destinations)
? candidate.destinations.filter((item): item is string => typeof item === 'string')
: [];
const options = Array.isArray(candidate.options) && candidate.options.every(isAiOption)
? candidate.options
: undefined;
const itinerary = Array.isArray(candidate.itinerary) &&
candidate.itinerary.every((day) => Array.isArray(day) && day.every(isAiStop))
? candidate.itinerary
: undefined;
return {
mode: typeof candidate.mode === 'string' ? candidate.mode : undefined,
destinations,
options,
itinerary,
};
} catch {
return null;
}
}
