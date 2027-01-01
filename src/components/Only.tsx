/** Around a form: whoever may not change it reads it, and reads why. Nothing in it can be pressed. */
export default function Only({ may, who = "admins", children }: { may: boolean; who?: "admins" | "teammates who answer"; children: React.ReactNode }) {
  if (may) return children;
  return <><p className="mt-4 text-dim">Only {who} change this.</p><fieldset disabled className="reads min-w-0">{children}</fieldset></>;
}
