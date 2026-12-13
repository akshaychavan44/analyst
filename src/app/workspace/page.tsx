"use client";

import { useEffect, useState } from "react";
import { Workspace } from "@/components/Workspace";
import { createClient } from "@/lib/supabase/client";
import { supabaseConfigured } from "@/lib/supabase/config";

export default function WorkspacePage() {
  const [email, setEmail] = useState<string | null>(supabaseConfigured ? null : "local test mode");

  useEffect(() => {
    if (!supabaseConfigured) return;
    createClient()
      .auth.getUser()
      .then(({ data }) => setEmail(data.user?.email ?? null));
  }, []);

  return <Workspace email={email} />;
}
