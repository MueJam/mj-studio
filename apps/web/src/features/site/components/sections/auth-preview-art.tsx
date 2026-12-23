import { ArtPlate } from "@muejam/ui";
import { ART, ART_ALTS } from "../../data/art";
import { AUTH_ART, type AuthMode } from "../../data/auth";

export default function AuthPreviewArt({ mode }: { readonly mode: AuthMode }) {
  const art = AUTH_ART[mode];
  return (
    <div className="auth__art">
      <ArtPlate
        src={ART[art.key]}
        alt={ART_ALTS[art.key]}
        shape="arch"
        index={art.index}
        caption={art.caption}
        priority
      />
    </div>
  );
}
