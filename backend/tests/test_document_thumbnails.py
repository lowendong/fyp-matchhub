import tempfile
import unittest
from io import BytesIO
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import pymupdf
from fastapi import HTTPException
from PIL import Image

from app.routers.application import (
    get_authorized_applicant_document,
    preview_applicant_document,
)


class ApplicantDocumentThumbnailTest(unittest.TestCase):
    def test_pdf_thumbnail_renders_first_page_as_png(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "student-work.pdf"
            with pymupdf.open() as pdf:
                page = pdf.new_page()
                page.insert_text((72, 72), "Student work")
                pdf.save(str(path))

            document = {"file_path": str(path), "original_filename": path.name}
            with patch("app.routers.application.get_authorized_applicant_document", return_value=document):
                response = preview_applicant_document(1, 2, 3, None, None)

        self.assertEqual(response.media_type, "image/png")
        self.assertTrue(response.body.startswith(b"\x89PNG\r\n\x1a\n"))
        with Image.open(BytesIO(response.body)) as image:
            self.assertLessEqual(image.width, 260)
            self.assertLessEqual(image.height, 360)

    def test_unpreviewable_file_has_a_fallback_status(self):
        document = {"file_path": "unused", "original_filename": "report.docx"}
        with patch("app.routers.application.get_authorized_applicant_document", return_value=document):
            with self.assertRaises(HTTPException) as caught:
                preview_applicant_document(1, 2, 3, None, None)
        self.assertEqual(caught.exception.status_code, 415)

    def test_preview_uses_lecturer_access_rule(self):
        student = SimpleNamespace(role=SimpleNamespace(value="student"))
        with self.assertRaises(HTTPException) as caught:
            get_authorized_applicant_document(1, 2, 3, None, student)
        self.assertEqual(caught.exception.status_code, 403)


if __name__ == "__main__":
    unittest.main()
