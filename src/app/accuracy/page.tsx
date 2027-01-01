"use client";

import { useEffect, useState } from "react";
import { AccuracyTest } from "@/components/AccuracyTest";
import { createClient } from "@/lib/supabase/client";
import { supabaseConfigured } from "@/lib/supabase/config";

export default function AccuracyTestPage() {
  const [email, setEmail] = useState<string | null>(supabaseConfigured ? null : "local test mode");

  useEffect(() => {
    if (!supabaseConfigured) return;
    createClient()
      .auth.getUser()
      .then(({ data }) => setEmail(data.user?.email ?? null));
  }, []);

  return <AccuracyTest email={email} />;
}
