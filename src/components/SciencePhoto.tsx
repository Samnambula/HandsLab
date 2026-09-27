import { useCallback, useState } from "react";
import "../photography.css";

export type SciencePhotoData = {
  src: string;
  alt: string;
  caption: string;
  author: string;
  sourceUrl: string;
  license: string;
  licenseUrl: string;
  width: number;
  height: number;
  position?: string;
};
type Props = { photo: SciencePhotoData; variant?: "card" | "feature" | "detail"; eager?: boolean; className?: string };

function PhotoContent({ photo, variant = "detail", eager = false, className = "" }: Props) {
  const [state, setState] = useState<"loading" | "loaded" | "error">("loading");
  const readCachedImage = useCallback((node: HTMLImageElement | null) => {
    if (node?.complete && node.naturalWidth > 0) setState("loaded");
  }, []);
  const credits = <p className="sciencePhotoAttribution">Фото: <a href={photo.sourceUrl} target="_blank" rel="noopener noreferrer">{photo.author}</a><span aria-hidden="true"> · </span><a href={photo.licenseUrl} target="_blank" rel="noopener noreferrer">{photo.license}</a><span className="sciencePhotoChanges">Размер уменьшен, формат WebP; кадрирование при показе</span></p>;

  return <figure className={`sciencePhoto sciencePhoto--${variant}${photo.width / photo.height > 2.4 ? " sciencePhoto--panorama" : ""}${className ? ` ${className}` : ""}`}>
    <div className="sciencePhotoFrame" aria-busy={state === "loading"}>
      {state === "error" ? <div className="sciencePhotoFallback" role="status"><strong>Фото недоступно</strong><p>{photo.alt}</p></div> : <>
        <img ref={readCachedImage} className={`sciencePhotoImage${state === "loaded" ? " sciencePhotoImageReady" : ""}`} src={photo.src} alt={photo.alt} width={photo.width} height={photo.height} loading={eager ? "eager" : "lazy"} decoding="async" style={{ objectPosition: photo.position ?? "center" }} onLoad={() => setState("loaded")} onError={() => setState("error")} />
        {state === "loading" && <div className="sciencePhotoSkeleton" role="status"><span className="sciencePhotoLoadingMark" aria-hidden="true" /><span>Загружаем фото…</span></div>}
      </>}
    </div>
    <figcaption className="sciencePhotoCaption">
      {variant === "card" ? <details className="sciencePhotoSource"><summary>Источник фото</summary>{credits}</details> : <>{photo.caption && <p className="sciencePhotoDescription">{photo.caption}</p>}{credits}</>}
    </figcaption>
  </figure>;
}

export default function SciencePhoto(props: Props) {
  return <PhotoContent key={props.photo.src} {...props} />;
}
