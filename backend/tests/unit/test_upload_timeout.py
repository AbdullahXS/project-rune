from app.repositories.queue import LOCK_TIMEOUT
from app.services.integration_service import UPLOAD_TIMEOUT


def test_an_upload_ends_before_its_job_can_be_claimed_again():
    assert LOCK_TIMEOUT.total_seconds() - UPLOAD_TIMEOUT >= 30
