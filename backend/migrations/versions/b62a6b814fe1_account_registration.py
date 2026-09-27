"""Add student and teacher accounts with revocable browser sessions."""
from alembic import op
import sqlalchemy as sa

revision = 'b62a6b814fe1'
down_revision = 'a3149f8d7c20'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table('accounts',
        sa.Column('id', sa.String(36), nullable=False),
        sa.Column('guest_id', sa.String(36), nullable=False),
        sa.Column('username', sa.String(32), nullable=False),
        sa.Column('display_name', sa.String(80), nullable=False),
        sa.Column('password_hash', sa.String(256), nullable=False),
        sa.Column('role', sa.String(16), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("role IN ('student', 'teacher')", name='ck_account_role'),
        sa.ForeignKeyConstraint(['guest_id'], ['guests.id']),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('guest_id'),
        sa.UniqueConstraint('username'))
    op.create_table('account_sessions',
        sa.Column('id', sa.String(36), nullable=False),
        sa.Column('account_id', sa.String(36), nullable=False),
        sa.Column('token_hash', sa.String(64), nullable=False),
        sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['account_id'], ['accounts.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('token_hash'))
    op.create_index('ix_account_sessions_account_id', 'account_sessions', ['account_id'])
    op.create_index('ix_account_sessions_expires_at', 'account_sessions', ['expires_at'])


def downgrade():
    op.drop_index('ix_account_sessions_expires_at', table_name='account_sessions')
    op.drop_index('ix_account_sessions_account_id', table_name='account_sessions')
    op.drop_table('account_sessions')
    op.drop_table('accounts')
