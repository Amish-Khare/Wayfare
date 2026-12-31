import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import {
  ArrowDown,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock3,
  Compass,
  LockKeyhole,
  MapPin,
  Navigation,
  Plus,
  RefreshCw,
  Share2,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { loadTripRoom, saveTripRoom, subscribeToTripRoom } from '@/lib/persistence';
import { requestAiPlan, type AiOption, type AiStop } from '@/lib/ai';

const STORAGE_KEY = 'campfire-trip-state-v1';
const MEMBER_ID_KEY = 'campfire-member-id-v1';
const IDENTITIES_KEY = 'campfire-identities-v1';

type MemberIdentity = { memberId: string; role: 'organizer' | 'member' };

function loadIdentities(): Record<string, MemberIdentity> {
  try {
    const raw = localStorage.getItem(IDENTITIES_KEY);
    return raw ? (JSON.parse(raw) as Record<string, MemberIdentity>) : {};
  } catch {
    return {};
  }
}

function saveIdentity(roomId: string, identity: MemberIdentity): void {
  try {
    const identities = loadIdentities();
    identities[roomId] = identity;
    localStorage.setItem(IDENTITIES_KEY, JSON.stringify(identities));
  } catch {
    return;
  }
}

function clearIdentity(roomId: string): void {
  try {
    const identities = loadIdentities();
    delete identities[roomId];
    localStorage.setItem(IDENTITIES_KEY, JSON.stringify(identities));
  } catch {
    return;
  }
}

const destinationImages = [
  'https://images.pexels.com/photos/33658452/pexels-photo-33658452.jpeg?auto=compress&cs=tinysrgb&h=650&w=940',
  'https://images.pexels.com/photos/34548994/pexels-photo-34548994.jpeg?auto=compress&cs=tinysrgb&h=650&w=940',
  'https://images.pexels.com/photos/32261804/pexels-photo-32261804.jpeg?auto=compress&cs=tinysrgb&h=650&w=940',
  'https://images.pexels.com/photos/6306895/pexels-photo-6306895.jpeg?auto=compress&cs=tinysrgb&h=650&w=940',
];

const palette = [
  { city: 'Udaipur', distance: 585 },
  { city: 'Maheshwar', distance: 368 },
  { city: 'Bundi', distance: 488 },
  { city: 'Orchha', distance: 310 },
];

const vibeOptions = ['Adventure', 'Culture', 'Relax', 'Nightlife', 'Foodie'];
type Screen = 'welcome' | 'setup' | 'member' | 'waiting' | 'voting' | 'vote-waiting' | 'roadmap';
type TripPhase = 'COLLECTING_VOICES' | 'VOTING_OPEN' | 'LOCKED';
type Availability = 'works' | 'maybe' | 'nada';
type Vibe = (typeof vibeOptions)[number];

type DateWindow = {
  id: string;
  start: string;
  end: string;
};

type MemberDraft = {
  name: string;
  flexible: boolean;
  budget: number;
  vibes: Vibe[];
  availability: Record<string, Availability>;
};

type MemberCard = MemberDraft & {
  id: string;
};

type TripState = {
  roomId: string;
  organizerId: string;
  phase: TripPhase;
  screen: Screen;
  expectedGroupSize: number;
  tripName: string;
  startingCity: string;
  fixedDestination: boolean;
  destination: string;
  dateWindows: DateWindow[];
  memberDraft: MemberDraft;
  memberCards: MemberCard[];
  votes: Record<string, string[]>;
  voteSubmissions: string[];
  winnerId: string;
  generation: number;
};

type TripOption = {
  id: string;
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
  image: string;
  pacing: string;
};

type Stop = {
  time: string;
  title: string;
  description: string;
  cost: string;
  vibe: Vibe;
  attribution: string;
  transit?: string;
};

const fallbackWindows: DateWindow[] = [
  { id: 'window-1', start: '2026-02-14', end: '2026-02-17' },
  { id: 'window-2', start: '2026-02-21', end: '2026-02-24' },
];

const demoMember: MemberCard = {
  id: 'demo-member',
  name: 'Demo friend',
  flexible: false,
  budget: 18000,
  vibes: ['Culture', 'Foodie'],
  availability: {
    'window-1': 'works',
    'window-2': 'maybe',
  },
};

const emptyDraft: MemberDraft = {
  name: '',
  flexible: false,
  budget: 18000,
  vibes: ['Culture', 'Foodie'],
  availability: {},
};

const defaultTrip: TripState = {
  roomId: '',
  organizerId: '',
  phase: 'COLLECTING_VOICES',
  screen: 'setup',
  expectedGroupSize: 5,
  tripName: 'Udaipur Winter Trip',
  startingCity: 'Bhopal',
  fixedDestination: false,
  destination: '',
  dateWindows: fallbackWindows,
  memberDraft: emptyDraft,
  memberCards: [],
  votes: {},
  voteSubmissions: [],
  winnerId: '',
  generation: 0,
};

function createId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function getInviteId(): string {
  const params = new URLSearchParams(window.location.search);
  return params.get('tripId') ?? params.get('room') ?? '';
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function isoDate(year: number, month: number, day: number): string {
  return `${year}-${pad(month + 1)}-${pad(day)}`;
}

function dateObject(value: string): Date {
  return new Date(`${value}T12:00:00`);
}

function formatDate(value: string, includeYear = false): string {
  return dateObject(value).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    ...(includeYear ? { year: 'numeric' } : {}),
  });
}

function formatWindow(window: DateWindow): string {
  const start = dateObject(window.start);
  const end = dateObject(window.end);
  const sameMonth = start.getMonth() === end.getMonth();
  return sameMonth
    ? `${start.getDate()}–${end.getDate()} ${end.toLocaleDateString('en-IN', { month: 'short' })}`
    : `${formatDate(window.start)} – ${formatDate(window.end)}`;
}

function duration(window: DateWindow): number {
  return Math.round((dateObject(window.end).getTime() - dateObject(window.start).getTime()) / 86400000) + 1;
}

function median(values: number[]): number {
  const ordered = [...values].sort((a, b) => a - b);
  const middle = Math.floor(ordered.length / 2);
  return ordered.length % 2 ? ordered[middle] : Math.round((ordered[middle - 1] + ordered[middle]) / 2);
}

function getOptionDate(window: DateWindow): string {
  return `${formatDate(window.start)}–${formatDate(window.end)}`;
}

function getDateWindows(trip: TripState): DateWindow[] {
  return trip.dateWindows.length ? trip.dateWindows : fallbackWindows;
}

function getEngineMembers(trip: TripState): MemberCard[] {
  return trip.memberCards.length ? trip.memberCards : [demoMember];
}

