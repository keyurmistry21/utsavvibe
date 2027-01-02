import s from "./lotus.module.css";

export default function Lotus() {
  return (
    <div className={s.stage} data-lotus="" aria-hidden="true">
      <div className={s.camera}>
        <div className={s.pool}>
          <div className={s.inlay} />
          <Petals />
          <div className={s.lamp} />
        </div>
      </div>
    </div>
  );
}

function Petals() {
  return (
    <>
      {[12, 8].map((count, ring) => (
        <div key={count} className={ring ? s.inner : s.outer}>
          {Array.from({ length: count }, (_, i) => (
            <div key={i} style={{ transform: "rotateZ(" + (i + ring / 2) * 360 / count + "deg)" }}>
              <div className={s.petal} />
            </div>
          ))}
        </div>
      ))}
    </>
  );
}
