"""
ZenseAI.QI Knowledge Service - File Upload Handler

Handles file uploads and extracts content from various file types.
"""

import csv
import hashlib
import io
import mimetypes
import os
import re
import tempfile
import zipfile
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
    - Word documents (.docx; .doc only when it's OOXML under a legacy name)
    - Excel spreadsheets (.xlsx)
    - PowerPoint presentations (.pptx)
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
            extracted_content, extraction_metadata = await self._extract_content_with_metadata(
                temp_path,
                content_type,
            )

            resolved_content_type = self._determine_content_type(filename, extracted_content)

            detected_story_ids: List[str] = []
            if resolved_content_type == "user_story":
                detected_story_ids.extend(self._extract_user_story_ids_from_text(extracted_content))

            xlsx_meta = extraction_metadata.get("xlsx")
            if isinstance(xlsx_meta, dict):
                structured_rows = xlsx_meta.get("structuredRows")
                if isinstance(structured_rows, list):
                    for row in structured_rows:
                        if not isinstance(row, dict):
                            continue
                        refs = row.get("refs")
                        if not isinstance(refs, dict):
                            continue
                        for key in ("usIds", "storyIds", "userStoryIds"):
                            values = refs.get(key)
                            if not isinstance(values, list):
                                continue
                            for value in values:
                                normalized = self._normalize_story_id_token(value)
                                if normalized and normalized not in detected_story_ids:
                                    detected_story_ids.append(normalized)

            metadata: Dict[str, Any] = {
                "filename": filename,
                "mime_type": content_type,
                "file_size": len(file_content),
                "file_hash": file_hash,
                "uploaded_at": datetime.utcnow().isoformat(),
                **extraction_metadata,
            }
            if detected_story_ids:
                metadata["detected_user_story_ids"] = detected_story_ids

            # Create content item
            item = ContentItem(
                external_id=f"file:{file_hash[:16]}",
                title=filename,
                content=extracted_content,
                content_type=resolved_content_type,
                metadata=metadata,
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

        elif content_type == "application/msword" or suffix == ".doc":
            return self._extract_doc_legacy(file_path)

        elif content_type in ("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",) or suffix == ".xlsx":
            return self._extract_xlsx(file_path)

        elif content_type in ("application/vnd.openxmlformats-officedocument.presentationml.presentation",) or suffix == ".pptx":
            return self._extract_pptx(file_path)

        elif content_type == "text/markdown" or suffix == ".md":
            return file_path.read_text(encoding="utf-8")

        elif content_type == "text/plain" or suffix == ".txt":
            return file_path.read_text(encoding="utf-8")

        elif content_type == "text/html" or suffix in (".html", ".htm"):
            return self._extract_html(file_path)

        elif content_type == "text/csv" or suffix == ".csv":
            return self._extract_csv(file_path)

        elif content_type.startswith("image/") or suffix in (".png", ".jpg", ".jpeg", ".tiff", ".bmp"):
            return self._extract_image_ocr(file_path)

        else:
            # Try to read as text
            try:
                return file_path.read_text(encoding="utf-8")
            except Exception:
                return f"[Binary file: {file_path.name}]"

    async def _extract_content_with_metadata(self, file_path: Path, content_type: str) -> tuple[str, Dict[str, Any]]:
        """Extract content plus optional structured metadata."""
        suffix = file_path.suffix.lower()
        if content_type in ("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",) or suffix == ".xlsx":
            return self._extract_xlsx_structured(file_path)
        return await self._extract_content(file_path, content_type), {}

    def _split_ref_values(self, value: Any) -> List[str]:
        if value is None:
            return []
        text = str(value).strip()
        if not text:
            return []
        parts = re.split(r"[;,\n|]+", text)
        return [part.strip() for part in parts if part and part.strip()]

    def _normalize_header_key(self, value: Any) -> str:
        text = str(value or "").strip().lower()
        text = re.sub(r"[^a-z0-9]+", "_", text)
        text = re.sub(r"_+", "_", text).strip("_")
        return text

    def _first_non_empty(self, *values: Any) -> Optional[str]:
        for value in values:
            if value is None:
                continue
            text = str(value).strip()
            if text:
                return text
        return None

    def _normalize_story_id_token(self, value: Any) -> Optional[str]:
        text = str(value or "").strip().upper()
        if not text:
            return None
        match = re.search(r"\b(?:US|STORY)\s*[-_:]?\s*(\d{1,8})\b", text)
        if not match:
            return None
        return f"US-{match.group(1)}"

    def _extract_user_story_ids_from_text(self, text: str) -> List[str]:
        if not text:
            return []
        found = re.findall(r"\b(?:US|STORY)\s*[-_:]?\s*(\d{1,8})\b", text, flags=re.IGNORECASE)
        ids: List[str] = []
        seen = set()
        for digits in found:
            token = f"US-{digits}"
            if token in seen:
                continue
            seen.add(token)
            ids.append(token)
        return ids

    def _extract_xlsx_structured(self, file_path: Path) -> tuple[str, Dict[str, Any]]:
        """Extract text from Excel and preserve structured rows for deterministic mapping."""
        wb = load_workbook(file_path, read_only=True, data_only=True)
        text_parts: List[str] = []
        structured_rows: List[Dict[str, Any]] = []
        sheet_summaries: List[Dict[str, Any]] = []

        for sheet_name in wb.sheetnames:
            sheet = wb[sheet_name]
            rows: List[List[str]] = []
            for row in sheet.iter_rows(values_only=True):
                cells = ["" if cell is None else str(cell).strip() for cell in row]
                if any(cell for cell in cells):
                    rows.append(cells)

            if not rows:
                continue

            header = rows[0]
            normalized_header = [self._normalize_header_key(cell) for cell in header]
            data_rows = rows[1:]

            sheet_text = [f"--- Sheet: {sheet_name} ---"]
            sheet_text.append(" | ".join(header))

            parsed_count = 0
            for row_offset, values in enumerate(data_rows, start=2):
                padded = list(values) + [""] * max(0, len(header) - len(values))
                record = {
                    header[idx]: padded[idx] if idx < len(padded) else ""
                    for idx in range(len(header))
                    if header[idx]
                }
                normalized_record = {
                    normalized_header[idx]: padded[idx] if idx < len(padded) else ""
                    for idx in range(len(normalized_header))
                    if normalized_header[idx]
                }

                # ── Primary entity detection ──────────────────────────────────
                # Defect / Bug row (DEFECT_ID / BUG_ID / DF_ID columns take priority)
                defect_id = self._first_non_empty(
                    normalized_record.get("defect_id"),
                    normalized_record.get("bug_id"),
                    normalized_record.get("df_id"),
                    normalized_record.get("issue_id"),
                )
                defect_label = self._first_non_empty(
                    normalized_record.get("defect"),
                    normalized_record.get("bug"),
                    normalized_record.get("defect_name"),
                    normalized_record.get("bug_name"),
                    normalized_record.get("title") if defect_id else None,
                    normalized_record.get("summary") if defect_id else None,
                    normalized_record.get("name") if defect_id else None,
                    defect_id,
                )

                # Test case row (TC_ID / TEST_CASE_ID columns, only when no defect column)
                tc_id = self._first_non_empty(
                    normalized_record.get("tc_id"),
                    normalized_record.get("test_case_id"),
                    normalized_record.get("testcase_id"),
                    normalized_record.get("test_id"),
                ) if not defect_id else None
                if not tc_id and not defect_id:
                    tc_id = normalized_record.get("id")

                tc_label = self._first_non_empty(
                    normalized_record.get("test_case"),
                    normalized_record.get("testcase"),
                    normalized_record.get("test_case_name"),
                    normalized_record.get("title"),
                    normalized_record.get("summary"),
                    normalized_record.get("name"),
                    tc_id,
                ) if not defect_id else None

                row_type = "defect" if defect_id or defect_label else "test_case"

                # ── Shared cross-reference columns ────────────────────────────
                us_refs = self._split_ref_values(
                    self._first_non_empty(
                        normalized_record.get("us_id"),
                        normalized_record.get("user_story_id"),
                        normalized_record.get("story_id"),
                        normalized_record.get("user_story"),
                    )
                )
                # ACs and Operations are not applicable to defects
                ac_refs = self._split_ref_values(
                    self._first_non_empty(
                        normalized_record.get("ac_id"),
                        normalized_record.get("acceptance_criteria_id"),
                        normalized_record.get("acceptance_criterion_id"),
                        normalized_record.get("acceptance_criteria"),
                    )
                ) if not defect_id else []
                br_refs = self._split_ref_values(
                    self._first_non_empty(
                        normalized_record.get("br_id"),
                        normalized_record.get("business_rule_id"),
                        normalized_record.get("business_rule"),
                    )
                )
                op_refs = self._split_ref_values(
                    self._first_non_empty(
                        normalized_record.get("op_id"),
                        normalized_record.get("operation_id"),
                        normalized_record.get("system_operation_id"),
                        normalized_record.get("system_operation"),
                    )
                ) if not defect_id else []

                # For defect rows, tc_revealed_refs = the REVEALED_BY test case
                tc_revealed_refs = self._split_ref_values(
                    self._first_non_empty(
                        normalized_record.get("tc_id"),
                        normalized_record.get("test_case_id"),
                        normalized_record.get("revealed_by"),
                        normalized_record.get("found_by_tc"),
                    )
                ) if defect_id else []

                primary_label = defect_label if defect_id else tc_label
                if not primary_label and not us_refs and not ac_refs and not br_refs and not tc_revealed_refs and not op_refs:
                    continue

                parsed_count += 1
                structured_rows.append({
                    "sheetName": sheet_name,
                    "rowNumber": row_offset,
                    "rowType": row_type,
                    "title": primary_label,
                    "raw": record,
                    "refs": {
                        "defectIds": self._split_ref_values(defect_id),
                        "tcIds": self._split_ref_values(tc_id) if not defect_id else tc_revealed_refs,
                        "usIds": us_refs,
                        "acIds": ac_refs,
                        "brIds": br_refs,
                        "opIds": op_refs,
                    },
                })

                sheet_text.append(" | ".join(values))

            text_parts.append("\n".join(sheet_text))
            sheet_summaries.append({
                "sheetName": sheet_name,
                "parsedRows": parsed_count,
            })

        wb.close()

        return "\n\n".join(text_parts), {
            "xlsx": {
                "sheetCount": len(sheet_summaries),
                "sheetSummaries": sheet_summaries,
                "structuredRows": structured_rows,
            }
        }

    def _extract_pdf(self, file_path: Path) -> str:
        """Extract text and OCR images from PDF using PyMuPDF + pytesseract."""
        text_parts = []
        _ocr_available = None

        def _get_ocr():
            nonlocal _ocr_available
            if _ocr_available is not None:
                return _ocr_available
            try:
                import pytesseract  # noqa: F811
                from PIL import Image as PILImage  # noqa: F811
                # Quick sanity check — will raise if Tesseract binary is missing
                pytesseract.get_tesseract_version()
                _ocr_available = (pytesseract, PILImage)
            except Exception:
                _ocr_available = False
                print("[OCR] pytesseract or Tesseract binary not available — skipping image extraction in PDFs")
            return _ocr_available

        with fitz.open(file_path) as doc:
            for page_num, page in enumerate(doc, 1):
                page_text_parts = []

                # 1. Extract text layer
                text = page.get_text()
                if text.strip():
                    page_text_parts.append(text.strip())

                # 2. Extract and OCR embedded images
                ocr = _get_ocr()
                if ocr:
                    pytesseract_mod, pil_image_mod = ocr
                    try:
                        image_list = page.get_images(full=True)
                        for img_index, img_info in enumerate(image_list):
                            xref = img_info[0]
                            try:
                                base_image = doc.extract_image(xref)
                                if not base_image or not base_image.get("image"):
                                    continue
                                img_bytes = base_image["image"]
                                # Skip tiny images (likely icons/bullets, < 2KB)
                                if len(img_bytes) < 2048:
                                    continue
                                pil_img = pil_image_mod.open(io.BytesIO(img_bytes))
                                # Convert to RGB if necessary (CMYK, palette, etc.)
                                if pil_img.mode not in ("RGB", "L"):
                                    pil_img = pil_img.convert("RGB")
                                ocr_text = pytesseract_mod.image_to_string(
                                    pil_img, lang="eng", config="--psm 6"
                                ).strip()
                                if len(ocr_text) > 10:
                                    page_text_parts.append(f"[Image content, page {page_num}, image {img_index + 1}]:\n{ocr_text}")
                            except Exception as img_err:
                                # Skip unreadable/corrupt images
                                print(f"[OCR] Skipping image {img_index + 1} on page {page_num}: {img_err}")
                                continue
                    except Exception as page_err:
                        print(f"[OCR] Failed to process images on page {page_num}: {page_err}")

                if page_text_parts:
                    text_parts.append(f"--- Page {page_num} ---\n" + "\n\n".join(page_text_parts))

        if not text_parts:
            return "[No text could be extracted from this PDF]"

        return "\n\n".join(text_parts)

    def _extract_docx(self, file_path: Path) -> str:
        """Extract text from Word document, including OCR on embedded images."""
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

        # Extract and OCR embedded images from the docx archive
        image_texts = self._extract_docx_images(file_path)
        if image_texts:
            text_parts.extend(image_texts)

        return "\n\n".join(text_parts)

    def _extract_doc_legacy(self, file_path: Path) -> str:
        """Handle legacy .doc uploads. Files saved by modern Word with a .doc
        extension are often OOXML underneath — try the docx parser first.
        True Word 97-2003 binaries can't be parsed here, so fail with guidance
        instead of indexing a useless '[Binary file]' placeholder."""
        try:
            return self._extract_docx(file_path)
        except Exception:
            raise ValueError(
                "Legacy Word 97-2003 (.doc) files are not supported. "
                "Open the file in Word, save it as .docx, and upload again."
            )

    def _extract_docx_images(self, file_path: Path) -> List[str]:
        """Extract images from docx (zip) and OCR them."""
        try:
            import pytesseract
            from PIL import Image as PILImage
            pytesseract.get_tesseract_version()
        except Exception:
            print("[OCR] pytesseract or Tesseract binary not available — skipping image extraction in DOCX")
            return []

        image_texts = []
        try:
            with zipfile.ZipFile(file_path, 'r') as zf:
                image_files = [
                    name for name in zf.namelist()
                    if name.startswith("word/media/") and name.lower().endswith((".png", ".jpg", ".jpeg", ".tiff", ".bmp"))
                ]
                for idx, img_name in enumerate(image_files, 1):
                    try:
                        img_bytes = zf.read(img_name)
                        # Skip tiny images (icons/bullets < 2KB)
                        if len(img_bytes) < 2048:
                            continue
                        pil_img = PILImage.open(io.BytesIO(img_bytes))
                        if pil_img.mode not in ("RGB", "L"):
                            pil_img = pil_img.convert("RGB")
                        ocr_text = pytesseract.image_to_string(
                            pil_img, lang="eng", config="--psm 6"
                        ).strip()
                        if len(ocr_text) > 10:
                            image_texts.append(f"[Embedded image {idx}]:\n{ocr_text}")
                    except Exception as e:
                        print(f"[OCR] Skipping DOCX image {img_name}: {e}")
                        continue
        except Exception as e:
            print(f"[OCR] Failed to open DOCX as zip for image extraction: {e}")

        return image_texts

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

    def _extract_pptx(self, file_path: Path) -> str:
        """Extract text from PowerPoint presentation (.pptx)."""
        try:
            from pptx import Presentation  # noqa: PLC0415
        except ImportError:
            return "[python-pptx not installed — cannot extract PowerPoint content]"

        prs = Presentation(file_path)
        slide_parts = []

        for slide_num, slide in enumerate(prs.slides, 1):
            slide_lines = [f"--- Slide {slide_num} ---"]

            # Extract title (first placeholder with text)
            title_text = ""
            for shape in slide.shapes:
                if shape.has_text_frame and shape.shape_type == 13:  # title
                    title_text = shape.text_frame.text.strip()
                    break
            # Fallback: grab the first non-empty shape text as title
            if not title_text:
                for shape in slide.shapes:
                    if hasattr(shape, "text") and shape.text.strip():
                        title_text = shape.text.strip().split("\n")[0]
                        break
            if title_text:
                slide_lines.append(f"Title: {title_text}")

            # Extract body text from all shapes
            body_lines = []
            for shape in slide.shapes:
                if not shape.has_text_frame:
                    continue
                for para in shape.text_frame.paragraphs:
                    para_text = para.text.strip()
                    if para_text and para_text != title_text:
                        # Preserve bullet indentation level
                        indent = "  " * (para.level or 0)
                        body_lines.append(f"{indent}{para_text}")

            if body_lines:
                slide_lines.append("Content:\n" + "\n".join(body_lines))

            # Extract speaker notes
            if slide.has_notes_slide:
                notes_text = slide.notes_slide.notes_text_frame.text.strip()
                if notes_text:
                    slide_lines.append(f"Notes: {notes_text}")

            if len(slide_lines) > 1:  # Slide has content beyond the header
                slide_parts.append("\n".join(slide_lines))

        if not slide_parts:
            return "[No text content found in this PowerPoint presentation]"

        return "\n\n".join(slide_parts)

    def _extract_csv(self, file_path: Path) -> str:
        """Extract CSV content as one labeled block per data row (Column: Value
        pairs), so downstream chunking can keep each row semantically intact
        instead of character-splitting across row/column boundaries."""
        with file_path.open("r", encoding="utf-8-sig", newline="") as f:
            sample = f.read(4096)
            f.seek(0)
            try:
                dialect = csv.Sniffer().sniff(sample)
            except csv.Error:
                dialect = csv.excel
            reader = csv.reader(f, dialect)
            rows = [row for row in reader if any(cell.strip() for cell in row)]

        if not rows:
            return "[Empty CSV file]"

        header, *data_rows = rows
        row_blocks = []
        for row_num, row in enumerate(data_rows, start=1):
            fields = []
            for col_idx, value in enumerate(row):
                value = value.strip()
                if not value:
                    continue
                col_name = header[col_idx].strip() if col_idx < len(header) else f"Column {col_idx + 1}"
                fields.append(f"{col_name}: {value}")
            if fields:
                row_blocks.append(f"--- Row {row_num} ---\n" + "\n".join(fields))

        return "\n\n".join(row_blocks) if row_blocks else "[No data rows found in CSV]"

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
        # CSV/tabular uploads always get row-based chunking (one row = one
        # chunk) regardless of buzzwords in cell text, so records like
        # per-field validation rules stay intact instead of being
        # character-split or misrouted to a section/requirement chunker.
        if Path(filename).suffix.lower() == ".csv":
            return "structured_data"

        stem = Path(filename).stem.lower()
        normalized_name = re.sub(r"[^a-z0-9]+", " ", stem).strip()
        filename_tokens = set(normalized_name.split())
        content_lower = content.lower()

        # Strong content signals first. This avoids classifying generic
        # specification or design documents as test cases purely by filename.
        if "as a" in content_lower and "i want" in content_lower:
            return "user_story"
        if all(token in content_lower for token in ("given", "when", "then")):
            return "test_case"
        if re.search(r"\b(test case|test cases|preconditions?|expected results?|test steps?)\b", content_lower):
            return "test_case"
        if re.search(r"\b(requirement|requirements|shall|must|acceptance criteria)\b", content_lower):
            return "requirement"

        # Then fall back to conservative filename heuristics.
        if {"user", "story"}.issubset(filename_tokens) or "userstory" in filename_tokens or "stories" in filename_tokens:
            return "user_story"

        if (
            "testcase" in filename_tokens
            or "testcases" in filename_tokens
            or (("test" in filename_tokens or "qa" in filename_tokens or "uat" in filename_tokens)
                and filename_tokens.intersection({"case", "cases", "scenario", "scenarios", "script", "scripts"}))
        ):
            return "test_case"

        if filename_tokens.intersection({"requirement", "requirements", "req", "brd", "frd", "prd", "srs", "spec", "specification"}):
            return "requirement"

        if filename_tokens.intersection({"readme", "doc", "docs", "guide", "design", "architecture"}):
            return "documentation"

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
