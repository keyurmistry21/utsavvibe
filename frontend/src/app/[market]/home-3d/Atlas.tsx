import { brand } from "@/lib/brand";
import s from "./atlas.module.css";

export default function Atlas() {
  return (
    <div className={s.stage}>
      <div className={s.camera}>
        <div className={s.world} aria-hidden="true">
          {brand.addresses.map(({ lines }, i) => (
            <div className={s.panel} key={lines[0]}>
              <div className={s.street} />
              <div className={s.town}>
                <i /><i /><i />
              </div>
              <div className={s.marker}><b>{i + 1}</b></div>
            </div>
          ))}
        </div>
        <ol className={s.places}>
          {brand.addresses.map(({ lines, note }, i) => (
            <li key={lines[0]}>
              <span aria-hidden="true">{i + 1}</span>
              {lines.map(line => <div key={line}>{line}</div>)}
              {note && <small>{note}</small>}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}