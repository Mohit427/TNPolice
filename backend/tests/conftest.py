import os
import tempfile

os.environ["CP_DATA_DIR"] = tempfile.mkdtemp(prefix="patrol-test-")
os.environ["CP_OLLAMA_URL"] = "http://127.0.0.1:9"  # nothing listens here, so tests run without the AI

import pytest

from backend.app import configdata, db


@pytest.fixture(autouse=True, scope="session")
def _db():
    db.init()
    configdata.seed()
