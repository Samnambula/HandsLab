import MaterialIcon from "./MaterialIcon";
import { useContext } from "react";
import { MaterialsContext } from "../MaterialsContext";

export default function MaterialBadge({id, compact=false}:{id:string; compact?:boolean}) {
  const mat = useContext(MaterialsContext).find(m => m.id === id);
  return <div className={`materialBadge ${compact ? "compact" : ""}`}>
    <span className="materialBadgeIcon"><MaterialIcon id={id} size={compact ? 24 : 30}/></span>
    {!compact && <span className="materialBadgeLabel">{mat?.label ?? id}</span>}
  </div>;
}
