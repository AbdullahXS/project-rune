from app.db.session import create_engine
from app.services.live import connect_args


def test_the_listener_connects_like_the_main_pool():
    url = (
        "postgresql+asyncpg://me:p%40ss@db.example:6432/rune"
        "?ssl=require&prepared_statement_cache_size=0"
    )
    args = connect_args(create_engine(url))
    assert (args["host"], args["port"], args["database"]) == ("db.example", 6432, "rune")
    assert (args["user"], args["password"], args["ssl"]) == ("me", "p@ss", "require")
    assert not [k for k in args if "prepared_statement" in k]
