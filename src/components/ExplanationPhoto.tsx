import type { Experiment } from "../types";
import SciencePhoto from "./SciencePhoto";
import { getExperimentPhoto } from "../data/photos";

export default function ExplanationPhoto({e}:{e:Experiment}) {
  const photo = getExperimentPhoto(e.id);
  return photo ? <SciencePhoto photo={photo} className="experimentPhotoIntro"/> : null;
}
