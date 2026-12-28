from sqlalchemy import ForeignKey, Integer, inspect
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(
        unique=True,
        nullable=False,
    )
    google_sub: Mapped[str | None] = mapped_column(
        unique=True,
        nullable=True,
    )
    password_hash: Mapped[str | None] = mapped_column(nullable=True)
    display_name: Mapped[str | None] = mapped_column(nullable=True)
    is_active: Mapped[bool] = mapped_column(
        nullable=False,
        default=True,
    )
    created_at: Mapped[str] = mapped_column(
        nullable=False,
    )

    @property
    def has_password(self) -> bool:
        return self.password_hash is not None

    @property
    def has_google(self) -> bool:
        return self.google_sub is not None

    def __repr__(self) -> str:
        return f"User(id={self.id}, email={self.email!r})"


class RefreshToken(Base):
    __tablename__ = "refresh_tokens"

    token_hash: Mapped[str] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    expires_at: Mapped[str] = mapped_column(nullable=False, index=True)
    family_id: Mapped[str | None] = mapped_column(nullable=True, index=True)
    revoked_at: Mapped[str | None] = mapped_column(nullable=True)
    reuse_detected_at: Mapped[str | None] = mapped_column(nullable=True, index=True)

    def __repr__(self) -> str:
        return f"RefreshToken(user_id={self.user_id}, expires_at={self.expires_at!r})"


class Address(Base):
    __tablename__ = "address"

    id: Mapped[str] = mapped_column(primary_key=True)
    url: Mapped[str]
    user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id"),
        nullable=True,
        index=True,
    )
    clicks: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    created_at: Mapped[str | None] = mapped_column(nullable=True)

    def __repr__(self) -> str:
        return f"Address(id={self.id}, url={self.url})"


def initialize_database(engine: Engine) -> None:
    Base.metadata.create_all(engine)

    tables = set(inspect(engine).get_table_names())
    with engine.begin() as connection:
        if "users" in tables:
            user_columns = {
                column["name"] for column in inspect(engine).get_columns("users")
            }
            if "display_name" not in user_columns:
                connection.exec_driver_sql(
                    "ALTER TABLE users ADD COLUMN display_name VARCHAR"
                )

        if "address" in tables:
            address_columns = {
                column["name"] for column in inspect(engine).get_columns("address")
            }
            if "user_id" not in address_columns:
                connection.exec_driver_sql(
                    "ALTER TABLE address ADD COLUMN user_id INTEGER REFERENCES users(id)"
                )
            if "clicks" not in address_columns:
                connection.exec_driver_sql(
                    "ALTER TABLE address ADD COLUMN clicks INTEGER NOT NULL DEFAULT 0"
                )
            if "created_at" not in address_columns:
                connection.exec_driver_sql(
                    "ALTER TABLE address ADD COLUMN created_at VARCHAR"
                )

        if "refresh_tokens" in tables:
            refresh_columns = {
                column["name"]
                for column in inspect(engine).get_columns("refresh_tokens")
            }
            for column in ("family_id", "revoked_at", "reuse_detected_at"):
                if column not in refresh_columns:
                    connection.exec_driver_sql(
                        f"ALTER TABLE refresh_tokens ADD COLUMN {column} VARCHAR"
                    )

            # Keep legacy tokens independently revocable when their family is unknown.
            connection.exec_driver_sql(
                "UPDATE refresh_tokens SET family_id = token_hash WHERE family_id IS NULL"
            )
            connection.exec_driver_sql(
                "CREATE INDEX IF NOT EXISTS ix_refresh_tokens_family_id "
                "ON refresh_tokens (family_id)"
            )
            connection.exec_driver_sql(
                "CREATE INDEX IF NOT EXISTS ix_refresh_tokens_reuse_detected_at "
                "ON refresh_tokens (reuse_detected_at)"
            )
