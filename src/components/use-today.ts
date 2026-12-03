"use client";
import { useEffect, useState } from "react";
import { today } from "@/lib/finance";

/** Refresh dated balances when a tab stays open across Manila midnight. */
export function useToday() {
  const [date, setDate] = useState(today);
  useEffect(() => {
    const refresh = () => setDate(today());
    const timer = setInterval(refresh, 60000);
    document.addEventListener("visibilitychange", refresh);
    refresh();
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return date;
}