function computeOptions(trip: TripState, aiDestinations: string[]): TripOption[] {
  const windows = getDateWindows(trip);
  const members = getEngineMembers(trip);
  const budgets = members.map((member) => member.budget).filter((budget) => budget > 0);
  const minimum = budgets.length ? Math.min(...budgets) : 18000;
  const majority = budgets.length ? median(budgets) : 22000;
  const wildcard = Math.round((minimum + majority) / 2);
  const stats = windows.map((window) => {
    const works = members.filter((member) => member.availability[window.id] === 'works').length;
    const weighted = members.reduce((total, member) => {
      const status = member.availability[window.id];
      return total + (status === 'works' ? 2 : status === 'maybe' ? 1 : 0);
    }, 0);
    return { window, works, weighted };
  });
  const compromiseWindow = [...stats].sort((a, b) => b.works - a.works || duration(b.window) - duration(a.window))[0].window;
  const weightedWindow = [...stats].sort((a, b) => b.weighted - a.weighted || duration(b.window) - duration(a.window))[0].window;
  const rawVibes = new Map<Vibe, number>();
  const normalizedVibes = new Map<Vibe, number>();
  members.filter((member) => !member.flexible).forEach((member) => {
    member.vibes.forEach((vibe) => rawVibes.set(vibe, (rawVibes.get(vibe) ?? 0) + 1));
    const split = member.vibes.length ? 1 / member.vibes.length : 0;
    member.vibes.forEach((vibe) => normalizedVibes.set(vibe, (normalizedVibes.get(vibe) ?? 0) + split));
  });
  const topVibes = [...rawVibes.entries()].sort((a, b) => b[1] - a[1]).map(([vibe]) => vibe);
  const normalized = [...normalizedVibes.entries()].sort((a, b) => b[1] - a[1]).map(([vibe, score]) => `${vibe} ${Math.round((score / Math.max(1, members.filter((member) => !member.flexible).length)) * 100)}%`);
  const destinationChoices = aiDestinations.length ? aiDestinations : palette.map((item) => item.city);
  const fixedCity = trip.destination.trim() || 'Udaipur';
  const days = duration(compromiseWindow);
  const radius = Math.min(days * 2.5, wildcard / 1000);
  const cityFor = (index: number): string => trip.fixedDestination ? fixedCity : destinationChoices[(trip.generation + index) % destinationChoices.length];
  const distanceFor = (index: number): number => trip.fixedDestination ? Math.round(100 + index * 32 + radius * 22) : palette.find((item) => item.city === cityFor(index))?.distance ?? 420;
  const makeOption = (
    index: number,
    tier: string,
    budget: number,
    window: DateWindow,
    attendance: string,
    budgetNote: string,
    pacing: string,
  ): TripOption => ({
    id: `${tier.toLowerCase().replace(/ /g, '-')}-${trip.generation}`,
    tier,
    city: cityFor(index),
    budget,
    days: duration(window),
    dates: getOptionDate(window),
    distance: distanceFor(index),
    transit: index === 0 ? 'Train + local cab' : index === 1 ? 'Overnight bus' : 'Train + auto',
    attendance,
    budgetNote,
    vibeHighlights: index === 2 ? [topVibes[0] ?? 'Adventure', 'Offbeat pick'] : index === 0 ? normalized.slice(0, 2).map((value) => value.split(' ')[0]) : (topVibes.length ? topVibes.slice(0, 2) : ['Culture', 'Foodie']),
    image: destinationImages[index % destinationImages.length],
    pacing,
  });
  return [
    makeOption(0, 'Compromise', minimum, compromiseWindow, '100% group free', 'Fits lowest budget', 'Easy pace'),
    makeOption(1, 'Majority sweet spot', majority, weightedWindow, 'Strong group fit', 'Balanced spend', 'Full but flexible'),
    makeOption(2, 'Wildcard offbeat', wildcard, weightedWindow, 'High upside pick', 'Room for one big experience', 'Slow mornings'),
  ];
}

function rankOptions(options: TripOption[], trip: TripState): TripOption[] {
  return [...options].sort((a, b) => {
    const votesA = trip.votes[a.id]?.length ?? 0;
    const votesB = trip.votes[b.id]?.length ?? 0;
    const organizerVoteA = trip.votes[a.id]?.includes(trip.organizerId) ? 1 : 0;
    const organizerVoteB = trip.votes[b.id]?.includes(trip.organizerId) ? 1 : 0;
    return votesB - votesA || a.budget - b.budget || organizerVoteB - organizerVoteA;
  });
}

function getVisibleScreen(trip: TripState, memberId: string): Screen {
  if (!trip.roomId) return trip.screen === 'setup' ? 'setup' : 'welcome';
  if (trip.phase === 'LOCKED') return 'roadmap';
  const hasSubmittedVoice = trip.memberCards.some((member) => member.id === memberId);
  if (trip.phase === 'VOTING_OPEN') return trip.voteSubmissions.includes(memberId) ? 'vote-waiting' : 'voting';
  return hasSubmittedVoice ? 'waiting' : 'member';
}

function normalizeAiOptions(items: AiOption[], generation: number): TripOption[] {
  return items.slice(0, 3).map((item, index) => ({
    id: `${item.tier.toLowerCase().replace(/ /g, '-')}-${generation}`,
    tier: item.tier,
    city: item.city,
    budget: item.budget,
    days: item.days,
    dates: item.dates,
    distance: item.distance,
    transit: item.transit,
    attendance: item.attendance,
    budgetNote: item.budgetNote,
    vibeHighlights: item.vibeHighlights,
    image: destinationImages[index % destinationImages.length],
    pacing: item.pacing,
  }));
}

function normalizeAiItinerary(days: AiStop[][]): Stop[][] {
  return days.map((day) => day.map((stop) => ({
    time: stop.time,
    title: stop.title,
    description: stop.description,
    cost: stop.cost,
    vibe: stop.vibe,
    attribution: stop.attribution,
    transit: stop.transit,
  })));
}

