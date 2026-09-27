"""Update only known catalog phrases to the requested punctuation style."""
from alembic import op
import sqlalchemy as sa

revision = 'd01c5f293a18'
down_revision = 'b62a6b814fe1'
branch_labels = None
depends_on = None

REPLACEMENTS = {
    'volcano': ('Уксус — кислота, а сода — вещество с щелочными свойствами.',
                'Уксус является кислотой, а сода обладает щелочными свойствами.'),
    'lava': ('пузырьки лопаются — и капли опускаются обратно.',
             'пузырьки лопаются, и капли опускаются обратно.'),
}


def replace_phrases(reverse=False):
    db = op.get_bind()
    experiments = sa.table('experiments', sa.column('id', sa.String), sa.column('content', sa.JSON))
    questions = sa.table('questions', sa.column('id', sa.Integer),
                         sa.column('experiment_id', sa.String), sa.column('options', sa.JSON))
    for experiment_id, phrases in REPLACEMENTS.items():
        old, new = reversed(phrases) if reverse else phrases
        content = db.scalar(sa.select(experiments.c.content).where(experiments.c.id == experiment_id))
        if content and old in content.get('explanation', ''):
            content = {**content, 'explanation': content['explanation'].replace(old, new)}
            db.execute(experiments.update().where(experiments.c.id == experiment_id).values(content=content))
    old, new = ('Электролит: сок', 'Электролит — сок') if reverse else ('Электролит — сок', 'Электролит: сок')
    for row in db.execute(sa.select(questions.c.id, questions.c.options).where(questions.c.experiment_id == 'lemon-battery')):
        if old in row.options:
            db.execute(questions.update().where(questions.c.id == row.id).values(options=[new if value == old else value for value in row.options]))


def upgrade():
    replace_phrases()


def downgrade():
    replace_phrases(reverse=True)
