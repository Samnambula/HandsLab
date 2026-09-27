import json
from pathlib import Path
from .db import SessionLocal
from .models import Experiment, ExperimentMaterial, Material, Question


def seed(db):
    data = json.loads((Path(__file__).parent / "data" / "catalog.json").read_text(encoding="utf-8"))
    for material in data["materials"]:
        if db.get(Material, material["id"]) is None:
            db.add(Material(**material))
    db.flush()
    for item in data["experiments"]:
        if db.get(Experiment, item["id"]) is not None:
            continue
        content = {k: v for k, v in item.items() if k not in {"id", "materials", "quiz"}}
        db.add(Experiment(id=item["id"], content=content))
        db.flush()
        for position, material_id in enumerate(item["materials"]):
            db.add(ExperimentMaterial(experiment_id=item["id"], material_id=material_id, position=position))
        for position, q in enumerate(item["quiz"]):
            db.add(Question(experiment_id=item["id"], position=position, **q))
    db.commit()


if __name__ == "__main__":
    with SessionLocal() as db:
        seed(db)
    print("Каталог загружен (повторный запуск не создаёт дубликаты).")
