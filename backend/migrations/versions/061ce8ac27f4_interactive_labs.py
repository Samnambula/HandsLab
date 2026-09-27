"""Persist server-computed reports from interactive STEM labs."""
from alembic import op
import sqlalchemy as sa

revision = "061ce8ac27f4"
down_revision = "f48c31d7a092"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("attempts", sa.Column("lab_result", sa.JSON(), nullable=True))


def downgrade():
    op.drop_column("attempts", "lab_result")
