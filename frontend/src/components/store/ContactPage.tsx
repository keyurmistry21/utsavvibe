import { brand } from "@/lib/brand";
import { ContactForm } from "./ContactForm";

export const contactPhoto = {
  src: "/theme/contact-us-ganesha.webp",
  width: 790,
  height: 801,
  alt: "Ganesh murti in a pink floral mandap with traditional oil lamps",
};

const locations = brand.addresses.map((address, index) => index === 0
  ? { ...address, lines: ["1985 Kipling Ave Unit #1015,", ...address.lines.slice(1)] }
  : address);
const etobicokeAddress = locations[0].lines.join(" ");
const mapsUrl = (address: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
// The Maps embed targets the verified Utsav Vibe business listing at this address.
const mapEmbed = "https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d2771.4983087466026!2d-79.5635284!3d43.7072064!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x882b3b3539566465%3A0x3830cfcfe8e8036e!2sUtsav%20Vibe%20-%20Premium%20Eco-frendly%20Ganesha%20and%20rakhi!5e1!3m2!1sen!2sin!4v1784353469672!5m2!1sen!2sin";
const cities = ["Hamilton", "Kitchener", "Niagara Falls", "London", "Oshawa", "Ottawa", "Montreal"];

export function ContactPage({ privacyHref }: { privacyHref: string }) {
  return (
    <article className="contact-page" aria-labelledby="contact-title">
      <section className="contact-band contact-intro" aria-labelledby="contact-title">
        <div className="contact-frame">
          <img className="contact-photo th-bevel" {...contactPhoto} fetchPriority="high" />
          <div className="contact-copy">
            <h1 id="contact-title" className="th-title contact-title">Get In <span className="acc">Touch!</span></h1>
            <ContactForm privacyHref={privacyHref} />
          </div>
        </div>
      </section>

      <section className="contact-section" aria-labelledby="contact-locations">
        <h2 id="contact-locations" className="th-title contact-title">Store <span className="acc">Locations</span></h2>
        <ul className="th-addr contact-locations">
          {locations.map(({ lines, note }) => (
            <li className="th-addr-card" key={lines[0]}>
              <svg viewBox="0 0 24 24" width="34" height="34" fill="currentColor" aria-hidden="true"><path d="M12 2a7 7 0 00-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 00-7-7zm0 9.5A2.5 2.5 0 1112 6a2.5 2.5 0 010 5.5z" /></svg>
              <address>
                <a href={mapsUrl(lines.join(" "))} target="_blank" rel="noopener">
                  {lines.map((line) => <span key={line}>{line}</span>)}
                </a>
              </address>
              {note && <p className="small"><strong>Note</strong> {note.replace(/^Note:\s*/i, "").replace("august", "August")}</p>}
            </li>
          ))}
        </ul>
      </section>

      <iframe
        className="contact-band contact-map"
        src={mapEmbed}
        title={`Utsav Vibe map at ${etobicokeAddress}`}
        width={1280}
        height={490}
        loading="lazy"
        referrerPolicy="strict-origin-when-cross-origin"
        allowFullScreen
      />

      <section className="contact-section" aria-labelledby="contact-cities">
        <h2 id="contact-cities" className="th-title contact-title"><span className="acc">Ontario Cities</span><br />We Visit</h2>
        <p className="contact-cities-lead">For orders of 10+ Ganesh murtis</p>
        <ul className="contact-cities">
          {cities.map((city) => (
            <li key={city}><img src="/theme/arrow-right.png" alt="" width={30} height={30} loading="lazy" />{city}</li>
          ))}
        </ul>
      </section>
    </article>
  );
}
