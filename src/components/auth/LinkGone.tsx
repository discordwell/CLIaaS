import Link from "next/link";
import AuthFrame from "./AuthFrame";

export const LinkGone = () => (
  <AuthFrame title="This link does not open any more" foot={<>Have a password? <Link href="/sign-in" className="link text-ink">Sign in</Link></>}>
    <p className="mt-2 text-dim">It is too old, was used already, or a newer one was made. Ask for a new one.</p>
  </AuthFrame>
);
