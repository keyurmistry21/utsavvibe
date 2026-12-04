import { brand } from "@/lib/brand";
import type { FooterContent } from "@/lib/store";

export function FooterContact({ content }: { content?: FooterContent }) {
  const addresses = content?.addresses ?? brand.addresses.map(({ lines }) => lines.join(" "));
  const email = content?.email ?? brand.email;
  const phone = content?.phone ?? brand.phone;
  if (!addresses.length && !email && !phone) return null;

  const dial = (phone.startsWith("+") ? "+" : "") + phone.replace(/\D/g, "");
  return (
    <div className="foot-contact">
      <h4>Address</h4>
      {addresses.map((address, index) => content?.addressFormat === "html"
        ? <div key={index} className="addr foot-address" dangerouslySetInnerHTML={{ __html: address }} />
        : <p key={index} className="addr foot-address">{address}</p>)}
      {(email || phone) && (
        <address>
          {email && <p className="addr"><a href={`mailto:${email}`}>{email}</a></p>}
          {phone && <p className="addr"><a href={`tel:${dial}`}>{phone}</a></p>}
        </address>
      )}
    </div>
  );
}
