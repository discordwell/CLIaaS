"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

/** Listens everywhere, because the browser offers it once; asks only in the settings, where it covers nobody's reply. */
export default function PWAInstallPrompt() {
  const settings = usePathname() === "/settings";
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [dismissed, setDismissed] = useState(false);

  // Read localStorage in useEffect to avoid hydration mismatch (#418)
  useEffect(() => {
    if (localStorage.getItem("cliaas-pwa-dismissed")) {
      setDismissed(true);
      return;
    }

    function handlePrompt(e: Event) {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    }

    window.addEventListener("beforeinstallprompt", handlePrompt);
    return () => window.removeEventListener("beforeinstallprompt", handlePrompt);
  }, []);

  if (!deferredPrompt || dismissed || !settings) return null;

  async function handleInstall() {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    if (choice.outcome === "accepted") {
      setDeferredPrompt(null);
    }
  }

  function handleDismiss() {
    setDismissed(true);
    localStorage.setItem("cliaas-pwa-dismissed", "1");
    setDeferredPrompt(null);
  }

  return (
    <div className="fixed inset-x-0 bottom-0 z-50 flex flex-wrap items-center gap-3 border-t border-ink bg-paper px-5 py-3 text-[14px]">
      <p className="mr-auto">CLIaaS can be installed as an app on this device.</p>
      <button className="btn btn-main" onClick={handleInstall}>Install</button>
      <button className="btn btn-bare" onClick={handleDismiss}>Not now</button>
    </div>
  );
}
