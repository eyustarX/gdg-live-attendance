import { Suspense } from "react";
import CheckInClient from "@/components/CheckInClient";

export default function CheckInPage() {
  return (
    <Suspense
      fallback={
        <main className="flex-1 flex items-center justify-center p-6 text-sm text-slate-500">
          Loading check-in screen...
        </main>
      }
    >
      <CheckInClient />
    </Suspense>
  );
}