function buildItinerary(option: TripOption): Stop[][] {
  const activitySets: Stop[][] = [
    [
      { time: '10:00 AM', title: 'City Palace & Crystal Gallery', description: 'Start with lake views, royal courtyards, and a little architectural wonder.', cost: '~₹300 entry', vibe: 'Culture', attribution: 'For Avani', transit: '↓ ~3.5 km • By car/auto (~15 mins)' },
      { time: '1:00 PM', title: 'Lunch at a Courtyard Café', description: 'A slow thali lunch with local flavours and time to compare notes.', cost: '~₹450 lunch', vibe: 'Foodie', attribution: 'For Everyone', transit: '↓ ~1.2 km • Walking (~10 mins)' },
      { time: '4:30 PM', title: 'Old City Photo Walk', description: 'Follow the lanes for colourful doors, quiet temples, and handmade finds.', cost: 'Free to wander', vibe: 'Adventure', attribution: 'For Manasvi', transit: '↓ ~2.1 km • By auto (~12 mins)' },
      { time: '7:30 PM', title: 'Sunset by the Water', description: 'End at the lake edge with chai and the city lights coming on.', cost: '~₹180 chai', vibe: 'Relax', attribution: 'For Everyone' },
    ],
    [
      { time: '9:30 AM', title: 'Heritage Breakfast Trail', description: 'Try two beloved local bites before the streets wake up.', cost: '~₹250 breakfast', vibe: 'Foodie', attribution: 'For Amish', transit: '↓ ~1.8 km • Walking (~18 mins)' },
      { time: '12:30 PM', title: 'Craft & Culture Studio', description: 'Meet makers and bring home one small piece of the place.', cost: '~₹500 workshop', vibe: 'Culture', attribution: 'For Avani', transit: '↓ ~4.2 km • By car/auto (~18 mins)' },
      { time: '4:00 PM', title: 'Hilltop Viewpoint', description: 'A breezy lookout for the best wide-angle view of the old town.', cost: 'Free entry', vibe: 'Adventure', attribution: 'For Manasvi', transit: '↓ ~2.4 km • By auto (~14 mins)' },
      { time: '8:00 PM', title: 'Rooftop Dinner', description: 'A low-key dinner with a local playlist and no group chat logistics.', cost: '~₹700 dinner', vibe: 'Nightlife', attribution: 'For Everyone' },
    ],
    [
      { time: '10:30 AM', title: 'Lakeside Slow Start', description: 'Coffee, a notebook, and a gentle plan for the day ahead.', cost: '~₹220 coffee', vibe: 'Relax', attribution: 'For Everyone', transit: '↓ ~2.6 km • By car/auto (~12 mins)' },
      { time: '1:30 PM', title: 'Local Kitchen Lunch', description: 'A family-run kitchen serving the recipes the city is proud of.', cost: '~₹400 lunch', vibe: 'Foodie', attribution: 'For Amish', transit: '↓ ~1.5 km • Walking (~15 mins)' },
      { time: '4:30 PM', title: 'Museum After Hours', description: 'A focused culture stop for stories, textiles, and unexpected details.', cost: '~₹120 entry', vibe: 'Culture', attribution: 'For Avani', transit: '↓ ~3.8 km • By auto (~16 mins)' },
      { time: '7:00 PM', title: 'Market at Blue Hour', description: 'Browse the evening market, then pick one shared sweet to split.', cost: '~₹300 treats', vibe: 'Adventure', attribution: 'For Everyone' },
    ],
    [
      { time: '9:00 AM', title: 'Temple & River Walk', description: 'A calm early route through old stone, gardens, and morning rituals.', cost: 'Free to wander', vibe: 'Culture', attribution: 'For Avani', transit: '↓ ~2.2 km • Walking (~22 mins)' },
      { time: '12:00 PM', title: 'Hidden Gem Lunch', description: 'A tiny, well-loved spot for the regional plate of the day.', cost: '~₹350 lunch', vibe: 'Foodie', attribution: 'For Amish', transit: '↓ ~5.1 km • By car/auto (~20 mins)' },
      { time: '3:30 PM', title: 'Offbeat Village Detour', description: 'Step outside the postcard route for a slower, more personal view.', cost: '~₹600 local guide', vibe: 'Adventure', attribution: 'For Manasvi', transit: '↓ ~1.0 km • Walking (~12 mins)' },
      { time: '7:30 PM', title: 'Courtyard Music Night', description: 'A small live set, shared plates, and an easy final evening.', cost: '~₹550 cover', vibe: 'Nightlife', attribution: 'For Everyone' },
    ],
  ];
  return Array.from({ length: Math.max(2, Math.min(4, option.days)) }, (_, index) => activitySets[index % activitySets.length]);
}

function sanitizeState(value: unknown): TripState {
  if (!value || typeof value !== 'object') return defaultTrip;
  const candidate = value as Partial<TripState>;
  const fallbackPhase: TripPhase = candidate.winnerId ? 'LOCKED' : ['voting', 'vote-waiting', 'roadmap'].includes(candidate.screen ?? '') ? 'VOTING_OPEN' : 'COLLECTING_VOICES';
  return {
    ...defaultTrip,
    ...candidate,
    phase: candidate.phase ?? fallbackPhase,
    dateWindows: Array.isArray(candidate.dateWindows) ? candidate.dateWindows : defaultTrip.dateWindows,
    memberDraft: { ...defaultTrip.memberDraft, ...(candidate.memberDraft ?? {}) },
    memberCards: Array.isArray(candidate.memberCards) ? candidate.memberCards : [],
    votes: candidate.votes && typeof candidate.votes === 'object' ? candidate.votes : {},
    voteSubmissions: Array.isArray(candidate.voteSubmissions) ? candidate.voteSubmissions : [],
  };
}

async function copyText(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    return false;
  }
}

