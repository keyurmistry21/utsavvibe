import type { FooterContent } from "@/lib/store";

export function FooterAbout({ logo, storeName, content }: { logo: string; storeName: string; content?: FooterContent }) {
  return (
    <div className="foot-about">
      <img src={logo} alt={storeName} width={160} />
      {content?.html && <div className="footer-copy" dangerouslySetInnerHTML={{ __html: content.html }} />}
      {(content?.instagramUrl || content?.whatsappUrl) && (
        <div className="footer-socials">
          {content.instagramUrl && (
            <a href={content.instagramUrl} aria-label="Instagram" target="_blank" rel="noreferrer noopener">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
                <rect x="3" y="3" width="18" height="18" rx="5" />
                <circle cx="12" cy="12" r="4" />
                <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
              </svg>
            </a>
          )}
          {content.whatsappUrl && (
            <a href={content.whatsappUrl} aria-label="WhatsApp" target="_blank" rel="noreferrer noopener">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M5.2 18.5 3 21l3.9-.9a9 9 0 1 0-1.7-1.6Z" />
                <path d="M9.5 7.4c-.3-.5-.8-.5-1.2-.3-.6.4-.9 1-.9 1.8 0 2.5 3.1 5.9 6 6.9 1.3.5 2.2.2 2.8-.6.3-.4.3-.8-.1-1.1l-1.7-.9c-.4-.2-.7-.1-.9.2l-.6.6c-1.5-.5-2.7-1.6-3.5-3l.6-.7c.3-.3.3-.5.2-.9l-.7-2Z" fill="currentColor" stroke="none" />
              </svg>
            </a>
          )}
        </div>
      )}
    </div>
  );
}
