"use client";

import { useParams } from "next/navigation";
import { useState } from "react";
import { call } from "@/components/portal/call";

const WORDS = ["bad", "not good", "so so", "good", "very good"];

export default function RatingPage() {
  const { ticketId } = useParams<{ ticketId: string }>();
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [state, setState] = useState<"" | "busy" | "done">("");
  const [error, setError] = useState("");

  const send = async () => {
    setState("busy");
    setError("");
    try {
      await call("/api/csat", { ticketId: decodeURIComponent(ticketId), rating, comment: comment.trim() || null });
      setState("done");
    } catch (err) {
      setError((err as Error).message);
      setState("");
    }
  };

  if (state === "done") return <h1>Thank you</h1>;
  return (
    <form className="max-w-[60ch]" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <h1>How did we do?</h1>
      <fieldset className="mt-4 flex flex-wrap gap-2">
        <legend className="sr-only">From bad to very good</legend>
        {WORDS.map((word, i) => (
          <label key={word} className={`btn cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-agent ${rating === i + 1 ? "btn-main" : ""}`}>
            <input type="radio" name="rating" className="sr-only" checked={rating === i + 1} onChange={() => setRating(i + 1)} />{word}
          </label>
        ))}
      </fieldset>
      <label className="field mt-5"><span>What could have been better? You need not say.</span><textarea className="input" rows={4} value={comment} onChange={(e) => setComment(e.target.value)} /></label>
      {error && <p className="bad mt-3" role="alert">{error}</p>}
      <button className="btn btn-main mt-4" disabled={!rating || state === "busy"}>Send</button>
    </form>
  );
}