function App() {
  const [trip, setTrip] = useState<TripState>(() => {
    const inviteId = getInviteId();
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      const savedTrip = saved ? sanitizeState(JSON.parse(saved)) : defaultTrip;
      return inviteId ? { ...savedTrip, roomId: inviteId, screen: 'member' } : { ...savedTrip, screen: 'welcome' };
    } catch {
      return inviteId ? { ...defaultTrip, roomId: inviteId, screen: 'member' } : { ...defaultTrip, screen: 'welcome' };
    }
  });
  const [memberId, setMemberId] = useState<string>(() => {
    const inviteId = getInviteId();
    const savedIdentity = inviteId ? loadIdentities()[inviteId] : null;
    return savedIdentity?.memberId ?? localStorage.getItem(MEMBER_ID_KEY) ?? createId('member');
  });
  const [toast, setToast] = useState('');
  const [pendingDate, setPendingDate] = useState('');
  const [calendarMonth, setCalendarMonth] = useState({ year: 2026, month: 1 });
  const [aiOptions, setAiOptions] = useState<TripOption[] | null>(null);
  const [aiItinerary, setAiItinerary] = useState<Stop[][] | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isItineraryGenerating, setIsItineraryGenerating] = useState(false);
  const [itineraryKey, setItineraryKey] = useState('');

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(trip));
    if (trip.roomId) void saveTripRoom(trip.roomId, trip);
  }, [trip]);

  useEffect(() => {
    localStorage.setItem(MEMBER_ID_KEY, memberId);
    if (!trip.roomId) return;
    saveIdentity(trip.roomId, { memberId, role: trip.organizerId === memberId ? 'organizer' : 'member' });
    if (!trip.organizerId) {
      setTrip((current) => current.organizerId ? current : { ...current, organizerId: memberId });
    }
  }, [memberId, trip.roomId, trip.organizerId]);

  useEffect(() => {
    const roomId = getInviteId();
    if (!roomId) return;
    void loadTripRoom(roomId).then((remote) => {
      if (remote) setTrip(sanitizeState({ ...remote, roomId, screen: 'member' }));
    });
  }, []);

  useEffect(() => {
    if (!trip.roomId) return;
    const mergeRemote = (remote: Record<string, unknown>): void => {
      setTrip((current) => {
        const merged = sanitizeState({ ...current, ...remote, roomId: current.roomId, memberDraft: current.memberDraft, screen: current.screen });
        return { ...merged, memberDraft: current.memberDraft, screen: current.screen };
      });
    };
    const unsubscribe = subscribeToTripRoom(trip.roomId, mergeRemote);
    const refresh = window.setInterval(() => {
      void loadTripRoom(trip.roomId).then((remote) => {
        if (remote) mergeRemote(remote);
      });
    }, 3000);
    return () => {
      unsubscribe();
      window.clearInterval(refresh);
    };
  }, [trip.roomId]);

  useEffect(() => {
    if (trip.phase !== 'COLLECTING_VOICES' || trip.memberCards.length < trip.expectedGroupSize) return;
    setTrip((current) => current.phase === 'COLLECTING_VOICES' ? { ...current, phase: 'VOTING_OPEN', screen: 'voting' } : current);
  }, [trip.phase, trip.memberCards.length, trip.expectedGroupSize]);

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(''), 2800);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  const visibleScreen = getVisibleScreen(trip, memberId);
  const engineMembers = useMemo(() => getEngineMembers(trip), [trip]);
  const options = useMemo(() => aiOptions && aiOptions.length === 3 ? aiOptions : computeOptions(trip, []), [trip, aiOptions]);
  const leaderOption = rankOptions(options, trip)[0];
  const winningOption = options.find((option) => option.id === trip.winnerId) ?? leaderOption;
  const isOrganizer = trip.organizerId === memberId;
  const isLocked = Boolean(trip.winnerId);

  useEffect(() => {
    if (trip.phase !== 'VOTING_OPEN' || aiOptions !== null || isGenerating) return;
    setIsGenerating(true);
    void requestAiPlan({
      mode: 'options',
      trip: { name: trip.tripName, start: trip.startingCity, fixedDestination: trip.fixedDestination ? trip.destination : '', dateWindows: getDateWindows(trip) },
      members: engineMembers.map((member) => ({ budget: member.budget, flexible: member.flexible, vibes: member.vibes, availability: member.availability })),
    }).then((response) => {
      setAiOptions(response?.options?.length === 3 ? normalizeAiOptions(response.options, trip.generation) : []);
    }).finally(() => setIsGenerating(false));
  }, [trip, engineMembers, aiOptions, isGenerating]);

  useEffect(() => {
    if (visibleScreen !== 'roadmap' || !winningOption || itineraryKey === winningOption.id || isItineraryGenerating) return;
    setItineraryKey(winningOption.id);
    setIsItineraryGenerating(true);
    void requestAiPlan({
      mode: 'itinerary',
      trip: { name: trip.tripName, start: trip.startingCity, members: trip.memberCards.map((member) => ({ name: member.name, vibes: member.vibes, flexible: member.flexible })) },
      option: winningOption,
    }).then((response) => {
      setAiItinerary(response?.itinerary?.length ? normalizeAiItinerary(response.itinerary) : null);
    }).finally(() => setIsItineraryGenerating(false));
  }, [visibleScreen, winningOption, itineraryKey, isItineraryGenerating, trip]);

  const updateTrip = (updater: (current: TripState) => TripState): void => {
    setTrip((current) => updater(current));
  };

  const showToast = (message: string): void => setToast(message);

  const startNewTrip = (): void => {
    if (trip.roomId) clearIdentity(trip.roomId);
    localStorage.removeItem(STORAGE_KEY);
    window.history.replaceState({}, '', window.location.pathname);
    setAiOptions(null);
    setAiItinerary(null);
    setItineraryKey('');
    setTrip({ ...defaultTrip, screen: 'welcome', memberDraft: { ...emptyDraft, vibes: [...emptyDraft.vibes], availability: {} } });
  };

  const startPlanning = (): void => {
    setAiOptions(null);
    setAiItinerary(null);
    setItineraryKey('');
    setTrip({ ...defaultTrip, screen: 'setup', memberDraft: { ...emptyDraft, vibes: [...emptyDraft.vibes], availability: {} } });
  };

  const handleDateClick = (value: string): void => {
    if (!pendingDate) {
      setPendingDate(value);
      return;
    }
    let start = pendingDate;
    let end = value;
    if (end < start) [start, end] = [end, start];
    const nextWindow: DateWindow = { id: createId('window'), start, end };
    updateTrip((current) => ({
      ...current,
      dateWindows: current.dateWindows.length >= 3 ? [...current.dateWindows.slice(0, 2), nextWindow] : [...current.dateWindows, nextWindow],
      memberDraft: { ...current.memberDraft, availability: { ...current.memberDraft.availability, [nextWindow.id]: 'maybe' } },
    }));
    setPendingDate('');
  };

  const removeWindow = (id: string): void => {
    updateTrip((current) => ({
      ...current,
      dateWindows: current.dateWindows.filter((window) => window.id !== id),
      memberDraft: { ...current.memberDraft, availability: Object.fromEntries(Object.entries(current.memberDraft.availability).filter(([key]) => key !== id)) },
    }));
  };

  const handleShareRoom = async (): Promise<void> => {
    const roomId = trip.roomId || createId('room');
    const roomUrl = `${window.location.origin}${window.location.pathname}?tripId=${roomId}`;
    updateTrip((current) => ({ ...current, roomId, organizerId: current.organizerId || memberId, phase: 'COLLECTING_VOICES', screen: 'member' }));
    const copied = await copyText(roomUrl);
    showToast(copied ? 'Link copied! Ready to paste in WhatsApp' : `Room ready: ${roomId}`);
  };

  const updateDraft = (changes: Partial<MemberDraft>): void => {
    updateTrip((current) => ({ ...current, memberDraft: { ...current.memberDraft, ...changes } }));
  };

  const updateExpectedGroupSize = (value: number): void => {
    if (!isOrganizer) return;
    const expectedGroupSize = Math.max(2, Math.min(50, Math.round(value) || 2));
    updateTrip((current) => ({
      ...current,
      expectedGroupSize,
      screen: current.screen === 'waiting' && current.memberCards.length >= expectedGroupSize ? 'voting' : current.screen,
    }));
  };

  const generateOptionsNow = (): void => {
    if (!isOrganizer) return;
    setAiOptions(null);
    updateTrip((current) => ({ ...current, phase: 'VOTING_OPEN', screen: 'voting' }));
    showToast('Voting is open — the group can compare all three options');
  };

  const submitVotes = (): void => {
    const hasSelectedVote = Object.values(trip.votes).some((voters) => voters.includes(memberId));
    if (!hasSelectedVote) {
      showToast('Choose at least one trip that works for you');
      return;
    }
    updateTrip((current) => ({
      ...current,
      voteSubmissions: current.voteSubmissions.includes(memberId) ? current.voteSubmissions : [...current.voteSubmissions, memberId],
      screen: 'vote-waiting',
    }));
    showToast('Votes recorded — the group tally is live');
  };

  const submitVoiceCard = (): void => {
    const name = trip.memberDraft.name.trim();
    if (!name) {
      showToast('Add your name so the group knows whose voice this is');
      return;
    }
    const availability = Object.fromEntries(getDateWindows(trip).map((window) => [window.id, trip.memberDraft.availability[window.id] ?? 'maybe'])) as Record<string, Availability>;
    const card: MemberCard = { ...trip.memberDraft, name, id: memberId, availability };
    const nextCards = [...trip.memberCards.filter((item) => item.id !== memberId), card];
    updateTrip((current) => ({
      ...current,
      memberCards: nextCards,
      phase: nextCards.length >= current.expectedGroupSize ? 'VOTING_OPEN' : 'COLLECTING_VOICES',
      screen: nextCards.length >= current.expectedGroupSize ? 'voting' : 'waiting',
    }));
    showToast(nextCards.length >= trip.expectedGroupSize ? 'Everyone is in — the trip options are ready' : 'Voice saved — waiting for the rest of the group');
  };

  const toggleVote = (optionId: string): void => {
    updateTrip((current) => {
      const currentVotes = current.votes[optionId] ?? [];
      const hasVoted = currentVotes.includes(memberId);
      return {
        ...current,
        votes: {
          ...current.votes,
          [optionId]: hasVoted ? currentVotes.filter((id) => id !== memberId) : [...currentVotes, memberId],
        },
      };
    });
  };

  const regenerateOptions = async (): Promise<void> => {
    if (!isOrganizer || !window.confirm('Regenerate the three options? All member votes will reset to zero.')) return;
    setAiOptions(null);
    setAiItinerary(null);
    setItineraryKey('');
    updateTrip((current) => ({ ...current, generation: current.generation + 1, votes: {}, voteSubmissions: [], winnerId: '', phase: 'VOTING_OPEN', screen: 'voting' }));
    showToast('AI is balancing everyone’s budgets & vibes...');
  };

  const lockChoices = (): void => {
    if (!isOrganizer) return;
    const winner = rankOptions(options, trip)[0];
    setAiItinerary(null);
    setItineraryKey('');
    updateTrip((current) => ({ ...current, winnerId: winner.id, phase: 'LOCKED', screen: 'roadmap' }));
    showToast(`${winner.city} is locked as the group winner`);
  };

  const resumeAsMember = (id: string): void => {
    setMemberId(id);
    showToast('Resuming where that member left off');
  };

  const editVotes = (): void => {
    updateTrip((current) => ({ ...current, voteSubmissions: current.voteSubmissions.filter((id) => id !== memberId), screen: 'voting' }));
  };

  const shareRoadmap = async (): Promise<void> => {
    const schedule = roadmapSchedule;
    const text = [
      `${winningOption.city} Trip • ${winningOption.days} Days`,
      `${winningOption.dates} • ₹${winningOption.budget.toLocaleString('en-IN')} / person • ${trip.memberCards.length || 1} members`,
      '',
      ...schedule.flatMap((day, index) => [
        `DAY ${index + 1}`,
        ...day.flatMap((stop) => [`${stop.time} — ${stop.title} (${stop.cost})`, stop.description, ...(stop.transit ? [stop.transit] : [])]),
        '',
      ]),
      'Planned together on Campfire.',
    ].join('\n');
    const copied = await copyText(text);
    showToast(copied ? 'Roadmap copied — ready for the group chat' : 'Roadmap formatted and ready to share');
  };

  const roadmapSchedule: Stop[][] = aiItinerary ?? buildItinerary(winningOption);

  return (
    <div className="min-h-screen bg-[#1d1e1e] px-0 text-[#202423] sm:px-5 sm:py-6">
      <div className="app-shell">
        {visibleScreen !== 'welcome' && <button className="new-trip-link" onClick={startNewTrip}><Plus size={13} /> New Trip</button>}
        {visibleScreen === 'welcome' && <WelcomeScreen onStartPlanning={startPlanning} />}
        {visibleScreen === 'setup' && (
          <SetupScreen
            trip={trip}
            calendarMonth={calendarMonth}
            setCalendarMonth={setCalendarMonth}
            pendingDate={pendingDate}
            handleDateClick={handleDateClick}
            removeWindow={removeWindow}
            updateTrip={updateTrip}
            handleShareRoom={handleShareRoom}
          />
        )}
        {visibleScreen === 'member' && <MemberScreen trip={trip} memberId={memberId} updateDraft={updateDraft} submitVoiceCard={submitVoiceCard} resumeAsMember={resumeAsMember} />}
        {visibleScreen === 'waiting' && <WaitingRoomScreen trip={trip} isOrganizer={isOrganizer} updateExpectedGroupSize={updateExpectedGroupSize} generateOptionsNow={generateOptionsNow} />}
        {visibleScreen === 'voting' && <VotingScreen trip={trip} options={options} memberId={memberId} isOrganizer={isOrganizer} toggleVote={toggleVote} submitVotes={submitVotes} regenerateOptions={regenerateOptions} lockChoices={lockChoices} isGenerating={isGenerating} />}
        {visibleScreen === 'vote-waiting' && <VoteTallyWaitingScreen trip={trip} options={options} isOrganizer={isOrganizer} editVotes={editVotes} regenerateOptions={regenerateOptions} lockChoices={lockChoices} />}
        {visibleScreen === 'roadmap' && <RoadmapScreen trip={trip} option={winningOption} itinerary={roadmapSchedule} isItineraryGenerating={isItineraryGenerating} isLocked={isLocked} shareRoadmap={shareRoadmap} />}
        {toast && <div className="toast"><Check size={15} strokeWidth={2.5} />{toast}</div>}
      </div>
    </div>
  );
}

