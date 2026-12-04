const badges = [
  { file: "secure-payment", alt: "Secure payment gateway" },
  { file: "quality-guaranteed", alt: "Quality guaranteed" },
  { file: "authentic-products", alt: "Authentic products" },
  { file: "safe-packaging", alt: "Safe packaging" },
];

export function StoreAssurances() {
  return (
    <section className="store-assurances" aria-label="Shopping assurances">
      <ul>
        {badges.map(({ file, alt }) => (
          <li key={file}>
            <img src={`/theme/ganesha/${file}.webp`} alt={alt} width={316} height={368} loading="lazy" />
          </li>
        ))}
      </ul>
    </section>
  );
}
