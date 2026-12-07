"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ActivityEvent } from "@/lib/pmamm/types";

const STORAGE_KEY = "sumone-activity-v1";
const LIMIT = 60;

function readStored(): ActivityEvent[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is ActivityEvent =>
          item &&
          typeof item.id === "string" &&
          typeof item.at === "number" &&
          typeof item.title === "string" &&
          typeof item.detail === "string",
      )
      .slice(0, LIMIT);
  } catch {
    return [];
  }
}

export function useActivity() {
  const [events, setEvents] = useState<ActivityEvent[]>([]);
  const hydratedRef = useRef(false);

  useEffect(() => {
    setEvents(readStored());
    hydratedRef.current = true;
  }, []);

  useEffect(() => {
    if (!hydratedRef.current) return;
    try {
      window.sessionStorage.setItem(
        STORAGE_KEY,
        JSON.stringify(events.slice(0, LIMIT)),
      );
    } catch {
      // Session storage can be unavailable in privacy modes; history still
      // works for the current React tree.
    }
  }, [events]);

  const log = useCallback((event: ActivityEvent) => {
    setEvents((prev) => {
      if (prev.some((item) => item.id === event.id)) return prev;
      return [event, ...prev].slice(0, LIMIT);
    });
  }, []);

  const clear = useCallback(() => {
    setEvents([]);
    try {
      window.sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  }, []);

  return { events, log, clear };
}

export function activityId(prefix: string): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}