function WelcomeScreen({ onStartPlanning }: { onStartPlanning: () => void }) {
  const steps = [
    { icon: <Users size={15} />, title: 'Give your voice', copy: 'Private budget, dates, and vibe — two minutes, no group-chat noise.' },
    { icon: <ClipboardCheck size={15} />, title: 'Vote together', copy: 'The group compares three fair options and votes side by side.' },
    { icon: <Compass size={15} />, title: 'Go on a trip', copy: 'One locked roadmap, built from what everyone actually wants.' },
  ];
  return (
    <main className="welcome-screen">
      <header className="screen-header welcome-header">
        <div className="header-brand"><span className="brand-dot"><Compass size={17} /></span><span>Campfire</span></div>
        <div className="welcome-hero">
          <div className="welcome-flames"><Sparkles size={15} /><Sparkles size={11} /><Sparkles size={13} /></div>
          <h1>Group trips without the WhatsApp chaos.</h1>
          <p>Everyone shares their private budget, dates, and vibe—AI builds the fairest compromise.</p>
        </div>
      </header>
      <section className="content-stack welcome-stack">
        <div className="welcome-steps">
          {steps.map((step, index) => <div className="welcome-step" key={step.title}><span className="step-index">{index + 1}</span><span className="step-icon">{step.icon}</span><b>{step.title}</b><small>{step.copy}</small></div>)}
        </div>
        <button className="primary-button full" onClick={onStartPlanning}>Start Planning a Trip <span className="button-arrow">↗</span></button>
        <div className="autosave-note"><Check size={13} /> Free · No sign-up · Works on any phone</div>
      </section>
    </main>
  );
}

function ScreenHeader({ eyebrow, title, subtitle, right }: { eyebrow: string; title: ReactNode; subtitle?: string; right?: ReactNode }) {
  return (
    <header className="screen-header">
      <div className="header-brand"><span className="brand-dot"><Compass size={17} /></span><span>Campfire</span></div>
      <div className="header-row">
        <div>
          <div className="eyebrow">{eyebrow}</div>
          <h1>{title}</h1>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {right}
      </div>
    </header>
  );
}

