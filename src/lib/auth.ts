import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import type { User } from "@supabase/supabase-js";
import { getSellerByUserId } from "@/lib/db";
import type { VaultSellerRecord } from "@/types/vaultlink";

export function isSupabaseAuthConfigured(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || "";
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() || "";
  if (!url || !anonKey) return false;
  if (url.includes("your-project-ref")) return false;
  if (anonKey.includes("your-supabase-anon-key")) return false;
  return true;
}

export async function createSupabaseServerClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || "";
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() || "";
  const cookieStore = await cookies();

  return createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Server Components cannot mutate cookies directly; route handlers and middleware do.
        }
      },
    },
  });
}

export async function getAuthenticatedUser(): Promise<User | null> {
  if (!isSupabaseAuthConfigured()) {
    return null;
  }

  try {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();
    if (error || !user) return null;
    return user;
  } catch {
    return null;
  }
}

export async function getAuthenticatedSellerContext(): Promise<{
  user: User | null;
  seller: VaultSellerRecord | null;
}> {
  const user = await getAuthenticatedUser();
  if (!user) {
    return { user: null, seller: null };
  }
  const seller = await getSellerByUserId(user.id);
  return { user, seller };
}
