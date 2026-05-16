"use client";

import { useAutoOnboarding } from "@/hooks/useAutoOnboarding";

/**
 * Render etmez; sadece useAutoOnboarding hook'unu mount eder.
 * AuthProvider'ın içine yerleştirilerek auth state hazır olduğunda
 * tetiklenmesi sağlanır.
 */
export function AutoOnboardingWrapper(): null {
  useAutoOnboarding();
  return null;
}