function SetupScreen({ trip, calendarMonth, setCalendarMonth, pendingDate, handleDateClick, removeWindow, updateTrip, handleShareRoom }: {
  trip: TripState;
  calendarMonth: { year: number; month: number };
  setCalendarMonth: React.Dispatch<React.SetStateAction<{ year: number; month: number }>>;
  pendingDate: string;
  handleDateClick: (value: string) => void;
  removeWindow: (id: string) => void;
  updateTrip: (updater: (current: TripState) => TripState) => void;
  handleShareRoom: () => Promise<void>;
}) {
  const firstDay = new Date(calendarMonth.year, calendarMonth.month, 1).getDay();
  const daysInMonth = new Date(calendarMonth.year, calendarMonth.month + 1, 0).getDate();
  const monthLabel = new Date(calendarMonth.year, calendarMonth.month, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  const calendarCells = Array.from({ length: firstDay + daysInMonth }, (_, index) => index < firstDay ? null : index - firstDay + 1);
  const isHighlighted = (value: string): boolean => trip.dateWindows.some((window) => value >= window.start && value <= window.end);
  const isWindowStart = (value: string): boolean => trip.dateWindows.some((window) => window.start === value);
  const isWindowEnd = (value: string): boolean => trip.dateWindows.some((window) => window.end === value);
  return (
    <main>
      <ScreenHeader eyebrow="Organizer setup" title="Create a Group Trip" subtitle="Set the frame. Let everyone shape the rest." />
      <section className="setup-columns">
        <div className="content-stack">
        <div className="form-card soft-card">
          <div className="field"><label htmlFor="trip-name">Trip name</label><input id="trip-name" value={trip.tripName} onChange={(event) => updateTrip((current) => ({ ...current, tripName: event.target.value }))} placeholder="Udaipur Winter Trip" /></div>
          <div className="field"><label htmlFor="starting-city">Starting city</label><input id="starting-city" value={trip.startingCity} onChange={(event) => updateTrip((current) => ({ ...current, startingCity: event.target.value }))} placeholder="Bhopal" /></div>
          <div className="field"><label htmlFor="expected-group-size">Expected group size</label><div className="stepper"><button type="button" onClick={() => updateTrip((current) => ({ ...current, expectedGroupSize: Math.max(2, current.expectedGroupSize - 1) }))} aria-label="Decrease expected group size">−</button><input id="expected-group-size" type="number" min="2" max="50" value={trip.expectedGroupSize} onChange={(event) => updateTrip((current) => ({ ...current, expectedGroupSize: Math.max(2, Math.min(50, Number(event.target.value) || 2)) }))} /><button type="button" onClick={() => updateTrip((current) => ({ ...current, expectedGroupSize: Math.min(50, current.expectedGroupSize + 1) }))} aria-label="Increase expected group size">+</button></div><small className="field-hint">Including you, the organizer</small></div>
        </div>
        </div>
        <div className="content-stack">
        <div className="section-heading"><div><div className="eyebrow">01 / availability</div><h2>Candidate date windows</h2></div><span className="tiny-note">Tap a start, then an end</span></div>
        <div className="calendar-card">
          <div className="calendar-toolbar"><button className="icon-button" onClick={() => setCalendarMonth((current) => current.month === 0 ? { year: current.year - 1, month: 11 } : { ...current, month: current.month - 1 })} aria-label="Previous month"><ChevronLeft size={17} /></button><strong>{monthLabel}</strong><button className="icon-button" onClick={() => setCalendarMonth((current) => current.month === 11 ? { year: current.year + 1, month: 0 } : { ...current, month: current.month + 1 })} aria-label="Next month"><ChevronRight size={17} /></button></div>
          <div className="weekdays">{['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((day, index) => <span key={`${day}-${index}`}>{day}</span>)}</div>
          <div className="calendar-grid">
            {calendarCells.map((day, index) => {
              if (!day) return <span key={`empty-${index}`} />;
              const value = isoDate(calendarMonth.year, calendarMonth.month, day);
              const selected = isHighlighted(value);
              return <button key={value} className={`calendar-day ${selected ? 'selected' : ''} ${pendingDate === value ? 'pending' : ''} ${isWindowStart(value) ? 'range-start' : ''} ${isWindowEnd(value) ? 'range-end' : ''}`} onClick={() => handleDateClick(value)}>{day}</button>;
            })}
          </div>
          {pendingDate && <div className="calendar-hint"><CalendarDays size={14} /> Now choose the end date for {formatDate(pendingDate, true)}</div>}
        </div>
        <div className="window-list">
          {trip.dateWindows.map((window, index) => <div className="window-pill" key={window.id}><span><b>Window {index + 1}</b>{formatWindow(window)} <em>({duration(window)} days)</em></span><button onClick={() => removeWindow(window.id)} aria-label={`Remove window ${index + 1}`}><X size={14} /></button></div>)}
          {!trip.dateWindows.length && <div className="empty-inline">Your date windows will appear here.</div>}
        </div>

        <div className={`destination-card ${trip.fixedDestination ? 'on' : ''}`}>
          <button className="destination-toggle" onClick={() => updateTrip((current) => ({ ...current, fixedDestination: !current.fixedDestination }))}>
            <span className="toggle-icon"><MapPin size={15} /></span><span><b>We already have a destination</b><small>{trip.fixedDestination ? 'Locked for all three recommendations' : 'Keep this open for the group to discover'}</small></span><span className={`switch ${trip.fixedDestination ? 'on' : ''}`}><span /></span>
          </button>
          {trip.fixedDestination && <div className="fixed-destination-field"><label htmlFor="destination">Destination city</label><input id="destination" value={trip.destination} onChange={(event) => updateTrip((current) => ({ ...current, destination: event.target.value }))} placeholder="Pachmarhi" autoFocus /></div>}
        </div>
        <button className="primary-button full" onClick={() => void handleShareRoom()}><Share2 size={16} /> Save & share <span className="button-arrow">↗</span></button>
        <div className="autosave-note"><Check size={13} /> Auto-saved on this device</div>
        </div>
      </section>
    </main>
  );
}

function MemberScreen({ trip, memberId, updateDraft, submitVoiceCard, resumeAsMember }: { trip: TripState; memberId: string; updateDraft: (changes: Partial<MemberDraft>) => void; submitVoiceCard: () => void; resumeAsMember: (id: string) => void }) {
  const cardCount = trip.memberCards.length;
  return (
    <main>
      <ScreenHeader eyebrow="Member voice card" title={<>Let's go on <span className="orange-text">{trip.tripName || 'this trip'}</span>!</>} subtitle="A two-minute pulse check. No group-chat noise." right={<div className="counter-badge"><strong>{cardCount}/{trip.expectedGroupSize}</strong><span>voices in</span></div>} />
      <section className="member-columns">
        <div className="content-stack">
        <div className="member-id-note"><LockKeyhole size={14} /><span>Your answer is private until the group math is ready.</span><span className="member-id-dot">ID {memberId.slice(-4)}</span></div>
        <div className="form-card soft-card"><div className="field"><label htmlFor="member-name">Your name <span>*</span></label><input id="member-name" value={trip.memberDraft.name} onChange={(event) => updateDraft({ name: event.target.value })} placeholder="Avani" autoComplete="name" /></div></div>
        <div className="section-heading"><div><div className="eyebrow">01 / dates</div><h2>When can you make it?</h2></div><span className="tiny-note">Choose one per row</span></div>
        <div className="availability-list">
          {getDateWindows(trip).map((window, index) => {
            const selected = trip.memberDraft.availability[window.id] ?? 'maybe';
            return <div className="availability-row" key={window.id}><div className="availability-date"><span>Window {index + 1}</span><strong>{formatWindow(window)}</strong><small>{duration(window)} days</small></div><div className="status-pills">{(['works', 'maybe', 'nada'] as Availability[]).map((status) => <button key={status} className={`${status} ${selected === status ? 'selected' : ''}`} onClick={() => updateDraft({ availability: { ...trip.memberDraft.availability, [window.id]: status } })}>{status === 'works' ? 'Works' : status === 'maybe' ? 'Maybe' : 'Nada'}</button>)}</div></div>;
          })}
        </div>
        </div>
        <div className="content-stack">
        <div className={`flexible-card ${trip.memberDraft.flexible ? 'active' : ''}`}>
          <div><div className="flexible-title"><Sparkles size={15} /> I'm flexible</div><p>Let the group optimise the dates and destination around you.</p></div>
          <button className={`switch large ${trip.memberDraft.flexible ? 'on' : ''}`} onClick={() => updateDraft({ flexible: !trip.memberDraft.flexible })} aria-label="Toggle flexible"><span /></button>
        </div>
        <div className="budget-card soft-card"><div className="budget-heading"><div><div className="eyebrow">02 / the private bit</div><h2>Private max budget</h2><p>Just between us — hidden from other members.</p></div><strong>₹{trip.memberDraft.budget.toLocaleString('en-IN')}</strong></div><input className="budget-range" type="range" min="5000" max="60000" step="1000" value={trip.memberDraft.budget} onChange={(event) => updateDraft({ budget: Number(event.target.value) })} /><div className="range-labels"><span>₹5k</span><span>₹60k</span></div></div>
        {!trip.memberDraft.flexible && <div className="vibe-card soft-card"><div className="eyebrow">03 / your flavour</div><h2>What are you looking for?</h2><div className="vibe-grid">{vibeOptions.map((vibe) => { const selected = trip.memberDraft.vibes.includes(vibe); return <button key={vibe} className={`vibe-option ${selected ? 'selected' : ''}`} onClick={() => updateDraft({ vibes: selected ? trip.memberDraft.vibes.filter((item) => item !== vibe) : [...trip.memberDraft.vibes, vibe] })}>{selected && <Check size={13} />}{vibe}</button>; })}</div></div>}
        <button className="primary-button full" onClick={submitVoiceCard}>Submit my voice <span className="button-arrow">↗</span></button>
        {trip.memberCards.length > 0 && !trip.memberCards.some((member) => member.id === memberId) && (
          <div className="resume-card">
            <span className="resume-title">Already submitted? Tap your name to resume</span>
            <div className="resume-names">{trip.memberCards.map((member) => <button key={member.id} onClick={() => resumeAsMember(member.id)}>{member.name}</button>)}</div>
          </div>
        )}
        </div>
      </section>
    </main>
  );
}

function WaitingRoomScreen({ trip, isOrganizer, updateExpectedGroupSize, generateOptionsNow }: { trip: TripState; isOrganizer: boolean; updateExpectedGroupSize: (value: number) => void; generateOptionsNow: () => void }) {
  const submitted = trip.memberCards.length;
  return (
    <main>
      <ScreenHeader eyebrow="Phase 1 / waiting room" title="Everyone gets a voice." subtitle="The trip options unlock when the group has checked in." right={<div className="submission-count"><span>{submitted}</span> / {trip.expectedGroupSize}<small> submitted</small></div>} />
      <section className="content-stack waiting-stack">
        <div className="waiting-hero"><div className="waiting-orbit"><Users size={21} /></div><div><h2>{submitted} of {trip.expectedGroupSize} members submitted</h2><p>{isOrganizer ? 'You are in. The group is gathering around your dates, budget, and energy.' : "Waiting for everyone's voice before AI generates your 3 trip options..."}</p></div></div>
        <div className="submitted-card"><div className="section-heading"><div><div className="eyebrow">Checked in</div><h2>Submitted names</h2></div><span className="tiny-note">{submitted} saved</span></div><div className="submitted-names">{trip.memberCards.map((member) => <span key={member.id}><Check size={12} />{member.name}</span>)}{!submitted && <span className="empty-name">No voices yet</span>}</div></div>
        {isOrganizer && <div className="organizer-waiting-card"><div className="section-heading"><div><div className="eyebrow">Organizer controls</div><h2>Set the finish line</h2></div><LockKeyhole size={16} /></div><div className="field"><label htmlFor="waiting-group-size">Edit group size</label><div className="stepper"><button type="button" onClick={() => updateExpectedGroupSize(trip.expectedGroupSize - 1)} aria-label="Decrease expected group size">−</button><input id="waiting-group-size" type="number" min="2" max="50" value={trip.expectedGroupSize} onChange={(event) => updateExpectedGroupSize(Number(event.target.value))} /><button type="button" onClick={() => updateExpectedGroupSize(trip.expectedGroupSize + 1)} aria-label="Increase expected group size">+</button></div></div><button className="primary-button full" onClick={generateOptionsNow}>Generate 3 Options Now ({submitted}/{trip.expectedGroupSize}) <span className="button-arrow">↗</span></button></div>}
        {!isOrganizer && <div className="wait-message"><Clock3 size={16} /><span>Waiting for everyone's voice before AI generates your 3 trip options...</span></div>}
        <div className="autosave-note"><Check size={13} /> Your voice card is saved in this room</div>
      </section>
    </main>
  );
}

function VoteTallyWaitingScreen({ trip, options, isOrganizer, editVotes, regenerateOptions, lockChoices }: { trip: TripState; options: TripOption[]; isOrganizer: boolean; editVotes: () => void; regenerateOptions: () => Promise<void>; lockChoices: () => void }) {
  const voted = trip.voteSubmissions.length;
  return (
    <main>
      <ScreenHeader eyebrow="Phase 2 / vote tally" title="The group has spoken." subtitle="Live vote counts are visible while the organizer makes the final call." right={<div className="submission-count"><span>{voted}</span> / {trip.memberCards.length}<small> voted</small></div>} />
      <section className="content-stack waiting-stack">
        <div className="waiting-hero tally"><div className="waiting-orbit"><ClipboardCheck size={21} /></div><div><h2>{voted} of {trip.memberCards.length} submitted members voted</h2><p>{isOrganizer ? 'Review the group tally, then lock the consensus winner.' : 'Votes recorded! Waiting for the Organizer to lock the winning trip...'}</p></div></div>
        <div className="tally-list">{options.map((option) => <div className="tally-row" key={option.id}><div><span>{option.tier}</span><strong>{option.city}, {option.days} days</strong></div><b>{trip.votes[option.id]?.length ?? 0} <small>votes</small></b></div>)}</div>
        {isOrganizer ? <div className="organizer-actions"><button className="secondary-button" onClick={() => void regenerateOptions()}><RefreshCw size={15} /> Regenerate 3 new options</button><button className="primary-button full" onClick={lockChoices}><LockKeyhole size={15} /> Lock Winning Trip →</button></div> : <><div className="wait-message"><Clock3 size={16} /><span>Votes recorded! Waiting for the Organizer to lock the winning trip...</span></div><button className="secondary-button full" onClick={editVotes}>Change my votes</button></>}
      </section>
    </main>
  );
}

function VotingScreen({ trip, options, memberId, isOrganizer, toggleVote, submitVotes, regenerateOptions, lockChoices, isGenerating }: { trip: TripState; options: TripOption[]; memberId: string; isOrganizer: boolean; toggleVote: (id: string) => void; submitVotes: () => void; regenerateOptions: () => Promise<void>; lockChoices: () => void; isGenerating: boolean }) {
  const submitted = trip.memberCards.length;
  const selectedCount = options.filter((option) => trip.votes[option.id]?.includes(memberId)).length;
  return (
    <main>
      <ScreenHeader eyebrow="Group voting" title="Vote on your Trip" subtitle="Choose all trips that work for you" right={<div className="submission-count"><span>{submitted}</span> / {trip.expectedGroupSize}<small> submitted</small></div>} />
      <section className="content-stack voting-stack">
        {!submitted && <div className="preview-note"><Sparkles size={15} /><span>Preview mode — these cards use a demo voice until the first member submits.</span></div>}
        <div className="voting-grid">{options.map((option) => <OptionCard key={option.id} option={option} trip={trip} memberId={memberId} toggleVote={toggleVote} />)}</div>
        <div className="voting-actions"><button className="primary-button full" onClick={submitVotes}>{selectedCount ? `Submit my votes (${selectedCount})` : 'Submit my votes'} <span className="button-arrow">↗</span></button>{isOrganizer && <><button className="secondary-button" onClick={() => void regenerateOptions()} disabled={isGenerating}><RefreshCw size={15} className={isGenerating ? 'spin' : ''} /> {isGenerating ? 'Finding new fits…' : 'Regenerate 3 new options'}</button><button className="primary-button full" onClick={lockChoices}><LockKeyhole size={15} /> Lock Winning Trip →</button></>}</div>
        <div className="math-note"><ClipboardCheck size={14} /><span>Budgets, attendance, weighted dates, and vibes are balanced before recommendations are generated.</span></div>
      </section>
    </main>
  );
}

function OptionCard({ option, trip, memberId, toggleVote }: { option: TripOption; trip: TripState; memberId: string; toggleVote: (id: string) => void }) {
  const voters = trip.votes[option.id] ?? [];
  const hasVoted = voters.includes(memberId);
  const voterNames = voters.map((id) => trip.memberCards.find((member) => member.id === id)?.name ?? (id === memberId ? trip.memberDraft.name || 'You' : 'Friend')).filter(Boolean);
  return (
    <article className="option-wrap"><div className="option-topline"><span className="tier-label">{option.tier}</span><strong>₹{option.budget.toLocaleString('en-IN')} <small>/ person</small></strong></div><div className="option-card"><div className="option-photo"><img src={option.image} alt={`${option.city} travel`} /><span>{option.pacing}</span></div><div className="option-copy"><div className="option-heading"><h3>{option.city}, {option.days} days</h3><span>{option.dates}</span></div><div className="option-metadata"><Navigation size={13} /> ~{option.distance} km from {trip.startingCity || 'your city'} <span>•</span> <span>{option.transit}</span></div><div className="option-highlights"><span>{option.attendance} · {option.budgetNote}</span><span>{option.vibeHighlights.join(' · ')}</span></div></div><div className="option-vote-bar"><div className="voter-line"><Users size={13} /><span>{voters.length ? `${voters.length} vote${voters.length > 1 ? 's' : ''}` : 'No votes yet'}</span>{voterNames.length > 0 && <small>by {voterNames.join(', ')}</small>}</div><button className={`vote-button ${hasVoted ? 'voted' : ''}`} onClick={() => toggleVote(option.id)}>{hasVoted && <Check size={13} />}{hasVoted ? 'Voted' : 'Works for me'}</button></div></div></article>
  );
}

function RoadmapScreen({ trip, option, itinerary, isItineraryGenerating, isLocked, shareRoadmap }: { trip: TripState; option: TripOption; itinerary: Stop[][]; isItineraryGenerating: boolean; isLocked: boolean; shareRoadmap: () => Promise<void> }) {
  const schedule = itinerary;
  const [selectedDay, setSelectedDay] = useState(0);
  const day = schedule[selectedDay] ?? schedule[0];
  return (
    <main>
      <ScreenHeader eyebrow="Final roadmap" title={<>{option.city} Trip <span className="orange-text">• {option.days} Days</span></>} subtitle={`${option.dates}  •  ₹${option.budget.toLocaleString('en-IN')} / person  •  ${trip.memberCards.length || 1} members`} right={<div className={`winner-stamp ${isLocked ? '' : 'preview'}`}>{isLocked ? <><Check size={13} /> Locked</> : <><Clock3 size={13} /> Preview leader</>}</div>} />
      <section className="content-stack roadmap-stack">
        {isItineraryGenerating && <div className="preview-note"><Sparkles size={15} /><span>AI is balancing everyone’s budgets &amp; vibes...</span></div>}
        {!isLocked && <div className="preview-leader-banner"><Clock3 size={15} /><span>Previewing current leader — waiting for Organizer to lock final trip.</span></div>}
        <div className="roadmap-intro"><div><span className="eyebrow">Your chosen rhythm</span><h2>Day by day, without the chaos.</h2></div><div className="roadmap-route"><MapPin size={15} /> {trip.startingCity} → {option.city}</div></div>
        <div className="day-tabs">{schedule.map((_, index) => <button key={index} className={selectedDay === index ? 'active' : ''} onClick={() => setSelectedDay(index)}>Day {index + 1}</button>)}</div>
        <div className="day-summary"><span>DAY {selectedDay + 1}</span><strong>{selectedDay === 0 ? 'Arrive curious' : selectedDay === schedule.length - 1 ? 'Leave with stories' : 'Follow the good energy'}</strong></div>
        <div className="stops-list">{day.map((stop, index) => <div key={`${stop.time}-${stop.title}`} className="stop-group"><article className="stop-card"><div className="stop-time"><Clock3 size={13} />{stop.time}</div><div className="stop-content"><div className="stop-title-row"><h3>{stop.title}</h3><span className="attribution"><span>{stop.vibe}</span> • {stop.attribution}</span></div><p>{stop.description}</p><div className="stop-cost">{stop.cost}</div></div></article>{index < day.length - 1 && day[index].transit && <div className="transit-connector"><ArrowDown size={14} /><span>{day[index].transit}</span></div>}</div>)}</div>
        <button className="primary-button full" onClick={() => void shareRoadmap()}><Share2 size={16} /> Share final roadmap <span className="button-arrow">↗</span></button>
        <div className="autosave-note"><Check size={13} /> The group plan is saved in this room</div>
      </section>
    </main>
  );
}

export default App;
