"use client";

import { useEffect, useState } from "react";
import { Dashboard } from "@/components/Dashboard";
import { createClient } from "@/lib/supabase/client";
import { supabaseConfigured } from "@/lib/supabase/config";

export default function DashboardPage() {
  const [email, setEmail] = useState<string | null>(supabaseConfigured ? null : "local test mode");

  useEffect(() => {
    if (!supabaseConfigured) return;
    createClient()
      .auth.getUser()
      .then(({ data }) => setEmail(data.user?.email ?? null));
  }, []);

  return <Dashboard email={email} />;
}
