import { useCallback, useEffect, useState } from "react";

import type { AdminSession, AdminSessionUser } from "@/shared/admin-contracts";

export function useSession() {
  const [sessionUser, setSessionUser] = useState<AdminSessionUser | null>(null);
  const [sessionUnknown, setSessionUnknown] = useState(false);

  useEffect(() => {
    const controller = new AbortController();

    fetch("/api/auth/session", {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) {
          setSessionUnknown(true);
          return null;
        }

        return (await response.json()) as AdminSession;
      })
      .then((session) => {
        setSessionUser(session?.user ?? null);
      })
      .catch(() => {});

    return () => {
      controller.abort();
    };
  }, []);

  const clearSession = useCallback(() => {
    setSessionUser(null);
  }, []);

  return { clearSession, sessionUnknown, sessionUser };
}
