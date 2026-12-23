/** A thumbnail of the picture as it is placed: cropped, flipped and turned. */
import { type PictureGeometry, pictureBox, pictureRules } from "@rune/compiler";
import { useId } from "react";

export function Shown({
  url,
  picture,
}: {
  url: string | undefined;
  picture: PictureGeometry | null;
}) {
  const id = `ps-${useId().replace(/[^A-Za-z0-9]/g, "")}`;
  const image = <img src={url} alt="" draggable={false} />;
  if (!picture) return image;
  const css = `.${id}{${pictureBox(picture).join(";")};width:100%;}\n${pictureRules(`.${id}`, picture)}`;
  return (
    <span className={id}>
      <style>{css}</style>
      <span className="rp-v">
        <span className="rp-t">{image}</span>
      </span>
    </span>
  );
}
