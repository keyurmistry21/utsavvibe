"use client";

import { useState, type FormEvent } from "react";
import { brand } from "@/lib/brand";

export function ContactForm({ privacyHref }: { privacyHref: string }) {
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;

    const form = event.currentTarget;
    const fields = new FormData(form);
    const unavailable = "We couldn't send your message. Please try again or email us directly.";
    setSending(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/store/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: fields.get("name"),
          email: fields.get("email"),
          phone: fields.get("phone"),
          message: fields.get("message"),
          consent: fields.has("consent"),
        }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        setFeedback({ ok: false, text: typeof data?.error === "string" ? data.error : unavailable });
        return;
      }
      form.reset();
      setFeedback({ ok: true, text: "Thanks for getting in touch. We?ll reply by email." });
    } catch {
      setFeedback({ ok: false, text: unavailable });
    } finally {
      setSending(false);
    }
  }

  return (
    <form className="contact-form" method="post" onSubmit={submit}>
      <input className="contact-field" name="name" aria-label="Name" placeholder="Name" autoComplete="name" required maxLength={100} />
      <div className="contact-form-row">
        <input className="contact-field" name="email" type="email" aria-label="Email" placeholder="Email" autoComplete="email" required maxLength={254} />
        <input className="contact-field" name="phone" type="tel" aria-label="Phone number (optional)" placeholder="Phone number" autoComplete="tel" maxLength={45} />
      </div>
      <textarea className="contact-field" name="message" aria-label="Comment" placeholder="Comment" rows={1} required maxLength={4000} />
      <div className="contact-consent">
        <input id="contact-consent" type="checkbox" name="consent" required />
        <span><label htmlFor="contact-consent">I agree to the</label> <a href={privacyHref} target="_blank" rel="noopener">Privacy Policy</a></span>
      </div>
      <div>
        <button className="btn" type="submit" disabled={sending}>{sending ? "Sending?" : "Get In Touch"}</button>
      </div>
      {feedback && (
        <p className="contact-feedback" role={feedback.ok ? "status" : "alert"} data-success={feedback.ok}>
          {feedback.text}{!feedback.ok && <> <a href={`mailto:${brand.email}`}>{brand.email}</a></>}
        </p>
      )}
    </form>
  );
}
