"""Studies, review, corrections and public forms

Adds what a dataset needs to be trusted and published: study details on the
project, a review status and a correction log on answers, and public links.
Safe to run on a database that already has any of it.

Revision ID: 007
Revises: 006
Create Date: 2026-12-27

"""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "007"
down_revision = "006"
branch_labels = None
depends_on = None

COLUMNS = {
    "projects": [
        sa.Column("study_json", postgresql.JSONB(), nullable=False, server_default="{}"),
        sa.Column("public_slug", sa.String(100), nullable=True),
    ],
    "forms": [
        sa.Column("public_token", sa.String(64), nullable=True),
        sa.Column("public_json", postgresql.JSONB(), nullable=False, server_default="{}"),
    ],
    "submissions": [
        sa.Column("review_status", sa.String(20), nullable=False, server_default="new"),
        sa.Column("review_note", sa.Text(), nullable=True),
        sa.Column("reviewed_by", sa.String(255), nullable=True),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("source", sa.String(20), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
    ],
}
INDEXES = [
    ("ix_projects_public_slug", "projects", ["public_slug"], True),
    ("ix_forms_public_token", "forms", ["public_token"], True),
    ("ix_submissions_form_version_id", "submissions", ["form_version_id"], False),
    ("ix_submissions_submitted_at", "submissions", ["submitted_at"], False),
    ("ix_media_files_submission_id", "media_files", ["submission_id"], False),
]


def upgrade() -> None:
    insp = sa.inspect(op.get_bind())
    for table, cols in COLUMNS.items():
        have = {c["name"] for c in insp.get_columns(table)}
        for col in cols:
            if col.name not in have:
                op.add_column(table, col)
    for name, table, cols, unique in INDEXES:
        if name not in {i["name"] for i in insp.get_indexes(table)}:
            op.create_index(name, table, cols, unique=unique)
    if "submission_edits" not in insp.get_table_names():
        op.create_table(
            "submission_edits",
            sa.Column("id", postgresql.UUID(as_uuid=False), primary_key=True),
            sa.Column(
                "submission_id",
                postgresql.UUID(as_uuid=False),
                sa.ForeignKey("submissions.id"),
                nullable=False,
            ),
            sa.Column("user_email", sa.String(255), nullable=True),
            sa.Column("field_id", sa.String(255), nullable=False),
            sa.Column("old_value", postgresql.JSONB(), nullable=True),
            sa.Column("new_value", postgresql.JSONB(), nullable=True),
            sa.Column("reason", sa.Text(), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        )
        op.create_index("ix_submission_edits_submission_id", "submission_edits", ["submission_id"])


def downgrade() -> None:
    op.drop_table("submission_edits")
    for name, table, _, _ in INDEXES:
        op.drop_index(name, table_name=table)
    for table, cols in COLUMNS.items():
        for col in cols:
            op.drop_column(table, col.name)
