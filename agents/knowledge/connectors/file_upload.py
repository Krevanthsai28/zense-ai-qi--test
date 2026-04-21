"""
ZenseAI.QI Knowledge Service - File Upload Handler

Handles file uploads and extracts content from various file types.
"""

import hashlib
import mimetypes
import os
import tempfile
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional, BinaryIO
from uuid import uuid4

import fitz  # PyMuPDF
from docx import Document as DocxDocument
from openpyxl import load_workbook
from bs4 import BeautifulSoup

from .base import (
    BaseConnector,
    ConnectorConfig,
    ConnectorType,
    ContentItem,
    SyncResult,
    SyncStatus,
)


class FileUploadHandler(BaseConnector):
    """
    Handler for file uploads.
    
    Supports:
    - PDF files (.pdf)
    - Word documents (.docx)
    - Excel spreadsheets (.xlsx)
    - Markdown files (.md)
    - Plain text files (.txt)
    - HTML files (.html)
    - Images with OCR (.png, .jpg, .jpeg) - requires Tesseract
    
    Configuration:
        credentials: {} (not needed)
        filters:
            max_file_size_mb: Maximum file size in MB (default: 50)
            enable_ocr: Enable OCR for images (default: False)
            ocr_language: OCR language (default: "eng")
            extract_tables: Extract tables from Excel/Word (default: True)
    """

    def __init__(self, config: ConnectorConfig):
        super().__init__(config)
        self.temp_dir = tempfile.mkdtemp(prefix="knowledge_uploads_")
        self.uploaded_files: List[ContentItem] = []

    @property
    def connector_type(self) -> ConnectorType:
        return ConnectorType.FILE_UPLOAD

    async def connect(self) -> bool:
        """File handler doesn't need connection."""
        self.is_connected = True
        return True

    async def disconnect(self) -> None:
        """Clean up temporary files."""
        import shutil
        if os.path.exists(self.temp_dir):
            shutil.rmtree(self.temp_dir, ignore_errors=True)
        self.is_connected = False

    async def test_connection(self) -> bool:
        """Always returns True for file handler."""
        return True

    async def fetch(
        self,
        since: Optional[datetime] = None,
        limit: Optional[int] = None,
    ) -> List[ContentItem]:
        """Return uploaded files."""
        items = self.uploaded_files
        
        if since:
            items = [
                item for item in items
                if item.metadata.get("uploaded_at", datetime.min) >= since
            ]
        
        if limit:
            items = items[:limit]
        
        return items

    async def fetch_by_id(self, external_id: str) -> Optional[ContentItem]:
        """Fetch a specific uploaded file by ID."""
        for item in self.uploaded_files:
            if item.external_id == external_id:
                return item
        return None

    async def process_file(
        self,
        file_content: bytes,
        filename: str,
        content_type: Optional[str] = None,
    ) -> ContentItem:
        """
        Process an uploaded file and extract content.
        
        Args:
            file_content: Raw file bytes
            filename: Original filename
            content_type: MIME type (optional, will be detected if not provided)
            
        Returns:
            ContentItem with extracted content
        """
        # Check file size
        max_size = self.config.filters.get("max_file_size_mb", 50) * 1024 * 1024
        if len(file_content) > max_size:
            raise ValueError(f"File too large. Max size: {max_size / 1024 / 1024}MB")

        # Detect content type if not provided
        if not content_type:
            content_type, _ = mimetypes.guess_type(filename)
            content_type = content_type or "application/octet-stream"

        # Generate file hash for deduplication
        file_hash = hashlib.sha256(file_content).hexdigest()
        
        # Save to temp file for processing
        temp_path = Path(self.temp_dir) / f"{file_hash}_{filename}"
        temp_path.write_bytes(file_content)

        try:
            # Extract content based on file type
            extracted_content = await self._extract_content(temp_path, content_type)

            # Create content item
            item = ContentItem(
                external_id=f"file:{file_hash[:16]}",
                title=filename,
                content=extracted_content,
                content_type=self._determine_content_type(filename, extracted_content),
                metadata={
                    "filename": filename,
                    "mime_type": content_type,
                    "file_size": len(file_content),
                    "file_hash": file_hash,
                    "uploaded_at": datetime.utcnow().isoformat(),
                },
            )

            self.uploaded_files.append(item)
            return item

        finally:
            # Clean up temp file
            if temp_path.exists():
                temp_path.unlink()

    async def process_file_stream(
        self,
        file_stream: BinaryIO,
        filename: str,
        content_type: Optional[str] = None,
    ) -> ContentItem:
        """Process a file from a stream."""
        file_content = file_stream.read()
        return await self.process_file(file_content, filename, content_type)

    async def _extract_content(self, file_path: Path, content_type: str) -> str:
        """Extract text content from file based on type."""
        suffix = file_path.suffix.lower()

        if content_type == "application/pdf" or suffix == ".pdf":
            return self._extract_pdf(file_path)

        elif content_type in ("application/vnd.openxmlformats-officedocument.wordprocessingml.document",) or suffix == ".docx":
            return self._extract_docx(file_path)

        elif content_type in ("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",) or suffix == ".xlsx":
            return self._extract_xlsx(file_path)

        elif content_type == "text/markdown" or suffix == ".md":
            return file_path.read_text(encoding="utf-8")

        elif content_type == "text/plain" or suffix == ".txt":
            return file_path.read_text(encoding="utf-8")

        elif content_type == "text/html" or suffix in (".html", ".htm"):
            return self._extract_html(file_path)

        elif content_type.startswith("image/") or suffix in (".png", ".jpg", ".jpeg", ".tiff", ".bmp"):
            if self.config.filters.get("enable_ocr", False):
                return self._extract_image_ocr(file_path)
            else:
                return f"[Image file: {file_path.name}]"

        else:
            # Try to read as text
            try:
                return file_path.read_text(encoding="utf-8")
            except Exception:
                return f"[Binary file: {file_path.name}]"

    def _extract_pdf(self, file_path: Path) -> str:
        """Extract text from PDF using PyMuPDF."""
        text_parts = []
        
        with fitz.open(file_path) as doc:
            for page_num, page in enumerate(doc, 1):
                text = page.get_text()
                if text.strip():
                    text_parts.append(f"--- Page {page_num} ---\n{text}")

        return "\n\n".join(text_parts)

    def _extract_docx(self, file_path: Path) -> str:
        """Extract text from Word document."""
        doc = DocxDocument(file_path)
        text_parts = []

        # Extract paragraphs
        for para in doc.paragraphs:
            if para.text.strip():
                text_parts.append(para.text)

        # Extract tables if configured
        if self.config.filters.get("extract_tables", True):
            for table in doc.tables:
                table_text = self._table_to_text(table)
                if table_text:
                    text_parts.append(f"\n[Table]\n{table_text}")

        return "\n\n".join(text_parts)

    def _table_to_text(self, table) -> str:
        """Convert Word table to text."""
        rows = []
        for row in table.rows:
            cells = [cell.text.strip() for cell in row.cells]
            rows.append(" | ".join(cells))
        return "\n".join(rows)

    def _extract_xlsx(self, file_path: Path) -> str:
        """Extract text from Excel spreadsheet."""
        wb = load_workbook(file_path, read_only=True, data_only=True)
        text_parts = []

        for sheet_name in wb.sheetnames:
            sheet = wb[sheet_name]
            sheet_text = [f"--- Sheet: {sheet_name} ---"]

            for row in sheet.iter_rows(values_only=True):
                row_text = " | ".join(str(cell) if cell is not None else "" for cell in row)
                if row_text.strip():
                    sheet_text.append(row_text)

            if len(sheet_text) > 1:  # More than just header
                text_parts.append("\n".join(sheet_text))

        wb.close()
        return "\n\n".join(text_parts)

    def _extract_html(self, file_path: Path) -> str:
        """Extract text from HTML file."""
        html_content = file_path.read_text(encoding="utf-8")
        soup = BeautifulSoup(html_content, "html.parser")

        # Remove script and style elements
        for script in soup(["script", "style"]):
            script.decompose()

        return soup.get_text(separator="\n", strip=True)

    def _extract_image_ocr(self, file_path: Path) -> str:
        """Extract text from image using OCR (requires Tesseract)."""
        try:
            import pytesseract
            from PIL import Image

            image = Image.open(file_path)
            language = self.config.filters.get("ocr_language", "eng")
            text = pytesseract.image_to_string(image, lang=language)
            return text.strip()

        except ImportError:
            return f"[OCR not available - install pytesseract and Tesseract. Image: {file_path.name}]"
        except Exception as e:
            return f"[OCR failed: {e}. Image: {file_path.name}]"

    def _determine_content_type(self, filename: str, content: str) -> str:
        """Determine content type based on filename and content."""
        filename_lower = filename.lower()

        # Check filename patterns
        if "requirement" in filename_lower or "req" in filename_lower:
            return "requirement"
        elif "test" in filename_lower or "spec" in filename_lower:
            return "test_case"
        elif "user_story" in filename_lower or "story" in filename_lower:
            return "user_story"
        elif "doc" in filename_lower or "readme" in filename_lower:
            return "documentation"

        # Check content patterns
        content_lower = content.lower()
        if "as a" in content_lower and "i want" in content_lower:
            return "user_story"
        elif "given" in content_lower and "when" in content_lower and "then" in content_lower:
            return "test_case"
        elif "requirement" in content_lower or "shall" in content_lower:
            return "requirement"

        return "documentation"

    async def sync(self) -> SyncResult:
        """Return sync result for uploaded files."""
        return SyncResult(
            connector_type=self.connector_type,
            project_id=self.config.project_id,
            status=SyncStatus.COMPLETED,
            items_synced=len(self.uploaded_files),
            completed_at=datetime.utcnow(),
            metadata={
                "uploaded_count": len(self.uploaded_files),
            },
        )
