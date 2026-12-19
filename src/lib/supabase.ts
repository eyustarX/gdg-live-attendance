import { createClient, SupabaseClient } from "@supabase/supabase-js";

let _adminClient: SupabaseClient | null = null;

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
      process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  );
}

export function getSupabaseAdmin(): SupabaseClient {
  if (!isSupabaseConfigured()) {
    throw new Error("Supabase environment variables are not configured.");
  }
  if (!_adminClient) {
    _adminClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!.trim(),
      process.env.SUPABASE_SERVICE_ROLE_KEY!.trim(),
      {
        auth: { persistSession: false, autoRefreshToken: false },
      }
    );
  }
  return _adminClient;
}

export async function broadcastMentorRefresh(weekNum: number): Promise<void> {
  if (!isSupabaseConfigured()) return;
  try {
    const sb = getSupabaseAdmin();
    const channel = sb.channel("mentor-live");
    await channel.send({
      type: "broadcast",
      event: "attendance_updated",
      payload: { weekNum, ts: Date.now() },
    });
    await sb.removeChannel(channel);
  } catch {
    // Non-fatal: mentor console also refreshes periodically
  }
}
