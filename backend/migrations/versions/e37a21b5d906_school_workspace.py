"""Teacher classrooms, assignments, feedback and lesson plans.

Revision ID: e37a21b5d906
Revises: d01c5f293a18
"""
from alembic import op
import sqlalchemy as sa

revision = "e37a21b5d906"
down_revision = "d01c5f293a18"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table("classrooms",
        sa.Column("id", sa.String(36), nullable=False),
        sa.Column("teacher_id", sa.String(36), nullable=False),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("age", sa.Integer(), nullable=False),
        sa.Column("join_code", sa.String(8), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("age BETWEEN 8 AND 15", name="ck_classroom_age"),
        sa.ForeignKeyConstraint(["teacher_id"], ["accounts.id"]),
        sa.PrimaryKeyConstraint("id"), sa.UniqueConstraint("join_code"))
    op.create_index("ix_classrooms_teacher_id", "classrooms", ["teacher_id"])
    op.create_table("enrollments",
        sa.Column("classroom_id", sa.String(36), nullable=False),
        sa.Column("student_id", sa.String(36), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["classroom_id"], ["classrooms.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["student_id"], ["accounts.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("classroom_id", "student_id"))
    op.create_table("assignments",
        sa.Column("id", sa.String(36), nullable=False),
        sa.Column("classroom_id", sa.String(36), nullable=False),
        sa.Column("experiment_id", sa.String(64), nullable=False),
        sa.Column("title", sa.String(120), nullable=False),
        sa.Column("instructions", sa.String(2000), nullable=False),
        sa.Column("due_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("closed", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["classroom_id"], ["classrooms.id"]),
        sa.ForeignKeyConstraint(["experiment_id"], ["experiments.id"]),
        sa.PrimaryKeyConstraint("id"))
    op.create_index("ix_assignments_classroom_id", "assignments", ["classroom_id"])
    op.create_table("lesson_plans",
        sa.Column("id", sa.String(36), nullable=False),
        sa.Column("teacher_id", sa.String(36), nullable=False),
        sa.Column("title", sa.String(120), nullable=False),
        sa.Column("objective", sa.String(1000), nullable=False),
        sa.Column("notes", sa.String(2000), nullable=False),
        sa.Column("duration_minutes", sa.Integer(), nullable=False),
        sa.Column("experiment_ids", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("duration_minutes BETWEEN 5 AND 240", name="ck_lesson_plan_duration"),
        sa.ForeignKeyConstraint(["teacher_id"], ["accounts.id"]),
        sa.PrimaryKeyConstraint("id"))
    op.create_index("ix_lesson_plans_teacher_id", "lesson_plans", ["teacher_id"])
    op.add_column("attempts", sa.Column("assignment_id", sa.String(36), nullable=True))
    op.add_column("attempts", sa.Column("feedback", sa.String(2000), nullable=False, server_default=""))
    op.add_column("attempts", sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True))
    op.alter_column("attempts", "feedback", server_default=None)
    op.create_foreign_key("fk_attempts_assignment_id", "attempts", "assignments", ["assignment_id"], ["id"])
    op.create_index("ix_attempts_assignment_id", "attempts", ["assignment_id"])


def downgrade():
    op.drop_index("ix_attempts_assignment_id", table_name="attempts")
    op.drop_constraint("fk_attempts_assignment_id", "attempts", type_="foreignkey")
    op.drop_column("attempts", "reviewed_at")
    op.drop_column("attempts", "feedback")
    op.drop_column("attempts", "assignment_id")
    op.drop_index("ix_lesson_plans_teacher_id", table_name="lesson_plans")
    op.drop_table("lesson_plans")
    op.drop_index("ix_assignments_classroom_id", table_name="assignments")
    op.drop_table("assignments")
    op.drop_table("enrollments")
    op.drop_index("ix_classrooms_teacher_id", table_name="classrooms")
    op.drop_table("classrooms")
