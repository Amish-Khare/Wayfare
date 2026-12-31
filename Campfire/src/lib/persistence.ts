import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
const supabase = supabaseUrl && supabaseAnonKey ? createClient(supabaseUrl, supabaseAnonKey) : null;

export async function saveTripRoom(roomId: string, payload: unknown): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.from('trip_rooms').upsert({ room_id: roomId, payload, updated_at: new Date().toISOString() });
  if (error) console.warn('Shared room sync unavailable', error.message);
}

export async function loadTripRoom(roomId: string): Promise<Record<string, unknown> | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.from('trip_rooms').select('payload').eq('room_id', roomId).maybeSingle();
  if (error || !data || !data.payload || typeof data.payload !== 'object') return null;
  return data.payload as Record<string, unknown>;
}

export function subscribeToTripRoom(roomId: string, onPayload: (payload: Record<string, unknown>) => void): () => void {
  if (!supabase) return () => undefined;
  const channel = supabase
    .channel(`trip-room-${roomId}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'trip_rooms', filter: `room_id=eq.${roomId}` }, (change) => {
      const row = change.new as { payload?: unknown };
      if (row.payload && typeof row.payload === 'object') onPayload(row.payload as Record<string, unknown>);
    })
    .subscribe();
  return () => {
    void supabase.removeChannel(channel);
  };
}
