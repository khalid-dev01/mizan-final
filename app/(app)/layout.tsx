import type { ReactNode } from "react";
import { PinGate } from "@/components/pin-lock";
import { AppShell } from "@/components/shell/app-shell";

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <AppShell>
      <PinGate>{children}</PinGate>
    </AppShell>
  );
}
