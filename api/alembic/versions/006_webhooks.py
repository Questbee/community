"""Create the webhooks table

The Webhook model and router shipped in 1.0.0 without a migration, so on every
install the table was missing and each submission failed with a 500 (the
submit routes look up webhooks for the form). Safe on any database: skips
creation if the table already exists.

Revision ID: 006
Revises: 005
Create Date: 2026-12-19

"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "006"
down_revision = "005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    if "webhooks" in sa.inspect(op.get_bind()).get_table_names():
        return
    op.create_table(
        "webhooks",
        sa.Column("id", postgresql.UUID(as_uuid=False), primary_key=True),
        sa.Column("form_id", postgresql.UUID(as_uuid=False), sa.ForeignKey("forms.id"), nullable=False),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=False), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("url", sa.Text(), nullable=False),
        sa.Column("secret", sa.String(255), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )
    op.create_index("ix_webhooks_form_id", "webhooks", ["form_id"])


def downgrade() -> None:
    op.drop_index("ix_webhooks_form_id", table_name="webhooks")
    op.drop_table("webhooks")
