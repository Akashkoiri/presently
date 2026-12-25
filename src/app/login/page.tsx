import { Suspense } from "react";
import { connection } from "next/server";
import { Loader2 } from "lucide-react";
import { LoginForm } from "@/components/login-form";
import { isDemoLoginEnabled } from "@/lib/auth";

async function LoginContent() {
  await connection();
  const demoLoginEnabled = isDemoLoginEnabled();
  return <LoginForm demoLoginEnabled={demoLoginEnabled} />;
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-background">
          <Loader2
            className="size-5 animate-spin text-muted-foreground"
            aria-label="Loading"
          />
        </div>
      }
    >
      <LoginContent />
    </Suspense>
  );
}
