import { useState } from "react";
import { theHymn } from "./hymn";
import { LiveScreen } from "./live-screen";

/** El modo pianista con el himno de ejemplo. */
export function DemoLive() {
  const [hymn] = useState(theHymn);
  return <LiveScreen {...hymn} home />;
}
