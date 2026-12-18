import { redirect } from "next/navigation";

/** Legacy recovery URL: keep old email links working. */
export default function ResetPasswordRedirect() {
  redirect("/auth/update-password");
}
