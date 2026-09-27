"""Private photo and video evidence for saved experiment attempts."""
from alembic import op
import sqlalchemy as sa

revision = "f48c31d7a092"
down_revision = "e37a21b5d906"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table("attempt_media",
        sa.Column("id", sa.String(36), nullable=False),
        sa.Column("attempt_id", sa.String(36), nullable=False),
        sa.Column("upload_id", sa.String(36), nullable=False),
        sa.Column("filename", sa.String(180), nullable=False),
        sa.Column("storage_name", sa.String(64), nullable=False),
        sa.Column("mime_type", sa.String(32), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["attempt_id"], ["attempts.id"], ondelete="CASCADE"),
        sa.CheckConstraint("size_bytes > 0 AND size_bytes <= 52428800", name="ck_attempt_media_size"),
        sa.PrimaryKeyConstraint("id"), sa.UniqueConstraint("storage_name"),
        sa.UniqueConstraint("attempt_id", "upload_id", name="uq_attempt_media_upload"))
    op.create_index("ix_attempt_media_attempt_id", "attempt_media", ["attempt_id"])


def downgrade():
    op.drop_index("ix_attempt_media_attempt_id", table_name="attempt_media")
    op.drop_table("attempt_media")
