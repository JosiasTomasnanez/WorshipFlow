import { useState } from "react";
import { HYMN } from "../song/demo";
import { saveManner } from "../song/manner";
import { rehearsalOf } from "../song/rehearsal";
import { useHeldWorkshop } from "../song/workshop";
import { theHymn } from "./hymn";
import { LiveScreen } from "./live-screen";

/** El modo pianista con el himno de ejemplo. */
export function DemoLive() {
  useHeldWorkshop();
  const [hymn, setHymn] = useState(() => theHymn());
  return (
    <LiveScreen
      {...hymn}
      home
      rehearse={rehearsalOf(HYMN)}
      onManner={(manner) => {
        saveManner(HYMN, manner);
        setHymn(theHymn(manner));
      }}
    />
  );
}
