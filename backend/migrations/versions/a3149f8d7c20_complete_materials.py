"""Include equipment mentioned in instructions in material matching."""
from alembic import op
import sqlalchemy as sa

revision = 'a3149f8d7c20'
down_revision = '94256944c9e9'
branch_labels = None
depends_on = None

MATERIALS = {
    'voltmeter': 'Вольтметр', 'tray': 'Поднос', 'spoon': 'Ложка',
    'cotton_swab': 'Ватная палочка', 'heat_source': 'Источник мягкого тепла (со взрослым)',
    'bowl': 'Миска', 'reference_compass': 'Компас для сравнения',
}
ADDITIONS = {
    'volcano': ['tray', 'spoon'], 'ink': ['cotton_swab', 'heat_source'],
    'rainbow': ['spoon'], 'lemon-battery': ['voltmeter'],
    'compass': ['bowl', 'reference_compass'], 'egg': ['glass'],
}


def upgrade():
    db = op.get_bind()
    for id, label in MATERIALS.items():
        db.execute(sa.text('INSERT INTO materials (id, label) VALUES (:id, :label) ON CONFLICT (id) DO NOTHING'), {'id': id, 'label': label})
    for experiment, materials in ADDITIONS.items():
        if not db.scalar(sa.text('SELECT 1 FROM experiments WHERE id=:id'), {'id': experiment}):
            continue
        for material in materials:
            db.execute(sa.text('''INSERT INTO experiment_materials (experiment_id, material_id, position)
                SELECT CAST(:experiment AS VARCHAR(64)), CAST(:material AS VARCHAR(64)), COALESCE(MAX(position), -1) + 1
                FROM experiment_materials WHERE experiment_id=:experiment
                ON CONFLICT (experiment_id, material_id) DO NOTHING'''), {'experiment': experiment, 'material': material})


def downgrade():
    db = op.get_bind()
    for experiment, materials in ADDITIONS.items():
        for material in materials:
            db.execute(sa.text('DELETE FROM experiment_materials WHERE experiment_id=:experiment AND material_id=:material'), {'experiment': experiment, 'material': material})
    for id in MATERIALS:
        db.execute(sa.text('DELETE FROM materials WHERE id=:id AND NOT EXISTS (SELECT 1 FROM experiment_materials WHERE material_id=:id)'), {'id': id})
