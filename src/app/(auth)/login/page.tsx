import type { Metadata } from "next";

import { buildMetadata } from "@/lib/metadata";
import { LoginForm } from "@/features/auth";

export const metadata: Metadata = buildMetadata({
  title: "Sign in",
  path: "/login",
  noIndex: true,
});

export default function LoginPage() {
  return (
    <LoginForm
      surface="school-admin"
      /* The words the phone app opens with, so the two do not greet the same
         person differently. */
      title="Let's get you signed in!"
      description={"Enter your registered mobile number\nto get started"}
    />
  );
}
